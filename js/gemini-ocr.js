import { CAT_LABEL } from './constants.js';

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
    formType: { type: 'string', description: '설비 형식 (예: 원심식, 다단식, 스크류, 판형, 밀폐식 등, 없으면 빈 문자열)' },
    capacity: { type: 'string', description: '규격·정격용량 요약 (예: 15kW / 1,200 LPM / 양정 65m)' },
    power: { type: 'string', description: '전류/전압·전원 사양 (예: 380V / 28A 3Φ 60Hz)' },
    mfgDate: { type: 'string', description: '제조년월 YYYY-MM 형식 (불확실하면 빈 문자열)' },
    maxPress: { type: 'string', description: '최고사용압력 또는 설계압력 (예: 0.7 MPa, 없으면 빈 문자열)' },
    specValues: {
      type: 'array',
      description: '명판에 표기된 세부 설계값·정격 항목 (현황표 [별지 제1호서식] 설계값 행에 자동 기입용)',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string', description: '항목명 (예: 토출량, 양정, 회전수, 출력, 풍량, 정압, 모터 전압, 모터 전류, 냉매 종류, 냉수 입출구온도, 전열면적, 소음 등)' },
          value: { type: 'string', description: '명판에 적힌 수치/값 (단위 제외 또는 간결 표기)' },
          unit: { type: 'string', description: '단위 (예: kW, rpm, LPM, ㎥/h, m, MPa, ℃, V, A, dB)' }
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
          capacity: { type: 'string', description: '도면에 표기된 용량/유량/양정/풍량/동력 등' },
          power: { type: 'string', description: '전원 사양 (없으면 빈 문자열)' },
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

export async function analyzeNameplateWithGemini({ apiKey, model = 'gemini-helium', dataUrl }) {
  const catListText = Object.entries(CAT_LABEL).map(([k, v]) => `${k}(${v})`).join(', ');
  const prompt = [
    '당신은 대한민국 「기계설비 유지관리기준」 [별지 제1호서식] 현황표 작성에 정통한 설비 명판 판독 전문가입니다.',
    '첨부된 기계설비 명판 사진에서 읽을 수 있는 실제 텍스트와 정격 수치만 정확하게 추출해 JSON으로 반환하세요.',
    'specValues 배열에는 현황표 설계값 표에 바로 넣을 수 있도록 명판의 모든 정격 수치(출력/동력, 회전수 rpm, 토출량/유량, 양정, 풍량, 정압, 전압, 전류, 냉매 종류, 최고사용압력, 입출구온도/압력, 전열면적, 소음 등)를 항목별로 빠짐없이 담아주세요.',
    '명판에서 확인되지 않거나 흐려서 판독 불가능한 항목은 절대 추측해 지어내지 말고 빈 문자열("")로 두세요.',
    `분류 코드(cat)는 다음 법정 분류 중 가장 적절한 하나를 선택하세요: ${catListText}.`
  ].join(' ');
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
    '1) equipments: 도면에서 확인되는 기계설비(펌프, 냉동기, 보일러, 공조기, 송풍기, 열교환기, 저수조, 팽창탱크, 냉각탑 등)를 모두 추출하세요. 도면 기호(drawingTag, 예: BP-1, AHU-1, CH-1)가 있으면 반드시 일관되게 적어 여러 도면 간 병합이 가능하게 하세요. 각 장비의 도면 상 대략적 중심 위치(x, y: 5~95 퍼센트 좌표)를 함께 추정하세요. 장비일람표처럼 공간 배치가 없는 도면이면 보기 좋게 격자 좌표로 분산 배치하세요.',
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
