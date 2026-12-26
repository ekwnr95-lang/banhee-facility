// 국가법령정보센터(law.go.kr) 현행 원문 + 실무 기술교재(푸른기술·서울형·국토부) 기반
// 기계설비유지관리자 실무 기준 · 법령 준수 진단 · 현장 기준치 · 계산기 · TIP 엔진
//
// [2차 현행 법령 검토 기준일: 2026-12-26]
//  - 「기계설비법」 (법률 제21813호, 2026.6.16. 일부개정, 2026.12.17. 시행)
//  - 「기계설비법 시행령」 (대통령령 제36259호, 2026.4.14. 일부개정, 2026.6.1. 시행 · 2026.12.17. 정비)
//  - 「기계설비법 시행규칙」 (국토교통부령 제1579호, 2026.4.16. 일부개정, 2026.6.1. 시행 · 2026.12.17. 정비)
//  - 「기계설비 유지관리기준」 (국토교통부고시 제2023-695호, 2023.11.29. 시행 · 부칙 제2조·제3조 포함)
//  - 참고 실무교재(2020 국토부 가이드북 · 2024 서울형 매뉴얼 · 푸른기술 교육교재) 중 구법 사항은 2026 현행 법령으로 보정 반영함.

import { CAT_LABEL } from './constants.js';
import { diffDays, escapeHtml } from './utils.js';

export const STANDARD_ENFORCEMENT_DATE = '2021-08-09';

export const LAW_VERIFIED_META = {
  verifiedDate: '2026-12-26',
  act: '기계설비법 (제21813호 · 2026.12.17. 시행)',
  decree: '기계설비법 시행령 (제36259호 · 2026.6.1. 시행)',
  rule: '기계설비법 시행규칙 (제1579호 · 2026.6.1. 시행)',
  standard: '기계설비 유지관리기준 (고시 제2023-695호 · 2023.11.29. 시행)',
  links: {
    act: 'https://www.law.go.kr/LSW/lsInfoP.do?lsId=013114',
    decree: 'https://www.law.go.kr/LSW/lsInfoP.do?lsId=013739',
    rule: 'https://www.law.go.kr/LSW/lsInfoP.do?lsId=013740',
    standard: 'https://www.law.go.kr/LSW/admRulInfoP.do?admRulSeq=2100000232392'
  },
  practitionerLinks: [
    { name: '기계설비산업 정보체계 (MIS)', url: 'https://www.mis.go.kr', desc: '성능점검 완료 30일 이내 전산 제출 · 지자체 요청 유지관리기록 제출' },
    { name: '세움터 (건축행정시스템)', url: 'https://www.eais.go.kr', desc: '건축물대장(연면적 · 사용승인일) 무료 열람·발급' },
    { name: '국가건설기준센터 (KCS/KDS)', url: 'https://www.kcsc.re.kr', desc: '건축기계설비 표준시방서(보온·배관·소음) · 설계기준 공식 원문' },
    { name: '나라표준인증 (e-KS)', url: 'https://e-ks.kr', desc: 'KS 규격(보일러 수질·진동·전동기 소음·폐열회수효율 등) 조회' },
    { name: '국가법령정보센터', url: 'https://www.law.go.kr', desc: '기계설비법 · 시행령 · 시행규칙 · 유지관리기준 최신 원문' }
  ]
};

/**
 * 「기계설비법 시행령」 제14조제1항 및 「기계설비법 시행규칙」 [별표 1] 정확 판정
 * - 용도별 건축물(공동주택·창고시설 제외): 6만↑ 특급+보조 / 3만~6만 고급+보조 / 1.5만~3만 중급 / 1만~1.5만 초급
 * - 공동주택: 3,000세대↑ 특급+보조 / 2,000~3,000 고급+보조 / 1,000~2,000 중급 / 500~1,000 초급 / 300~500(중앙·지역난방) 초급
 */
export function evaluateStatutoryAppointment(bInfo = {}) {
  const area = parseFloat(String(bInfo.totalFloorArea || '').replace(/,/g, ''));
  const hhMatch = /(\d+)/.exec(String(bInfo.households || '').replace(/,/g, ''));
  const hh = hhMatch ? parseInt(hhMatch[1], 10) : 0;
  const useText = `${bInfo.mainUse || ''} ${bInfo.subUse || ''}`;
  const isApt = /공동주택|아파트|주상복합/i.test(useText);
  const isWarehouse = /창고시설|물류창고|창고/i.test(bInfo.mainUse || '') && !/업무|판매|공장|근린/i.test(bInfo.mainUse || '');

  let isTarget = false;
  let perfStatus = '연면적·세대수 입력 시 자동 판정';
  let perfTone = 'badge-gray';
  let grade = '';
  let assistantRequired = false;
  let managerGradeGuide = '연면적 또는 세대수를 입력하면 「기계설비법 시행규칙」 [별표 1] 기준 선임 등급과 인원이 자동 계산됩니다.';
  let basis = '기계설비법 시행령 제14조제1항 · 시행규칙 [별표 1]';

  if (isWarehouse) {
    return {
      isTarget: false,
      perfStatus: '창고시설 제외 대상 확인 필요',
      perfTone: 'badge-ok',
      grade: '제외(확인필요)',
      assistantRequired: false,
      managerGradeGuide: '「건축법」 제2조제2항제18호의 창고시설은 연면적 1만㎡ 이상이어도 영 제14조제1항제1호 적용 제외 대상입니다. (복합용도인 경우 창고 외 용도 면적 별도 확인)',
      basis: '기계설비법 시행령 제14조제1항제1호',
      area: Number.isNaN(area) ? 0 : area,
      households: hh,
      isApt: false
    };
  }

  if (isApt && hh > 0) {
    if (hh >= 3000) {
      isTarget = true; grade = '특급'; assistantRequired = true;
      perfStatus = '유지관리·성능점검 대상 (특급+보조)'; perfTone = 'badge-primary';
      managerGradeGuide = '특급 책임기계설비유지관리자 1명 + 보조기계설비유지관리자 1명 선임 대상 (공동주택 3,000세대 이상 · 시행규칙 [별표 1])';
    } else if (hh >= 2000) {
      isTarget = true; grade = '고급'; assistantRequired = true;
      perfStatus = '유지관리·성능점검 대상 (고급+보조)'; perfTone = 'badge-primary';
      managerGradeGuide = '고급 책임기계설비유지관리자 1명 + 보조기계설비유지관리자 1명 선임 대상 (공동주택 2,000~3,000세대 미만 · 시행규칙 [별표 1])';
    } else if (hh >= 1000) {
      isTarget = true; grade = '중급';
      perfStatus = '유지관리·성능점검 대상 (중급)'; perfTone = 'badge-primary';
      managerGradeGuide = '중급 책임기계설비유지관리자 1명 선임 대상 (공동주택 1,000~2,000세대 미만 · 시행규칙 [별표 1])';
    } else if (hh >= 500) {
      isTarget = true; grade = '초급';
      perfStatus = '유지관리·성능점검 대상 (초급)'; perfTone = 'badge-primary';
      managerGradeGuide = '초급 책임기계설비유지관리자 1명 선임 대상 (공동주택 500~1,000세대 미만 · 시행규칙 [별표 1])';
    } else if (hh >= 300) {
      isTarget = true; grade = '초급(조건부)';
      perfStatus = '중앙·지역난방 시 대상 (초급)'; perfTone = 'badge-warn';
      managerGradeGuide = '300~500세대 미만 공동주택은 중앙집중식·지역난방방식인 경우 초급 책임기계설비유지관리자 1명 선임 및 성능점검 대상입니다. (개별난방은 제외)';
    } else {
      perfStatus = '법정 의무 규모 미만 (자체 관리)'; perfTone = 'badge-ok';
      managerGradeGuide = '300세대 미만 공동주택으로 법정 의무 선임 대상 미만입니다. 자체 예방정비 관리용으로 활용하세요.';
    }
    return { isTarget, perfStatus, perfTone, grade, assistantRequired, managerGradeGuide, basis, area: Number.isNaN(area) ? 0 : area, households: hh, isApt: true };
  }

  if (!Number.isNaN(area) && area > 0) {
    if (area >= 60000) {
      isTarget = true; grade = '특급'; assistantRequired = true;
      perfStatus = '유지관리·성능점검 대상 (특급+보조)'; perfTone = 'badge-primary';
      managerGradeGuide = '특급 책임기계설비유지관리자 1명 + 보조기계설비유지관리자 1명 선임 대상 (연면적 6만㎡ 이상 · 시행규칙 [별표 1])';
    } else if (area >= 30000) {
      isTarget = true; grade = '고급'; assistantRequired = true;
      perfStatus = '유지관리·성능점검 대상 (고급+보조)'; perfTone = 'badge-primary';
      managerGradeGuide = '고급 책임기계설비유지관리자 1명 + 보조기계설비유지관리자 1명 선임 대상 (연면적 3만~6만㎡ 미만 · 시행규칙 [별표 1])';
    } else if (area >= 15000) {
      isTarget = true; grade = '중급';
      perfStatus = '유지관리·성능점검 대상 (중급)'; perfTone = 'badge-primary';
      managerGradeGuide = '중급 책임기계설비유지관리자 1명 선임 대상 (연면적 1.5만~3만㎡ 미만 · 시행규칙 [별표 1])';
    } else if (area >= 10000) {
      isTarget = true; grade = '초급';
      perfStatus = '유지관리·성능점검 대상 (초급)'; perfTone = 'badge-primary';
      managerGradeGuide = '초급 책임기계설비유지관리자 1명 선임 대상 (연면적 1만~1.5만㎡ 미만 · 시행규칙 [별표 1])';
    } else {
      perfStatus = '법정 의무 규모 미만 (자체 관리)'; perfTone = 'badge-ok';
      managerGradeGuide = '연면적 1만㎡ 미만 건축물입니다. 단, 영 제14조제1항제3호(시특법 시설물·학교·지하역사·지하도상가·공공청사 등 국토부 고시 건축물) 해당 여부는 별도 확인하세요.';
    }
  }

  return {
    isTarget, perfStatus, perfTone, grade, assistantRequired,
    managerGradeGuide, basis, area: Number.isNaN(area) ? 0 : area, households: hh, isApt
  };
}

/**
 * 「기계설비 유지관리기준」 제11조제1항 및 부칙 제3조:
 * - 신축(2021.08.09 이후 완공): 사용승인일 기준 매년 동일 월·일 (최초는 완공일+1년)
 * - 기존 건축물(2021.08.09 이전 완공) + 규모 정보 제공 시: 부칙 제3조 규모별 법정 기준일 자동 적용
 *   · 3만㎡↑ 또는 2,000세대↑ → 매년 8월 9일 (전일 8월 8일까지 완료)
 *   · 1만~3만㎡ 미만 또는 300~2,000세대 미만 (또는 고시 건축물) → 매년 4월 18일 (전일 4월 17일까지 완료)
 */
export function computePerformanceBaseline(approvalDateStr, siteScope = null) {
  const m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(String(approvalDateStr || '').trim());
  if (!m) return null;
  const apprYear = parseInt(m[1], 10);
  const apprMm = parseInt(m[2], 10);
  const apprDd = parseInt(m[3], 10);
  if (apprMm < 1 || apprMm > 12 || apprDd < 1 || apprDd > 31) return null;

  const apprIso = `${apprYear}-${String(apprMm).padStart(2, '0')}-${String(apprDd).padStart(2, '0')}`;
  const isExistingBuilding = apprIso < STANDARD_ENFORCEMENT_DATE;

  let baseMm = apprMm;
  let baseDd = apprDd;
  let firstYear = apprYear + 1;
  let ruleBasis = '고시 제11조제1항 (신축 · 완공일 기준)';
  let ruleNote = '완공일(사용승인일)로부터 매년 동일 월·일까지 성능점검 완료 및 30일 이내 MIS 전자 제출';

  if (isExistingBuilding && siteScope && typeof siteScope === 'object') {
    const area = parseFloat(String(siteScope.area ?? siteScope.totalFloorArea ?? '').replace(/,/g, '')) || 0;
    const hhMatch = /(\d+)/.exec(String(siteScope.households || '').replace(/,/g, ''));
    const hh = Number.isFinite(Number(siteScope.households)) ? Number(siteScope.households) : (hhMatch ? parseInt(hhMatch[1], 10) : 0);
    const isApt = Boolean(siteScope.isApt) || /공동주택|아파트|주상복합/i.test(String(siteScope.mainUse || ''));

    if ((!isApt && area >= 30000) || (isApt && hh >= 2000)) {
      baseMm = 8; baseDd = 9; firstYear = 2021;
      ruleBasis = '고시 부칙 제3조 (기존건축물 · 3만㎡↑/2천세대↑)';
      ruleNote = '기존 대형 건축물 법정 기준일(매년 8월 9일, 전일 8월 8일까지 완료 · 완료 후 30일 이내 MIS 제출)';
    } else if ((!isApt && area >= 15000) || (isApt && hh >= 1000)) {
      baseMm = 4; baseDd = 18; firstYear = 2022;
      ruleBasis = '고시 부칙 제3조 (기존건축물 · 1.5~3만㎡/1천~2천세대)';
      ruleNote = '기존 중형 건축물 법정 기준일(매년 4월 18일, 전일 4월 17일까지 완료 · 완료 후 30일 이내 MIS 제출)';
    } else if ((!isApt && area >= 10000) || (isApt && hh >= 300)) {
      baseMm = 4; baseDd = 18; firstYear = 2023;
      ruleBasis = '고시 부칙 제3조 (기존건축물 · 1~1.5만㎡/300~1천세대)';
      ruleNote = '기존 소형 의무 건축물 법정 기준일(매년 4월 18일, 전일 4월 17일까지 완료 · 완료 후 30일 이내 MIS 제출)';
    } else {
      ruleBasis = '기존건축물 (규모 미확인 · 완공일 임시 산정)';
      ruleNote = '2021.08.09 이전 기존건축물은 연면적/세대수 입력 시 부칙 제3조 기준일(8월 9일 또는 4월 18일)이 자동 적용됩니다.';
    }
  } else if (isExistingBuilding) {
    ruleBasis = '기존건축물 (완공일 기준 · 규모별 부칙 제3조 확인)';
    ruleNote = '2021.08.09 이전 기존건축물은 규모에 따라 매년 8월 9일(3만㎡↑/2천세대↑) 또는 4월 18일(1~3만㎡/300~2천세대)이 법정 기준일입니다.';
  }

  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let targetYear = Math.max(now.getFullYear(), firstYear);
  let target = new Date(targetYear, baseMm - 1, baseDd);
  if (target < todayMid) {
    targetYear += 1;
    target = new Date(targetYear, baseMm - 1, baseDd);
  }
  const iso = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
  const daysLeft = Math.round((target - todayMid) / 86400000);
  const misDue = new Date(target.getTime() + 30 * 86400000);
  const misSubmitDeadline = `${misDue.getFullYear()}-${String(misDue.getMonth() + 1).padStart(2, '0')}-${String(misDue.getDate()).padStart(2, '0')}`;

  return {
    approvalDate: apprIso,
    isExistingBuilding,
    nextBaselineDate: iso,
    misSubmitDeadline,
    monthDayLabel: `매년 ${baseMm}월 ${baseDd}일`,
    daysLeft,
    ruleBasis,
    ruleNote
  };
}

