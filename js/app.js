import { STATUTORY_GROUPS, CAT_LABEL, CYCLE_MONTHS, SIM_PRESETS } from './constants.js';
import {
  dateISO, addMonthsISO, diffDays, formatDday, formatStamp,
  escapeHtml, sortLogs, getUrgentPart, compressImageFile,
  triggerDownload, csvEscape, parseCsv
} from './utils.js';
import {
  createDefaultDB, normalizeEquipmentObj, sanitizeLoadedDB,
  createNewSite, getActiveSite, countAllEquipments,
  computeSiteRollup, ensureBuildingInSite, syncSiteDerivedMeta,
  loadMainDB, saveMainDB, loadBackupMeta, saveBackupMeta,
  loadDriveConfig, saveDriveConfig, loadGeminiConfig, saveGeminiConfig
} from './storage.js';
import { DriveSyncManager, explainFilePickerError } from './drive-sync.js';
import { analyzeNameplateWithGemini } from './gemini-ocr.js';
import {
  buildEquipmentQrPayload, parseEquipmentIdFromQr,
  generateQrSvg, QrCameraScanner
} from './qr.js';
import {
  renderInventoryReportHtml, renderChecklistReportHtml, renderQrLabelsSheetHtml, getPeriodKey
} from './reports.js';
import { FORM2_TEMPLATES } from './checklist-templates.js';
import { FORM1_TEMPLATES, getForm1Template } from './inventory-templates.js';
import { BuildingDrawingController } from './building-drawing.js';
import { mountDesignSpecEditor, ensureInventorySpec, buildInventorySpecFromValues, countFilledInventorySpec } from './spec-editor.js';
import {
  generateNextEquipmentCode,
  parseEquipmentCode,
  getDisplayEquipCode,
  extractCoreEquipTag,
  getCategorySeqUsageMap,
  buildEquipmentCodeWithSeq,
  findDuplicateEquipCodes,
  healDuplicateSuffixIds,
  renameEquipmentWithCustomCode,
  findEquipmentByCodeOrTag,
  planBulkCodeRegeneration,
  applyBulkCodeRegeneration,
  bulkUpdateEquipments,
  bulkDeleteEquipments,
  findDuplicateOrMergeGroups,
  pickRecommendedPrimary,
  mergeEquipments
} from './equipment-bulk.js';
import {
  LAW_VERIFIED_META,
  PRACTICAL_LAW_TIPS,
  PERF_REVIEW_ITEMS,
  MANUAL_CHECKLIST_ITEMS,
  FIELD_SAFETY_CHECKLIST,
  VENDOR_REPORT_AUDIT_ITEMS,
  FIELD_QUICK_CRITERIA_ROWS,
  getEquipmentStatutoryTip,
  evaluateEquipmentAging,
  calcVBeltDeflection,
  calcPumpHeadAndInverter,
  interpolateWaterSaturation,
  runSiteComplianceAudit,
  renderPerformanceSampleTableHtml,
  computePerformanceSamplePlan
} from './statutory-tips.js';
import {
  initGlobalTableDragScroll,
  enhanceScrollableTables,
  createReportZoomController
} from './table-ux.js';

// --- App State ---
let rootDB = createDefaultDB(false);
let db = getActiveSite(rootDB); // 현재 활성 관리현장 (site)
let selectedId = null;
let activeView = 'dashboard';
let kpiFilter = 'all';
let buildingFilter = '';
let reportBuildingFilter = '';
let groupByBuilding = true;
let currentReport = 'inventory';
let currentHalf = (new Date().getMonth() + 1) <= 6 ? '상반기' : '하반기';
let currentReportYear = new Date().getFullYear();
let currentInventoryScope = 'all';
let currentChecklistScope = 'all';
let pendingPhotoDataUrl = '';
let editingPartId = null;
let editingLogId = null;
let pendingJsonPayload = null;
let pendingCsvRows = null;
let deferredInstallPrompt = null;
let currentQrEquipment = null;
let qrScanner = null;
let driveSync = null;
let buildingCtrl = null;
let regSpecEditor = null;
let reportZoomCtrl = null;
let currentTipIndex = 0;
let activeLawTab = 'audit';
let lawTipCategory = 'all';
let lawTipQuery = '';
let pendingDeleteSiteId = null;
let bulkMode = false;
let bulkSelectedIds = new Set();
let bulkMergeTargetIds = [];
let bulkMergePrimaryId = '';

// --- Toast ---
let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2700);
}

// --- Safe Confirm Modal ---
let confirmOnOk = null;
let confirmOnCancel = null;
function openConfirm({ title, desc, okText = '확인', okStyle = 'btn-danger', onOk, onCancel }) {
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmDesc').textContent = desc;
  const okBtn = document.getElementById('btnConfirmOk');
  okBtn.textContent = okText;
  okBtn.className = `btn btn-sm ${okStyle}`;
  confirmOnOk = onOk || null;
  confirmOnCancel = onCancel || null;
  document.getElementById('confirmModal').classList.add('open');
}
function closeConfirm(runCancel = false) {
  const cancelFn = confirmOnCancel;
  document.getElementById('confirmModal').classList.remove('open');
  confirmOnOk = null;
  confirmOnCancel = null;
  if (runCancel && typeof cancelFn === 'function') cancelFn();
}

// --- Shared Fullscreen Photo Lightbox ---
function openAppLightbox(src, title = '사진 크게 보기') {
  if (!src) return;
  const img = document.getElementById('appLightboxImg');
  const titleEl = document.getElementById('appLightboxTitle');
  const modal = document.getElementById('appLightboxModal');
  if (!img || !modal) return;
  img.src = src;
  if (titleEl) titleEl.textContent = title;
  modal.classList.add('open');
}
function closeAppLightbox() {
  const modal = document.getElementById('appLightboxModal');
  const img = document.getElementById('appLightboxImg');
  if (modal) modal.classList.remove('open');
  if (img) img.src = '';
}

// --- Persistence & Multi-Site Helpers ---
async function persistDB(options = {}) {
  if (db) syncSiteDerivedMeta(db);
  if (!options.keepTimestamp) rootDB.updatedAt = new Date().toISOString();
  const ok = await saveMainDB(rootDB);
  if (!ok) {
    showToast('기기 저장 공간이 부족합니다. Drive로 백업해 주세요.');
  }
  if (!options.fromRemoteSync && driveSync) {
    driveSync.markDirty();
  }
  updateBackupStats();
}

function renderSiteSwitchers() {
  const sites = (rootDB && rootDB.sites) || [];
  const opts = sites.map(s => {
    const bCnt = (s.buildings || []).length;
    return `<option value="${escapeHtml(s.id)}" ${s.id === rootDB.activeSiteId ? 'selected' : ''}>${escapeHtml(s.name)} (${bCnt}동)</option>`;
  }).join('');
  ['siteSwitchSide', 'siteSwitchMobile'].forEach(id => {
    const sel = document.getElementById(id);
    if (sel) {
      sel.innerHTML = opts;
      sel.value = rootDB.activeSiteId;
    }
  });
}

function populateBuildingSuggestions() {
  const blds = (db && Array.isArray(db.buildings) && db.buildings.length)
    ? db.buildings.map(b => b.name)
    : ['본관'];
  const dl = document.getElementById('buildingSuggestions');
  if (dl) {
    dl.innerHTML = blds.map(name => `<option value="${escapeHtml(name)}"></option>`).join('');
  }
  const regB = document.getElementById('regBuilding');
  if (regB && (!regB.value.trim() || !blds.includes(regB.value.trim()))) {
    if (!regB.value.trim()) regB.value = blds[0];
  }
}

async function switchActiveSite(siteId) {
  if (!rootDB.sites.some(s => s.id === siteId)) return;
  rootDB.activeSiteId = siteId;
  db = getActiveSite(rootDB);
  selectedId = db.equipments[0] ? db.equipments[0].id : null;
  kpiFilter = 'all';
  buildingFilter = '';
  reportBuildingFilter = '';
  bulkMode = false;
  bulkSelectedIds.clear();
  if (buildingCtrl) {
    buildingCtrl.selectedBuildingId = db.buildings[0] ? db.buildings[0].id : null;
    buildingCtrl.selectedDrawingId = db.drawings[0] ? db.drawings[0].id : null;
    buildingCtrl.mapBuildingFilter = '';
    if (buildingCtrl.batchController) buildingCtrl.batchController.uploadBuilding = '';
    buildingCtrl.selectedPinId = null;
  }
  const regB = document.getElementById('regBuilding');
  if (regB && db.buildings[0]) regB.value = db.buildings[0].name;
  syncFacilityMetaFromBuilding();
  renderSiteSwitchers();
  populateBuildingSuggestions();
  await persistDB({ keepTimestamp: true });
  if (activeView === 'dashboard') renderDashboard();
  if (activeView === 'building' && buildingCtrl) buildingCtrl.render();
  if (activeView === 'detail') renderDetail();
  if (activeView === 'report') renderReport();
  updateCodePreview();
  showToast(`관리현장 전환: ${db.name}`);
}

async function deleteSiteById(siteId) {
  const target = (rootDB.sites || []).find(x => x.id === siteId);
  if (!target) return;
  const wasActive = rootDB.activeSiteId === target.id;
  const isLastSite = rootDB.sites.length <= 1;

  if (isLastSite) {
    const fresh = createNewSite({
      name: '새 관리현장',
      managerName: target.managerName || '홍길동 (기계설비유지관리자)',
      firstBuildingName: '본관'
    });
    rootDB.sites = [fresh];
    rootDB.activeSiteId = fresh.id;
  } else {
    rootDB.sites = rootDB.sites.filter(x => x.id !== target.id);
    if (wasActive) {
      rootDB.activeSiteId = rootDB.sites[0].id;
    }
  }

  pendingDeleteSiteId = null;
  db = getActiveSite(rootDB);

  if (wasActive || isLastSite) {
    selectedId = db.equipments[0] ? db.equipments[0].id : null;
    kpiFilter = 'all';
    buildingFilter = '';
    reportBuildingFilter = '';
    bulkMode = false;
    bulkSelectedIds.clear();
    if (buildingCtrl) {
      buildingCtrl.selectedBuildingId = db.buildings[0] ? db.buildings[0].id : null;
      buildingCtrl.selectedDrawingId = db.drawings[0] ? db.drawings[0].id : null;
      buildingCtrl.selectedPinId = null;
    }
    const regB = document.getElementById('regBuilding');
    if (regB && db.buildings[0]) regB.value = db.buildings[0].name;
    syncFacilityMetaFromBuilding();
  }

  await persistDB();
  renderSiteSwitchers();
  populateBuildingSuggestions();
  renderSiteModalList();
  if (activeView === 'dashboard') renderDashboard();
  if (activeView === 'building' && buildingCtrl) buildingCtrl.render();
  if (activeView === 'detail') renderDetail();
  if (activeView === 'report') renderReport();
  updateCodePreview();
  showToast(isLastSite
    ? `"${target.name}" 현장을 삭제하고 빈 관리현장으로 초기화했습니다.`
    : `"${target.name}" 현장을 삭제했습니다.`);
}

function renderSiteModalList() {
  const wrap = document.getElementById('siteListContainer');
  if (!wrap) return;
  const sites = rootDB.sites || [];
  wrap.innerHTML = sites.map(s => {
    const isAct = s.id === rootDB.activeSiteId;
    const isConfirming = pendingDeleteSiteId === s.id;
    const isLast = sites.length <= 1;
    const rollup = computeSiteRollup(s);
    const areaText = rollup.totalFloorAreaSum > 0 ? `${rollup.totalFloorAreaSum.toLocaleString()}㎡` : '면적 미입력';
    return `
      <div class="site-modal-item ${isAct ? 'active' : ''} ${isConfirming ? 'confirming-delete' : ''}">
        <div class="site-modal-item-row">
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong>${escapeHtml(s.name)}</strong>
              ${isAct ? '<span class="badge badge-primary">현재 선택</span>' : ''}
              <span class="badge badge-gray">${rollup.buildingCount}동 · ${areaText}</span>
              <span class="badge badge-gray">장비 ${(s.equipments || []).length}대</span>
            </div>
            <div style="font-size:12px;color:var(--text-sub);margin-top:2px;">
              ${s.ownerManager ? `관리주체: ${escapeHtml(s.ownerManager)} · ` : ''}${escapeHtml(s.roadAddress || '주소 미입력')}
            </div>
          </div>
          <div class="site-modal-item-actions">
            ${!isAct ? `<button type="button" class="btn btn-primary btn-xs" data-site-switch="${escapeHtml(s.id)}">전환</button>` : ''}
            <button type="button" class="btn btn-danger-soft btn-xs" data-site-del="${escapeHtml(s.id)}">${isLast ? '삭제·비우기' : '삭제'}</button>
          </div>
        </div>
        ${isConfirming ? `
          <div class="site-delete-confirm-bar">
            <div style="font-size:12px;color:var(--danger);line-height:1.45;">
              ${isLast
                ? `<strong>"${escapeHtml(s.name)}"</strong>은 마지막 현장입니다. 삭제하면 소속 건물 ${rollup.buildingCount}동·장비 ${(s.equipments || []).length}대가 비워지고 빈 새 현장이 생성됩니다.`
                : `<strong>"${escapeHtml(s.name)}"</strong>과 소속 건물 ${rollup.buildingCount}동·장비 ${(s.equipments || []).length}대를 영구 삭제할까요?`}
            </div>
            <div style="display:flex;gap:6px;justify-content:flex-end;margin-top:6px;">
              <button type="button" class="btn btn-secondary btn-xs" data-site-del-cancel>취소</button>
              <button type="button" class="btn btn-danger btn-xs" data-site-del-ok="${escapeHtml(s.id)}">${isLast ? '삭제 후 초기화' : '삭제 확정'}</button>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');

  wrap.querySelectorAll('[data-site-switch]').forEach(btn => {
    btn.addEventListener('click', async () => {
      pendingDeleteSiteId = null;
      await switchActiveSite(btn.dataset.siteSwitch);
      document.getElementById('siteModal').classList.remove('open');
    });
  });

  wrap.querySelectorAll('[data-site-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.siteDel;
      pendingDeleteSiteId = (pendingDeleteSiteId === id) ? null : id;
      renderSiteModalList();
    });
  });

  wrap.querySelectorAll('[data-site-del-cancel]').forEach(btn => {
    btn.addEventListener('click', () => {
      pendingDeleteSiteId = null;
      renderSiteModalList();
    });
  });

  wrap.querySelectorAll('[data-site-del-ok]').forEach(btn => {
    btn.addEventListener('click', async () => {
      await deleteSiteById(btn.dataset.siteDelOk);
    });
  });
}

function openSiteModal() {
  pendingDeleteSiteId = null;
  renderSiteModalList();
  const mgrInp = document.getElementById('newSiteMgr');
  if (mgrInp && !mgrInp.value && db && db.managerName) mgrInp.value = db.managerName;
  document.getElementById('siteModal').classList.add('open');
}

async function applyLoadedDB(newDb, fromRemoteSync) {
  const sanitized = sanitizeLoadedDB(newDb, db && db.facilityMeta);
  if (!sanitized) return;
  rootDB = sanitized;
  db = getActiveSite(rootDB);
  buildingFilter = '';
  reportBuildingFilter = '';
  bulkMode = false;
  bulkSelectedIds.clear();
  if (!db.equipments.some(e => e.id === selectedId)) {
    selectedId = db.equipments[0] ? db.equipments[0].id : null;
  }
  if (buildingCtrl) {
    buildingCtrl.selectedBuildingId = db.buildings[0] ? db.buildings[0].id : null;
    buildingCtrl.selectedDrawingId = db.drawings[0] ? db.drawings[0].id : null;
    buildingCtrl.mapBuildingFilter = '';
    if (buildingCtrl.batchController) buildingCtrl.batchController.uploadBuilding = '';
  }
  await persistDB({ fromRemoteSync, keepTimestamp: fromRemoteSync });
  renderSiteSwitchers();
  populateBuildingSuggestions();
  syncFacilityMetaFromBuilding();
  if (activeView === 'dashboard') renderDashboard();
  if (activeView === 'building' && buildingCtrl) buildingCtrl.render();
  if (activeView === 'detail') renderDetail();
  if (activeView === 'report') renderReport();
  updateCodePreview();
}

function syncFacilityMetaFromBuilding() {
  if (!db) return;
  syncSiteDerivedMeta(db);
  document.getElementById('repFacilityName').value = db.facilityMeta.facilityName;
  document.getElementById('repAddress').value = db.facilityMeta.address || '';
  document.getElementById('repInspector').value = db.facilityMeta.inspector;
  renderSiteSwitchers();
  populateBuildingSuggestions();
}

// --- Code Generator (현장 전체 분류별 고유번호 CRAC-01/PMP-01/HX-01 + 순번 선택 + 번호 겹침 감지) ---
function generateNextCode(building, floor, cat) {
  return generateNextEquipmentCode(db.equipments, building, floor, cat);
}

function formatEquipCodeHtml(id) {
  const disp = getDisplayEquipCode(id);
  const parsed = parseEquipmentCode(disp);
  if (!parsed || !parsed.locationPrefix) return escapeHtml(disp || '');
  return `<span class="code-loc-prefix">${escapeHtml(parsed.locationPrefix)}-</span><span class="code-core-tag">${escapeHtml(parsed.coreTag)}</span>`;
}

function buildSeqSelectOptionsHtml(cat, { excludeId = '', selectedSeq = '', includeAuto = true } = {}) {
  const usage = getCategorySeqUsageMap(db.equipments, cat, { excludeId });
  const maxOpt = Math.max(50, usage.maxSeq + 10, Number(selectedSeq) || 0);
  const opts = [];
  if (includeAuto) {
    const nextStr = String(usage.nextSeq).padStart(2, '0');
    opts.push(`<option value="" ${selectedSeq === '' ? 'selected' : ''}>자동 (다음 번호: ${nextStr})</option>`);
  }
  for (let n = 1; n <= maxOpt; n++) {
    const nStr = String(n).padStart(2, '0');
    const usedList = usage.bySeq.get(n) || [];
    let label = `${nStr}`;
    if (usedList.length > 0) {
      const sample = usedList[0];
      const more = usedList.length > 1 ? ` 외 ${usedList.length - 1}` : '';
      label = `${nStr} (⚠ 번호 겹침 · ${sample.building || ''}-${sample.floor || ''} ${sample.name}${more})`;
    } else if (n === usage.nextSeq) {
      label = `${nStr} (추천 · 비어있음)`;
    }
    const isSel = String(selectedSeq) === String(n);
    opts.push(`<option value="${n}" ${isSel ? 'selected' : ''}>${escapeHtml(label)}</option>`);
  }
  opts.push(`<option value="__custom__" ${selectedSeq === '__custom__' ? 'selected' : ''}>직접 입력 (번호 지정)...</option>`);
  return opts.join('');
}

let lastRegSeqCat = '';

function populateRegisterSeqSelect({ resetToAuto = false } = {}) {
  const seqSel = document.getElementById('regSeq');
  const seqCustom = document.getElementById('regSeqCustom');
  const cat = document.getElementById('regCat') ? document.getElementById('regCat').value : 'PMP';
  if (!seqSel) return;

  const prevVal = resetToAuto ? '' : seqSel.value;
  seqSel.innerHTML = buildSeqSelectOptionsHtml(cat, { selectedSeq: prevVal, includeAuto: true });
  if (prevVal === '__custom__') {
    seqSel.value = '__custom__';
    if (seqCustom) seqCustom.style.display = 'block';
  } else if (prevVal && Array.from(seqSel.options).some(o => o.value === prevVal)) {
    seqSel.value = prevVal;
    if (seqCustom) seqCustom.style.display = 'none';
  } else {
    seqSel.value = '';
    if (seqCustom) {
      seqCustom.style.display = 'none';
      seqCustom.value = '';
    }
  }
  lastRegSeqCat = cat;
}

function getRegisterSelectedCodeInfo() {
  const b = document.getElementById('regBuilding') ? document.getElementById('regBuilding').value : '본관';
  const f = document.getElementById('regFloor') ? document.getElementById('regFloor').value : 'B1';
  const c = document.getElementById('regCat') ? document.getElementById('regCat').value : 'PMP';
  const seqSel = document.getElementById('regSeq');
  const seqCustom = document.getElementById('regSeqCustom');
  const rawSel = seqSel ? seqSel.value : '';

  let chosenSeq = null;
  if (rawSel === '__custom__') {
    const customNum = parseInt(seqCustom ? seqCustom.value : '', 10);
    if (!Number.isNaN(customNum) && customNum >= 1) chosenSeq = customNum;
  } else if (rawSel !== '') {
    const num = parseInt(rawSel, 10);
    if (!Number.isNaN(num) && num >= 1) chosenSeq = num;
  }

  if (chosenSeq !== null) {
    return buildEquipmentCodeWithSeq(db.equipments, b, f, c, chosenSeq);
  }
  const usage = getCategorySeqUsageMap(db.equipments, c);
  return buildEquipmentCodeWithSeq(db.equipments, b, f, c, usage.nextSeq);
}

function updateCodePreview({ resetSeq = false } = {}) {
  const b = document.getElementById('regBuilding').value;
  const f = document.getElementById('regFloor').value;
  const c = document.getElementById('regCat').value;
  const loc = document.getElementById('regLocation') ? document.getElementById('regLocation').value : '';
  populateRegisterSeqSelect({ resetToAuto: resetSeq || (lastRegSeqCat && lastRegSeqCat !== c) });

  const info = getRegisterSelectedCodeInfo();
  const previewBox = document.getElementById('genCodePreviewBox');
  const previewEl = document.getElementById('genCodePreview');
  if (previewEl) previewEl.innerHTML = formatEquipCodeHtml(info.displayId);
  if (previewBox) previewBox.classList.toggle('is-dup', info.isDuplicate);

  const coreTagEl = document.getElementById('genCodeCoreBadge');
  if (coreTagEl) {
    if (info.isDuplicate) {
      coreTagEl.className = 'badge badge-danger dup-code-warn-badge';
      coreTagEl.textContent = `번호 겹침 · ${info.coreTag}`;
    } else {
      coreTagEl.className = 'badge badge-ok';
      coreTagEl.textContent = info.coreTag ? `고유번호 ${info.coreTag}` : '현황표 자동 연동';
    }
  }

  const dupWarnEl = document.getElementById('genCodeDupWarn');
  let dupNoteText = '';
  if (info.isDuplicate) {
    const peerNames = info.conflicts.map(eq => `${getDisplayEquipCode(eq.id)} (${eq.name})`).join(', ');
    dupNoteText = `기존 장비 [${peerNames}]와 고유번호(${info.coreTag})가 겹칩니다. 그대로 등록할 수 있으며, 등록 후 현황표·목록에 빨간색 "번호 겹침" 경고가 표시됩니다.`;
  }
  if (dupWarnEl) {
    if (info.isDuplicate) {
      dupWarnEl.style.display = 'block';
      dupWarnEl.innerHTML = `<strong>⚠ 번호 겹침:</strong> ${escapeHtml(dupNoteText)}`;
    } else {
      dupWarnEl.style.display = 'none';
      dupWarnEl.textContent = '';
    }
  }

  if (regSpecEditor) {
    regSpecEditor.setMeta({
      code: info.displayId,
      location: loc || `${b || '본관'} ${f || 'B1'}`,
      isDuplicate: info.isDuplicate,
      dupNote: dupNoteText
    });
  }
  renderRegisterCategoryTip(c);
}

function renderRegisterCategoryTip(catCode) {
  const box = document.getElementById('regCategoryTipBox');
  if (!box) return;
  const tip = getEquipmentStatutoryTip(catCode);
  box.innerHTML = `
    <div class="inline-law-tip-head">
      <span class="badge badge-primary">실무 · 법령 TIP</span>
      <strong>${escapeHtml(tip.title)}</strong>
      <span class="inline-law-tip-basis">${escapeHtml(tip.basis)}</span>
    </div>
    <div class="inline-law-tip-body">${escapeHtml(tip.text)}</div>
    ${tip.fieldCriteria ? `<div class="inline-law-tip-sub"><strong>현장 기준치:</strong> ${escapeHtml(tip.fieldCriteria)}</div>` : ''}
    ${tip.otherLaw ? `<div class="inline-law-tip-sub"><strong>타 법령 연계:</strong> ${escapeHtml(tip.otherLaw)}</div>` : ''}
  `;
}

function renderDashboardLawTip() {
  const bar = document.getElementById('dashboardLawTipBar');
  if (!bar) return;
  const tip = PRACTICAL_LAW_TIPS[currentTipIndex % PRACTICAL_LAW_TIPS.length];
  const audit = runSiteComplianceAudit(db, computeSiteRollup);
  const alerts = [];
  if (audit.primaryBaseline && audit.primaryBaseline.base.daysLeft <= 45) {
    alerts.push(`<span class="badge badge-warn">성능점검 기준일 D-${audit.primaryBaseline.base.daysLeft}</span>`);
  }
  const missingHalf = db.equipments.length - audit.checkedThisHalf;
  if (db.equipments.length > 0 && missingHalf > 0) {
    alerts.push(`<span class="badge badge-gray">이번 반기 미점검 ${missingHalf}대</span>`);
  }
  if (audit.agingSummary && audit.agingSummary.overdueCount > 0) {
    alerts.push(`<span class="badge badge-danger">내구연한 도래 ${audit.agingSummary.overdueCount}대</span>`);
  }
  bar.innerHTML = `
    <div class="law-tip-main">
      <div class="law-tip-top">
        <span class="badge badge-${tip.tone || 'primary'}">실무 TIP · ${escapeHtml(tip.tag)}</span>
        <strong class="law-tip-title">${escapeHtml(tip.title)}</strong>
        ${alerts.join('')}
      </div>
      <div class="law-tip-desc">${escapeHtml(tip.body)} <span class="law-tip-basis">(${escapeHtml(tip.basis)})</span></div>
    </div>
    <div class="law-tip-actions">
      <button type="button" class="btn btn-secondary btn-xs" id="btnNextLawTip">다른 TIP (${(currentTipIndex % PRACTICAL_LAW_TIPS.length) + 1}/${PRACTICAL_LAW_TIPS.length})</button>
      <button type="button" class="btn btn-secondary btn-xs" id="btnOpenFieldCalcFromBar">현장 기준·계산기</button>
      <button type="button" class="btn btn-soft btn-xs" id="btnOpenLawFromBar">우리 현장 법령 진단</button>
    </div>
  `;
  document.getElementById('btnNextLawTip').addEventListener('click', () => {
    currentTipIndex = (currentTipIndex + 1) % PRACTICAL_LAW_TIPS.length;
    renderDashboardLawTip();
  });
  document.getElementById('btnOpenFieldCalcFromBar').addEventListener('click', () => openLawGuideModal('field'));
  document.getElementById('btnOpenLawFromBar').addEventListener('click', () => openLawGuideModal('audit'));
}

function openLawGuideModal(tab = 'audit') {
  activeLawTab = tab;
  document.querySelectorAll('[data-law-tab]').forEach(b => b.classList.toggle('active', b.dataset.lawTab === activeLawTab));
  renderLawGuideModalBody();
  const modal = document.getElementById('lawGuideModal');
  if (modal) {
    modal.classList.add('open');
    requestAnimationFrame(() => enhanceScrollableTables(modal));
  }
}

function closeLawGuideModal() {
  const modal = document.getElementById('lawGuideModal');
  if (modal) modal.classList.remove('open');
}

