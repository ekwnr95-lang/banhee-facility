import { CAT_LABEL } from './constants.js';
import { FORM1_TEMPLATES, getForm1Template } from './inventory-templates.js';

const NAMEPLATE_SCHEMA = {
  type: 'object',
  properties: {
    cat: {
      type: 'string',
      enum: Object.keys(CAT_LABEL),
      description: '기계설비 분류 코드'
    },
    name: { type: 'string', description: '세부 설비명 (한국어)' },
    maker: { type: 'string', description: '제조사명 (명판에 없으면 빈 문자열)' },
    model: { type: 'string', description: '모델명/형식번호 (명판에 없으면 빈 문자열)' },
    formType: { type: 'string', description: '설비 형식 (예: 원심식, 다단식, 스크류, 판형, 밀폐식, 바닥형, 매입형, 시로코팬 등, 없으면 빈 문자열)' },
    airCtrl: { type: 'string', description: '풍량제어방식 (예: 정풍량, 회전수 제어, 인버터, VAV 등, 해당 없거나 미표기면 빈 문자열)' },
    ctrlType: { type: 'string', description: '펌프 용량제어방식 (예: 대수 제어, 회전수 제어, 인버터 등, 해당 없거나 미표기면 빈 문자열)' },
    startType: { type: 'string', description: '기동방식 (예: 직입, Y-Δ, 인버터 등, 없으면 빈 문자열)' },
    refrigerant: { type: 'string', description: '사용 냉매 종류 (예: R-134a, R-410A, R-32 등, 없으면 빈 문자열)' },
    humidType: { type: 'string', description: '가습 방식 (예: 기화식, 증기식, 전극봉식 등, 없으면 빈 문자열)' },
    usage: { type: 'string', description: '설비 용도 (예: 난방용, 급탕용, 급수용, 배기용 등, 없으면 빈 문자열)' },
    capacity: { type: 'string', description: '규격·정격용량 요약 (예: 15kW / 1,200 LPM / 양정 65m)' },
    power: { type: 'string', description: '전류/전압·전원 사양 (예: 380V / 28A 3Φ 60Hz)' },
    mfgDate: { type: 'string', description: '제조년월 YYYY-MM 형식 (불확실하면 빈 문자열)' },
    maxPress: { type: 'string', description: '최고사용압력 또는 설계압력 (예: 0.7 MPa, 없으면 빈 문자열)' },
    specValues: {
      type: 'array',
      description: '명판에 표기된 세부 설계값·정격 항목 (현황표 [별지 제1호서식] 설계값 행에 자동 기입용). 이미 상단 필드(maker/model/refrigerant/humidType/startType/airCtrl/ctrlType/mfgDate)에 넣은 값이나 제조번호(S/N)·중량·인증번호는 중복 넣지 마세요.',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string', description: '법정 현황표 [별지 제1호서식] 공식 항목명 (예: 법적 냉동톤, 냉방 능력, 난방 능력, 가습 능력, 압축기동력 / 전류, 송풍기 소요동력 / 전류, 최고사용압력 고압, 최고사용압력 저압, 내압시험압력 고압, 내압시험압력 저압, 실내기 풍량 / 동력, 양 정, 유 량, 동 력, 회전수, 전 압, 정격전류(3상), 정 압, 송풍기 동력 등)' },
          value: { type: 'string', description: '순수 수치만 입력 (절대 단위를 붙이지 마세요. 예: "10", "35.5", "12 / 7", "7.5 / 14.2")' },
          unit: { type: 'string', description: '명판에 표기된 단위 그대로 입력 (예: RT, USRT, kW, kcal/h, kW / A, rpm, LPM, ㎥/h, CMH, M, Pa, kPa, MPa, bar, kgf/cm², ℃, V, A, kg/h, dB)' }
        },
        required: ['label', 'value']
      }
    },
    suggestedPartName: { type: 'string', description: '대표 소모성 부속 1개' },
    suggestedPartCycleMonths: { type: 'integer', description: '대표 부속 교체 주기(개월)' },
    notes: { type: 'string', description: '시리얼번호·효율·주의사항 등 비고' }
  },
  required: ['cat', 'name', 'maker', 'model', 'capacity', 'power', 'mfgDate']
};