/**
 * 설비별 표준 내구연한(내용연수, 년) — 서울형 표준 매뉴얼 Ch.7 (조달청 고시 · 공동주택관리법 · 한국부동산원 종합)
 */
export const EQUIPMENT_LIFESPAN_YEARS = {
  CHL: 12,
  CHL_ABS: 12,
  CHL_CH: 12,
  CHL_AIR: 11,
  CT: 12,
  TES: 15,
  BOI: 12,
  HX: 12,
  EXP: 12,
  HPM: 10,
  PMP: 10,
  REN_GEO: 15,
  REN_SOL: 15,
  REN_FC: 15,
  PAC: 10,
  CRAC: 10,
  AHU: 10,
  FCU: 10,
  FAN: 10,
  FLT: 10,
  SAN: 15,
  HWT: 12,
  TNK: 15,
  DRN: 12,
  SEW: 20,
  WRS: 15,
  VLV: 15,
  DCT: 15,
  INS: 15,
  BAS: 20,
  BAS_CC: 20,
  NVQ: 15,
  ETC: 12
};

/**
 * 장비 제조년월(mfgDate) 또는 소속 건물 사용승인일(approvalDate) 기준 경과연수 및 노후도 자동 진단
 */
export function evaluateEquipmentAging(eq = {}, fallbackApprovalDate = '', refNow = new Date()) {
  const lifespan = EQUIPMENT_LIFESPAN_YEARS[eq.cat] || 12;
  const parseYearMonth = str => {
    const m = /^(\d{4})(?:[-./](\d{1,2}))?/.exec(String(str || '').trim());
    if (!m) return null;
    const y = parseInt(m[1], 10);
    const mo = m[2] ? Math.max(1, Math.min(12, parseInt(m[2], 10))) : 6;
    if (y < 1950 || y > 2100) return null;
    return { y, mo };
  };

  let src = parseYearMonth(eq.mfgDate);
  let basisSource = '제조년월';
  if (!src && fallbackApprovalDate) {
    src = parseYearMonth(fallbackApprovalDate);
    basisSource = '건물 사용승인일(추정)';
  }
  if (!src) {
    return {
      known: false,
      lifespanYears: lifespan,
      elapsedYears: null,
      ratioPct: null,
      status: 'unknown',
      label: `내용연수 ${lifespan}년 (제조년월 미입력)`,
      badgeClass: 'badge-gray',
      basisSource: ''
    };
  }

  const nowY = refNow.getFullYear();
  const nowM = refNow.getMonth() + 1;
  const elapsedMonths = Math.max(0, (nowY - src.y) * 12 + (nowM - src.mo));
  const elapsedYears = Math.round((elapsedMonths / 12) * 10) / 10;
  const ratioPct = Math.round((elapsedYears / lifespan) * 100);

  let status = 'good';
  let label = `경과 ${elapsedYears}년 / 내구 ${lifespan}년 (양호)`;
  let badgeClass = 'badge-ok';
  if (elapsedYears >= lifespan) {
    status = 'overdue';
    label = `내구연한 도래 (${elapsedYears}년 / ${lifespan}년)`;
    badgeClass = 'badge-danger';
  } else if (ratioPct >= 75) {
    status = 'review';
    label = `교체 검토기 (${elapsedYears}년 / ${lifespan}년)`;
    badgeClass = 'badge-warn';
  }

  return {
    known: true,
    lifespanYears: lifespan,
    elapsedYears,
    ratioPct,
    status,
    label,
    badgeClass,
    basisSource
  };
}

/**
 * 「기계설비 유지관리기준」 [별표 2] 기계설비 성능점검 수량산출 기준 (제7조제2항 관련)
 * + 국토부 민원사례집 · 서울형 표준 매뉴얼 세부 실무 산출 기준 반영
 */
export const PERF_SAMPLE_RULES = [
  { key: 'CHL',    group: '열원·냉난방', name: '냉동기 (터보·흡수식·공랭식)', codes: ['CHL', 'CHL_ABS', 'CHL_AIR'], mode: 'ratio', ratio: 0.5, label: '전체 수량의 50% 이상 (소수점 올림)', note: '헤더 포함 · 냉방/난방 격년제 · 제조/생산공정 발열처리용 제외' },
  { key: 'CHL_CH', group: '열원·냉난방', name: '흡수식 냉온수기 (냉·난방 겸용)', codes: ['CHL_CH'], mode: 'ratio', ratio: 0.5, label: '전체 수량의 50% 이상 (매년 점검)', note: '냉·난방 겸용 설비는 격년제 제외, 매년 50% 이상 점검 (1대면 매년)' },
  { key: 'CT',     group: '열원·냉난방', name: '냉각탑', codes: ['CT'], mode: 'ratio', ratio: 0.5, label: '연계 냉동기 대상의 50% 이상', note: '점검대상 냉동기와 연계된 냉각탑에 한함 · 레지오넬라 연 1회 수질검사 병행' },
  { key: 'TES',    group: '열원·냉난방', name: '축열조', codes: ['TES'], mode: 'all', ratio: 1.0, label: '전체 수량 (100%)', note: '축열량·방열량 효율 점검 · 냉·난방 겸용 축열조는 매년 점검' },
  { key: 'BOI',    group: '열원·냉난방', name: '보일러', codes: ['BOI'], mode: 'ratio', ratio: 0.5, label: '전체 수량의 50% 이상', note: '헤더 포함 · 난방용량 42kW(36,120kcal/h) 이하 제외 · 캐스케이드 1세트=1대 · 급탕용 전기보일러는 급수·급탕 1식 포함', exemptKw: 42 },
  { key: 'HX',     group: '열원·냉난방', name: '열교환기 (난방·빙축열)', codes: ['HX'], mode: 'ratio', ratio: 0.5, label: '전체 수량의 50% 이상', note: '난방·빙축열용 대상 · 급탕용 열교환기/순간급탕가열기는 급수·급탕 1식에 포함' },
  { key: 'EXP',    group: '열원·냉난방', name: '팽창탱크', codes: ['EXP'], mode: 'all', ratio: 1.0, label: '전체 수량 (100%, 매년)', note: '냉·난방·급탕·지열용 포함 · 급수부스터용 압력탱크는 제외(급수·급탕 1식 포함)' },
  { key: 'PMP',    group: '열원/급수',   name: '펌프 (냉·난방·급수)', codes: ['HPM', 'PMP'], mode: 'ratio', ratio: 0.2, label: '전체 수량의 20% 이상', note: '예비펌프·0.75kW 이하 제외 · 배수펌프는 오배수 1식, 보일러 급수펌프는 보일러 부속 포함', exemptKw: 0.75 },
  { key: 'REN',    group: '열원·냉난방', name: '신재생에너지', codes: ['REN_GEO', 'REN_SOL', 'REN_FC'], mode: 'all', ratio: 1.0, label: '전체 수량 (100%)', note: '지열·태양열·연료전지 등 전체 점검' },
  { key: 'PAC',    group: '열원·냉난방', name: '패키지 에어컨 (EHP·GHP)', codes: ['PAC'], mode: 'ratio', ratio: 0.2, label: '실외기 기준 20% 이상', note: '실외기 기준 냉·난방 중 큰 용량 7.3kW(6,278kcal/h) 이하 제외 · 공동주택 전용부분 제외 · 내부 필터 포함', exemptKw: 7.3 },
  { key: 'CRAC',   group: '열원·냉난방', name: '항온항습기', codes: ['CRAC'], mode: 'ratio', ratio: 0.2, label: '실외기 기준 20% 이상', note: '내부 필터 포함 · 전산실/통신실 전용기 포함' },
  { key: 'AHU',    group: '공기조화',   name: '공기조화기 (AHU)', codes: ['AHU'], mode: 'ratio', ratio: 0.2, label: '전체 수량의 20% 이상', note: '송풍기·내부 필터(차압) 포함' },
  { key: 'FCU',    group: '공기조화',   name: '팬코일유닛 (FCU)', codes: ['FCU'], mode: 'ratio', ratio: 0.2, label: '유니트 기준 20% 이상', note: '내부 필터 포함 · 공동주택 전용부분 제외, 호텔·상업시설 각 실 포함' },
  { key: 'FAN',    group: '환기설비',   name: '환기설비 (송풍기 등)', codes: ['FAN'], mode: 'ratio', ratio: 0.2, label: '전체 수량의 20% 이상', note: '0.75kW 이하 · 벽부형 송풍기 · 에어커튼 제외', exemptKw: 0.75 },
  { key: 'FLT',    group: '환기설비',   name: '필터설비 (독립 유닛)', codes: ['FLT'], mode: 'all', ratio: 1.0, label: '전체 수량 (100%)', note: '탈취·헤파·특수목적 독립 필터유닛 (방사선배기·공장 스크러버는 별도 협의)' },
  { key: 'SAN',    group: '위생·급수',  name: '위생기구설비', codes: ['SAN'], mode: 'lot', ratio: 1, label: '동별 1식', note: '원칙적으로 건축물 1개동당 1식 산정' },
  { key: 'HWT',    group: '급수·급탕',  name: '급탕탱크·고저수조·급탕열교환', codes: ['HWT', 'TNK'], mode: 'lot', ratio: 1, label: '동별 1식', note: '급탕용 열교환기·부스터 압력탱크 포함 · 수도법 청소·수질검사 확인' },
  { key: 'DRN',    group: '오·배수',    name: '오·배수 통기·우수배수', codes: ['DRN'], mode: 'lot', ratio: 1, label: '동별 1식', note: '배수펌프 포함 (0.75kW 이하 제외)', exemptKw: 0.75 },
  { key: 'SEW',    group: '오수정화',   name: '오수정화·물재이용', codes: ['SEW', 'WRS'], mode: 'lot', ratio: 1, label: '동별 1식', note: '정화조(하수도법)·중수도(물재이용법)·빗물이용' },
  { key: 'VLV',    group: '배관·덕트',  name: '배관·덕트·보온설비', codes: ['VLV', 'DCT', 'INS'], mode: 'lot', ratio: 1, label: '동별 1식', note: 'VAV/CAV · 동파방지 발열선(열선) 포함 · 배관 천공 시 비용 별도' },
  { key: 'BAS',    group: '제어·방진',  name: '자동제어·방음·방진·내진', codes: ['BAS', 'BAS_CC', 'NVQ'], mode: 'lot', ratio: 1, label: '동별 1식', note: '중앙감시반·BEMS·원격검침·기계실·공조실 포함' }
];

function extractKwValue(str) {
  const m = /(\d+(?:\.\d+)?)\s*kw/i.exec(String(str || ''));
  return m ? parseFloat(m[1]) : null;
}

/**
 * 등록된 장비 목록을 기반으로 [별표 2] 성능점검 최소 점검수량을 자동 계산합니다.
 * - 소수점 올림(Math.ceil) 원칙
 * - 단독 설비(1대)는 비율 무관 매년 점검
 * - 1식(lot) 설비는 등록된 동 수 기준 동별 1식 산정
 * - 소용량(보일러 ≤42kW, 패키지 ≤7.3kW, 펌프/팬 ≤0.75kW), 예비펌프, 벽부형/에어커튼, 부스터 압력탱크, 급탕용 열교환기, 장기 미사용 설비 제외 후보 자동 감지
 */
