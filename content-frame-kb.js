// Keyboard forwarder for sub-frames.
// Runs inside nested iframes (e.g. Google Docs editor, Slides, Notion) that steal
// keyboard focus from the main frame. Catches Alt+C / Alt+H and relays them to the
// top frame so content-isolated.js can toggle the sidebar as normal.
(function () {
  if (document.contentType && !document.contentType.includes('html')) return;
  if (window === window.top) return; // main frame handles itself
  document.addEventListener('keydown', (e) => {
    if (!e.altKey) return;
    const isC = e.code === 'KeyC' || e.keyCode === 67;
    const isH = e.code === 'KeyH' || e.keyCode === 72;
    if (!isC && !isH) return;
    e.preventDefault();
    try { window.top.postMessage({ type: 'AUSTIN_KB', key: isC ? 'C' : 'H' }, '*'); } catch (_) {}
  }, true);
})();
