import { CAT_LABEL } from './constants.js';
import {
  dateISO, diffDays, getUrgentPart, escapeHtml,
  compressImageFile, readDocumentOrImageFile, triggerDownload
} from './utils.js';
import {
  loadGeminiConfig,
  normalizeBuildingItem,
  ensureBuildingInSite,
  computeSiteRollup,
  syncSiteDerivedMeta,
  DRAWING_ROLES
} from './storage.js';
import { analyzeBuildingLedgerWithGemini } from './gemini-ocr.js';
import {
  isCadFileName,
  parseCadFile,
  renderCadToCanvasData,
  renderCadCategoryLayers,
  inferDrawingMetadata
} from './cad-parser.js';
import {
  SVG_W,
  SVG_H,
  getEffectiveCadBounds,
  measurePctDistanceMm,
  formatDistanceLabel,
  computeCalibratedScaleMmPerSvg,
  exportDrawingToDxf,
  exportAutoCadOverlayScript,
  buildCadSyncBundle,
  importCadSyncBundle
} from './cad-export.js';
import {
  evaluateStatutoryAppointment,
  computePerformanceBaseline,
  evaluateManualCompliance,
  MANUAL_CHECKLIST_ITEMS
} from './statutory-tips.js';
import { DrawingBatchController } from './drawing-batch.js';
import { renderPdfDataUrlToImage, isRenderableImageUrl, isPdfDataUrl } from './pdf-renderer.js';

const PIPE_COLORS = {
  '급수': '#2563eb',
  '급탕': '#ea580c',
  '냉수': '#0891b2',
  '온수': '#dc2626',
  '공조': '#059669',
  '배기': '#64748b',
  '배수': '#7c3aed',
  '가스': '#ca8a04'
};

const ZONE_COLORS = {
  '기계실': '#eff6ff',
  '열원실': '#fff7ed',
  '공조실': '#ecfdf5',
  '저수조실': '#ecfeff',
  '환기실': '#f0fdf4',
  '기타': '#f8fafc'
};

function evaluateStatutoryRequirement(bInfo) {
  return evaluateStatutoryAppointment(bInfo);
}

export class BuildingDrawingController {
  constructor({
    getDB,
    persistDB,
    generateNextCode,
    showToast,
    openConfirm,
    openSettingsModal,
    openEquipmentDetail,
    openEquipmentReport,
    syncFacilityMetaFromBuilding,
    openSiteModal,
    openBuildingDashboard
  }) {
    this.getDB = getDB;
    this.persistDB = persistDB;
    this.generateNextCode = generateNextCode;
    this.showToast = showToast;
    this.openConfirm = openConfirm;
    this.openSettingsModal = openSettingsModal;
    this.openEquipmentDetail = openEquipmentDetail;
    this.openEquipmentReport = openEquipmentReport;
    this.syncFacilityMetaFromBuilding = syncFacilityMetaFromBuilding;
    this.openSiteModal = openSiteModal || (() => {});
    this.openBuildingDashboard = openBuildingDashboard || (() => {});

    this.subTab = 'info'; // 'info' | 'extract' | 'map'
    this.selectedBuildingId = null;
    this.pendingLedgerResult = null;
    this.ledgerStatus = { msg: '', tone: '' };

    this.batchController = new DrawingBatchController({
      getDB,
      persistDB,
      generateNextCode,
      showToast,
      openSettingsModal,
      findSimilarEquipment: cand => this.findSimilarEquipment(cand),
      getDefaultBuildingName: () => this.getActiveBuildingItem().name,
      syncFacilityMetaFromBuilding: () => this.syncFacilityMetaFromBuilding(),
      onRequestRender: () => this.render(),
      onBatchCommitted: firstDrw => {
        if (firstDrw) {
          this.selectedDrawingId = firstDrw.id;
          this.selectedPinId = (firstDrw.pins && firstDrw.pins[0]) ? firstDrw.pins[0].id : null;
          if (this.mapBuildingFilter && firstDrw.building && this.mapBuildingFilter !== firstDrw.building) {
            this.mapBuildingFilter = firstDrw.building;
          }
        }
        this.setSubTab('map');
      }
    });

    this.selectedDrawingId = null;
    this.mapBuildingFilter = '';
    this.selectedPinId = null;
    this.mapTool = 'select'; // 'select' | 'pan' | 'measure' | 'add_equip' | 'add_memo' | 'add_room' | 'add_pipe'
    this.pipeStartPt = null;
    this.measureStartPt = null;
    this.calibratingMeasureId = null;
    this.draggingPin = null;
    this.panningState = null;
    this.pinchState = null;
    this.viewZoom = 1;
    this.viewPanX = 0;
    this.viewPanY = 0;
    this.lightboxUrl = '';
    this.healingPdfIds = new Set();
  }

  resetViewport() {
    this.viewZoom = 1;
    this.viewPanX = 0;
    this.viewPanY = 0;
  }

  getLayerVis(drw) {
    const lv = (drw && drw.layerVis) || {};
    return {
      bg: lv.bg !== false,
      cadArch: lv.cadArch !== false,
      cadEquip: lv.cadEquip !== false,
      cadAnnot: Boolean(lv.cadAnnot),
      rooms: lv.rooms !== false,
      pipes: lv.pipes !== false,
      pins: lv.pins !== false,
      dims: lv.dims !== false,
      grid: lv.grid !== false
    };
  }

  clampViewport() {
    this.viewZoom = Math.max(0.6, Math.min(6, Math.round(this.viewZoom * 100) / 100));
    const vw = SVG_W / this.viewZoom;
    const vh = SVG_H / this.viewZoom;
    const minX = -vw * 0.4;
    const maxX = SVG_W - vw * 0.6;
    const minY = -vh * 0.4;
    const maxY = SVG_H - vh * 0.6;
    this.viewPanX = Math.max(Math.min(minX, maxX), Math.min(Math.max(minX, maxX), this.viewPanX));
    this.viewPanY = Math.max(Math.min(minY, maxY), Math.min(Math.max(minY, maxY), this.viewPanY));
  }

  getViewBoxString() {
    this.clampViewport();
    const vw = SVG_W / this.viewZoom;
    const vh = SVG_H / this.viewZoom;
    return `${this.viewPanX.toFixed(1)} ${this.viewPanY.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`;
  }

  applyViewBoxLive(svg) {
    if (!svg) return;
    svg.setAttribute('viewBox', this.getViewBoxString());
    const lbl = document.getElementById('mapZoomLabel');
    if (lbl) lbl.textContent = `${Math.round(this.viewZoom * 100)}%`;
  }

  setSubTab(tab) {
    this.subTab = tab;
    this.pipeStartPt = null;
    this.measureStartPt = null;
    this.calibratingMeasureId = null;
    this.render();
  }

  getActiveDrawing(filteredList = null) {
    const db = this.getDB();
    const list = Array.isArray(filteredList) ? filteredList : (db.drawings || []);
    if (!list.length) return null;
    let found = list.find(d => d.id === this.selectedDrawingId);
    if (!found) {
      found = list[0];
      this.selectedDrawingId = found.id;
    }
    return found;
  }

  getMapTargetBuilding(fileName = '') {
    const db = this.getDB();
    const siteBuildings = (db.buildings || []).map(b => b.name).filter(Boolean);
    if (this.mapBuildingFilter) return this.mapBuildingFilter;
    if (fileName) {
      const inferred = inferDrawingMetadata(fileName, '', siteBuildings).building;
      if (inferred) return inferred;
    }
    return this.getActiveBuildingItem().name || siteBuildings[0] || '본관';
  }

  getEquipmentPhotos(eq) {
    const list = [];
    if (eq.photoDataUrl) {
      list.push({ id: '__primary__', caption: '대표 명판 사진', takenAt: eq.mfgDate || '', dataUrl: eq.photoDataUrl, isPrimary: true });
    }
    if (Array.isArray(eq.photos)) {
      eq.photos.forEach(p => list.push({ ...p, isPrimary: false }));
    }
    return list;
  }

  getPinStatusColor(pin) {
    if (!pin.equipId) return '#475569';
    const eq = this.getDB().equipments.find(e => e.id === pin.equipId);
    if (!eq) return '#64748b';
    const lastCheck = (eq.logs || []).find(l => l.type === '점검');
    if (lastCheck && lastCheck.result === '부적합') return '#be123c';
    const up = getUrgentPart(eq);
    if (up && up.days < 0) return '#be123c';
    const dd = diffDays(eq.nextCheckDate);
    if ((dd !== null && dd <= 7) || (up && up.days <= 14)) return '#d97706';
    return pin.verified ? '#047857' : '#1d4ed8';
  }

  render() {
    const container = document.getElementById('buildingViewRoot');
    if (!container) return;

    const db = this.getDB();
    const drawCount = (db.drawings || []).length;

    container.innerHTML = `
      <div class="page-head no-print">
        <div>
          <h1 class="page-title">건물 · 도면 관리</h1>
          <p class="page-desc">동별 건축물대장 AI 판독, 도면 일괄 업로드·자동 분류, 현장 사진 기반 실무자 현황 도면을 한곳에서 관리합니다.</p>
        </div>
      </div>

      <div class="building-subtabs no-print">
        <div class="seg-tabs" role="tablist" style="width:100%;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));">
          <button type="button" class="seg-btn ${this.subTab === 'info' ? 'active' : ''}" data-bsub="info">1. 건축물 현황 · 대장 판독</button>
          <button type="button" class="seg-btn ${this.subTab === 'extract' ? 'active' : ''}" data-bsub="extract">2. 도면 일괄 업로드 · AI 분류${this.batchController.getQueueCount() ? ` (${this.batchController.getQueueCount()})` : ''}</button>
          <button type="button" class="seg-btn ${this.subTab === 'map' ? 'active' : ''}" data-bsub="map">3. 실무자 현황 도면 (${drawCount})</button>
        </div>
      </div>

      <div id="buildingSubPane"></div>
    `;

    container.querySelectorAll('[data-bsub]').forEach(btn => {
      btn.addEventListener('click', () => this.setSubTab(btn.dataset.bsub));
    });

    const pane = document.getElementById('buildingSubPane');
    if (this.subTab === 'info') this.renderBuildingInfoPane(pane);
    else if (this.subTab === 'extract') this.renderDrawingExtractPane(pane);
    else this.renderAsBuiltMapPane(pane);
  }

  // =========================================================================
  // SUBTAB 1: 관리주체(단지) 총괄 + 복수 건물(동) 관리 & 건축물대장 AI 판독
  // =========================================================================
  getActiveBuildingItem() {
    const site = this.getDB();
    if (!Array.isArray(site.buildings) || !site.buildings.length) {
      site.buildings = [normalizeBuildingItem({ name: '본관', roadAddress: site.roadAddress || '' }, '본관')];
    }
    let found = site.buildings.find(b => b.id === this.selectedBuildingId);
    if (!found) {
      found = site.buildings[0];
      this.selectedBuildingId = found.id;
    }
    return found;
  }