const BUILDING_LEDGER_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: '건축물 명칭 (명칭이 없으면 도로명 또는 빈 문자열)' },
    roadAddress: { type: 'string', description: '도로명 주소' },
    jibunAddress: { type: 'string', description: '대지위치 (지번 주소)' },
    mainUse: { type: 'string', description: '주용도 (예: 업무시설, 공동주택, 제2종근린생활시설)' },
    subUse: { type: 'string', description: '기타/부속용도' },
    totalFloorArea: { type: 'string', description: '연면적 숫자만 (㎡ 단위 제외, 예: 15240.52)' },
    buildingArea: { type: 'string', description: '건축면적 숫자만 (㎡ 단위 제외)' },
    siteArea: { type: 'string', description: '대지면적 숫자만 (㎡ 단위 제외)' },
    floorsUnder: { type: 'string', description: '지하 층수 숫자만 (예: 2)' },
    floorsAbove: { type: 'string', description: '지상 층수 숫자만 (예: 12)' },
    structure: { type: 'string', description: '주구조 (예: 철근콘크리트구조)' },
    approvalDate: { type: 'string', description: '사용승인일 YYYY-MM-DD 형식' },
    households: { type: 'string', description: '세대수/가구수/호수 (예: 320세대 또는 45호)' },
    ownerManager: { type: 'string', description: '소유자 또는 관리주체 (개인정보 마스킹 시 공란)' },
    ledgerSummary: { type: 'string', description: '기계설비 관리에 참고할 층별 용도·특이사항 요약 (2~3문장)' }
  },
  required: ['name', 'roadAddress', 'mainUse', 'totalFloorArea', 'floorsUnder', 'floorsAbove']
};

