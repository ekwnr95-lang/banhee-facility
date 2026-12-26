import { CAT_LABEL } from './constants.js';

const DWG_VERSION_MAP = {
  AC1006: 'AutoCAD R10 (AC1006)',
  AC1009: 'AutoCAD R11/R12 (AC1009)',
  AC1012: 'AutoCAD R13 (AC1012)',
  AC1014: 'AutoCAD R14 (AC1014)',
  AC1015: 'AutoCAD 2000 (AC1015)',
  AC1018: 'AutoCAD 2004 (AC1018)',
  AC1021: 'AutoCAD 2007 (AC1021)',
  AC1024: 'AutoCAD 2010 (AC1024)',
  AC1027: 'AutoCAD 2013 (AC1027)',
  AC1032: 'AutoCAD 2018+ (AC1032)'
};

// AutoCAD ACI 주요 색상 → 흰 배경(실무자용 도면)에서 시인성 좋은 컬러 매핑
const ACI_LIGHT_PALETTE = {
  1: '#dc2626', // Red (열원/온수/소방)
  2: '#b45309', // Yellow -> Dark Amber (가독성 보정)
  3: '#15803d', // Green (환기/배기/급기)
  4: '#0e7490', // Cyan -> Teal (냉수/공조)
  5: '#1d4ed8', // Blue (급수/배관)
  6: '#9333ea', // Magenta (제어/장비)
  7: '#1e293b', // White/Black -> Slate 800
  8: '#64748b', // Dark Gray
  9: '#94a3b8', // Light Gray
  30: '#ea580c', // Orange
  40: '#ca8a04',
  140: '#0284c7',
  250: '#334155',
  251: '#475569',
  252: '#64748b',
  253: '#94a3b8',
  254: '#cbd5e1',
  255: '#cbd5e1'
};

let libreDwgPromise = null;
let libreDwgEnums = null;

export function isCadFileName(name = '') {
  return /\.(dwg|dxf)$/i.test(String(name).trim());
}

export function detectDwgVersion(bytes) {
  if (!bytes || bytes.length < 6) return '';
  let sig = '';
  for (let i = 0; i < 6; i++) sig += String.fromCharCode(bytes[i]);
  return DWG_VERSION_MAP[sig] || (sig.startsWith('AC10') ? `AutoCAD (${sig})` : '');
}

let eucKrDecoder = null;
function getEucKrDecoder() {
  if (!eucKrDecoder) {
    try {
      eucKrDecoder = new TextDecoder('euc-kr');
    } catch (_) {
      eucKrDecoder = new TextDecoder('utf-8');
    }
  }
  return eucKrDecoder;
}

// Windows-1252 0x80~0x9F 영역 유니코드 → 원바이트 역매핑 (구버전 DWG의 ANSI_1252 오인식 한글 복구용)
const CP1252_REVERSE = new Map([
  [0x20AC, 0x80], [0x201A, 0x82], [0x0192, 0x83], [0x201E, 0x84], [0x2026, 0x85],
  [0x2020, 0x86], [0x2021, 0x87], [0x02C6, 0x88], [0x2030, 0x89], [0x0160, 0x8A],
  [0x2039, 0x8B], [0x0152, 0x8C], [0x017D, 0x8E], [0x2018, 0x91], [0x2019, 0x92],
  [0x201C, 0x93], [0x201D, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02DC, 0x98], [0x2122, 0x99], [0x0161, 0x9A], [0x203A, 0x9B], [0x0153, 0x9C],
  [0x017E, 0x9E], [0x0178, 0x9F]
]);

function repairMojibakeKorean(str) {
  if (!str || /[가-힣]/.test(str)) return str;
  // Latin-1(0x80~0xFF) 또는 CP1252 특수문자가 섞인 경우에만 복구 시도
  let hasHigh = false;
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0xFF) {
      if (code >= 0x80) hasHigh = true;
      bytes.push(code);
    } else if (CP1252_REVERSE.has(code)) {
      hasHigh = true;
      bytes.push(CP1252_REVERSE.get(code));
    } else {
      return str; // 이미 일반 유니코드(특수기호 등)가 있으면 그대로 유지
    }
  }
  if (!hasHigh) return str;
  const u8 = new Uint8Array(bytes);
  // 1) UTF-8로 저장됐으나 ANSI_1252로 잘못 디코딩된 경우
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(u8);
    if (/[가-힣]/.test(utf8)) return utf8;
  } catch (_) {}
  // 2) CP949/EUC-KR로 저장됐으나 ANSI_1252로 잘못 디코딩된 경우 (구버전 국산 CAD 도면)
  try {
    const kr = getEucKrDecoder().decode(u8);
    if (/[가-힣]/.test(kr) && !kr.includes('\uFFFD')) return kr;
  } catch (_) {}
  return str;
}

/**
 * AutoCAD TEXT/MTEXT 문자열 정제:
 * - 구버전 한글 AutoCAD 멀티바이트 이스케이프(\M+3XXXX, \M+1XXXX) → EUC-KR/CP949 디코딩
 * - ANSI_1252로 오인식된 UTF-8/CP949 한글 자동 복구
 * - 유니코드 이스케이프(\U+XXXX) 복원
 * - MTEXT 서식 코드(\f...;, \H...;, \C...;, \P, {}) 및 특수기호(%%c/%%d/%%p) 정제
 */