export function computePerformanceSamplePlan(equipments = []) {
  const rows = [];
  let totalRegisteredQty = 0;
  let totalMinInspectCount = 0;
  let possibleExemptCount = 0;

  PERF_SAMPLE_RULES.forEach(rule => {
    const matched = equipments.filter(e => rule.codes.includes(e.cat));
    if (!matched.length) return;
    let totalQty = 0;
    let exemptSuspect = 0;
    const bldSet = new Set();

    matched.forEach(e => {
      const q = Math.max(1, Number(e.qty) || 1);
      totalQty += q;
      if (e.building) bldSet.add(String(e.building).trim());

      const hay = `${e.capacity || ''} ${e.power || ''} ${e.name || ''} ${e.ref || ''}`;
      let isExempt = false;
      if (e.perfTarget === '비대상' && /미사용|고장|폐기|철거|전용부분/i.test(hay)) {
        isExempt = true;
      }
      if (!isExempt && rule.exemptKw) {
        const kw = extractKwValue(hay);
        if (kw !== null && kw <= rule.exemptKw) isExempt = true;
      }
      if (!isExempt && rule.key === 'PMP' && /예비|standby|backup/i.test(hay)) isExempt = true;
      if (!isExempt && rule.key === 'FAN' && /벽부형|벽걸이|에어커튼|에어커텐|air\s*curtain/i.test(hay)) isExempt = true;
      if (!isExempt && rule.key === 'EXP' && /부스터|압력탱크|급수\s*압력/i.test(hay)) isExempt = true;
      if (!isExempt && rule.key === 'HX' && /급탕용|급탕\s*열교환|순간급탕/i.test(hay)) isExempt = true;

      if (isExempt) exemptSuspect += q;
    });

    const effectiveQty = Math.max(0, totalQty - exemptSuspect);
    const lotCount = Math.max(1, bldSet.size || 1);
    let minInspect = 0;
    let minInspectText = '';

    if (rule.mode === 'lot') {
      minInspect = lotCount;
      minInspectText = lotCount > 1 ? `${lotCount}식 (${lotCount}동)` : '1식';
    } else if (effectiveQty === 0) {
      minInspect = 0;
      minInspectText = '0대 (제외기준 확인)';
    } else if (effectiveQty === 1) {
      minInspect = 1;
      minInspectText = '1대 (단독설비 매년)';
    } else {
      minInspect = Math.max(1, Math.ceil(effectiveQty * rule.ratio));
      minInspectText = rule.key === 'CHL_CH' ? `${minInspect}대 이상 (매년)` : `${minInspect}대 이상`;
    }

    totalRegisteredQty += totalQty;
    totalMinInspectCount += minInspect;
    possibleExemptCount += exemptSuspect;

    rows.push({
      ...rule,
      totalQty,
      exemptSuspect,
      effectiveQty,
      minInspect,
      minInspectText
    });
  });

  return { rows, totalRegisteredQty, totalMinInspectCount, possibleExemptCount };
}

/**
 * 설비 분류(별표 1, 33종)별 실무자 맞춤 법령·현장기준·조치·타법연계 통합 TIP
 * (푸른기술 유지관리자 기술교육 교재 · 성능점검 작성방법 · 서울형 표준 매뉴얼 · 현행 법령 통합)
 */
