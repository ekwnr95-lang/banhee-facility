import { STATUTORY_GROUPS, CAT_LABEL } from './constants.js';
import { dateISO, escapeHtml, readDocumentOrImageFile } from './utils.js';
import { loadGeminiConfig, ensureBuildingInSite, DRAWING_ROLES } from './storage.js';
import { analyzeDrawingWithGemini } from './gemini-ocr.js';
import { buildInventorySpecFromValues, summarizeInventorySpec } from './spec-editor.js';
import { renderPdfDataUrlToImage, isRenderableImageUrl } from './pdf-renderer.js';
import {
  isCadFileName,
  parseCadFile,
  renderCadToCanvasData,
  renderCadCategoryLayers,
  buildCadAiDigest,
  extractCandidatesOfflineFromCad,
  inferDrawingMetadata
} from './cad-parser.js';

const DRAWING_TYPES = ['건축 평면도', '장비일람표', '평면도', '계통도', '배관·덕트도', '상세도', '표지·범례·기타'];
const SYSTEM_DOMAINS = ['열원·냉난방', '공조·환기', '급수·급탕·위생', '오·배수', '자동제어', '종합', '기타'];

const TYPE_PRIORITY = {
  '장비일람표': 1,
  '평면도': 2,
  '계통도': 3,
  '배관·덕트도': 4,
  '상세도': 5,
  '표지·범례·기타': 6
};

const ZONE_COLORS = {
  '기계실': '#eff6ff',
  '열원실': '#fff7ed',
  '공조실': '#ecfdf5',
  '저수조실': '#ecfeff',
  '환기실': '#f0fdf4',
  '기타': '#f8fafc'
};

const SIM_BATCH_DRAWINGS = [
  {
    fileName: 'M-000_도면목록_및_범례.pdf',
    ext: 'pdf',
    analysis: {
      drawingNo: 'M-000',
      drawingTitle: '기계설비 도면목록 및 범례',
      floor: '전체',
      drawingType: '표지·범례·기타',
      systemDomain: '기타',
      relevance: 'skip',
      summary: '도면 목차 및 범례 표지입니다. 장비 등록 및 현황 도면 생성에서 자동 제외(권장) 처리되었습니다.',
      rooms: [],
      pipes: [],
      equipments: []
    }
  },
  {
    fileName: 'M-001_기계설비_장비일람표.pdf',
    ext: 'pdf',
    analysis: {
      drawingNo: 'M-001',
      drawingTitle: '기계설비 장비일람표',
      floor: '전체',
      drawingType: '장비일람표',
      systemDomain: '종합',
      relevance: 'high',
      summary: '장비일람표에서 주요 장비 5대의 상세 제원(풍량·정압·풍량제어방식·양정·유량·동력 등)을 추출했습니다. 등록 시 법정 현황표([별지 제1호서식]) 설계값 표에 자동 기입됩니다.',
      rooms: [],
      pipes: [],
      equipments: [
        {
          drawingTag: 'AHU-1', cat: 'AHU', name: '공기조화기 #1 (저층부)', floor: 'B1', location: 'B1 공조실',
          maker: '신성엔지니어링', model: 'SAH-280', formType: '단일덕트 VAV', airCtrl: '회전수 제어', humidType: '기화식',
          capacity: '28,000 CMH / 정압 450Pa / 15kW / 인버터', power: '380V / 29A 3Φ 60Hz', qty: 1, perfTarget: '대상', x: 20, y: 28, confidence: 'high',
          specValues: [
            { label: '송풍기 동력', value: '15', unit: 'kW' },
            { label: '정압', value: '450', unit: 'Pa' },
            { label: '송풍기 회전수', value: '1,180', unit: 'rpm' },
            { label: '송풍기 풍량', value: '28,000 / 22,000', unit: 'CMH' },
            { label: '열교환기(코일)능력', value: '120 / 185', unit: 'kW' },
            { label: '냉온수 입구 온도', value: '7', unit: '℃' },
            { label: '냉온수 출구 온도', value: '12', unit: '℃' },
            { label: '가습량', value: '18', unit: 'kg/h' },
            { label: '필터', value: '프리+미디엄(610×610×150)', unit: '매/규격' }
          ],
          note: '장비일람표 M-001 기준 · 인버터 변풍량 제어'
        },
        {
          drawingTag: 'BP-1', cat: 'PMP', name: '부스터 급수펌프 #1', floor: 'B1', location: 'B1 기계실',
          maker: '한일산업', model: 'HBM-1500', formType: '다단원심 부스터', ctrlType: '대수 제어, 회전수 제어',
          capacity: '15kW / 1,200 LPM / H=65m', power: '380V / 28A 3Φ 60Hz', qty: 1, perfTarget: '대상', x: 40, y: 35, confidence: 'high',
          specValues: [
            { label: '양정', value: '65', unit: 'M' },
            { label: '유량', value: '1,200', unit: 'LPM' },
            { label: '동력', value: '15', unit: 'kW' },
            { label: '회전수', value: '1,750', unit: 'rpm' },
            { label: '전압', value: '380', unit: 'V' },
            { label: '정격전류', value: '28', unit: 'A' }
          ],
          note: '장비일람표 M-001 기준 · 현장 명판 대조 권장'
        },
        {
          drawingTag: 'HX-1', cat: 'HX', name: '급탕 판형열교환기 #1', floor: 'B1', location: 'B1 열원실',
          maker: '알파라발', model: 'M10-BFM', formType: '판형', usage: '급탕용',
          capacity: '450,000 kcal/h (523 kW)', power: '', qty: 1, perfTarget: '대상', x: 60, y: 35, confidence: 'high',
          specValues: [
            { label: '1차측 입·출구 온도', value: '80 / 60', unit: '℃' },
            { label: '1차측 입·출구 압력', value: '0.6 / 0.55', unit: 'MPa' },
            { label: '2차측 입·출구 온도', value: '15 / 60', unit: '℃' },
            { label: '2차측 입·출구 압력', value: '0.45 / 0.4', unit: 'MPa' }
          ],
          note: '장비일람표 M-001 기준'
        },
        {
          drawingTag: 'EXP-1', cat: 'EXP', name: '밀폐식 팽창탱크 #1', floor: 'B1', location: 'B1 열원실',
          maker: '대성기계', model: 'DSE-800', formType: '밀폐식', usage: '난방용', maxPress: '0.7 MPa',
          capacity: '800L / 0.7MPa', power: '', qty: 1, perfTarget: '대상', x: 78, y: 35, confidence: 'medium',
          specValues: [
            { label: '최고 사용 압력', value: '0.7', unit: 'MPa' },
            { label: '탱크 용량', value: '800', unit: 'ℓ' }
          ],
          note: '봉입압력 현장 게이지 실측 필요'
        },
        {
          drawingTag: 'EF-2', cat: 'FAN', name: '지하주차장 배기팬 #2', floor: 'B1', location: 'B1 휀룸',
          maker: '금성풍력', model: 'KAF-1100', formType: '축류팬', airCtrl: '정풍량',
          capacity: '22,000 CMH / 정압 350Pa / 11kW', power: '380V / 21A 3Φ', qty: 1, perfTarget: '비대상', x: 70, y: 72, confidence: 'low',
          specValues: [
            { label: '풍량', value: '22,000', unit: 'CMH' },
            { label: '정압', value: '350', unit: 'Pa' },
            { label: '동력', value: '11', unit: 'kW' },
            { label: '회전수', value: '1,450', unit: 'rpm' },
            { label: '모터 전압', value: '380', unit: 'V' },
            { label: '모터 전류', value: '21', unit: 'A' }
          ],
          note: '리모델링 교체 가능성 — 현장 존재 여부 확인'
        }
      ]
    }
  },
  {
    fileName: 'M-101_B1_기계실_장비배치도.dwg',
    ext: 'dwg',
    analysis: {
      drawingNo: 'M-101',
      drawingTitle: 'B1 기계실·열원실 장비배치도',
      floor: 'B1',
      drawingType: '평면도',
      systemDomain: '종합',
      relevance: 'high',
      summary: 'B1 기계실 평면도에서 구역 3개, 주배관 3개와 장비 위치 좌표를 추출했습니다. BP-1·HX-1·EF-2는 일람표 제원과 자동 연결됩니다.',
      rooms: [
        { name: '급수·위생 기계실', x: 5, y: 12, w: 42, h: 74, zoneType: '기계실' },
        { name: '열원실 (냉·난방)', x: 50, y: 12, w: 45, h: 46, zoneType: '열원실' },
        { name: '배기 휀룸', x: 50, y: 61, w: 45, h: 25, zoneType: '환기실' }
      ],
      pipes: [
        { label: '급수 주배관', system: '급수', x1: 12, y1: 35, x2: 42, y2: 35 },
        { label: '온수 공급배관', system: '온수', x1: 54, y1: 36, x2: 90, y2: 36 },
        { label: '배기 주덕트', system: '배기', x1: 56, y1: 73, x2: 90, y2: 73 }
      ],
      equipments: [
        { drawingTag: 'BP-1', cat: 'PMP', name: '부스터 급수펌프', floor: 'B1', location: 'B1 기계실', maker: '', model: '', capacity: '15kW', power: '', qty: 1, perfTarget: '대상', x: 24, y: 35, confidence: 'high', note: '평면도 위치 기준' },
        { drawingTag: 'SP-1', cat: 'DRN', name: '지하 집수정 배수펌프 #1', floor: 'B1', location: 'B1 기계실 집수정', maker: '', model: '', capacity: '3.7kW / 350 LPM', power: '380V 3Φ', qty: 1, perfTarget: '비대상', x: 24, y: 68, confidence: 'medium', note: '평면도에만 표기됨 · 현장 확인 필요' },
        { drawingTag: 'HX-1', cat: 'HX', name: '급탕 열교환기', floor: 'B1', location: 'B1 열원실', maker: '', model: '', capacity: '', power: '', qty: 1, perfTarget: '대상', x: 64, y: 36, confidence: 'medium', note: '평면도 위치 기준' },
        { drawingTag: 'EF-2', cat: 'FAN', name: '배기팬 #2', floor: 'B1', location: 'B1 휀룸', maker: '', model: '', capacity: '', power: '', qty: 1, perfTarget: '비대상', x: 72, y: 73, confidence: 'low', note: '평면도 위치 기준' }
      ]
    }
  },
  {
    fileName: 'M-201_열원_계통도.pdf',
    ext: 'pdf',
    analysis: {
      drawingNo: 'M-201',
      drawingTitle: '열원·급탕 설비 계통도',
      floor: '전체',
      drawingType: '계통도',
      systemDomain: '열원·냉난방',
      relevance: 'high',
      summary: '열원 계통의 주요 배관 흐름과 열교환기·팽창탱크 연결 구조를 재구성했습니다.',
      rooms: [
        { name: '1차 열원 공급 계통', x: 6, y: 14, w: 40, h: 70, zoneType: '열원실' },
        { name: '2차 급탕·난방 부하측', x: 52, y: 14, w: 42, h: 70, zoneType: '기계실' }
      ],
      pipes: [
        { label: '열원 공급 헤더', system: '온수', x1: 12, y1: 38, x2: 88, y2: 38 },
        { label: '팽창·보급수 라인', system: '급수', x1: 58, y1: 62, x2: 86, y2: 62 }
      ],
      equipments: [
        { drawingTag: 'HX-1', cat: 'HX', name: '급탕 판형열교환기 #1', floor: 'B1', location: 'B1 열원실', maker: '', model: '', capacity: '', power: '', qty: 1, perfTarget: '대상', x: 32, y: 38, confidence: 'high', note: '계통도 연결 노드' },
        { drawingTag: 'EXP-1', cat: 'EXP', name: '밀폐식 팽창탱크 #1', floor: 'B1', location: 'B1 열원실', maker: '', model: '', capacity: '800L', power: '', qty: 1, perfTarget: '대상', x: 72, y: 62, confidence: 'high', note: '계통도 연결 노드' }
      ]
    }
  }
];

