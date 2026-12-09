/**
 * pdfExport.ts — Marksheet & Admit Card PDF export helpers.
 *
 * Web strategy (pixel-perfect, CDN-free, auto-download):
 *
 *  PRE-PROCESSING (before the iframe is created):
 *   1. Replace every api.qrserver.com <img> src with a client-side QR data-URL
 *      so the image is already embedded when the iframe loads — no CORS, no timing race.
 *   2. Fetch the Google Fonts CSS and every referenced font file; embed each as a
 *      base64 @font-face data-URL and inject a single <style> block.  Removes all
 *      external <link> font tags so foreignObjectRendering never sees a remote URL.
 *
 *  CAPTURE:
 *   3. Load the prepared HTML into a hidden same-origin srcdoc iframe (1024 × 3000 px).
 *   4. Wait for all <img> elements to finish loading (complete flag + onload events).
 *   5. Wait for document.fonts.ready + 1.2 s layout settle.
 *   6. Run html2canvas with foreignObjectRendering:true so the actual browser CSS engine
 *      renders the element — exact fonts, gradients, border-radius, box-shadow, etc.
 *   7. Use el.offsetWidth / el.offsetHeight (includes border) — NOT scrollWidth which
 *      excludes the border and causes right/bottom edges to be clipped.
 *   8. If the canvas comes back blank (foreignObject bug in some browsers), retry with
 *      foreignObjectRendering:false as a safe fallback.
 *   9. Export as PNG (lossless) inside A4 jsPDF and return a Blob URL.
 *
 *  Native strategy: expo-print + expo-file-system (saves directly to device).
 */

import { Platform, Alert } from 'react-native';
import * as Print from 'expo-print';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

/* ─── Type stubs (dynamic imports keep native bundle clean) ───────────────── */

type Html2CanvasStatic = (
  element: HTMLElement,
  options?: Record<string, unknown>,
) => Promise<HTMLCanvasElement>;

type JsPDFClass = new (opts: { unit: string; format: string; orientation: string }) => {
  addPage(): void;
  addImage(data: string, format: string, x: number, y: number, w: number, h: number): void;
  output(type: 'blob'): Blob;
};

interface QRCodeStatic {
  toDataURL?: (text: string, options?: Record<string, unknown>) => Promise<string>;
  toString?: (text: string, options?: Record<string, unknown>) => Promise<string>;
  create?: (
    text: string,
    options?: Record<string, unknown>,
  ) => { modules: { size: number; data: Uint8Array | number[] } };
}

/**
 * A lazy bulk source keeps the caller from creating 100+ complete HTML
 * documents before the first native print starts.  The native pipeline asks
 * for one page, renders it, and lets it become unreachable before asking for
 * the next page.
 */
export interface BulkHtmlPageSource {
  count: number;
  getPage: (index: number) => string | Promise<string>;
}

/* ─── Internal helpers ────────────────────────────────────────────────────── */

/** Safe ArrayBuffer → base64 in chunks (avoids call-stack overflow on large fonts). */
function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
  }
  return btoa(binary);
}

/**
 * Create a generated PDF download without navigating the current page.
 *
 * jsPDF.save() delegates to FileSaver and can fall back to opening the PDF
 * viewer in a new tab when repeated downloads are triggered from a proxied
 * preview. An explicit Blob URL + download anchor keeps the app page in place
 * and works consistently for subsequent downloads.
 */
function downloadPdfBlob(
  pdf: { output(type: 'blob'): Blob },
  filename: string,
  triggerDownload = true,
): string {
  const blob = pdf.output('blob');
  const url = URL.createObjectURL(blob);

  if (triggerDownload) {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    window.setTimeout(() => anchor.remove(), 0);
  }

  // Keep the URL alive so callers can offer a genuine user-gesture fallback.
  return url;
}

/**
 * Replace every api.qrserver.com URL in the HTML string with a QR data-URL
 * generated client-side.  Must run BEFORE the iframe is created so the image
 * is fully loaded the instant the iframe renders — no CORS, no timing race.
 */
const TRANSPARENT_SVG_DATA_URL =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxIiBoZWlnaHQ9IjEiLz4=';

/** Encode a UTF-8 string (such as an SVG markup string) to base64 safely in Hermes & Web. */
function utf8ToBase64(str: string): string {
  const utf8 = encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
  return btoa(utf8);
}

