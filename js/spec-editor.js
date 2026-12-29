import { getForm1Template } from './inventory-templates.js';
import { escapeHtml } from './utils.js';

/**
 * eq.inventorySpec 구조를 항상 안전하게 정규화합니다 (기존 v1/v2/v3/v4 데이터 100% 호환).
 */
export function ensureInventorySpec(raw) {
  const s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  if (!s.top || typeof s.top !== 'object' || Array.isArray(s.top)) s.top = {};
  if (!s.rows || typeof s.rows !== 'object' || Array.isArray(s.rows)) s.rows = {};
  if (!s.checks || typeof s.checks !== 'object' || Array.isArray(s.checks)) s.checks = {};
  if (!Array.isArray(s.hiddenRowIds)) s.hiddenRowIds = [];
  if (!Array.isArray(s.hiddenTopKeys)) s.hiddenTopKeys = [];
  if (!Array.isArray(s.customRows)) s.customRows = [];
  return s;
}

function buildGroupSpans(items) {
  const spans = new Array(items.length).fill(0);
  let i = 0;
  while (i < items.length) {
    let j = i + 1;
    while (j < items.length && items[j].group === items[i].group) j++;
    spans[i] = j - i;
    i = j;
  }
  return spans;
}

function normalizeUnitToken(u = '') {
  return String(u || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/m3\/h|m³\/h|㎥\/h|cmh/g, 'm3/h')
    .replace(/nm3\/h|nm³\/h|n㎥\/h/g, 'nm3/h')
    .replace(/ℓ|liter|리터/g, 'l')
    .replace(/mmh2o|mmaq/g, 'mmaq')
    .replace(/℃|°c|degc/g, 'c')
    .replace(/kgf\/cm2|kg\/cm2|kgf\/㎠|kgf\/cm²/g, 'kgf/cm2')
    .replace(/r\/t|냉동톤/g, 'rt')
    .replace(/db\(a\)/g, 'db')
    .replace(/kcal\/hr/g, 'kcal/h')
    .replace(/kg\/hr/g, 'kg/h')
    .replace(/l\/min|ℓ\/min/g, 'lpm');
}

function cleanDisplayUnit(u = '') {
  const s = String(u || '').trim();
  if (!s) return '';
  const map = {
    '냉동톤': 'RT',
    'r/t': 'RT',
    'rt': 'RT',
    'usrt': 'USRT',
    'kw': 'kW',
    'kw/h': 'kW/h',
    'hp': 'HP',
    'w': 'W',
    'kcal/h': 'kcal/h',
    'kcal/hr': 'kcal/h',
    'm3/h': '㎥/h',
    'm³/h': '㎥/h',
    'nm3/h': 'N㎥/h',
    'nm³/h': 'N㎥/h',
    'cmh': 'CMH',
    'cmm': 'CMM',
    'l/s': 'L/s',
    'lpm': 'LPM',
    'l/min': 'LPM',
    'ℓ/min': 'LPM',
    'mpa': 'MPa',
    'kpa': 'kPa',
    'pa': 'Pa',
    'mmaq': 'mmAq',
    'mmh2o': 'mmAq',
    'bar': 'bar',
    'kgf/cm2': 'kgf/cm²',
    'kg/cm2': 'kgf/cm²',
    'kgf/㎠': 'kgf/cm²',
    'rpm': 'rpm',
    'kg/h': 'kg/h',
    'kg/hr': 'kg/h',
    'db': 'dB',
    'db(a)': 'dB',
    '°c': '℃',
    'degc': '℃',
    'hz': 'Hz',
    'cop': 'COP',
    'v': 'V',
    'a': 'A'
  };
  const key = s.toLowerCase().replace(/\s+/g, '');
  if (map[key]) return map[key];
  if (s.includes('/')) {
    const parts = s.split('/').map(p => p.trim());
    if (parts.length === 2 && parts[0] && parts[1] && !/^(m3|m³|㎥|nm3|nm³|n㎥|l|kcal|kg|kw|kgf|ton|톤|r)$/i.test(parts[0])) {
      return `${cleanDisplayUnit(parts[0])} / ${cleanDisplayUnit(parts[1])}`;
    }
  }
  return s;
}

function splitUnitTokens(u = '') {
  return String(u || '')
    .split(/[,()]+|\s+\/\s+/)
    .map(tok => normalizeUnitToken(tok))
    .filter(Boolean);
}

function splitCompoundUnitParts(u = '') {
  const s = String(u || '').trim();
  if (!/\s+\/\s+/.test(s)) return null;
  const parts = s.split(/\s+\/\s+/).map(p => p.trim()).filter(Boolean);
  return parts.length === 2 ? parts : null;
}

const KNOWN_TRAILING_UNIT_RE = /^([\d,]+(?:\.\d+)?(?:\s*(?:\/|~|-)\s*[\d,]+(?:\.\d+)?)*)\s*(USRT|RT|R\/T|냉동톤|kcal\/hr|kcal\/h|kW\/h|kW|HP|W|N㎥\/h|Nm³\/h|Nm3\/h|㎥\/h|m³\/h|m3\/h|㎥\/min|m3\/min|CMH|CMM|L\/s|LPM|L\/min|ℓ\/min|mmH2O|mmAq|MPa|kPa|Pa|bar|kgf\/cm²|kgf\/cm2|kg\/cm2|kgf\/㎠|rpm|kg\/hr|kg\/h|ton\/h|톤\/h|TON|톤|dB\(A\)|dB|COP|Hz|℃|°C|%|ℓ|L|mm|M|m|V|A)$/i;
const COMPOUND_TWO_UNIT_RE = /^([\d,]+(?:\.\d+)?)\s*(kW|HP|W|USRT|RT|㎥\/h|m³\/h|m3\/h|CMH|CMM|L\/s|LPM|MPa|kPa|Pa|bar|mmAq|rpm|V|A|℃|°C|%)\s*\/\s*([\d,]+(?:\.\d+)?)\s*(kW|HP|W|USRT|RT|㎥\/h|m³\/h|m3\/h|CMH|CMM|L\/s|LPM|MPa|kPa|Pa|bar|mmAq|rpm|V|A|℃|°C|%)$/i;

/**
 * 수치와 단위가 섞인 문자열(예: "450 Pa", "1,200 LPM", "7.5 kW / 14.2 A")에서
 * 순수 수치(val)와 단위(unit)를 깔끔하게 분리합니다.
 */
export function splitValueAndUnit(rawVal, explicitUnit = '') {
  const val = String(rawVal || '').trim();
  let unit = cleanDisplayUnit(explicitUnit);
  if (!val) return { val: '', unit };

  const compM = COMPOUND_TWO_UNIT_RE.exec(val);
  if (compM) {
    const u1 = cleanDisplayUnit(compM[2]);
    const u2 = cleanDisplayUnit(compM[4]);
    return {
      val: `${compM[1]} / ${compM[3]}`,
      unit: unit && unit !== '-' ? unit : `${u1} / ${u2}`
    };
  }

  const trailM = KNOWN_TRAILING_UNIT_RE.exec(val);
  if (trailM) {
    const numPart = trailM[1].trim();
    const trailUnit = cleanDisplayUnit(trailM[2]);
    return {
      val: numPart,
      unit: unit && unit !== '-' ? unit : trailUnit
    };
  }

  return { val, unit };
}

/**
 * 설계값과 단위를 분리하여 행의 val(순수 수치)과 unitOverride(템플릿 기본 단위와 다를 때만 단위 칸 자동 변경)를 계산합니다.
 * - 더 이상 숫자 칸(설계값)에 "450 Pa"처럼 단위를 억지로 끼워 넣지 않고, 단위 칸 자체를 "Pa"로 갱신합니다.
 */
export function resolveSpecValAndUnit(rawVal, aiUnit, rowUnit) {
  const { val, unit: uAi } = splitValueAndUnit(rawVal, aiUnit);
  if (!val) return { val: '', unitOverride: undefined };
  const uRow = String(rowUnit || '').trim();
  if (!uAi || uAi === '-') return { val, unitOverride: undefined };
  if (!uRow || uRow === '-') return { val, unitOverride: uAi };

  // 복합 단위(예: "kW / A", "㎥/h / kW", "MPa / ℃") 비교
  const rowComp = splitCompoundUnitParts(uRow);
  const aiComp = splitCompoundUnitParts(uAi);
  if (rowComp && aiComp) {
    const same0 = normalizeUnitToken(rowComp[0]) === normalizeUnitToken(aiComp[0]);
    const same1 = normalizeUnitToken(rowComp[1]) === normalizeUnitToken(aiComp[1]);
    if (same0 && same1) return { val, unitOverride: undefined };
    return { val, unitOverride: `${same0 ? rowComp[0] : aiComp[0]} / ${same1 ? rowComp[1] : aiComp[1]}` };
  }
  if (rowComp && !aiComp) {
    // 복합 단위 행에 단일 항목 단위가 들어온 경우, 어느 한쪽과 일치하면 행 복합 단위 유지
    const normAi = normalizeUnitToken(uAi);
    if (normalizeUnitToken(rowComp[0]) === normAi || normalizeUnitToken(rowComp[1]) === normAi) {
      return { val, unitOverride: undefined };
    }
    return { val, unitOverride: uAi };
  }

  const normAi = normalizeUnitToken(uAi);
  const normRow = normalizeUnitToken(uRow);
  const rowTokens = splitUnitTokens(uRow);
  if (normRow === normAi || rowTokens.includes(normAi)) {
    return { val, unitOverride: undefined };
  }
  // 템플릿 기본 단위와 실제 명판/일람표 단위가 다름 (예: Pa vs MPa, CMH vs L/s, LPM vs ㎥/h, USRT vs RT, kcal/h vs kW)
  return { val, unitOverride: uAi };
}

/**
 * AI 명판·장비일람표 specValues 항목명과 [별지 제1호서식] 기본 행 자동 매칭
 */