const DRAWING_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    drawingNo: { type: 'string', description: '표제란 도면번호 (예: M-001, M-101, 없으면 빈 문자열)' },
    drawingTitle: { type: 'string', description: '표제란 도면 제목 (예: 장비일람표, B1 기계실 평면도, 열원계통도)' },
    floor: { type: 'string', description: '해당 층 (예: B2, B1, 1F, RF, 전체)' },
    drawingType: {
      type: 'string',
      enum: ['장비일람표', '평면도', '계통도', '배관·덕트도', '상세도', '표지·범례·기타'],
      description: '도면 성격 자동 분류'
    },
    systemDomain: {
      type: 'string',
      enum: ['열원·냉난방', '공조·환기', '급수·급탕·위생', '오·배수', '자동제어', '종합', '기타'],
      description: '해당 도면의 주요 기계설비 계통 분류'
    },
    relevance: {
      type: 'string',
      enum: ['high', 'medium', 'skip'],
      description: '기계설비 관리 활용도 (high: 장비일람표/기계실 평면도/계통도, medium: 일반 층 배관·덕트도/상세도, skip: 표지·목차·범례·일반시방서·기계설비 무관 도면)'
    },
    summary: { type: 'string', description: '도면 전체 요약 및 오래된 도면 판독 시 현장 확인 필요사항' },
    rooms: {
      type: 'array',
      description: '도면 내 주요 구역/실 사각형 배치 (0~100 퍼센트 좌표)',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '구역/실 이름 (예: 기계실, 열원실, 펌프실, 공조실)' },
          x: { type: 'number', description: '좌측 상단 X 좌표 (0~90)' },
          y: { type: 'number', description: '좌측 상단 Y 좌표 (0~90)' },
          w: { type: 'number', description: '너비 (10~95)' },
          h: { type: 'number', description: '높이 (10~95)' },
          zoneType: { type: 'string', enum: ['기계실', '열원실', '공조실', '저수조실', '환기실', '기타'] }
        },
        required: ['name', 'x', 'y', 'w', 'h']
      }
    },
    pipes: {
      type: 'array',
      description: '실무자용 재구성 도면에 표시할 주요 배관/덕트 계통선 (최대 10개)',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string', description: '계통 라벨 (예: 급수 주배관, 냉수 공급, 배기덕트)' },
          system: { type: 'string', enum: ['급수', '급탕', '냉수', '온수', '공조', '배기', '배수', '가스'] },
          x1: { type: 'number' },
          y1: { type: 'number' },
          x2: { type: 'number' },
          y2: { type: 'number' }
        },
        required: ['label', 'system', 'x1', 'y1', 'x2', 'y2']
      }
    },
    equipments: {
      type: 'array',
      description: '도면에서 식별된 기계설비 후보 목록 (최대 40개)',
      items: {
        type: 'object',
        properties: {
          drawingTag: { type: 'string', description: '도면 표기 기호 (예: P-1, AHU-1, CH-1, F-1)' },
          cat: { type: 'string', enum: Object.keys(CAT_LABEL) },
          name: { type: 'string', description: '세부 설비명 (한국어)' },
          floor: { type: 'string', description: '설치 층 (예: B1, RF)' },
          location: { type: 'string', description: '설치 실명 (예: B1 기계실)' },
          maker: { type: 'string' },
          model: { type: 'string' },
          formType: { type: 'string', description: '설비 형식 (예: 바닥형, 매입형, 로보이형, 판형, 쉘앤튜브, 시로코팬, 축류팬, 밀폐식, 다단원심 등, 없으면 빈 문자열)' },
          airCtrl: { type: 'string', description: '풍량제어방식 (공조기·환기설비·FCU·PAC: 정풍량 또는 회전수 제어/인버터/VAV 등, 없으면 빈 문자열)' },
          ctrlType: { type: 'string', description: '용량제어방식 (펌프류: 대수 제어 또는 회전수 제어/인버터 등, 없으면 빈 문자열)' },
          startType: { type: 'string', description: '기동방식 (냉동기·냉각탑·보일러 송풍기 등: 직입, Y-Δ, 인버터 등, 없으면 빈 문자열)' },
          refrigerant: { type: 'string', description: '사용 냉매 종류 및 충진량 (예: R-134a, R-410A 등, 없으면 빈 문자열)' },
          humidType: { type: 'string', description: '가습 방식 (공조기·항온항습기·PAC 등: 기화식, 증기식, 전극봉식 등, 없으면 빈 문자열)' },
          maxPress: { type: 'string', description: '최고사용압력 또는 설계압력 (예: 0.7 MPa, 1.0 MPa, 없으면 빈 문자열)' },
          usage: { type: 'string', description: '용도 (열교환기: 난방용/급탕용, 펌프·팬: 급수/냉수/온수/급기/배기 등)' },
          capacity: { type: 'string', description: '도면에 표기된 용량/유량/양정/풍량/정압/동력 등 핵심 요약' },
          power: { type: 'string', description: '전원 사양 (예: 380V 3Φ 60Hz / 28A, 없으면 빈 문자열)' },
          specValues: {
            type: 'array',
            description: '장비일람표·도면에 표기된 모든 설계값 항목 (법정 현황표 [별지 제1호서식] 설계값 표 자동 기입용)',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string', description: '항목명 (예: 풍량, 정압, 송풍기 동력, 회전수, 양정, 유량, 동력, 전압, 전류, 냉방능력, 난방능력, 열교환기(코일)능력, 냉온수 입구 온도, 냉온수 출구 온도, 공기 입구 온도, 공기 출구 온도, 1차측 입·출구 온도, 2차측 입·출구 온도, 냉수 입·출구온도, 냉각수 입·출구온도, 가습량, 필터, 최고사용압력, 탱크 용량, 소음 등)' },
                value: { type: 'string', description: '도면·일람표에 적힌 설계 수치 (예: 28,000, 450, 15, 12/7)' },
                unit: { type: 'string', description: '단위 (예: CMH, ㎥/h, L/s, Pa, mmAq, MPa, kW, W, rpm, M, LPM, V, A, ℃, %, kg/h, dB, USRT, ℓ)' }
              },
              required: ['label', 'value']
            }
          },
          qty: { type: 'integer', description: '대수 (기본 1)' },
          perfTarget: { type: 'string', enum: ['대상', '비대상', '확인필요'] },
          x: { type: 'number', description: '도면 상 대략적 X 위치 (5~95)' },
          y: { type: 'number', description: '도면 상 대략적 Y 위치 (5~95)' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          note: { type: 'string', description: '도면 판독 근거 또는 현장 실측 확인 필요 사항' }
        },
        required: ['cat', 'name', 'capacity']
      }
    }
  },
  required: ['drawingTitle', 'floor', 'drawingType', 'systemDomain', 'relevance', 'summary', 'equipments']
};

