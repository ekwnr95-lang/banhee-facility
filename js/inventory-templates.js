// 국토교통부 고시 「기계설비 유지관리기준」 [별지 제1호서식]
// 1쪽 총괄표 + 2쪽~25쪽 설비별 개별 현황표 (제원·설계값) 원본 정의

export const FORM1_COVER_LEFT = [
  { group: '열원 및\n냉난방설비', code: 'CHL', label: '냉동기(일반)' },
  { group: '열원 및\n냉난방설비', code: 'CHL_ABS', label: '냉동기(흡수식)' },
  { group: '열원 및\n냉난방설비', code: 'CHL_CH', label: '흡수식 냉온수기' },
  { group: '열원 및\n냉난방설비', code: 'CHL_AIR', label: '공랭식 냉동기' },
  { group: '열원 및\n냉난방설비', code: 'CT', label: '냉각탑' },
  { group: '열원 및\n냉난방설비', code: 'TES', label: '축열조' },
  { group: '열원 및\n냉난방설비', code: 'BOI', label: '보일러' },
  { group: '열원 및\n냉난방설비', code: 'HX', label: '열교환기' },
  { group: '열원 및\n냉난방설비', code: 'EXP', label: '팽창탱크' },
  { group: '열원 및\n냉난방설비', code: 'HPM', altCodes: ['PMP', 'DRN'], label: '펌프(냉·난방)' }
];

export const FORM1_COVER_RIGHT = [
  { group: '열원 및\n냉난방설비', code: 'REN_GEO', altCodes: ['REN_SOL', 'REN_FC', 'REN'], label: '신재생에너지(지열·\n태양열·연료전지)' },
  { group: '열원 및\n냉난방설비', code: 'PAC', altCodes: ['CRAC'], label: '패키지에어컨' },
  { group: '공기조화\n설비', code: 'AHU', label: '공기조화기' },
  { group: '공기조화\n설비', code: 'FCU', label: '팬코일유닛' },
  { group: '환기설비', code: 'FAN', label: '환기설비' },
  { group: '환기설비', code: 'FLT', label: '필터' },
  { group: '급수급탕설비', code: 'TNK', altCodes: ['HWT'], label: '고·저수조' },
  { group: '오수정화 및\n물재이용설비', code: 'SEW', label: '오수정화설비' },
  { group: '오수정화 및\n물재이용설비', code: 'WRS', label: '물 재이용설비' },
  { group: '자동제어설비', code: 'BAS', altCodes: ['BAS_CC'], label: '자동제어 시스템' }
];

