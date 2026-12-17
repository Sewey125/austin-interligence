// content-isolated.js
// Runs in the ISOLATED world of Chrome content scripts.
// Acts as a bridge between the page (content-main.js) and the extension (background.js & storage).

(function () {
  "use strict";

  // Avoid running in non-HTML contexts (e.g. direct PDF files, images, plain text, JSON)
  if (document.contentType && !document.contentType.includes('html')) {
    return;
  }
  if (window.location.pathname.toLowerCase().endsWith('.pdf')) {
    return;
  }

  // Outer scope variables for routing context menu commands
  let toggleSidebarRef = null;
  let isOpenRef = false;
  let iframeRef = null;

// Listen for messages from the page (content-main.js)
window.addEventListener('message', (event) => {
  // Only accept messages from our own window and matching our type
  if (event.source !== window || !event.data || event.data.type !== 'EP_HACKS_TO_EXTENSION') {
    return;
  }

  const { action, payload, requestId } = event.data;

  if (action === 'ASK_AI') {
    // Forward the AI request to the background script
    chrome.runtime.sendMessage({
      type: 'ASK_AI',
      provider: payload.provider,
      model: payload.model,
      prompt: payload.prompt,
      system: payload.system,
      history: payload.history,
      image: payload.image
    }, (response) => {
      // Send the response back to the page
      window.postMessage({
        type: 'EXTENSION_TO_EP_HACKS',
        action: 'AI_RESPONSE',
        requestId,
        success: response?.success ?? false,
        data: response?.success ? response.data : null,
        error: response?.success ? null : (response?.error || 'Unknown error contacting background script')
      }, '*');
    });
  } 
  
  else if (action === 'STATE_UPDATE') {
    // Store the EP Hacks state in local storage for the sidebar to read
    chrome.storage.local.set({ ep_hacks_state: payload })
      .catch(err => console.error("Error setting EP Hacks state in storage:", err));
  }
});

// Listen for storage changes from the side panel controls
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local') {
    if (changes.ep_hacks_state_control) {
      // Send control state to the page (content-main.js)
      window.postMessage({
        type: 'EXTENSION_TO_EP_HACKS',
        action: 'STATE_CONTROL',
        control: changes.ep_hacks_state_control.newValue
      }, '*');
    }
    if (changes.austin_sidebar_blur) {
      document.documentElement.style.setProperty('--austin-sidebar-blur', changes.austin_sidebar_blur.newValue + 'px');
    }
    if (changes.austin_sidebar_opacity) {
      document.documentElement.style.setProperty('--austin-opacity', changes.austin_sidebar_opacity.newValue / 100);
    }
  }
});

// Retrieve initial controls on script start and inject them into the page after a brief delay
setTimeout(() => {
  chrome.storage.local.get(['ep_hacks_state_control', 'gemini_api_key', 'claude_api_key'])
    .then((result) => {
      window.postMessage({
        type: 'EXTENSION_TO_EP_HACKS',
        action: 'INITIAL_STATE',
        control: result.ep_hacks_state_control || { antiSnitchActive: true, autoSkipActive: false },
        hasKeys: {
          gemini: !!result.gemini_api_key,
          claude: !!result.claude_api_key
        }
      }, '*');
    })
    .catch(err => console.error("Error fetching initial state controls:", err));
}, 500);

// ── EP pure-scraping answer revealer bridge (ported from Virtual Reynolds) ───
// On Education Perfect pages, ask the background to inject ep.js (MAIN world) with
// the current per-feature config, and relay live toggle changes to the running
// ep.js via window.postMessage (VR_EP_UPDATE). ep.js shows its own floating
// "EP ANSWERS" panel and is pure scraping — it spends no AI credits.
(function () {
  if (!location.hostname.includes('educationperfect.com')) return;

  const EP_KEYS = ['ep_answers', 'ep_autoskip', 'ep_autocomplete', 'ep_autoplay', 'ep_skipbtns', 'ep_exambpass'];

  function cfgFrom(s) {
    return {
      answers:      !!s.ep_answers,
      autoSkip:     !!s.ep_autoskip,
      autoComplete: !!s.ep_autocomplete,
      autoPlay:     !!s.ep_autoplay,
      skipBtns:     !!s.ep_skipbtns,
      examBypass:   !!s.ep_exambpass,
    };
  }

  // Initial inject (only if at least one EP feature is on).
  chrome.storage.local.get(EP_KEYS, (s) => {
    const cfg = cfgFrom(s);
    if (cfg.answers || cfg.autoSkip || cfg.autoComplete || cfg.autoPlay || cfg.skipBtns || cfg.examBypass) {
      chrome.runtime.sendMessage({ action: 'INJECT_EP', cfg });
    }
  });

  // Relay live setting changes to the already-running ep.js.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !EP_KEYS.some(k => k in changes)) return;
    chrome.storage.local.get(EP_KEYS, (s) => {
      const cfg = cfgFrom(s);
      // If a feature was just turned on and ep.js may not be injected yet, inject it.
      if (cfg.answers || cfg.autoSkip || cfg.autoComplete || cfg.autoPlay || cfg.skipBtns || cfg.examBypass) {
        chrome.runtime.sendMessage({ action: 'INJECT_EP', cfg });
      }
      // Relay to a possibly-already-running ep.js (no-op if it isn't loaded).
      window.postMessage({ type: 'VR_EP_UPDATE', settings: cfg }, '*');
    });
  });
})();

