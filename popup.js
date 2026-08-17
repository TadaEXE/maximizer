const toggle = document.querySelector("#toggle");
const buttonIcon = document.querySelector("#button-icon");
const buttonLabel = document.querySelector("#button-label");
const hint = document.querySelector("#hint");
const error = document.querySelector("#error");

let tabId;
let mode = "idle";

function showError(message) {
  error.textContent = message;
  error.hidden = false;
  hint.hidden = true;
}

function render(nextMode) {
  mode = nextMode;
  toggle.disabled = false;
  const isMaximized = mode === "maximized";
  toggle.classList.toggle("restore", isMaximized);
  buttonIcon.textContent = isMaximized ? "↙" : "⌖";
  buttonLabel.textContent = isMaximized ? "Restore page" : "Pick an element";
  hint.textContent = isMaximized
    ? "You can also press Esc on the page to restore it."
    : "Click, drag a rectangle, or Shift-click several elements. Press Esc to cancel.";
}

async function send(message) {
  if (!tabId) throw new Error("No active tab");
  return chrome.tabs.sendMessage(tabId, message);
}

async function initialize() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    tabId = tab?.id;
    const state = await send({ type: "maximizer:get-state" });
    render(state?.mode || "idle");
  } catch {
    showError("Maximizer cannot run on this browser page. Open a regular website and try again.");
  }
}

toggle.addEventListener("click", async () => {
  toggle.disabled = true;
  try {
    if (mode === "maximized") {
      await send({ type: "maximizer:restore" });
      render("idle");
    } else {
      await send({ type: "maximizer:start-picking" });
      window.close();
    }
  } catch {
    toggle.disabled = false;
    showError("The page stopped responding. Reload it and try again.");
  }
});

initialize();
