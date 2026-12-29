// 모바일·PC 공용 표 가로 드래그 스크롤, 좌우 탐색 바(슬라이더+버튼), A4 서식 화면 맞춤/확대 컨트롤러

const INTERACTIVE_SELECTOR = 'input, textarea, select, button, a, label, [contenteditable="true"], .f2-cell-btn, .f1-check-chip, .spec-check-pill';

/**
 * 단일 가로 스크롤 컨테이너에 마우스 드래그 스크롤 + 좌우 탐색 바(◀ 슬라이더 ▶) + 끝단 그림자 상태를 연결합니다.
 */
function attachTableScrollEnhancer(wrap) {
  if (!wrap || wrap.dataset.tblUxBound === '1') return;
  wrap.dataset.tblUxBound = '1';
  wrap.classList.add('tbl-drag-container');

  // 상단 좌우 탐색 바 (오버플로우가 있을 때만 표시, 인쇄 시 자동 숨김)
  const bar = document.createElement('div');
  bar.className = 'tbl-drag-bar no-print';
  bar.setAttribute('aria-label', '표 좌우 이동 도구');
  bar.innerHTML = `
    <span class="tbl-drag-hint">↔ 좌우 드래그</span>
    <button type="button" class="tbl-pan-btn" data-pan="-1" aria-label="왼쪽으로 이동">◀</button>
    <input type="range" class="tbl-pan-slider" min="0" max="1000" value="0" aria-label="표 좌우 스크롤 위치">
    <button type="button" class="tbl-pan-btn" data-pan="1" aria-label="오른쪽으로 이동">▶</button>
  `;
  if (wrap.parentNode) {
    wrap.parentNode.insertBefore(bar, wrap);
  }
  wrap._tblDragBar = bar;

  const slider = bar.querySelector('.tbl-pan-slider');
  const btnPrev = bar.querySelector('[data-pan="-1"]');
  const btnNext = bar.querySelector('[data-pan="1"]');
  let syncingFromSlider = false;

  const updateState = () => {
    const maxScroll = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
    const hasOverflow = maxScroll > 6;
    bar.style.display = hasOverflow ? 'flex' : 'none';
    wrap.classList.toggle('is-scrollable', hasOverflow);
    if (!hasOverflow) {
      wrap.classList.remove('has-scroll-left', 'has-scroll-right');
      return;
    }
    const left = wrap.scrollLeft;
    wrap.classList.toggle('has-scroll-left', left > 4);
    wrap.classList.toggle('has-scroll-right', left < maxScroll - 4);
    if (!syncingFromSlider) {
      slider.value = String(Math.round((left / maxScroll) * 1000));
    }
    btnPrev.disabled = left <= 2;
    btnNext.disabled = left >= maxScroll - 2;
  };
  wrap._tblUpdateState = updateState;

  slider.addEventListener('input', () => {
    const maxScroll = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
    if (maxScroll <= 0) return;
    syncingFromSlider = true;
    wrap.scrollLeft = (Number(slider.value) / 1000) * maxScroll;
    syncingFromSlider = false;
    updateState();
  });

  const panBy = dir => {
    const step = Math.max(120, Math.round(wrap.clientWidth * 0.65));
    try {
      wrap.scrollBy({ left: dir * step, behavior: 'smooth' });
    } catch (_) {
      wrap.scrollLeft += dir * step;
    }
  };
  btnPrev.addEventListener('click', () => panBy(-1));
  btnNext.addEventListener('click', () => panBy(1));

  wrap.addEventListener('scroll', updateState, { passive: true });

  // 마우스 드래그로 표 좌우 이동 (터치는 브라우저 네이티브 관성 스크롤 + 상단 슬라이더 활용)
  let dragging = false;
  let moved = false;
  let startX = 0;
  let startScroll = 0;

  wrap.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'mouse' || ev.button !== 0) return;
    if (ev.target && ev.target.closest && ev.target.closest(INTERACTIVE_SELECTOR)) return;
    if (wrap.scrollWidth <= wrap.clientWidth + 6) return;
    dragging = true;
    moved = false;
    startX = ev.clientX;
    startScroll = wrap.scrollLeft;
    wrap.classList.add('is-dragging');
  });

  wrap.addEventListener('pointermove', ev => {
    if (!dragging) return;
    const dx = ev.clientX - startX;
    if (Math.abs(dx) > 5) moved = true;
    if (moved) {
      wrap.scrollLeft = startScroll - dx;
      ev.preventDefault();
    }
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    wrap.classList.remove('is-dragging');
  };
  wrap.addEventListener('pointerup', endDrag);
  wrap.addEventListener('pointercancel', endDrag);
  wrap.addEventListener('pointerleave', endDrag);

  updateState();
}