// ── Kahoot helper bridge (ported from Virtual Reynolds) ──────────────────────
// kahoot.js runs in the MAIN world (registered in the manifest) but starts fully
// passive; it only activates when it receives a VR_KAHOOT_UPDATE message with the
// enabled features. We read the saved settings and relay them. kahoot.js registers
// its listener synchronously at document_start, but to be safe against a race we
// re-post a few times on load, plus on every settings change.
(function () {
  if (!location.hostname.includes('kahoot.it')) return;

  const KAHOOT_KEYS = ['kahoot_answers', 'kahoot_autoanswer', 'kahoot_autojoin', 'kahoot_stealth'];

  function relay() {
    chrome.storage.local.get(KAHOOT_KEYS, (s) => {
      window.postMessage({
        type: 'VR_KAHOOT_UPDATE',
        settings: {
          answers:    !!s.kahoot_answers,
          autoAnswer: !!s.kahoot_autoanswer,
          autoJoin:   !!s.kahoot_autojoin,
          stealth:    !!s.kahoot_stealth,
        },
      }, '*');
    });
  }

  // Re-post a few times to beat any listener-registration race at document_start.
  [0, 400, 1200, 3000].forEach((d) => setTimeout(relay, d));

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !KAHOOT_KEYS.some(k => k in changes)) return;
    relay();
  });
})();

