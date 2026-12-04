import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type PointerEvent } from 'react';
import { flushSync } from 'react-dom';
import { Camera, Check, ChevronDown, ChevronUp, Download, ImagePlus, LoaderCircle, Move, Plus, Printer, RotateCcw, RotateCw, ShieldCheck, Upload, X } from 'lucide-react';
import { canvasBlob, coverPlacement, createPrintCanvas, defaultCrop, downloadBlob, drawStrip, loadImage, readPhoto, SLOTS, TEMPLATE, PRINT_SIZES, type Crop, type Photo, type PrintLayout } from './strip';

const emptyPhotos = (): (Photo | null)[] => [null, null, null];
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const Badge = ({ children }: { children: React.ReactNode }) => <span className="badge">{children}</span>;

export default function App() {
  const [photos, setPhotos] = useState(emptyPhotos);
  const [selected, setSelected] = useState(0);
  const [template, setTemplate] = useState<HTMLImageElement | null>(null);
  const [templateAttempt, setTemplateAttempt] = useState(0);
  const [templateError, setTemplateError] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [layout, setLayout] = useState<PrintLayout>('pair');
  const [printImage, setPrintImage] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const singleInput = useRef<HTMLInputElement>(null);
  const replaceIndex = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ index: number; startX: number; startY: number; crop: Crop; overflowX: number; overflowY: number; scale: number } | null>(null);
  const operation = useRef(0);
  const count = photos.filter(Boolean).length;
  const printSize = PRINT_SIZES[layout];
  const ready = count === 3 && !!template && !busy && !exporting;
  const photo = photos[selected];

  useEffect(() => {
    let active = true;
    setTemplateError(false);
    loadImage('/junction-template.png').then(image => { if (active) setTemplate(image); })
      .catch(() => { if (active) setTemplateError(true); });
    return () => { active = false; };
  }, [templateAttempt]);

  useEffect(() => {
    if (!template || !canvasRef.current) return;
    try { drawStrip(canvasRef.current, template, photos); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not draw the strip.'); }
  }, [photos, template]);

  async function addPhotos(files: File[], target?: number) {
    if (!files.length || busy) return;
    setError(''); setNotice('');
    const available = target !== undefined ? [target] : count === 3 ? [0, 1, 2] : photos.flatMap((p, i) => p ? [] : [i]);
    if (files.length > available.length) {
      setError(target !== undefined ? 'Choose one image to replace this photo.' : `Choose up to ${available.length} image${available.length === 1 ? '' : 's'}. Use New session to start a fresh strip.`);
      return;
    }
    setBusy(true);
    const currentOperation = ++operation.current;
    try {
      // Apply a batch together so a failed image never leaves a half-replaced strip.
      const loaded = await Promise.all(files.map(readPhoto));
      if (currentOperation !== operation.current) return;
      setPhotos(previous => {
        const next = [...previous];
        loaded.forEach((p, i) => { next[available[i]] = p; });
        return next;
      });
      setSelected(available[0]);
      setNotice(`${loaded.length} photo${loaded.length === 1 ? '' : 's'} added. Adjust the crop if needed.`);
    } catch (cause) {
      if (currentOperation === operation.current) setError(cause instanceof Error ? cause.message : 'Could not open these photos.');
    } finally { if (currentOperation === operation.current) setBusy(false); }
  }

  function handleFiles(event: ChangeEvent<HTMLInputElement>, single = false) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    void addPhotos(files, single ? replaceIndex.current : undefined);
  }
  function chooseSingle(index: number) { replaceIndex.current = index; singleInput.current?.click(); }
  function updateCrop(index: number, patch: Partial<Crop>) {
    setPhotos(previous => previous.map((p, i) => i === index && p ? { ...p, crop: { ...p.crop, ...patch } } : p));
    setNotice('');
  }
  function movePhoto(index: number, offset: number) {
    const destination = index + offset;
    if (destination < 0 || destination > 2) return;
    setPhotos(previous => { const next = [...previous]; [next[index], next[destination]] = [next[destination], next[index]]; return next; });
    setSelected(destination); setNotice('Photo order updated.');
  }
  function newSession() {
    operation.current++;
    setPhotos(emptyPhotos()); setSelected(0); setError(''); setNotice('Ready for the next guest.'); setBusy(false); setPrintImage('');
  }
  function dropFiles(event: DragEvent<HTMLDivElement>) {
    event.preventDefault(); setDragOver(false);
    void addPhotos(Array.from(event.dataTransfer.files));
  }
  function startDrag(event: PointerEvent<HTMLButtonElement>, index: number) {
    if (busy || exporting) return;
    setSelected(index);
    const item = photos[index];
    if (!item) { chooseSingle(index); return; }
    const placement = coverPlacement(item.image.naturalWidth, item.image.naturalHeight, SLOTS[index], item.crop);
    const scale = event.currentTarget.getBoundingClientRect().width / SLOTS[index].width;
    drag.current = { index, startX: event.clientX, startY: event.clientY, crop: { ...item.crop },
      overflowX: placement.drawWidth - SLOTS[index].width, overflowY: placement.drawHeight - SLOTS[index].height, scale };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    if (!state) return;
    updateCrop(state.index, {
      x: state.overflowX > 0.01 ? clamp(state.crop.x - (event.clientX - state.startX) / state.scale / state.overflowX) : state.crop.x,
      y: state.overflowY > 0.01 ? clamp(state.crop.y - (event.clientY - state.startY) / state.scale / state.overflowY) : state.crop.y,
    });
  }
  async function output(kind: 'print' | 'pdf' | 'png') {
    if (!ready || !template) return;
    setExporting(true); setError(''); setNotice('');
    try {
      const strip = drawStrip(document.createElement('canvas'), template, photos);
      const sheet = createPrintCanvas(strip, layout);
      const name = `junction-${layout === 'pair' ? '4x6' : '2x6'}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      if (kind === 'pdf') {
        const { makePrintPdf } = await import('./pdf');
        downloadBlob(makePrintPdf(sheet, layout).output('blob'), `${name}.pdf`);
        setNotice('PDF downloaded at the exact print size.');
      } else if (kind === 'png') {
        downloadBlob(await canvasBlob(sheet), `${name}.png`);
        setNotice('Full-resolution PNG downloaded. Use the PDF for exact-size printing.');
      } else {
        const src = sheet.toDataURL('image/png');
        await loadImage(src);
        flushSync(() => setPrintImage(src));
        window.print();
        setNotice('Choose Print using system dialog, then EPSON L130 > Preferences for paper type and High quality.');
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not prepare your print. Please try again.'); }
    finally { setExporting(false); }
  }

  return <>
    <style>{`@page { size: ${printSize.width}mm ${printSize.height}mm; margin: 0; }`}</style>
    <div className="app">
      <header className="topbar">
        <div className="brand"><img src="/thrive-logo.png" alt="Thrive360" /><span>thrive<span className="brand-360">360</span></span><span className="brand-divider" /><span className="brand-product">Photobooth</span></div>
        <Badge>Thrive360 OS</Badge>
      </header>
      <main>
        <div className="page-heading">
          <div><div className="eyebrow"><Camera size={16} aria-hidden="true" /> JUNCTION PHOTOBOOTH</div><h1>Three photos. One memory.</h1><p>Drop in your photos. We’ll take care of the strip.</p></div>
          <button className="button secondary session-button" onClick={newSession} disabled={exporting || count === 0 && !busy}><RotateCcw size={16} />New session</button>
        </div>
        <div className="workspace">
          <div className="controls">
            <section className="card photo-card" aria-labelledby="photos-title">
              <div className="section-heading"><h2 id="photos-title">Your photos</h2><Badge>{count} / 3 added</Badge></div>
              <input ref={fileInput} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="Upload photos" onChange={event => handleFiles(event)} />
              <input ref={singleInput} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Replace a photo" onChange={event => handleFiles(event, true)} />
              <div className={`upload-zone ${dragOver ? 'drag-over' : ''}`} onDragOver={event => { event.preventDefault(); setDragOver(true); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false); }} onDrop={dropFiles}>
                <span className="upload-icon">{busy ? <LoaderCircle className="spin" size={24} /> : <Upload size={24} />}</span>
                <h3>{busy ? 'Opening your photos…' : count === 3 ? 'All three photos are in' : 'Add three photos at once'}</h3>
                <p>{count === 3 ? 'Drop a new set to replace them, or fine-tune below.' : 'Drag and drop here, or choose from your device.'}</p>
                <button className="button primary" disabled={busy || exporting} onClick={() => fileInput.current?.click()}><Plus size={18} />{count === 3 ? 'Replace all photos' : 'Choose photos'}</button>
                <span className="upload-formats">JPG, PNG or WebP · up to 40 MB each</span>
              </div>
              <div className="photo-list">
                {photos.map((item, index) => <div key={item?.id ?? `empty-${index}`} className={`photo-row ${selected === index && item ? 'is-selected' : ''}`}>
                  <button className="photo-select" disabled={busy || exporting} onClick={() => { setSelected(index); if (!item) chooseSingle(index); }} aria-label={item ? `Adjust photo ${index + 1}: ${item.name}` : `Add photo ${index + 1}`} aria-pressed={!!item && selected === index}>
                    <span className="thumbnail">{item ? <img src={item.thumbnail} alt="" style={{ transform: `rotate(${item.crop.rotation}deg)` }} /> : <ImagePlus size={22} />}</span>
                    <span className="photo-info"><strong>Photo {index + 1}</strong><span>{item ? item.name : 'No photo added yet'}</span></span>
                  </button>
                  {item ? <div className="photo-actions">
                    <button className="icon-button" disabled={index === 0 || busy || exporting} onClick={() => movePhoto(index, -1)} title="Move up" aria-label={`Move photo ${index + 1} up`}><ChevronUp size={17} /></button>
                    <button className="icon-button" disabled={index === 2 || busy || exporting} onClick={() => movePhoto(index, 1)} title="Move down" aria-label={`Move photo ${index + 1} down`}><ChevronDown size={17} /></button>
                    <button className="icon-button" disabled={busy || exporting} onClick={() => chooseSingle(index)} title="Replace photo" aria-label={`Replace photo ${index + 1}`}><ImagePlus size={17} /></button>
                    <button className="icon-button" disabled={busy || exporting} onClick={() => { setPhotos(previous => previous.map((p, i) => i === index ? null : p)); setNotice('Photo removed.'); }} title="Remove photo" aria-label={`Remove photo ${index + 1}`}><X size={17} /></button>
                  </div> : <span className="empty-number">{String(index + 1).padStart(2, '0')}</span>}
                </div>)}
              </div>
              {photo && <div className="crop-panel">
                <div className="crop-heading"><strong>Adjust photo {selected + 1}</strong><div className="crop-actions"><button className="text-button" disabled={busy || exporting} onClick={() => updateCrop(selected, { ...defaultCrop(), rotation: (photo.crop.rotation + 90) % 360 })}><RotateCw size={15} />Rotate</button><button className="text-button" disabled={busy || exporting} onClick={() => updateCrop(selected, defaultCrop())}>Reset crop</button></div></div>
                <p className="crop-tip"><Move size={14} /> Drag the photo in the preview to reposition it.</p>
                {([
                  { label: 'Zoom', key: 'zoom', min: 1, max: 3, step: 0.01, value: `${Math.round(photo.crop.zoom * 100)}%` },
                  { label: 'Horizontal', key: 'x', min: 0, max: 1, step: 0.01, value: `${Math.round(photo.crop.x * 100)}%` },
                  { label: 'Vertical', key: 'y', min: 0, max: 1, step: 0.01, value: `${Math.round(photo.crop.y * 100)}%` },
                ] as const).map(control => <label className="slider-row" key={control.key}><span>{control.label}</span><input type="range" aria-label={control.label} aria-valuetext={control.value} min={control.min} max={control.max} step={control.step} value={photo.crop[control.key]} disabled={busy || exporting} onChange={event => updateCrop(selected, { [control.key]: Number(event.target.value) })} /><output>{control.value}</output></label>)}
                {coverPlacement(photo.image.naturalWidth, photo.image.naturalHeight, SLOTS[selected], photo.crop).scale > 2.35 && <p className="resolution-note">This photo may look soft in print. Use a larger image or zoom out.</p>}
              </div>}
            </section>
            <section className="card print-card" aria-labelledby="print-title">
              <div className="section-heading"><h2 id="print-title">Ready to print</h2><span className="muted small">Exact-size output</span></div>
              <div className="layout-options" role="group" aria-label="Print layout">
                <button className={`layout-option ${layout === 'strip' ? 'active' : ''}`} aria-pressed={layout === 'strip'} disabled={exporting} onClick={() => setLayout('strip')}><span className="paper-icon"><i /></span><span><strong>Single strip</strong><small>2 × 6 inches</small></span>{layout === 'strip' && <Check size={17} />}</button>
                <button className={`layout-option ${layout === 'pair' ? 'active' : ''}`} aria-pressed={layout === 'pair'} disabled={exporting} onClick={() => setLayout('pair')}><span className="paper-icon pair"><i /><i /></span><span><strong>Two copies</strong><small>4R · 102 × 152 mm</small></span>{layout === 'pair' && <Check size={17} />}</button>
              </div>
              <button className="button primary print-button" disabled={!ready} onClick={() => void output('print')}>{exporting ? <LoaderCircle size={18} className="spin" /> : <Printer size={18} />}Print {layout === 'pair' ? 'two strips' : 'photo strip'}</button>
              <div className="download-actions"><button className="button secondary" disabled={!ready} onClick={() => void output('pdf')}><Download size={16} />Save PDF</button><button className="button secondary" disabled={!ready} onClick={() => void output('png')}><Download size={16} />Save PNG</button></div>
              <p className="print-help">{count < 3 ? 'Add all three photos to enable printing and downloads.' : 'Print at 100% / actual size, with no margins or headers. Select matching paper in your printer settings.'}</p>
              <details className="print-help"><summary>EPSON L130 · photo card setup</summary>
                <p>Two copies share one 102 × 152 mm card. Cut down the centre at 51 mm after printing.</p>
                <ol>
                  <li>Choose Print using system dialog in Chrome (Windows: Ctrl + Shift + P). Select EPSON L130, then Preferences / Printer Properties.</li>
                  <li>Choose 4R / 4 × 6 photo paper. For an exact 102 × 152 mm card, use User Defined if available. Use portrait orientation and the paper type matching your photo card, with Quality set to High and colour enabled.</li>
                  <li>Use one page per sheet and disable fit-to-page scaling. Save the driver settings as a preset for the next guest.</li>
                </ol>
                <p>The L130 specifications list 3 mm margins. Full-page artwork may be clipped at the edges unless your driver supports borderless printing for this paper. To keep the entire design, use Save PDF and fit it within the printable area; this leaves a white border. For colour all the way to the edge, use a printer with supported 4R borderless printing.</p>
                <p>If Chrome does not expose the Epson settings, save the PDF and print from Adobe Acrobat Reader using Printer Properties. The browser cannot set the driver’s quality or paper type automatically.</p>
              </details>
              <div className="feedback" aria-live="polite">{error ? <p className="error" role="alert">{error}</p> : notice ? <p className="notice">{notice}</p> : null}</div>
            </section>
          </div>
          <aside className="preview-panel" aria-labelledby="preview-title">
            <div className="section-heading"><h2 id="preview-title">Print preview</h2><Badge>{count === 3 ? <><Check size={13} />Ready to print</> : 'Junction template'}</Badge></div>
            <div className={`preview-stage ${layout === 'pair' ? 'pair-stage' : ''}`}>
              {templateError ? <div className="template-error"><p>The template could not be loaded.</p><button className="button secondary" onClick={() => setTemplateAttempt(value => value + 1)}>Try again</button></div> : <>
                <div className="strip-preview">
                  <canvas ref={canvasRef} width={TEMPLATE.width} height={TEMPLATE.height} aria-label={`Photo strip preview, ${count} of 3 photos added`} role="img" />
                  {template && SLOTS.map((slot, index) => <button key={index} className={`crop-hit ${photos[index] ? 'has-photo' : ''} ${photos[index] && selected === index ? 'selected' : ''}`} style={{ left: `${slot.x / TEMPLATE.width * 100}%`, top: `${slot.y / TEMPLATE.height * 100}%`, width: `${slot.width / TEMPLATE.width * 100}%`, height: `${slot.height / TEMPLATE.height * 100}%` }} aria-label={photos[index] ? `Reposition photo ${index + 1}` : `Add photo ${index + 1} to strip`} disabled={busy || exporting} onClick={() => setSelected(index)} onPointerDown={event => startDrag(event, index)} onPointerMove={moveDrag} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(index); if (!photos[index]) chooseSingle(index); } }} />)}
                  {!template && <div className="template-loading"><LoaderCircle className="spin" size={24} /><span>Loading template…</span></div>}
                </div>
                {layout === 'pair' && <DuplicatePreview template={template} photos={photos} />}
              </>}
            </div>
            <div className="preview-caption"><span>{layout === 'pair' ? '102 × 152 mm · cut at 51 mm' : '2 × 6 in · original artwork'}</span><span>Print-ready proportions</span></div>
            <p className="preview-note">{count ? 'Click a photo to adjust its crop. Only the finished artwork is printed.' : 'Your photos will appear in the three frames above.'}</p>
          </aside>
        </div>
        <footer><span><ShieldCheck size={16} />Photos stay on this device. Nothing is uploaded.</span><span>Made for the memories. <strong>thrive360</strong></span></footer>
      </main>
    </div>
    {printImage && <div className="print-sheet"><img src={printImage} alt="Junction photo strip for printing" style={{ width: `${printSize.width}mm`, height: `${printSize.height}mm` }} /></div>}
  </>;
}

function DuplicatePreview({ template, photos }: { template: HTMLImageElement | null; photos: (Photo | null)[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (template && ref.current) drawStrip(ref.current, template, photos); }, [template, photos]);
  return <div className="strip-preview duplicate"><canvas ref={ref} width={TEMPLATE.width} height={TEMPLATE.height} aria-label="Second identical strip" role="img" /></div>;
}
