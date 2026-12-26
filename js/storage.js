import { dateISO, sortLogs } from './utils.js';

const IDB_NAME = 'facility_manager_pwa_db';
const IDB_VERSION = 1;
const STORE_KV = 'kv';

const KEY_MAIN_DB = 'main_db';
const KEY_LOCAL_HANDLE = 'local_file_handle';
const KEY_BACKUP_META = 'backup_meta';
const KEY_DRIVE_CFG = 'drive_config';
const KEY_GEMINI_CFG = 'gemini_config';

const LEGACY_V2_KEY = 'facility_pwa_db_v2';
const LEGACY_V1_KEY = 'facility_pwa_proto_v1';

let idbPromise = null;

function openIdb() {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(STORE_KV)) {
        idb.createObjectStore(STORE_KV);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return idbPromise;
}

export async function idbGet(key) {
  try {
    const idb = await openIdb();
    return await new Promise((resolve, reject) => {
      const tx = idb.transaction(STORE_KV, 'readonly');
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => resolve(req.result === undefined ? null : req.result);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    try {
      const raw = window.localStorage.getItem(`idb_fallback_${key}`);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }
}

export async function idbSet(key, value) {
  try {
    const idb = await openIdb();
    await new Promise((resolve, reject) => {
      const tx = idb.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch (e) {
    try {
      window.localStorage.setItem(`idb_fallback_${key}`, JSON.stringify(value));
      return true;
    } catch (_) {
      return false;
    }
  }
}

export async function idbDelete(key) {
  try {
    const idb = await openIdb();
    await new Promise((resolve, reject) => {
      const tx = idb.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {}
}

export function normalizeEquipmentObj(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id || !raw.name) return null;
  const photos = Array.isArray(raw.photos)
    ? raw.photos.filter(p => p && typeof p.dataUrl === 'string' && p.dataUrl).map(p => ({
        id: String(p.id || ('ph_' + Math.random().toString(36).slice(2, 8))),
        caption: String(p.caption || '').trim(),
        takenAt: String(p.takenAt || dateISO(0)).trim(),
        dataUrl: p.dataUrl
      }))
    : [];
  const primaryPhoto = typeof raw.photoDataUrl === 'string' ? raw.photoDataUrl : '';
  return {
    id: String(raw.id).trim(),
    building: String(raw.building || '본관').trim(),
    floor: String(raw.floor || 'B1').trim(),
    cat: String(raw.cat || 'PMP').trim(),
    name: String(raw.name).trim(),
    location: String(raw.location || '').trim(),
    maker: String(raw.maker || '').trim(),
    model: String(raw.model || '').trim(),
    capacity: String(raw.capacity || '').trim(),
    power: String(raw.power || '').trim(),
    mfgDate: String(raw.mfgDate || '').trim(),
    qty: Number(raw.qty) || 1,
    cycle: String(raw.cycle || '반기 1회').trim(),
    nextCheckDate: String(raw.nextCheckDate || '').trim(),
    perfTarget: String(raw.perfTarget || '확인필요').trim(),
    ref: String(raw.ref || '').trim(),
    photoDataUrl: primaryPhoto,
    photos,
    inventorySpec: (raw.inventorySpec && typeof raw.inventorySpec === 'object' && !Array.isArray(raw.inventorySpec)) ? raw.inventorySpec : {},
    checklists: (raw.checklists && typeof raw.checklists === 'object' && !Array.isArray(raw.checklists)) ? raw.checklists : {},
    parts: Array.isArray(raw.parts) ? raw.parts.map(p => ({
      id: String(p.id || ('p_' + Math.random().toString(36).slice(2, 8))),
      name: String(p.name || '').trim(),
      cycleMonths: Number(p.cycleMonths) || 12,
      nextDate: String(p.nextDate || '').trim()
    })).filter(p => p.name) : [],
    logs: sortLogs(Array.isArray(raw.logs) ? raw.logs.map(l => ({
      id: String(l.id || ('l_' + Math.random().toString(36).slice(2, 8))),
      date: String(l.date || dateISO(0)).trim(),
      type: String(l.type || '메모').trim(),
      result: String(l.result || '해당없음').trim(),
      value: String(l.value || '').trim(),
      note: String(l.note || '').trim()
    })) : [])
  };
}

export function normalizeBuildingInfo(raw, fallbackMeta) {
  const b = (raw && typeof raw === 'object') ? raw : {};
  const fm = (fallbackMeta && typeof fallbackMeta === 'object') ? fallbackMeta : {};
  return {
    name: String(b.name || fm.facilityName || 'OO빌딩 (예시)').trim(),
    roadAddress: String(b.roadAddress || fm.address || '').trim(),
    jibunAddress: String(b.jibunAddress || '').trim(),
    mainUse: String(b.mainUse || '').trim(),
    subUse: String(b.subUse || '').trim(),
    totalFloorArea: String(b.totalFloorArea || '').trim(),
    buildingArea: String(b.buildingArea || '').trim(),
    siteArea: String(b.siteArea || '').trim(),
    floorsUnder: String(b.floorsUnder || '').trim(),
    floorsAbove: String(b.floorsAbove || '').trim(),
    structure: String(b.structure || '').trim(),
    approvalDate: String(b.approvalDate || '').trim(),
    households: String(b.households || '').trim(),
    ownerManager: String(b.ownerManager || '').trim(),
    managerName: String(b.managerName || fm.inspector || '홍길동 (기계설비유지관리자)').trim(),
    managerGrade: String(b.managerGrade || '중급').trim(),
    managerAppointedDate: String(b.managerAppointedDate || '').trim(),
    ledgerSummary: String(b.ledgerSummary || '').trim()
  };
}

export const DRAWING_ROLES = {
  base_plan: {
    id: 'base_plan',
    short: '기반 도면',
    label: '기반 도면 (각종 준공도면)',
    badgeClass: 'badge-role-base',
    desc: '건축 평면도·준공 기계설비 도면 등 현장 현행화의 기준이 되는 각종 준공도면'
  },
  mech_original: {
    id: 'mech_original',
    short: '참고·일람 도면',
    label: '참고·일람 도면 (일람표·구도면)',
    badgeClass: 'badge-role-orig',
    desc: '장비일람표·계통도·구도면 등 제원 추출 및 현장 대조 참고용 도면'
  },
  as_built: {
    id: 'as_built',
    short: '실측 현황도',
    label: '실측 현황 도면 (현행화)',
    badgeClass: 'badge-role-live',
    desc: '기반 도면(준공도면)을 토대로 현장 실측·사진·변경을 반영해 최신화한 도면'
  }
};

export function inferFallbackDrawingRole(raw) {
  if (!raw || typeof raw !== 'object') return 'as_built';
  if (raw.drawingRole && DRAWING_ROLES[raw.drawingRole]) return raw.drawingRole;
  const typeText = `${raw.drawingType || ''} ${raw.title || ''} ${raw.sourceFileName || ''}`;
  if (/준공|건축\s*평면|기반\s*도면|바탕\s*도면|\bA[-_ ]?\d{2,4}/i.test(typeText)) return 'base_plan';
  const pins = Array.isArray(raw.pins) ? raw.pins : [];
  if (pins.length === 0 && raw.baseImageUrl) return 'base_plan';
  if (pins.length > 0 && pins.some(p => p.verified)) return 'as_built';
  if (raw.sourceFileName) return 'mech_original';
  return 'as_built';
}

export function normalizeDrawingObj(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, Number(v) || 0));
  return {
    id: String(raw.id),
    building: String(raw.building || '').trim(),
    drawingRole: inferFallbackDrawingRole(raw),
    drawingNo: String(raw.drawingNo || '').trim(),
    title: String(raw.title || '기계설비 현황 도면').trim(),
    floor: String(raw.floor || 'B1').trim(),
    drawingType: String(raw.drawingType || '평면도').trim(),
    systemDomain: String(raw.systemDomain || '').trim(),
    sourceFileName: String(raw.sourceFileName || '').trim(),
    baseImageUrl: typeof raw.baseImageUrl === 'string' ? raw.baseImageUrl : '',
    viewMode: ['reconstructed', 'hybrid', 'original'].includes(raw.viewMode) ? raw.viewMode : 'reconstructed',
    summary: String(raw.summary || '').trim(),
    rooms: Array.isArray(raw.rooms) ? raw.rooms.map(r => ({
      id: String(r.id || ('rm_' + Math.random().toString(36).slice(2, 7))),
      name: String(r.name || '구역').trim(),
      x: clamp(r.x, 0, 95),
      y: clamp(r.y, 0, 95),
      w: clamp(r.w || 25, 6, 100),
      h: clamp(r.h || 25, 6, 100),
      color: String(r.color || '#eff6ff')
    })) : [],
    pipes: Array.isArray(raw.pipes) ? raw.pipes.map(p => ({
      id: String(p.id || ('pp_' + Math.random().toString(36).slice(2, 7))),
      label: String(p.label || '').trim(),
      system: String(p.system || '급수').trim(),
      x1: clamp(p.x1, 0, 100),
      y1: clamp(p.y1, 0, 100),
      x2: clamp(p.x2, 0, 100),
      y2: clamp(p.y2, 0, 100)
    })) : [],
    pins: Array.isArray(raw.pins) ? raw.pins.map(pin => ({
      id: String(pin.id || ('pin_' + Math.random().toString(36).slice(2, 7))),
      equipId: pin.equipId ? String(pin.equipId).trim() : '',
      label: String(pin.label || '').trim(),
      cat: String(pin.cat || 'ETC').trim(),
      x: clamp(pin.x, 2, 98),
      y: clamp(pin.y, 2, 98),
      verified: Boolean(pin.verified),
      note: String(pin.note || '').trim()
    })) : [],
    cadBounds: (raw.cadBounds && Number.isFinite(Number(raw.cadBounds.viewMaxX))) ? {
      viewMinX: Number(raw.cadBounds.viewMinX),
      viewMaxX: Number(raw.cadBounds.viewMaxX),
      viewMinY: Number(raw.cadBounds.viewMinY),
      viewMaxY: Number(raw.cadBounds.viewMaxY),
      units: String(raw.cadBounds.units || 'mm'),
      origin: String(raw.cadBounds.origin || 'dwg')
    } : null,
    scaleMmPerSvgUnit: (Number.isFinite(Number(raw.scaleMmPerSvgUnit)) && Number(raw.scaleMmPerSvgUnit) > 0)
      ? Number(raw.scaleMmPerSvgUnit)
      : null,
    cadLayerImages: (raw.cadLayerImages && typeof raw.cadLayerImages === 'object') ? {
      arch: typeof raw.cadLayerImages.arch === 'string' ? raw.cadLayerImages.arch : '',
      equip: typeof raw.cadLayerImages.equip === 'string' ? raw.cadLayerImages.equip : '',
      annotation: typeof raw.cadLayerImages.annotation === 'string' ? raw.cadLayerImages.annotation : ''
    } : null,
    layerVis: (raw.layerVis && typeof raw.layerVis === 'object') ? {
      bg: raw.layerVis.bg !== false,
      cadArch: raw.layerVis.cadArch !== false,
      cadEquip: raw.layerVis.cadEquip !== false,
      cadAnnot: Boolean(raw.layerVis.cadAnnot),
      rooms: raw.layerVis.rooms !== false,
      pipes: raw.layerVis.pipes !== false,
      pins: raw.layerVis.pins !== false,
      dims: raw.layerVis.dims !== false,
      grid: raw.layerVis.grid !== false
    } : null,
    measurements: Array.isArray(raw.measurements) ? raw.measurements.map(m => ({
      id: String(m.id || ('ms_' + Math.random().toString(36).slice(2, 7))),
      label: String(m.label || '').trim(),
      x1: clamp(m.x1, 0, 100),
      y1: clamp(m.y1, 0, 100),
      x2: clamp(m.x2, 0, 100),
      y2: clamp(m.y2, 0, 100)
    })) : [],
    updatedAt: raw.updatedAt || new Date().toISOString()
  };
}

export function createSeedDrawings() {
  return [
    {
      id: 'drw_seed_b1',
      building: '본관',
      drawingRole: 'as_built',
      title: 'B1 기계실·열원실 현황 도면 (예시)',
      floor: 'B1',
      drawingType: '평면도',
      sourceFileName: '',
      baseImageUrl: '',
      viewMode: 'reconstructed',
      summary: '기반 도면에서 재구성된 실무자용 현황 도면 예시입니다. 장비 핀을 드래그해 실제 위치로 옮기고 현장 사진을 추가해 보세요.',
      rooms: [
        { id: 'rm_1', name: 'B1 기계실 (급수·배수)', x: 4, y: 10, w: 46, h: 78, color: '#eff6ff' },
        { id: 'rm_2', name: 'B1 열원실 (냉·난방)', x: 52, y: 10, w: 44, h: 52, color: '#fff7ed' },
        { id: 'rm_3', name: '별관 휀룸 (환기)', x: 52, y: 65, w: 44, h: 23, color: '#f0fdf4' }
      ],
      pipes: [
        { id: 'pp_1', label: '급수 주배관', system: '급수', x1: 12, y1: 42, x2: 46, y2: 42 },
        { id: 'pp_2', label: '냉온수 공급/환수', system: '냉수', x1: 56, y1: 36, x2: 92, y2: 36 },
        { id: 'pp_3', label: '지하 배기덕트', system: '배기', x1: 58, y1: 76, x2: 90, y2: 76 }
      ],
      pins: [
        { id: 'pin_1', equipId: '본관-B1-PMP-01', label: '부스터 급수펌프 #1', cat: 'PMP', x: 26, y: 42, verified: true, note: '기계실 출입구 우측 메인 급수라인' },
        { id: 'pin_2', equipId: '본관-B1-CHL-01', label: '흡수식 냉온수기 #1', cat: 'CHL', x: 74, y: 36, verified: false, note: '도면 기준 위치 · 현장 확인 필요' },
        { id: 'pin_3', equipId: '별관-B1-FAN-01', label: '지하 배기팬 #1', cat: 'FAN', x: 74, y: 76, verified: true, note: '벨트 교체 예정' }
      ],
      updatedAt: new Date().toISOString()
    }
  ];
}

export function createSeedEquipments() {
  return [
    {
      id: '본관-B1-PMP-01',
      building: '본관',
      floor: 'B1',
      cat: 'PMP',
      name: '부스터 급수펌프 #1',
      location: 'B1 기계실',
      maker: '한일산업',
      model: 'HBM-1500',
      capacity: '15kW / 1,200 LPM',
      power: '380V 3Φ 60Hz',
      mfgDate: '2021-04',
      qty: 1,
      cycle: '반기 1회',
      nextCheckDate: dateISO(3),
      perfTarget: '대상',
      ref: '도면 M-201 / 예시',
      photoDataUrl: '',
      parts: [
        { id: 'p1', name: '메커니컬 씰', cycleMonths: 12, nextDate: dateISO(10) },
        { id: 'p2', name: '체크밸브 패킹', cycleMonths: 24, nextDate: dateISO(115) }
      ],
      logs: [
        { id: 'l1', date: dateISO(-18), type: '점검', result: '적합', value: '토출압 5.8 bar / 전류 21.4A', note: '정격 운전 상태 양호, 소음·진동 특이사항 없음' },
        { id: 'l2', date: dateISO(-110), type: '부속교체', result: '해당없음', value: 'O-링 교체', note: '흡입 측 미세 누수 예방 정비 완료' }
      ]
    },
    {
      id: '본관-B1-CHL-01',
      building: '본관',
      floor: 'B1',
      cat: 'CHL',
      name: '흡수식 냉온수기 #1',
      location: 'B1 열원실',
      maker: '센추리코리아',
      model: 'ARH-300C',
      capacity: '300 USRT',
      power: '380V 3Φ 60Hz',
      mfgDate: '2019-09',
      qty: 1,
      cycle: '반기 1회',
      nextCheckDate: dateISO(22),
      perfTarget: '대상',
      ref: '도면 M-105 / 예시',
      photoDataUrl: '',
      parts: [
        { id: 'p3', name: '용액 필터', cycleMonths: 12, nextDate: dateISO(42) }
      ],
      logs: [
        { id: 'l3', date: dateISO(-32), type: '점검', result: '적합', value: '냉수 출구 7.2℃', note: '버너 점화 상태 및 진공도 정상 범위 확인' }
      ]
    },
    {
      id: '본관-RF-AHU-01',
      building: '본관',
      floor: 'RF',
      cat: 'AHU',
      name: '메인 공조기 #1',
      location: '옥상 공조실',
      maker: '신성이엔지',
      model: 'SA-250H',
      capacity: '25,000 CMH / 22kW',
      power: '380V 3Φ 60Hz',
      mfgDate: '2020-05',
      qty: 1,
      cycle: '반기 1회',
      nextCheckDate: dateISO(12),
      perfTarget: '대상',
      ref: '도면 M-302 / 예시',
      photoDataUrl: '',
      parts: [
        { id: 'p4', name: '미디움 필터', cycleMonths: 6, nextDate: dateISO(4) },
        { id: 'p5', name: 'V벨트 (B-68)', cycleMonths: 12, nextDate: dateISO(58) }
      ],
      logs: [
        { id: 'l4', date: dateISO(-15), type: '메모', result: '해당없음', value: '차압 180 Pa', note: '필터 오염도 상승으로 차주 교체 자재 반입 예정' }
      ]
    },
    {
      id: '별관-B1-FAN-01',
      building: '별관',
      floor: 'B1',
      cat: 'FAN',
      name: '지하 배기팬 #1',
      location: '별관 B1 휀룸',
      maker: '금성풍력',
      model: 'KSF-180',
      capacity: '18,000 CMH / 7.5kW',
      power: '380V 3Φ 60Hz',
      mfgDate: '2022-03',
      qty: 1,
      cycle: '분기 1회',
      nextCheckDate: dateISO(36),
      perfTarget: '비대상',
      ref: '현장 명판 확인 / 예시',
      photoDataUrl: '',
      parts: [
        { id: 'p6', name: '구동 V벨트', cycleMonths: 12, nextDate: dateISO(-5) },
        { id: 'p7', name: '베어링', cycleMonths: 24, nextDate: dateISO(180) }
      ],
      logs: [
        { id: 'l5', date: dateISO(-7), type: '점검', result: '부적합', value: '벨트 장력 저하', note: '기동 시 약한 마찰음 발생, V벨트 즉시 교체 필요' }
      ]
    },
    {
      id: '본관-1F-TNK-01',
      building: '본관',
      floor: '1F',
      cat: 'TNK',
      name: '스테인리스 저수조 #1',
      location: '1F 저수조실',
      maker: '대성산업',
      model: 'STS-100T',
      capacity: '100 톤',
      power: '해당없음',
      mfgDate: '2018-11',
      qty: 1,
      cycle: '반기 1회',
      nextCheckDate: dateISO(5),
      perfTarget: '대상',
      ref: '건축물대장·도면 / 예시',
      photoDataUrl: '',
      parts: [
        { id: 'p8', name: '정수위 밸브 패킹', cycleMonths: 18, nextDate: dateISO(95) }
      ],
      logs: [
        { id: 'l6', date: dateISO(-120), type: '수리', result: '적합', value: '맨홀 패킹 교체', note: '상반기 청소 및 수질검사 병행 완료' }
      ]
    }
  ];
}

export function normalizeBuildingItem(raw, fallbackName = '본관') {
  const b = (raw && typeof raw === 'object') ? raw : {};
  return {
    id: String(b.id || ('bld_' + Math.random().toString(36).slice(2, 8))),
    name: String(b.name || fallbackName).trim() || fallbackName,
    roadAddress: String(b.roadAddress || '').trim(),
    jibunAddress: String(b.jibunAddress || '').trim(),
    mainUse: String(b.mainUse || '').trim(),
    subUse: String(b.subUse || '').trim(),
    totalFloorArea: String(b.totalFloorArea || '').trim(),
    buildingArea: String(b.buildingArea || '').trim(),
    siteArea: String(b.siteArea || '').trim(),
    floorsUnder: String(b.floorsUnder || '').trim(),
    floorsAbove: String(b.floorsAbove || '').trim(),
    structure: String(b.structure || '').trim(),
    approvalDate: String(b.approvalDate || '').trim(),
    households: String(b.households || '').trim(),
    ledgerSummary: String(b.ledgerSummary || '').trim()
  };
}

export function computeSiteRollup(site) {
  const buildings = Array.isArray(site && site.buildings) ? site.buildings : [];
  let totalArea = 0;
  let buildingArea = 0;
  let siteArea = 0;
  let totalHouseholds = 0;
  let maxUnder = 0;
  let maxAbove = 0;
  const uses = new Set();

  buildings.forEach(b => {
    const ta = parseFloat(String(b.totalFloorArea || '').replace(/,/g, ''));
    if (!Number.isNaN(ta) && ta > 0) totalArea += ta;
    const ba = parseFloat(String(b.buildingArea || '').replace(/,/g, ''));
    if (!Number.isNaN(ba) && ba > 0) buildingArea += ba;
    const sa = parseFloat(String(b.siteArea || '').replace(/,/g, ''));
    if (!Number.isNaN(sa) && sa > 0) siteArea += sa;
    const hm = /(\d+)/.exec(String(b.households || '').replace(/,/g, ''));
    if (hm) totalHouseholds += parseInt(hm[1], 10);
    const fu = parseInt(b.floorsUnder, 10);
    if (!Number.isNaN(fu) && fu > maxUnder) maxUnder = fu;
    const fa = parseInt(b.floorsAbove, 10);
    if (!Number.isNaN(fa) && fa > maxAbove) maxAbove = fa;
    if (b.mainUse) uses.add(b.mainUse);
    if (b.subUse) uses.add(b.subUse);
  });

  return {
    buildingCount: buildings.length,
    totalFloorAreaSum: Math.round(totalArea * 100) / 100,
    buildingAreaSum: Math.round(buildingArea * 100) / 100,
    siteAreaSum: Math.round(siteArea * 100) / 100,
    totalHouseholds,
    maxUnder,
    maxAbove,
    mainUseCombined: Array.from(uses).join(', ')
  };
}

export function ensureBuildingInSite(site, buildingName) {
  if (!site) return null;
  if (!Array.isArray(site.buildings)) site.buildings = [];
  const name = String(buildingName || '').trim();
  if (!name) return null;
  let found = site.buildings.find(b => b.name === name);
  if (!found) {
    found = normalizeBuildingItem({
      name,
      roadAddress: site.roadAddress || (site.facilityMeta && site.facilityMeta.address) || ''
    }, name);
    site.buildings.push(found);
  }
  return found;
}

export function syncSiteDerivedMeta(site) {
  if (!site) return;
  const rollup = computeSiteRollup(site);
  site.facilityMeta = {
    facilityName: site.name || 'OO빌딩',
    address: site.roadAddress || (site.buildings[0] && site.buildings[0].roadAddress) || '',
    inspector: site.managerName || '홍길동 (기계설비유지관리자)'
  };
  const firstB = site.buildings[0] || normalizeBuildingItem({}, '본관');
  site.buildingInfo = {
    name: site.name || firstB.name,
    roadAddress: site.roadAddress || firstB.roadAddress,
    jibunAddress: firstB.jibunAddress,
    mainUse: rollup.mainUseCombined || firstB.mainUse,
    subUse: firstB.subUse,
    totalFloorArea: rollup.totalFloorAreaSum > 0 ? String(rollup.totalFloorAreaSum) : firstB.totalFloorArea,
    buildingArea: rollup.buildingAreaSum > 0 ? String(rollup.buildingAreaSum) : firstB.buildingArea,
    siteArea: rollup.siteAreaSum > 0 ? String(rollup.siteAreaSum) : firstB.siteArea,
    floorsUnder: rollup.maxUnder > 0 ? String(rollup.maxUnder) : firstB.floorsUnder,
    floorsAbove: rollup.maxAbove > 0 ? String(rollup.maxAbove) : firstB.floorsAbove,
    structure: firstB.structure,
    approvalDate: firstB.approvalDate,
    households: rollup.totalHouseholds > 0 ? `${rollup.totalHouseholds}세대` : firstB.households,
    ownerManager: site.ownerManager || '',
    managerName: site.managerName || '',
    managerGrade: site.managerGrade || '중급',
    managerAppointedDate: site.managerAppointedDate || '',
    ledgerSummary: firstB.ledgerSummary || ''
  };
}

export function normalizeSiteObj(raw, fallbackMeta) {
  const s = (raw && typeof raw === 'object') ? raw : {};
  const meta = s.facilityMeta || fallbackMeta || {};
  const bInfo = normalizeBuildingInfo(s.buildingInfo, meta);
  const equipments = Array.isArray(s.equipments) ? s.equipments.map(normalizeEquipmentObj).filter(Boolean) : [];
  const drawings = Array.isArray(s.drawings) ? s.drawings.map(normalizeDrawingObj).filter(Boolean) : [];

  let buildings = [];
  if (Array.isArray(s.buildings) && s.buildings.length) {
    buildings = s.buildings.map((b, i) => normalizeBuildingItem(b, i === 0 ? '본관' : `${i + 1}동`));
  } else {
    // v1/v2/v3 레거시 데이터에서 장비의 동(building) 목록을 자동 분리 생성
    const eqBldNames = [];
    equipments.forEach(e => {
      const bn = (e.building || '본관').trim();
      if (bn && !eqBldNames.includes(bn)) eqBldNames.push(bn);
    });
    if (!eqBldNames.length) eqBldNames.push('본관');
    buildings = eqBldNames.map((bn, idx) => normalizeBuildingItem(idx === 0 ? {
      name: bn,
      roadAddress: bInfo.roadAddress,
      jibunAddress: bInfo.jibunAddress,
      mainUse: bInfo.mainUse,
      subUse: bInfo.subUse,
      totalFloorArea: bInfo.totalFloorArea,
      buildingArea: bInfo.buildingArea,
      siteArea: bInfo.siteArea,
      floorsUnder: bInfo.floorsUnder,
      floorsAbove: bInfo.floorsAbove,
      structure: bInfo.structure,
      approvalDate: bInfo.approvalDate,
      households: bInfo.households,
      ledgerSummary: bInfo.ledgerSummary
    } : {
      name: bn,
      roadAddress: bInfo.roadAddress,
      mainUse: bInfo.mainUse
    }, bn));
  }

  // 장비에 존재하는 동 이름이 buildings에 누락되었으면 자동 보완
  equipments.forEach(e => {
    const bn = (e.building || '본관').trim();
    if (bn && !buildings.some(b => b.name === bn)) {
      buildings.push(normalizeBuildingItem({ name: bn, roadAddress: bInfo.roadAddress }, bn));
    }
  });

  const site = {
    id: String(s.id || ('site_' + Math.random().toString(36).slice(2, 8))),
    name: String(s.name || bInfo.name || meta.facilityName || 'OO빌딩 (예시)').trim(),
    ownerManager: String(s.ownerManager || bInfo.ownerManager || '').trim(),
    roadAddress: String(s.roadAddress || bInfo.roadAddress || meta.address || '').trim(),
    managerName: String(s.managerName || bInfo.managerName || meta.inspector || '홍길동 (기계설비유지관리자)').trim(),
    managerGrade: String(s.managerGrade || bInfo.managerGrade || '중급').trim(),
    managerAppointedDate: String(s.managerAppointedDate || bInfo.managerAppointedDate || '').trim(),
    buildings,
    manualChecks: (s.manualChecks && typeof s.manualChecks === 'object') ? { ...s.manualChecks } : {},
    safetyChecks: (s.safetyChecks && typeof s.safetyChecks === 'object') ? { ...s.safetyChecks } : {},
    vendorAuditChecks: (s.vendorAuditChecks && typeof s.vendorAuditChecks === 'object') ? { ...s.vendorAuditChecks } : {},
    facilityMeta: { ...meta },
    buildingInfo: bInfo,
    drawings,
    equipments
  };
  syncSiteDerivedMeta(site);
  return site;
}

export function createNewSite({
  name = '새 관리현장',
  ownerManager = '',
  roadAddress = '',
  managerName = '홍길동 (기계설비유지관리자)',
  managerGrade = '중급',
  firstBuildingName = '본관'
} = {}) {
  const site = normalizeSiteObj({
    id: 'site_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    name,
    ownerManager,
    roadAddress,
    managerName,
    managerGrade,
    buildings: [normalizeBuildingItem({ name: firstBuildingName || '본관', roadAddress }, '본관')],
    drawings: [],
    equipments: []
  });
  return site;
}

export function getActiveSite(rootDb) {
  if (!rootDb || !Array.isArray(rootDb.sites) || !rootDb.sites.length) return null;
  let found = rootDb.sites.find(s => s.id === rootDb.activeSiteId);
  if (!found) {
    found = rootDb.sites[0];
    rootDb.activeSiteId = found.id;
  }
  return found;
}

export function countAllEquipments(rootDb) {
  if (!rootDb) return 0;
  if (Array.isArray(rootDb.sites)) {
    return rootDb.sites.reduce((sum, s) => sum + (Array.isArray(s.equipments) ? s.equipments.length : 0), 0);
  }
  return Array.isArray(rootDb.equipments) ? rootDb.equipments.length : 0;
}

export function createDefaultDB(withSeed) {
  const seedBuildings = withSeed ? [
    normalizeBuildingItem({
      id: 'bld_main',
      name: '본관',
      roadAddress: '서울특별시 OO구 OO로 123',
      mainUse: '업무시설',
      totalFloorArea: '10200',
      buildingArea: '1020',
      siteArea: '1650',
      floorsUnder: '2',
      floorsAbove: '10',
      structure: '철근콘크리트구조',
      approvalDate: '2018-06-15'
    }, '본관'),
    normalizeBuildingItem({
      id: 'bld_annex',
      name: '별관',
      roadAddress: '서울특별시 OO구 OO로 123-1',
      mainUse: '근린생활·부속시설',
      totalFloorArea: '5000',
      buildingArea: '460',
      siteArea: '800',
      floorsUnder: '1',
      floorsAbove: '5',
      structure: '철근콘크리트구조',
      approvalDate: '2019-09-20'
    }, '별관')
  ] : [
    normalizeBuildingItem({ id: 'bld_main', name: '본관' }, '본관')
  ];

  const mainSite = normalizeSiteObj({
    id: 'site_default',
    name: withSeed ? 'OO빌딩 단지 (예시)' : '내 관리현장',
    ownerManager: withSeed ? 'OO빌딩 관리단' : '',
    roadAddress: withSeed ? '서울특별시 OO구 OO로 123' : '',
    managerName: '홍길동 (기계설비유지관리자)',
    managerGrade: '중급',
    buildings: seedBuildings,
    drawings: withSeed ? createSeedDrawings() : [],
    equipments: withSeed ? createSeedEquipments() : []
  });

  return {
    schemaVersion: 4,
    app: 'facility-manager-pwa',
    updatedAt: new Date().toISOString(),
    activeSiteId: mainSite.id,
    sites: [mainSite]
  };
}

export function sanitizeLoadedDB(parsed, fallbackMeta) {
  if (!parsed || typeof parsed !== 'object') return null;

  // v4 다중 관리현장 구조
  if (Array.isArray(parsed.sites) && parsed.sites.length > 0) {
    const sites = parsed.sites.map(s => normalizeSiteObj(s, fallbackMeta));
    const activeId = sites.some(s => s.id === parsed.activeSiteId) ? parsed.activeSiteId : sites[0].id;
    return {
      schemaVersion: 4,
      app: 'facility-manager-pwa',
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      activeSiteId: activeId,
      sites
    };
  }

  // v1/v2/v3 단일 현장 구조 자동 업그레이드
  const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.equipments) ? parsed.equipments : null);
  if (!arr) return null;
  const legacySite = normalizeSiteObj(Array.isArray(parsed) ? { equipments: arr } : parsed, fallbackMeta);
  return {
    schemaVersion: 4,
    app: 'facility-manager-pwa',
    updatedAt: parsed.updatedAt || new Date().toISOString(),
    activeSiteId: legacySite.id,
    sites: [legacySite]
  };
}

export async function loadMainDB() {
  const stored = await idbGet(KEY_MAIN_DB);
  if (stored && (Array.isArray(stored.sites) || Array.isArray(stored.equipments))) {
    const upgraded = sanitizeLoadedDB(stored);
    if (upgraded) return upgraded;
  }

  // 기존 프로토타입 localStorage 데이터 자동 마이그레이션
  try {
    const rawV2 = window.localStorage.getItem(LEGACY_V2_KEY);
    if (rawV2 !== null) {
      const migrated = sanitizeLoadedDB(JSON.parse(rawV2));
      if (migrated) {
        await idbSet(KEY_MAIN_DB, migrated);
        return migrated;
      }
    }
    const rawV1 = window.localStorage.getItem(LEGACY_V1_KEY);
    if (rawV1 !== null) {
      const migrated = sanitizeLoadedDB(JSON.parse(rawV1));
      if (migrated) {
        await idbSet(KEY_MAIN_DB, migrated);
        return migrated;
      }
    }
  } catch (e) {}

  const initial = createDefaultDB(true);
  await idbSet(KEY_MAIN_DB, initial);
  return initial;
}

export async function saveMainDB(db) {
  return idbSet(KEY_MAIN_DB, db);
}

export async function saveRememberedFileHandle(handle) {
  return idbSet(KEY_LOCAL_HANDLE, handle);
}

export async function getRememberedFileHandle() {
  return idbGet(KEY_LOCAL_HANDLE);
}

export async function loadBackupMeta() {
  return (await idbGet(KEY_BACKUP_META)) || {};
}

export async function saveBackupMeta(actionLabel) {
  const meta = { lastAction: actionLabel, lastAt: new Date().toISOString() };
  await idbSet(KEY_BACKUP_META, meta);
  return meta;
}

export async function loadDriveConfig() {
  const cfg = (await idbGet(KEY_DRIVE_CFG)) || {};
  return {
    clientId: cfg.clientId || '',
    fileName: cfg.fileName || 'facility_db.json',
    autoSync: Boolean(cfg.autoSync)
  };
}

export async function saveDriveConfig(cfg) {
  return idbSet(KEY_DRIVE_CFG, cfg);
}

export async function loadGeminiConfig() {
  const cfg = (await idbGet(KEY_GEMINI_CFG)) || {};
  return {
    apiKey: cfg.apiKey || '',
    model: cfg.model || 'gemini-helium'
  };
}

export async function saveGeminiConfig(cfg) {
  return idbSet(KEY_GEMINI_CFG, cfg);
}
