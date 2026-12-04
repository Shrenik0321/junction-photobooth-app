// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { coverPlacement, createPrintCanvas, defaultCrop, drawStrip, readPhoto, SLOTS, TEMPLATE, type Photo } from '../src/strip';
import { makePrintPdf } from '../src/pdf';

let template: HTMLImageElement;
const castCanvas = (canvas: Canvas) => canvas as unknown as HTMLCanvasElement;
function sample(color: string, width = 1200, height = 900): Photo {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 80px sans-serif';
  ctx.fillText('JUNCTION · PRINT CHECK', 70, height / 2);
  // Canvas is itself a valid drawImage source; supply image dimensions to match the browser.
  Object.defineProperties(canvas, { naturalWidth: { value: width }, naturalHeight: { value: height } });
  return { id: color, name: color, image: canvas as unknown as HTMLImageElement, thumbnail: '', crop: defaultCrop() };
}

beforeAll(async () => {
  template = await loadImage('public/junction-template.png') as unknown as HTMLImageElement;
  vi.stubGlobal('document', { createElement: () => castCanvas(createCanvas(1, 1)) });
});
afterAll(() => vi.unstubAllGlobals());

describe('exact template composition and print output', () => {
  it('covers the frame for landscape, portrait, and rotated photos at every crop edge', () => {
    for (const [width, height] of [[4000, 3000], [3000, 4000], [900, 900]]) {
      for (const rotation of [0, 90, 180, 270]) {
        for (const zoom of [1, 1.5, 3]) {
          for (const x of [0, 0.5, 1]) {
            for (const y of [0, 0.5, 1]) {
              const slot = SLOTS[0];
              const p = coverPlacement(width, height, slot, { zoom, x, y, rotation });
              expect(p.drawWidth).toBeGreaterThanOrEqual(slot.width - 0.001);
              expect(p.drawHeight).toBeGreaterThanOrEqual(slot.height - 0.001);
              expect(p.x).toBeLessThanOrEqual(0.001);
              expect(p.y).toBeLessThanOrEqual(0.001);
              expect(p.x + p.drawWidth).toBeGreaterThanOrEqual(slot.width - 0.001);
              expect(p.y + p.drawHeight).toBeGreaterThanOrEqual(slot.height - 0.001);
            }
          }
        }
      }
    }
  });

  it('places photos in order, removes placeholder artwork, and preserves every pixel outside the frames', () => {
    const colors = ['#d66c31', '#56a493', '#6b7db3'];
    const photos = colors.map(color => sample(color));
    const original = createCanvas(TEMPLATE.width, TEMPLATE.height);
    const source = original.getContext('2d');
    source.drawImage(template as never, 0, 0);
    const canvas = createCanvas(1, 1);
    drawStrip(castCanvas(canvas), template, photos);
    const ctx = canvas.getContext('2d');
    const before = source.getImageData(0, 0, TEMPLATE.width, TEMPLATE.height).data;
    const after = ctx.getImageData(0, 0, TEMPLATE.width, TEMPLATE.height).data;
    for (let y = 0; y < TEMPLATE.height; y++) {
      for (let x = 0; x < TEMPLATE.width; x++) {
        if (SLOTS.some(s => x >= s.x && x < s.x + s.width && y >= s.y && y < s.y + s.height)) continue;
        const i = (y * TEMPLATE.width + x) * 4;
        if (before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2] || before[i + 3] !== after[i + 3]) {
          throw new Error(`Artwork changed outside a photo frame at ${x},${y}`);
        }
      }
    }
    SLOTS.forEach((s, i) => {
      const pixel = ctx.getImageData(s.x + 20, s.y + 20, 1, 1).data;
      const expected = colors[i].match(/[a-f0-9]{2}/g)!.map(v => parseInt(v, 16));
      expect(Array.from(pixel).slice(0, 3)).toEqual(expected);
    });
  });

  it('exports one-page PDFs at exactly 50.8×152.4 and 102×152 mm, with identical paired strips', () => {
    const canvas = createCanvas(1, 1);
    const photos = [sample('#d66c31'), sample('#56a493', 900, 1200), sample('#6b7db3')];
    photos[1].crop = { zoom: 1.25, x: 0.3, y: 0.7, rotation: 90 };
    const strip = drawStrip(castCanvas(canvas), template, photos);
    const pair = createPrintCanvas(strip, 'pair');
    expect(pair.width).toBe(2814);
    expect(pair.height).toBe(4221);
    const pairCtx = (pair as unknown as Canvas).getContext('2d');
    expect(Buffer.from(pairCtx.getImageData(0, 0, 1407, 4221).data).equals(Buffer.from(pairCtx.getImageData(1407, 0, 1407, 4221).data))).toBe(true);
    mkdirSync('tmp/pdfs', { recursive: true });
    for (const layout of ['strip', 'pair'] as const) {
      const pdf = makePrintPdf(layout === 'strip' ? strip : pair, layout);
      expect(pdf.internal.pageSize.getWidth()).toBeCloseTo(layout === 'strip' ? 50.8 : 102, 5);
      expect(pdf.internal.pageSize.getHeight()).toBeCloseTo(layout === 'strip' ? 152.4 : 152, 5);
      expect(pdf.getNumberOfPages()).toBe(1);
      writeFileSync(`tmp/pdfs/print-check-${layout}.pdf`, Buffer.from(pdf.output('arraybuffer')));
    }
    writeFileSync('tmp/pdfs/print-check.png', canvas.toBuffer('image/png'));
  });

  it('rejects unsupported and oversized uploads with useful messages', async () => {
    await expect(readPhoto(new File(['bad'], 'phone.heic', { type: 'image/heic' }))).rejects.toThrow('Convert HEIC');
    const tooBig = new File([], 'large.jpg', { type: 'image/jpeg' });
    Object.defineProperty(tooBig, 'size', { value: 41 * 1024 * 1024 });
    await expect(readPhoto(tooBig)).rejects.toThrow('40 MB');
  });
});
