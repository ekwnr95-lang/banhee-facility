import { renderPdfBytesToImage } from './pdf-renderer.js';

export function formatDateObj(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function dateISO(offsetDays = 0) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return formatDateObj(d);
}

export function addMonthsISO(isoStr, months) {
  const base = isoStr ? new Date(isoStr + 'T00:00:00') : new Date();
  if (Number.isNaN(base.getTime())) return dateISO((Number(months) || 1) * 30);
  const origDay = base.getDate();
  base.setDate(1);
  base.setMonth(base.getMonth() + (Number(months) || 1));
  const maxDay = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  base.setDate(Math.min(origDay, maxDay));
  return formatDateObj(base);
}

export function diffDays(targetIso) {
  if (!targetIso) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const t = new Date(targetIso + 'T00:00:00');
  if (Number.isNaN(t.getTime())) return null;
  return Math.round((t.getTime() - now.getTime()) / 86400000);
}

export function formatDday(days) {
  if (days === null) return '-';
  if (days === 0) return 'D-Day';
  if (days > 0) return `D-${days}`;
  return `D+${Math.abs(days)} 초과`;
}

export function formatStamp(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function escapeHtml(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function sortLogs(logs) {
  if (!Array.isArray(logs)) return [];
  return logs.slice().sort((a, b) => {
    const da = String(a.date || '');
    const db = String(b.date || '');
    if (da !== db) return db.localeCompare(da);
    return String(b.id || '').localeCompare(String(a.id || ''));
  });
}

export function getUrgentPart(eq) {
  if (!eq.parts || !eq.parts.length) return null;
  let best = null;
  let bestDays = Infinity;
  eq.parts.forEach(p => {
    const d = diffDays(p.nextDate);
    if (d !== null && d < bestDays) {
      bestDays = d;
      best = { ...p, days: d };
    }
  });
  return best;
}

function drawToJpegDataUrl(source, srcW, srcH, maxDim, quality) {
  let w = srcW;
  let h = srcH;
  if (w > maxDim || h > maxDim) {
    if (w >= h) { h = Math.round(h * (maxDim / w)); w = maxDim; }
    else { w = Math.round(w * (maxDim / h)); h = maxDim; }
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, w);
  canvas.height = Math.max(1, h);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('파일 읽기 실패'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

export async function compressImageFile(file, maxDim = 960, quality = 0.76) {
  // 1순위: createImageBitmap (모바일 고화질 사진 저메모리 디코딩 + EXIF 회전 자동 보정)
  if (typeof window.createImageBitmap === 'function') {
    try {
      const bitmap = await window.createImageBitmap(file);
      try {
        return drawToJpegDataUrl(bitmap, bitmap.width, bitmap.height, maxDim, quality);
      } finally {
        if (typeof bitmap.close === 'function') bitmap.close();
      }
    } catch (_) {}
  }

  // 2순위: ObjectURL -> Image -> Canvas (DataURL보다 메모리 절약)
  try {
    const objUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('이미지 디코딩 실패'));
        el.src = objUrl;
      });
      return drawToJpegDataUrl(img, img.naturalWidth || img.width, img.naturalHeight || img.height, maxDim, quality);
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch (_) {}

  // 3순위: HEIC/HEIF 등 브라우저 캔버스 미지원 포맷은 원본 DataURL 그대로 반환 (Gemini API는 HEIC/HEIF 직접 지원)
  if (file.size <= 12 * 1024 * 1024) {
    const rawUrl = await readFileAsDataUrl(file);
    if (rawUrl.startsWith('data:')) {
      // 일부 기기에서 MIME 타입이 빈 경우 확장자 기반 보정
      if (rawUrl.startsWith('data:application/octet-stream;base64,') || rawUrl.startsWith('data:;base64,')) {
        const ext = (file.name || '').split('.').pop().toLowerCase();
        const mime = ext === 'heic' ? 'image/heic' : ext === 'heif' ? 'image/heif' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
        const b64 = rawUrl.slice(rawUrl.indexOf(',') + 1);
        return `data:${mime};base64,${b64}`;
      }
      return rawUrl;
    }
  }

  throw new Error(`지원하지 않는 이미지 형식 또는 용량 초과 (${file.type || file.name}, ${Math.round(file.size / 1024)}KB)`);
}

export async function readDocumentOrImageFile(file, maxImgDim = 1800, quality = 0.85, pageNum = 1) {
  if (!file) throw new Error('파일이 선택되지 않았습니다.');
  const name = file.name || '';
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(name);
  if (isPdf) {
    if (file.size > 25 * 1024 * 1024) {
      throw new Error(`PDF 용량이 너무 큽니다 (${Math.round(file.size / 1024 / 1024)}MB). 25MB 이하 PDF를 사용해 주세요.`);
    }
    const [dataUrl, rawBuf] = await Promise.all([
      readFileAsDataUrl(file),
      typeof file.arrayBuffer === 'function' ? file.arrayBuffer() : Promise.resolve(null)
    ]);
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const pdfDataUrl = `data:application/pdf;base64,${b64}`;
    let previewImageUrl = '';
    let pageCount = 1;
    if (rawBuf) {
      try {
        const rendered = await renderPdfBytesToImage(new Uint8Array(rawBuf), {
          pageNum,
          maxDim: Math.max(maxImgDim, 1900),
          quality: Math.max(quality, 0.86)
        });
        previewImageUrl = rendered.previewImageUrl || '';
        pageCount = rendered.pageCount || 1;
      } catch (err) {
        console.warn('PDF preview rasterization fallback:', err);
      }
    }
    return {
      isPdf: true,
      fileName: name,
      mimeType: 'application/pdf',
      dataUrl: pdfDataUrl,
      previewImageUrl,
      pageCount,
      pageNum: Math.max(1, Math.min(pageCount, Number(pageNum) || 1))
    };
  }
  const compressed = await compressImageFile(file, maxImgDim, quality);
  return {
    isPdf: false,
    fileName: name,
    mimeType: 'image/jpeg',
    dataUrl: compressed,
    previewImageUrl: compressed,
    pageCount: 1,
    pageNum: 1
  };
}

export function triggerDownload(blob, filename) {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    if (a.remove) a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 1000);
  } catch (e) {
    const reader = new FileReader();
    reader.onload = () => {
      const a = document.createElement('a');
      a.href = reader.result;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      if (a.remove) a.remove();
    };
    reader.readAsDataURL(blob);
  }
}

export function csvEscape(val) {
  const s = String(val === null || val === undefined ? '' : val);
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ',') { row.push(field); field = ''; }
      else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (ch === '\r') {
        if (clean[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(cell => cell.trim() !== ''));
}
