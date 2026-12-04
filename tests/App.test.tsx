import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { drawStrip, downloadBlob, loadImage, readPhoto, type Photo } from '../src/strip';

vi.mock('../src/strip', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/strip')>();
  return {
    ...actual,
    loadImage: vi.fn(async () => new Image()),
    drawStrip: vi.fn((canvas: HTMLCanvasElement) => canvas),
    readPhoto: vi.fn(async (file: File): Promise<Photo> => ({
      id: file.name, name: file.name,
      image: Object.assign(new Image(), { src: 'data:image/png;base64,test' }),
      thumbnail: 'data:image/png;base64,test',
      crop: actual.defaultCrop(),
    })),
    canvasBlob: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
    createPrintCanvas: vi.fn((canvas: HTMLCanvasElement) => canvas),
    downloadBlob: vi.fn(),
  };
});
vi.mock('../src/pdf', () => ({ makePrintPdf: vi.fn(() => ({ output: () => new Blob(['pdf']) })) }));
const files = () => ['first.jpg', 'second.jpg', 'third.jpg'].map(name => new File(['photo'], name, { type: 'image/jpeg' }));
const upload = (items = files()) => fireEvent.change(screen.getByLabelText('Upload photos'), { target: { files: items } });
const printButton = () => screen.getByRole('button', { name: /Print (photo strip|two strips)/ }) as HTMLButtonElement;

beforeEach(() => { vi.clearAllMocks(); });

describe('booth operator workflow', () => {
  it('requires three photos, accepts a single batch, and enables print and downloads', async () => {
    render(<App />);
    expect(screen.getByRole('button', { name: /Two copies/ }).getAttribute('aria-pressed')).toBe('true');
    expect(printButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Single strip/ }));
    upload();
    await waitFor(() => expect(printButton().disabled).toBe(false));
    expect(screen.getByText('3 / 3 added')).toBeTruthy();
    expect(screen.getByText('first.jpg')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save PNG' }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), expect.stringContaining('junction-2x6')));
    fireEvent.click(screen.getByRole('button', { name: /Two copies/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save PDF' }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), expect.stringContaining('junction-4x6')));
  });

  it('updates crops and photo order, replaces one slot, and clears for the next guest', async () => {
    render(<App />); upload();
    await waitFor(() => expect(printButton().disabled).toBe(false));
    fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '1.6' } });
    expect(screen.getByText('160%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Move photo 1 down' }));
    const lastPhotos = vi.mocked(drawStrip).mock.calls.at(-1)![2];
    expect(lastPhotos.map(p => p?.name)).toEqual(['second.jpg', 'first.jpg', 'third.jpg']);
    expect(lastPhotos[1]?.crop.zoom).toBe(1.6);
    fireEvent.click(screen.getByRole('button', { name: 'Reset crop' }));
    expect((screen.getByRole('slider', { name: 'Zoom' }) as HTMLInputElement).value).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Replace photo 2' }));
    fireEvent.change(screen.getByLabelText('Replace a photo'), { target: { files: [new File(['x'], 'replacement.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(screen.getByText('replacement.jpg')).toBeTruthy());
    expect(screen.getByText('second.jpg')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo 3' }));
    expect(printButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'New session' }));
    expect(screen.getByText('0 / 3 added')).toBeTruthy();
    expect(screen.queryByText('replacement.jpg')).toBeNull();
  });

  it('leaves the current strip intact when an upload fails or too many files are chosen', async () => {
    render(<App />); upload();
    await waitFor(() => expect(printButton().disabled).toBe(false));
    vi.mocked(readPhoto).mockRejectedValueOnce(new Error('This image is damaged.'));
    upload([files()[0]]);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('damaged'));
    expect(screen.getByText('3 / 3 added')).toBeTruthy();
    expect(screen.getByText('second.jpg')).toBeTruthy();
    upload([...files(), new File(['x'], 'extra.jpg', { type: 'image/jpeg' })]);
    expect(screen.getByRole('alert').textContent).toContain('up to 3');
    expect(screen.getByText('3 / 3 added')).toBeTruthy();
  });

  it('ignores an in-flight upload after starting a new session', async () => {
    let resolve!: (photo: Photo) => void;
    vi.mocked(readPhoto).mockImplementationOnce(() => new Promise<Photo>(done => { resolve = done; }));
    render(<App />); upload([files()[0]]);
    fireEvent.click(screen.getByRole('button', { name: 'New session' }));
    resolve({ id: 'late', name: 'late.jpg', image: new Image(), thumbnail: '', crop: { zoom: 1, x: .5, y: .5, rotation: 0 } });
    await waitFor(() => expect(screen.queryByText('late.jpg')).toBeNull());
    expect(screen.getByText('0 / 3 added')).toBeTruthy();
  });

  it('shows a retry when template loading fails', async () => {
    vi.mocked(loadImage).mockRejectedValueOnce(new Error('missing'));
    render(<App />);
    await waitFor(() => expect(screen.getByText('The template could not be loaded.')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText('The template could not be loaded.')).toBeNull());
  });

  it('prepares only the selected print sheet before opening the print dialog', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const dataUrl = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,print');
    try {
      render(<App />); upload();
      await waitFor(() => expect(printButton().disabled).toBe(false));
      fireEvent.click(screen.getByRole('button', { name: /Single strip/ }));
      fireEvent.click(printButton());
      await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
      const image = screen.getByAltText('Junction photo strip for printing') as HTMLImageElement;
      expect(image.style.width).toBe('50.8mm');
      expect(image.style.height).toBe('152.4mm');
      fireEvent.click(screen.getByRole('button', { name: /Two copies/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Print two strips' }));
      await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
      expect(image.style.width).toBe('102mm');
      expect(image.style.height).toBe('152mm');
      expect(document.querySelector('style')?.textContent).toContain('size: 102mm 152mm; margin: 0');
    } finally { print.mockRestore(); dataUrl.mockRestore(); }
  });
});