/**
 * 지정 영역 내 모든 가로 스크롤 표 컨테이너를 찾아 드래그/탐색 바를 부착하고 상태를 갱신합니다.
 */
export function enhanceScrollableTables(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const selector = '.f1-live-table-wrap, .spec-table-wrap, .table-scroll-wrap, .a4-wrap, div[style*="overflow-x:auto"], div[style*="overflow-x: auto"]';
  const nodes = root.querySelectorAll(selector);
  nodes.forEach(el => {
    // 내부에 표 또는 A4 시트가 있는 경우에만 적용
    if (!el.querySelector('table, .a4-sheet')) return;
    attachTableScrollEnhancer(el);
    if (typeof el._tblUpdateState === 'function') {
      el._tblUpdateState();
    }
  });
}

let globalObserverBound = false;

/**
 * DOM 변화 및 화면 리사이즈에 반응해 모든 동적 표에 자동으로 가로 드래그 UI를 적용합니다.
 */
export function initGlobalTableDragScroll() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  enhanceScrollableTables(document);
  if (globalObserverBound) return;
  globalObserverBound = true;

  let rafId = 0;
  const scheduleRefresh = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      enhanceScrollableTables(document);
    });
  };

  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(scheduleRefresh);
    mo.observe(document.body, { childList: true, subtree: true });
  }
  window.addEventListener('resize', scheduleRefresh, { passive: true });
  window.addEventListener('orientationchange', () => setTimeout(scheduleRefresh, 120), { passive: true });
}

/**
 * 법정 서식(A4 제1·2호) 화면 맞춤 축소 ↔ 원본 드래그(100%) ↔ 확대/축소 컨트롤러
 */
export function computeSheetScale({ mode = 'fit', customScale = 1, containerWidth = 360, sheetWidth = 720, isMobile = true, isQr = false }) {
  if (isQr) {
    return { scale: 1, effectiveMode: 'full', pct: 100 };
  }
  const cw = Math.max(200, Number(containerWidth) || 360);
  const sw = Math.max(300, Number(sheetWidth) || 720);
  if (mode === 'fit') {
    const fitRaw = (cw - 8) / sw;
    const clamped = Math.max(0.42, Math.min(1, Math.floor(fitRaw * 100) / 100));
    return { scale: clamped, effectiveMode: clamped < 0.99 ? 'fit' : 'full', pct: Math.round(clamped * 100) };
  }
  if (mode === 'full') {
    return { scale: 1, effectiveMode: 'full', pct: 100 };
  }
  const s = Math.max(0.45, Math.min(1.4, Math.round(Number(customScale || 1) * 100) / 100));
  return { scale: s, effectiveMode: 'custom', pct: Math.round(s * 100) };
}