function renderLawGuideModalBody() {
  const body = document.getElementById('lawGuideBody');
  if (!body) return;

  if (activeLawTab === 'audit') {
    const audit = runSiteComplianceAudit(db, computeSiteRollup);
    const manualChecks = (db.manualChecks && typeof db.manualChecks === 'object') ? db.manualChecks : {};
    const safetyChecks = (db.safetyChecks && typeof db.safetyChecks === 'object') ? db.safetyChecks : {};
    const mc = audit.manualCompliance;
    const ag = audit.agingSummary;
    const sf = audit.safetySummary;

    const agingListHtml = (ag && ag.items && ag.items.length) ? `
      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>설비 내구연한(내용연수) 노후도 진단</span>
          <span class="badge ${ag.overdueCount > 0 ? 'badge-danger' : 'badge-warn'}">도래 ${ag.overdueCount}대 · 교체검토 ${ag.reviewCount}대</span>
        </h3>
        <p class="backup-group-desc">제조년월(미입력 시 건물 사용승인일)과 조달청·서울형 표준 내용연수를 비교해 교체·보수 검토 대상 설비를 추출했습니다.</p>
        <div style="display:flex;flex-direction:column;gap:6px;max-height:190px;overflow-y:auto;">
          ${ag.items.map(it => `
            <div class="law-audit-row" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 10px;">
              <div>
                <span class="equip-code" style="font-size:11px;">${escapeHtml(it.id)}</span>
                <strong style="font-size:12.5px;margin-left:5px;">${escapeHtml(it.name)}</strong>
                <span style="font-size:11.5px;color:var(--text-muted);margin-left:5px;">(${escapeHtml(it.basisSource)})</span>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="badge ${it.badgeClass}">${escapeHtml(it.label)}</span>
                <button type="button" class="btn btn-secondary btn-xs" data-jump-aging-eq="${escapeHtml(it.id)}">상세</button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : '';

    body.innerHTML = `
      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>[${escapeHtml(db.name)}] 현행 법령 준수 자가 진단</span>
          <span class="badge ${audit.appointment.perfTone}">${escapeHtml(audit.appointment.perfStatus)}</span>
        </h3>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${audit.checks.map(c => `
            <div class="law-audit-row">
              <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-bottom:3px;">
                <span class="badge ${c.status === 'ok' ? 'badge-ok' : (c.status === 'warn' ? 'badge-warn' : 'badge-gray')}">${c.status === 'ok' ? '양호' : (c.status === 'warn' ? '확인필요' : '참고')}</span>
                <strong style="font-size:13px;">${escapeHtml(c.label)}</strong>
              </div>
              <div style="font-size:12.5px;color:var(--text-sub);line-height:1.5;">${escapeHtml(c.detail)}</div>
            </div>
          `).join('')}
        </div>
      </div>

      ${agingListHtml}

      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>유지관리지침서 구비 체크 (고시 제6조${mc.isExistingExempt ? ' · 부칙 제2조 특례' : ''})</span>
          <span class="badge ${mc.isCompliant ? 'badge-ok' : 'badge-warn'}">${mc.isExistingExempt ? `필수 ${mc.requiredDone}/${mc.requiredCount} · 전체 ${mc.checkedTotal}/${mc.totalCount}` : `${mc.checkedTotal}/${mc.totalCount}`}</span>
        </h3>
        ${mc.isExistingExempt ? `<div class="drive-status-box ok" style="font-size:12px;"><strong>기존건축물 특례 적용(2021.08.09 이전 완공):</strong> 준공도면·운용매뉴얼 2종만 필수이며, 나머지 4종(사용전/성능/안전/사용적합 확인서)과 시방서·계산서는 구비한 것으로 간주됩니다.</div>` : ''}
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${MANUAL_CHECKLIST_ITEMS.map(item => `
            <label class="check-row" style="padding:7px 10px;align-items:flex-start;">
              <input type="checkbox" data-modal-manual-chk="${escapeHtml(item.id)}" ${manualChecks[item.id] ? 'checked' : ''} style="margin-top:2px;">
              <span style="font-size:12.5px;line-height:1.45;">
                ${escapeHtml(item.label)}
                ${mc.isExistingExempt ? (item.requiredForExisting ? ' <span class="badge badge-primary" style="font-size:10px;">기존 필수</span>' : ' <span class="badge badge-ok" style="font-size:10px;">특례 간주</span>') : ''}
              </span>
            </label>
          `).join('')}
        </div>
      </div>

      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>현장 작업안전 6대 체크리스트 (고시 제8조 안전조치 방안)</span>
          <span class="badge ${sf.doneCount === sf.totalCount ? 'badge-ok' : 'badge-gray'}">${sf.doneCount}/${sf.totalCount} 확인</span>
        </h3>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${FIELD_SAFETY_CHECKLIST.map(item => `
            <label class="check-row" style="padding:7px 10px;align-items:flex-start;">
              <input type="checkbox" data-modal-safety-chk="${escapeHtml(item.id)}" ${safetyChecks[item.id] ? 'checked' : ''} style="margin-top:2px;">
              <span style="font-size:12.5px;line-height:1.45;">${escapeHtml(item.label)}</span>
            </label>
          `).join('')}
        </div>
      </div>
    `;
    body.querySelectorAll('[data-jump-aging-eq]').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedId = btn.dataset.jumpAgingEq;
        closeLawGuideModal();
        switchView('detail');
      });
    });
    body.querySelectorAll('[data-modal-manual-chk]').forEach(chk => {
      chk.addEventListener('change', async () => {
        if (!db.manualChecks || typeof db.manualChecks !== 'object') db.manualChecks = {};
        db.manualChecks[chk.dataset.modalManualChk] = chk.checked;
        await persistDB();
        renderLawGuideModalBody();
        if (activeView === 'building' && buildingCtrl) buildingCtrl.render();
      });
    });
    body.querySelectorAll('[data-modal-safety-chk]').forEach(chk => {
      chk.addEventListener('change', async () => {
        if (!db.safetyChecks || typeof db.safetyChecks !== 'object') db.safetyChecks = {};
        db.safetyChecks[chk.dataset.modalSafetyChk] = chk.checked;
        await persistDB();
        renderLawGuideModalBody();
      });
    });
    return;
  }

  if (activeLawTab === 'sample') {
    const vendorChecks = (db.vendorAuditChecks && typeof db.vendorAuditChecks === 'object') ? db.vendorAuditChecks : {};
    const vDone = VENDOR_REPORT_AUDIT_ITEMS.filter(it => Boolean(vendorChecks[it.id])).length;
    body.innerHTML = `
      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>[별표 2] 외주 성능점검 발주·검수용 수량산출 자동계산</span>
          <span class="badge badge-primary">기계설비 유지관리기준 제7조제2항</span>
        </h3>
        <p class="backup-group-desc">성능점검표 작성 기능은 제외되어 있으며, 유지관리자(관리주체)가 외주 성능점검 발주 견적과 납품 보고서의 수량을 검증할 때 활용하는 실무 참고표입니다.</p>
        ${renderPerformanceSampleTableHtml(db.equipments)}
      </div>

      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>관리주체(유지관리자)용 외주 성능점검 보고서 검수 10대 체크리스트</span>
          <span class="badge ${vDone === VENDOR_REPORT_AUDIT_ITEMS.length ? 'badge-ok' : 'badge-warn'}">${vDone}/${VENDOR_REPORT_AUDIT_ITEMS.length} 검수</span>
        </h3>
        <p class="backup-group-desc">외주 성능점검업체의 결과보고서를 납품받아 결재·MIS 제출하기 전, 부실 보고서 여부를 확인하는 체크리스트입니다. (자동 저장)</p>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${VENDOR_REPORT_AUDIT_ITEMS.map(item => `
            <label class="check-row" style="padding:7px 10px;align-items:flex-start;">
              <input type="checkbox" data-modal-vendor-chk="${escapeHtml(item.id)}" ${vendorChecks[item.id] ? 'checked' : ''} style="margin-top:2px;">
              <span style="font-size:12.5px;line-height:1.45;">${escapeHtml(item.label)}</span>
            </label>
          `).join('')}
        </div>
      </div>

      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>[별표 3] 성능점검 결과보고서 필수 검토사항</span>
          <span class="badge badge-gray">고시 제11조제1항</span>
        </h3>
        <div class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
          ${PERF_REVIEW_ITEMS.map(grp => `
            <div class="law-audit-row">
              <strong style="font-size:13px;display:block;margin-bottom:5px;">${escapeHtml(grp.group)}</strong>
              <ul style="margin:0;padding-left:16px;font-size:12px;color:var(--text-sub);line-height:1.55;">
                ${grp.items.map(x => `<li>${escapeHtml(x)}</li>`).join('')}
              </ul>
            </div>
          `).join('')}
        </div>
      </div>
    `;
    body.querySelectorAll('[data-modal-vendor-chk]').forEach(chk => {
      chk.addEventListener('change', async () => {
        if (!db.vendorAuditChecks || typeof db.vendorAuditChecks !== 'object') db.vendorAuditChecks = {};
        db.vendorAuditChecks[chk.dataset.modalVendorChk] = chk.checked;
        await persistDB();
        renderLawGuideModalBody();
      });
    });
    return;
  }

  if (activeLawTab === 'field') {
    body.innerHTML = `
      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>유지관리자 현장 실무 계산기 3종</span>
          <span class="badge badge-primary">푸른기술 기술교육 교재 공식</span>
        </h3>
        <div class="field-calc-grid">
          <div class="field-calc-card">
            <strong style="font-size:13px;">1. 송풍기 V벨트 적정 처짐량</strong>
            <div class="field-hint" style="margin:2px 0 6px;">공식: δ = 0.016 × C (축간거리 mm)</div>
            <div class="field">
              <label for="calcBeltC">풀리 축간거리 C (mm)</label>
              <input id="calcBeltC" class="input" type="number" min="10" step="10" value="500">
            </div>
            <div id="calcBeltOut" class="field-calc-out"></div>
          </div>

          <div class="field-calc-card">
            <strong style="font-size:13px;">2. 펌프 운전양정 · 인버터 절감률</strong>
            <div class="field-hint" style="margin:2px 0 6px;">양정=(토출-흡입)×98m · 동력∝(Hz/60)³</div>
            <div class="form-grid" style="gap:6px;">
              <div class="field">
                <label for="calcPumpDis">토출압 (MPa)</label>
                <input id="calcPumpDis" class="input" type="number" step="0.01" value="0.75">
              </div>
              <div class="field">
                <label for="calcPumpSuc">흡입압 (MPa)</label>
                <input id="calcPumpSuc" class="input" type="number" step="0.01" value="0.45">
              </div>
              <div class="field">
                <label for="calcPumpHz">인버터 (Hz)</label>
                <input id="calcPumpHz" class="input" type="number" min="10" max="60" step="1" value="45">
              </div>
              <div class="field">
                <label for="calcPumpKw">정격 kW (선택)</label>
                <input id="calcPumpKw" class="input" type="number" min="0" step="0.5" value="15">
              </div>
            </div>
            <div id="calcPumpOut" class="field-calc-out"></div>
          </div>

          <div class="field-calc-card">
            <strong style="font-size:13px;">3. 흡수식·진공보일러 포화증기압 판정</strong>
            <div class="field-hint" style="margin:2px 0 6px;">냉매(물) 온도 대비 마노미터 불응축가스 판정</div>
            <div class="form-grid" style="gap:6px;">
              <div class="field">
                <label for="calcSatTemp">본체 냉매온도 (0~100℃)</label>
                <input id="calcSatTemp" class="input" type="number" min="0" max="100" step="1" value="20">
              </div>
              <div class="field">
                <label for="calcSatMeas">실측 마노미터 (mmHg)</label>
                <input id="calcSatMeas" class="input" type="number" min="0" max="760" step="0.5" value="22">
              </div>
            </div>
            <div id="calcSatOut" class="field-calc-out"></div>
          </div>
        </div>
      </div>

      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>현장 정량 점검기준 · 허용치 빠른 참조표</span>
          <span class="badge badge-ok">KS · KCS · 푸른기술 · 서울형</span>
        </h3>
        <div style="overflow-x:auto;">
          <table class="form-tbl">
            <thead>
              <tr><th style="width:24%;">설비 / 항목</th><th>현장 실무 정상 기준치 · 판정 기준</th><th style="width:22%;">근거 기준</th></tr>
            </thead>
            <tbody>
              ${FIELD_QUICK_CRITERIA_ROWS.map(r => `
                <tr>
                  <td><strong>${escapeHtml(r.equip)}</strong></td>
                  <td style="line-height:1.48;">${escapeHtml(r.criterion)}</td>
                  <td style="font-size:11.5px;color:var(--text-sub);">${escapeHtml(r.source)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>유지관리자 필수 공식 참고 사이트</span>
          <span class="badge badge-gray">무료 공식 조회</span>
        </h3>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${LAW_VERIFIED_META.practitionerLinks.map(lk => `
            <div class="law-audit-row" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 11px;">
              <div>
                <strong style="font-size:12.5px;">${escapeHtml(lk.name)}</strong>
                <div style="font-size:11.5px;color:var(--text-sub);">${escapeHtml(lk.desc)}</div>
              </div>
              <a class="btn btn-secondary btn-xs" href="${lk.url}" target="_blank" rel="noopener">열기 ↗</a>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    const updateBelt = () => {
      const res = calcVBeltDeflection(document.getElementById('calcBeltC')?.value);
      const out = document.getElementById('calcBeltOut');
      if (!out) return;
      out.innerHTML = res
        ? `적정 벨트 처짐 깊이: <strong>${res.deltaMm} mm</strong> (신품 교체 2~3주 후 재점검)`
        : '축간거리(mm)를 입력하세요.';
    };
    const updatePump = () => {
      const res = calcPumpHeadAndInverter({
        dischargeMpa: document.getElementById('calcPumpDis')?.value,
        suctionMpa: document.getElementById('calcPumpSuc')?.value,
        freqHz: document.getElementById('calcPumpHz')?.value,
        ratedKw: document.getElementById('calcPumpKw')?.value
      });
      const out = document.getElementById('calcPumpOut');
      if (!out) return;
      const lines = [];
      if (res.headM !== null) lines.push(`운전양정: <strong>${res.headM} m</strong> (차압 ${res.diffMpa} MPa)`);
      if (res.powerRatioPct !== null) {
        lines.push(`이론 동력비: <strong>${res.powerRatioPct}%</strong> (절감 약 ${res.savePct}%${res.estKw !== null ? ` · 약 ${res.estKw} kW` : ''})`);
      }
      out.innerHTML = lines.join('<br>') || '수치를 입력하세요.';
    };
    const updateSat = () => {
      const tVal = document.getElementById('calcSatTemp')?.value;
      const mVal = parseFloat(document.getElementById('calcSatMeas')?.value);
      const sat = interpolateWaterSaturation(tVal);
      const out = document.getElementById('calcSatOut');
      if (!out) return;
      if (!sat) {
        out.innerHTML = '온도를 0~100℃ 범위로 입력하세요.';
        return;
      }
      let verdict = '';
      if (sat.tempC > 40) {
        verdict = `<span style="color:#be123c;font-weight:700;">주의: 40℃ 초과 고온 시 흡수식 마노미터 절대 개방 금지! (진공보일러 기준 참고)</span>`;
      } else if (Number.isFinite(mVal)) {
        const diff = Math.round((mVal - sat.absMmHg) * 10) / 10;
        verdict = diff > 2
          ? `<span style="color:#be123c;font-weight:700;">불응축가스 의심 (+${diff} mmHg 초과) → 본체 추기(진공) 작업 필요</span>`
          : `<span style="color:#047857;font-weight:700;">정상 진공 범위 (이론치 대비 ${diff >= 0 ? '+' : ''}${diff} mmHg)</span>`;
      }
      out.innerHTML = `이론 포화증기압: <strong>${sat.absMmHg} mmHg</strong> (${sat.gaugeMmHg} mmHg / ${sat.gaugeKpa} kPa)${verdict ? `<br>${verdict}` : ''}`;
    };

    document.getElementById('calcBeltC')?.addEventListener('input', updateBelt);
    ['calcPumpDis', 'calcPumpSuc', 'calcPumpHz', 'calcPumpKw'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', updatePump);
    });
    ['calcSatTemp', 'calcSatMeas'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', updateSat);
    });
    updateBelt();
    updatePump();
    updateSat();
    return;
  }

  if (activeLawTab === 'rules') {
    body.innerHTML = `
      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>유지관리자 선임기준표 (시행규칙 [별표 1])</span>
          <span class="badge badge-primary">창고시설 제외 · 연접대지 합산</span>
        </h3>
        <div style="overflow-x:auto;">
          <table class="form-tbl">
            <thead>
              <tr><th>구분</th><th>일반 건축물 (창고 제외)</th><th>공동주택</th><th>선임 자격 · 인원</th></tr>
            </thead>
            <tbody>
              <tr><td class="c">특급</td><td>연면적 6만㎡ 이상</td><td>3,000세대 이상</td><td><strong>특급 책임 1명 + 보조 1명</strong></td></tr>
              <tr><td class="c">고급</td><td>3만㎡ 이상 ~ 6만㎡ 미만</td><td>2,000 ~ 3,000세대 미만</td><td><strong>고급 책임 1명 + 보조 1명</strong></td></tr>
              <tr><td class="c">중급</td><td>1.5만㎡ 이상 ~ 3만㎡ 미만</td><td>1,000 ~ 2,000세대 미만</td><td><strong>중급 책임 1명</strong></td></tr>
              <tr><td class="c">초급</td><td>1만㎡ 이상 ~ 1.5만㎡ 미만</td><td>500 ~ 1,000세대 미만<br>300 ~ 500세대 (중앙·지역난방)</td><td><strong>초급 책임 1명</strong></td></tr>
            </tbody>
          </table>
        </div>
        <div class="field-hint">※ 동일·연접 대지 동일 관리주체는 합산 연면적/세대수 적용(비고 2). 선임·해임·변경 시 <strong>30일 이내 지자체 신고</strong> 필수. 기존 건축물 임시유지관리자 유예 기한 <strong>2027.04.17</strong>까지(퇴직·이직 시 즉시 소멸).</div>
      </div>

      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>2026.12.17 개정 전산제출(MIS) · 개선명령 행정기한</span>
          <span class="badge badge-warn">2차 현행 법령 반영</span>
        </h3>
        <div style="overflow-x:auto;">
          <table class="form-tbl">
            <thead><tr><th>구분</th><th style="width:125px;">법정 기한</th><th>실무 처리 내용</th></tr></thead>
            <tbody>
              <tr><td><strong>유지관리 · 성능점검 기록 보존</strong></td><td class="c"><strong>10년 보존</strong></td><td>반기별 유지관리 점검표([별지 제2호])와 성능점검 기록 모두 10년간 보존</td></tr>
              <tr><td><strong>성능점검 결과 전산 제출</strong></td><td class="c"><strong>완료 후 30일</strong></td><td>기계설비산업 정보체계(MIS)를 통해 관할 지자체에 전자 제출</td></tr>
              <tr><td><strong>유지관리기록 요청 시 제출</strong></td><td class="c"><strong>15일 이내</strong></td><td>지자체 제출 요청 시 15일 이내 범위에서 지정기한까지 MIS 제출</td></tr>
              <tr><td><strong>개선명령 → 개선계획 제출</strong></td><td class="c"><strong>명령일 60일</strong></td><td>성능점검 부적합 개선명령 수신 시 60일 이내 개선계획 수립·제출</td></tr>
              <tr><td><strong>개선명령 이행결과 보고</strong></td><td class="c"><strong>만료 후 15일</strong></td><td>증빙자료(사진 등) 첨부 보고 → 지자체 접수 후 <strong>14일 이내</strong> 확인·통보</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>유지관리교육 기준 (시행령 [별표 6] · 2026.6.1 시행)</span>
          <span class="badge badge-ok">총 21시간 이상</span>
        </h3>
        <div style="overflow-x:auto;">
          <table class="form-tbl">
            <thead><tr><th>과정</th><th>대상자</th><th>이수 기한 · 특례</th></tr></thead>
            <tbody>
              <tr><td class="c"><strong>신규교육</strong></td><td>최초 선임 기계설비유지관리자</td><td>선임된 날부터 <strong>6개월 이내 (최초 1회)</strong></td></tr>
              <tr><td class="c"><strong>보수교육</strong></td><td>신규교육 이수 후 선임 근무자</td><td>최근 교육 이수일부터 <strong>3년 기준 3개월 이내</strong></td></tr>
              <tr><td class="c"><strong>등급조정교육</strong></td><td>등급 조정 신청 유지관리자 (2026 신설)</td><td>신청 시 이수 → <strong>해당 연도 보수교육 대체 인정</strong></td></tr>
            </tbody>
          </table>
        </div>
        <div class="field-hint">※ 정당한 사유 없이 <strong>2회 이상 미이수</strong> 시 관리주체는 해당 유지관리자를 해임해야 합니다(영 제15조제1항). 초고층재난관리법 총괄재난관리자는 겸직 불가(법제처 26-0646).</div>
      </div>

      <div class="backup-group">
        <h3 class="backup-group-title">
          <span>주요 과태료 · 벌칙 요약 (법 제28조·제30조 · 영 [별표 10])</span>
          <span class="badge badge-danger">2026.12.17 개정 반영</span>
        </h3>
        <div style="overflow-x:auto;">
          <table class="form-tbl">
            <thead><tr><th>위반 내용</th><th>1차</th><th>2차</th><th>3차 이상</th></tr></thead>
            <tbody>
              <tr><td>유지관리·성능점검 기록 미작성/거짓작성 · 10년 미보존 · 유지관리자 미선임</td><td class="c">300만</td><td class="c">400만</td><td class="c">500만</td></tr>
              <tr><td>개선명령 이행결과 미보고·거짓보고 (2026.12.17 신설)</td><td class="c" colspan="3">500만원 이하 과태료 (개선명령 미이행 시 <strong>1년↓ 징역 / 1천만원↓ 벌금</strong>)</td></tr>
              <tr><td>유지관리자 선임·해임·변경 신고 지연 (30일 초과)</td><td class="c" colspan="3">1개월 미만 30만 / 1~3개월 50만 / 3개월↑ 70만 / 거짓 100만</td></tr>
              <tr><td>유지관리교육 미이수 / 미이수자 미해임 / 점검기록 미제출</td><td class="c">50만</td><td class="c">70만</td><td class="c">100만</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
    return;
  }

  // Tab 5: Practical TIPs (Category Filter + Search + Official law.go.kr links)
  const catDefs = [
    { id: 'all', label: `전체 (${PRACTICAL_LAW_TIPS.length})` },
    { id: 'law', label: '법령·개정' },
    { id: 'field', label: '현장점검·고장예방' },
    { id: 'energy', label: '운전·에너지절감' },
    { id: 'audit', label: '외주검수·기록' }
  ];
  const q = lawTipQuery.trim().toLowerCase();
  const filteredTips = PRACTICAL_LAW_TIPS.filter(t => {
    if (lawTipCategory !== 'all' && t.category !== lawTipCategory) return false;
    if (q) {
      const hay = `${t.tag} ${t.title} ${t.body} ${t.basis}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  body.innerHTML = `
    <div class="tip-filter-bar">
      <div class="tip-filter-chips">
        ${catDefs.map(c => `<button type="button" class="btn btn-xs ${lawTipCategory === c.id ? 'btn-primary' : 'btn-secondary'}" data-tip-cat="${c.id}">${escapeHtml(c.label)}</button>`).join('')}
      </div>
      <input type="search" id="lawTipSearchInp" class="input" style="max-width:240px;height:32px;font-size:12.5px;" value="${escapeHtml(lawTipQuery)}" placeholder="TIP 검색 (예: 진공, 팽창, MIS, 벨트)">
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${filteredTips.length ? filteredTips.map(t => `
        <div class="law-audit-row">
          <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-bottom:4px;">
            <span class="badge badge-${t.tone || 'primary'}">${escapeHtml(t.tag)}</span>
            <strong style="font-size:13.5px;">${escapeHtml(t.title)}</strong>
          </div>
          <div style="font-size:12.5px;color:var(--text-sub);line-height:1.55;">${escapeHtml(t.body)}</div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">근거: ${escapeHtml(t.basis)}</div>
        </div>
      `).join('') : '<div class="empty-state" style="padding:20px;">검색 조건에 맞는 실무 TIP이 없습니다.</div>'}
    </div>
    <div class="backup-group" style="margin-top:4px;">
      <h3 class="backup-group-title">국가법령정보센터 공식 원문 바로가기 (${escapeHtml(LAW_VERIFIED_META.verifiedDate)} 2차 검증)</h3>
      <div class="backup-actions">
        <a class="btn btn-secondary btn-xs" href="${LAW_VERIFIED_META.links.act}" target="_blank" rel="noopener">${escapeHtml(LAW_VERIFIED_META.act)}</a>
        <a class="btn btn-secondary btn-xs" href="${LAW_VERIFIED_META.links.decree}" target="_blank" rel="noopener">${escapeHtml(LAW_VERIFIED_META.decree)}</a>
        <a class="btn btn-secondary btn-xs" href="${LAW_VERIFIED_META.links.rule}" target="_blank" rel="noopener">${escapeHtml(LAW_VERIFIED_META.rule)}</a>
        <a class="btn btn-soft btn-xs" href="${LAW_VERIFIED_META.links.standard}" target="_blank" rel="noopener">${escapeHtml(LAW_VERIFIED_META.standard)}</a>
      </div>
    </div>
  `;

  body.querySelectorAll('[data-tip-cat]').forEach(btn => {
    btn.addEventListener('click', () => {
      lawTipCategory = btn.dataset.tipCat;
      renderLawGuideModalBody();
    });
  });
  const searchEl = document.getElementById('lawTipSearchInp');
  if (searchEl) {
    searchEl.addEventListener('input', () => {
      lawTipQuery = searchEl.value;
      const pos = searchEl.selectionStart;
      renderLawGuideModalBody();
      const refocused = document.getElementById('lawTipSearchInp');
      if (refocused) {
        refocused.focus();
        try { refocused.setSelectionRange(pos, pos); } catch (_) {}
      }
    });
  }
}

function buildCategoryOptionsHtml(selectedCode = '') {
  return STATUTORY_GROUPS.map(g => {
    const opts = g.items.map(item =>
      `<option value="${item.code}" ${selectedCode === item.code ? 'selected' : ''}>${item.code} · ${escapeHtml(item.name)}</option>`
    ).join('');
    return `<optgroup label="${g.no}. ${escapeHtml(g.name)}">${opts}</optgroup>`;
  }).join('');
}

function populateCategorySelects() {
  document.getElementById('regCat').innerHTML = buildCategoryOptionsHtml('PMP');
}

function populateDynamicFilters() {
  const bldSel = document.getElementById('filterBuilding');
  const floorSel = document.getElementById('filterFloor');
  const catSel = document.getElementById('filterCat');
  const prevFloor = floorSel.value;
  const prevCat = catSel.value;

  const bldSet = new Set((db.buildings || []).map(b => b.name));
  db.equipments.forEach(e => { if (e.building) bldSet.add(e.building); });
  if (bldSel) {
    bldSel.innerHTML = `<option value="">전체 건물 (${bldSet.size}동)</option>` +
      Array.from(bldSet).map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
    bldSel.value = bldSet.has(buildingFilter) ? buildingFilter : '';
    buildingFilter = bldSel.value;
  }

  const floorSet = new Set(['B2', 'B1', '1F', '2F', 'RF']);
  db.equipments.forEach(e => { if (e.floor) floorSet.add(e.floor); });
  floorSel.innerHTML = `<option value="">전체 층</option>` +
    Array.from(floorSet).map(f => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join('');
  floorSel.value = floorSet.has(prevFloor) ? prevFloor : '';

  catSel.innerHTML = `<option value="">전체 분류 (별표 1)</option>` + buildCategoryOptionsHtml(prevCat);
  if (!prevCat) catSel.value = '';
}

function populateReportYears() {
  const yearSel = document.getElementById('repYear');
  const nowYear = new Date().getFullYear();
  const years = new Set([nowYear - 1, nowYear, nowYear + 1]);
  db.equipments.forEach(e => {
    (e.logs || []).forEach(l => {
      const y = parseInt(String(l.date || '').slice(0, 4), 10);
      if (!Number.isNaN(y) && y > 2000 && y < 2100) years.add(y);
    });
  });
  const sorted = Array.from(years).sort((a, b) => b - a);
  yearSel.innerHTML = sorted.map(y => `<option value="${y}">${y}년</option>`).join('');
  if (!years.has(currentReportYear)) currentReportYear = nowYear;
  yearSel.value = String(currentReportYear);
}

// --- Routing ---
function switchView(viewName) {
  activeView = viewName;
  editingPartId = null;
  editingLogId = null;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const target = document.getElementById(`view-${viewName}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('[data-nav]').forEach(btn => {
    if (btn.classList.contains('nav-btn') || btn.classList.contains('bottom-btn')) {
      btn.classList.toggle('active', btn.dataset.nav === viewName);
    }
  });

  if (viewName === 'dashboard') renderDashboard();
  if (viewName === 'building' && buildingCtrl) buildingCtrl.render();
  if (viewName === 'register') {
    const regB = document.getElementById('regBuilding');
    if (regB) {
      if (buildingFilter) regB.value = buildingFilter;
      else if (!regB.value.trim() && db.buildings && db.buildings[0]) regB.value = db.buildings[0].name;
    }
    updateCodePreview();
    refreshAiBadge();
  }
  if (viewName === 'detail') renderDetail();
  if (viewName === 'report') renderReport();
  try { window.scrollTo(0, 0); } catch (_) {}
}

function handleHashNavigation() {
  const hash = window.location.hash || '';
  if (!hash) return;
  const equipMatch = /^#equip=(.+)$/i.exec(hash);
  if (equipMatch) {
    let id = equipMatch[1];
    try { id = decodeURIComponent(id); } catch (_) {}
    const found = findEquipmentByCodeOrTag(db.equipments, id, { allowPartial: false });
    if (found) {
      selectedId = found.id;
      switchView('detail');
      showToast(`QR 장비 열기: ${found.id}`);
    } else {
      showToast(`장비번호 "${id}"를 현재 DB에서 찾을 수 없습니다.`);
    }
    return;
  }
  const viewMatch = /^#view=(dashboard|building|register|detail|report)$/i.exec(hash);
  if (viewMatch) switchView(viewMatch[1]);
}

// --- Dashboard (Building-Centric Overview & Grouping) ---
function renderBuildingOverviewStrip() {
  const strip = document.getElementById('buildingOverviewStrip');
  if (!strip) return;
  const buildings = (db.buildings && db.buildings.length) ? db.buildings : [{ id: 'b0', name: '본관', totalFloorArea: '', floorsUnder: '', floorsAbove: '' }];
  const rollup = computeSiteRollup(db);

  const countAlerts = equips => {
    let n = 0;
    equips.forEach(e => {
      const dd = diffDays(e.nextCheckDate);
      const up = getUrgentPart(e);
      if ((dd !== null && dd <= 7) || (up && up.days <= 14)) n++;
    });
    return n;
  };

  const totalAlerts = countAlerts(db.equipments);
  const allCard = `
    <button type="button" class="bld-ov-card ${buildingFilter === '' ? 'active' : ''}" data-ov-bld="">
      <div class="bld-ov-top">
        <strong>${escapeHtml(db.name || '전체 단지')}</strong>
        <span class="badge ${buildingFilter === '' ? 'badge-primary' : 'badge-gray'}">${buildings.length}동 통합</span>
      </div>
      <div class="bld-ov-stats">
        <span>장비 <b>${db.equipments.length}대</b></span>
        ${rollup.totalFloorAreaSum > 0 ? `<span>합산 ${rollup.totalFloorAreaSum.toLocaleString()}㎡</span>` : ''}
        ${totalAlerts > 0 ? `<span class="bld-ov-alert">주의 ${totalAlerts}</span>` : ''}
      </div>
    </button>
  `;

  const eachCards = buildings.map(b => {
    const eqs = db.equipments.filter(e => (e.building || '본관') === b.name);
    const alerts = countAlerts(eqs);
    const areaNum = parseFloat(String(b.totalFloorArea || '').replace(/,/g, ''));
    const areaStr = !Number.isNaN(areaNum) && areaNum > 0 ? `${areaNum.toLocaleString()}㎡` : '';
    const flStr = (b.floorsUnder || b.floorsAbove) ? `B${b.floorsUnder || 0}~${b.floorsAbove || 0}F` : '';
    return `
      <button type="button" class="bld-ov-card ${buildingFilter === b.name ? 'active' : ''}" data-ov-bld="${escapeHtml(b.name)}">
        <div class="bld-ov-top">
          <strong>${escapeHtml(b.name)}</strong>
          <span class="badge ${buildingFilter === b.name ? 'badge-primary' : 'badge-gray'}">${eqs.length}대</span>
        </div>
        <div class="bld-ov-stats">
          <span>${escapeHtml([areaStr, flStr].filter(Boolean).join(' · ') || b.mainUse || '동 정보 미입력')}</span>
          ${alerts > 0 ? `<span class="bld-ov-alert">주의 ${alerts}</span>` : ''}
        </div>
      </button>
    `;
  }).join('');

  strip.innerHTML = `
    ${allCard}
    ${eachCards}
    <button type="button" class="bld-ov-card bld-ov-add" id="btnDashAddBuilding">
      <strong>+ 건물(동) 관리</strong>
      <span>동 추가 · 건축물대장</span>
    </button>
  `;

  strip.querySelectorAll('[data-ov-bld]').forEach(btn => {
    btn.addEventListener('click', () => {
      buildingFilter = btn.dataset.ovBld;
      const sel = document.getElementById('filterBuilding');
      if (sel) sel.value = buildingFilter;
      renderDashboard();
    });
  });

  const addBtn = document.getElementById('btnDashAddBuilding');
  if (addBtn) {
    addBtn.addEventListener('click', () => {
      if (buildingCtrl) buildingCtrl.subTab = 'info';
      switchView('building');
    });
  }
}

function renderKPIs() {
  const scopeEquips = buildingFilter
    ? db.equipments.filter(e => (e.building || '본관') === buildingFilter)
    : db.equipments;
  const total = scopeEquips.length;
  const perf = scopeEquips.filter(e => e.perfTarget === '대상').length;
  let dueSoon = 0;
  let partAlert = 0;
  scopeEquips.forEach(e => {
    const dd = diffDays(e.nextCheckDate);
    if (dd !== null && dd <= 7) dueSoon++;
    const up = getUrgentPart(e);
    if (up && up.days <= 14) partAlert++;
  });
  document.getElementById('kpiTotal').textContent = total;
  document.getElementById('kpiPerf').textContent = perf;
  document.getElementById('kpiDueSoon').textContent = dueSoon;
  document.getElementById('kpiPartAlert').textContent = partAlert;
  const navAlert = document.getElementById('navAlertCount');
  let siteAlerts = 0;
  db.equipments.forEach(e => {
    const dd = diffDays(e.nextCheckDate);
    if (dd !== null && dd <= 7) siteAlerts++;
    const up = getUrgentPart(e);
    if (up && up.days <= 14) siteAlerts++;
  });
  navAlert.textContent = siteAlerts;
  navAlert.style.display = siteAlerts > 0 ? 'inline-flex' : 'none';

  document.querySelectorAll('[data-kpi-filter]').forEach(btn => {
    btn.classList.toggle('active-filter', btn.dataset.kpiFilter === kpiFilter && kpiFilter !== 'all');
  });

  const notice = document.getElementById('kpiFilterNotice');
  if (kpiFilter === 'all' && !buildingFilter) {
    notice.style.display = 'none';
  } else {
    const labelMap = {
      perf: '성능점검 대상',
      dueSoon: '점검 예정 (7일 이내·초과)',
      partAlert: '부속 교체 임박·초과 (D-14 이하)',
      dupCode: '번호 겹침 장비만 보기'
    };
    const chips = [];
    if (buildingFilter) chips.push(`<span class="badge badge-primary">건물 필터: ${escapeHtml(buildingFilter)}</span>`);
    if (kpiFilter !== 'all') chips.push(`<span class="badge ${kpiFilter === 'dupCode' ? 'badge-danger' : 'badge-primary'}">빠른 필터: ${labelMap[kpiFilter]}</span>`);
    notice.style.display = 'flex';
    notice.innerHTML = `${chips.join(' ')} <button type="button" class="btn btn-secondary btn-xs" id="btnClearKpiFilter">필터 해제</button>`;
    document.getElementById('btnClearKpiFilter').addEventListener('click', () => {
      kpiFilter = 'all';
      buildingFilter = '';
      const sel = document.getElementById('filterBuilding');
      if (sel) sel.value = '';
      renderDashboard();
    });
  }
}

function renderDashboardDupBanner() {
  const bar = document.getElementById('dashboardDupBanner');
  if (!bar) return;
  const dupAnalysis = findDuplicateEquipCodes(db.equipments);
  if (!dupAnalysis.hasDuplicates) {
    bar.style.display = 'none';
    bar.innerHTML = '';
    if (kpiFilter === 'dupCode') kpiFilter = 'all';
    return;
  }
  const tagsPreview = dupAnalysis.dupGroups.slice(0, 6).map(g => `${g.coreTag}(${g.items.length}대)`).join(', ');
  const more = dupAnalysis.dupGroups.length > 6 ? ` 외 ${dupAnalysis.dupGroups.length - 6}건` : '';
  const isFilteringDup = kpiFilter === 'dupCode';
  bar.style.display = 'flex';
  bar.innerHTML = `
    <div class="dup-alert-text">
      <span class="badge badge-danger dup-code-warn-badge">번호 겹침</span>
      <span>고유번호가 겹치는 장비 <strong>${dupAnalysis.dupEquipCount}대</strong> (<code>${escapeHtml(tagsPreview)}</code>${escapeHtml(more)}) — 도면·현장 불일치 장비를 확인해 삭제하거나 번호를 수정해 주세요.</span>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;flex-shrink:0;">
      <button type="button" class="btn ${isFilteringDup ? 'btn-danger' : 'btn-danger-soft'} btn-xs" id="btnFilterDupCodes">${isFilteringDup ? '전체 장비 보기' : '번호 겹침만 보기'}</button>
      <button type="button" class="btn btn-secondary btn-xs" id="btnDupBannerRegen">번호 일괄 정리</button>
    </div>
  `;
  document.getElementById('btnFilterDupCodes')?.addEventListener('click', () => {
    kpiFilter = (kpiFilter === 'dupCode') ? 'all' : 'dupCode';
    renderDashboard();
  });
  document.getElementById('btnDupBannerRegen')?.addEventListener('click', () => openBulkRegenModal('all'));
}

function renderEquipCardHtml(e, dupByEquipId = null) {
  const checkDays = diffDays(e.nextCheckDate);
  const urgentPart = getUrgentPart(e);
  const dupInfo = dupByEquipId ? dupByEquipId.get(e.id) : null;
  const badges = [];
  if (dupInfo) {
    badges.push(`<span class="badge badge-danger dup-code-warn-badge" title="고유번호 ${escapeHtml(dupInfo.coreTag)} 중복 (${dupInfo.count}대)">번호 겹침</span>`);
  }
  if (e.perfTarget === '대상') badges.push(`<span class="badge badge-primary">성능점검 대상</span>`);
  if (checkDays !== null && checkDays <= 7) {
    badges.push(`<span class="badge ${checkDays < 0 ? 'badge-danger' : 'badge-warn'}">점검 ${formatDday(checkDays)}</span>`);
  }
  if (urgentPart && urgentPart.days <= 14) {
    badges.push(`<span class="badge ${urgentPart.days < 0 ? 'badge-danger' : 'badge-warn'}">${escapeHtml(urgentPart.name)} ${formatDday(urgentPart.days)}</span>`);
  }
  const sorted = sortLogs(e.logs);
  const lastCheck = sorted.find(l => l.type === '점검');
  if (lastCheck && lastCheck.result === '부적합') {
    badges.push(`<span class="badge badge-danger">최근 부적합</span>`);
  }
  const totalPhotos = (e.photoDataUrl ? 1 : 0) + (Array.isArray(e.photos) ? e.photos.length : 0);
  if (totalPhotos > 0) badges.push(`<span class="badge badge-gray">사진 ${totalPhotos}장</span>`);
  if (Number(e.qty) > 1) badges.push(`<span class="badge badge-ok">${escapeHtml(e.qty)}대 (통합)</span>`);
  const eqBld = (db.buildings || []).find(b => b.name === (e.building || '본관'));
  const aging = evaluateEquipmentAging(e, eqBld && eqBld.approvalDate);
  if (aging.status === 'overdue') {
    badges.push(`<span class="badge badge-danger">내구연한 도래 (${aging.elapsedYears}년)</span>`);
  }

  const isBulkSelected = bulkMode && bulkSelectedIds.has(e.id);
  return `
    <article class="equip-card ${dupInfo ? 'has-dup-code' : ''} ${bulkMode ? 'bulk-mode' : ''} ${isBulkSelected ? 'bulk-selected' : ''}" data-open-id="${escapeHtml(e.id)}" role="button" tabindex="0">
      ${bulkMode ? `
        <div class="equip-bulk-chk-wrap">
          <input type="checkbox" class="equip-bulk-chk" data-bulk-chk="${escapeHtml(e.id)}" ${isBulkSelected ? 'checked' : ''} aria-label="${escapeHtml(e.name)} 선택">
        </div>
      ` : ''}
      <div class="equip-main">
        <div class="equip-top">
          <span class="equip-code${dupInfo ? ' is-dup' : ''}">${formatEquipCodeHtml(e.id)}</span>
          <span class="equip-name">${escapeHtml(e.name)}</span>
          ${badges.join('')}
        </div>
        <div class="equip-meta">
          <span>${escapeHtml(CAT_LABEL[e.cat] || e.cat)}</span>
          <span>${escapeHtml(e.location || `${e.building} ${e.floor}`)}</span>
          <span>${escapeHtml(e.capacity || '[규격 미기입]')}</span>
          <span>${escapeHtml(e.maker || '-')} · ${escapeHtml(e.model || '-')}</span>
        </div>
      </div>
      <div class="equip-right">
        <span class="badge badge-gray">${escapeHtml(e.cycle)}</span>
        <span class="equip-dday">다음 점검: ${escapeHtml(e.nextCheckDate || '-')} (${formatDday(checkDays)})</span>
        ${bulkMode ? `<button type="button" class="btn btn-secondary btn-xs" data-bulk-open-detail="${escapeHtml(e.id)}" style="margin-top:4px;">상세 보기</button>` : ''}
      </div>
    </article>
  `;
}

function getFilteredDashboardEquipments(dupByEquipId = null) {
  const q = (document.getElementById('searchInput')?.value || '').trim().toLowerCase();
  const fl = document.getElementById('filterFloor')?.value || '';
  const ct = document.getElementById('filterCat')?.value || '';
  const dupMap = dupByEquipId || findDuplicateEquipCodes(db.equipments).dupByEquipId;

  return (db.equipments || []).filter(e => {
    if (buildingFilter && (e.building || '본관') !== buildingFilter) return false;
    if (kpiFilter === 'perf' && e.perfTarget !== '대상') return false;
    if (kpiFilter === 'dupCode' && !dupMap.has(e.id)) return false;
    if (kpiFilter === 'dueSoon') {
      const dd = diffDays(e.nextCheckDate);
      if (dd === null || dd > 7) return false;
    }
    if (kpiFilter === 'partAlert') {
      const up = getUrgentPart(e);
      if (!up || up.days > 14) return false;
    }
    if (fl && e.floor !== fl) return false;
    if (ct && e.cat !== ct) return false;
    if (q) {
      const hay = `${getDisplayEquipCode(e.id)} ${e.id} ${e.name} ${e.model} ${e.maker} ${e.location} ${e.building}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function syncScopedIdsAfterRename(idMap) {
  if (!idMap || !idMap.size) return;
  if (selectedId && idMap.has(selectedId)) selectedId = idMap.get(selectedId);
  if (currentInventoryScope.startsWith('equip:')) {
    const oldId = currentInventoryScope.slice(6);
    if (idMap.has(oldId)) currentInventoryScope = `equip:${idMap.get(oldId)}`;
  }
  if (currentChecklistScope.startsWith('equip:')) {
    const oldId = currentChecklistScope.slice(6);
    if (idMap.has(oldId)) currentChecklistScope = `equip:${idMap.get(oldId)}`;
  }
  const remapped = new Set();
  bulkSelectedIds.forEach(id => remapped.add(idMap.has(id) ? idMap.get(id) : id));
  bulkSelectedIds = remapped;
}

function renderBulkActionBar(visibleList) {
  const bar = document.getElementById('bulkActionBar');
  const toggleBtn = document.getElementById('btnToggleBulkMode');
  if (toggleBtn) {
    toggleBtn.textContent = bulkMode ? '일괄 관리 중 ✓' : '일괄 관리';
    toggleBtn.className = bulkMode ? 'btn btn-primary btn-sm' : 'btn btn-soft btn-sm';
  }
  if (!bar) return;

  // 존재하지 않는 ID 정리
  const liveIds = new Set((db.equipments || []).map(e => e.id));
  Array.from(bulkSelectedIds).forEach(id => { if (!liveIds.has(id)) bulkSelectedIds.delete(id); });

  if (!bulkMode) {
    bar.style.display = 'none';
    bar.innerHTML = '';
    return;
  }

  const selCount = bulkSelectedIds.size;
  const visibleIds = visibleList.map(e => e.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => bulkSelectedIds.has(id));
  const dupInfo = findDuplicateOrMergeGroups(visibleList.length ? visibleList : db.equipments);

  bar.style.display = 'flex';
  bar.innerHTML = `
    <div class="bulk-bar-top">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="badge badge-primary">일괄 관리 모드</span>
        <strong style="font-size:13.5px;">선택됨 ${selCount}대</strong>
        <span style="font-size:12px;color:var(--text-sub);">(현재 표시 ${visibleList.length}대 / 전체 ${db.equipments.length}대)</span>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button type="button" class="btn btn-secondary btn-xs" id="btnBulkSelectVisible" ${visibleIds.length ? '' : 'disabled'}>
          ${allVisibleSelected ? '표시 목록 선택 해제' : `표시 목록 전체 선택 (${visibleIds.length})`}
        </button>
        ${selCount > 0 ? `<button type="button" class="btn btn-secondary btn-xs" id="btnBulkClearSel">선택 초기화</button>` : ''}
        <button type="button" class="btn btn-soft btn-xs" id="btnBulkFindDup">
          중복·통합 후보 찾기${dupInfo.totalCandidateGroups ? ` (${dupInfo.totalCandidateGroups})` : ''}
        </button>
        <button type="button" class="btn btn-secondary btn-xs" id="btnBulkExit">종료</button>
      </div>
    </div>
    <div class="bulk-bar-actions">
      <button type="button" class="btn btn-primary btn-sm" id="btnBulkEditOpen" ${selCount >= 1 ? '' : 'disabled'}>일괄 수정·변경 (${selCount})</button>
      <button type="button" class="btn btn-ok-soft btn-sm" id="btnBulkMergeOpen" ${selCount >= 2 ? '' : 'disabled'} title="2대 이상 선택 시 1개의 대표 장비로 통합">하나로 통합 (${selCount})</button>
      <button type="button" class="btn btn-secondary btn-sm" id="btnBulkRegenSelected" ${selCount >= 1 ? '' : 'disabled'}>선택 번호 재생성 (${selCount})</button>
      <button type="button" class="btn btn-danger-soft btn-sm" id="btnBulkDeleteExec" ${selCount >= 1 ? '' : 'disabled'}>일괄 삭제 (${selCount})</button>
    </div>
  `;

  document.getElementById('btnBulkSelectVisible')?.addEventListener('click', () => {
    if (allVisibleSelected) visibleIds.forEach(id => bulkSelectedIds.delete(id));
    else visibleIds.forEach(id => bulkSelectedIds.add(id));
    renderDashboard();
  });
  document.getElementById('btnBulkClearSel')?.addEventListener('click', () => {
    bulkSelectedIds.clear();
    renderDashboard();
  });
  document.getElementById('btnBulkFindDup')?.addEventListener('click', () => openBulkMergeModal(true));
  document.getElementById('btnBulkExit')?.addEventListener('click', () => {
    bulkMode = false;
    bulkSelectedIds.clear();
    renderDashboard();
  });
  document.getElementById('btnBulkEditOpen')?.addEventListener('click', () => openBulkEditModal());
  document.getElementById('btnBulkMergeOpen')?.addEventListener('click', () => openBulkMergeModal(false));
  document.getElementById('btnBulkRegenSelected')?.addEventListener('click', () => openBulkRegenModal('selected'));
  document.getElementById('btnBulkDeleteExec')?.addEventListener('click', () => confirmBulkDelete());
}

// --- Bulk Modals: 1) Code Regeneration ---
function renderBulkRegenPreview() {
  const box = document.getElementById('regenPreviewBox');
  const applyBtn = document.getElementById('btnApplyBulkRegen');
  if (!box || !applyBtn) return;

  const scope = document.getElementById('regenScope').value;
  const sortBy = document.getElementById('regenSortBy').value;
  const mode = document.querySelector('input[name="regenMode"]:checked')?.value || 'mismatch';

  let targetIds = null;
  if (scope === 'selected') targetIds = Array.from(bulkSelectedIds);
  else if (scope === 'filtered') targetIds = getFilteredDashboardEquipments().map(e => e.id);

  const plan = planBulkCodeRegeneration(db, { targetIds, mode, sortBy });

  if (!plan.targetCount) {
    box.innerHTML = `<div class="bulk-preview-head"><span>대상 장비가 없습니다.</span></div>`;
    applyBtn.disabled = true;
    applyBtn.textContent = '변경할 번호 없음';
    return;
  }

  if (!plan.changes.length) {
    box.innerHTML = `
      <div class="bulk-preview-head">
        <span>대상 <strong>${plan.targetCount}대</strong> 모두 이미 규칙에 맞는 번호를 사용 중입니다.</span>
        <span class="badge badge-ok">변경 0건</span>
      </div>
    `;
    applyBtn.disabled = true;
    applyBtn.textContent = '변경할 번호 없음';
    return;
  }

  applyBtn.disabled = false;
  applyBtn.textContent = `번호 일괄 재생성 실행 (${plan.changes.length}대)`;
  box.innerHTML = `
    <div class="bulk-preview-head">
      <span>대상 ${plan.targetCount}대 중 <strong>${plan.changes.length}대 번호 변경</strong> · ${plan.unchangedCount}대 유지</span>
      ${plan.totalPinUpdates > 0 ? `<span class="badge badge-primary">도면 핀 ${plan.totalPinUpdates}건 자동 연동</span>` : '<span class="badge badge-gray">도면 핀 영향 없음</span>'}
    </div>
    <div class="bulk-preview-list">
      ${plan.changes.map(c => `
        <div class="bulk-preview-row">
          <span class="equip-code" style="background:#f1f5f9;color:#475569;text-decoration:line-through;">${escapeHtml(c.oldId)}</span>
          <span style="font-weight:700;color:var(--primary);">→</span>
          <span class="equip-code">${escapeHtml(c.newId)}</span>
          <span style="flex:1;min-width:120px;font-weight:600;">${escapeHtml(c.name)}</span>
          ${c.pinCount > 0 ? `<span class="badge badge-ok">핀 ${c.pinCount}</span>` : ''}
        </div>
      `).join('')}
    </div>
  `;
}

function openBulkRegenModal(initialScope = null) {
  if (!db.equipments.length) {
    showToast('등록된 장비가 없습니다.');
    return;
  }
  const scopeSel = document.getElementById('regenScope');
  const filteredLen = getFilteredDashboardEquipments().length;
  const selLen = bulkSelectedIds.size;
  scopeSel.innerHTML = `
    <option value="all">현재 현장 전체 장비 (${db.equipments.length}대)</option>
    <option value="filtered">현재 필터·검색 목록만 (${filteredLen}대)</option>
    ${selLen > 0 ? `<option value="selected">선택된 장비만 (${selLen}대)</option>` : ''}
  `;
  if (initialScope === 'selected' && selLen > 0) scopeSel.value = 'selected';
  else if (initialScope === 'filtered' && filteredLen < db.equipments.length) scopeSel.value = 'filtered';
  else scopeSel.value = 'all';

  renderBulkRegenPreview();
  document.getElementById('bulkRegenModal').classList.add('open');
}

function closeBulkRegenModal() {
  document.getElementById('bulkRegenModal')?.classList.remove('open');
}

// --- Bulk Modals: 2) Bulk Edit ---
function openBulkEditModal() {
  if (!bulkSelectedIds.size) {
    showToast('수정할 장비를 먼저 선택해 주세요.');
    return;
  }
  const form = document.getElementById('bulkEditForm');
  form.reset();
  document.getElementById('beCat').innerHTML = `<option value="">변경 안 함</option>` + buildCategoryOptionsHtml('');
  document.getElementById('beAutoRegen').checked = true;
  document.getElementById('bulkEditSub').textContent = `선택된 ${bulkSelectedIds.size}대 장비의 공통 항목만 한 번에 변경합니다. 비워 둔 항목은 기존 값이 유지됩니다.`;
  document.getElementById('btnSubmitBulkEdit').textContent = `${bulkSelectedIds.size}대 일괄 수정 적용`;
  document.getElementById('bulkEditModal').classList.add('open');
}

function closeBulkEditModal() {
  document.getElementById('bulkEditModal')?.classList.remove('open');
}

// --- Bulk Modals: 3) Merge / Deduplicate ---
function renderBulkMergeModalBody(forceFinder = false) {
  const body = document.getElementById('bulkMergeBody');
  if (!body) return;

  const selectedTargets = bulkMergeTargetIds
    .map(id => db.equipments.find(e => e.id === id))
    .filter(Boolean);

  if (forceFinder || selectedTargets.length < 2) {
    const dup = findDuplicateOrMergeGroups(db.equipments);
    const allGroups = [...dup.exactGroups, ...dup.sameCatGroups];
    body.innerHTML = `
      <div class="drive-status-box">
        <strong>중복·통합 후보 자동 탐색 (${allGroups.length}개 그룹):</strong>
        같은 건물·층·분류에 중복 등록된 장비나 1식(일괄)으로 통합할 수 있는 동종 설비를 자동으로 모았습니다. 원하는 그룹을 누르면 바로 통합 설정으로 넘어갑니다.
      </div>
      ${allGroups.length ? `
        <div class="merge-cand-list" style="max-height:360px;">
          ${allGroups.map((g, gIdx) => `
            <div class="merge-group-card">
              <div style="flex:1;min-width:200px;">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                  <span class="badge ${g.kind === 'exact' ? 'badge-warn' : 'badge-primary'}">${g.kind === 'exact' ? '중복·호기 의심' : '동종 설비 묶음'}</span>
                  <strong>${escapeHtml(g.label)}</strong>
                  <span class="badge badge-gray">${g.items.length}건</span>
                </div>
                <div style="font-size:12px;color:var(--text-sub);line-height:1.45;">
                  ${g.items.map(e => `<code>${escapeHtml(e.id)}</code> ${escapeHtml(e.name)}`).join(' · ')}
                </div>
              </div>
              <button type="button" class="btn btn-primary btn-xs" data-pick-merge-group="${gIdx}">이 그룹 통합 설정</button>
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="empty-state" style="padding:24px;">
          자동으로 감지된 중복·동종 그룹이 없습니다.<br>
          대시보드 <strong>일괄 관리 모드</strong>에서 통합하려는 장비 2대 이상을 직접 체크한 뒤 <strong>[하나로 통합]</strong>을 눌러 주세요.
        </div>
      `}
      <div style="display:flex;justify-content:flex-end;">
        <button type="button" class="btn btn-secondary btn-sm" id="btnMergeFinderClose">닫기</button>
      </div>
    `;
    body.querySelectorAll('[data-pick-merge-group]').forEach(btn => {
      btn.addEventListener('click', () => {
        const g = allGroups[Number(btn.dataset.pickMergeGroup)];
        if (!g) return;
        bulkMergeTargetIds = g.items.map(e => e.id);
        const rec = pickRecommendedPrimary(g.items);
        bulkMergePrimaryId = rec ? rec.id : g.items[0].id;
        renderBulkMergeModalBody(false);
      });
    });
    document.getElementById('btnMergeFinderClose')?.addEventListener('click', closeBulkMergeModal);
    return;
  }

  const primary = selectedTargets.find(e => e.id === bulkMergePrimaryId) || pickRecommendedPrimary(selectedTargets);
  bulkMergePrimaryId = primary.id;
  const totalQtySum = selectedTargets.reduce((sum, e) => sum + (Number(e.qty) || 1), 0);
  const keepQty = Number(primary.qty) || 1;
  const recommended = pickRecommendedPrimary(selectedTargets);

  body.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
      <strong style="font-size:13.5px;">1. 기준(대표) 장비 선택 (${selectedTargets.length}건 → 1건 통합)</strong>
      <button type="button" class="btn btn-secondary btn-xs" id="btnMergeBackToFinder">다른 중복 후보 보기</button>
    </div>

    <div class="merge-cand-list">
      ${selectedTargets.map(eq => {
        const specCnt = countFilledInventorySpec(eq.inventorySpec).total;
        const logCnt = (eq.logs || []).length;
        const photoCnt = (eq.photoDataUrl ? 1 : 0) + (Array.isArray(eq.photos) ? eq.photos.length : 0);
        const isPrimary = eq.id === primary.id;
        const isRec = recommended && recommended.id === eq.id;
        return `
          <label class="bulk-radio-card">
            <input type="radio" name="mergePrimaryId" value="${escapeHtml(eq.id)}" ${isPrimary ? 'checked' : ''}>
            <div style="flex:1;min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="equip-code">${escapeHtml(eq.id)}</span>
                <strong>${escapeHtml(eq.name)}</strong>
                ${isRec ? '<span class="badge badge-ok">추천 기준</span>' : ''}
                <span class="badge badge-gray">${escapeHtml(eq.qty || 1)}대</span>
              </div>
              <div style="font-size:12px;color:var(--text-sub);margin-top:3px;">
                ${escapeHtml(eq.location || `${eq.building} ${eq.floor}`)} · ${escapeHtml(eq.capacity || '규격 미기입')} · 현황표 ${specCnt}항목 · 이력 ${logCnt}건 · 사진 ${photoCnt}장
              </div>
            </div>
          </label>
        `;
      }).join('')}
    </div>

    <div class="form-grid">
      <div class="field full">
        <label for="mergeResultName">2. 통합 후 설비명</label>
        <input id="mergeResultName" class="input" value="${escapeHtml(primary.name)}" placeholder="예: 지하1층 팬코일유닛 (일괄)">
      </div>
      <div class="field full">
        <label>3. 수량(qty) 통합 방식</label>
        <div class="bulk-radio-grid">
          <label class="bulk-radio-card">
            <input type="radio" name="mergeQtyMode" value="sum" checked>
            <div>
              <strong>수량 합산 → 총 ${totalQtySum}대 (1식·일괄 통합)</strong>
              <div class="field-hint" style="margin:2px 0 0;">동종 소형장비(FCU·팬 등) 여러 대를 하나로 묶어 관리할 때 적합합니다.</div>
            </div>
          </label>
          <label class="bulk-radio-card">
            <input type="radio" name="mergeQtyMode" value="keep">
            <div>
              <strong>대표 수량 유지 → ${keepQty}대 (중복 제거)</strong>
              <div class="field-hint" style="margin:2px 0 0;">같은 장비가 도면·일람표에서 중복 등록된 것을 정리할 때 적합합니다.</div>
            </div>
          </label>
        </div>
      </div>
      <div class="field full">
        <label>4. 데이터 보존 · 통합 옵션</label>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:6px;">
          <label class="check-row"><input type="checkbox" id="chkMergeSpecs" checked><span>제원 · 법정 현황표([별지 제1호]) 빈 칸 보완</span></label>
          <label class="check-row"><input type="checkbox" id="chkMergeHistory" checked><span>점검·수리 이력 및 부속 교체 주기 통합</span></label>
          <label class="check-row"><input type="checkbox" id="chkMergePhotos" checked><span>명판·현장 사진 갤러리 손실 없이 통합</span></label>
          <label class="check-row"><input type="checkbox" id="chkMergeChecklists" checked><span>개별 점검표([별지 제2호]) 빈 기간 병합</span></label>
          <label class="check-row"><input type="checkbox" id="chkMergeRelinkPins" checked><span>도면 핀을 대표 장비(${escapeHtml(primary.id)})로 자동 재연결</span></label>
        </div>
      </div>
    </div>

    <div class="drive-status-box ok" style="font-size:12px;">
      통합 실행 시 <strong>${escapeHtml(primary.id)}</strong> 1건만 남고 나머지 <strong>${selectedTargets.length - 1}건</strong>의 기록·사진·도면 핀이 안전하게 합쳐지며, 타임라인과 비고에 통합 원본 번호가 기록됩니다.
    </div>

    <div style="display:flex;justify-content:flex-end;gap:8px;">
      <button type="button" class="btn btn-secondary btn-sm" id="btnCancelBulkMerge">취소</button>
      <button type="button" class="btn btn-primary btn-sm" id="btnExecBulkMerge">${selectedTargets.length}건 → 1건 통합 실행</button>
    </div>
  `;

  document.getElementById('btnMergeBackToFinder')?.addEventListener('click', () => renderBulkMergeModalBody(true));
  document.getElementById('btnCancelBulkMerge')?.addEventListener('click', closeBulkMergeModal);
  body.querySelectorAll('input[name="mergePrimaryId"]').forEach(r => {
    r.addEventListener('change', () => {
      bulkMergePrimaryId = r.value;
      renderBulkMergeModalBody(false);
    });
  });

  document.getElementById('btnExecBulkMerge')?.addEventListener('click', async () => {
    const mergedName = document.getElementById('mergeResultName')?.value.trim() || primary.name;
    const qtyMode = document.querySelector('input[name="mergeQtyMode"]:checked')?.value || 'sum';
    try {
      const res = mergeEquipments(db, {
        targetIds: bulkMergeTargetIds,
        primaryId: bulkMergePrimaryId,
        mergedName,
        qtyMode,
        mergeSpecs: document.getElementById('chkMergeSpecs')?.checked !== false,
        mergeHistory: document.getElementById('chkMergeHistory')?.checked !== false,
        mergePhotos: document.getElementById('chkMergePhotos')?.checked !== false,
        mergeChecklists: document.getElementById('chkMergeChecklists')?.checked !== false,
        relinkPins: document.getElementById('chkMergeRelinkPins')?.checked !== false
      });
      res.mergedIds.forEach(oldId => {
        bulkSelectedIds.delete(oldId);
        if (selectedId === oldId) selectedId = res.primary.id;
        if (currentInventoryScope === `equip:${oldId}`) currentInventoryScope = `equip:${res.primary.id}`;
        if (currentChecklistScope === `equip:${oldId}`) currentChecklistScope = `equip:${res.primary.id}`;
      });
      if (res.healedIdMap && res.healedIdMap.size) syncScopedIdsAfterRename(res.healedIdMap);
      bulkSelectedIds.add(res.primary.id);
      await persistDB();
      closeBulkMergeModal();
      renderDashboard();
      updateCodePreview();
      const extraParts = [];
      if (res.relinkedPinCount) extraParts.push(`도면 핀 ${res.relinkedPinCount}건 재연결`);
      if (res.mergedPhotoCount) extraParts.push(`사진 ${res.mergedPhotoCount}장 보존`);
      showToast(`장비 ${res.removedCount + 1}건을 [${res.primary.id}] (${res.primary.qty}대)로 통합했습니다.${extraParts.length ? ' · ' + extraParts.join(', ') : ''}`);
    } catch (err) {
      showToast(err && err.message ? err.message : '장비 통합 중 오류가 발생했습니다.');
    }
  });
}

function openBulkMergeModal(forceFinder = false) {
  bulkMergeTargetIds = Array.from(bulkSelectedIds);
  const picked = bulkMergeTargetIds.map(id => db.equipments.find(e => e.id === id)).filter(Boolean);
  const rec = pickRecommendedPrimary(picked);
  bulkMergePrimaryId = rec ? rec.id : (picked[0] ? picked[0].id : '');
  renderBulkMergeModalBody(forceFinder);
  document.getElementById('bulkMergeModal').classList.add('open');
}

function closeBulkMergeModal() {
  document.getElementById('bulkMergeModal')?.classList.remove('open');
}

function confirmBulkDelete() {
  const ids = Array.from(bulkSelectedIds);
  if (!ids.length) return;
  const targets = ids.map(id => db.equipments.find(e => e.id === id)).filter(Boolean);
  const previewNames = targets.slice(0, 5).map(e => `${e.id}(${e.name})`).join(', ');
  const more = targets.length > 5 ? ` 외 ${targets.length - 5}대` : '';
  openConfirm({
    title: `선택 장비 ${targets.length}대 일괄 삭제`,
    desc: `${previewNames}${more} 장비와 연결된 모든 이력·부속·도면 핀을 영구 삭제합니다. 계속할까요?`,
    okText: `${targets.length}대 영구 삭제`,
    onOk: async () => {
      const res = bulkDeleteEquipments(db, ids);
      if (res.healedIdMap && res.healedIdMap.size) syncScopedIdsAfterRename(res.healedIdMap);
      bulkSelectedIds.clear();
      if (res.deletedIds.includes(selectedId)) {
        selectedId = db.equipments[0] ? db.equipments[0].id : null;
      }
      await persistDB();
      renderDashboard();
      updateCodePreview();
      showToast(`장비 ${res.deletedCount}대 일괄 삭제 완료${res.removedPinCount ? ` (도면 핀 ${res.removedPinCount}건 함께 정리)` : ''}`);
    }
  });
}

function renderDashboard() {
  populateDynamicFilters();
  renderBuildingOverviewStrip();
  renderDashboardDupBanner();
  renderKPIs();
  renderDashboardLawTip();

  const dupByEquipId = findDuplicateEquipCodes(db.equipments).dupByEquipId;
  const list = getFilteredDashboardEquipments(dupByEquipId);
  renderBulkActionBar(list);

  const wrap = document.getElementById('equipList');
  if (!db.equipments.length) {
    wrap.innerHTML = `
      <div class="empty-state">
        [${escapeHtml(db.name)}] 현장에 등록된 설비가 없습니다.<br>
        우측 상단의 <strong>+ 장비 등록</strong>으로 첫 장비를 등록하거나,<br>
        <strong>건물 · 도면 관리</strong>에서 도면을 일괄 업로드해 보세요.
      </div>`;
    return;
  }
  if (!list.length) {
    wrap.innerHTML = `<div class="empty-state">조건에 맞는 설비가 없습니다. 건물(동)·검색어·필터를 조정해 주세요.</div>`;
    return;
  }

  const shouldGroup = groupByBuilding && !buildingFilter && ((db.buildings || []).length > 1 || new Set(list.map(e => e.building || '본관')).size > 1);
  if (shouldGroup) {
    const groups = new Map();
    (db.buildings || []).forEach(b => groups.set(b.name, { meta: b, items: [] }));
    list.forEach(e => {
      const bn = e.building || '본관';
      if (!groups.has(bn)) groups.set(bn, { meta: { name: bn }, items: [] });
      groups.get(bn).items.push(e);
    });
    const sections = [];
    groups.forEach(({ meta, items }, bName) => {
      if (!items.length) return;
      const areaNum = parseFloat(String(meta.totalFloorArea || '').replace(/,/g, ''));
      const metaDesc = [
        !Number.isNaN(areaNum) && areaNum > 0 ? `연면적 ${areaNum.toLocaleString()}㎡` : '',
        (meta.floorsUnder || meta.floorsAbove) ? `B${meta.floorsUnder || 0}~${meta.floorsAbove || 0}F` : '',
        meta.mainUse || ''
      ].filter(Boolean).join(' · ');
      const allBldSelected = bulkMode && items.every(e => bulkSelectedIds.has(e.id));
      sections.push(`
        <div class="bld-group-section">
          <div class="bld-group-head">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong class="bld-group-title">${escapeHtml(bName)}</strong>
              <span class="badge badge-primary">${items.length}대</span>
              ${metaDesc ? `<span class="bld-group-meta">${escapeHtml(metaDesc)}</span>` : ''}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${bulkMode ? `<button type="button" class="btn btn-soft btn-xs" data-bulk-select-bld="${escapeHtml(bName)}">${allBldSelected ? '이 동 선택 해제' : '이 동 전체 선택'}</button>` : ''}
              <button type="button" class="btn btn-secondary btn-xs" data-focus-bld="${escapeHtml(bName)}">이 동만 보기</button>
            </div>
          </div>
          <div class="equip-list">${items.map(item => renderEquipCardHtml(item, dupByEquipId)).join('')}</div>
        </div>
      `);
    });
    wrap.innerHTML = sections.join('');
    wrap.querySelectorAll('[data-focus-bld]').forEach(btn => {
      btn.addEventListener('click', () => {
        buildingFilter = btn.dataset.focusBld;
        const sel = document.getElementById('filterBuilding');
        if (sel) sel.value = buildingFilter;
        renderDashboard();
      });
    });
    wrap.querySelectorAll('[data-bulk-select-bld]').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetBld = btn.dataset.bulkSelectBld;
        const bldItems = list.filter(e => (e.building || '본관') === targetBld);
        const allSel = bldItems.every(e => bulkSelectedIds.has(e.id));
        bldItems.forEach(e => {
          if (allSel) bulkSelectedIds.delete(e.id);
          else bulkSelectedIds.add(e.id);
        });
        renderDashboard();
      });
    });
  } else {
    wrap.innerHTML = list.map(item => renderEquipCardHtml(item, dupByEquipId)).join('');
  }

  wrap.querySelectorAll('[data-bulk-open-detail]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      selectedId = btn.dataset.bulkOpenDetail;
      switchView('detail');
    });
  });

  wrap.querySelectorAll('[data-bulk-chk]').forEach(chk => {
    chk.addEventListener('click', ev => ev.stopPropagation());
    chk.addEventListener('change', () => {
      const id = chk.dataset.bulkChk;
      if (chk.checked) bulkSelectedIds.add(id);
      else bulkSelectedIds.delete(id);
      renderDashboard();
    });
  });

  wrap.querySelectorAll('.equip-card').forEach(card => {
    const id = card.dataset.openId;
    const onActivate = () => {
      if (bulkMode) {
        if (bulkSelectedIds.has(id)) bulkSelectedIds.delete(id);
        else bulkSelectedIds.add(id);
        renderDashboard();
      } else {
        selectedId = id;
        switchView('detail');
      }
    };
    card.addEventListener('click', onActivate);
    card.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onActivate(); }
    });
  });
}

// --- Detail View ---
function getOrderedEquipmentsForNav() {
  const groups = new Map();
  (db.buildings || []).forEach(b => groups.set(b.name, []));
  (db.equipments || []).forEach(e => {
    const bn = e.building || '본관';
    if (!groups.has(bn)) groups.set(bn, []);
    groups.get(bn).push(e);
  });
  const ordered = [];
  const groupedEntries = [];
  groups.forEach((items, bName) => {
    if (!items.length) return;
    groupedEntries.push({ bName, items });
    items.forEach(e => ordered.push(e));
  });
  return { ordered, groupedEntries };
}

function renderDetailQuickBar(eq) {
  const sel = document.getElementById('detailQuickSwitch');
  const prevBtn = document.getElementById('btnDetailPrev');
  const nextBtn = document.getElementById('btnDetailNext');
  if (!sel || !prevBtn || !nextBtn) return;
  const quickNav = sel.closest('.detail-quick-nav');
  const { ordered, groupedEntries } = getOrderedEquipmentsForNav();
  if (!ordered.length || !eq) {
    if (quickNav) quickNav.style.display = 'none';
    sel.innerHTML = '';
    prevBtn.disabled = true;
    nextBtn.disabled = true;
    return;
  }
  if (quickNav) quickNav.style.display = 'flex';
  const dupByEquipId = findDuplicateEquipCodes(db.equipments).dupByEquipId;
  sel.innerHTML = groupedEntries.map(({ bName, items }) => `
    <optgroup label="${escapeHtml(bName)} (${items.length}대)">
      ${items.map(item => {
        const isDup = dupByEquipId.has(item.id);
        return `<option value="${escapeHtml(item.id)}" ${item.id === eq.id ? 'selected' : ''}>${escapeHtml(getDisplayEquipCode(item.id))}${isDup ? ' [번호 겹침]' : ''} · ${escapeHtml(item.name)}</option>`;
      }).join('')}
    </optgroup>
  `).join('');
  sel.value = eq.id;
  const idx = ordered.findIndex(e => e.id === eq.id);
  prevBtn.disabled = ordered.length <= 1 || idx <= 0;
  nextBtn.disabled = ordered.length <= 1 || idx < 0 || idx >= ordered.length - 1;
}

function renderDetail() {
  const container = document.getElementById('detailContent');
  const eq = db.equipments.find(e => e.id === selectedId) || db.equipments[0];
  renderDetailQuickBar(eq);
  if (!eq) {
    container.innerHTML = `<div class="empty-state">등록된 장비가 없습니다. 먼저 장비를 등록해 주세요.</div>`;
    return;
  }
  selectedId = eq.id;
  eq.logs = sortLogs(eq.logs);
  const checkDays = diffDays(eq.nextCheckDate);

  const partsHtml = (eq.parts && eq.parts.length)
    ? eq.parts.map(p => {
        const pd = diffDays(p.nextDate);
        const bClass = pd === null ? 'badge-gray' : (pd < 0 ? 'badge-danger' : (pd <= 14 ? 'badge-warn' : 'badge-ok'));
        const isEditing = editingPartId === p.id;
        return `
          <div class="part-row">
            <div>
              <div class="part-name">
                <span>${escapeHtml(p.name)}</span>
                <span class="badge ${bClass}">${formatDday(pd)}</span>
              </div>
              <div class="part-meta">교체주기 ${escapeHtml(p.cycleMonths)}개월 · 다음 예정일 ${escapeHtml(p.nextDate || '-')}</div>
            </div>
            <div class="part-actions">
              <button type="button" class="btn btn-ok-soft btn-xs" data-part-done="${escapeHtml(p.id)}">오늘 교체</button>
              <button type="button" class="btn btn-secondary btn-xs" data-part-edit="${escapeHtml(p.id)}">${isEditing ? '닫기' : '수정'}</button>
              <button type="button" class="btn btn-danger-soft btn-xs" data-part-del="${escapeHtml(p.id)}">삭제</button>
            </div>
            ${isEditing ? `
              <form class="inline-edit-box" data-part-edit-form="${escapeHtml(p.id)}">
                <div class="part-init-grid">
                  <input name="name" class="input" value="${escapeHtml(p.name)}" required placeholder="부속명">
                  <input name="cycleMonths" class="input" type="number" min="1" value="${escapeHtml(p.cycleMonths)}" required placeholder="개월">
                  <input name="nextDate" class="input" type="date" value="${escapeHtml(p.nextDate || '')}" required>
                </div>
                <div style="display:flex;justify-content:flex-end;gap:6px;">
                  <button type="submit" class="btn btn-primary btn-xs">저장</button>
                </div>
              </form>
            ` : ''}
          </div>
        `;
      }).join('')
    : `<div style="font-size:13px; color:var(--text-muted);">등록된 부속 교체 주기가 없습니다.</div>`;

  const logsHtml = (eq.logs && eq.logs.length)
    ? eq.logs.map(l => {
        const tClass = l.type === '점검' ? 'badge-primary' : (l.type === '수리' ? 'badge-warn' : (l.type === '부속교체' ? 'badge-ok' : 'badge-gray'));
        const rBadge = (l.result && l.result !== '해당없음')
          ? `<span class="badge ${l.result === '적합' ? 'badge-ok' : 'badge-danger'}">${escapeHtml(l.result)}</span>` : '';
        const isEditing = editingLogId === l.id;
        return `
          <div class="tl-item">
            <div class="tl-date">${escapeHtml(l.date)}</div>
            <div>
              <div class="tl-head">
                <div class="tl-badges">
                  <span class="badge ${tClass}">${escapeHtml(l.type)}</span>
                  ${rBadge}
                </div>
                <div class="tl-actions">
                  <button type="button" class="btn btn-secondary btn-xs" data-log-edit="${escapeHtml(l.id)}">${isEditing ? '닫기' : '수정'}</button>
                  <button type="button" class="btn btn-danger-soft btn-xs" data-log-del="${escapeHtml(l.id)}">삭제</button>
                </div>
              </div>
              ${isEditing ? `
                <form class="inline-edit-box" data-log-edit-form="${escapeHtml(l.id)}">
                  <div class="form-grid">
                    <select name="type" class="select">
                      ${['점검','수리','부속교체','메모'].map(t => `<option value="${t}" ${l.type===t?'selected':''}>${t}</option>`).join('')}
                    </select>
                    <select name="result" class="select">
                      ${['적합','부적합','해당없음'].map(r => `<option value="${r}" ${l.result===r?'selected':''}>${r}</option>`).join('')}
                    </select>
                    <input name="date" type="date" class="input" value="${escapeHtml(l.date)}" required>
                    <input name="value" class="input" value="${escapeHtml(l.value || '')}" placeholder="측정값 / 작업항목">
                  </div>
                  <textarea name="note" class="textarea" rows="2" required>${escapeHtml(l.note || '')}</textarea>
                  <div style="display:flex;justify-content:flex-end;gap:6px;">
                    <button type="submit" class="btn btn-primary btn-xs">이력 수정 저장</button>
                  </div>
                </form>
              ` : `
                <div class="tl-body">${escapeHtml(l.note)}</div>
                ${l.value ? `<div class="tl-sub">측정/항목: ${escapeHtml(l.value)}</div>` : ''}
              `}
            </div>
          </div>
        `;
      }).join('')
    : `<div style="font-size:13px; color:var(--text-muted);">아직 기록된 이력이 없습니다.</div>`;

  const partOptions = (eq.parts || []).map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} 교체일 갱신 (+${p.cycleMonths}개월)</option>`).join('');
  const cycleMonths = CYCLE_MONTHS[eq.cycle] || 6;
  const eqLawTip = getEquipmentStatutoryTip(eq.cat);
  const eqBldObj = (db.buildings || []).find(b => b.name === (eq.building || '본관'));
  const eqAging = evaluateEquipmentAging(eq, eqBldObj && eqBldObj.approvalDate);
  const detailDupMap = findDuplicateEquipCodes(db.equipments).dupByEquipId;
  const detailDupInfo = detailDupMap.get(eq.id) || null;
  const parsedEqCode = parseEquipmentCode(eq.id);
  const currentSeqNum = parsedEqCode ? parsedEqCode.seq : 1;
  const dupPeersBannerHtml = detailDupInfo ? `
    <div class="dup-code-alert-bar detail-dup-alert">
      <div class="dup-alert-text">
        <span class="badge badge-danger dup-code-warn-badge">번호 겹침</span>
        <span>고유번호 <strong>${escapeHtml(detailDupInfo.coreTag)}</strong>가 총 ${detailDupInfo.count}대 장비에서 겹치고 있습니다. 기존 도면 장비를 확인해 삭제하거나 아래 <strong>장비 번호(순번)</strong>를 변경해 정리하세요.</span>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        ${detailDupInfo.peers.map(peer => `<button type="button" class="btn btn-danger-soft btn-xs" data-jump-dup-peer="${escapeHtml(peer.id)}">겹치는 장비 열기: ${escapeHtml(getDisplayEquipCode(peer.id))} (${escapeHtml(peer.name)})</button>`).join('')}
      </div>
    </div>
  ` : '';

  container.innerHTML = `
    <div class="detail-hero">
      <div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
          <span class="equip-code${detailDupInfo ? ' is-dup' : ''}">${formatEquipCodeHtml(eq.id)}</span>
          ${detailDupInfo ? `<span class="badge badge-danger dup-code-warn-badge">번호 겹침</span>` : ''}
          <span class="badge ${eq.perfTarget === '대상' ? 'badge-primary' : 'badge-gray'}">성능점검 ${escapeHtml(eq.perfTarget)}</span>
          <span class="badge ${checkDays !== null && checkDays <= 7 ? (checkDays < 0 ? 'badge-danger' : 'badge-warn') : 'badge-ok'}">다음 점검 ${formatDday(checkDays)}</span>
          <span class="badge ${eqAging.badgeClass}" title="${escapeHtml(eqAging.basisSource ? `기준: ${eqAging.basisSource}` : '제조년월 입력 시 자동 계산')}">${escapeHtml(eqAging.label)}</span>
        </div>
        <h1 class="page-title">${escapeHtml(eq.name)}</h1>
        <p class="page-desc">${escapeHtml(eq.building)} · ${escapeHtml(eq.floor)} · ${escapeHtml(eq.location)} · ${escapeHtml(CAT_LABEL[eq.cat] || eq.cat)}</p>
      </div>
      <div class="detail-hero-actions">
        <button type="button" class="btn btn-soft btn-sm" id="btnOpenEquipInventory">개별 현황표</button>
        <button type="button" class="btn btn-primary btn-sm" id="btnOpenEquipChecklist">개별 점검표</button>
        <button type="button" class="btn btn-secondary btn-sm" id="btnShowEquipQr">QR 라벨</button>
        <button type="button" class="btn btn-danger-soft btn-sm" id="btnDeleteEquip">장비 삭제</button>
      </div>
    </div>

    ${dupPeersBannerHtml}

    <div class="inline-law-tip detail-law-tip">
      <div class="inline-law-tip-head">
        <span class="badge badge-primary">유지관리 실무 · 법령 TIP</span>
        <strong>${escapeHtml(eqLawTip.title)}</strong>
        <span class="inline-law-tip-basis">${escapeHtml(eqLawTip.basis)}</span>
        <div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-xs" id="btnDetailOpenFieldCalc">현장 기준·계산기</button>
          <button type="button" class="btn btn-secondary btn-xs" id="btnDetailOpenLawModal">별표 2 수량·검수</button>
        </div>
      </div>
      <div class="inline-law-tip-body">${escapeHtml(eqLawTip.text)}</div>
      <div class="inline-law-tip-grid">
        ${eqLawTip.fieldCriteria ? `<div class="inline-law-tip-sub"><strong>정량 점검기준:</strong> ${escapeHtml(eqLawTip.fieldCriteria)}</div>` : ''}
        ${eqLawTip.actionTip ? `<div class="inline-law-tip-sub"><strong>현장 조치요령:</strong> ${escapeHtml(eqLawTip.actionTip)}</div>` : ''}
        ${eqLawTip.otherLaw ? `<div class="inline-law-tip-sub"><strong>타 법령 연계:</strong> ${escapeHtml(eqLawTip.otherLaw)}</div>` : ''}
      </div>
    </div>

    <div class="two-col">
      <div style="display:flex;flex-direction:column;gap:16px;">
        <div class="card">
          <div class="section-title">
            <span>명판 · 현장 사진 갤러리 (${(eq.photoDataUrl ? 1 : 0) + (Array.isArray(eq.photos) ? eq.photos.length : 0)}장)</span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <label class="btn btn-soft btn-xs" style="cursor:pointer;">
                <span>명판 카메라</span>
                <input type="file" id="detailPhotoCamera" accept="image/*" capture="environment" style="display:none;">
              </label>
              <label class="btn btn-secondary btn-xs" style="cursor:pointer;">
                <span>현장사진 추가(여러장)</span>
                <input type="file" id="detailPhotoGallery" accept="image/*" multiple style="display:none;">
              </label>
              ${eq.photoDataUrl ? `<button type="button" class="btn btn-danger-soft btn-xs" id="btnDelDetailPhoto">대표삭제</button>` : ''}
            </div>
          </div>
          ${eq.photoDataUrl
            ? `<img src="${eq.photoDataUrl}" class="detail-photo" id="detailPhotoImg" alt="장비 명판 사진" title="클릭하여 크게 보기" style="margin-bottom:10px;"><div id="detailPhotoFallback" class="scan-preview-fallback" style="display:none;margin-bottom:10px;">명판 파일이 저장되어 있습니다. (HEIC/HEIF 형식)</div>`
            : ''}
          ${(Array.isArray(eq.photos) && eq.photos.length) ? `
            <div class="photo-gallery-grid">
              ${eq.photos.map(ph => `
                <div class="photo-thumb-card">
                  <img src="${ph.dataUrl}" class="photo-thumb-img" title="클릭하여 크게 보기" alt="${escapeHtml(ph.caption || '현장사진')}">
                  <div class="photo-thumb-foot">
                    <span class="photo-thumb-cap">${escapeHtml(ph.caption || ph.takenAt || '현장사진')}</span>
                    <button type="button" class="photo-thumb-del" data-del-eq-photo="${escapeHtml(ph.id)}" title="삭제">&times;</button>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : (!eq.photoDataUrl ? `<div style="font-size:12.5px;color:var(--text-muted);">등록된 사진이 없습니다. 명판이나 현장 전경·배관 사진을 여러 장 올려두면 현황 도면과 함께 연동됩니다.</div>` : '')}
        </div>

        <form id="editSpecForm" class="card">
          <h2 class="section-title">
            <span>기본 정보 · 현황표 양식 수정</span>
            <span class="badge badge-primary">[별지 제1호서식]</span>
          </h2>
          <div class="form-grid">
            <div class="field full">
              <label>설비명</label>
              <input name="name" class="input" value="${escapeHtml(eq.name)}" required>
            </div>
            <div class="field">
              <label>건물 (동)</label>
              <input name="building" class="input" list="buildingSuggestions" value="${escapeHtml(eq.building)}">
            </div>
            <div class="field">
              <label>층</label>
              <input name="floor" class="input" list="floorSuggestions" value="${escapeHtml(eq.floor)}">
            </div>
            <div class="field">
              <label>설비 분류 (별표 1)</label>
              <select name="cat" class="select">
                ${buildCategoryOptionsHtml(eq.cat)}
              </select>
            </div>
            <div class="field">
              <label>장비 번호 (01, 02, 03...)</label>
              <div class="seq-picker-row">
                <select name="seqSelect" id="detailSeqSelect" class="select" aria-label="장비 순번 변경">
                  ${buildSeqSelectOptionsHtml(eq.cat, { excludeId: eq.id, selectedSeq: currentSeqNum, includeAuto: false })}
                </select>
                <input name="seqCustom" id="detailSeqCustom" class="input seq-custom-input" type="number" min="1" max="9999" placeholder="번호" style="display:none;" aria-label="장비 순번 직접 입력">
              </div>
              <div id="detailSeqLiveHint" class="field-hint" style="margin-top:3px;"></div>
            </div>
            <div class="field">
              <label>설치 위치</label>
              <input name="location" class="input" value="${escapeHtml(eq.location)}">
            </div>
            <div class="field">
              <label>제조년월</label>
              <input name="mfgDate" class="input" value="${escapeHtml(eq.mfgDate || '')}">
            </div>
            <div class="field">
              <label>수량</label>
              <input name="qty" type="number" min="1" class="input" value="${escapeHtml(eq.qty || 1)}">
            </div>
            <div class="field">
              <label>점검 주기</label>
              <select name="cycle" class="select">
                ${['반기 1회','분기 1회','월 1회','연 1회'].map(c => `<option value="${c}" ${eq.cycle===c?'selected':''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>다음 점검 예정일</label>
              <input name="nextCheckDate" type="date" class="input" value="${escapeHtml(eq.nextCheckDate || '')}">
            </div>
            <div class="field">
              <label>성능점검 대상</label>
              <select name="perfTarget" class="select">
                ${['대상','비대상','확인필요'].map(v => `<option value="${v}" ${eq.perfTarget===v?'selected':''}>${v}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>근거/비고</label>
              <input name="ref" class="input" value="${escapeHtml(eq.ref || '')}">
            </div>
          </div>
          <div id="detailDesignSpecMount" style="margin-top:14px;"></div>
          <div style="display:flex;justify-content:flex-end;margin-top:14px;">
            <button type="submit" class="btn btn-primary btn-sm">제원 · 현황표 저장</button>
          </div>
        </form>

        <div class="card">
          <h2 class="section-title">부속 교체 주기 (D-day 관리)</h2>
          <div>${partsHtml}</div>
          <form id="addPartForm" class="part-add-grid">
            <div class="field">
              <label>부속명</label>
              <input name="pName" class="input" placeholder="예: 베어링" required>
            </div>
            <div class="field">
              <label>주기(월)</label>
              <input name="pCycle" class="input" type="number" min="1" value="12" required>
            </div>
            <div class="field">
              <label>다음 교체일</label>
              <input name="pNext" class="input" type="date" value="${dateISO(90)}" required>
            </div>
            <button type="submit" class="btn btn-secondary btn-sm" style="height:38px;">추가</button>
          </form>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px;">
        <form id="addLogForm" class="card">
          <h2 class="section-title">새 이력 주석 추가</h2>
          <div class="form-grid">
            <div class="field">
              <label>구분</label>
              <select name="type" id="logTypeSelect" class="select">
                <option value="점검">점검</option>
                <option value="수리">수리</option>
                <option value="부속교체">부속교체</option>
                <option value="메모">메모</option>
              </select>
            </div>
            <div class="field">
              <label>점검 결과</label>
              <select name="result" id="logResultSelect" class="select">
                <option value="적합">적합</option>
                <option value="부적합">부적합</option>
                <option value="해당없음">해당없음</option>
              </select>
            </div>
            <div class="field">
              <label>일자</label>
              <input name="date" type="date" class="input" value="${dateISO(0)}" required>
            </div>
            <div class="field">
              <label>측정값 / 작업항목</label>
              <input name="value" class="input" placeholder="예: 전류 21A / 압력 5.6bar">
            </div>
            <div class="field full" id="autoNextCheckWrap">
              <label class="check-row">
                <input type="checkbox" name="autoUpdateNextCheck" checked>
                <span>점검 주기(${escapeHtml(eq.cycle)}, +${cycleMonths}개월)에 맞춰 다음 점검 예정일 자동 갱신</span>
              </label>
            </div>
            <div class="field full" id="partUpdateWrap" style="display:none;">
              <label>연동할 부속 교체일 자동 갱신 (선택)</label>
              <select name="updatePartId" class="select">
                <option value="">갱신 안 함</option>
                ${partOptions}
              </select>
            </div>
            <div class="field full">
              <label>상세 내용 / 주석 *</label>
              <textarea name="note" class="textarea" rows="3" required placeholder="현장에서 확인한 상태, 조치 사항, 다음 점검 유의사항을 기록하세요."></textarea>
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:12px;">
            <button type="submit" class="btn btn-primary btn-sm">타임라인에 추가</button>
          </div>
        </form>

        <div class="card">
          <h2 class="section-title">점검 · 수리 · 부속교체 타임라인 (${eq.logs.length}건)</h2>
          <div class="timeline">${logsHtml}</div>
        </div>
      </div>
    </div>
  `;

  // Individual Inventory, Checklist & QR Modal triggers
  document.getElementById('btnOpenEquipInventory').addEventListener('click', () => {
    currentReport = 'inventory';
    currentInventoryScope = `equip:${eq.id}`;
    document.querySelectorAll('[data-report]').forEach(b => b.classList.toggle('active', b.dataset.report === 'inventory'));
    switchView('report');
  });
  document.getElementById('btnOpenEquipChecklist').addEventListener('click', () => {
    currentReport = 'checklist';
    currentChecklistScope = `equip:${eq.id}`;
    document.querySelectorAll('[data-report]').forEach(b => b.classList.toggle('active', b.dataset.report === 'checklist'));
    switchView('report');
  });
  document.getElementById('btnShowEquipQr').addEventListener('click', () => openQrLabelModal(eq));
  const detailFieldBtn = document.getElementById('btnDetailOpenFieldCalc');
  if (detailFieldBtn) detailFieldBtn.addEventListener('click', () => openLawGuideModal('field'));
  const detailLawBtn = document.getElementById('btnDetailOpenLawModal');
  if (detailLawBtn) detailLawBtn.addEventListener('click', () => openLawGuideModal('sample'));

  // Detail Photo (Camera, Gallery & Fullscreen Lightbox)
  const detailImg = document.getElementById('detailPhotoImg');
  if (detailImg) {
    detailImg.addEventListener('error', () => {
      detailImg.style.display = 'none';
      const fb = document.getElementById('detailPhotoFallback');
      if (fb) fb.style.display = 'block';
    });
    detailImg.addEventListener('click', () => {
      openAppLightbox(eq.photoDataUrl, `${eq.name} · 대표 명판`);
    });
  }
  container.querySelectorAll('.photo-thumb-img').forEach(img => {
    img.addEventListener('click', () => {
      openAppLightbox(img.src, `${eq.name} · ${img.alt || '현장사진'}`);
    });
  });
  const handleDetailPhotoChange = async ev => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    try {
      eq.photoDataUrl = await compressImageFile(file);
      await persistDB();
      renderDetail();
      showToast('명판 사진이 저장되었습니다.');
    } catch (_) {
      showToast('이미지를 처리하지 못했습니다.');
    }
  };
  document.getElementById('detailPhotoCamera').addEventListener('change', handleDetailPhotoChange);
  document.getElementById('detailPhotoGallery').addEventListener('change', async ev => {
    const files = Array.from(ev.target.files || []);
    if (!files.length) return;
    ev.target.value = '';
    if (!Array.isArray(eq.photos)) eq.photos = [];
    let added = 0;
    for (const f of files) {
      try {
        const dataUrl = await compressImageFile(f);
        if (!eq.photoDataUrl && added === 0 && files.length === 1) {
          eq.photoDataUrl = dataUrl;
        } else {
          eq.photos.unshift({
            id: 'ph_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            caption: f.name.replace(/\.[^.]+$/, '').slice(0, 18) || '현장사진',
            takenAt: dateISO(0),
            dataUrl
          });
        }
        added++;
      } catch (_) {}
    }
    if (added > 0) {
      await persistDB();
      renderDetail();
      showToast(`사진 ${added}장이 저장되었습니다.`);
    } else {
      showToast('이미지를 처리하지 못했습니다.');
    }
  });
  container.querySelectorAll('[data-del-eq-photo]').forEach(btn => {
    btn.addEventListener('click', async () => {
      eq.photos = (eq.photos || []).filter(p => p.id !== btn.dataset.delEqPhoto);
      await persistDB();
      renderDetail();
      showToast('현장 사진을 삭제했습니다.');
    });
  });
  const delPhotoBtn = document.getElementById('btnDelDetailPhoto');
  if (delPhotoBtn) {
    delPhotoBtn.addEventListener('click', () => {
      openConfirm({
        title: '명판 사진 삭제',
        desc: '이 장비에 첨부된 명판 사진을 삭제할까요?',
        okText: '삭제',
        onOk: async () => {
          eq.photoDataUrl = '';
          await persistDB();
          renderDetail();
          showToast('명판 사진을 삭제했습니다.');
        }
      });
    });
  }

  container.querySelectorAll('[data-jump-dup-peer]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedId = btn.dataset.jumpDupPeer;
      renderDetail();
    });
  });

  // Mount statutory Form 1 table editor inside Detail Edit Spec Form
  const detailDupNote = detailDupInfo
    ? `고유번호 ${detailDupInfo.coreTag}가 ${detailDupInfo.count}대 장비에서 중복 사용 중입니다 (${detailDupInfo.peers.map(p => `${getDisplayEquipCode(p.id)} ${p.name}`).join(', ')}).`
    : '';
  const detailSpecEditor = mountDesignSpecEditor({
    container: document.getElementById('detailDesignSpecMount'),
    catCode: eq.cat,
    spec: JSON.parse(JSON.stringify(eq.inventorySpec || {})),
    basicValues: eq,
    headerMeta: {
      code: getDisplayEquipCode(eq.id),
      location: eq.location || `${eq.building} ${eq.floor}`,
      isDuplicate: Boolean(detailDupInfo),
      dupNote: detailDupNote
    }
  });
  const detailCatSelect = document.querySelector('#editSpecForm select[name="cat"]');
  const detailSeqSelect = document.getElementById('detailSeqSelect');
  const detailSeqCustom = document.getElementById('detailSeqCustom');
  const detailSeqHint = document.getElementById('detailSeqLiveHint');
  const detailBldInp = document.querySelector('#editSpecForm input[name="building"]');
  const detailFlrInp = document.querySelector('#editSpecForm input[name="floor"]');

  const getDetailChosenSeq = () => {
    if (!detailSeqSelect) return currentSeqNum;
    if (detailSeqSelect.value === '__custom__') {
      const n = parseInt(detailSeqCustom ? detailSeqCustom.value : '', 10);
      return (!Number.isNaN(n) && n >= 1) ? n : currentSeqNum;
    }
    const n = parseInt(detailSeqSelect.value, 10);
    return (!Number.isNaN(n) && n >= 1) ? n : currentSeqNum;
  };

  const syncDetailCodePreview = ({ rebuildSeqOpts = false } = {}) => {
    const curCat = detailCatSelect ? detailCatSelect.value : eq.cat;
    const curBld = detailBldInp ? detailBldInp.value.trim() || eq.building : eq.building;
    const curFlr = detailFlrInp ? detailFlrInp.value.trim() || eq.floor : eq.floor;
    if (rebuildSeqOpts && detailSeqSelect) {
      const nextDefault = curCat === eq.cat
        ? currentSeqNum
        : getCategorySeqUsageMap(db.equipments, curCat, { excludeId: eq.id }).nextSeq;
      detailSeqSelect.innerHTML = buildSeqSelectOptionsHtml(curCat, { excludeId: eq.id, selectedSeq: nextDefault, includeAuto: false });
      detailSeqSelect.value = String(nextDefault);
      if (detailSeqCustom) { detailSeqCustom.style.display = 'none'; detailSeqCustom.value = ''; }
    }
    if (detailSeqSelect && detailSeqCustom) {
      detailSeqCustom.style.display = detailSeqSelect.value === '__custom__' ? 'block' : 'none';
    }
    const seqNum = getDetailChosenSeq();
    const preview = buildEquipmentCodeWithSeq(db.equipments, curBld, curFlr, curCat, seqNum, { excludeId: eq.id });
    if (detailSeqHint) {
      if (preview.isDuplicate) {
        const names = preview.conflicts.map(p => `${getDisplayEquipCode(p.id)}(${p.name})`).join(', ');
        detailSeqHint.innerHTML = `<span style="color:#dc2626;font-weight:700;">⚠ 번호 겹침 (${escapeHtml(preview.coreTag)}):</span> ${escapeHtml(names)}와 겹칩니다. 저장 후 현황표에 빨간색 경고가 표시됩니다.`;
      } else {
        detailSeqHint.innerHTML = `저장 시 장비번호: <code>${escapeHtml(preview.displayId)}</code>`;
      }
    }
    if (detailSpecEditor) {
      detailSpecEditor.setMeta({
        code: preview.displayId,
        isDuplicate: preview.isDuplicate,
        dupNote: preview.isDuplicate
          ? `고유번호 ${preview.coreTag}가 기존 장비(${preview.conflicts.map(p => `${getDisplayEquipCode(p.id)} ${p.name}`).join(', ')})와 겹칩니다.`
          : ''
      });
    }
  };
  syncDetailCodePreview();

  if (detailCatSelect && detailSpecEditor) {
    detailCatSelect.addEventListener('change', () => {
      detailSpecEditor.setCat(detailCatSelect.value);
      syncDetailCodePreview({ rebuildSeqOpts: true });
    });
  }
  if (detailSeqSelect) detailSeqSelect.addEventListener('change', () => syncDetailCodePreview());
  if (detailSeqCustom) detailSeqCustom.addEventListener('input', () => syncDetailCodePreview());
  if (detailBldInp) detailBldInp.addEventListener('input', () => syncDetailCodePreview());
  if (detailFlrInp) detailFlrInp.addEventListener('input', () => syncDetailCodePreview());

  // Edit Spec
  document.getElementById('editSpecForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const prevBuilding = eq.building;
    const prevFloor = eq.floor;
    const prevCat = eq.cat;
    const prevId = eq.id;
    const targetSeq = getDetailChosenSeq();

    eq.name = fd.get('name').trim();
    eq.building = fd.get('building').trim() || (db.buildings[0] ? db.buildings[0].name : '본관');
    eq.floor = fd.get('floor').trim() || 'B1';
    eq.cat = fd.get('cat');
    eq.location = fd.get('location').trim();
    eq.mfgDate = fd.get('mfgDate').trim();
    eq.qty = Number(fd.get('qty')) || 1;
    eq.cycle = fd.get('cycle');
    eq.nextCheckDate = fd.get('nextCheckDate');
    eq.perfTarget = fd.get('perfTarget');
    eq.ref = fd.get('ref').trim();
    if (detailSpecEditor) {
      const basic = detailSpecEditor.extractBasicFields();
      eq.maker = basic.maker;
      eq.model = basic.model;
      eq.capacity = basic.capacity;
      eq.power = basic.power;
      eq.inventorySpec = detailSpecEditor.getSpec();
    }
    ensureBuildingInSite(db, eq.building);

    // 건물·층·분류·순번(01, 02, 03...) 변경 시 장비번호와 도면 핀 참조를 안전하게 동기화 (번호 겹침 허용·경고 표시)
    let codeMsg = '';
    if (eq.building !== prevBuilding || eq.floor !== prevFloor || eq.cat !== prevCat || targetSeq !== currentSeqNum) {
      const renamed = renameEquipmentWithCustomCode(db, prevId, {
        building: eq.building,
        floor: eq.floor,
        cat: eq.cat,
        seq: targetSeq
      });
      if (renamed.idMap && renamed.idMap.size > 0) {
        syncScopedIdsAfterRename(renamed.idMap);
      }
      if (renamed.changed || renamed.isDuplicate) {
        codeMsg = renamed.isDuplicate
          ? ` (⚠ 번호 겹침: ${renamed.displayId} · 현황표에 경고 표시됨)`
          : ` (장비번호 갱신: ${renamed.displayId})`;
      }
    }

    (db.drawings || []).forEach(d => {
      (d.pins || []).forEach(p => {
        if (p.equipId === eq.id) {
          p.label = eq.name;
          p.cat = eq.cat;
        }
      });
    });
    await persistDB();
    populateBuildingSuggestions();
    renderKPIs();
    renderDetail();
    showToast(`장비 제원 및 현황표 설계값이 저장되었습니다.${codeMsg}`);
  });

  // Add Part
  document.getElementById('addPartForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    if (!eq.parts) eq.parts = [];
    eq.parts.push({
      id: 'p_' + Date.now(),
      name: fd.get('pName').trim(),
      cycleMonths: Number(fd.get('pCycle')) || 12,
      nextDate: fd.get('pNext')
    });
    await persistDB();
    renderKPIs();
    renderDetail();
    showToast('부속 교체 주기가 추가되었습니다.');
  });

  // Part actions
  container.querySelectorAll('[data-part-done]').forEach(btn => {
    btn.addEventListener('click', () => {
      const part = (eq.parts || []).find(p => p.id === btn.dataset.partDone);
      if (!part) return;
      const today = dateISO(0);
      const nextDate = addMonthsISO(today, part.cycleMonths || 12);
      openConfirm({
        title: '부속 교체 완료 처리',
        desc: `"${part.name}" 교체를 오늘(${today}) 완료 처리하고, 다음 교체 예정일을 ${nextDate}로 갱신하며 타임라인에 기록할까요?`,
        okText: '교체 완료 반영',
        okStyle: 'btn-primary',
        onOk: async () => {
          part.nextDate = nextDate;
          eq.logs.unshift({
            id: 'l_' + Date.now(),
            date: today,
            type: '부속교체',
            result: '해당없음',
            value: `${part.name} 교체`,
            note: `${part.name} 정기 교체 완료 (다음 예정일: ${nextDate})`
          });
          eq.logs = sortLogs(eq.logs);
          await persistDB();
          renderKPIs();
          renderDetail();
          showToast(`${part.name} 교체 완료 및 예정일이 갱신되었습니다.`);
        }
      });
    });
  });

  container.querySelectorAll('[data-part-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      editingPartId = (editingPartId === btn.dataset.partEdit) ? null : btn.dataset.partEdit;
      renderDetail();
    });
  });

  container.querySelectorAll('[data-part-edit-form]').forEach(form => {
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const part = (eq.parts || []).find(p => p.id === form.dataset.partEditForm);
      if (!part) return;
      const fd = new FormData(form);
      part.name = fd.get('name').trim();
      part.cycleMonths = Number(fd.get('cycleMonths')) || 12;
      part.nextDate = fd.get('nextDate');
      editingPartId = null;
      await persistDB();
      renderKPIs();
      renderDetail();
      showToast('부속 정보가 수정되었습니다.');
    });
  });

  container.querySelectorAll('[data-part-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const part = (eq.parts || []).find(p => p.id === btn.dataset.partDel);
      if (!part) return;
      openConfirm({
        title: '부속 항목 삭제',
        desc: `"${part.name}" 교체 주기 항목을 삭제할까요?`,
        okText: '삭제',
        onOk: async () => {
          eq.parts = eq.parts.filter(p => p.id !== part.id);
          if (editingPartId === part.id) editingPartId = null;
          await persistDB();
          renderKPIs();
          renderDetail();
          showToast('부속 항목을 삭제했습니다.');
        }
      });
    });
  });

  // Log form toggles
  const logTypeSel = document.getElementById('logTypeSelect');
  const logResSel = document.getElementById('logResultSelect');
  const autoNextWrap = document.getElementById('autoNextCheckWrap');
  const partWrap = document.getElementById('partUpdateWrap');
  logTypeSel.addEventListener('change', () => {
    const val = logTypeSel.value;
    autoNextWrap.style.display = val === '점검' ? 'flex' : 'none';
    partWrap.style.display = val === '부속교체' ? 'flex' : 'none';
    if (val === '메모' || val === '부속교체') logResSel.value = '해당없음';
    else if (val === '점검' && logResSel.value === '해당없음') logResSel.value = '적합';
  });

  // Log Add
  document.getElementById('addLogForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const log = {
      id: 'l_' + Date.now(),
      date: fd.get('date'),
      type: fd.get('type'),
      result: fd.get('result'),
      value: fd.get('value').trim(),
      note: fd.get('note').trim()
    };
    if (!eq.logs) eq.logs = [];
    eq.logs.push(log);
    eq.logs = sortLogs(eq.logs);

    if (log.type === '점검' && fd.get('autoUpdateNextCheck')) {
      eq.nextCheckDate = addMonthsISO(log.date, CYCLE_MONTHS[eq.cycle] || 6);
    }
    const upId = fd.get('updatePartId');
    if (log.type === '부속교체' && upId && eq.parts) {
      const part = eq.parts.find(p => p.id === upId);
      if (part) part.nextDate = addMonthsISO(log.date, Number(part.cycleMonths) || 12);
    }

    await persistDB();
    renderKPIs();
    renderDetail();
    showToast('새 이력 주석이 추가되었습니다.');
  });

  // Log Edit & Delete
  container.querySelectorAll('[data-log-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      editingLogId = (editingLogId === btn.dataset.logEdit) ? null : btn.dataset.logEdit;
      renderDetail();
    });
  });

  container.querySelectorAll('[data-log-edit-form]').forEach(form => {
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const log = (eq.logs || []).find(l => l.id === form.dataset.logEditForm);
      if (!log) return;
      const fd = new FormData(form);
      log.type = fd.get('type');
      log.result = fd.get('result');
      log.date = fd.get('date');
      log.value = fd.get('value').trim();
      log.note = fd.get('note').trim();
      eq.logs = sortLogs(eq.logs);
      editingLogId = null;
      await persistDB();
      renderKPIs();
      renderDetail();
      showToast('이력이 수정되었습니다.');
    });
  });

  container.querySelectorAll('[data-log-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const log = (eq.logs || []).find(l => l.id === btn.dataset.logDel);
      if (!log) return;
      openConfirm({
        title: '이력 삭제',
        desc: `${log.date} [${log.type}] 이력을 삭제할까요?`,
        okText: '삭제',
        onOk: async () => {
          eq.logs = eq.logs.filter(l => l.id !== log.id);
          if (editingLogId === log.id) editingLogId = null;
          await persistDB();
          renderKPIs();
          renderDetail();
          showToast('이력을 삭제했습니다.');
        }
      });
    });
  });

  // Delete Equipment
  document.getElementById('btnDeleteEquip').addEventListener('click', () => {
    openConfirm({
      title: '장비 삭제 확인',
      desc: `[${getDisplayEquipCode(eq.id)}] ${eq.name} 장비와 연결된 모든 이력(${eq.logs.length}건)·부속(${eq.parts.length}건)을 삭제합니다. 계속할까요?`,
      okText: '영구 삭제',
      onOk: async () => {
        db.equipments = db.equipments.filter(e => e.id !== eq.id);
        (db.drawings || []).forEach(d => {
          if (Array.isArray(d.pins)) {
            d.pins = d.pins.filter(p => p.equipId !== eq.id);
          }
        });
        const healed = healDuplicateSuffixIds(db);
        if (healed.size > 0) syncScopedIdsAfterRename(healed);
        selectedId = db.equipments[0] ? db.equipments[0].id : null;
        await persistDB();
        renderKPIs();
        switchView('dashboard');
        showToast('장비와 연결된 도면 핀이 목록에서 삭제되었습니다.');
      }
    });
  });
}

