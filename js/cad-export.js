// AutoCAD 2020-compatible DXF (AC1021 UTF-8) Exporter, AutoCAD Overlay Script (.scr) Generator,
// Bidirectional CAD Sync Bundle (banhee-cad-bundle-v1), and Real-World Scale Measurement Helpers.

import { CAT_LABEL } from './constants.js';
import { dateISO } from './utils.js';
import { inferDrawingMetadata } from './cad-parser.js';
import { buildInventorySpecFromValues, countFilledInventorySpec } from './spec-editor.js';

export const SVG_W = 1000;
export const SVG_H = 650;

// Default sheet width when no DWG bounds or scale calibration exist (20,000mm = 20m x 13m mechanical room)
export const DEFAULT_SHEET_WIDTH_MM = 20000;
export const DEFAULT_SHEET_HEIGHT_MM = 13000;

const PIPE_ACI = {
  '급수': 5,   // Blue
  '급탕': 30,  // Orange
  '냉수': 4,   // Cyan
  '온수': 1,   // Red
  '공조': 3,   // Green
  '배기': 8,   // Gray
  '배수': 6,   // Magenta
  '가스': 2    // Yellow
};

/**
 * Returns the real-world CAD bounding rectangle corresponding to SVG (0..1000, 0..650).
 * Always preserves the exact 1000:650 aspect ratio for distortion-free distance & DXF export.
 */
export function getEffectiveCadBounds(drw) {
  const b = drw && drw.cadBounds;
  if (b && Number.isFinite(b.viewMinX) && Number.isFinite(b.viewMaxX) &&
      Number.isFinite(b.viewMinY) && Number.isFinite(b.viewMaxY) &&
      (b.viewMaxX - b.viewMinX) > 1e-4 && (b.viewMaxY - b.viewMinY) > 1e-4) {
    return {
      minX: Number(b.viewMinX),
      maxX: Number(b.viewMaxX),
      minY: Number(b.viewMinY),
      maxY: Number(b.viewMaxY),
      calibrated: true,
      origin: b.origin || 'dwg'
    };
  }
  const mmPerSvg = Number(drw && drw.scaleMmPerSvgUnit);
  if (Number.isFinite(mmPerSvg) && mmPerSvg > 0) {
    return {
      minX: 0,
      maxX: SVG_W * mmPerSvg,
      minY: 0,
      maxY: SVG_H * mmPerSvg,
      calibrated: true,
      origin: 'calibrated'
    };
  }
  return {
    minX: 0,
    maxX: DEFAULT_SHEET_WIDTH_MM,
    minY: 0,
    maxY: DEFAULT_SHEET_HEIGHT_MM,
    calibrated: false,
    origin: 'default'
  };
}

/**
 * Converts SVG percentage coordinates (0..100, Y-down) to real-world AutoCAD mm coordinates (Y-up).
 */
export function pctToCadCoords(xPct, yPct, drw) {
  const b = getEffectiveCadBounds(drw);
  const spanX = b.maxX - b.minX;
  const spanY = b.maxY - b.minY;
  return {
    x: Math.round((b.minX + (Number(xPct) / 100) * spanX) * 100) / 100,
    y: Math.round((b.maxY - (Number(yPct) / 100) * spanY) * 100) / 100
  };
}

/**
 * Converts AutoCAD coordinates back to SVG percentage coordinates (0..100, Y-down).
 */
export function cadCoordsToPct(cadX, cadY, drw) {
  const b = getEffectiveCadBounds(drw);
  const spanX = Math.max(1e-6, b.maxX - b.minX);
  const spanY = Math.max(1e-6, b.maxY - b.minY);
  const xPct = ((Number(cadX) - b.minX) / spanX) * 100;
  const yPct = ((b.maxY - Number(cadY)) / spanY) * 100;
  return {
    x: Math.round(Math.max(1, Math.min(99, xPct)) * 10) / 10,
    y: Math.round(Math.max(1, Math.min(99, yPct)) * 10) / 10
  };
}

/**
 * Measures real-world distance in mm between two percentage points on the drawing.
 */