/** Pure-JS SVG builder from qrcode's matrix — works in Hermes with zero DOM/canvas deps. */
function buildQrSvgFromMatrix(
  QRCode: QRCodeStatic,
  data: string,
  dark: string,
  light: string,
): string | null {
  if (!QRCode.create) return null;
  const qr = QRCode.create(data, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const mods = qr.modules.data;
  const margin = 1;
  const total = size + margin * 2;
  let path = '';
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (mods[row * size + col]) {
        path += `M${col + margin},${row + margin}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="${light}"/><path fill="${dark}" d="${path}"/></svg>`;
}

/** Generate a QR data URL that works reliably on both Web (canvas) and React Native (pure-JS SVG). */
async function generateQrDataUrl(
  QRCode: QRCodeStatic,
  data: string,
  width: number,
  dark: string,
  light = '#FFFFFF',
): Promise<string | null> {
  // On React Native (Hermes), QRCode.toDataURL requires HTML5 <canvas> / document
  // and fails. Pure-JS SVG generation works instantaneously with zero native/DOM deps.
  if (Platform.OS !== 'web') {
    try {
      const svgFromMatrix = buildQrSvgFromMatrix(QRCode, data, dark, light);
      if (svgFromMatrix) {
        return `data:image/svg+xml;base64,${utf8ToBase64(svgFromMatrix)}`;
      }
    } catch (matrixErr) {
      console.warn('[PDF] QR matrix SVG failed:', matrixErr);
    }
    if (QRCode.toString) {
      try {
        const svg = await QRCode.toString(data, {
          type: 'svg',
          margin: 1,
          color: { dark, light },
          errorCorrectionLevel: 'M',
        });
        if (svg) return `data:image/svg+xml;base64,${utf8ToBase64(svg)}`;
      } catch (svgErr) {
        console.warn('[PDF] QR toString SVG failed:', svgErr);
      }
    }
    return null;
  }

  // Web path: prefer PNG data URL for html2canvas compatibility, fall back to SVG
  if (QRCode.toDataURL) {
    try {
      return await QRCode.toDataURL(data, {
        width,
        margin: 1,
        color: { dark, light },
        errorCorrectionLevel: 'M',
      });
    } catch (canvasErr) {
      console.warn('[PDF] QR toDataURL failed, falling back to SVG:', canvasErr);
    }
  }
  const svgFromMatrix = buildQrSvgFromMatrix(QRCode, data, dark, light);
  return svgFromMatrix ? `data:image/svg+xml;base64,${utf8ToBase64(svgFromMatrix)}` : null;
}

async function preEmbedQrCodes(
  html: string,
  QRCode: QRCodeStatic,
  resolutionMultiplier = 3,
): Promise<string> {
  // Match bare URLs appearing in src="…" or similar attributes
  const QR_RE = /https:\/\/api\.qrserver\.com\/v1\/create-qr-code\/\?[^"'\s<>]*/g;
  const urls = [...new Set(html.match(QR_RE) ?? [])];
  if (urls.length === 0) return html;

  for (const url of urls) {
    try {
      const qs = url.split('?')[1] ?? '';
      const params = new URLSearchParams(qs);
      const data = params.get('data');
      if (!data) {
        if (Platform.OS !== 'web') {
          html = html.split(url).join(TRANSPARENT_SVG_DATA_URL);
        }
        continue;
      }

      const rawSize = parseInt(params.get('size')?.split('x')[0] ?? '90', 10) || 90;
      const colorRaw = params.get('color') ?? '000000';
      const dark = colorRaw.startsWith('#') ? colorRaw : `#${colorRaw}`;
      const bgRaw = params.get('bgcolor') ?? 'FFFFFF';
      const light = bgRaw.startsWith('#') ? bgRaw : `#${bgRaw}`;

      const dataUrl = await generateQrDataUrl(
        QRCode,
        data,
        Math.max(Math.round(rawSize * resolutionMultiplier), rawSize),
        dark,
        light,
      );

      if (dataUrl) {
        html = html.split(url).join(dataUrl);
      } else if (Platform.OS !== 'web') {
        // Never leave remote QR URLs in native print WebView (they can stall onPageFinished).
        html = html.split(url).join(TRANSPARENT_SVG_DATA_URL);
      }
    } catch (e) {
      console.warn('[PDF] QR embed failed for', url.slice(0, 80), '—', e);
      if (Platform.OS !== 'web') {
        html = html.split(url).join(TRANSPARENT_SVG_DATA_URL);
      }
    }
  }
  return html;
}

/**
 * Fetch Google Fonts CSS and all referenced font files; replace remote URLs with
 * base64 data-URLs; inject as an inline <style> block; remove the <link> tags.
 * Falls back gracefully (returns original HTML) on any network error.
 */
async function embedGoogleFonts(html: string): Promise<string> {
  // Collect all Google Fonts <link href="…"> URLs from the HTML
  const LINK_RE = /<link[^>]+href="(https:\/\/fonts\.googleapis\.com[^"]+)"[^>]*>/gi;
  const fontLinks: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = LINK_RE.exec(html)) !== null) fontLinks.push(m[1]);
  if (fontLinks.length === 0) return html;

  console.log('[PDF] Embedding', fontLinks.length, 'Google Fonts stylesheet(s)…');

  const fetched: string[] = [];

  for (const cssUrl of fontLinks) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 7000);
      const resp = await fetch(cssUrl, {
        signal: ctl.signal,
        // Identify as a modern browser so Google Fonts returns woff2
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120' },
      });
      clearTimeout(t);
      if (!resp.ok) { console.warn('[PDF] Font CSS fetch failed:', resp.status, cssUrl.slice(0, 80)); continue; }

      let css = await resp.text();

      // Find every font file URL inside url(…) declarations
      const fileUrls = [...new Set([...css.matchAll(/url\((https?:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map(fm => fm[1]))];
      console.log('[PDF] Fetching', fileUrls.length, 'font file(s)…');

      await Promise.all(fileUrls.map(async fileUrl => {
        try {
          const fc = new AbortController();
          const ft = setTimeout(() => fc.abort(), 7000);
          const fr = await fetch(fileUrl, { signal: fc.signal });
          clearTimeout(ft);
          if (!fr.ok) return;
          const buf = await fr.arrayBuffer();
          const b64 = arrayBufferToBase64(buf);
          const mime = fileUrl.includes('.woff2') ? 'font/woff2'
                     : fileUrl.includes('.woff')  ? 'font/woff'
                     :                              'font/ttf';
          css = css.split(fileUrl).join(`data:${mime};base64,${b64}`);
        } catch { /* keep remote URL as fallback for this one file */ }
      }));

      fetched.push(css);
    } catch (e) {
      console.warn('[PDF] Font CSS embed failed:', e);
    }
  }

  if (fetched.length === 0) {
    console.warn('[PDF] No fonts embedded — rendering will use browser-cached fonts');
    return html;
  }

  // Remove all Google Fonts <link> and associated preconnect <link> tags
  let result = html
    .replace(/<link[^>]+fonts\.googleapis\.com[^>]*>/gi, '')
    .replace(/<link[^>]+rel="preconnect"[^>]+>/gi, '');

  // Inject inline @font-face block just before </head>
  const inlineStyle = `<style>\n/* ─── Embedded Google Fonts (base64) ─── */\n${fetched.join('\n')}\n</style>`;
  result = result.replace('</head>', `${inlineStyle}\n</head>`);

  console.log('[PDF] Google Fonts embedded ✓');
  return result;
}

/**
 * Poll until every <img> in the document has loaded (or the timeout expires).
 */
async function waitForImages(doc: Document, timeoutMs = 10_000): Promise<void> {
  const imgs = Array.from(doc.images) as HTMLImageElement[];
  const pending = imgs.filter(img => !img.complete);
  if (pending.length === 0) { console.log('[PDF] All images already complete'); return; }

  console.log('[PDF] Waiting for', pending.length, 'image(s) to load…');
  await Promise.race([
    Promise.all(pending.map(img => new Promise<void>(resolve => {
      img.onload = img.onerror = () => resolve();
    }))),
    new Promise<void>(resolve => setTimeout(resolve, timeoutMs)),
  ]);
  const still = (Array.from(doc.images) as HTMLImageElement[]).filter(img => !img.complete).length;
  if (still > 0) console.warn('[PDF]', still, 'image(s) still not complete after timeout');
}

/**
 * Detect a canvas that is effectively empty.
 *
 * Chromium can return a solid black canvas when the GPU/canvas allocation
 * fails after several large captures. Treat both solid white and solid black
 * output as a failed capture so the non-foreignObject fallback gets a chance.
 */
function isCanvasBlank(canvas: HTMLCanvasElement): boolean {
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return true;
    const samplePoints = [
      [0.02, 0.02], [0.5, 0.02], [0.98, 0.02],
      [0.02, 0.5],  [0.5, 0.5],  [0.98, 0.5],
      [0.02, 0.98], [0.5, 0.98], [0.98, 0.98],
    ];
    const pixels = samplePoints.map(([xRatio, yRatio]) => {
      const x = Math.max(0, Math.min(canvas.width - 1, Math.round(canvas.width * xRatio)));
      const y = Math.max(0, Math.min(canvas.height - 1, Math.round(canvas.height * yRatio)));
      return ctx.getImageData(x, y, 1, 1).data;
    });
    let hasLight = false;
    let hasDark = false;
    let hasColorVariation = false;
    let previousLuma: number | null = null;

    for (const pixel of pixels) {
      const alpha = pixel[3];
      if (alpha === 0) continue;
      const luma = Math.round(
        0.2126 * pixel[0] + 0.7152 * pixel[1] + 0.0722 * pixel[2],
      );
      hasLight ||= luma > 235;
      hasDark ||= luma < 20;
      if (previousLuma !== null && Math.abs(previousLuma - luma) > 12) {
        hasColorVariation = true;
      }
      previousLuma = luma;
    }

    return !hasColorVariation || (!hasLight && hasDark) || (hasLight && !hasDark);
  } catch {
    return false; // cannot sample — assume not blank
  }
}

/**
 * Apply the same inset used by the browser/jsPDF pipeline to native printing.
 *
 * expo-print uses the HTML print layout directly, so without this override the
 * page shell (which is intentionally A4-sized for browser capture) fills the
 * entire printable area and ignores the requested PDF margin.
 */
