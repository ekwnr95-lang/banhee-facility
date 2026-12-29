import { CAT_LABEL } from './constants.js';
import { dateISO, sortLogs } from './utils.js';
import { ensureBuildingInSite } from './storage.js';
import { ensureInventorySpec, buildInventorySpecFromValues, countFilledInventorySpec } from './spec-editor.js';

/**
 * 위치 편의 접두사(건물-층) 정규화
 */
export function buildLocationPrefix(building, floor) {
  const b = String(building || '본관').trim().replace(/\s+/g, '') || '본관';
  const f = String(floor || 'B1').trim().replace(/\s+/g, '').toUpperCase() || 'B1';
  return `${b}-${f}`;
}

/**
 * 장비번호 접두사(건물-층-분류-) 정규화
 */
export function buildCodePrefix(building, floor, cat) {
  const loc = buildLocationPrefix(building, floor);
  const c = String(cat || 'PMP').trim().toUpperCase() || 'PMP';
  return `${loc}-${c}-`;
}

/**
 * 장비번호를 위치 편의 접두사(건물-층)와 현장 전체 고유번호(분류-순번, 예: CRAC-01, PMP-01, HX-01)로 분해합니다.
 * - 동일 건물·층·분류·순번을 수동 등록할 때 붙는 내부 구분자(#2, #3)도 투명하게 파싱합니다.
 */