export function measurePctDistanceMm(x1Pct, y1Pct, x2Pct, y2Pct, drw) {
  const p1 = pctToCadCoords(x1Pct, y1Pct, drw);
  const p2 = pctToCadCoords(x2Pct, y2Pct, drw);
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

/**
 * Formats a millimeter distance cleanly in meters + mm for Korean MEP display.
 */
export function formatDistanceLabel(distMm, calibrated = true) {
  const mm = Math.max(0, Math.round(Number(distMm) || 0));
  const prefix = calibrated ? '' : '~';
  if (mm >= 1000) {
    const m = (mm / 1000).toFixed(2);
    return `${prefix}${m} m (${mm.toLocaleString()} mm)`;
  }
  return `${prefix}${mm.toLocaleString()} mm`;
}

/**
 * Computes new scaleMmPerSvgUnit from a user-calibrated 2-point real distance in meters.
 */
export function computeCalibratedScaleMmPerSvg(x1Pct, y1Pct, x2Pct, y2Pct, realMeters) {
  const dxSvg = ((Number(x2Pct) - Number(x1Pct)) / 100) * SVG_W;
  const dySvg = ((Number(y2Pct) - Number(y1Pct)) / 100) * SVG_H;
  const svgDist = Math.hypot(dxSvg, dySvg);
  const realMm = Number(realMeters) * 1000;
  if (!Number.isFinite(svgDist) || svgDist < 0.5 || !Number.isFinite(realMm) || realMm <= 0) {
    return null;
  }
  return Math.round((realMm / svgDist) * 10000) / 10000;
}

// ============================================================================
// Pure JS AutoCAD DXF Writer (AC1021 / AutoCAD 2007+ UTF-8 Native Korean)
// ============================================================================
function sanitizeDxfText(str) {
  return String(str || '').replace(/[\r\n]+/g, ' ').trim();
}

function fmtNum(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '0';
  return String(Math.round(v * 1000) / 1000);
}

export function exportDrawingToDxf(drw, db, options = {}) {
  const { includeFrame = true, includeZones = true, includePipes = true, includePins = true, includeDims = true } = options;
  const bounds = getEffectiveCadBounds(drw);
  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const unitRef = Math.max(100, Math.min(spanX, spanY));
  const pinRadius = Math.max(120, Math.round(unitRef * 0.014));
  const textH = Math.max(100, Math.round(unitRef * 0.013));
  const smallTextH = Math.max(80, Math.round(unitRef * 0.01));
  const titleTextH = Math.max(150, Math.round(unitRef * 0.02));

  const out = [];
  const push = (code, val) => { out.push(String(code)); out.push(String(val)); };

  let handleSeq = 0x100;
  const nextHandle = () => (handleSeq++).toString(16).toUpperCase();

  const layers = [
    { name: '0', color: 7, ltype: 'CONTINUOUS' },
    { name: 'BANHEE_FRAME', color: 8, ltype: 'CONTINUOUS' },
    { name: 'BANHEE_ZONE', color: 4, ltype: 'DASHED' },
    { name: 'BANHEE_PIPE', color: 5, ltype: 'CONTINUOUS' },
    { name: 'BANHEE_EQUIP', color: 3, ltype: 'CONTINUOUS' },
    { name: 'BANHEE_EQUIP_UNVERIFIED', color: 5, ltype: 'CONTINUOUS' },
    { name: 'BANHEE_MEMO', color: 1, ltype: 'CONTINUOUS' },
    { name: 'BANHEE_DIM', color: 2, ltype: 'CONTINUOUS' }
  ];

  // --- HEADER ---
  push(0, 'SECTION');
  push(2, 'HEADER');
  push(9, '$ACADVER'); push(1, 'AC1021');
  push(9, '$DWGCODEPAGE'); push(3, 'ANSI_949');
  push(9, '$INSUNITS'); push(70, 4); // Millimeters
  push(9, '$MEASUREMENT'); push(70, 1); // Metric
  push(9, '$EXTMIN'); push(10, fmtNum(bounds.minX)); push(20, fmtNum(bounds.minY)); push(30, 0);
  push(9, '$EXTMAX'); push(10, fmtNum(bounds.maxX)); push(20, fmtNum(bounds.maxY)); push(30, 0);
  push(0, 'ENDSEC');

  // --- TABLES ---
  push(0, 'SECTION');
  push(2, 'TABLES');

  // LTYPE Table
  push(0, 'TABLE');
  push(2, 'LTYPE');
  push(70, 2);
  push(0, 'LTYPE');
  push(2, 'CONTINUOUS');
  push(70, 0);
  push(3, 'Solid line');
  push(72, 65);
  push(73, 0);
  push(40, 0.0);

  push(0, 'LTYPE');
  push(2, 'DASHED');
  push(70, 0);
  push(3, 'Dashed __ __ __');
  push(72, 65);
  push(73, 2);
  push(40, fmtNum(unitRef * 0.02));
  push(49, fmtNum(unitRef * 0.012));
  push(49, fmtNum(-unitRef * 0.008));
  push(0, 'ENDTAB');

  // LAYER Table
  push(0, 'TABLE');
  push(2, 'LAYER');
  push(70, layers.length);
  for (const ly of layers) {
    push(0, 'LAYER');
    push(2, ly.name);
    push(70, 0);
    push(62, ly.color);
    push(6, ly.ltype);
  }
  push(0, 'ENDTAB');

  // STYLE Table
  push(0, 'TABLE');
  push(2, 'STYLE');
  push(70, 1);
  push(0, 'STYLE');
  push(2, 'STANDARD');
  push(70, 0);
  push(40, 0.0);
  push(41, 1.0);
  push(50, 0.0);
  push(71, 0);
  push(42, fmtNum(textH));
  push(3, 'malgun.ttf');
  push(4, '');
  push(0, 'ENDTAB');

  push(0, 'ENDSEC');

  // --- ENTITIES ---
  push(0, 'SECTION');
  push(2, 'ENTITIES');

  const emitLine = (layer, x1, y1, x2, y2, aci = null) => {
    push(0, 'LINE');
    push(5, nextHandle());
    push(8, layer);
    if (aci != null) push(62, aci);
    push(10, fmtNum(x1)); push(20, fmtNum(y1)); push(30, 0);
    push(11, fmtNum(x2)); push(21, fmtNum(y2)); push(31, 0);
  };

  const emitRect = (layer, x1, y1, x2, y2, aci = null, ltype = null) => {
    push(0, 'LWPOLYLINE');
    push(5, nextHandle());
    push(8, layer);
    if (aci != null) push(62, aci);
    if (ltype) push(6, ltype);
    push(90, 4);
    push(70, 1); // Closed
    push(10, fmtNum(x1)); push(20, fmtNum(y1));
    push(10, fmtNum(x2)); push(20, fmtNum(y1));
    push(10, fmtNum(x2)); push(20, fmtNum(y2));
    push(10, fmtNum(x1)); push(20, fmtNum(y2));
  };

  const emitCircle = (layer, cx, cy, r, aci = null) => {
    push(0, 'CIRCLE');
    push(5, nextHandle());
    push(8, layer);
    if (aci != null) push(62, aci);
    push(10, fmtNum(cx)); push(20, fmtNum(cy)); push(30, 0);
    push(40, fmtNum(r));
  };

  const emitText = (layer, x, y, height, text, aci = null, hAlign = 0) => {
    const clean = sanitizeDxfText(text);
    if (!clean) return;
    push(0, 'TEXT');
    push(5, nextHandle());
    push(8, layer);
    if (aci != null) push(62, aci);
    push(7, 'STANDARD');
    push(10, fmtNum(x)); push(20, fmtNum(y)); push(30, 0);
    push(40, fmtNum(height));
    push(1, clean);
    if (hAlign > 0) {
      push(72, hAlign);
      push(11, fmtNum(x)); push(21, fmtNum(y)); push(31, 0);
    }
  };

  // 1. Frame & Title Block
  if (includeFrame) {
    emitRect('BANHEE_FRAME', bounds.minX, bounds.minY, bounds.maxX, bounds.maxY, 8);
    const siteName = (db && (db.name || (db.facilityMeta && db.facilityMeta.facilityName))) || '반희설비';
    const titleStr = `[반희설비 현황도면] ${siteName} | ${drw.title || '기계설비 도면'} (${drw.floor || 'B1'}) | ${dateISO(0)}`;
    emitText('BANHEE_FRAME', bounds.minX + spanX * 0.015, bounds.maxY + titleTextH * 0.6, titleTextH, titleStr, 7);
  }

  // 2. Reconstructed Zones (Rooms)
  if (includeZones) {
    (drw.rooms || []).forEach(r => {
      const tl = pctToCadCoords(r.x, r.y, drw);
      const br = pctToCadCoords(r.x + r.w, r.y + r.h, drw);
      emitRect('BANHEE_ZONE', tl.x, br.y, br.x, tl.y, 4, 'DASHED');
      emitText('BANHEE_ZONE', tl.x + textH * 0.6, tl.y - textH * 1.4, textH * 1.05, r.name || '구역', 4);
    });
  }

  // 3. Pipes / Systems
  if (includePipes) {
    (drw.pipes || []).forEach(p => {
      const p1 = pctToCadCoords(p.x1, p.y1, drw);
      const p2 = pctToCadCoords(p.x2, p.y2, drw);
      const aci = PIPE_ACI[p.system] || 5;
      emitLine('BANHEE_PIPE', p1.x, p1.y, p2.x, p2.y, aci);
      emitCircle('BANHEE_PIPE', p1.x, p1.y, pinRadius * 0.25, aci);
      emitCircle('BANHEE_PIPE', p2.x, p2.y, pinRadius * 0.25, aci);
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const lbl = p.label ? `[${p.system || '배관'}] ${p.label}` : `[${p.system || '배관'}]`;
      emitText('BANHEE_PIPE', mx, my + smallTextH * 0.5, smallTextH, lbl, aci, 1);
    });
  }

  // 4. Equipment & Memo Pins
  if (includePins) {
    const equips = (db && db.equipments) || [];
    (drw.pins || []).forEach((pin, idx) => {
      const pt = pctToCadCoords(pin.x, pin.y, drw);
      const eq = pin.equipId ? equips.find(e => e.id === pin.equipId) : null;
      const isMemo = !pin.equipId;
      const layer = isMemo ? 'BANHEE_MEMO' : (pin.verified ? 'BANHEE_EQUIP' : 'BANHEE_EQUIP_UNVERIFIED');
      const aci = isMemo ? 1 : (pin.verified ? 3 : 5);

      // Concentric CAD marker + crosshair
      emitCircle(layer, pt.x, pt.y, pinRadius, aci);
      emitCircle(layer, pt.x, pt.y, pinRadius * 0.72, aci);
      emitLine(layer, pt.x - pinRadius * 1.35, pt.y, pt.x - pinRadius * 0.95, pt.y, aci);
      emitLine(layer, pt.x + pinRadius * 0.95, pt.y, pt.x + pinRadius * 1.35, pt.y, aci);
      emitLine(layer, pt.x, pt.y - pinRadius * 1.35, pt.x, pt.y - pinRadius * 0.95, aci);
      emitLine(layer, pt.x, pt.y + pinRadius * 0.95, pt.x, pt.y + pinRadius * 1.35, aci);

      // Pin Index inside circle
      emitText(layer, pt.x, pt.y - smallTextH * 0.45, smallTextH, String(idx + 1), aci, 1);

      // Equipment label & metadata below marker
      const nameStr = eq ? `${eq.id} ${eq.name}` : `[메모] ${pin.label || '현장메모'}`;
      const statusTag = pin.verified ? '[실측확인]' : '[미확인]';
      emitText(layer, pt.x, pt.y - pinRadius - textH * 1.15, textH, `${nameStr} ${statusTag}`, aci, 1);
      const subStr = eq
        ? [eq.capacity, eq.maker, pin.note].filter(Boolean).join(' / ')
        : (pin.note || '');
      if (subStr) {
        emitText(layer, pt.x, pt.y - pinRadius - textH * 2.3, smallTextH * 0.9, subStr.slice(0, 64), 8, 1);
      }
    });
  }

  // 5. Distance Measurements
  if (includeDims) {
    (drw.measurements || []).forEach(m => {
      const p1 = pctToCadCoords(m.x1, m.y1, drw);
      const p2 = pctToCadCoords(m.x2, m.y2, drw);
      const distMm = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      emitLine('BANHEE_DIM', p1.x, p1.y, p2.x, p2.y, 2);
      emitCircle('BANHEE_DIM', p1.x, p1.y, pinRadius * 0.22, 2);
      emitCircle('BANHEE_DIM', p2.x, p2.y, pinRadius * 0.22, 2);
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const lbl = m.label ? `${m.label}: ${formatDistanceLabel(distMm, bounds.calibrated)}` : formatDistanceLabel(distMm, bounds.calibrated);
      emitText('BANHEE_DIM', mx, my + smallTextH * 0.6, smallTextH, lbl, 2, 1);
    });
  }

  push(0, 'ENDSEC');
  push(0, 'EOF');

  return out.join('\r\n') + '\r\n';
}

// ============================================================================
// AutoCAD 2020 Direct Overlay Script (.scr) Generator
// ============================================================================
/**
 * Generates an AutoCAD 2020 Script (.scr) that overlays Banhee As-Built pins, pipes,
 * rooms, and measurements onto the engineer's original .dwg on dedicated BANHEE_* layers.
 */
export function exportAutoCadOverlayScript(drw, db) {
  const bounds = getEffectiveCadBounds(drw);
  const unitRef = Math.max(100, Math.min(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY));
  const pinR = Math.max(120, Math.round(unitRef * 0.014));
  const txtH = Math.max(100, Math.round(unitRef * 0.013));
  const equips = (db && db.equipments) || [];

  const lines = [
    '; Banhee Facility PWA -> AutoCAD 2020 As-Built Overlay Script',
    `; Drawing: ${sanitizeDxfText(drw.title || '')} (${sanitizeDxfText(drw.floor || '')}) | ${dateISO(0)}`,
    'CMDECHO 0',
    'OSMODE 0',
    '-LAYER N BANHEE_ZONE C 4 BANHEE_ZONE N BANHEE_PIPE C 5 BANHEE_PIPE N BANHEE_EQUIP C 3 BANHEE_EQUIP N BANHEE_MEMO C 1 BANHEE_MEMO N BANHEE_DIM C 2 BANHEE_DIM ',
    ''
  ];

  // Rooms
  if ((drw.rooms || []).length) {
    lines.push('-LAYER S BANHEE_ZONE ');
    (drw.rooms || []).forEach(r => {
      const tl = pctToCadCoords(r.x, r.y, drw);
      const br = pctToCadCoords(r.x + r.w, r.y + r.h, drw);
      lines.push(`RECTANG ${fmtNum(tl.x)},${fmtNum(br.y)} ${fmtNum(br.x)},${fmtNum(tl.y)}`);
      lines.push(`-TEXT ${fmtNum(tl.x + txtH * 0.5)},${fmtNum(tl.y - txtH * 1.4)} ${fmtNum(txtH)} 0 ${sanitizeDxfText(r.name || '구역')}`);
    });
  }

  // Pipes
  if ((drw.pipes || []).length) {
    lines.push('-LAYER S BANHEE_PIPE ');
    (drw.pipes || []).forEach(p => {
      const p1 = pctToCadCoords(p.x1, p.y1, drw);
      const p2 = pctToCadCoords(p.x2, p.y2, drw);
      lines.push(`LINE ${fmtNum(p1.x)},${fmtNum(p1.y)} ${fmtNum(p2.x)},${fmtNum(p2.y)} `);
      if (p.label) {
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2;
        lines.push(`-TEXT ${fmtNum(mx)},${fmtNum(my + txtH * 0.5)} ${fmtNum(txtH * 0.85)} 0 [${sanitizeDxfText(p.system)}] ${sanitizeDxfText(p.label)}`);
      }
    });
  }

  // Pins
  (drw.pins || []).forEach((pin, idx) => {
    const pt = pctToCadCoords(pin.x, pin.y, drw);
    const eq = pin.equipId ? equips.find(e => e.id === pin.equipId) : null;
    const isMemo = !pin.equipId;
    lines.push(`-LAYER S ${isMemo ? 'BANHEE_MEMO' : 'BANHEE_EQUIP'} `);
    lines.push(`CIRCLE ${fmtNum(pt.x)},${fmtNum(pt.y)} ${fmtNum(pinR)}`);
    const labelText = eq
      ? `#${idx + 1} ${eq.id} ${eq.name}${pin.verified ? ' [OK]' : ' [?]'}`
      : `#${idx + 1} ${pin.label || '메모'}: ${pin.note || ''}`;
    lines.push(`-TEXT ${fmtNum(pt.x + pinR * 1.2)},${fmtNum(pt.y)} ${fmtNum(txtH)} 0 ${sanitizeDxfText(labelText)}`);
  });

  // Measurements
  if ((drw.measurements || []).length) {
    lines.push('-LAYER S BANHEE_DIM ');
    (drw.measurements || []).forEach(m => {
      const p1 = pctToCadCoords(m.x1, m.y1, drw);
      const p2 = pctToCadCoords(m.x2, m.y2, drw);
      const distMm = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      lines.push(`LINE ${fmtNum(p1.x)},${fmtNum(p1.y)} ${fmtNum(p2.x)},${fmtNum(p2.y)} `);
      lines.push(`-TEXT ${fmtNum((p1.x + p2.x) / 2)},${fmtNum((p1.y + p2.y) / 2 + txtH * 0.5)} ${fmtNum(txtH * 0.85)} 0 ${formatDistanceLabel(distMm, bounds.calibrated)}`);
    });
  }

  lines.push('ZOOM E');
  lines.push('CMDECHO 1');
  lines.push('');
  return lines.join('\r\n');
}

// ============================================================================
// Bidirectional AutoCAD 2020 <-> Banhee Sync Bundle (banhee-cad-bundle-v1)
// ============================================================================
export function buildCadSyncBundle(drw, db) {
  const bounds = getEffectiveCadBounds(drw);
  const equips = (db && db.equipments) || [];
  const linkedIds = new Set((drw.pins || []).map(p => p.equipId).filter(Boolean));
  const linkedEquips = equips
    .filter(e => linkedIds.has(e.id))
    .map(e => ({
      id: e.id,
      building: e.building,
      floor: e.floor,
      cat: e.cat,
      catLabel: CAT_LABEL[e.cat] || e.cat,
      name: e.name,
      location: e.location,
      maker: e.maker,
      model: e.model,
      capacity: e.capacity,
      power: e.power,
      qty: e.qty || 1,
      perfTarget: e.perfTarget,
      ref: e.ref,
      inventorySpec: e.inventorySpec || {}
    }));

  return {
    schema: 'banhee-cad-bundle-v1',
    exportedAt: new Date().toISOString(),
    sourceApp: '반희설비 PWA',
    siteName: (db && db.name) || '',
    drawing: {
      id: drw.id,
      building: drw.building || '',
      drawingRole: drw.drawingRole || 'as_built',
      drawingNo: drw.drawingNo || '',
      title: drw.title || '',
      floor: drw.floor || 'B1',
      drawingType: drw.drawingType || '평면도',
      systemDomain: drw.systemDomain || '',
      sourceFileName: drw.sourceFileName || '',
      summary: drw.summary || '',
      viewMode: drw.viewMode || 'reconstructed',
      cadBounds: {
        viewMinX: bounds.minX,
        viewMaxX: bounds.maxX,
        viewMinY: bounds.minY,
        viewMaxY: bounds.maxY,
        units: 'mm',
        origin: bounds.origin
      },
      scaleMmPerSvgUnit: drw.scaleMmPerSvgUnit || null,
      baseImageUrl: drw.baseImageUrl || '',
      cadLayerImages: drw.cadLayerImages || null,
      rooms: (drw.rooms || []).map(r => {
        const tl = pctToCadCoords(r.x, r.y, drw);
        const br = pctToCadCoords(r.x + r.w, r.y + r.h, drw);
        return { ...r, cadMinX: tl.x, cadMaxY: tl.y, cadMaxX: br.x, cadMinY: br.y };
      }),
      pipes: (drw.pipes || []).map(p => {
        const p1 = pctToCadCoords(p.x1, p.y1, drw);
        const p2 = pctToCadCoords(p.x2, p.y2, drw);
        return { ...p, cadX1: p1.x, cadY1: p1.y, cadX2: p2.x, cadY2: p2.y };
      }),
      pins: (drw.pins || []).map(pin => {
        const pt = pctToCadCoords(pin.x, pin.y, drw);
        return { ...pin, cadX: pt.x, cadY: pt.y };
      }),
      measurements: (drw.measurements || []).map(m => {
        const p1 = pctToCadCoords(m.x1, m.y1, drw);
        const p2 = pctToCadCoords(m.x2, m.y2, drw);
        return {
          ...m,
          cadX1: p1.x, cadY1: p1.y, cadX2: p2.x, cadY2: p2.y,
          distanceMm: Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y))
        };
      })
    },
    equipments: linkedEquips
  };
}