function applyNativePrintMargins(html: string, marginMm: number): string {
  if (!Number.isFinite(marginMm) || marginMm <= 0) return html;

  const safeMargin = Math.max(0, Math.min(marginMm, 20));
  const pageWidth = `calc(210mm - ${safeMargin * 2}mm)`;
  const pageHeight = `calc(297mm - ${safeMargin * 2}mm)`;
  const hasFinancialReportContinuationPages = html.includes('class="financial-report"');
  const printOverrides = `<style id="pdf-margin-overrides">
  @page { size: A4 portrait; margin: ${safeMargin}mm !important; }
  ${hasFinancialReportContinuationPages ? `
  @page { margin-top: 0 !important; }
  @page :first { margin-top: ${safeMargin}mm !important; }
  ` : ''}
  html, body {
    height: auto !important;
    min-height: 0 !important;
    overflow: visible !important;
    padding: 0 !important;
    margin: 0 !important;
  }
   .page {
     width: ${pageWidth} !important;
     height: ${pageHeight} !important;
     margin: 0 auto !important;
   }
  /*
   * Combined marksheets have a dense table and their page content is
   * deliberately compacted in the template. Keep the page fixed and
   * non-breaking so native print cannot move signatures and the footer to page 2.
   * Flex layout ensures the footer is pinned flush against the bottom border
   * with zero unwanted white space below it.
   */
  .page.combined-page {
    width: ${pageWidth} !important;
    height: ${pageHeight} !important;
    max-height: ${pageHeight} !important;
    min-height: ${pageHeight} !important;
    margin: 0 auto !important;
    box-sizing: border-box !important;
    display: flex !important;
    flex-direction: column !important;
    overflow: hidden !important;
    page-break-inside: avoid !important;
    break-inside: avoid !important;
  }
  .page.combined-page .inner {
    flex: 1 1 auto !important;
    height: 100% !important;
    min-height: 0 !important;
    box-sizing: border-box !important;
    display: flex !important;
    flex-direction: column !important;
    overflow: hidden !important;
    padding-bottom: 0 !important;
  }
  .page.combined-page .sigs {
    margin-top: auto !important;
    margin-bottom: 4px !important;
    flex-shrink: 0 !important;
  }
  .page.combined-page .footer {
    margin-top: 0 !important;
    flex-shrink: 0 !important;
  }
</style>`;

  return html.includes('</head>')
    ? html.replace('</head>', `${printOverrides}\n</head>`)
    : `${printOverrides}\n${html}`;
}

/**
 * Keep the native print renderer's input small without changing the rendered
 * page. Comments, indentation and inter-tag whitespace have no visual effect,
 * but they are duplicated in every WebView document created by Expo Print.
 */
function compactNativeHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .trim();
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
  }
  return btoa(binary);
}