function extractTextFromInteraction(data) {
  if (!data || typeof data !== 'object') return '';
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text;
  }
  if (Array.isArray(data.steps)) {
    const texts = [];
    for (const step of data.steps) {
      if (!step) continue;
      if (step.type === 'model_output' || step.role === 'model') {
        if (typeof step.text === 'string') texts.push(step.text);
        const content = step.content || step.outputs;
        if (Array.isArray(content)) {
          for (const item of content) {
            if (item && item.type === 'text' && typeof item.text === 'string') {
              texts.push(item.text);
            }
          }
        }
      } else if (step.type === 'text' && typeof step.text === 'string') {
        texts.push(step.text);
      }
    }
    if (texts.length) return texts.join('\n');
  }
  if (Array.isArray(data.outputs)) {
    const texts = data.outputs
      .filter(o => o && o.type === 'text' && typeof o.text === 'string')
      .map(o => o.text);
    if (texts.length) return texts.join('\n');
  }
  return '';
}

function buildMediaBlock(dataUrl, resolution) {
  const match = /^data:([a-zA-Z0-9.+/-]+);base64,(.+)$/.exec(dataUrl || '');
  if (!match) {
    throw new Error('첨부 파일 데이터가 올바르지 않습니다. 파일을 다시 선택해 주세요.');
  }
  const mimeType = match[1];
  const base64Data = match[2];
  const isPdf = mimeType === 'application/pdf';
  const block = {
    type: isPdf ? 'document' : 'image',
    data: base64Data,
    mime_type: mimeType
  };
  if (resolution) block.resolution = resolution;
  return block;
}

async function callGeminiStructured({ apiKey, model = 'gemini-helium', prompt, dataUrl, schema, resolution = 'high', timeoutMs = 60000 }) {
  if (!navigator.onLine) {
    throw new Error('오프라인 상태입니다. 인터넷 연결 후 AI 분석을 실행해 주세요.');
  }
  if (!apiKey) {
    throw new Error('Gemini API 키가 설정되지 않았습니다. [Drive DB · AI 설정] → [Gemini AI OCR] 탭에서 키를 입력해 주세요.');
  }
  const mediaBlock = buildMediaBlock(dataUrl, resolution);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        model,
        store: false,
        input: [
          { type: 'text', text: prompt },
          mediaBlock
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema
        }
      })
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error(`AI 응답 시간이 초과되었습니다(${Math.round(timeoutMs / 1000)}초). 파일 용량을 줄이거나 다시 시도해 주세요.`);
    }
    throw new Error(`네트워크 연결 오류: ${err && err.message ? err.message : err}`);
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let detail = '';
    try {
      const errJson = await res.json();
      detail = (errJson.error && errJson.error.message) ? errJson.error.message : JSON.stringify(errJson);
    } catch (_) {
      detail = await res.text();
    }
    throw new Error(`Gemini API 오류 (${res.status}): ${detail.slice(0, 240)}`);
  }

  const data = await res.json();
  const rawText = extractTextFromInteraction(data).trim();
  if (!rawText) {
    throw new Error('Gemini 응답에서 텍스트를 추출하지 못했습니다.');
  }
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch (e) {
    throw new Error('AI 응답 JSON 파싱에 실패했습니다. 다시 시도해 주세요.');
  }
}