export function matchSpecRowIndex(tpl, aiLabel = '', aiUnit = '') {
  const rows = (tpl && tpl.specRows) || [];
  if (!rows.length) return -1;
  const cleanLabel = String(aiLabel || '').toLowerCase().replace(/\s+/g, '');
  const normLabel = cleanLabel
    .replace(/법정/g, '법적')
    .replace(/[()[\]{}·•]/g, '');
  const cleanUnit = String(aiUnit || '').toLowerCase().replace(/\s+/g, '');
  const hay = `${normLabel} ${cleanUnit}`.trim();
  if (!hay) return -1;

  // 1) 그룹+항목명 직접 포함 일치 최우선 (예: "법정냉동톤"→"법적냉동톤", "최고사용압력(고압)"→"최고사용압력고압")
  let bestDirect = -1;
  let bestDirectLen = 0;
  for (let i = 0; i < rows.length; i++) {
    const grpStr = String(rows[i].grp || '').toLowerCase().replace(/\s+/g, '').replace(/[()[\]{}·•]/g, '');
    const lblStr = String(rows[i].label || '').toLowerCase().replace(/\s+/g, '').replace(/[()[\]{}·•]/g, '');
    const full = `${grpStr}${lblStr}`;
    if (normLabel.length >= 2) {
      if (lblStr === normLabel || full === normLabel) return i;
      if (full.includes(normLabel) && normLabel.length > bestDirectLen) {
        // '고압'/'저압' 단독이 여러 그룹(최고사용압력/내압시험압력)에 걸리는 모호성 방지
        if (!['고압', '저압', '온도', '압력', '종류', '형식', '용량', '출력', '유량'].includes(normLabel) || !grpStr) {
          bestDirect = i;
          bestDirectLen = normLabel.length;
        }
      } else if (lblStr.length >= 2 && normLabel.includes(lblStr) && lblStr.length > bestDirectLen) {
        if (!['온도', '압력', '종류', '형식', '용량', '고압', '저압', '출력', '유량'].includes(lblStr)) {
          bestDirect = i;
          bestDirectLen = lblStr.length;
        }
      }
    }
  }
  if (bestDirect >= 0) return bestDirect;

  // 2) 세밀한 설비별 규칙 매칭 (구체적인 패턴 우선)
  const matchers = [
    // 법정/법적 냉동톤 (항온항습기 등 — 일반 냉방능력보다 최우선!)
    { q: /(법적냉동톤|법정냉동톤|법적냉동|법정냉동|냉동톤)/, r: /(법적냉동톤|법정냉동톤)/ },
    // 최고사용압력·내압시험압력 고압/저압 구분 (항온항습기 등)
    { q: /(내압시험|시험압력|기밀시험).*고압|고압.*(내압시험|시험압력|기밀시험)/, r: /내압시험압력.*고압/ },
    { q: /(내압시험|시험압력|기밀시험).*저압|저압.*(내압시험|시험압력|기밀시험)/, r: /내압시험압력.*저압/ },
    { q: /(최고사용압력|설계압력|사용압력|허용압력).*고압|고압.*(최고사용압력|설계압력|사용압력|허용압력)/, r: /최고사용압력.*고압/ },
    { q: /(최고사용압력|설계압력|사용압력|허용압력).*저압|저압.*(최고사용압력|설계압력|사용압력|허용압력)/, r: /최고사용압력.*저압/ },
    // 저압/고압 차단 설정 (PAC, CHL_AIR)
    { q: /(저압차단|저압설정|저압스위치)/, r: /저압차단/ },
    { q: /(고압차단|고압설정|고압스위치)/, r: /고압차단/ },
    // 압축기 흡입/토출/오일 (PAC, CHL_AIR, CHL)
    { q: /(오일히터|오일.*전류)/, r: /오일히터/ },
    { q: /(압축기.*흡입|흡입압력|흡입온도)/, r: /흡입압력/ },
    { q: /(압축기.*토출|토출압력|토출온도)/, r: /(토출압력|토출온도)/ },
    { q: /(오일압력|오일온도)/, r: /오일압력/ },
    { q: /(윤활유|오일충전|오일량)/, r: /윤활유/ },
    // 보일러 세부 항목
    { q: /(보급수.*유량)/, r: /보급수펌프.*유량/ },
    { q: /(보급수.*온도)/, r: /보급수펌프.*온도/ },
    { q: /(보급수.*압력)/, r: /보급수펌프.*압력/ },
    { q: /(연료.*공급.*압력|가스.*공급.*압력|가스압력)/, r: /연료.*공급압력/ },
    { q: /(고연소.*온도)/, r: /고연소설정온도/ },
    { q: /(저연소.*온도)/, r: /저연소설정온도/ },
    { q: /(고연소.*압력)/, r: /고연소설정압력/ },
    { q: /(저연소.*압력)/, r: /저연소설정압력/ },
    { q: /(최대설정압력)/, r: /최대설정압력/ },
    { q: /(감압밸브)/, r: /감압밸브/ },
    // 증발기/응축기 송풍기·압력·온도 (PAC, CHL_AIR)
    { q: /(증발기.*송풍기|실내기.*송풍기)/, r: /증발기.*송풍기모터동력/ },
    { q: /(응축기.*송풍기|실외기.*송풍기)/, r: /응축기.*송풍기모터동력/ },
    { q: /(증발기.*압력|증발기.*온도)/, r: /증발기.*증발기압력/ },
    { q: /(응축기.*압력|응축기.*온도)/, r: /응축기.*응축기압력/ },
    { q: /(입출구가스압력|가스압력)/, r: /가스압력/ },
    { q: /(입구?가스온도|입출구가스온도|가스온도)/, r: /가스온도/ },
    // 공기/냉온수 코일 개별 입·출구 온도·습도 (AHU/PAC)
    { q: /(공기.*입구.*온도|입구.*공기.*온도|외기.*온도|흡입.*공기.*온도)/, r: /(공기입구온도|입구공기온도)/ },
    { q: /(공기.*출구.*온도|출구.*공기.*온도|취출.*공기.*온도|급기.*온도)/, r: /(공기출구온도|출구공기온도)/ },
    { q: /(공기.*입구.*습도|입구.*습도)/, r: /(공기입구습도)/ },
    { q: /(공기.*출구.*습도|출구.*습도)/, r: /(공기출구습도)/ },
    { q: /(냉온수.*입구.*온도|냉수.*입구.*온도|온수.*입구.*온도)/, r: /(냉온수입구온도|냉수.*온도|온수.*온도)/ },
    { q: /(냉온수.*출구.*온도|냉수.*출구.*온도|온수.*출구.*온도)/, r: /(냉온수출구온도|냉수.*온도|온수.*온도)/ },
    // 1차측/2차측 온도·압력 (HX, TES)
    { q: /(1차.*온도)/, r: /(1차측.*온도)/ },
    { q: /(1차.*압력)/, r: /(1차측.*압력)/ },
    { q: /(2차.*온도)/, r: /(2차측.*온도)/ },
    { q: /(2차.*압력)/, r: /(2차측.*압력)/ },
    // 냉수/냉각수/온수 입출구 (CHL, CT, BOI)
    { q: /(냉수.*순환량|냉수.*유량|증발기.*유량)/, r: /(냉수.*순환량|냉수.*유량)/ },
    { q: /(냉각수.*순환량|냉각수.*유량|응축기.*유량)/, r: /(냉각수.*순환량|냉각수.*유량)/ },
    { q: /(냉각수.*입구.*온도)/, r: /(냉각수입구온도|냉각수.*온도)/ },
    { q: /(냉각수.*출구.*온도)/, r: /(냉각수출구온도|냉각수.*온도)/ },
    { q: /(냉수.*온도)/, r: /(냉수.*온도)/ },
    { q: /(냉수.*압력)/, r: /(냉수.*압력)/ },
    { q: /(냉각수.*온도)/, r: /(냉각수.*온도)/ },
    { q: /(냉각수.*압력)/, r: /(냉각수.*압력)/ },
    { q: /(온수.*온도|급탕.*온도)/, r: /(온수.*온도|2차측.*온도|1차측.*온도)/ },
    { q: /(온수.*압력|급탕.*압력)/, r: /(온수.*압력|2차측.*압력|1차측.*압력)/ },
    // 가습능력 / 가습량
    { q: /(가습능력)/, r: /(가습능력|가습량)/ },
    { q: /(가습량|가습용량)/, r: /(가습량|가습능력)/ },
    // 정압 / 차압 (주의: 전압과 혼동 금지)
    { q: /(정압|기외정압|외부정압|차압|esp|mmaq|mmh2o|\bpa\b|\bkpa\b)/, r: /(정압|차압)/ },
    // 실내기 풍량/동력 (CRAC)
    { q: /(실내기.*풍량|실내기.*동력)/, r: /(실내기풍량\/동력)/ },
    // 풍량
    { q: /(풍량|송풍량|급기풍량|배기풍량|환기풍량|cmh|cmm|l\/s)/, r: /(실내기풍량\/동력|풍량|급기풍량|배기풍량)/ },
    // 양정
    { q: /(양정|전양정|head|수두)/, r: /(양정)/ },
    // 유량 / 토출량
    { q: /(토출량|유량|순환량|양수량|lpm|l\/min|톤\/h|ton\/h)/, r: /(토출량|유량|순환량)/ },
    // 회전수
    { q: /(회전수|rpm)/, r: /(회전수|rpm)/ },
    // 압축기·송풍기·전동기 동력/전류 (냉난방 능력보다 먼저 체크하여 "냉방 소비전력" 오매칭 방지!)
    { q: /(압축기.*동력|압축기.*출력|압축기.*전류|압축기.*소비전력)/, r: /(압축기동력|출력×대수)/ },
    { q: /(송풍기.*소요동력|송풍기.*동력|송풍기.*출력|송풍기.*전류|소요동력|팬.*동력|팬.*전류)/, r: /(송풍기소요동력|송풍기동력|송풍기출력|송풍기모터동력|실내기풍량\/동력)/ },
    { q: /(전동기용량|전동기.*출력|모터.*용량)/, r: /(전동기용량|송풍기동력|동력|출력)/ },
    // 코일 / 냉난방 능력
    { q: /(코일.*능력|열교환기.*능력|가열.*냉각|냉난방능력)/, r: /(열교환기\(코일\)능력|냉난방능력|냉방능력|난방능력)/ },
    { q: /(난방능력|가열능력|가열량|히터용량|전열히터)/, r: /(난방능력|가열량|냉난방능력|열교환기\(코일\)능력)/ },
    { q: /(냉방능력|냉동능력|현열능력|전열능력|usrt|\brt\b)/, r: /(냉방능력|법적냉동톤|냉난방능력|열교환기\(코일\)능력)/ },
    // 일반 동력·출력
    { q: /(출력|동력|모터동력|소비전력|\bkw\b|\bhp\b)/, r: /(송풍기소요동력|송풍기동력|송풍기출력|동력|출력|전동기용량|압축기동력)/ },
    // 전압 / 전류 (정압 제외)
    { q: /(전압|volt|정격전압|모터전압|380v|220v|440v)/, r: /(전압)/ },
    { q: /(전류|정격전류|모터전류|운전전류|amp|암페어|fla)/, r: /(전류)/ },
    // 기타 설비 항목
    { q: /(기동방식|기동)/, r: /(기동방식)/ },
    { q: /(냉매|r-?\d{2,3})/, r: /(냉매|종류)/ },
    { q: /(안전밸브)/, r: /(안전밸브)/ },
    { q: /(최고사용압력|설계압력|사용압력|봉입압력|초기압력)/, r: /(최고사용압력|사용압력|봉입|압력)/ },
    { q: /(탱크용량|저수용량|내용적)/, r: /(탱크용량)/ },
    { q: /(소음|\bdb\b)/, r: /(소음)/ },
    { q: /(연료|가스.*소비|소비량)/, r: /(연료|가스|소비량)/ },
    { q: /(배기가스.*온도)/, r: /(배기가스.*온도)/ },
    { q: /(연소효율|효율|cop)/, r: /(효율)/ },
    { q: /(필터|filter|프리|미디엄|헤파)/, r: /(필터)/ }
  ];

  for (const m of matchers) {
    if (m.q.test(hay)) {
      const idx = rows.findIndex(row => {
        const target = `${row.grp || ''}${row.label || ''}${row.unit || ''}`.toLowerCase().replace(/\s+/g, '');
        return m.r.test(target);
      });
      if (idx >= 0) return idx;
    }
  }
  return -1;
}