function sanitizePdfFilename(filename: string, fallback = 'school-document'): string {
  const cleaned = filename
    .replace(/[^\w\s\-\.]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .trim();
  return cleaned || fallback;
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      err => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Strip remote font stylesheets and preconnect tags ONLY when the device is
 * genuinely offline so Android WebView never stalls waiting on unreachable CDNs.
 */
function stripExternalNetworkLinksForNative(html: string): string {
  return html
    .replace(/<link[^>]+fonts\.googleapis\.com[^>]*>/gi, '')
    .replace(/<link[^>]+rel=["']preconnect["'][^>]*>/gi, '');
}

const nativeFontStyleCache = new Map<string, string>();

/** Convert a fetch Response body to base64 safely across Web and React Native (Hermes). */
async function responseToBase64(resp: Response): Promise<string | null> {
  try {
    if (typeof resp.arrayBuffer === 'function') {
      const buf = await resp.arrayBuffer();
      if (buf && buf.byteLength > 0) {
        return arrayBufferToBase64(buf);
      }
    }
  } catch {
    // Fall through to FileReader + Blob path on Hermes builds without arrayBuffer()
  }
  try {
    if (typeof resp.blob === 'function' && typeof FileReader !== 'undefined') {
      const blob = await resp.blob();
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const res = typeof reader.result === 'string' ? reader.result : '';
          const comma = res.indexOf(',');
          resolve(comma >= 0 ? res.slice(comma + 1) : null);
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    }
  } catch {
    // Ignore
  }
  return null;
}

/**
 * Preserve bold Google Fonts (e.g. Poppins 400-800 & Archivo Black) in native
 * marksheets and admit cards without risking offline hangs:
 *  1. Reuse cached inline @font-face <style> if already fetched this session (0ms).
 *  2. Otherwise fetch & base64-embed Google Fonts with a fast 4s timeout.
 *  3. If the network IS reachable (CSS fetched OK) but base64 conversion isn't
 *     available, keep the original <link> tag so Android WebView loads the exact
 *     bold Google Fonts directly.
 *  4. Only strip the <link> tag if fetching Google Fonts fails (device offline).
 */
async function prepareNativeFonts(html: string): Promise<string> {
  const LINK_RE = /<link[^>]+href=["'](https:\/\/fonts\.googleapis\.com[^"']+)["'][^>]*>/gi;
  const fontLinks: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = LINK_RE.exec(html)) !== null) {
    fontLinks.push(match[1]);
  }
  if (fontLinks.length === 0) return html;

  const cacheKey = fontLinks.join('|');
  const cachedStyle = nativeFontStyleCache.get(cacheKey);
  if (cachedStyle) {
    const stripped = stripExternalNetworkLinksForNative(html);
    return stripped.includes('</head>')
      ? stripped.replace('</head>', `${cachedStyle}\n</head>`)
      : `${cachedStyle}\n${stripped}`;
  }

  let cssReachable = false;
  const embeddedCssBlocks: string[] = [];

  for (const cssUrl of fontLinks) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 4000);
      const resp = await fetch(cssUrl, {
        signal: ctl.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
        },
      });
      clearTimeout(timer);
      if (!resp.ok) continue;

      cssReachable = true;
      let css = await resp.text();
      const fileUrls = [
        ...new Set(
          [...css.matchAll(/url\((https?:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map(m => m[1]),
        ),
      ];

      let embeddedCount = 0;
      await Promise.all(
        fileUrls.map(async fileUrl => {
          try {
            const fc = new AbortController();
            const ft = setTimeout(() => fc.abort(), 4000);
            const fr = await fetch(fileUrl, { signal: fc.signal });
            clearTimeout(ft);
            if (!fr.ok) return;
            const b64 = await responseToBase64(fr);
            if (!b64) return;
            const mime = fileUrl.includes('.woff2')
              ? 'font/woff2'
              : fileUrl.includes('.woff')
                ? 'font/woff'
                : 'font/ttf';
            css = css.split(fileUrl).join(`data:${mime};base64,${b64}`);
            embeddedCount += 1;
          } catch {
            // Skip individual font weight on error
          }
        }),
      );

      // Only cache & replace <link> when every referenced font weight was embedded.
      if (fileUrls.length > 0 && embeddedCount === fileUrls.length) {
        embeddedCssBlocks.push(css);
      }
    } catch {
      // Network unreachable or timed out
    }
  }

  if (embeddedCssBlocks.length === fontLinks.length) {
    const inlineStyle = `<style id="embedded-google-fonts">\n${embeddedCssBlocks.join('\n')}\n</style>`;
    nativeFontStyleCache.set(cacheKey, inlineStyle);
    const stripped = stripExternalNetworkLinksForNative(html);
    return stripped.includes('</head>')
      ? stripped.replace('</head>', `${inlineStyle}\n</head>`)
      : `${inlineStyle}\n${stripped}`;
  }

  // Online but base64 embedding couldn't complete all weights: keep <link> so
  // Android WebView renders the exact bold Archivo Black + Poppins Google Fonts.
  if (cssReachable) {
    return html;
  }

  // Offline: strip unreachable Google Fonts <link> so WebView finishes immediately.
  return stripExternalNetworkLinksForNative(html);
}

async function prepareNativeSingleHtml(
  html: string,
  QRCode: QRCodeStatic,
  marginMm = 0,
): Promise<string> {
  const withFonts = await prepareNativeFonts(html);
  const withQr = await preEmbedQrCodes(withFonts, QRCode, 1);
  const withMargins = applyNativePrintMargins(withQr, marginMm);
  return compactNativeHtml(withMargins);
}

function buildWebCombinedHtml(htmlPages: string[]): string {
  if (htmlPages.length === 1) return htmlPages[0];

  const headMatch = htmlPages[0].match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  const headContent = headMatch ? headMatch[1] : '';
  const pages = htmlPages.map((html, index) => {
    const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const body = bodyMatch ? bodyMatch[1].trim() : '';
    const last = index === htmlPages.length - 1;
    return `<div class="page-wrap${last ? ' page-wrap-last' : ''}">${body}</div>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>${headContent}
<style>
  html,body{height:auto!important;min-height:0!important;overflow:visible!important}
  .page-wrap{page-break-after:always;break-after:page}
  .page-wrap-last{page-break-after:auto;break-after:auto}
</style>
</head>
<body>${pages}</body>
</html>`;
}

/**
 * Combine multiple already-prepared native pages into one self-contained HTML
 * document with clean A4 page breaks between every student page (works for
 * single marksheets, combined annual marksheets, and all 4 admit card templates).
 */
function buildNativeCombinedHtml(preparedPages: string[], marginMm: number): string {
  if (preparedPages.length === 1) {
    return compactNativeHtml(applyNativePrintMargins(preparedPages[0], marginMm));
  }

  const headMatch = preparedPages[0].match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  const headContent = headMatch ? headMatch[1] : '';
  const bodies = preparedPages
    .map((html, index) => {
      const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      const body = bodyMatch ? bodyMatch[1].trim() : html;
      const isLast = index === preparedPages.length - 1;
      return `<div class="bulk-page-wrap${isLast ? ' bulk-page-wrap-last' : ''}">${body}</div>`;
    })
    .join('');

  const combined = `<!DOCTYPE html><html lang="en"><head>${headContent}<style id="bulk-native-print-overrides">
  html,body{height:auto!important;min-height:0!important;overflow:visible!important;background:#fff!important;margin:0!important;padding:0!important;}
  @media print{
    html,body{height:auto!important;min-height:0!important;overflow:visible!important;background:#fff!important;margin:0!important;padding:0!important;}
  }
  .bulk-page-wrap{page-break-after:always!important;break-after:page!important;page-break-inside:avoid!important;break-inside:avoid!important;}
  .bulk-page-wrap-last{page-break-after:auto!important;break-after:auto!important;}
  .bulk-page-wrap .page,.bulk-page-wrap .pg{page-break-after:auto!important;break-after:auto!important;}
</style></head><body>${bodies}</body></html>`;

  return compactNativeHtml(applyNativePrintMargins(combined, marginMm));
}

async function mergeNativePdfFiles(pdfUris: string[], outputUri: string): Promise<void> {
  const { PDFDocument } = await import('pdf-lib');
  const merged = await PDFDocument.create();

  for (const uri of pdfUris) {
    let base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const source = await PDFDocument.load(base64ToBytes(base64));
    const pages = await merged.copyPages(source, source.getPageIndices());
    pages.forEach(page => merged.addPage(page));
    base64 = '';
  }

  let mergedBytes = await merged.save();
  const mergedBase64 = bytesToBase64(mergedBytes);
  await FileSystem.writeAsStringAsync(outputUri, mergedBase64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  mergedBytes = new Uint8Array(0);
}

function nativeTempUri(prefix: string, index: number): string {
  const directory = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!directory) throw new Error('Device storage is unavailable for PDF export.');
  const safePrefix = sanitizePdfFilename(prefix, 'doc');
  return `${directory}${safePrefix}-${Date.now()}-${index}.pdf`;
}

async function deleteUris(uris: string[]): Promise<void> {
  await Promise.all(
    uris.map(uri => FileSystem.deleteAsync(uri, { idempotent: true })),
  );
}

const PRINT_JOB_PREFIX = 'school-print-job-';

/**
 * Clean up stale temporary print PDFs from *previous* print sessions.
 * Never delete the current print job URI immediately after Print.printAsync({ uri })
 * because Android's PrintManager reads the file asynchronously after printAsync resolves.
 */
async function cleanupStalePrintJobFiles(): Promise<void> {
  try {
    const dir = FileSystem.cacheDirectory;
    if (!dir) return;
    const entries = await FileSystem.readDirectoryAsync(dir);
    const cutoff = Date.now() - 5 * 60 * 1000;
    const stale = entries.filter(name => {
      if (!name.startsWith(PRINT_JOB_PREFIX) || !name.endsWith('.pdf')) return false;
      const match = name.match(/-(\d+)-\d+\.pdf$/);
      if (!match) return true;
      return Number(match[1]) < cutoff;
    });
    await deleteUris(stale.map(name => `${dir}${name}`));
  } catch {
    // Non-critical cache cleanup
  }
}

const NATIVE_CHUNK_MAX_PAGES = 20;
const NATIVE_CHUNK_MAX_BYTES = 6_000_000;

/**
 * Render bulk HTML pages into a single native PDF quickly and reliably:
 *  - Strips remote font links & embeds pure-JS SVG QR codes (zero network stalls)
 *  - Batches up to 20 pages (or 6 MB HTML) per expo-print call so a typical class
 *    completes in 1 fast WebView print pass instead of 20 sequential WebViews
 *  - Enforces a 35s timeout per chunk so the UI can never hang forever
 *  - Only invokes pdf-lib when multiple chunks are required
 */
async function createNativeBulkPdf(
  source: BulkHtmlPageSource,
  filename: string,
  marginMm: number,
  onProgress?: (completed: number, total: number) => void,
): Promise<string> {
  const qrModule = await import('qrcode');
  const QRCode = (qrModule.default ?? qrModule) as unknown as QRCodeStatic;
  const safeName = sanitizePdfFilename(filename, 'school-documents');
  const chunkPdfUris: string[] = [];
  const tempFiles: string[] = [];
  let finalTempUri: string | null = null;

  try {
    let chunkPages: string[] = [];
    let chunkBytes = 0;
    let renderedCount = 0;

    const flushChunk = async () => {
      if (chunkPages.length === 0) return;
      const combinedChunk = buildNativeCombinedHtml(chunkPages, marginMm);
      const chunkHtml = compactNativeHtml(await prepareNativeFonts(combinedChunk));
      const countInChunk = chunkPages.length;
      chunkPages = [];
      chunkBytes = 0;

      const result = await withTimeout(
        Print.printToFileAsync({ html: chunkHtml }),
        35_000,
        'PDF generation timed out. Please try selecting fewer students at once.',
      );
      chunkPdfUris.push(result.uri);
      renderedCount += countInChunk;
      onProgress?.(renderedCount, source.count);
    };

    for (let index = 0; index < source.count; index += 1) {
      const rawHtml = await source.getPage(index);
      const preparedPage = compactNativeHtml(
        await preEmbedQrCodes(rawHtml, QRCode, 1),
      );
      const pageBytes = preparedPage.length;

      if (
        chunkPages.length > 0 &&
        (chunkPages.length >= NATIVE_CHUNK_MAX_PAGES ||
          chunkBytes + pageBytes > NATIVE_CHUNK_MAX_BYTES)
      ) {
        await flushChunk();
        // Give Android's PrintDocumentAdapter time to tear down before the next chunk.
        await new Promise<void>(resolve => setTimeout(resolve, 150));
      }

      chunkPages.push(preparedPage);
      chunkBytes += pageBytes;
    }

    await flushChunk();

    if (chunkPdfUris.length === 0) {
      throw new Error('No PDF pages were generated.');
    }

    if (chunkPdfUris.length === 1) {
      finalTempUri = chunkPdfUris[0];
      return finalTempUri;
    }

    const mergedUri = nativeTempUri(`${safeName}-merged`, 0);
    tempFiles.push(mergedUri);
    await mergeNativePdfFiles(chunkPdfUris, mergedUri);
    finalTempUri = mergedUri;
    return finalTempUri;
  } catch (error) {
    await deleteUris([...chunkPdfUris, ...tempFiles]);
    throw error;
  } finally {
    await deleteUris(
      [...chunkPdfUris, ...tempFiles].filter(uri => uri !== finalTempUri),
    );
  }
}

/* ─── Public API ──────────────────────────────────────────────────────────── */

/**
 * Convert an HTML document string to a pixel-perfect A4 PDF and trigger an
 * automatic browser download (web) or share-sheet (native).
 *
 * @param html           Full HTML document string.
 * @param filename       Download filename WITHOUT the .pdf extension.
 * @param pageSelector   CSS selector for page container(s). Default: '.page'.
 * @param _qrImgSelector Kept for API compatibility — QR replacement now happens
 *                       in the pre-processing stage on the raw HTML string.
 */
export async function downloadHtmlAsPdf(
  html: string,
  filename: string,
  pageSelector = '.page',
  _qrImgSelector = 'img[alt="QR Code"],img[alt="QR"]',
  triggerDownload = true,
  onSaved?: (filename: string, fileUri: string) => void,
  marginMm = 0,
): Promise<string | null> {
  /* ── Native path ─────────────────────────────────────────────────────── */
  if (Platform.OS !== 'web') {
    console.log('[PDF] Native path — expo-print');
    const qrModule = await import('qrcode');
    const QRCode = (qrModule.default ?? qrModule) as unknown as QRCodeStatic;
    const nativeHtml = await prepareNativeSingleHtml(html, QRCode, marginMm);
    const { uri } = await withTimeout(
      Print.printToFileAsync({ html: nativeHtml }),
      25_000,
      'PDF generation timed out. Please try again.',
    );
    const safeName = sanitizePdfFilename(filename, 'school-marksheet');
    const destUri = `${FileSystem.documentDirectory}${safeName}.pdf`;

    const existingFile = await FileSystem.getInfoAsync(destUri);
    if (existingFile.exists) {
      await FileSystem.deleteAsync(destUri, { idempotent: true });
    }
    await FileSystem.copyAsync({ from: uri, to: destUri });

    if (await Sharing.isAvailableAsync()) {
      try {
        await Sharing.shareAsync(destUri, {
          mimeType: 'application/pdf',
          dialogTitle: `${safeName}.pdf`,
          UTI: 'com.adobe.pdf',
        });
      } catch (shareErr) {
        console.warn('[PDF] shareAsync dismissed or failed:', shareErr);
      }
    }

    if (onSaved) {
      onSaved(`${safeName}.pdf`, destUri);
    } else {
      Alert.alert('PDF Saved', `"${safeName}.pdf" has been saved to your device.`);
    }
    return destUri;
  }

  /* ── Web path ────────────────────────────────────────────────────────── */
  const safeName = filename.replace(/['"\\<>]/g, '').trim();
  console.log('[PDF] ── Starting generation for:', safeName, '──');

  /* Load npm deps */
  const [h2cMod, jspdfMod, qrMod] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
    import('qrcode'),
  ]);
  const html2canvas = (h2cMod.default ?? h2cMod) as Html2CanvasStatic;
  const JsPDF       = (jspdfMod.jsPDF ?? jspdfMod.default) as JsPDFClass;
  const QRCode      = (qrMod.default  ?? qrMod)  as QRCodeStatic;
  console.log('[PDF] Deps loaded');

  /* ── Step 1: Pre-process HTML ──────────────────────────────────────────
     Do this BEFORE creating the iframe so every image is already a data-URL
     when the iframe parses the HTML — zero network requests inside iframe.    */
  let preparedHtml = await preEmbedQrCodes(html, QRCode);
  preparedHtml     = await embedGoogleFonts(preparedHtml);
  const topAlignFinancialReportPages = preparedHtml.includes('class="financial-report"');

  /* ── Step 2: Hidden iframe ─────────────────────────────────────────── */
  // A4 at 96 CSS-px/inch: 210 mm = 794 px wide, 297 mm = 1123 px tall.
  // The iframe must be EXACTLY 794 px wide so the .page/.pg element fills
  // 100 % of the viewport — no centring margin, no white space on the sides.
  // A wider viewport (e.g. 1024 px) leaves ~115 px of white on each side
  // which html2canvas (especially foreignObjectRendering) captures and embeds
  // into the PDF, producing a marksheet that is only ~77 % of page width.
  const A4_PX_W = 794;   // 210 mm × (96 / 25.4) = 793.7 → 794 px
  const A4_PX_H = 1123;  // 297 mm × (96 / 25.4) = 1122.5 → 1123 px

  const iframe = document.createElement('iframe');
  iframe.style.cssText = [
    'position:fixed', 'left:0', 'top:0',
    `width:${A4_PX_W}px`,   // exact A4 width — page element fills 100 %
    // Tall enough to hold any number of pages in its scroll canvas.
    // The visible viewport of the iframe is used by foreignObjectRendering;
    // we scroll to each page element before capture so it sits at top:0.
    'height:20000px',
    'opacity:0', 'pointer-events:none',
    'z-index:-9999', 'border:none',
  ].join(';');
  document.body.appendChild(iframe);

  try {
    /* ── Step 3: Load HTML ─────────────────────────────────────────────── */
    console.log('[PDF] Loading prepared HTML into iframe…');
    await new Promise<void>((resolve, reject) => {
      const tid = setTimeout(() => reject(new Error('iframe load timed out (20 s)')), 20_000);
      iframe.onload = () => { clearTimeout(tid); console.log('[PDF] iframe load event fired'); resolve(); };
      iframe.srcdoc = preparedHtml;
    });

    const iDoc = iframe.contentDocument;
    if (!iDoc) throw new Error('iframe contentDocument is null — possible origin block');

    /* ── Step 3b: Remove body padding so every .page starts at y=0 ──────
       The source HTML has `body { padding: 28px 0 }` for on-screen display.
       During PDF capture we need the page element to sit flush at the top so
       that scrolling to each element puts it exactly at viewport-top:0 with
       no gap, and foreignObjectRendering clips nothing from the header.        */
    const resetStyle = iDoc.createElement('style');
    resetStyle.textContent =
      'html,body{padding:0!important;margin:0!important;background:#ffffff!important;' +
      'height:auto!important;min-height:0!important;overflow:visible!important;}' +
      '.page-wrap{margin-bottom:0!important;}';
    iDoc.head.appendChild(resetStyle);

    /* ── Step 4: Wait for images ───────────────────────────────────────── */
    await waitForImages(iDoc);

    /* ── Step 5: Wait for fonts + layout settle ────────────────────────── */
    try {
      await (iDoc as Document & { fonts: FontFaceSet }).fonts.ready;
      console.log('[PDF] Fonts ready');
    } catch (e) {
      console.warn('[PDF] fonts.ready threw, continuing:', e);
    }
    // Extra time for font rendering, layout shifts, CSS transitions
    await new Promise(r => setTimeout(r, 1200));

    /* ── Step 6: Locate page containers ────────────────────────────────── */
    const pageEls = Array.from(iDoc.querySelectorAll(pageSelector)) as HTMLElement[];
    console.log('[PDF]', pageEls.length, `page element(s) found for "${pageSelector}"`);
    if (pageEls.length === 0) {
      const available = Array.from(iDoc.querySelectorAll('[class]'))
        .slice(0, 12).map(el => (el as HTMLElement).className).join(', ');
      throw new Error(
        `No element matched selector "${pageSelector}".\nAvailable classes: ${available}`,
      );
    }

    /* ── Step 7: Capture + build PDF ───────────────────────────────────── */
    const pdf    = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const A4_W   = 210;
    const A4_H   = 297;
    const SCALE  = 3; // ≈288 DPI (A4 at 96 CSS-px/in → 794px × 3 = 2382px canvas)

    for (let i = 0; i < pageEls.length; i++) {
      const el = pageEls[i];

      /* ── Scroll the iframe so this page element sits at the very top ──────
         This guarantees foreignObjectRendering sees the element at viewport
         y=0 with no negative offset, no body-padding gap, and no scroll drift.
         We use el.offsetTop (absolute position in document after padding reset)
         so every page — including pages 2, 3, … — is captured from the top.  */
      const iWin = iframe.contentWindow;
      if (iWin) {
        iWin.scrollTo({ top: el.offsetTop, left: 0, behavior: 'instant' as ScrollBehavior });
        // Small settle delay so layout, sticky elements and fonts re-render
        // at the new scroll position before html2canvas reads the DOM.
        await new Promise(r => setTimeout(r, 150));
      }

      /* offsetWidth/offsetHeight includes the border (5 px each side on .page).
         scrollWidth EXCLUDES the border — using it would clip the right + bottom edge. */
      const elW = el.offsetWidth  || 794;
      const elH = el.offsetHeight || 1123;

      console.log(
        `[PDF] Page ${i + 1}/${pageEls.length}:`,
        `<${el.tagName.toLowerCase()}${el.id ? '#'+el.id : ''}${el.className ? '.'+el.className.split(' ').join('.') : ''}>`,
        `${elW}×${elH}px  scale:${SCALE}`,
      );

      const captureOpts: Record<string, unknown> = {
        scale             : SCALE,
        useCORS           : true,
        allowTaint        : false,
        logging           : false,
        backgroundColor   : '#ffffff',
        width             : elW,   // ← offsetWidth: includes border
        height            : elH,   // ← offsetHeight: includes border
        // windowWidth must match the actual iframe width (794 px = A4 at 96 dpi).
        // A mismatch (e.g. 1024) makes foreignObjectRendering centre the .page
        // element with side margins, so the crop rect is offset and the header
        // gets clipped from the top/left.
        windowWidth       : A4_PX_W,
        // windowHeight = element height; tells html2canvas the render surface
        // height so it doesn't over-clip the bottom of tall pages.
        windowHeight      : elH,
        imageTimeout      : 12_000,
        // foreignObjectRendering:true uses the REAL browser CSS engine →
        // exact rendering of fonts, gradients, box-shadow, border-radius, etc.
        foreignObjectRendering: true,
      };

      let canvas = await html2canvas(el, captureOpts);
      console.log(`[PDF] Canvas ${i + 1}: ${canvas.width}×${canvas.height}px`);

      // Safety net: if foreignObjectRendering produced a blank white canvas
      // (known bug in some Chromium versions), retry without it.
      if (isCanvasBlank(canvas)) {
        console.warn('[PDF] Canvas appears blank — retrying with foreignObjectRendering:false');
        canvas = await html2canvas(el, {
          ...captureOpts,
          foreignObjectRendering: false,
          allowTaint            : true,
          useCORS               : false,
        });
        console.log(`[PDF] Fallback canvas: ${canvas.width}×${canvas.height}px`);
      }

      if (i > 0) pdf.addPage();

      // PNG preserves colours perfectly; no JPEG compression artefacts on text/borders.
      const imgData = canvas.toDataURL('image/png');
      // Preserve the captured image's natural aspect ratio so the content is never
      // squished or stretched. Center the result on the A4 page — equal margins on all sides.
      const m        = marginMm;
      const maxImgW  = A4_W - 2 * m;          // 194 mm (for m=8)
      const maxImgH  = A4_H - 2 * m;          // 281 mm
      const srcAspect = elH / elW;             // e.g. 1123/794 ≈ 1.414 for A4
      // Scale to fill width; if that would exceed max height, scale to fill height instead.
      let imgW = maxImgW;
      let imgH = imgW * srcAspect;
      if (imgH > maxImgH) { imgH = maxImgH; imgW = imgH / srcAspect; }
      // Financial report continuation pages are intentionally shorter than A4.
      // Top-align them so the next report page does not appear to have a large
      // blank padding block above its header. Other document types retain the
      // existing centered placement.
      const imgX = (A4_W - imgW) / 2;
      const imgY = topAlignFinancialReportPages ? m : (A4_H - imgH) / 2;
      pdf.addImage(imgData, 'PNG', imgX, imgY, imgW, imgH);
    }

    console.log('[PDF] Saving:', `${safeName}.pdf`);
    return downloadPdfBlob(pdf, `${safeName}.pdf`, triggerDownload);
    console.log('[PDF] Done ✓');

  } catch (err) {
    console.error('[PDF] Generation failed:', err);
    throw err; // caller shows the actual message in an Alert
  } finally {
    // Always clean up the hidden iframe
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  }
}

/**
 * Generate a multi-page PDF from an array of individual HTML document strings,
 * one per student / record.  Each page is rendered in its own fresh iframe so
 * that QR codes, the Academic Session badge, the school logo, fonts, and every
 * header element are fully loaded before capture — eliminating the blank-header
 * problem that occurs when all pages share a single DOM.
 *
 * Strategy per page:
 *  1. Pre-embed QR codes (client-side, unique per student).
 *  2. Inject pre-fetched Google Font CSS (fetched once from the first page).
 *  3. Load the prepared HTML into a fresh hidden same-origin srcdoc iframe.
 *  4. Inject a body-padding reset so the .page sits flush at y=0.
 *  5. await all <img> complete + document.fonts.ready + 1.2 s settle.
 *  6. Scroll iframe to el.offsetTop so element is at viewport-top.
 *  7. html2canvas capture at scale 3 (≈288 DPI), windowWidth=794.
 *  8. Blank-canvas safety retry without foreignObjectRendering.
 *  9. Add PNG to jsPDF, destroy iframe, proceed to next page.
 *
 * @param htmlPages    Array of full HTML document strings, one per student.
 * @param filename     Download filename WITHOUT the .pdf extension.
 * @param pageSelector CSS selector for the page container. Default: '.page'.
 */
export async function downloadMultipleHtmlsAsPdf(
  htmlPages: string[] | BulkHtmlPageSource,
  filename: string,
  pageSelector = '.page',
  triggerDownload = true,
  onSaved?: (filename: string, fileUri: string) => void,
  marginMm = 0,
  onProgress?: (completed: number, total: number) => void,
): Promise<string | null> {
  const source: BulkHtmlPageSource = Array.isArray(htmlPages)
    ? { count: htmlPages.length, getPage: index => htmlPages[index] }
    : htmlPages;
  if (source.count === 0) return null;

  /* ── Native path: delegate to expo-print ──────────────────────────────── */
  if (Platform.OS !== 'web') {
    console.log('[PDF] Native bulk path — expo-print');
    const safeName = sanitizePdfFilename(filename, 'school-documents');
    const destUri = `${FileSystem.documentDirectory}${safeName}.pdf`;
    const generatedUri = await createNativeBulkPdf(source, safeName, marginMm, onProgress);
    try {
      const existingFile = await FileSystem.getInfoAsync(destUri);
      if (existingFile.exists) await FileSystem.deleteAsync(destUri, { idempotent: true });
      await FileSystem.copyAsync({ from: generatedUri, to: destUri });

      if (await Sharing.isAvailableAsync()) {
        try {
          await Sharing.shareAsync(destUri, {
            mimeType: 'application/pdf',
            dialogTitle: `${safeName}.pdf`,
            UTI: 'com.adobe.pdf',
          });
        } catch { /* ignored */ }
      }

      if (onSaved) {
        onSaved(`${safeName}.pdf`, destUri);
      } else {
        Alert.alert('PDF Saved', `"${safeName}.pdf" has been saved to your device.`);
      }
      return destUri;
    } finally {
      await FileSystem.deleteAsync(generatedUri, { idempotent: true });
    }
  }

  /* ── Single page: reuse the existing single-page pipeline ─────────────── */
  if (source.count === 1) {
    return downloadHtmlAsPdf(
      await source.getPage(0),
      filename,
      pageSelector,
      'img[alt="QR Code"],img[alt="QR"]',
      triggerDownload,
      onSaved,
      marginMm,
    );
  }

  const safeName = filename.replace(/['"\\<>]/g, '').trim();
  console.log('[PDF] ── Bulk generation:', safeName, `(${source.count} pages) ──`);
  const firstPage = await source.getPage(0);

  /* ── Load deps once ───────────────────────────────────────────────────── */
  const [h2cMod, jspdfMod, qrMod] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
    import('qrcode'),
  ]);
  const html2canvas = (h2cMod.default ?? h2cMod) as Html2CanvasStatic;
  const JsPDF       = (jspdfMod.jsPDF ?? jspdfMod.default) as JsPDFClass;
  const QRCode      = (qrMod.default  ?? qrMod)  as QRCodeStatic;
  console.log('[PDF] Deps loaded');

  /* ── Fetch & embed Google Fonts once (all pages share identical fonts) ── */
  console.log('[PDF] Pre-fetching Google Fonts from first page…');
  const firstWithFonts = await embedGoogleFonts(firstPage);
  // Extract just the injected <style>…</style> block so we can reuse it
  const fontStyleMatch = firstWithFonts.match(
    /<style>\s*\/\* ─── Embedded Google Fonts[\s\S]*?<\/style>/,
  );
  const cachedFontStyle: string | null = fontStyleMatch ? fontStyleMatch[0] : null;
  console.log('[PDF] Fonts pre-fetched:', cachedFontStyle ? 'ok' : 'skipped (will embed per-page)');

  /* ── Helper: prepare one page's HTML (QR + fonts) ────────────────────── */
  async function prepareSinglePage(html: string): Promise<string> {
    // 1. Embed this student's unique QR code as a data-URL
    let prepared = await preEmbedQrCodes(html, QRCode);

    // 2. Inject fonts — use cached CSS to avoid re-fetching for every student
    if (cachedFontStyle) {
      prepared = prepared
        .replace(/<link[^>]+fonts\.googleapis\.com[^>]*>/gi, '')
        .replace(/<link[^>]+rel="preconnect"[^>]+>/gi, '');
      prepared = prepared.replace('</head>', `${cachedFontStyle}\n</head>`);
    } else {
      prepared = await embedGoogleFonts(prepared);
    }
    return prepared;
  }

  /* ── Helper: render one prepared HTML string → canvas ────────────────── */
  const A4_PX_W = 794;
  const A4_PX_H = 1123;
  // A 3× PNG per page keeps excellent quality for a single sheet but can
  // exhaust Chromium's canvas memory when six or more pages are combined.
  // 2× JPEG keeps text sharp while reducing peak memory substantially.
  const SCALE   = 2;
  const JPEG_QUALITY = 0.92;

  async function capturePageCanvas(preparedHtml: string, pageNum: number): Promise<HTMLCanvasElement> {
    const iframe = document.createElement('iframe');
    iframe.style.cssText = [
      'position:fixed', 'left:0', 'top:0',
      `width:${A4_PX_W}px`,
      'height:20000px',           // tall so all content renders in the scroll canvas
      'opacity:0', 'pointer-events:none',
      'z-index:-9999', 'border:none',
    ].join(';');
    document.body.appendChild(iframe);

    try {
      /* Load HTML into fresh iframe */
      await new Promise<void>((resolve, reject) => {
        const tid = setTimeout(
          () => reject(new Error(`iframe load timed out (page ${pageNum})`)),
          20_000,
        );
        iframe.onload = () => { clearTimeout(tid); resolve(); };
        iframe.srcdoc = preparedHtml;
      });

      const iDoc = iframe.contentDocument;
      if (!iDoc) throw new Error(`iframe contentDocument is null (page ${pageNum})`);

      /* Remove body padding so .page sits at y=0 with no gap above the header */
      const resetStyle = iDoc.createElement('style');
      resetStyle.textContent =
        'html,body{padding:0!important;margin:0!important;background:#ffffff!important;' +
        'height:auto!important;min-height:0!important;overflow:visible!important;}' +
        '.page-wrap{margin-bottom:0!important;}';
      iDoc.head.appendChild(resetStyle);

      /* Wait for all <img> elements (logo, QR, crest SVG converted images) */
      await waitForImages(iDoc);

      /* Wait for fonts */
      try {
        await (iDoc as Document & { fonts: FontFaceSet }).fonts.ready;
        console.log(`[PDF] Page ${pageNum}: fonts ready`);
      } catch (e) {
        console.warn(`[PDF] Page ${pageNum}: fonts.ready threw, continuing:`, e);
      }

      /* Extra settle for font rendering, layout shifts, CSS transitions */
      await new Promise(r => setTimeout(r, 1200));

      /* Find the .page container */
      const el = iDoc.querySelector(pageSelector) as HTMLElement | null;
      if (!el) {
        const avail = Array.from(iDoc.querySelectorAll('[class]'))
          .slice(0, 12).map(e => (e as HTMLElement).className).join(', ');
        throw new Error(
          `Page ${pageNum}: no element matched "${pageSelector}". Classes: ${avail}`,
        );
      }

      /* Scroll element to viewport top — eliminates any body-padding offset */
      const iWin = iframe.contentWindow;
      if (iWin) {
        iWin.scrollTo({ top: el.offsetTop, left: 0, behavior: 'instant' as ScrollBehavior });
        await new Promise(r => setTimeout(r, 150));
      }

      const elW = el.offsetWidth  || A4_PX_W;
      const elH = el.offsetHeight || A4_PX_H;
      console.log(`[PDF] Page ${pageNum}: capturing ${elW}×${elH}px at scale ${SCALE}`);

      const captureOpts: Record<string, unknown> = {
        scale                : SCALE,
        useCORS              : true,
        allowTaint           : false,
        logging              : false,
        backgroundColor      : '#ffffff',
        width                : elW,
        height               : elH,
        windowWidth          : A4_PX_W,  // must match iframe width exactly
        windowHeight         : elH,
        imageTimeout         : 12_000,
        foreignObjectRendering: true,
      };

      let canvas = await html2canvas(el, captureOpts);
      console.log(`[PDF] Page ${pageNum}: canvas ${canvas.width}×${canvas.height}px`);

      /* Blank-canvas safety net (known foreignObject bug in some Chromium builds) */
      if (isCanvasBlank(canvas)) {
        console.warn(`[PDF] Page ${pageNum}: blank canvas — retrying without foreignObjectRendering`);
        canvas = await html2canvas(el, {
          ...captureOpts,
          foreignObjectRendering: false,
          allowTaint            : true,
          useCORS               : false,
        });
        console.log(`[PDF] Page ${pageNum}: fallback canvas ${canvas.width}×${canvas.height}px`);
      }

      return canvas;

    } finally {
      /* Always remove the iframe — even on error — to avoid DOM leaks */
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }
  }

  /* ── Build PDF page-by-page ───────────────────────────────────────────── */
  const A4_W = 210;
  const A4_H = 297;
  const pdf  = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });

  for (let i = 0; i < source.count; i++) {
    console.log(`[PDF] ── Page ${i + 1}/${source.count} ──`);

    const pageHtml = i === 0 ? firstPage : await source.getPage(i);
    const preparedHtml = await prepareSinglePage(pageHtml);
    const canvas       = await capturePageCanvas(preparedHtml, i + 1);

    if (i > 0) pdf.addPage();
    const m         = marginMm;
    const maxImgW   = A4_W - 2 * m;
    const maxImgH   = A4_H - 2 * m;
    const srcAspect = canvas.height / canvas.width;
    let imgW = maxImgW;
    let imgH = imgW * srcAspect;
    if (imgH > maxImgH) { imgH = maxImgH; imgW = imgH / srcAspect; }
    const imgX = (A4_W - imgW) / 2;
    const imgY = (A4_H - imgH) / 2;
    const imageData = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    pdf.addImage(imageData, 'JPEG', imgX, imgY, imgW, imgH);
    // Release the backing pixel buffer before the next student's capture.
    canvas.width = 0;
    canvas.height = 0;
    console.log(`[PDF] Page ${i + 1} added to PDF ✓`);
  }

  console.log('[PDF] Saving:', `${safeName}.pdf`);
  return downloadPdfBlob(pdf, `${safeName}.pdf`, triggerDownload);
}

/**
 * Generate a native bulk PDF with the same bounded-memory pipeline used by
 * downloads, then open the system print dialog for the finished file.
 *
 * Keeping this separate from printHtml is important: Print.printAsync({ html })
 * would ask Android to layout the entire class again in one renderer process.
 */
function isUserCancelledError(err: unknown): boolean {
  const msg = String((err as { message?: string } | null)?.message ?? '').toLowerCase();
  return msg.includes('cancel') || msg.includes('did not complete');
}

/**
 * Open the native system print dialog for a generated PDF file, keeping the file
 * alive while Android's asynchronous PrintManager reads it. If the system print
 * spooler is unavailable or fails, falls back to the share/open PDF sheet so the
 * user can still print via any installed printer service.
 */
async function openNativePrintForPdfUri(pdfUri: string, dialogTitle: string): Promise<void> {
  await cleanupStalePrintJobFiles();
  const persistentUri = nativeTempUri(PRINT_JOB_PREFIX, 0);
  await FileSystem.copyAsync({ from: pdfUri, to: persistentUri });
  await FileSystem.deleteAsync(pdfUri, { idempotent: true });

  try {
    await Print.printAsync({ uri: persistentUri });
    return;
  } catch (err) {
    if (isUserCancelledError(err)) return;
    console.warn('[PDF] Print.printAsync({ uri }) failed, trying share sheet fallback:', err);
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(persistentUri, {
      mimeType: 'application/pdf',
      dialogTitle: dialogTitle || 'Print PDF',
      UTI: 'com.adobe.pdf',
    });
    return;
  }
  throw new Error('Could not open the print dialog on this device.');
}

export async function printMultipleHtmlsAsPdf(
  htmlPages: string[] | BulkHtmlPageSource,
  filename: string,
  marginMm = 0,
  onProgress?: (completed: number, total: number) => void,
): Promise<void> {
  const source: BulkHtmlPageSource = Array.isArray(htmlPages)
    ? { count: htmlPages.length, getPage: index => htmlPages[index] }
    : htmlPages;
  if (source.count === 0) return;

  if (Platform.OS === 'web') {
    const pages = await Promise.all(
      Array.from({ length: source.count }, (_, index) => source.getPage(index)),
    );
    await printHtml(buildWebCombinedHtml(pages), filename, marginMm);
    return;
  }

  // Fast path: for small-to-medium classes (up to 20 pages within 6 MB), open the
  // Android/iOS print dialog directly from a single offline-safe combined HTML
  // document. If HTML printing fails or the class exceeds 1 chunk, generate a
  // persistent PDF and print via URI (never deleting the file while printing).
  if (source.count <= NATIVE_CHUNK_MAX_PAGES) {
    const qrModule = await import('qrcode');
    const QRCode = (qrModule.default ?? qrModule) as unknown as QRCodeStatic;
    const preparedPages: string[] = [];
    let totalBytes = 0;
    let fitsSingleHtml = true;

    for (let index = 0; index < source.count; index += 1) {
      const rawHtml = await source.getPage(index);
      const prepared = compactNativeHtml(await preEmbedQrCodes(rawHtml, QRCode, 1));
      totalBytes += prepared.length;
      if (totalBytes > NATIVE_CHUNK_MAX_BYTES) {
        fitsSingleHtml = false;
        break;
      }
      preparedPages.push(prepared);
    }

    if (fitsSingleHtml && preparedPages.length === source.count) {
      const combinedHtml = compactNativeHtml(
        await prepareNativeFonts(buildNativeCombinedHtml(preparedPages, marginMm)),
      );
      onProgress?.(source.count, source.count);
      try {
        await withTimeout(
          Print.printAsync({ html: combinedHtml }),
          25_000,
          'Print dialog timed out.',
        );
        return;
      } catch (err) {
        if (isUserCancelledError(err)) return;
        console.warn('[PDF] Direct bulk Print.printAsync({ html }) failed, falling back to PDF print:', err);
      }
    }
  }

  const generatedUri = await createNativeBulkPdf(source, filename, marginMm, onProgress);
  await openNativePrintForPdfUri(generatedUri, `${sanitizePdfFilename(filename, 'Documents')}.pdf`);
}

/** Open the system print dialog for a single HTML document string. */
export async function printHtml(
  html: string,
  filename = 'Document',
  marginMm = 0,
): Promise<void> {
  const qrModule = await import('qrcode');
  const QRCode = (qrModule.default ?? qrModule) as unknown as QRCodeStatic;

  if (Platform.OS === 'web') {
    const preparedHtml = await preEmbedQrCodes(html, QRCode, 3);
    const w = window.open('', '_blank');
    if (w) {
      w.document.write(preparedHtml);
      w.document.close();
      w.print();
    }
    return;
  }

  const effectiveMargin = marginMm > 0 ? marginMm : html.includes('combined-page') ? 8 : 0;
  const printableHtml = await prepareNativeSingleHtml(html, QRCode, effectiveMargin);

  try {
    await withTimeout(
      Print.printAsync({ html: printableHtml }),
      25_000,
      'Print dialog timed out.',
    );
    return;
  } catch (err) {
    if (isUserCancelledError(err)) return;
    console.warn('[PDF] Print.printAsync({ html }) failed, trying PDF file print fallback:', err);
  }

  const { uri } = await withTimeout(
    Print.printToFileAsync({ html: printableHtml }),
    25_000,
    'Could not prepare document for printing.',
  );
  await openNativePrintForPdfUri(uri, `${sanitizePdfFilename(filename, 'Document')}.pdf`);
}
