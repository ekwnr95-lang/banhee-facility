import { STATUTORY_GROUPS, CAT_LABEL, CAT_GROUP_MAP } from './constants.js';
import { FORM2_COVER_LEFT, FORM2_COVER_RIGHT, getForm2Template } from './checklist-templates.js';
import { FORM1_COVER_LEFT, FORM1_COVER_RIGHT, getForm1Template } from './inventory-templates.js';
import { ensureInventorySpec, buildInventorySpecFromValues, countFilledInventorySpec } from './spec-editor.js';
import { escapeHtml, sortLogs } from './utils.js';
import { buildEquipmentQrPayload, generateQrSvg } from './qr.js';
import { getEquipmentStatutoryTip } from './statutory-tips.js';
import { findDuplicateEquipCodes, getDisplayEquipCode } from './equipment-bulk.js';

export function findCheckLogForPeriod(eq, year, half) {
  const start = half === '상반기' ? `${year}-01-01` : `${year}-07-01`;
  const end = half === '상반기' ? `${year}-06-30` : `${year}-12-31`;
  const sorted = sortLogs(eq.logs);
  return sorted.find(l => l.type === '점검' && l.date >= start && l.date <= end) || null;
}

export function getPeriodKey(year, half) {
  return `${year}-${half}`;
}

function getEquipmentPeriodResultSymbol(eq, year, half) {
  const pKey = getPeriodKey(year, half);
  const saved = eq.checklists && eq.checklists[pKey];
  if (saved && saved.items) {
    const vals = Object.values(saved.items).map(v => v && v.result).filter(Boolean);
    if (vals.includes('×')) return '×';
    if (vals.includes('○')) return '○';
    if (vals.includes('/')) return '/';
  }
  const log = findCheckLogForPeriod(eq, year, half);
  if (!log) return '';
  if (log.result === '적합') return '○';
  if (log.result === '부적합') return '×';
  if (log.result === '해당없음') return '/';
  return '';
}

function getGroupSummary(equipments) {
  const statutoryOnly = STATUTORY_GROUPS.filter(g => g.no <= 12);
  return statutoryOnly.map(g => {
    const codes = new Set(g.items.map(i => i.code));
    const list = equipments.filter(e => codes.has(e.cat));
    const totalQty = list.reduce((sum, e) => sum + (Number(e.qty) || 1), 0);
    const perfCount = list.filter(e => e.perfTarget === '대상').length;
    return { no: g.no, name: g.name, hasAny: list.length > 0, count: list.length, totalQty, perfCount };
  });
}

// =========================================================================
// 1. [별지 제1호서식] 대상 현황표 (1쪽 총괄표 + 2~24쪽 개별 현황표 + 요약 일람)
// =========================================================================
function getForm1CoverItemStatus(item, equipments, dupByEquipId = null) {
  const codes = new Set([item.code, ...(item.altCodes || [])]);
  const matched = equipments.filter(e => codes.has(e.cat));
  if (!matched.length) return { checked: false, note: '', hasDup: false };
  const totalQty = matched.reduce((s, e) => s + (Number(e.qty) || 1), 0);
  const perfCount = matched.filter(e => e.perfTarget === '대상').length;
  const hasDup = Boolean(dupByEquipId && matched.some(e => dupByEquipId.has(e.id)));
  return {
    checked: true,
    note: perfCount > 0 ? `${totalQty}대 (성능 ${perfCount})` : `${totalQty}대`,
    hasDup
  };
}

export function renderForm1CoverPageHtml({ db, allEquipments = null, facility, address, inspector, year, half, pageNum = 1 }) {
  const leftSpans = buildGroupSpans(FORM1_COVER_LEFT);
  const rightSpans = buildGroupSpans(FORM1_COVER_RIGHT);
  const dupAnalysis = findDuplicateEquipCodes(allEquipments || db.equipments || []);
  const dupByEquipId = dupAnalysis.dupByEquipId;
  const periodText = half === '상반기'
    ? `${year}년  01월  01일부터    ${year}년  06월  30일까지`
    : `${year}년  07월  01일부터    ${year}년  12월  31일까지`;

  const rowHtml = [];
  for (let i = 0; i < FORM1_COVER_LEFT.length; i++) {
    const L = FORM1_COVER_LEFT[i];
    const R = FORM1_COVER_RIGHT[i];
    const lStat = getForm1CoverItemStatus(L, db.equipments, dupByEquipId);
    const rStat = getForm1CoverItemStatus(R, db.equipments, dupByEquipId);

    const leftGroupTd = leftSpans[i] > 0
      ? `<td class="c f2-grp" rowspan="${leftSpans[i]}">${escapeHtml(L.group).replace(/\n/g, '<br>')}</td>`
      : '';
    const rightGroupTd = rightSpans[i] > 0
      ? `<td class="c f2-grp" rowspan="${rightSpans[i]}">${escapeHtml(R.group).replace(/\n/g, '<br>')}</td>`
      : '';

    rowHtml.push(`
      <tr>
        ${leftGroupTd}
        <td class="c">${escapeHtml(L.label).replace(/\n/g, '<br>')}</td>
        <td class="c f2-chk">${lStat.checked ? '[ v ]' : '[ &nbsp;&nbsp; ]'}</td>
        <td class="c" style="font-size:11px;">${escapeHtml(lStat.note)}${lStat.hasDup ? '<div class="f1-dup-warn-inline">번호 겹침</div>' : ''}</td>
        ${rightGroupTd}
        <td class="c">${escapeHtml(R.label).replace(/\n/g, '<br>')}</td>
        <td class="c f2-chk">${rStat.checked ? '[ v ]' : '[ &nbsp;&nbsp; ]'}</td>
        <td class="c" style="font-size:11px;">${escapeHtml(rStat.note)}${rStat.hasDup ? '<div class="f1-dup-warn-inline">번호 겹침</div>' : ''}</td>
      </tr>
    `);
  }

  const scopeDups = (db.equipments || []).filter(e => dupByEquipId.has(e.id));
  const dupCoverTags = Array.from(new Set(scopeDups.map(e => dupByEquipId.get(e.id).coreTag))).join(', ');
  const dupCoverBanner = scopeDups.length > 0 ? `
    <div class="f1-dup-banner">
      <strong>⚠ 번호 겹침 경고 (${scopeDups.length}대):</strong>
      고유번호 <strong>${escapeHtml(dupCoverTags)}</strong>가 중복 등록되어 있습니다. 도면·현장 불일치 장비를 정리해 주세요.
    </div>
  ` : '';

  return `
    <div class="a4-sheet form2-page">
      ${dupCoverBanner}
      <div class="form-kicker">■ 기계설비 유지관리기준 [별지 제1호서식]</div>
      <h2 class="form-title" style="margin-bottom:4px;">기계설비 유지관리 및 성능점검 대상 현황표</h2>
      <div class="f2-pageno">(${pageNum} 쪽)</div>
      <table class="f2-tbl">
        <tr>
          <th style="width:14%;">상호(명칭)</th>
          <td colspan="3" style="width:36%;">${escapeHtml(facility)}</td>
          <th style="width:14%;">현장주소</th>
          <td colspan="3" style="width:36%;">${escapeHtml(address || '')}</td>
        </tr>
        <tr class="f2-head-row">
          <th style="width:14%;">구분</th>
          <th style="width:18%;">대상설비</th>
          <th style="width:8%;">대상</th>
          <th style="width:10%;">비고</th>
          <th style="width:14%;">구분</th>
          <th style="width:18%;">대상설비</th>
          <th style="width:8%;">대상</th>
          <th style="width:10%;">비고</th>
        </tr>
        ${rowHtml.join('')}
      </table>

      <div class="f2-period-line">점검기간 : &nbsp;${escapeHtml(periodText)}</div>
      <div class="f2-sign-line">점검자 : &nbsp;&nbsp;${escapeHtml(inspector)}&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;(서 명)</div>

      <div class="f2-guide">
        <div class="f2-guide-head">작 성 방 법</div>
        <ol>
          <li>해당 건축물등의 특성과 현장 여건에 적합하도록 점검대상 기계설비 및 현황표를 추가ㆍ변경할 수 있다.</li>
          <li>[ ]에는 점검대상 기계설비에 해당하는 경우 v 표시를 한다.</li>
          <li>별표 1 및 별표 2를 참조하여 현황표를 작성하고, 고장 등으로 장기간 사용되지 않는 기계설비도 포함한다.</li>
        </ol>
      </div>
      <div class="f2-paper-spec">210mm×297mm[백상지 80g/㎡]</div>
    </div>
  `;
}