function addUniqueCheck(checksObj, key, val) {
  if (!key || !val) return;
  if (!Array.isArray(checksObj[key])) checksObj[key] = [];
  if (!checksObj[key].includes(val)) checksObj[key].push(val);
}

/**
 * 제어방식/형식/용도 텍스트를 [별지 제1호서식] 공식 체크박스 옵션으로 정규화합니다.
 */
function inferChecksFromText(text = '', catCode = '', explicit = {}) {
  const checks = {};
  const tpl = getForm1Template(catCode);
  const checkFields = (tpl.topFields || []).filter(f => Array.isArray(f.checks));
  if (!checkFields.length) return checks;

  const fullText = `${text || ''} ${explicit.airCtrl || ''} ${explicit.ctrlType || ''} ${explicit.formType || ''} ${explicit.usage || ''}`;

  for (const f of checkFields) {
    // 1) 명시적으로 전달된 문자열·배열 우선
    const directVal = explicit[f.key] || (f.key === 'type' ? explicit.formType : '');
    if (Array.isArray(directVal)) {
      directVal.forEach(v => {
        if (f.checks.includes(v)) addUniqueCheck(checks, f.key, v);
      });
    } else if (typeof directVal === 'string' && directVal.trim()) {
      f.checks.forEach(opt => {
        const cleanOpt = opt.replace(/\s+/g, '');
        if (directVal.replace(/\s+/g, '').includes(cleanOpt)) addUniqueCheck(checks, f.key, opt);
      });
    }

    // 2) 실무 약어·동의어 패턴 매칭
    if (f.key === 'airCtrl') {
      const src = explicit.airCtrl || fullText;
      if (/(인버터|inv\b|inverter|변풍량|\bvav\b|회전수\s*제어|\bvsd\b|\bvfd\b|주파수\s*제어)/i.test(src)) {
        addUniqueCheck(checks, 'airCtrl', '회전수 제어');
      }
      if (/(정풍량|\bcav\b|단속\s*운전|일정\s*풍량|정속\s*운전|직입)/i.test(src)) {
        addUniqueCheck(checks, 'airCtrl', '정풍량');
      }
    } else if (f.key === 'ctrlType') {
      const src = explicit.ctrlType || fullText;
      if (/(대수\s*제어|교대\s*제어|병렬\s*제어|순차\s*제어)/i.test(src)) {
        addUniqueCheck(checks, 'ctrlType', '대수 제어');
      }
      if (/(인버터|inv\b|inverter|변유량|\bvwv\b|회전수\s*제어|\bvsd\b|\bvfd\b|주파수\s*제어)/i.test(src)) {
        addUniqueCheck(checks, 'ctrlType', '회전수 제어');
      }
    } else if (f.key === 'usage' && f.checks.includes('난방용')) {
      const src = explicit.usage || fullText;
      if (/난방/i.test(src)) addUniqueCheck(checks, 'usage', '난방용');
      if (/급탕/i.test(src)) addUniqueCheck(checks, 'usage', '급탕용');
    } else if (f.key === 'type' && f.checks.includes('바닥형')) {
      const src = explicit.formType || fullText;
      if (/(바닥형|상치형|노출형|floor)/i.test(src)) addUniqueCheck(checks, 'type', '바닥형');
      if (/(매입형|천장\s*매입|덕트형|concealed|ceiling)/i.test(src)) addUniqueCheck(checks, 'type', '매입형');
      if (/(로보이|로우보이|lowboy)/i.test(src)) addUniqueCheck(checks, 'type', '로보이형');
    } else if (f.key === 'levelCtrl') {
      if (/플로트|float/i.test(fullText)) addUniqueCheck(checks, 'levelCtrl', '플로트스위치');
      if (/레벨\s*스위치|level/i.test(fullText)) addUniqueCheck(checks, 'levelCtrl', '레벨 스위치');
      if (/전극봉|electrode/i.test(fullText)) addUniqueCheck(checks, 'levelCtrl', '전극봉');
    } else if (f.key === 'proto') {
      if (/bacnet/i.test(fullText)) addUniqueCheck(checks, 'proto', 'BACnet');
      if (/modbus/i.test(fullText)) addUniqueCheck(checks, 'proto', 'Modbus');
      if (/rs-?485/i.test(fullText)) addUniqueCheck(checks, 'proto', 'RS-485');
    }
  }
  return checks;
}

/**
 * 장비일람표·규격·전원·비고 등의 자유 텍스트에서 [별지 제1호서식] 설계값·체크·상단 항목을 자동 파싱합니다.
 */
export function parseSpecsFromFreeText(text = '', catCode = 'PMP') {
  const raw = String(text || '').trim();
  if (!raw) return { specValues: [], checks: {}, topHints: {} };

  const specValues = [];
  const seenLabels = new Set();
  const pushSpec = (label, value, unit = '') => {
    const cleanVal = String(value || '').trim();
    if (!cleanVal || seenLabels.has(label)) return;
    seenLabels.add(label);
    specValues.push({ label, value: cleanVal, unit: String(unit || '').trim() });
  };

  const isAirCat = ['AHU', 'FAN', 'FCU', 'FLT', 'PAC', 'CRAC'].includes(catCode);
  const isPumpCat = ['HPM', 'PMP', 'DRN'].includes(catCode);
  const isTankCat = ['EXP', 'TNK', 'HWT', 'TES'].includes(catCode);

  // 1) 정압 / 차압 (예: "정압 450Pa", "ESP 35mmAq", "45mmH2O")
  let m = /(?:(?:기외\s*|외부\s*)?정압|차압|\bESP\b|\bSP\b)\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(mmAq|mmH2O|Pa|kPa|MPa)/i.exec(raw);
  if (!m) m = /([\d,]+(?:\.\d+)?)\s*(mmAq|mmH2O|Pa)\b/i.exec(raw);
  if (m) pushSpec('정압', m[1], m[2]);

  // 2) 풍량 (예: "28,000 CMH", "급기 28,000 / 환기 22,000 CMH", "6,000 L/s")
  m = /(?:급기\s*)?([\d,]+(?:\.\d+)?)\s*\/\s*(?:회기|환기|배기)?\s*([\d,]+(?:\.\d+)?)\s*(CMH|㎥\/h|m3\/h|m³\/h|CMM|L\/s)/i.exec(raw);
  if (m) {
    pushSpec('풍량', `${m[1]} / ${m[2]}`, m[3]);
  } else {
    m = /([\d,]+(?:\.\d+)?)\s*(CMH|CMM|L\/s)\b/i.exec(raw);
    if (m) pushSpec('풍량', m[1], m[2]);
    else if (isAirCat) {
      m = /([\d,]+(?:\.\d+)?)\s*(㎥\/h|m3\/h|m³\/h)/i.exec(raw);
      if (m) pushSpec('풍량', m[1], m[2]);
    }
  }

  // 3) 양정 (예: "양정 65m", "H=65m", "전양정 42M")
  m = /(?:전?양정|HEAD|\bH)\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(m|M)\b/i.exec(raw);
  if (m) pushSpec('양정', m[1], 'M');

  // 4) 유량 / 토출량 (예: "1,200 LPM", "유량 72 ㎥/h")
  m = /([\d,]+(?:\.\d+)?)\s*(LPM|ℓ\/min|L\/min|㎥\/min)\b/i.exec(raw);
  if (m) {
    pushSpec('유량', m[1], m[2]);
  } else if (isPumpCat || ['CT', 'CHL', 'CHL_ABS', 'CHL_CH'].includes(catCode)) {
    m = /(?:유량|토출량|순환량|양수량)?\s*([\d,]+(?:\.\d+)?)\s*(㎥\/h|m3\/h|m³\/h|ton\/h|톤\/h)/i.exec(raw);
    if (m) pushSpec('유량', m[1], m[2]);
  }

  // 5) 회전수 (예: "1,750 rpm", "1180RPM")
  m = /([\d,]+(?:\.\d+)?)\s*rpm\b/i.exec(raw);
  if (m) pushSpec('회전수', m[1], 'rpm');

  // 6) 동력 / 출력 (보일러·열교환기·냉동기의 열용량 kW와 혼동 방지)
  m = /(?:송풍기\s*동력|모터\s*동력|소요\s*동력|전동기\s*동력|동력|출력)\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(kW|HP)\b/i.exec(raw);
  if (m) {
    pushSpec(catCode === 'AHU' ? '송풍기 동력' : '동력', m[1], m[2]);
  } else if (isPumpCat || ['AHU', 'FAN', 'CT'].includes(catCode)) {
    m = /([\d,]+(?:\.\d+)?)\s*(kW|HP)\b/i.exec(raw);
    if (m) pushSpec(catCode === 'AHU' ? '송풍기 동력' : '동력', m[1], m[2]);
  }
  if (catCode === 'FCU') {
    m = /(?:전동기|모터|소비전력)?\s*([\d,]+(?:\.\d+)?)\s*W\b/i.exec(raw);
    if (m && !/kW/i.test(m[0])) pushSpec('전동기용량', m[1], 'W');
  }

  // 7) 전압 / 전류
  m = /(\d{3}(?:\s*\/\s*\d{3})?)\s*V\b/i.exec(raw);
  if (m) pushSpec('전압', m[1].replace(/\s+/g, ''), 'V');
  m = /(?:전류|정격전류|FLA)?\s*([\d,]+(?:\.\d+)?)\s*A(?![a-zA-Z가-힣])/i.exec(raw);
  if (m) pushSpec('전류', m[1], 'A');

  // 8) 압력 (최고사용압력 등)
  m = /(?:최고\s*사용\s*압력|설계\s*압력|사용\s*압력|봉입\s*압력)\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(MPa|bar|kgf\/cm2|kg\/cm2|kgf\/㎠)/i.exec(raw);
  if (!m && (isTankCat || ['BOI', 'HX'].includes(catCode))) {
    m = /([\d,]+(?:\.\d+)?)\s*(MPa|bar|kgf\/cm2|kg\/cm2|kgf\/㎠)/i.exec(raw);
  }
  if (m) pushSpec('최고사용압력', m[1], m[2]);

  // 9) 탱크 용량 (EXP 등)
  if (isTankCat) {
    m = /([\d,]+(?:\.\d+)?)\s*(ℓ|L|리터|TON|톤)\b/i.exec(raw);
    if (m) pushSpec('탱크 용량', m[1], m[2]);
  }

  // 10) 법정/법적 냉동톤 · 냉방/난방/열교환 능력
  m = /(?:법[정적]\s*냉동톤|냉동톤)\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(USRT|RT|R\/T|톤)?/i.exec(raw);
  if (m) {
    pushSpec('법적 냉동톤', m[1], (m[2] && !/^톤$/.test(m[2])) ? cleanDisplayUnit(m[2]) : 'RT');
  }
  m = /냉방\s*능력\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(kW|kcal\/h|USRT|RT)/i.exec(raw);
  if (m) pushSpec('냉방 능력', m[1], m[2]);
  m = /난방\s*능력\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(kW|kcal\/h)/i.exec(raw);
  if (m) pushSpec('난방 능력', m[1], m[2]);
  m = /([\d,]+(?:\.\d+)?)\s*(USRT|RT|kcal\/h)\b/i.exec(raw);
  if (m && ['FCU', 'AHU', 'CRAC', 'REN_GEO', 'REN_SOL', 'REN_FC'].includes(catCode)) {
    const lbl = catCode === 'AHU'
      ? '열교환기(코일)능력'
      : (catCode === 'CRAC' && /rt$/i.test(m[2]) ? '법적 냉동톤' : '냉난방능력');
    pushSpec(lbl, m[1], m[2]);
  }

  // 11) 냉수/냉각수/온수/1차·2차 입·출구 온도
  m = /(?:냉수|CHW)\s*(?:입[·.]?출구)?\s*온도?\s*[:=]?\s*([\d.]+\s*[/~]\s*[\d.]+)\s*℃?/i.exec(raw);
  if (m) pushSpec('냉수 입·출구온도', m[1].replace(/\s+/g, ''), '℃');
  m = /(?:냉각수|CW)\s*(?:입[·.]?출구)?\s*온도?\s*[:=]?\s*([\d.]+\s*[/~]\s*[\d.]+)\s*℃?/i.exec(raw);
  if (m) pushSpec('냉각수 입·출구온도', m[1].replace(/\s+/g, ''), '℃');
  m = /1차(?:측)?\s*(?:입[·.]?출구)?\s*온도?\s*[:=]?\s*([\d.]+\s*[/~]\s*[\d.]+)\s*℃?/i.exec(raw);
  if (m) pushSpec('1차측 입·출구 온도', m[1].replace(/\s+/g, ''), '℃');
  m = /2차(?:측)?\s*(?:입[·.]?출구)?\s*온도?\s*[:=]?\s*([\d.]+\s*[/~]\s*[\d.]+)\s*℃?/i.exec(raw);
  if (m) pushSpec('2차측 입·출구 온도', m[1].replace(/\s+/g, ''), '℃');

  // 12) 가습량 / 소음 / 필터
  m = /(?:가습량|가습\s*능력)\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(kg\/h)/i.exec(raw);
  if (m) pushSpec('가습량', m[1], m[2]);
  m = /([\d.]+)\s*dB(?:\(A\))?/i.exec(raw);
  if (m) pushSpec('소음', m[1], 'dB');
  m = /(프리\s*\+\s*미디엄(?:\s*\+\s*헤파)?|Pre\s*\+\s*Med(?:ium)?(?:\s*\+\s*HEPA)?|헤파\s*필터|미디엄\s*필터|프리\s*필터)/i.exec(raw);
  if (m) pushSpec('필터', m[1], '-');

  // 13) 상단 힌트 (냉매, 기동방식, 가습방식, 형식)
  const topHints = {};
  const refM = /\b(R-?\d{2,3}[A-Za-z]?)\b/i.exec(raw);
  if (refM) topHints.refrigerant = refM[1].toUpperCase();
  const startM = /(인버터\s*기동|직입\s*기동|Y-?[Δ△D]\s*기동|와이델타|소프트\s*스타터|리액터\s*기동)/i.exec(raw);
  if (startM) topHints.startType = startM[1];
  const humM = /(기화식|증기식|전극봉식|초음파식|수분무식|노즐분무식)/i.exec(raw);
  if (humM) topHints.humidType = humM[1];
  const formM = /(판형|쉘\s*앤\s*튜브|다관원통형|시로코팬|축류팬|익형팬|터보팬|인라인팬|에어포일|전열교환기|밀폐식|개방식|벌류트|다단\s*원심|수중|부스터|터보식|스크류식|스크롤식|흡수식|관류형|노통연관식)/i.exec(raw);
  if (formM) topHints.formType = formM[1];
  const pressRow = specValues.find(s => s.label === '최고사용압력');
  if (pressRow) topHints.maxPress = `${pressRow.value} ${pressRow.unit}`.trim();

  const checks = inferChecksFromText(raw, catCode);
  return { specValues, checks, topHints };
}

