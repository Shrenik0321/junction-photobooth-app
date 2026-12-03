import { jsPDF } from 'jspdf';
import type { PrintLayout } from './strip';

// Explicit point sizes override the source PDF's larger physical page size.
export function makePrintPdf(canvas: HTMLCanvasElement, layout: PrintLayout) {
  const width = layout === 'pair' ? 288 : 144;
  const height = 432;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: [width, height], compress: true });
  pdf.setProperties({ title: 'Junction photo strip', creator: 'Thrive360 Photobooth' });
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, width, height);
  return pdf;
}