export function renderIndividualInventoryPageHtml({
  eq = null,
  catCode,
  inspector,
  baseDate,
  pageNum = 2,
  interactive = false,
  dupInfo = null,
  allEquipments = null
}) {
  const tpl = getForm1Template(eq ? eq.cat : catCode);
  const saved = ensureInventorySpec(eq ? eq.inventorySpec : {});
  const savedTop = saved.top;
  const savedRows = saved.rows;
  const savedChecks = saved.checks;
  const hiddenTopSet = new Set(saved.hiddenTopKeys);
  const hiddenRowSet = new Set(saved.hiddenRowIds.map(Number));
  const customRows = saved.customRows;

  const resolvedDup = dupInfo || (eq && Array.isArray(allEquipments) ? findDuplicateEquipCodes(allEquipments).dupByEquipId.get(eq.id) : null);
  const dispCode = eq ? getDisplayEquipCode(eq.id) : '';
  const dispInspector = saved.inspector || inspector || '';
  const dispDate = saved.date || baseDate || '';
  const dispLocationText = eq
    ? `${eq.location || `${eq.building} ${eq.floor}`} (${dispCode}${eq.name ? ` · ${eq.name}` : ''})`
    : '';
  const dispLocationHtml = `${escapeHtml(dispLocationText)}${resolvedDup ? ' <span class="f1-dup-warn-tag">번호 겹침</span>' : ''}`;
  const dupBannerHtml = resolvedDup ? `
    <div class="f1-dup-banner">
      <strong>⚠ 번호 겹침 (${escapeHtml(resolvedDup.coreTag)}):</strong>
      동일한 고유번호가 총 ${resolvedDup.count}대 장비에서 중복 사용 중입니다
      (${escapeHtml((resolvedDup.peers || []).map(p => `${getDisplayEquipCode(p.id)} ${p.name}`).join(', '))}).
      기존 도면 장비를 삭제하거나 번호를 수정해 정리해 주세요.
    </div>
  ` : '';

  const hiddenCount = (tpl.specRows || []).filter((_, i) => hiddenRowSet.has(i)).length
    + (tpl.topFields || []).filter(f => hiddenTopSet.has(f.key)).length;

  const canAutoFill = Boolean(interactive && eq && (eq.capacity || eq.power || eq.ref || eq.name)) && (() => {
    const preview = buildInventorySpecFromValues({
      cat: eq.cat,
      baseSpec: saved,
      maker: eq.maker || '',
      model: eq.model || '',
      capacity: eq.capacity || '',
      power: eq.power || '',
      mfgDate: eq.mfgDate || '',
      ref: eq.ref || '',
      name: eq.name || '',
      overwrite: false
    });
    return countFilledInventorySpec(preview).designTotal > countFilledInventorySpec(saved).designTotal;
  })();

  const editBar = (interactive && eq) ? `
    <div class="f2-edit-bar no-print">
      <span class="f2-edit-hint">설계값·제원을 직접 입력하고, 행 추가(+) 및 불필요한 항목 삭제(×)를 자유롭게 조정한 뒤 저장하세요.</span>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        ${canAutoFill ? `<button type="button" class="btn btn-ok-soft btn-xs" data-f1-autofill="${escapeHtml(eq.id)}">제원 → 설계값 자동 채움</button>` : ''}
        <button type="button" class="btn btn-soft btn-xs" data-f1-add-custom="${escapeHtml(eq.id)}">+ 설계값 항목 추가</button>
        ${hiddenCount > 0 ? `<button type="button" class="btn btn-secondary btn-xs" data-f1-restore="${escapeHtml(eq.id)}">기본항목 복원 (${hiddenCount})</button>` : ''}
        <button type="button" class="btn btn-primary btn-xs" data-f1-save="${escapeHtml(eq.id)}">이 현황표 저장</button>
      </div>
    </div>
  ` : '';

  const renderTopFieldCell = (f, allowHide = false) => {
    const hideBtn = (interactive && eq && allowHide)
      ? `<button type="button" class="f1-row-del-btn no-print" data-f1-hide-top="${escapeHtml(eq.id)}" data-key="${escapeHtml(f.key)}" title="이 항목 숨기기">&times;</button>`
      : '';
    if (f.checks) {
      const checkedArr = Array.isArray(savedChecks[f.key]) ? savedChecks[f.key] : [];
      const chips = f.checks.map(opt => {
        const isChecked = checkedArr.includes(opt);
        if (interactive && eq) {
          return `<span class="f1-check-chip" data-f1-check="${escapeHtml(eq.id)}" data-key="${escapeHtml(f.key)}" data-opt="${escapeHtml(opt)}">${isChecked ? '[ v ]' : '[ &nbsp;&nbsp; ]'} ${escapeHtml(opt)}</span>`;
        }
        return `<span class="f1-check-chip-static">${isChecked ? '[ v ]' : '[ &nbsp;&nbsp; ]'} ${escapeHtml(opt)}</span>`;
      }).join(' &nbsp; ');
      return hideBtn ? `<div class="f1-cell-flex"><div style="flex:1;">${chips}</div>${hideBtn}</div>` : chips;
    }
    const autoVal = (eq && f.autoFrom && eq[f.autoFrom]) ? eq[f.autoFrom] : '';
    const val = savedTop[f.key] !== undefined ? savedTop[f.key] : autoVal;
    if (interactive && eq) {
      const ctrl = f.multiline
        ? `<textarea class="f2-note-input" rows="3" data-f1-top="${escapeHtml(eq.id)}" data-key="${escapeHtml(f.key)}" placeholder="${escapeHtml(f.placeholder || '')}">${escapeHtml(val)}</textarea>`
        : `<input type="text" class="f2-note-input" data-f1-top="${escapeHtml(eq.id)}" data-key="${escapeHtml(f.key)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(f.placeholder || '')}">`;
      return hideBtn ? `<div class="f1-cell-flex">${ctrl}${hideBtn}</div>` : ctrl;
    }
    if (val) return escapeHtml(val);
    if (f.multiline && f.placeholder) return `<span style="color:#64748b;font-size:11px;">${escapeHtml(f.placeholder)}</span>`;
    if (f.placeholder && f.placeholder.includes('/')) return '<span style="color:#64748b;">/</span>';
    return '';
  };

  const visibleTopFields = (tpl.topFields || []).filter(f => !hiddenTopSet.has(f.key));

  // 단순 2열 서식 (고·저수조, 오수정화, 물 재이용, 자동제어 시스템)
  if (tpl.simpleTable) {
    const topRowsHtml = visibleTopFields.map(f => `
      <tr>
        <th colspan="2">${escapeHtml(f.label)}</th>
        <td colspan="4">${renderTopFieldCell(f, true)}</td>
      </tr>
    `).join('');

    const customSimpleRowsHtml = customRows.map(cr => {
      if (interactive && eq) {
        return `
          <tr>
            <th colspan="2">
              <input type="text" class="f2-note-input" style="font-weight:700;text-align:center;" data-f1-custom="${escapeHtml(eq.id)}" data-cid="${escapeHtml(cr.id)}" data-field="label" value="${escapeHtml(cr.label || '')}" placeholder="추가 항목명">
            </th>
            <td colspan="4">
              <div class="f1-cell-flex">
                <input type="text" class="f2-note-input" data-f1-custom="${escapeHtml(eq.id)}" data-cid="${escapeHtml(cr.id)}" data-field="val" value="${escapeHtml(cr.val || '')}" placeholder="설계값 / 규격 내용">
                <input type="text" class="f2-note-input" style="max-width:90px;text-align:center;" data-f1-custom="${escapeHtml(eq.id)}" data-cid="${escapeHtml(cr.id)}" data-field="unit" value="${escapeHtml(cr.unit || '')}" placeholder="단위">
                <button type="button" class="f1-row-del-btn no-print" data-f1-del-custom="${escapeHtml(eq.id)}" data-cid="${escapeHtml(cr.id)}" title="추가 항목 삭제">&times;</button>
              </div>
            </td>
          </tr>
        `;
      }
      const valText = [cr.val, cr.unit].filter(Boolean).join(' ');
      return `
        <tr>
          <th colspan="2">${escapeHtml(cr.label || '추가 항목')}</th>
          <td colspan="4">${escapeHtml(valText)}${cr.note ? ` (${escapeHtml(cr.note)})` : ''}</td>
        </tr>
      `;
    }).join('');

    return `
      <div class="a4-sheet form2-page" data-f1-page-equip="${eq ? escapeHtml(eq.id) : ''}">
        ${editBar}
        ${dupBannerHtml}
        <div class="form-kicker">■ 기계설비 유지관리기준 [별지 제1호서식]</div>
        <h2 class="form-title" style="margin-bottom:4px;">${escapeHtml(tpl.title)}</h2>
        <div class="f2-pageno">(${pageNum} 쪽)</div>
        <table class="f2-tbl">
          <colgroup>
            <col style="width:14%;">
            <col style="width:19%;">
            <col style="width:14%;">
            <col style="width:19%;">
            <col style="width:14%;">
            <col style="width:20%;">
          </colgroup>
          <tr>
            <th>점검자</th>
            <td>${escapeHtml(dispInspector)}</td>
            <th>점검일자</th>
            <td>${escapeHtml(dispDate)}</td>
            <th>설치위치(No.)</th>
            <td>${dispLocationHtml}</td>
          </tr>
          ${topRowsHtml}
          ${customSimpleRowsHtml}
        </table>
        <div class="f2-paper-spec">210mm×297mm[백상지 80g/㎡]</div>
      </div>
    `;
  }

  // 표준 설계값 4열 서식 (항목 | 단위 | 설계값 | 비고)
  const topRowsHtml = visibleTopFields.map(f => `
    <tr>
      <th colspan="2">${escapeHtml(f.label)}</th>
      <td colspan="4">${renderTopFieldCell(f, true)}</td>
    </tr>
  `).join('');

  const visibleSpecRows = (tpl.specRows || [])
    .map((r, origIdx) => ({ ...r, origIdx }))
    .filter(r => !hiddenRowSet.has(r.origIdx));

  const grpSpans = buildGroupSpans(visibleSpecRows.map(r => ({ group: r.grp || `__single_${r.origIdx}` })));

  const specRowsHtml = visibleSpecRows.map((r, vIdx) => {
    const idx = r.origIdx;
    const rowData = savedRows[idx] || {};
    const val = rowData.val || '';
    const unitVal = rowData.unit !== undefined ? rowData.unit : (r.unit || '-');
    const staticUnit = (rowData.unit && String(rowData.unit).trim()) ? rowData.unit : (r.unit || '-');
    const note = rowData.note || '';

    let itemTds = '';
    if (r.grp) {
      const grpTd = grpSpans[vIdx] > 0
        ? `<td class="c f2-grp" rowspan="${grpSpans[vIdx]}" style="width:10%;">${escapeHtml(r.grp)}</td>`
        : '';
      itemTds = `${grpTd}<td class="c" style="width:22%;">${escapeHtml(r.label)}</td>`;
    } else {
      itemTds = `<td class="c" colspan="2" style="width:32%;">${escapeHtml(r.label)}</td>`;
    }

    const unitCell = interactive && eq
      ? `<td class="c" style="width:14%;"><input type="text" class="f2-note-input f1-unit-input" list="banheeUnitPresets" style="text-align:center;" data-f1-row-unit="${escapeHtml(eq.id)}" data-idx="${idx}" value="${escapeHtml(unitVal)}" placeholder="${escapeHtml(r.unit || '-')}" title="단위를 직접 변경하거나 선택할 수 있습니다"></td>`
      : `<td class="c" style="width:14%;">${escapeHtml(staticUnit)}</td>`;

    const valCell = interactive && eq
      ? `<td class="c"><input type="text" class="f2-note-input" style="text-align:center;" data-f1-row-val="${escapeHtml(eq.id)}" data-idx="${idx}" value="${escapeHtml(val)}" placeholder="${escapeHtml(r.ph || '')}"></td>`
      : `<td class="c">${escapeHtml(val || (r.ph || ''))}</td>`;

    const noteCell = interactive && eq
      ? `<td><div class="f1-cell-flex"><input type="text" class="f2-note-input" data-f1-row-note="${escapeHtml(eq.id)}" data-idx="${idx}" value="${escapeHtml(note)}"><button type="button" class="f1-row-del-btn no-print" data-f1-hide-row="${escapeHtml(eq.id)}" data-idx="${idx}" title="이 설계값 항목 삭제">&times;</button></div></td>`
      : `<td>${escapeHtml(note)}</td>`;

    return `
      <tr>
        ${itemTds}
        ${unitCell}
        ${valCell}
        ${noteCell}
      </tr>
    `;
  }).join('');

  const customSpecRowsHtml = customRows.map(cr => {
    if (interactive && eq) {
      return `
        <tr class="f1-custom-row">
          <td class="c" style="width:10%;">
            <input type="text" class="f2-note-input" style="text-align:center;" data-f1-custom="${escapeHtml(eq.id)}" data-cid="${escapeHtml(cr.id)}" data-field="grp" value="${escapeHtml(cr.grp || '')}" placeholder="구분">
          </td>
          <td class="c" style="width:22%;">
            <input type="text" class="f2-note-input" style="text-align:center;" data-f1-custom="${escapeHtml(eq.id)}" data-cid="${escapeHtml(cr.id)}" data-field="label" value="${escapeHtml(cr.label || '')}" placeholder="항목명 입력">
          </td>
          <td class="c" style="width:14%;">
            <input type="text" class="f2-note-input f1-unit-input" list="banheeUnitPresets" style="text-align:center;" data-f1-custom="${escapeHtml(eq.id)}" data-cid="${escapeHtml(cr.id)}" data-field="unit" value="${escapeHtml(cr.unit || '')}" placeholder="단위">
          </td>
          <td class="c">
            <input type="text" class="f2-note-input" style="text-align:center;" data-f1-custom="${escapeHtml(eq.id)}" data-cid="${escapeHtml(cr.id)}" data-field="val" value="${escapeHtml(cr.val || '')}" placeholder="설계값">
          </td>
          <td>
            <div class="f1-cell-flex">
              <input type="text" class="f2-note-input" data-f1-custom="${escapeHtml(eq.id)}" data-cid="${escapeHtml(cr.id)}" data-field="note" value="${escapeHtml(cr.note || '')}" placeholder="비고">
              <button type="button" class="f1-row-del-btn no-print" data-f1-del-custom="${escapeHtml(eq.id)}" data-cid="${escapeHtml(cr.id)}" title="추가 항목 삭제">&times;</button>
            </div>
          </td>
        </tr>
      `;
    }
    const itemTds = cr.grp
      ? `<td class="c f2-grp" style="width:10%;">${escapeHtml(cr.grp)}</td><td class="c" style="width:22%;">${escapeHtml(cr.label || '')}</td>`
      : `<td class="c" colspan="2" style="width:32%;">${escapeHtml(cr.label || '')}</td>`;
    return `
      <tr>
        ${itemTds}
        <td class="c" style="width:14%;">${escapeHtml(cr.unit || '-')}</td>
        <td class="c">${escapeHtml(cr.val || '')}</td>
        <td>${escapeHtml(cr.note || '')}</td>
      </tr>
    `;
  }).join('');

  const protVal = saved.protection !== undefined ? saved.protection : tpl.protection;
  const protRow = tpl.protection !== undefined ? `
    <tr>
      <td class="c f2-grp" colspan="2">${escapeHtml(tpl.protectionLabel || '보호 장치')}</td>
      <td class="c">-</td>
      <td colspan="2" style="text-align:center;font-size:11.5px;">
        ${interactive && eq
          ? `<input type="text" class="f2-note-input" style="text-align:center;" data-f1-protection="${escapeHtml(eq.id)}" value="${escapeHtml(protVal || '')}" placeholder="${escapeHtml(tpl.protection || '보호 장치 내용 입력 (해당 시)')}">`
          : escapeHtml(protVal || '')}
      </td>
    </tr>
  ` : '';

  return `
    <div class="a4-sheet form2-page" data-f1-page-equip="${eq ? escapeHtml(eq.id) : ''}">
      ${editBar}
      ${dupBannerHtml}
      <div class="form-kicker">■ 기계설비 유지관리기준 [별지 제1호서식]</div>
      <h2 class="form-title" style="margin-bottom:4px;">${escapeHtml(tpl.title)}</h2>
      <div class="f2-pageno">(${pageNum} 쪽)</div>
      <table class="f2-tbl f2-stack-top">
        <colgroup>
          <col style="width:12%;">
          <col style="width:20%;">
          <col style="width:12%;">
          <col style="width:20%;">
          <col style="width:14%;">
          <col style="width:22%;">
        </colgroup>
        <tr>
          <th>점검자</th>
          <td>${escapeHtml(dispInspector)}</td>
          <th>점검일자</th>
          <td>${escapeHtml(dispDate)}</td>
          <th>설치위치(No.)</th>
          <td>${dispLocationHtml}</td>
        </tr>
        ${topRowsHtml}
      </table>
      <table class="f2-tbl f2-stack-bottom">
        <colgroup>
          <col style="width:11%;">
          <col style="width:21%;">
          <col style="width:14%;">
          <col style="width:27%;">
          <col style="width:27%;">
        </colgroup>
        <tr class="f2-head-row">
          <th colspan="2">항 목</th>
          <th>단 위</th>
          <th>설계값</th>
          <th>비 고</th>
        </tr>
        ${specRowsHtml}
        ${customSpecRowsHtml}
        ${protRow}
      </table>

      <div class="f2-guide">
        <div class="f2-guide-head">작 성 방 법</div>
        <ol>
          <li>설계값은 설계도면에 명시된 값을 우선으로 하되, 부득이한 경우 장비의 명판값으로 할 수 있다.</li>
          <li>설계값이 변경될 경우 비고에 기록하고, 필요 시 현황표를 갱신한다.</li>
          ${tpl.extraNote ? `<li>${escapeHtml(tpl.extraNote.replace(/^3\.\s*/, ''))}</li>` : ''}
        </ol>
      </div>
      <div class="f2-paper-spec">210mm×297mm[백상지 80g/㎡]</div>
    </div>
  `;
}