/**
 * 미매칭 specValues 항목이 상단 기본항목(topFields)에 해당하는지 확인하고 해당하면 상단에 반영합니다.
 * (상단 항목이 customRows로 중복 생성되는 문제를 방지)
 */
function tryFillTopFieldFromSpecItem(tpl, state, cat, sv, overwrite) {
  const cleanLbl = String(sv.label || '').toLowerCase().replace(/\s+/g, '').replace(/[()[\]{}·•]/g, '');
  if (!cleanLbl) return false;
  const fullVal = sv.unit && sv.unit !== '-' && !String(sv.value).toLowerCase().includes(String(sv.unit).toLowerCase())
    ? `${sv.value} ${sv.unit}`.trim()
    : String(sv.value || '').trim();

  const topRules = [
    { key: 'maker', q: /^(제조사|제조회사|제작사|메이커)$/ },
    { key: 'model', q: /^(모델명|모델번호|형번|품번|model)$/ },
    { key: 'refrigerant', q: /^(냉매|냉매종류|사용냉매|냉매충진량|냉매량|사용냉매\/냉매충진량)$/ },
    { key: 'humidType', q: /^(가습방식|가습기형식|가습형식)$/ },
    { key: 'startType', q: /^(기동방식|압축기기동방식|송풍기기동방식)$/ },
    { key: 'type', q: /^(형식|형식종류|설비형식)$/ },
    { key: 'typeNo', q: /^(형식번호|형식)$/ },
    { key: 'usage', q: /^(용도|설비용도)$/ },
    { key: 'dim', q: /^(외형|외형치수|규격|크기|치수)$/ },
    { key: 'maxPress', q: /^(최고사용압력|설계압력)$/ },
    { key: 'capacity', q: /^(냉동능력|냉난방능력|보일러능력|열교환량|축열용량|정격용량|처리용량|용량)$/ },
    { key: 'power', q: /^(전원|정격전원|사용전원|전류전압|전압전류|전원사양|정격전압\/전류|전압\/전류)$/ },
    { key: 'fuel', q: /^(연료|연료종류|사용연료|연료소비율)$/ },
    { key: 'burner', q: /^(버너|버너형식|버너제작사)$/ },
    { key: 'heatCoil', q: /^(가열코일|가열코일종류|히터종류)$/ },
    { key: 'airCtrl', q: /^(풍량제어방식|풍량제어)$/ },
    { key: 'ctrlType', q: /^(용량제어방식|펌프제어방식|제어방식)$/ }
  ];

  for (const f of (tpl.topFields || [])) {
    const fLbl = String(f.label || '').toLowerCase().replace(/\s+/g, '').replace(/[()[\]{}·•]/g, '');
    const rule = topRules.find(r => r.key === f.key);
    const matched = (fLbl === cleanLbl) || (rule && rule.q.test(cleanLbl));
    if (!matched) continue;

    if (Array.isArray(f.checks)) {
      const inferred = inferChecksFromText(fullVal, cat, { [f.key]: fullVal });
      if (inferred[f.key] && inferred[f.key].length) {
        if (overwrite || !Array.isArray(state.checks[f.key]) || !state.checks[f.key].length) {
          state.checks[f.key] = inferred[f.key].slice();
        }
      }
      return true;
    }

    if (overwrite || !String(state.top[f.key] || '').trim()) {
      // 냉매 충진량처럼 기존 냉매 종류가 있을 때는 합쳐서 보강
      if (f.key === 'refrigerant' && /충진|충전|량/.test(cleanLbl) && state.top[f.key] && !String(state.top[f.key]).includes(fullVal)) {
        state.top[f.key] = `${state.top[f.key]} / ${fullVal}`;
      } else {
        state.top[f.key] = fullVal;
      }
    }
    return true;
  }
  return false;
}

const NAMEPLATE_SKIP_META_RE = /^(제조번호|일련번호|시리얼|시리얼번호|serial|s\/n|sn|제조년월|제조일자|제작년월|제작일자|생산년월|제조연월|원산지|제조국|생산국|인증번호|kc인증|ks인증|형식승인|품명|제품명|설비명|모델명|모델번호|제조사|제조회사|정격주파수|주파수|상수|극수|절연등급|절연종별|보호등급|외함등급|방수등급|ip등급)$/i;

/**
 * 최고사용압력/내압시험압력처럼 템플릿에 고압·저압 행이 분리되어 있을 때
 * "고압 2.8 / 저압 1.5" 또는 "2.8 / 1.5" 단일 항목을 고압/저압 두 항목으로 자동 분해합니다.
 */
function expandDualPressureItems(tpl, items) {
  const rows = (tpl && tpl.specRows) || [];
  const hasSplitGroup = grpName =>
    rows.some(r => r.grp === grpName && r.label === '고압') &&
    rows.some(r => r.grp === grpName && r.label === '저압');

  const splitMax = hasSplitGroup('최고사용압력');
  const splitTest = hasSplitGroup('내압시험압력');
  if (!splitMax && !splitTest) return items;

  const out = [];
  items.forEach(sv => {
    const lbl = String(sv.label || '').replace(/\s+/g, '');
    const val = String(sv.value || '').trim();
    const targetGrp = (splitMax && /(최고사용압력|설계압력|사용압력)/.test(lbl))
      ? '최고사용압력'
      : ((splitTest && /(내압시험압력|내압시험|시험압력|기밀시험)/.test(lbl)) ? '내압시험압력' : '');

    if (targetGrp && !(/고압/.test(lbl) ^ /저압/.test(lbl))) {
      // "고압 2.8 MPa / 저압 1.5 MPa" 또는 "2.8 / 1.5" 분해
      const hlRe = /고압\s*[:=]?\s*([\d,.]+\s*[a-zA-Z²㎠/]*)\s*[/,;]\s*저압\s*[:=]?\s*([\d,.]+\s*[a-zA-Z²㎠/]*)/i;
      const slashRe = /^([\d,.]+\s*[a-zA-Z²㎠/]*)\s*\/\s*([\d,.]+\s*[a-zA-Z²㎠/]*)$/;
      const m = hlRe.exec(val) || slashRe.exec(val);
      if (m) {
        out.push({ ...sv, label: `${targetGrp} 고압`, value: m[1].trim() });
        out.push({ ...sv, label: `${targetGrp} 저압`, value: m[2].trim() });
        return;
      }
    }
    out.push(sv);
  });
  return out;
}