export const CATEGORY_STATUTORY_TIPS = {
  CHL: {
    title: '냉동기(압축식·터보·스크류) 실무 TIP',
    text: '성능점검 수량은 전체의 50% 이상(헤더 포함, 냉방/난방 격년제)입니다. 해당 연도에 「고압가스안전관리법」 제16조 검사를 받았다면 검사서 첨부로 해당 항목 성능점검이 인정됩니다(고시 제11조제5항).',
    fieldCriteria: '냉매-냉수·냉각수 접근온도차 1~2℃(3℃ 초과 시 세관 검토) · 오일온도 35~65℃(정지 히터 45~55℃) · 오일차압 1~2kgf/cm² · COP 이전 대비 90% 이상',
    actionTip: '환절기에는 냉각수 온도를 낮추고 냉수 공급온도를 약간 상향하면 압축일이 줄어 전력이 절감됩니다. 동절기 정지 시 오일히터 전원은 차단했다가 하절기 가동 1~2일 전 투입하세요. 안전밸브·파열판 2차측은 옥외 유도배관 필수(R-123 바닥 질식 위험).',
    otherLaw: '고압가스안전관리법 제16조 (응축기 매년·증발기 격년 안전검사 시 중복항목 인정)',
    basis: '고시 제11조제5항 · [별표 2] · 푸른기술 교육교재 p.29~40'
  },
  CHL_ABS: {
    title: '흡수식 냉동기 실무 TIP',
    text: '성능점검 수량은 50% 이상(1대 단독이면 매년)이며, 연계 냉각탑도 50% 이상 함께 산출합니다. 기내 진공도 유지가 냉방능력의 핵심입니다.',
    fieldCriteria: '냉방 기내진공 6~7mmHg(냉수 7℃ 기준, 9mmHg 초과 시 능력 급감) · 추기탱크 ≤4mmHg · 용액/냉매펌프 ≤100℃ · 희석운전 약 10~20분',
    actionTip: '추기탱크 진공은 매일 가동 전 실시하고, 본체 진공은 "주1회 30분" 식이 아니라 본체 냉매온도 대비 포화증기압표 차이로 불응축가스 존재를 판단하세요. 작업 후 벨라스트 밸브를 완전 개방해 20~30분 오일 건조 필수!',
    otherLaw: '고압가스안전관리법 제16조 (해당 시 검사서 첨부)',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.41~58'
  },
  CHL_CH: {
    title: '흡수식 냉온수기 (냉·난방 겸용) 실무 TIP',
    text: '냉·난방 겸용 흡수식 냉온수기는 격년제 예외로 매년 50% 이상 성능점검 대상입니다! 에너지이용합리화법·고압가스법 검사서를 보유하면 해당 항목이 인정됩니다.',
    fieldCriteria: '냉방 기내진공 6~7mmHg · 배기가스 220℃↓(기준 100~300℃) · 가스 O₂≤3.7~4% · CO/CO₂≤0.002 · NOx 40ppm↓(15년↑) / 60ppm↓(~14년) · 공기비 1.1~1.3',
    actionTip: '난방 운전 중이거나 본체 온도가 높을 때 마노미터 밸브를 절대 열지 마세요(파손 위험 → 40℃ 이하 냉각 후 확인). LiBr 용액 결정 예방을 위해 희석운전 완료 전 임의 정지 및 냉각수 과냉(저온)에 주의하세요.',
    otherLaw: '에너지이용합리화법 제39조 · 고압가스안전관리법 제16조 · 대기환경보전법 별표 8',
    basis: '고시 제11조제5항 · 서울형 매뉴얼 p.39 · 푸른기술 p.54'
  },
  CHL_AIR: {
    title: '공랭식 냉동기(히트펌프 칠러) 실무 TIP',
    text: '전체 수량의 50% 이상(1대면 매년) 성능점검 대상이며 냉방·난방 격년제 및 2년 순환 점검으로 누락을 방지합니다.',
    fieldCriteria: '응축·증발 접근온도차 ≤3℃ · 냉수 입출구 ΔT 설계값 준수(통상 5℃) · 동절기 제상·부동액 농도 확인 · COP 이전 대비 90% 이상',
    actionTip: '옥외 설치 특성상 코일 핀 오염(꽃가루·먼지)과 토출열기 재유입이 효율 저하의 주원인입니다. 동절기 미사용 시 코일 퇴수·압축공기 블로우 또는 브라인 농도 확인으로 동파를 예방하세요.',
    otherLaw: '고압가스안전관리법 제16조 (규정 용량 이상 시)',
    basis: '고시 [별표 2] 주석 2'
  },
  CT: {
    title: '냉각탑 실무 TIP',
    text: '성능점검 수량은 "점검대상 냉동기와 연계된 냉각탑"의 50% 이상입니다. 하절기(4~9월) 레지오넬라 수질관리와 충진물·스트레이너 청소가 핵심입니다.',
    fieldCriteria: '냉각수 유량·송풍기 RPM 설계값 90% 이상 · 부하전류 정격 이내 · 레지오넬라 <1×10³ CFU/L 적정 (1×10³~10⁴ 재검사·청소 / ≥1×10⁴ 즉시 청소소독 후 재검사)',
    actionTip: '셀별 수위 불균형 시 냉각수 밸런싱을 조정하세요. 비접촉 타코미터로 알루미늄 팬 RPM 측정 시 날개 수만큼 배수로 읽힐 수 있으니 주의(보통 500~600rpm 이하). 방진기 고정볼트는 살짝 풀어 유동을 확보하세요.',
    otherLaw: '공중위생관리법 레지오넬라균 수질검사 (연 1회 의무 대상 확인 · KS I 3003 냉각수 수질)',
    basis: '고시 [별표 2] · 질병관리청 레지오넬라 관리지침 · 푸른기술 작성방법 p.50~61'
  },
  TES: {
    title: '축열조 (빙축열·수축열) 실무 TIP',
    text: '축열조는 전체 수량(100%)이 성능점검 대상이며, 냉·난방 겸용 축열조는 매년 점검합니다. 축열량·방열량 효율과 브라인 농도가 핵심입니다.',
    fieldCriteria: '브라인 유량·입출구 온도 설계값 ±10% 이내 · 브라인(부동액) 농도 20~25% 이상(제조사 기준 우선) · 심야전력 축열시간(22:00~08:00) 준수',
    actionTip: '브라인 계통 팽창탱크의 급수 보충수밸브는 평상시 반드시 잠가 두세요! 열어두면 브라인 누수 시 상수가 계속 희석되어 농도 저하로 겨울철 열교환기 동파 사고로 이어집니다.',
    otherLaw: '전기요금 심야전력(축열식) 약관 점검 연계',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.104'
  },
  BOI: {
    title: '보일러 (증기·온수·진공·캐스케이드) 실무 TIP',
    text: '난방용량 42kW(36,120kcal/h) 이하 제외, 대상 수량의 50% 이상(헤더 포함 · 캐스케이드 1세트=1대). 해당 연도 「에너지이용합리화법」 제39조 계속사용검사증 보유 시 노후·버너·수위·화염·안전밸브 항목이 대체 인정됩니다!',
    fieldCriteria: '급수량 정격 1.25배↑ · 연수기 경도 ≤1mgCaCO₃/L(KS B 6209) · 이코노마이저 응축수 pH 3~5 중화 · 탈기 60~70℃ · 공기비 1.1~1.3 · 가스 O₂≤3.7~4% · CO/CO₂≤0.002 · NOx 40/60ppm↓',
    actionTip: '① 이코노마이저 드레인밸브는 응축수만 나올 정도로 최소 개방(100% 개방 시 배기가스 누출). ② 화염색은 파란색 정상(붉은색 불완전연소·흰색 과잉공기). ③ 진공보일러는 공급온도+10℃ 포화압력 세팅. ④ 정지 시 가스밸브 차단 후 익일 압력강하로 누설 점검. ⑤ 화염검출기 탈거 실화시험·수동 블로우 시 저수위 경보시험 병행!',
    otherLaw: '에너지이용합리화법 제39조 (계속사용검사 시 중복항목 대체 인정) · 대기환경보전법 별표 8',
    basis: '고시 제11조제5항 · [별표 2] · 푸른기술 교육교재 p.1~23'
  },
  HX: {
    title: '열교환기 (판형·쉘앤튜브·증기) 실무 TIP',
    text: '난방·빙축열용 열교환기의 50% 이상(1대면 매년)이 대상이며, 급탕용 열교환기·순간급탕가열기는 급수·급탕 1식에 포함됩니다.',
    fieldCriteria: '열교환 효율 이전 대비 90% 이상 · 압력손실 증가 설계압력손실 15% 이내 · 연 1회 세척확인서 보유 시 효율측정 대체 · 증기 응축수 배출온도는 2차측 공급온도 유사(급탕 45~55℃, 난방 65~70℃)',
    actionTip: '증기 열교환기 응축수 온도는 스팀트랩 본체가 아닌 후단 배관 하부에서 측정하세요! 90~100℃에 육박하면 제어밸브 불량이나 트랩 생증기 누설입니다. 차압 측정 시 인버터 순환펌프는 수동 60Hz(100% 유량)에서 확인하세요.',
    otherLaw: '에너지이용합리화법 압력용기 검사(해당 규격 시)',
    basis: '고시 [별표 2] · 푸른기술 작성방법 p.85~90'
  },
  EXP: {
    title: '팽창탱크 (밀폐형·팽창기체분리기) 실무 TIP',
    text: '냉·난방·급탕·지열용 팽창탱크 전체(100%, 매년)가 대상입니다. 단, 급수부스터펌프용 압력탱크는 팽창탱크가 아니므로 급수·급탕 1식에 포함합니다.',
    fieldCriteria: '적정 봉입가스 압력: 공조용 배관운전압력의 90%(자연압+0.05~0.1MPa 기준) · 급탕용 급수공급압력과 동일 · (참고) 급수압력탱크는 운전설정압력의 70%',
    actionTip: '블래더 6단계 점검: ①배관 차단밸브 잠금 → ②드레인밸브 개방해 물 전량 배출 → ③봉입압력 측정 → ④0이면 드레인 닫고 재통수 → ⑤공기주입구 눌러 물이 나오면 블래더 파손(블래더만 교체 가능)! 명판 공장 충진압력은 현장 압력과 다르므로 맹신 금지.',
    otherLaw: '해당 없음 (안전밸브 설정압력: 사용압력 1.2배 또는 최대사용압력 이내)',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.97~104'
  },
  HPM: {
    title: '냉·난방 순환펌프 실무 TIP',
    text: '대상 펌프의 20% 이상(1대면 매년)이 성능점검 대상이며, 예비펌프와 모터동력 0.75kW 이하 소형 펌프는 수량 산출에서 제외됩니다.',
    fieldCriteria: '진동속도 ≤5.1 mm/s (KS B ISO 10816-7 범주Ⅱ ≤200kW) · 유량/양정 정격 ±10% · EOCR Load 정격의 110~120%(O-Time 10s) · 베어링 온도상승 ≤40℃(절연 F종 155℃)',
    actionTip: '운전양정 = 토출압 - 흡입압(0.1MPa≈9.8m). 병렬 펌프의 전류값 차이는 곧 유량 차이(전류계=펌프 속도계)! 인버터 상사법칙(동력∝N³)으로 45Hz 운전 시 이론 동력이 42%까지 절감되나, 최저 Hz 설정이 너무 낮으면 말단 순환불량·냉동기 저유량 알람 주의. 플렉시블조인트 타이볼트는 살짝 풀어두세요.',
    otherLaw: 'KS B ISO 10816-7 (진동) · KS C 4202 (전동기 소음)',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.75~89'
  },
  PMP: {
    title: '급수 · 부스터펌프 실무 TIP',
    text: '예비펌프 및 0.75kW 이하 제외 후 20% 이상(1대면 매년) 대상입니다. 부스터펌프 압력탱크는 급수·급탕 1식에 포함됩니다.',
    fieldCriteria: '압력탱크 봉입가스 = 부스터 운전압력의 70% · 그랜드패킹 소량 물방울 정상 / 메커니컬씰 무누수 · 진동 ≤5.1 mm/s · EOCR 정격 110~120%',
    actionTip: '입형다단펌프는 최상부 임펠러 공기 정체 시 공회전 파손이 빠르므로 공기빼기밸브를 주기 점검하세요. 잦은 고/저압 알람·기동정지 시 압력탱크 봉입가스를 먼저 확인! 밀폐형 베어링에 그리스 과다 주입 시 권선 손상 주의.',
    otherLaw: '수도법 급수위생 관리 · KS B ISO 10816-7',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.107~108'
  },
  REN_GEO: {
    title: '신재생(지열 히트펌프) 실무 TIP',
    text: '신재생에너지 설비는 전체 수량(100%)이 성능점검 대상입니다. 지중열교환기 순환수 입출구 온도와 브라인 농도 관리가 핵심입니다.',
    fieldCriteria: '지중 순환수 유량·온도차 설계값 ±10% · 브라인 농도 제조사 기준(통상 20~25%) 유지 · 순환펌프 전류 정격 이내',
    actionTip: '지열 브라인 팽창탱크의 급수 보충수밸브는 반드시 상시 차단해 두어야 누수 시 부동액 희석 및 열교환기 동파를 막을 수 있습니다.',
    otherLaw: '신에너지 및 재생에너지 개발·이용·보급 촉진법 사후관리',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.104'
  },
  REN_SOL: {
    title: '신재생(태양열 설비) 실무 TIP',
    text: '신재생에너지 설비는 전체 수량(100%)이 성능점검 대상입니다. 집열판 오염·보온 파손·열매체 순환펌프 차온제어를 반기마다 확인하세요.',
    fieldCriteria: '집열기-축열조 차온제어(ΔT) 정상 작동 · 부동액 농도·압력 유지 · 옥외 배관 보온재 자외선 열화 없음',
    actionTip: '하절기 과열(정체온도 상승) 시 열매체 열화·팽창탱크 압력 급상승을 점검하고, 동절기 전 옥외 배관 보온과 동파방지 순환 운전을 확인하세요.',
    otherLaw: '신재생에너지법 설치확인 및 사후관리',
    basis: '고시 [별표 2]'
  },
  REN_FC: {
    title: '신재생(연료전지) 실무 TIP',
    text: '전체 수량(100%)이 성능점검 대상입니다. 가스·CO 감지기 연동, 급배기 연도 기밀 및 스택 열회수 순환 상태를 철저히 기록하세요.',
    fieldCriteria: '발전출력·열회수 온도 정상 · 가스누설경보기·환기팬 인터록 정상 · 탈황기/필터 교체주기 준수',
    actionTip: '연료전지실 배기팬 정지나 가스감지기 오류 시 안전차단이 작동합니다. 제조사 원격관제 이력과 반기 유지관리 점검표를 연계 보관하세요.',
    otherLaw: '도시가스사업법 · 전기안전관리법(자가용 전기설비 해당 시)',
    basis: '고시 [별표 2]'
  },
  PAC: {
    title: '패키지 에어컨 (EHP·GHP) 실무 TIP',
    text: '실외기 기준 냉·난방 중 큰 용량이 7.3kW(6,278kcal/h) 이하 기기는 성능점검 제외! 대상 실외기의 20% 이상(내부 필터 포함)을 매년 순환 점검합니다. 공동주택 전용부분은 제외됩니다.',
    fieldCriteria: '소음 기준(KS C 9306 분리형): 실내 ≤45~65dB, 실외 ≤55~70dB (1m 이격) · 누전/과전류 차단기 테스트 정상 · R-410A 냉방 증발 5~10℃(832~983kPa) / 응축 35~46℃(2,037~2,690kPa)',
    actionTip: '① 실내기 전원이 층 분전반에 별도 연결된 경우가 많으니 차단기 위치를 반드시 표기해 감전을 예방하세요. ② 실외기 방진가대 고정볼트는 살짝 풀기. ③ 냉난방 겸용은 액관·가스관 2라인 모두 보온. ④ 실외기 토출열기 재유입 및 동절기 제상·드레인 결빙 확인!',
    otherLaw: '대기환경보전법 (GHP 대기배출시설 저감장치 부착·자가측정 대상 여부 확인)',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.112~116 · 작성방법 p.116~121'
  },
  CRAC: {
    title: '항온항습기 실무 TIP',
    text: '실외기 기준 20% 이상(1대면 매년, 내부 필터 포함) 성능점검 대상입니다. 전산실·통신실 24시간 운전 특성상 가습기·누수감지·예비기 절체 관리가 핵심입니다.',
    fieldCriteria: '설정 온·습도 편차(통상 ±1~2℃, ±5%RH) 이내 · 누수감지센서 경보 정상 · 프리/미디엄 필터 차압 정상',
    actionTip: '전기전극봉 가습기 실린더 스케일과 급수 전자밸브 누수를 반기마다 점검하세요. 냉각코일 드레인판 배수 막힘은 전산실 누수 사고의 가장 흔한 원인입니다.',
    otherLaw: '고압가스안전관리법(대용량 해당 시)',
    basis: '고시 [별표 2]'
  },
  AHU: {
    title: '공기조화기 (AHU) 실무 TIP',
    text: '전체 수량의 20% 이상(1대면 매년 · 송풍기 및 내부 필터 차압 포함)이 성능점검 대상입니다. [별지 제1호]에 설계 풍량·정압을 입력해 두면 현장 대조가 정확해집니다.',
    fieldCriteria: '풍량 정격 ±10% · 코일 면풍속 ≤2.5~3.0m/s(결로 비산 방지) · 필터 차압 초기 20→말기 40~45mmAq(프리 5→15, 미디엄 15→25~30) · 폐열회수효율(KS B 6879) 현열 냉60%/난80%↑, 전열 냉45%/난70%↑',
    actionTip: '① 동절기 동파방지: 외기댐퍼 완전밀폐 확인·송풍기 가동 후 외기댐퍼 지연개방·보일러 정지 시 외기댐퍼 차단 인터록·냉수코일 압축공기 퇴수 후 드레인 개방! ② 배수트랩 봉수높이가 코일 부압보다 낮으면 결로수가 안 빠집니다. ③ 차압계에 신품 초기·말기 정압을 매직으로 표시해 두세요.',
    otherLaw: '실내공기질 관리법 (다중이용시설 CO₂ ≤1,000ppm, 자연환기 불가 일부 1,500ppm)',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.59~74 · 작성방법 p.122~136'
  },
  FCU: {
    title: '팬코일유닛 (FCU) 실무 TIP',
    text: '유니트 기준 전체 수량의 20% 이상(내부 필터 포함)을 매년 중복되지 않게 순환 점검합니다. 공동주택 전용부분은 제외, 호텔·상업시설 각 실은 포함됩니다.',
    fieldCriteria: '토출 온도·풍량 정상 · 2-Way 전동밸브 개폐 정상 · 드레인판 물고임·누수 없음 · 필터 오염 없음',
    actionTip: '냉방 개시 전 드레인판 청소와 드레인 배관 통수 확인이 천장 누수 민원 예방의 핵심입니다. 정유량밸브·스트레이너 막힘 시 특정 실 냉난방 불량이 발생합니다.',
    otherLaw: '실내공기질 관리법(해당 시설)',
    basis: '고시 [별표 2] 주석 2 · 서울형 매뉴얼 p.38'
  },
  FAN: {
    title: '환기설비 (송풍기 · 전열교환기) 실무 TIP',
    text: '모터동력 0.75kW 이하 송풍기, 벽부형 송풍기, 에어커튼은 성능점검 수량 산출에서 제외됩니다! 대상 수량의 20% 이상을 매년 순환 점검하세요.',
    fieldCriteria: '급·배기 풍량 정격 ±10% · 전류 정격 이내 · V벨트 적정 처짐 깊이 δ = 0.016 × C(축간거리 mm) · 전동기 소음 KS C 4202 기준(1m 이격)',
    actionTip: '① V벨트 신품 교체 후 2~3주 뒤 초기 늘어나므로 반드시 재장력 조정(현장 80%가 느슨함!). ② 정압이 약한 팬은 역류방지댐퍼(BDD)나 방화댐퍼(FD) 퓨즈 이탈로 닫혀 풍량이 안 나오는 사례가 많으니 내시경 등으로 개방 확인! ③ 방진기 고정볼트는 살짝 풀어두세요.',
    otherLaw: '실내공기질 관리법 · 소방시설법(제연겸용 송풍기 화재모드 연동)',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.90~96 · 작성방법 p.137~142'
  },
  FLT: {
    title: '필터설비 (독립 필터유닛) 실무 TIP',
    text: '별도 설치된 탈취·헤파·특수목적 필터유닛은 전체 수량(100%)이 성능점검 대상입니다(공조기·FCU 내부 필터는 해당 장비 점검에 포함).',
    fieldCriteria: '필터 전·후단 차압 ≤ 초기 설계차압 2배 (기준 미확인 시 45~50mmAq 이상 교체 검토) · UV램프/정전필터 전원 정상',
    actionTip: '차압계 고장 여부와 센싱호스 전·후단 연결 위치를 확인하고, 신품 교체 직후 차압을 기록·표기해 두면 교체 시기를 정확히 잡을 수 있습니다.',
    otherLaw: '실내공기질 관리법 · 병원 RI/공장 스크러버는 별도 기준',
    basis: '고시 [별표 2] · 푸른기술 작성방법 p.136~139'
  },
  SAN: {
    title: '위생기구설비 실무 TIP',
    text: '성능점검 수량은 원칙적으로 건축물 동별 1식으로 산정합니다. 반기 1회 이상 [별지 제2호] 유지관리 점검표를 작성해 10년간 보존하세요.',
    fieldCriteria: '최저필요수압: 세면기·욕조 55kPa, 샤워기 70~130kPa, 대·소변기 세정밸브 100kPa · 층별 감압밸브 최고급수압 ≤245kPa',
    actionTip: '세정밸브(후레쉬밸브) 누수 및 감압밸브 2차측 수압 상승(야간 수격·패킹 파손 원인)을 반기마다 확인하세요.',
    otherLaw: '수도법 절수설비 기준',
    basis: '고시 제9조 · [별표 2] · 서울형 매뉴얼 Ch.5'
  },
  HWT: {
    title: '급탕탱크 (저탕조) 실무 TIP',
    text: '급수·급탕설비(급탕 열교환기·부스터 압력탱크 포함) 동별 1식으로 산정합니다. 급탕 온도 유지와 안전밸브·팽창탱크 관리가 핵심입니다.',
    fieldCriteria: '급탕 공급온도 55~60℃ 이내(레지오넬라 예방 및 화상 방지) · 급탕 팽창탱크 봉입압력 = 급수공급압력과 동일 · 안전밸브 누설 없음',
    actionTip: '급탕 급수 보충배관이 저탕탱크 하부에 바로 연결되면 사용량 급증 시 출수 온도 헌팅이 심해집니다. 보일러 입구측 연결 및 순환펌프 가동으로 온도를 안정화하세요.',
    otherLaw: '공중위생관리법(온수 레지오넬라 관리)',
    basis: '고시 제9조 · [별표 2] · 푸른기술 교육교재 p.21'
  },
  TNK: {
    title: '고·저수조 (물탱크) 실무 TIP',
    text: '급수·급탕 동별 1식 대상입니다. 기계설비 반기 점검 외에 「수도법」상 저수조 청소·수질검사 의무를 반드시 병행 관리해야 합니다.',
    fieldCriteria: '정수위조절밸브 자동개폐 정상 · 고수위경보 높이 < 볼탭밸브 높이(조기 고장 감지) · 내부 방수·보강재 부식 없음 · 잔류염소/수질 적합',
    actionTip: 'STS 저수조는 상수도 염소가스로 상부 구조부재 부식이 흔하고, SMC는 내부 STS 환봉 부식 시 파손 위험, PDF는 청소 시 PE판 긁힘에 주의하세요. 정수위조절밸브는 수동 시험밸브로 주기적 작동시험 필수!',
    otherLaw: '수도법 제33조 (반기 1회 저수조 청소 · 연 1회 수질검사 의무)',
    basis: '고시 제9조 · [별표 2] · 푸른기술 교육교재 p.105~109'
  },
  DRN: {
    title: '오·배수 · 통기 · 우수설비 실무 TIP',
    text: '배수펌프(0.75kW 이하 제외)를 포함해 동별 1식으로 산정합니다. 장마철 전 집수정 레벨스위치·만수위 경보·펌핑 양정 실측이 핵심입니다.',
    fieldCriteria: '펌프 운전양정 > 배관 정수두(최소 펌핑양정) · 절연저항 >1MΩ (1MΩ 이하 시 즉시 가동 중단 및 보수!) · 교번·동시 운전 정상',
    actionTip: '배수펌프 5단계 현장 시험: ①2~3초 가동 후 정지해 토출 압력계로 정수두 확인 → ②수위센서 1단 수동 작동해 A·B펌프 각각의 운전양정 비교(정수두 이하이면 체절·펌핑불가, 편차 크면 임펠러·체크밸브 이물질) → ③자동탈착장치 플랜지 누수 확인!',
    otherLaw: '하수도법 배수설비 관리',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.109~111 · 작성방법 p.140'
  },
  SEW: {
    title: '오수정화설비 (정화조) 실무 TIP',
    text: '동별 1식 대상입니다. 블로어(송풍기) 가동·맨홀 밀폐공간 안전·방류수 수질검사를 체계적으로 관리하세요.',
    fieldCriteria: '블로어 토출압·전류 정상 · 방류수 수질기준 적합 · 맨홀 진입 전 산소(18~23.5%)·황화수소(<10ppm) 측정 필수',
    actionTip: '정화조 내부 청소·점검은 질식 재해 고위험 작업입니다. 환기·가스농도 측정·2인 1조 감시인 없이는 절대 진입하지 마세요.',
    otherLaw: '하수도법 제39조 (개인하수처리시설 내부청소 연 1회 · 방류수 수질검사)',
    basis: '고시 [별표 2] · 서울형 매뉴얼 Ch.5'
  },
  WRS: {
    title: '물 재이용설비 (중수도·빗물) 실무 TIP',
    text: '동별 1식 대상입니다. 음용금지 표지·배관 오접 방지 및 분기별 수질검사 이력을 관리하세요.',
    fieldCriteria: '도시재이용수 수질기준: 대장균 불검출 · 탁도 ≤2NTU · BOD ≤5mg/L · pH 5.8~8.5 · 결합잔류염소 유지',
    actionTip: '중수도·빗물 배관의 식별 표지(보라색/음용금지)와 상수 보급수 배관의 토수구 공간(역류방지)을 반기마다 확인하세요.',
    otherLaw: '물의 재이용 촉진 및 지원에 관한 법률 제9조 (중수도 분기 1회 수질검사)',
    basis: '고시 [별표 2] · 서울형 매뉴얼 Ch.5'
  },
  VLV: {
    title: '배관 및 부속기기 실무 TIP',
    text: '배관설비 동별 1식 대상입니다. 배관 내부 상태 확인을 위해 천공 등이 수반되는 경우 성능점검 비용을 별도 산출하도록 규정되어 있습니다.',
    fieldCriteria: '초음파두께 잔존수명(최소허용두께=공칭40% 기준): 10년↑ 정상 / 7~10년 초기노후 / 3~7년 중간노후 / 3년↓ 최종노후(교체) · 감압밸브 전단 스트레이너 측면 설치',
    actionTip: '① 이종금속 플랜지는 전식 방지를 위해 절연볼트·와셔 사용. ② 메인 차압조절밸브가 불필요하게 열려있으면 동력 낭비+말단 유량 부족(인버터 펌프엔 원칙적 불필요). ③ 입상관 익스펜션조인트 고정장치 제거 여부와 고정앙카 용접 상태를 점검하세요.',
    otherLaw: 'KCS 31 20 15 (배관 지지간격 및 신축이음 기준)',
    basis: '고시 [별표 2] 주석 1 · 푸른기술 교육교재 p.87, 118, 121 · 작성방법 p.142'
  },
  DCT: {
    title: '덕트설비 (VAV·CAV·댐퍼) 실무 TIP',
    text: '덕트설비 동별 1식에는 VAV·CAV 유닛이 포함됩니다. 방화댐퍼(FD) 퓨즈 이탈과 캔버스 이음 누기를 중점 확인하세요.',
    fieldCriteria: '방화댐퍼(FD)·풍량조절댐퍼(VD) 정상 개폐 · 캔버스 이음 파손/누기 없음 · 행거/지지대 이탈 없음',
    actionTip: '방화구획 FD 퓨즈가 떨어져 덕트가 막힌 채 운전되는 사례가 흔합니다. 덕트 풍량 측정구 타공 후에는 반드시 고무마개로 밀봉하고 보온 표면에 측정구 위치를 표시해 두세요.',
    otherLaw: '건축법 방화구획 방화댐퍼 기준 · KCS 31 20 20',
    basis: '고시 [별표 2] · 푸른기술 작성방법 p.135, 140'
  },
  INS: {
    title: '보온설비 · 동파방지 열선 실무 TIP',
    text: '보온설비 1식에는 "동파방지 발열선(열선) 시스템"이 포함됩니다! 매년 동절기 전 열선 절연·저항·발열 점검이 필수입니다.',
    fieldCriteria: '보온 표면온도 ≤40℃ (또는 내부유체와 10℃↑ 차) · 열선 절연저항 DC 500V 20MΩ 이상 (전기설비기준 최소 1MΩ↑) · 온도조절기 SV/PV 연동 정상',
    actionTip: '전원 OFF 상태에서 각 존별 저항값을 측정해 단자대에 메모해 두세요! 다음 해 같은 배관 온도에서 저항이 크게 변했다면 그 비율 지점에서 열선이 단선된 것입니다. 누전차단기 테스트 버튼과 열화상 실제 발열도 함께 확인!',
    otherLaw: 'KCS 31 20 05 (보온공사 표준시방서) · LHCS 31 20 05 10 (열선 절연 20MΩ)',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.117 · 작성방법 p.144~148'
  },
  BAS: {
    title: '자동제어설비 실무 TIP',
    text: '자동제어설비 1식에는 중앙감시반·기계실·공조실 제어반이 포함됩니다. 현장 실측값과 관제화면 표시값의 오차(보정) 점검이 핵심입니다.',
    fieldCriteria: '현장 온도·압력·차압 실측값과 DDC/중앙관제 표시값 일치 · 전동밸브/댐퍼 원격 지시개도와 실제 구동기 동작 일치',
    actionTip: '제어선 길이에 따른 센서 오차가 흔합니다. 또한 구동기 축 고정볼트 풀림으로 화면엔 열림인데 실제 댐퍼·밸브가 안 움직이는 사례가 많으니 반드시 현장에서 손으로 동작을 확인하세요.',
    otherLaw: '녹색건축물 조성 지원법(BEMS 설치 대상 시)',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.61'
  },
  BAS_CC: {
    title: '중앙감시반 (BEMS·원격검침) 실무 TIP',
    text: '[별지 제2호서식] 28쪽(중앙감시반)은 일일·주간·월간·분기·반기별 관제점검표를 지원합니다. 경보 이력과 에너지 트렌드를 주기적으로 백업하세요.',
    fieldCriteria: '통신 두절 포인트 없음 · 인터록 시퀀스(냉동기↔펌프, 공조기↔외기댐퍼·보일러) 정상 · 최근 3년 에너지 데이터 보관',
    actionTip: '인버터 제어값이 누군가 임의로 고정(수동 Hz)되어 있는지, 냉동기 정지 후 순환펌프 지연가동(희석운전)이 과도하게 길게 잡혀 전력을 낭비하고 있지 않은지 중앙관제에서 주기 점검하세요.',
    otherLaw: '기계설비법 제16조의2 (유지관리기록 10년 보존)',
    basis: '고시 [별표 2] · [별지 제2호] · 푸른기술 p.32, 80'
  },
  NVQ: {
    title: '방음 · 방진 · 내진설비 실무 TIP',
    text: '방음·방진·내진설비 1식에는 중앙감시반·BEMS·기계실·공조실의 방진가대·스프링·내진 버팀대·앵커볼트가 포함됩니다.',
    fieldCriteria: '실내허용소음(KCS 31 50 10 05): 일반사무실 45~50dBA, 회의실 40~45dBA, 공조실·기계실 NC60~65(65~70dBA) · 방진고무 표면 ≤1mm 미세크랙 정상',
    actionTip: '현장 최다 하자 TOP 3: ① 방진기/플렉시블조인트 고정볼트가 꽉 잠겨 방진 불능 → 살짝 풀어 유동 확보! ② 입상관 방진스프링 초기 충수 압축 세팅 미실시로 떠 있음. ③ 옥외 베이스채널 하부 고무판 미시공으로 부식!',
    otherLaw: 'KCS 31 50 10 (소음·진동 기준) · 건축물 내진설계기준(비구조요소)',
    basis: '고시 [별표 2] · 푸른기술 교육교재 p.86~87, 95~96 · 작성방법 p.151~154'
  },
  ETC: {
    title: '기타 기계설비 실무 TIP',
    text: '고시 제7조제1항에 따라 [별표 1] 대상 외 추가 관리 설비도 유지관리 계획에 포함 관리할 수 있습니다. 고장·장기 미사용 설비도 현황표에는 포함하되 성능점검은 제외합니다.',
    fieldCriteria: '제조사 운용매뉴얼 정격치 및 현장 압력계·온도계 정상 범위 마킹 준수',
    actionTip: '장비 압력계·온도계 유리에 적정 운전범위와 최고허용압력을 표시해 두면 순회 점검 시 이상 여부를 1초 만에 판별할 수 있습니다.',
    otherLaw: '해당 설비별 개별 법령 확인',
    basis: '고시 제7조제1항 · [별표 2] 주석 3 · 푸른기술 p.88'
  }
};