// --- Reports ---
function populateChecklistScopeSelect(targetDb = db) {
  const sel = document.getElementById('repChecklistScope');
  if (!sel) return;
  const dupByEquipId = findDuplicateEquipCodes(db.equipments).dupByEquipId;
  const equipOpts = targetDb.equipments.map(e => {
    const isDup = dupByEquipId.has(e.id);
    return `<option value="equip:${escapeHtml(e.id)}">${escapeHtml(getDisplayEquipCode(e.id))}${isDup ? ' [번호 겹침]' : ''} · ${escapeHtml(e.name)}</option>`;
  }).join('');
  const blankOpts = Object.entries(FORM2_TEMPLATES).map(([code, tpl]) =>
    `<option value="blank:${code}">${tpl.pageNo}쪽 · ${escapeHtml(tpl.title)} (빈 서식)</option>`
  ).join('');

  sel.innerHTML = `
    <optgroup label="통합 출력">
      <option value="all">전체 통합 (1쪽 총괄표 + 등록 장비 ${targetDb.equipments.length}대 개별)</option>
      <option value="cover">1쪽 대상 점검표(총괄표)만 출력</option>
    </optgroup>
    <optgroup label="등록 장비별 개별 점검표 (직접 체크·인쇄)">
      ${equipOpts || '<option value="cover" disabled>등록된 장비 없음</option>'}
    </optgroup>
    <optgroup label="설비별 빈 서식 (현장 수기 점검용 28종)">
      ${blankOpts}
    </optgroup>
  `;
  const validValues = new Set(Array.from(sel.options).map(o => o.value));
  if (!validValues.has(currentChecklistScope)) currentChecklistScope = 'all';
  sel.value = currentChecklistScope;
}

