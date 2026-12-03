# Junction Photobooth

A small React + TypeScript app for the Thrive360 photobooth stall. Three photos are fitted into the supplied Junction artwork, entirely in the browser. No backend, database, account, or photo uploads.

## Run

```sh
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173). Keep the terminal running during the event.

## Booth workflow

1. Choose three JPG, PNG, or WebP photos together, or drop them onto the upload area. Photos follow the order supplied by your file picker; use the up/down controls to change it.
2. The photos automatically fill the three frames. Select a photo to zoom, rotate, or reposition it. Dragging a photo in the preview also adjusts its crop.
3. Choose a **2 × 6 inch strip** or **two identical strips on a 4 × 6 inch sheet**.
4. Click **Print photo strip**, or **Save PDF** for printing in your usual PDF viewer. **Save PNG** exports the full-resolution artwork; the PDF is the reliable option for exact physical sizing.
5. Click **New session** before serving the next guest.

For printing, select matching paper, portrait orientation, **100% / actual size**, no margins, and no headers/footers. Disable fit-to-page and any printer-driver enlargement. Borderless printers may apply their own expansion; turn it off if possible. A printer that cannot print borderless may clip the edges. Make one physical test print before the event.

On a 4 × 6 sheet the two strips touch along the middle; cut the sheet in half. No UI, selection outlines, or additional branding is added to the print.

## Template and branding

- `public/junction-template.png` is rendered from the supplied PDF at 300 DPI (1407 × 4221 pixels).
- `src/strip.ts` contains the three measured photo-window rectangles shared by the preview and exports.
- The source PDF has a 1:3 ratio but an internal page size of 337.68 × 1013.04 points. Output PDFs explicitly use 144 × 432 points (2 × 6 inches) or 288 × 432 points (4 × 6 inches).
- The original Junction artwork is preserved outside the photo windows.
- The logo, white/orange palette, Outfit font, and compact badge treatment follow the local Thrive360 operations app. Fonts are bundled locally under the SIL Open Font License.

## Photo handling

Photos are held in browser memory and cleared on a new session or reload. Nothing is saved to local storage or sent to a server. Downloaded files and the system print queue remain on the device until you remove them. HEIC files must be converted to JPG first. Uploads are limited to 40 MB per photo.

## Build and checks

```sh
npm run build
npm test
npm run preview
```

`dist/` is a static site that can be hosted by any static web server. The development server is only for local operation. Render tests verify the template outside the photo windows is unchanged, cover-cropping and rotation, identical paired strips, and exact PDF dimensions. UI tests cover uploads, edits, session clearing, failed batches, and output availability. Tests write disposable print-check files under ignored `tmp/pdfs/`.