export function getEquipmentStatutoryTip(catCode) {
  return CATEGORY_STATUTORY_TIPS[catCode] || CATEGORY_STATUTORY_TIPS.ETC;
}

/**
 * 유지관리지침서 6종 구비 자가체크 항목 (「기계설비 유지관리기준」 제6조 · 부칙 제2조 특례 반영)
 * - 2021.08.09 이전 기존건축물(부칙 제2조): m1(준공도면), m2(운용매뉴얼) 필수 / m3~m6 및 시방서·계산서·성적서는 특례 구비 간주!
 */
export const MANUAL_CHECKLIST_ITEMS = [
  { id: 'm1', label: '기계설비 준공도서 (준공도면 · 시방서 · 부하 및 장비선정 계산서)', requiredForExisting: true, existingNote: '기존건축물은 준공도면 필수 (시방서·계산서는 부칙 제2조 특례 간주)' },
  { id: 'm2', label: '기계설비 시스템 운용 매뉴얼 (제조사 검사서 또는 성적서 포함)', requiredForExisting: true, existingNote: '기존건축물은 운용매뉴얼 필수 (제조사 검사서·성적서는 특례 간주, 단순 부자재는 관리자 판단)' },
  { id: 'm3', label: '기계설비 사용 전 확인표 (「기계설비 기술기준」 별지 제3호서식)', requiredForExisting: false, existingNote: '2021.08.09 이전 기존건축물은 부칙 제2조 특례 구비 간주' },
  { id: 'm4', label: '기계설비 성능확인서 (「기계설비 기술기준」 별지 제4호서식)', requiredForExisting: false, existingNote: '2021.08.09 이전 기존건축물은 부칙 제2조 특례 구비 간주' },
  { id: 'm5', label: '기계설비 안전확인서 (「기계설비 기술기준」 별지 제5호서식)', requiredForExisting: false, existingNote: '2021.08.09 이전 기존건축물은 부칙 제2조 특례 구비 간주' },
  { id: 'm6', label: '기계설비 사용적합 확인서 (「기계설비 기술기준」 별지 제6호서식)', requiredForExisting: false, existingNote: '2021.08.09 이전 기존건축물은 부칙 제2조 특례 구비 간주' }
];