function formatTemplateSpecGuide(code) {
  const tpl = FORM1_TEMPLATES[code] || getForm1Template(code);
  if (!tpl || !Array.isArray(tpl.specRows) || !tpl.specRows.length) return '';
  const items = tpl.specRows.map(r => {
    const name = r.grp ? `${r.grp} ${r.label}` : r.label;
    return `${name}(${r.unit || '-'})`;
  });
  return `${code}[${tpl.title}]: ${items.join(', ')}`;
}

export function buildNameplateForm1PromptGuide(catHint = '') {
  const coreCodes = ['CRAC', 'PAC', 'CHL', 'CHL_AIR', 'CHL_ABS', 'CHL_CH', 'AHU', 'FAN', 'FCU', 'HPM', 'BOI', 'HX', 'CT', 'EXP', 'FLT'];
  const lines = [];
  if (catHint && CAT_LABEL[catHint]) {
    const hintTpl = getForm1Template(catHint);
    const topNames = (hintTpl.topFields || []).map(f => f.label).join(', ');
    lines.push(`[사용자 사전선택 설비 힌트: ${catHint}(${CAT_LABEL[catHint]}) — 단, 명판 내용이 다른 설비이면 반드시 명판 실제 설비의 cat 코드를 선택하세요.]`);
    if (topNames) lines.push(`- 힌트 설비 상단항목: ${topNames}`);
    const hintSpec = formatTemplateSpecGuide(catHint);
    if (hintSpec) lines.push(`- 힌트 설비 설계값 공식 항목: ${hintSpec}`);
  }
  lines.push('[주요 설비별 법정 현황표([별지 제1호서식]) 공식 설계값 항목명 목록]');
  coreCodes.forEach(code => {
    const line = formatTemplateSpecGuide(code);
    if (line) lines.push(`- ${line}`);
  });
  return lines.join('\n');
}

export async function analyzeNameplateWithGemini({ apiKey, model = 'gemini-helium', dataUrl, catHint = '' }) {
  const catListText = Object.entries(CAT_LABEL).map(([k, v]) => `${k}(${v})`).join(', ');
  const form1Guide = buildNameplateForm1PromptGuide(catHint);
  const prompt = [
    '당신은 대한민국 「기계설비 유지관리기준」 [별지 제1호서식] 현황표 작성에 정통한 설비 명판 판독 전문가입니다.',
    '첨부된 기계설비 명판 사진에서 읽을 수 있는 실제 텍스트와 정격 수치만 정확하게 추출해 JSON으로 반환하세요.',
    '【핵심 작성 규칙 — 반드시 준수】',
    '1) specValues[].label은 반드시 아래 [법정 현황표 공식 설계값 항목명 목록]에서 해당 설비(cat)에 있는 공식 항목명을 그대로 사용하세요. 명판 표기가 약간 달라도 공식 항목명으로 매칭합니다 (예: 명판의 "법정냉동톤" → label: "법적 냉동톤", "고압 최고사용압력" → label: "최고사용압력 고압", "저압 최고사용압력" → label: "최고사용압력 저압", "고압 내압시험압력" → label: "내압시험압력 고압", "저압 내압시험압력" → label: "내압시험압력 저압").',
    '2) specValues[].value에는 순수 수치(또는 "/"로 구분된 입·출구/복합 수치 예: "12 / 7", "7.5 / 14.2")만 넣고 단위를 절대 함께 적지 마세요. 단위는 반드시 specValues[].unit에 명판 표기 단위 그대로(예: RT, USRT, kW, kcal/h, Pa, MPa, mmAq, CMH, ㎥/h, LPM, V, A, ℃ 등) 분리해 넣으세요. 명판 단위가 법정 기본 단위와 달라도(예: Pa vs MPa, kcal/h vs kW, USRT vs RT) 변환하지 말고 명판의 수치와 단위를 각각 value와 unit에 분리해 담으세요.',
    '3) 상단 필드(maker, model, formType, airCtrl, ctrlType, startType, refrigerant, humidType, usage, maxPress, mfgDate)에 담은 정보와, 제조번호(S/N)·중량·외형치수·생산국·인증번호·주파수 같은 단순 참고 정보는 specValues에 중복 추가하지 말고 notes에 간략히 적으세요.',
    '4) 공식 항목에 없는 추가 항목은 유지관리에 꼭 필요한 핵심 정격(예: 송풍기 정압·동력, 냉매 충진량 등)만 선별해 specValues에 넣고, 임의로 항목을 늘리지 마세요.',
    '5) 명판에서 확인되지 않거나 흐려서 판독 불가능한 항목은 절대 추측해 지어내지 말고 빈 문자열("")로 두세요.',
    form1Guide,
    `분류 코드(cat)는 다음 법정 분류 중 가장 적절한 하나를 선택하세요: ${catListText}.`
  ].join('\n');
  return callGeminiStructured({ apiKey, model, prompt, dataUrl, schema: NAMEPLATE_SCHEMA, resolution: 'high', timeoutMs: 45000 });
}