function buildCategoryOptionsHtml(selectedCode = '') {
  return STATUTORY_GROUPS.map(g => {
    const opts = g.items.map(item =>
      `<option value="${item.code}" ${selectedCode === item.code ? 'selected' : ''}>${item.code} · ${escapeHtml(item.name)}</option>`
    ).join('');
    return `<optgroup label="${g.no}. ${escapeHtml(g.name)}">${opts}</optgroup>`;
  }).join('');
}

function normalizeTagKey(tag) {
  const clean = String(tag || '').trim().toUpperCase().replace(/[\s_]+/g, '-');
  if (!clean || clean.length < 2 || /^(신규|미표기|기타|NONE|N\/A)$/.test(clean)) return '';
  if (!/\d/.test(clean)) return '';
  return clean.replace(/[^A-Z0-9]/g, '');
}

/**
 * 일괄 업로드된 여러 도면(예: 장비일람표 + 평면도 + 계통도) 사이에
 * 동일 기호(BP-1, HX-1 등)가 중복 등장할 때:
 * - 장비일람표의 상세 제원을 마스터로 유지하고
 * - 평면도/계통도 쪽은 '위치 핀 연동 전용(_pinOnly)'으로 자동 병합해 중복 장비 등록을 방지합니다.
 */
export function autoMergeBatchCandidates(queue) {
  const orderedSheets = [...queue]
    .filter(item => Array.isArray(item.candidates) && item.candidates.length > 0)
    .sort((a, b) => (TYPE_PRIORITY[a.autoCategory] || 9) - (TYPE_PRIORITY[b.autoCategory] || 9));

  // 이전 자동 병합 상태 초기화
  orderedSheets.forEach(item => {
    item.candidates.forEach(c => {
      if (c._pinOnly) {
        c._pinOnly = false;
        c._mergedMasterCid = '';
        c._mergedMasterLabel = '';
      }
    });
  });

  const masterByKey = new Map();
  let mergedCount = 0;

  for (const item of orderedSheets) {
    const sheetTag = item.drawingNo ? `${item.drawingNo} ${item.autoCategory}` : item.autoTitle;
    const sheetBld = String(item.building || '').trim();
    for (const c of item.candidates) {
      const bldKey = String(c.building || sheetBld || '').trim().toLowerCase();
      const tagKey = normalizeTagKey(c.drawingTag);
      const fallbackKey = !tagKey && c.name
        ? `${c.cat}|${(c.floor || '').toUpperCase()}|${c.name.replace(/\s+/g, '').toLowerCase()}`
        : '';
      const baseKey = tagKey ? `TAG:${tagKey}` : (fallbackKey ? `NAME:${fallbackKey}` : '');
      const key = baseKey ? (bldKey ? `BLD:${bldKey}|${baseKey}` : baseKey) : '';
      if (!key) continue;

      const existing = masterByKey.get(key);
      if (!existing) {
        masterByKey.set(key, { cand: c, sheetUid: item.uid, sheetTag });
      } else if (existing.sheetUid !== item.uid) {
        // 다른 도면에서 동일 기호 발견 → 마스터 제원 보강 + 현재 시트는 위치 핀 연동 전용으로 전환
        const m = existing.cand;
        if (!m.building && (c.building || sheetBld)) m.building = c.building || sheetBld;
        if (!m.maker && c.maker) m.maker = c.maker;
        if (!m.model && c.model) m.model = c.model;
        if ((!m.capacity || c.capacity.length > m.capacity.length) && c.capacity) m.capacity = c.capacity;
        if (!m.power && c.power) m.power = c.power;
        if (m.floor === '전체' && c.floor && c.floor !== '전체') m.floor = c.floor;
        if (!m.location && c.location) m.location = c.location;
        // 법정 현황표([별지 제1호서식]) 상세 필드·설계값도 누락 없이 마스터로 병합
        ['formType', 'airCtrl', 'ctrlType', 'startType', 'refrigerant', 'humidType', 'maxPress', 'usage'].forEach(k => {
          if (!m[k] && c[k]) m[k] = c[k];
        });
        if (Array.isArray(c.specValues) && c.specValues.length) {
          if (!Array.isArray(m.specValues)) m.specValues = [];
          const existingLabels = new Set(m.specValues.map(s => String(s.label || '').replace(/\s+/g, '').toLowerCase()));
          c.specValues.forEach(sv => {
            const keyLbl = String(sv && sv.label || '').replace(/\s+/g, '').toLowerCase();
            if (sv && sv.value && keyLbl && !existingLabels.has(keyLbl)) {
              m.specValues.push({ ...sv });
              existingLabels.add(keyLbl);
            }
          });
        }

        c._selected = false;
        c._pinOnly = true;
        c._mergedMasterCid = m._cid;
        c._mergedMasterLabel = existing.sheetTag;
        mergedCount++;
      }
    }
  }
  return mergedCount;
}

export class DrawingBatchController {
  constructor({
    getDB,
    persistDB,
    generateNextCode,
    showToast,
    openSettingsModal,
    findSimilarEquipment,
    getDefaultBuildingName,
    syncFacilityMetaFromBuilding,
    onRequestRender,
    onBatchCommitted
  }) {
    this.getDB = getDB;
    this.persistDB = persistDB;
    this.generateNextCode = generateNextCode;
    this.showToast = showToast;
    this.openSettingsModal = openSettingsModal;
    this.findSimilarEquipment = findSimilarEquipment;
    this.getDefaultBuildingName = getDefaultBuildingName || null;
    this.syncFacilityMetaFromBuilding = syncFacilityMetaFromBuilding || null;
    this.onRequestRender = onRequestRender;
    this.onBatchCommitted = onBatchCommitted;

    this.queue = [];
    this.activeUid = null;
    this.running = false;
    this.abortRequested = false;
    this.progress = { done: 0, total: 0, text: '', tone: '' };
    this.categoryFilter = 'ALL';
    this.candSheetFilter = 'ALL';
    this.cadLayersExpanded = false;
    this.lastMergedCount = 0;
    this.uploadRole = 'auto'; // 'auto' | 'base_plan' | 'mech_original' | 'as_built'
    this.uploadBuilding = ''; // '' -> 활성 건물 자동 추종 | '__auto__' -> 파일명 자동판별 | 특정 동 이름
  }

  getSiteBuildingNames() {
    const db = this.getDB();
    const set = new Set();
    ((db && db.buildings) || []).forEach(b => { if (b && b.name) set.add(String(b.name).trim()); });
    ((db && db.equipments) || []).forEach(e => { if (e && e.building) set.add(String(e.building).trim()); });
    if (!set.size) set.add('본관');
    return Array.from(set);
  }

  getFallbackBuildingName() {
    const names = this.getSiteBuildingNames();
    const preferred = this.getDefaultBuildingName ? String(this.getDefaultBuildingName() || '').trim() : '';
    if (preferred && names.includes(preferred)) return preferred;
    return names[0] || '본관';
  }

  getEffectiveUploadBuilding() {
    const names = this.getSiteBuildingNames();
    if (this.uploadBuilding === '__auto__') return '__auto__';
    if (this.uploadBuilding && this.uploadBuilding.trim()) return this.uploadBuilding.trim();
    return this.getFallbackBuildingName() || names[0] || '본관';
  }

  resolveBuildingForFile(fileName = '', extraText = '') {
    const mode = this.getEffectiveUploadBuilding();
    const names = this.getSiteBuildingNames();
    if (mode === '__auto__') {
      const meta = inferDrawingMetadata(fileName, extraText, names);
      return meta.building || this.getFallbackBuildingName();
    }
    return mode;
  }

  getQueueCount() {
    return this.queue.length;
  }

  getActiveItem() {
    if (!this.queue.length) return null;
    let found = this.queue.find(q => q.uid === this.activeUid);
    if (!found) {
      found = this.queue[0];
      this.activeUid = found.uid;
    }
    return found;
  }

  refreshItemCadRender(item) {
    if (!item || !item.parsedCad) return null;
    const rendered = renderCadToCanvasData(item.parsedCad, item.cadEnabledLayers, item.cadRenderOpts);
    item.cadRenderCache = rendered;
    item.drawingFile = {
      isPdf: false,
      isCad: true,
      fileName: item.fileName,
      dataUrl: rendered.dataUrl,
      previewImageUrl: rendered.dataUrl
    };
    return rendered;
  }