export function renderInventorySummaryTableHtml({ db, allEquipments = null, facility, address, inspector, baseDate }) {
  const summaries = getGroupSummary(db.equipments);
  const dupAnalysis = findDuplicateEquipCodes(allEquipments || db.equipments || []);
  const dupByEquipId = dupAnalysis.dupByEquipId;
  const summaryRows = [];
  for (let i = 0; i < summaries.length; i += 2) {
    const a = summaries[i];
    const b = summaries[i + 1];
    summaryRows.push(`
      <tr>
        <td class="c">${a.no}</td>
        <td>${escapeHtml(a.name)}</td>
        <td class="c">${a.hasAny ? '☑ 대상' : '☐ 해당없음'}</td>
        <td class="c">${a.count}종 (${a.totalQty}대)</td>
        <td class="c">${a.perfCount}대</td>
        ${b ? `
          <td class="c">${b.no}</td>
          <td>${escapeHtml(b.name)}</td>
          <td class="c">${b.hasAny ? '☑ 대상' : '☐ 해당없음'}</td>
          <td class="c">${b.count}종 (${b.totalQty}대)</td>
          <td class="c">${b.perfCount}대</td>
        ` : '<td colspan="5"></td>'}
      </tr>
    `);
  }

  const sortedEquips = db.equipments.slice().sort((a, b) => {
    const ga = (CAT_GROUP_MAP[a.cat] && CAT_GROUP_MAP[a.cat].no) || 99;
    const gb = (CAT_GROUP_MAP[b.cat] && CAT_GROUP_MAP[b.cat].no) || 99;
    if (ga !== gb) return ga - gb;
    return String(a.id).localeCompare(String(b.id));
  });

  const rows = sortedEquips.map((e, idx) => {
    const grp = CAT_GROUP_MAP[e.cat] || { no: 13, name: '기타 설비' };
    const dup = dupByEquipId.get(e.id);
    const dispId = getDisplayEquipCode(e.id);
    return `
      <tr${dup ? ' class="f1-dup-row"' : ''}>
        <td class="c">${idx + 1}</td>
        <td><span style="font-weight:700;">${grp.no}. ${escapeHtml(grp.name)}</span><br><span style="color:#475569;font-size:11px;">${escapeHtml(CAT_LABEL[e.cat] || e.cat)}</span></td>
        <td class="c"><span${dup ? ' style="color:#dc2626;font-weight:800;"' : ''}>${escapeHtml(dispId)}</span>${dup ? '<div><span class="f1-dup-warn-tag">번호 겹침</span></div>' : ''}<br><span style="color:#475569;font-size:11px;">${escapeHtml(e.building)} ${escapeHtml(e.floor)} ${escapeHtml(e.location)}</span></td>
        <td>${escapeHtml(e.name)}</td>
        <td>${escapeHtml(e.maker || '[미기입]')}<br><span style="color:#475569;font-size:11px;">${escapeHtml(e.model || '-')} ${e.mfgDate ? `(${escapeHtml(e.mfgDate)})` : ''}</span></td>
        <td>${escapeHtml(e.capacity || '[확인 필요]')}<br><span style="color:#475569;font-size:11px;">${escapeHtml(e.power || '-')}</span></td>
        <td class="num">${escapeHtml(e.qty || 1)}</td>
        <td class="c">${escapeHtml(e.cycle)}</td>
        <td class="c">${escapeHtml(e.perfTarget)}</td>
        <td>${escapeHtml(e.ref || '')}</td>
      </tr>
    `;
  }).join('');

  const summaryDupCount = sortedEquips.filter(e => dupByEquipId.has(e.id)).length;
  const summaryDupBanner = summaryDupCount > 0 ? `
    <div class="f1-dup-banner">
      <strong>⚠ 번호 겹침 장비 ${summaryDupCount}대 감지:</strong>
      아래 표에 빨간색 <span class="f1-dup-warn-tag">번호 겹침</span>으로 표시된 장비들의 번호를 정리해 주세요.
    </div>
  ` : '';

  return `
    <div class="a4-sheet">
      ${summaryDupBanner}
      <div class="form-kicker">■ 기계설비 유지관리기준 [별지 제1호서식] 요약 일람표</div>
      <h2 class="form-title">기계설비 전체 등록 요약 일람표</h2>
      <table class="form-meta-tbl">
        <tr>
          <th style="width:15%;">건축물(상호/명칭)</th>
          <td style="width:35%;">${escapeHtml(facility)}</td>
          <th style="width:15%;">작성 기준일</th>
          <td style="width:35%;">${escapeHtml(baseDate)}</td>
        </tr>
        <tr>
          <th>현장 주소</th>
          <td>${escapeHtml(address || '[주소 기입]')}</td>
          <th>유지관리자(점검자)</th>
          <td>${escapeHtml(inspector)} (등록 ${db.equipments.length}대 / 성능점검 ${db.equipments.filter(e => e.perfTarget === '대상').length}대)</td>
        </tr>
      </table>
      <table class="form-tbl" style="margin-bottom:12px;">
        <thead>
          <tr>
            <th style="width:36px;">No</th>
            <th>법정 대분류 (별표 1)</th>
            <th style="width:76px;">대상 여부</th>
            <th style="width:94px;">등록(수량)</th>
            <th style="width:66px;">성능점검</th>
            <th style="width:36px;">No</th>
            <th>법정 대분류 (별표 1)</th>
            <th style="width:76px;">대상 여부</th>
            <th style="width:94px;">등록(수량)</th>
            <th style="width:66px;">성능점검</th>
          </tr>
        </thead>
        <tbody>${summaryRows.join('')}</tbody>
      </table>
      <table class="form-tbl">
        <thead>
          <tr>
            <th style="width:34px;">연번</th>
            <th style="width:130px;">법정 대분류 / 세부종류</th>
            <th style="width:124px;">장비번호 / 설치위치</th>
            <th>세부 설비명</th>
            <th style="width:118px;">제조사 / 모델(제조년월)</th>
            <th style="width:126px;">규격·용량 / 전원사양</th>
            <th style="width:38px;">수량</th>
            <th style="width:62px;">점검주기</th>
            <th style="width:64px;">성능점검</th>
            <th>비고(근거)</th>
          </tr>
        </thead>
        <tbody>${rows || '<tr><td colspan="10" class="c">등록된 설비가 없습니다.</td></tr>'}</tbody>
      </table>
    </div>
  `;
}