/**
 * 현장의 기존건축물 특례(부칙 제2조) 여부를 자동 판정해 유지관리지침서 구비 상태 반환
 */
export function evaluateManualCompliance(site = {}) {
  const blds = Array.isArray(site.buildings) ? site.buildings : [];
  const validDates = blds
    .map(b => String(b.approvalDate || '').trim())
    .filter(d => /^\d{4}[-./]\d{1,2}[-./]\d{1,2}/.test(d))
    .map(d => {
      const m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(d);
      return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
    });
  // 모든 등록 건물이 2021-08-09 이전 완공이면 기존건축물 특례 적용
  const isExistingExempt = validDates.length > 0 && validDates.every(d => d < STANDARD_ENFORCEMENT_DATE);
  const manualChecks = (site.manualChecks && typeof site.manualChecks === 'object') ? site.manualChecks : {};
  const checkedTotal = MANUAL_CHECKLIST_ITEMS.filter(it => Boolean(manualChecks[it.id])).length;
  const requiredItems = isExistingExempt
    ? MANUAL_CHECKLIST_ITEMS.filter(it => it.requiredForExisting)
    : MANUAL_CHECKLIST_ITEMS;
  const requiredDone = requiredItems.filter(it => Boolean(manualChecks[it.id])).length;
  const isCompliant = requiredDone === requiredItems.length;

  return {
    isExistingExempt,
    checkedTotal,
    totalCount: MANUAL_CHECKLIST_ITEMS.length,
    requiredDone,
    requiredCount: requiredItems.length,
    isCompliant
  };
}

/**
 * 현장 작업안전 6대 체크리스트 (「기계설비 유지관리기준」 제8조 안전조치 방안 · 서울형 매뉴얼 p.42~44)
 */
export const FIELD_SAFETY_CHECKLIST = [
  { id: 'sf1', label: '기계실 작업조도 200 Lux 이상, 집수정·계단·보행통로 75 Lux 이상 확보 및 비상등 정상' },
  { id: 'sf2', label: '정비·점검 장비 임의기동 방지(LOTO 잠금·표지판) 및 실내기 별도 분전반 차단기 위치 표기 확인' },
  { id: 'sf3', label: '밀폐공간(저수조·집수정·정화조) 진입 전 산소(18~23.5%)·유해가스 측정 및 2인 1조 감시인 배치' },
  { id: 'sf4', label: '고소작업(냉각탑·옥상 공조기·입상배관) 사다리·작업발판 지지강도 확인 및 안전대·안전모 착용' },
  { id: 'sf5', label: '고온(증기·보일러)·고압(안전밸브 옥외유도)·냉매(R-123 질식주의) 보호구 및 가스누설경보기 정상' },
  { id: 'sf6', label: '기계실 소화기 충압·유효기간 확인 및 전기점검 시 절연장갑·검전기 사용' }
];

/**
 * 관리주체(유지관리자)용 외주 성능점검 보고서 검수 10대 체크리스트
 * (서울형 표준 매뉴얼 p.9~11, p.363 · 2026 개정 MIS 제출 기준 반영)
 * ※ 성능점검표 작성 도구가 아닌, 유지관리자가 외주 성능점검업체의 보고서를 검수·결재할 때 쓰는 실무 체크리스트
 */
export const VENDOR_REPORT_AUDIT_ITEMS = [
  { id: 'va1', label: '[별표 2] 수량산출 준수 여부 (소수점 올림 · 1대 단독 매년 · 냉온수기 매년 · 전년도 중복 선정 회피)' },
  { id: 'va2', label: '[별지 제1호] 현황표의 설계값과 현장 실측값 비교표가 설비별로 빠짐없이 수록되었는가' },
  { id: 'va3', label: '부실 사진 적발: 계측기 화면만 찍은 사진이 아니라 [점검자 + 설비 + 계측값]이 함께 식별되는가' },
  { id: 'va4', label: '사용 계측기 목록 및 유효기간(12개월 이내) 내 검·교정 성적서 사본이 첨부되었는가' },
  { id: 'va5', label: '성능점검업 등록증 · 참여기술인 자격증 · 책임유지관리자(특급 등)의 최종 검토의견 및 서명 확인' },
  { id: 'va6', label: '보일러(에너지법 제39조)·냉동기(고압가스법 제16조) 중복검사 면제 항목에 검사서가 첨부되었는가' },
  { id: 'va7', label: '[별표 3] 필수 검토사항 3종(시스템 검토 · 내구연한 기반 성능개선계획 · 최근 3년 에너지사용량 분석) 수록' },
  { id: 'va8', label: '부적합·미흡 사항에 단순 "×" 표기가 아닌 구체적 원인 분석과 현실적 개선 권고안이 기재되었는가' },
  { id: 'va9', label: '당해 반기 유지관리 점검표([별지 제2호]) 확인 및 전년도 성능점검 지적사항 조치 경과가 반영되었는가' },
  { id: 'va10', label: '성능점검 완료일로부터 30일 이내 기계설비산업 정보체계(MIS) 전자 제출 및 원본 10년 보존 체계 확인' }
];

/**
 * 「기계설비 유지관리기준」 [별표 3] 성능점검 시 검토사항
 */
export const PERF_REVIEW_ITEMS = [
  { group: '1. 기계설비 시스템 검토', items: ['유지관리지침서의 적정성 (기존건축물은 부칙 제2조 특례 반영)', '기계설비 시스템의 작동 상태', '점검대상 현황표([별지 제1호]) 상의 설계값과 측정값 일치 여부'] },
  { group: '2. 성능개선 계획 수립', items: ['기계설비의 내구연수(내용연수)에 따른 노후도 평가', '점검 결과에 따른 부적합 및 개선사항 도출', '성능개선 필요성 및 연도별 세부개선계획'] },
  { group: '3. 에너지사용량 검토', items: ['최근 3년 냉난방설비 등 분류별 에너지 사용량 추이', '효율적인 에너지 사용을 위한 설비 운용 개선 방안'] }
];

/**
 * 냉매(물) 포화증기압표 — 흡수식 냉동기(0~40℃) & 진공식 온수보일러(30~100℃) 실무 판정용
 * 출처: 푸른기술 유지관리자 교육교재 p.49, 성능점검 작성방법 p.10·66
 */
export const WATER_SATURATION_TABLE = [
  [0, 4.6, -755.4, -100.7], [2, 5.3, -754.7, -100.6], [4, 6.1, -753.9, -100.5],
  [5, 6.5, -753.5, -100.5], [6, 7.0, -753.0, -100.4], [7, 7.5, -752.5, -100.3],
  [8, 8.0, -752.0, -100.3], [10, 9.2, -750.8, -100.1], [12, 10.5, -749.5, -99.9],
  [15, 12.8, -747.2, -99.6], [18, 15.5, -744.5, -99.3], [20, 17.5, -742.5, -99.0],
  [22, 19.8, -740.2, -98.7], [25, 23.8, -736.3, -98.2], [28, 28.3, -731.7, -97.6],
  [30, 31.8, -728.2, -97.1], [35, 42.2, -717.8, -95.7], [40, 55.3, -704.7, -94.0],
  [45, 71.9, -688.1, -91.7], [50, 92.5, -667.5, -89.0], [55, 118.0, -642.0, -85.6],
  [60, 149.4, -610.6, -81.4], [65, 187.5, -572.5, -76.3], [70, 233.7, -526.3, -70.2],
  [75, 289.1, -470.9, -62.8], [80, 355.1, -404.9, -54.0], [85, 433.6, -326.4, -43.5],
  [90, 525.8, -234.2, -31.2], [95, 633.9, -126.1, -16.8], [100, 760.0, 0.0, 0.0]
];

/**
 * 온도(0~100℃)에 따른 물(냉매) 이론 포화증기압(절대 mmHg, 게이지 -mmHg, -kPa) 선형 보간 계산
 */
export function interpolateWaterSaturation(tempC) {
  const t = Number(tempC);
  if (!Number.isFinite(t) || t < 0 || t > 100) return null;
  const tbl = WATER_SATURATION_TABLE;
  for (let i = 0; i < tbl.length; i++) {
    if (tbl[i][0] === t) {
      return { tempC: t, absMmHg: tbl[i][1], gaugeMmHg: tbl[i][2], gaugeKpa: tbl[i][3] };
    }
    if (i < tbl.length - 1 && t > tbl[i][0] && t < tbl[i + 1][0]) {
      const f = (t - tbl[i][0]) / (tbl[i + 1][0] - tbl[i][0]);
      const lerp = (a, b) => Math.round((a + (b - a) * f) * 10) / 10;
      return {
        tempC: t,
        absMmHg: lerp(tbl[i][1], tbl[i + 1][1]),
        gaugeMmHg: lerp(tbl[i][2], tbl[i + 1][2]),
        gaugeKpa: lerp(tbl[i][3], tbl[i + 1][3])
      };
    }
  }
  return null;
}

/**
 * 실무자 현장 계산기 유틸 3종 (푸른기술 교육교재 · 작성방법 공식)
 */
export function calcVBeltDeflection(centerDistMm) {
  const c = Number(centerDistMm);
  if (!Number.isFinite(c) || c <= 0) return null;
  const deltaMm = Math.round(0.016 * c * 10) / 10;
  return { centerDistMm: c, deltaMm };
}

export function calcPumpHeadAndInverter({ dischargeMpa, suctionMpa, freqHz = 60, ratedKw = 0 }) {
  const dp = Number(dischargeMpa);
  const sp = Number(suctionMpa);
  const hz = Number(freqHz);
  const kw = Number(ratedKw);
  const hasPress = Number.isFinite(dp) && Number.isFinite(sp);
  const diffMpa = hasPress ? Math.round((dp - sp) * 1000) / 1000 : null;
  const headM = hasPress ? Math.round((dp - sp) * 98 * 10) / 10 : null;
  const hasHz = Number.isFinite(hz) && hz > 0 && hz <= 60;
  const powerRatioPct = hasHz ? Math.round(Math.pow(hz / 60, 3) * 1000) / 10 : null;
  const estKw = (hasHz && Number.isFinite(kw) && kw > 0) ? Math.round(kw * Math.pow(hz / 60, 3) * 100) / 100 : null;
  const savePct = powerRatioPct !== null ? Math.round((100 - powerRatioPct) * 10) / 10 : null;
  return { diffMpa, headM, powerRatioPct, savePct, estKw };
}

/**
 * 현장 정량 점검 기준 빠른 참조표 데이터 (모달 [현장 기준 · 계산기] 탭용)
 */
export const FIELD_QUICK_CRITERIA_ROWS = [
  { equip: '펌프 (진동·유량·전류)', criterion: '진동 ≤5.1 mm/s (ISO 10816-7 ≤200kW) · 유량/양정 정격 ±10% · EOCR 정격 110~120%(O-Time 10s) · 베어링 온도상승 ≤40℃', source: 'KS B ISO 10816-7 · 푸른기술' },
  { equip: '전동기 절연등급 (내부 허용온도)', criterion: 'Y: 90℃ · A: 105℃ · E: 120℃ · B: 130℃ · F: 155℃(공조 다수) · H: 180℃ (표면온도는 주위+40℃ 이내)', source: 'KS C IEC 60085' },
  { equip: '송풍기 (V벨트·풍량)', criterion: '풍량 정격 ±10% · V벨트 처짐 δ = 0.016 × 축간거리(mm) · 신품 교체 2~3주 후 재장력 조정 필수', source: '푸른기술 교육교재 p.92' },
  { equip: '공조기 필터 차압 (mmAq)', criterion: '프리필터 초기 5→말기 15 · 미디엄 초기 15→말기 25~30 · 합계 초기 20→말기 40~45 (미확인 시 50mmAq 교체)', source: '푸른기술 작성방법 p.134' },
  { equip: '흡수식 냉동기 진공도', criterion: '냉방 운전 중 6~7mmHg (9mmHg 초과 부적합) · 추기탱크 ≤4mmHg · 정지 시 냉매온도 대비 포화증기압표 대조', source: '푸른기술 교육교재 p.49~53' },
  { equip: '냉각탑 레지오넬라 (CFU/L)', criterion: '<1×10³ 적정 · 1×10³~1×10⁴ 재검사/청소소독 · ≥1×10⁴ 즉시 청소·소독 후 재검사 (하절기 4~9월 권장)', source: '질병관리청 · 공중위생관리법' },
  { equip: '보일러 수질 · 배기가스', criterion: '연수기 경도 ≤1mgCaCO₃/L · 탈기 60~70℃ · 이코노마이저 응축수 pH 3~5 중화 · 가스 O₂≤3.7~4% · CO/CO₂≤0.002 · NOx 40/60ppm↓', source: 'KS B 6209 · 대기환경보전법' },
  { equip: '밀폐형 팽창탱크 봉입압력', criterion: '공조용: 배관운전압력의 90% · 급탕용: 급수공급압력과 동일 · 급수부스터 압력탱크: 운전압력의 70% (드레인 후 측정)', source: '푸른기술 교육교재 p.102~103' },
  { equip: '배수펌프 · 동파방지 열선', criterion: '배수펌프 운전양정 > 정수두 · 절연저항 ≤1MΩ 즉시 가동중단 / 열선 절연저항 DC 500V 20MΩ↑ · 전년도 저항값 비교', source: 'LHCS 31 20 05 10 · 푸른기술' },
  { equip: '배관 초음파 잔존수명', criterion: '최소허용두께=공칭 40% 기준: 10년↑ 정상(<5% 침식) · 7~10년 초기노후 · 3~7년 중간노후 · 3년↓ 최종노후(교체)', source: '건설기술연구원 · 푸른기술 p.142' },
  { equip: '실내 허용소음 (dBA)', criterion: '회의실 40~45 · 일반사무실 45~50 · 식당/로비 50~55 · 기계실/공조실 NC60~65(65~70dBA) (dB≈NC+5)', source: 'KCS 31 50 10 05' },
  { equip: '설비 표준 내구연한 (내용연수)', criterion: '공조기·펌프·송풍기·EHP 10년 · 냉동기·냉각탑·보일러·열교환기·팽창탱크 12년 · 배관·덕트·저수조(FRP) 15년 · 자동제어·정화조 20년', source: '조달청 · 서울형 매뉴얼 Ch.7' }
];