export function decodeCadText(raw) {
  if (raw == null) return '';
  let s = repairMojibakeKorean(String(raw));
  if (!s) return '';

  // AutoCAD \M+nXXXX (n=3: KSC5601/CP949 한글, n=1: Shift-JIS, n=2: Big5, n=5: GBK)
  s = s.replace(/\\M\+([1-5])([0-9A-Fa-f]{4})/gi, (_, cs, hex) => {
    try {
      const b1 = parseInt(hex.slice(0, 2), 16);
      const b2 = parseInt(hex.slice(2, 4), 16);
      if (cs === '3') return getEucKrDecoder().decode(new Uint8Array([b1, b2]));
      const encMap = { '1': 'shift-jis', '2': 'big5', '4': 'euc-kr', '5': 'gbk' };
      return new TextDecoder(encMap[cs] || 'euc-kr').decode(new Uint8Array([b1, b2]));
    } catch (_) {
      return '';
    }
  });

  // \U+XXXX 유니코드 이스케이프
  s = s.replace(/\\U\+([0-9A-Fa-f]{4})/gi, (_, hex) => {
    try {
      return String.fromCharCode(parseInt(hex, 16));
    } catch (_) {
      return '';
    }
  });

  // AutoCAD 특수 기호
  s = s
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%%/g, '%')
    .replace(/%%[uUoO]/g, '');

  // MTEXT 줄바꿈 및 분수/스택 표현
  s = s
    .replace(/\\P/g, '\n')
    .replace(/\\~/g, ' ')
    .replace(/\\S([^;^#\/]+)[\^#\/]([^;]*);/g, '$1/$2')
    // 폰트/높이/색상/정렬 서식 제거
    .replace(/\\[fF][^;\\]*;/g, '')
    .replace(/\\[pP][^;\\]*;/g, '')
    .replace(/\\[CcHhWwTtQqAaKk][^;\\]*;/g, '')
    .replace(/\\[LlOo]/g, '')
    .replace(/\\\\/g, '\\')
    .replace(/[{}]/g, '');

  return s
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' / ');
}

function aciToCssColor(colorIndex, fallback = '#334155') {
  if (colorIndex == null) return fallback;
  const idx = Math.abs(Number(colorIndex));
  if (!idx || idx === 256 || idx === 0) return fallback;
  if (ACI_LIGHT_PALETTE[idx]) return ACI_LIGHT_PALETTE[idx];
  if (idx >= 10 && idx <= 29) return '#dc2626';
  if (idx >= 30 && idx <= 49) return '#c2410c';
  if (idx >= 50 && idx <= 69) return '#a16207';
  if (idx >= 70 && idx <= 119) return '#15803d';
  if (idx >= 120 && idx <= 149) return '#0e7490';
  if (idx >= 150 && idx <= 189) return '#1d4ed8';
  if (idx >= 190 && idx <= 229) return '#7e22ce';
  if (idx >= 230 && idx <= 249) return '#be123c';
  return '#475569';
}

function classifyLayerCategory(layerName = '') {
  const n = String(layerName).toLowerCase();
  if (/(dim|치수|hatch|해치|defpoint|grid|중심|center|cen|border|title|frame|도곽|윤곽|틀|xref|rev|cloud|guide|보조|ref|hidden|숨은|phantom|sym_grid)/.test(n)) {
    return 'annotation';
  }
  if (/(^m[-_]|mech|equip|eqp|pump|hvac|duct|pipe|plumb|sanit|fire|boiler|chill|ahu|fan|valve|water|drain|vent|기계|설비|배관|덕트|공조|위생|급수|배수|소화|열원|펌프|장비|위생)/.test(n)) {
    return 'equip';
  }
  if (/(^a[-_]|arch|wall|col|door|win|stair|slab|room|floor|건축|벽|기둥|문|창|계단|실명|공간|평면)/.test(n)) {
    return 'arch';
  }
  return 'other';
}

/**
 * LibreDWG WebAssembly 엔진 지연 로딩 (최초 .dwg/.dxf 업로드 시 1회만 로드)
 */
export async function loadLibreDwg(onProgress) {
  if (libreDwgPromise) return libreDwgPromise;
  libreDwgPromise = (async () => {
    if (onProgress) onProgress('CAD 해독 엔진(LibreDWG WASM) 불러오는 중...');
    const mod = await import('../vendor/libredwg/dist/libredwg-web.js');
    libreDwgEnums = { Dwg_File_Type: mod.Dwg_File_Type };
    const wasmDir = new URL('../vendor/libredwg/wasm', import.meta.url).href.replace(/\/$/, '');
    const instance = await mod.LibreDwg.create(wasmDir);
    return { instance, Dwg_File_Type: mod.Dwg_File_Type };
  })().catch(err => {
    libreDwgPromise = null;
    throw err;
  });
  return libreDwgPromise;
}

/**
 * 순수 JS ASCII DXF 예비 파서 (UTF-8 / EUC-KR 자동 감지)
 * LibreDWG WASM이 비표준 DXF에서 빈 결과를 낼 때 자동 폴백
 */
function parseAsciiDxfFallback(bytes) {
  let text = '';
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (_) {
    text = getEucKrDecoder().decode(bytes);
  }
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) continue;
    pairs.push([code, lines[i + 1]]);
  }

  const layers = new Map();
  const entities = [];
  let section = '';
  let i = 0;

  while (i < pairs.length) {
    const [code, val] = pairs[i];
    const v = val.trim();
    if (code === 0 && v === 'SECTION') {
      if (i + 1 < pairs.length && pairs[i + 1][0] === 2) {
        section = pairs[i + 1][1].trim().toUpperCase();
        i += 2;
        continue;
      }
    } else if (code === 0 && v === 'ENDSEC') {
      section = '';
      i++;
      continue;
    }

    if (section === 'TABLES' && code === 0 && v === 'LAYER') {
      const layer = { name: '0', colorIndex: 7, off: false, frozen: false };
      i++;
      while (i < pairs.length && pairs[i][0] !== 0) {
        const [lc, lv] = pairs[i];
        if (lc === 2) layer.name = lv.trim();
        else if (lc === 62) {
          const ci = parseInt(lv.trim(), 10);
          layer.colorIndex = Math.abs(ci) || 7;
          if (ci < 0) layer.off = true;
        } else if (lc === 70) {
          if (parseInt(lv.trim(), 10) & 1) layer.frozen = true;
        }
        i++;
      }
      layers.set(layer.name, layer);
      continue;
    }

    if (section === 'ENTITIES' && code === 0) {
      const type = v.toUpperCase();
      i++;
      const ent = { type, layer: '0', colorIndex: 256 };
      const verts = [];
      let curVert = null;
      let mtextBuf = '';
      while (i < pairs.length && pairs[i][0] !== 0) {
        const [ec, evRaw] = pairs[i];
        const ev = evRaw.trim();
        const num = parseFloat(ev);
        if (ec === 8) ent.layer = ev || '0';
        else if (ec === 62) ent.colorIndex = parseInt(ev, 10);
        else if (type === 'LINE') {
          if (ec === 10) ent.startPoint = { ...(ent.startPoint || {}), x: num };
          else if (ec === 20) ent.startPoint = { ...(ent.startPoint || {}), y: num };
          else if (ec === 11) ent.endPoint = { ...(ent.endPoint || {}), x: num };
          else if (ec === 21) ent.endPoint = { ...(ent.endPoint || {}), y: num };
        } else if (type === 'LWPOLYLINE') {
          if (ec === 70) ent.flag = parseInt(ev, 10);
          else if (ec === 10) {
            curVert = { x: num, y: 0 };
            verts.push(curVert);
          } else if (ec === 20 && curVert) {
            curVert.y = num;
          }
        } else if (type === 'CIRCLE' || type === 'ARC') {
          if (ec === 10) ent.center = { ...(ent.center || {}), x: num };
          else if (ec === 20) ent.center = { ...(ent.center || {}), y: num };
          else if (ec === 40) ent.radius = num;
          else if (ec === 50) ent.startAngle = (num * Math.PI) / 180;
          else if (ec === 51) ent.endAngle = (num * Math.PI) / 180;
        } else if (type === 'TEXT') {
          if (ec === 10) ent.startPoint = { ...(ent.startPoint || {}), x: num };
          else if (ec === 20) ent.startPoint = { ...(ent.startPoint || {}), y: num };
          else if (ec === 40) ent.textHeight = num;
          else if (ec === 1) ent.text = evRaw;
        } else if (type === 'MTEXT') {
          if (ec === 10) ent.insertionPoint = { ...(ent.insertionPoint || {}), x: num };
          else if (ec === 20) ent.insertionPoint = { ...(ent.insertionPoint || {}), y: num };
          else if (ec === 40) ent.textHeight = num;
          else if (ec === 3 || ec === 1) mtextBuf += evRaw;
        } else if (type === 'INSERT') {
          if (ec === 2) ent.name = ev;
          else if (ec === 10) ent.insertionPoint = { ...(ent.insertionPoint || {}), x: num };
          else if (ec === 20) ent.insertionPoint = { ...(ent.insertionPoint || {}), y: num };
        }
        i++;
      }
      if (type === 'LWPOLYLINE') ent.vertices = verts;
      if (type === 'MTEXT') ent.text = mtextBuf;
      entities.push(ent);
      continue;
    }

    i++;
  }

  return {
    tables: {
      LAYER: { entries: Array.from(layers.values()) },
      BLOCK_RECORD: { entries: [] }
    },
    entities
  };
}

function transformPt(pt, m) {
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
  if (!m) return [pt.x, pt.y];
  const sx = pt.x * m.sx;
  const sy = pt.y * m.sy;
  const rx = sx * m.cos - sy * m.sin;
  const ry = sx * m.sin + sy * m.cos;
  return [rx + m.tx, ry + m.ty];
}

function composeTransform(parent, insert, basePoint) {
  const bx = (basePoint && basePoint.x) || 0;
  const by = (basePoint && basePoint.y) || 0;
  const sx = Number.isFinite(insert.xScale) && insert.xScale !== 0 ? insert.xScale : 1;
  const sy = Number.isFinite(insert.yScale) && insert.yScale !== 0 ? insert.yScale : 1;
  const rot = Number.isFinite(insert.rotation) ? insert.rotation : 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const ix = (insert.insertionPoint && insert.insertionPoint.x) || 0;
  const iy = (insert.insertionPoint && insert.insertionPoint.y) || 0;

  // local transform: translate(-bx,-by) -> scale -> rotate -> translate(ix,iy)
  const ltx = ix - (bx * sx * cos - by * sy * sin);
  const lty = iy - (bx * sx * sin + by * sy * cos);
  if (!parent) {
    return { sx, sy, cos, sin, tx: ltx, ty: lty, scaleAvg: (Math.abs(sx) + Math.abs(sy)) / 2 };
  }
  const newTx = parent.tx + (ltx * parent.sx * parent.cos - lty * parent.sy * parent.sin);
  const newTy = parent.ty + (ltx * parent.sx * parent.sin + lty * parent.sy * parent.cos);
  const totalRot = Math.atan2(parent.sin, parent.cos) + rot;
  const nsx = parent.sx * sx;
  const nsy = parent.sy * sy;
  return {
    sx: nsx,
    sy: nsy,
    cos: Math.cos(totalRot),
    sin: Math.sin(totalRot),
    tx: newTx,
    ty: newTy,
    scaleAvg: (Math.abs(nsx) + Math.abs(nsy)) / 2
  };
}

