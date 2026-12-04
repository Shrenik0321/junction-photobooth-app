// Coordinates measured against the supplied artwork at its native resolution.
// Keep one geometry source for the preview, crop controls, and every export.
export const TEMPLATE = { width: 1407, height: 4221 };
export const SLOTS = [
  { x: 88, y: 88, width: 1231, height: 1055 },
  { x: 88, y: 1187, width: 1231, height: 1055 },
  { x: 88, y: 2286, width: 1231, height: 1055 },
] as const;

export type Crop = { zoom: number; x: number; y: number; rotation: number };
export type Photo = {
  id: string;
  name: string;
  image: HTMLImageElement;
  thumbnail: string;
  crop: Crop;
};
export type PrintLayout = 'strip' | 'pair';
export const PRINT_SIZES = {
  strip: { width: 50.8, height: 152.4 },
  pair: { width: 102, height: 152 },
} as const;
export const defaultCrop = (): Crop => ({ zoom: 1, x: 0.5, y: 0.5, rotation: 0 });

export function coverPlacement(width: number, height: number, slot: { width: number; height: number }, crop: Crop) {
  const turned = crop.rotation % 180 !== 0;
  const rotatedWidth = turned ? height : width;
  const rotatedHeight = turned ? width : height;
  const scale = Math.max(slot.width / rotatedWidth, slot.height / rotatedHeight) * crop.zoom;
  const drawWidth = rotatedWidth * scale;
  const drawHeight = rotatedHeight * scale;
  return {
    scale, drawWidth, drawHeight,
    x: -(drawWidth - slot.width) * crop.x,
    y: -(drawHeight - slot.height) * crop.y,
  };
}

export function drawStrip(canvas: HTMLCanvasElement, template: HTMLImageElement, photos: (Photo | null)[]) {
  canvas.width = TEMPLATE.width;
  canvas.height = TEMPLATE.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser could not prepare the photo strip. Please try Chrome or Safari.');
  // The artwork is already native-size: avoid filtering its text and borders.
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(template, 0, 0, TEMPLATE.width, TEMPLATE.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  photos.forEach((photo, i) => {
    if (!photo) return;
    const slot = SLOTS[i];
    const placement = coverPlacement(photo.image.naturalWidth, photo.image.naturalHeight, slot, photo.crop);
    ctx.save();
    ctx.beginPath();
    ctx.rect(slot.x, slot.y, slot.width, slot.height);
    ctx.clip();
    // Opaque backing also removes the placeholder for transparent PNG uploads.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(slot.x, slot.y, slot.width, slot.height);
    ctx.translate(slot.x + placement.x + placement.drawWidth / 2, slot.y + placement.y + placement.drawHeight / 2);
    ctx.rotate(photo.crop.rotation * Math.PI / 180);
    ctx.drawImage(photo.image, -photo.image.naturalWidth * placement.scale / 2, -photo.image.naturalHeight * placement.scale / 2,
      photo.image.naturalWidth * placement.scale, photo.image.naturalHeight * placement.scale);
    ctx.restore();
  });
  return canvas;
}

export function createPrintCanvas(strip: HTMLCanvasElement, layout: PrintLayout) {
  if (layout === 'strip') return strip;
  const sheet = document.createElement('canvas');
  sheet.width = strip.width * 2;
  sheet.height = strip.height;
  const ctx = sheet.getContext('2d');
  if (!ctx) throw new Error('Could not prepare the print sheet.');
  ctx.drawImage(strip, 0, 0);
  ctx.drawImage(strip, strip.width, 0);
  return sheet;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('This image could not be opened. Use a JPG, PNG, or WebP image.'));
    image.src = src;
  });
}

export async function readPhoto(file: File): Promise<Photo> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error(`“${file.name}” is not a JPG, PNG, or WebP image. Convert HEIC photos to JPG first.`);
  }
  if (file.size > 40 * 1024 * 1024) throw new Error(`“${file.name}” is too large. Use an image smaller than 40 MB.`);
  const url = URL.createObjectURL(file);
  try {
    // Browser image decoding applies camera EXIF orientation before cropping.
    const image = await loadImage(url);
    const thumbnail = document.createElement('canvas');
    const ratio = Math.min(1, 160 / Math.max(image.naturalWidth, image.naturalHeight));
    thumbnail.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    thumbnail.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const ctx = thumbnail.getContext('2d');
    if (!ctx) throw new Error('Your browser could not open this image. Please try Chrome or Safari.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, thumbnail.width, thumbnail.height);
    ctx.drawImage(image, 0, 0, thumbnail.width, thumbnail.height);
    return { id: crypto.randomUUID(), name: file.name, image, thumbnail: thumbnail.toDataURL('image/jpeg', 0.85), crop: defaultCrop() };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not export the image. Please try again.')), 'image/png'));
}