/**
 * Converts AutoCAD 2020 LISP raw export (banhee-autocad-raw-v1) into a standard banhee-cad-bundle-v1 object.
 */
export function convertAutoCadRawToBundle(rawObj) {
  const dwgName = String(rawObj.dwgName || 'AutoCAD_도면.dwg');
  const bounds = rawObj.cadBounds || { viewMinX: 0, viewMinY: 0, viewMaxX: DEFAULT_SHEET_WIDTH_MM, viewMaxY: DEFAULT_SHEET_HEIGHT_MM, units: 'mm', origin: 'autocad' };
  const tempDrw = { cadBounds: bounds };
  const texts = Array.isArray(rawObj.texts) ? rawObj.texts : [];
  const blocks = Array.isArray(rawObj.blocks) ? rawObj.blocks : [];

  const meta = inferDrawingMetadata(dwgName, texts.slice(0, 80).map(t => t.text).join(' '));
  const roomKw = /(기계실|열원실|공조실|펌프실|저수조실|물탱크실|휀룸|팬룸|환기실|보일러실|냉동기실|전기실|방재실)/i;
  const catRules = [
    ['DRN', /(배수펌프|오수펌프|집수정|\bdp[-_ ]?\d+)/i],
    ['HPM', /(냉수펌프|온수펌프|냉각수펌프|순환펌프|\bcp[-_ ]?\d+|\bcwp[-_ ]?\d+)/i],
    ['PMP', /(펌프|pump|부스터|\bbp[-_ ]?\d+|\bp-\d+)/i],
    ['CHL', /(냉동기|냉온수기|chiller|\bch[-_ ]?\d+)/i],
    ['BOI', /(보일러|boiler|\bb-\d+)/i],
    ['HX', /(열교환기|heat\s*exchanger|\bhx[-_ ]?\d+)/i],
    ['CT', /(냉각탑|cooling\s*tower|\bct[-_ ]?\d+)/i],
    ['AHU', /(공조기|공기조화기|외조기|\bahu[-_ ]?\d+)/i],
    ['FAN', /(송풍기|배기팬|급기팬|환기팬|전열교환기|\bef[-_ ]?\d+|\bsf[-_ ]?\d+|\bfan[-_ ]?\d+)/i],
    ['TNK', /(저수조|물탱크|\bwt[-_ ]?\d+)/i],
    ['BAS', /(자동제어|ddc|bms|mcc|제어반|중앙감시)/i]
  ];
  const detectCat = str => {
    for (const [c, re] of catRules) if (re.test(str)) return c;
    return null;
  };

  const rooms = [];
  const seenRoom = new Set();
  const equipments = [];
  const pins = [];

  // 1. Extract rooms from AutoCAD TEXT/MTEXT
  texts.forEach(t => {
    const s = String(t.text || '').trim();
    if (!roomKw.test(s) || seenRoom.has(s.slice(0, 22))) return;
    seenRoom.add(s.slice(0, 22));
    const pt = cadCoordsToPct(t.x, t.y, tempDrw);
    rooms.push({
      name: s.slice(0, 22),
      x: Math.max(2, Math.min(68, Math.round(pt.x - 14))),
      y: Math.max(4, Math.min(68, Math.round(pt.y - 12))),
      w: 28,
      h: 24,
      color: '#eff6ff'
    });
  });

  // 2. Extract attributed INSERT blocks first (highest accuracy from AutoCAD 2020)
  blocks.forEach((blk, idx) => {
    const att = blk.attribs || {};
    const entries = Object.entries(att);
    const joined = `${blk.name || ''} ${entries.map(([k, v]) => `${k}:${v}`).join(' ')}`;
    const cat = detectCat(joined);
    if (!cat && entries.length === 0) return;
    const pick = keys => {
      for (const [k, v] of entries) {
        if (keys.some(re => re.test(k)) && String(v || '').trim()) return String(v).trim();
      }
      return '';
    };
    const tag = pick([/^tag$/i, /no|code|id|기호|번호/i]);
    const name = pick([/name|desc|equip|설비명|장비명|품명/i]) || tag || blk.name || `AutoCAD 장비 #${idx + 1}`;
    const cap = pick([/cap|spec|flow|규격|용량/i]);
    const power = pick([/kw|power|volt|전원|동력/i]);
    const maker = pick([/maker|mfr|제조사/i]);
    const model = pick([/model|형식|모델/i]);
    const pt = cadCoordsToPct(blk.x, blk.y, tempDrw);
    const tmpId = `acblk_${idx}`;
    equipments.push({
      id: tmpId,
      cat: cat || 'ETC',
      name,
      floor: meta.floor !== '전체' ? meta.floor : 'B1',
      location: rooms[0] ? rooms[0].name : `${meta.floor !== '전체' ? meta.floor : 'B1'} 기계실`,
      maker, model, capacity: cap, power,
      ref: `AutoCAD 블록(${blk.name || '-'} / 레이어:${blk.layer || '0'})`
    });
    pins.push({
      equipId: tmpId,
      label: name,
      cat: cat || 'ETC',
      x: pt.x,
      y: pt.y,
      verified: false,
      note: `AutoCAD 2020 속성블록[${blk.name || '-'}] 추출 (${Math.round(blk.x)}, ${Math.round(blk.y)})`
    });
  });

  // 3. Fallback: mechanical texts when no attributed blocks were matched
  if (!equipments.length) {
    texts.forEach((t, idx) => {
      const s = String(t.text || '').trim();
      if (!s || roomKw.test(s)) return;
      const cat = detectCat(s);
      if (!cat) return;
      const pt = cadCoordsToPct(t.x, t.y, tempDrw);
      const tmpId = `actxt_${idx}`;
      equipments.push({
        id: tmpId,
        cat,
        name: s.slice(0, 32),
        floor: meta.floor !== '전체' ? meta.floor : 'B1',
        location: rooms[0] ? rooms[0].name : `${meta.floor !== '전체' ? meta.floor : 'B1'} 기계실`,
        ref: `AutoCAD 문자(레이어:${t.layer || '0'})`
      });
      pins.push({
        equipId: tmpId,
        label: s.slice(0, 32),
        cat,
        x: pt.x,
        y: pt.y,
        verified: false,
        note: `AutoCAD 2020 문자 추출 [${t.layer || '0'}]`
      });
    });
  }

  return {
    schema: 'banhee-cad-bundle-v1',
    drawing: {
      drawingNo: meta.drawingNo,
      title: meta.drawingTitle,
      floor: meta.floor !== '전체' ? meta.floor : 'B1',
      drawingType: meta.drawingType,
      systemDomain: meta.systemDomain,
      sourceFileName: dwgName,
      summary: `AutoCAD 2020 직접 추출(${dwgName}): 블록 ${blocks.length}건 · 문자 ${texts.length}건에서 장비 ${equipments.length}대, 구역 ${rooms.length}개 자동 연동됨`,
      cadBounds: bounds,
      rooms: rooms.slice(0, 14),
      pipes: [],
      pins: pins.slice(0, 60),
      measurements: []
    },
    equipments: equipments.slice(0, 60)
  };
}