export function renderInventoryReportHtml({ db, allEquipments = null, facility, address, inspector, baseDate, year, half, scope = 'all' }) {
  const siteEquips = allEquipments || db.equipments || [];
  const dupByEquipId = findDuplicateEquipCodes(siteEquips).dupByEquipId;

  if (scope === 'cover') {
    return renderForm1CoverPageHtml({ db, allEquipments: siteEquips, facility, address, inspector, year, half, pageNum: 1 });
  }
  if (scope === 'summary') {
    return renderInventorySummaryTableHtml({ db, allEquipments: siteEquips, facility, address, inspector, baseDate });
  }
  if (scope.startsWith('equip:')) {
    const eqId = scope.slice(6);
    const eq = db.equipments.find(e => e.id === eqId);
    if (!eq) return `<div class="a4-sheet"><div class="empty-state">선택한 장비를 찾을 수 없습니다.</div></div>`;
    return renderIndividualInventoryPageHtml({ eq, catCode: eq.cat, inspector, baseDate, pageNum: 1, interactive: true, dupInfo: dupByEquipId.get(eq.id) || null });
  }
  if (scope.startsWith('blank:')) {
    const catCode = scope.slice(6);
    const tpl = getForm1Template(catCode);
    return renderIndividualInventoryPageHtml({ eq: null, catCode, inspector, baseDate, pageNum: tpl.pageNo || 2, interactive: false });
  }

  // 기본 'all': 1쪽 총괄표 + 등록 장비별 개별 현황표 (각 1쪽)
  const pages = [renderForm1CoverPageHtml({ db, allEquipments: siteEquips, facility, address, inspector, year, half, pageNum: 1 })];
  const sortedEquips = db.equipments.slice().sort((a, b) => {
    const ga = (CAT_GROUP_MAP[a.cat] && CAT_GROUP_MAP[a.cat].no) || 99;
    const gb = (CAT_GROUP_MAP[b.cat] && CAT_GROUP_MAP[b.cat].no) || 99;
    if (ga !== gb) return ga - gb;
    return String(a.id).localeCompare(String(b.id));
  });
  sortedEquips.forEach((eq, idx) => {
    pages.push(renderIndividualInventoryPageHtml({ eq, catCode: eq.cat, inspector, baseDate, pageNum: idx + 2, interactive: true, dupInfo: dupByEquipId.get(eq.id) || null }));
  });
  return pages.join('');
}

