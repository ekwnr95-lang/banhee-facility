// Browser-native, 100% offline PDF -> High-Resolution Image renderer powered by bundled PDF.js.
// Used so PDF architectural & as-built mechanical drawings render crisply inside SVG maps & previews.

let pdfjsLibPromise = null;

export function isRenderableImageUrl(url) {
  if (typeof url !== 'string') return false;
  const s = url.trim();
  if (!s) return false;
  if (s.startsWith('data:image/')) return true;
  if (s.startsWith('blob:') || s.startsWith('http://') || s.startsWith('https://') || s.startsWith('./') || s.startsWith('/')) {
    return !/\.pdf(\?|#|$)/i.test(s);
  }
  return false;
}

export function isPdfDataUrl(url) {
  return typeof url === 'string' && /^data:application\/pdf/i.test(url.trim());
}

async function loadPdfJs() {
  if (pdfjsLibPromise) return pdfjsLibPromise;
  pdfjsLibPromise = (async () => {
    const mod = await import('../vendor/pdfjs/pdf.min.mjs');
    const workerUrl = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
    if (mod.GlobalWorkerOptions) {
      mod.GlobalWorkerOptions.workerSrc = workerUrl;
    }
    return mod;
  })().catch(err => {
    pdfjsLibPromise = null;
    throw err;
  });
  return pdfjsLibPromise;
}

function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * PDF 바이너리(Uint8Array/ArrayBuffer)의 지정 페이지를 고해상도 JPEG DataURL로 렌더링합니다.
 */
export async function renderPdfBytesToImage(rawBytes, { pageNum = 1, maxDim = 2000, quality = 0.88 } = {}) {
  if (typeof document === 'undefined') {
    return { previewImageUrl: '', pageCount: 0, pageNum: 1, width: 0, height: 0 };
  }
  const bytes = rawBytes instanceof Uint8Array ? rawBytes.slice() : new Uint8Array(rawBytes);
  if (!bytes || !bytes.length) {
    throw new Error('PDF 데이터가 비어 있습니다.');
  }

  const pdfjsLib = await loadPdfJs();
  const cMapUrl = new URL('../vendor/pdfjs/cmaps/', import.meta.url).href;
  const standardFontDataUrl = new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href;

  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    cMapUrl,
    cMapPacked: true,
    standardFontDataUrl,
    useSystemFonts: true,
    isEvalSupported: false
  });

  const pdfDoc = await loadingTask.promise;
  try {
    const pageCount = pdfDoc.numPages || 1;
    const safePage = Math.max(1, Math.min(pageCount, Number(pageNum) || 1));
    const page = await pdfDoc.getPage(safePage);
    try {
      const baseViewport = page.getViewport({ scale: 1 });
      const longest = Math.max(baseViewport.width || 1, baseViewport.height || 1);
      const targetMax = Math.max(800, Math.min(2400, Number(maxDim) || 2000));
      const scale = Math.max(0.5, Math.min(4, targetMax / longest));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport, background: '#ffffff' }).promise;
      const previewImageUrl = canvas.toDataURL('image/jpeg', quality);
      return {
        previewImageUrl,
        pageCount,
        pageNum: safePage,
        width: canvas.width,
        height: canvas.height
      };
    } finally {
      if (typeof page.cleanup === 'function') page.cleanup();
    }
  } finally {
    if (typeof pdfDoc.destroy === 'function') await pdfDoc.destroy();
  }
}

export async function renderPdfFileToImage(file, options = {}) {
  const buf = await file.arrayBuffer();
  return renderPdfBytesToImage(new Uint8Array(buf), options);
}

export async function renderPdfDataUrlToImage(dataUrl, options = {}) {
  if (!isPdfDataUrl(dataUrl)) {
    throw new Error('유효한 PDF DataURL이 아닙니다.');
  }
  const idx = dataUrl.indexOf(',');
  if (idx < 0) throw new Error('PDF Base64 본문이 없습니다.');
  const bytes = base64ToUint8Array(dataUrl.slice(idx + 1));
  return renderPdfBytesToImage(bytes, options);
}