function computeSmartBounds(points) {
  if (!points.length) return { minX: 0, minY: 0, maxX: 1000, maxY: 650 };
  let fullMinX = Infinity;
  let fullMaxX = -Infinity;
  let fullMinY = Infinity;
  let fullMaxY = -Infinity;
  const xs = [];
  const ys = [];

  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (Math.abs(x) > 1e12 || Math.abs(y) > 1e12) continue;
    if (x < fullMinX) fullMinX = x;
    if (x > fullMaxX) fullMaxX = x;
    if (y < fullMinY) fullMinY = y;
    if (y > fullMaxY) fullMaxY = y;
    xs.push(x);
    ys.push(y);
  }
  if (!xs.length) return { minX: 0, minY: 0, maxX: 1000, maxY: 650 };

  const fullBounds = {
    minX: fullMinX,
    minY: fullMinY,
    maxX: fullMaxX === fullMinX ? fullMinX + 100 : fullMaxX,
    maxY: fullMaxY === fullMinY ? fullMinY + 100 : fullMaxY
  };

  if (xs.length < 30) return { fullBounds, smartBounds: fullBounds, hasOutliers: false };

  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  const q = (arr, p) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * p)))];

  const p02x = q(xs, 0.02);
  const p98x = q(xs, 0.98);
  const p02y = q(ys, 0.02);
  const p98y = q(ys, 0.98);

  const coreW = Math.max(1e-6, p98x - p02x);
  const coreH = Math.max(1e-6, p98y - p02y);
  const fullW = fullBounds.maxX - fullBounds.minX;
  const fullH = fullBounds.maxY - fullBounds.minY;

  const hasOutliers = fullW > coreW * 2.4 || fullH > coreH * 2.4;
  if (!hasOutliers) return { fullBounds, smartBounds: fullBounds, hasOutliers: false };

  // 코어 영역에 12% 여유 패딩을 주어 아웃라이어(원점 표식 등)만 깔끔히 제외
  const padX = coreW * 0.12;
  const padY = coreH * 0.12;
  const smartBounds = {
    minX: Math.max(fullBounds.minX, p02x - padX),
    maxX: Math.min(fullBounds.maxX, p98x + padX),
    minY: Math.max(fullBounds.minY, p02y - padY),
    maxY: Math.min(fullBounds.maxY, p98y + padY)
  };
  return { fullBounds, smartBounds, hasOutliers: true };
}

/**
 * DWG 또는 DXF 파일을 브라우저에서 직접 파싱해 구조화된 CAD 모델을 반환합니다.
 */