export function createReportZoomController({ wrapEl, stageEl, pagesEl, barEl }) {
  const isMobileNow = () => typeof window !== 'undefined' && window.innerWidth <= 767;
  let mode = isMobileNow() ? 'fit' : 'full';
  let customScale = 1;
  let lastIsQr = false;

  const apply = ({ isQr = lastIsQr } = {}) => {
    lastIsQr = Boolean(isQr);
    if (!wrapEl || !stageEl || !pagesEl) return;

    if (barEl) {
      barEl.style.display = lastIsQr ? 'none' : 'flex';
    }

    // 측정을 위해 일시 해제
    pagesEl.style.transform = '';
    pagesEl.style.transformOrigin = '';
    pagesEl.style.width = '';
    stageEl.style.height = '';
    stageEl.style.width = '';
    stageEl.classList.remove('is-scaled');

    if (lastIsQr) {
      if (typeof wrapEl._tblUpdateState === 'function') wrapEl._tblUpdateState();
      return;
    }

    const firstSheet = pagesEl.querySelector('.a4-sheet');
    const naturalW = firstSheet ? Math.max(firstSheet.scrollWidth, firstSheet.offsetWidth, 680) : 720;
    const containerW = wrapEl.clientWidth || (typeof window !== 'undefined' ? window.innerWidth - 24 : 760);

    const { scale, effectiveMode, pct } = computeSheetScale({
      mode,
      customScale,
      containerWidth: containerW,
      sheetWidth: naturalW,
      isMobile: isMobileNow(),
      isQr: lastIsQr
    });

    if (scale !== 1) {
      pagesEl.style.width = `${naturalW}px`;
      const naturalH = pagesEl.scrollHeight;
      pagesEl.style.transformOrigin = 'top left';
      pagesEl.style.transform = `scale(${scale})`;
      stageEl.style.width = `${Math.ceil(naturalW * scale)}px`;
      stageEl.style.height = `${Math.ceil(naturalH * scale)}px`;
      stageEl.classList.add('is-scaled');
    }

    if (barEl) {
      const readout = barEl.querySelector('[data-zoom-readout]');
      if (readout) readout.textContent = `${pct}%`;
      barEl.querySelectorAll('[data-sheet-zoom]').forEach(btn => {
        const z = btn.dataset.sheetZoom;
        btn.classList.toggle('active', (z === 'fit' && mode === 'fit') || (z === 'full' && mode === 'full'));
      });
    }

    requestAnimationFrame(() => {
      if (typeof wrapEl._tblUpdateState === 'function') wrapEl._tblUpdateState();
    });
  };

  if (barEl) {
    barEl.addEventListener('click', ev => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (!btn) return;
      if (btn.dataset.sheetZoom === 'fit') {
        mode = 'fit';
        apply();
      } else if (btn.dataset.sheetZoom === 'full') {
        mode = 'full';
        customScale = 1;
        apply();
      } else if (btn.dataset.zoomStep) {
        const step = Number(btn.dataset.zoomStep);
        const firstSheet = pagesEl.querySelector('.a4-sheet');
        const naturalW = firstSheet ? Math.max(firstSheet.scrollWidth, firstSheet.offsetWidth, 680) : 720;
        const cur = computeSheetScale({
          mode,
          customScale,
          containerWidth: wrapEl.clientWidth || 360,
          sheetWidth: naturalW,
          isMobile: isMobileNow(),
          isQr: lastIsQr
        }).scale;
        mode = 'custom';
        customScale = Math.max(0.45, Math.min(1.4, Math.round((cur + step) * 20) / 20));
        apply();
      }
    });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      if (mode === 'fit') apply();
    }, { passive: true });
    window.addEventListener('beforeprint', () => {
      pagesEl.style.transform = '';
      pagesEl.style.width = '';
      stageEl.style.height = '';
      stageEl.style.width = '';
    });
    window.addEventListener('afterprint', () => apply());
  }

  // 내부 <details> 열림/닫힘이나 행 추가 시 스케일 높이 자동 재계산
  if (pagesEl) {
    pagesEl.addEventListener('toggle', () => {
      if (stageEl && stageEl.classList.contains('is-scaled')) {
        requestAnimationFrame(() => apply());
      }
    }, true);
    if (typeof ResizeObserver !== 'undefined') {
      let lastH = 0;
      const ro = new ResizeObserver(() => {
        if (!stageEl || !stageEl.classList.contains('is-scaled')) return;
        const h = pagesEl.scrollHeight;
        if (Math.abs(h - lastH) > 4) {
          lastH = h;
          apply();
        }
      });
      ro.observe(pagesEl);
    }
  }

  return {
    refresh: opts => apply(opts),
    setMode: nextMode => { mode = nextMode; apply(); },
    getMode: () => mode
  };
}