// =========================================================================
// 2. [별지 제2호서식] 1쪽 총괄표 (PDF 1쪽 원본 양식 100% 준수)
// =========================================================================
function buildGroupSpans(list) {
  const spans = new Array(list.length).fill(0);
  let i = 0;
  while (i < list.length) {
    let j = i + 1;
    while (j < list.length && list[j].group === list[i].group) j++;
    spans[i] = j - i;
    i = j;
  }
  return spans;
}

function getCoverItemStatus(item, equipments, year, half) {
  const codes = new Set([item.code, ...(item.altCodes || [])]);
  if (item.code === 'REN_GEO') codes.add('REN');
  const matched = equipments.filter(e => codes.has(e.cat));
  if (!matched.length) return { checked: false, result: '' };
  const results = matched.map(e => getEquipmentPeriodResultSymbol(e, year, half)).filter(Boolean);
  let res = '';
  if (results.includes('×')) res = '×';
  else if (results.includes('○')) res = '○';
  else if (results.includes('/')) res = '/';
  return { checked: true, result: res };
}

export function renderForm2CoverPageHtml({ db, facility, address, inspector, year, half, pageNum = 1 }) {
  const leftSpans = buildGroupSpans(FORM2_COVER_LEFT);
  const rightSpans = buildGroupSpans(FORM2_COVER_RIGHT);
  const periodText = half === '상반기'
    ? `${year}년  01월  01일부터    ${year}년  06월  30일까지`
    : `${year}년  07월  01일부터    ${year}년  12월  31일까지`;

  const rowHtml = [];
  for (let i = 0; i < FORM2_COVER_LEFT.length; i++) {
    const L = FORM2_COVER_LEFT[i];
    const R = FORM2_COVER_RIGHT[i];
    const lStat = getCoverItemStatus(L, db.equipments, year, half);
    const rStat = getCoverItemStatus(R, db.equipments, year, half);

    const leftGroupTd = leftSpans[i] > 0
      ? `<td class="c f2-grp" rowspan="${leftSpans[i]}">${escapeHtml(L.group).replace(/\n/g, '<br>')}</td>`
      : '';
    const rightGroupTd = rightSpans[i] > 0
      ? `<td class="c f2-grp" rowspan="${rightSpans[i]}">${escapeHtml(R.group).replace(/\n/g, '<br>')}</td>`
      : '';

    rowHtml.push(`
      <tr>
        ${leftGroupTd}
        <td class="c">${escapeHtml(L.label).replace(/\n/g, '<br>')}</td>
        <td class="c f2-chk">${lStat.checked ? '[ v ]' : '[ &nbsp;&nbsp; ]'}</td>
        <td class="c f2-res">${escapeHtml(lStat.result)}</td>
        ${rightGroupTd}
        <td class="c">${escapeHtml(R.label).replace(/\n/g, '<br>')}</td>
        <td class="c f2-chk">${rStat.checked ? '[ v ]' : '[ &nbsp;&nbsp; ]'}</td>
        <td class="c f2-res">${escapeHtml(rStat.result)}</td>
      </tr>
    `);
  }

  return `
    <div class="a4-sheet form2-page">
      <div class="form-kicker">■ 기계설비 유지관리기준 [별지 제2호서식]</div>
      <h2 class="form-title" style="margin-bottom:4px;">기계설비 유지관리 대상 점검표</h2>
      <div class="f2-pageno">(${pageNum} 쪽)</div>
      <table class="f2-tbl">
        <tr>
          <th style="width:14%;">상호(명칭)</th>
          <td colspan="3" style="width:36%;">${escapeHtml(facility)}</td>
          <th style="width:14%;">현장주소</th>
          <td colspan="3" style="width:36%;">${escapeHtml(address || '')}</td>
        </tr>
        <tr class="f2-head-row">
          <th style="width:14%;">구분</th>
          <th style="width:20%;">대상설비</th>
          <th style="width:8%;">대상</th>
          <th style="width:8%;">점검<br>결과</th>
          <th style="width:15%;">구분</th>
          <th style="width:19%;">대상설비</th>
          <th style="width:8%;">대상</th>
          <th style="width:8%;">점검<br>결과</th>
        </tr>
        ${rowHtml.join('')}
      </table>

      <div class="f2-period-line">점검기간 : &nbsp;${escapeHtml(periodText)}</div>
      <div class="f2-sign-line">점검자 : &nbsp;&nbsp;${escapeHtml(inspector)}&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;(서 명)</div>

      <div class="f2-guide">
        <div class="f2-guide-head">작 성 방 법</div>
        <ol>
          <li>해당 건축물등의 특성과 현장 여건에 적합하도록 점검대상 기계설비 및 점검표를 추가ㆍ변경할 수 있다.</li>
          <li>[ ]에는 점검대상 기계설비에 해당하는 경우 v 표시를 한다.</li>
          <li>점검결과에는 [적합 ○, 조치필요 ×, 해당없음 /]을 표기한다.</li>
          <li>별표 1 및 별표 2를 참조하여 점검표를 작성하고, 고장 등으로 장기간 사용되지 않는 기계설비도 포함하되 점검결과에는 [미사용]을 표기한다.</li>
        </ol>
      </div>
      <div class="f2-paper-spec">210mm×297mm[백상지 80g/㎡]</div>
    </div>
  `;
}