/**
 * 대시보드·실무자용 핵심 법령 & 현장 실무 TIP 목록 (총 18건 · 4개 카테고리 분류)
 * - category: 'law' (법령·개정) | 'energy' (운전·에너지절감) | 'field' (현장점검·고장예방) | 'audit' (외주검수·기록)
 */
export const PRACTICAL_LAW_TIPS = [
  {
    id: 'tip_2026_amend',
    category: 'law',
    tag: '2026.12.17 시행 개정법',
    tone: 'primary',
    title: '유지관리(제16조의2)와 성능점검(제17조) 분리 · 개선명령 벌칙 신설',
    body: '개정 「기계설비법」(제21813호) 시행으로 일상 유지관리 기록(제16조의2)과 성능점검 기록(제17조)이 명확히 분리되었습니다. 성능점검 부적합에 따른 지자체 개선명령을 불이행하면 1년 이하 징역 또는 1천만원 이하 벌금(제28조제1호의2), 이행결과 미보고 시 500만원 이하 과태료가 부과됩니다.',
    basis: '기계설비법 제16조의2 · 제17조 · 제28조 · 제30조 (2026.12.17 시행)'
  },
  {
    id: 'tip_mis_2026',
    category: 'law',
    tag: '2026 전산제출 · 기한',
    tone: 'warn',
    title: '성능점검 완료 30일 이내 MIS 전자제출 · 개선명령 60일 계획/15일 보고',
    body: '성능점검 완료일로부터 30일 이내에 기계설비산업 정보체계(MIS)로 결과를 전자 제출해야 하며, 지자체가 유지관리기록 제출을 요청하면 15일 이내 범위에서 MIS로 제출합니다. 개선명령을 받으면 60일 이내 개선계획 제출 → 완료 후 15일 이내 증빙 첨부 보고 → 지자체 14일 이내 확인 통보 절차로 진행됩니다.',
    basis: '기계설비법 제7조제3항 · 제16조의2 · 제17조 · 2026 개정 하위법령'
  },
  {
    id: 'tip_10yr_retention',
    category: 'audit',
    tag: '기록 보존 의무',
    tone: 'warn',
    title: '유지관리 점검표([별지 제2호])와 성능점검 기록 모두 10년 보존 필수',
    body: '2026년 개정으로 반기 1회 이상 작성하는 일반 유지관리 점검표([별지 제2호])에도 성능점검 기록과 동일한 10년 보존 의무가 명확히 적용됩니다(미작성·거짓작성·10년 미보존 시 1차 300만 / 2차 400만 / 3차 500만원 과태료). Google Drive 자동 동기화·JSON 백업을 활용해 10년 이력을 안전하게 지키세요.',
    basis: '기계설비법 제16조의2 · 제17조 · 시행령 제14조제2항 · [별표 10]'
  },
  {
    id: 'tip_existing_exempt',
    category: 'law',
    tag: '기존건축물 특례',
    tone: 'ok',
    title: '2021.08.09 이전 기존건축물은 지침서 2종만 필수 · 기준일은 8/9 또는 4/18',
    body: '고시 시행(2021.08.09) 이전 완공된 기존건축물은 부칙 제2조에 따라 준공도면과 운용매뉴얼만 필수 구비하며, 시방서·계산서·성적서·사용전/성능/안전/사용적합확인서 4종은 구비한 것으로 간주됩니다. 또한 성능점검 기준일은 부칙 제3조에 따라 3만㎡↑/2천세대↑은 매년 8월 9일, 1~3만㎡/300~2천세대는 매년 4월 18일입니다.',
    basis: '기계설비 유지관리기준 부칙 제2조 · 제3조 (고시 제2023-695호)'
  },
  {
    id: 'tip_duplicate_exempt',
    category: 'audit',
    tag: '비용 절감 꿀팁',
    tone: 'ok',
    title: '보일러·냉동기 법정검사를 받았다면 성능점검 중복 항목이 면제됩니다',
    body: '해당 연도에 「에너지이용합리화법」 제39조(보일러 계속사용검사) 또는 「고압가스안전관리법」 제16조(냉동기 특정설비 검사)를 받았다면 검사서 첨부만으로 해당 항목의 성능점검을 대체 인정받습니다. 외주 성능점검 발주 시 미리 검사서를 제공해 중복 비용을 줄이세요.',
    basis: '기계설비 유지관리기준 제11조제5항'
  },
  {
    id: 'tip_unused_equip',
    category: 'audit',
    tag: '현황표 작성 TIP',
    tone: 'primary',
    title: '고장·장기 미사용 설비도 현황표에는 포함하되 성능점검은 제외합니다',
    body: '고장 등으로 장기간 사용하지 않는 기계설비라도 [별지 제1호서식] 대상 현황표와 [별지 제2호] 점검표에는 포함([미사용] 표기)해야 하며, 성능점검 수량산출에서만 제외하시면 됩니다.',
    basis: '기계설비 유지관리기준 [별표 2] 주석 3 (2023.11.29 개정)'
  },
  {
    id: 'tip_report_30days',
    category: 'law',
    tag: '선임·해임 기한',
    tone: 'warn',
    title: '유지관리자 선임·해임·변경 신고는 30일 이내 필수',
    body: '신축 완공일·위탁 종료일·해임일로부터 30일 이내에 신규 선임 및 지자체 신고를 마쳐야 합니다. 지연 신고 시 1개월 미만 30만원, 1~3개월 50만원, 3개월 이상 70만원, 거짓 신고 시 100만원 과태료가 부과됩니다.',
    basis: '기계설비법 제19조 · 시행규칙 제8조 · 제8조의2 · 시행령 [별표 10]'
  },
  {
    id: 'tip_edu_2026',
    category: 'law',
    tag: '2026 교육 개정',
    tone: 'ok',
    title: '신규교육 최초 1회(6개월) · 보수교육 3년(21시간) · 등급조정교육 대체 인정',
    body: '신규교육은 최초 선임 후 6개월 이내 1회만 이수하면 되며(이직 시 중복 폐지), 이후 3년마다(기준일 3개월 이내) 보수교육(총 21시간 이상)을 이수합니다. 2026.6.1 신설된 등급조정교육을 이수하면 해당 연도 보수교육을 대체 인정받습니다. 정당한 사유 없이 2회 미이수 시 해임 대상입니다.',
    basis: '기계설비법 제20조 · 시행령 제15조제1항 · [별표 6] (2026.6.1 시행)'
  },
  {
    id: 'tip_temp_2027',
    category: 'law',
    tag: '임시 유지관리자 연장',
    tone: 'primary',
    title: '임시 유지관리자 선임 인정 기간이 2027.4.17까지 연장 (단, 이직 시 즉시 소멸)',
    body: '개정 시행규칙(제1579호, 2026.6.1 시행)으로 기존 건축물 임시 유지관리자 유예 기한이 2027.4.17까지 1년 연장되었습니다. 단, 해당 건축물에서 퇴직·이직하면 임시 자격은 즉시 소멸되므로 기한 전 정식 자격 취득·등급조정교육을 준비하세요.',
    basis: '기계설비법 시행규칙(국토교통부령 제1579호, 2026.6.1 시행)'
  },
  {
    id: 'tip_concurrent_ban',
    category: 'law',
    tag: '최신 법제처 해석 (26-0646)',
    tone: 'warn',
    title: '초고층·지하연계 복합건축물 총괄재난관리자는 기계설비유지관리자 겸직 불가',
    body: '2026.12.17 법제처 법령해석(26-0646)에 따라 기계설비유지관리자는 초고층재난관리법상 겸직이 금지되는 "다른 법령에 따른 안전관리자"에 해당합니다. 초고층·지하연계 복합건축물에서는 총괄재난관리자와 겸직하지 않도록 주의하세요.',
    basis: '법제처 법령해석례 26-0646 (2026.12.17)'
  },
  {
    id: 'tip_adjacent_sum',
    category: 'law',
    tag: '다중 건물 단지 TIP',
    tone: 'primary',
    title: '동일·연접 대지에 여러 동이면 연면적·세대수를 합산해 등급을 판정합니다',
    body: '관리 권원이 동일한 관리주체가 동일 대지 또는 연접한 2개 이상 대지에 여러 동을 관리하면 동별이 아닌 합산 연면적·세대수로 선임 등급을 결정합니다. 반희설비 [건물 · 도면 관리]에서 동별 면적을 넣으면 합산 등급이 자동 계산됩니다.',
    basis: '기계설비법 시행규칙 [별표 1] 비고 2'
  },
  {
    id: 'tip_pureun_abs_vac',
    category: 'field',
    tag: '푸른기술 현장실무 · 냉동기',
    tone: 'primary',
    title: '흡수식 냉동기 추기(진공)는 "주1회 30분"이 아닌 포화증기압표로 판정하세요',
    body: '추기탱크 진공은 가동 전 매일(≤4mmHg 확인) 실시하고, 본체 진공은 현재 증발기 냉매온도에 해당하는 포화증기압(예: 20℃→17.5mmHg)보다 마노미터 압력이 높을 때 그 차이만큼 불응축가스를 빼내는 것이 정석입니다. 작업 후 벨라스트 밸브 완전개방 20~30분 오일 건조 필수! 난방 고온 시 마노미터는 절대 열지 마세요.',
    basis: '푸른기술 고객사 유지관리자 기술교육 교재 p.48~54'
  },
  {
    id: 'tip_pureun_exp_bladder',
    category: 'field',
    tag: '푸른기술 현장실무 · 팽창탱크',
    tone: 'warn',
    title: '밀폐형 팽창탱크는 반드시 드레인 후 압력 측정 · 브라인 보충수는 상시 차단!',
    body: '배관 차단 후 물을 전량 드레인해야 실제 봉입가스 압력을 잴 수 있습니다(공조용 운전압력 90%, 급탕용 급수압력 동일, 급수압력탱크 70%). 압력이 0이면 재통수 후 공기주입구를 눌러 물이 나오면 블래더 파손! 지열·빙축열 브라인 팽창탱크는 급수 보충수밸브를 평상시 잠가두어야 누수 시 부동액 희석 동파를 막습니다.',
    basis: '푸른기술 고객사 유지관리자 기술교육 교재 p.102~104'
  },
  {
    id: 'tip_pureun_boiler',
    category: 'energy',
    tag: '푸른기술 현장실무 · 보일러',
    tone: 'ok',
    title: '보일러 연료비 절감: 이코노마이저 드레인 최소개방 · 급수÷가스 비율로 최적압력 찾기',
    body: '이코노마이저 응축수(pH 3~5) 중화장치 드레인밸브를 100% 열어두면 배기가스가 누출되므로 응축수만 배출될 정도로 최소 개방하세요. 증기보일러는 계절별 설정압력을 바꿔가며 [가스사용량÷급수공급량]이 최저인 압력을 찾는 것이 핵심이며, 연수기 이온교환수지 초기 높이를 마킹해 역세 유실을 막으세요.',
    basis: '푸른기술 고객사 유지관리자 기술교육 교재 p.8~23'
  },
  {
    id: 'tip_pureun_pump_fan',
    category: 'energy',
    tag: '푸른기술 현장실무 · 펌프/팬',
    tone: 'ok',
    title: '인버터 상사법칙(동력∝Hz³) · EOCR=설비 속도계 · V벨트 처짐 δ=0.016×C',
    body: '펌프·송풍기 회전수를 60Hz→45Hz로만 낮춰도 이론 소비동력이 42%까지 급감합니다(단, 최저 Hz 과소 설정 시 냉동기 저유량·말단 순환불량 주의). 병렬 장비 운전전류 차이는 유량/풍량 이상 신호이므로 EOCR에 정상 전류값을 표기해 두세요. V벨트는 신품 교체 2~3주 후 반드시 재장력 조정해야 합니다.',
    basis: '푸른기술 고객사 유지관리자 기술교육 교재 p.79~93'
  },
  {
    id: 'tip_pureun_ahu_freeze',
    category: 'field',
    tag: '푸른기술 현장실무 · 공조기',
    tone: 'warn',
    title: '공조기 동파 0건 비결: 외기댐퍼 밀폐 · 송풍기 지연개방 · 냉수코일 압축공기 퇴수',
    body: '공조기 동파의 1순위 원인은 정지 시 외기댐퍼 미밀폐와 냉수코일 잔수입니다. 송풍기 가동 후 외기댐퍼 지연개방, 보일러 정지 시 외기댐퍼 차단 인터록을 설정하고, 동절기 냉수코일은 압축공기로 완전 퇴수 후 드레인밸브를 열어두세요. 필터 차압계에 신품 초기정압·말기정압을 매직으로 표시해 두면 교체 시기가 명확해집니다.',
    basis: '푸른기술 고객사 유지관리자 기술교육 교재 p.64~67, 71~72'
  },
  {
    id: 'tip_pureun_energy_dp',
    category: 'energy',
    tag: '푸른기술 에너지절감',
    tone: 'ok',
    title: '차압조절밸브 과다 개방 주의 · 냉동기 냉수 상향 / 냉각수 하향 운전',
    body: '메인 헤더 차압조절밸브가 불필요하게 열려 있으면 펌프 동력이 낭비되고 말단 공조기 유량이 부족해집니다(인버터 제어 순환펌프에는 원칙적 불필요). 또한 여름 피크철을 제외하면 냉각수 온도는 낮추고 냉수 공급온도는 1~2℃ 높게 운전할수록 압축기 동력이 크게 절감됩니다.',
    basis: '푸른기술 고객사 유지관리자 기술교육 교재 p.119~122'
  },
  {
    id: 'tip_vendor_audit',
    category: 'audit',
    tag: '외주 보고서 검수 꿀팁',
    tone: 'warn',
    title: '외주 성능점검 보고서 검수 시 "계측기 화면만 찍은 사진"은 반드시 보완 요구하세요',
    body: '서울형 표준 매뉴얼상 계측기 숫자만 근접 촬영한 사진은 현장 실측 증빙으로 인정받기 어렵습니다. [점검자 + 대상 설비 + 계측값]이 함께 보이는 사진, 12개월 이내 계측기 교정성적서, 설계값 대조표, 특급 책임유지관리자 검토의견, 완료 후 30일 이내 MIS 제출 완료 확인서를 꼭 검수하세요.',
    basis: '서울형 기계설비 성능점검보고서 표준 매뉴얼 p.9~11, p.363 · 2026 개정법'
  }
];