export const FORM1_TEMPLATES = {
  CHL: {
    pageNo: 2,
    title: '냉동기(일반) 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'capacity', label: '냉동능력(kW/USRT)', autoFrom: 'capacity', placeholder: 'kW / USRT' },
      { key: 'power', label: '전류/전압(A/V)', autoFrom: 'power', placeholder: 'A / V' }
    ],
    specRows: [
      { grp: '압축기', label: '기동방식', unit: '-' },
      { grp: '압축기', label: '출력 × 대수', unit: 'kW' },
      { grp: '압축기', label: '윤활유(충전량)', unit: 'level' },
      { grp: '증발기', label: '냉수(브라인) 입·출구온도', unit: '℃', ph: '/' },
      { grp: '증발기', label: '냉수(브라인) 입·출구압력', unit: 'MPa', ph: '/' },
      { grp: '증발기', label: '냉수(브라인) 순환량', unit: '㎥/h' },
      { grp: '응축기', label: '냉각수 입·출구온도', unit: '℃', ph: '/' },
      { grp: '응축기', label: '냉각수 입·출구압력', unit: 'MPa', ph: '/' },
      { grp: '응축기', label: '냉각수 순환량', unit: '㎥/h' },
      { grp: '냉매', label: '종류', unit: '-' },
      { grp: '', label: '안전밸브 설정 압력', unit: 'MPa' },
      { grp: '', label: '소음', unit: 'dB' }
    ],
    protection: '고·저압 압력스위치, 안전밸브, 전자식 과전류, 계전기, 동결 방지용 온도 조절기, 토출가스 온도, 제한방지 스위치, 역상 방지기, 압축기 보호장치 등'
  },
  CHL_ABS: {
    pageNo: 3,
    title: '냉동기(흡수식) 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'capacity', label: '냉동능력(kW/USRT)', autoFrom: 'capacity', placeholder: 'kW / USRT' }
    ],
    specRows: [
      { grp: '재생기', label: '공급압력/회수온도', unit: 'MPa / ℃', ph: '/' },
      { grp: '증발기', label: '냉수 입·출구온도', unit: '℃', ph: '/' },
      { grp: '증발기', label: '냉수 입·출구압력', unit: 'MPa', ph: '/' },
      { grp: '증발기', label: '냉수 순환량', unit: '㎥/h' },
      { grp: '응축기', label: '냉각수 입·출구온도', unit: '℃', ph: '/' },
      { grp: '응축기', label: '냉각수 입·출구압력', unit: 'MPa', ph: '/' },
      { grp: '응축기', label: '냉각수 순환량', unit: '㎥/h' },
      { grp: '중온수(재생기)', label: '중온수 입·출구온도', unit: '℃', ph: '/' },
      { grp: '중온수(재생기)', label: '중온수 입·출구압력', unit: 'MPa', ph: '/' }
    ],
    protection: '고온재생기 온도 고 이상, 고온재생기 액면 저 이상, 냉수 펌프 인터록, 냉수 온도 저 이상, 냉각수 펌프 인터록 이상, 냉각수 유량 부족, 용액펌프 과열이상, 불응축가스, 정전 등'
  },
  CHL_CH: {
    pageNo: 4,
    title: '흡수식 냉온수기 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'burner', label: '버너 형식' },
      { key: 'capacity', label: '냉난방능력(kW/USRT)', autoFrom: 'capacity', placeholder: 'kW / USRT' },
      { key: 'fuel', label: '연료소비율 / 연료종류', placeholder: '소비율 / 연료종류' }
    ],
    specRows: [
      { grp: '재생기', label: '온도', unit: '℃' },
      { grp: '재생기', label: '압력', unit: 'MPa' },
      { grp: '증발기', label: '냉수 입·출구온도', unit: '℃', ph: '/' },
      { grp: '증발기', label: '냉수 입·출구압력', unit: 'MPa', ph: '/' },
      { grp: '증발기', label: '냉수 순환량', unit: '㎥/h' },
      { grp: '응축기', label: '냉각수 입·출구온도', unit: '℃', ph: '/' },
      { grp: '응축기', label: '냉각수 입·출구압력', unit: 'MPa', ph: '/' },
      { grp: '응축기', label: '냉각수 순환량', unit: '㎥/h' },
      { grp: '연료', label: '소비량', unit: 'kg/h, N㎥/h' },
      { grp: '배기가스', label: '온도', unit: '℃' },
      { grp: '배기가스', label: '연소효율', unit: '%' }
    ],
    protection: '고온재생기 온도 고 이상, 고온재생기 액면 저 이상, 냉온수 펌프 인터록, 냉수 온도 저 이상, 냉각수 펌프 인터록 이상, 냉각수 유량 부족, 용액펌프 과열이상, 착화실패, 불응축가스, 정전 등'
  },
  CHL_AIR: {
    pageNo: 5,
    title: '공랭식 냉동기 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'capacity', label: '냉동능력(kW/USRT)', autoFrom: 'capacity', placeholder: 'kW / USRT' },
      { key: 'power', label: '전류/전압(A/V)', autoFrom: 'power', placeholder: 'A / V' }
    ],
    specRows: [
      { grp: '압축기', label: '흡입 압력 / 온도', unit: 'MPa / ℃', ph: '/' },
      { grp: '압축기', label: '토출 압력 / 온도', unit: 'MPa / ℃', ph: '/' },
      { grp: '압축기', label: '오일 압력 / 온도', unit: 'MPa / ℃', ph: '/' },
      { grp: '압축기', label: '압축기 동력', unit: 'kW' },
      { grp: '증발기', label: '증발기 압력 / 온도', unit: 'MPa / ℃', ph: '/' },
      { grp: '증발기', label: '입·출구 냉수 압력', unit: 'MPa', ph: '/' },
      { grp: '증발기', label: '입·출구 냉수 온도', unit: '℃', ph: '/' },
      { grp: '응축기', label: '응축기 압력 / 온도', unit: 'MPa / ℃', ph: '/' },
      { grp: '응축기', label: '입·출구 가스 압력', unit: 'MPa', ph: '/' },
      { grp: '응축기', label: '입구 가스 온도', unit: '℃' },
      { grp: '냉동기', label: '저압 차단 설정 장치', unit: 'MPa' },
      { grp: '냉동기', label: '고압 차단 설정 장치', unit: 'MPa' },
      { grp: '냉동기', label: '소음', unit: 'dB' },
      { grp: '냉동기', label: '안전밸브 설정 압력', unit: 'MPa' }
    ],
    protection: '고·저압 압력스위치, 안전밸브, 전자식 과전류, 계전기, 동결 방지용 온도 조절기, 토출가스 온도, 제한방지스위치, 역상방지기'
  },
  CT: {
    pageNo: 6,
    title: '냉각탑 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'type', label: '형 식' },
      { key: 'startType', label: '송풍기 기동방식' },
      { key: 'capacity', label: '용 량(kW/USRT)', autoFrom: 'capacity', placeholder: 'kW / USRT' },
      { key: 'power', label: '전류/전압(A/V)', autoFrom: 'power', placeholder: 'A / V' }
    ],
    specRows: [
      { grp: '', label: '송풍기 출력 × 대수', unit: 'kW' },
      { grp: '', label: '송풍기 회전수', unit: 'rpm' },
      { grp: '', label: '냉각수 입구온도', unit: '℃' },
      { grp: '', label: '냉각수 출구온도', unit: '℃' },
      { grp: '', label: '냉각수 유량', unit: '㎥/h' }
    ],
    protection: '전자식 과전류, 계전기, 동결 방지용 온도조절기 등'
  },
  TES: {
    pageNo: 7,
    title: '축열조 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'type', label: '형 식' },
      { key: 'dim', label: '외형(길이 × 너비 × 높이)' },
      { key: 'capacity', label: '축열 용량(kW)', autoFrom: 'capacity' },
      { key: 'auxHeat', label: '난방용 보조 열원(kW/h)' }
    ],
    specRows: [
      { grp: '1차측', label: '입·출구 온도', unit: '℃', ph: '/' },
      { grp: '1차측', label: '입·출구 압력', unit: 'MPa', ph: '/' },
      { grp: '2차측', label: '입·출구 온도', unit: '℃', ph: '/' },
      { grp: '2차측', label: '입·출구 압력', unit: 'MPa', ph: '/' },
      { grp: '', label: '안전밸브 설정 압력', unit: 'MPa' }
    ],
    protection: '수위조절기, 압력계, 온도계, 안전밸브, 삼방밸브 등',
    extraNote: '3. 빙축열시스템, 수축열시스템 등은 본 현황표에 작성한다.'
  },
  BOI: {
    pageNo: 8,
    title: '보일러 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'capacity', label: '보일러 능력(kW)', autoFrom: 'capacity' },
      { key: 'burner', label: '버너제작사 / 점화방식', placeholder: '제작사 / 점화방식' },
      { key: 'fuel', label: '연료의 종류 / 버너 용량', placeholder: '연료종류 / 버너용량' },
      { key: 'maxPress', label: '최고사용압력(MPa)' }
    ],
    specRows: [
      { grp: '송풍기', label: '기동 방식', unit: '-' },
      { grp: '송풍기', label: '출력', unit: 'kW' },
      { grp: '송풍기', label: '회전수 / 풍량', unit: 'rpm / ㎥/h', ph: '/' },
      { grp: '보급수 펌프', label: '유량', unit: '㎥/h' },
      { grp: '보급수 펌프', label: '온도', unit: '℃' },
      { grp: '보급수 펌프', label: '토출 압력', unit: 'MPa' },
      { grp: '연료', label: '가스(오일)', unit: 'N㎥/h' },
      { grp: '연료', label: '공급 압력', unit: 'Pa' },
      { grp: '배기가스', label: '온도', unit: '℃' },
      { grp: '배기가스', label: '연소 효율', unit: '%' },
      { grp: '온수 보일러', label: '온수 입·출구 온도', unit: '℃', ph: '/' },
      { grp: '온수 보일러', label: '고연소 설정 온도', unit: '℃' },
      { grp: '온수 보일러', label: '저연소 설정 온도', unit: '℃' },
      { grp: '증기 보일러', label: '사용 압력', unit: 'MPa' },
      { grp: '증기 보일러', label: '안전밸브 설정 압력', unit: 'MPa' },
      { grp: '증기 보일러', label: '고연소 설정 압력', unit: 'MPa' },
      { grp: '증기 보일러', label: '저연소 설정 압력', unit: 'MPa' },
      { grp: '증기 보일러', label: '최대 설정 압력', unit: 'MPa' }
    ],
    protection: '고·저압력 스위치, 고·저수위 스위치, 연소상태 감시, 안전밸브, 저수위 경보장치, 배기가스 온도 상한 스위치, 화염 검출기 등'
  },
  HX: {
    pageNo: 9,
    title: '열교환기 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'type', label: '형 식' },
      { key: 'usage', label: '용 도', checks: ['난방용', '급탕용'] },
      { key: 'capacity', label: '열교환량(kW)', autoFrom: 'capacity' }
    ],
    specRows: [
      { grp: '1차측', label: '입·출구 온도', unit: '℃', ph: '/' },
      { grp: '1차측', label: '입·출구 압력', unit: 'MPa', ph: '/' },
      { grp: '2차측', label: '입·출구 온도', unit: '℃', ph: '/' },
      { grp: '2차측', label: '입·출구 압력', unit: 'MPa', ph: '/' },
      { grp: '', label: '안전밸브 설정 압력', unit: 'MPa' }
    ],
    protection: '온도계, 안전밸브 등'
  },
  EXP: {
    pageNo: 10,
    title: '팽창탱크 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'typeNo', label: '형식 번호' },
      { key: 'usage', label: '용 도' },
      { key: 'dim', label: '외 형(길이 × 폭 × 높이, mm)' }
    ],
    specRows: [
      { grp: '', label: '최고 사용 압력', unit: 'MPa' },
      { grp: '', label: '탱크 용량', unit: 'ℓ' },
      { grp: '', label: '가열량', unit: 'kW' },
      { grp: '', label: '안전밸브 설정 압력', unit: 'MPa' },
      { grp: '', label: '감압밸브 1, 2차 압력', unit: 'MPa', ph: '/' }
    ],
    protection: '안전밸브 등',
    extraNote: '3. 밀폐식 팽창탱크, 팽창기수분리기, 급탕용 팽창탱크 등은 본 현황표에 작성한다.'
  },
  HPM: {
    pageNo: 11,
    title: '펌프(냉·난방) 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'typeNo', label: '형식 번호' },
      { key: 'usage', label: '용 도', autoFrom: 'name' },
      { key: 'ctrlType', label: '용량제어방식', checks: ['대수 제어', '회전수 제어'] }
    ],
    specRows: [
      { grp: '', label: '양 정', unit: 'M' },
      { grp: '', label: '유 량', unit: '㎥/h' },
      { grp: '', label: '동 력', unit: 'kW' },
      { grp: '', label: '회전수', unit: 'rpm' },
      { grp: '', label: '전 압', unit: 'V', ph: '/ /' },
      { grp: '', label: '정격전류(3상)', unit: 'A', ph: '/ /' }
    ],
    protection: '전자식 과전류, 계전기 등',
    extraNote: '3. 순환펌프, 급수펌프, 배수펌프, 오수펌프, 수중펌프 등은 본 현황표에 작성한다.'
  },
  REN_GEO: {
    pageNo: 12,
    title: '신재생에너지시스템(지열) 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호/모델명', autoFrom: 'model' },
      { key: 'type', label: '형식 종류' }
    ],
    specRows: [
      { grp: '열에너지 총부하량', label: '총부하량', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '냉방 능력', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '난방 능력', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '급탕 능력', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '시스템 효율', unit: 'COP', ph: '/' },
      { grp: '', label: '열펌프', unit: 'kW / A', ph: '/' },
      { grp: '천공홀', label: '깊이', unit: 'm' },
      { grp: '천공홀', label: '직경', unit: 'mm' },
      { grp: '지중순환열매체', label: '종류', unit: '-' },
      { grp: '지중순환열매체', label: '혼합비율', unit: '%' },
      { grp: '그라우팅', label: '종류', unit: '-', ph: '/' },
      { grp: '그라우팅', label: '혼합비율', unit: '-' }
    ],
    protectionLabel: '기타',
    protection: '순환펌프, 제어장치, 부동액 등'
  },
  REN_SOL: {
    pageNo: 13,
    title: '신재생에너지시스템(태양열) 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호/모델명', autoFrom: 'model' },
      { key: 'type', label: '형식 종류' }
    ],
    specRows: [
      { grp: '열에너지 총부하량', label: '총부하량', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '냉방 능력', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '난방 능력', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '급탕 능력', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '시스템 효율', unit: 'COP', ph: '/' },
      { grp: '', label: '열교환기', unit: 'kW', ph: '/' },
      { grp: '집열부', label: '형식', unit: '-' },
      { grp: '집열부', label: '용량', unit: 'kW' },
      { grp: '열매체부(부동액)', label: '종류', unit: '-' },
      { grp: '열매체부(부동액)', label: '희석농도', unit: '%' },
      { grp: '열교환부(순환펌프)', label: '종류', unit: '형식', ph: '/' },
      { grp: '열교환부(순환펌프)', label: '펌프용량', unit: 'kW' }
    ],
    protectionLabel: '기타',
    protection: '축열조, 제어장치, 배관 등'
  },
  REN_FC: {
    pageNo: 14,
    title: '신재생에너지시스템(연료전지) 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호/모델명', autoFrom: 'model' },
      { key: 'type', label: '형식 종류' }
    ],
    specRows: [
      { grp: '열에너지 총부하량', label: '총부하량', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '냉방 능력', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '난방 능력', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '급탕 능력', unit: 'kW' },
      { grp: '열에너지 총부하량', label: '시스템 효율', unit: 'COP', ph: '/' },
      { grp: '', label: '열교환기', unit: 'kW', ph: '/' },
      { grp: '연료전지시스템', label: '형식', unit: '-' },
      { grp: '연료전지시스템', label: '용량', unit: 'kW' },
      { grp: '사용연료', label: '종류', unit: '-' },
      { grp: '사용연료', label: '소비량', unit: 'N㎥/h' },
      { grp: '열교환부(순환펌프)', label: '종류', unit: '형식', ph: '/' },
      { grp: '열교환부(순환펌프)', label: '펌프용량', unit: 'kW' }
    ],
    protectionLabel: '기타',
    protection: '축열조, 제어장치, 환기시설 등'
  },
  PAC: {
    pageNo: 15,
    title: '패키지에어컨 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'startType', label: '압축기 기동방식' },
      { key: 'refrigerant', label: '사용냉매/냉매 충진량', placeholder: '냉매종류 / 충진량' },
      { key: 'capacity', label: '냉동능력(kW/USRT)', autoFrom: 'capacity', placeholder: 'kW / USRT' },
      { key: 'heatCoil', label: '가열코일 종류/가열능력(kW)', placeholder: '종류 / kW' },
      { key: 'airCtrl', label: '풍량제어방식', checks: ['정풍량', '회전수 제어'] },
      { key: 'humidType', label: '가습 방식' }
    ],
    specRows: [
      { grp: '압축기', label: '흡입 압력/온도', unit: 'MPa / ℃', ph: '/' },
      { grp: '압축기', label: '토출 압력/온도', unit: 'MPa / ℃', ph: '/' },
      { grp: '압축기', label: '오일 압력/온도', unit: 'MPa / ℃', ph: '/' },
      { grp: '압축기', label: '오일 히터 전류', unit: 'A' },
      { grp: '압축기', label: '저압 차단 설정값', unit: 'MPa' },
      { grp: '압축기', label: '고압 차단 설정값', unit: 'MPa' },
      { grp: '압축기', label: '압축기 동력', unit: 'kW' },
      { grp: '압축기', label: '전압/전류(3상)', unit: 'V / A', ph: '/' },
      { grp: '증발기', label: '입구공기온도', unit: '℃', ph: '/' },
      { grp: '증발기', label: '출구공기온도', unit: '℃', ph: '/' },
      { grp: '증발기', label: '송풍기 모터 동력', unit: 'kW' },
      { grp: '응축기', label: '응축기 압력/온도', unit: 'MPa / ℃', ph: '/' },
      { grp: '응축기', label: '입·출구 가스 압력', unit: 'MPa', ph: '/' },
      { grp: '응축기', label: '입·출구 가스 온도', unit: '℃', ph: '/' },
      { grp: '응축기', label: '송풍기 모터 동력', unit: 'kW' },
      { grp: '', label: '가습량', unit: 'kg/h' },
      { grp: '', label: '필터(프리, 미디엄, 헤파)', unit: '매/규격' }
    ],
    protection: '고·저압 압력스위치, 안전밸브, 전자식 과전류, 계전기, 동결 방지용 온도 조절기, 토출가스 온도 제한방지 스위치, 역상 방지기, 과열차단장치',
    extraNote: '3. 에어컨, 시스템에어컨, EHP, GHP, CDU 등은 본 현황표에 작성한다.'
  },
  CRAC: {
    pageNo: 16,
    title: '항온항습기 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호/모델명', autoFrom: 'model' },
      { key: 'refrigerant', label: '냉매 종류' },
      { key: 'humidType', label: '가습 방식' }
    ],
    specRows: [
      { grp: '', label: '냉방 능력', unit: 'kW' },
      { grp: '', label: '난방 능력', unit: 'kW' },
      { grp: '', label: '가습 능력', unit: 'kg/h' },
      { grp: '', label: '법적 냉동톤', unit: 'RT' },
      { grp: '', label: '압축기동력 / 전류', unit: 'kW / A', ph: '/' },
      { grp: '', label: '송풍기 소요동력 / 전류', unit: 'kW / A', ph: '/' },
      { grp: '최고사용압력', label: '고압', unit: 'MPa' },
      { grp: '최고사용압력', label: '저압', unit: 'MPa' },
      { grp: '내압시험압력', label: '고압', unit: 'MPa' },
      { grp: '내압시험압력', label: '저압', unit: 'MPa' },
      { grp: '', label: '실내기 풍량 / 동력', unit: '㎥/h / kW', ph: '/' },
      { grp: '', label: '가습량', unit: 'kg/h' },
      { grp: '', label: '필터(프리, 미디엄, 헤파)', unit: '매/규격' }
    ],
    protection: '고·저압 압력스위치, 안전밸브, 전자식 과전류, 계전기, 동결 방지용 온도 조절기, 역상 방지기, 압축기 등'
  },
  AHU: {
    pageNo: 17,
    title: '공기조화기 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'power', label: '전류/전압(A/V)', autoFrom: 'power', placeholder: 'A / V' },
      { key: 'airCtrl', label: '풍량제어방식', checks: ['정풍량', '회전수 제어'] },
      { key: 'humidType', label: '가습 방식' }
    ],
    specRows: [
      { grp: '', label: '송풍기 동력', unit: 'kW' },
      { grp: '', label: '정 압', unit: 'MPa' },
      { grp: '', label: '송풍기 회전수(급기/회기)', unit: 'rpm', ph: '/' },
      { grp: '', label: '송풍기 풍량(급기/회기)', unit: '㎥/h', ph: '/' },
      { grp: '', label: '열교환기(코일)능력(가열/냉각)', unit: 'kW', ph: '/' },
      { grp: '냉·온수 코일', label: '냉온수 입구 온도', unit: '℃' },
      { grp: '냉·온수 코일', label: '냉온수 출구 온도', unit: '℃' },
      { grp: '냉·온수 코일', label: '공기 입구 온도', unit: '℃' },
      { grp: '냉·온수 코일', label: '공기 입구 습도', unit: '%' },
      { grp: '냉·온수 코일', label: '공기 출구 온도', unit: '℃' },
      { grp: '냉·온수 코일', label: '공기 출구 습도', unit: '%' },
      { grp: '', label: '가습량', unit: 'kg/h' },
      { grp: '', label: '필터(프리, 미디엄, 헤파)', unit: '매/규격' }
    ],
    protection: '이상 전류 및 전압 차단장치'
  },
  FCU: {
    pageNo: 18,
    title: '팬코일유닛 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'type', label: '형 식', checks: ['바닥형', '매입형', '로보이형'] },
      { key: 'usage', label: '용 도' },
      { key: 'airCtrl', label: '풍량제어방식', checks: ['정풍량', '회전수 제어'] }
    ],
    specRows: [
      { grp: '', label: '냉난방능력', unit: 'kW', ph: '/' },
      { grp: '', label: '풍 량', unit: '㎥/h' },
      { grp: '', label: '유 량', unit: '㎥/h', ph: '/' },
      { grp: '', label: '전동기용량', unit: 'W', ph: '/ /' },
      { grp: '', label: '필터형식 및 규격', unit: '-' }
    ],
    extraNote: '3. 팬파워 유닛, 터미널 유닛, 팬컨벡터 등은 본 현황표에 작성한다.'
  },
  FAN: {
    pageNo: 19,
    title: '환기설비 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'type', label: '형 식' },
      { key: 'usage', label: '용 도', autoFrom: 'name' },
      { key: 'airCtrl', label: '풍량제어방식', checks: ['정풍량', '회전수 제어'] }
    ],
    specRows: [
      { grp: '', label: '풍 량', unit: 'L/s' },
      { grp: '', label: '회전수', unit: 'rpm' },
      { grp: '', label: '모터 전압(3상)', unit: 'V', ph: '/ /' },
      { grp: '', label: '모터 전류(3상)', unit: 'A', ph: '/ /' }
    ],
    protection: '이상 전류 및 전압 차단장치',
    extraNote: '3. 송풍기, 열회수형 환기장치 등은 본 현황표에 작성한다.'
  },
  FLT: {
    pageNo: 20,
    title: '필터 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'usage', label: '용 도' },
      { key: 'preFilter', label: '프리필터(Pre filter) 가로×세로×두께(mm)' },
      { key: 'medFilter', label: '미디움필터(Medium filter) 가로×세로×두께(mm)' },
      { key: 'hepaFilter', label: '헤파필터(HEPA filter) 가로×세로×두께(mm)' },
      { key: 'elecFilter', label: '전기집진필터(Electric filter) 가로×세로×두께(mm)' },
      { key: 'ventType', label: '환기 종류' }
    ],
    specRows: [
      { grp: '', label: '풍 량', unit: '㎥/h' },
      { grp: '', label: '필터 전후 차압', unit: 'Pa(mmAq)' },
      { grp: '', label: '소 음', unit: 'dB' }
    ],
    protection: '',
    extraNote: '3. 필터유닛, 냄새제거필터유닛, 특수목적필터 등은 본 현황표에 작성한다.'
  },
  TNK: {
    pageNo: 21,
    title: '고·저수조 현황표',
    simpleTable: true,
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'capacity', label: '용 량(TON)', autoFrom: 'capacity' },
      { key: 'dim', label: '규 격 (가로 × 폭 × 높이, mm)' },
      { key: 'material', label: '물탱크 종류(재질)' },
      { key: 'levelValve', label: '정수위 밸브' },
      { key: 'safety', label: '안전장치', checks: ['안전사다리', '안전난간', '잠금장치', '누수감지경보장치', '내진장치'] },
      { key: 'levelCtrl', label: '수위 제어', checks: ['플로트스위치', '레벨 스위치', '전극봉'] },
      { key: 'note', label: '비 고', multiline: true, autoFrom: 'ref' }
    ]
  },
  SEW: {
    pageNo: 22,
    title: '오수정화설비 현황표',
    simpleTable: true,
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'type', label: '형 식', autoFrom: 'model' },
      { key: 'capacity', label: '처리 용량(TON/day)', autoFrom: 'capacity' },
      { key: 'installDate', label: '설치 일자', autoFrom: 'mfgDate' },
      { key: 'safety', label: '안전장치', checks: ['안전사다리', '안전난간', '잠금장치', '누수감지경보장치'] },
      { key: 'levelCtrl', label: '수위 제어', checks: ['플로트스위치', '레벨 스위치', '전극봉'] },
      { key: 'note', label: '비 고', multiline: true, placeholder: '(펌프, 블로워, 탈취설비 등 포함)', autoFrom: 'ref' }
    ]
  },
  WRS: {
    pageNo: 23,
    title: '물 재이용설비 현황표',
    simpleTable: true,
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'type', label: '형 식', autoFrom: 'model' },
      { key: 'capacity', label: '처리 용량(TON/day)', autoFrom: 'capacity' },
      { key: 'installDate', label: '설치 일자', autoFrom: 'mfgDate' },
      { key: 'safety', label: '안전장치', checks: ['안전사다리', '안전난간', '잠금장치', '누수감지경보장치'] },
      { key: 'levelCtrl', label: '수위 제어', checks: ['플로트스위치', '레벨 스위치', '전극봉'] },
      { key: 'note', label: '비 고', multiline: true, placeholder: '(펌프, 여과장치 등 포함)', autoFrom: 'ref' }
    ]
  },
  BAS: {
    pageNo: 24,
    title: '자동제어 시스템 현황표',
    simpleTable: true,
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'sw', label: '중앙관제장치 (운용소프트웨어)', checks: ['에너지관리시스템', '냉난방시스템', '공기조화시스템', '환기시스템', '급수급탕시스템', '기타 시스템'] },
      { key: 'power', label: '전압/전류(V/A)', autoFrom: 'power', placeholder: 'V / A' },
      { key: 'op_seq', label: '조작장치 · 시퀀스제어' },
      { key: 'op_ctrl', label: '조작장치 · 제어조작용' },
      { key: 'op_det', label: '조작장치 · 검출용' },
      { key: 'op_mon', label: '조작장치 · 감시용' },
      { key: 'op_act', label: '조작장치 · 제어동작용' },
      { key: 'sen_temp', label: '조절·검출장치 · 온도' },
      { key: 'sen_hum', label: '조절·검출장치 · 습도' },
      { key: 'sen_press', label: '조절·검출장치 · 압력' },
      { key: 'sen_lvl', label: '조절·검출장치 · 액면' },
      { key: 'sen_vlv', label: '조절·검출장치 · 밸브' },
      { key: 'sen_dmp', label: '조절·검출장치 · 댐퍼' },
      { key: 'bems', label: 'BEMS' },
      { key: 'remote', label: '원격제어장치' },
      { key: 'ddc', label: 'DDC 입출력단말기' },
      { key: 'proto', label: '통신프로토콜', checks: ['BACnet', 'Modbus', 'RS-485', '기타'] }
    ]
  }
};