function bindForm2InteractiveEvents(sheet) {
  const pKey = getPeriodKey(currentReportYear, currentHalf);
  const ensureDraft = eq => {
    if (!eq.checklists || typeof eq.checklists !== 'object') eq.checklists = {};
    if (!eq.checklists[pKey]) {
      eq.checklists[pKey] = {
        date: document.getElementById('repBaseDate').value || dateISO(0),
        inspector: document.getElementById('repInspector').value || '',
        items: {}
      };
    }
    if (!eq.checklists[pKey].items) eq.checklists[pKey].items = {};
    return eq.checklists[pKey];
  };

  // 점검주기(일일/주간/월간/분기/반기) 클릭 토글
  sheet.querySelectorAll('[data-f2-cycle]').forEach(td => {
    td.addEventListener('click', () => {
      const eq = db.equipments.find(e => e.id === td.dataset.f2Cycle);
      if (!eq) return;
      const idx = td.dataset.idx;
      const val = td.dataset.val;
      const draft = ensureDraft(eq);
      if (!draft.items[idx]) draft.items[idx] = {};
      draft.items[idx].cycle = (draft.items[idx].cycle === val) ? '' : val;
      const row = td.parentElement;
      row.querySelectorAll('[data-f2-cycle]').forEach(cell => {
        cell.textContent = (cell.dataset.val === draft.items[idx].cycle) ? 'v' : '';
      });
    });
  });

  // 점검결과 클릭 순환 ('' -> '○' -> '×' -> '/' -> '')
  const cycleRes = ['', '○', '×', '/'];
  sheet.querySelectorAll('[data-f2-result]').forEach(td => {
    td.addEventListener('click', () => {
      const eq = db.equipments.find(e => e.id === td.dataset.f2Result);
      if (!eq) return;
      const idx = td.dataset.idx;
      const draft = ensureDraft(eq);
      if (!draft.items[idx]) draft.items[idx] = {};
      const cur = draft.items[idx].result || '';
      const next = cycleRes[(cycleRes.indexOf(cur) + 1) % cycleRes.length];
      draft.items[idx].result = next;
      td.textContent = next;
    });
  });

  // 28쪽 중앙감시반 셀 클릭 순환
  sheet.querySelectorAll('[data-f2-central-cell]').forEach(td => {
    td.addEventListener('click', () => {
      const eq = db.equipments.find(e => e.id === td.dataset.f2CentralCell);
      if (!eq) return;
      const idx = td.dataset.idx;
      const cy = td.dataset.cycle;
      const draft = ensureDraft(eq);
      if (!draft.items[idx]) draft.items[idx] = {};
      if (!draft.items[idx].cycles) draft.items[idx].cycles = {};
      const cur = draft.items[idx].cycles[cy] || '';
      const next = cycleRes[(cycleRes.indexOf(cur) + 1) % cycleRes.length];
      draft.items[idx].cycles[cy] = next;
      draft.items[idx].result = next;
      td.textContent = next;
    });
  });

  // 비고 입력
  sheet.querySelectorAll('[data-f2-note]').forEach(inp => {
    inp.addEventListener('input', () => {
      const eq = db.equipments.find(e => e.id === inp.dataset.f2Note);
      if (!eq) return;
      const idx = inp.dataset.idx;
      const draft = ensureDraft(eq);
      if (!draft.items[idx]) draft.items[idx] = {};
      draft.items[idx].note = inp.value;
    });
  });

  // 전체 적합(○)
  sheet.querySelectorAll('[data-f2-all-ok]').forEach(btn => {
    btn.addEventListener('click', () => {
      const eq = db.equipments.find(e => e.id === btn.dataset.f2AllOk);
      if (!eq) return;
      const draft = ensureDraft(eq);
      const pageEl = sheet.querySelector(`[data-f2-page-equip="${CSS.escape(eq.id)}"]`);
      if (!pageEl) return;
      pageEl.querySelectorAll('[data-f2-result]').forEach(td => {
        const idx = td.dataset.idx;
        if (!draft.items[idx]) draft.items[idx] = {};
        draft.items[idx].result = '○';
        td.textContent = '○';
      });
      pageEl.querySelectorAll('[data-f2-central-cell][data-cycle="반기"]').forEach(td => {
        const idx = td.dataset.idx;
        if (!draft.items[idx]) draft.items[idx] = {};
        if (!draft.items[idx].cycles) draft.items[idx].cycles = {};
        draft.items[idx].cycles['반기'] = '○';
        draft.items[idx].result = '○';
        td.textContent = '○';
      });
      showToast('모든 항목을 적합(○)으로 채웠습니다. [이 점검표 저장]을 눌러 반영하세요.');
    });
  });

  // 체크 지우기
  sheet.querySelectorAll('[data-f2-clear]').forEach(btn => {
    btn.addEventListener('click', () => {
      const eq = db.equipments.find(e => e.id === btn.dataset.f2Clear);
      if (!eq) return;
      if (eq.checklists && eq.checklists[pKey]) delete eq.checklists[pKey];
      renderReport();
      showToast('해당 기간의 점검표 체크를 비웠습니다.');
    });
  });

  // 점검표 저장 & 타임라인 연동
  sheet.querySelectorAll('[data-f2-save]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const eq = db.equipments.find(e => e.id === btn.dataset.f2Save);
      if (!eq) return;
      const draft = ensureDraft(eq);
      draft.date = document.getElementById('repBaseDate').value || dateISO(0);
      draft.inspector = document.getElementById('repInspector').value || '';

      const results = Object.values(draft.items).map(v => v && v.result).filter(Boolean);
      const failCount = results.filter(r => r === '×').length;
      const okCount = results.filter(r => r === '○').length;
      const summaryResult = failCount > 0 ? '부적합' : (okCount > 0 ? '적합' : '해당없음');
      const notes = Object.values(draft.items).map(v => v && v.note).filter(Boolean);

      if (!eq.logs) eq.logs = [];
      const tag = `[별지 제2호 ${pKey}]`;
      const existingIdx = eq.logs.findIndex(l => l.type === '점검' && (l.value || '').includes(tag));
      const logEntry = {
        id: existingIdx >= 0 ? eq.logs[existingIdx].id : ('l_' + Date.now()),
        date: draft.date,
        type: '점검',
        result: summaryResult,
        value: `${tag} 적합 ${okCount} / 조치필요 ${failCount}`,
        note: notes.length ? notes.join(' · ') : `${pKey} 개별 유지관리 점검표 작성 완료`
      };
      if (existingIdx >= 0) eq.logs[existingIdx] = logEntry;
      else eq.logs.unshift(logEntry);
      eq.logs = sortLogs(eq.logs);

      await persistDB();
      renderReport();
      showToast(`${eq.id} ${pKey} 개별 점검표가 저장되었습니다.`);
    });
  });
}