// =========================================================================
// 3. [별지 제2호서식] 2쪽~29쪽 개별 설비/장비 점검표 (인터랙티브 체크 + 출력)
// =========================================================================
function defaultCycleShort(cycleStr) {
  if (!cycleStr) return '반기';
  if (cycleStr.includes('월')) return '월간';
  if (cycleStr.includes('분기')) return '분기';
  if (cycleStr.includes('주')) return '주간';
  if (cycleStr.includes('일')) return '일일';
  return '반기';
}

export function renderIndividualChecklistPageHtml({
  eq = null,
  catCode,
  inspector,
  baseDate,
  year,
  half,
  pageNum = 2,
  interactive = false
}) {
  const tpl = getForm2Template(eq ? eq.cat : catCode);
  const pKey = getPeriodKey(year, half);
  const saved = (eq && eq.checklists && eq.checklists[pKey]) || null;
  const fallbackLog = eq ? findCheckLogForPeriod(eq, year, half) : null;

  const dispInspector = (saved && saved.inspector) || inspector || '';
  const dispDate = (saved && saved.date) || (fallbackLog && fallbackLog.date) || baseDate || '';
  const dispLocation = eq
    ? `${eq.location || `${eq.building} ${eq.floor}`} (${getDisplayEquipCode(eq.id)}${eq.name ? ` · ${eq.name}` : ''})`
    : '';
  const defaultCycle = eq ? defaultCycleShort(eq.cycle) : '';
  const cycles = ['일일', '주간', '월간', '분기', '반기'];

  const eqTip = eq ? getEquipmentStatutoryTip(eq.cat) : null;
  const fieldHintBox = (interactive && eq && eqTip) ? `
    <details class="f2-practitioner-tip no-print">
      <summary>
        <span>이 설비 현장 점검 기준치 · 실무 조치 TIP 보기 <small>(인쇄 시 자동 제외)</small></span>
        <span class="badge badge-primary">실무 기준</span>
      </summary>
      <div class="f2-practitioner-tip-body">
        ${eqTip.fieldCriteria ? `<div><strong>정량 기준치:</strong> ${escapeHtml(eqTip.fieldCriteria)}</div>` : ''}
        ${eqTip.actionTip ? `<div><strong>현장 조치 요령:</strong> ${escapeHtml(eqTip.actionTip)}</div>` : ''}
        ${eqTip.otherLaw ? `<div><strong>타 법령 연계:</strong> ${escapeHtml(eqTip.otherLaw)}</div>` : ''}
      </div>
    </details>
  ` : '';

  const editBar = (interactive && eq) ? `
    <div class="f2-edit-bar no-print" data-checklist-equip="${escapeHtml(eq.id)}">
      <span class="f2-edit-hint">셀을 클릭해 <strong>점검주기(V)</strong>와 <strong>점검결과(○/×//)</strong>를 체크한 뒤 저장하세요.</span>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button type="button" class="btn btn-ok-soft btn-xs" data-f2-all-ok="${escapeHtml(eq.id)}">전체 적합(○)</button>
        <button type="button" class="btn btn-secondary btn-xs" data-f2-clear="${escapeHtml(eq.id)}">체크 지우기</button>
        <button type="button" class="btn btn-primary btn-xs" data-f2-save="${escapeHtml(eq.id)}">이 점검표 저장</button>
      </div>
    </div>
    ${fieldHintBox}
  ` : '';

  // 28쪽 특수 양식: 자동제어 중앙감시반
  if (tpl.specialCentral) {
    const grpSpans = buildGroupSpans(tpl.rows.map(r => ({ group: r.grp })));
    const subSpans = buildGroupSpans(tpl.rows.map(r => ({ group: `${r.grp}|${r.sub}` })));

    const rowsHtml = tpl.rows.map((r, idx) => {
      const itemData = (saved && saved.items && saved.items[idx]) || {};
      const itemCols = r.sub
        ? `${grpSpans[idx] > 0 ? `<td class="c f2-grp" rowspan="${grpSpans[idx]}">${escapeHtml(r.grp)}</td>` : ''}${subSpans[idx] > 0 ? `<td class="c f2-sub" rowspan="${subSpans[idx]}">${escapeHtml(r.sub)}</td>` : ''}`
        : (grpSpans[idx] > 0 ? `<td class="c f2-grp" colspan="2" rowspan="${grpSpans[idx]}">${escapeHtml(r.grp)}</td>` : '');

      const cycleTds = cycles.map(c => {
        const val = (itemData.cycles && itemData.cycles[c]) || '';
        return interactive && eq
          ? `<td class="c f2-cell-btn" data-f2-central-cell="${escapeHtml(eq.id)}" data-idx="${idx}" data-cycle="${c}">${escapeHtml(val)}</td>`
          : `<td class="c">${escapeHtml(val)}</td>`;
      }).join('');

      const noteVal = itemData.note || '';
      const noteCell = interactive && eq
        ? `<td><input type="text" class="f2-note-input" data-f2-note="${escapeHtml(eq.id)}" data-idx="${idx}" value="${escapeHtml(noteVal)}" placeholder=""></td>`
        : `<td>${escapeHtml(noteVal)}</td>`;

      return `<tr>${itemCols}<td>${escapeHtml(r.text)}</td>${cycleTds}${noteCell}</tr>`;
    }).join('');

    return `
      <div class="a4-sheet form2-page" data-f2-page-equip="${eq ? escapeHtml(eq.id) : ''}">
        ${editBar}
        <div class="form-kicker">■ 기계설비 유지관리기준 [별지 제2호서식]</div>
        <h2 class="form-title" style="margin-bottom:4px;">${escapeHtml(tpl.title)}</h2>
        <div class="f2-pageno">(${pageNum} 쪽)</div>
        <table class="f2-tbl f2-compact f2-stack-top">
          <colgroup>
            <col style="width:12%;">
            <col style="width:20%;">
            <col style="width:12%;">
            <col style="width:20%;">
            <col style="width:14%;">
            <col style="width:22%;">
          </colgroup>
          <tr>
            <th>점검자</th>
            <td>${escapeHtml(dispInspector)}</td>
            <th>점검일자</th>
            <td>${escapeHtml(dispDate)}</td>
            <th>설치위치(No.)</th>
            <td>${escapeHtml(dispLocation)}</td>
          </tr>
        </table>
        <table class="f2-tbl f2-compact f2-stack-bottom">
          <colgroup>
            <col style="width:9%;">
            <col style="width:10%;">
            <col style="width:41%;">
            <col style="width:4.4%;">
            <col style="width:4.4%;">
            <col style="width:4.4%;">
            <col style="width:4.4%;">
            <col style="width:4.4%;">
            <col style="width:18%;">
          </colgroup>
          <tr class="f2-head-row">
            <th colspan="2" rowspan="2">점검항목</th>
            <th rowspan="2">점검내용</th>
            <th colspan="5">점검결과</th>
            <th rowspan="2">비고</th>
          </tr>
          <tr class="f2-head-row">
            <th class="f2-cy">일<br>일</th>
            <th class="f2-cy">주<br>간</th>
            <th class="f2-cy">월<br>간</th>
            <th class="f2-cy">분<br>기</th>
            <th class="f2-cy">반<br>기</th>
          </tr>
          ${rowsHtml}
        </table>
        <div class="f2-guide">
          <div class="f2-guide-head">작 성 방 법</div>
          <ol>
            <li>점검내용에 따른 점검주기는 점검대상 기계설비의 특성 및 현장 여건에 맞게 설정하고, 이에 대한 세부 점검표를 자체적으로 구비하여 유지관리를 실시한다.</li>
            <li>점검결과에는 [적합 ○, 조치필요 ×, 해당없음 /]을 표기하고, 비고에는 조치필요 사유를 기록한다.</li>
            <li>점검대상 기계설비의 특성 및 현장 여건에 맞게 점검내용을 추가할 수 있다.</li>
          </ol>
        </div>
        <div class="f2-paper-spec">210mm×297mm[백상지 80g/㎡]</div>
      </div>
    `;
  }

  // 일반 27종 설비별 점검표 (2~27쪽, 29쪽)
  let flatIdx = 0;
  const rowsHtml = tpl.sections.map(sec => {
    return sec.items.map((text, itemPos) => {
      const idx = flatIdx++;
      const itemData = (saved && saved.items && saved.items[idx]) || {};
      const selCycle = itemData.cycle !== undefined ? itemData.cycle : (eq ? defaultCycle : '');
      const resVal = itemData.result || '';
      const noteVal = itemData.note || '';

      const secTd = itemPos === 0
        ? `<td class="c f2-grp" rowspan="${sec.items.length}">${escapeHtml(sec.name)}</td>`
        : '';

      const cycleTds = cycles.map(c => {
        const mark = selCycle === c ? 'v' : '';
        return interactive && eq
          ? `<td class="c f2-cell-btn" data-f2-cycle="${escapeHtml(eq.id)}" data-idx="${idx}" data-val="${c}">${mark}</td>`
          : `<td class="c">${mark}</td>`;
      }).join('');

      const resTd = interactive && eq
        ? `<td class="c f2-cell-btn f2-res" data-f2-result="${escapeHtml(eq.id)}" data-idx="${idx}">${escapeHtml(resVal)}</td>`
        : `<td class="c f2-res">${escapeHtml(resVal)}</td>`;

      const noteTd = interactive && eq
        ? `<td><input type="text" class="f2-note-input" data-f2-note="${escapeHtml(eq.id)}" data-idx="${idx}" value="${escapeHtml(noteVal)}" placeholder=""></td>`
        : `<td>${escapeHtml(noteVal)}</td>`;

      return `<tr>${secTd}<td class="f2-item-text">- ${escapeHtml(text)}</td>${cycleTds}${resTd}${noteTd}</tr>`;
    }).join('');
  }).join('');

  return `
    <div class="a4-sheet form2-page" data-f2-page-equip="${eq ? escapeHtml(eq.id) : ''}">
      ${editBar}
      <div class="form-kicker">■ 기계설비 유지관리기준 [별지 제2호서식]</div>
      <h2 class="form-title" style="margin-bottom:4px;">${escapeHtml(tpl.title)}</h2>
      <div class="f2-pageno">(${pageNum} 쪽)</div>
      <table class="f2-tbl f2-stack-top">
        <colgroup>
          <col style="width:12%;">
          <col style="width:20%;">
          <col style="width:12%;">
          <col style="width:20%;">
          <col style="width:14%;">
          <col style="width:22%;">
        </colgroup>
        <tr>
          <th>점검자</th>
          <td>${escapeHtml(dispInspector)}</td>
          <th>점검일자</th>
          <td>${escapeHtml(dispDate)}</td>
          <th>설치위치(No.)</th>
          <td>${escapeHtml(dispLocation)}</td>
        </tr>
      </table>
      <table class="f2-tbl f2-stack-bottom">
        <colgroup>
          <col style="width:11%;">
          <col style="width:42%;">
          <col style="width:4.4%;">
          <col style="width:4.4%;">
          <col style="width:4.4%;">
          <col style="width:4.4%;">
          <col style="width:4.4%;">
          <col style="width:10%;">
          <col style="width:15%;">
        </colgroup>
        <tr class="f2-head-row">
          <th rowspan="2">점검항목</th>
          <th rowspan="2">점검내용</th>
          <th colspan="5">점검주기</th>
          <th rowspan="2">점검결과</th>
          <th rowspan="2">비고</th>
        </tr>
        <tr class="f2-head-row">
          <th class="f2-cy">일<br>일</th>
          <th class="f2-cy">주<br>간</th>
          <th class="f2-cy">월<br>간</th>
          <th class="f2-cy">분<br>기</th>
          <th class="f2-cy">반<br>기</th>
        </tr>
        ${rowsHtml}
      </table>

      <div class="f2-guide">
        <div class="f2-guide-head">작 성 방 법</div>
        <ol>
          <li>점검내용에 따른 점검주기는 점검대상 기계설비의 특성 및 현장 여건에 맞게 설정하고, 이에 대한 세부 점검표를 자체적으로 구비하여 유지관리를 실시한다.</li>
          <li>점검결과에는 [적합 ○, 조치필요 ×, 해당없음 /]을 표기하고, 비고에는 조치필요 사유를 기록한다.</li>
          <li>점검대상 기계설비의 특성 및 현장 여건에 맞게 점검내용을 추가할 수 있다.</li>
          ${tpl.extraNote ? `<li>${escapeHtml(tpl.extraNote.replace(/^4\.\s*/, ''))}</li>` : ''}
        </ol>
      </div>
      <div class="f2-paper-spec">210mm×297mm[백상지 80g/㎡]</div>
    </div>
  `;
}