export async function parseCadFile(file, onProgress) {
  if (!file) throw new Error('파일이 선택되지 않았습니다.');
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext !== 'dwg' && ext !== 'dxf') {
    throw new Error('지원하지 않는 CAD 파일 형식입니다. (.dwg 또는 .dxf만 가능)');
  }
  if (file.size > 40 * 1024 * 1024) {
    throw new Error('CAD 파일 용량이 40MB를 초과합니다. 필요한 층/기계실 영역만 WBLOCK으로 분리하거나 PDF로 출력해 올려 주세요.');
  }

  if (onProgress) onProgress(`"${file.name}" 파일 읽는 중...`);
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const dwgVersion = ext === 'dwg' ? detectDwgVersion(bytes) : 'DXF 도면';

  if (ext === 'dwg' && !dwgVersion) {
    throw new Error('유효한 AutoCAD DWG 파일 헤더(AC10xx)가 아닙니다. 손상되었거나 다른 형식의 파일일 수 있습니다.');
  }

  let db = null;
  let parserEngine = 'LibreDWG WASM';

  try {
    const { instance, Dwg_File_Type } = await loadLibreDwg(onProgress);
    if (onProgress) onProgress(`${ext.toUpperCase()} 도면 구조 해독 중... (${dwgVersion})`);
    const fileType = ext === 'dwg' ? Dwg_File_Type.DWG : Dwg_File_Type.DXF;
    const dwgPtr = instance.dwg_read_data(buffer, fileType);
    if (!dwgPtr) {
      throw new Error('LibreDWG가 도면 데이터를 열지 못했습니다.');
    }
    try {
      db = instance.convert(dwgPtr);
    } finally {
      instance.dwg_free(dwgPtr);
    }
  } catch (wasmErr) {
    if (ext === 'dxf') {
      if (onProgress) onProgress('DXF 내장 파서로 전환하여 읽는 중...');
      db = parseAsciiDxfFallback(bytes);
      parserEngine = '내장 DXF 파서';
    } else {
      throw new Error(`DWG 해독 실패 (${dwgVersion || '알 수 없음'}): ${wasmErr.message || wasmErr}. AutoCAD에서 하위 버전(2010~2013 DWG 또는 DXF/PDF)으로 저장 후 다시 시도해 보세요.`);
    }
  }

  // DXF에서 LibreDWG가 엔티티를 못 읽었으면 내장 ASCII DXF 파서로 재시도
  if (ext === 'dxf' && (!db || (!db.entities?.length && !(db.tables?.BLOCK_RECORD?.entries || []).some(b => b.entities?.length)))) {
    const fb = parseAsciiDxfFallback(bytes);
    if (fb.entities && fb.entities.length) {
      db = fb;
      parserEngine = '내장 DXF 파서';
    }
  }

  if (!db) throw new Error('도면 데이터베이스를 생성하지 못했습니다.');
  if (onProgress) onProgress('레이어 · 벡터 · 문자 좌표 정규화 중...');

  // 레이어 테이블 맵
  const layerMetaMap = new Map();
  const layerEntries = (db.tables && db.tables.LAYER && db.tables.LAYER.entries) || [];
  layerEntries.forEach(l => {
    if (!l || !l.name) return;
    const name = decodeCadText(l.name) || l.name;
    layerMetaMap.set(l.name, {
      rawName: l.name,
      name,
      colorIndex: l.colorIndex,
      color: aciToCssColor(l.colorIndex, '#334155'),
      off: Boolean(l.off),
      frozen: Boolean(l.frozen),
      geomCount: 0,
      textCount: 0,
      category: classifyLayerCategory(name)
    });
  });

  const ensureLayer = rawLayerName => {
    const key = rawLayerName || '0';
    if (!layerMetaMap.has(key)) {
      const name = decodeCadText(key) || key;
      layerMetaMap.set(key, {
        rawName: key,
        name,
        colorIndex: 7,
        color: '#334155',
        off: false,
        frozen: false,
        geomCount: 0,
        textCount: 0,
        category: classifyLayerCategory(name)
      });
    }
    return layerMetaMap.get(key);
  };

  // 블록 테이블 맵
  const blockMap = new Map();
  let modelSpaceEntities = Array.isArray(db.entities) && db.entities.length ? db.entities : [];
  const blockEntries = (db.tables && db.tables.BLOCK_RECORD && db.tables.BLOCK_RECORD.entries) || [];
  blockEntries.forEach(b => {
    if (!b || !b.name) return;
    if (/^\*model_space$/i.test(b.name)) {
      if (!modelSpaceEntities.length && Array.isArray(b.entities)) {
        modelSpaceEntities = b.entities;
      }
    } else if (!/^\*paper_space/i.test(b.name)) {
      blockMap.set(b.name, b);
    }
  });

  const segments = [];
  const circles = [];
  const arcs = [];
  const texts = [];
  const inserts = [];
  const MAX_GEOM = 80000;
  const MAX_TEXT = 12000;
  let geomTotal = 0;

  const resolveEntityColor = (ent, layerObj) => {
    if (ent.colorIndex != null && ent.colorIndex !== 256 && ent.colorIndex !== 0) {
      return aciToCssColor(ent.colorIndex, layerObj.color);
    }
    return layerObj.color;
  };

  const walkEntities = (list, transform, inheritedLayer, depth) => {
    if (!Array.isArray(list) || depth > 3) return;
    for (let idx = 0; idx < list.length; idx++) {
      const ent = list[idx];
      if (!ent || !ent.type) continue;
      if (ent.isVisible === false) continue;

      const rawLayer = (ent.layer && ent.layer !== '0') ? ent.layer : (inheritedLayer || ent.layer || '0');
      const layerObj = ensureLayer(rawLayer);
      const color = resolveEntityColor(ent, layerObj);

      if (ent.type === 'LINE') {
        if (geomTotal >= MAX_GEOM) continue;
        const p1 = transformPt(ent.startPoint, transform);
        const p2 = transformPt(ent.endPoint, transform);
        if (p1 && p2) {
          segments.push({ layer: rawLayer, color, pts: [p1, p2], closed: false });
          layerObj.geomCount++;
          geomTotal++;
        }
      } else if (ent.type === 'LWPOLYLINE' || ent.type === 'POLYLINE' || ent.type === 'POLYLINE2D' || ent.type === 'POLYLINE3D') {
        if (geomTotal >= MAX_GEOM) continue;
        const rawVerts = ent.vertices || [];
        if (rawVerts.length >= 2) {
          const pts = [];
          for (let v = 0; v < rawVerts.length; v++) {
            const p = transformPt(rawVerts[v], transform);
            if (p) pts.push(p);
          }
          if (pts.length >= 2) {
            const closed = Boolean((ent.flag & 1) || (ent.flag & 512));
            segments.push({ layer: rawLayer, color, pts, closed });
            layerObj.geomCount++;
            geomTotal++;
          }
        }
      } else if (ent.type === 'SOLID' || ent.type === '3DFACE') {
        if (geomTotal >= MAX_GEOM) continue;
        const corners = [ent.corner1, ent.corner2, ent.corner4 || ent.corner3, ent.corner3].filter(Boolean);
        const pts = corners.map(c => transformPt(c, transform)).filter(Boolean);
        if (pts.length >= 3) {
          segments.push({ layer: rawLayer, color, pts, closed: true });
          layerObj.geomCount++;
          geomTotal++;
        }
      } else if (ent.type === 'SPLINE') {
        if (geomTotal >= MAX_GEOM) continue;
        const cps = ent.fitPoints?.length >= 2 ? ent.fitPoints : ent.controlPoints;
        if (Array.isArray(cps) && cps.length >= 2) {
          const pts = cps.map(p => transformPt(p, transform)).filter(Boolean);
          if (pts.length >= 2) {
            segments.push({ layer: rawLayer, color, pts, closed: false });
            layerObj.geomCount++;
            geomTotal++;
          }
        }
      } else if (ent.type === 'CIRCLE') {
        if (geomTotal >= MAX_GEOM) continue;
        const c = transformPt(ent.center, transform);
        const r = (Number(ent.radius) || 0) * (transform ? transform.scaleAvg : 1);
        if (c && r > 0 && Number.isFinite(r)) {
          circles.push({ layer: rawLayer, color, cx: c[0], cy: c[1], r });
          layerObj.geomCount++;
          geomTotal++;
        }
      } else if (ent.type === 'ARC') {
        if (geomTotal >= MAX_GEOM) continue;
        const c = transformPt(ent.center, transform);
        const r = (Number(ent.radius) || 0) * (transform ? transform.scaleAvg : 1);
        if (c && r > 0 && Number.isFinite(r)) {
          const rotOff = transform ? Math.atan2(transform.sin, transform.cos) : 0;
          arcs.push({
            layer: rawLayer,
            color,
            cx: c[0],
            cy: c[1],
            r,
            startAngle: (Number(ent.startAngle) || 0) + rotOff,
            endAngle: (Number(ent.endAngle) || Math.PI * 2) + rotOff
          });
          layerObj.geomCount++;
          geomTotal++;
        }
      } else if (ent.type === 'ELLIPSE') {
        if (geomTotal >= MAX_GEOM) continue;
        const c = transformPt(ent.center, transform);
        const maj = ent.majorAxisEndPoint;
        if (c && maj) {
          const r = Math.hypot(maj.x || 0, maj.y || 0) * (transform ? transform.scaleAvg : 1);
          if (r > 0 && Number.isFinite(r)) {
            circles.push({ layer: rawLayer, color, cx: c[0], cy: c[1], r });
            layerObj.geomCount++;
            geomTotal++;
          }
        }
      } else if (ent.type === 'TEXT' || ent.type === 'MTEXT' || ent.type === 'ATTRIB' || ent.type === 'ATTDEF') {
        if (texts.length >= MAX_TEXT) continue;
        const cleaned = decodeCadText(ent.text);
        if (!cleaned) continue;
        const anchorPt = ent.insertionPoint || ent.startPoint || ent.endPoint;
        const p = transformPt(anchorPt, transform);
        if (p) {
          texts.push({
            layer: rawLayer,
            color,
            text: cleaned,
            x: p[0],
            y: p[1],
            height: (Number(ent.textHeight) || 10) * (transform ? transform.scaleAvg : 1),
            source: ent.type
          });
          layerObj.textCount++;
        }
      } else if (ent.type === 'TABLE' || ent.type === 'ACAD_TABLE') {
        if (Array.isArray(ent.cells) && ent.startPoint) {
          const colW = ent.columnWidthArr || [];
          const rowH = ent.rowHeightArr || [];
          const cols = ent.columnCount || colW.length || 1;
          const rows = ent.rowCount || rowH.length || 1;
          let cy = ent.startPoint.y || 0;
          for (let r = 0; r < rows; r++) {
            let cx = ent.startPoint.x || 0;
            for (let c = 0; c < cols; c++) {
              const cell = ent.cells[r * cols + c];
              if (cell && cell.text && texts.length < MAX_TEXT) {
                const cleaned = decodeCadText(cell.text);
                if (cleaned) {
                  const p = transformPt({ x: cx, y: cy }, transform);
                  if (p) {
                    texts.push({ layer: rawLayer, color, text: cleaned, x: p[0], y: p[1], height: Number(cell.textHeight) || 10, source: 'TABLE' });
                    layerObj.textCount++;
                  }
                }
              }
              cx += colW[c] || 50;
            }
            cy -= rowH[r] || 20;
          }
        }
      } else if (ent.type === 'INSERT') {
        const ip = transformPt(ent.insertionPoint, transform);
        if (ip && ent.name && !ent.name.startsWith('*')) {
          inserts.push({ layer: rawLayer, name: decodeCadText(ent.name) || ent.name, x: ip[0], y: ip[1] });
        }
        // 블록 속성(ATTRIB)에 장비기호/용량이 들어있는 경우가 매우 많음
        if (Array.isArray(ent.attribs) && ent.attribs.length) {
          ent.attribs.forEach(att => {
            if (!att || texts.length >= MAX_TEXT) return;
            const cleaned = decodeCadText(att.text);
            if (!cleaned) return;
            const ap = transformPt(att.startPoint || att.insertionPoint || ent.insertionPoint, transform);
            if (ap) {
              texts.push({ layer: rawLayer, color, text: cleaned, x: ap[0], y: ap[1], height: Number(att.textHeight) || 10, source: 'ATTRIB' });
              layerObj.textCount++;
            }
          });
        }
        // 블록 내부 도형/문자 확장
        const blk = ent.name ? blockMap.get(ent.name) : null;
        if (blk && Array.isArray(blk.entities) && blk.entities.length && blk.entities.length <= 2500) {
          const nextTransform = composeTransform(transform, ent, blk.basePoint);
          walkEntities(blk.entities, nextTransform, rawLayer, depth + 1);
        }
      } else if (ent.type === 'DIMENSION') {
        if (ent.text && texts.length < MAX_TEXT) {
          const cleaned = decodeCadText(ent.text);
          const p = transformPt(ent.textPoint || ent.definitionPoint, transform);
          if (cleaned && cleaned !== '<>' && p) {
            texts.push({ layer: rawLayer, color, text: cleaned, x: p[0], y: p[1], height: 10, source: 'DIMENSION' });
            layerObj.textCount++;
          }
        }
      }
    }
  };

  const hasModelSpaceItems = modelSpaceEntities.some(e => e && !e.isInPaperSpace);
  const filteredRootEntities = hasModelSpaceItems
    ? modelSpaceEntities.filter(e => e && !e.isInPaperSpace)
    : modelSpaceEntities;
  walkEntities(filteredRootEntities, null, null, 0);

  // 실제 엔티티가 존재하는 레이어만 정리
  const layers = Array.from(layerMetaMap.values())
    .filter(l => l.geomCount > 0 || l.textCount > 0)
    .sort((a, b) => (b.geomCount + b.textCount * 5) - (a.geomCount + a.textCount * 5));

  // 기본 활성 레이어 (CAD에서 켜져 있고 치수/해치 등 보조 레이어는 초기 유지하되 프리셋으로 1클릭 숨김 가능)
  const defaultEnabledLayers = new Set(
    layers.filter(l => !l.off && !l.frozen).map(l => l.rawName)
  );
  if (!defaultEnabledLayers.size) {
    layers.forEach(l => defaultEnabledLayers.add(l.rawName));
  }

  return {
    fileName: file.name,
    ext,
    dwgVersion,
    parserEngine,
    layers,
    defaultEnabledLayers,
    segments,
    circles,
    arcs,
    texts,
    inserts,
    stats: {
      totalGeom: segments.length + circles.length + arcs.length,
      totalTexts: texts.length,
      totalInserts: inserts.length,
      totalLayers: layers.length,
      truncated: geomTotal >= MAX_GEOM
    }
  };
}

