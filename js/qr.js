// Pure JS Offline QR Code SVG Generator (ISO/IEC 18004, Byte Mode, ECC Level M, Versions 1-10)

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecLen) {
  let poly = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    for (let j = 0; j < ecLen - 1; j++) res[j] = res[j + 1];
    res[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) {
      res[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return res;
}

// Level M specifications for versions 1..10: [totalDataCodewords, ecPerBlock, [[count, dataPerBlock], ...]]
const VERSION_M = [
  null,
  { cap: 16,  ec: 10, blocks: [[1, 16]], align: [] },
  { cap: 28,  ec: 16, blocks: [[1, 28]], align: [6, 18] },
  { cap: 44,  ec: 26, blocks: [[1, 44]], align: [6, 22] },
  { cap: 64,  ec: 18, blocks: [[2, 32]], align: [6, 26] },
  { cap: 86,  ec: 24, blocks: [[2, 43]], align: [6, 30] },
  { cap: 108, ec: 16, blocks: [[4, 27]], align: [6, 34] },
  { cap: 124, ec: 18, blocks: [[4, 31]], align: [6, 22, 38], verBits: 0x07c94 },
  { cap: 154, ec: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42], verBits: 0x085bc },
  { cap: 182, ec: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46], verBits: 0x09a99 },
  { cap: 216, ec: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50], verBits: 0x0a4d3 }
];

function computeFormatBits(mask) {
  // ECC Level M = 00 (0)
  const data = (0 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text));
  let ver = -1;
  for (let v = 1; v <= 10; v++) {
    const countBits = v <= 9 ? 8 : 16;
    const neededBytes = Math.ceil((4 + countBits + bytes.length * 8) / 8);
    if (neededBytes <= VERSION_M[v].cap) { ver = v; break; }
  }
  if (ver === -1) throw new Error('QR 데이터가 너무 깁니다.');

  const spec = VERSION_M[ver];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  // Byte mode indicator (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, ver <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = spec.cap * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    codewords.push(val);
  }
  const pads = [0xec, 0x11];
  let pi = 0;
  while (codewords.length < spec.cap) {
    codewords.push(pads[pi++ % 2]);
  }

  // Split into blocks and generate ECC
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, len] of spec.blocks) {
    for (let b = 0; b < count; b++) {
      const slice = codewords.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(Array.from(rsEncode(slice, spec.ec)));
    }
  }

  // Interleave
  const finalBytes = [];
  const maxDataLen = Math.max(...dataBlocks.map(b => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) if (i < blk.length) finalBytes.push(blk[i]);
  }
  for (let i = 0; i < spec.ec; i++) {
    for (const blk of ecBlocks) finalBytes.push(blk[i]);
  }

  // Build matrix
  const size = ver * 4 + 17;
  const mat = Array.from({ length: size }, () => new Int8Array(size)); // 0 empty, 1 dark, -1 light
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    mat[r][c] = dark ? 1 : -1;
    isFunc[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inOuter && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        );
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = spec.align;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const r0 = centers[i];
      const c0 = centers[j];
      if ((i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(r0 + dr, c0 + dc, dark);
        }
      }
    }
  }

  // Reserve format info + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) { setFunc(8, i, false); setFunc(i, 8, false); }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    if (i < 7) setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // Version info (V7+)
  if (spec.verBits) {
    for (let i = 0; i < 18; i++) {
      const bit = Boolean((spec.verBits >> i) & 1);
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Place data bits (zigzag)
  const bitStream = [];
  for (const byte of finalBytes) {
    for (let i = 7; i >= 0; i--) bitStream.push((byte >> i) & 1);
  }
  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? (size - 1 - vert) : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunc[r][c]) {
          const bit = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
          mat[r][c] = bit ? 1 : -1;
        }
      }
    }
    upward = !upward;
  }

  // Choose best mask (0..7)
  const maskPred = [
    (r, c) => (r + c) % 2 === 0,
    (r, c) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2 + (r * c) % 3) === 0,
    (r, c) => (((r * c) % 2 + (r * c) % 3) % 2) === 0,
    (r, c) => (((r + c) % 2 + (r * c) % 3) % 2) === 0
  ];

  let bestMask = 0;
  let bestScore = Infinity;
  let bestMat = null;

  for (let m = 0; m < 8; m++) {
    const cand = mat.map(row => Int8Array.from(row));
    const pred = maskPred[m];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && pred(r, c)) cand[r][c] = -cand[r][c];
      }
    }
    const fmt = computeFormatBits(m);
    for (let i = 0; i < 6; i++) cand[i][8] = ((fmt >> i) & 1) ? 1 : -1;
    cand[7][8] = ((fmt >> 6) & 1) ? 1 : -1;
    cand[8][8] = ((fmt >> 7) & 1) ? 1 : -1;
    cand[8][7] = ((fmt >> 8) & 1) ? 1 : -1;
    for (let i = 9; i < 15; i++) cand[8][14 - i] = ((fmt >> i) & 1) ? 1 : -1;
    for (let i = 0; i < 8; i++) cand[8][size - 1 - i] = ((fmt >> i) & 1) ? 1 : -1;
    for (let i = 8; i < 15; i++) cand[size - 15 + i][8] = ((fmt >> i) & 1) ? 1 : -1;

    const score = evaluatePenalty(cand, size);
    if (score < bestScore) {
      bestScore = score;
      bestMask = m;
      bestMat = cand;
    }
  }
  return { size, matrix: bestMat, mask: bestMask };
}