function populateInventoryScopeSelect(targetDb = db) {
  const sel = document.getElementById('repInventoryScope');
  if (!sel) return;
  const dupByEquipId = findDuplicateEquipCodes(db.equipments).dupByEquipId;
  const equipOpts = targetDb.equipments.map(e => {
    const isDup = dupByEquipId.has(e.id);
    return `<option value="equip:${escapeHtml(e.id)}">${escapeHtml(getDisplayEquipCode(e.id))}${isDup ? ' [번호 겹침]' : ''} · ${escapeHtml(e.name)}</option>`;
  }).join('');
  const blankOpts = Object.entries(FORM1_TEMPLATES).map(([code, tpl]) =>
    `<option value="blank:${code}">${tpl.pageNo}쪽 · ${escapeHtml(tpl.title)} (빈 서식)</option>`
  ).join('');

  sel.innerHTML = `
    <optgroup label="통합 출력">
      <option value="all">전체 통합 (1쪽 총괄표 + 등록 장비 ${targetDb.equipments.length}대 개별)</option>
      <option value="cover">1쪽 대상 현황표(총괄표)만 출력</option>
      <option value="summary">전체 등록 장비 요약 일람표 (가로 1장)</option>
    </optgroup>
    <optgroup label="등록 장비별 개별 현황표 (제원 입력·인쇄)">
      ${equipOpts || '<option value="cover" disabled>등록된 장비 없음</option>'}
    </optgroup>
    <optgroup label="설비별 빈 현황표 (23종 수기 작성용)">
      ${blankOpts}
    </optgroup>
  `;
  const validValues = new Set(Array.from(sel.options).map(o => o.value));
  if (!validValues.has(currentInventoryScope)) currentInventoryScope = 'all';
  sel.value = currentInventoryScope;
}

