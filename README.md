# Maximizer

A small, dependency-free browser extension that lets you maximize one element or a rectangular region of a web page.

## Install locally

1. Open `chrome://extensions` in Chrome, Chromium, Brave, or Edge.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this directory.

## Use

1. Click the Maximizer toolbar icon.
2. Choose **Pick an element**.
3. Select content in one of three ways:
   - Click an element to maximize its bounding rectangle.
   - Drag a screenshot-style rectangle around a visual region.
   - Shift-click several elements, then click **Maximize selection** or press **Enter** to maximize the rectangle containing all of them. Shift-clicking a selected element removes it. Soft lavender overlays identify individual selections while a stronger purple bounding box previews the combined region.
4. Press **Esc**, click the floating **Restore** button, or reopen the extension and choose **Restore page**.

All three selection modes use the same visual-region strategy, preserving the page's existing DOM relationships and interactivity. The resulting rectangle scales to fit the viewport; unused space is letterboxed when it has a different aspect ratio. The extension restores the original styles and scroll position when you leave maximized mode.

Letterbox areas are opaque interaction barriers: content behind them cannot be clicked, dragged, context-clicked, touched, or scrolled while maximized. The visible selected region remains interactive.

In maximized mode, the cursor and floating Restore control disappear after 1.4 seconds without pointer movement. Moving the pointer—including inside an embedded iframe—reveals them again; **Esc** always restores immediately.

For click and Shift-click selections, resizing, zooming, or changing orientation lets the page perform its normal responsive layout first. Maximizer then measures the same selected DOM elements again and focuses their new combined rectangle. A freehand rectangle has no element identity, so it keeps its original page-space crop as a fallback.

While the picker is active, an interaction shield prevents the page from receiving clicks or touch gestures. This includes native video controls and content inside iframes. For security reasons, a cross-origin iframe is selected as one visual rectangle rather than exposing its internal elements.

## Limitations

- Browser-owned pages such as `chrome://extensions` do not allow content scripts.
- Cross-origin iframe internals are not individually selectable; select the iframe's visible rectangle instead.
