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
    .replace(/ℓ|liter|리터/g, 'l')
    .replace(/mmh2o|mmaq/g, 'mmaq')
    .replace(/℃|°c|degc/g, 'c')
    .replace(/kgf\/cm2|kg\/cm2|kgf\/㎠/g, 'kgf/cm2');
}

function splitUnitTokens(u = '') {
  return String(u || '')
    .split(/[,()]+|\s+\/\s+/)
    .map(tok => normalizeUnitToken(tok))
    .filter(Boolean);
}

function formatSpecValForRow(rawVal, aiUnit, rowUnit) {
  const val = String(rawVal || '').trim();
  if (!val) return '';
  const uAi = String(aiUnit || '').trim();
  const uRow = String(rowUnit || '').trim();
  if (!uAi || uAi === '-') return val;
  // 값 문자열에 이미 단위가 들어있으면 그대로 유지
  const cleanValLower = val.toLowerCase().replace(/\s+/g, '');
  const cleanAiUnitLower = uAi.toLowerCase().replace(/\s+/g, '');
  if (cleanAiUnitLower && new RegExp(`(?:^|[\\d\\s/])${cleanAiUnitLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i').test(cleanValLower)) {
    return val;
  }
  // 단위가 템플릿 행 단위 토큰과 정확히 일치하면 숫자만 깔끔하게 표기 (Pa vs MPa 오매칭 방지)
  const normAi = normalizeUnitToken(uAi);
  const normRow = normalizeUnitToken(uRow);
  const rowTokens = splitUnitTokens(uRow);
  if (!uRow || uRow === '-' || normRow === normAi || rowTokens.includes(normAi)) {
    return val;
  }
  // 단위 불일치 (예: 일람표 정압 450 Pa vs 법정 양식 MPa, 또는 FAN 풍량 22,000 CMH vs L/s) → 단위 병기해 오독 방지
  return `${val} ${uAi}`;
}

/**
 * AI 명판·장비일람표 specValues 항목명과 [별지 제1호서식] 기본 행 자동 매칭
 */
export function matchSpecRowIndex(tpl, aiLabel = '', aiUnit = '') {
  const rows = (tpl && tpl.specRows) || [];
  if (!rows.length) return -1;
  const cleanLabel = String(aiLabel || '').toLowerCase().replace(/\s+/g, '');
  const cleanUnit = String(aiUnit || '').toLowerCase().replace(/\s+/g, '');
  const hay = `${cleanLabel} ${cleanUnit}`.trim();
  if (!hay) return -1;

  // 1) 그룹+항목명 직접 포함 일치 최우선 (예: "공기입구온도", "냉온수출구온도", "1차측입출구온도")
  let bestDirect = -1;
  let bestDirectLen = 0;
  for (let i = 0; i < rows.length; i++) {
    const grpStr = String(rows[i].grp || '').toLowerCase().replace(/\s+/g, '');
    const lblStr = String(rows[i].label || '').toLowerCase().replace(/\s+/g, '');
    const full = `${grpStr}${lblStr}`;
    if (cleanLabel.length >= 2) {
      if (lblStr === cleanLabel || full === cleanLabel) return i;
      if (full.includes(cleanLabel) && cleanLabel.length > bestDirectLen) {
        bestDirect = i;
        bestDirectLen = cleanLabel.length;
      } else if (lblStr.length >= 2 && cleanLabel.includes(lblStr) && lblStr.length > bestDirectLen) {
        // '전압'과 '정압' 오매칭 방지, '온도' 단독 광범위 매칭 방지
        if (lblStr !== '온도' && lblStr !== '압력' && lblStr !== '종류' && lblStr !== '형식' && lblStr !== '용량') {
          bestDirect = i;
          bestDirectLen = lblStr.length;
        }
      }
    }
  }
  if (bestDirect >= 0) return bestDirect;

  // 2) 세밀한 설비별 규칙 매칭 (구체적인 패턴 우선)
  const matchers = [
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
    // 정압 / 차압 (주의: 전압과 혼동 금지)
    { q: /(정압|기외정압|외부정압|차압|esp|mmaq|mmh2o|\bpa\b|\bkpa\b)/, r: /(정압|차압)/ },
    // 풍량
    { q: /(풍량|송풍량|급기풍량|배기풍량|환기풍량|cmh|cmm|l\/s)/, r: /(풍량|급기풍량|배기풍량)/ },
    // 양정
    { q: /(양정|전양정|head|수두)/, r: /(양정)/ },
    // 유량 / 토출량
    { q: /(토출량|유량|순환량|양수량|lpm|l\/min|톤\/h|ton\/h)/, r: /(토출량|유량|순환량)/ },
    // 회전수
    { q: /(회전수|rpm)/, r: /(회전수|rpm)/ },
    // 코일 / 냉난방 능력
    { q: /(코일.*능력|열교환기.*능력|가열.*냉각|냉난방능력|냉방능력|난방능력)/, r: /(열교환기\(코일\)능력|냉난방능력|냉방능력|난방능력)/ },
    { q: /(냉방.*능력|냉동.*능력|usrt|\brt\b)/, r: /(냉방능력|법적냉동톤|냉난방능력|열교환기\(코일\)능력)/ },
    { q: /(난방.*능력|가열.*능력|가열량)/, r: /(난방능력|가열량|냉난방능력|열교환기\(코일\)능력)/ },
    // 전동기/송풍기/압축기 동력·출력
    { q: /(압축기.*동력|압축기.*출력)/, r: /(압축기동력|출력×대수)/ },
    { q: /(송풍기.*동력|송풍기.*출력|소요동력|팬.*동력)/, r: /(송풍기동력|송풍기출력|송풍기소요동력|송풍기모터동력|실내기풍량\/동력)/ },
    { q: /(전동기용량|전동기.*출력|모터.*용량)/, r: /(전동기용량|송풍기동력|동력|출력)/ },
    { q: /(출력|동력|모터동력|소비전력|\bkw\b|\bhp\b)/, r: /(송풍기동력|송풍기출력|동력|출력|전동기용량|압축기동력)/ },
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
    { q: /(가습량|가습능력)/, r: /(가습량|가습능력)/ },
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

  // 10) 냉방·난방·열교환 능력
  m = /([\d,]+(?:\.\d+)?)\s*(USRT|RT|kcal\/h)\b/i.exec(raw);
  if (m && ['FCU', 'AHU', 'CRAC', 'REN_GEO', 'REN_SOL', 'REN_FC'].includes(catCode)) {
    pushSpec(catCode === 'AHU' ? '열교환기(코일)능력' : '냉난방능력', m[1], m[2]);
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
  sourceNote = '장비일람표 자동 추출',
  overwrite = false
} = {}) {
  const state = ensureInventorySpec(baseSpec ? JSON.parse(JSON.stringify(baseSpec)) : {});
  const tpl = getForm1Template(cat);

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
  const allSpecItems = [];
  if (Array.isArray(specValues)) {
    specValues.forEach(sv => {
      if (sv && String(sv.value || '').trim()) {
        allSpecItems.push({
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
    allSpecItems.push({ label: '기동방식', value: effStartType, unit: '-', fromExplicit: false });
  }
  if (effRefrigerant && !usedRefInTop) {
    allSpecItems.push({ label: '냉매 종류', value: effRefrigerant, unit: '-', fromExplicit: false });
  }
  if (effMaxPress && !usedMaxPressInTop) {
    const pm = /^([\d,.]+)\s*(.+)?$/.exec(effMaxPress);
    allSpecItems.push({ label: '최고사용압력', value: pm ? pm[1] : effMaxPress, unit: pm && pm[2] ? pm[2].trim() : 'MPa', fromExplicit: false });
  }
  // 자유 텍스트 파싱 결과 보강 추가
  parsed.specValues.forEach(sv => {
    allSpecItems.push({ ...sv, fromExplicit: false });
  });

  allSpecItems.forEach((sv, idx) => {
    if (!sv || !sv.value) return;
    const matchedIdx = matchSpecRowIndex(tpl, sv.label, sv.unit);
    if (matchedIdx >= 0) {
      const rowDef = tpl.specRows[matchedIdx];
      if (!state.rows[matchedIdx]) state.rows[matchedIdx] = {};
      if (overwrite || !String(state.rows[matchedIdx].val || '').trim()) {
        state.rows[matchedIdx].val = formatSpecValForRow(sv.value, sv.unit, rowDef ? rowDef.unit : '');
      }
    } else if (!tpl.simpleTable && sv.label) {
      // 기본 양식에 없는 일람표 항목(예: FAN 정압·동력)은 customRows에 자동 추가해 누락 방지
      const cleanLabel = sv.label.replace(/\s+/g, '');
      // 단, 자유 텍스트 보조 추출의 경우 이미 상단(power/capacity 등)에 들어간 중복 항목은 과다 추가 방지
      if (!sv.fromExplicit && ['전압', '전류', '최고사용압력', '기동방식', '냉매종류'].includes(cleanLabel)) {
        return;
      }
      const exists = state.customRows.some(r => String(r.label || '').replace(/\s+/g, '') === cleanLabel);
      if (!exists) {
        state.customRows.push({
          id: `cr_auto_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          grp: sv.fromExplicit ? '일람표' : '제원',
          label: sv.label,
          unit: sv.unit || '-',
          val: sv.value,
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
    const val = s.rows[idx] && String(s.rows[idx].val || '').trim();
    if (!val) return;
    const lbl = r.label.replace(/\s+/g, '');
    const unitStr = (r.unit && r.unit !== '-' && !hasExplicitUnit(val)) ? ` ${r.unit}` : '';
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
          <td class="c f1-form-unit">${escapeHtml(r.unit || '-')}</td>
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
                <input type="text" class="f1-tbl-input c" style="max-width:84px;" data-se-custom="${escapeHtml(cr.id)}" data-field="unit" value="${escapeHtml(cr.unit || '')}" placeholder="단위">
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
              <input type="text" class="f1-tbl-input c" data-se-custom="${escapeHtml(cr.id)}" data-field="unit" value="${escapeHtml(cr.unit || '')}" placeholder="단위">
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
      ? `<span class="equip-code">${escapeHtml(currentMeta.code)}</span>`
      : '';
    const metaLocLine = currentMeta.location
      ? `<span class="badge badge-gray">${escapeHtml(currentMeta.location)}</span>`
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
              ${metaLocLine}
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${canAutoFill ? `<button type="button" class="btn btn-ok-soft btn-xs" data-se-autofill="1">제원 텍스트 → 설계값 자동 채움</button>` : ''}
            ${hiddenCount > 0 ? `<button type="button" class="btn btn-secondary btn-xs" data-se-restore="1">기본항목 복원 (${hiddenCount})</button>` : ''}
            <button type="button" class="btn btn-soft btn-xs" data-se-add-custom="1">+ 설계값 항목 추가</button>
          </div>
        </div>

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
          명판 AI 인식 결과 또는 수기 입력값이 법정 현황표([별지 제1호서식]) 양식 그대로 저장됩니다. 불필요한 항목은 행 우측 <strong>×</strong>로 제외할 수 있습니다.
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
      if (!val && !note) return;
      const oldDef = oldSpecRows[idx];
      if (!oldDef) return;
      const matchedIdx = matchSpecRowIndex(newTpl, `${oldDef.grp ? oldDef.grp + ' ' : ''}${oldDef.label}`, oldDef.unit);
      if (matchedIdx >= 0 && !nextRows[matchedIdx]) {
        nextRows[matchedIdx] = {
          val: formatSpecValForRow(val, oldDef.unit, newTpl.specRows[matchedIdx] ? newTpl.specRows[matchedIdx].unit : ''),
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
            unit: oldDef.unit || '-',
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
      currentMeta = { ...currentMeta, ...meta };
      const codeEl = container.querySelector('.f1-live-title-row .equip-code');
      if (codeEl && currentMeta.code) codeEl.textContent = currentMeta.code;
      else render();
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