  renderBuildingInfoPane(pane) {
    const site = this.getDB();
    const b = this.getActiveBuildingItem();
    const rollup = computeSiteRollup(site);
    const rollupRule = evaluateStatutoryRequirement({
      totalFloorArea: rollup.totalFloorAreaSum || b.totalFloorArea,
      households: rollup.totalHouseholds ? `${rollup.totalHouseholds}세대` : b.households,
      mainUse: rollup.mainUseCombined || b.mainUse,
      subUse: b.subUse
    });
    const bRule = evaluateStatutoryRequirement(b);
    const siteScope = {
      area: rollupRule.area,
      households: rollupRule.households,
      isApt: rollupRule.isApt,
      mainUse: rollup.mainUseCombined || b.mainUse
    };
    const bBaseline = computePerformanceBaseline(b.approvalDate, siteScope);
    const allBaselines = site.buildings
      .map(it => ({ name: it.name, base: computePerformanceBaseline(it.approvalDate, siteScope) }))
      .filter(x => x.base)
      .sort((a, c) => a.base.daysLeft - c.base.daysLeft);
    const siteBaseline = allBaselines[0] || null;
    const manualChecks = (site.manualChecks && typeof site.manualChecks === 'object') ? site.manualChecks : {};
    const manualComp = evaluateManualCompliance(site);

    const ledgerFields = [
      ['name', '동(건물) 명칭'],
      ['roadAddress', '도로명 주소'],
      ['jibunAddress', '지번 주소'],
      ['mainUse', '주용도'],
      ['subUse', '부속/기타용도'],
      ['totalFloorArea', '연면적 (㎡)'],
      ['buildingArea', '건축면적 (㎡)'],
      ['siteArea', '대지면적 (㎡)'],
      ['floorsUnder', '지하 층수'],
      ['floorsAbove', '지상 층수'],
      ['structure', '주구조'],
      ['approvalDate', '사용승인일'],
      ['households', '세대수 / 호수'],
      ['ledgerSummary', '대장 특이사항 요약']
    ];

    const reviewHtml = this.pendingLedgerResult ? `
      <div class="review-panel">
        <div class="review-panel-head">
          <strong>건축물대장 AI 추출 결과 검토 → [${escapeHtml(b.name)}] 반영</strong>
          <span class="badge badge-primary">반영할 항목만 선택·수정하세요</span>
        </div>
        <div class="ledger-review-grid">
          ${ledgerFields.map(([k, lbl]) => {
            const val = this.pendingLedgerResult[k] || '';
            const checked = val ? 'checked' : '';
            return `
              <div class="ledger-review-row">
                <label class="ledger-chk">
                  <input type="checkbox" data-ledger-chk="${k}" ${checked}>
                  <span>${escapeHtml(lbl)}</span>
                </label>
                <input type="text" class="input" data-ledger-val="${k}" value="${escapeHtml(val)}" placeholder="추출값 없음 (직접 입력 가능)">
              </div>
            `;
          }).join('')}
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="btnCancelLedgerReview">닫기</button>
          <button type="button" class="btn btn-primary btn-sm" id="btnApplyLedgerReview">선택 항목 [${escapeHtml(b.name)}]에 반영</button>
        </div>
      </div>
    ` : '';

    const buildingCardsHtml = site.buildings.map(item => {
      const isAct = item.id === b.id;
      const eqCount = site.equipments.filter(e => (e.building || '본관') === item.name).length;
      const areaNum = parseFloat(String(item.totalFloorArea || '').replace(/,/g, ''));
      const areaLabel = !Number.isNaN(areaNum) && areaNum > 0 ? `${areaNum.toLocaleString()} ㎡` : '연면적 미입력';
      const flLabel = (item.floorsUnder || item.floorsAbove)
        ? `B${item.floorsUnder || 0}~${item.floorsAbove || 0}F`
        : '층수 미입력';
      return `
        <div class="bld-mgr-card ${isAct ? 'active' : ''}" data-select-bld="${escapeHtml(item.id)}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong style="font-size:14.5px;">${escapeHtml(item.name)}</strong>
            <span class="badge ${isAct ? 'badge-primary' : 'badge-gray'}">장비 ${eqCount}대</span>
          </div>
          <div style="font-size:12px;color:var(--text-sub);">${escapeHtml(areaLabel)} · ${escapeHtml(flLabel)}</div>
          <div style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(item.mainUse || '주용도 미입력')}</div>
        </div>
      `;
    }).join('');

    pane.innerHTML = `
      <!-- 1. 관리주체(현장/단지) 합산 총괄 & 다중 건물 요약 -->
      <div class="statutory-banner card" style="margin-bottom:14px;">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div style="flex:1;min-width:240px;">
            <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-bottom:5px;">
              <strong style="font-size:16px;">${escapeHtml(site.name || '현장명 미입력')}</strong>
              ${site.ownerManager ? `<span class="badge badge-gray">관리주체: ${escapeHtml(site.ownerManager)}</span>` : ''}
              <span class="badge badge-primary">소속 건물 ${rollup.buildingCount}동</span>
              ${rollup.totalFloorAreaSum > 0 ? `<span class="badge badge-ok">합산 연면적 ${rollup.totalFloorAreaSum.toLocaleString()} ㎡</span>` : ''}
              <span class="badge ${rollupRule.perfTone}">${escapeHtml(rollupRule.perfStatus)}</span>
              ${siteBaseline ? `<span class="badge ${siteBaseline.base.daysLeft <= 30 ? 'badge-warn' : 'badge-gray'}">성능점검 기준일 ${escapeHtml(siteBaseline.base.nextBaselineDate)} (D-${siteBaseline.base.daysLeft})</span>` : ''}
            </div>
            <div style="font-size:13px;color:var(--text-sub);line-height:1.5;">${escapeHtml(rollupRule.managerGradeGuide)}</div>
            <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">근거: 기계설비법 시행령 제14조 · 시행규칙 [별표 1] (동일·연접 대지 동일 관리주체 합산 기준 · 비고 2)</div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btnOpenSiteMgrFromTab">다른 관리현장 전환 · 추가</button>
        </div>
      </div>

      <!-- 1.5 고시 제6조 유지관리지침서 6종 비치 자가체크 (부칙 제2조 기존건축물 특례 반영) -->
      <details class="card site-meta-details" style="margin-bottom:14px;">
        <summary class="site-meta-summary">
          <span>유지관리지침서 구비 체크 <small style="font-weight:400;color:var(--text-muted);">(${manualComp.isExistingExempt ? '기존건축물 부칙 제2조 특례 · 필수 2종' : '기계설비 유지관리기준 제6조 · 6종'})</small></span>
          <span class="badge ${manualComp.isCompliant ? 'badge-ok' : 'badge-warn'}">${manualComp.isExistingExempt ? `필수 ${manualComp.requiredDone}/${manualComp.requiredCount} · 전체 ${manualComp.checkedTotal}/${manualComp.totalCount}` : `${manualComp.checkedTotal} / ${manualComp.totalCount} 구비`}</span>
        </summary>
        ${manualComp.isExistingExempt ? `<div class="drive-status-box ok" style="margin-top:10px;font-size:12px;"><strong>기존건축물 특례 적용(고시 부칙 제2조):</strong> 2021.08.09 이전 완공 건축물은 <strong>준공도면</strong>과 <strong>시스템 운용 매뉴얼</strong> 2종만 필수 구비하며, 시방서·계산서·제조사 성적서 및 확인표/확인서 4종은 구비한 것으로 간주됩니다.</div>` : ''}
        <div style="display:flex;flex-direction:column;gap:7px;margin-top:10px;">
          ${MANUAL_CHECKLIST_ITEMS.map(item => `
            <label class="check-row" style="padding:7px 10px;align-items:flex-start;">
              <input type="checkbox" data-manual-chk="${escapeHtml(item.id)}" ${manualChecks[item.id] ? 'checked' : ''} style="margin-top:2px;">
              <span style="font-size:12.5px;line-height:1.45;">
                ${escapeHtml(item.label)}
                ${manualComp.isExistingExempt ? (item.requiredForExisting ? ' <span class="badge badge-primary" style="font-size:10px;">기존 필수</span>' : ' <span class="badge badge-ok" style="font-size:10px;">특례 간주</span>') : ''}
              </span>
            </label>
          `).join('')}
        </div>
      </details>

      <!-- 2. 관리주체(단지) 공통 정보 (접이식으로 깔끔하게 정리) -->
      <details class="card site-meta-details" style="margin-bottom:14px;">
        <summary class="site-meta-summary">
          <span>관리주체 · 단지 공통 정보 수정 <small style="font-weight:400;color:var(--text-muted);">(현장명 · 관리주체 · 대표주소 · 선임 유지관리자)</small></span>
          <span class="badge badge-gray">펼쳐서 수정</span>
        </summary>
        <form id="siteMetaForm" style="margin-top:12px;">
          <div class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));">
            <div class="field">
              <label for="sName">현장 / 단지명 *</label>
              <input id="sName" name="name" class="input" value="${escapeHtml(site.name || '')}" required>
            </div>
            <div class="field">
              <label for="sOwner">관리주체 (소유자/관리단)</label>
              <input id="sOwner" name="ownerManager" class="input" value="${escapeHtml(site.ownerManager || '')}" placeholder="예: OO빌딩 관리단">
            </div>
            <div class="field">
              <label for="sAddr">대표 도로명 주소</label>
              <input id="sAddr" name="roadAddress" class="input" value="${escapeHtml(site.roadAddress || '')}">
            </div>
            <div class="field">
              <label for="sMgrName">선임 유지관리자</label>
              <input id="sMgrName" name="managerName" class="input" value="${escapeHtml(site.managerName || '')}">
            </div>
            <div class="field">
              <label for="sMgrGrade">유지관리자 자격등급</label>
              <select id="sMgrGrade" name="managerGrade" class="select">
                ${['특급', '고급', '중급', '초급', '보조', '미선임'].map(g => `<option value="${g}" ${site.managerGrade === g ? 'selected' : ''}>${g}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="sMgrDate">선임일자</label>
              <input id="sMgrDate" name="managerAppointedDate" class="input" type="date" value="${escapeHtml(site.managerAppointedDate || '')}">
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:12px;">
            <button type="submit" class="btn btn-primary btn-sm">관리주체 정보 저장</button>
          </div>
        </form>
      </details>

      <!-- 3. 소속 건물(동) 목록 선택 & 추가 -->
      <div class="card" style="margin-bottom:14px;">
        <div class="section-title">
          <span>소속 건물(동) 목록 — 1개 관리주체 내 여러 동 개별 관리 (${site.buildings.length}동)</span>
          <button type="button" class="btn btn-primary btn-xs" id="btnAddBuildingInSite">+ 새 건물(동) 추가</button>
        </div>
        <div class="bld-mgr-grid">
          ${buildingCardsHtml}
        </div>
      </div>

      <!-- 4. 선택한 동(건물) 건축물대장 AI 판독 + 동별 상세 현황 -->
      <div class="two-col">
        <div class="card">
          <h2 class="section-title">
            <span>[${escapeHtml(b.name)}] 건축물대장 AI 자동 판독</span>
            <span class="badge badge-primary">PDF · 사진 지원</span>
          </h2>
          <div class="scan-drop">
            <div style="font-size:13px;color:var(--text-sub);line-height:1.55;">
              선택된 동(<strong>${escapeHtml(b.name)}</strong>)의 <strong>건축물대장 PDF</strong> 또는 <strong>사진</strong>을 올리면 Gemini AI가 연면적·층수·주용도·구조·사용승인일·주소를 자동으로 읽어옵니다.<br>
              추출 결과는 아래에서 검토 후 해당 동에 반영되며, 단지 합산 연면적이 자동 갱신됩니다.
            </div>
            <div class="sim-btns">
              <label class="btn btn-primary" style="cursor:pointer;">
                <span>건축물대장 PDF / 파일 선택</span>
                <input type="file" id="ledgerFileInput" accept="application/pdf,image/*" style="display:none;">
              </label>
              <label class="btn btn-secondary" style="cursor:pointer;">
                <span>카메라 촬영</span>
                <input type="file" id="ledgerCameraInput" accept="image/*" capture="environment" style="display:none;">
              </label>
            </div>
            ${this.ledgerStatus.msg ? `<div class="scan-status show ${this.ledgerStatus.tone}">${escapeHtml(this.ledgerStatus.msg)}</div>` : ''}
          </div>
          ${reviewHtml}
        </div>

        <form id="buildingInfoForm" class="card">
          <div class="section-title">
            <span>[${escapeHtml(b.name)}] 동별 건축물 상세 현황</span>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <span class="badge ${bRule.perfTone}">단독: ${escapeHtml(bRule.perfStatus)}</span>
              ${bBaseline ? `<span class="badge ${bBaseline.daysLeft <= 30 ? 'badge-warn' : 'badge-gray'}">기준일 ${escapeHtml(bBaseline.monthDayLabel)} (D-${bBaseline.daysLeft})</span>` : ''}
              <button type="button" class="btn btn-soft btn-xs" id="btnJumpBldDashboard">이 동 장비 보기</button>
              ${site.buildings.length > 1 ? `<button type="button" class="btn btn-danger-soft btn-xs" id="btnDeleteSelectedBld">이 동 삭제</button>` : ''}
            </div>
          </div>
          <div class="form-grid">
            <div class="field full">
              <label for="bName">동(건물) 명칭 * <span style="font-weight:400;color:var(--text-muted);">(변경 시 소속 장비 건물명도 자동 갱신)</span></label>
              <input id="bName" name="name" class="input" value="${escapeHtml(b.name)}" required placeholder="예: 본관, A동, 101동, 주차동">
            </div>
            <div class="field full">
              <label for="bRoadAddr">도로명 주소</label>
              <input id="bRoadAddr" name="roadAddress" class="input" value="${escapeHtml(b.roadAddress)}" placeholder="예: 서울특별시 강남구 테헤란로 123">
            </div>
            <div class="field full">
              <label for="bJibunAddr">지번 주소 (대지위치)</label>
              <input id="bJibunAddr" name="jibunAddress" class="input" value="${escapeHtml(b.jibunAddress)}" placeholder="예: 서울특별시 강남구 역삼동 123-4">
            </div>
            <div class="field">
              <label for="bMainUse">주용도</label>
              <input id="bMainUse" name="mainUse" class="input" value="${escapeHtml(b.mainUse)}" placeholder="예: 업무시설, 공동주택">
            </div>
            <div class="field">
              <label for="bSubUse">부속/기타용도</label>
              <input id="bSubUse" name="subUse" class="input" value="${escapeHtml(b.subUse)}" placeholder="예: 근린생활시설">
            </div>
            <div class="field">
              <label for="bTotalArea">동 연면적 (㎡)</label>
              <input id="bTotalArea" name="totalFloorArea" class="input" value="${escapeHtml(b.totalFloorArea)}" placeholder="예: 10200.5">
            </div>
            <div class="field">
              <label for="bBuildArea">건축면적 (㎡)</label>
              <input id="bBuildArea" name="buildingArea" class="input" value="${escapeHtml(b.buildingArea)}" placeholder="예: 1050.2">
            </div>
            <div class="field">
              <label for="bSiteArea">대지면적 (㎡)</label>
              <input id="bSiteArea" name="siteArea" class="input" value="${escapeHtml(b.siteArea)}" placeholder="예: 1650.0">
            </div>
            <div class="field">
              <label for="bHouseholds">세대수 / 호수</label>
              <input id="bHouseholds" name="households" class="input" value="${escapeHtml(b.households)}" placeholder="예: 120세대 또는 45호">
            </div>
            <div class="field">
              <label for="bFloorsUnder">지하 층수</label>
              <input id="bFloorsUnder" name="floorsUnder" class="input" type="number" min="0" value="${escapeHtml(b.floorsUnder)}" placeholder="예: 2">
            </div>
            <div class="field">
              <label for="bFloorsAbove">지상 층수</label>
              <input id="bFloorsAbove" name="floorsAbove" class="input" type="number" min="0" value="${escapeHtml(b.floorsAbove)}" placeholder="예: 10">
            </div>
            <div class="field">
              <label for="bStructure">주구조</label>
              <input id="bStructure" name="structure" class="input" value="${escapeHtml(b.structure)}" placeholder="예: 철근콘크리트구조">
            </div>
            <div class="field">
              <label for="bApproval">사용승인일 (준공일)</label>
              <input id="bApproval" name="approvalDate" class="input" type="date" value="${escapeHtml(b.approvalDate)}">
            </div>
            <div class="field full">
              <label for="bSummary">동별 메모 · 층별 기계실·열원 요약</label>
              <textarea id="bSummary" name="ledgerSummary" class="textarea" rows="3" placeholder="이 동의 기계실 위치, 열원 방식, 리모델링 이력 등을 기록하세요.">${escapeHtml(b.ledgerSummary)}</textarea>
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:16px;">
            <button type="submit" class="btn btn-primary">[${escapeHtml(b.name)}] 현황 저장</button>
          </div>
        </form>
      </div>
    `;

    // Bind site-level & building list events
    document.getElementById('btnOpenSiteMgrFromTab').addEventListener('click', () => this.openSiteModal());

    document.getElementById('siteMetaForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      site.name = String(fd.get('name') || '').trim() || site.name;
      site.ownerManager = String(fd.get('ownerManager') || '').trim();
      site.roadAddress = String(fd.get('roadAddress') || '').trim();
      site.managerName = String(fd.get('managerName') || '').trim();
      site.managerGrade = String(fd.get('managerGrade') || '중급').trim();
      site.managerAppointedDate = String(fd.get('managerAppointedDate') || '').trim();
      syncSiteDerivedMeta(site);
      this.syncFacilityMetaFromBuilding();
      await this.persistDB();
      this.showToast('관리주체 및 단지 공통 정보가 저장되었습니다.');
      this.render();
    });

    pane.querySelectorAll('[data-select-bld]').forEach(card => {
      card.addEventListener('click', () => {
        this.selectedBuildingId = card.dataset.selectBld;
        this.pendingLedgerResult = null;
        this.ledgerStatus = { msg: '', tone: '' };
        this.render();
      });
    });

    document.getElementById('btnAddBuildingInSite').addEventListener('click', async () => {
      const nextNum = site.buildings.length + 1;
      const defaultName = nextNum === 2 ? '별관' : (nextNum === 3 ? '주차동' : `${nextNum}동`);
      const newBld = normalizeBuildingItem({
        id: 'bld_' + Date.now(),
        name: defaultName,
        roadAddress: site.roadAddress || ''
      }, defaultName);
      site.buildings.push(newBld);
      this.selectedBuildingId = newBld.id;
      syncSiteDerivedMeta(site);
      this.syncFacilityMetaFromBuilding();
      await this.persistDB();
      this.showToast(`"${newBld.name}" 건물이 추가되었습니다. 명칭과 연면적을 수정해 저장하세요.`);
      this.render();
    });

    const jumpBtn = document.getElementById('btnJumpBldDashboard');
    if (jumpBtn) jumpBtn.addEventListener('click', () => this.openBuildingDashboard(b.name));

    pane.querySelectorAll('[data-manual-chk]').forEach(chk => {
      chk.addEventListener('change', async () => {
        if (!site.manualChecks || typeof site.manualChecks !== 'object') site.manualChecks = {};
        site.manualChecks[chk.dataset.manualChk] = chk.checked;
        await this.persistDB();
        this.render();
      });
    });

    const delBldBtn = document.getElementById('btnDeleteSelectedBld');
    if (delBldBtn) {
      delBldBtn.addEventListener('click', () => {
        const linkedCount = site.equipments.filter(e => e.building === b.name).length;
        const fallbackBld = site.buildings.find(x => x.id !== b.id);
        this.openConfirm({
          title: `[${b.name}] 건물 삭제`,
          desc: linkedCount > 0
            ? `"${b.name}"에 소속된 장비 ${linkedCount}대는 "${fallbackBld.name}"으로 자동 이동되고 동 정보만 삭제됩니다. 계속할까요?`
            : `"${b.name}" 건물 정보를 목록에서 삭제할까요?`,
          okText: '동 삭제',
          onOk: async () => {
            if (linkedCount > 0 && fallbackBld) {
              site.equipments.forEach(e => { if (e.building === b.name) e.building = fallbackBld.name; });
            }
            if (fallbackBld) {
              (site.drawings || []).forEach(d => { if (d.building === b.name) d.building = fallbackBld.name; });
            }
            site.buildings = site.buildings.filter(x => x.id !== b.id);
            this.selectedBuildingId = site.buildings[0] ? site.buildings[0].id : null;
            syncSiteDerivedMeta(site);
            this.syncFacilityMetaFromBuilding();
            await this.persistDB();
            this.showToast(`"${b.name}" 건물을 삭제했습니다.`);
            this.render();
          }
        });
      });
    }

    const handleLedgerFile = async ev => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      ev.target.value = '';
      const cfg = await loadGeminiConfig();
      if (!cfg.apiKey) {
        this.ledgerStatus = { msg: 'Gemini API 키가 필요합니다. [Drive DB · AI 설정 → Gemini AI OCR]에서 키를 먼저 입력해 주세요.', tone: 'warn' };
        this.render();
        this.openSettingsModal('ai');
        return;
      }
      this.ledgerStatus = { msg: `"${file.name}" 읽는 중... Gemini AI (${cfg.model})가 [${b.name}] 건축물대장을 판독하고 있습니다.`, tone: '' };
      this.render();
      try {
        const prepared = await readDocumentOrImageFile(file, 1600, 0.85);
        const result = await analyzeBuildingLedgerWithGemini({
          apiKey: cfg.apiKey,
          model: cfg.model,
          dataUrl: prepared.dataUrl
        });
        this.pendingLedgerResult = result;
        this.ledgerStatus = { msg: `건축물대장 판독 완료! 아래 추출 결과를 검토한 뒤 [${b.name}]에 반영하세요.`, tone: 'ok' };
      } catch (err) {
        this.ledgerStatus = { msg: `건축물대장 판독 실패: ${err.message || err}`, tone: 'error' };
      }
      this.render();
    };

    document.getElementById('ledgerFileInput').addEventListener('change', handleLedgerFile);
    document.getElementById('ledgerCameraInput').addEventListener('change', handleLedgerFile);

    const cancelBtn = document.getElementById('btnCancelLedgerReview');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        this.pendingLedgerResult = null;
        this.ledgerStatus = { msg: '', tone: '' };
        this.render();
      });
    }

    const applyBtn = document.getElementById('btnApplyLedgerReview');
    if (applyBtn) {
      applyBtn.addEventListener('click', async () => {
        const oldName = b.name;
        let count = 0;
        pane.querySelectorAll('[data-ledger-chk]').forEach(chk => {
          if (!chk.checked) return;
          const k = chk.dataset.ledgerChk;
          const inp = pane.querySelector(`[data-ledger-val="${k}"]`);
          if (inp) {
            b[k] = inp.value.trim();
            count++;
          }
        });
        if (b.name && b.name !== oldName) {
          site.equipments.forEach(e => { if (e.building === oldName) e.building = b.name; });
          (site.drawings || []).forEach(d => { if (d.building === oldName) d.building = b.name; });
        }
        syncSiteDerivedMeta(site);
        this.syncFacilityMetaFromBuilding();
        await this.persistDB();
        this.pendingLedgerResult = null;
        this.ledgerStatus = { msg: `${count}개 항목을 [${b.name}] 현황에 반영하고 단지 합산 연면적을 갱신했습니다.`, tone: 'ok' };
        this.showToast(`[${b.name}] 건축물대장 정보가 반영되었습니다.`);
        this.render();
      });
    }

    document.getElementById('buildingInfoForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const oldName = b.name;
      for (const [k, v] of fd.entries()) {
        b[k] = String(v || '').trim();
      }
      if (!b.name) b.name = oldName || '본관';
      if (b.name !== oldName) {
        site.equipments.forEach(e => { if (e.building === oldName) e.building = b.name; });
        (site.drawings || []).forEach(d => { if (d.building === oldName) d.building = b.name; });
      }
      syncSiteDerivedMeta(site);
      this.syncFacilityMetaFromBuilding();
      await this.persistDB();
      this.showToast(`[${b.name}] 건물 현황이 저장되고 단지 합산 및 법정 서식에 연동되었습니다.`);
      this.render();
    });
  }

  // =========================================================================
  // SUBTAB 2: 도면 AI 판독 → 오래된 도면 장비 후보 검토·수정·일괄 등록
  // =========================================================================
  findSimilarEquipment(cand) {
    const equips = this.getDB().equipments;
    const norm = s => String(s || '').replace(/\s+/g, '').toLowerCase();
    const cname = norm(cand.name);
    return equips.find(e =>
      (e.cat === cand.cat && e.floor === cand.floor && cname && norm(e.name).includes(cname.slice(0, 4))) ||
      (cand.model && e.model && norm(cand.model) === norm(e.model) && e.floor === cand.floor)
    ) || null;
  }

  renderDrawingExtractPane(pane) {
    this.batchController.render(pane);
  }

  // =========================================================================
  // SUBTAB 3: 실무자용 현황 도면 (As-Built) & 다중 현장 사진 매핑 워크스페이스
  // =========================================================================
  renderAsBuiltMapPane(pane) {
    const db = this.getDB();
    const allDrawings = db.drawings || [];
    const bldNames = Array.from(new Set([
      ...((db.buildings || []).map(b => b.name).filter(Boolean)),
      ...allDrawings.map(d => d.building).filter(Boolean)
    ]));
    if (this.mapBuildingFilter && !bldNames.includes(this.mapBuildingFilter)) {
      this.mapBuildingFilter = '';
    }
    const drawings = this.mapBuildingFilter
      ? allDrawings.filter(d => (d.building || '') === this.mapBuildingFilter)
      : allDrawings;
    const drw = this.getActiveDrawing(drawings);
    const activeTargetBld = this.getMapTargetBuilding();

    const selectorHtml = `
      <div class="card no-print" style="margin-bottom:14px;padding:12px 14px;">
        <div class="map-topbar">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;flex:1;min-width:220px;">
            <select id="mapBuildingFilter" class="select" style="width:auto;min-width:132px;font-weight:700;" aria-label="도면 건물(동) 선택">
              <option value="" ${this.mapBuildingFilter === '' ? 'selected' : ''}>전체 동 (${allDrawings.length}장)</option>
              ${bldNames.map(bn => {
                const cnt = allDrawings.filter(d => d.building === bn).length;
                return `<option value="${escapeHtml(bn)}" ${this.mapBuildingFilter === bn ? 'selected' : ''}>${escapeHtml(bn)} (${cnt}장)</option>`;
              }).join('')}
            </select>
            <select id="selectActiveDrawing" class="select" style="flex:1;min-width:210px;">
              ${drawings.length
                ? drawings.map(d => {
                    const rInfo = DRAWING_ROLES[d.drawingRole] || DRAWING_ROLES.as_built;
                    const metaTag = [d.building || '동미지정', rInfo.short, d.floor, d.drawingNo].filter(Boolean).join(' · ');
                    return `<option value="${escapeHtml(d.id)}" ${drw && drw.id === d.id ? 'selected' : ''}>[${escapeHtml(metaTag)}] ${escapeHtml(d.title)} (${(d.pins || []).length}핀)</option>`;
                  }).join('')
                : `<option value="">${this.mapBuildingFilter ? `[${escapeHtml(this.mapBuildingFilter)}] 등록된 도면 없음` : '등록된 도면 없음'}</option>`}
            </select>
            <label class="btn btn-primary btn-sm" style="cursor:pointer;" title="[${escapeHtml(activeTargetBld)}] 각종 준공도면(건축·기계설비 PDF·사진·DWG·DXF)을 기반 도면으로 바로 올립니다">
              <span>+ [${escapeHtml(activeTargetBld)}] 기반 도면 올리기</span>
              <input type="file" id="directBasePlanInput" accept="image/*,application/pdf,.dwg,.dxf" style="display:none;">
            </label>
            <button type="button" class="btn btn-soft btn-sm" id="btnNewBlankDrawing">+ 빈 현황 도면</button>
            <button type="button" class="btn btn-secondary btn-sm" id="btnGoExtractTab">도면 일괄 업로드</button>
            <label class="btn btn-secondary btn-sm" style="cursor:pointer;" title="AutoCAD 2020 추출 패키지 또는 반희설비 CAD 연동 JSON 가져오기">
              <span>AutoCAD 패키지 가져오기</span>
              <input type="file" id="cadBundleImportInput" accept=".json,application/json" style="display:none;">
            </label>
          </div>
          ${drw ? `
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <button type="button" class="btn btn-ok-soft btn-sm" id="btnExportDxf" title="AutoCAD 2020에서 바로 열리는 레이어별 DXF 파일 저장">DXF 내보내기</button>
              <button type="button" class="btn btn-primary btn-sm" id="btnPrintAsBuilt">인쇄 / PDF</button>
              <details class="cad-action-dropdown">
                <summary class="btn btn-secondary btn-sm">AutoCAD 연동 · 더보기 ▾</summary>
                <div class="cad-dropdown-menu">
                  <button type="button" class="cad-dropdown-item" id="btnExportScr">AutoCAD 패치 스크립트 (.scr) 내보내기</button>
                  <button type="button" class="cad-dropdown-item" id="btnExportCadBundle">CAD 연동 패키지 (.json) 내보내기</button>
                  <label class="cad-dropdown-item" style="cursor:pointer;">
                    <span>기반 도면 배경 교체 (PDF · 사진 · DWG · DXF)</span>
                    <input type="file" id="replaceBaseImgInput" accept="image/*,application/pdf,.dwg,.dxf" style="display:none;">
                  </label>
                  <button type="button" class="cad-dropdown-item danger" id="btnDeleteDrawing">현재 도면 삭제</button>
                </div>
              </details>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    if (!drw) {
      pane.innerHTML = selectorHtml + `
        <div class="empty-state">
          아직 생성된 현황 도면이 없습니다.<br>
          <strong>[+ 빈 현황 도면]</strong>으로 직접 시작하거나, <strong>[도면 일괄 업로드]</strong> 또는 <strong>[AutoCAD 패키지 가져오기]</strong>로 도면을 불러와 보세요.
        </div>
      `;
      this.bindMapTopBarOnly(pane);
      return;
    }

    const viewModes = [
      { id: 'reconstructed', label: '깔끔한 재구성 도면' },
      { id: 'hybrid', label: '혼합 (기반 흐리게 + 재구성)' },
      { id: 'original', label: '기반 도면 원본 + 핀' }
    ];

    const unplacedEquips = db.equipments || [];
    const sameBldEquips = drw.building ? unplacedEquips.filter(e => e.building === drw.building) : [];
    const otherBldEquips = drw.building ? unplacedEquips.filter(e => e.building !== drw.building) : unplacedEquips;
    const fmtEquipOpt = e => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.id)} · ${escapeHtml(e.name)}</option>`;
    const equipOptHtml = (drw.building && sameBldEquips.length)
      ? `<optgroup label="${escapeHtml(drw.building)} 소속 장비 (${sameBldEquips.length}대)">${sameBldEquips.map(fmtEquipOpt).join('')}</optgroup>` +
        (otherBldEquips.length ? `<optgroup label="다른 동 장비 (${otherBldEquips.length}대)">${otherBldEquips.map(fmtEquipOpt).join('')}</optgroup>` : '')
      : unplacedEquips.map(fmtEquipOpt).join('');

    const selectedPin = (drw.pins || []).find(p => p.id === this.selectedPinId) || null;
    const selectedEq = (selectedPin && selectedPin.equipId)
      ? db.equipments.find(e => e.id === selectedPin.equipId)
      : null;

    const verifiedCount = (drw.pins || []).filter(p => p.verified).length;
    const totalPins = (drw.pins || []).length;
    const roleInfo = DRAWING_ROLES[drw.drawingRole] || DRAWING_ROLES.as_built;
    const layerVis = this.getLayerVis(drw);
    const hasSplitCad = Boolean(drw.cadLayerImages && (drw.cadLayerImages.arch || drw.cadLayerImages.equip || drw.cadLayerImages.annotation));
    const hasValidBaseImg = isRenderableImageUrl(drw.baseImageUrl);

    // 이전 버전에서 raw PDF DataURL이 저장된 기반 도면 자동 복구 (PDF.js 고해상도 이미지 변환)
    if (isPdfDataUrl(drw.baseImageUrl) && !this.healingPdfIds.has(drw.id)) {
      this.healingPdfIds.add(drw.id);
      renderPdfDataUrlToImage(drw.baseImageUrl, { pageNum: 1, maxDim: 2000, quality: 0.88 })
        .then(async rendered => {
          if (rendered && isRenderableImageUrl(rendered.previewImageUrl)) {
            drw.baseImageUrl = rendered.previewImageUrl;
            drw.updatedAt = new Date().toISOString();
            await this.persistDB();
            this.showToast('PDF 기반 도면을 고해상도 이미지로 자동 복구했습니다.');
            this.render();
          }
        })
        .catch(() => {
          this.showToast('저장된 PDF 기반 도면을 이미지로 변환하지 못했습니다. [기반 도면 배경 교체]로 다시 올려주세요.');
        });
    }
    const cadBoundsInfo = getEffectiveCadBounds(drw);
    const scaleBadgeText = cadBoundsInfo.origin === 'dwg' || cadBoundsInfo.origin === 'autocad'
      ? `CAD 실축척 (${Math.round((cadBoundsInfo.maxX - cadBoundsInfo.minX) / 1000)}m × ${Math.round((cadBoundsInfo.maxY - cadBoundsInfo.minY) / 1000)}m)`
      : (cadBoundsInfo.origin === 'calibrated'
        ? `보정 축척 (${((cadBoundsInfo.maxX - cadBoundsInfo.minX) / 1000).toFixed(1)}m 폭)`
        : '기본 축척 (20m 폭 · 보정 가능)');

    const toolBarHint = {
      select: '핀을 클릭해 사진·상세를 보거나 드래그해 이동하세요. 마우스 휠(또는 두 손가락)로 확대·축소할 수 있습니다.',
      pan: '도면 화면을 드래그해 원하는 위치로 자유롭게 이동하세요. (마우스 휠 / 두 손가락 핀치 줌 지원)',
      measure: this.measureStartPt
        ? '끝점을 클릭(탭)하면 2점 거리가 측정·기록됩니다. 실제 치수를 알고 있다면 [축척 보정]으로 정확한 m 단위를 맞출 수 있습니다.'
        : '도면 위 시작점과 끝점을 차례로 클릭(탭)해 배관·설비 간 거리를 측정하세요.',
      add_equip: '배치할 장비를 선택한 뒤 도면 위의 원하는 위치를 클릭(탭)하세요.',
      add_memo: '도면 위 원하는 위치를 클릭(탭)해 밸브·배관·주의사항 현장 메모 핀을 추가하세요.',
      add_room: '구역 이름을 입력하고 도면 위를 클릭(탭)해 깔끔한 공간(실) 구역을 추가하세요.',
      add_pipe: this.pipeStartPt
        ? '끝점을 클릭(탭)하면 계통선이 완성됩니다.'
        : '계통(급수/냉수/온수/공조/배기)을 고른 뒤 시작점 → 끝점을 차례로 클릭하세요.'
    }[this.mapTool];

    const calibTarget = this.calibratingMeasureId
      ? (drw.measurements || []).find(m => m.id === this.calibratingMeasureId)
      : ((drw.measurements || [])[0] || null);

    pane.innerHTML = `
      ${selectorHtml}

      <div class="asbuilt-print-area">
        <div class="asbuilt-print-header only-print">
          <h2>[${escapeHtml(roleInfo.short)}] ${escapeHtml(db.name || db.facilityMeta.facilityName)}${drw.building ? ` · ${escapeHtml(drw.building)}` : ''} · ${escapeHtml(drw.title)} [${escapeHtml(drw.floor)}]</h2>
          <div>작성일: ${dateISO(0)} · 유지관리자: ${escapeHtml(db.managerName || db.facilityMeta.inspector)} · 현장 실측 확인: ${verifiedCount}/${totalPins} · ${escapeHtml(scaleBadgeText)}</div>
        </div>

        <div class="card no-print" style="margin-bottom:14px;padding:12px 14px;">
          <div class="drawing-role-bar ${drw.drawingRole === 'as_built' ? 'is-live' : (drw.drawingRole === 'base_plan' ? 'is-base' : 'is-orig')}">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:1;min-width:220px;">
              <span class="badge badge-ok">${escapeHtml(drw.building || '건물 미지정')}</span>
              <span class="badge ${roleInfo.badgeClass}">${escapeHtml(roleInfo.label)}</span>
              <span style="font-size:12.5px;color:var(--text-sub);">
                ${drw.drawingRole === 'base_plan'
                  ? '각종 준공도면(건축 평면도·준공 기계설비 도면) 기반 도면입니다. 현장 실측과 사진을 반영한 뒤 실측 현황 도면으로 전환하세요.'
                  : (drw.drawingRole === 'mech_original'
                    ? '장비일람표·참고 도면입니다. 현장과 다른 위치를 수정하고 확인 완료 후 실측 현황 도면으로 전환하세요.'
                    : '기반 도면(준공도면)을 토대로 현행화·관리 중인 실측 현황 도면입니다.')}
              </span>
              ${drw.sourceFileName ? `<span class="badge badge-gray">원본: ${escapeHtml(drw.sourceFileName)}</span>` : ''}
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${drw.drawingRole !== 'as_built' ? `<button type="button" class="btn btn-ok-soft btn-xs" id="btnPromoteToAsBuilt">실측 현황 도면으로 전환 ✓</button>` : ''}
              <select id="quickDrwRoleSelect" class="select" style="width:auto;padding:4px 8px;font-size:12px;height:28px;" aria-label="도면 성격 변경">
                ${Object.values(DRAWING_ROLES).map(r => `<option value="${r.id}" ${drw.drawingRole === r.id ? 'selected' : ''}>${escapeHtml(r.label)}</option>`).join('')}
              </select>
            </div>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
            <div class="seg-tabs">
              ${viewModes.map(m => `<button type="button" class="seg-btn ${drw.viewMode === m.id ? 'active' : ''}" data-map-view="${m.id}">${m.label}</button>`).join('')}
            </div>
            <div class="map-zoom-controls">
              <button type="button" class="btn btn-secondary btn-xs" id="btnZoomOut" title="축소">－</button>
              <button type="button" class="btn btn-secondary btn-xs map-zoom-readout" id="btnZoomReset" title="100% 화면 맞춤"><span id="mapZoomLabel">${Math.round(this.viewZoom * 100)}%</span></button>
              <button type="button" class="btn btn-secondary btn-xs" id="btnZoomIn" title="확대">＋</button>
              <span class="badge ${cadBoundsInfo.calibrated ? 'badge-ok' : 'badge-gray'}">${escapeHtml(scaleBadgeText)}</span>
            </div>
          </div>

          <div class="map-tools-bar">
            <button type="button" class="btn btn-sm ${this.mapTool === 'select' ? 'btn-primary' : 'btn-secondary'}" data-map-tool="select">선택·핀 이동</button>
            <button type="button" class="btn btn-sm ${this.mapTool === 'pan' ? 'btn-primary' : 'btn-secondary'}" data-map-tool="pan">화면 이동(팬)</button>
            <button type="button" class="btn btn-sm ${this.mapTool === 'measure' ? 'btn-primary' : 'btn-secondary'}" data-map-tool="measure">거리 측정 (${(drw.measurements || []).length})</button>
            <button type="button" class="btn btn-sm ${this.mapTool === 'add_equip' ? 'btn-primary' : 'btn-secondary'}" data-map-tool="add_equip">+ 장비 핀</button>
            <button type="button" class="btn btn-sm ${this.mapTool === 'add_memo' ? 'btn-primary' : 'btn-secondary'}" data-map-tool="add_memo">+ 메모 핀</button>
            <button type="button" class="btn btn-sm ${this.mapTool === 'add_room' ? 'btn-primary' : 'btn-secondary'}" data-map-tool="add_room">+ 구역(실)</button>
            <button type="button" class="btn btn-sm ${this.mapTool === 'add_pipe' ? 'btn-primary' : 'btn-secondary'}" data-map-tool="add_pipe">+ 배관·계통</button>
          </div>

          <div class="map-layer-bar">
            <span class="map-layer-bar-label">레이어:</span>
            ${hasSplitCad ? `
              <button type="button" class="layer-chip ${layerVis.cadArch ? 'active' : ''}" data-layer-toggle="cadArch">건축·벽체</button>
              <button type="button" class="layer-chip ${layerVis.cadEquip ? 'active' : ''}" data-layer-toggle="cadEquip">기계·설비</button>
              <button type="button" class="layer-chip ${layerVis.cadAnnot ? 'active' : ''}" data-layer-toggle="cadAnnot">주석·치수</button>
            ` : (drw.baseImageUrl ? `<button type="button" class="layer-chip ${layerVis.bg ? 'active' : ''}" data-layer-toggle="bg">기반 도면</button>` : '')}
            <button type="button" class="layer-chip ${layerVis.rooms ? 'active' : ''}" data-layer-toggle="rooms">구역(실)</button>
            <button type="button" class="layer-chip ${layerVis.pipes ? 'active' : ''}" data-layer-toggle="pipes">배관·계통</button>
            <button type="button" class="layer-chip ${layerVis.pins ? 'active' : ''}" data-layer-toggle="pins">장비 핀</button>
            <button type="button" class="layer-chip ${layerVis.dims ? 'active' : ''}" data-layer-toggle="dims">측정선</button>
            <button type="button" class="layer-chip ${layerVis.grid ? 'active' : ''}" data-layer-toggle="grid">격자</button>
          </div>

          ${this.mapTool === 'measure' ? `
            <div class="map-tool-options">
              <input id="mapMeasureLabel" class="input" style="max-width:190px;" placeholder="측정 라벨 (예: 펌프 간격)">
              ${calibTarget ? `
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                  <span style="font-size:12px;color:var(--text-sub);font-weight:600;">최근 측정선 실제 길이(m):</span>
                  <input id="inpCalibRealMeters" class="input" type="number" step="0.01" min="0.05" style="width:96px;" placeholder="예: 6.5">
                  <button type="button" class="btn btn-soft btn-xs" id="btnApplyScaleCalib" data-calib-id="${escapeHtml(calibTarget.id)}">축척 보정 적용</button>
                </div>
              ` : '<span class="field-hint">먼저 도면 위 두 점을 클릭해 기준선을 그으면 실제 길이(m)로 축척을 보정할 수 있습니다.</span>'}
              ${(drw.measurements || []).length ? `<button type="button" class="btn btn-danger-soft btn-xs" id="btnClearMeasurements">측정선 모두 지우기</button>` : ''}
            </div>
          ` : ''}
          ${this.mapTool === 'add_equip' ? `
            <div class="map-tool-options">
              <label style="font-size:12px;font-weight:700;">배치할 장비:</label>
              <select id="mapPickEquip" class="select" style="max-width:340px;">${equipOptHtml || '<option value="">등록된 장비 없음</option>'}</select>
            </div>
          ` : ''}
          ${this.mapTool === 'add_room' ? `
            <div class="map-tool-options">
              <input id="mapNewRoomName" class="input" style="max-width:200px;" placeholder="구역명 (예: 펌프실)" value="신규 기계실">
              <select id="mapNewRoomZone" class="select" style="max-width:130px;">
                ${Object.keys(ZONE_COLORS).map(z => `<option value="${z}">${z}</option>`).join('')}
              </select>
              <input id="mapNewRoomW" class="input" type="number" min="10" max="90" value="32" style="width:74px;" title="너비(%)">
              <input id="mapNewRoomH" class="input" type="number" min="10" max="90" value="32" style="width:74px;" title="높이(%)">
              <span class="field-hint">너비% · 높이% 입력 후 도면 클릭</span>
            </div>
          ` : ''}
          ${this.mapTool === 'add_pipe' ? `
            <div class="map-tool-options">
              <select id="mapNewPipeSystem" class="select" style="max-width:120px;">
                ${Object.keys(PIPE_COLORS).map(s => `<option value="${s}">${s}</option>`).join('')}
              </select>
              <input id="mapNewPipeLabel" class="input" style="max-width:220px;" placeholder="계통 라벨 (예: 급수 주배관)">
            </div>
          ` : ''}

          <div class="map-tool-hint">${escapeHtml(toolBarHint)}</div>
        </div>

        <div class="asbuilt-grid">
          <div class="card map-canvas-card">
            ${(!hasValidBaseImg && !hasSplitCad && !isPdfDataUrl(drw.baseImageUrl) && drw.viewMode !== 'reconstructed') ? `
              <div class="drive-status-box warn no-print" style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <span>이 도면에 표시할 배경 이미지가 없습니다. (이전에 PDF로 올려 이미지가 비어 있는 경우 아래 버튼으로 PDF·DWG·이미지를 다시 연결해 주세요)</span>
                <label class="btn btn-primary btn-xs" style="cursor:pointer;">
                  <span>기반 도면 파일 연결 (PDF·DWG·사진)</span>
                  <input type="file" id="inlineAttachBgInput" accept="image/*,application/pdf,.dwg,.dxf" style="display:none;">
                </label>
              </div>
            ` : ''}
            <div class="map-stage" id="asBuiltMapStage" data-tool="${this.mapTool}">
              ${this.renderMapSvg(drw)}
            </div>
            <div class="map-legend">
              <span><i class="leg-dot" style="background:#047857;"></i>현장 실측 확인(✓)</span>
              <span><i class="leg-dot" style="background:#1d4ed8;"></i>도면 기준 미확인(?)</span>
              <span><i class="leg-dot" style="background:#d97706;"></i>점검·교체 임박</span>
              <span><i class="leg-dot" style="background:#be123c;"></i>부적합·초과</span>
              <span><i class="leg-dot" style="background:#475569;"></i>현장 메모</span>
            </div>
          </div>

          <div class="card map-inspector-card no-print">
            ${this.renderSelectedPinInspector(drw, selectedPin, selectedEq)}
          </div>
        </div>

        <div class="card" style="margin-top:14px;">
          <h3 class="section-title" style="margin-bottom:8px;">도면 배치 장비 · 현장 확인 일람 (${totalPins}건)</h3>
          <div style="overflow-x:auto;">
            <table class="form-tbl">
              <thead>
                <tr>
                  <th style="width:36px;">No</th>
                  <th style="width:128px;">장비번호</th>
                  <th>설비명 / 메모</th>
                  <th style="width:110px;">분류</th>
                  <th style="width:86px;">실측 확인</th>
                  <th style="width:66px;">사진</th>
                  <th>현장 위치 메모</th>
                </tr>
              </thead>
              <tbody>
                ${(drw.pins || []).map((p, i) => {
                  const eq = p.equipId ? db.equipments.find(e => e.id === p.equipId) : null;
                  const pCount = eq ? this.getEquipmentPhotos(eq).length : 0;
                  return `
                    <tr class="map-table-row" data-select-pin="${escapeHtml(p.id)}" style="cursor:pointer;">
                      <td class="c">${i + 1}</td>
                      <td class="c">${escapeHtml(p.equipId || '[현장메모]')}</td>
                      <td><strong>${escapeHtml(eq ? eq.name : p.label)}</strong></td>
                      <td class="c">${escapeHtml(eq ? (CAT_LABEL[eq.cat] || eq.cat) : '메모')}</td>
                      <td class="c">${p.verified ? '✓ 확인완료' : '? 미확인'}</td>
                      <td class="c">${pCount > 0 ? `${pCount}장` : '-'}</td>
                      <td>${escapeHtml(p.note || '')}</td>
                    </tr>
                  `;
                }).join('') || '<tr><td colspan="7" class="c">배치된 장비 핀이 없습니다. [+ 장비 핀 배치]로 도면 위에 장비를 표시해 보세요.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      ${this.lightboxUrl ? `
        <div class="modal-backdrop open confirm-layer" id="photoLightboxModal">
          <div class="modal-card" style="max-width:780px;padding:12px;">
            <div class="modal-head">
              <strong>현장 사진 확대 보기</strong>
              <button type="button" class="modal-close" id="btnCloseLightbox">&times;</button>
            </div>
            <img src="${this.lightboxUrl}" style="width:100%;max-height:76vh;object-fit:contain;border-radius:10px;background:#0f172a;" alt="확대 사진">
          </div>
        </div>
      ` : ''}
    `;

    this.bindAsBuiltMapEvents(pane, drw);
  }

  renderMapSvg(drw) {
    const db = this.getDB();
    const vis = this.getLayerVis(drw);
    const cadBoundsInfo = getEffectiveCadBounds(drw);
    const hasSplitCad = Boolean(drw.cadLayerImages && (drw.cadLayerImages.arch || drw.cadLayerImages.equip || drw.cadLayerImages.annotation));
    const showBgMode = drw.viewMode === 'hybrid' || drw.viewMode === 'original';
    const bgOpacity = drw.viewMode === 'hybrid' ? '0.42' : '1';
    const showReconstructed = drw.viewMode === 'reconstructed' || drw.viewMode === 'hybrid';

    const gridBg = `
      <defs>
        <pattern id="asbuiltGrid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#e2e8f0" stroke-width="1"/>
        </pattern>
      </defs>
      <rect width="${SVG_W}" height="${SVG_H}" fill="${showReconstructed ? '#ffffff' : '#f8fafc'}"/>
      ${(showReconstructed && vis.grid) ? `<rect width="${SVG_W}" height="${SVG_H}" fill="url(#asbuiltGrid)"/>` : ''}
    `;

    let bgImage = '';
    const hasValidBaseImg = isRenderableImageUrl(drw.baseImageUrl);
    if (showBgMode) {
      if (hasSplitCad) {
        const layers = drw.cadLayerImages;
        const archImg = (vis.cadArch && layers.arch)
          ? `<image href="${layers.arch}" x="0" y="0" width="${SVG_W}" height="${SVG_H}" preserveAspectRatio="xMidYMid meet" opacity="${bgOpacity}"/>` : '';
        const annotImg = (vis.cadAnnot && layers.annotation)
          ? `<image href="${layers.annotation}" x="0" y="0" width="${SVG_W}" height="${SVG_H}" preserveAspectRatio="xMidYMid meet" opacity="${bgOpacity}"/>` : '';
        const equipImg = (vis.cadEquip && layers.equip)
          ? `<image href="${layers.equip}" x="0" y="0" width="${SVG_W}" height="${SVG_H}" preserveAspectRatio="xMidYMid meet" opacity="${drw.viewMode === 'hybrid' ? '0.85' : '1'}"/>` : '';
        bgImage = `${archImg}${annotImg}${equipImg}`;
      }
      if (!bgImage && hasValidBaseImg && vis.bg) {
        bgImage = `<image href="${drw.baseImageUrl}" x="0" y="0" width="${SVG_W}" height="${SVG_H}" preserveAspectRatio="xMidYMid meet" opacity="${bgOpacity}"/>`;
      }
      if (!bgImage) {
        const noticeText = isPdfDataUrl(drw.baseImageUrl)
          ? 'PDF 기반 도면을 고해상도 이미지로 변환 중입니다...'
          : (hasSplitCad
            ? '선택된 CAD 레이어가 모두 꺼져 있습니다. 상단 레이어 버튼을 켜 주세요.'
            : '표시할 기반 도면 이미지가 없습니다. 상단 [기반 도면 파일 연결]로 PDF·DWG·사진을 올려주세요.');
        bgImage = `
          <rect x="80" y="250" width="840" height="140" rx="14" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="6 4"/>
          <text x="500" y="315" font-size="16" font-weight="700" fill="#475569" text-anchor="middle">${escapeHtml(noticeText)}</text>
          <text x="500" y="344" font-size="12.5" fill="#64748b" text-anchor="middle">건축 평면도 · 준공 기계설비 도면 (PDF · DWG · DXF · 이미지) 모두 지원</text>
        `;
      }
    }

    const roomsSvg = (showReconstructed && vis.rooms) ? (drw.rooms || []).map(r => {
      const rx = (r.x / 100) * SVG_W;
      const ry = (r.y / 100) * SVG_H;
      const rw = (r.w / 100) * SVG_W;
      const rh = (r.h / 100) * SVG_H;
      return `
        <g>
          <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="12"
            fill="${escapeHtml(r.color || '#eff6ff')}" fill-opacity="${drw.viewMode === 'hybrid' ? '0.46' : '0.86'}"
            stroke="#64748b" stroke-width="2" stroke-dasharray="6 4"/>
          <text x="${rx + 12}" y="${ry + 24}" font-size="15" font-weight="700" fill="#1e293b">${escapeHtml(r.name)}</text>
        </g>
      `;
    }).join('') : '';

    const pipesSvg = (showReconstructed && vis.pipes) ? (drw.pipes || []).map(p => {
      const x1 = (p.x1 / 100) * SVG_W;
      const y1 = (p.y1 / 100) * SVG_H;
      const x2 = (p.x2 / 100) * SVG_W;
      const y2 = (p.y2 / 100) * SVG_H;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const col = PIPE_COLORS[p.system] || '#2563eb';
      return `
        <g>
          <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="5" stroke-linecap="round" opacity="0.82"/>
          <circle cx="${x1}" cy="${y1}" r="5" fill="${col}"/>
          <circle cx="${x2}" cy="${y2}" r="5" fill="${col}"/>
          ${p.label ? `
            <rect x="${mx - 44}" y="${my - 22}" width="88" height="18" rx="6" fill="#ffffff" stroke="${col}" stroke-width="1"/>
            <text x="${mx}" y="${my - 9}" font-size="11" font-weight="700" fill="${col}" text-anchor="middle">${escapeHtml(p.label.slice(0, 12))}</text>
          ` : ''}
        </g>
      `;
    }).join('') : '';

    const dimsSvg = vis.dims ? (drw.measurements || []).map(m => {
      const x1 = (m.x1 / 100) * SVG_W;
      const y1 = (m.y1 / 100) * SVG_H;
      const x2 = (m.x2 / 100) * SVG_W;
      const y2 = (m.y2 / 100) * SVG_H;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const distMm = measurePctDistanceMm(m.x1, m.y1, m.x2, m.y2, drw);
      const distText = m.label ? `${m.label}: ${formatDistanceLabel(distMm, cadBoundsInfo.calibrated)}` : formatDistanceLabel(distMm, cadBoundsInfo.calibrated);
      const boxW = Math.max(96, Math.min(220, distText.length * 7.2 + 16));
      return `
        <g class="map-measure-group">
          <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#d97706" stroke-width="2.6" stroke-dasharray="7 4"/>
          <circle cx="${x1}" cy="${y1}" r="5" fill="#f59e0b" stroke="#ffffff" stroke-width="1.5"/>
          <circle cx="${x2}" cy="${y2}" r="5" fill="#f59e0b" stroke="#ffffff" stroke-width="1.5"/>
          <rect x="${mx - boxW / 2}" y="${my - 22}" width="${boxW}" height="20" rx="6" fill="#fffbeb" stroke="#d97706" stroke-width="1.2"/>
          <text x="${mx}" y="${my - 8}" font-size="11" font-weight="700" fill="#92400e" text-anchor="middle">${escapeHtml(distText)}</text>
        </g>
      `;
    }).join('') : '';

    const pipePreview = this.pipeStartPt
      ? `<circle cx="${(this.pipeStartPt.x / 100) * SVG_W}" cy="${(this.pipeStartPt.y / 100) * SVG_H}" r="8" fill="#1d4ed8" stroke="#fff" stroke-width="2"/>`
      : '';

    const measurePreview = this.measureStartPt
      ? `
        <g id="measureLivePreview">
          <circle cx="${(this.measureStartPt.x / 100) * SVG_W}" cy="${(this.measureStartPt.y / 100) * SVG_H}" r="6" fill="#f59e0b" stroke="#fff" stroke-width="2"/>
          <line id="measurePreviewLine" x1="${(this.measureStartPt.x / 100) * SVG_W}" y1="${(this.measureStartPt.y / 100) * SVG_H}" x2="${(this.measureStartPt.x / 100) * SVG_W}" y2="${(this.measureStartPt.y / 100) * SVG_H}" stroke="#d97706" stroke-width="2.5" stroke-dasharray="6 4"/>
          <text id="measurePreviewText" x="${(this.measureStartPt.x / 100) * SVG_W}" y="${(this.measureStartPt.y / 100) * SVG_H - 12}" font-size="12" font-weight="700" fill="#92400e" text-anchor="middle"></text>
        </g>
      `
      : '';

    const pinsSvg = vis.pins ? (drw.pins || []).map((pin, idx) => {
      const cx = (pin.x / 100) * SVG_W;
      const cy = (pin.y / 100) * SVG_H;
      const color = this.getPinStatusColor(pin);
      const isSelected = pin.id === this.selectedPinId;
      const eq = pin.equipId ? db.equipments.find(e => e.id === pin.equipId) : null;
      const pCount = eq ? this.getEquipmentPhotos(eq).length : 0;
      const shortLabel = (eq ? eq.name : pin.label || '메모').slice(0, 13);
      const badgeMark = pin.verified ? '✓' : '?';

      return `
        <g class="map-pin-group ${isSelected ? 'selected' : ''}" data-pin-id="${escapeHtml(pin.id)}" style="cursor:${this.mapTool === 'select' ? 'grab' : 'pointer'};touch-action:none;">
          ${isSelected ? `<circle cx="${cx}" cy="${cy}" r="25" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="2"/>` : ''}
          <circle cx="${cx}" cy="${cy}" r="17" fill="${color}" stroke="#ffffff" stroke-width="3"/>
          <text x="${cx}" y="${cy + 5}" font-size="12" font-weight="700" fill="#ffffff" text-anchor="middle">${idx + 1}</text>
          <circle cx="${cx + 13}" cy="${cy - 13}" r="8" fill="${pin.verified ? '#10b981' : '#f59e0b'}" stroke="#ffffff" stroke-width="1.5"/>
          <text x="${cx + 13}" y="${cy - 9}" font-size="10" font-weight="700" fill="#ffffff" text-anchor="middle">${badgeMark}</text>
          ${pCount > 0 ? `
            <rect x="${cx - 24}" y="${cy - 22}" width="22" height="14" rx="7" fill="#0f172a"/>
            <text x="${cx - 13}" y="${cy - 12}" font-size="9" font-weight="700" fill="#ffffff" text-anchor="middle">P${pCount}</text>
          ` : ''}
          <rect x="${cx - 56}" y="${cy + 20}" width="112" height="20" rx="6" fill="#ffffff" fill-opacity="0.94" stroke="${isSelected ? color : '#cbd5e1'}" stroke-width="${isSelected ? '1.8' : '1'}"/>
          <text x="${cx}" y="${cy + 34}" font-size="11" font-weight="700" fill="#111827" text-anchor="middle">${escapeHtml(shortLabel)}</text>
        </g>
      `;
    }).join('') : '';

    return `
      <svg id="asBuiltSvg" viewBox="${this.getViewBoxString()}" class="asbuilt-svg" xmlns="http://www.w3.org/2000/svg">
        ${gridBg}
        ${bgImage}
        ${roomsSvg}
        ${pipesSvg}
        ${dimsSvg}
        ${pipePreview}
        ${measurePreview}
        ${pinsSvg}
      </svg>
    `;
  }

  renderSelectedPinInspector(drw, pin, eq) {
    if (!pin) {
      return `
        <h3 class="section-title">도면 정보 · 구역/계통 편집</h3>
        <div class="form-grid" style="margin-bottom:10px;">
          <div class="field">
            <label>소속 건물 (동)</label>
            <input id="editDrwBuilding" class="input" list="buildingSuggestions" value="${escapeHtml(drw.building || '')}" placeholder="예: 생활관동, 본관">
          </div>
          <div class="field">
            <label>도면 성격 구분</label>
            <select id="editDrwRole" class="select">
              ${Object.values(DRAWING_ROLES).map(r => `<option value="${r.id}" ${(drw.drawingRole || 'as_built') === r.id ? 'selected' : ''}>${escapeHtml(r.label)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field" style="margin-bottom:10px;">
          <label>도면 제목</label>
          <div style="display:flex;gap:6px;">
            <input id="editDrwTitle" class="input" value="${escapeHtml(drw.title)}">
            <button type="button" class="btn btn-primary btn-sm" id="btnSaveDrwMeta">저장</button>
          </div>
        </div>
        <div class="field" style="margin-bottom:12px;">
          <label>도면 메모 / 현장 변경사항 요약</label>
          <textarea id="editDrwSummary" class="textarea" rows="2">${escapeHtml(drw.summary || '')}</textarea>
        </div>
        <div class="drive-status-box" style="margin-bottom:12px;">
          도면 위의 <strong>장비 핀을 클릭</strong>하면 현장 확인 표시, 다중 사진 업로드, 상세·점검표 바로가기가 여기에 표시됩니다.
        </div>
        <div style="margin-bottom:10px;">
          <strong style="font-size:12.5px;color:var(--text-sub);">구역(실) 목록 (${(drw.rooms || []).length})</strong>
          <div style="display:flex;flex-direction:column;gap:5px;margin-top:6px;">
            ${(drw.rooms || []).map(r => `
              <div class="mini-item-row">
                <span>${escapeHtml(r.name)}</span>
                <button type="button" class="btn btn-danger-soft btn-xs" data-del-room="${escapeHtml(r.id)}">삭제</button>
              </div>
            `).join('') || '<div class="field-hint">등록된 구역이 없습니다. [+ 구역(실) 추가]로 그려보세요.</div>'}
          </div>
        </div>
        <div style="margin-bottom:10px;">
          <strong style="font-size:12.5px;color:var(--text-sub);">배관·계통선 목록 (${(drw.pipes || []).length})</strong>
          <div style="display:flex;flex-direction:column;gap:5px;margin-top:6px;">
            ${(drw.pipes || []).map(p => `
              <div class="mini-item-row">
                <span><i class="leg-dot" style="background:${PIPE_COLORS[p.system] || '#2563eb'};"></i> [${escapeHtml(p.system)}] ${escapeHtml(p.label || '계통선')}</span>
                <button type="button" class="btn btn-danger-soft btn-xs" data-del-pipe="${escapeHtml(p.id)}">삭제</button>
              </div>
            `).join('') || '<div class="field-hint">등록된 계통선이 없습니다.</div>'}
          </div>
        </div>
        <div>
          <strong style="font-size:12.5px;color:var(--text-sub);">2점 거리 측정 목록 (${(drw.measurements || []).length})</strong>
          <div style="display:flex;flex-direction:column;gap:5px;margin-top:6px;">
            ${(drw.measurements || []).map(m => {
              const bInfo = getEffectiveCadBounds(drw);
              const dLabel = formatDistanceLabel(measurePctDistanceMm(m.x1, m.y1, m.x2, m.y2, drw), bInfo.calibrated);
              return `
                <div class="mini-item-row">
                  <span>📏 ${escapeHtml(m.label ? `${m.label} · ` : '')}<strong>${escapeHtml(dLabel)}</strong></span>
                  <div style="display:flex;gap:4px;">
                    <button type="button" class="btn btn-soft btn-xs" data-pick-calib="${escapeHtml(m.id)}">보정</button>
                    <button type="button" class="btn btn-danger-soft btn-xs" data-del-measure="${escapeHtml(m.id)}">삭제</button>
                  </div>
                </div>
              `;
            }).join('') || '<div class="field-hint">상단 [거리 측정] 도구로 두 점을 클릭하면 길이가 기록됩니다.</div>'}
          </div>
        </div>
      `;
    }

    const photos = eq ? this.getEquipmentPhotos(eq) : [];
    return `
      <div class="section-title">
        <span>${eq ? escapeHtml(eq.name) : escapeHtml(pin.label || '현장 메모 핀')}</span>
        <button type="button" class="btn btn-secondary btn-xs" id="btnClosePinInspector">도면 정보</button>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
        ${eq ? `<span class="equip-code">${escapeHtml(eq.id)}</span>` : '<span class="badge badge-gray">현장 메모</span>'}
        <span class="badge ${pin.verified ? 'badge-ok' : 'badge-warn'}">${pin.verified ? '✓ 현장 실측 확인 완료' : '? 도면 기준 미확인'}</span>
        <span class="badge badge-gray">좌표 ${Math.round(pin.x)}%, ${Math.round(pin.y)}%</span>
      </div>

      <label class="check-row" style="margin-bottom:10px;">
        <input type="checkbox" id="chkPinVerified" ${pin.verified ? 'checked' : ''}>
        <span><strong>현장 실측 확인 완료</strong> (실제 위치와 장비 존재 확인됨)</span>
      </label>

      ${!eq ? `
        <div class="field" style="margin-bottom:8px;">
          <label>메모 제목</label>
          <input id="inpPinLabel" class="input" value="${escapeHtml(pin.label || '')}">
        </div>
      ` : `
        <div class="drive-status-box" style="margin-bottom:10px;">
          <div><strong>위치:</strong> ${escapeHtml(eq.location || `${eq.building} ${eq.floor}`)}</div>
          <div><strong>규격·제조사:</strong> ${escapeHtml(eq.capacity || '-')} / ${escapeHtml(eq.maker || '-')} ${escapeHtml(eq.model || '')}</div>
        </div>
      `}

      <div class="field" style="margin-bottom:10px;">
        <label>현장 위치 메모 (실무자용 안내)</label>
        <div style="display:flex;gap:6px;">
          <input id="inpPinNote" class="input" value="${escapeHtml(pin.note || '')}" placeholder="예: 출입구 좌측 벽면, 메인 밸브 옆">
          <button type="button" class="btn btn-primary btn-sm" id="btnSavePinNote">저장</button>
        </div>
      </div>

      ${eq ? `
        <div style="margin-bottom:12px;">
          <div class="section-title" style="font-size:13.5px;margin-bottom:8px;">
            <span>현장 사진 갤러리 (${photos.length}장)</span>
            <div style="display:flex;gap:6px;">
              <label class="btn btn-soft btn-xs" style="cursor:pointer;">
                <span>카메라</span>
                <input type="file" id="pinPhotoCamera" accept="image/*" capture="environment" style="display:none;">
              </label>
              <label class="btn btn-secondary btn-xs" style="cursor:pointer;">
                <span>갤러리 여러장</span>
                <input type="file" id="pinPhotoGallery" accept="image/*" multiple style="display:none;">
              </label>
            </div>
          </div>
          ${photos.length ? `
            <div class="photo-gallery-grid">
              ${photos.map(ph => `
                <div class="photo-thumb-card">
                  <img src="${ph.dataUrl}" class="photo-thumb-img" data-lightbox-src="${ph.dataUrl}" alt="${escapeHtml(ph.caption || '현장사진')}">
                  <div class="photo-thumb-foot">
                    <span class="photo-thumb-cap">${escapeHtml(ph.caption || '현장사진')}</span>
                    ${!ph.isPrimary ? `<button type="button" class="photo-thumb-del" data-del-pin-photo="${escapeHtml(ph.id)}" title="삭제">&times;</button>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `<div class="field-hint">장비 전경·명판·주변 배관 사진을 여러 장 올려두면 도면과 함께 현장을 즉시 파악할 수 있습니다.</div>`}
        </div>

        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
          <button type="button" class="btn btn-soft btn-xs" id="btnPinGoDetail">장비 상세·이력</button>
          <button type="button" class="btn btn-secondary btn-xs" id="btnPinGoForm1">개별 현황표</button>
          <button type="button" class="btn btn-secondary btn-xs" id="btnPinGoForm2">개별 점검표</button>
        </div>
      ` : ''}

      <div style="display:flex;justify-content:flex-end;border-top:1px solid var(--border);padding-top:10px;">
        <button type="button" class="btn btn-danger-soft btn-xs" id="btnRemovePin">도면에서 이 핀 제거</button>
      </div>
    `;
  }

  bindMapTopBarOnly(pane) {
    const mapBldSel = document.getElementById('mapBuildingFilter');
    if (mapBldSel) {
      mapBldSel.addEventListener('change', () => {
        this.mapBuildingFilter = mapBldSel.value;
        this.selectedDrawingId = null;
        this.selectedPinId = null;
        this.resetViewport();
        this.render();
      });
    }

    const goExtract = document.getElementById('btnGoExtractTab');
    if (goExtract) goExtract.addEventListener('click', () => this.setSubTab('extract'));

    const directBaseInput = document.getElementById('directBasePlanInput');
    if (directBaseInput) {
      directBaseInput.addEventListener('change', async ev => {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        ev.target.value = '';
        try {
          const db = this.getDB();
          if (!Array.isArray(db.drawings)) db.drawings = [];
          const targetBld = this.getMapTargetBuilding(file.name);
          ensureBuildingInSite(db, targetBld);
          const meta = inferDrawingMetadata(file.name, '', (db.buildings || []).map(b => b.name));
          let baseImageUrl = '';
          let cadBounds = null;
          let cadLayerImages = null;
          let autoEnableAnnot = false;
          let pdfPageNote = '';
          if (isCadFileName(file.name)) {
            this.showToast(`"${file.name}" 기반 도면(CAD)을 변환 중입니다...`);
            const parsed = await parseCadFile(file);
            const cleanLayers = new Set(parsed.layers.filter(l => l.category !== 'annotation' && !l.off && !l.frozen).map(l => l.rawName));
            const useLayers = cleanLayers.size ? cleanLayers : parsed.defaultEnabledLayers;
            const rendered = renderCadToCanvasData(parsed, useLayers, { smartFit: true, showTexts: true, monochromeWalls: false });
            baseImageUrl = rendered.dataUrl;
            cadBounds = rendered.cadBounds || null;
            try {
              const split = renderCadCategoryLayers(parsed, useLayers, { smartFit: true, showTexts: true });
              cadLayerImages = split.layers;
              cadBounds = split.cadBounds || cadBounds;
              if (split.counts && split.counts.arch === 0 && split.counts.equip === 0 && split.counts.annotation > 0) {
                autoEnableAnnot = true;
              }
            } catch (_) {}
          } else {
            if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
              this.showToast(`"${file.name}" PDF 기반 도면을 고해상도 이미지로 변환 중입니다...`);
            }
            const doc = await readDocumentOrImageFile(file, 2000, 0.88, 1);
            baseImageUrl = isRenderableImageUrl(doc.previewImageUrl) ? doc.previewImageUrl : '';
            if (!baseImageUrl) {
              throw new Error('도면 이미지를 렌더링하지 못했습니다. 암호화된 PDF이거나 손상된 파일인지 확인해 주세요.');
            }
            if (doc.isPdf && doc.pageCount > 1) {
              pdfPageNote = ` (PDF ${doc.pageCount}쪽 중 1쪽 반영 · 다른 페이지는 [도면 일괄 업로드]에서 선택/분할 가능)`;
            }
          }
          const newDrw = {
            id: 'drw_base_' + Date.now(),
            building: targetBld,
            drawingRole: 'base_plan',
            drawingNo: meta.drawingNo || '',
            title: meta.drawingTitle || file.name.replace(/\.[^.]+$/, ''),
            floor: meta.floor !== '전체' ? meta.floor : 'B1',
            drawingType: meta.drawingType || '평면도',
            systemDomain: meta.systemDomain || '종합',
            sourceFileName: file.name,
            baseImageUrl,
            cadBounds,
            scaleMmPerSvgUnit: null,
            cadLayerImages,
            layerVis: { bg: true, cadArch: true, cadEquip: true, cadAnnot: autoEnableAnnot, rooms: true, pipes: true, pins: true, dims: true, grid: true },
            viewMode: 'original',
            summary: `[${targetBld}] 기반 도면(준공도면)으로 등록됨 · [+ 장비 핀]으로 설비를 배치하고 현장 사진을 연동해 현황 도면으로 업데이트하세요.`,
            rooms: [],
            pipes: [],
            pins: [],
            measurements: [],
            updatedAt: new Date().toISOString()
          };
          db.drawings.unshift(newDrw);
          this.selectedDrawingId = newDrw.id;
          this.selectedPinId = null;
          this.resetViewport();
          await this.persistDB();
          this.showToast(`[${targetBld}] 기반 도면 "${newDrw.title}"을 등록했습니다.${pdfPageNote}`);
          this.render();
        } catch (err) {
          this.showToast(`기반 도면 등록 실패: ${err && err.message ? err.message : '파일을 읽지 못했습니다.'}`);
        }
      });
    }

    const bundleImport = document.getElementById('cadBundleImportInput');
    if (bundleImport) {
      bundleImport.addEventListener('change', async ev => {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        ev.target.value = '';
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const db = this.getDB();
          const targetBld = this.getMapTargetBuilding(file.name);
          const res = importCadSyncBundle(parsed, db, this.generateNextCode, { defaultBuilding: targetBld });
          ensureBuildingInSite(db, res.drawing.building || targetBld);
          (db.equipments || []).forEach(e => ensureBuildingInSite(db, e.building));
          this.selectedDrawingId = res.drawing.id;
          this.selectedPinId = (res.drawing.pins && res.drawing.pins[0]) ? res.drawing.pins[0].id : null;
          this.resetViewport();
          await this.persistDB();
          this.syncFacilityMetaFromBuilding();
          this.showToast(res.summary);
          this.render();
        } catch (err) {
          this.showToast(`AutoCAD 패키지 가져오기 실패: ${err && err.message ? err.message : '파일 형식을 확인해 주세요.'}`);
        }
      });
    }

    const newBlank = document.getElementById('btnNewBlankDrawing');
    if (newBlank) {
      newBlank.addEventListener('click', async () => {
        const db = this.getDB();
        if (!db.drawings) db.drawings = [];
        const targetBld = this.getMapTargetBuilding();
        ensureBuildingInSite(db, targetBld);
        const newDrw = {
          id: 'drw_' + Date.now(),
          building: targetBld,
          drawingRole: 'as_built',
          title: `${targetBld} 기계실 현황 도면 #${db.drawings.length + 1}`,
          floor: 'B1',
          drawingType: '평면도',
          sourceFileName: '',
          baseImageUrl: '',
          viewMode: 'reconstructed',
          summary: `[${targetBld}] 직접 작성 중인 실무자 현황 도면`,
          rooms: [{ id: 'rm_' + Date.now(), name: 'B1 기계실', x: 6, y: 10, w: 88, h: 78, color: '#eff6ff' }],
          pipes: [],
          pins: [],
          measurements: [],
          updatedAt: new Date().toISOString()
        };
        db.drawings.unshift(newDrw);
        this.selectedDrawingId = newDrw.id;
        this.selectedPinId = null;
        this.resetViewport();
        await this.persistDB();
        this.showToast(`[${targetBld}] 새 빈 현황 도면을 만들었습니다.`);
        this.render();
      });
    }
  }

  bindAsBuiltMapEvents(pane, drw) {
    this.bindMapTopBarOnly(pane);

    const drwSel = document.getElementById('selectActiveDrawing');
    if (drwSel) {
      drwSel.addEventListener('change', () => {
        this.selectedDrawingId = drwSel.value;
        this.selectedPinId = null;
        this.pipeStartPt = null;
        this.measureStartPt = null;
        this.calibratingMeasureId = null;
        this.resetViewport();
        this.render();
      });
    }

    // Role quick switch & Promote to As-Built
    const btnPromote = document.getElementById('btnPromoteToAsBuilt');
    if (btnPromote) {
      btnPromote.addEventListener('click', async () => {
        drw.drawingRole = 'as_built';
        drw.updatedAt = new Date().toISOString();
        await this.persistDB();
        this.showToast(`"${drw.title}" 도면을 [실측 현황 도면]으로 전환했습니다.`);
        this.render();
      });
    }
    const quickRoleSel = document.getElementById('quickDrwRoleSelect');
    if (quickRoleSel) {
      quickRoleSel.addEventListener('change', async () => {
        drw.drawingRole = quickRoleSel.value;
        drw.updatedAt = new Date().toISOString();
        await this.persistDB();
        const rInfo = DRAWING_ROLES[drw.drawingRole] || DRAWING_ROLES.as_built;
        this.showToast(`도면 성격을 [${rInfo.label}]으로 변경했습니다.`);
        this.render();
      });
    }

    // DXF / AutoCAD Script / CAD Sync Bundle Exporters
    const safeFileBase = (drw.title || '현황도면').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 36);
    const btnExportDxf = document.getElementById('btnExportDxf');
    if (btnExportDxf) {
      btnExportDxf.addEventListener('click', () => {
        try {
          const dxfText = exportDrawingToDxf(drw, this.getDB());
          triggerDownload(
            new Blob([dxfText], { type: 'application/dxf;charset=utf-8' }),
            `반희_${safeFileBase}_${dateISO(0)}.dxf`
          );
          this.showToast('AutoCAD 호환 DXF 파일을 내보냈습니다. (AutoCAD 2020에서 바로 열 수 있습니다)');
        } catch (err) {
          this.showToast(`DXF 내보내기 오류: ${err && err.message ? err.message : err}`);
        }
      });
    }

    const btnExportScr = document.getElementById('btnExportScr');
    if (btnExportScr) {
      btnExportScr.addEventListener('click', () => {
        const scrText = exportAutoCadOverlayScript(drw, this.getDB());
        triggerDownload(
          new Blob([scrText], { type: 'text/plain;charset=utf-8' }),
          `반희_${safeFileBase}_AutoCAD패치.scr`
        );
        this.showToast('AutoCAD 패치 스크립트(.scr)를 저장했습니다. AutoCAD에서 SCRIPT 명령으로 적용하세요.');
      });
    }

    const btnExportBundle = document.getElementById('btnExportCadBundle');
    if (btnExportBundle) {
      btnExportBundle.addEventListener('click', () => {
        const bundle = buildCadSyncBundle(drw, this.getDB());
        triggerDownload(
          new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' }),
          `banhee_cad_bundle_${safeFileBase}_${dateISO(0)}.json`
        );
        this.showToast('AutoCAD 연동 패키지(.json)를 내보냈습니다.');
      });
    }

    const handleReplaceBackground = async ev => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      ev.target.value = '';
      try {
        if (isCadFileName(file.name)) {
          this.showToast(`"${file.name}" CAD 도면을 해독 중입니다...`);
          const parsed = await parseCadFile(file);
          const cleanLayers = new Set(parsed.layers.filter(l => l.category !== 'annotation' && !l.off && !l.frozen).map(l => l.rawName));
          const useLayers = cleanLayers.size ? cleanLayers : parsed.defaultEnabledLayers;
          const rendered = renderCadToCanvasData(parsed, useLayers, { smartFit: true, showTexts: true, monochromeWalls: false });
          drw.baseImageUrl = rendered.dataUrl;
          drw.cadBounds = rendered.cadBounds || null;
          try {
            const split = renderCadCategoryLayers(parsed, useLayers, { smartFit: true, showTexts: true });
            drw.cadLayerImages = split.layers;
            drw.cadBounds = split.cadBounds || drw.cadBounds;
            if (split.counts && split.counts.arch === 0 && split.counts.equip === 0 && split.counts.annotation > 0) {
              if (!drw.layerVis) drw.layerVis = this.getLayerVis(drw);
              drw.layerVis.cadAnnot = true;
            }
          } catch (_) {}
          drw.sourceFileName = file.name;
        } else {
          if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
            this.showToast(`"${file.name}" PDF 도면을 고해상도 이미지로 변환 중입니다...`);
          }
          const doc = await readDocumentOrImageFile(file, 2000, 0.88, 1);
          if (!isRenderableImageUrl(doc.previewImageUrl)) {
            throw new Error('도면 이미지를 생성하지 못했습니다. 파일 형식을 확인해 주세요.');
          }
          drw.baseImageUrl = doc.previewImageUrl;
          drw.cadLayerImages = null;
          drw.sourceFileName = file.name;
        }
        if (drw.viewMode === 'reconstructed') drw.viewMode = (drw.rooms && drw.rooms.length) ? 'hybrid' : 'original';
        if (!drw.layerVis) drw.layerVis = this.getLayerVis(drw);
        drw.layerVis.bg = true;
        drw.updatedAt = new Date().toISOString();
        await this.persistDB();
        this.showToast('기반 도면 배경 이미지를 갱신했습니다.');
        this.render();
      } catch (err) {
        this.showToast(`도면 배경 변경 실패: ${err && err.message ? err.message : '파일을 읽지 못했습니다.'}`);
      }
    };
    const replaceInput = document.getElementById('replaceBaseImgInput');
    if (replaceInput) replaceInput.addEventListener('change', handleReplaceBackground);
    const inlineAttachInput = document.getElementById('inlineAttachBgInput');
    if (inlineAttachInput) inlineAttachInput.addEventListener('change', handleReplaceBackground);

    const btnPrint = document.getElementById('btnPrintAsBuilt');
    if (btnPrint) {
      btnPrint.addEventListener('click', () => {
        const prevZoom = this.viewZoom, prevX = this.viewPanX, prevY = this.viewPanY;
        this.resetViewport();
        const svgEl = document.getElementById('asBuiltSvg');
        if (svgEl) this.applyViewBoxLive(svgEl);
        document.body.classList.add('print-asbuilt');
        window.print();
        setTimeout(() => {
          document.body.classList.remove('print-asbuilt');
          this.viewZoom = prevZoom; this.viewPanX = prevX; this.viewPanY = prevY;
          const s2 = document.getElementById('asBuiltSvg');
          if (s2) this.applyViewBoxLive(s2);
        }, 500);
      });
    }

    const btnDelDrw = document.getElementById('btnDeleteDrawing');
    if (btnDelDrw) {
      btnDelDrw.addEventListener('click', () => {
        this.openConfirm({
          title: '현황 도면 삭제',
          desc: `"${drw.title}" 도면을 삭제할까요? (등록된 장비 데이터는 삭제되지 않고 도면 배치만 삭제됩니다)`,
          okText: '도면 삭제',
          onOk: async () => {
            const db = this.getDB();
            db.drawings = db.drawings.filter(d => d.id !== drw.id);
            this.selectedDrawingId = db.drawings[0] ? db.drawings[0].id : null;
            this.selectedPinId = null;
            this.resetViewport();
            await this.persistDB();
            this.showToast('도면을 삭제했습니다.');
            this.render();
          }
        });
      });
    }

    pane.querySelectorAll('[data-map-view]').forEach(btn => {
      btn.addEventListener('click', async () => {
        drw.viewMode = btn.dataset.mapView;
        await this.persistDB();
        this.render();
      });
    });

    pane.querySelectorAll('[data-map-tool]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.mapTool = btn.dataset.mapTool;
        this.pipeStartPt = null;
        this.measureStartPt = null;
        this.render();
      });
    });

    // Real-time Layer Toggles
    pane.querySelectorAll('[data-layer-toggle]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.layerToggle;
        const vis = this.getLayerVis(drw);
        vis[key] = !vis[key];
        drw.layerVis = vis;
        await this.persistDB();
        this.render();
      });
    });

    // Scale Calibration & Clear Measurements
    const btnApplyCalib = document.getElementById('btnApplyScaleCalib');
    if (btnApplyCalib) {
      btnApplyCalib.addEventListener('click', async () => {
        const mId = btnApplyCalib.dataset.calibId;
        const m = (drw.measurements || []).find(x => x.id === mId);
        const meters = parseFloat(document.getElementById('inpCalibRealMeters').value);
        if (!m || !Number.isFinite(meters) || meters <= 0) {
          this.showToast('실제 길이(m)를 0보다 큰 숫자로 입력해 주세요.');
          return;
        }
        const mmPerSvg = computeCalibratedScaleMmPerSvg(m.x1, m.y1, m.x2, m.y2, meters);
        if (!mmPerSvg) {
          this.showToast('측정선 길이가 너무 짧아 보정할 수 없습니다.');
          return;
        }
        drw.scaleMmPerSvgUnit = mmPerSvg;
        drw.cadBounds = null;
        drw.updatedAt = new Date().toISOString();
        await this.persistDB();
        this.showToast(`도면 축척을 보정했습니다! (기준선 = ${meters}m, 폭 ${(SVG_W * mmPerSvg / 1000).toFixed(1)}m)`);
        this.render();
      });
    }

    const btnClearMeasures = document.getElementById('btnClearMeasurements');
    if (btnClearMeasures) {
      btnClearMeasures.addEventListener('click', async () => {
        drw.measurements = [];
        this.measureStartPt = null;
        this.calibratingMeasureId = null;
        await this.persistDB();
        this.showToast('모든 거리 측정선을 지웠습니다.');
        this.render();
      });
    }

    // Zoom Buttons
    const svg = document.getElementById('asBuiltSvg');
    const zoomAtCenter = factor => {
      if (!svg) return;
      const oldVw = SVG_W / this.viewZoom;
      const oldVh = SVG_H / this.viewZoom;
      const cx = this.viewPanX + oldVw / 2;
      const cy = this.viewPanY + oldVh / 2;
      this.viewZoom = Math.max(0.6, Math.min(6, this.viewZoom * factor));
      const newVw = SVG_W / this.viewZoom;
      const newVh = SVG_H / this.viewZoom;
      this.viewPanX = cx - newVw / 2;
      this.viewPanY = cy - newVh / 2;
      this.applyViewBoxLive(svg);
    };
    const btnZoomIn = document.getElementById('btnZoomIn');
    const btnZoomOut = document.getElementById('btnZoomOut');
    const btnZoomReset = document.getElementById('btnZoomReset');
    if (btnZoomIn) btnZoomIn.addEventListener('click', () => zoomAtCenter(1.25));
    if (btnZoomOut) btnZoomOut.addEventListener('click', () => zoomAtCenter(0.8));
    if (btnZoomReset) btnZoomReset.addEventListener('click', () => { this.resetViewport(); this.applyViewBoxLive(svg); });

    // SVG Interactions (Zoom, Pan, Pinch, Measure, Click to Add, Pointer Drag to Move Pins)
    if (svg) {
      const clientToSvgUnits = (clientX, clientY) => {
        const ctm = svg.getScreenCTM && svg.getScreenCTM();
        if (ctm && svg.createSVGPoint) {
          const pt = svg.createSVGPoint();
          pt.x = clientX;
          pt.y = clientY;
          const res = pt.matrixTransform(ctm.inverse());
          return { x: res.x, y: res.y };
        }
        const rect = svg.getBoundingClientRect();
        const vw = SVG_W / this.viewZoom;
        const vh = SVG_H / this.viewZoom;
        return {
          x: this.viewPanX + ((clientX - rect.left) / Math.max(1, rect.width)) * vw,
          y: this.viewPanY + ((clientY - rect.top) / Math.max(1, rect.height)) * vh
        };
      };

      const getPctCoords = ev => {
        const u = clientToSvgUnits(ev.clientX, ev.clientY);
        return {
          x: Math.max(1, Math.min(99, Math.round((u.x / SVG_W) * 1000) / 10)),
          y: Math.max(1, Math.min(99, Math.round((u.y / SVG_H) * 1000) / 10))
        };
      };

      // Mouse Wheel Zoom (cursor-centered)
      svg.addEventListener('wheel', ev => {
        ev.preventDefault();
        const cursor = clientToSvgUnits(ev.clientX, ev.clientY);
        const factor = ev.deltaY < 0 ? 1.15 : (1 / 1.15);
        const prevZoom = this.viewZoom;
        this.viewZoom = Math.max(0.6, Math.min(6, prevZoom * factor));
        const ratio = prevZoom / this.viewZoom;
        this.viewPanX = cursor.x - (cursor.x - this.viewPanX) * ratio;
        this.viewPanY = cursor.y - (cursor.y - this.viewPanY) * ratio;
        this.applyViewBoxLive(svg);
      }, { passive: false });

      // Touch Pinch-Zoom & 2-Finger Pan
      svg.addEventListener('touchstart', ev => {
        if (ev.touches.length === 2) {
          ev.preventDefault();
          const [t1, t2] = [ev.touches[0], ev.touches[1]];
          const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
          const midX = (t1.clientX + t2.clientX) / 2;
          const midY = (t1.clientY + t2.clientY) / 2;
          this.pinchState = {
            startDist: Math.max(10, dist),
            startZoom: this.viewZoom,
            startPanX: this.viewPanX,
            startPanY: this.viewPanY,
            startMidClient: { x: midX, y: midY },
            startMidSvg: clientToSvgUnits(midX, midY)
          };
        }
      }, { passive: false });

      svg.addEventListener('touchmove', ev => {
        if (ev.touches.length === 2 && this.pinchState) {
          ev.preventDefault();
          const [t1, t2] = [ev.touches[0], ev.touches[1]];
          const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
          const midX = (t1.clientX + t2.clientX) / 2;
          const midY = (t1.clientY + t2.clientY) / 2;
          const rect = svg.getBoundingClientRect();
          const nextZoom = Math.max(0.6, Math.min(6, this.pinchState.startZoom * (dist / this.pinchState.startDist)));
          this.viewZoom = nextZoom;
          const vw = SVG_W / nextZoom;
          const vh = SVG_H / nextZoom;
          const fracX = (midX - rect.left) / Math.max(1, rect.width);
          const fracY = (midY - rect.top) / Math.max(1, rect.height);
          this.viewPanX = this.pinchState.startMidSvg.x - fracX * vw;
          this.viewPanY = this.pinchState.startMidSvg.y - fracY * vh;
          this.applyViewBoxLive(svg);
        }
      }, { passive: false });

      svg.addEventListener('touchend', ev => {
        if (ev.touches.length < 2) this.pinchState = null;
      });

      // Stage Pan (in 'pan' tool OR middle-mouse drag in any tool)
      svg.addEventListener('pointerdown', ev => {
        if (this.pinchState) return;
        const isPanTrigger = (this.mapTool === 'pan') || (ev.button === 1);
        if (!isPanTrigger) return;
        ev.preventDefault();
        this.panningState = {
          pointerId: ev.pointerId,
          startClientX: ev.clientX,
          startClientY: ev.clientY,
          startPanX: this.viewPanX,
          startPanY: this.viewPanY
        };
        if (svg.setPointerCapture) {
          try { svg.setPointerCapture(ev.pointerId); } catch (_) {}
        }
      });

      svg.addEventListener('pointermove', ev => {
        if (this.panningState) {
          const rect = svg.getBoundingClientRect();
          const vw = SVG_W / this.viewZoom;
          const vh = SVG_H / this.viewZoom;
          const dxSvg = ((ev.clientX - this.panningState.startClientX) / Math.max(1, rect.width)) * vw;
          const dySvg = ((ev.clientY - this.panningState.startClientY) / Math.max(1, rect.height)) * vh;
          this.viewPanX = this.panningState.startPanX - dxSvg;
          this.viewPanY = this.panningState.startPanY - dySvg;
          this.applyViewBoxLive(svg);
          return;
        }
        // Live measure preview line
        if (this.mapTool === 'measure' && this.measureStartPt) {
          const pt = getPctCoords(ev);
          const line = document.getElementById('measurePreviewLine');
          const txt = document.getElementById('measurePreviewText');
          if (line && txt) {
            const x1 = (this.measureStartPt.x / 100) * SVG_W;
            const y1 = (this.measureStartPt.y / 100) * SVG_H;
            const x2 = (pt.x / 100) * SVG_W;
            const y2 = (pt.y / 100) * SVG_H;
            line.setAttribute('x2', x2);
            line.setAttribute('y2', y2);
            txt.setAttribute('x', (x1 + x2) / 2);
            txt.setAttribute('y', (y1 + y2) / 2 - 10);
            const distMm = measurePctDistanceMm(this.measureStartPt.x, this.measureStartPt.y, pt.x, pt.y, drw);
            txt.textContent = formatDistanceLabel(distMm, getEffectiveCadBounds(drw).calibrated);
          }
        }
      });

      svg.addEventListener('pointerup', () => { this.panningState = null; });
      svg.addEventListener('pointercancel', () => { this.panningState = null; });

      // Pin select & drag
      svg.querySelectorAll('[data-pin-id]').forEach(pinEl => {
        pinEl.addEventListener('pointerdown', ev => {
          if (this.mapTool !== 'select' || ev.button === 1) return;
          ev.stopPropagation();
          const pinId = pinEl.dataset.pinId;
          const pin = (drw.pins || []).find(p => p.id === pinId);
          if (!pin) return;
          this.selectedPinId = pinId;
          const startPct = getPctCoords(ev);
          this.draggingPin = {
            pin,
            startX: ev.clientX,
            startY: ev.clientY,
            startPct,
            origX: pin.x,
            origY: pin.y,
            moved: false
          };
          if (pinEl.setPointerCapture) {
            try { pinEl.setPointerCapture(ev.pointerId); } catch (_) {}
          }
        });

        pinEl.addEventListener('pointermove', ev => {
          if (!this.draggingPin || this.draggingPin.pin.id !== pinEl.dataset.pinId) return;
          const dx = Math.abs(ev.clientX - this.draggingPin.startX);
          const dy = Math.abs(ev.clientY - this.draggingPin.startY);
          if (dx > 4 || dy > 4) this.draggingPin.moved = true;
          if (!this.draggingPin.moved) return;
          ev.preventDefault();
          const pt = getPctCoords(ev);
          const nextX = Math.max(2, Math.min(98, this.draggingPin.origX + (pt.x - this.draggingPin.startPct.x)));
          const nextY = Math.max(3, Math.min(97, this.draggingPin.origY + (pt.y - this.draggingPin.startPct.y)));
          const tx = ((nextX - this.draggingPin.origX) / 100) * SVG_W;
          const ty = ((nextY - this.draggingPin.origY) / 100) * SVG_H;
          pinEl.setAttribute('transform', `translate(${tx}, ${ty})`);
        });

        pinEl.addEventListener('pointerup', async ev => {
          if (!this.draggingPin || this.draggingPin.pin.id !== pinEl.dataset.pinId) return;
          const drag = this.draggingPin;
          this.draggingPin = null;
          if (drag.moved) {
            const pt = getPctCoords(ev);
            drag.pin.x = Math.round(Math.max(2, Math.min(98, drag.origX + (pt.x - drag.startPct.x))) * 10) / 10;
            drag.pin.y = Math.round(Math.max(3, Math.min(97, drag.origY + (pt.y - drag.startPct.y))) * 10) / 10;
            drw.updatedAt = new Date().toISOString();
            await this.persistDB();
            this.showToast('장비 위치를 실제 도면에 반영했습니다.');
          }
          this.render();
        });

        pinEl.addEventListener('pointercancel', () => {
          if (this.draggingPin && this.draggingPin.pin.id === pinEl.dataset.pinId) {
            this.draggingPin = null;
            pinEl.removeAttribute('transform');
          }
        });
      });

      // Canvas click for adding pins / rooms / pipes / measuring distance
      svg.addEventListener('click', async ev => {
        if (this.mapTool === 'pan') return;
        if (ev.target.closest('[data-pin-id]') && this.mapTool === 'select') return;
        const pt = getPctCoords(ev);

        if (this.mapTool === 'measure') {
          if (!this.measureStartPt) {
            this.measureStartPt = pt;
            this.render();
          } else {
            const lblEl = document.getElementById('mapMeasureLabel');
            const label = lblEl ? lblEl.value.trim() : '';
            if (!Array.isArray(drw.measurements)) drw.measurements = [];
            const newM = {
              id: 'ms_' + Date.now(),
              label,
              x1: this.measureStartPt.x,
              y1: this.measureStartPt.y,
              x2: pt.x,
              y2: pt.y
            };
            drw.measurements.unshift(newM);
            this.calibratingMeasureId = newM.id;
            this.measureStartPt = null;
            drw.updatedAt = new Date().toISOString();
            await this.persistDB();
            const dStr = formatDistanceLabel(measurePctDistanceMm(newM.x1, newM.y1, newM.x2, newM.y2, drw), getEffectiveCadBounds(drw).calibrated);
            this.showToast(`거리 측정 완료: ${dStr}`);
            this.render();
          }
          return;
        }

        if (this.mapTool === 'add_equip') {
          const sel = document.getElementById('mapPickEquip');
          const eqId = sel ? sel.value : '';
          if (!eqId) { this.showToast('배치할 장비를 먼저 등록해 주세요.'); return; }
          const eq = this.getDB().equipments.find(e => e.id === eqId);
          if (!eq) return;
          const newPin = {
            id: 'pin_' + Date.now(),
            equipId: eq.id,
            label: eq.name,
            cat: eq.cat,
            x: pt.x,
            y: pt.y,
            verified: true,
            note: ''
          };
          if (!drw.pins) drw.pins = [];
          drw.pins.push(newPin);
          this.selectedPinId = newPin.id;
          this.mapTool = 'select';
          drw.updatedAt = new Date().toISOString();
          await this.persistDB();
          this.showToast(`${eq.name} 핀을 도면에 배치했습니다.`);
          this.render();
          return;
        }

        if (this.mapTool === 'add_memo') {
          const newPin = {
            id: 'pin_' + Date.now(),
            equipId: '',
            label: '현장 메모',
            cat: 'ETC',
            x: pt.x,
            y: pt.y,
            verified: true,
            note: '메인 차단밸브 / 주의 구역'
          };
          if (!drw.pins) drw.pins = [];
          drw.pins.push(newPin);
          this.selectedPinId = newPin.id;
          this.mapTool = 'select';
          drw.updatedAt = new Date().toISOString();
          await this.persistDB();
          this.showToast('현장 메모 핀을 추가했습니다. 우측에서 내용을 입력하세요.');
          this.render();
          return;
        }

        if (this.mapTool === 'add_room') {
          const name = (document.getElementById('mapNewRoomName').value || '구역').trim();
          const zone = document.getElementById('mapNewRoomZone').value;
          const w = Math.max(10, Math.min(90, Number(document.getElementById('mapNewRoomW').value) || 30));
          const h = Math.max(10, Math.min(90, Number(document.getElementById('mapNewRoomH').value) || 30));
          if (!drw.rooms) drw.rooms = [];
          drw.rooms.push({
            id: 'rm_' + Date.now(),
            name,
            x: Math.max(2, Math.min(98 - w, pt.x - w / 2)),
            y: Math.max(2, Math.min(98 - h, pt.y - h / 2)),
            w,
            h,
            color: ZONE_COLORS[zone] || '#eff6ff'
          });
          this.mapTool = 'select';
          drw.updatedAt = new Date().toISOString();
          await this.persistDB();
          this.showToast(`"${name}" 구역을 추가했습니다.`);
          this.render();
          return;
        }

        if (this.mapTool === 'add_pipe') {
          if (!this.pipeStartPt) {
            this.pipeStartPt = pt;
            this.render();
          } else {
            const system = document.getElementById('mapNewPipeSystem').value || '급수';
            const label = document.getElementById('mapNewPipeLabel').value.trim() || `${system} 배관`;
            if (!drw.pipes) drw.pipes = [];
            drw.pipes.push({
              id: 'pp_' + Date.now(),
              label,
              system,
              x1: this.pipeStartPt.x,
              y1: this.pipeStartPt.y,
              x2: pt.x,
              y2: pt.y
            });
            this.pipeStartPt = null;
            this.mapTool = 'select';
            drw.updatedAt = new Date().toISOString();
            await this.persistDB();
            this.showToast(`[${system}] 계통선을 추가했습니다.`);
            this.render();
          }
        }
      });
    }

    // Table row click -> select pin
    pane.querySelectorAll('[data-select-pin]').forEach(row => {
      row.addEventListener('click', () => {
        this.selectedPinId = row.dataset.selectPin;
        this.mapTool = 'select';
        this.render();
      });
    });

    // Inspector: Drawing meta / rooms / pipes / measurements
    const btnSaveDrwMeta = document.getElementById('btnSaveDrwMeta');
    if (btnSaveDrwMeta) {
      btnSaveDrwMeta.addEventListener('click', async () => {
        const bldEl = document.getElementById('editDrwBuilding');
        if (bldEl) {
          drw.building = bldEl.value.trim();
          if (drw.building) ensureBuildingInSite(this.getDB(), drw.building);
        }
        const roleEl = document.getElementById('editDrwRole');
        if (roleEl && DRAWING_ROLES[roleEl.value]) drw.drawingRole = roleEl.value;
        drw.title = document.getElementById('editDrwTitle').value.trim() || drw.title;
        drw.summary = document.getElementById('editDrwSummary').value.trim();
        drw.updatedAt = new Date().toISOString();
        await this.persistDB();
        this.syncFacilityMetaFromBuilding();
        this.showToast('도면 정보를 저장했습니다.');
        this.render();
      });
    }
    pane.querySelectorAll('[data-del-room]').forEach(btn => {
      btn.addEventListener('click', async () => {
        drw.rooms = (drw.rooms || []).filter(r => r.id !== btn.dataset.delRoom);
        await this.persistDB();
        this.render();
      });
    });
    pane.querySelectorAll('[data-del-pipe]').forEach(btn => {
      btn.addEventListener('click', async () => {
        drw.pipes = (drw.pipes || []).filter(p => p.id !== btn.dataset.delPipe);
        await this.persistDB();
        this.render();
      });
    });
    pane.querySelectorAll('[data-del-measure]').forEach(btn => {
      btn.addEventListener('click', async () => {
        drw.measurements = (drw.measurements || []).filter(m => m.id !== btn.dataset.delMeasure);
        if (this.calibratingMeasureId === btn.dataset.delMeasure) this.calibratingMeasureId = null;
        await this.persistDB();
        this.render();
      });
    });
    pane.querySelectorAll('[data-pick-calib]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.calibratingMeasureId = btn.dataset.pickCalib;
        this.mapTool = 'measure';
        this.render();
        setTimeout(() => {
          const inp = document.getElementById('inpCalibRealMeters');
          if (inp) inp.focus();
        }, 40);
      });
    });

    // Inspector: Selected pin actions
    const pin = (drw.pins || []).find(p => p.id === this.selectedPinId);
    if (pin) {
      const eq = pin.equipId ? this.getDB().equipments.find(e => e.id === pin.equipId) : null;
      document.getElementById('btnClosePinInspector').addEventListener('click', () => {
        this.selectedPinId = null;
        this.render();
      });
      document.getElementById('chkPinVerified').addEventListener('change', async ev => {
        pin.verified = ev.target.checked;
        drw.updatedAt = new Date().toISOString();
        await this.persistDB();
        this.showToast(pin.verified ? '현장 실측 확인 완료로 표시했습니다.' : '미확인 상태로 변경했습니다.');
        this.render();
      });
      document.getElementById('btnSavePinNote').addEventListener('click', async () => {
        const lblInp = document.getElementById('inpPinLabel');
        if (lblInp) pin.label = lblInp.value.trim() || '현장 메모';
        pin.note = document.getElementById('inpPinNote').value.trim();
        drw.updatedAt = new Date().toISOString();
        await this.persistDB();
        this.showToast('위치 메모를 저장했습니다.');
        this.render();
      });
      document.getElementById('btnRemovePin').addEventListener('click', async () => {
        drw.pins = (drw.pins || []).filter(p => p.id !== pin.id);
        this.selectedPinId = null;
        await this.persistDB();
        this.showToast('도면에서 핀을 제거했습니다.');
        this.render();
      });

      if (eq) {
        const handleMultiPhotoUpload = async ev => {
          const files = Array.from(ev.target.files || []);
          if (!files.length) return;
          ev.target.value = '';
          if (!Array.isArray(eq.photos)) eq.photos = [];
          let added = 0;
          for (const f of files) {
            try {
              const dataUrl = await compressImageFile(f, 960, 0.75);
              eq.photos.unshift({
                id: 'ph_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                caption: f.name.replace(/\.[^.]+$/, '').slice(0, 18) || '현장사진',
                takenAt: dateISO(0),
                dataUrl
              });
              added++;
            } catch (_) {}
          }
          if (added > 0) {
            pin.verified = true;
            await this.persistDB();
            this.showToast(`현장 사진 ${added}장을 추가하고 현장 확인 완료로 갱신했습니다.`);
            this.render();
          }
        };
        document.getElementById('pinPhotoCamera').addEventListener('change', handleMultiPhotoUpload);
        document.getElementById('pinPhotoGallery').addEventListener('change', handleMultiPhotoUpload);

        pane.querySelectorAll('[data-del-pin-photo]').forEach(btn => {
          btn.addEventListener('click', async ev => {
            ev.stopPropagation();
            eq.photos = (eq.photos || []).filter(ph => ph.id !== btn.dataset.delPinPhoto);
            await this.persistDB();
            this.showToast('사진을 삭제했습니다.');
            this.render();
          });
        });

        pane.querySelectorAll('[data-lightbox-src]').forEach(img => {
          img.addEventListener('click', () => {
            this.lightboxUrl = img.dataset.lightboxSrc;
            this.render();
          });
        });

        document.getElementById('btnPinGoDetail').addEventListener('click', () => this.openEquipmentDetail(eq.id));
        document.getElementById('btnPinGoForm1').addEventListener('click', () => this.openEquipmentReport('inventory', eq.id));
        document.getElementById('btnPinGoForm2').addEventListener('click', () => this.openEquipmentReport('checklist', eq.id));
      }
    }

    const lbModal = document.getElementById('photoLightboxModal');
    if (lbModal) {
      const closeLb = () => { this.lightboxUrl = ''; this.render(); };
      document.getElementById('btnCloseLightbox').addEventListener('click', closeLb);
      lbModal.addEventListener('click', ev => { if (ev.target.id === 'photoLightboxModal') closeLb(); });
    }
  }
}