const FALLBACK_FORM1_TITLES = {
  SAN: '위생기구설비 현황표',
  VLV: '배관설비 현황표',
  DCT: '덕트설비 현황표',
  INS: '보온설비 현황표',
  NVQ: '방음·방진·내진설비 현황표',
  ETC: '기타 기계설비 현황표'
};

export function getForm1Template(catCode) {
  if (FORM1_TEMPLATES[catCode]) return FORM1_TEMPLATES[catCode];
  if (catCode === 'PMP' || catCode === 'DRN') return FORM1_TEMPLATES.HPM;
  if (catCode === 'HWT') return FORM1_TEMPLATES.TNK;
  if (catCode === 'BAS_CC') return FORM1_TEMPLATES.BAS;
  if (catCode === 'REN') return FORM1_TEMPLATES.REN_GEO;
  return {
    pageNo: 0,
    title: FALLBACK_FORM1_TITLES[catCode] || '기계설비 현황표',
    topFields: [
      { key: 'maker', label: '제조 회사', autoFrom: 'maker' },
      { key: 'model', label: '모델 번호', autoFrom: 'model' },
      { key: 'capacity', label: '규격·정격용량', autoFrom: 'capacity' },
      { key: 'power', label: '전원 사양(V/A)', autoFrom: 'power' }
    ],
    specRows: [
      { grp: '', label: '정격 용량', unit: '-' },
      { grp: '', label: '운전 압력/온도', unit: 'MPa / ℃', ph: '/' },
      { grp: '', label: '동력 / 전류', unit: 'kW / A', ph: '/' }
    ],
    protection: '안전장치 및 보호장치'
  };
}
