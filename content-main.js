// content-main.js — Anti-snitch layer (MAIN world, document_start).
// All EP answer logic now lives in ep.js (injected by background.js).
// This file keeps only the early-timing safety features that must intercept
// page events before the page's own JS registers its handlers.

(function () {
  'use strict';

  if (document.contentType && !document.contentType.includes('html')) return;
  if (!window.location.hostname.includes('educationperfect.com')) return;

  let antiSnitchActive = true;

  // ── EXAM BYPASS ───────────────────────────────────────────────
  document.addEventListener('contextmenu', e => e.stopImmediatePropagation(), true);
  document.addEventListener('selectstart', e => e.stopImmediatePropagation(), true);
  document.addEventListener('copy',        e => e.stopImmediatePropagation(), true);

  // ── ANTI-SNITCH & FOCUS SPOOFING ──────────────────────────────
  function stopSnitch(e) {
    if (!antiSnitchActive) return;

    const type = e.type;

    if (type === 'visibilitychange' || type === 'pagehide') {
      e.stopImmediatePropagation();
      return;
    }

    if (type.includes('fullscreenchange')) {
      e.stopImmediatePropagation();
      return;
    }

    if (e.target === window || e.target === document) {
      e.stopImmediatePropagation();
      return;
    }

    // Only block focus/blur if moving to/from our injected UI
    const relatedTarget = e.relatedTarget;
    if (relatedTarget && (
      (relatedTarget.closest && relatedTarget.closest('#vr-ep-wrap')) ||
      (relatedTarget.closest && relatedTarget.closest('#austin-inpage-sidebar-iframe'))
    )) {
      e.stopImmediatePropagation();
      return;
    }
  }

  const SNITCH_EVENTS = ['visibilitychange','pagehide','focus','blur','focusin','focusout','webkitfullscreenchange','fullscreenchange'];
  SNITCH_EVENTS.forEach(evt => document.addEventListener(evt, stopSnitch, true));
  SNITCH_EVENTS.forEach(evt => window.addEventListener(evt, stopSnitch, true));

  // ── FOCUS TRACKING POPUP REMOVAL ──────────────────────────────
  function removeFocusTrackingPopup() {
    if (!antiSnitchActive) return;
    const popup = document.querySelector('ep-focus-tracking-popup');
    if (popup) popup.remove();
  }
  new MutationObserver(removeFocusTrackingPopup).observe(document, { childList: true, subtree: true });
  removeFocusTrackingPopup();

  // ── ANTI-IDLE: keep sending mouse movement ─────────────────────
  setInterval(() => {
    if (!antiSnitchActive) return;
    document.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      clientX: 200 + Math.random() * 400,
      clientY: 200 + Math.random() * 300,
    }));
  }, 3000);

  // ── STATE CONTROL from sidepanel (via content-isolated.js) ────
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.type !== 'EXTENSION_TO_EP_HACKS') return;
    const { action, control } = event.data;
    if (action === 'STATE_CONTROL' && control) {
      if (control.antiSnitchActive !== undefined) antiSnitchActive = !!control.antiSnitchActive;
    }
  });

})();