/**
 * 선택된 레이어만 모아 고해상도 1600x1040 (As-Built 1000:650 비율 동일) 캔버스 이미지로 렌더링하고
 * CAD 좌표 → As-Built 도면 %(0~100) 변환 함수를 함께 반환합니다.
 */
export function renderCadToCanvasData(parsedCad, enabledLayersSet, options = {}) {
  const {
    width = 1600,
    height = 1040,
    smartFit = true,
    showTexts = true,
    monochromeWalls = false
  } = options;

  const isOn = layer => !enabledLayersSet || enabledLayersSet.has(layer);

  // 활성 엔티티 중심점 수집 → 바운딩 박스 계산
  const samplePts = [];
  for (let i = 0; i < parsedCad.segments.length; i++) {
    const s = parsedCad.segments[i];
    if (!isOn(s.layer)) continue;
    for (let j = 0; j < s.pts.length; j++) samplePts.push(s.pts[j]);
  }
  for (let i = 0; i < parsedCad.circles.length; i++) {
    const c = parsedCad.circles[i];
    if (!isOn(c.layer)) continue;
    samplePts.push([c.cx - c.r, c.cy - c.r], [c.cx + c.r, c.cy + c.r]);
  }
  for (let i = 0; i < parsedCad.arcs.length; i++) {
    const a = parsedCad.arcs[i];
    if (!isOn(a.layer)) continue;
    samplePts.push([a.cx, a.cy]);
  }
  if (showTexts) {
    for (let i = 0; i < parsedCad.texts.length; i++) {
      const t = parsedCad.texts[i];
      if (!isOn(t.layer)) continue;
      samplePts.push([t.x, t.y]);
    }
  }

  const { fullBounds, smartBounds, hasOutliers } = computeSmartBounds(samplePts);
  const bounds = (smartFit && hasOutliers) ? smartBounds : fullBounds;

  const padPx = 48;
  const drawW = width - padPx * 2;
  const drawH = height - padPx * 2;
  const spanX = Math.max(1e-6, bounds.maxX - bounds.minX);
  const spanY = Math.max(1e-6, bounds.maxY - bounds.minY);
  const scale = Math.min(drawW / spanX, drawH / spanY);
  const offsetX = padPx + (drawW - spanX * scale) / 2;
  const offsetY = padPx + (drawH - spanY * scale) / 2;

  const toCanvasX = x => offsetX + (x - bounds.minX) * scale;
  const toCanvasY = y => height - (offsetY + (y - bounds.minY) * scale);

  const projectToPct = (x, y) => {
    const px = (toCanvasX(x) / width) * 100;
    const py = (toCanvasY(y) / height) * 100;
    return {
      x: Math.round(Math.max(2, Math.min(98, px)) * 10) / 10,
      y: Math.round(Math.max(3, Math.min(97, py)) * 10) / 10,
      inBounds: px >= -2 && px <= 102 && py >= -2 && py <= 102
    };
  };

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // 깔끔한 흰 배경 + 은은한 도면 테두리
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.strokeRect(12, 12, width - 24, height - 24);

  let visibleGeomCount = 0;
  let visibleTextCount = 0;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. 선 / 폴리라인
  for (let i = 0; i < parsedCad.segments.length; i++) {
    const s = parsedCad.segments[i];
    if (!isOn(s.layer)) continue;
    ctx.beginPath();
    let started = false;
    for (let j = 0; j < s.pts.length; j++) {
      const cx = toCanvasX(s.pts[j][0]);
      const cy = toCanvasY(s.pts[j][1]);
      if (!started) {
        ctx.moveTo(cx, cy);
        started = true;
      } else {
        ctx.lineTo(cx, cy);
      }
    }
    if (s.closed) ctx.closePath();
    ctx.strokeStyle = monochromeWalls ? '#64748b' : s.color;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    visibleGeomCount++;
  }

  // 2. 원
  for (let i = 0; i < parsedCad.circles.length; i++) {
    const c = parsedCad.circles[i];
    if (!isOn(c.layer)) continue;
    const rPx = c.r * scale;
    if (rPx < 0.4 || rPx > width * 2) continue;
    ctx.beginPath();
    ctx.arc(toCanvasX(c.cx), toCanvasY(c.cy), rPx, 0, Math.PI * 2);
    ctx.strokeStyle = monochromeWalls ? '#64748b' : c.color;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    visibleGeomCount++;
  }

  // 3. 호 (CAD 반시계 각도 → Canvas Y-반전 각도 변환)
  for (let i = 0; i < parsedCad.arcs.length; i++) {
    const a = parsedCad.arcs[i];
    if (!isOn(a.layer)) continue;
    const rPx = a.r * scale;
    if (rPx < 0.4 || rPx > width * 2) continue;
    ctx.beginPath();
    ctx.arc(toCanvasX(a.cx), toCanvasY(a.cy), rPx, -a.startAngle, -a.endAngle, true);
    ctx.strokeStyle = monochromeWalls ? '#64748b' : a.color;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    visibleGeomCount++;
  }

  // 4. 문자 (읽기 쉬운 크기 클램핑)
  if (showTexts) {
    ctx.textBaseline = 'middle';
    const maxRenderTexts = 2200;
    const step = parsedCad.texts.length > maxRenderTexts ? Math.ceil(parsedCad.texts.length / maxRenderTexts) : 1;
    for (let i = 0; i < parsedCad.texts.length; i += step) {
      const t = parsedCad.texts[i];
      if (!isOn(t.layer)) continue;
      const cx = toCanvasX(t.x);
      const cy = toCanvasY(t.y);
      if (cx < -100 || cx > width + 100 || cy < -50 || cy > height + 50) continue;
      const fontPx = Math.max(9, Math.min(20, (t.height || 10) * scale * 0.95));
      ctx.font = `600 ${fontPx.toFixed(1)}px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;
      ctx.fillStyle = monochromeWalls ? '#334155' : (t.color === '#cbd5e1' ? '#475569' : t.color);
      ctx.fillText(t.text.slice(0, 48), cx, cy);
      visibleTextCount++;
    }
  }

  const viewMinX = bounds.minX - offsetX / scale;
  const viewMaxX = bounds.minX + (width - offsetX) / scale;
  const viewMinY = bounds.minY - offsetY / scale;
  const viewMaxY = bounds.minY + (height - offsetY) / scale;

  const dataUrl = canvas.toDataURL('image/png');
  return {
    dataUrl,
    width,
    height,
    bounds,
    cadBounds: {
      viewMinX: Math.round(viewMinX * 100) / 100,
      viewMaxX: Math.round(viewMaxX * 100) / 100,
      viewMinY: Math.round(viewMinY * 100) / 100,
      viewMaxY: Math.round(viewMaxY * 100) / 100,
      units: 'mm',
      origin: 'dwg'
    },
    hasOutliers,
    visibleGeomCount,
    visibleTextCount,
    projectToPct
  };
}

/**
 * CAD 도면을 3개 투명 레이어 PNG(건축/벽체, 기계/설비, 주석/치수)로 분리 렌더링합니다.
 * 도면 뷰어에서 60fps 실시간 레이어 켜기/끄기 토글에 사용됩니다.
 */
export function renderCadCategoryLayers(parsedCad, enabledLayersSet, options = {}) {
  const {
    width = 1600,
    height = 1040,
    smartFit = true,
    showTexts = true
  } = options;

  const isOn = layer => !enabledLayersSet || enabledLayersSet.has(layer);
  const samplePts = [];
  for (let i = 0; i < parsedCad.segments.length; i++) {
    const s = parsedCad.segments[i];
    if (!isOn(s.layer)) continue;
    for (let j = 0; j < s.pts.length; j += Math.max(1, Math.floor(s.pts.length / 4))) {
      samplePts.push(s.pts[j]);
    }
  }
  for (let i = 0; i < parsedCad.circles.length; i++) {
    const c = parsedCad.circles[i];
    if (isOn(c.layer)) samplePts.push([c.cx, c.cy]);
  }
  for (let i = 0; i < parsedCad.arcs.length; i++) {
    const a = parsedCad.arcs[i];
    if (isOn(a.layer)) samplePts.push([a.cx, a.cy]);
  }
  if (showTexts) {
    for (let i = 0; i < parsedCad.texts.length; i++) {
      const t = parsedCad.texts[i];
      if (isOn(t.layer)) samplePts.push([t.x, t.y]);
    }
  }

  const { fullBounds, smartBounds, hasOutliers } = computeSmartBounds(samplePts);
  const bounds = (smartFit && hasOutliers) ? smartBounds : fullBounds;
  const padPx = 48;
  const drawW = width - padPx * 2;
  const drawH = height - padPx * 2;
  const spanX = Math.max(1e-6, bounds.maxX - bounds.minX);
  const spanY = Math.max(1e-6, bounds.maxY - bounds.minY);
  const scale = Math.min(drawW / spanX, drawH / spanY);
  const offsetX = padPx + (drawW - spanX * scale) / 2;
  const offsetY = padPx + (drawH - spanY * scale) / 2;

  const toCanvasX = x => offsetX + (x - bounds.minX) * scale;
  const toCanvasY = y => height - (offsetY + (y - bounds.minY) * scale);

  const catByLayer = new Map();
  (parsedCad.layers || []).forEach(l => catByLayer.set(l.rawName, l.category || 'other'));
  const bucketOf = rawLayer => {
    const c = catByLayer.get(rawLayer) || classifyLayerCategory(rawLayer);
    if (c === 'equip') return 'equip';
    if (c === 'annotation') return 'annotation';
    return 'arch';
  };

  const makeBucket = () => {
    const cv = document.createElement('canvas');
    cv.width = width;
    cv.height = height;
    const ctx = cv.getContext('2d');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    return { cv, ctx, count: 0 };
  };
  const buckets = { arch: makeBucket(), equip: makeBucket(), annotation: makeBucket() };

  for (let i = 0; i < parsedCad.segments.length; i++) {
    const s = parsedCad.segments[i];
    const b = buckets[bucketOf(s.layer)];
    b.ctx.beginPath();
    for (let j = 0; j < s.pts.length; j++) {
      const cx = toCanvasX(s.pts[j][0]);
      const cy = toCanvasY(s.pts[j][1]);
      if (j === 0) b.ctx.moveTo(cx, cy);
      else b.ctx.lineTo(cx, cy);
    }
    if (s.closed) b.ctx.closePath();
    b.ctx.strokeStyle = bucketOf(s.layer) === 'arch' ? '#64748b' : s.color;
    b.ctx.lineWidth = bucketOf(s.layer) === 'equip' ? 1.6 : 1.1;
    b.ctx.stroke();
    b.count++;
  }

  for (let i = 0; i < parsedCad.circles.length; i++) {
    const c = parsedCad.circles[i];
    const rPx = c.r * scale;
    if (rPx < 0.4 || rPx > width * 2) continue;
    const b = buckets[bucketOf(c.layer)];
    b.ctx.beginPath();
    b.ctx.arc(toCanvasX(c.cx), toCanvasY(c.cy), rPx, 0, Math.PI * 2);
    b.ctx.strokeStyle = bucketOf(c.layer) === 'arch' ? '#64748b' : c.color;
    b.ctx.lineWidth = bucketOf(c.layer) === 'equip' ? 1.6 : 1.1;
    b.ctx.stroke();
    b.count++;
  }

  for (let i = 0; i < parsedCad.arcs.length; i++) {
    const a = parsedCad.arcs[i];
    const rPx = a.r * scale;
    if (rPx < 0.4 || rPx > width * 2) continue;
    const b = buckets[bucketOf(a.layer)];
    b.ctx.beginPath();
    b.ctx.arc(toCanvasX(a.cx), toCanvasY(a.cy), rPx, -a.startAngle, -a.endAngle, true);
    b.ctx.strokeStyle = bucketOf(a.layer) === 'arch' ? '#64748b' : a.color;
    b.ctx.lineWidth = 1.2;
    b.ctx.stroke();
    b.count++;
  }

  if (showTexts) {
    const maxTexts = 1800;
    const step = parsedCad.texts.length > maxTexts ? Math.ceil(parsedCad.texts.length / maxTexts) : 1;
    for (let i = 0; i < parsedCad.texts.length; i += step) {
      const t = parsedCad.texts[i];
      const cx = toCanvasX(t.x);
      const cy = toCanvasY(t.y);
      if (cx < -100 || cx > width + 100 || cy < -50 || cy > height + 50) continue;
      const b = buckets[bucketOf(t.layer)];
      b.ctx.textBaseline = 'middle';
      const fontPx = Math.max(9, Math.min(19, (t.height || 10) * scale * 0.95));
      b.ctx.font = `600 ${fontPx.toFixed(1)}px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;
      b.ctx.fillStyle = t.color === '#cbd5e1' ? '#475569' : t.color;
      b.ctx.fillText(t.text.slice(0, 44), cx, cy);
      b.count++;
    }
  }

  const cadBounds = {
    viewMinX: Math.round((bounds.minX - offsetX / scale) * 100) / 100,
    viewMaxX: Math.round((bounds.minX + (width - offsetX) / scale) * 100) / 100,
    viewMinY: Math.round((bounds.minY - offsetY / scale) * 100) / 100,
    viewMaxY: Math.round((bounds.minY + (height - offsetY) / scale) * 100) / 100,
    units: 'mm',
    origin: 'dwg'
  };

  return {
    cadBounds,
    layers: {
      arch: buckets.arch.count > 0 ? buckets.arch.cv.toDataURL('image/png') : '',
      equip: buckets.equip.count > 0 ? buckets.equip.cv.toDataURL('image/png') : '',
      annotation: buckets.annotation.count > 0 ? buckets.annotation.cv.toDataURL('image/png') : ''
    },
    counts: {
      arch: buckets.arch.count,
      equip: buckets.equip.count,
      annotation: buckets.annotation.count
    }
  };
}

