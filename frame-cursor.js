(() => {
  if (globalThis.__maximizerFrameCursorInstalled) return;
  globalThis.__maximizerFrameCursorInstalled = true;

  let enabled = false;
  let hideTimer = null;
  let cursorStyle = null;
  let delay = 1400;

  function broadcast(message) {
    for (const frame of document.querySelectorAll("iframe, frame")) {
      try {
        frame.contentWindow?.postMessage(message, "*");
      } catch {
        // An unavailable or navigating frame can be ignored.
      }
    }
  }

  function showCursor() {
    cursorStyle?.remove();
    cursorStyle = null;
  }

  function hideCursor() {
    if (!enabled || cursorStyle) return;
    const style = document.createElement("style");
    style.textContent = "html, html * { cursor: none !important; }";
    document.documentElement.append(style);
    cursorStyle = style;
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideCursor, delay);
  }

  function reveal() {
    if (!enabled) return;
    showCursor();
    scheduleHide();
  }

  function onPointerActivity() {
    if (!enabled) return;
    reveal();
    if (window !== window.top) {
      window.top.postMessage({ source: "maximizer-extension", type: "frame-activity" }, "*");
    }
  }

  function start(nextDelay) {
    enabled = true;
    if (Number.isFinite(nextDelay)) delay = nextDelay;
    reveal();
  }

  function stop() {
    enabled = false;
    clearTimeout(hideTimer);
    hideTimer = null;
    showCursor();
  }

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (message?.source !== "maximizer-extension" || message?.type !== "cursor-command") return;
    if (message.action === "start") start(message.delay);
    else if (message.action === "reveal") reveal();
    else if (message.action === "hide") hideCursor();
    else if (message.action === "stop") stop();
    broadcast(message);
  });

  document.addEventListener("pointermove", onPointerActivity, true);
  document.addEventListener("pointerdown", onPointerActivity, true);
})();