export function parseEquipmentCode(id) {
  const s = String(id || '').trim();
  if (!s) return null;
  const m = /^(?:(.+)-)?([A-Z]+(?:_[A-Z]+)?)-(\d+)(?:#(\d+))?$/i.exec(s);
  if (!m) return null;
  const locationPrefix = (m[1] || '').trim();
  const cat = m[2].toUpperCase();
  const seq = parseInt(m[3], 10);
  if (Number.isNaN(seq) || seq < 0) return null;
  const seqStr = String(seq).padStart(Math.max(2, m[3].length), '0');
  const coreTag = `${cat}-${seqStr}`;
  const displayId = locationPrefix ? `${locationPrefix}-${coreTag}` : coreTag;
  return {
    locationPrefix,
    cat,
    seq,
    seqStr,
    coreTag,
    canonicalKey: `${cat}#${seq}`,
    dupSuffix: m[4] ? `#${m[4]}` : '',
    displayId
  };
}

/**
 * 화면·현황표·QR 출력용 깨끗한 장비번호를 반환합니다 (내부 중복 구분자 #2 등 제거).
 */
export function getDisplayEquipCode(id) {
  const s = String(id || '').trim();
  if (!s) return '';
  const parsed = parseEquipmentCode(s);
  return parsed ? parsed.displayId : s.replace(/#\d+$/, '');
}

/**
 * 장비번호에서 고유번호(예: PMP-01, CRAC-01, HX-01)만 추출합니다.
 */
export function extractCoreEquipTag(id) {
  const parsed = parseEquipmentCode(id);
  return parsed ? parsed.coreTag : '';
}

/**
 * 특정 설비 분류에서 사용 중인 순번(01, 02, 03...) 현황 및 다음 추천 순번을 반환합니다.
 */
export function getCategorySeqUsageMap(equipments = [], cat, { excludeId = '' } = {}) {
  const c = String(cat || 'PMP').trim().toUpperCase() || 'PMP';
  const bySeq = new Map();
  let maxSeq = 0;

  (equipments || []).forEach(eq => {
    if (!eq || !eq.id || (excludeId && eq.id === excludeId)) return;
    const parsed = parseEquipmentCode(eq.id);
    if (!parsed || parsed.cat !== c) return;
    if (parsed.seq > maxSeq) maxSeq = parsed.seq;
    if (!bySeq.has(parsed.seq)) bySeq.set(parsed.seq, []);
    bySeq.get(parsed.seq).push(eq);
  });

  return {
    cat: c,
    maxSeq,
    nextSeq: maxSeq + 1,
    bySeq
  };
}

/**
 * 사용자가 직접 지정한 순번(01, 02, 03 등)으로 장비번호를 생성하고,
 * 기존 장비와의 고유번호(예: CRAC-01) 겹침 여부를 함께 판별합니다.
 * - 동일 건물·층·분류·순번이 이미 존재하더라도 내부 고유키(#2, #3)를 부여해
 *   두 장비가 서로 덮어쓰거나 같이 삭제되지 않고 안전하게 수동 정리할 수 있도록 보장합니다.
 */
export function buildEquipmentCodeWithSeq(equipments = [], building, floor, cat, seq, { excludeId = '' } = {}) {
  const loc = buildLocationPrefix(building, floor);
  const c = String(cat || 'PMP').trim().toUpperCase() || 'PMP';
  const numSeq = Math.max(1, Math.floor(Number(seq) || 1));
  const seqStr = String(numSeq).padStart(2, '0');
  const coreTag = `${c}-${seqStr}`;
  const canonicalKey = `${c}#${numSeq}`;
  const displayId = `${loc}-${coreTag}`;

  const usedIds = new Set();
  const conflicts = [];
  (equipments || []).forEach(eq => {
    if (!eq || !eq.id || (excludeId && eq.id === excludeId)) return;
    usedIds.add(String(eq.id).trim());
    const parsed = parseEquipmentCode(eq.id);
    if (parsed && parsed.canonicalKey === canonicalKey) {
      conflicts.push(eq);
    }
  });

  let internalId = displayId;
  if (usedIds.has(internalId)) {
    let dupN = 2;
    while (usedIds.has(`${displayId}#${dupN}`)) dupN++;
    internalId = `${displayId}#${dupN}`;
  }

  return {
    id: internalId,
    displayId,
    coreTag,
    canonicalKey,
    seq: numSeq,
    seqStr,
    isDuplicate: conflicts.length > 0,
    conflicts
  };
}

/**
 * 현장 전체 장비 중 고유번호(CRAC-01, PMP-01 등)가 겹치는 장비 그룹과 매핑을 계산합니다.
 */
export function findDuplicateEquipCodes(equipments = []) {
  const groups = new Map();
  (equipments || []).forEach(eq => {
    if (!eq || !eq.id) return;
    const parsed = parseEquipmentCode(eq.id);
    const key = parsed ? parsed.canonicalKey : getDisplayEquipCode(eq.id).toUpperCase();
    const coreTag = parsed ? parsed.coreTag : getDisplayEquipCode(eq.id);
    if (!groups.has(key)) {
      groups.set(key, {
        canonicalKey: key,
        coreTag,
        cat: parsed ? parsed.cat : (eq.cat || ''),
        seq: parsed ? parsed.seq : 0,
        items: []
      });
    }
    groups.get(key).items.push(eq);
  });

  const dupByEquipId = new Map();
  const dupGroups = [];
  let dupEquipCount = 0;

  groups.forEach(g => {
    if (g.items.length < 2) return;
    dupGroups.push(g);
    dupEquipCount += g.items.length;
    g.items.forEach(eq => {
      dupByEquipId.set(eq.id, {
        coreTag: g.coreTag,
        canonicalKey: g.canonicalKey,
        count: g.items.length,
        peers: g.items.filter(other => other.id !== eq.id)
      });
    });
  });

  return {
    dupByEquipId,
    dupGroups,
    dupEquipCount,
    hasDuplicates: dupGroups.length > 0
  };
}

/**
 * 중복 장비를 삭제하거나 번호를 변경한 뒤, 남아있는 #2/#3 내부 구분자 중
 * 기본 장비번호가 비어 있게 된 항목을 깔끔한 기본번호(예: 본관-B1-CRAC-01)로 자동 복구합니다.
 */
export function healDuplicateSuffixIds(db) {
  const idMap = new Map();
  const equips = Array.isArray(db && db.equipments) ? db.equipments : [];
  if (!equips.length) return idMap;

  const liveIds = new Set(equips.map(e => String(e.id || '').trim()));
  equips.forEach(eq => {
    const parsed = parseEquipmentCode(eq.id);
    if (!parsed || !parsed.dupSuffix) return;
    const cleanId = parsed.displayId;
    if (!liveIds.has(cleanId)) {
      const oldId = eq.id;
      liveIds.delete(oldId);
      liveIds.add(cleanId);
      eq.id = cleanId;
      idMap.set(oldId, cleanId);
    }
  });

  if (idMap.size > 0) {
    (db.drawings || []).forEach(drw => {
      (drw.pins || []).forEach(pin => {
        if (pin && pin.equipId && idMap.has(pin.equipId)) {
          pin.equipId = idMap.get(pin.equipId);
        }
      });
    });
  }
  return idMap;
}

/**
 * 기존 장비의 건물·층·분류·순번(01, 02, 03 등) 변경에 맞춰 장비번호와 도면 핀 참조를 안전하게 갱신합니다.
 * - 원하는 순번이 다른 장비와 겹쳐도 수동 정리 용도로 허용하며, 겹침 정보를 반환합니다.
 */
export function renameEquipmentWithCustomCode(db, equipId, { building, floor, cat, seq } = {}) {
  const equips = Array.isArray(db && db.equipments) ? db.equipments : [];
  const eq = equips.find(e => e.id === equipId);
  if (!eq) {
    return { changed: false, newId: equipId, displayId: getDisplayEquipCode(equipId), coreTag: extractCoreEquipTag(equipId), isDuplicate: false, conflicts: [], idMap: new Map() };
  }

  const targetBuilding = building !== undefined ? building : eq.building;
  const targetFloor = floor !== undefined ? floor : eq.floor;
  const targetCat = cat !== undefined ? cat : eq.cat;
  const parsedOld = parseEquipmentCode(eq.id);
  const targetSeq = (seq !== undefined && seq !== null && String(seq).trim() !== '')
    ? Math.max(1, Math.floor(Number(seq) || 1))
    : (parsedOld && parsedOld.cat === String(targetCat || '').toUpperCase() ? parsedOld.seq : getCategorySeqUsageMap(equips, targetCat, { excludeId: equipId }).nextSeq);

  const built = buildEquipmentCodeWithSeq(equips, targetBuilding, targetFloor, targetCat, targetSeq, { excludeId: equipId });
  const idMap = new Map();

  if (built.id !== eq.id) {
    const oldId = eq.id;
    eq.id = built.id;
    idMap.set(oldId, built.id);
    (db.drawings || []).forEach(drw => {
      (drw.pins || []).forEach(pin => {
        if (pin && pin.equipId === oldId) {
          pin.equipId = built.id;
        }
      });
    });
  }

  // 기존 번호에서 빠져나오면서 남은 #2 장비가 기본번호를 되찾을 수 있으면 자동 정리
  const healed = healDuplicateSuffixIds(db);
  healed.forEach((v, k) => idMap.set(k, v));

  return {
    changed: idMap.has(equipId),
    newId: eq.id,
    displayId: built.displayId,
    coreTag: built.coreTag,
    seq: built.seq,
    isDuplicate: built.isDuplicate,
    conflicts: built.conflicts,
    idMap
  };
}

/**
 * 현장 전체에서 분류별 고유번호(CRAC-01, PMP-01, HX-01 등)가 절대 중복되지 않도록 다음 장비번호를 생성합니다.
 * - 건물·층은 작업자 편의를 위한 위치 접두사로 앞에 붙이며, 연번은 현장 전체의 동일 분류 기준으로 유일하게 채번됩니다.
 */
export function generateNextEquipmentCode(equipments = [], building, floor, cat) {
  const loc = buildLocationPrefix(building, floor);
  const c = String(cat || 'PMP').trim().toUpperCase() || 'PMP';
  let maxSeq = 0;
  const usedIds = new Set();

  (equipments || []).forEach(eq => {
    if (!eq || !eq.id) return;
    usedIds.add(String(eq.id).trim());
    const parsed = parseEquipmentCode(eq.id);
    if (parsed && parsed.cat === c && parsed.seq > maxSeq) {
      maxSeq = parsed.seq;
    }
  });

  let nextSeq = maxSeq + 1;
  let candidate = `${loc}-${c}-${String(nextSeq).padStart(2, '0')}`;
  while (usedIds.has(candidate)) {
    nextSeq++;
    candidate = `${loc}-${c}-${String(nextSeq).padStart(2, '0')}`;
  }
  return candidate;
}

/**
 * 전체 장비번호(본관-B1-PMP-01) 또는 고유번호(PMP-01)로 장비를 찾습니다.
 * - 위치 이동으로 앞의 건물-층 접두사가 바뀌어도 기존 QR 라벨의 고유번호(PMP-01)로 동일 장비를 찾아줍니다.
 */
export function findEquipmentByCodeOrTag(equipments = [], rawQuery = '', { allowPartial = false } = {}) {
  const list = Array.isArray(equipments) ? equipments : [];
  const q = String(rawQuery || '').trim();
  if (!q) return null;
  const qLower = q.toLowerCase();

  // 1) 전체 장비번호 정확 일치
  const exact = list.find(e => String(e.id || '').toLowerCase() === qLower);
  if (exact) return exact;

  // 2) 고유번호(CRAC-01, PMP-01, HX-01 등) 일치
  const qParsed = parseEquipmentCode(q);
  if (qParsed) {
    const byCore = list.find(e => {
      const p = parseEquipmentCode(e.id);
      return p && p.canonicalKey === qParsed.canonicalKey;
    });
    if (byCore) return byCore;
  }

  // 3) 선택적 부분 일치 (수동 입력 보조)
  if (allowPartial) {
    return list.find(e =>
      String(e.id || '').toLowerCase().includes(qLower) ||
      String(e.name || '').toLowerCase().includes(qLower)
    ) || null;
  }
  return null;
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function naturalCompare(a, b) {
  return String(a || '').localeCompare(String(b || ''), 'ko', { numeric: true, sensitivity: 'base' });
}

function countPinsByEquipId(drawings = []) {
  const map = new Map();
  (drawings || []).forEach(d => {
    (d.pins || []).forEach(p => {
      if (!p || !p.equipId) return;
      map.set(p.equipId, (map.get(p.equipId) || 0) + 1);
    });
  });
  return map;
}

/**
 * 장비 번호 일괄 재생성 사전 계획(Dry-Run) 계산 — DB를 변경하지 않습니다.
 * - CRAC-01, PMP-01, HX-01 등 {분류}-{순번}을 현장 전체 고유번호로 보장합니다.
 * - 앞의 {건물}-{층}은 작업자 편의를 위한 위치 접두사로 취급합니다.
 * @param {object} db 현재 관리현장(site) DB
 * @param {object} options
 *  - targetIds: string[] | Set<string> | null (null이면 현장 전체)
 *  - mode: 'mismatch' (불일치·중복만 정비 · 위치 이동 시 고유번호 유지, 기본) | 'all' (분류별 01번부터 전체 연번 재정렬)
 *  - sortBy: 'name' (설비명 자연정렬) | 'id' (기존 번호순)
 */
export function planBulkCodeRegeneration(db, { targetIds = null, mode = 'mismatch', sortBy = 'name' } = {}) {
  const equips = Array.isArray(db && db.equipments) ? db.equipments : [];
  const targetSet = targetIds
    ? new Set(Array.isArray(targetIds) ? targetIds : Array.from(targetIds))
    : new Set(equips.map(e => e.id));

  const pinCountMap = countPinsByEquipId(db && db.drawings);

  // 대상 외 장비가 사용 중인 전체 ID 및 분류별 고유번호(CAT#seq)는 항상 예약(충돌 방지)
  const usedIds = new Set();
  const usedCoreKeys = new Set();
  const maxReservedByCat = new Map();
  const targetEquips = [];

  equips.forEach(eq => {
    if (targetSet.has(eq.id)) {
      targetEquips.push(eq);
    } else {
      usedIds.add(eq.id);
      const parsed = parseEquipmentCode(eq.id);
      if (parsed) {
        usedCoreKeys.add(parsed.canonicalKey);
        const prevMax = maxReservedByCat.get(parsed.cat) || 0;
        if (parsed.seq > prevMax) maxReservedByCat.set(parsed.cat, parsed.seq);
      }
    }
  });

  // 현장 전체에서 분류(cat)별 고유번호를 매기기 위해 cat 단위로 그룹화
  const groups = new Map();
  targetEquips.forEach(eq => {
    const c = String(eq.cat || 'PMP').trim().toUpperCase() || 'PMP';
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(eq);
  });

  const idMap = new Map();
  const changes = [];
  let unchangedCount = 0;

  groups.forEach((list, cat) => {
    const sorted = list.slice().sort((a, b) => {
      if (sortBy === 'id') {
        const cmpId = naturalCompare(a.id, b.id);
        return cmpId !== 0 ? cmpId : naturalCompare(a.name, b.name);
      }
      const cmpName = naturalCompare(a.name, b.name);
      if (cmpName !== 0) return cmpName;
      const cmpBld = naturalCompare(a.building, b.building);
      if (cmpBld !== 0) return cmpBld;
      return naturalCompare(a.id, b.id);
    });

    if (mode === 'all') {
      let seq = 1;
      sorted.forEach(eq => {
        const prefix = buildCodePrefix(eq.building, eq.floor, cat);
        let coreKey = `${cat}#${seq}`;
        let candidate = `${prefix}${String(seq).padStart(2, '0')}`;
        while (usedCoreKeys.has(coreKey) || usedIds.has(candidate)) {
          seq++;
          coreKey = `${cat}#${seq}`;
          candidate = `${prefix}${String(seq).padStart(2, '0')}`;
        }
        usedCoreKeys.add(coreKey);
        usedIds.add(candidate);
        seq++;
        idMap.set(eq.id, candidate);
        if (candidate !== eq.id) {
          changes.push({
            oldId: eq.id,
            newId: candidate,
            name: eq.name,
            building: eq.building,
            floor: eq.floor,
            cat: eq.cat,
            pinCount: pinCountMap.get(eq.id) || 0
          });
        } else {
          unchangedCount++;
        }
      });
    } else {
      // mode === 'mismatch':
      // 1순위: 위치 접두사 + 분류 모두 일치하고 고유번호(CAT-NN)도 중복되지 않은 장비 → 그대로 보존
      // 2순위: 분류는 일치하지만 건물/층 위치 접두사만 바뀐 장비 → 고유번호(CAT-NN)는 유지하고 위치 접두사만 갱신!
      // 3순위: 분류가 바뀌었거나 고유번호(CAT-NN)가 다른 장비와 중복되는 경우 → 다음 고유번호 신규 부여
      let maxValidSeq = maxReservedByCat.get(cat) || 0;
      const assigned = new Set();
      const movedSameCat = [];
      const needsNewSeq = [];

      // Pass 1: 완전 일치 + 고유번호 미충돌 우선 보존
      sorted.forEach(eq => {
        const expectedPrefix = buildCodePrefix(eq.building, eq.floor, cat);
        const prefixRe = new RegExp(`^${escapeRegExp(expectedPrefix)}(\\d{2,})$`);
        const m = prefixRe.exec(eq.id);
        if (m) {
          const seq = parseInt(m[1], 10);
          const coreKey = `${cat}#${seq}`;
          if (!usedCoreKeys.has(coreKey) && !usedIds.has(eq.id)) {
            usedCoreKeys.add(coreKey);
            usedIds.add(eq.id);
            maxValidSeq = Math.max(maxValidSeq, seq);
            idMap.set(eq.id, eq.id);
            unchangedCount++;
            assigned.add(eq);
          }
        }
      });

      // Pass 2: 분류는 동일하고 위치 접두사만 달라진 경우 → 기존 고유번호(CAT-NN) 유지 시도
      sorted.forEach(eq => {
        if (assigned.has(eq)) return;
        const parsed = parseEquipmentCode(eq.id);
        if (parsed && parsed.cat === cat) {
          movedSameCat.push({ eq, parsed });
        } else {
          needsNewSeq.push(eq);
        }
      });

      movedSameCat.forEach(({ eq, parsed }) => {
        const expectedPrefix = buildCodePrefix(eq.building, eq.floor, cat);
        const candidate = `${expectedPrefix}${String(parsed.seq).padStart(2, '0')}`;
        if (!usedCoreKeys.has(parsed.canonicalKey) && !usedIds.has(candidate)) {
          usedCoreKeys.add(parsed.canonicalKey);
          usedIds.add(candidate);
          maxValidSeq = Math.max(maxValidSeq, parsed.seq);
          idMap.set(eq.id, candidate);
          if (candidate !== eq.id) {
            changes.push({
              oldId: eq.id,
              newId: candidate,
              name: eq.name,
              building: eq.building,
              floor: eq.floor,
              cat: eq.cat,
              pinCount: pinCountMap.get(eq.id) || 0
            });
          } else {
            unchangedCount++;
          }
        } else {
          // 다른 장비와 고유번호(예: PMP-01)가 중복됨 → Pass 3에서 새 고유번호 발급
          needsNewSeq.push(eq);
        }
      });

      // Pass 3: 분류 변경 또는 고유번호 중복 장비 → 다음 고유 연번 발급
      let seq = maxValidSeq + 1;
      needsNewSeq.forEach(eq => {
        const expectedPrefix = buildCodePrefix(eq.building, eq.floor, cat);
        let coreKey = `${cat}#${seq}`;
        let candidate = `${expectedPrefix}${String(seq).padStart(2, '0')}`;
        while (usedCoreKeys.has(coreKey) || usedIds.has(candidate)) {
          seq++;
          coreKey = `${cat}#${seq}`;
          candidate = `${expectedPrefix}${String(seq).padStart(2, '0')}`;
        }
        usedCoreKeys.add(coreKey);
        usedIds.add(candidate);
        seq++;
        idMap.set(eq.id, candidate);
        changes.push({
          oldId: eq.id,
          newId: candidate,
          name: eq.name,
          building: eq.building,
          floor: eq.floor,
          cat: eq.cat,
          pinCount: pinCountMap.get(eq.id) || 0
        });
      });
    }
  });

  const totalPinUpdates = changes.reduce((sum, c) => sum + c.pinCount, 0);
  return {
    mode,
    sortBy,
    targetCount: targetEquips.length,
    changes,
    unchangedCount,
    totalPinUpdates,
    idMap
  };
}

/**
 * 장비 번호 일괄 재생성 적용 (도면 핀 참조 equipId까지 일괄 동기화)
 */
export function applyBulkCodeRegeneration(db, { targetIds = null, mode = 'mismatch', sortBy = 'name', recordLog = false } = {}) {
  const plan = planBulkCodeRegeneration(db, { targetIds, mode, sortBy });
  if (!plan.changes.length) {
    return { changedCount: 0, unchangedCount: plan.unchangedCount, updatedPinCount: 0, idMap: plan.idMap, changes: [] };
  }

  const renameMap = new Map(plan.changes.map(c => [c.oldId, c.newId]));
  const today = dateISO(0);

  // 1) 장비 ID 일괄 교체 (순환 치환 안전: 사전 계산된 renameMap 일괄 적용)
  (db.equipments || []).forEach((eq, idx) => {
    const nextId = renameMap.get(eq.id);
    if (!nextId) return;
    const prevId = eq.id;
    eq.id = nextId;
    if (recordLog) {
      if (!Array.isArray(eq.logs)) eq.logs = [];
      eq.logs.unshift({
        id: `l_renum_${Date.now()}_${idx}`,
        date: today,
        type: '메모',
        result: '해당없음',
        value: `번호 변경 (${prevId} → ${nextId})`,
        note: `장비 번호 일괄 재생성으로 고유번호가 변경되었습니다.`
      });
    }
  });

  // 2) 모든 도면 핀의 equipId 자동 동기화
  let updatedPinCount = 0;
  (db.drawings || []).forEach(drw => {
    (drw.pins || []).forEach(pin => {
      if (pin && pin.equipId && renameMap.has(pin.equipId)) {
        pin.equipId = renameMap.get(pin.equipId);
        updatedPinCount++;
      }
    });
  });

  return {
    changedCount: plan.changes.length,
    unchangedCount: plan.unchangedCount,
    updatedPinCount,
    idMap: renameMap,
    changes: plan.changes
  };
}

/**
 * 선택된 여러 장비의 공통 속성(건물·층·분류·위치·제조사·점검주기·성능점검·비고 등)을 일괄 수정·변경합니다.
 */
export function bulkUpdateEquipments(db, targetIds, patch = {}, { autoRegenerateCodes = false } = {}) {
  const idSet = new Set(Array.isArray(targetIds) ? targetIds : Array.from(targetIds || []));
  if (!idSet.size) return { updatedCount: 0, regeneratedCount: 0, updatedPinCount: 0, idMap: new Map() };

  const cleanStr = v => (v === undefined || v === null) ? '' : String(v).trim();
  const has = key => patch[key] !== undefined && cleanStr(patch[key]) !== '';

  const newBuilding = has('building') ? cleanStr(patch.building) : '';
  const newFloor = has('floor') ? cleanStr(patch.floor) : '';
  const newCat = (has('cat') && CAT_LABEL[cleanStr(patch.cat)]) ? cleanStr(patch.cat) : '';
  const newLocation = has('location') ? cleanStr(patch.location) : '';
  const newMaker = has('maker') ? cleanStr(patch.maker) : '';
  const newModel = has('model') ? cleanStr(patch.model) : '';
  const newCapacity = has('capacity') ? cleanStr(patch.capacity) : '';
  const newPower = has('power') ? cleanStr(patch.power) : '';
  const newCycle = has('cycle') ? cleanStr(patch.cycle) : '';
  const newNextCheckDate = has('nextCheckDate') ? cleanStr(patch.nextCheckDate) : '';
  const newPerfTarget = (has('perfTarget') && ['대상', '비대상', '확인필요'].includes(cleanStr(patch.perfTarget)))
    ? cleanStr(patch.perfTarget) : '';
  const newQty = (patch.qty !== undefined && Number(patch.qty) >= 1) ? Math.floor(Number(patch.qty)) : null;
  const newRef = has('ref') ? cleanStr(patch.ref) : '';
  const refMode = patch.refMode === 'replace' ? 'replace' : 'append';

  let updatedCount = 0;
  const touchedIds = [];

  (db.equipments || []).forEach(eq => {
    if (!idSet.has(eq.id)) return;
    let changed = false;

    if (newBuilding && eq.building !== newBuilding) { eq.building = newBuilding; changed = true; }
    if (newFloor && eq.floor !== newFloor) { eq.floor = newFloor; changed = true; }
    if (newCat && eq.cat !== newCat) { eq.cat = newCat; changed = true; }
    if (newLocation && eq.location !== newLocation) { eq.location = newLocation; changed = true; }
    if (newMaker && eq.maker !== newMaker) { eq.maker = newMaker; changed = true; }
    if (newModel && eq.model !== newModel) { eq.model = newModel; changed = true; }
    if (newCapacity && eq.capacity !== newCapacity) { eq.capacity = newCapacity; changed = true; }
    if (newPower && eq.power !== newPower) { eq.power = newPower; changed = true; }
    if (newCycle && eq.cycle !== newCycle) { eq.cycle = newCycle; changed = true; }
    if (newNextCheckDate && eq.nextCheckDate !== newNextCheckDate) { eq.nextCheckDate = newNextCheckDate; changed = true; }
    if (newPerfTarget && eq.perfTarget !== newPerfTarget) { eq.perfTarget = newPerfTarget; changed = true; }
    if (newQty !== null && eq.qty !== newQty) { eq.qty = newQty; changed = true; }
    if (newRef) {
      if (refMode === 'replace') {
        eq.ref = newRef;
      } else {
        eq.ref = eq.ref ? `${eq.ref} · ${newRef}` : newRef;
      }
      changed = true;
    }

    // 현황표 상단(top) 기본값도 일괄 변경된 제조사·모델·용량·전원과 일관되게 동기화
    if (changed && eq.inventorySpec && eq.inventorySpec.top) {
      if (newMaker) eq.inventorySpec.top.maker = newMaker;
      if (newModel) eq.inventorySpec.top.model = newModel;
      if (newCapacity) eq.inventorySpec.top.capacity = newCapacity;
      if (newPower) eq.inventorySpec.top.power = newPower;
    }

    if (changed) {
      updatedCount++;
      touchedIds.push(eq.id);
    }
  });

  if (newBuilding) ensureBuildingInSite(db, newBuilding);

  // 도면 핀 분류(cat) 동기화
  if (newCat && touchedIds.length) {
    const touchedSet = new Set(touchedIds);
    (db.drawings || []).forEach(d => {
      (d.pins || []).forEach(p => {
        if (p && p.equipId && touchedSet.has(p.equipId)) {
          p.cat = newCat;
        }
      });
    });
  }

  let regeneratedCount = 0;
  let updatedPinCount = 0;
  let idMap = new Map();
  if (autoRegenerateCodes && touchedIds.length && (newBuilding || newFloor || newCat)) {
    const regen = applyBulkCodeRegeneration(db, { targetIds: touchedIds, mode: 'mismatch' });
    regeneratedCount = regen.changedCount;
    updatedPinCount = regen.updatedPinCount;
    idMap = regen.idMap;
  }

  return { updatedCount, regeneratedCount, updatedPinCount, idMap };
}

/**
 * 선택된 여러 장비를 일괄 삭제하고, 모든 도면에서 연결된 핀도 함께 정리합니다.
 */
export function bulkDeleteEquipments(db, targetIds) {
  const idSet = new Set(Array.isArray(targetIds) ? targetIds : Array.from(targetIds || []));
  if (!idSet.size) return { deletedCount: 0, removedPinCount: 0, deletedIds: [] };

  const deletedIds = [];
  db.equipments = (db.equipments || []).filter(eq => {
    if (idSet.has(eq.id)) {
      deletedIds.push(eq.id);
      return false;
    }
    return true;
  });

  let removedPinCount = 0;
  (db.drawings || []).forEach(drw => {
    if (!Array.isArray(drw.pins)) return;
    const before = drw.pins.length;
    drw.pins = drw.pins.filter(p => !p || !idSet.has(p.equipId));
    removedPinCount += (before - drw.pins.length);
  });

  const healedIdMap = healDuplicateSuffixIds(db);

  return {
    deletedCount: deletedIds.length,
    removedPinCount,
    deletedIds,
    healedIdMap
  };
}

/**
 * 설비명에서 호기·순번(#1, -2, (3), 1호기 등)을 제거해 중복/동종 판단용 기본명을 만듭니다.
 */
export function normalizeBaseEquipName(name = '') {
  return String(name || '')
    .toLowerCase()
    .replace(/[#№]\s*\d+[a-z]?/gi, '')
    .replace(/\(\s*\d+\s*(?:호기|대|번)?\s*\)/gi, '')
    .replace(/\d+\s*(?:호기|번기)/gi, '')
    .replace(/[-_ ]\d{1,3}[a-z]?$/i, '')
    .replace(/[^가-힣a-z0-9]/gi, '')
    .trim();
}

/**
 * 중복 의심 장비(동일 건물·층·분류 + 유사 설비명) 및 동일 구역·동종 통합 후보 그룹을 탐지합니다.
 */
export function findDuplicateOrMergeGroups(equipments = []) {
  const list = Array.isArray(equipments) ? equipments : [];
  const exactMap = new Map();
  list.forEach(eq => {
    const base = normalizeBaseEquipName(eq.name);
    if (!base) return;
    const key = `${eq.building || '본관'}|${(eq.floor || 'B1').toUpperCase()}|${eq.cat || 'ETC'}|${base}`;
    if (!exactMap.has(key)) exactMap.set(key, []);
    exactMap.get(key).push(eq);
  });

  const exactGroups = [];
  const inExactIds = new Set();
  exactMap.forEach(items => {
    if (items.length < 2) return;
    items.forEach(e => inExactIds.add(e.id));
    exactGroups.push({
      kind: 'exact',
      label: `${items[0].building || '본관'} ${items[0].floor || ''} · ${items[0].name.replace(/\s*[#№-]\s*\d+.*$/, '').trim() || CAT_LABEL[items[0].cat] || items[0].cat}`,
      reason: '동일 건물·층·분류 + 유사 설비명 (중복 또는 호기별 통합 후보)',
      items
    });
  });

  const zoneMap = new Map();
  list.forEach(eq => {
    const key = `${eq.building || '본관'}|${(eq.floor || 'B1').toUpperCase()}|${eq.cat || 'ETC'}`;
    if (!zoneMap.has(key)) zoneMap.set(key, []);
    zoneMap.get(key).push(eq);
  });

  const sameCatGroups = [];
  zoneMap.forEach(items => {
    if (items.length < 2) return;
    // 이미 exactGroups에 완전히 동일한 집합으로 들어가 있으면 중복 제안 생략
    if (items.every(e => inExactIds.has(e.id)) && exactGroups.some(g => g.items.length === items.length && g.items.every(x => items.some(y => y.id === x.id)))) {
      return;
    }
    sameCatGroups.push({
      kind: 'same_cat',
      label: `${items[0].building || '본관'} ${items[0].floor || ''} · ${(CAT_LABEL[items[0].cat] || items[0].cat).split('(')[0].trim()} (${items.length}대)`,
      reason: '동일 건물·층·동종 설비 (1식/일괄 관리 통합 가능)',
      items
    });
  });

  return {
    exactGroups,
    sameCatGroups,
    totalCandidateGroups: exactGroups.length + sameCatGroups.length
  };
}

/**
 * 통합 대상 장비 중 가장 정보가 풍부한 대표(기준) 장비를 추천합니다.
 */
export function pickRecommendedPrimary(equipments = []) {
  if (!equipments.length) return null;
  const score = eq => {
    let s = 0;
    s += countFilledInventorySpec(eq.inventorySpec).total * 3;
    s += (Array.isArray(eq.logs) ? eq.logs.length : 0) * 2;
    s += (Array.isArray(eq.parts) ? eq.parts.length : 0) * 2;
    s += (eq.photoDataUrl ? 3 : 0) + (Array.isArray(eq.photos) ? eq.photos.length * 2 : 0);
    if (eq.maker) s += 2;
    if (eq.model) s += 2;
    if (eq.capacity) s += 2;
    if (eq.power) s += 1;
    if (eq.checklists && Object.keys(eq.checklists).length) s += 3;
    return s;
  };
  return equipments.slice().sort((a, b) => score(b) - score(a) || naturalCompare(a.id, b.id))[0];
}

/**
 * 2대 이상의 중복·유사·동종 장비를 유지관리자의 판단 하에 1개의 대표 장비로 안전하게 통합합니다.
 * - 기본 제원·법정 현황표([별지 제1호서식]) 빈 칸 자동 보완
 * - 이력(logs)·부속 교체 주기(parts)·현장 사진(photos)·점검표(checklists) 손실 없이 통합
 * - 모든 도면 핀(drawings.pins)을 대표 장비 ID로 자동 재연결
 */
export function mergeEquipments(db, {
  targetIds = [],
  primaryId = '',
  mergedName = '',
  qtyMode = 'sum', // 'sum' (수량 합산: 1식/세트 통합) | 'keep' (대표 수량 유지: 중복 제거)
  customQty = null,
  mergeSpecs = true,
  mergeHistory = true,
  mergePhotos = true,
  mergeChecklists = true,
  relinkPins = true
} = {}) {
  const uniqueIds = Array.from(new Set(Array.isArray(targetIds) ? targetIds : Array.from(targetIds || [])));
  const targets = uniqueIds
    .map(id => (db.equipments || []).find(e => e.id === id))
    .filter(Boolean);

  if (targets.length < 2) {
    throw new Error('통합하려면 2대 이상의 장비를 선택해 주세요.');
  }

  const primary = targets.find(e => e.id === primaryId) || pickRecommendedPrimary(targets);
  const others = targets.filter(e => e.id !== primary.id);
  const otherIdSet = new Set(others.map(e => e.id));
  const otherIds = others.map(e => e.id);

  // 1) 설비명 & 수량(qty)
  if (String(mergedName || '').trim()) {
    primary.name = String(mergedName).trim();
  }
  if (customQty !== null && Number(customQty) >= 1) {
    primary.qty = Math.floor(Number(customQty));
  } else if (qtyMode === 'sum') {
    primary.qty = targets.reduce((sum, e) => sum + (Number(e.qty) || 1), 0);
  } else {
    primary.qty = Number(primary.qty) || 1;
  }

  // 2) 기본 제원 & 법정 현황표([별지 제1호서식]) 병합 (대표 값 우선, 빈 칸만 보완)
  if (mergeSpecs) {
    const pSpec = ensureInventorySpec(primary.inventorySpec);
    others.forEach(o => {
      if (!primary.maker && o.maker) primary.maker = o.maker;
      if (!primary.model && o.model) primary.model = o.model;
      if (!primary.capacity && o.capacity) primary.capacity = o.capacity;
      if (!primary.power && o.power) primary.power = o.power;
      if (!primary.mfgDate && o.mfgDate) primary.mfgDate = o.mfgDate;
      if (!primary.location && o.location) primary.location = o.location;
      if (o.perfTarget === '대상' && primary.perfTarget !== '대상') primary.perfTarget = '대상';

      const oSpec = ensureInventorySpec(o.inventorySpec);
      Object.entries(oSpec.top).forEach(([k, v]) => {
        if (!String(pSpec.top[k] || '').trim() && String(v || '').trim()) {
          pSpec.top[k] = v;
        }
      });
      Object.entries(oSpec.rows).forEach(([idx, r]) => {
        if (!r || !String(r.val || '').trim()) return;
        if (!pSpec.rows[idx] || !String(pSpec.rows[idx].val || '').trim()) {
          pSpec.rows[idx] = {
            val: r.val,
            ...(r.unit ? { unit: r.unit } : {}),
            note: r.note || ''
          };
        }
      });
      Object.entries(oSpec.checks).forEach(([k, arr]) => {
        if (!Array.isArray(arr) || !arr.length) return;
        if (!Array.isArray(pSpec.checks[k]) || !pSpec.checks[k].length) {
          pSpec.checks[k] = arr.slice();
        }
      });
      (oSpec.customRows || []).forEach(cr => {
        if (!cr || (!String(cr.label || '').trim() && !String(cr.val || '').trim())) return;
        const normLbl = String(cr.label || '').replace(/\s+/g, '');
        const exists = pSpec.customRows.some(x => String(x.label || '').replace(/\s+/g, '') === normLbl);
        if (!exists) pSpec.customRows.push({ ...cr });
      });
    });

    // 통합 후 비어있는 현황표 설계값이 있다면 합쳐진 텍스트 제원에서 보강
    primary.inventorySpec = buildInventorySpecFromValues({
      cat: primary.cat,
      baseSpec: pSpec,
      maker: primary.maker,
      model: primary.model,
      capacity: primary.capacity,
      power: primary.power,
      mfgDate: primary.mfgDate,
      ref: primary.ref,
      name: primary.name,
      overwrite: false
    });
  }

  // 3) 사진 갤러리 손실 없이 통합
  let mergedPhotoCount = 0;
  if (mergePhotos) {
    if (!Array.isArray(primary.photos)) primary.photos = [];
    const seenDataUrls = new Set();
    if (primary.photoDataUrl) seenDataUrls.add(primary.photoDataUrl);
    primary.photos.forEach(ph => { if (ph && ph.dataUrl) seenDataUrls.add(ph.dataUrl); });

    others.forEach(o => {
      if (o.photoDataUrl && !seenDataUrls.has(o.photoDataUrl)) {
        seenDataUrls.add(o.photoDataUrl);
        if (!primary.photoDataUrl) {
          primary.photoDataUrl = o.photoDataUrl;
        } else {
          primary.photos.push({
            id: `ph_m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            caption: `${o.id} 명판/대표사진`,
            takenAt: dateISO(0),
            dataUrl: o.photoDataUrl
          });
        }
        mergedPhotoCount++;
      }
      (Array.isArray(o.photos) ? o.photos : []).forEach(ph => {
        if (!ph || !ph.dataUrl || seenDataUrls.has(ph.dataUrl)) return;
        seenDataUrls.add(ph.dataUrl);
        primary.photos.push({
          ...ph,
          id: ph.id || `ph_m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          caption: ph.caption ? `${ph.caption} (${o.id})` : `${o.id} 현장사진`
        });
        mergedPhotoCount++;
      });
    });
  }

  // 4) 점검·수리 이력 및 부속 교체 주기 통합
  let mergedLogCount = 0;
  if (mergeHistory) {
    if (!Array.isArray(primary.parts)) primary.parts = [];
    const partByName = new Map(primary.parts.map(p => [String(p.name || '').trim().toLowerCase(), p]));
    others.forEach(o => {
      (Array.isArray(o.parts) ? o.parts : []).forEach(p => {
        if (!p || !String(p.name || '').trim()) return;
        const key = String(p.name).trim().toLowerCase();
        const existing = partByName.get(key);
        if (existing) {
          // 더 임박한(이른) 교체 예정일을 유지해 관리 누락 방지
          if (p.nextDate && (!existing.nextDate || p.nextDate < existing.nextDate)) {
            existing.nextDate = p.nextDate;
          }
        } else {
          const clone = { ...p, id: `p_m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` };
          primary.parts.push(clone);
          partByName.set(key, clone);
        }
      });
    });

    if (!Array.isArray(primary.logs)) primary.logs = [];
    others.forEach(o => {
      (Array.isArray(o.logs) ? o.logs : []).forEach(l => {
        if (!l) return;
        const noteText = String(l.note || '');
        const prefixedNote = noteText.includes(o.id) ? noteText : `[통합원본 ${o.id}] ${noteText}`;
        primary.logs.push({
          ...l,
          id: `l_m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          note: prefixedNote
        });
        mergedLogCount++;
      });
    });

    // 가장 빠른 다음 점검 예정일 유지
    others.forEach(o => {
      if (o.nextCheckDate && (!primary.nextCheckDate || o.nextCheckDate < primary.nextCheckDate)) {
        primary.nextCheckDate = o.nextCheckDate;
      }
    });
  }

  // 5) 개별 점검표([별지 제2호]) 빈 기간 병합
  if (mergeChecklists) {
    if (!primary.checklists || typeof primary.checklists !== 'object') primary.checklists = {};
    others.forEach(o => {
      if (!o.checklists || typeof o.checklists !== 'object') return;
      Object.entries(o.checklists).forEach(([pKey, sheet]) => {
        if (!primary.checklists[pKey] && sheet) {
          primary.checklists[pKey] = JSON.parse(JSON.stringify(sheet));
        }
      });
    });
  }

  // 6) 통합 이력 감사 로그 및 비고(ref) 기록 (10년 법정 기록 추적성)
  const mergedSummaryNames = others.map(o => `${o.id}(${o.name})`).join(', ');
  const qtyLabel = qtyMode === 'sum' ? `수량 합산 → ${primary.qty}대` : `대표 수량 유지 (${primary.qty}대)`;
  if (!Array.isArray(primary.logs)) primary.logs = [];
  primary.logs.unshift({
    id: `l_merge_${Date.now()}`,
    date: dateISO(0),
    type: '메모',
    result: '해당없음',
    value: `장비 통합 (${targets.length}건 → 1건 · ${qtyLabel})`,
    note: `유지관리자 판단으로 통합됨 · 합쳐진 장비: ${mergedSummaryNames}`
  });
  primary.logs = sortLogs(primary.logs);

  const refTag = `통합원본(${otherIds.join(', ')})`;
  primary.ref = primary.ref ? `${primary.ref} · ${refTag}` : refTag;

  // 7) 도면 핀 대표 장비로 재연결 (동일 도면에서 2.5% 이내 완전 겹침 핀만 중복 정리, 분산 배치된 1식 핀은 모두 유지)
  let relinkedPinCount = 0;
  (db.drawings || []).forEach(drw => {
    if (!Array.isArray(drw.pins)) return;
    if (!relinkPins) {
      drw.pins = drw.pins.filter(p => !p || !otherIdSet.has(p.equipId));
      return;
    }
    const nextPins = [];
    drw.pins.forEach(pin => {
      if (!pin) return;
      if (otherIdSet.has(pin.equipId)) {
        pin.equipId = primary.id;
        pin.label = primary.name;
        pin.cat = primary.cat;
        relinkedPinCount++;
      } else if (pin.equipId === primary.id) {
        pin.label = primary.name;
        pin.cat = primary.cat;
      }

      if (pin.equipId === primary.id) {
        const overlapping = nextPins.find(existing =>
          existing.equipId === primary.id &&
          Math.hypot((Number(existing.x) || 0) - (Number(pin.x) || 0), (Number(existing.y) || 0) - (Number(pin.y) || 0)) < 2.5
        );
        if (overlapping) {
          if (pin.verified) overlapping.verified = true;
          if (pin.note && !String(overlapping.note || '').includes(pin.note)) {
            overlapping.note = overlapping.note ? `${overlapping.note} / ${pin.note}` : pin.note;
          }
          return;
        }
      }
      nextPins.push(pin);
    });
    drw.pins = nextPins;
  });

  // 8) 통합 완료된 나머지 장비 제거
  db.equipments = (db.equipments || []).filter(e => !otherIdSet.has(e.id));
  const healedIdMap = healDuplicateSuffixIds(db);

  return {
    primary,
    mergedIds: otherIds,
    removedCount: others.length,
    relinkedPinCount,
    mergedLogCount,
    mergedPhotoCount,
    healedIdMap
  };
}