// 기계설비 관련 키워드 점수 산정 (constants.js 법정 별표 1 코드와 100% 일치)
const MECH_RULES = [
  { cat: 'DRN', kw: /(배수펌프|오수펌프|집수정|우수펌프|sump\s*pump|\bdp[-_ ]?\d+|\bsp[-_ ]?\d+)/i },
  { cat: 'HPM', kw: /(냉수펌프|온수펌프|냉각수펌프|순환펌프|열원펌프|\bcp[-_ ]?\d+|\bcwp[-_ ]?\d+|\bchwp[-_ ]?\d+|\bhwp[-_ ]?\d+)/i },
  { cat: 'PMP', kw: /(펌프|pump|부스터|booster|가압|급수펌프|소화펌프|\bbp[-_ ]?\d+|\bwp[-_ ]?\d+|\bp-\d+)/i },
  { cat: 'CHL_CH', kw: /(냉온수기|흡수식\s*냉온수기)/i },
  { cat: 'CHL_ABS', kw: /(흡수식\s*냉동기)/i },
  { cat: 'CHL', kw: /(냉동기|chiller|터보\s*냉동기|스크류\s*냉동기|히트펌프|heat\s*pump|\bch[-_ ]?\d+|\btr[-_ ]?\d+)/i },
  { cat: 'PAC', kw: /(ehp|ghp|vrf|시스템\s*에어컨|패키지\s*에어컨|\bpac[-_ ]?\d+)/i },
  { cat: 'CRAC', kw: /(항온항습|crac|\bth[-_ ]?\d+)/i },
  { cat: 'BOI', kw: /(보일러|boiler|온수보일러|증기보일러|\bb-\d+|\bblr[-_ ]?\d+)/i },
  { cat: 'HX', kw: /(열교환기|열교환|판형|쉘앤튜브|heat\s*exchanger|phe|\bhx[-_ ]?\d+|\bhex[-_ ]?\d+|\bhe[-_ ]?\d+)/i },
  { cat: 'EXP', kw: /(팽창탱크|expansion\s*tank|\bet[-_ ]?\d+|\bexp[-_ ]?\d+)/i },
  { cat: 'TES', kw: /(축열조|축열탱크|빙축열|\btes[-_ ]?\d+)/i },
  { cat: 'HWT', kw: /(저탕조|급탕탱크|온수탱크|\bhwt[-_ ]?\d+|\bht[-_ ]?\d+)/i },
  { cat: 'CT', kw: /(냉각탑|cooling\s*tower|\bct[-_ ]?\d+)/i },
  { cat: 'AHU', kw: /(공조기|공기조화기|외조기|air\s*handling|\bahu[-_ ]?\d+|\boau[-_ ]?\d+|\bacu[-_ ]?\d+)/i },
  { cat: 'FCU', kw: /(팬코일|fcu|\bfcu[-_ ]?\d+)/i },
  { cat: 'FAN', kw: /(송풍기|배기팬|급기팬|환기팬|환기장치|전열교환기|열회수|제연팬|배풍기|유인팬|jet\s*fan|\berv[-_ ]?\d+|\bhrv[-_ ]?\d+|\bef[-_ ]?\d+|\bsf[-_ ]?\d+|\brf[-_ ]?\d+|\bfan[-_ ]?\d+|\bf-\d+)/i },
  { cat: 'TNK', kw: /(저수조|물탱크|고가수조|지하저수조|water\s*tank|\bwt[-_ ]?\d+|\bewt[-_ ]?\d+)/i },
  { cat: 'SEW', kw: /(오수정화|정화조)/i },
  { cat: 'WRS', kw: /(중수도|우수조|빗물이용|물재이용)/i },
  { cat: 'BAS', kw: /(자동제어|ddc|bms|bems|mcc|제어반|중앙감시|인버터반)/i },
  { cat: 'VLV', kw: /(감압밸브|prv|체크밸브|버터플라이|헤더|header|연수기|약주|약품투입)/i },
  { cat: 'DCT', kw: /(방화댐퍼|풍량조절댐퍼|소음기|주덕트)/i }
];