// =========================================================================
// 4. [별지 제2호서식] 통합 렌더러 (scope에 따라 총괄표/개별장비/빈서식 출력)
// =========================================================================
export function renderChecklistReportHtml({ db, facility, address, inspector, baseDate, year, half, scope = 'all' }) {
  if (scope === 'cover') {
    return renderForm2CoverPageHtml({ db, facility, address, inspector, year, half, pageNum: 1 });
  }

  if (scope.startsWith('equip:')) {
    const eqId = scope.slice(6);
    const eq = db.equipments.find(e => e.id === eqId);
    if (!eq) {
      return `<div class="a4-sheet"><div class="empty-state">선택한 장비를 찾을 수 없습니다.</div></div>`;
    }
    return renderIndividualChecklistPageHtml({
      eq,
      catCode: eq.cat,
      inspector,
      baseDate,
      year,
      half,
      pageNum: 1,
      interactive: true
    });
  }

  if (scope.startsWith('blank:')) {
    const catCode = scope.slice(6);
    const tpl = getForm2Template(catCode);
    return renderIndividualChecklistPageHtml({
      eq: null,
      catCode,
      inspector,
      baseDate,
      year,
      half,
      pageNum: tpl.pageNo || 2,
      interactive: false
    });
  }

  // 기본값 'all': 1쪽 총괄표 + 등록된 모든 장비 개별 점검표 (장비별 각 1쪽)
  const pages = [renderForm2CoverPageHtml({ db, facility, address, inspector, year, half, pageNum: 1 })];
  const sortedEquips = db.equipments.slice().sort((a, b) => {
    const ga = (CAT_GROUP_MAP[a.cat] && CAT_GROUP_MAP[a.cat].no) || 99;
    const gb = (CAT_GROUP_MAP[b.cat] && CAT_GROUP_MAP[b.cat].no) || 99;
    if (ga !== gb) return ga - gb;
    return String(a.id).localeCompare(String(b.id));
  });

  sortedEquips.forEach((eq, idx) => {
    pages.push(renderIndividualChecklistPageHtml({
      eq,
      catCode: eq.cat,
      inspector,
      baseDate,
      year,
      half,
      pageNum: idx + 2,
      interactive: true
    }));
  });

  return pages.join('');
}