  applyAnalysisToItem(item, res, sourceLabel) {
    const validType = DRAWING_TYPES.includes(res.drawingType) ? res.drawingType : item.autoCategory;
    const validDomain = SYSTEM_DOMAINS.includes(res.systemDomain) ? res.systemDomain : item.autoSystem;
    const rel = ['high', 'medium', 'skip'].includes(res.relevance) ? res.relevance : 'high';

    item.analysis = res;
    item.drawingNo = (res.drawingNo || item.drawingNo || '').trim();
    item.autoTitle = (res.drawingTitle || item.autoTitle || item.fileName.replace(/\.[^.]+$/, '')).trim();
    item.autoFloor = (res.floor || item.autoFloor || 'B1').trim();
    item.autoCategory = validType;
    item.autoSystem = validDomain;
    item.relevance = item.drawingRole === 'base_plan' ? (rel === 'skip' ? 'medium' : rel) : rel;
    item.includeMap = item.drawingRole === 'base_plan' || item.drawingRole === 'as_built' || (rel !== 'skip' && validType !== '표지·범례·기타' && validType !== '장비일람표');

    const rawEquips = res.equipments || [];
    const itemBuilding = (item.building || this.getFallbackBuildingName()).trim();
    item.building = itemBuilding;
    item.candidates = rawEquips.map((eq, i) => ({
      ...eq,
      _cid: `cid_${item.uid}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      _sourceUid: item.uid,
      _selected: rel !== 'skip',
      _pinOnly: false,
      _mergedMasterCid: '',
      _mergedMasterLabel: '',
      building: String(eq.building || itemBuilding).trim(),
      floor: eq.floor || (item.autoFloor !== '전체' ? item.autoFloor : 'B1'),
      location: eq.location || `${(eq.floor || (item.autoFloor !== '전체' ? item.autoFloor : 'B1'))} 기계실`,
      qty: Number(eq.qty) || 1,
      perfTarget: eq.perfTarget || '확인필요',
      x: typeof eq.x === 'number' ? eq.x : (16 + (i % 4) * 22),
      y: typeof eq.y === 'number' ? eq.y : (24 + Math.floor(i / 4) * 24)
    }));

    item.status = 'done';
    item.statusMsg = item.drawingRole === 'base_plan'
      ? `${sourceLabel} · [기반 도면(준공) · ${validType}] 구역 ${(res.rooms || []).length}개 · 장비 ${item.candidates.length}건`
      : `${sourceLabel} · [${validType}/${validDomain}] 장비 ${item.candidates.length}건`;
  }

  async addFilesToQueue(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;

    this.running = true;
    this.progress = { done: 0, total: files.length, text: `도면 ${files.length}건 불러오는 중...`, tone: '' };
    this.onRequestRender();

    const siteBuildings = this.getSiteBuildingNames();
    let added = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const meta = inferDrawingMetadata(file.name, '', siteBuildings);
      const chosenBuilding = this.resolveBuildingForFile(file.name);
      const chosenRole = this.uploadRole === 'auto' ? (meta.drawingRole || 'mech_original') : this.uploadRole;
      const isBasePlan = chosenRole === 'base_plan';
      const item = {
        uid: `dq_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        fileName: file.name,
        ext: isCadFileName(file.name) ? ext : (ext === 'pdf' ? 'pdf' : 'img'),
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        status: 'loading',
        statusMsg: '파일 읽는 중...',
        drawingFile: null,
        parsedCad: null,
        cadEnabledLayers: null,
        cadRenderOpts: { smartFit: true, showTexts: true, monochromeWalls: false },
        cadRenderCache: null,
        building: chosenBuilding,
        drawingNo: meta.drawingNo,
        autoTitle: meta.drawingTitle,
        autoFloor: meta.floor,
        autoCategory: meta.drawingType,
        drawingRole: chosenRole,
        autoSystem: meta.systemDomain,
        relevance: isBasePlan ? 'high' : meta.relevance,
        includeMap: isBasePlan || chosenRole === 'as_built' || (meta.relevance !== 'skip' && meta.drawingType !== '장비일람표' && meta.drawingType !== '표지·범례·기타'),
        analysis: null,
        candidates: []
      };
      this.queue.push(item);
      if (!this.activeUid) this.activeUid = item.uid;
      this.progress = { done: i, total: files.length, text: `[${i + 1}/${files.length}] "${file.name}" 로드 중...`, tone: '' };
      this.onRequestRender();

      try {
        if (isCadFileName(file.name)) {
          const parsed = await parseCadFile(file, msg => {
            item.statusMsg = msg;
            this.progress.text = `[${i + 1}/${files.length}] ${msg}`;
          });
          item.parsedCad = parsed;
          item.cadEnabledLayers = new Set(parsed.defaultEnabledLayers);
          this.refreshItemCadRender(item);

          // CAD 내부 문자로 사전 분류 정교화 (사용자가 명시적으로 건물·역할을 고른 경우 유지)
          const cadHint = parsed.texts.slice(0, 80).map(t => t.text).join(' ');
          const refined = inferDrawingMetadata(file.name, cadHint, siteBuildings);
          item.drawingNo = refined.drawingNo || item.drawingNo;
          item.autoFloor = refined.floor;
          item.autoCategory = refined.drawingType;
          item.autoSystem = refined.systemDomain;
          if (this.getEffectiveUploadBuilding() === '__auto__' && refined.building) {
            item.building = refined.building;
          }
          if (this.uploadRole === 'auto') {
            item.drawingRole = refined.drawingRole || item.drawingRole;
            item.relevance = item.drawingRole === 'base_plan' ? 'high' : refined.relevance;
            item.includeMap = item.drawingRole === 'base_plan' || item.drawingRole === 'as_built' || (refined.relevance !== 'skip' && refined.drawingType !== '장비일람표' && refined.drawingType !== '표지·범례·기타');
          }

          item.status = 'ready';
          item.statusMsg = item.drawingRole === 'base_plan'
            ? `${parsed.dwgVersion} · 레이어 ${parsed.layers.length}개 · 기반 도면(준공) 준비 완료 (바로 등록 또는 AI·CAD 장비 추출 가능)`
            : `${parsed.dwgVersion} · 레이어 ${parsed.layers.length}개 · 문자 ${parsed.stats.totalTexts}건 (분석 대기)`;
        } else {
          item.drawingFile = await readDocumentOrImageFile(file, 2000, 0.88, 1);
          const pgNote = (item.drawingFile.isPdf && item.drawingFile.pageCount > 1)
            ? ` (${item.drawingFile.pageNum}/${item.drawingFile.pageCount}쪽)`
            : '';
          item.status = 'ready';
          item.statusMsg = item.drawingRole === 'base_plan'
            ? `${item.ext.toUpperCase()}${pgNote} 기반 도면(준공) 이미지 준비 완료 · 바로 등록하거나 AI로 장비도 추출할 수 있습니다`
            : `${item.ext.toUpperCase()}${pgNote} 준비 완료 · AI 분류·인식 대기`;
        }
        added++;
      } catch (err) {
        item.status = 'error';
        item.statusMsg = `로드 실패: ${err && err.message ? err.message : err}`;
      }
      this.progress.done = i + 1;
    }

    this.running = false;
    this.progress = {
      done: files.length,
      total: files.length,
      text: `${added}건 도면이 대기열에 추가되었습니다. [전체 AI 자동 분류·인식] 또는 [CAD 일괄 오프라인 분석]을 실행하세요.`,
      tone: added > 0 ? 'ok' : 'error'
    };
    this.onRequestRender();
  }

  async runBatchAi(targetUids = null) {
    if (this.running) return;
    const targets = targetUids
      ? this.queue.filter(q => targetUids.includes(q.uid) && q.drawingFile)
      : this.queue.filter(q => (q.status === 'ready' || q.status === 'error') && q.drawingFile);

    if (!targets.length) {
      this.showToast('분석할 대기 도면이 없습니다.');
      return;
    }

    const cfg = await loadGeminiConfig();
    if (!cfg.apiKey) {
      this.progress = {
        done: 0,
        total: targets.length,
        text: 'Gemini API 키가 필요합니다. 설정에서 키를 입력해 주세요. (DWG/DXF 파일은 [CAD 일괄 오프라인 분석]으로 키 없이도 추출 가능합니다)',
        tone: 'warn'
      };
      this.onRequestRender();
      this.openSettingsModal('ai');
      return;
    }

    this.running = true;
    this.abortRequested = false;
    let okCount = 0;
    let failCount = 0;

    for (let i = 0; i < targets.length; i++) {
      if (this.abortRequested) break;
      const item = targets[i];
      this.activeUid = item.uid;
      item.status = 'analyzing';
      item.statusMsg = `Gemini AI (${cfg.model}) 자동 분류·인식 중...`;
      this.progress = {
        done: i,
        total: targets.length,
        text: `[${i + 1}/${targets.length}] "${item.fileName}" AI 자동 분류 및 장비 인식 중...`,
        tone: ''
      };
      this.onRequestRender();

      try {
        let cadDigestText = '';
        if (item.parsedCad) {
          const rendered = item.cadRenderCache || this.refreshItemCadRender(item);
          cadDigestText = buildCadAiDigest(item.parsedCad, item.cadEnabledLayers, rendered.projectToPct).digestText;
        }
        const res = await analyzeDrawingWithGemini({
          apiKey: cfg.apiKey,
          model: cfg.model,
          dataUrl: item.drawingFile.dataUrl,
          floorHint: item.autoFloor === '전체' ? '' : item.autoFloor,
          fileName: item.fileName,
          cadDigestText
        });
        this.applyAnalysisToItem(item, res, 'AI 분류·인식 완료');
        okCount++;
      } catch (err) {
        item.status = 'error';
        item.statusMsg = `AI 분석 실패: ${err && err.message ? err.message : err}`;
        failCount++;
      }
      this.progress.done = i + 1;
      this.onRequestRender();
    }

    this.running = false;
    this.lastMergedCount = autoMergeBatchCandidates(this.queue);
    const totalEquips = this.getAllCandidates().filter(c => c._selected).length;
    const abortedNote = this.abortRequested ? ' (사용자 중단됨)' : '';
    const mergeNote = this.lastMergedCount > 0 ? ` · 도면 간 중복 기호 ${this.lastMergedCount}건 자동 병합됨` : '';
    this.progress = {
      done: okCount + failCount,
      total: targets.length,
      text: `일괄 AI 분류·인식 완료${abortedNote}: 성공 ${okCount}건${failCount ? `, 실패 ${failCount}건` : ''} · 검토 대상 장비 ${totalEquips}대${mergeNote}`,
      tone: okCount > 0 ? 'ok' : 'error'
    };
    this.onRequestRender();
  }

  runBatchOfflineCad(targetUids = null) {
    const targets = targetUids
      ? this.queue.filter(q => targetUids.includes(q.uid) && q.parsedCad)
      : this.queue.filter(q => q.parsedCad && q.status !== 'done');
    if (!targets.length) {
      this.showToast('오프라인 분석할 DWG/DXF 도면이 없습니다.');
      return;
    }
    targets.forEach(item => {
      const rendered = item.cadRenderCache || this.refreshItemCadRender(item);
      const res = extractCandidatesOfflineFromCad(
        item.parsedCad,
        item.cadEnabledLayers,
        rendered.projectToPct,
        item.autoFloor === '전체' ? '' : item.autoFloor
      );
      this.applyAnalysisToItem(item, res, '오프라인 CAD 추출');
    });
    this.lastMergedCount = autoMergeBatchCandidates(this.queue);
    this.progress = {
      done: targets.length,
      total: targets.length,
      text: `CAD 도면 ${targets.length}건 오프라인 자동 분류·추출 완료${this.lastMergedCount ? ` · 동일 기호 ${this.lastMergedCount}건 병합됨` : ''}`,
      tone: 'ok'
    };
    this.onRequestRender();
  }

  loadSimulationBatch() {
    const simBuilding = this.getEffectiveUploadBuilding() === '__auto__'
      ? this.getFallbackBuildingName()
      : this.getEffectiveUploadBuilding();
    this.queue = SIM_BATCH_DRAWINGS.map((sim, idx) => {
      const uid = `dq_sim_${Date.now()}_${idx}`;
      const item = {
        uid,
        fileName: sim.fileName,
        ext: sim.ext,
        sizeKb: 840 + idx * 320,
        status: 'done',
        statusMsg: '',
        drawingFile: { isPdf: sim.ext === 'pdf', isCad: sim.ext === 'dwg', fileName: sim.fileName, dataUrl: '', previewImageUrl: '' },
        parsedCad: null,
        cadEnabledLayers: null,
        cadRenderOpts: { smartFit: true, showTexts: true, monochromeWalls: false },
        cadRenderCache: null,
        building: simBuilding,
        drawingNo: sim.analysis.drawingNo,
        autoTitle: sim.analysis.drawingTitle,
        autoFloor: sim.analysis.floor,
        autoCategory: sim.analysis.drawingType,
        autoSystem: sim.analysis.systemDomain,
        relevance: sim.analysis.relevance,
        includeMap: false,
        analysis: null,
        candidates: []
      };
      this.applyAnalysisToItem(item, JSON.parse(JSON.stringify(sim.analysis)), 'AI 예시 분류 완료');
      return item;
    });
    this.activeUid = this.queue[2] ? this.queue[2].uid : this.queue[0].uid;
    this.categoryFilter = 'ALL';
    this.candSheetFilter = 'ALL';
    this.lastMergedCount = autoMergeBatchCandidates(this.queue);
    this.progress = {
      done: this.queue.length,
      total: this.queue.length,
      text: `예시 도면 4장 일괄 자동 분류 완료 (장비일람표 1 · 평면도 1 · 계통도 1 · 표지·제외권장 1) · 동일 기호 ${this.lastMergedCount}건 자동 병합됨`,
      tone: 'ok'
    };
    this.onRequestRender();
  }

  getAllCandidates() {
    const out = [];
    this.queue.forEach(item => {
      (item.candidates || []).forEach((c, localIdx) => {
        out.push({ cand: c, item, localIdx });
      });
    });
    return out;
  }

  async commitBatch(registerEquips) {
    const db = this.getDB();
    if (!db.drawings) db.drawings = [];
    const fallbackBuilding = this.getEffectiveUploadBuilding() === '__auto__'
      ? this.getFallbackBuildingName()
      : this.getEffectiveUploadBuilding();

    const cidToEquipId = new Map();
    const cidToEquipName = new Map();
    const cidToEquipCat = new Map();
    let createdEquipCount = 0;

    if (registerEquips) {
      const allEntries = this.getAllCandidates();
      allEntries.forEach(({ cand: c, item }, idx) => {
        if (!c._selected || !String(c.name || '').trim()) return;
        const eqBuilding = String(c.building || item.building || fallbackBuilding).trim() || fallbackBuilding;
        ensureBuildingInSite(db, eqBuilding);
        const fl = (c.floor || (item.autoFloor !== '전체' ? item.autoFloor : 'B1')).trim();
        const cat = CAT_LABEL[c.cat] ? c.cat : 'ETC';
        const newId = this.generateNextCode(eqBuilding, fl, cat);
        const sheetRef = item.drawingNo ? `${item.drawingNo} ${item.autoTitle}` : item.autoTitle;
        const autoInventorySpec = buildInventorySpecFromValues({
          cat,
          maker: (c.maker || '').trim(),
          model: (c.model || '').trim(),
          capacity: (c.capacity || '').trim(),
          power: (c.power || '').trim(),
          formType: (c.formType || '').trim(),
          startType: (c.startType || '').trim(),
          refrigerant: (c.refrigerant || '').trim(),
          humidType: (c.humidType || '').trim(),
          maxPress: (c.maxPress || '').trim(),
          airCtrl: (c.airCtrl || '').trim(),
          ctrlType: (c.ctrlType || '').trim(),
          usage: (c.usage || '').trim(),
          name: c.name.trim(),
          ref: `도면 일괄추출(${c.drawingTag || sheetRef})`,
          note: (c.note || '').trim(),
          specValues: Array.isArray(c.specValues) ? c.specValues : [],
          sourceNote: `장비일람표·도면(${c.drawingTag || sheetRef}) 자동 추출`
        });
        const newEq = {
          id: newId,
          building: eqBuilding,
          floor: fl,
          cat,
          name: c.name.trim(),
          location: (c.location || `${fl} 기계실`).trim(),
          maker: (c.maker || '').trim(),
          model: (c.model || '').trim(),
          capacity: (c.capacity || '').trim(),
          power: (c.power || '').trim(),
          mfgDate: '',
          qty: Number(c.qty) || 1,
          cycle: '반기 1회',
          nextCheckDate: dateISO(30),
          perfTarget: c.perfTarget || '확인필요',
          ref: `도면 일괄추출(${c.drawingTag || sheetRef})${c.note ? ' · ' + c.note : ''}`,
          photoDataUrl: '',
          photos: [],
          inventorySpec: autoInventorySpec,
          checklists: {},
          parts: [],
          logs: [{
            id: `l_${Date.now()}_${idx}`,
            date: dateISO(0),
            type: '메모',
            result: '해당없음',
            value: `도면 등록 (${c.drawingTag || item.drawingNo || '-'})`,
            note: `"${sheetRef}" 일괄 판독·검토를 통해 등록됨 · 현장 실측 및 사진 대조 권장`
          }]
        };
        db.equipments.unshift(newEq);
        cidToEquipId.set(c._cid, newId);
        cidToEquipName.set(c._cid, newEq.name);
        cidToEquipCat.set(c._cid, newEq.cat);
        createdEquipCount++;
      });
    }

    const mapItems = this.queue.filter(q => q.includeMap && (q.analysis || q.drawingFile));
    const createdDrawings = [];

    mapItems.forEach((item, dIdx) => {
      const analysis = item.analysis || {};
      const rooms = (analysis.rooms || []).map((r, i) => ({
        id: `rm_${Date.now()}_${dIdx}_${i}`,
        name: r.name || `구역 ${i + 1}`,
        x: Math.max(2, Math.min(88, Number(r.x) || 5)),
        y: Math.max(4, Math.min(88, Number(r.y) || 10)),
        w: Math.max(10, Math.min(94, Number(r.w) || 35)),
        h: Math.max(10, Math.min(88, Number(r.h) || 35)),
        color: ZONE_COLORS[r.zoneType] || '#eff6ff'
      }));
      const pipes = (analysis.pipes || []).map((p, i) => ({
        id: `pp_${Date.now()}_${dIdx}_${i}`,
        label: p.label || p.system || '배관',
        system: p.system || '급수',
        x1: Math.max(2, Math.min(98, Number(p.x1) || 10)),
        y1: Math.max(4, Math.min(96, Number(p.y1) || 50)),
        x2: Math.max(2, Math.min(98, Number(p.x2) || 90)),
        y2: Math.max(4, Math.min(96, Number(p.y2) || 50))
      }));

      const pins = [];
      (item.candidates || []).forEach((c, pIdx) => {
        const linkedId = cidToEquipId.get(c._cid) || (c._pinOnly ? cidToEquipId.get(c._mergedMasterCid) : '');
        if (!linkedId) return;
        pins.push({
          id: `pin_${Date.now()}_${dIdx}_${pIdx}`,
          equipId: linkedId,
          label: cidToEquipName.get(c._cid) || cidToEquipName.get(c._mergedMasterCid) || c.name,
          cat: cidToEquipCat.get(c._cid) || cidToEquipCat.get(c._mergedMasterCid) || c.cat,
          x: Math.max(4, Math.min(96, Number(c.x) || (18 + (pIdx % 4) * 20))),
          y: Math.max(6, Math.min(94, Number(c.y) || (24 + Math.floor(pIdx / 4) * 22))),
          verified: item.drawingRole === 'as_built',
          note: c.note || `도면 기호 ${c.drawingTag || '-'} (현장 위치 확인 필요)`
        });
      });

      const rawPreviewUrl = (item.drawingFile && item.drawingFile.previewImageUrl) || '';
      const baseImageUrl = isRenderableImageUrl(rawPreviewUrl) ? rawPreviewUrl : '';
      let cadBounds = (item.cadRenderCache && item.cadRenderCache.cadBounds) || null;
      let cadLayerImages = null;
      let autoEnableAnnot = false;
      if (item.parsedCad) {
        try {
          const split = renderCadCategoryLayers(item.parsedCad, item.cadEnabledLayers, item.cadRenderOpts || {});
          cadBounds = split.cadBounds || cadBounds;
          cadLayerImages = split.layers;
          if (split.counts && split.counts.arch === 0 && split.counts.equip === 0 && split.counts.annotation > 0) {
            autoEnableAnnot = true;
          }
        } catch (_) {}
      }
      const roleId = (item.drawingRole && DRAWING_ROLES[item.drawingRole]) ? item.drawingRole : 'mech_original';
      const defaultSummary = roleId === 'base_plan'
        ? '기반 도면(준공도면)으로 등록됨 · 장비 핀과 현장 사진을 반영한 뒤 실측 현황 도면으로 전환하세요.'
        : (roleId === 'as_built'
          ? '현장 기준 실측 현황 도면으로 등록됨 · 현장 사진 및 변경 이력을 이어서 관리하세요.'
          : '참고·일람 도면 분석으로 생성됨 · 현장 실측 및 사진 대조 후 실측 현황 도면으로 전환하세요.');
      const drwBuilding = String(item.building || fallbackBuilding).trim() || fallbackBuilding;
      ensureBuildingInSite(db, drwBuilding);
      const newDrw = {
        id: `drw_${Date.now()}_${dIdx}`,
        building: drwBuilding,
        drawingRole: roleId,
        drawingNo: item.drawingNo || '',
        title: item.autoTitle || item.fileName.replace(/\.[^.]+$/, ''),
        floor: item.autoFloor || 'B1',
        drawingType: item.autoCategory || '평면도',
        systemDomain: item.autoSystem || '종합',
        sourceFileName: item.fileName || '',
        baseImageUrl,
        cadBounds,
        scaleMmPerSvgUnit: null,
        cadLayerImages,
        layerVis: {
          bg: true,
          cadArch: true,
          cadEquip: true,
          cadAnnot: autoEnableAnnot,
          rooms: true,
          pipes: true,
          pins: true,
          dims: true,
          grid: true
        },
        viewMode: baseImageUrl ? (rooms.length ? 'hybrid' : 'original') : 'reconstructed',
        summary: analysis.summary || defaultSummary,
        rooms,
        pipes,
        pins,
        measurements: [],
        updatedAt: new Date().toISOString()
      };
      createdDrawings.push(newDrw);
    });

    // 평면도가 맨 앞에 오도록 추가
    createdDrawings.reverse().forEach(d => db.drawings.unshift(d));

    const firstDrw = createdDrawings[createdDrawings.length - 1] || null;
    this.queue = [];
    this.activeUid = null;
    this.progress = { done: 0, total: 0, text: '', tone: '' };
    this.lastMergedCount = 0;

    await this.persistDB();
    if (this.syncFacilityMetaFromBuilding) this.syncFacilityMetaFromBuilding();
    this.showToast(`일괄 등록 완료: 장비 ${createdEquipCount}대, 현황 도면 ${createdDrawings.length}장 생성됨!`);
    this.onBatchCommitted(firstDrw);
  }

  render(pane) {
    const activeItem = this.getActiveItem();
    const readyCount = this.queue.filter(q => (q.status === 'ready' || q.status === 'error') && q.drawingFile).length;
    const readyCadCount = this.queue.filter(q => q.parsedCad && q.status !== 'done').length;
    const doneCount = this.queue.filter(q => q.status === 'done').length;
    const selectedMapCount = this.queue.filter(q => q.includeMap && (q.analysis || q.drawingFile)).length;

    const allCandEntries = this.getAllCandidates();
    const selectedEquipCount = allCandEntries.filter(e => e.cand._selected).length;
    const pinOnlyCount = allCandEntries.filter(e => e.cand._pinOnly).length;

    // 분류별 카운트
    const catCounts = { ALL: this.queue.length };
    DRAWING_TYPES.forEach(t => { catCounts[t] = 0; });
    this.queue.forEach(q => {
      catCounts[q.autoCategory] = (catCounts[q.autoCategory] || 0) + 1;
    });

    const filteredQueue = this.categoryFilter === 'ALL'
      ? this.queue
      : this.queue.filter(q => q.autoCategory === this.categoryFilter);

    const progressPct = this.progress.total > 0
      ? Math.round((this.progress.done / this.progress.total) * 100)
      : 0;

    const uploadRoleOptions = [
      { id: 'auto', label: '자동 판별', desc: '파일명·도면번호로 기반 도면(각종 준공도면)과 참고·일람 도면을 자동 구분합니다.' },
      { id: 'base_plan', label: '기반 도면 (각종 준공도면)', desc: '건축 평면도·준공 기계설비 도면 등 기준 준공도면으로 등록합니다. AI/CAD 장비 추출도 가능하며, 바로 도면만 올릴 수도 있습니다.' },
      { id: 'mech_original', label: '참고·일람 도면 (일람표 등)', desc: '장비일람표·계통도·구도면에서 AI/CAD로 장비 제원과 좌표를 추출해 검토 등록합니다.' },
      { id: 'as_built', label: '실측 현황 도면 (최신)', desc: '이미 현행화된 최신 실측 현황 도면으로 등록합니다. (배치 핀 기본 확인 완료 처리)' }
    ];
    const activeRoleMeta = uploadRoleOptions.find(o => o.id === this.uploadRole) || uploadRoleOptions[0];
    const readyBaseCount = this.queue.filter(q => q.drawingRole === 'base_plan' && q.drawingFile).length;
    const siteBuildings = this.getSiteBuildingNames();
    const effUploadBld = this.getEffectiveUploadBuilding();
    const isCustomBld = effUploadBld !== '__auto__' && !siteBuildings.includes(effUploadBld);

    // --- 1. 일괄 업로드 존 ---
    const uploadCardHtml = `
      <div class="card">
        <h2 class="section-title">
          <span>도면 일괄 업로드 &amp; 건물(동)·성격 구분</span>
          <span class="badge badge-primary">DWG · DXF · PDF · 이미지</span>
        </h2>

        <div class="upload-role-bar">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <span style="font-size:12.5px;font-weight:700;color:var(--text);">대상 건물 (동):</span>
            <select id="batchUploadBuilding" class="select" style="width:auto;min-width:165px;font-weight:700;">
              ${siteBuildings.map(bn => `<option value="${escapeHtml(bn)}" ${effUploadBld === bn ? 'selected' : ''}>${escapeHtml(bn)}</option>`).join('')}
              ${isCustomBld ? `<option value="${escapeHtml(effUploadBld)}" selected>${escapeHtml(effUploadBld)} (새 동)</option>` : ''}
              <option value="__auto__" ${effUploadBld === '__auto__' ? 'selected' : ''}>파일명·도면명 자동 판별 (기본: ${escapeHtml(this.getFallbackBuildingName())})</option>
            </select>
            <div style="display:flex;gap:5px;align-items:center;">
              <input id="batchCustomBuildingInput" class="input" style="width:130px;padding:6px 9px;font-size:12.5px;" placeholder="새 동 직접 입력">
              <button type="button" class="btn btn-secondary btn-xs" id="btnBatchUseCustomBuilding">적용</button>
            </div>
            ${this.queue.length > 0 && effUploadBld !== '__auto__' ? `
              <button type="button" class="btn btn-ok-soft btn-xs" id="btnApplyBldToQueue">대기열 전체 [${escapeHtml(effUploadBld)}]로 일괄 지정 (${this.queue.length}장)</button>
            ` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;padding-top:8px;border-top:1px dashed #cbd5e1;">
            <span style="font-size:12.5px;font-weight:700;color:var(--text);">올릴 도면의 성격:</span>
            <div class="seg-tabs" role="tablist">
              ${uploadRoleOptions.map(opt => `
                <button type="button" class="seg-btn ${this.uploadRole === opt.id ? 'active' : ''}" data-upload-role="${opt.id}">${opt.label}</button>
              `).join('')}
            </div>
          </div>
          <div class="field-hint" style="margin:0;">${escapeHtml(activeRoleMeta.desc)}</div>
        </div>

        <div class="batch-dropzone" id="batchDropZone">
          <div style="font-size:13.5px;color:var(--text-sub);line-height:1.6;">
            <strong>기반 도면(건축·기계설비 준공도면)</strong>부터 <strong>장비일람표 · 계통도 · 최신 실측 현황 도면</strong>까지 한꺼번에 올릴 수 있습니다.<br>
            PDF·DWG·DXF·이미지 모두 고해상도 배경으로 자동 변환되며, 목록에서 도면마다 성격을 자유롭게 바꿀 수 있습니다.
          </div>
          <div class="sim-btns" style="justify-content:center;">
            <label class="btn btn-primary" style="cursor:pointer;">
              <span>DWG / DXF 일괄 선택</span>
              <input type="file" id="batchCadInput" accept=".dwg,.dxf,*/*" multiple style="display:none;">
            </label>
            <label class="btn btn-secondary" style="cursor:pointer;">
              <span>PDF / 이미지 일괄 선택</span>
              <input type="file" id="batchDocInput" accept="application/pdf,image/*" multiple style="display:none;">
            </label>
            <label class="btn btn-secondary" style="cursor:pointer;">
              <span>도면 촬영 추가</span>
              <input type="file" id="batchCameraInput" accept="image/*" capture="environment" style="display:none;">
            </label>
            <button type="button" class="btn btn-soft btn-sm" id="btnSimBatchDrawing">예시 도면 4장 일괄 체험</button>
          </div>
          <div class="field-hint">PC에서는 파일 탐색기에서 도면 여러 개를 이 영역으로 드래그 앤 드롭해도 됩니다. (추가 선택 시 기존 목록에 이어서 쌓입니다)</div>
        </div>
        ${this.progress.text ? `
          <div class="scan-status show ${this.progress.tone}" style="margin-top:12px;">
            <div>${escapeHtml(this.progress.text)}</div>
            ${this.running && this.progress.total > 0 ? `
              <div class="batch-progress-bar"><div class="batch-progress-fill" style="width:${progressPct}%;"></div></div>
            ` : ''}
          </div>
        ` : ''}
      </div>
    `;

    // --- 2. 자동 분류 대기열 + 선택 도면 상세/레이어 조정 ---
    const queueCardHtml = this.queue.length ? `
      <div class="card" style="margin-top:16px;">
        <div class="section-title">
          <span>도면 자동 분류 목록 (총 ${this.queue.length}장 · 분석완료 ${doneCount}장 · 현황도면 생성 ${selectedMapCount}장)</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${this.running ? `
              <button type="button" class="btn btn-danger-soft btn-sm" id="btnAbortBatch">분석 중단</button>
            ` : `
              ${readyBaseCount ? `<button type="button" class="btn btn-ok-soft btn-sm" id="btnCommitBasePlansQuick">기반 도면 바로 등록 (${readyBaseCount}장)</button>` : ''}
              <button type="button" class="btn btn-primary btn-sm" id="btnRunBatchAi" ${readyCount ? '' : 'disabled'}>대기 도면 전체 AI 자동 분류·인식 (${readyCount}장)</button>
              ${readyCadCount ? `<button type="button" class="btn btn-soft btn-sm" id="btnRunBatchCadOffline">CAD 일괄 오프라인 추출 (${readyCadCount}장)</button>` : ''}
              <button type="button" class="btn btn-secondary btn-sm" id="btnClearBatchQueue">목록 비우기</button>
            `}
          </div>
        </div>

        <div class="batch-cat-bar">
          <button type="button" class="batch-cat-pill ${this.categoryFilter === 'ALL' ? 'active' : ''}" data-qcat="ALL">전체 (${catCounts.ALL})</button>
          ${DRAWING_TYPES.filter(t => catCounts[t] > 0).map(t => `
            <button type="button" class="batch-cat-pill ${this.categoryFilter === t ? 'active' : ''}" data-qcat="${escapeHtml(t)}">${escapeHtml(t)} (${catCounts[t]})</button>
          `).join('')}
        </div>

        <div class="batch-workspace">
          <div class="batch-queue-list">
            ${filteredQueue.map(item => {
              const isAct = activeItem && activeItem.uid === item.uid;
              const roleInfo = DRAWING_ROLES[item.drawingRole] || DRAWING_ROLES.mech_original;
              const stBadge = {
                loading: '<span class="badge badge-gray">읽는중</span>',
                ready: item.drawingRole === 'base_plan'
                  ? '<span class="badge badge-ok">바로 등록 가능</span>'
                  : '<span class="badge badge-warn">분석대기</span>',
                analyzing: '<span class="badge badge-primary">AI 분석중...</span>',
                done: item.relevance === 'skip'
                  ? '<span class="badge badge-gray">제외 권장</span>'
                  : '<span class="badge badge-ok">✓ 분류완료</span>',
                error: '<span class="badge badge-danger">오류</span>'
              }[item.status] || '';
              return `
                <div class="batch-q-item ${isAct ? 'active' : ''} ${item.relevance === 'skip' ? 'is-skip' : ''}" data-qselect="${escapeHtml(item.uid)}">
                  <div class="batch-q-top">
                    <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
                      <span class="badge badge-ok">${escapeHtml(item.building || this.getFallbackBuildingName())}</span>
                      <span class="badge ${roleInfo.badgeClass}">${escapeHtml(roleInfo.short)}</span>
                      ${stBadge}
                      ${item.drawingNo ? `<span class="equip-code">${escapeHtml(item.drawingNo)}</span>` : ''}
                      <span class="badge badge-primary">${escapeHtml(item.autoCategory)}</span>
                      <span class="badge badge-gray">${escapeHtml(item.autoFloor)}</span>
                    </div>
                    <button type="button" class="btn btn-danger-soft btn-xs" data-qdel="${escapeHtml(item.uid)}" ${this.running ? 'disabled' : ''}>삭제</button>
                  </div>
                  <div class="batch-q-title">${escapeHtml(item.autoTitle)}</div>
                  <div class="batch-q-meta">
                    <span>${escapeHtml(item.fileName)} (${item.sizeKb}KB)</span>
                    ${item.status === 'done' ? `<strong>장비 ${item.candidates.length}건</strong>` : `<span>${escapeHtml(item.statusMsg)}</span>`}
                  </div>
                  <div class="batch-q-foot">
                    <label class="check-row" style="padding:3px 7px;background:#fff;font-size:11.5px;" data-stop-prop="1">
                      <input type="checkbox" data-qmap="${escapeHtml(item.uid)}" ${item.includeMap ? 'checked' : ''}>
                      <span>현황 도면으로 생성</span>
                    </label>
                    ${!this.running && item.drawingFile && item.drawingFile.dataUrl ? `
                      <button type="button" class="btn btn-secondary btn-xs" data-qreanalyze="${escapeHtml(item.uid)}">${item.status === 'done' ? '개별 재분석' : '이 도면만 AI 분석'}</button>
                    ` : ''}
                  </div>
                </div>
              `;
            }).join('') || '<div class="field-hint">선택한 분류에 해당하는 도면이 없습니다.</div>'}
          </div>

          <div class="batch-inspector">
            ${this.renderActiveQueueInspector(activeItem)}
          </div>
        </div>
      </div>
    ` : '';

    // --- 3. 통합 추출 장비 검토 & 일괄 등록 ---
    const visibleCands = this.candSheetFilter === 'ALL'
      ? allCandEntries
      : allCandEntries.filter(e => e.item.uid === this.candSheetFilter);

    const reviewCardHtml = (allCandEntries.length > 0 || selectedMapCount > 0) ? `
      <div class="card" style="margin-top:16px;">
        <div class="section-title">
          <span>통합 추출 장비 검토 (${selectedEquipCount}대 등록 예정${pinOnlyCount ? ` · 위치핀 연동 ${pinOnlyCount}건` : ''} · 현황 도면 ${selectedMapCount}장)</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${allCandEntries.length > 1 ? `<button type="button" class="btn btn-soft btn-xs" id="btnAutoMergeBatch">동일 기호 자동 병합</button>` : ''}
            <button type="button" class="btn btn-secondary btn-xs" id="btnCandSelectAll">전체 선택</button>
            <button type="button" class="btn btn-secondary btn-xs" id="btnCandUnselectAll">전체 해제</button>
            <button type="button" class="btn btn-soft btn-xs" id="btnCandAddRow">+ 누락 장비 추가</button>
          </div>
        </div>

        <div class="drive-status-box warn" style="margin-bottom:10px;">
          <strong>현장 검토 · 자동 병합 안내:</strong> 오래된 도면은 실제 현장과 다를 수 있으니 <strong>실존하는 장비만 체크</strong>하세요.
          여러 도면에 같은 기호(예: <code>BP-1</code>)가 나오면 <strong>장비일람표 제원 1건만 등록</strong>하고, 평면도·계통도에는 <strong>자동으로 위치 핀만 연결</strong>됩니다.
        </div>

        ${this.queue.some(q => q.candidates.length > 0) ? `
          <div class="batch-cat-bar" style="margin-bottom:12px;">
            <button type="button" class="batch-cat-pill ${this.candSheetFilter === 'ALL' ? 'active' : ''}" data-csheet="ALL">전체 도면 (${allCandEntries.length})</button>
            ${this.queue.filter(q => q.candidates.length > 0).map(q => `
              <button type="button" class="batch-cat-pill ${this.candSheetFilter === q.uid ? 'active' : ''}" data-csheet="${escapeHtml(q.uid)}">${escapeHtml(q.drawingNo || q.autoCategory)} · ${escapeHtml(q.autoTitle.slice(0, 14))} (${q.candidates.length})</button>
            `).join('')}
          </div>
        ` : ''}

        ${visibleCands.length ? `
          <div class="cand-list">
            ${visibleCands.map(({ cand: c, item, localIdx }) => {
              const dup = this.findSimilarEquipment(c);
              const confBadge = c.confidence === 'high'
                ? '<span class="badge badge-ok">판독 명확</span>'
                : (c.confidence === 'low' ? '<span class="badge badge-danger">불확실·실측필수</span>' : '<span class="badge badge-warn">현장 확인 권장</span>');
              const previewSpec = buildInventorySpecFromValues({
                cat: c.cat || 'ETC',
                maker: c.maker || '',
                model: c.model || '',
                capacity: c.capacity || '',
                power: c.power || '',
                formType: c.formType || '',
                startType: c.startType || '',
                refrigerant: c.refrigerant || '',
                humidType: c.humidType || '',
                maxPress: c.maxPress || '',
                airCtrl: c.airCtrl || '',
                ctrlType: c.ctrlType || '',
                usage: c.usage || '',
                name: c.name || '',
                note: c.note || '',
                specValues: Array.isArray(c.specValues) ? c.specValues : []
              });
              const specSummary = summarizeInventorySpec(c.cat || 'ETC', previewSpec, 7);
              return `
                <div class="cand-card ${c._selected ? '' : 'dimmed'} ${c._pinOnly ? 'is-pin-only' : ''}">
                  <div class="cand-card-head">
                    <label class="check-row" style="padding:5px 9px;background:#fff;">
                      <input type="checkbox" data-cand-sel="${escapeHtml(item.uid)}" data-local-idx="${localIdx}" ${c._selected ? 'checked' : ''}>
                      <strong>${escapeHtml(c.drawingTag || '기호없음')}</strong>
                    </label>
                    <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
                      <span class="badge badge-primary">${escapeHtml(item.drawingNo || item.autoCategory)} · ${escapeHtml(item.autoCategory)}</span>
                      ${c._pinOnly ? `<span class="badge badge-ok">위치핀 연동 (${escapeHtml(c._mergedMasterLabel)} 제원 병합)</span>` : ''}
                      ${specSummary.totalCount > 0 && !c._pinOnly ? `<span class="badge badge-ok">현황표 설계값 ${specSummary.totalCount}건 자동채움</span>` : ''}
                      ${confBadge}
                      ${dup && !c._pinOnly ? `<span class="badge badge-warn" title="유사 장비: ${escapeHtml(dup.id)} ${escapeHtml(dup.name)}">기존 유사장비(${escapeHtml(dup.id)})</span>` : ''}
                      <button type="button" class="btn btn-danger-soft btn-xs" data-cand-del="${escapeHtml(item.uid)}" data-local-idx="${localIdx}">제외</button>
                    </div>
                  </div>
                  <div class="cand-grid">
                    <div class="field">
                      <label>설비 분류 (별표 1)</label>
                      <select class="select" data-cand-field="cat" data-uid="${escapeHtml(item.uid)}" data-local-idx="${localIdx}">${buildCategoryOptionsHtml(c.cat)}</select>
                    </div>
                    <div class="field">
                      <label>세부 설비명 *</label>
                      <input class="input" data-cand-field="name" data-uid="${escapeHtml(item.uid)}" data-local-idx="${localIdx}" value="${escapeHtml(c.name)}">
                    </div>
                    <div class="field">
                      <label>건물 (동) / 층</label>
                      <div style="display:flex;gap:6px;">
                        <input class="input" list="buildingSuggestions" style="flex:1;min-width:78px;" data-cand-field="building" data-uid="${escapeHtml(item.uid)}" data-local-idx="${localIdx}" value="${escapeHtml(c.building || item.building || this.getFallbackBuildingName())}" placeholder="건물(동)">
                        <input class="input" list="floorSuggestions" style="width:74px;" data-cand-field="floor" data-uid="${escapeHtml(item.uid)}" data-local-idx="${localIdx}" value="${escapeHtml(c.floor || 'B1')}" placeholder="층">
                      </div>
                    </div>
                    <div class="field">
                      <label>설치 위치</label>
                      <input class="input" data-cand-field="location" data-uid="${escapeHtml(item.uid)}" data-local-idx="${localIdx}" value="${escapeHtml(c.location || '')}">
                    </div>
                    <div class="field">
                      <label>규격·용량</label>
                      <input class="input" data-cand-field="capacity" data-uid="${escapeHtml(item.uid)}" data-local-idx="${localIdx}" value="${escapeHtml(c.capacity || '')}">
                    </div>
                    <div class="field">
                      <label>제조사 / 모델</label>
                      <input class="input" data-cand-field="model" data-uid="${escapeHtml(item.uid)}" data-local-idx="${localIdx}" value="${escapeHtml(c.model || '')}" placeholder="모델명">
                    </div>
                    <div class="field">
                      <label>수량 / 성능점검</label>
                      <div style="display:flex;gap:6px;">
                        <input class="input" type="number" min="1" style="width:68px;" data-cand-field="qty" data-uid="${escapeHtml(item.uid)}" data-local-idx="${localIdx}" value="${escapeHtml(c.qty || 1)}">
                        <select class="select" data-cand-field="perfTarget" data-uid="${escapeHtml(item.uid)}" data-local-idx="${localIdx}">
                          ${['대상', '비대상', '확인필요'].map(p => `<option value="${p}" ${c.perfTarget === p ? 'selected' : ''}>${p}</option>`).join('')}
                        </select>
                      </div>
                    </div>
                    <div class="field">
                      <label>도면 판독 비고 / 실측 메모</label>
                      <input class="input" data-cand-field="note" data-uid="${escapeHtml(item.uid)}" data-local-idx="${localIdx}" value="${escapeHtml(c.note || '')}">
                    </div>
                  </div>
                  ${specSummary.pills.length && !c._pinOnly ? `
                    <div class="cand-f1-preview">
                      <span class="cand-f1-label">[별지 제1호] 현황표 자동 기입 예정:</span>
                      ${specSummary.pills.map(p => `<span class="cand-f1-pill">${escapeHtml(p)}</span>`).join('')}
                      ${specSummary.totalCount > specSummary.pills.length ? `<span class="cand-f1-pill">+${specSummary.totalCount - specSummary.pills.length}건 더</span>` : ''}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        ` : `<div class="field-hint">아직 추출된 장비 후보가 없습니다. [대기 도면 전체 AI 자동 분류·인식]을 실행하거나 선택한 도면만 현황 도면으로 바로 생성할 수 있습니다.</div>`}

        <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px;flex-wrap:wrap;">
          ${selectedMapCount > 0 ? `<button type="button" class="btn btn-secondary" id="btnBatchMapsOnly">장비 제외 · 도면 ${selectedMapCount}장만 생성</button>` : ''}
          <button type="button" class="btn btn-primary" id="btnBatchCommitAll" ${(selectedEquipCount > 0 || selectedMapCount > 0) ? '' : 'disabled'}>
            선택 장비 ${selectedEquipCount}대 + 현황 도면 ${selectedMapCount}장 일괄 등록
          </button>
        </div>
      </div>
    ` : '';

    pane.innerHTML = uploadCardHtml + queueCardHtml + reviewCardHtml;
    this.bindEvents(pane, activeItem);
  }

  renderActiveQueueInspector(item) {
    if (!item) {
      return '<div class="empty-state" style="padding:24px;">좌측 대기열에서 도면을 클릭하면 미리보기·분류 수정·CAD 레이어 정리가 표시됩니다.</div>';
    }
    const cad = item.parsedCad;
    const cadCache = item.cadRenderCache;
    const enabledCount = cad && item.cadEnabledLayers ? item.cadEnabledLayers.size : 0;
    const cadLayerCatLabel = { equip: '설비', arch: '건축', annotation: '치수·보조', other: '일반' };

    const cadPanelHtml = cad ? `
      <div class="cad-panel" style="margin-top:10px;">
        <div class="cad-panel-head">
          <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
            <span class="badge badge-primary">${escapeHtml(cad.dwgVersion)}</span>
            <span class="badge badge-ok">${escapeHtml(cad.parserEngine)}</span>
            <span class="badge badge-gray">레이어 ${enabledCount}/${cad.layers.length}</span>
            <span class="badge badge-gray">문자 ${cadCache ? cadCache.visibleTextCount : cad.stats.totalTexts}건</span>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" id="btnToggleCadLayerList">
            ${this.cadLayersExpanded ? '레이어 접기 ▲' : `레이어 선택 (${cad.layers.length}) ▼`}
          </button>
        </div>
        <div class="cad-preset-row">
          <button type="button" class="btn btn-soft btn-xs" data-cad-preset="clean">치수·해치 숨기기</button>
          <button type="button" class="btn btn-soft btn-xs" data-cad-preset="equip">설비·건축 핵심만</button>
          <button type="button" class="btn btn-secondary btn-xs" data-cad-preset="all">전체 켜기</button>
          <button type="button" class="btn btn-secondary btn-xs" data-cad-preset="default">원본</button>
        </div>
        <div class="cad-opt-row">
          <label class="check-row" style="padding:3px 7px;background:#fff;font-size:11.5px;">
            <input type="checkbox" id="chkCadSmartFit" ${item.cadRenderOpts.smartFit ? 'checked' : ''}>
            <span>자동 영역 맞춤</span>
          </label>
          <label class="check-row" style="padding:3px 7px;background:#fff;font-size:11.5px;">
            <input type="checkbox" id="chkCadShowTexts" ${item.cadRenderOpts.showTexts ? 'checked' : ''}>
            <span>문자 표시</span>
          </label>
          <label class="check-row" style="padding:3px 7px;background:#fff;font-size:11.5px;">
            <input type="checkbox" id="chkCadMono" ${item.cadRenderOpts.monochromeWalls ? 'checked' : ''}>
            <span>단색 정리</span>
          </label>
        </div>
        ${this.cadLayersExpanded ? `
          <div class="cad-layer-grid">
            ${cad.layers.map(l => {
              const checked = item.cadEnabledLayers && item.cadEnabledLayers.has(l.rawName);
              return `
                <label class="cad-layer-chip ${checked ? 'active' : ''}">
                  <input type="checkbox" data-cad-layer="${escapeHtml(l.rawName)}" ${checked ? 'checked' : ''}>
                  <span class="cad-swatch" style="background:${escapeHtml(l.color)};"></span>
                  <span class="cad-layer-name" title="${escapeHtml(l.name)}">${escapeHtml(l.name)}</span>
                  <span class="cad-layer-meta">${cadLayerCatLabel[l.category] || '일반'}</span>
                </label>
              `;
            }).join('')}
          </div>
        ` : ''}
        <div class="cad-action-row">
          <button type="button" class="btn btn-soft btn-xs" id="btnRunSingleCadOffline">이 CAD 오프라인 추출</button>
        </div>
      </div>
    ` : '';

    const pdfPageBarHtml = (item.drawingFile && item.drawingFile.isPdf && item.drawingFile.pageCount > 1) ? `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:8px;padding:7px 10px;background:#f8fafc;border:1px solid var(--border);border-radius:8px;font-size:12px;">
        <span><strong>PDF 페이지:</strong> ${item.drawingFile.pageNum || 1} / ${item.drawingFile.pageCount}쪽</span>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-xs" id="btnPdfPrevPage" ${(item.drawingFile.pageNum || 1) <= 1 ? 'disabled' : ''}>◀ 이전</button>
          <button type="button" class="btn btn-secondary btn-xs" id="btnPdfNextPage" ${(item.drawingFile.pageNum || 1) >= item.drawingFile.pageCount ? 'disabled' : ''}>다음 ▶</button>
          <button type="button" class="btn btn-soft btn-xs" id="btnPdfSplitAll">전 페이지 펼치기</button>
        </div>
      </div>
    ` : '';

    return `
      <div style="font-weight:700;font-size:14px;margin-bottom:8px;">선택 도면 상세 · 분류 보정</div>
      ${pdfPageBarHtml}
      ${item.drawingFile && isRenderableImageUrl(item.drawingFile.previewImageUrl)
        ? `<img src="${item.drawingFile.previewImageUrl}" class="detail-photo" style="max-height:240px;margin-bottom:10px;object-fit:contain;background:#fff;" alt="도면 미리보기">`
        : `<div class="scan-preview-fallback" style="margin-bottom:10px;"><strong>${escapeHtml(item.fileName)}</strong> (${item.ext.toUpperCase()} · ${item.sizeKb}KB)</div>`}
      ${item.analysis && item.analysis.summary
        ? `<div class="drive-status-box" style="margin-bottom:10px;font-size:12px;"><strong>AI 요약:</strong> ${escapeHtml(item.analysis.summary)}</div>`
        : ''}
      <div class="form-grid">
        <div class="field">
          <label>소속 건물 (동) <span style="font-weight:400;color:var(--text-muted);">(장비 일괄 반영)</span></label>
          <input id="qEditBuilding" class="input" list="buildingSuggestions" value="${escapeHtml(item.building || this.getFallbackBuildingName())}" placeholder="예: 생활관동, 본관">
        </div>
        <div class="field">
          <label>도면 성격 구분</label>
          <select id="qEditRole" class="select">
            ${Object.values(DRAWING_ROLES).map(r => `<option value="${r.id}" ${(item.drawingRole || 'mech_original') === r.id ? 'selected' : ''}>${escapeHtml(r.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>도면 번호</label>
          <input id="qEditNo" class="input" value="${escapeHtml(item.drawingNo || '')}" placeholder="예: M-101">
        </div>
        <div class="field">
          <label>해당 층</label>
          <input id="qEditFloor" class="input" list="floorSuggestions" value="${escapeHtml(item.autoFloor || '')}" placeholder="예: B1, RF, 전체">
        </div>
        <div class="field full">
          <label>도면 제목</label>
          <input id="qEditTitle" class="input" value="${escapeHtml(item.autoTitle || '')}">
        </div>
        <div class="field">
          <label>도면 유형 (자동분류)</label>
          <select id="qEditCategory" class="select">
            ${DRAWING_TYPES.map(t => `<option value="${t}" ${item.autoCategory === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>기계설비 계통</label>
          <select id="qEditSystem" class="select">
            ${SYSTEM_DOMAINS.map(s => `<option value="${s}" ${item.autoSystem === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
      </div>
      ${cadPanelHtml}
    `;
  }

  bindEvents(pane, activeItem) {
    const onPickFiles = ev => {
      const files = ev.target.files;
      if (files && files.length) this.addFilesToQueue(files);
      ev.target.value = '';
    };
    document.getElementById('batchCadInput').addEventListener('change', onPickFiles);
    document.getElementById('batchDocInput').addEventListener('change', onPickFiles);
    document.getElementById('batchCameraInput').addEventListener('change', onPickFiles);

    // Target Building selector & custom input & apply-to-queue
    const uploadBldSel = document.getElementById('batchUploadBuilding');
    if (uploadBldSel) {
      uploadBldSel.addEventListener('change', () => {
        this.uploadBuilding = uploadBldSel.value;
        this.onRequestRender();
      });
    }
    const btnCustomBld = document.getElementById('btnBatchUseCustomBuilding');
    if (btnCustomBld) {
      btnCustomBld.addEventListener('click', () => {
        const inp = document.getElementById('batchCustomBuildingInput');
        const val = String(inp && inp.value || '').trim();
        if (!val) {
          this.showToast('적용할 건물(동) 이름을 입력해 주세요.');
          return;
        }
        this.uploadBuilding = val;
        this.showToast(`대상 건물을 [${val}]으로 지정했습니다.`);
        this.onRequestRender();
      });
    }
    const btnApplyBldAll = document.getElementById('btnApplyBldToQueue');
    if (btnApplyBldAll) {
      btnApplyBldAll.addEventListener('click', () => {
        const bld = this.getEffectiveUploadBuilding();
        if (!bld || bld === '__auto__') return;
        this.queue.forEach(item => {
          item.building = bld;
          (item.candidates || []).forEach(c => { c.building = bld; });
        });
        autoMergeBatchCandidates(this.queue);
        this.showToast(`대기열 도면 ${this.queue.length}장과 추출 장비 전체를 [${bld}]으로 지정했습니다.`);
        this.onRequestRender();
      });
    }

    // Upload role selector pills
    pane.querySelectorAll('[data-upload-role]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.uploadRole = btn.dataset.uploadRole;
        this.onRequestRender();
      });
    });

    const btnCommitBaseQuick = document.getElementById('btnCommitBasePlansQuick');
    if (btnCommitBaseQuick) {
      btnCommitBaseQuick.addEventListener('click', () => this.commitBatch(false));
    }

    // Drag & Drop 일괄 업로드
    const dropZone = document.getElementById('batchDropZone');
    if (dropZone) {
      ['dragenter', 'dragover'].forEach(evtName => {
        dropZone.addEventListener(evtName, ev => {
          ev.preventDefault();
          dropZone.classList.add('dragover');
        });
      });
      ['dragleave', 'drop'].forEach(evtName => {
        dropZone.addEventListener(evtName, ev => {
          ev.preventDefault();
          dropZone.classList.remove('dragover');
        });
      });
      dropZone.addEventListener('drop', ev => {
        const files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) this.addFilesToQueue(files);
      });
    }

    document.getElementById('btnSimBatchDrawing').addEventListener('click', () => this.loadSimulationBatch());

    // Queue top buttons
    const btnRunBatch = document.getElementById('btnRunBatchAi');
    if (btnRunBatch) btnRunBatch.addEventListener('click', () => this.runBatchAi());
    const btnAbort = document.getElementById('btnAbortBatch');
    if (btnAbort) btnAbort.addEventListener('click', () => { this.abortRequested = true; this.showToast('현재 도면 완료 후 분석을 중단합니다.'); });
    const btnBatchCad = document.getElementById('btnRunBatchCadOffline');
    if (btnBatchCad) btnBatchCad.addEventListener('click', () => this.runBatchOfflineCad());
    const btnClear = document.getElementById('btnClearBatchQueue');
    if (btnClear) {
      btnClear.addEventListener('click', () => {
        this.queue = [];
        this.activeUid = null;
        this.categoryFilter = 'ALL';
        this.candSheetFilter = 'ALL';
        this.progress = { done: 0, total: 0, text: '', tone: '' };
        this.onRequestRender();
      });
    }

    // Category filter pills
    pane.querySelectorAll('[data-qcat]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.categoryFilter = btn.dataset.qcat;
        this.onRequestRender();
      });
    });

    // Queue item selection / delete / map checkbox / reanalyze
    pane.querySelectorAll('[data-stop-prop]').forEach(el => {
      el.addEventListener('click', ev => ev.stopPropagation());
    });
    pane.querySelectorAll('[data-qselect]').forEach(card => {
      card.addEventListener('click', () => {
        this.activeUid = card.dataset.qselect;
        this.cadLayersExpanded = false;
        this.onRequestRender();
      });
    });
    pane.querySelectorAll('[data-qdel]').forEach(btn => {
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        const uid = btn.dataset.qdel;
        this.queue = this.queue.filter(q => q.uid !== uid);
        if (this.activeUid === uid) this.activeUid = this.queue[0] ? this.queue[0].uid : null;
        if (this.candSheetFilter === uid) this.candSheetFilter = 'ALL';
        autoMergeBatchCandidates(this.queue);
        this.onRequestRender();
      });
    });
    pane.querySelectorAll('[data-qmap]').forEach(chk => {
      chk.addEventListener('change', ev => {
        ev.stopPropagation();
        const item = this.queue.find(q => q.uid === chk.dataset.qmap);
        if (item) {
          item.includeMap = chk.checked;
          this.onRequestRender();
        }
      });
    });
    pane.querySelectorAll('[data-qreanalyze]').forEach(btn => {
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        this.runBatchAi([btn.dataset.qreanalyze]);
      });
    });

    // Active sheet inspector bindings
    if (activeItem) {
      const bindMeta = (id, key, rerenderOnChange = false) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener(rerenderOnChange ? 'change' : 'input', () => {
          activeItem[key] = el.value;
          if (key === 'autoCategory') {
            activeItem.includeMap = el.value !== '표지·범례·기타' && el.value !== '장비일람표';
          }
          if (rerenderOnChange) this.onRequestRender();
        });
      };
      bindMeta('qEditNo', 'drawingNo', false);
      bindMeta('qEditFloor', 'autoFloor', false);
      bindMeta('qEditTitle', 'autoTitle', false);
      bindMeta('qEditCategory', 'autoCategory', true);
      bindMeta('qEditSystem', 'autoSystem', true);

      const bldEditInp = document.getElementById('qEditBuilding');
      if (bldEditInp) {
        bldEditInp.addEventListener('change', () => {
          const nextBld = bldEditInp.value.trim() || this.getFallbackBuildingName();
          activeItem.building = nextBld;
          (activeItem.candidates || []).forEach(c => { c.building = nextBld; });
          autoMergeBatchCandidates(this.queue);
          this.onRequestRender();
        });
      }

      const roleSel = document.getElementById('qEditRole');
      if (roleSel) {
        roleSel.addEventListener('change', () => {
          activeItem.drawingRole = roleSel.value;
          if (roleSel.value === 'base_plan' || roleSel.value === 'as_built') {
            activeItem.includeMap = true;
            if (activeItem.relevance === 'skip') activeItem.relevance = 'high';
          }
          this.onRequestRender();
        });
      }

      // Multi-page PDF switching & splitting
      if (activeItem.drawingFile && activeItem.drawingFile.isPdf && activeItem.drawingFile.pageCount > 1) {
        const switchPdfPage = async nextPage => {
          try {
            const rendered = await renderPdfDataUrlToImage(activeItem.drawingFile.dataUrl, { pageNum: nextPage, maxDim: 2000, quality: 0.88 });
            activeItem.drawingFile.pageNum = rendered.pageNum;
            activeItem.drawingFile.previewImageUrl = rendered.previewImageUrl;
            this.onRequestRender();
          } catch (err) {
            this.showToast(`PDF ${nextPage}쪽 렌더링 실패: ${err && err.message ? err.message : err}`);
          }
        };
        document.getElementById('btnPdfPrevPage')?.addEventListener('click', () => switchPdfPage((activeItem.drawingFile.pageNum || 1) - 1));
        document.getElementById('btnPdfNextPage')?.addEventListener('click', () => switchPdfPage((activeItem.drawingFile.pageNum || 1) + 1));
        document.getElementById('btnPdfSplitAll')?.addEventListener('click', async () => {
          const total = Math.min(20, activeItem.drawingFile.pageCount);
          this.showToast(`PDF ${total}개 페이지를 개별 도면으로 펼치는 중입니다...`);
          const baseTitle = activeItem.autoTitle.replace(/\s*\(\d+쪽\)$/, '');
          const curPage = activeItem.drawingFile.pageNum || 1;
          activeItem.autoTitle = `${baseTitle} (${curPage}쪽)`;
          const idxPos = this.queue.indexOf(activeItem);
          const inserted = [];
          for (let p = 1; p <= total; p++) {
            if (p === curPage) continue;
            try {
              const rendered = await renderPdfDataUrlToImage(activeItem.drawingFile.dataUrl, { pageNum: p, maxDim: 1800, quality: 0.85 });
              inserted.push({
                ...activeItem,
                uid: `dq_pdf_${Date.now()}_${p}_${Math.random().toString(36).slice(2, 5)}`,
                autoTitle: `${baseTitle} (${p}쪽)`,
                drawingFile: {
                  ...activeItem.drawingFile,
                  isPdf: false,
                  mimeType: 'image/jpeg',
                  dataUrl: rendered.previewImageUrl,
                  pageNum: p,
                  pageCount: 1,
                  previewImageUrl: rendered.previewImageUrl
                },
                status: 'ready',
                statusMsg: `PDF ${p}/${total}쪽 분할 완료`,
                analysis: null,
                candidates: []
              });
            } catch (_) {}
          }
          activeItem.drawingFile.pageCount = 1;
          if (isRenderableImageUrl(activeItem.drawingFile.previewImageUrl)) {
            activeItem.drawingFile.isPdf = false;
            activeItem.drawingFile.mimeType = 'image/jpeg';
            activeItem.drawingFile.dataUrl = activeItem.drawingFile.previewImageUrl;
          }
          this.queue.splice(idxPos + 1, 0, ...inserted);
          this.showToast(`PDF 총 ${inserted.length + 1}개 페이지를 개별 도면으로 펼쳤습니다.`);
          this.onRequestRender();
        });
      }

      // CAD layer controls for active sheet
      if (activeItem.parsedCad) {
        const btnToggle = document.getElementById('btnToggleCadLayerList');
        if (btnToggle) {
          btnToggle.addEventListener('click', () => {
            this.cadLayersExpanded = !this.cadLayersExpanded;
            this.onRequestRender();
          });
        }
        pane.querySelectorAll('[data-cad-preset]').forEach(btn => {
          btn.addEventListener('click', () => {
            const mode = btn.dataset.cadPreset;
            const layers = activeItem.parsedCad.layers;
            if (mode === 'all') activeItem.cadEnabledLayers = new Set(layers.map(l => l.rawName));
            else if (mode === 'default') activeItem.cadEnabledLayers = new Set(activeItem.parsedCad.defaultEnabledLayers);
            else if (mode === 'clean') {
              const next = new Set(layers.filter(l => l.category !== 'annotation' && !l.off && !l.frozen).map(l => l.rawName));
              activeItem.cadEnabledLayers = next.size ? next : new Set(activeItem.parsedCad.defaultEnabledLayers);
            } else if (mode === 'equip') {
              const next = new Set(layers.filter(l => (l.category === 'equip' || l.category === 'arch' || l.textCount > 0) && l.category !== 'annotation').map(l => l.rawName));
              activeItem.cadEnabledLayers = next.size ? next : new Set(activeItem.parsedCad.defaultEnabledLayers);
            }
            this.refreshItemCadRender(activeItem);
            this.onRequestRender();
          });
        });
        const chkSmart = document.getElementById('chkCadSmartFit');
        if (chkSmart) chkSmart.addEventListener('change', () => { activeItem.cadRenderOpts.smartFit = chkSmart.checked; this.refreshItemCadRender(activeItem); this.onRequestRender(); });
        const chkTxt = document.getElementById('chkCadShowTexts');
        if (chkTxt) chkTxt.addEventListener('change', () => { activeItem.cadRenderOpts.showTexts = chkTxt.checked; this.refreshItemCadRender(activeItem); this.onRequestRender(); });
        const chkMono = document.getElementById('chkCadMono');
        if (chkMono) chkMono.addEventListener('change', () => { activeItem.cadRenderOpts.monochromeWalls = chkMono.checked; this.refreshItemCadRender(activeItem); this.onRequestRender(); });
        pane.querySelectorAll('[data-cad-layer]').forEach(chk => {
          chk.addEventListener('change', () => {
            const k = chk.dataset.cadLayer;
            if (chk.checked) activeItem.cadEnabledLayers.add(k);
            else activeItem.cadEnabledLayers.delete(k);
            this.refreshItemCadRender(activeItem);
            this.onRequestRender();
          });
        });
        const btnSingleOff = document.getElementById('btnRunSingleCadOffline');
        if (btnSingleOff) btnSingleOff.addEventListener('click', () => this.runBatchOfflineCad([activeItem.uid]));
      }
    }

    // Candidate review bindings
    pane.querySelectorAll('[data-csheet]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.candSheetFilter = btn.dataset.csheet;
        this.onRequestRender();
      });
    });

    const btnMerge = document.getElementById('btnAutoMergeBatch');
    if (btnMerge) {
      btnMerge.addEventListener('click', () => {
        const merged = autoMergeBatchCandidates(this.queue);
        this.showToast(merged > 0 ? `도면 간 동일 기호 ${merged}건을 자동 병합했습니다.` : '도면 간 중복 기호가 없습니다.');
        this.onRequestRender();
      });
    }

    const btnSelAll = document.getElementById('btnCandSelectAll');
    if (btnSelAll) {
      btnSelAll.addEventListener('click', () => {
        this.getAllCandidates().forEach(({ cand }) => { if (!cand._pinOnly) cand._selected = true; });
        this.onRequestRender();
      });
    }
    const btnUnselAll = document.getElementById('btnCandUnselectAll');
    if (btnUnselAll) {
      btnUnselAll.addEventListener('click', () => {
        this.getAllCandidates().forEach(({ cand }) => { cand._selected = false; });
        this.onRequestRender();
      });
    }
    const btnAddRow = document.getElementById('btnCandAddRow');
    if (btnAddRow) {
      btnAddRow.addEventListener('click', () => {
        const targetItem = this.getActiveItem();
        if (!targetItem) return;
        const fl = targetItem.autoFloor !== '전체' ? targetItem.autoFloor : 'B1';
        targetItem.candidates.push({
          _cid: `cid_man_${Date.now()}`,
          _sourceUid: targetItem.uid,
          _selected: true,
          _pinOnly: false,
          _mergedMasterCid: '',
          _mergedMasterLabel: '',
          drawingTag: '신규',
          cat: 'PMP',
          name: '',
          building: targetItem.building || this.getFallbackBuildingName(),
          floor: fl,
          location: `${fl} 기계실`,
          maker: '',
          model: '',
          capacity: '',
          power: '',
          qty: 1,
          perfTarget: '확인필요',
          x: 50,
          y: 50,
          confidence: 'high',
          note: '현장 수동 추가'
        });
        this.onRequestRender();
      });
    }

    pane.querySelectorAll('[data-cand-sel]').forEach(chk => {
      chk.addEventListener('change', () => {
        const item = this.queue.find(q => q.uid === chk.dataset.candSel);
        if (!item) return;
        const c = item.candidates[Number(chk.dataset.localIdx)];
        if (!c) return;
        c._selected = chk.checked;
        if (chk.checked && c._pinOnly) {
          c._pinOnly = false;
          c._mergedMasterCid = '';
          c._mergedMasterLabel = '';
        }
        this.onRequestRender();
      });
    });

    pane.querySelectorAll('[data-cand-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = this.queue.find(q => q.uid === btn.dataset.candDel);
        if (!item) return;
        item.candidates.splice(Number(btn.dataset.localIdx), 1);
        this.onRequestRender();
      });
    });

    pane.querySelectorAll('[data-cand-field]').forEach(el => {
      const update = rerender => {
        const item = this.queue.find(q => q.uid === el.dataset.uid);
        if (!item) return;
        const c = item.candidates[Number(el.dataset.localIdx)];
        if (!c) return;
        const field = el.dataset.candField;
        c[field] = field === 'qty' ? (Number(el.value) || 1) : el.value;
        if (rerender && (field === 'cat' || field === 'capacity')) {
          this.onRequestRender();
        }
      };
      el.addEventListener('input', () => update(false));
      el.addEventListener('change', () => update(true));
    });

    const btnMapsOnly = document.getElementById('btnBatchMapsOnly');
    if (btnMapsOnly) btnMapsOnly.addEventListener('click', () => this.commitBatch(false));
    const btnCommitAll = document.getElementById('btnBatchCommitAll');
    if (btnCommitAll) btnCommitAll.addEventListener('click', () => this.commitBatch(true));
  }
}