/**
 * Validates and imports a banhee-cad-bundle-v1 (or banhee-autocad-raw-v1) JSON.
 * Returns { drawing, addedEquips, updatedEquips, summary }.
 */
export function importCadSyncBundle(rawObj, db, generateNextCode, options = {}) {
  if (!rawObj || typeof rawObj !== 'object') {
    throw new Error('올바른 JSON 객체가 아닙니다.');
  }
  if (rawObj.schema === 'banhee-autocad-raw-v1') {
    rawObj = convertAutoCadRawToBundle(rawObj);
  }
  const drwSrc = rawObj.drawing || (rawObj.title ? rawObj : null);
  if (!drwSrc || typeof drwSrc !== 'object') {
    throw new Error('banhee-cad-bundle-v1 형식의 도면 데이터(drawing)가 없습니다.');
  }

  const fallbackBld = (db.buildings && db.buildings[0] && db.buildings[0].name) || '본관';
  const defaultBuilding = String(drwSrc.building || (options && options.defaultBuilding) || fallbackBld).trim() || fallbackBld;
  const floor = String(drwSrc.floor || 'B1').trim();
  const rawBounds = drwSrc.cadBounds && Number.isFinite(Number(drwSrc.cadBounds.viewMaxX))
    ? {
        viewMinX: Number(drwSrc.cadBounds.viewMinX),
        viewMaxX: Number(drwSrc.cadBounds.viewMaxX),
        viewMinY: Number(drwSrc.cadBounds.viewMinY),
        viewMaxY: Number(drwSrc.cadBounds.viewMaxY),
        units: drwSrc.cadBounds.units || 'mm',
        origin: drwSrc.cadBounds.origin || 'autocad'
      }
    : null;

  const tempDrwForCoords = { cadBounds: rawBounds, scaleMmPerSvgUnit: drwSrc.scaleMmPerSvgUnit || null };

  // 1. Register / merge equipments from bundle
  const idMap = new Map();
  let addedEquips = 0;
  let updatedEquips = 0;
  const incomingEquips = Array.isArray(rawObj.equipments) ? rawObj.equipments : [];
  const existingById = new Map((db.equipments || []).map(e => [e.id, e]));

  incomingEquips.forEach((src, idx) => {
    if (!src || !src.name) return;
    const cat = (src.cat && CAT_LABEL[src.cat]) ? src.cat : 'ETC';
    const bld = String(src.building || defaultBuilding).trim();
    const fl = String(src.floor || floor).trim();
    const srcKey = src.id || src.drawingTag || `tmp_${idx}`;

    if (src.id && existingById.has(src.id)) {
      const cur = existingById.get(src.id);
      if (src.maker && !cur.maker) cur.maker = src.maker;
      if (src.model && !cur.model) cur.model = src.model;
      if (src.capacity && !cur.capacity) cur.capacity = src.capacity;
      if (src.power && !cur.power) cur.power = src.power;
      if (src.location && !cur.location) cur.location = src.location;
      idMap.set(srcKey, cur.id);
      updatedEquips++;
      return;
    }

    const assignedId = (src.id && !existingById.has(src.id) && /^[^\s]+-[^\s]+-[A-Z_]+-\d+$/i.test(src.id))
      ? src.id
      : generateNextCode(bld, fl, cat);

    const existingSpec = (src.inventorySpec && typeof src.inventorySpec === 'object') ? src.inventorySpec : {};
    const hydratedSpec = countFilledInventorySpec(existingSpec).designTotal > 0
      ? existingSpec
      : buildInventorySpecFromValues({
          cat,
          baseSpec: existingSpec,
          maker: src.maker || '',
          model: src.model || '',
          capacity: src.capacity || '',
          power: src.power || '',
          formType: src.formType || '',
          airCtrl: src.airCtrl || '',
          ctrlType: src.ctrlType || '',
          mfgDate: src.mfgDate || '',
          ref: src.ref || '',
          name: src.name || '',
          specValues: src.specValues || [],
          sourceNote: `AutoCAD 연동(${drwSrc.sourceFileName || drwSrc.title || 'CAD'}) 자동 추출`
        });

    const newEq = {
      id: assignedId,
      building: bld,
      floor: fl,
      cat,
      name: String(src.name).trim(),
      location: String(src.location || `${fl} 기계실`).trim(),
      maker: String(src.maker || '').trim(),
      model: String(src.model || '').trim(),
      capacity: String(src.capacity || '').trim(),
      power: String(src.power || '').trim(),
      mfgDate: String(src.mfgDate || '').trim(),
      qty: Number(src.qty) || 1,
      cycle: src.cycle || '반기 1회',
      nextCheckDate: src.nextCheckDate || dateISO(30),
      perfTarget: src.perfTarget || '확인필요',
      ref: src.ref || `AutoCAD 패키지 연동 (${drwSrc.sourceFileName || drwSrc.title || 'CAD'})`,
      photoDataUrl: '',
      photos: [],
      inventorySpec: hydratedSpec,
      checklists: {},
      parts: [],
      logs: [{
        id: `l_${Date.now()}_${idx}`,
        date: dateISO(0),
        type: '메모',
        result: '해당없음',
        value: 'AutoCAD 패키지 가져오기',
        note: `"${drwSrc.title || drwSrc.sourceFileName || 'CAD 도면'}" 패키지에서 자동 등록됨`
      }]
    };
    db.equipments.unshift(newEq);
    existingById.set(assignedId, newEq);
    idMap.set(srcKey, assignedId);
    addedEquips++;
  });

  // 2. Map rooms, pipes, pins, measurements (supports both % coords and raw cadX/cadY)
  const rooms = (Array.isArray(drwSrc.rooms) ? drwSrc.rooms : []).map((r, i) => {
    let x = Number(r.x), y = Number(r.y), w = Number(r.w), h = Number(r.h);
    if (!Number.isFinite(x) && Number.isFinite(Number(r.cadMinX)) && rawBounds) {
      const tl = cadCoordsToPct(r.cadMinX, r.cadMaxY, tempDrwForCoords);
      const br = cadCoordsToPct(r.cadMaxX, r.cadMinY, tempDrwForCoords);
      x = tl.x; y = tl.y; w = Math.max(8, br.x - tl.x); h = Math.max(8, br.y - tl.y);
    }
    return {
      id: `rm_${Date.now()}_${i}`,
      name: String(r.name || `구역 ${i + 1}`).trim(),
      x: Math.max(0, Math.min(92, Number.isFinite(x) ? x : 6)),
      y: Math.max(0, Math.min(92, Number.isFinite(y) ? y : 10)),
      w: Math.max(8, Math.min(96, Number.isFinite(w) ? w : 30)),
      h: Math.max(8, Math.min(96, Number.isFinite(h) ? h : 28)),
      color: String(r.color || '#eff6ff')
    };
  });

  const pipes = (Array.isArray(drwSrc.pipes) ? drwSrc.pipes : []).map((p, i) => {
    let x1 = Number(p.x1), y1 = Number(p.y1), x2 = Number(p.x2), y2 = Number(p.y2);
    if (!Number.isFinite(x1) && Number.isFinite(Number(p.cadX1)) && rawBounds) {
      const pt1 = cadCoordsToPct(p.cadX1, p.cadY1, tempDrwForCoords);
      const pt2 = cadCoordsToPct(p.cadX2, p.cadY2, tempDrwForCoords);
      x1 = pt1.x; y1 = pt1.y; x2 = pt2.x; y2 = pt2.y;
    }
    return {
      id: `pp_${Date.now()}_${i}`,
      label: String(p.label || '').trim(),
      system: String(p.system || '급수').trim(),
      x1: Math.max(1, Math.min(99, Number.isFinite(x1) ? x1 : 10)),
      y1: Math.max(1, Math.min(99, Number.isFinite(y1) ? y1 : 50)),
      x2: Math.max(1, Math.min(99, Number.isFinite(x2) ? x2 : 90)),
      y2: Math.max(1, Math.min(99, Number.isFinite(y2) ? y2 : 50))
    };
  });

  const pins = (Array.isArray(drwSrc.pins) ? drwSrc.pins : []).map((pin, i) => {
    let x = Number(pin.x), y = Number(pin.y);
    if ((!Number.isFinite(x) || !Number.isFinite(y)) && Number.isFinite(Number(pin.cadX)) && rawBounds) {
      const pt = cadCoordsToPct(pin.cadX, pin.cadY, tempDrwForCoords);
      x = pt.x; y = pt.y;
    }
    const mappedId = pin.equipId
      ? (idMap.get(pin.equipId) || (existingById.has(pin.equipId) ? pin.equipId : ''))
      : '';
    const eqObj = mappedId ? existingById.get(mappedId) : null;
    return {
      id: `pin_${Date.now()}_${i}`,
      equipId: mappedId,
      label: String(pin.label || (eqObj ? eqObj.name : '현장 메모')).trim(),
      cat: String(pin.cat || (eqObj ? eqObj.cat : 'ETC')).trim(),
      x: Math.max(2, Math.min(98, Number.isFinite(x) ? x : (18 + (i % 5) * 16))),
      y: Math.max(3, Math.min(97, Number.isFinite(y) ? y : (22 + Math.floor(i / 5) * 20))),
      verified: Boolean(pin.verified),
      note: String(pin.note || '').trim()
    };
  });

  const measurements = (Array.isArray(drwSrc.measurements) ? drwSrc.measurements : []).map((m, i) => ({
    id: `ms_${Date.now()}_${i}`,
    label: String(m.label || '').trim(),
    x1: Math.max(1, Math.min(99, Number(m.x1) || 10)),
    y1: Math.max(1, Math.min(99, Number(m.y1) || 10)),
    x2: Math.max(1, Math.min(99, Number(m.x2) || 40)),
    y2: Math.max(1, Math.min(99, Number(m.y2) || 10))
  }));

  const hasLayers = drwSrc.cadLayerImages && typeof drwSrc.cadLayerImages === 'object';
  const baseImageUrl = typeof drwSrc.baseImageUrl === 'string' ? drwSrc.baseImageUrl : '';

  const newDrawing = {
    id: `drw_cad_${Date.now()}`,
    building: defaultBuilding,
    drawingRole: ['base_plan', 'mech_original', 'as_built'].includes(drwSrc.drawingRole)
      ? drwSrc.drawingRole
      : (pins.length === 0 ? 'base_plan' : 'mech_original'),
    drawingNo: String(drwSrc.drawingNo || '').trim(),
    title: String(drwSrc.title || drwSrc.sourceFileName || 'AutoCAD 연동 도면').trim(),
    floor,
    drawingType: String(drwSrc.drawingType || '평면도').trim(),
    systemDomain: String(drwSrc.systemDomain || '종합').trim(),
    sourceFileName: String(drwSrc.sourceFileName || '').trim(),
    baseImageUrl,
    viewMode: drwSrc.viewMode || ((baseImageUrl || hasLayers) ? (rooms.length ? 'hybrid' : 'original') : 'reconstructed'),
    summary: String(drwSrc.summary || 'AutoCAD 2020 정밀 연동 패키지로 가져온 도면입니다.').trim(),
    cadBounds: rawBounds,
    scaleMmPerSvgUnit: Number.isFinite(Number(drwSrc.scaleMmPerSvgUnit)) ? Number(drwSrc.scaleMmPerSvgUnit) : null,
    cadLayerImages: hasLayers ? drwSrc.cadLayerImages : null,
    layerVis: {
      bg: true,
      cadArch: true,
      cadEquip: true,
      cadAnnot: false,
      rooms: true,
      pipes: true,
      pins: true,
      dims: true,
      grid: true
    },
    rooms,
    pipes,
    pins,
    measurements,
    updatedAt: new Date().toISOString()
  };

  if (!Array.isArray(db.drawings)) db.drawings = [];
  db.drawings.unshift(newDrawing);

  return {
    drawing: newDrawing,
    addedEquips,
    updatedEquips,
    summary: `도면 "${newDrawing.title}" (핀 ${pins.length}건, 신규 장비 ${addedEquips}대, 기존 보강 ${updatedEquips}대) 가져오기 완료`
  };
}