// =========================================================================
// 5. QR 라벨 시트
// =========================================================================
export function renderQrLabelsSheetHtml({ db, allEquipments = null, facility }) {
  if (!db.equipments.length) {
    return `<div class="a4-sheet"><div class="empty-state">등록된 설비가 없어 QR 라벨을 생성할 수 없습니다.</div></div>`;
  }
  const dupByEquipId = findDuplicateEquipCodes(allEquipments || db.equipments || []).dupByEquipId;
  const cards = db.equipments.map(e => {
    const payload = buildEquipmentQrPayload(e.id);
    const svg = generateQrSvg(payload, 112);
    const dup = dupByEquipId.get(e.id);
    const dispCode = getDisplayEquipCode(e.id);
    return `
      <div class="qr-sheet-card">
        <div class="qr-sheet-svg">${svg}</div>
        <div class="qr-sheet-info">
          <div class="qr-sheet-facility">${escapeHtml(facility)}</div>
          <div class="qr-sheet-code">${escapeHtml(dispCode)}${dup ? ' <span class="f1-dup-warn-tag">번호 겹침</span>' : ''}</div>
          <div class="qr-sheet-name">${escapeHtml(e.name)}</div>
          <div class="qr-sheet-meta">${escapeHtml(e.location || `${e.building} ${e.floor}`)} · ${escapeHtml(e.cycle)}</div>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="a4-sheet qr-sheet-page">
      <div class="form-kicker">현장 부착용 기계설비 관리 QR 스티커 시트 (방수 라벨지 권장)</div>
      <h2 class="form-title">${escapeHtml(facility)} · 기계설비 QR 라벨 (${db.equipments.length}대)</h2>
      <div class="qr-sheet-grid">${cards}</div>
      <div class="form-footnote">※ 스마트폰 카메라 또는 앱 내 [QR 스캔]으로 읽으면 해당 장비의 제원·부속·점검 이력 화면으로 바로 이동합니다.</div>
    </div>
  `;
}
