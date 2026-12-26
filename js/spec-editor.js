import { getForm1Template } from './inventory-templates.js';
import { escapeHtml } from './utils.js';

/**
 * eq.inventorySpec 구조를 항상 안전하게 정규화합니다 (기존 v1/v2/v3 데이터 100% 호환).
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

// AI 명판 specValues 항목명과 [별지 제1호서식] 기본 행 자동 매칭
function matchSpecRowIndex(tpl, aiLabel = '', aiUnit = '') {
  const rows = tpl.specRows || [];
  if (!rows.length) return -1;
  const hay = `${aiLabel} ${aiUnit}`.toLowerCase().replace(/\s+/g, '');

  const matchers = [
    { q: /(회전수|rpm)/, r: /(회전수|rpm)/ },
    { q: /(양정|head|수두)/, r: /(양정)/ },
    { q: /(토출량|유량|순환량|lpm|m3\/h|㎥\/h)/, r: /(토출량|유량|순환량)/ },
    { q: /(풍량|cmh|cmm|l\/s)/, r: /(풍량|급기풍량|배기풍량)/ },
    { q: /(정압|차압|mmaq|pa)/, r: /(정압|차압)/ },
    { q: /(전압|volt|\d+v|380v|220v)/, r: /(전압)/ },
    { q: /(전류|amp|암페어)/, r: /(전류)/ },
    { q: /(출력|동력|용량|kw|hp)/, r: /(출력|동력|전동기용량|냉난방능력)/ },
    { q: /(냉매|r-?\d+)/, r: /(냉매|종류)/ },
    { q: /(안전밸브)/, r: /(안전밸브)/ },
    { q: /(소음|db)/, r: /(소음)/ },
    { q: /(기동방식)/, r: /(기동방식)/ },
    { q: /(냉수.*온도)/, r: /(냉수.*온도)/ },
    { q: /(냉수.*압력)/, r: /(냉수.*압력)/ },
    { q: /(냉각수.*온도)/, r: /(냉각수.*온도)/ },
    { q: /(냉각수.*압력)/, r: /(냉각수.*압력)/ },
    { q: /(온수.*온도|급탕.*온도)/, r: /(온수.*온도|2차측.*온도|1차측.*온도)/ },
    { q: /(온수.*압력|급탕.*압력)/, r: /(온수.*압력|2차측.*압력|1차측.*압력)/ },
    { q: /(연료|소비량)/, r: /(연료|소비량)/ },
    { q: /(배기가스.*온도)/, r: /(배기가스.*온도|온도)/ },
    { q: /(효율)/, r: /(효율)/ },
    { q: /(가습량)/, r: /(가습량)/ },
    { q: /(필터)/, r: /(필터)/ },
    { q: /(봉입압력|초기압력)/, r: /(봉입|압력)/ }
  ];

  // 1) 직접 포함 일치 우선
  for (let i = 0; i < rows.length; i++) {
    const target = `${rows[i].grp || ''}${rows[i].label || ''}`.toLowerCase().replace(/\s+/g, '');
    const cleanAi = String(aiLabel || '').toLowerCase().replace(/\s+/g, '');
    if (cleanAi.length >= 2 && (target.includes(cleanAi) || cleanAi.includes(target))) {
      return i;
    }
  }
  // 2) 규칙 매칭
  for (const m of matchers) {
    if (m.q.test(hay)) {
      const idx = rows.findIndex(row => m.r.test(`${row.grp || ''}${row.label || ''}${row.unit || ''}`.toLowerCase().replace(/\s+/g, '')));
      if (idx >= 0) return idx;
    }
  }
  return -1;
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
          <input type="text" class="f1-tbl-input" data-se-protection="1" value="${escapeHtml(state.protection !== undefined ? state.protection : tpl.protection)}" placeholder="${escapeHtml(tpl.protection)}">
        </td>
      </tr>
    ` : '';

    const metaCodeLine = currentMeta.code
      ? `<span class="equip-code">${escapeHtml(currentMeta.code)}</span>`
      : '';
    const metaLocLine = currentMeta.location
      ? `<span class="badge badge-gray">${escapeHtml(currentMeta.location)}</span>`
      : '';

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
            ${hiddenCount > 0 ? `<button type="button" class="btn btn-secondary btn-xs" data-se-restore="1">기본항목 복원 (${hiddenCount})</button>` : ''}
            <button type="button" class="btn btn-soft btn-xs" data-se-add-custom="1">+ 설계값 항목 추가</button>
          </div>
        </div>

        <div class="f1-live-table-wrap">
          <table class="f1-live-tbl">
            <tbody>
              ${topRowsHtml}
              ${tpl.simpleTable ? customRowsHtml : ''}
            </tbody>
            ${!tpl.simpleTable ? `
              <thead>
                <tr class="f1-live-subhead">
                  <th colspan="2" style="width:34%;">항 목 (구분 · 세부항목)</th>
                  <th style="width:12%;">단 위</th>
                  <th style="width:27%;">설 계 값</th>
                  <th style="width:27%;">비 고</th>
                </tr>
              </thead>
              <tbody>
                ${defaultRowsHtml}
                ${customRowsHtml}
                ${(!visibleDefaultRows.length && !state.customRows.length) ? '<tr><td colspan="5" class="c" style="padding:12px;color:var(--text-muted);">표시할 설계값 항목이 없습니다. [+ 설계값 항목 추가] 또는 [기본항목 복원]을 눌러 주세요.</td></tr>' : ''}
                ${protRowHtml}
              </tbody>
            ` : ''}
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

    if (focusSelector) {
      const target = container.querySelector(focusSelector);
      if (target) target.focus();
    }
  };

  render();

  return {
    setCat(newCat) {
      if (!newCat || newCat === activeCat) return;
      activeCat = newCat;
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
    applyValues({ cat, maker, model, capacity, power, formType, maxPress, mfgDate, ref, name, specValues = [] }) {
      if (cat && cat !== activeCat) {
        activeCat = cat;
        state.hiddenRowIds = [];
        state.hiddenTopKeys = [];
      }
      const tpl = getForm1Template(activeCat);
      const valMap = { maker, model, capacity, power, mfgDate, ref, name };
      (tpl.topFields || []).forEach(f => {
        if (f.checks) return;
        if (f.autoFrom && valMap[f.autoFrom]) {
          state.top[f.key] = String(valMap[f.autoFrom]);
        } else if (f.key === 'type' && formType) {
          state.top[f.key] = String(formType);
        } else if (f.key === 'maxPress' && maxPress) {
          state.top[f.key] = String(maxPress);
        }
      });

      // 명판 세부 정격 수치 → 현황표 설계값 행 자동 매핑
      if (Array.isArray(specValues) && specValues.length) {
        specValues.forEach(sv => {
          if (!sv || !sv.value) return;
          const matchedIdx = matchSpecRowIndex(tpl, sv.label, sv.unit);
          if (matchedIdx >= 0) {
            if (!state.rows[matchedIdx]) state.rows[matchedIdx] = {};
            state.rows[matchedIdx].val = String(sv.value).trim();
          } else if (!tpl.simpleTable && sv.label) {
            const exists = state.customRows.some(r => r.label === sv.label);
            if (!exists) {
              state.customRows.push({
                id: 'cr_ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                grp: '명판',
                label: String(sv.label).trim(),
                unit: String(sv.unit || '-').trim(),
                val: String(sv.value).trim(),
                note: 'AI 명판 추출'
              });
            }
          }
        });
      }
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