/**
 * 복합 단위 행(예: "압축기동력 / 전류" unit "kW / A", "실내기 풍량 / 동력" unit "㎥/h / kW")에서
 * 단일 항목이 좌측 슬롯(0)인지 우측 슬롯(1)인지 판별합니다.
 */
function detectCompoundSlotIndex(rowDef, svLabel, detectedUnit) {
  const rowComp = splitCompoundUnitParts(rowDef && rowDef.unit);
  if (!rowComp) return -1;
  const normU = normalizeUnitToken(detectedUnit || '');
  if (normU) {
    if (normalizeUnitToken(rowComp[0]) === normU) return 0;
    if (normalizeUnitToken(rowComp[1]) === normU) return 1;
  }
  const cleanLbl = String(svLabel || '').toLowerCase().replace(/\s+/g, '');
  const rowLblParts = String((rowDef && rowDef.label) || '').split('/').map(p => p.toLowerCase().replace(/\s+/g, ''));
  if (rowLblParts.length === 2) {
    const rightHit = (rowLblParts[1] && cleanLbl.includes(rowLblParts[1]))
      || (/전류|amp|fla/.test(cleanLbl) && /전류/.test(rowLblParts[1]))
      || (/온도/.test(cleanLbl) && /온도/.test(rowLblParts[1]))
      || (/동력|출력|kw/.test(cleanLbl) && /동력|출력/.test(rowLblParts[1]))
      || (/풍량|cmh/.test(cleanLbl) && /풍량/.test(rowLblParts[1]));
    const leftHit = (rowLblParts[0] && cleanLbl.includes(rowLblParts[0]))
      || (/압력|mpa|bar|pa/.test(cleanLbl) && /압력/.test(rowLblParts[0]))
      || (/동력|출력|소비전력|kw/.test(cleanLbl) && /동력|출력/.test(rowLblParts[0]))
      || (/풍량|cmh/.test(cleanLbl) && /풍량/.test(rowLblParts[0]))
      || (/전압|volt/.test(cleanLbl) && /전압/.test(rowLblParts[0]))
      || (/회전수|rpm/.test(cleanLbl) && /회전수/.test(rowLblParts[0]));
    if (rightHit && !leftHit) return 1;
    if (leftHit && !rightHit) return 0;
  }
  return -1;
}

/**
 * 장비일람표 · 명판 AI · 오프라인 CAD · 기존 텍스트에서 [별지 제1호서식] inventorySpec 객체를 자동 구성합니다.
 * - overwrite=false(기본): 이미 수기로 입력된 값은 절대 덮어쓰지 않고 빈 칸만 채웁니다.
 * - overwrite=true: 명판 재스캔 등 명시적 갱신 시 새 값으로 반영합니다.
 */
