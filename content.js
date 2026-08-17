(() => {
  if (globalThis.__maximizerInstalled) return;
  globalThis.__maximizerInstalled = true;

  const CONTROL_ID = "maximizer-extension-controls";
  const MAX_Z_INDEX = "2147483647";
  const CONTENT_Z_INDEX = "2147483646";
  const DRAG_THRESHOLD = 6;
  const INACTIVITY_DELAY = 1400;
  const state = {
    mode: "idle",
    hovered: null,
    hoveredStyle: null,
    drag: null,
    selected: new Set(),
    selectedMarkers: new Map(),
    rootStyle: null,
    bodyStyle: null,
    scrollX: 0,
    scrollY: 0,
    controls: null,
    glass: null,
    markerLayer: null,
    label: null,
    confirmButton: null,
    restoreButton: null,
    selectionBox: null,
    shades: [],
    inactivityTimer: null,
    chromeVisible: false,
    sourceRect: null,
    focusElements: [],
    layoutWidth: 0,
    pageHeight: 0,
    resizeFrame: null,
  };

  function restoreStyle(element, value) {
    if (!element) return;
    if (value === null) element.removeAttribute("style");
    else element.setAttribute("style", value);
  }

  function clearHover() {
    if (!state.hovered) return;
    restoreStyle(state.hovered, state.hoveredStyle);
    state.hovered = null;
    state.hoveredStyle = null;
  }

  function ensureControls() {
    if (state.controls?.isConnected) return state.controls;

    const host = document.createElement("div");
    host.id = CONTROL_ID;
    host.style.setProperty("all", "initial", "important");
    host.style.setProperty("position", "fixed", "important");
    host.style.setProperty("inset", "0", "important");
    host.style.setProperty("z-index", MAX_Z_INDEX, "important");
    host.style.setProperty("pointer-events", "none", "important");

    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        :host([data-cursor-hidden]) * { cursor: none !important; }
        .glass, .markers, .marker, .label, button, .selection, .shade { position: fixed; }
        .glass {
          inset: 0;
          z-index: 0;
          cursor: crosshair;
          pointer-events: auto;
          touch-action: none;
          user-select: none;
        }
        .label, button {
          z-index: 3;
          font-family: Inter, ui-sans-serif, system-ui, sans-serif;
        }
        .label {
          left: 12px;
          top: 12px;
          max-width: min(520px, calc(100vw - 24px));
          padding: 7px 10px;
          overflow: hidden;
          border-radius: 7px;
          background: #161822;
          box-shadow: 0 4px 16px rgba(0,0,0,.35);
          color: #fff;
          font: 600 12px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .selection {
          z-index: 2;
          border: 2px solid #8067ff;
          background: transparent;
          box-shadow: 0 0 0 1px rgba(255,255,255,.45), 0 6px 24px rgba(0,0,0,.24);
        }
        .markers { inset: 0; z-index: 1; pointer-events: none; }
        .marker {
          z-index: 1;
          border-radius: 3px;
          background: rgba(180, 159, 255, .2);
          box-shadow: inset 0 0 0 1px rgba(180, 159, 255, .34);
          pointer-events: none;
        }
        .shade {
          z-index: 1;
          background: #11131a;
          cursor: default;
          pointer-events: auto;
          touch-action: none;
          user-select: none;
        }
        button {
          right: 18px;
          top: 18px;
          padding: 10px 14px;
          border: 1px solid rgba(255,255,255,.22);
          border-radius: 9px;
          background: #171923;
          box-shadow: 0 5px 20px rgba(0,0,0,.35);
          color: #fff;
          cursor: pointer;
          font-size: 13px;
          font-weight: 700;
          pointer-events: auto;
        }
        button:hover { background: #242735; }
        .confirm { background: #6045e8; }
        .confirm:hover { background: #7359f2; }
        .restore {
          opacity: 1;
          transform: translateY(0);
          transition: opacity .18s ease, transform .18s ease;
        }
        .restore.inactive {
          opacity: 0;
          transform: translateY(-6px);
          pointer-events: none;
        }
        [hidden] { display: none !important; }
      </style>
      <div class="shade shade-top" hidden></div>
      <div class="shade shade-right" hidden></div>
      <div class="shade shade-bottom" hidden></div>
      <div class="shade shade-left" hidden></div>
      <div class="glass" hidden></div>
      <div class="markers"></div>
      <div class="selection" hidden></div>
      <div class="label" hidden>Click, Shift-click, or drag to select</div>
      <button class="confirm" type="button" hidden>Maximize selection <span aria-hidden="true">(Enter)</span></button>
      <button class="restore" type="button" hidden>Restore <span aria-hidden="true">(Esc)</span></button>
    `;
    shadow.querySelector(".confirm").addEventListener("click", maximizeSelected);
    shadow.querySelector(".restore").addEventListener("click", restore);
    document.documentElement.append(host);
    state.controls = host;
    state.glass = shadow.querySelector(".glass");
    state.markerLayer = shadow.querySelector(".markers");
    state.label = shadow.querySelector(".label");
    state.confirmButton = shadow.querySelector(".confirm");
    state.restoreButton = shadow.querySelector(".restore");
    state.selectionBox = shadow.querySelector(".selection");
    state.shades = [...shadow.querySelectorAll(".shade")];
    const blockLetterboxInteraction = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    for (const shade of state.shades) {
      for (const eventName of ["pointerdown", "pointerup", "click", "dblclick", "contextmenu", "dragstart", "wheel"]) {
        shade.addEventListener(eventName, blockLetterboxInteraction, { passive: false });
      }
    }
    return host;
  }

  function describe(element) {
    const id = element.id ? `#${element.id}` : "";
    const classes = [...element.classList].slice(0, 3).map((name) => `.${name}`).join("");
    return `${element.tagName.toLowerCase()}${id}${classes}`;
  }

  function eventTarget(event) {
    const candidates = document.elementsFromPoint(event.clientX, event.clientY);
    const candidate = candidates.find((element) => element !== state.controls && !state.controls?.contains(element));
    if (!(candidate instanceof Element)) return null;
    return candidate === document.documentElement ? document.body : candidate;
  }

  function normalizedRect(startX, startY, endX, endY) {
    const left = Math.max(0, Math.min(startX, endX));
    const top = Math.max(0, Math.min(startY, endY));
    const right = Math.min(innerWidth, Math.max(startX, endX));
    const bottom = Math.min(innerHeight, Math.max(startY, endY));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }

  function drawSelection(rect, updateLabel = true) {
    Object.assign(state.selectionBox.style, {
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    state.selectionBox.hidden = false;
    if (updateLabel) state.label.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)} px`;
  }

  function clearSelected() {
    for (const marker of state.selectedMarkers.values()) marker.remove();
    state.selectedMarkers.clear();
    state.selected.clear();
    if (state.confirmButton) state.confirmButton.hidden = true;
  }

  function toggleSelected(element) {
    clearHover();
    if (state.selected.has(element)) {
      state.selected.delete(element);
    } else {
      state.selected.add(element);
    }
    const count = state.selected.size;
    state.confirmButton.hidden = count === 0;
    refreshSelectedBounds();
    state.label.textContent = count
      ? `${count} element${count === 1 ? "" : "s"} selected · Shift-click to add or remove`
      : "Click, Shift-click, or drag to select";
  }

  function elementRect(element) {
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
  }

  function selectedBounds() {
    const rects = [...state.selected.keys()].filter((element) => element.isConnected).map(elementRect).filter(Boolean);
    if (rects.length === 0) return null;
    const left = Math.min(...rects.map((rect) => rect.left));
    const top = Math.min(...rects.map((rect) => rect.top));
    const right = Math.max(...rects.map((rect) => rect.right));
    const bottom = Math.max(...rects.map((rect) => rect.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }

  function refreshSelectedMarkers() {
    for (const [element, marker] of state.selectedMarkers) {
      if (!state.selected.has(element) || !element.isConnected) {
        marker.remove();
        state.selectedMarkers.delete(element);
      }
    }
    for (const element of state.selected) {
      const rect = element.isConnected ? elementRect(element) : null;
      if (!rect) continue;
      let marker = state.selectedMarkers.get(element);
      if (!marker) {
        marker = document.createElement("div");
        marker.className = "marker";
        state.markerLayer.append(marker);
        state.selectedMarkers.set(element, marker);
      }
      Object.assign(marker.style, {
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      });
    }
  }

  function refreshSelectedBounds() {
    if (state.mode !== "picking" || state.drag?.active) return;
    refreshSelectedMarkers();
    const bounds = selectedBounds();
    if (bounds) drawSelection(bounds, false);
    else if (state.selectionBox) state.selectionBox.hidden = true;
  }

  function maximizeSelected() {
    if (state.mode !== "picking" || state.selected.size === 0) return;
    const bounds = selectedBounds();
    if (!bounds) {
      clearSelected();
      return;
    }
    const focusElements = [...state.selected.keys()].filter((element) => element.isConnected);
    removePickerListeners();
    maximizeRegion(bounds, focusElements);
  }

  function onPointerMove(event) {
    if (state.mode !== "picking") return;
    if (state.drag) {
      const rect = normalizedRect(state.drag.x, state.drag.y, event.clientX, event.clientY);
      if (state.drag.active || Math.hypot(event.clientX - state.drag.x, event.clientY - state.drag.y) >= DRAG_THRESHOLD) {
        state.drag.active = true;
        clearHover();
        drawSelection(rect);
      }
      return;
    }

    const candidate = eventTarget(event);
    if (!candidate || candidate === state.hovered) return;
    clearHover();
    state.hovered = candidate;
    state.hoveredStyle = candidate.getAttribute("style");
    candidate.style.setProperty("outline", "3px solid #8067ff", "important");
    candidate.style.setProperty("outline-offset", "-3px", "important");
    state.label.textContent = `${describe(candidate)} · click, Shift-click, or drag`;
  }

  function suppressNextClick() {
    const suppress = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    document.addEventListener("click", suppress, { capture: true, once: true });
    setTimeout(() => document.removeEventListener("click", suppress, true), 500);
  }

  function onPointerDown(event) {
    if (state.mode !== "picking" || event.button !== 0) return;
    const target = eventTarget(event);
    if (!target) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    state.drag = { x: event.clientX, y: event.clientY, target, active: false, shiftKey: event.shiftKey };
  }

  function onPointerUp(event) {
    if (state.mode !== "picking" || !state.drag) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressNextClick();
    const drag = state.drag;
    const rect = normalizedRect(drag.x, drag.y, event.clientX, event.clientY);
    state.drag = null;
    if (drag.active && rect.width >= DRAG_THRESHOLD && rect.height >= DRAG_THRESHOLD) {
      removePickerListeners();
      maximizeRegion(rect);
    } else if (drag.shiftKey || event.shiftKey) {
      state.selectionBox.hidden = true;
      toggleSelected(drag.target);
    } else {
      removePickerListeners();
      const targetRect = elementRect(drag.target);
      if (targetRect) {
        maximizeRegion(targetRect, [drag.target]);
      } else {
        state.label.textContent = "That element has no visible area · choose another";
        addPickerListeners();
      }
    }
  }

  function addPickerListeners() {
    state.glass.addEventListener("pointermove", onPointerMove, true);
    state.glass.addEventListener("pointerdown", onPointerDown, true);
    state.glass.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("scroll", refreshSelectedBounds, true);
    window.addEventListener("resize", refreshSelectedBounds);
  }

  function removePickerListeners() {
    state.glass?.removeEventListener("pointermove", onPointerMove, true);
    state.glass?.removeEventListener("pointerdown", onPointerDown, true);
    state.glass?.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("scroll", refreshSelectedBounds, true);
    window.removeEventListener("resize", refreshSelectedBounds);
  }

  function savePageState() {
    state.rootStyle = document.documentElement.getAttribute("style");
    state.bodyStyle = document.body?.getAttribute("style") ?? null;
    state.scrollX = scrollX;
    state.scrollY = scrollY;
  }

  function showRestoreControl() {
    ensureControls();
    state.glass.hidden = true;
    state.label.hidden = true;
    state.selectionBox.hidden = true;
    state.confirmButton.hidden = true;
    state.restoreButton.hidden = false;
    state.restoreButton.classList.remove("inactive");
  }

  function hideMaximizedChrome() {
    if (state.mode !== "maximized" || !state.chromeVisible) return;
    state.chromeVisible = false;
    state.controls?.setAttribute("data-cursor-hidden", "");
    state.restoreButton?.classList.add("inactive");
    postCursorCommand("hide");
  }

  function postCursorCommand(action) {
    window.postMessage({ source: "maximizer-extension", type: "cursor-command", action, delay: INACTIVITY_DELAY }, "*");
  }

  function scheduleChromeHide() {
    clearTimeout(state.inactivityTimer);
    state.inactivityTimer = setTimeout(hideMaximizedChrome, INACTIVITY_DELAY);
  }

  function revealMaximizedChrome() {
    if (state.mode !== "maximized") return;
    if (!state.chromeVisible) {
      state.chromeVisible = true;
      state.controls?.removeAttribute("data-cursor-hidden");
      postCursorCommand("reveal");
      state.restoreButton?.classList.remove("inactive");
    }
    scheduleChromeHide();
  }

  function onFrameActivity(event) {
    if (event.data?.source === "maximizer-extension" && event.data?.type === "frame-activity") revealMaximizedChrome();
  }

  function startInactivityWatcher() {
    document.addEventListener("pointermove", revealMaximizedChrome, true);
    document.addEventListener("pointerdown", revealMaximizedChrome, true);
    window.addEventListener("message", onFrameActivity);
    postCursorCommand("start");
    state.chromeVisible = false;
    revealMaximizedChrome();
  }

  function stopInactivityWatcher() {
    clearTimeout(state.inactivityTimer);
    state.inactivityTimer = null;
    document.removeEventListener("pointermove", revealMaximizedChrome, true);
    document.removeEventListener("pointerdown", revealMaximizedChrome, true);
    window.removeEventListener("message", onFrameActivity);
    postCursorCommand("stop");
    state.chromeVisible = false;
  }

  function positionShades(left, top, width, height) {
    const [topShade, rightShade, bottomShade, leftShade] = state.shades;
    Object.assign(topShade.style, { inset: `0 0 auto 0`, height: `${top}px` });
    Object.assign(bottomShade.style, { inset: `${top + height}px 0 0 0` });
    Object.assign(leftShade.style, { left: "0", top: `${top}px`, width: `${left}px`, height: `${height}px` });
    Object.assign(rightShade.style, { left: `${left + width}px`, right: "0", top: `${top}px`, height: `${height}px` });
    for (const shade of state.shades) shade.hidden = false;
  }

  function applyRegionLayout() {
    if (state.mode !== "maximized" || !state.sourceRect) return;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    if (viewportWidth <= 0 || viewportHeight <= 0) return;

    const { left: pageLeft, top: pageTop, width, height } = state.sourceRect;
    const scale = Math.min(viewportWidth / width, viewportHeight / height);
    const fittedWidth = width * scale;
    const fittedHeight = height * scale;
    const fittedLeft = (viewportWidth - fittedWidth) / 2;
    const fittedTop = (viewportHeight - fittedHeight) / 2;
    const translateX = fittedLeft - pageLeft * scale;
    const translateY = fittedTop - pageTop * scale;

    document.body.style.setProperty("width", `${state.layoutWidth}px`, "important");
    document.body.style.setProperty("height", `${state.pageHeight}px`, "important");
    document.body.style.setProperty(
      "transform",
      `matrix(${scale}, 0, 0, ${scale}, ${translateX}, ${translateY})`,
      "important",
    );
    positionShades(fittedLeft, fittedTop, fittedWidth, fittedHeight);
  }

  function applyMaximizedPageStyles() {
    const bodyStyles = {
      position: "fixed",
      left: "0",
      top: "0",
      "max-width": "none",
      "max-height": "none",
      "transform-origin": "0 0",
      "z-index": CONTENT_Z_INDEX,
    };
    for (const [property, value] of Object.entries(bodyStyles)) document.body.style.setProperty(property, value, "important");
    document.documentElement.style.setProperty("overflow", "hidden", "important");
    scrollTo(0, 0);
    applyRegionLayout();
  }

  function refocusElementsAfterResize() {
    const elements = state.focusElements.filter((element) => element.isConnected);
    if (elements.length === 0) {
      applyRegionLayout();
      return;
    }

    restoreStyle(document.documentElement, state.rootStyle);
    restoreStyle(document.body, state.bodyStyle);
    scrollTo(state.scrollX, state.scrollY);

    const rects = elements.map(elementRect).filter(Boolean);
    if (rects.length > 0) {
      const left = Math.min(...rects.map((rect) => rect.left));
      const top = Math.min(...rects.map((rect) => rect.top));
      const right = Math.max(...rects.map((rect) => rect.right));
      const bottom = Math.max(...rects.map((rect) => rect.bottom));
      state.scrollX = scrollX;
      state.scrollY = scrollY;
      state.sourceRect = {
        left: left + state.scrollX,
        top: top + state.scrollY,
        width: right - left,
        height: bottom - top,
      };
      state.layoutWidth = document.documentElement.clientWidth;
      state.pageHeight = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0, window.innerHeight);
    }

    applyMaximizedPageStyles();
  }

  function scheduleRegionLayout() {
    if (state.mode !== "maximized") return;
    cancelAnimationFrame(state.resizeFrame);
    state.resizeFrame = requestAnimationFrame(() => {
      state.resizeFrame = null;
      if (state.focusElements.length > 0) refocusElementsAfterResize();
      else applyRegionLayout();
    });
  }

  function startResizeWatcher() {
    window.addEventListener("resize", scheduleRegionLayout);
    window.visualViewport?.addEventListener("resize", scheduleRegionLayout);
  }

  function stopResizeWatcher() {
    window.removeEventListener("resize", scheduleRegionLayout);
    window.visualViewport?.removeEventListener("resize", scheduleRegionLayout);
    cancelAnimationFrame(state.resizeFrame);
    state.resizeFrame = null;
  }

  function maximizeRegion(rect, focusElements = []) {
    clearHover();
    clearSelected();
    state.mode = "maximized";
    savePageState();
    state.sourceRect = {
      left: rect.left + state.scrollX,
      top: rect.top + state.scrollY,
      width: rect.width,
      height: rect.height,
    };
    state.focusElements = [...new Set(focusElements)];
    state.layoutWidth = document.documentElement.clientWidth;
    state.pageHeight = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0, window.innerHeight);

    showRestoreControl();
    applyMaximizedPageStyles();
    startResizeWatcher();
    startInactivityWatcher();
  }

  function stopPicking() {
    if (state.mode !== "picking") return;
    clearHover();
    clearSelected();
    removePickerListeners();
    state.drag = null;
    state.controls?.remove();
    resetTransientState();
  }

  function startPicking() {
    if (state.mode === "maximized") restore();
    if (state.mode === "picking") return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    state.mode = "picking";
    ensureControls();
    state.label.textContent = "Click, Shift-click, or drag to select";
    state.label.hidden = false;
    state.glass.hidden = false;
    state.confirmButton.hidden = true;
    state.restoreButton.hidden = true;
    state.selectionBox.hidden = true;
    for (const shade of state.shades) shade.hidden = true;
    addPickerListeners();
  }

  function resetTransientState() {
    Object.assign(state, {
      mode: "idle",
      hovered: null,
      hoveredStyle: null,
      drag: null,
      selected: new Set(),
      selectedMarkers: new Map(),
      rootStyle: null,
      bodyStyle: null,
      scrollX: 0,
      scrollY: 0,
      controls: null,
      glass: null,
      markerLayer: null,
      label: null,
      confirmButton: null,
      restoreButton: null,
      selectionBox: null,
      shades: [],
      inactivityTimer: null,
      chromeVisible: false,
      sourceRect: null,
      focusElements: [],
      layoutWidth: 0,
      pageHeight: 0,
      resizeFrame: null,
    });
  }

  function restore() {
    if (state.mode !== "maximized") return;
    const { rootStyle, bodyStyle, scrollX: originalX, scrollY: originalY } = state;
    stopInactivityWatcher();
    stopResizeWatcher();
    restoreStyle(document.documentElement, rootStyle);
    restoreStyle(document.body, bodyStyle);
    state.controls?.remove();
    resetTransientState();
    scrollTo(originalX, originalY);
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && state.mode === "picking" && state.selected.size > 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
      maximizeSelected();
    } else if (event.key === "Escape") {
      if (state.mode === "picking") stopPicking();
      else if (state.mode === "maximized") restore();
    }
  }, true);

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    switch (message?.type) {
      case "maximizer:get-state":
        sendResponse({ mode: state.mode });
        break;
      case "maximizer:start-picking":
        startPicking();
        sendResponse({ mode: state.mode });
        break;
      case "maximizer:restore":
        restore();
        sendResponse({ mode: state.mode });
        break;
    }
  });
})();