/**
 * 현재 활성 현장(site)의 법령 준수 · 실무 관리 상태를 실시간 진단합니다.
 * - audit.checks는 기존 5개 핵심 항목 구조 유지(하위 호환)
 * - audit.agingSummary, audit.manualCompliance, audit.safetySummary, audit.vendorAuditSummary 추가 제공
 */
export function runSiteComplianceAudit(site, computeSiteRollup) {
  const rollup = computeSiteRollup(site);
  const blds = site.buildings || [];
  const equips = site.equipments || [];
  const appointment = evaluateStatutoryAppointment({
    totalFloorArea: rollup.totalFloorAreaSum || (blds[0] && blds[0].totalFloorArea),
    households: rollup.totalHouseholds ? `${rollup.totalHouseholds}세대` : (blds[0] && blds[0].households),
    mainUse: rollup.mainUseCombined || (blds[0] && blds[0].mainUse),
    subUse: blds[0] && blds[0].subUse
  });

  // 건물별 사용승인일 + 단지 규모 기반 성능점검 기준일 (고시 부칙 제3조 기존건축물 기준일 자동 반영)
  const siteScope = {
    area: appointment.area,
    households: appointment.households,
    isApt: appointment.isApt,
    mainUse: rollup.mainUseCombined || (blds[0] && blds[0].mainUse) || ''
  };
  const baselines = blds
    .map(b => ({ bName: b.name, base: computePerformanceBaseline(b.approvalDate, siteScope) }))
    .filter(x => x.base);
  baselines.sort((a, b) => a.base.daysLeft - b.base.daysLeft);
  const primaryBaseline = baselines[0] || null;

  // 현재 반기(상반기/하반기) 점검표 기록 누락 장비 확인
  const now = new Date();
  const curYear = now.getFullYear();
  const isFirstHalf = now.getMonth() + 1 <= 6;
  const curHalfKey = `${curYear}-${isFirstHalf ? '상반기' : '하반기'}`;
  const legacyHalfKey = `${curYear}-${isFirstHalf ? 'H1' : 'H2'}`;
  const halfStart = isFirstHalf ? `${curYear}-01-01` : `${curYear}-07-01`;
  let checkedThisHalf = 0;
  let overdueCount = 0;

  // 설비 내구연한(내용연수) 노후도 집계
  const bldApprMap = new Map(blds.map(b => [b.name, b.approvalDate || '']));
  let agingOverdueCount = 0;
  let agingReviewCount = 0;
  let agingKnownCount = 0;
  const agingItems = [];

  equips.forEach(e => {
    const savedChk = e.checklists && (e.checklists[curHalfKey] || e.checklists[legacyHalfKey]);
    const hasForm2 = Boolean(savedChk && Object.keys(savedChk.items || {}).length > 0);
    const hasLog = (e.logs || []).some(l => l.type === '점검' && String(l.date || '') >= halfStart);
    if (hasForm2 || hasLog) checkedThisHalf++;
    const dd = diffDays(e.nextCheckDate);
    if (dd !== null && dd < 0) overdueCount++;

    const ag = evaluateEquipmentAging(e, bldApprMap.get(e.building || '본관') || '', now);
    if (ag.known) {
      agingKnownCount++;
      if (ag.status === 'overdue') {
        agingOverdueCount++;
        agingItems.push({ id: e.id, name: e.name, ...ag });
      } else if (ag.status === 'review') {
        agingReviewCount++;
        agingItems.push({ id: e.id, name: e.name, ...ag });
      }
    }
  });

  const samplePlan = computePerformanceSamplePlan(equips);
  const manualCompliance = evaluateManualCompliance(site);
  const manualDoneCount = manualCompliance.checkedTotal;

  const safetyChecks = (site.safetyChecks && typeof site.safetyChecks === 'object') ? site.safetyChecks : {};
  const safetyDoneCount = FIELD_SAFETY_CHECKLIST.filter(it => Boolean(safetyChecks[it.id])).length;

  const vendorAuditChecks = (site.vendorAuditChecks && typeof site.vendorAuditChecks === 'object') ? site.vendorAuditChecks : {};
  const vendorAuditDoneCount = VENDOR_REPORT_AUDIT_ITEMS.filter(it => Boolean(vendorAuditChecks[it.id])).length;

  const agingText = agingKnownCount > 0
    ? ` · 노후도 진단(내용연수): 내구연한 도래 ${agingOverdueCount}대, 교체검토 ${agingReviewCount}대`
    : '';

  const checks = [
    {
      label: '유지관리자 선임등급 · 대상 판정 (시행규칙 [별표 1])',
      status: appointment.area > 0 || appointment.households > 0 ? 'ok' : 'warn',
      detail: appointment.managerGradeGuide
    },
    {
      label: '성능점검 기준일 · MIS 30일 전산제출 (고시 제11조 · 부칙 제3조)',
      status: primaryBaseline ? (primaryBaseline.base.daysLeft <= 30 ? 'warn' : 'ok') : 'warn',
      detail: primaryBaseline
        ? `[${primaryBaseline.bName}] ${primaryBaseline.base.ruleBasis} → 다음 기준일: ${primaryBaseline.base.nextBaselineDate} (D-${primaryBaseline.base.daysLeft} · 완료 후 30일 이내 MIS 전자제출)`
        : '건물별 사용승인일을 입력하면 신축(완공일)/기존건축물(부칙 제3조 8/9·4/18) 법정 기준일과 D-day가 자동 계산됩니다.'
    },
    {
      label: `반기 1회 유지관리 점검표 작성 (${curYear}년 ${isFirstHalf ? '상반기' : '하반기'} · 10년 보존)`,
      status: equips.length === 0 ? 'warn' : (checkedThisHalf === equips.length ? 'ok' : 'warn'),
      detail: equips.length === 0
        ? '등록된 장비가 없습니다. [별지 제1호서식] 대상 현황표에 관리 설비를 등록하세요.'
        : `전체 ${equips.length}대 중 ${checkedThisHalf}대 점검 기록됨 (${equips.length - checkedThisHalf}대 미기록${overdueCount > 0 ? ` · 기한초과 ${overdueCount}대` : ''})${agingText}`
    },
    {
      label: manualCompliance.isExistingExempt
        ? '유지관리지침서 구비 (고시 제6조 · 부칙 제2조 기존건축물 특례 적용)'
        : '유지관리지침서 6종 비치 확인 (고시 제6조)',
      status: manualCompliance.isCompliant ? 'ok' : 'warn',
      detail: manualCompliance.isExistingExempt
        ? `기존건축물(2021.08.09 이전) 특례 적용: 필수 2종(준공도면·운용매뉴얼) 중 ${manualCompliance.requiredDone}/${manualCompliance.requiredCount}종 구비 (나머지 4종 확인표·확인서는 특례 구비 간주)`
        : `6종 중 ${manualDoneCount}종 구비 확인 완료 (준공도서·운용매뉴얼·사용전확인표·성능/안전/사용적합확인서)`
    },
    {
      label: '외주 성능점검 수량산출 ([별표 2] 자동계산 · 발주/검수 참고)',
      status: samplePlan.rows.length > 0 ? 'ok' : 'gray',
      detail: samplePlan.rows.length > 0
        ? `등록 설비 ${samplePlan.totalRegisteredQty}대 중 법정 최소 산출: ${samplePlan.totalMinInspectCount}대/식${samplePlan.possibleExemptCount > 0 ? ` (소용량·예비·에어커튼 등 제외 후보 ${samplePlan.possibleExemptCount}대 반영)` : ''} · 보고서 검수 체크 ${vendorAuditDoneCount}/${VENDOR_REPORT_AUDIT_ITEMS.length}`
        : '장비를 등록하면 외주 성능점검 발주·검수용 법정 최소 수량(50%/20%/100%/동별 1식)이 자동 산출됩니다.'
    }
  ];

  return {
    appointment,
    primaryBaseline,
    checkedThisHalf,
    overdueCount,
    samplePlan,
    manualDoneCount,
    manualCompliance,
    agingSummary: {
      knownCount: agingKnownCount,
      overdueCount: agingOverdueCount,
      reviewCount: agingReviewCount,
      items: agingItems
    },
    safetySummary: {
      doneCount: safetyDoneCount,
      totalCount: FIELD_SAFETY_CHECKLIST.length
    },
    vendorAuditSummary: {
      doneCount: vendorAuditDoneCount,
      totalCount: VENDOR_REPORT_AUDIT_ITEMS.length
    },
    checks
  };
}

/**
 * [별표 2] 성능점검 수량산출 자동계산표 HTML 생성 (유지관리자의 발주·보고서 검수 참고용)
 */
export function renderPerformanceSampleTableHtml(equipments = []) {
  const plan = computePerformanceSamplePlan(equipments);
  if (!plan.rows.length) {
    return `<div class="drive-status-box">등록된 장비가 없어 수량산출 표를 계산할 수 없습니다. 장비를 먼저 등록해 주세요.</div>`;
  }
  return `
    <div style="overflow-x:auto;">
      <table class="form-tbl">
        <thead>
          <tr>
            <th>분류</th>
            <th>점검대상 설비</th>
            <th style="width:66px;">등록수량</th>
            <th style="width:74px;">제외후보</th>
            <th>법정 산출기준 ([별표 2])</th>
            <th style="width:122px;">최소 점검수량</th>
            <th>세부 기준 · 제외항목</th>
          </tr>
        </thead>
        <tbody>
          ${plan.rows.map(r => `
            <tr>
              <td class="c">${escapeHtml(r.group)}</td>
              <td><strong>${escapeHtml(r.name)}</strong></td>
              <td class="c">${r.totalQty}</td>
              <td class="c">${r.exemptSuspect > 0 ? `<span class="badge badge-warn">${r.exemptSuspect}</span>` : '-'}</td>
              <td>${escapeHtml(r.label)}</td>
              <td class="c"><strong style="color:var(--primary);">${escapeHtml(r.minInspectText)}</strong></td>
              <td style="font-size:11.5px;color:var(--text-sub);">${escapeHtml(r.note)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <div class="field-hint" style="margin-top:8px;line-height:1.6;">
      ※ <strong>[별표 2] 실무 산출 핵심 (국토부 유권해석 · 서울형 표준 매뉴얼):</strong>
      ① 비율 산출 시 <strong>소수점 올림</strong> 원칙 (예: 20.6대 → 21대).
      ② 부분점검(50%·20%) 설비는 누락 없도록 <strong>매년 점검 대상을 순환 변경</strong>.
      ③ 단독 설비(1대)와 냉·난방 겸용 <strong>흡수식 냉온수기·겸용 축열조는 매년 점검</strong>.
      ④ 1식 설비는 원칙적으로 <strong>건축물 1개동당 1식</strong>, 공동주택 <strong>전용부분은 제외</strong>.
      ⑤ 고장·장기 미사용 설비는 현황표에는 포함하되 성능점검은 제외.
    </div>
  `;
}