// Inject sidepanel as an in-page floating sidebar
function injectSidebar() {
  // Check if we are inside a frame that is too small or if it's already injected
  if (window.innerHeight < 200 || window.innerWidth < 200) return;
  if (document.getElementById('austin-inpage-sidebar-iframe')) return;

  const style = document.createElement('style');
  style.textContent = `
    :root {
      --austin-sidebar-width: 360px;
      --austin-sidebar-blur: 12px;
      --austin-primary: #8b5cf6;
      --austin-secondary: #6366f1;
    }

    #austin-inpage-sidebar-iframe {
      position: fixed;
      right: calc(-1 * var(--austin-sidebar-width, 360px));
      top: 0;
      width: var(--austin-sidebar-width, 360px);
      height: 100vh;
      z-index: 2147483646;
      border: none;
      border-left: 1px solid rgba(255, 255, 255, 0.07);
      transition: right 0.3s cubic-bezier(0.4, 0, 0.2, 1);
      background: #121214;
    }
    #austin-inpage-sidebar-iframe.open {
      right: 0;
    }
    #austin-inpage-sidebar-handle {
      position: fixed;
      right: 0;
      top: 50%;
      transform: translateY(-50%);
      width: 28px;
      height: 90px;
      background: linear-gradient(135deg, var(--austin-primary, #8b5cf6) 0%, var(--austin-secondary, #6366f1) 100%);
      border: 1px solid rgba(255, 255, 255, 0.15);
      border-right: none;
      border-radius: 10px 0 0 10px;
      box-shadow: -4px 0 12px var(--austin-primary, #8b5cf6);
      cursor: grab;
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      transition: right 0.3s cubic-bezier(0.4, 0, 0.2, 1), background 0.2s;
      user-select: none;
    }
    #austin-inpage-sidebar-handle:active {
      cursor: grabbing;
    }
    #austin-inpage-sidebar-handle.open {
      right: var(--austin-sidebar-width, 360px);
    }
    #austin-inpage-sidebar-handle .handle-icon {
      font-size: 14px;
      color: #fff;
      text-shadow: 0 0 4px rgba(255,255,255,0.6);
      margin-bottom: 4px;
      pointer-events: none;
    }
    #austin-inpage-sidebar-handle .handle-text {
      font-size: 8px;
      font-weight: 700;
      color: #fff;
      text-transform: uppercase;
      writing-mode: vertical-lr;
      text-orientation: mixed;
      letter-spacing: 1px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      pointer-events: none;
    }
    #austin-inpage-sidebar-resize-handle {
      position: fixed;
      right: calc(var(--austin-sidebar-width, 360px) - 10px);
      top: 0;
      width: 20px;
      height: 100vh;
      cursor: ew-resize;
      z-index: 2147483648;
      background: transparent;
      display: none;
      user-select: none;
    }
    #austin-inpage-sidebar-resize-handle.open {
      display: block;
    }
    #austin-inpage-sidebar-resize-handle::after {
      content: '';
      position: absolute;
      left: 10px;
      top: 0;
      width: 2px;
      height: 100vh;
      background: rgba(255, 255, 255, 0.1);
      transition: background 0.2s, width 0.2s, left 0.2s;
    }
    #austin-inpage-sidebar-resize-handle:hover::after,
    #austin-inpage-sidebar-resize-handle.active::after {
      background: var(--austin-primary, #8b5cf6);
      width: 4px;
      left: 9px;
      box-shadow: 0 0 8px var(--austin-primary, #8b5cf6);
    }
    
    /* Disable transitions during resize to remove drag lag */
    html.austin-resizing #austin-inpage-sidebar-iframe,
    html.austin-resizing #austin-inpage-sidebar-handle,
    html.austin-resizing #austin-inpage-sidebar-resize-handle {
      transition: none !important;
    }
    
    #austin-snipper-canvas {
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      z-index: 2147483649;
      cursor: crosshair;
      user-select: none;
    }

    /* Auto-Typer Document Lock & Floating HUD */
    #austin-autotyper-lock-overlay {
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      z-index: 2147483640;
      background: transparent;
      cursor: wait;
      user-select: none;
      pointer-events: all;
    }

    #austin-autotyper-lock-hud {
      position: fixed;
      top: 20px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483647;
      background: rgba(18, 18, 24, 0.92);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid rgba(139, 92, 246, 0.45);
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6), 0 0 20px rgba(139, 92, 246, 0.25);
      border-radius: 12px;
      padding: 10px 16px;
      color: #fff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 13px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 320px;
      max-width: 440px;
      user-select: none;
      animation: austinHudFadeIn 0.25s ease-out;
      transition: all 0.2s ease;
    }

    @keyframes austinHudFadeIn {
      from { opacity: 0; transform: translate(-50%, -10px); }
      to { opacity: 1; transform: translate(-50%, 0); }
    }

    #austin-autotyper-lock-hud .hud-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    #austin-autotyper-lock-hud .hud-title {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 600;
      font-size: 13px;
      color: #e2e8f0;
    }

    #austin-autotyper-lock-hud .hud-pulse {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #a855f7;
      box-shadow: 0 0 8px #a855f7;
      animation: austinPulse 1.5s infinite;
    }

    @keyframes austinPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.85); }
    }

    #austin-autotyper-lock-hud .hud-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    #austin-autotyper-lock-hud .hud-btn {
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.15);
      color: #e2e8f0;
      border-radius: 6px;
      padding: 4px 10px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 4px;
      transition: background 0.15s, border-color 0.15s;
    }

    #austin-autotyper-lock-hud .hud-btn:hover {
      background: rgba(255, 255, 255, 0.15);
      border-color: rgba(255, 255, 255, 0.3);
    }

    #austin-autotyper-lock-hud .hud-btn.stop {
      color: #fca5a5;
      border-color: rgba(239, 68, 68, 0.4);
      background: rgba(239, 68, 68, 0.15);
    }

    #austin-autotyper-lock-hud .hud-btn.stop:hover {
      background: rgba(239, 68, 68, 0.3);
      border-color: rgba(239, 68, 68, 0.6);
    }

    #austin-autotyper-lock-hud .hud-progress-wrap {
      width: 100%;
      height: 4px;
      background: rgba(255, 255, 255, 0.1);
      border-radius: 2px;
      overflow: hidden;
    }

    #austin-autotyper-lock-hud .hud-progress-bar {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, #8b5cf6, #ec4899);
      transition: width 0.1s linear;
    }

    #austin-autotyper-lock-hud .hud-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      color: #94a3b8;
    }

    #austin-autotyper-lock-hud .hud-badge {
      background: rgba(139, 92, 246, 0.2);
      color: #c084fc;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 500;
    }
  `;
  if (document.head) {
    document.head.appendChild(style);
  } else if (document.documentElement) {
    document.documentElement.appendChild(style);
  } else {
    return;
  }

  // Load persisted width, blur, and opacity from storage
  chrome.storage.local.get(['austin_sidebar_width', 'austin_sidebar_blur', 'austin_sidebar_opacity']).then((result) => {
    if (!document.documentElement) return;
    if (result.austin_sidebar_width) {
      document.documentElement.style.setProperty('--austin-sidebar-width', result.austin_sidebar_width + 'px');
    }
    if (result.austin_sidebar_blur !== undefined) {
      document.documentElement.style.setProperty('--austin-sidebar-blur', result.austin_sidebar_blur + 'px');
    }
    if (result.austin_sidebar_opacity !== undefined) {
      document.documentElement.style.setProperty('--austin-opacity', result.austin_sidebar_opacity / 100);
    }
  }).catch(()=>{});

  if (!document.documentElement) return;

  const iframe = document.createElement('iframe');
  iframe.id = 'austin-inpage-sidebar-iframe';
  // Pass parent domain and URL query parameters to help sidebar apply site-specific chameleon skins
  iframe.src = chrome.runtime.getURL('sidepanel/sidepanel.html?host=' + window.location.hostname + '&url=' + encodeURIComponent(window.location.href));
  document.documentElement.appendChild(iframe);
  iframeRef = iframe;

  const resizeHandle = document.createElement('div');
  resizeHandle.id = 'austin-inpage-sidebar-resize-handle';
  document.documentElement.appendChild(resizeHandle);

  let isOpen = false;
  let isResizing = false;

  // Toggle open/closed
  function toggleSidebar() {
    isOpen = !isOpen;
    isOpenRef = isOpen;
    if (isOpen) {
      iframe.classList.add('open');
      resizeHandle.classList.add('open');
    } else {
      iframe.classList.remove('open');
      resizeHandle.classList.remove('open');
    }
  }
  toggleSidebarRef = toggleSidebar;

  // Handle Resizing of the sidebar
  resizeHandle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    isResizing = true;
    resizeHandle.classList.add('active');
    document.documentElement.classList.add('austin-resizing');

    // Create dynamic overlay so mouse moves aren't swallowed by iframe
    const overlay = document.createElement('div');
    overlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      z-index: 2147483649;
      cursor: ew-resize;
      background: transparent;
    `;
    document.documentElement.appendChild(overlay);

    function onMouseMove(moveEvent) {
      if (!isResizing) return;
      let newWidth = window.innerWidth - moveEvent.clientX;
      
      const minW = 250;
      const maxW = Math.round(window.innerWidth * 0.85);
      newWidth = Math.max(minW, Math.min(newWidth, maxW));

      document.documentElement.style.setProperty('--austin-sidebar-width', newWidth + 'px');
      chrome.storage.local.set({ austin_sidebar_width: newWidth }).catch(()=>{});
    }

    function onMouseUp() {
      isResizing = false;
      resizeHandle.classList.remove('active');
      document.documentElement.classList.remove('austin-resizing');
      overlay.remove();
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    }

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  });

  // Support hotkey Option+C (Mac) / Alt+C (Windows/Chromebook) to toggle the sidebar
  document.addEventListener('keydown', (e) => {
    if (e.altKey && (e.code === 'KeyC' || e.key === 'c' || e.key === 'C' || e.keyCode === 67)) {
      e.preventDefault();
      toggleSidebar();
    }
    // Alt+H — global hide/show EVERYTHING the extension injects (sidebar + handle +
    // resize grip + the EP answer panel). State is persisted so it stays hidden across
    // page loads until toggled again.
    if (e.altKey && (e.code === 'KeyH' || e.key === 'h' || e.key === 'H' || e.keyCode === 72)) {
      e.preventDefault();
      chrome.storage.local.get(['austin_hidden'], (r) => {
        const next = !r.austin_hidden;
        chrome.storage.local.set({ austin_hidden: next });
        applyHiddenAll(next);
      });
    }
  });
}

// Hide/show all injected UI. Also relays to ep.js (MAIN world) so the floating
// "EP ANSWERS" panel + its ⚡ pill hide too — they live on the page, separate from
// this isolated-world sidebar.
function applyHiddenAll(hidden) {
  ['austin-inpage-sidebar-iframe',
   'austin-inpage-sidebar-handle',
   'austin-inpage-sidebar-resize-handle'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.style.display = hidden ? 'none' : '';
  });
  try { window.postMessage({ type: 'VR_EP_HIDDEN', hidden: !!hidden }, '*'); } catch (_) {}
}

// Relay keyboard shortcuts forwarded from sub-frames (content-frame-kb.js).
// Google Docs/Slides/Notion put their editor in a nested iframe, so Alt+C pressed
// there never reaches the main frame's keydown listener — the sub-frame posts here instead.
window.addEventListener('message', (e) => {
  if (!e.data || e.data.type !== 'AUSTIN_KB') return;
  if (e.data.key === 'C' && toggleSidebarRef) { toggleSidebarRef(); return; }
  if (e.data.key === 'H') {
    chrome.storage.local.get(['austin_hidden'], (r) => {
      const next = !r.austin_hidden;
      chrome.storage.local.set({ austin_hidden: next });
      applyHiddenAll(next);
    });
  }
});

// Listen for context menu selections from background.js
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === 'AUSTIN_CONTEXT_ACTION') {
    // Open sidebar if closed
    if (!isOpenRef && toggleSidebarRef) {
      toggleSidebarRef();
    }

    // Forward Selection action to the sidebar iframe after a brief delay 
    // to ensure the iframe is prepared to process it.
    setTimeout(() => {
      if (iframeRef && iframeRef.contentWindow) {
        iframeRef.contentWindow.postMessage({
          type: 'AUSTIN_CONTEXT_ACTION',
          action: message.action,
          text: message.text
        }, '*');
      }
    }, 100);
  }
});

// Listen for messages from the sidebar iframe
window.addEventListener('message', (event) => {
  // Security/origin check: we check if the sender is our iframe
  if (!iframeRef || event.source !== iframeRef.contentWindow) {
    return;
  }

  const { type, action, payload } = event.data;
  if (type !== 'AUSTIN_SIDEBAR_TO_CONTENT') return;

  if (action === 'START_SCREEN_SNIP') {
    startScreenSnip();
  } else if (action === 'GET_PAGE_TEXT') {
    const pageText = (document.body ? document.body.innerText : '') || '';
    const cleanText = pageText.replace(/\s+/g, ' ').trim();
    // Send it back to the iframe
    iframeRef.contentWindow.postMessage({
      type: 'AUSTIN_PAGE_TEXT_RESPONSE',
      text: cleanText,
      title: document.title
    }, '*');
  }
});

// Fullscreen canvas screenshot snipping logic
function startScreenSnip() {
  // Hide the sidebar temporarily
  if (toggleSidebarRef && isOpenRef) {
    toggleSidebarRef(); // close it
  }

  // Brief delay to allow slide animation to fully finish
  setTimeout(() => {
    // Request screen capture from background service worker
    chrome.runtime.sendMessage({ type: 'CAPTURE_VISIBLE_TAB' }, (response) => {
      if (!response || !response.success || !response.dataUrl) {
        alert("Failed to capture screen: " + (response?.error || "Unknown error"));
        // Reopen sidebar
        if (toggleSidebarRef && !isOpenRef) {
          toggleSidebarRef();
        }
        return;
      }

      // Create full-screen canvas overlay
      const canvas = document.createElement('canvas');
      canvas.id = 'austin-snipper-canvas';
      
      // Handle high-dpi Retina display pixel ratios properly
      canvas.width = window.innerWidth * window.devicePixelRatio;
      canvas.height = window.innerHeight * window.devicePixelRatio;
      canvas.style.width = '100vw';
      canvas.style.height = '100vh';
      if (document.documentElement) {
        document.documentElement.appendChild(canvas);
      } else if (document.body) {
        document.body.appendChild(canvas);
      } else {
        // Reopen sidebar
        if (toggleSidebarRef && !isOpenRef) {
          toggleSidebarRef();
        }
        return;
      }

      const ctx = canvas.getContext('2d');
      const img = new Image();
      
      img.onload = () => {
        // Draw full viewport image
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        
        // Darken backdrop to highlight selection area
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        
        let startX = 0, startY = 0;
        let isDrawing = false;
        let cropRect = { x: 0, y: 0, w: 0, h: 0 };

        function getMousePos(e) {
          return {
            x: e.clientX * window.devicePixelRatio,
            y: e.clientY * window.devicePixelRatio
          };
        }

        function drawSelection() {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          
          // Reveal original image brightness inside selection
          ctx.clearRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
          ctx.drawImage(
            img,
            cropRect.x, cropRect.y, cropRect.w, cropRect.h,
            cropRect.x, cropRect.y, cropRect.w, cropRect.h
          );
          
          // Outline selection box with neon purple line
          ctx.strokeStyle = '#8b5cf6';
          ctx.lineWidth = 2 * window.devicePixelRatio;
          ctx.strokeRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
        }

        function onMouseDown(e) {
          isDrawing = true;
          const pos = getMousePos(e);
          startX = pos.x;
          startY = pos.y;
          cropRect = { x: startX, y: startY, w: 0, h: 0 };
        }

        function onMouseMove(e) {
          if (!isDrawing) return;
          const pos = getMousePos(e);
          cropRect.x = Math.min(startX, pos.x);
          cropRect.y = Math.min(startY, pos.y);
          cropRect.w = Math.abs(startX - pos.x);
          cropRect.h = Math.abs(startY - pos.y);
          drawSelection();
        }

        function onMouseUp(e) {
          if (!isDrawing) return;
          isDrawing = false;
          
          canvas.removeEventListener('mousedown', onMouseDown);
          window.removeEventListener('mousemove', onMouseMove);
          window.removeEventListener('mouseup', onMouseUp);

          // Cancel if crop box is too small (accidental clicks)
          if (cropRect.w < 10 || cropRect.h < 10) {
            canvas.remove();
            if (toggleSidebarRef && !isOpenRef) toggleSidebarRef();
            return;
          }

          // Crop image into separate canvas
          const cropCanvas = document.createElement('canvas');
          cropCanvas.width = cropRect.w;
          cropCanvas.height = cropRect.h;
          
          const cropCtx = cropCanvas.getContext('2d');
          cropCtx.drawImage(
            img,
            cropRect.x, cropRect.y, cropRect.w, cropRect.h,
            0, 0, cropRect.w, cropRect.h
          );

          const croppedDataUrl = cropCanvas.toDataURL('image/png');
          canvas.remove();
          
          // Re-open sidebar panel
          if (toggleSidebarRef && !isOpenRef) {
            toggleSidebarRef();
          }

          // Dispatch cropped image to sidebar iframe
          setTimeout(() => {
            if (iframeRef && iframeRef.contentWindow) {
              iframeRef.contentWindow.postMessage({
                type: 'AUSTIN_SCREEN_CROP_RESPONSE',
                dataUrl: croppedDataUrl
              }, '*');
            }
          }, 100);
        }

        canvas.addEventListener('mousedown', onMouseDown);
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
      };

      img.src = response.dataUrl;
    });
  }, 400);
}

// Inject on document load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', injectSidebar);
} else {
  injectSidebar();
}

// Restore the Alt+H hidden state after injection so it persists across page loads.
function restoreHiddenState() {
  chrome.storage.local.get(['austin_hidden'], (r) => {
    if (r.austin_hidden) applyHiddenAll(true);
  });
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(restoreHiddenState, 50));
} else {
  setTimeout(restoreHiddenState, 50);
}

// When a freshly-loaded ep.js announces itself (VR_EP_READY), tell it to hide if
// we're currently in the Alt+H hidden state.
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data || e.data.type !== 'VR_EP_READY') return;
  chrome.storage.local.get(['austin_hidden'], (r) => {
    if (r.austin_hidden) {
      try { window.postMessage({ type: 'VR_EP_HIDDEN', hidden: true }, '*'); } catch (_) {}
    }
  });
});

// --- Unthrottled Web Worker Timer for Background Tabs ---
// Chrome throttles setTimeout in inactive tabs to 1000ms. An inline Web Worker
// runs on a background thread and avoids this throttling so typing stays steady.
let _workerTimer = null;
function getWorkerTimer() {
  if (_workerTimer) return _workerTimer;
  try {
    const blob = new Blob([`
      self.onmessage = function(e) {
        if (e.data && e.data.type === 'sleep') {
          setTimeout(function() {
            self.postMessage({ id: e.data.id });
          }, e.data.ms);
        }
      };
    `], { type: 'application/javascript' });
    _workerTimer = new Worker(URL.createObjectURL(blob));
  } catch (_) {
    _workerTimer = null;
  }
  return _workerTimer;
}

function unthrottledSleep(ms) {
  const worker = getWorkerTimer();
  if (!worker) {
    return new Promise(r => setTimeout(r, ms));
  }
  return new Promise(resolve => {
    const id = Math.random().toString(36).slice(2);
    const handler = (e) => {
      if (e.data && e.data.id === id) {
        worker.removeEventListener('message', handler);
        resolve();
      }
    };
    worker.addEventListener('message', handler);
    worker.postMessage({ type: 'sleep', ms, id });
  });
}

// Track last focused editable element on the page
let _lastEditableTarget = null;
document.addEventListener('focusin', (e) => {
  if (e.target && (
    e.target.tagName === 'INPUT' ||
    e.target.tagName === 'TEXTAREA' ||
    e.target.isContentEditable ||
    (e.target.closest && e.target.closest('.docs-texteventtarget-iframe')) ||
    (e.target.closest && e.target.closest('.ProseMirror')) ||
    (e.target.getAttribute && e.target.getAttribute('role') === 'textbox')
  )) {
    _lastEditableTarget = e.target;
  }
}, true);

// --- Pro Auto-Typer Logic (with Document Lock & Anti-Blur) ---
class ProAutoTyper {
    constructor() {
        this._paused = false;
        this._stop   = false;
        this._isDispatchingSynthetic = false;
        this._locked = false;
        this._hudEl = null;
        this._overlayEl = null;
        this._origHasFocus = null;
        this._activeTarget = null;
        this._boundBlocker = null;
        this._boundFocusProtector = null;
        this._boundUnloadHandler = null;
    }

    pause() {
        this._paused = true;
        if (this._hudEl) {
            const status = this._hudEl.querySelector('#austin-hud-status');
            if (status) status.innerHTML = '⏸ Paused (Doc Locked)';
            const btn = this._hudEl.querySelector('#austin-hud-pause');
            if (btn) btn.innerHTML = '▶ Resume';
            const pulse = this._hudEl.querySelector('.hud-pulse');
            if (pulse) pulse.style.background = '#f59e0b';
        }
    }

    resume() {
        this._paused = false;
        if (this._hudEl) {
            const status = this._hudEl.querySelector('#austin-hud-status');
            if (status) status.innerHTML = '🔒 Auto-Typing Locked';
            const btn = this._hudEl.querySelector('#austin-hud-pause');
            if (btn) btn.innerHTML = '⏸ Pause';
            const pulse = this._hudEl.querySelector('.hud-pulse');
            if (pulse) pulse.style.background = '#a855f7';
        }
    }

    cancel() {
        this._stop = true;
        this._paused = false;
        this._unlockDocument();
        try { chrome.runtime.sendMessage({ type: 'TYPING_DONE' }); } catch (_) {}
    }

    // Interruptible unthrottled sleep — reliable across background/inactive tabs
    async _sleep(ms) {
        const chunk = 50;
        let rem = ms;
        while (rem > 0 && !this._stop) {
            while (this._paused && !this._stop) {
                await unthrottledSleep(chunk);
            }
            if (this._stop) break;
            await unthrottledSleep(Math.min(chunk, rem));
            rem -= chunk;
        }
    }

    _ensureStyles() {
        if (document.getElementById('austin-autotyper-dynamic-styles')) return;
        const s = document.createElement('style');
        s.id = 'austin-autotyper-dynamic-styles';
        s.textContent = `
          #austin-autotyper-lock-overlay {
            position: fixed !important;
            top: 0 !important;
            left: 0 !important;
            width: 100vw !important;
            height: 100vh !important;
            z-index: 2147483640 !important;
            background: transparent !important;
            cursor: wait !important;
            user-select: none !important;
            pointer-events: all !important;
          }
          #austin-autotyper-lock-hud {
            position: fixed !important;
            top: 20px !important;
            left: 50% !important;
            transform: translateX(-50%) !important;
            z-index: 2147483647 !important;
            background: rgba(18, 18, 24, 0.94) !important;
            backdrop-filter: blur(16px) !important;
            -webkit-backdrop-filter: blur(16px) !important;
            border: 1px solid rgba(139, 92, 246, 0.45) !important;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6), 0 0 20px rgba(139, 92, 246, 0.25) !important;
            border-radius: 12px !important;
            padding: 10px 16px !important;
            color: #fff !important;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
            font-size: 13px !important;
            display: flex !important;
            flex-direction: column !important;
            gap: 8px !important;
            min-width: 320px !important;
            max-width: 440px !important;
            user-select: none !important;
            animation: austinHudFadeIn 0.25s ease-out !important;
          }
          @keyframes austinHudFadeIn {
            from { opacity: 0; transform: translate(-50%, -10px); }
            to { opacity: 1; transform: translate(-50%, 0); }
          }
          #austin-autotyper-lock-hud .hud-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
          }
          #austin-autotyper-lock-hud .hud-title {
            display: flex;
            align-items: center;
            gap: 8px;
            font-weight: 600;
            font-size: 13px;
            color: #e2e8f0;
          }
          #austin-autotyper-lock-hud .hud-pulse {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: #a855f7;
            box-shadow: 0 0 8px #a855f7;
            animation: austinPulse 1.5s infinite;
          }
          @keyframes austinPulse {
            0%, 100% { opacity: 1; transform: scale(1); }
            50% { opacity: 0.4; transform: scale(0.85); }
          }
          #austin-autotyper-lock-hud .hud-actions {
            display: flex;
            align-items: center;
            gap: 6px;
          }
          #austin-autotyper-lock-hud .hud-btn {
            background: rgba(255, 255, 255, 0.08);
            border: 1px solid rgba(255, 255, 255, 0.15);
            color: #e2e8f0;
            border-radius: 6px;
            padding: 4px 10px;
            font-size: 11px;
            font-weight: 600;
            cursor: pointer;
            display: flex;
            align-items: center;
            gap: 4px;
            transition: background 0.15s, border-color 0.15s;
          }
          #austin-autotyper-lock-hud .hud-btn:hover {
            background: rgba(255, 255, 255, 0.15);
            border-color: rgba(255, 255, 255, 0.3);
          }
          #austin-autotyper-lock-hud .hud-btn.stop {
            color: #fca5a5;
            border-color: rgba(239, 68, 68, 0.4);
            background: rgba(239, 68, 68, 0.15);
          }
          #austin-autotyper-lock-hud .hud-btn.stop:hover {
            background: rgba(239, 68, 68, 0.3);
            border-color: rgba(239, 68, 68, 0.6);
          }
          #austin-autotyper-lock-hud .hud-progress-wrap {
            width: 100%;
            height: 4px;
            background: rgba(255, 255, 255, 0.1);
            border-radius: 2px;
            overflow: hidden;
          }
          #austin-autotyper-lock-hud .hud-progress-bar {
            height: 100%;
            width: 0%;
            background: linear-gradient(90deg, #8b5cf6, #ec4899);
            transition: width 0.1s linear;
          }
          #austin-autotyper-lock-hud .hud-footer {
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: 11px;
            color: #94a3b8;
          }
          #austin-autotyper-lock-hud .hud-badge {
            background: rgba(139, 92, 246, 0.2);
            color: #c084fc;
            padding: 1px 6px;
            border-radius: 4px;
            font-size: 10px;
            font-weight: 500;
          }
        `;
        (document.head || document.documentElement).appendChild(s);
    }

    _lockDocument(totalChars) {
        if (this._locked) this._unlockDocument();
        this._locked = true;
        this._ensureStyles();

        // 1. Spoof document.hasFocus so web apps and editors don't think focus was lost
        try {
            this._origHasFocus = document.hasFocus;
            document.hasFocus = () => true;
        } catch (_) {}

        // 2. Insert Fullscreen Transparent Lock Overlay to block accidental clicks
        const overlay = document.createElement('div');
        overlay.id = 'austin-autotyper-lock-overlay';
        (document.body || document.documentElement).appendChild(overlay);
        this._overlayEl = overlay;

        // 3. Insert Floating Status HUD
        const hud = document.createElement('div');
        hud.id = 'austin-autotyper-lock-hud';
        hud.innerHTML = `
          <div class="hud-header">
            <div class="hud-title">
              <div class="hud-pulse"></div>
              <span id="austin-hud-status">🔒 Auto-Typing Locked</span>
            </div>
            <div class="hud-actions">
              <button id="austin-hud-pause" class="hud-btn" type="button" title="Pause / Resume (Alt+P)">⏸ Pause</button>
              <button id="austin-hud-stop" class="hud-btn stop" type="button" title="Stop & Unlock (Esc)">⏹ Stop</button>
            </div>
          </div>
          <div class="hud-progress-wrap">
            <div id="austin-hud-bar" class="hud-progress-bar"></div>
          </div>
          <div class="hud-footer">
            <span id="austin-hud-counter">0 / ${totalChars} chars (0%)</span>
            <span class="hud-badge">Esc to Stop</span>
          </div>
        `;
        (document.body || document.documentElement).appendChild(hud);
        this._hudEl = hud;

        hud.querySelector('#austin-hud-pause')?.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            if (this._paused) this.resume(); else this.pause();
        });

        hud.querySelector('#austin-hud-stop')?.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            this.cancel();
        });

        // 4. Capture-phase user event blocker to prevent user intercession
        const BLOCKED_EVENTS = [
            'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick',
            'pointerdown', 'pointerup',
            'touchstart', 'touchend',
            'contextmenu', 'dragstart', 'drop',
            'keydown', 'keypress', 'keyup',
            'selectstart'
        ];

        this._boundBlocker = (e) => {
            if (this._isDispatchingSynthetic || e.__isAutoTyper) return;

            // Allow clicking inside HUD or our in-page sidebar iframe
            if (e.target && (
                (e.target.closest && e.target.closest('#austin-autotyper-lock-hud')) ||
                (e.target.closest && e.target.closest('#austin-inpage-sidebar-iframe')) ||
                (e.target.closest && e.target.closest('#austin-inpage-sidebar-handle'))
            )) {
                return;
            }

            // Emergency abort keys: Esc or Alt+S
            if (e.type === 'keydown' && (e.key === 'Escape' || (e.altKey && (e.code === 'KeyS' || e.key === 's' || e.key === 'S')))) {
                e.preventDefault();
                e.stopImmediatePropagation();
                this.cancel();
                return;
            }

            // Pause toggle shortcut: Alt+P
            if (e.type === 'keydown' && e.altKey && (e.code === 'KeyP' || e.key === 'p' || e.key === 'P')) {
                e.preventDefault();
                e.stopImmediatePropagation();
                if (this._paused) this.resume(); else this.pause();
                return;
            }

            // Allow Alt+C / Alt+H to toggle sidebar
            if (e.type === 'keydown' && e.altKey && (e.code === 'KeyC' || e.code === 'KeyH')) {
                return;
            }

            e.preventDefault();
            e.stopImmediatePropagation();
        };

        BLOCKED_EVENTS.forEach(evt => {
            window.addEventListener(evt, this._boundBlocker, true);
        });

        // 5. Anti-blur listener on window/target so editor caret remains active
        this._boundFocusProtector = (e) => {
            if (!this._locked) return;
            if (e.target === this._activeTarget || e.target === window || e.target === document) {
                e.stopImmediatePropagation();
            }
        };
        ['blur', 'focusout'].forEach(evt => {
            window.addEventListener(evt, this._boundFocusProtector, true);
        });

        this._boundUnloadHandler = () => { this._unlockDocument(); };
        window.addEventListener('pagehide', this._boundUnloadHandler, true);
    }

    _unlockDocument() {
        if (!this._locked) return;
        this._locked = false;

        // Restore document.hasFocus
        if (this._origHasFocus) {
            try { document.hasFocus = this._origHasFocus; } catch (_) {}
            this._origHasFocus = null;
        }

        // Remove capture blockers
        if (this._boundBlocker) {
            const BLOCKED_EVENTS = [
                'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick',
                'pointerdown', 'pointerup',
                'touchstart', 'touchend',
                'contextmenu', 'dragstart', 'drop',
                'keydown', 'keypress', 'keyup',
                'selectstart'
            ];
            BLOCKED_EVENTS.forEach(evt => {
                window.removeEventListener(evt, this._boundBlocker, true);
            });
            this._boundBlocker = null;
        }

        if (this._boundFocusProtector) {
            ['blur', 'focusout'].forEach(evt => {
                window.removeEventListener(evt, this._boundFocusProtector, true);
            });
            this._boundFocusProtector = null;
        }

        if (this._boundUnloadHandler) {
            window.removeEventListener('pagehide', this._boundUnloadHandler, true);
            this._boundUnloadHandler = null;
        }

        if (this._overlayEl) {
            this._overlayEl.remove();
            this._overlayEl = null;
        }

        if (this._hudEl) {
            this._hudEl.remove();
            this._hudEl = null;
        }

        this._activeTarget = null;
    }

    _updateHudProgress(curr, total) {
        if (!this._hudEl) return;
        const pct = Math.min(100, Math.round((curr / total) * 100));
        const bar = this._hudEl.querySelector('#austin-hud-bar');
        if (bar) bar.style.width = pct + '%';
        const counter = this._hudEl.querySelector('#austin-hud-counter');
        if (counter) counter.textContent = `${curr} / ${total} chars (${pct}%)`;
    }

    _findBestEditableTarget() {
        const docsIframe = document.querySelector(".docs-texteventtarget-iframe");
        if (docsIframe && docsIframe.contentDocument) {
            return docsIframe.contentDocument.activeElement || docsIframe.contentDocument.body;
        }
        const pm = document.querySelector(".ProseMirror");
        if (pm) return pm;
        const ce = document.querySelector('[contenteditable="true"], [role="textbox"]');
        if (ce) return ce;
        const inp = document.querySelector('input[type="text"], input:not([type]), textarea');
        if (inp) return inp;
        return document.activeElement;
    }

    dispatchPasteText(target, text) {
        if (!target) return;
        this._isDispatchingSynthetic = true;
        try {
            const dt = new DataTransfer();
            dt.setData("text/plain", text);
            const pe = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
            pe.__isAutoTyper = true;
            target.dispatchEvent(pe);
        } finally {
            this._isDispatchingSynthetic = false;
        }
    }

    stealthType(target, char) {
        if (!target) return;
        this._isDispatchingSynthetic = true;

        try {
            // Google Docs routes keystrokes through a hidden iframe
            let activeTarget = target;
            const docsIframe = document.querySelector(".docs-texteventtarget-iframe");
            if (docsIframe && docsIframe.contentDocument) {
                activeTarget = docsIframe.contentDocument.activeElement || activeTarget;
                try { activeTarget.focus(); } catch (_) {}
            }
            if (!activeTarget) return;

            const targetDoc = activeTarget.ownerDocument || document;

            // Strategy 1: execCommand first — inserts at cursor and fires native
            // input events internally. If it succeeds, we're done (original pattern).
            try {
                if (targetDoc.execCommand('insertText', false, char)) return;
            } catch (_) {}

            // Strategy 2: execCommand failed (background tab, restricted editor).
            // Fall back to manual keyboard event dispatch + DOM insertion.
            const isInputOrTextarea = (activeTarget.tagName === 'INPUT' || activeTarget.tagName === 'TEXTAREA');
            const isContentEditable = !!activeTarget.isContentEditable || (docsIframe && activeTarget === docsIframe.contentDocument?.activeElement);

            const isShift = /[A-Z~!@#$%^&*()_+{}|:"<>?]/.test(char);
            const keyCode = char.charCodeAt(0);
            const keyProps = {
                key: char, code: `Key${char.toUpperCase()}`,
                charCode: keyCode, keyCode, which: keyCode,
                shiftKey: isShift, bubbles: true, cancelable: true
            };

            const kd = new KeyboardEvent("keydown", keyProps);
            kd.__isAutoTyper = true;
            activeTarget.dispatchEvent(kd);

            const kp = new KeyboardEvent("keypress", keyProps);
            kp.__isAutoTyper = true;
            activeTarget.dispatchEvent(kp);

            // DOM insertion fallback
            if (isInputOrTextarea) {
                try {
                    const start = activeTarget.selectionStart ?? activeTarget.value.length;
                    const end = activeTarget.selectionEnd ?? activeTarget.value.length;
                    if (typeof activeTarget.setRangeText === 'function') {
                        activeTarget.setRangeText(char, start, end, 'end');
                    } else {
                        activeTarget.value = activeTarget.value.slice(0, start) + char + activeTarget.value.slice(end);
                        activeTarget.selectionStart = activeTarget.selectionEnd = start + char.length;
                    }
                } catch (_) {
                    try {
                        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(activeTarget, activeTarget.value + char);
                    } catch (_) { activeTarget.value += char; }
                }
                const ie = new Event('input', { bubbles: true });
                ie.__isAutoTyper = true;
                activeTarget.dispatchEvent(ie);
            } else if (isContentEditable) {
                try {
                    const win = targetDoc.defaultView || window;
                    const sel = win.getSelection();
                    if (sel && sel.rangeCount > 0) {
                        const range = sel.getRangeAt(0);
                        range.deleteContents();
                        const textNode = targetDoc.createTextNode(char);
                        range.insertNode(textNode);
                        range.setStartAfter(textNode);
                        range.setEndAfter(textNode);
                        sel.removeAllRanges();
                        sel.addRange(range);
                    } else {
                        activeTarget.textContent += char;
                    }
                } catch (_) {
                    activeTarget.textContent += char;
                }
                try {
                    const ie = new InputEvent("input", { inputType: "insertText", data: char, bubbles: true });
                    ie.__isAutoTyper = true;
                    activeTarget.dispatchEvent(ie);
                } catch (_) {}
            }

            const ku = new KeyboardEvent("keyup", keyProps);
            ku.__isAutoTyper = true;
            activeTarget.dispatchEvent(ku);
        } finally {
            this._isDispatchingSynthetic = false;
        }
    }

    async typeText(element, text) {
        if (!text || typeof text !== 'string') return;
        this._stop = false;
        this._paused = false;

        // Resolve active target
        let target = element;
        if (!target || target === document.body || target === document.documentElement || target.id === 'austin-inpage-sidebar-iframe') {
            target = _lastEditableTarget || this._findBestEditableTarget();
        }
        this._activeTarget = target;

        if (target) {
            try { target.focus({ preventScroll: true }); } catch (_) {}
        }

        // Lock document and show HUD
        this._lockDocument(text.length);

        try {
            for (let i = 0; i < text.length; i++) {
                if (this._stop) break;

                while (this._paused && !this._stop) {
                    await unthrottledSleep(50);
                }
                if (this._stop) break;

                const char = text[i];
                const next = text[i + 1] || '';

                // Maintain focus on target in background tabs
                if (target && document.activeElement !== target) {
                    try { target.focus({ preventScroll: true }); } catch (_) {}
                }

                if (char.codePointAt(0) > 127) {
                    this.dispatchPasteText(target || document.activeElement, char);
                } else {
                    this.stealthType(target || document.activeElement, char);
                }

                this._updateHudProgress(i + 1, text.length);

                // Human-like delays
                let delay;
                if (char === '\n') {
                    delay = 380 + Math.random() * 420;
                } else if ('.!?'.includes(char) && (next === ' ' || next === '\n' || next === '')) {
                    delay = 480 + Math.random() * 380;
                } else if (',;:'.includes(char)) {
                    delay = 150 + Math.random() * 160;
                } else {
                    delay = 50 + Math.random() * 45;
                }

                if (i > 8 && Math.random() < 0.025) {
                    delay += 250 + Math.random() * 300;
                }

                await this._sleep(delay);
            }
        } finally {
            this._unlockDocument();
        }
    }
}

const proAutoTyper = new ProAutoTyper();
window.simulateTyping = (selector, text) => {
    const el = selector ? document.querySelector(selector) : document.activeElement;
    proAutoTyper.typeText(el, text);
};

chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'EXECUTE_AUTO_TYPE' && message.text) {
        proAutoTyper.typeText(document.activeElement, message.text).then(() => {
            try { chrome.runtime.sendMessage({ type: 'TYPING_DONE' }); } catch (_) {}
        });
    }
    if (message.type === 'PAUSE_AUTO_TYPE')  { proAutoTyper.pause(); }
    if (message.type === 'RESUME_AUTO_TYPE') { proAutoTyper.resume(); }
    if (message.type === 'STOP_AUTO_TYPE')   { proAutoTyper.cancel(); }
});

})();