function bindForm1InteractiveEvents(sheet) {
  const ensureSpec = eq => {
    eq.inventorySpec = ensureInventorySpec(eq.inventorySpec);
    return eq.inventorySpec;
  };

  sheet.querySelectorAll('[data-f1-top]').forEach(el => {
    el.addEventListener('input', () => {
      const eq = db.equipments.find(e => e.id === el.dataset.f1Top);
      if (!eq) return;
      ensureSpec(eq).top[el.dataset.key] = el.value;
    });
  });

  sheet.querySelectorAll('[data-f1-row-unit]').forEach(el => {
    el.addEventListener('input', () => {
      const eq = db.equipments.find(e => e.id === el.dataset.f1RowUnit);
      if (!eq) return;
      const spec = ensureSpec(eq);
      if (!spec.rows[el.dataset.idx]) spec.rows[el.dataset.idx] = {};
      spec.rows[el.dataset.idx].unit = el.value;
    });
  });

  sheet.querySelectorAll('[data-f1-row-val]').forEach(el => {
    el.addEventListener('input', () => {
      const eq = db.equipments.find(e => e.id === el.dataset.f1RowVal);
      if (!eq) return;
      const spec = ensureSpec(eq);
      if (!spec.rows[el.dataset.idx]) spec.rows[el.dataset.idx] = {};
      spec.rows[el.dataset.idx].val = el.value;
    });
  });

  sheet.querySelectorAll('[data-f1-row-note]').forEach(el => {
    el.addEventListener('input', () => {
      const eq = db.equipments.find(e => e.id === el.dataset.f1RowNote);
      if (!eq) return;
      const spec = ensureSpec(eq);
      if (!spec.rows[el.dataset.idx]) spec.rows[el.dataset.idx] = {};
      spec.rows[el.dataset.idx].note = el.value;
    });
  });

  sheet.querySelectorAll('[data-f1-custom]').forEach(el => {
    el.addEventListener('input', () => {
      const eq = db.equipments.find(e => e.id === el.dataset.f1Custom);
      if (!eq) return;
      const spec = ensureSpec(eq);
      const cr = spec.customRows.find(r => r.id === el.dataset.cid);
      if (cr) cr[el.dataset.field] = el.value;
    });
  });

  sheet.querySelectorAll('[data-f1-protection]').forEach(el => {
    el.addEventListener('input', () => {
      const eq = db.equipments.find(e => e.id === el.dataset.f1Protection);
      if (!eq) return;
      ensureSpec(eq).protection = el.value;
    });
  });

  sheet.querySelectorAll('[data-f1-add-custom]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const eq = db.equipments.find(e => e.id === btn.dataset.f1AddCustom);
      if (!eq) return;
      const spec = ensureSpec(eq);
      const newId = 'cr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      spec.customRows.push({ id: newId, grp: '', label: '', unit: '', val: '', note: '' });
      await persistDB();
      renderReport();
      const target = document.querySelector(`[data-f1-custom="${CSS.escape(eq.id)}"][data-cid="${CSS.escape(newId)}"][data-field="label"]`);
      if (target) target.focus();
      showToast('새 설계값 항목을 추가했습니다.');
    });
  });

  sheet.querySelectorAll('[data-f1-del-custom]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const eq = db.equipments.find(e => e.id === btn.dataset.f1DelCustom);
      if (!eq) return;
      const spec = ensureSpec(eq);
      spec.customRows = spec.customRows.filter(r => r.id !== btn.dataset.cid);
      await persistDB();
      renderReport();
      showToast('추가 설계값 항목을 삭제했습니다.');
    });
  });

  sheet.querySelectorAll('[data-f1-hide-row]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const eq = db.equipments.find(e => e.id === btn.dataset.f1HideRow);
      if (!eq) return;
      const spec = ensureSpec(eq);
      const idx = Number(btn.dataset.idx);
      if (!spec.hiddenRowIds.includes(idx)) spec.hiddenRowIds.push(idx);
      await persistDB();
      renderReport();
      showToast('선택한 설계값 항목을 현황표에서 제외했습니다. 상단 [기본항목 복원]으로 되돌릴 수 있습니다.');
    });
  });

  sheet.querySelectorAll('[data-f1-hide-top]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const eq = db.equipments.find(e => e.id === btn.dataset.f1HideTop);
      if (!eq) return;
      const spec = ensureSpec(eq);
      const key = btn.dataset.key;
      if (!spec.hiddenTopKeys.includes(key)) spec.hiddenTopKeys.push(key);
      await persistDB();
      renderReport();
      showToast('선택한 상단 항목을 현황표에서 제외했습니다.');
    });
  });

  sheet.querySelectorAll('[data-f1-restore]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const eq = db.equipments.find(e => e.id === btn.dataset.f1Restore);
      if (!eq) return;
      const spec = ensureSpec(eq);
      spec.hiddenRowIds = [];
      spec.hiddenTopKeys = [];
      await persistDB();
      renderReport();
      showToast('제외했던 기본 법정 항목을 모두 복원했습니다.');
    });
  });

  sheet.querySelectorAll('[data-f1-check]').forEach(chip => {
    chip.addEventListener('click', () => {
      const eq = db.equipments.find(e => e.id === chip.dataset.f1Check);
      if (!eq) return;
      const spec = ensureSpec(eq);
      const key = chip.dataset.key;
      const opt = chip.dataset.opt;
      const arr = Array.isArray(spec.checks[key]) ? spec.checks[key].slice() : [];
      const pos = arr.indexOf(opt);
      if (pos >= 0) arr.splice(pos, 1);
      else arr.push(opt);
      spec.checks[key] = arr;
      const isChecked = arr.includes(opt);
      chip.innerHTML = `${isChecked ? '[ v ]' : '[ &nbsp;&nbsp; ]'} ${escapeHtml(opt)}`;
    });
  });

  sheet.querySelectorAll('[data-f1-autofill]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const eq = db.equipments.find(e => e.id === btn.dataset.f1Autofill);
      if (!eq) return;
      eq.inventorySpec = buildInventorySpecFromValues({
        cat: eq.cat,
        baseSpec: eq.inventorySpec,
        maker: eq.maker || '',
        model: eq.model || '',
        capacity: eq.capacity || '',
        power: eq.power || '',
        mfgDate: eq.mfgDate || '',
        ref: eq.ref || '',
        name: eq.name || '',
        sourceNote: '제원 텍스트 자동 추출',
        overwrite: false
      });
      await persistDB();
      renderReport();
      showToast(`${eq.id} 장비 제원에서 현황표 설계값·제어방식을 자동 채움했습니다.`);
    });
  });

  const autoFillAllBtn = sheet.querySelector('[data-f1-autofill-all]');
  if (autoFillAllBtn) {
    autoFillAllBtn.addEventListener('click', async () => {
      const targetEquips = reportBuildingFilter
        ? db.equipments.filter(e => (e.building || '본관') === reportBuildingFilter)
        : db.equipments;
      let filledEquips = 0;
      targetEquips.forEach(eq => {
        const before = countFilledInventorySpec(eq.inventorySpec).designTotal;
        const next = buildInventorySpecFromValues({
          cat: eq.cat,
          baseSpec: eq.inventorySpec,
          maker: eq.maker || '',
          model: eq.model || '',
          capacity: eq.capacity || '',
          power: eq.power || '',
          mfgDate: eq.mfgDate || '',
          ref: eq.ref || '',
          name: eq.name || '',
          sourceNote: '기존 제원 일괄 자동 추출',
          overwrite: false
        });
        if (countFilledInventorySpec(next).designTotal > before) {
          eq.inventorySpec = next;
          filledEquips++;
        }
      });
      if (filledEquips > 0) {
        await persistDB();
        renderReport();
        showToast(`총 ${filledEquips}대 장비의 현황표 설계값·제어방식을 자동 채움했습니다.`);
      } else {
        showToast('추가로 자동 추출할 설계값이 없습니다.');
      }
    });
  }

  sheet.querySelectorAll('[data-f1-save]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const eq = db.equipments.find(e => e.id === btn.dataset.f1Save);
      if (!eq) return;
      const spec = ensureSpec(eq);
      spec.date = document.getElementById('repBaseDate').value || dateISO(0);
      spec.inspector = document.getElementById('repInspector').value || '';
      spec.customRows = spec.customRows.filter(r => (r.label || '').trim() || (r.val || '').trim() || (r.note || '').trim());
      const tpl = getForm1Template(eq.cat);
      const hiddenTopSet = new Set(spec.hiddenTopKeys || []);
      (tpl.topFields || []).forEach(f => {
        if (!f.autoFrom || f.checks || hiddenTopSet.has(f.key)) return;
        if (!['maker', 'model', 'capacity', 'power'].includes(f.autoFrom)) return;
        if (spec.top[f.key] !== undefined) {
          eq[f.autoFrom] = String(spec.top[f.key]).trim();
        }
      });
      await persistDB();
      renderReport();
      showToast(`${eq.id} 개별 현황표 제원·설계값이 저장되었습니다.`);
    });
  });
}