function evaluatePenalty(mat, size) {
  let penalty = 0;
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (mat[r][c] === mat[r][c - 1]) {
        run++;
        if (run === 5) penalty += 3;
        else if (run > 5) penalty += 1;
      } else run = 1;
    }
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (mat[r][c] === mat[r - 1][c]) {
        run++;
        if (run === 5) penalty += 3;
        else if (run > 5) penalty += 1;
      } else run = 1;
    }
  }
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = mat[r][c];
      if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) penalty += 3;
    }
  }
  return penalty;
}

export function buildEquipmentQrPayload(equipId) {
  if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
    const base = `${window.location.origin}${window.location.pathname}`;
    const url = `${base}#equip=${encodeURIComponent(equipId)}`;
    if (new TextEncoder().encode(url).length <= 190) return url;
  }
  return `EQ:${equipId}`;
}

export function parseEquipmentIdFromQr(rawText) {
  const s = String(rawText || '').trim();
  if (!s) return '';
  if (s.startsWith('EQ:')) return s.slice(3).trim();
  const hashMatch = /#equip=([^&]+)/i.exec(s);
  if (hashMatch) {
    try { return decodeURIComponent(hashMatch[1]).trim(); } catch (e) { return hashMatch[1].trim(); }
  }
  return s;
}

export function generateQrSvg(text, px = 160) {
  const { size, matrix } = encodeQrMatrix(text);
  const quiet = 3;
  const full = size + quiet * 2;
  const rects = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c] === 1) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges"><rect width="${full}" height="${full}" fill="#ffffff"/><g fill="#111827">${rects.join('')}</g></svg>`;
}

export class QrCameraScanner {
  constructor(videoEl, onDetect, onStatus) {
    this.videoEl = videoEl;
    this.onDetect = onDetect;
    this.onStatus = onStatus;
    this.stream = null;
    this.rafId = null;
    this.active = false;
  }

  async start() {
    this.stop();
    if (!('BarcodeDetector' in window)) {
      this.onStatus('이 브라우저는 카메라 내장 QR 스캐너를 지원하지 않습니다. 스마트폰 기본 카메라로 QR을 스캔하거나 아래에 장비번호를 직접 입력해 주세요.', 'warn');
      return false;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.onStatus('카메라에 접근할 수 없는 환경입니다. 아래에 장비번호를 직접 입력해 주세요.', 'warn');
      return false;
    }
    try {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false
      });
      this.videoEl.srcObject = this.stream;
      this.videoEl.style.display = 'block';
      await this.videoEl.play();
      this.active = true;
      this.onStatus('카메라 활성화됨 · 장비의 QR 라벨을 사각형 안에 맞춰주세요.', 'ok');

      const tick = async () => {
        if (!this.active) return;
        try {
          if (this.videoEl.readyState >= 2) {
            const codes = await detector.detect(this.videoEl);
            if (codes && codes.length > 0 && codes[0].rawValue) {
              const value = codes[0].rawValue;
              this.stop();
              this.onDetect(value);
              return;
            }
          }
        } catch (_) {}
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
      return true;
    } catch (e) {
      this.onStatus(`카메라 권한이 거부되었거나 장치를 찾을 수 없습니다. (${e.message || e})`, 'warn');
      return false;
    }
  }

  stop() {
    this.active = false;
    if (this.rafId) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    if (this.stream) {
      this.stream.getTracks().forEach(t => t.stop());
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
      this.videoEl.style.display = 'none';
    }
  }
}