export function buildInventorySpecFromValues({
  cat = 'PMP',
  baseSpec = null,
  maker = '',
  model = '',
  capacity = '',
  power = '',
  formType = '',
  startType = '',
  refrigerant = '',
  humidType = '',
  maxPress = '',
  airCtrl = '',
  ctrlType = '',
  usage = '',
  mfgDate = '',
  ref = '',
  name = '',
  note = '',
  specValues = [],
  checks = {},
  sourceKind = '',
  sourceNote = '장비일람표 자동 추출',
  overwrite = false
} = {}) {
  const state = ensureInventorySpec(baseSpec ? JSON.parse(JSON.stringify(baseSpec)) : {});
  const tpl = getForm1Template(cat);

  // 출처 유형 판별 ('nameplate' | 'schedule' | 'text') — 명판 인식 시 '일람표' 임의 표기 방지
  const effectiveSourceKind = sourceKind || (
    /명판/.test(String(sourceNote || ''))
      ? 'nameplate'
      : (/일람표|도면/.test(String(sourceNote || '')) ? 'schedule' : 'text')
  );

  // 명판 재스캔 등 overwrite=true 시 이전 자동 생성 행(cr_auto_*)만 정리 (수동 추가 행은 보존)
  if (overwrite) {
    state.customRows = (state.customRows || []).filter(r => !String(r.id || '').startsWith('cr_auto_'));
  }

  // 보조 자유 텍스트 파싱 (구조화 데이터에 누락된 항목만 보강)
  const combinedText = [name, capacity, power, formType, airCtrl, ctrlType, usage, note, ref]
    .filter(Boolean)
    .join(' / ');
  const parsed = parseSpecsFromFreeText(combinedText, cat);

  const effFormType = String(formType || parsed.topHints.formType || '').trim();
  const effStartType = String(startType || parsed.topHints.startType || '').trim();
  const effRefrigerant = String(refrigerant || parsed.topHints.refrigerant || '').trim();
  const effHumidType = String(humidType || parsed.topHints.humidType || '').trim();
  const effMaxPress = String(maxPress || parsed.topHints.maxPress || '').trim();

  // 1) 상단 기본 항목(top) 채우기
  const valMap = { maker, model, capacity, power, mfgDate, ref, name };
  const setTop = (key, val) => {
    const clean = String(val || '').trim();
    if (!clean) return;
    if (overwrite || !String(state.top[key] || '').trim()) {
      state.top[key] = clean;
    }
  };

  let usedStartInTop = false;
  let usedRefInTop = false;
  let usedMaxPressInTop = false;

  (tpl.topFields || []).forEach(f => {
    if (f.checks) return;
    if (f.autoFrom && valMap[f.autoFrom]) {
      setTop(f.key, valMap[f.autoFrom]);
    }
    if ((f.key === 'type' || f.key === 'typeNo') && effFormType) {
      setTop(f.key, effFormType);
    } else if (f.key === 'startType' && effStartType) {
      setTop(f.key, effStartType);
      usedStartInTop = true;
    } else if (f.key === 'refrigerant' && effRefrigerant) {
      setTop(f.key, effRefrigerant);
      usedRefInTop = true;
    } else if (f.key === 'humidType' && effHumidType) {
      setTop(f.key, effHumidType);
    } else if (f.key === 'maxPress' && effMaxPress) {
      setTop(f.key, effMaxPress);
      usedMaxPressInTop = true;
    } else if (f.key === 'usage' && usage) {
      setTop(f.key, usage);
    }
  });

  // 2) 법정 체크박스(checks: 풍량제어방식, 용량제어방식, 형식, 용도 등) 채우기
  const inferredChecks = inferChecksFromText(combinedText, cat, {
    airCtrl,
    ctrlType,
    formType: effFormType,
    usage,
    ...(checks && typeof checks === 'object' ? checks : {})
  });
  const mergedChecks = { ...inferredChecks };
  if (checks && typeof checks === 'object') {
    Object.entries(checks).forEach(([k, arr]) => {
      if (Array.isArray(arr)) {
        arr.forEach(opt => addUniqueCheck(mergedChecks, k, opt));
      }
    });
  }
  Object.entries(mergedChecks).forEach(([k, arr]) => {
    if (!Array.isArray(arr) || !arr.length) return;
    if (overwrite || !Array.isArray(state.checks[k]) || !state.checks[k].length) {
      const existing = overwrite ? [] : (Array.isArray(state.checks[k]) ? state.checks[k].slice() : []);
      arr.forEach(opt => { if (!existing.includes(opt)) existing.push(opt); });
      state.checks[k] = existing;
    }
  });

  // 3) 설계값 행(rows) 및 추가 행(customRows) 매핑
  const rawSpecItems = [];
  if (Array.isArray(specValues)) {
    specValues.forEach(sv => {
      if (sv && String(sv.value || '').trim()) {
        rawSpecItems.push({
          label: String(sv.label || '').trim(),
          value: String(sv.value || '').trim(),
          unit: String(sv.unit || '').trim(),
          fromExplicit: true
        });
      }
    });
  }
  // topFields에 없는 기동방식·냉매·최고사용압력은 설계값 행 후보로 승격 (예: CHL 기동방식/냉매, EXP 최고사용압력)
  if (effStartType && !usedStartInTop) {
    rawSpecItems.push({ label: '기동방식', value: effStartType, unit: '-', fromExplicit: false });
  }
  if (effRefrigerant && !usedRefInTop) {
    rawSpecItems.push({ label: '냉매 종류', value: effRefrigerant, unit: '-', fromExplicit: false });
  }
  if (effMaxPress && !usedMaxPressInTop) {
    const { val: pv, unit: pu } = splitValueAndUnit(effMaxPress, 'MPa');
    rawSpecItems.push({ label: '최고사용압력', value: pv || effMaxPress, unit: pu || 'MPa', fromExplicit: false });
  }
  // 자유 텍스트 파싱 결과 보강 추가 (단, 명시적 specValues로 이미 채워진 행은 절대 덮어쓰지 않음)
  parsed.specValues.forEach(sv => {
    rawSpecItems.push({ ...sv, fromExplicit: false });
  });

  const allSpecItems = expandDualPressureItems(tpl, rawSpecItems);
  const explicitFilledRows = new Set();
  const compoundSlotMap = new Map(); // rowIdx -> { left, right, uLeft, uRight }
  const hasTopPower = (tpl.topFields || []).some(f => f.key === 'power');

  allSpecItems.forEach((sv, idx) => {
    if (!sv || !sv.value) return;
    const matchedIdx = matchSpecRowIndex(tpl, sv.label, sv.unit);
    if (matchedIdx >= 0) {
      const rowDef = tpl.specRows[matchedIdx];
      if (!state.rows[matchedIdx]) state.rows[matchedIdx] = {};
      const existingVal = String(state.rows[matchedIdx].val || '').trim();

      // 보조 자유 텍스트 파싱 항목(!fromExplicit)은 명시적 항목이나 기존 값을 덮어쓰지 않음
      if (!sv.fromExplicit && (explicitFilledRows.has(matchedIdx) || existingVal)) {
        return;
      }

      const rowComp = splitCompoundUnitParts(rowDef ? rowDef.unit : '');
      const { val: cleanVal, unit: detUnit } = splitValueAndUnit(sv.value, sv.unit);
      const slotIdx = (rowComp && !cleanVal.includes('/'))
        ? detectCompoundSlotIndex(rowDef, sv.label, detUnit)
        : -1;

      if (slotIdx >= 0 && (overwrite || !existingVal || compoundSlotMap.has(matchedIdx))) {
        const slot = compoundSlotMap.get(matchedIdx) || { left: '', right: '', uLeft: '', uRight: '' };
        const slotAlreadyFilled = (slotIdx === 0 && Boolean(slot.left)) || (slotIdx === 1 && Boolean(slot.right));
        if (!slotAlreadyFilled) {
          if (slotIdx === 0) {
            slot.left = cleanVal;
            if (detUnit && detUnit !== '-') slot.uLeft = detUnit;
          } else {
            slot.right = cleanVal;
            if (detUnit && detUnit !== '-') slot.uRight = detUnit;
          }
          compoundSlotMap.set(matchedIdx, slot);
          state.rows[matchedIdx].val = (slot.left && slot.right)
            ? `${slot.left} / ${slot.right}`
            : (slot.left || slot.right);
          const effLeftU = slot.uLeft && normalizeUnitToken(slot.uLeft) !== normalizeUnitToken(rowComp[0]) ? slot.uLeft : rowComp[0];
          const effRightU = slot.uRight && normalizeUnitToken(slot.uRight) !== normalizeUnitToken(rowComp[1]) ? slot.uRight : rowComp[1];
          if (effLeftU !== rowComp[0] || effRightU !== rowComp[1]) {
            state.rows[matchedIdx].unit = `${effLeftU} / ${effRightU}`;
          } else if (overwrite && sv.fromExplicit) {
            delete state.rows[matchedIdx].unit;
          }
          if (sv.fromExplicit) explicitFilledRows.add(matchedIdx);
          return;
        }
        // 이미 이 슬롯이 더 구체적인 항목으로 채워진 경우(예: 압축기 동력 7.5 kW 후 정격 소비전력 11.5 kW) → 기존 슬롯 덮어쓰기 방지!
        if (!sv.fromExplicit) return;
      }

      const canWrite = (overwrite && sv.fromExplicit && !explicitFilledRows.has(matchedIdx)) || !existingVal;
      if (canWrite) {
        const resolved = resolveSpecValAndUnit(sv.value, sv.unit, rowDef ? rowDef.unit : '');
        state.rows[matchedIdx].val = resolved.val;
        if (resolved.unitOverride) {
          state.rows[matchedIdx].unit = resolved.unitOverride;
        } else if (overwrite && sv.fromExplicit) {
          delete state.rows[matchedIdx].unit;
        }
        if (sv.fromExplicit) explicitFilledRows.add(matchedIdx);
      } else if (sv.fromExplicit && !tpl.simpleTable && sv.label && explicitFilledRows.has(matchedIdx)) {
        // 같은 행에 충돌한 별도 명시적 항목(예: 정격 소비전력 vs 압축기 동력)이 서로 다른 라벨이면 누락 방지용 보조행 추가
        const cleanLabel = sv.label.replace(/\s+/g, '');
        const rowCleanLbl = String((rowDef && rowDef.label) || '').replace(/\s+/g, '');
        const sameMeaning = cleanLabel === rowCleanLbl || rowCleanLbl.includes(cleanLabel) || cleanLabel.includes(rowCleanLbl);
        if (!sameMeaning && !(effectiveSourceKind === 'nameplate' && NAMEPLATE_SKIP_META_RE.test(cleanLabel))) {
          const exists = state.customRows.some(r => String(r.label || '').replace(/\s+/g, '') === cleanLabel);
          if (!exists) {
            const { val: cVal, unit: cUnit } = splitValueAndUnit(sv.value, sv.unit);
            const autoGrp = effectiveSourceKind === 'schedule' ? '일람표' : (effectiveSourceKind === 'nameplate' ? '명판' : '제원');
            state.customRows.push({
              id: `cr_auto_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
              grp: autoGrp,
              label: sv.label,
              unit: cUnit || '-',
              val: cVal || sv.value,
              note: sourceNote
            });
          }
        }
      }
    } else if (!tpl.simpleTable && sv.label) {
      // 1) 상단 기본 항목(topFields)에 해당하는 항목이면 상단 칸에 채우고 추가 행 생성 생략
      if (tryFillTopFieldFromSpecItem(tpl, state, cat, sv, overwrite && sv.fromExplicit)) {
        return;
      }

      const cleanLabel = sv.label.replace(/\s+/g, '');
      // 2) 자유 텍스트 보조 추출의 중복 항목 방지
      if (!sv.fromExplicit && ['전압', '전류', '최고사용압력', '기동방식', '냉매종류'].includes(cleanLabel)) {
        return;
      }
      // 3) 명판 인식 시 설계값 표에 불필요한 일반 메타데이터(제조번호·제조년월·인증번호 등) 및 중복 전원 제외
      if (effectiveSourceKind === 'nameplate') {
        if (NAMEPLATE_SKIP_META_RE.test(cleanLabel)) return;
        if (hasTopPower && /^(전원|정격전원|사용전원|전압|정격전압|전류|정격전류)$/.test(cleanLabel)) return;
      }

      const exists = state.customRows.some(r => String(r.label || '').replace(/\s+/g, '') === cleanLabel);
      if (!exists) {
        const { val: cleanVal, unit: cleanUnit } = splitValueAndUnit(sv.value, sv.unit);
        const autoGrp = sv.fromExplicit
          ? (effectiveSourceKind === 'schedule' ? '일람표' : (effectiveSourceKind === 'nameplate' ? '명판' : '제원'))
          : '제원';
        state.customRows.push({
          id: `cr_auto_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          grp: autoGrp,
          label: sv.label,
          unit: cleanUnit || '-',
          val: cleanVal || sv.value,
          note: sourceNote
        });
      }
    }
  });

  return state;
}

/**
 * inventorySpec에 실제로 기입된 설계값·체크·추가항목 개수를 반환합니다.
 */
export function countFilledInventorySpec(spec) {
  const s = ensureInventorySpec(spec);
  const topCount = Object.values(s.top).filter(v => String(v || '').trim()).length;
  const checkCount = Object.values(s.checks).filter(arr => Array.isArray(arr) && arr.length > 0).length;
  const rowCount = Object.values(s.rows).filter(r => r && String(r.val || '').trim()).length;
  const customCount = s.customRows.filter(r => r && (String(r.val || '').trim() || String(r.label || '').trim())).length;
  return {
    topCount,
    checkCount,
    rowCount,
    customCount,
    designTotal: checkCount + rowCount + customCount,
    total: topCount + checkCount + rowCount + customCount
  };
}

/**
 * 장비일람표 검토 화면 등에 표시할 현황표 자동 채움 요약 배지 목록을 반환합니다.
 */
export function summarizeInventorySpec(catCode, spec, maxItems = 6) {
  const s = ensureInventorySpec(spec);
  const tpl = getForm1Template(catCode);
  const pills = [];

  (tpl.topFields || []).forEach(f => {
    if (f.checks) {
      const arr = s.checks[f.key];
      if (Array.isArray(arr) && arr.length) {
        pills.push(`${f.label}: ${arr.join(', ')}`);
      }
    } else if (!['maker', 'model', 'capacity', 'power', 'usage'].includes(f.key)) {
      const v = String(s.top[f.key] || '').trim();
      if (v) pills.push(`${f.label}: ${v}`);
    }
  });

  const hasExplicitUnit = v => /(?:cmh|cmm|l\/s|lpm|㎥\/h|m3\/h|m³\/h|mmaq|mmh2o|kpa|mpa|pa|bar|kw|hp|rpm|℃|%|kg\/h|db|usrt|rt|kcal\/h|ton|ℓ|v|a|w|m)\s*$/i.test(String(v || '').trim());

  (tpl.specRows || []).forEach((r, idx) => {
    const rowData = s.rows[idx];
    const val = rowData && String(rowData.val || '').trim();
    if (!val) return;
    const lbl = r.label.replace(/\s+/g, '');
    const effUnit = (rowData && rowData.unit && String(rowData.unit).trim()) ? String(rowData.unit).trim() : (r.unit || '');
    const unitStr = (effUnit && effUnit !== '-' && !hasExplicitUnit(val)) ? ` ${effUnit}` : '';
    pills.push(`${lbl}: ${val}${unitStr}`);
  });

  (s.customRows || []).forEach(cr => {
    const val = String(cr.val || '').trim();
    if (!val || !cr.label) return;
    const unitStr = (cr.unit && cr.unit !== '-' && !hasExplicitUnit(val)) ? ` ${cr.unit}` : '';
    pills.push(`${cr.label}: ${val}${unitStr}`);
  });

  return {
    pills: pills.slice(0, maxItems),
    totalCount: pills.length
  };
}

/**
 * [별지 제1호서식] 현황표 표(Table) 양식 그대로 입력·편집하는 통합 에디터
 * - 장비 등록(명판 AI 스캔·등록) 및 장비 상세 화면에서 현황표 양식과 1:1 동일한 표 형태로 직접 입력
 * - AI 명판 인식 결과를 현황표 상단 제원 및 설계값 행에 자동 매핑
 * - 설계값 항목 자유 추가(+) · 삭제(×) · 숨긴 기본항목 복원 지원
 */
export function mountDesignSpecEditor({
  container,
  catCode,
  spec,
  basicValues = {},
  headerMeta = {},
  onChange = null
}) {
  if (!container) return null;
  const state = ensureInventorySpec(spec);
  let activeCat = catCode || 'PMP';
  let currentMeta = { ...headerMeta };

  // 기존 basicValues(maker/model/capacity/power 등)를 top 초기값으로 반영
  const seedTopFromBasic = (vals = {}) => {
    const tpl = getForm1Template(activeCat);
    (tpl.topFields || []).forEach(f => {
      if (f.autoFrom && !f.checks && vals[f.autoFrom] && state.top[f.key] === undefined) {
        state.top[f.key] = String(vals[f.autoFrom]);
      }
    });
  };
  seedTopFromBasic(basicValues);

  const render = (focusSelector = '') => {
    const tpl = getForm1Template(activeCat);
    const hiddenTopSet = new Set(state.hiddenTopKeys);
    const hiddenRowSet = new Set(state.hiddenRowIds.map(Number));

    const visibleTopFields = (tpl.topFields || []).filter(f => !hiddenTopSet.has(f.key));
    const visibleDefaultRows = (tpl.specRows || [])
      .map((r, origIdx) => ({ ...r, origIdx }))
      .filter(r => !hiddenRowSet.has(r.origIdx));

    const hiddenCount = (tpl.specRows || []).filter((_, i) => hiddenRowSet.has(i)).length
      + (tpl.topFields || []).filter(f => hiddenTopSet.has(f.key)).length;

    const grpSpans = buildGroupSpans(visibleDefaultRows.map(r => ({ group: r.grp || `__single_${r.origIdx}` })));

    const renderTopControl = f => {
      const delBtn = `<button type="button" class="f1-row-del-btn" data-se-hide-top="${escapeHtml(f.key)}" title="이 항목 제외">&times;</button>`;
      if (f.checks) {
        const arr = Array.isArray(state.checks[f.key]) ? state.checks[f.key] : [];
        return `
          <div class="f1-cell-flex">
            <div class="spec-check-wrap" style="flex:1;">
              ${f.checks.map(opt => {
                const checked = arr.includes(opt);
                return `
                  <label class="spec-check-pill ${checked ? 'active' : ''}">
                    <input type="checkbox" data-se-chk="${escapeHtml(f.key)}" data-opt="${escapeHtml(opt)}" ${checked ? 'checked' : ''}>
                    <span>${escapeHtml(opt)}</span>
                  </label>
                `;
              }).join('')}
            </div>
            ${delBtn}
          </div>
        `;
      }
      const val = state.top[f.key] !== undefined
        ? state.top[f.key]
        : ((f.autoFrom && basicValues[f.autoFrom]) ? basicValues[f.autoFrom] : '');
      const ctrl = f.multiline
        ? `<textarea class="f1-tbl-input" rows="2" data-se-top="${escapeHtml(f.key)}" placeholder="${escapeHtml(f.placeholder || '직접 입력')}">${escapeHtml(val)}</textarea>`
        : `<input type="text" class="f1-tbl-input" data-se-top="${escapeHtml(f.key)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(f.placeholder || '직접 입력')}">`;
      return `<div class="f1-cell-flex">${ctrl}${delBtn}</div>`;
    };

    const topRowsHtml = visibleTopFields.map(f => `
      <tr>
        <th colspan="2" class="f1-form-th">${escapeHtml(f.label)}</th>
        <td colspan="3" class="f1-form-td">${renderTopControl(f)}</td>
      </tr>
    `).join('');

    const defaultRowsHtml = visibleDefaultRows.map((r, vIdx) => {
      const idx = r.origIdx;
      const rowData = state.rows[idx] || {};
      const val = rowData.val || '';
      const unitVal = rowData.unit !== undefined ? rowData.unit : (r.unit || '-');
      const note = rowData.note || '';

      let itemTds = '';
      if (r.grp) {
        const grpTd = grpSpans[vIdx] > 0
          ? `<td class="c f1-form-grp" rowspan="${grpSpans[vIdx]}">${escapeHtml(r.grp)}</td>`
          : '';
        itemTds = `${grpTd}<td class="c f1-form-label">${escapeHtml(r.label)}</td>`;
      } else {
        itemTds = `<td class="c f1-form-label" colspan="2">${escapeHtml(r.label)}</td>`;
      }

      return `
        <tr>
          ${itemTds}
          <td class="f1-form-td f1-form-unit-td">
            <input type="text" class="f1-tbl-input c f1-unit-input" list="banheeUnitPresets" data-se-row-unit="${idx}" value="${escapeHtml(unitVal)}" placeholder="${escapeHtml(r.unit || '-')}" title="단위를 직접 변경하거나 선택할 수 있습니다">
          </td>
          <td class="f1-form-td">
            <input type="text" class="f1-tbl-input c" data-se-row-val="${idx}" value="${escapeHtml(val)}" placeholder="${escapeHtml(r.ph || '설계값')}">
          </td>
          <td class="f1-form-td">
            <div class="f1-cell-flex">
              <input type="text" class="f1-tbl-input" data-se-row-note="${idx}" value="${escapeHtml(note)}" placeholder="비고">
              <button type="button" class="f1-row-del-btn" data-se-hide-row="${idx}" title="이 설계값 항목 삭제">&times;</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    const customRowsHtml = tpl.simpleTable
      ? state.customRows.map((cr, cIdx) => `
          <tr class="f1-custom-row">
            <th colspan="2" class="f1-form-th">
              <input type="text" class="f1-tbl-input c" style="font-weight:700;" data-se-custom="${escapeHtml(cr.id)}" data-field="label" data-custom-focus="${cIdx}" value="${escapeHtml(cr.label || '')}" placeholder="추가 항목명">
            </th>
            <td colspan="3" class="f1-form-td">
              <div class="f1-cell-flex">
                <input type="text" class="f1-tbl-input" data-se-custom="${escapeHtml(cr.id)}" data-field="val" value="${escapeHtml(cr.val || '')}" placeholder="설계값 / 내용 입력">
                <input type="text" class="f1-tbl-input c f1-unit-input" list="banheeUnitPresets" style="max-width:84px;" data-se-custom="${escapeHtml(cr.id)}" data-field="unit" value="${escapeHtml(cr.unit || '')}" placeholder="단위">
                <button type="button" class="f1-row-del-btn" data-se-del-custom="${escapeHtml(cr.id)}" title="추가 항목 삭제">&times;</button>
              </div>
            </td>
          </tr>
        `).join('')
      : state.customRows.map((cr, cIdx) => `
          <tr class="f1-custom-row">
            <td class="f1-form-td" style="width:11%;">
              <input type="text" class="f1-tbl-input c" data-se-custom="${escapeHtml(cr.id)}" data-field="grp" value="${escapeHtml(cr.grp || '')}" placeholder="구분">
            </td>
            <td class="f1-form-td" style="width:23%;">
              <input type="text" class="f1-tbl-input c" data-se-custom="${escapeHtml(cr.id)}" data-field="label" data-custom-focus="${cIdx}" value="${escapeHtml(cr.label || '')}" placeholder="항목명">
            </td>
            <td class="f1-form-td" style="width:12%;">
              <input type="text" class="f1-tbl-input c f1-unit-input" list="banheeUnitPresets" data-se-custom="${escapeHtml(cr.id)}" data-field="unit" value="${escapeHtml(cr.unit || '')}" placeholder="단위">
            </td>
            <td class="f1-form-td">
              <input type="text" class="f1-tbl-input c" data-se-custom="${escapeHtml(cr.id)}" data-field="val" value="${escapeHtml(cr.val || '')}" placeholder="설계값">
            </td>
            <td class="f1-form-td">
              <div class="f1-cell-flex">
                <input type="text" class="f1-tbl-input" data-se-custom="${escapeHtml(cr.id)}" data-field="note" value="${escapeHtml(cr.note || '')}" placeholder="비고">
                <button type="button" class="f1-row-del-btn" data-se-del-custom="${escapeHtml(cr.id)}" title="추가 항목 삭제">&times;</button>
              </div>
            </td>
          </tr>
        `).join('');

    const protRowHtml = (!tpl.simpleTable && tpl.protection !== undefined) ? `
      <tr>
        <td class="c f1-form-grp" colspan="2">${escapeHtml(tpl.protectionLabel || '보호 장치')}</td>
        <td class="c f1-form-unit">-</td>
        <td colspan="2" class="f1-form-td">
          <input type="text" class="f1-tbl-input" data-se-protection="1" value="${escapeHtml(state.protection !== undefined ? state.protection : tpl.protection)}" placeholder="${escapeHtml(tpl.protection || '보호 장치 내용 입력 (해당 시)')}">
        </td>
      </tr>
    ` : '';

    const metaCodeLine = currentMeta.code
      ? `<span class="equip-code${currentMeta.isDuplicate ? ' is-dup' : ''}">${escapeHtml(currentMeta.code)}</span>`
      : '';
    const metaDupBadge = currentMeta.isDuplicate
      ? `<span class="badge badge-danger dup-code-warn-badge">번호 겹침</span>`
      : '';
    const metaLocLine = currentMeta.location
      ? `<span class="badge badge-gray">${escapeHtml(currentMeta.location)}</span>`
      : '';
    const metaDupBanner = currentMeta.isDuplicate
      ? `<div class="f1-dup-banner" data-se-dup-banner="1"><strong>⚠ 번호 겹침 경고:</strong> ${escapeHtml(currentMeta.dupNote || '동일한 고유번호를 사용하는 장비가 이미 존재합니다. 기존 도면 장비를 정리하거나 번호를 수정해 주세요.')}</div>`
      : '';

    const seedText = [
      basicValues.name,
      basicValues.capacity,
      basicValues.power,
      basicValues.ref,
      state.top.capacity,
      state.top.power
    ].filter(Boolean).join(' / ');
    const canAutoFill = Boolean(seedText.trim()) && (() => {
      const preview = buildInventorySpecFromValues({
        cat: activeCat,
        baseSpec: state,
        maker: basicValues.maker || state.top.maker || '',
        model: basicValues.model || state.top.model || '',
        capacity: basicValues.capacity || state.top.capacity || '',
        power: basicValues.power || state.top.power || '',
        mfgDate: basicValues.mfgDate || '',
        ref: basicValues.ref || '',
        name: basicValues.name || '',
        overwrite: false
      });
      return countFilledInventorySpec(preview).designTotal > countFilledInventorySpec(state).designTotal;
    })();

    container.innerHTML = `
      <div class="f1-live-sheet">
        <div class="f1-live-head">
          <div>
            <div class="f1-live-kicker">■ 기계설비 유지관리기준 [별지 제1호서식] 양식 입력</div>
            <div class="f1-live-title-row">
              <strong>${escapeHtml(tpl.title)}</strong>
              ${metaCodeLine}
              ${metaDupBadge}
              ${metaLocLine}
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${canAutoFill ? `<button type="button" class="btn btn-ok-soft btn-xs" data-se-autofill="1">제원 텍스트 → 설계값 자동 채움</button>` : ''}
            ${hiddenCount > 0 ? `<button type="button" class="btn btn-secondary btn-xs" data-se-restore="1">기본항목 복원 (${hiddenCount})</button>` : ''}
            <button type="button" class="btn btn-soft btn-xs" data-se-add-custom="1">+ 설계값 항목 추가</button>
          </div>
        </div>
        ${metaDupBanner}

        <div class="f1-live-table-wrap">
          <table class="f1-live-tbl">
            <colgroup>
              <col style="width:11%;">
              <col style="width:23%;">
              <col style="width:12%;">
              <col style="width:27%;">
              <col style="width:27%;">
            </colgroup>
            <tbody>
              ${topRowsHtml}
              ${tpl.simpleTable ? customRowsHtml : `
                <tr class="f1-live-subhead">
                  <th colspan="2">항 목 (구분 · 세부항목)</th>
                  <th>단 위</th>
                  <th>설 계 값</th>
                  <th>비 고</th>
                </tr>
                ${defaultRowsHtml}
                ${customRowsHtml}
                ${(!visibleDefaultRows.length && !state.customRows.length) ? '<tr><td colspan="5" class="c" style="padding:12px;color:var(--text-muted);">표시할 설계값 항목이 없습니다. [+ 설계값 항목 추가] 또는 [기본항목 복원]을 눌러 주세요.</td></tr>' : ''}
                ${protRowHtml}
              `}
            </tbody>
          </table>
        </div>
        <div class="field-hint" style="margin-top:6px;">
          명판 AI 인식 결과 또는 수기 입력값이 법정 현황표([별지 제1호서식]) 양식 그대로 저장됩니다. <strong>단위 칸</strong>을 눌러 현장·명판 단위(RT, USRT, kW, Pa, CMH 등)로 직접 변경할 수 있으며, 불필요한 항목은 행 우측 <strong>×</strong>로 제외할 수 있습니다.
        </div>
      </div>
    `;

    // Event bindings
    const notify = () => { if (onChange) onChange(state); };

    container.querySelectorAll('[data-se-top]').forEach(el => {
      el.addEventListener('input', () => {
        state.top[el.dataset.seTop] = el.value;
        notify();
      });
    });

    container.querySelectorAll('[data-se-chk]').forEach(chk => {
      chk.addEventListener('change', () => {
        const key = chk.dataset.seChk;
        const opt = chk.dataset.opt;
        const arr = Array.isArray(state.checks[key]) ? state.checks[key].slice() : [];
        const pos = arr.indexOf(opt);
        if (chk.checked && pos < 0) arr.push(opt);
        else if (!chk.checked && pos >= 0) arr.splice(pos, 1);
        state.checks[key] = arr;
        chk.closest('.spec-check-pill')?.classList.toggle('active', chk.checked);
        notify();
      });
    });

    container.querySelectorAll('[data-se-hide-top]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.seHideTop;
        if (!state.hiddenTopKeys.includes(key)) state.hiddenTopKeys.push(key);
        notify();
        render();
      });
    });

    container.querySelectorAll('[data-se-row-unit]').forEach(el => {
      el.addEventListener('input', () => {
        const idx = el.dataset.seRowUnit;
        if (!state.rows[idx]) state.rows[idx] = {};
        state.rows[idx].unit = el.value;
        notify();
      });
    });

    container.querySelectorAll('[data-se-row-val]').forEach(el => {
      el.addEventListener('input', () => {
        const idx = el.dataset.seRowVal;
        if (!state.rows[idx]) state.rows[idx] = {};
        state.rows[idx].val = el.value;
        notify();
      });
    });

    container.querySelectorAll('[data-se-row-note]').forEach(el => {
      el.addEventListener('input', () => {
        const idx = el.dataset.seRowNote;
        if (!state.rows[idx]) state.rows[idx] = {};
        state.rows[idx].note = el.value;
        notify();
      });
    });

    container.querySelectorAll('[data-se-hide-row]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.seHideRow);
        if (!state.hiddenRowIds.includes(idx)) state.hiddenRowIds.push(idx);
        notify();
        render();
      });
    });

    container.querySelectorAll('[data-se-custom]').forEach(el => {
      el.addEventListener('input', () => {
        const cr = state.customRows.find(x => x.id === el.dataset.seCustom);
        if (!cr) return;
        cr[el.dataset.field] = el.value;
        notify();
      });
    });

    container.querySelectorAll('[data-se-del-custom]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.seDelCustom;
        state.customRows = state.customRows.filter(x => x.id !== id);
        notify();
        render();
      });
    });

    const protInp = container.querySelector('[data-se-protection]');
    if (protInp) {
      protInp.addEventListener('input', () => {
        state.protection = protInp.value;
        notify();
      });
    }

    const addBtn = container.querySelector('[data-se-add-custom]');
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        const newIdx = state.customRows.length;
        state.customRows.push({
          id: 'cr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          grp: '',
          label: '',
          unit: '',
          val: '',
          note: ''
        });
        notify();
        render(`[data-custom-focus="${newIdx}"]`);
      });
    }

    const restoreBtn = container.querySelector('[data-se-restore]');
    if (restoreBtn) {
      restoreBtn.addEventListener('click', () => {
        state.hiddenRowIds = [];
        state.hiddenTopKeys = [];
        notify();
        render();
      });
    }

    const autoFillBtn = container.querySelector('[data-se-autofill]');
    if (autoFillBtn) {
      autoFillBtn.addEventListener('click', () => {
        const next = buildInventorySpecFromValues({
          cat: activeCat,
          baseSpec: state,
          maker: basicValues.maker || state.top.maker || '',
          model: basicValues.model || state.top.model || '',
          capacity: basicValues.capacity || state.top.capacity || '',
          power: basicValues.power || state.top.power || '',
          mfgDate: basicValues.mfgDate || '',
          ref: basicValues.ref || '',
          name: basicValues.name || '',
          sourceNote: '제원 텍스트 자동 추출',
          overwrite: false
        });
        Object.assign(state.top, next.top);
        state.rows = next.rows;
        state.checks = next.checks;
        state.customRows = next.customRows;
        notify();
        render();
      });
    }

    if (focusSelector) {
      const target = container.querySelector(focusSelector);
      if (target) target.focus();
    }
  };

  const remapStateForNewTemplate = (oldCat, newCat) => {
    const oldTpl = getForm1Template(oldCat);
    const newTpl = getForm1Template(newCat);
    if (oldTpl === newTpl) return;

    // 1) 기존 설계값 행을 이전 템플릿 항목명 기준으로 새 템플릿에 안전 재매핑
    const nextRows = {};
    const oldSpecRows = oldTpl.specRows || [];
    Object.entries(state.rows || {}).forEach(([k, entry]) => {
      const idx = Number(k);
      const val = entry && String(entry.val || '').trim();
      const note = entry && String(entry.note || '').trim();
      const effOldUnit = (entry && entry.unit && String(entry.unit).trim())
        ? String(entry.unit).trim()
        : (oldSpecRows[idx] ? oldSpecRows[idx].unit : '');
      if (!val && !note) return;
      const oldDef = oldSpecRows[idx];
      if (!oldDef) return;
      const matchedIdx = matchSpecRowIndex(newTpl, `${oldDef.grp ? oldDef.grp + ' ' : ''}${oldDef.label}`, effOldUnit);
      if (matchedIdx >= 0 && !nextRows[matchedIdx]) {
        const resolved = resolveSpecValAndUnit(val, effOldUnit, newTpl.specRows[matchedIdx] ? newTpl.specRows[matchedIdx].unit : '');
        nextRows[matchedIdx] = {
          val: resolved.val,
          ...(resolved.unitOverride ? { unit: resolved.unitOverride } : {}),
          note
        };
      } else {
        const cleanLbl = String(oldDef.label || '').replace(/\s+/g, '');
        const exists = state.customRows.some(r => String(r.label || '').replace(/\s+/g, '') === cleanLbl);
        if (!exists && cleanLbl) {
          state.customRows.push({
            id: `cr_remap_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
            grp: oldDef.grp || '이전항목',
            label: oldDef.label,
            unit: effOldUnit || '-',
            val,
            note
          });
        }
      }
    });
    state.rows = nextRows;

    // 2) 체크박스(checks)는 새 템플릿에 존재하는 키·옵션만 유지
    const nextChecks = {};
    (newTpl.topFields || []).forEach(f => {
      if (!Array.isArray(f.checks)) return;
      const prev = state.checks && state.checks[f.key];
      if (Array.isArray(prev)) {
        const valid = prev.filter(opt => f.checks.includes(opt));
        if (valid.length) nextChecks[f.key] = valid;
      }
    });
    state.checks = nextChecks;

    // 3) 보호장치가 이전 템플릿 기본값 그대로였으면 새 템플릿 기본값 사용
    if (state.protection === oldTpl.protection) {
      delete state.protection;
    }
  };

  render();

  return {
    setCat(newCat) {
      if (!newCat || newCat === activeCat) return;
      const prevCat = activeCat;
      activeCat = newCat;
      remapStateForNewTemplate(prevCat, newCat);
      state.hiddenRowIds = [];
      state.hiddenTopKeys = [];
      render();
    },
    setMeta(meta = {}) {
      const prevDup = Boolean(currentMeta.isDuplicate);
      const prevNote = currentMeta.dupNote || '';
      currentMeta = { ...currentMeta, ...meta };
      const dupChanged = prevDup !== Boolean(currentMeta.isDuplicate) || prevNote !== (currentMeta.dupNote || '');
      const titleRow = container.querySelector('.f1-live-title-row');
      if (titleRow && !dupChanged) {
        const codeEl = titleRow.querySelector('.equip-code');
        if (codeEl && currentMeta.code) {
          codeEl.textContent = currentMeta.code;
          codeEl.classList.toggle('is-dup', Boolean(currentMeta.isDuplicate));
        }
        const locEl = titleRow.querySelector('.badge-gray');
        if (locEl && currentMeta.location) locEl.textContent = currentMeta.location;
        if (codeEl) return;
      }
      render();
    },
    applyValues({
      cat, maker, model, capacity, power, formType, startType, refrigerant, humidType,
      maxPress, airCtrl, ctrlType, usage, mfgDate, ref, name, note, specValues = [], checks = {}
    }) {
      if (cat && cat !== activeCat) {
        const prevCat = activeCat;
        activeCat = cat;
        remapStateForNewTemplate(prevCat, cat);
        state.hiddenRowIds = [];
        state.hiddenTopKeys = [];
      }
      const next = buildInventorySpecFromValues({
        cat: activeCat,
        baseSpec: state,
        maker,
        model,
        capacity,
        power,
        formType,
        startType,
        refrigerant,
        humidType,
        maxPress,
        airCtrl,
        ctrlType,
        usage,
        mfgDate,
        ref,
        name,
        note,
        specValues,
        checks,
        sourceKind: 'nameplate',
        sourceNote: 'AI 명판 추출',
        overwrite: true
      });
      state.top = next.top;
      state.rows = next.rows;
      state.checks = next.checks;
      state.customRows = next.customRows;
      render();
    },
    extractBasicFields() {
      const tpl = getForm1Template(activeCat);
      const hiddenTopSet = new Set(state.hiddenTopKeys);
      const renderedAutoKeys = new Set();
      (tpl.topFields || []).forEach(f => {
        if (f.autoFrom && !f.checks && !hiddenTopSet.has(f.key)) {
          renderedAutoKeys.add(f.autoFrom);
        }
      });
      const out = {
        maker: renderedAutoKeys.has('maker') ? (state.top.maker || '') : (basicValues.maker || state.top.maker || ''),
        model: renderedAutoKeys.has('model') ? (state.top.model || state.top.type || '') : (basicValues.model || state.top.model || ''),
        capacity: renderedAutoKeys.has('capacity') ? (state.top.capacity || '') : (basicValues.capacity || state.top.capacity || ''),
        power: renderedAutoKeys.has('power') ? (state.top.power || '') : (basicValues.power || state.top.power || '')
      };
      (tpl.topFields || []).forEach(f => {
        if (f.autoFrom && !f.checks && state.top[f.key] !== undefined && state.top[f.key] !== '') {
          if (['maker', 'model', 'capacity', 'power'].includes(f.autoFrom)) {
            out[f.autoFrom] = String(state.top[f.key]).trim();
          }
        }
      });
      return out;
    },
    reset(newCat) {
      activeCat = newCat || activeCat;
      state.top = {};
      state.rows = {};
      state.checks = {};
      state.hiddenRowIds = [];
      state.hiddenTopKeys = [];
      state.customRows = [];
      delete state.protection;
      render();
    },
    getSpec() {
      return {
        ...state,
        top: { ...state.top },
        rows: JSON.parse(JSON.stringify(state.rows)),
        checks: JSON.parse(JSON.stringify(state.checks)),
        hiddenRowIds: [...state.hiddenRowIds],
        hiddenTopKeys: [...state.hiddenTopKeys],
        customRows: state.customRows
          .filter(r => (r.label || '').trim() || (r.val || '').trim() || (r.note || '').trim())
          .map(r => ({
            id: r.id,
            grp: (r.grp || '').trim(),
            label: (r.label || '').trim(),
            unit: (r.unit || '').trim(),
            val: (r.val || '').trim(),
            note: (r.note || '').trim()
          }))
      };
    }
  };
}
