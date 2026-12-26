// 국가법령정보센터 공식 MCP(law.go.kr/lawmcp) 원문 검증 기반 법령 준수·실무 TIP 엔진
// 기준 법령:
//  - 「기계설비법」 (법률 제21813호, 2026.6.16. 일부개정, 2026.12.17. 시행)
//  - 「기계설비법 시행령」 (대통령령 제36259호, 2026.4.14. 일부개정, 2026.6.1. 시행)
//  - 「기계설비법 시행규칙」 (국토교통부령 제1579호, 2026.4.16. 일부개정, 2026.6.1. 시행)
//  - 「기계설비 유지관리기준」 (국토교통부고시 제2023-695호, 2023.11.29. 시행)

import { CAT_LABEL } from './constants.js';
import { diffDays, escapeHtml } from './utils.js';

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
  }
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
      households: hh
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
    return { isTarget, perfStatus, perfTone, grade, assistantRequired, managerGradeGuide, basis, area: Number.isNaN(area) ? 0 : area, households: hh };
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
      managerGradeGuide = '연면적 1만㎡ 미만 건축물입니다. 단, 영 제14조제1항제3호(시특법 시설물·학교·지하역사·지하도상가·공공청사 등) 해당 여부는 별도 확인하세요.';
    }
  }

  return {
    isTarget, perfStatus, perfTone, grade, assistantRequired,
    managerGradeGuide, basis, area: Number.isNaN(area) ? 0 : area, households: hh
  };
}

/**
 * 「기계설비 유지관리기준」 제11조제1항: 건축물 완공일(사용승인일) 기준 매년 성능점검 기준일 계산
 */