const ROOM_KW = /(기계실|열원실|공조실|펌프실|저수조실|물탱크실|휀룸|팬룸|환기실|보일러실|냉동기실|전기실|발전기실|방재실|옥상|지하\s*\d+층|mechanical\s*room|pump\s*room|ahu\s*room|fan\s*room)/i;
const SPEC_KW = /(\d[\d.,]*\s*(kw|hp|lpm|cmh|cmm|l\/s|rt|usrt|kcal|m3\/h|㎥\/h|m³\/h|톤|ton|kpa|mpa|pa|bar|mmaq|mmh2o|rpm|v|a|hz|ø|mm|ea|대)|정압|양정|풍량|인버터|정풍량|변풍량|\bvav\b|회전수\s*제어|대수\s*제어)/i;

function scoreCadText(text) {
  let score = 0;
  if (ROOM_KW.test(text)) score += 6;
  for (const r of MECH_RULES) {
    if (r.kw.test(text)) { score += 8; break; }
  }
  if (SPEC_KW.test(text)) score += 5;
  if (/^[A-Z]{1,4}[-_ ]?\d{1,3}[A-Z]?$/.test(text.trim())) score += 4;
  if (text.length >= 2 && text.length <= 60) score += 1;
  return score;
}

/**
 * Gemini AI에 전달할 구조화 CAD 텍스트·좌표·블록 요약 생성
 */