export async function analyzeBuildingLedgerWithGemini({ apiKey, model = 'gemini-helium', dataUrl }) {
  const prompt = [
    '당신은 대한민국 건축물대장(총괄표제부, 일반건축물대장, 집합건축물대장 표제부)을 판독하는 기계설비유지관리 전문가입니다.',
    '첨부된 건축물대장 문서/이미지에서 건축물명, 도로명주소, 지번주소, 주용도, 부속용도, 연면적(㎡ 숫자), 건축면적(㎡ 숫자), 대지면적(㎡ 숫자), 지하층수(숫자), 지상층수(숫자), 주구조, 사용승인일(YYYY-MM-DD), 세대수/호수를 정확하게 추출하세요.',
    '문서에서 확인되지 않는 항목은 절대 추측하지 말고 빈 문자열("")로 두세요.',
    'ledgerSummary에는 기계설비 유지관리 및 성능점검 계획 수립 시 참고할 층별 용도나 특이사항을 간결하게 요약하세요.'
  ].join(' ');
  return callGeminiStructured({ apiKey, model, prompt, dataUrl, schema: BUILDING_LEDGER_SCHEMA, resolution: 'high', timeoutMs: 60000 });
}

export async function analyzeDrawingWithGemini({ apiKey, model = 'gemini-helium', dataUrl, floorHint = '', fileName = '', cadDigestText = '' }) {
  const catListText = Object.entries(CAT_LABEL).map(([k, v]) => `${k}(${v})`).join(', ');
  const promptParts = [
    '당신은 대한민국 기계설비 도면 묶음(장비일람표, 기계실 평면도, 열원·공조·급수 계통도, 배관·덕트도, 표지/범례, AutoCAD DWG/DXF)을 자동으로 분류하고 해독하는 유지관리 전문가입니다.',
    '먼저 도면의 표제란(우측 하단 등)과 내용을 보고 drawingNo(도면번호), drawingTitle(도면명), floor(층: B2/B1/1F/RF/전체 등), drawingType(장비일람표·평면도·계통도·배관·덕트도·상세도·표지·범례·기타), systemDomain(열원·냉난방·공조·환기·급수·급탕·위생·오·배수·자동제어·종합·기타), relevance(high/medium/skip)를 정확히 자동 분류하세요.',
    '표지·목차·범례·시방서·기계설비와 무관한 일반 건축도면은 relevance="skip"으로 분류하고 equipments는 빈 배열([])로 두세요.',
    '주의: 오래된 도면은 글씨가 흐리거나 현재 현장과 다를 수 있으므로, 읽을 수 있는 제원만 정확히 적고 불확실하면 빈 문자열과 confidence="low"로 표기하세요.',
    '1) equipments: 도면에서 확인되는 기계설비(펌프, 냉동기, 보일러, 공조기, 송풍기, 팬코일유닛, 열교환기, 저수조, 팽창탱크, 냉각탑 등)를 모두 추출하세요. 도면 기호(drawingTag, 예: BP-1, AHU-1, CH-1, EF-1)가 있으면 반드시 일관되게 적어 여러 도면 간 병합이 가능하게 하세요. 각 장비의 도면 상 대략적 중심 위치(x, y: 5~95 퍼센트 좌표)를 함께 추정하세요. 장비일람표처럼 공간 배치가 없는 도면이면 보기 좋게 격자 좌표로 분산 배치하세요.',
    '1-1) 중요(장비일람표 → 법정 현황표 [별지 제1호서식] 자동 입력): 장비일람표(Equipment Schedule) 또는 제원표가 포함된 도면에서는 표의 모든 열을 빠짐없이 읽어 각 장비의 formType(형식), airCtrl(풍량제어방식: 정풍량/회전수 제어/인버터/VAV 등), ctrlType(펌프 용량제어방식: 대수 제어/회전수 제어 등), startType(기동방식), refrigerant(냉매), humidType(가습방식), maxPress(최고사용압력), usage(용도) 및 specValues 배열에 상세 설계값을 항목별로 구조화해 담아주세요. 특히 공조기·송풍기·FCU의 풍량(CMH/㎥/h/L/s), 정압/기외정압(Pa/mmAq), 송풍기 동력(kW/W), 회전수(rpm), 코일능력, 입출구 온도·습도, 필터 규격, 펌프의 양정(M)·유량(LPM/㎥/h)·동력(kW)·전압(V)·전류(A), 열교환기의 1·2차측 입출구 온도·압력, 냉동기·보일러의 입출구 온도·압력·냉매 등은 절대 누락하지 말고 specValues에 { label, value, unit } 형태로 정확히 넣어주세요. 단, 표에 없는 값은 추측하지 말고 생략하세요.',
    '2) rooms: 실무자가 한눈에 공간을 이해할 수 있도록 기계실/열원실/공조실/펌프실 등 주요 구역 사각형(x, y, w, h: 0~100 퍼센트 좌표, 서로 겹치지 않게 정리)을 재구성하세요.',
    '3) pipes: 주요 급수·냉수·온수·공조·배기 주배관/계통 연결선을 최대 10개 이내의 깔끔한 직선(x1,y1,x2,y2)으로 단순화하세요.',
    fileName ? `원본 파일명: ${fileName}` : '',
    floorHint ? `사용자 입력 층 힌트(도면 표제란이 명확하면 표제란 우선): ${floorHint}` : '',
    `설비 분류 코드(cat) 목록: ${catListText}.`
  ];
  if (cadDigestText) {
    promptParts.push(
      '중요: 아래 텍스트는 원본 CAD(.dwg/.dxf) 파일에서 직접 파싱한 정확한 문자와 이미지 기준 좌표(x%, y%)입니다. 첨부된 CAD 렌더링 이미지와 아래 문자/좌표를 함께 대조하여 도면 분류·장비명·기호·용량을 정확히 추출하고, 장비 핀 좌표(x, y)는 아래 추출 좌표를 최우선으로 맞추세요.',
      cadDigestText
    );
  }
  const prompt = promptParts.filter(Boolean).join('\n');
  return callGeminiStructured({ apiKey, model, prompt, dataUrl, schema: DRAWING_ANALYSIS_SCHEMA, resolution: 'high', timeoutMs: 90000 });
}