export function computePerformanceBaseline(approvalDateStr) {
  const m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(String(approvalDateStr || '').trim());
  if (!m) return null;
  const apprYear = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const dd = parseInt(m[3], 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;

  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let targetYear = Math.max(now.getFullYear(), apprYear + 1);
  let target = new Date(targetYear, mm - 1, dd);
  if (target < todayMid) {
    targetYear += 1;
    target = new Date(targetYear, mm - 1, dd);
  }
  const iso = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
  const daysLeft = Math.round((target - todayMid) / 86400000);
  return {
    approvalDate: `${apprYear}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`,
    nextBaselineDate: iso,
    monthDayLabel: `매년 ${mm}월 ${dd}일`,
    daysLeft
  };
}

/**
 * 「기계설비 유지관리기준」 [별표 2] 기계설비 성능점검 수량산출 기준 (제7조제2항 관련)
 */
export const PERF_SAMPLE_RULES = [
  { key: 'CHL', group: '열원·냉난방', name: '냉동기', codes: ['CHL', 'CHL_ABS', 'CHL_CH', 'CHL_AIR'], mode: 'ratio', ratio: 0.5, label: '전체 수량의 50% 이상', note: '헤더 포함 · 냉방/난방 격년제' },
  { key: 'CT',  group: '열원·냉난방', name: '냉각탑', codes: ['CT'], mode: 'ratio', ratio: 0.5, label: '전체 수량의 50% 이상', note: '점검대상 냉동기와 연계된 냉각탑에 한함' },
  { key: 'TES', group: '열원·냉난방', name: '축열조', codes: ['TES'], mode: 'all', ratio: 1.0, label: '전체 수량 (100%)', note: '축열량·방열량 효율 점검 포함' },
  { key: 'BOI', group: '열원·냉난방', name: '보일러', codes: ['BOI'], mode: 'ratio', ratio: 0.5, label: '전체 수량의 50% 이상', note: '헤더 포함 · 난방용량 42kW 이하 제외', exemptKw: 42 },
  { key: 'HX',  group: '열원·냉난방', name: '열교환기', codes: ['HX'], mode: 'ratio', ratio: 0.5, label: '전체 수량의 50% 이상', note: '1·2차측 온도·압력·열교환 효율' },
  { key: 'EXP', group: '열원·냉난방', name: '팽창탱크', codes: ['EXP'], mode: 'all', ratio: 1.0, label: '전체 수량 (100%)', note: '냉·난방, 급탕 팽창탱크 포함' },
  { key: 'PMP', group: '열원/급수',   name: '펌프 (냉·난방·급수)', codes: ['HPM', 'PMP'], mode: 'ratio', ratio: 0.2, label: '전체 수량의 20% 이상', note: '예비펌프 및 모터동력 0.75kW 이하 제외', exemptKw: 0.75 },
  { key: 'REN', group: '열원·냉난방', name: '신재생에너지', codes: ['REN_GEO', 'REN_SOL', 'REN_FC'], mode: 'all', ratio: 1.0, label: '전체 수량 (100%)', note: '지열·태양열·연료전지 등' },
  { key: 'PAC', group: '열원·냉난방', name: '패키지 에어컨', codes: ['PAC'], mode: 'ratio', ratio: 0.2, label: '전체 수량의 20% 이상', note: '실외기 기준 냉·난방용량 7.3kW 이하 제외 · 내부 필터 포함', exemptKw: 7.3 },
  { key: 'CRAC',group: '열원·냉난방', name: '항온항습기', codes: ['CRAC'], mode: 'ratio', ratio: 0.2, label: '전체 수량의 20% 이상', note: '내부 필터 포함' },
  { key: 'AHU', group: '공기조화',   name: '공기조화기 (AHU)', codes: ['AHU'], mode: 'ratio', ratio: 0.2, label: '전체 수량의 20% 이상', note: '송풍기·내부 필터 포함' },
  { key: 'FCU', group: '공기조화',   name: '팬코일유닛 (FCU)', codes: ['FCU'], mode: 'ratio', ratio: 0.2, label: '전체 수량의 20% 이상', note: '유니트 기준 · 내부 필터 포함' },
  { key: 'FAN', group: '환기설비',   name: '환기설비 (송풍기 등)', codes: ['FAN'], mode: 'ratio', ratio: 0.2, label: '전체 수량의 20% 이상', note: '모터동력 0.75kW 이하 및 벽부형 송풍기 제외', exemptKw: 0.75 },
  { key: 'FLT', group: '환기설비',   name: '필터설비', codes: ['FLT'], mode: 'all', ratio: 1.0, label: '전체 수량 (100%)', note: '필터유닛·냄새제거·특수목적 필터 포함' },
  { key: 'SAN', group: '위생·급수',  name: '위생기구설비', codes: ['SAN'], mode: 'lot', ratio: 1, label: '1식', note: '대표 계통·기구 표본 점검' },
  { key: 'HWT', group: '급수·급탕',  name: '급탕탱크·고저수조', codes: ['HWT', 'TNK'], mode: 'lot', ratio: 1, label: '1식', note: '저수조·급탕탱크 상태 점검' },
  { key: 'DRN', group: '오·배수',    name: '오·배수 통기·우수배수', codes: ['DRN'], mode: 'lot', ratio: 1, label: '1식', note: '배수펌프 포함 (0.75kW 이하 제외)', exemptKw: 0.75 },
  { key: 'SEW', group: '오수정화',   name: '오수정화·물재이용', codes: ['SEW', 'WRS'], mode: 'lot', ratio: 1, label: '1식', note: '정화조·중수도·빗물이용' },
  { key: 'VLV', group: '배관·덕트',  name: '배관·덕트·보온설비', codes: ['VLV', 'DCT', 'INS'], mode: 'lot', ratio: 1, label: '1식', note: 'VAV/CAV, 동파방지 발열선 포함' },
  { key: 'BAS', group: '제어·방진',  name: '자동제어·방음·방진·내진', codes: ['BAS', 'BAS_CC', 'NVQ'], mode: 'lot', ratio: 1, label: '1식', note: '중앙감시반·BEMS·원격검침·기계실·공조실 포함' }
];

function extractKwValue(str) {
  const m = /(\d+(?:\.\d+)?)\s*kw/i.exec(String(str || ''));
  return m ? parseFloat(m[1]) : null;
}

/**
 * 등록된 장비 목록을 기반으로 [별표 2] 성능점검 최소 점검수량을 자동 계산합니다.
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
    matched.forEach(e => {
      const q = Math.max(1, Number(e.qty) || 1);
      totalQty += q;
      const hay = `${e.capacity || ''} ${e.power || ''} ${e.name || ''} ${e.ref || ''}`;
      if (rule.exemptKw) {
        const kw = extractKwValue(hay);
        if (kw !== null && kw <= rule.exemptKw) exemptSuspect += q;
      }
      if (rule.key === 'PMP' && /예비|standby|backup/i.test(hay)) exemptSuspect += q;
      if (rule.key === 'FAN' && /벽부형|벽걸이/i.test(hay)) exemptSuspect += q;
    });
    const effectiveQty = Math.max(0, totalQty - exemptSuspect);
    let minInspect = 0;
    let minInspectText = '';
    if (rule.mode === 'lot') {
      minInspect = 1;
      minInspectText = '1식';
    } else if (effectiveQty === 0) {
      minInspect = 0;
      minInspectText = '0대 (제외기준 확인)';
    } else if (effectiveQty === 1) {
      // [별표 2] 주석 2: 점검대상 기계설비가 1대인 경우 비율 무관 매년 점검
      minInspect = 1;
      minInspectText = '1대 (단독설비 매년)';
    } else {
      minInspect = Math.max(1, Math.ceil(effectiveQty * rule.ratio));
      minInspectText = `${minInspect}대 이상`;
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
 * 설비 분류(별표 1 코드)별 실무자 맞춤 법령 TIP
 */
export const CATEGORY_STATUTORY_TIPS = {
  CHL:     { title: '냉동기 법령 TIP', text: '성능점검 수량은 전체의 50% 이상(헤더 포함)이며 냉방·난방 설비 격년제로 실시합니다. 해당 연도에 「고압가스안전관리법」 제16조 검사를 받았다면 해당 항목 성능점검이 면제됩니다(검사서 결과보고서 첨부 · 고시 제11조제5항).', basis: '고시 제7조제2항 · 제11조제5항 · [별표 2]' },
  CHL_ABS: { title: '흡수식 냉동기 법령 TIP', text: '성능점검 수량은 50% 이상(1대뿐이면 매년 점검)입니다. 연계된 냉각탑도 50% 이상 함께 산출해야 하며, 고압가스법 검사 이력이 있으면 중복 항목은 면제 가능합니다.', basis: '고시 제11조제5항 · [별표 2]' },
  CHL_CH:  { title: '흡수식 냉온수기 법령 TIP', text: '냉방·난방 겸용 설비는 열원 성능점검 시 냉방·난방 구분 격년제 계획에 맞춰 점검하며, 에너지이용합리화법(제39조)·고압가스법(제16조) 검사서 첨부 시 해당 항목 성능점검이 인정됩니다.', basis: '고시 제7조제2항 · 제11조제5항' },
  CHL_AIR: { title: '공랭식 냉동기 법령 TIP', text: '전체 수량의 50% 이상(1대이면 매년)이 성능점검 대상이며, 냉방·난방 격년제 및 2년 주기 순환 점검으로 누락 설비가 없도록 관리해야 합니다.', basis: '고시 [별표 2] 주석 2' },
  CT:      { title: '냉각탑 법령 TIP', text: '성능점검 수량은 "점검대상 냉동기와 연계된 냉각탑"의 50% 이상입니다. 레지오넬라 예방을 위한 수조 청소·살수노즐 점검 이력을 타임라인에 남겨두면 위생 점검 대응에도 유리합니다.', basis: '고시 [별표 2]' },
  TES:     { title: '축열조 법령 TIP', text: '축열조는 비율 산출 없이 전체 수량(100%)이 성능점검 대상이며, 축열량 및 방열량에 대한 효율 점검이 포함됩니다.', basis: '고시 [별표 2]' },
  BOI:     { title: '보일러 법령 TIP', text: '난방용량 42kW 이하 보일러는 성능점검 수량에서 제외됩니다(헤더 포함 50% 이상 산출). 해당 연도에 「에너지이용합리화법」 제39조(검사대상기기 검사)를 받았다면 검사서 첨부로 해당 항목 성능점검이 면제됩니다!', basis: '고시 제11조제5항 · [별표 2]' },
  HX:      { title: '열교환기 법령 TIP', text: '전체 수량의 50% 이상(1대이면 매년)이 성능점검 대상입니다. [별지 제1호서식]에 1·2차측 설계 입출구 온도·유량을 입력해 두면 성능점검 시 설계값 대조(별표 3)가 매우 정확해집니다.', basis: '고시 [별표 2] · [별표 3]' },
  EXP:     { title: '팽창탱크 법령 TIP', text: '냉·난방뿐 아니라 급탕용 팽창탱크도 포함해 전체 수량(100%)이 성능점검 대상입니다. 봉입압력과 안전밸브 작동 상태를 반기 점검표에 기록하세요.', basis: '고시 [별표 2]' },
  HPM:     { title: '냉·난방 순환펌프 법령 TIP', text: '전체 수량의 20% 이상이 성능점검 대상이지만, 예비펌프와 모터동력 0.75kW 이하 소형 펌프는 수량 산출에서 제외됩니다(단, 현황표에는 기재 권장).', basis: '고시 [별표 2]' },
  PMP:     { title: '급수펌프 법령 TIP', text: '예비펌프 및 모터동력 0.75kW 이하 펌프는 성능점검 수량 산출에서 제외됩니다(대상 펌프의 20% 이상, 1대이면 매년 점검). 교번운전·메커니컬 씰 교체 주기를 함께 관리하세요.', basis: '고시 [별표 2]' },
  REN_GEO: { title: '신재생(지열) 법령 TIP', text: '신재생에너지 설비는 전체 수량(100%)이 성능점검 대상입니다. 지중열교환기 순환수 온도·유량 설계값을 현황표에 기입해 두세요.', basis: '고시 [별표 2]' },
  REN_SOL: { title: '신재생(태양열) 법령 TIP', text: '신재생에너지 설비는 전체 수량(100%)이 성능점검 대상입니다. 집열판 오염·보온 상태와 순환펌프 연동을 반기마다 기록하세요.', basis: '고시 [별표 2]' },
  REN_FC:  { title: '신재생(연료전지) 법령 TIP', text: '전체 수량(100%)이 성능점검 대상입니다. 가스·CO 감지기 연동과 연도 기밀 점검을 유지관리 기록에 빠짐없이 남기세요.', basis: '고시 [별표 2]' },
  PAC:     { title: '패키지 에어컨(EHP·GHP) 법령 TIP', text: '실외기 기준 냉·난방용량 7.3kW 이하 기기는 성능점검 대상에서 제외됩니다! 대상 수량의 20% 이상(내부 필터 포함)을 매년 순환 점검하세요.', basis: '고시 [별표 2]' },
  CRAC:    { title: '항온항습기 법령 TIP', text: '전체 수량의 20% 이상(내부 필터 포함, 1대이면 매년)이 성능점검 대상입니다. 가습기 스케일과 누수감지센서 점검 이력을 남겨두세요.', basis: '고시 [별표 2]' },
  AHU:     { title: '공기조화기(AHU) 법령 TIP', text: '전체 수량의 20% 이상(송풍기·내부 필터 포함, 1대이면 매년)이 성능점검 대상입니다. 설계 풍량·정압을 [별지 제1호]에 입력해 두면 [별표 3] 설계값 대조가 바로 가능합니다.', basis: '고시 [별표 2] · [별표 3]' },
  FCU:     { title: '팬코일유닛(FCU) 법령 TIP', text: '유니트 기준 전체 수량의 20% 이상(내부 필터 포함)을 매년 대상을 바꿔가며 누락 없이 순환 점검해야 합니다.', basis: '고시 [별표 2] 주석 2' },
  FAN:     { title: '환기설비(송풍기) 법령 TIP', text: '모터동력 0.75kW 이하 송풍기와 벽부형 송풍기는 성능점검 수량 산출에서 제외됩니다! 대상 설비의 20% 이상을 매년 순환 점검하세요.', basis: '고시 [별표 2]' },
  FLT:     { title: '필터설비 법령 TIP', text: '별도 설치된 필터유닛·냄새제거필터·특수목적필터는 전체 수량(100%)이 성능점검 대상입니다. 부속 교체 D-day와 차압 측정값을 함께 관리하세요.', basis: '고시 [별표 2]' },
  SAN:     { title: '위생기구설비 법령 TIP', text: '성능점검 수량은 "1식"으로 산정합니다. 반기 1회 이상 유지관리 점검표([별지 제2호])를 작성해 10년간 보존하세요.', basis: '고시 제9조 · [별표 2]' },
  HWT:     { title: '급탕탱크(저탕조) 법령 TIP', text: '급수·급탕설비 1식으로 점검하며(0.75kW 이하 부속펌프 제외), 급탕 온도 유지(레지오넬라 예방)와 안전밸브 작동 여부를 반기마다 기록하세요.', basis: '고시 제9조 · [별표 2]' },
  TNK:     { title: '고·저수조 법령 TIP', text: '반기 1회 유지관리 점검과 별개로 수도법상 반기 1회 저수조 청소·수질검사 주기를 부속/이력 타임라인에 등록해 두면 누락을 막을 수 있습니다.', basis: '고시 제9조 · [별표 2]' },
  DRN:     { title: '오·배수·우수설비 법령 TIP', text: '배수펌프(0.75kW 이하 제외)를 포함해 1식으로 산정합니다. 장마철 전 집수정 레벨스위치·만수위 경보·체크밸브 점검 기록이 핵심입니다.', basis: '고시 [별표 2]' },
  SEW:     { title: '오수정화설비 법령 TIP', text: '성능점검 1식 대상입니다. 블로어 운전 상태·맨홀 안전관리·내부 청소 주기를 함께 기록해 두세요.', basis: '고시 [별표 2]' },
  WRS:     { title: '물 재이용설비 법령 TIP', text: '중수도·빗물이용설비 1식 대상입니다. 음용금지 표지 및 배관 오접 방지 확인을 반기 점검표에 남기세요.', basis: '고시 [별표 2]' },
  VLV:     { title: '배관 및 부속기기 법령 TIP', text: '배관설비 1식 대상입니다. 배관 내부 상태 확인을 위해 천공 등이 수반되는 경우에는 성능점검 비용을 별도 산출하도록 규정되어 있습니다.', basis: '고시 [별표 2] 주석 1' },
  DCT:     { title: '덕트설비 법령 TIP', text: '덕트설비 1식에는 VAV·CAV 유닛이 포함됩니다. 방화댐퍼(FD) 연동 및 행거 고정 상태를 반기마다 확인하세요.', basis: '고시 [별표 2]' },
  INS:     { title: '보온설비 법령 TIP', text: '보온설비 1식에는 "동파방지 발열선(열선) 시스템"이 포함됩니다! 동절기 전 발열선 절연·온도센서 점검 이력을 꼭 남겨두세요.', basis: '고시 [별표 2]' },
  BAS:     { title: '자동제어설비 법령 TIP', text: '자동제어설비 1식에는 중앙감시반·기계실·공조실 제어반이 포함됩니다. 통신 상태와 밸브/댐퍼 연동 기록을 유지하세요.', basis: '고시 [별표 2]' },
  BAS_CC:  { title: '중앙감시반 법령 TIP', text: '별지 제2호서식 28쪽(중앙감시반)은 일일·주간·월간·분기·반기별 관제점검표를 지원합니다. BEMS·원격검침 시스템도 함께 확인하세요.', basis: '고시 [별표 2] · [별지 제2호]' },
  NVQ:     { title: '방음·방진·내진설비 법령 TIP', text: '방음·방진·내진설비 1식에는 중앙감시반·BEMS·기계실·공조실의 방진가대·내진 버팀대·앵커볼트 점검이 포함됩니다.', basis: '고시 [별표 2]' },
  ETC:     { title: '기타 기계설비 법령 TIP', text: '고시 제7조제1항에 따라 [별표 1] 대상 외에 추가 관리가 필요한 설비도 유지관리 계획에 포함하여 관리할 수 있습니다. 고장·장기 미사용 설비도 현황표에는 포함하되 성능점검은 제외합니다.', basis: '고시 제7조제1항 · [별표 2] 주석 3' }
};

export function getEquipmentStatutoryTip(catCode) {
  return CATEGORY_STATUTORY_TIPS[catCode] || CATEGORY_STATUTORY_TIPS.ETC;
}

/**
 * 유지관리지침서 6종 구비 자가체크 항목 (「기계설비 유지관리기준」 제6조)
 */
export const MANUAL_CHECKLIST_ITEMS = [
  { id: 'm1', label: '기계설비 준공도서 (준공도면 · 시방서 · 부하 및 장비선정 계산서)' },
  { id: 'm2', label: '기계설비 시스템 운용 매뉴얼 (제조사 검사서 또는 성적서 포함)' },
  { id: 'm3', label: '기계설비 사용 전 확인표 (「기계설비 기술기준」 별지 제3호서식)' },
  { id: 'm4', label: '기계설비 성능확인서 (「기계설비 기술기준」 별지 제4호서식)' },
  { id: 'm5', label: '기계설비 안전확인서 (「기계설비 기술기준」 별지 제5호서식)' },
  { id: 'm6', label: '기계설비 사용적합 확인서 (「기계설비 기술기준」 별지 제6호서식)' }
];

/**
 * 「기계설비 유지관리기준」 [별표 3] 성능점검 시 검토사항
 */
export const PERF_REVIEW_ITEMS = [
  { group: '1. 기계설비 시스템 검토', items: ['유지관리지침서의 적정성', '기계설비 시스템의 작동 상태', '점검대상 현황표([별지 제1호]) 상의 설계값과 측정값 일치 여부'] },
  { group: '2. 성능개선 계획 수립', items: ['기계설비의 내구연수에 따른 노후도', '성능점검표([별지 제3호])에 따른 부적합 및 개선사항', '성능개선 필요성 및 연도별 세부개선계획'] },
  { group: '3. 에너지사용량 검토', items: ['냉난방설비 등 분류별 에너지 사용량', '효율적인 에너지 사용을 위한 설비 운용 방법'] }
];

/**
 * 대시보드·실무자용 핵심 법령 TIP 목록 (2026.12.17 시행 최신 법령 및 공식 유권해석 반영)
 */
export const PRACTICAL_LAW_TIPS = [
  {
    id: 'tip_2026_amend',
    tag: '2026.12.17 시행 개정법',
    tone: 'primary',
    title: '유지관리(제16조의2)와 성능점검(제17조) 분리 · 개선명령 벌칙 신설',
    body: '개정 「기계설비법」(제21813호) 시행으로 일상 유지관리 기록(제16조의2)과 성능점검 기록(제17조)이 명확히 분리되었습니다. 성능점검 결과 부적합에 대한 지자체 개선명령을 이행하지 않으면 1년 이하 징역 또는 1천만원 이하 벌금(제28조제1호의2), 이행결과 미보고 시 500만원 이하 과태료가 부과됩니다.',
    basis: '기계설비법 제16조의2 · 제17조 · 제28조 · 제30조'
  },
  {
    id: 'tip_10yr_retention',
    tag: '기록 보존 의무',
    tone: 'warn',
    title: '유지관리·성능점검 기록은 반드시 10년간 보존해야 합니다',
    body: '반기 1회 이상 작성하는 유지관리 점검표([별지 제2호])와 매년 실시하는 성능점검 기록([별지 제3·4호])은 10년간 보존 의무가 있습니다(미작성·미보존 시 1차 300만 / 2차 400만 / 3차 500만원 과태료). 반희설비의 Google Drive 동기화 또는 JSON 백업을 활용해 10년 이력을 안전하게 보관하세요.',
    basis: '기계설비법 제16조의2 · 제17조 · 시행령 제14조제2항 · [별표 10]'
  },
  {
    id: 'tip_duplicate_exempt',
    tag: '비용 절감 꿀팁',
    tone: 'ok',
    title: '보일러·냉동기 법정검사를 받았다면 성능점검 항목이 면제됩니다',
    body: '해당 연도에 「에너지이용합리화법」 제39조(보일러·압력용기 검사) 또는 「고압가스안전관리법」 제16조(냉동기 특정설비 검사)를 받았다면 해당 항목의 기계설비 성능점검을 받은 것으로 인정됩니다. 성능점검 결과보고서([별지 제4호])에 검사 결과를 꼭 첨부하세요.',
    basis: '기계설비 유지관리기준 제11조제5항'
  },
  {
    id: 'tip_unused_equip',
    tag: '현황표 작성 TIP',
    tone: 'primary',
    title: '고장·장기 미사용 설비도 현황표에는 포함하되 성능점검은 제외합니다',
    body: '고장 등으로 장기간 사용하지 않는 기계설비라도 [별지 제1호서식] 대상 현황표에는 빠짐없이 기재해야 하며, 성능점검 대상에서만 제외(성능점검 대상 여부: 비대상)하시면 됩니다.',
    basis: '기계설비 유지관리기준 [별표 2] 주석 3 (2023.11.29 개정)'
  },
  {
    id: 'tip_report_30days',
    tag: '선임·해임 기한',
    tone: 'warn',
    title: '유지관리자 선임·해임·변경 신고는 30일 이내 필수',
    body: '신축 완공일·위탁 종료일·해임일로부터 30일 이내에 신규 선임 및 지자체(시장·군수·구청장) 신고를 마쳐야 합니다. 지연 신고 시 1개월 미만 30만원, 1~3개월 50만원, 3개월 이상 70만원, 거짓 신고 시 100만원 과태료가 부과됩니다.',
    basis: '기계설비법 제19조 · 시행규칙 제8조 · 제8조의2 · 시행령 [별표 10]'
  },
  {
    id: 'tip_edu_2026',
    tag: '2026 교육 개정',
    tone: 'ok',
    title: '유지관리교육(신규 6개월·보수 3년) + 신설 등급조정교육(보수교육 대체 인정)',
    body: '최초 선임 후 6개월 이내 신규교육, 이후 3년마다(기준일 3개월 이내) 보수교육(총 21시간 이상)을 이수해야 하며, 2026.6.1 신설된 등급조정교육을 이수하면 해당 연도 보수교육을 받은 것으로 인정됩니다. 정당한 사유 없이 2회 미이수 시 해임 대상입니다.',
    basis: '기계설비법 제20조 · 시행령 제15조제1항 · [별표 6] (2026.6.1 시행)'
  },
  {
    id: 'tip_temp_2027',
    tag: '임시 유지관리자 유예 연장',
    tone: 'primary',
    title: '기존 건축물 임시 유지관리자 선임 인정 기간이 2027.4.17까지 연장되었습니다',
    body: '2026.6.1 시행 개정 시행규칙(제1579호)으로 기존 건축물에서 업무를 수행하던 임시 유지관리자의 자격 인정 기간이 2026.4.17에서 2027.4.17까지 1년 연장되었습니다. 기한 전 등급조정교육·경력신고를 미리 준비하세요.',
    basis: '기계설비법 시행규칙(국토교통부령 제1579호, 2026.6.1 시행)'
  },
  {
    id: 'tip_concurrent_ban',
    tag: '최신 법제처 해석 (26-0646)',
    tone: 'warn',
    title: '초고층·지하연계 복합건축물 총괄재난관리자는 기계설비유지관리자 겸직 불가',
    body: '2026.12.17 법제처 법령해석(안건번호 26-0646)에 따라 기계설비유지관리자는 초고층재난관리법상 겸직이 금지되는 "다른 법령에 따른 안전관리자"에 해당합니다. 초고층·지하연계 복합건축물에서는 총괄재난관리자와 겸직하지 않도록 주의하세요.',
    basis: '법제처 법령해석례 26-0646 (2026.12.17)'
  },
  {
    id: 'tip_adjacent_sum',
    tag: '다중 건물 단지 TIP',
    tone: 'primary',
    title: '동일 대지·연접 대지에 건물이 여러 동이면 연면적·세대수를 합산합니다',
    body: '관리 권원이 동일한 관리주체가 동일 대지 또는 연접한 2개 이상 대지에 여러 동을 관리하는 경우, 동별 면적이 아니라 합산 연면적·세대수 기준으로 유지관리자 등급을 선임해야 합니다. 반희설비의 [건물 · 도면 관리]에서 동별 연면적을 입력하면 합산 등급이 자동 계산됩니다.',
    basis: '기계설비법 시행규칙 [별표 1] 비고 2'
  }
];

/**
 * 현재 활성 현장(site)의 법령 준수 상태를 실시간 진단합니다.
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

  // 가장 이른 사용승인일 기준 성능점검 기준일 계산
  const baselines = blds
    .map(b => ({ bName: b.name, base: computePerformanceBaseline(b.approvalDate) }))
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
  equips.forEach(e => {
    const savedChk = e.checklists && (e.checklists[curHalfKey] || e.checklists[legacyHalfKey]);
    const hasForm2 = Boolean(savedChk && Object.keys(savedChk.items || {}).length > 0);
    const hasLog = (e.logs || []).some(l => l.type === '점검' && String(l.date || '') >= halfStart);
    if (hasForm2 || hasLog) checkedThisHalf++;
    const dd = diffDays(e.nextCheckDate);
    if (dd !== null && dd < 0) overdueCount++;
  });

  const samplePlan = computePerformanceSamplePlan(equips);
  const manualChecks = (site.manualChecks && typeof site.manualChecks === 'object') ? site.manualChecks : {};
  const manualDoneCount = MANUAL_CHECKLIST_ITEMS.filter(it => Boolean(manualChecks[it.id])).length;

  const checks = [
    {
      label: '유지관리자 선임등급 · 대상 판정 (시행규칙 [별표 1])',
      status: appointment.area > 0 || appointment.households > 0 ? 'ok' : 'warn',
      detail: appointment.managerGradeGuide
    },
    {
      label: '성능점검 기준일 관리 (고시 제11조제1항 · 완공일 기준 매년)',
      status: primaryBaseline ? (primaryBaseline.base.daysLeft <= 30 ? 'warn' : 'ok') : 'warn',
      detail: primaryBaseline
        ? `[${primaryBaseline.bName}] 사용승인일(${primaryBaseline.base.approvalDate}) 기준 다음 성능점검 기준일: ${primaryBaseline.base.nextBaselineDate} (D-${primaryBaseline.base.daysLeft})`
        : '건물별 사용승인일을 입력하면 매년 성능점검 법정 기준일과 D-day가 자동 계산됩니다.'
    },
    {
      label: `반기 1회 유지관리 점검표 작성 (${curYear}년 ${now.getMonth() + 1 <= 6 ? '상반기' : '하반기'} · 고시 제9조)`,
      status: equips.length === 0 ? 'warn' : (checkedThisHalf === equips.length ? 'ok' : 'warn'),
      detail: equips.length === 0
        ? '등록된 장비가 없습니다. [별지 제1호서식] 대상 현황표에 관리 설비를 등록하세요.'
        : `전체 ${equips.length}대 중 ${checkedThisHalf}대 점검 기록됨 (${equips.length - checkedThisHalf}대 미기록${overdueCount > 0 ? ` · 기한초과 ${overdueCount}대` : ''})`
    },
    {
      label: '유지관리지침서 6종 비치 확인 (고시 제6조)',
      status: manualDoneCount === MANUAL_CHECKLIST_ITEMS.length ? 'ok' : 'warn',
      detail: `6종 중 ${manualDoneCount}종 구비 확인 완료 (준공도서·운용매뉴얼·사용전확인표·성능/안전/사용적합확인서)`
    },
    {
      label: '성능점검 수량산출 ([별표 2] 자동계산)',
      status: samplePlan.rows.length > 0 ? 'ok' : 'gray',
      detail: samplePlan.rows.length > 0
        ? `등록 설비 ${samplePlan.totalRegisteredQty}대 중 법정 최소 성능점검 산출: ${samplePlan.totalMinInspectCount}대/식${samplePlan.possibleExemptCount > 0 ? ` (소용량·예비 제외 후보 ${samplePlan.possibleExemptCount}대 포함)` : ''}`
        : '장비를 등록하면 설비별 성능점검 최소 수량(50%/20%/100%/1식)이 자동 산출됩니다.'
    }
  ];

  return { appointment, primaryBaseline, checkedThisHalf, overdueCount, samplePlan, manualDoneCount, checks };
}

/**
 * [별표 2] 성능점검 수량산출 자동계산표 HTML 생성 (법정 서식 탭 및 법령 모달 공용)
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
            <th style="width:112px;">최소 점검수량</th>
            <th>비고 · 제외기준</th>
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
    <div class="field-hint" style="margin-top:8px;line-height:1.55;">
      ※ <strong>[별표 2] 핵심 규정:</strong> ① 전체 수량을 점검하지 않는 설비는 누락 없도록 <strong>매년 점검 대상을 다르게 순환 선정</strong>해야 합니다. ② 단독 설비(1대)는 비율과 무관하게 <strong>매년 점검</strong>합니다. ③ 고장 등으로 장기간 미사용 설비도 현황표에는 포함하되 성능점검은 실시하지 않습니다.
    </div>
  `;
}