export function buildCadAiDigest(parsedCad, enabledLayersSet, projectToPct) {
  const isOn = layer => !enabledLayersSet || enabledLayersSet.has(layer);
  const items = [];
  const seen = new Set();

  parsedCad.texts.forEach(t => {
    if (!isOn(t.layer)) return;
    const pt = projectToPct(t.x, t.y);
    if (!pt.inBounds) return;
    const key = `${t.text}@${Math.round(pt.x / 2)}_${Math.round(pt.y / 2)}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      text: t.text,
      layer: t.layer,
      x: pt.x,
      y: pt.y,
      score: scoreCadText(t.text)
    });
  });

  // 관련성 높은 순으로 우선 정렬하되 최대 240개 추출
  items.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
  const topItems = items.slice(0, 240);

  const layerSummary = parsedCad.layers
    .filter(l => isOn(l.rawName))
    .slice(0, 25)
    .map(l => `${l.name}(도형${l.geomCount}/문자${l.textCount})`)
    .join(', ');

  const lines = [
    `[CAD 원본 파일: ${parsedCad.fileName} | 버전: ${parsedCad.dwgVersion} | 파서: ${parsedCad.parserEngine}]`,
    `[표시 중인 주요 레이어]: ${layerSummary || '기본'}`,
    `[도면 내 추출 문자 목록 (좌표는 첨부 이미지 기준 x%, y% 0~100)] (총 ${items.length}건 중 주요 ${topItems.length}건):`
  ];
  topItems.forEach(it => {
    lines.push(`- (${it.x}%, ${it.y}%) [${it.layer}] ${it.text}`);
  });

  return {
    digestText: lines.join('\n'),
    extractedCount: items.length,
    sentCount: topItems.length
  };
}

/**
 * API 키 없이 오프라인으로도 동작하는 CAD 텍스트/좌표 기반 장비·실명 후보 즉시 추출기
 */
export function extractCandidatesOfflineFromCad(parsedCad, enabledLayersSet, projectToPct, floorHint = '') {
  const isOn = layer => !enabledLayersSet || enabledLayersSet.has(layer);
  const visibleTexts = [];

  parsedCad.texts.forEach(t => {
    if (!isOn(t.layer)) return;
    const pt = projectToPct(t.x, t.y);
    if (!pt.inBounds) return;
    visibleTexts.push({ ...t, px: pt.x, py: pt.y });
  });

  // 1. 실명(구역) 후보 추출
  const rooms = [];
  const seenRooms = new Set();
  visibleTexts.forEach(t => {
    if (!ROOM_KW.test(t.text)) return;
    const cleanName = t.text.slice(0, 22);
    if (seenRooms.has(cleanName)) return;
    seenRooms.add(cleanName);
    let zoneType = '기계실';
    if (/열원|보일러|냉동/.test(cleanName)) zoneType = '열원실';
    else if (/공조|ahu/i.test(cleanName)) zoneType = '공조실';
    else if (/저수|물탱크/.test(cleanName)) zoneType = '저수조실';
    else if (/휀|팬|환기/.test(cleanName)) zoneType = '환기실';
    rooms.push({
      name: cleanName,
      x: Math.max(2, Math.min(68, Math.round(t.px - 15))),
      y: Math.max(4, Math.min(68, Math.round(t.py - 12))),
      w: 30,
      h: 24,
      zoneType
    });
  });

  // 2. 장비 후보 추출 (기계설비 키워드/기호 매칭 + 인근 용량/규격 텍스트 자동 결합)
  const equipments = [];
  const usedIdx = new Set();
  const seenTag = new Set();

  visibleTexts.forEach((t, idx) => {
    if (usedIdx.has(idx)) return;
    if (ROOM_KW.test(t.text) && !SPEC_KW.test(t.text) && t.text.length < 14) return;

    let matchedCat = null;
    for (const r of MECH_RULES) {
      if (r.kw.test(t.text)) {
        matchedCat = r.cat;
        break;
      }
    }
    if (!matchedCat) return;

    // 인근(좌표 반경 12% 이내 또는 일람표 같은 가로 행)에 규격/용량/정압/제어방식 텍스트가 있으면 최대 4건 자동 결합
    const specParts = [];
    let extraNote = '';
    if (SPEC_KW.test(t.text)) specParts.push(t.text.trim());

    const nearbySpecs = [];
    for (let j = 0; j < visibleTexts.length; j++) {
      if (j === idx || usedIdx.has(j)) continue;
      const other = visibleTexts[j];
      const dx = other.px - t.px;
      const dy = Math.abs(other.py - t.py);
      const dist = Math.hypot(dx, dy);
      const sameScheduleRow = dy <= 2.4 && dx >= -4 && dx <= 42;
      if ((dist <= 11 || sameScheduleRow) && SPEC_KW.test(other.text)) {
        // 다른 장비 기호가 붙은 항목은 가로 결합 제외
        const isOtherEquip = MECH_RULES.some(r => r.kw.test(other.text)) && !SPEC_KW.test(other.text.replace(/[A-Z]{1,4}[-_ ]?\d+/gi, ''));
        if (!isOtherEquip) {
          nearbySpecs.push({ j, text: other.text.trim(), dist, sameScheduleRow, dx });
        }
      }
    }
    nearbySpecs
      .sort((a, b) => (a.sameScheduleRow === b.sameScheduleRow ? a.dist - b.dist : (a.sameScheduleRow ? -1 : 1)))
      .slice(0, 4)
      .forEach(sp => {
        if (!specParts.includes(sp.text)) {
          specParts.push(sp.text);
          usedIdx.add(sp.j);
        }
      });
    const capacity = specParts.join(' / ');

    // 가장 가까운 실명 찾기
    let nearestRoom = rooms[0] ? rooms[0].name : `${floorHint || 'B1'} 기계실`;
    let bestRoomDist = Infinity;
    rooms.forEach(rm => {
      const d = Math.hypot((rm.x + rm.w / 2) - t.px, (rm.y + rm.h / 2) - t.py);
      if (d < bestRoomDist) {
        bestRoomDist = d;
        nearestRoom = rm.name;
      }
    });

    // 태그 코드 추출
    const tagMatch = t.text.match(/\b([A-Z]{1,4}[-_ ]?\d{1,3}[A-Z]?)\b/);
    const drawingTag = tagMatch ? tagMatch[1] : '';
    const dedupKey = `${matchedCat}|${t.text.toLowerCase()}|${Math.round(t.px / 4)}_${Math.round(t.py / 4)}`;
    if (seenTag.has(dedupKey)) return;
    seenTag.add(dedupKey);

    const hasNameKorean = /[가-힣]/.test(t.text);
    const displayName = hasNameKorean
      ? t.text.slice(0, 32)
      : `${(CAT_LABEL[matchedCat] || '기계설비').split('(')[0].trim()} ${drawingTag || t.text.slice(0, 18)}`.trim();

    equipments.push({
      drawingTag: drawingTag || t.layer,
      cat: matchedCat,
      name: displayName,
      floor: floorHint || 'B1',
      location: nearestRoom,
      maker: '',
      model: '',
      capacity: capacity.slice(0, 120),
      power: '',
      qty: 1,
      perfTarget: '확인필요',
      x: t.px,
      y: t.py,
      confidence: capacity ? 'medium' : 'low',
      note: `CAD 레이어[${t.layer}] 자동 추출${extraNote ? ' · ' + extraNote : ''} · 현장 확인 권장`
    });
  });

  const meta = inferDrawingMetadata(parsedCad.fileName, visibleTexts.slice(0, 120).map(t => t.text).join(' '));
  return {
    drawingNo: meta.drawingNo,
    drawingTitle: meta.drawingTitle,
    floor: floorHint || meta.floor,
    drawingType: meta.drawingType,
    systemDomain: meta.systemDomain,
    relevance: meta.relevance === 'skip' && equipments.length > 0 ? 'medium' : meta.relevance,
    summary: `CAD 파일(${parsedCad.dwgVersion})에서 오프라인 자동 분석으로 [${meta.drawingType} / ${meta.systemDomain}] 분류 및 장비 후보 ${equipments.length}건, 구역 ${rooms.length}개를 추출했습니다. 실제 현장 현황과 대조 후 필요한 항목만 등록하세요.`,
    rooms: rooms.slice(0, 12),
    pipes: [],
    equipments: equipments.slice(0, 45)
  };
}

/**
 * 파일명·도면 문자에서 현장에 등록된 건물(동) 명칭을 자동 추론합니다.
 * 예: "생활관동_B1_평면도.dwg" 또는 "생활관_장비일람표.pdf" → 등록된 "생활관동" 매칭
 */
export function inferBuildingFromText(text = '', knownBuildings = []) {
  const hay = String(text || '').replace(/\s+/g, '').toLowerCase();
  if (!hay || !Array.isArray(knownBuildings) || !knownBuildings.length) return '';
  const candidates = knownBuildings
    .map(b => String(typeof b === 'string' ? b : (b && b.name) || '').trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  for (const name of candidates) {
    const clean = name.replace(/\s+/g, '').toLowerCase();
    if (clean && hay.includes(clean)) return name;
  }
  for (const name of candidates) {
    const clean = name.replace(/\s+/g, '').toLowerCase();
    if (clean.endsWith('동') && clean.length >= 3) {
      const stem = clean.slice(0, -1);
      if (hay.includes(stem)) return name;
    }
  }
  return '';
}

/**
 * 파일명 및 도면 내 문자 힌트로부터 도면번호·건물(동)·층·유형·계통·관련도를 즉시 사전 분류합니다.
 */
export function inferDrawingMetadata(fileName = '', extraText = '', knownBuildings = []) {
  const base = String(fileName || '').replace(/\.[^.]+$/, '').trim();
  const hay = `${base} ${extraText || ''}`;
  const building = inferBuildingFromText(hay, knownBuildings);

  const noMatch = /(?:^|[^A-Z0-9])([A-Z]{1,3}[- ]\d{2,4}[A-Z]?)(?=$|[^A-Z0-9])/.exec(base.toUpperCase());
  const drawingNo = noMatch ? noMatch[1].replace(/\s+/g, '-') : '';

  let floor = '전체';
  const bm = /(?:지하\s*(\d+)\s*층|(?:^|[^A-Z0-9])B(\d+)(?=$|[^A-Z0-9]))/i.exec(hay);
  const rm = /(옥상|옥탑|(?:^|[^A-Z0-9])(?:RF|PH|ROOF)(?=$|[^A-Z0-9]))/i.exec(hay);
  const fm = /(?:지상\s*(\d+)\s*층|(?:^|[^A-Z0-9])(\d{1,2})F(?=$|[^A-Z0-9]))/i.exec(hay);
  if (bm) floor = `B${bm[1] || bm[2]}`;
  else if (rm) floor = 'RF';
  else if (fm) floor = `${fm[1] || fm[2]}F`;

  let drawingType = '평면도';
  let drawingRole = 'mech_original';
  let relevance = 'high';
  if (/(표지|목차|도면목록|범례|legend|시방|특기시방|일반사항|cover|index)/i.test(hay)) {
    drawingType = '표지·범례·기타';
    relevance = 'skip';
  } else if (/(건축\s*평면|기반\s*도면|바탕\s*도면|arch\s*plan|floor\s*plan)/i.test(hay) || /^A[-_ ]?\d{2,4}/i.test(drawingNo)) {
    drawingType = '건축 평면도';
    drawingRole = 'base_plan';
    relevance = 'high';
  } else if (/(장비일람|장비표|기계장비|설비일람|일람표|schedule|equipment\s*list)/i.test(hay)) {
    drawingType = '장비일람표';
    relevance = 'high';
  } else if (/(계통도|계통|riser|schematic|diagram|흐름도|p&id)/i.test(hay)) {
    drawingType = '계통도';
    relevance = 'high';
  } else if (/(상세도|단면도|detail|section|설치상세)/i.test(hay)) {
    drawingType = '상세도';
    relevance = 'medium';
  } else if (/(배관도|덕트도|위생배관|급수배관|공조덕트|환기덕트|piping|duct)/i.test(hay)) {
    drawingType = '배관·덕트도';
    relevance = 'medium';
  } else if (/(평면도|배치도|기계실|열원실|공조실|펌프실|plan|layout)/i.test(hay)) {
    drawingType = '평면도';
    relevance = 'high';
  }
  if (/(준공|기반\s*도면|바탕\s*도면)/i.test(hay)) {
    drawingRole = 'base_plan';
  }
  if (/(현황도|실측|as[-_ ]?built)/i.test(hay)) {
    drawingRole = 'as_built';
  }

  let systemDomain = '종합';
  if (/(열원|냉난방|냉동기|보일러|냉각탑|열교환|냉온수|chiller|boiler|heating)/i.test(hay)) {
    systemDomain = '열원·냉난방';
  } else if (/(공조|환기|덕트|송풍|배기|급기|제연|ahu|hvac|duct|vent)/i.test(hay)) {
    systemDomain = '공조·환기';
  } else if (/(급수|급탕|위생|저수조|물탱크|부스터|plumb|water|sanit)/i.test(hay)) {
    systemDomain = '급수·급탕·위생';
  } else if (/(오배수|오수|배수|우수|정화조|집수정|drain|sew)/i.test(hay)) {
    systemDomain = '오·배수';
  } else if (/(자동제어|중앙감시|bms|bems|ddc|control)/i.test(hay)) {
    systemDomain = '자동제어';
  } else if (drawingType === '표지·범례·기타') {
    systemDomain = '기타';
  }

  return {
    building,
    drawingNo,
    drawingTitle: base || '새 기계설비 도면',
    floor,
    drawingType,
    drawingRole,
    systemDomain,
    relevance
  };
}
