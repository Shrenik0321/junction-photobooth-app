import { jsPDF } from 'jspdf';
import { PRINT_SIZES, type PrintLayout } from './strip';

// Explicit physical sizes keep printing independent of the PNG's pixel dimensions.
export function makePrintPdf(canvas: HTMLCanvasElement, layout: PrintLayout) {
  const { width, height } = PRINT_SIZES[layout];
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [width, height], compress: true });
  pdf.setProperties({ title: 'Junction photo strip', creator: 'Thrive360 Photobooth' });
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, width, height);
  return pdf;
}