function populateReportBuildingFilter() {
  const sel = document.getElementById('repBuildingFilter');
  if (!sel) return;
  const bldSet = new Set((db.buildings || []).map(b => b.name));
  db.equipments.forEach(e => { if (e.building) bldSet.add(e.building); });
  sel.innerHTML = `<option value="">전체 동 통합 (${bldSet.size}동)</option>` +
    Array.from(bldSet).map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}만 출력</option>`).join('');
  sel.value = bldSet.has(reportBuildingFilter) ? reportBuildingFilter : '';
  reportBuildingFilter = sel.value;
}

function renderReport() {
  populateReportYears();
  populateReportBuildingFilter();
  const reportDb = reportBuildingFilter
    ? { ...db, equipments: db.equipments.filter(e => (e.building || '본관') === reportBuildingFilter) }
    : db;
  populateInventoryScopeSelect(reportDb);
  populateChecklistScopeSelect(reportDb);
  const baseFacility = document.getElementById('repFacilityName').value || 'OO빌딩';
  const facility = reportBuildingFilter ? `${baseFacility} (${reportBuildingFilter})` : baseFacility;
  const selectedBldObj = reportBuildingFilter
    ? (db.buildings || []).find(b => b.name === reportBuildingFilter)
    : null;
  const address = (selectedBldObj && selectedBldObj.roadAddress)
    ? selectedBldObj.roadAddress
    : (document.getElementById('repAddress').value || '');
  const inspector = document.getElementById('repInspector').value || '';
  const baseDate = document.getElementById('repBaseDate').value || dateISO(0);
  const sheet = document.getElementById('reportSheet');
  const halfToggle = document.getElementById('halfYearToggle');
  const invScopeSel = document.getElementById('repInventoryScope');
  const chkScopeSel = document.getElementById('repChecklistScope');

  // Update collapsible [별표 2] performance sample calculator & [별표 3] review guide
  const sampleBody = document.getElementById('reportSamplePlanBody');
  const sampleBadge = document.getElementById('reportSampleBadge');
  if (sampleBody) {
    const plan = computePerformanceSamplePlan(reportDb.equipments);
    if (sampleBadge) {
      sampleBadge.textContent = plan.rows.length
        ? `등록 ${plan.totalRegisteredQty}대 → 최소 ${plan.totalMinInspectCount}대/식 점검`
        : '등록 장비 없음';
    }
    sampleBody.innerHTML = `
      ${renderPerformanceSampleTableHtml(reportDb.equipments)}
      <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <span style="font-size:12px;color:var(--text-sub);"><strong>유지관리자 전용 서식 안내:</strong> 본 앱은 별지 제1호(현황표)·제2호(유지관리 점검표) 작성 및 10년 보존 관리에 집중하며(성능점검표 작성 기능 제외), 외주 보고서 검수는 아래 체크리스트를 활용하세요.</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-xs" id="btnOpenVendorAuditFromReport">외주 보고서 검수 10대 체크</button>
          <button type="button" class="btn btn-soft btn-xs" id="btnOpenLawFromReport">전체 법령·과태료 보기</button>
        </div>
      </div>
    `;
    const repVendorBtn = document.getElementById('btnOpenVendorAuditFromReport');
    if (repVendorBtn) repVendorBtn.addEventListener('click', () => openLawGuideModal('sample'));
    const repLawBtn = document.getElementById('btnOpenLawFromReport');
    if (repLawBtn) repLawBtn.addEventListener('click', () => openLawGuideModal('rules'));
  }

  if (currentReport === 'inventory') {
    halfToggle.style.display = 'flex';
    invScopeSel.style.display = 'inline-block';
    chkScopeSel.style.display = 'none';
    const fillableCount = reportDb.equipments.filter(eq => {
      if (!(eq.capacity || eq.power || eq.ref || eq.name)) return false;
      const before = countFilledInventorySpec(eq.inventorySpec).designTotal;
      const next = buildInventorySpecFromValues({
        cat: eq.cat,
        baseSpec: eq.inventorySpec,
        maker: eq.maker || '',
        model: eq.model || '',
        capacity: eq.capacity || '',
        power: eq.power || '',
        mfgDate: eq.mfgDate || '',
        ref: eq.ref || '',
        name: eq.name || '',
        overwrite: false
      });
      return countFilledInventorySpec(next).designTotal > before;
    }).length;
    const bulkAutoFillBanner = (fillableCount > 0 && !currentInventoryScope.startsWith('blank:')) ? `
      <div class="f2-edit-bar no-print" style="margin-bottom:12px;">
        <span class="f2-edit-hint"><strong>자동 채움 가능 (${fillableCount}대):</strong> 기존에 등록된 장비의 규격·전원·비고 텍스트에서 풍량·정압·양정·제어방식 등을 현황표 설계값 칸에 한 번에 채울 수 있습니다. (이미 입력된 값은 유지)</span>
        <button type="button" class="btn btn-ok-soft btn-xs" data-f1-autofill-all="1">기존 장비 ${fillableCount}대 현황표 일괄 자동 채움</button>
      </div>
    ` : '';
    sheet.innerHTML = bulkAutoFillBanner + renderInventoryReportHtml({
      db: reportDb, allEquipments: db.equipments, facility, address, inspector, baseDate,
      year: currentReportYear, half: currentHalf, scope: currentInventoryScope
    });
    bindForm1InteractiveEvents(sheet);
  } else if (currentReport === 'checklist') {
    halfToggle.style.display = 'flex';
    invScopeSel.style.display = 'none';
    chkScopeSel.style.display = 'inline-block';
    sheet.innerHTML = renderChecklistReportHtml({
      db: reportDb, facility, address, inspector, baseDate,
      year: currentReportYear, half: currentHalf, scope: currentChecklistScope
    });
    bindForm2InteractiveEvents(sheet);
  } else {
    halfToggle.style.display = 'none';
    invScopeSel.style.display = 'none';
    chkScopeSel.style.display = 'none';
    sheet.innerHTML = renderQrLabelsSheetHtml({ db: reportDb, allEquipments: db.equipments, facility });
  }
  if (reportZoomCtrl) {
    reportZoomCtrl.refresh({ isQr: currentReport === 'qrlabels' });
  }
  requestAnimationFrame(() => enhanceScrollableTables(document.getElementById('view-report')));
}

// --- QR Label & Scanner Modals ---
function openQrLabelModal(eq) {
  currentQrEquipment = eq;
  const payload = buildEquipmentQrPayload(eq.id);
  const svg = generateQrSvg(payload, 210);
  const dispCode = getDisplayEquipCode(eq.id);
  const isDup = findDuplicateEquipCodes(db.equipments).dupByEquipId.has(eq.id);
  document.getElementById('qrLabelTitle').textContent = `장비 QR 라벨 · ${dispCode}${isDup ? ' (번호 겹침)' : ''}`;
  document.getElementById('qrLabelBody').innerHTML = `
    <div>${svg}</div>
    <div style="font-size:15px;font-weight:700;">${escapeHtml(eq.name)}${isDup ? ' <span class="badge badge-danger dup-code-warn-badge">번호 겹침</span>' : ''}</div>
    <div style="font-size:12.5px;color:var(--text-sub);">${escapeHtml(eq.location || `${eq.building} ${eq.floor}`)} · ${escapeHtml(eq.cycle)}</div>
    <div style="font-size:11px;color:var(--text-muted);word-break:break-all;">${escapeHtml(payload)}</div>
  `;
  document.getElementById('qrLabelModal').classList.add('open');
}

function closeQrLabelModal() {
  document.getElementById('qrLabelModal').classList.remove('open');
}

function openEquipmentByScannedValue(rawVal) {
  const id = parseEquipmentIdFromQr(rawVal);
  if (!id) return;
  const found = findEquipmentByCodeOrTag(db.equipments, id, { allowPartial: true });
  if (found) {
    closeQrScannerModal();
    selectedId = found.id;
    switchView('detail');
    showToast(`장비 이동: ${found.id}`);
  } else {
    showToast(`"${id}"와 일치하는 장비가 없습니다.`);
  }
}

function openQrScannerModal() {
  document.getElementById('qrManualInput').value = '';
  document.getElementById('qrScannerModal').classList.add('open');
  if (!qrScanner) {
    qrScanner = new QrCameraScanner(
      document.getElementById('qrVideo'),
      val => openEquipmentByScannedValue(val),
      (msg, tone) => {
        const el = document.getElementById('qrScannerStatus');
        el.textContent = msg;
        el.className = 'drive-status-box' + (tone ? ' ' + tone : '');
      }
    );
  }
  qrScanner.start();
}

function closeQrScannerModal() {
  if (qrScanner) qrScanner.stop();
  document.getElementById('qrScannerModal').classList.remove('open');
}

// --- Settings / Backup Modal ---
function showImportError(msg) {
  const el = document.getElementById('importError');
  if (!msg) { el.classList.remove('show'); el.textContent = ''; return; }
  el.textContent = msg;
  el.classList.add('show');
}

function clearPendingImports() {
  pendingJsonPayload = null;
  pendingCsvRows = null;
  document.getElementById('jsonConfirmBox').classList.remove('show');
  document.getElementById('csvConfirmBox').classList.remove('show');
  document.getElementById('importJsonFile').value = '';
  document.getElementById('importCsvFile').value = '';
  showImportError('');
}

async function updateBackupStats() {
  let logCount = 0;
  let partCount = 0;
  let totalEquips = 0;
  const sites = (rootDB && Array.isArray(rootDB.sites)) ? rootDB.sites : [db];
  sites.forEach(s => {
    (s.equipments || []).forEach(e => {
      totalEquips++;
      logCount += Array.isArray(e.logs) ? e.logs.length : 0;
      partCount += Array.isArray(e.parts) ? e.parts.length : 0;
    });
  });
  document.getElementById('statEquipCount').textContent = totalEquips;
  document.getElementById('statLogCount').textContent = logCount;
  document.getElementById('statPartCount').textContent = partCount;
  const meta = await loadBackupMeta();
  const localMod = `기기 최종 저장: ${formatStamp(rootDB.updatedAt)} · 현장 ${sites.length}곳`;
  document.getElementById('backupMetaText').textContent = meta.lastAt
    ? `${localMod} · 최근 동기화/백업: ${meta.lastAction} (${formatStamp(meta.lastAt)})`
    : `${localMod} · 백업/동기화 기록 없음`;
}

async function refreshAiBadge() {
  const cfg = await loadGeminiConfig();
  const badge = document.getElementById('aiKeyBadge');
  const statusBox = document.getElementById('geminiStatusBox');
  if (cfg.apiKey) {
    badge.className = 'badge badge-ok';
    badge.textContent = `AI 준비됨 (${cfg.model})`;
    statusBox.className = 'drive-status-box ok';
    statusBox.textContent = `Gemini API 키 저장됨 · 모델: ${cfg.model} (로컬 기기 전용 보관)`;
  } else {
    badge.className = 'badge badge-gray';
    badge.textContent = 'API 키 미설정';
    statusBox.className = 'drive-status-box';
    statusBox.textContent = 'API 키가 설정되지 않았습니다. Google AI Studio에서 키를 발급받아 입력하세요.';
  }
  document.getElementById('btnRunAiOcr').disabled = !pendingPhotoDataUrl;
}

function setLocalFileStatus(msg, tone) {
  const el = document.getElementById('localFileStatus');
  el.textContent = msg;
  el.className = 'drive-status-box' + (tone ? ' ' + tone : '');
}
function setDriveApiStatus(msg, tone) {
  const el = document.getElementById('gdriveApiStatus');
  el.textContent = msg;
  el.className = 'drive-status-box' + (tone ? ' ' + tone : '');
}

function switchSettingsTab(tabName) {
  document.querySelectorAll('[data-settings-tab]').forEach(b => b.classList.toggle('active', b.dataset.settingsTab === tabName));
  document.querySelectorAll('.backup-pane').forEach(p => p.classList.toggle('active', p.id === `settingsPane-${tabName}`));
  showImportError('');
}

async function openSettingsModal(initialTab = 'drive') {
  clearPendingImports();
  switchSettingsTab(initialTab);
  const dCfg = await loadDriveConfig();
  document.getElementById('gdriveClientId').value = dCfg.clientId;
  document.getElementById('gdriveFileName').value = dCfg.fileName;
  document.getElementById('chkDriveAutoSync').checked = dCfg.autoSync;

  const gCfg = await loadGeminiConfig();
  document.getElementById('geminiApiKey').value = gCfg.apiKey;
  document.getElementById('geminiModel').value = gCfg.model;
  reportZoomCtrl = createReportZoomController({
    wrapEl: document.getElementById('reportA4Wrap'),
    stageEl: document.getElementById('reportScaleStage'),
    pagesEl: document.getElementById('reportSheet'),
    barEl: document.getElementById('reportViewBar')
  });
  initGlobalTableDragScroll();

  await refreshAiBadge();
  await updateBackupStats();

  if (window.location.protocol === 'file:') {
    setLocalFileStatus('안내: 현재 file:// 로 열려 브라우저 보안상 파일 연결과 PWA 기능이 제한됩니다. start-app.bat을 실행해 http://localhost:8765 로 열어주세요.', 'warn');
  }
  document.getElementById('settingsModal').classList.add('open');
}

function closeSettingsModal() {
  document.getElementById('settingsModal').classList.remove('open');
  clearPendingImports();
}

// --- Offline / Online Banner ---
function updateNetworkBanner() {
  document.getElementById('offlineBanner').style.display = navigator.onLine ? 'none' : 'flex';
  if (driveSync) driveSync.emitStatus();
}

// --- Service Worker & PWA Install ---
function initPwaLifecycle() {
  if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', ev => {
    ev.preventDefault();
    deferredInstallPrompt = ev;
    document.getElementById('btnInstallPwa').style.display = 'inline-flex';
    document.getElementById('btnInstallPwaMobile').style.display = 'inline-flex';
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    document.getElementById('btnInstallPwa').style.display = 'none';
    document.getElementById('btnInstallPwaMobile').style.display = 'none';
    showToast('반희설비 앱이 기기에 설치되었습니다.');
  });

  const triggerInstall = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const res = await deferredInstallPrompt.userChoice;
    if (res && res.outcome === 'accepted') showToast('앱 설치를 시작합니다.');
    deferredInstallPrompt = null;
    document.getElementById('btnInstallPwa').style.display = 'none';
    document.getElementById('btnInstallPwaMobile').style.display = 'none';
  };
  document.getElementById('btnInstallPwa').addEventListener('click', triggerInstall);
  document.getElementById('btnInstallPwaMobile').addEventListener('click', triggerInstall);
}

// --- Bind Static Events ---
function bindEvents() {
  // Nav
  document.querySelectorAll('[data-nav]').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.nav));
  });

  // KPI filter
  document.querySelectorAll('[data-kpi-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.kpiFilter;
      kpiFilter = (kpiFilter === target && target !== 'all') ? 'all' : target;
      renderDashboard();
    });
  });

  // Site Switcher & Multi-Site Modal
  ['siteSwitchSide', 'siteSwitchMobile'].forEach(id => {
    const sel = document.getElementById(id);
    if (sel) sel.addEventListener('change', () => switchActiveSite(sel.value));
  });
  ['btnManageSites', 'btnManageSitesMobile'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', openSiteModal);
  });
  const closeSiteModal = () => {
    pendingDeleteSiteId = null;
    document.getElementById('siteModal').classList.remove('open');
  };
  document.getElementById('btnCloseSiteModal').addEventListener('click', closeSiteModal);
  document.getElementById('siteModal').addEventListener('click', ev => { if (ev.target.id === 'siteModal') closeSiteModal(); });
  document.getElementById('addSiteForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const name = document.getElementById('newSiteName').value.trim();
    if (!name) return;
    const newSite = createNewSite({
      name,
      ownerManager: document.getElementById('newSiteOwner').value.trim(),
      roadAddress: document.getElementById('newSiteAddr').value.trim(),
      managerName: document.getElementById('newSiteMgr').value.trim() || (db && db.managerName) || '홍길동 (기계설비유지관리자)',
      firstBuildingName: document.getElementById('newSiteFirstBld').value.trim() || '본관'
    });
    rootDB.sites.push(newSite);
    ev.target.reset();
    document.getElementById('newSiteFirstBld').value = '본관';
    await switchActiveSite(newSite.id);
    closeSiteModal();
    showToast(`새 관리현장 "${newSite.name}"을 추가하고 전환했습니다.`);
  });

  // Dashboard Filters (including Building & Grouping)
  ['searchInput', 'filterFloor', 'filterCat'].forEach(id => {
    document.getElementById(id).addEventListener('input', renderDashboard);
    document.getElementById(id).addEventListener('change', renderDashboard);
  });
  const bldFilterEl = document.getElementById('filterBuilding');
  if (bldFilterEl) {
    bldFilterEl.addEventListener('change', () => {
      buildingFilter = bldFilterEl.value;
      renderDashboard();
    });
  }
  const grpChk = document.getElementById('chkGroupByBuilding');
  if (grpChk) {
    grpChk.addEventListener('change', () => {
      groupByBuilding = grpChk.checked;
      renderDashboard();
    });
  }

  // Bulk Mode & Code Regeneration Toolbar Buttons
  document.getElementById('btnToggleBulkMode')?.addEventListener('click', () => {
    bulkMode = !bulkMode;
    if (!bulkMode) bulkSelectedIds.clear();
    renderDashboard();
  });
  document.getElementById('btnOpenRegenCodeModal')?.addEventListener('click', () => {
    openBulkRegenModal(bulkSelectedIds.size > 0 ? 'selected' : 'all');
  });

  // Bulk Code Regeneration Modal Events
  document.getElementById('btnCloseBulkRegen')?.addEventListener('click', closeBulkRegenModal);
  document.getElementById('btnCancelBulkRegen')?.addEventListener('click', closeBulkRegenModal);
  document.getElementById('bulkRegenModal')?.addEventListener('click', ev => {
    if (ev.target.id === 'bulkRegenModal') closeBulkRegenModal();
  });
  ['regenScope', 'regenSortBy'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', renderBulkRegenPreview);
  });
  document.querySelectorAll('input[name="regenMode"]').forEach(r => {
    r.addEventListener('change', renderBulkRegenPreview);
  });
  document.getElementById('btnApplyBulkRegen')?.addEventListener('click', async () => {
    const scope = document.getElementById('regenScope').value;
    const sortBy = document.getElementById('regenSortBy').value;
    const mode = document.querySelector('input[name="regenMode"]:checked')?.value || 'mismatch';
    const recordLog = Boolean(document.getElementById('chkRegenRecordLog')?.checked);

    let targetIds = null;
    if (scope === 'selected') targetIds = Array.from(bulkSelectedIds);
    else if (scope === 'filtered') targetIds = getFilteredDashboardEquipments().map(e => e.id);

    const res = applyBulkCodeRegeneration(db, { targetIds, mode, sortBy, recordLog });
    if (!res.changedCount) {
      showToast('변경할 장비 번호가 없습니다.');
      return;
    }
    syncScopedIdsAfterRename(res.idMap);
    await persistDB();
    closeBulkRegenModal();
    renderDashboard();
    updateCodePreview();
    if (activeView === 'building' && buildingCtrl) buildingCtrl.render();
    showToast(`장비 번호 ${res.changedCount}대 일괄 재생성 완료${res.updatedPinCount ? ` · 도면 핀 ${res.updatedPinCount}건 자동 연동` : ''}`);
  });

  // Bulk Edit Modal Events
  document.getElementById('btnCloseBulkEdit')?.addEventListener('click', closeBulkEditModal);
  document.getElementById('btnCancelBulkEdit')?.addEventListener('click', closeBulkEditModal);
  document.getElementById('bulkEditModal')?.addEventListener('click', ev => {
    if (ev.target.id === 'bulkEditModal') closeBulkEditModal();
  });
  document.getElementById('bulkEditForm')?.addEventListener('submit', async ev => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const patch = {
      building: fd.get('building'),
      floor: fd.get('floor'),
      cat: fd.get('cat'),
      location: fd.get('location'),
      maker: fd.get('maker'),
      model: fd.get('model'),
      cycle: fd.get('cycle'),
      nextCheckDate: fd.get('nextCheckDate'),
      perfTarget: fd.get('perfTarget'),
      qty: fd.get('qty') ? Number(fd.get('qty')) : undefined,
      ref: fd.get('ref'),
      refMode: fd.get('refMode') || 'append'
    };
    const autoRegenerateCodes = Boolean(document.getElementById('beAutoRegen')?.checked);
    const res = bulkUpdateEquipments(db, bulkSelectedIds, patch, { autoRegenerateCodes });
    if (!res.updatedCount) {
      showToast('변경할 항목을 하나 이상 입력하거나 선택해 주세요.');
      return;
    }
    syncScopedIdsAfterRename(res.idMap);
    await persistDB();
    populateBuildingSuggestions();
    closeBulkEditModal();
    renderDashboard();
    updateCodePreview();
    const extras = [];
    if (res.regeneratedCount) extras.push(`번호 ${res.regeneratedCount}대 자동 재생성`);
    if (res.updatedPinCount) extras.push(`도면 핀 ${res.updatedPinCount}건 연동`);
    showToast(`선택 장비 ${res.updatedCount}대 일괄 수정 완료${extras.length ? ' · ' + extras.join(', ') : ''}`);
  });

  // Bulk Merge Modal Events
  document.getElementById('btnCloseBulkMerge')?.addEventListener('click', closeBulkMergeModal);
  document.getElementById('bulkMergeModal')?.addEventListener('click', ev => {
    if (ev.target.id === 'bulkMergeModal') closeBulkMergeModal();
  });

  // Code preview & Register Statutory Form 1 Table Editor
  regSpecEditor = mountDesignSpecEditor({
    container: document.getElementById('regDesignSpecMount'),
    catCode: document.getElementById('regCat').value || 'PMP',
    spec: {},
    headerMeta: { code: '', location: document.getElementById('regLocation').value }
  });
  ['regBuilding', 'regFloor', 'regCat', 'regLocation'].forEach(id => {
    const el = document.getElementById(id);
    const syncFloorLoc = () => {
      if (id === 'regFloor') {
        const locEl = document.getElementById('regLocation');
        const fl = el.value.trim();
        if (locEl && fl && (!locEl.value.trim() || /^[A-Z0-9]+층?\s*기계실$/i.test(locEl.value.trim()))) {
          locEl.value = `${fl} 기계실`;
        }
      }
    };
    el.addEventListener('input', () => {
      syncFloorLoc();
      updateCodePreview();
    });
    el.addEventListener('change', () => {
      syncFloorLoc();
      updateCodePreview({ resetSeq: id === 'regCat' });
      if (id === 'regCat' && regSpecEditor) {
        regSpecEditor.setCat(document.getElementById('regCat').value);
      }
    });
  });
  const regSeqEl = document.getElementById('regSeq');
  const regSeqCustomEl = document.getElementById('regSeqCustom');
  if (regSeqEl) {
    regSeqEl.addEventListener('change', () => {
      if (regSeqCustomEl) {
        regSeqCustomEl.style.display = regSeqEl.value === '__custom__' ? 'block' : 'none';
        if (regSeqEl.value === '__custom__') regSeqCustomEl.focus();
      }
      updateCodePreview();
    });
  }
  if (regSeqCustomEl) {
    regSeqCustomEl.addEventListener('input', () => updateCodePreview());
  }

  // Detail Quick-Switch Navigation
  const detailQuickSel = document.getElementById('detailQuickSwitch');
  if (detailQuickSel) {
    detailQuickSel.addEventListener('change', () => {
      if (!detailQuickSel.value) return;
      selectedId = detailQuickSel.value;
      editingPartId = null;
      editingLogId = null;
      renderDetail();
    });
  }
  const jumpDetailByOffset = delta => {
    const { ordered } = getOrderedEquipmentsForNav();
    if (ordered.length <= 1) return;
    const idx = ordered.findIndex(e => e.id === selectedId);
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < ordered.length) {
      selectedId = ordered[nextIdx].id;
      editingPartId = null;
      editingLogId = null;
      renderDetail();
    }
  };
  const btnDetailPrev = document.getElementById('btnDetailPrev');
  const btnDetailNext = document.getElementById('btnDetailNext');
  if (btnDetailPrev) btnDetailPrev.addEventListener('click', () => jumpDetailByOffset(-1));
  if (btnDetailNext) btnDetailNext.addEventListener('click', () => jumpDetailByOffset(1));

  // Shared Photo Lightbox
  const btnCloseLightbox = document.getElementById('btnCloseAppLightbox');
  const lightboxModal = document.getElementById('appLightboxModal');
  if (btnCloseLightbox) btnCloseLightbox.addEventListener('click', closeAppLightbox);
  if (lightboxModal) {
    lightboxModal.addEventListener('click', ev => {
      if (ev.target.id === 'appLightboxModal') closeAppLightbox();
    });
  }
  const scanPrevImg = document.getElementById('scanPreview');
  if (scanPrevImg) {
    scanPrevImg.style.cursor = 'zoom-in';
    scanPrevImg.addEventListener('click', () => {
      if (pendingPhotoDataUrl) openAppLightbox(pendingPhotoDataUrl, '선택한 명판 미리보기');
    });
  }

  function setScanStatus(msg, tone = '') {
    const el = document.getElementById('scanStatus');
    if (!msg) {
      el.textContent = '';
      el.className = 'scan-status';
      return;
    }
    el.textContent = msg;
    el.className = 'scan-status show' + (tone ? ' ' + tone : '');
  }

  async function runAiOcr({ autoTriggered = false } = {}) {
    if (!pendingPhotoDataUrl) {
      if (!autoTriggered) showToast('먼저 명판 사진을 촬영하거나 선택해 주세요.');
      return;
    }
    const cfg = await loadGeminiConfig();
    if (!cfg.apiKey) {
      setScanStatus('사진 첨부 완료 · 이 기기에 Gemini API 키가 아직 설정되지 않았습니다. 아래 [Gemini API 키 설정]에서 키를 입력해 주세요.', 'warn');
      if (!autoTriggered) {
        showToast('Gemini API 키를 먼저 설정해 주세요.');
        openSettingsModal('ai');
      }
      return;
    }
    if (!navigator.onLine) {
      setScanStatus('오프라인 상태입니다. 사진은 첨부되었으며 제원은 아래에 직접 입력해 주세요.', 'warn');
      return;
    }
    const btn = document.getElementById('btnRunAiOcr');
    btn.disabled = true;
    setScanStatus(`Gemini AI (${cfg.model})가 명판을 판독하는 중입니다... 잠시만 기다려 주세요.`);
    try {
      const selectedCatHint = document.getElementById('regCat') ? document.getElementById('regCat').value : '';
      const res = await analyzeNameplateWithGemini({
        apiKey: cfg.apiKey,
        model: cfg.model,
        dataUrl: pendingPhotoDataUrl,
        catHint: selectedCatHint
      });
      if (res.cat && CAT_LABEL[res.cat]) {
        document.getElementById('regCat').value = res.cat;
      }
      if (res.name) document.getElementById('regName').value = res.name;
      if (res.mfgDate) document.getElementById('regMfgDate').value = res.mfgDate;
      if (res.notes) document.getElementById('regRef').value = res.notes;
      if (regSpecEditor) {
        regSpecEditor.applyValues({
          cat: (res.cat && CAT_LABEL[res.cat]) ? res.cat : document.getElementById('regCat').value,
          maker: res.maker,
          model: res.model,
          capacity: res.capacity,
          power: res.power,
          formType: res.formType,
          airCtrl: res.airCtrl,
          ctrlType: res.ctrlType,
          startType: res.startType,
          refrigerant: res.refrigerant,
          humidType: res.humidType,
          usage: res.usage,
          maxPress: res.maxPress,
          mfgDate: res.mfgDate,
          ref: res.notes,
          name: res.name,
          specValues: res.specValues || []
        });
      }
      if (res.suggestedPartName) {
        document.getElementById('regPartName').value = res.suggestedPartName;
        const cMonths = Number(res.suggestedPartCycleMonths) || 6;
        document.getElementById('regPartCycle').value = cMonths;
        document.getElementById('regPartNext').value = addMonthsISO(dateISO(0), cMonths);
      }
      updateCodePreview();
      const specCnt = Array.isArray(res.specValues) ? res.specValues.length : 0;
      setScanStatus(`AI 인식 완료: ${res.name || '설비'} (${res.maker || '-'} · ${res.model || '-'}${specCnt ? ` · 설계값 ${specCnt}건` : ''}) — 아래 현황표 양식을 확인 후 등록하세요.`, 'ok');
      showToast('Gemini AI 명판 인식이 완료되었습니다.');
      const regForm = document.getElementById('registerForm');
      if (regForm && regForm.scrollIntoView) {
        setTimeout(() => regForm.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);
      }
    } catch (err) {
      setScanStatus(`AI 인식 실패: ${err.message || err}`, 'error');
      showToast('AI 인식 오류 — 상단 오류 메시지를 확인해 주세요.');
    } finally {
      btn.disabled = !pendingPhotoDataUrl;
    }
  }

  // Nameplate photo (Camera & Gallery) & Gemini AI OCR
  const showScanPreview = (dataUrl, fileName = '') => {
    const wrap = document.getElementById('scanPreviewWrap');
    const img = document.getElementById('scanPreview');
    const fb = document.getElementById('scanPreviewFallback');
    wrap.classList.add('show');
    fb.style.display = 'none';
    img.style.display = 'block';
    img.onload = () => {
      img.style.display = 'block';
      fb.style.display = 'none';
    };
    img.onerror = () => {
      img.style.display = 'none';
      const kb = Math.round((dataUrl.length * 3) / 4 / 1024);
      fb.textContent = `명판 이미지 첨부 완료 (${fileName || 'HEIC/HEIF'}, 약 ${kb}KB) · 현재 브라우저는 이 포맷의 미리보기를 지원하지 않지만 AI 인식과 DB 저장은 정상 진행됩니다.`;
      fb.style.display = 'block';
    };
    img.src = dataUrl;
  };

  const handleNameplateFileChange = async ev => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    setScanStatus('명판 이미지를 준비하는 중입니다...');
    try {
      pendingPhotoDataUrl = await compressImageFile(file);
      showScanPreview(pendingPhotoDataUrl, file.name);
      document.getElementById('btnClearPhoto').style.display = 'inline-flex';
      document.getElementById('btnRunAiOcr').disabled = false;
      ev.target.value = '';
      await runAiOcr({ autoTriggered: true });
    } catch (err) {
      const detail = err && err.message ? ` (${err.message})` : '';
      setScanStatus(`이미지를 불러오지 못했습니다${detail}. 다른 사진으로 시도해 주세요.`, 'error');
    }
  };
  document.getElementById('nameplateCamera').addEventListener('change', handleNameplateFileChange);
  document.getElementById('nameplateGallery').addEventListener('change', handleNameplateFileChange);

  document.getElementById('btnClearPhoto').addEventListener('click', () => {
    pendingPhotoDataUrl = '';
    document.getElementById('nameplateCamera').value = '';
    document.getElementById('nameplateGallery').value = '';
    document.getElementById('scanPreviewWrap').classList.remove('show');
    document.getElementById('btnClearPhoto').style.display = 'none';
    document.getElementById('btnRunAiOcr').disabled = true;
    setScanStatus('');
  });

  document.getElementById('btnOpenAiSetup').addEventListener('click', () => openSettingsModal('ai'));
  document.getElementById('btnRunAiOcr').addEventListener('click', () => runAiOcr({ autoTriggered: false }));

  // Simulation presets
  document.querySelectorAll('[data-sim]').forEach(btn => {
    btn.addEventListener('click', () => {
      const preset = SIM_PRESETS[btn.dataset.sim];
      if (!preset) return;
      setScanStatus('명판 텍스트 분석 시뮬레이션 중...');
      setTimeout(() => {
        const defaultBld = (db.buildings && db.buildings[0]) ? db.buildings[0].name : preset.building;
        document.getElementById('regBuilding').value = defaultBld;
        document.getElementById('regFloor').value = preset.floor;
        document.getElementById('regCat').value = preset.cat;
        document.getElementById('regLocation').value = preset.location;
        document.getElementById('regName').value = preset.name;
        document.getElementById('regMfgDate').value = preset.mfgDate;
        document.getElementById('regCycle').value = preset.cycle;
        document.getElementById('regPerfTarget').value = preset.perfTarget;
        document.getElementById('regRef').value = preset.ref;
        document.getElementById('regPartName').value = preset.partName;
        document.getElementById('regPartCycle').value = preset.partCycle;
        document.getElementById('regPartNext').value = addMonthsISO(dateISO(0), preset.partCycle);
        if (regSpecEditor) {
          const simSpecs = preset.cat === 'PMP'
            ? [{ label: '토출량', value: '1,200 LPM' }, { label: '양정', value: '65' }, { label: '회전수', value: '1750' }, { label: '모터 전압', value: '380' }]
            : (preset.cat === 'AHU'
              ? [{ label: '풍량', value: '28,000' }, { label: '정압', value: '450' }]
              : [{ label: '냉수 입·출구온도', value: '12 / 7' }, { label: '냉각수 입·출구온도', value: '32 / 37' }]);
          regSpecEditor.applyValues({
            cat: preset.cat,
            maker: preset.maker,
            model: preset.model,
            capacity: preset.capacity,
            power: preset.power,
            mfgDate: preset.mfgDate,
            ref: preset.ref,
            name: preset.name,
            specValues: simSpecs
          });
        }
        updateCodePreview();
        setScanStatus(`예시 자동 입력 완료: ${preset.name} (${preset.maker} · ${preset.model}) — 현황표 표에 설계값이 채워졌습니다.`, 'ok');
        showToast('예시 명판 제원이 현황표 양식에 입력되었습니다.');
      }, 320);
    });
  });

  // Register Submit
  document.getElementById('regNextDate').value = dateISO(30);
  document.getElementById('regPartNext').value = addMonthsISO(dateISO(0), 6);
  document.getElementById('registerForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const building = document.getElementById('regBuilding').value.trim() || (db.buildings[0] ? db.buildings[0].name : '본관');
    const floor = document.getElementById('regFloor').value.trim() || 'B1';
    const cat = document.getElementById('regCat').value;
    const codeInfo = getRegisterSelectedCodeInfo();
    const newId = codeInfo.id;
    const partName = document.getElementById('regPartName').value.trim();

    const basic = regSpecEditor ? regSpecEditor.extractBasicFields() : { maker: '', model: '', capacity: '', power: '' };
    const regSpec = regSpecEditor ? regSpecEditor.getSpec() : ensureInventorySpec({});

    const newEq = {
      id: newId,
      building,
      floor,
      cat,
      name: document.getElementById('regName').value.trim(),
      location: document.getElementById('regLocation').value.trim() || `${floor} 기계실`,
      maker: basic.maker,
      model: basic.model,
      capacity: basic.capacity,
      power: basic.power,
      mfgDate: document.getElementById('regMfgDate').value.trim(),
      qty: Number(document.getElementById('regQty').value) || 1,
      cycle: document.getElementById('regCycle').value,
      nextCheckDate: document.getElementById('regNextDate').value,
      perfTarget: document.getElementById('regPerfTarget').value,
      ref: document.getElementById('regRef').value.trim(),
      photoDataUrl: pendingPhotoDataUrl || '',
      photos: [],
      inventorySpec: regSpec,
      checklists: {},
      parts: partName ? [{
        id: 'p_' + Date.now(),
        name: partName,
        cycleMonths: Number(document.getElementById('regPartCycle').value) || 6,
        nextDate: document.getElementById('regPartNext').value || addMonthsISO(dateISO(0), 6)
      }] : [],
      logs: [{
        id: 'l_' + Date.now(),
        date: dateISO(0),
        type: '메모',
        result: '해당없음',
        value: '',
        note: '신규 설비 등록 완료'
      }]
    };

    ensureBuildingInSite(db, building);
    db.equipments.unshift(newEq);
    selectedId = newId;
    await persistDB();
    populateBuildingSuggestions();
    ev.target.reset();
    if (regSpecEditor) regSpecEditor.reset(document.getElementById('regCat').value || 'PMP');
    pendingPhotoDataUrl = '';
    document.getElementById('nameplateCamera').value = '';
    document.getElementById('nameplateGallery').value = '';
    document.getElementById('scanPreviewWrap').classList.remove('show');
    document.getElementById('btnClearPhoto').style.display = 'none';
    document.getElementById('btnRunAiOcr').disabled = true;
    setScanStatus('');
    document.getElementById('regNextDate').value = dateISO(30);
    document.getElementById('regPartNext').value = addMonthsISO(dateISO(0), 6);
    if (document.getElementById('regSeq')) document.getElementById('regSeq').value = '';
    if (document.getElementById('regSeqCustom')) {
      document.getElementById('regSeqCustom').value = '';
      document.getElementById('regSeqCustom').style.display = 'none';
    }
    updateCodePreview({ resetSeq: true });
    switchView('detail');
    showToast(codeInfo.isDuplicate
      ? `${codeInfo.displayId} 등록 완료 (⚠ 번호 겹침: 기존 ${codeInfo.coreTag} 장비를 정리해 주세요)`
      : `${codeInfo.displayId} 장비가 등록되었습니다.`);
  });

  // Report Controls
  document.getElementById('repBaseDate').value = dateISO(0);
  document.querySelectorAll('[data-report]').forEach(btn => {
    btn.addEventListener('click', () => {
      currentReport = btn.dataset.report;
      document.querySelectorAll('[data-report]').forEach(b => b.classList.toggle('active', b === btn));
      renderReport();
    });
  });
  document.querySelectorAll('[data-half]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.half === currentHalf);
    btn.addEventListener('click', () => {
      currentHalf = btn.dataset.half;
      document.querySelectorAll('[data-half]').forEach(b => b.classList.toggle('active', b === btn));
      renderReport();
    });
  });
  document.getElementById('repYear').addEventListener('change', ev => {
    currentReportYear = Number(ev.target.value) || new Date().getFullYear();
    renderReport();
  });
  document.getElementById('repInventoryScope').addEventListener('change', ev => {
    currentInventoryScope = ev.target.value || 'all';
    renderReport();
  });
  document.getElementById('repChecklistScope').addEventListener('change', ev => {
    currentChecklistScope = ev.target.value || 'all';
    renderReport();
  });
  document.getElementById('repBuildingFilter').addEventListener('change', ev => {
    reportBuildingFilter = ev.target.value || '';
    renderReport();
  });
  document.getElementById('repFacilityName').addEventListener('input', async ev => {
    db.name = ev.target.value;
    db.facilityMeta.facilityName = ev.target.value;
    await persistDB();
    renderSiteSwitchers();
    renderReport();
  });
  document.getElementById('repAddress').addEventListener('input', async ev => {
    db.roadAddress = ev.target.value;
    db.facilityMeta.address = ev.target.value;
    await persistDB();
    renderReport();
  });
  document.getElementById('repInspector').addEventListener('input', async ev => {
    db.managerName = ev.target.value;
    db.facilityMeta.inspector = ev.target.value;
    await persistDB();
    renderReport();
  });
  document.getElementById('repBaseDate').addEventListener('input', renderReport);
  document.getElementById('btnPrint').addEventListener('click', () => window.print());

  // QR Modals
  document.getElementById('btnCloseQrLabel').addEventListener('click', closeQrLabelModal);
  document.getElementById('qrLabelModal').addEventListener('click', ev => {
    if (ev.target.id === 'qrLabelModal') closeQrLabelModal();
  });
  document.getElementById('btnDownloadQrSvg').addEventListener('click', () => {
    if (!currentQrEquipment) return;
    const svg = generateQrSvg(buildEquipmentQrPayload(currentQrEquipment.id), 320);
    triggerDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `QR_${currentQrEquipment.id}.svg`);
    showToast('QR SVG 이미지를 다운로드했습니다.');
  });
  document.getElementById('btnPrintQrSheet').addEventListener('click', () => {
    closeQrLabelModal();
    currentReport = 'qrlabels';
    document.querySelectorAll('[data-report]').forEach(b => b.classList.toggle('active', b.dataset.report === 'qrlabels'));
    switchView('report');
  });

  document.getElementById('btnOpenQrScanner').addEventListener('click', openQrScannerModal);
  document.getElementById('btnCloseQrScanner').addEventListener('click', closeQrScannerModal);
  document.getElementById('qrScannerModal').addEventListener('click', ev => {
    if (ev.target.id === 'qrScannerModal') closeQrScannerModal();
  });
  document.getElementById('btnQrManualGo').addEventListener('click', () => {
    openEquipmentByScannedValue(document.getElementById('qrManualInput').value);
  });
  document.getElementById('qrManualInput').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); openEquipmentByScannedValue(ev.target.value); }
  });

  // Confirm Modal
  document.getElementById('btnConfirmCancel').addEventListener('click', () => closeConfirm(true));
  document.getElementById('btnConfirmClose').addEventListener('click', () => closeConfirm(true));
  document.getElementById('confirmModal').addEventListener('click', ev => {
    if (ev.target.id === 'confirmModal') closeConfirm(true);
  });
  document.getElementById('btnConfirmOk').addEventListener('click', () => {
    const fn = confirmOnOk;
    closeConfirm(false);
    if (typeof fn === 'function') fn();
  });

  // Settings Modal Open/Close/Tabs
  document.getElementById('btnOpenSettings').addEventListener('click', () => openSettingsModal('drive'));
  document.getElementById('btnOpenSettingsMobile').addEventListener('click', () => openSettingsModal('drive'));
  document.getElementById('btnSyncPill').addEventListener('click', () => openSettingsModal('drive'));
  document.getElementById('btnCloseSettings').addEventListener('click', closeSettingsModal);
  document.getElementById('settingsModal').addEventListener('click', ev => {
    if (ev.target.id === 'settingsModal') closeSettingsModal();
  });
  document.querySelectorAll('[data-settings-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchSettingsTab(btn.dataset.settingsTab));
  });

  // Statutory Law Guide & Practical TIP Modal
  ['btnOpenLawGuide', 'btnOpenLawGuideMobile'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', () => openLawGuideModal('audit'));
  });
  const btnCloseLaw = document.getElementById('btnCloseLawGuide');
  const lawModal = document.getElementById('lawGuideModal');
  if (btnCloseLaw) btnCloseLaw.addEventListener('click', closeLawGuideModal);
  if (lawModal) {
    lawModal.addEventListener('click', ev => {
      if (ev.target.id === 'lawGuideModal') closeLawGuideModal();
    });
  }
  document.querySelectorAll('[data-law-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeLawTab = btn.dataset.lawTab;
      document.querySelectorAll('[data-law-tab]').forEach(b => b.classList.toggle('active', b === btn));
      renderLawGuideModalBody();
    });
  });

  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    if (document.getElementById('confirmModal').classList.contains('open')) closeConfirm(true);
    else if (document.getElementById('appLightboxModal') && document.getElementById('appLightboxModal').classList.contains('open')) closeAppLightbox();
    else if (document.getElementById('bulkMergeModal') && document.getElementById('bulkMergeModal').classList.contains('open')) closeBulkMergeModal();
    else if (document.getElementById('bulkEditModal') && document.getElementById('bulkEditModal').classList.contains('open')) closeBulkEditModal();
    else if (document.getElementById('bulkRegenModal') && document.getElementById('bulkRegenModal').classList.contains('open')) closeBulkRegenModal();
    else if (document.getElementById('qrScannerModal').classList.contains('open')) closeQrScannerModal();
    else if (document.getElementById('qrLabelModal').classList.contains('open')) closeQrLabelModal();
    else if (document.getElementById('lawGuideModal') && document.getElementById('lawGuideModal').classList.contains('open')) closeLawGuideModal();
    else if (document.getElementById('siteModal') && document.getElementById('siteModal').classList.contains('open')) document.getElementById('siteModal').classList.remove('open');
    else if (document.getElementById('settingsModal').classList.contains('open')) closeSettingsModal();
  });

  // Quick Reconnect Banner
  document.getElementById('btnQuickReconnectFile').addEventListener('click', async () => {
    const res = await driveSync.reconnectRememberedFile();
    if (res.ok) {
      setLocalFileStatus(res.message, 'ok');
      document.getElementById('reconnectFileBanner').style.display = 'none';
    } else {
      showToast(res.message);
      openSettingsModal('drive');
    }
  });

  // Local Drive File Controls
  document.getElementById('btnLinkNewLocalFile').addEventListener('click', async () => {
    showImportError('');
    try {
      const res = await driveSync.createAndLinkLocalFile();
      if (res && res.message) setLocalFileStatus(res.message, res.ok ? 'ok' : 'warn');
    } catch (e) {
      if (e && e.name !== 'AbortError') showImportError(explainFilePickerError(e, '파일 생성 연결'));
    }
  });

  document.getElementById('btnLinkOpenLocalFile').addEventListener('click', async () => {
    showImportError('');
    try {
      const res = await driveSync.openAndLinkLocalFile();
      if (res && res.message) setLocalFileStatus(res.message, res.ok ? 'ok' : 'warn');
    } catch (e) {
      if (e && e.name !== 'AbortError') showImportError(explainFilePickerError(e, '파일 열기'));
    }
  });

  document.getElementById('btnSaveLocalFile').addEventListener('click', async () => {
    const res = await driveSync.saveToLocalFile(false);
    if (res && res.message) setLocalFileStatus(res.message, res.ok ? 'ok' : 'warn');
  });

  document.getElementById('btnReloadLocalFile').addEventListener('click', () => {
    openConfirm({
      title: '연결된 파일에서 다시 읽기',
      desc: `${driveSync.localFileName}의 내용으로 현재 기기 데이터를 교체할까요?`,
      okText: '다시 읽기',
      okStyle: 'btn-primary',
      onOk: async () => {
        try {
          const res = await driveSync.readFromLocalFile();
          if (res && res.message) setLocalFileStatus(res.message, res.ok ? 'ok' : 'warn');
        } catch (e) {
          showImportError(e.message || '파일 읽기 실패');
        }
      }
    });
  });

  document.getElementById('chkLocalAutoSave').addEventListener('change', ev => {
    driveSync.localAutoSave = ev.target.checked;
  });

  // Google Drive API v3 Controls
  document.getElementById('btnSaveDriveConfig').addEventListener('click', async () => {
    const cfg = {
      clientId: document.getElementById('gdriveClientId').value.trim(),
      fileName: document.getElementById('gdriveFileName').value.trim() || 'facility_db.json',
      autoSync: document.getElementById('chkDriveAutoSync').checked
    };
    driveSync.driveAutoSync = cfg.autoSync;
    driveSync.driveFileId = null;
    await saveDriveConfig(cfg);
    showToast('Google Drive API 설정을 저장했습니다.');
  });

  document.getElementById('chkDriveAutoSync').addEventListener('change', async ev => {
    const cfg = await loadDriveConfig();
    cfg.autoSync = ev.target.checked;
    driveSync.driveAutoSync = cfg.autoSync;
    await saveDriveConfig(cfg);
  });

  document.getElementById('btnDriveConnect').addEventListener('click', async () => {
    showImportError('');
    try {
      const msg = await driveSync.connectGoogleDrive({
        clientId: document.getElementById('gdriveClientId').value.trim(),
        fileName: document.getElementById('gdriveFileName').value.trim() || 'facility_db.json',
        autoSync: document.getElementById('chkDriveAutoSync').checked,
        onProgress: m => setDriveApiStatus(m, '')
      });
      setDriveApiStatus(msg, 'ok');
      showToast('Google Drive에 연결되었습니다.');
    } catch (e) {
      setDriveApiStatus(e.message || 'Google Drive 연결 실패', 'warn');
    }
  });

  document.getElementById('btnDrivePush').addEventListener('click', async () => {
    const res = await driveSync.pushToGoogleDrive(false, m => setDriveApiStatus(m, ''));
    setDriveApiStatus(res.message, res.ok ? 'ok' : 'warn');
  });

  document.getElementById('btnDrivePull').addEventListener('click', async () => {
    const res = await driveSync.pullFromGoogleDrive(m => setDriveApiStatus(m, ''));
    setDriveApiStatus(res.message, res.ok ? 'ok' : 'warn');
  });

  // Gemini AI Config
  document.getElementById('btnSaveGeminiConfig').addEventListener('click', async () => {
    const apiKey = document.getElementById('geminiApiKey').value.trim();
    const model = document.getElementById('geminiModel').value;
    await saveGeminiConfig({ apiKey, model });
    reportZoomCtrl = createReportZoomController({
    wrapEl: document.getElementById('reportA4Wrap'),
    stageEl: document.getElementById('reportScaleStage'),
    pagesEl: document.getElementById('reportSheet'),
    barEl: document.getElementById('reportViewBar')
  });
  initGlobalTableDragScroll();

  await refreshAiBadge();
    showToast('Gemini AI 설정이 이 기기에 저장되었습니다.');
  });

  document.getElementById('btnClearGeminiKey').addEventListener('click', async () => {
    document.getElementById('geminiApiKey').value = '';
    const model = document.getElementById('geminiModel').value;
    await saveGeminiConfig({ apiKey: '', model });
    reportZoomCtrl = createReportZoomController({
    wrapEl: document.getElementById('reportA4Wrap'),
    stageEl: document.getElementById('reportScaleStage'),
    pagesEl: document.getElementById('reportSheet'),
    barEl: document.getElementById('reportViewBar')
  });
  initGlobalTableDragScroll();

  await refreshAiBadge();
    showToast('저장된 Gemini API 키를 삭제했습니다.');
  });

  // JSON / CSV Export & Import
  document.getElementById('btnExportJson').addEventListener('click', async () => {
    const payload = { ...rootDB, exportedAt: new Date().toISOString() };
    triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }), `facility_db_${dateISO(0)}.json`);
    await saveBackupMeta('JSON 백업 다운로드');
    await updateBackupStats();
    showToast('JSON 전체 백업 파일을 다운로드했습니다.');
  });

  document.getElementById('btnExportEquipCsv').addEventListener('click', async () => {
    const headers = ['장비번호','건물','층','설비분류코드','설비분류명','세부설비명','설치위치','제조사','모델명','규격·용량','전원사양','제조년월','수량','점검주기','다음점검예정일','성능점검대상','비고'];
    const lines = [headers.map(csvEscape).join(',')];
    db.equipments.forEach(e => {
      lines.push([
        e.id, e.building, e.floor, e.cat, CAT_LABEL[e.cat] || e.cat, e.name, e.location,
        e.maker, e.model, e.capacity, e.power, e.mfgDate, e.qty || 1,
        e.cycle, e.nextCheckDate, e.perfTarget, e.ref
      ].map(csvEscape).join(','));
    });
    triggerDownload(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), `equipments_${dateISO(0)}.csv`);
    await saveBackupMeta('장비 현황 CSV 내보내기');
    await updateBackupStats();
    showToast('장비 현황 CSV를 내보냈습니다.');
  });

  document.getElementById('btnExportLogCsv').addEventListener('click', async () => {
    const headers = ['장비번호','세부설비명','설치위치','일자','구분','점검결과','측정값/항목','상세내용'];
    const lines = [headers.map(csvEscape).join(',')];
    db.equipments.forEach(e => {
      sortLogs(e.logs).forEach(l => {
        lines.push([e.id, e.name, e.location, l.date, l.type, l.result, l.value, l.note].map(csvEscape).join(','));
      });
    });
    triggerDownload(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), `maintenance_logs_${dateISO(0)}.csv`);
    await saveBackupMeta('점검·수리 이력 CSV 내보내기');
    await updateBackupStats();
    showToast('점검·수리 이력 CSV를 내보냈습니다.');
  });

  document.getElementById('btnExportPartCsv').addEventListener('click', async () => {
    const headers = ['장비번호','세부설비명','설치위치','부속명','교체주기(개월)','다음교체예정일','D-day'];
    const lines = [headers.map(csvEscape).join(',')];
    db.equipments.forEach(e => {
      (e.parts || []).forEach(p => {
        lines.push([e.id, e.name, e.location, p.name, p.cycleMonths, p.nextDate, formatDday(diffDays(p.nextDate))].map(csvEscape).join(','));
      });
    });
    triggerDownload(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }), `parts_schedule_${dateISO(0)}.csv`);
    await saveBackupMeta('부속 교체주기 CSV 내보내기');
    await updateBackupStats();
    showToast('부속 교체주기 CSV를 내보냈습니다.');
  });

  document.getElementById('importJsonFile').addEventListener('change', ev => {
    clearPendingImports();
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const parsed = JSON.parse(String(e.target.result || ''));
        const sanitized = sanitizeLoadedDB(parsed, db && db.facilityMeta);
        if (!sanitized) { showImportError('올바른 백업 JSON 형식이 아닙니다.'); return; }
        pendingJsonPayload = sanitized;
        const totalCnt = countAllEquipments(sanitized);
        const siteCnt = sanitized.sites.length;
        const stamp = parsed.exportedAt || parsed.updatedAt;
        document.getElementById('jsonConfirmTitle').textContent = `JSON 백업 확인: ${siteCnt}개 현장 · 총 ${totalCnt}대${stamp ? ` (${formatStamp(stamp)})` : ''}`;
        document.getElementById('jsonConfirmSub').textContent = `병합 시 현재 현장/다중 현장에 신규 장비·현장을 추가하고, 덮어쓰기 시 전체 데이터를 교체합니다.`;
        document.getElementById('jsonConfirmBox').classList.add('show');
      } catch (_) {
        showImportError('JSON 파일을 읽지 못했습니다.');
      }
    };
    reader.readAsText(file, 'utf-8');
  });

  document.getElementById('btnJsonMerge').addEventListener('click', async () => {
    if (!pendingJsonPayload) return;
    let added = 0, updated = 0;
    if (pendingJsonPayload.sites.length === 1 && rootDB.sites.length >= 1) {
      const incoming = pendingJsonPayload.sites[0];
      const map = new Map(db.equipments.map(e => [e.id, e]));
      incoming.equipments.forEach(item => {
        if (map.has(item.id)) updated++; else added++;
        map.set(item.id, item);
        ensureBuildingInSite(db, item.building);
      });
      db.equipments = Array.from(map.values());
    } else {
      const siteMap = new Map(rootDB.sites.map(s => [s.id, s]));
      pendingJsonPayload.sites.forEach(incSite => {
        if (siteMap.has(incSite.id)) {
          const cur = siteMap.get(incSite.id);
          const eqMap = new Map(cur.equipments.map(e => [e.id, e]));
          incSite.equipments.forEach(item => {
            if (eqMap.has(item.id)) updated++; else added++;
            eqMap.set(item.id, item);
            ensureBuildingInSite(cur, item.building);
          });
          cur.equipments = Array.from(eqMap.values());
        } else {
          added += incSite.equipments.length;
          rootDB.sites.push(incSite);
        }
      });
    }
    await applyLoadedDB(rootDB, false);
    await saveBackupMeta('JSON 병합 복원');
    clearPendingImports();
    showToast(`JSON 병합 완료: 신규 ${added}대, 업데이트 ${updated}대`);
  });

  document.getElementById('btnJsonOverwrite').addEventListener('click', async () => {
    if (!pendingJsonPayload) return;
    const count = countAllEquipments(pendingJsonPayload);
    await applyLoadedDB(pendingJsonPayload, false);
    await saveBackupMeta('JSON 덮어쓰기 복원');
    clearPendingImports();
    showToast(`JSON 덮어쓰기 완료: ${pendingJsonPayload.sites.length}개 현장, 총 ${count}대 반영`);
  });

  document.getElementById('btnJsonCancel').addEventListener('click', clearPendingImports);

  document.getElementById('importCsvFile').addEventListener('change', ev => {
    clearPendingImports();
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      const rows = parseCsv(String(e.target.result || ''));
      if (rows.length < 2) { showImportError('CSV 파일에 헤더와 데이터 행이 필요합니다.'); return; }
      const header = rows[0].map(h => h.trim());
      const findCol = names => header.findIndex(h => names.includes(h));
      const idx = {
        id: findCol(['장비번호', 'id']),
        building: findCol(['건물', 'building']),
        floor: findCol(['층', 'floor']),
        cat: findCol(['설비분류코드', 'cat', 'category_code']),
        name: findCol(['세부설비명', '설비명', 'name']),
        location: findCol(['설치위치', '위치', 'location']),
        maker: findCol(['제조사', 'maker']),
        model: findCol(['모델명', 'model']),
        capacity: findCol(['규격·용량', '규격', '용량', 'capacity']),
        power: findCol(['전원사양', '전원', 'power']),
        mfgDate: findCol(['제조년월', 'mfgDate', 'mfg_date']),
        qty: findCol(['수량', 'qty']),
        cycle: findCol(['점검주기', 'cycle']),
        nextCheckDate: findCol(['다음점검예정일', 'nextCheckDate', 'next_check_date']),
        perfTarget: findCol(['성능점검대상', '성능점검', 'perfTarget', 'perf_target']),
        ref: findCol(['비고', '근거', 'ref'])
      };
      if (idx.id === -1 || idx.name === -1) {
        showImportError('CSV 헤더에 "장비번호"와 "세부설비명" 열이 필요합니다.');
        return;
      }
      const parsedItems = [];
      for (let r = 1; r < rows.length; r++) {
        const cols = rows[r];
        const get = i => (i >= 0 && cols[i] !== undefined) ? cols[i].trim() : '';
        const id = get(idx.id);
        const name = get(idx.name);
        if (!id || !name) continue;
        parsedItems.push({
          id,
          building: get(idx.building) || '본관',
          floor: get(idx.floor) || 'B1',
          cat: get(idx.cat) || 'PMP',
          name,
          location: get(idx.location),
          maker: get(idx.maker),
          model: get(idx.model),
          capacity: get(idx.capacity),
          power: get(idx.power),
          mfgDate: get(idx.mfgDate),
          qty: Number(get(idx.qty)) || 1,
          cycle: get(idx.cycle) || '반기 1회',
          nextCheckDate: get(idx.nextCheckDate),
          perfTarget: get(idx.perfTarget) || '확인필요',
          ref: get(idx.ref)
        });
      }
      if (!parsedItems.length) { showImportError('유효한 장비 행이 없습니다.'); return; }
      pendingCsvRows = parsedItems;
      const existingIds = new Set(db.equipments.map(x => x.id));
      const updatedCount = parsedItems.filter(x => existingIds.has(x.id)).length;
      document.getElementById('csvConfirmTitle').textContent = `CSV 확인 완료: 총 ${parsedItems.length}건`;
      document.getElementById('csvConfirmSub').textContent = `신규 추가 ${parsedItems.length - updatedCount}건 · 기존 장비 업데이트 ${updatedCount}건 (이력·부속·사진 유지).`;
      document.getElementById('csvConfirmBox').classList.add('show');
    };
    reader.readAsText(file, 'utf-8');
  });

  document.getElementById('btnCsvApply').addEventListener('click', async () => {
    if (!pendingCsvRows) return;
    let added = 0, updated = 0;
    const map = new Map(db.equipments.map(e => [e.id, e]));
    pendingCsvRows.forEach(row => {
      if (map.has(row.id)) {
        const prev = map.get(row.id);
        map.set(row.id, { ...prev, ...row, photoDataUrl: prev.photoDataUrl || '', parts: prev.parts || [], logs: prev.logs || [] });
        updated++;
      } else {
        map.set(row.id, {
          ...row,
          photoDataUrl: '',
          parts: [],
          logs: [{ id: 'l_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), date: dateISO(0), type: '메모', result: '해당없음', value: '', note: 'CSV 일괄 등록 완료' }]
        });
        added++;
      }
      ensureBuildingInSite(db, row.building);
    });
    db.equipments = Array.from(map.values());
    await applyLoadedDB(rootDB, false);
    await saveBackupMeta('장비 CSV 일괄 반영');
    clearPendingImports();
    showToast(`CSV 반영 완료: 신규 ${added}건, 업데이트 ${updated}건`);
  });

  document.getElementById('btnCsvCancel').addEventListener('click', clearPendingImports);

  // Reset / Clear All
  document.getElementById('btnResetDemo').addEventListener('click', () => {
    openConfirm({
      title: '예시 데이터로 초기화',
      desc: '현재 등록된 모든 장비와 이력이 삭제되고 기본 예시 5건으로 교체됩니다. 계속할까요?',
      okText: '초기화 실행',
      onOk: async () => {
        kpiFilter = 'all';
        await applyLoadedDB(createDefaultDB(true), false);
        closeSettingsModal();
        showToast('예시 데이터 5건으로 초기화했습니다.');
      }
    });
  });

  document.getElementById('btnClearAllData').addEventListener('click', () => {
    openConfirm({
      title: '현재 현장 장비 비우기',
      desc: `[${db.name}] 현장의 모든 장비를 비우고 빈 상태로 시작합니다.`,
      okText: '전체 비우기',
      onOk: async () => {
        kpiFilter = 'all';
        db.equipments = [];
        await applyLoadedDB(rootDB, false);
        closeSettingsModal();
        showToast(`[${db.name}] 현장의 장비를 모두 비웠습니다.`);
      }
    });
  });

  window.addEventListener('online', () => { updateNetworkBanner(); showToast('온라인에 연결되었습니다.'); });
  window.addEventListener('offline', () => { updateNetworkBanner(); showToast('오프라인 모드로 전환되었습니다. 기록은 기기에 저장됩니다.'); });
  window.addEventListener('hashchange', handleHashNavigation);
}

// --- Bootstrap ---
async function bootstrap() {
  populateCategorySelects();
  bindEvents();
  initPwaLifecycle();

  rootDB = await loadMainDB();
  db = getActiveSite(rootDB);
  selectedId = db.equipments[0] ? db.equipments[0].id : null;
  renderSiteSwitchers();
  populateBuildingSuggestions();
  if (db.buildings && db.buildings[0]) {
    document.getElementById('regBuilding').value = db.buildings[0].name;
  }
  document.getElementById('repFacilityName').value = db.facilityMeta.facilityName;
  document.getElementById('repAddress').value = db.facilityMeta.address || '';
  document.getElementById('repInspector').value = db.facilityMeta.inspector;

  driveSync = new DriveSyncManager({
    getDB: () => rootDB,
    applyLoadedDB,
    onStatusChange: status => {
      document.getElementById('syncDotSide').className = 'sync-dot ' + status.dotClass;
      document.getElementById('syncDotMobile').className = 'sync-dot ' + status.dotClass;
      document.getElementById('syncLabelSide').textContent = status.label;

      document.getElementById('btnSaveLocalFile').style.display = status.localConnected ? 'inline-flex' : 'none';
      document.getElementById('btnReloadLocalFile').style.display = status.localConnected ? 'inline-flex' : 'none';
      document.getElementById('localAutoSaveWrap').style.display = status.localConnected ? 'flex' : 'none';

      document.getElementById('btnDrivePush').disabled = !status.driveConnected;
      document.getElementById('btnDrivePull').disabled = !status.driveConnected;

      const banner = document.getElementById('reconnectFileBanner');
      if (status.hasRememberedHandle && window.location.protocol !== 'file:') {
        document.getElementById('reconnectFileText').textContent = `이전에 연결한 Google Drive 파일(${status.localFileName})을 한 번에 다시 연결할 수 있습니다.`;
        banner.style.display = 'flex';
      } else {
        banner.style.display = 'none';
      }
    },
    onBackupAction: async label => {
      await saveBackupMeta(label);
      await updateBackupStats();
    },
    showToast,
    openConfirm
  });

  await driveSync.init();

  buildingCtrl = new BuildingDrawingController({
    getDB: () => db,
    persistDB,
    generateNextCode,
    showToast,
    openConfirm,
    openSettingsModal,
    openEquipmentDetail: eqId => {
      selectedId = eqId;
      switchView('detail');
    },
    openEquipmentReport: (reportType, eqId) => {
      currentReport = reportType;
      if (reportType === 'inventory') currentInventoryScope = `equip:${eqId}`;
      else if (reportType === 'checklist') currentChecklistScope = `equip:${eqId}`;
      document.querySelectorAll('[data-report]').forEach(b => b.classList.toggle('active', b.dataset.report === reportType));
      switchView('report');
    },
    syncFacilityMetaFromBuilding,
    openSiteModal,
    openBuildingDashboard: bldName => {
      buildingFilter = bldName || '';
      const sel = document.getElementById('filterBuilding');
      if (sel) sel.value = buildingFilter;
      switchView('dashboard');
    }
  });

  reportZoomCtrl = createReportZoomController({
    wrapEl: document.getElementById('reportA4Wrap'),
    stageEl: document.getElementById('reportScaleStage'),
    pagesEl: document.getElementById('reportSheet'),
    barEl: document.getElementById('reportViewBar')
  });
  initGlobalTableDragScroll();

  await refreshAiBadge();
  await updateBackupStats();
  updateNetworkBanner();
  renderDashboard();
  updateCodePreview();
  handleHashNavigation();

  // 대량 장비 일괄 처리용 공개 메소드 (UI 및 콘솔/스크립트 공용)
  window.banheeBulk = {
    findDuplicates: () => findDuplicateOrMergeGroups(db.equipments),
    planRegenerateCodes: (options = {}) => planBulkCodeRegeneration(db, options),
    regenerateCodes: async (options = {}) => {
      const res = applyBulkCodeRegeneration(db, options);
      if (res.changedCount) {
        syncScopedIdsAfterRename(res.idMap);
        await persistDB();
        renderDashboard();
        updateCodePreview();
      }
      return res;
    },
    update: async (targetIds, patch = {}, options = {}) => {
      const res = bulkUpdateEquipments(db, targetIds, patch, options);
      if (res.updatedCount) {
        syncScopedIdsAfterRename(res.idMap);
        await persistDB();
        populateBuildingSuggestions();
        renderDashboard();
        updateCodePreview();
      }
      return res;
    },
    remove: async targetIds => {
      const res = bulkDeleteEquipments(db, targetIds);
      if (res.deletedCount) {
        res.deletedIds.forEach(id => bulkSelectedIds.delete(id));
        if (res.deletedIds.includes(selectedId)) selectedId = db.equipments[0] ? db.equipments[0].id : null;
        await persistDB();
        renderDashboard();
        updateCodePreview();
      }
      return res;
    },
    merge: async (options = {}) => {
      const res = mergeEquipments(db, options);
      res.mergedIds.forEach(oldId => {
        bulkSelectedIds.delete(oldId);
        if (selectedId === oldId) selectedId = res.primary.id;
      });
      await persistDB();
      renderDashboard();
      updateCodePreview();
      return res;
    }
  };
}

bootstrap();
