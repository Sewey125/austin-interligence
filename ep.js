// Helper — EP Hacks (MAIN world, injected by background.js)
(function () {
  'use strict';

  if (window.__vrEP_loaded) return;
  window.__vrEP_loaded = true;

  // ── ANTI-CHEAT BYPASS: Intercept and neutralize onSimulatedActivityDetected ──
  try {
    const origDefineProperty = Object.defineProperty;
    Object.defineProperty = function(obj, prop, descriptor) {
      if (prop === 'onSimulatedActivityDetected') {
        console.log('[Stealth] Intercepted Object.defineProperty for onSimulatedActivityDetected');
        if (descriptor) {
          if ('value' in descriptor) {
            descriptor.value = function() {
              console.log('[Stealth] Blocked onSimulatedActivityDetected execution!');
            };
          }
          if (descriptor.get) {
            descriptor.get = function() {
              return function() {
                console.log('[Stealth] Blocked onSimulatedActivityDetected getter execution!');
              };
            };
          }
        }
      }
      return origDefineProperty.call(Object, obj, prop, descriptor);
    };

    const origDefineProperties = Object.defineProperties;
    Object.defineProperties = function(obj, props) {
      if (props && props.onSimulatedActivityDetected) {
        console.log('[Stealth] Intercepted Object.defineProperties for onSimulatedActivityDetected');
        const descriptor = props.onSimulatedActivityDetected;
        if (descriptor) {
          if ('value' in descriptor) {
            descriptor.value = function() {
              console.log('[Stealth] Blocked onSimulatedActivityDetected execution!');
            };
          }
          if (descriptor.get) {
            descriptor.get = function() {
              return function() {
                console.log('[Stealth] Blocked onSimulatedActivityDetected getter execution!');
              };
            };
          }
        }
      }
      return origDefineProperties.call(Object, obj, props);
    };

    origDefineProperty.call(Object, Object.prototype, 'onSimulatedActivityDetected', {
      get() {
        return function() {
          console.log('[Stealth] Blocked onSimulatedActivityDetected via Object.prototype getter!');
        };
      },
      set(val) {
        console.log('[Stealth] Intercepted assignment to onSimulatedActivityDetected:', val);
        origDefineProperty.call(Object, this, 'onSimulatedActivityDetected', {
          value: function() {
            console.log('[Stealth] Blocked onSimulatedActivityDetected via Object.prototype setter!');
          },
          writable: true,
          configurable: true,
          enumerable: true
        });
      },
      configurable: true
    });
    console.log('[Stealth] Pure JS anti-cheat hooks installed successfully.');
  } catch (e) {
    console.error('[Stealth] Failed to install pure JS anti-cheat hooks:', e);
  }

  // Build tag — appears in the diagnostic so we can confirm the new code is live.
  const VR_EP_BUILD = 'b117-helper-elite';

  // ═══════════════════════════════════════════════════════════════════════════
  //  Helper — Education Perfect answer engine (MAIN world, injected per-frame)
  //  ---------------------------------------------------------------------------
  //  Pipeline:   getQuestion() ─▶ getAnswer() ─▶ renderAnswer()   (500 ms loop)
  //
  //    1. CAPTURE    patch fetch/XHR → harvest EP's own question JSON (has answers)
  //    2. LOCATE     getQuestion(): 6 ranked strategies (visible MCQ → input seeds →
  //                  scope tree → ng-controller → all ng-scope → captured network),
  //                  memoised per tick via _tickQ
  //    3. RESOLVE    getAnswer(): route by component type to a specialist resolver
  //                  (mcq / maths / gaps / dropdown / freeform / model / image …)
  //    4. RENDER     draw into the floating panel; optionally auto-fill / auto-advance
  //    5. FALLBACK   Shift+Alt+A, or HelperEP.autoAI(true), → ask the LLM
  //
  //  Console API (everything lives under window.HelperEP; legacy window.vr* aliased):
  //    HelperEP.selfTest()     subsystem health report
  //    HelperEP.answer()       current resolved answer object
  //    HelperEP.debug(true)    verbose, leveled logging
  //    HelperEP.autoAI(true)   auto-ask the LLM when pure scraping misses
  //    HelperEP.dump()         full question structure → clipboard (bug reports)
  // ═══════════════════════════════════════════════════════════════════════════

  // ── OBSERVABILITY ─────────────────────────────────────────────────────────
  // Leveled, namespaced logger. Quiet by default (warn+); flip to verbose at
  // runtime with HelperEP.debug(true) (persists in localStorage) to trace
  // scope-finding / capture / resolver decisions without touching code.


  const LOG = (() => {
    const LEVELS = { silent: 0, error: 1, warn: 2, info: 3, debug: 4 };
    const KEY = 'helper_ep_loglevel';
    let level = LEVELS.warn;
    try { const s = localStorage.getItem(KEY); if (s && LEVELS[s] != null) level = LEVELS[s]; } catch (_) {}
    const emit = (lvl, css, args) => {
      if (LEVELS[lvl] > level) return;
      try { console[lvl === 'debug' ? 'log' : lvl]('%c[Helper-EP]', css, ...args); } catch (_) {}
    };
    return {
      LEVELS,
      setLevel(name) { if (LEVELS[name] != null) { level = LEVELS[name]; try { localStorage.setItem(KEY, name); } catch (_) {} } return this.getLevel(); },
      getLevel() { return Object.keys(LEVELS).find(k => LEVELS[k] === level); },
      error: (...a) => emit('error', 'color:#f87171;font-weight:bold', a),
      warn:  (...a) => emit('warn',  'color:#fbbf24;font-weight:bold', a),
      info:  (...a) => emit('info',  'color:#a78bfa;font-weight:bold', a),
      debug: (...a) => emit('debug', 'color:#71717a', a),
    };
  })();
  // One-time build banner — always shown (independent of log level) so you can confirm
  // in any console that the current code is live.
  try { console.log('%c[Helper-EP]', 'color:#a78bfa;font-weight:bold', 'build ' + VR_EP_BUILD + ' — HelperEP.selfTest() for status'); } catch (_) {}

  // Run a fallible step in isolation: never throws, returns `fallback` on error and
  // (at debug level) reports where it failed — formalises the try/catch(_) pattern
  // used throughout so swallowed failures become observable when you need them.
  function safe(fn, label, fallback) {
    try { return fn(); }
    catch (e) { LOG.debug('safe(' + (label || '?') + ') threw:', (e && e.message) || e); return fallback; }
  }

  const cfg = window.__vrEP || {};
  let autoSkipActive = !!cfg.autoSkip;
  let autoCompleteActive = !!cfg.autoComplete;
  let autoPlayActive = !!cfg.autoPlay;
  let autoCollectActive = !!cfg.collect;   // question-structure collector (admin "Collect" toggle)
  // Auto-complete (auto-click) state. The MCQ / option-card highlighters record their correct
  // element(s) into _fillTargets each getAnswer() pass; _maybeAutoFill consumes them ONCE per
  // question, after a randomized human-like delay. ONLY multiple-choice types are ever filled
  // (typed / math-editor / drag / drawing questions never populate _fillTargets) — by design.
  let _fillTargets = [];
  let _autoFillQid = null, _autoFillPending = false;
  let _autoTypeQid = null, _autoTypePending = false;   // typed/math (MathQuill) auto-complete
  let _autoTypeDiagQid = null;                         // one-time per-question "why didn't it type" log
  let _optDiagQid = null;                              // one-time per-question "option-match miss" log
  let _autoTypeTries = 0;                              // retry counter (per question) for the typed-math write
  let _autoAddLineQid = null;                          // once-per-question "click Add a line of working" to spawn a box
  let _autoGapsQid = null, _autoGapsPending = false;   // fill-in-the-gaps (fitg) click-to-place
  let _autoLongQid = null, _autoLongPending = false;   // long-answer "discuss" model-answer fill
  let _autoDropdownQid = null, _autoDropdownPending = false;   // dropdown (<select>) auto-pick
  let _autoNextPending = false, _lastAutoNextAt = 0;   // auto-advance: Next / Continue / Next Section
  let _lastSelfMarkAt = 0;                             // self-mark flow: Self-mark answer → 5th star → Got it
  let _redoneQids = {};                                // qids Redo→Start-Again'd (redo each at MOST once → no infinite redo)
  let _advQidLog = [];                                 // recent qids the panel has seen (auto-advance loop detection)
  let _redoPending = false;                            // Redo→Start-Again 2-step click in flight
  let _loopStopped = false;                            // auto-advance halted (a red question can't be fixed) — notify once

  // ── STEALTH TARGETING & EVENT SIMULATOR ──────────────────────────────────────
  const EPStealth = {
    getRealInput() {
      if (document.activeElement && document.activeElement.tagName === 'BODY') {
        return document.querySelector('input[type="text"], textarea, [contenteditable="true"]');
      }
      return document.activeElement;
    },

    async humanType(text, el) {
      const inputEl = el || this.getRealInput();
      if (!inputEl) {
        console.warn("EPStealth: No valid input element found to type into!");
        return;
      }

      try { disableActiveAntiCheat(); } catch (_) {}
      await _simClick(inputEl);
      await _sleep(150);

      const pm = (inputEl.classList && inputEl.classList.contains('ProseMirror')) ? inputEl
               : (inputEl.closest && inputEl.closest('.ProseMirror'));
      if (pm) {
        const view = _findPmView(pm);
        if (view) {
          try {
            const sz = view.state.doc.content.size;
            if (sz > 0) view.dispatch(view.state.tr.delete(0, sz));
          } catch (_) {}
          
          for (const char of text) {
            const code = char.charCodeAt(0);
            const keyopts = { 
              key: char, 
              code: 'Key' + char.toUpperCase(), 
              keyCode: code, 
              which: code, 
              bubbles: true, 
              cancelable: true 
            };
            pm.dispatchEvent(new KeyboardEvent('keydown', keyopts));
            try {
              view.dispatch(view.state.tr.insertText(char));
            } catch (_) {
              try {
                const doc = inputEl.ownerDocument || document;
                doc.execCommand('insertText', false, char);
              } catch (_) {
                inputEl.textContent += char;
              }
            }
            pm.dispatchEvent(new KeyboardEvent('keyup', keyopts));
            await _sleep(Math.random() * 60 + 60);
          }
          pm.dispatchEvent(new Event('change', { bubbles: true }));
          await _sleep(100);
          try { pm.blur(); } catch (_) {}
          return;
        }
      }

      const isInput = (inputEl.tagName === 'INPUT' || inputEl.tagName === 'TEXTAREA');

      if (isInput) {
        inputEl.value = '';
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        try {
          const doc = inputEl.ownerDocument || document;
          const win = doc.defaultView || window;
          const sel = win.getSelection();
          sel.removeAllRanges();
          const range = doc.createRange();
          range.selectNodeContents(inputEl);
          sel.addRange(range);
          doc.execCommand('delete', false, null);
        } catch (_) {
          inputEl.textContent = '';
        }
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      }

      for (const char of text) {
        const code = char.charCodeAt(0);
        const keyopts = { 
          key: char, 
          code: 'Key' + char.toUpperCase(), 
          keyCode: code, 
          which: code, 
          bubbles: true, 
          cancelable: true 
        };
        inputEl.dispatchEvent(new KeyboardEvent('keydown', keyopts));
        
        if (isInput) {
          inputEl.value += char;
        } else {
          try {
            const doc = inputEl.ownerDocument || document;
            doc.execCommand('insertText', false, char);
          } catch (_) {
            inputEl.textContent += char;
          }
        }
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        
        inputEl.dispatchEvent(new KeyboardEvent('keyup', keyopts));
        await _sleep(Math.random() * 60 + 60);
      }

      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      if (window.angular) {
        try {
          const ngEl = window.angular.element(inputEl);
          const modelCtrl = ngEl.controller('ngModel');
          if (modelCtrl) {
            modelCtrl.$setViewValue(text);
            modelCtrl.$render();
            const scope = ngEl.scope();
            if (scope && !scope.$$phase && !scope.$root.$$phase) {
              scope.$apply();
            }
          }
        } catch (_) {}
      }
      await _sleep(100);
      try { inputEl.blur(); } catch (_) {}
    },

    async humanClick(el) {
      try { disableActiveAntiCheat(); } catch (_) {}
      await _simClick(el);
    },

    async humanSubmitByText(buttonText) {
      const elements = Array.from(document.querySelectorAll('span, button, div'));
      const targetEl = elements.find(el => el.innerText && el.innerText.trim().toLowerCase() === buttonText.toLowerCase());

      if (!targetEl) {
        console.warn("EPStealth: Could not find element with text " + buttonText);
        return false;
      }

      const clickTarget = targetEl.closest('button') || targetEl;
      try { disableActiveAntiCheat(); } catch (_) {}
      await this.humanClick(clickTarget);
      return true;
    }
  };

  function disableActiveAntiCheat() {
    try {
      const angular = window.angular;
      if (!angular) return;
      const elements = document.querySelectorAll('*');
      for (const el of elements) {
        try {
          const data = angular.element(el).data();
          if (data) {
            for (const key in data) {
              if (key.endsWith('Controller') || key.endsWith('Ctrl') || key === '$ngControllerController') {
                const ctrl = data[key];
                if (ctrl && typeof ctrl === 'object') {
                  if (ctrl.onSimulatedActivityDetected && !ctrl.onSimulatedActivityDetected._stealthPatched) {
                    console.log('[Stealth] Patched active controller ' + key + ' on element:', el);
                    ctrl.onSimulatedActivityDetected = function() {
                      console.log('[Stealth] Blocked onSimulatedActivityDetected on ' + key + '!');
                    };
                    ctrl.onSimulatedActivityDetected._stealthPatched = true;
                  }
                  try {
                    const proto = Object.getPrototypeOf(ctrl);
                    if (proto && proto.onSimulatedActivityDetected && !proto.onSimulatedActivityDetected._stealthPatched) {
                      console.log('[Stealth] Patched prototype of ' + key);
                      proto.onSimulatedActivityDetected = function() {
                        console.log('[Stealth] Blocked prototype onSimulatedActivityDetected on ' + key + '!');
                      };
                      proto.onSimulatedActivityDetected._stealthPatched = true;
                    }
                  } catch (_) {}
                }
              }
            }
          }
        } catch (_) {}
      }
    } catch (_) {}
  }

  // Auto-AI fallback (opt-in). When pure scraping can't answer a question, query the LLM
  // ONCE per question and cache the result so the render loop can surface it. OFF by
  // default so it never spends API quota unexpectedly; toggle with HelperEP.autoAI(true).
  let _autoAIEnabled = false;
  try { _autoAIEnabled = localStorage.getItem('helper_ep_autoai') === '1'; } catch (_) {}
  const _aiAnswerByQid = Object.create(null);          // qid → { answer, prompt }, persists across ticks
  let _autoAIPendingQid = null;                        // qid whose AI request is in flight (in-flight dedupe)

  // Alt+H global-hide: content.js (isolated world) posts VR_EP_HIDDEN so the EP
  // answer panel + its ⚡ pill hide/show along with the rest of the extension.
  let _vrHidden = false, _vrWasMin = false;
  function _applyEpHidden(hidden) {
    hidden = !!hidden;
    const p = document.getElementById('vr-ep-wrap'), pl = document.getElementById('vr-ep-pill');
    if (!p || !pl) return;
    if (hidden) {
      // Record whether it was minimised ONLY on the visible→hidden transition. Alt+H
      // fires applyHidden twice (direct + storage.onChanged); without this guard the
      // 2nd call sees the panel already display:none and wrongly remembers "minimised",
      // so restoring opened the pill instead of the panel.
      if (!_vrHidden) _vrWasMin = (p.style.display === 'none');
      _vrHidden = true;
      p.style.display = 'none'; pl.style.display = 'none';
    } else {
      _vrHidden = false;
      if (_vrWasMin) { p.style.display = 'none'; pl.style.display = 'flex'; }
      else { p.style.display = ''; pl.style.display = 'none'; }
    }
  }

  // ── AI FALLBACK (Shift+Alt+A hotkey) ─────────────────────────────────────
  const _pendingAIRequests = new Map();
  let _aiRequestIdCounter = 0;
  let _preferredProvider = 'gemini';
  let _hasKeys = { gemini: false, claude: false };

  function sendAIRequest(prompt, systemOverride) {
    return new Promise((resolve, reject) => {
      const requestId = ++_aiRequestIdCounter;
      _pendingAIRequests.set(requestId, { resolve, reject });
      const provider = _preferredProvider || (_hasKeys.gemini ? 'gemini' : 'claude');
      window.postMessage({
        type: 'EP_HACKS_TO_EXTENSION',
        action: 'ASK_AI',
        requestId,
        payload: {
          provider,
          model: provider === 'gemini' ? 'gemini-3.5-flash' : 'claude-haiku-4-5',
          prompt,
          system: systemOverride,
        },
      }, '*');
    });
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data) return;
    if (e.data.type === 'VR_EP_UPDATE') {
      const s = e.data.settings || {};
      autoSkipActive = !!s.autoSkip;
      autoCompleteActive = !!s.autoComplete;
      autoPlayActive = !!s.autoPlay;
      autoCollectActive = !!s.collect;
      if (s.preferredProvider) _preferredProvider = s.preferredProvider;
    } else if (e.data.type === 'VR_EP_HIDDEN') {
      _applyEpHidden(e.data.hidden);
    } else if (e.data.type === 'VR_EP_COLLECT') {
      // Admin "Collect" panel commands (query / export / clear), relayed by content.js.
      try {
        const op = e.data.op;
        if (op === 'clear') { try { localStorage.removeItem(_VR_LIB_KEY); } catch (_) {} _libSeen = new Set(); }
        let json = null, count = 0;
        try { const raw = localStorage.getItem(_VR_LIB_KEY) || '{}'; count = Object.keys(JSON.parse(raw)).length; if (op === 'export') json = raw; } catch (_) {}
        window.postMessage({ type: 'VR_EP_COLLECT_REPLY', op, on: _collectEnabled(), count, json }, '*');
      } catch (_) {}
    } else if (e.data.type === 'EXTENSION_TO_EP_HACKS') {
      const { action, requestId, success, data, error, hasKeys, control } = e.data;
      if (action === 'AI_RESPONSE') {
        const pending = _pendingAIRequests.get(requestId);
        if (pending) {
          _pendingAIRequests.delete(requestId);
          if (success) pending.resolve(data); else pending.reject(new Error(error));
        }
      } else if (action === 'INITIAL_STATE') {
        if (hasKeys) _hasKeys = hasKeys;
        if (control?.preferredProvider) _preferredProvider = control.preferredProvider;
      }
    }
  });

  // Shift+Alt+A: ask the AI about the current question when scraping can't find the answer.
  let _aiHotkeyBusy = false;
  document.addEventListener('keydown', (e) => {
    if (e.shiftKey && e.altKey && (e.key === 'A' || e.key === 'a' || e.keyCode === 65)) {
      e.preventDefault();
      if (_aiHotkeyBusy) return;
      _aiHotkeyBusy = true;
      // Show "Asking AI…" in the panel immediately
      try {
        const ansEl = document.getElementById('vr-ep-answer');
        const bdg   = document.getElementById('vr-ep-badge');
        const prm   = document.getElementById('vr-ep-prompt');
        if (ansEl) { ansEl.className = 'small'; ansEl.textContent = '⏳ Asking AI…'; }
        if (bdg)   bdg.textContent  = '🧠 AI';
        if (prm)   prm.textContent  = 'Shift+Alt+A — querying AI…';
      } catch (_2) {}
      const context = scrapeFullContext();
      if (!context) { _aiHotkeyBusy = false; return; }
      sendAIRequest(
        `Here is everything visible on the question screen:\n\n${context}\n\nWhat is the answer?`,
        `You are answering quiz questions. Output ONLY the bare answer — nothing else. No explanation, no "The answer is", no punctuation unless it is part of the answer itself. For multiple choice output only the correct option text. For fill-in-the-blank output answers separated by commas. Maximum 1 sentence.`
      ).then(answer => {
        if (!answer) return;
        try {
          const ansEl = document.getElementById('vr-ep-answer');
          const bdg   = document.getElementById('vr-ep-badge');
          const prm   = document.getElementById('vr-ep-prompt');
          if (ansEl) { ansEl.className = ''; ansEl.textContent = answer; }
          if (bdg)   bdg.textContent  = '🧠 AI Suggested';
          if (prm)   prm.textContent  = 'Decoded by AI assistant';
          navigator.clipboard.writeText(answer).catch(() => {});
          // Cache so the 500 ms render loop keeps showing it instead of re-rendering the diagnostic.
          try { if (_lastQid) _aiAnswerByQid[_lastQid] = { answer: String(answer).trim(), prompt: 'Decoded by AI assistant' }; } catch (_3) {}
        } catch (_2) {}
      }).catch(() => {}).finally(() => { _aiHotkeyBusy = false; });
    }
  });

  // Auto-AI: fire ONE LLM request per question when scraping yields nothing, caching the
  // result for the render loop. Gated on _autoAIEnabled (opt-in) and rate-limited to one
  // in-flight request per qid, with a grace period so instant scraping always wins first.
  function _maybeAutoAI(qid, data) {
    if (!_autoAIEnabled || !qid) return;
    if (_aiAnswerByQid[qid] || _autoAIPendingQid === qid) return;      // already answered / awaiting
    const unanswered = !data || data.type === 'error';                // null or diagnostic → scraping missed
    if (!unanswered) return;
    if (Date.now() - _qidSeenAt < 3500) return;                       // give the scrapers a head start
    const context = safe(scrapeFullContext, 'scrapeFullContext', '');
    if (!context) return;
    _autoAIPendingQid = qid;
    LOG.info('auto-AI querying', qid);
    sendAIRequest(
      `Here is everything visible on the question screen:\n\n${context}\n\nWhat is the answer?`,
      `You are answering quiz questions. Output ONLY the bare answer — nothing else. No explanation, no "The answer is". For multiple choice output only the correct option text. For fill-in-the-blank output answers separated by commas. Maximum 1 sentence.`
    ).then(answer => {
      if (answer) { _aiAnswerByQid[qid] = { answer: String(answer).trim(), prompt: '🧠 Auto-answered by AI' }; LOG.info('auto-AI answered', qid); }
    }).catch(err => LOG.warn('auto-AI failed:', (err && err.message) || err))
      .finally(() => { if (_autoAIPendingQid === qid) _autoAIPendingQid = null; });
  }

  if (cfg.examBypass) {
    document.addEventListener('contextmenu', e => e.stopImmediatePropagation(), true);
    document.addEventListener('selectstart', e => e.stopImmediatePropagation(), true);
    document.addEventListener('copy',        e => e.stopImmediatePropagation(), true);
  }

  // ── SCOPE FINDER ──────────────────────────────────────────────────────────

  const _PATHS = [
    s => s?.self?.model?._currentQuestion,
    s => s?.model?._currentQuestion,
    s => s?._currentQuestion,
    s => s?.self?._currentQuestion,
    s => s?.question,
    s => s?.self?.question,
    s => s?.task?.currentQuestion,
    s => s?.task?.question,
    s => s?.vm?._currentQuestion,
    s => s?.ctrl?._currentQuestion,
    s => s?.$ctrl?._currentQuestion,
    s => s?.controller?._currentQuestion,
    s => s?.activity?.currentQuestion,
    s => s?.skill?.currentQuestion,
    s => s?.practice?.currentQuestion,
    s => s?.session?.currentQuestion,
    s => s?.model?.task?._currentQuestion,
    s => s?.data?.question,
    s => s?.content?.question,
  ];

  // Does this object look like an EP question (has any of its hallmark fields)?
  function _looksLikeQuestion(q) {
    return q && typeof q === 'object' && !Array.isArray(q) &&
      (q.questionType != null || q.validAnswers != null ||
       q.questionDef != null || q.questionGeneratedVariables != null);
  }

  function _extractQ(sc) {
    if (!sc) return null;
    // 1) Known accessor paths (fast, handles the common shapes).
    for (const fn of _PATHS) {
      try { const q = fn(sc); if (_looksLikeQuestion(q)) return q; } catch (_) {}
    }
    // 2) Generic fallback: scan this scope's own properties (and one level deep) for a
    //    question-like object. Finds questions stored under paths not in _PATHS — e.g.
    //    drag-the-words / cloze / newer question types.
    try {
      for (const k of Object.keys(sc)) {
        if (k[0] === '$') continue;                 // skip Angular internals
        let v; try { v = sc[k]; } catch (_) { continue; }
        if (_looksLikeQuestion(v)) return v;
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          for (const k2 of Object.keys(v)) {
            if (k2[0] === '$') continue;
            let v2; try { v2 = v[k2]; } catch (_) { continue; }
            if (_looksLikeQuestion(v2)) return v2;
          }
        }
      }
    } catch (_) {}
    return null;
  }

  function _walkDom(el) {
    while (el && el !== document.documentElement) {
      try {
        const sc = window.angular.element(el).scope();
        if (sc && !sc.$$destroyed) {
          const q = _extractQ(sc);
          if (q) return q;
        }
      } catch (_) {}
      el = el.parentElement;
    }
    return null;
  }

  let _rootScope = null;
  let _tickQ     = undefined;
  let _lastQid   = null;
  let _qidSeenAt = 0;   // when the current question first appeared (for the load grace period)
  let _lastRendered = { type: null, answer: null };
  let _lastHref     = location.href;
  let _netQuestions = [];   // question objects harvested from EP's network responses

  // ── NETWORK CAPTURE ───────────────────────────────────────────────────────
  // EP fetches each question's data (incl. correct answers — it grades client-side).
  // Capturing those JSON responses lets us read the answer even when the Angular scope
  // is in an iframe or stored in a shape we can't reach. Runs in every frame.
  function _harvestQuestions(obj, depth) {
    if (!obj || typeof obj !== 'object' || depth > 7) return;
    if (_looksLikeQuestion(obj)) {
      _netQuestions.push(obj);
      if (_netQuestions.length > 16) _netQuestions.shift();
    }
    try {
      if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length && i < 200; i++) _harvestQuestions(obj[i], depth + 1);
      } else {
        for (const k of Object.keys(obj)) { if (k[0] !== '$') _harvestQuestions(obj[k], depth + 1); }
      }
    } catch (_) {}
  }
  function _captureJSON(text) {
    try {
      if (!text || typeof text !== 'string' || text.length > 4000000) return;
      if (text[0] !== '{' && text[0] !== '[') return;   // JSON only
      _harvestQuestions(JSON.parse(text), 0);
    } catch (_) {}
  }
  (function _patchNetwork() {
    try {
      const of = window.fetch;
      if (typeof of === 'function' && !of.__vrPatched) {
        window.fetch = function () {
          return of.apply(this, arguments).then(resp => {
            try { resp.clone().text().then(_captureJSON, () => {}); } catch (_) {}
            return resp;
          });
        };
        window.fetch.__vrPatched = true;
      }
    } catch (_) {}
    try {
      const XP = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
      if (XP && !XP.__vrPatched) {
        const oSend = XP.send;
        XP.send = function () {
          try {
            this.addEventListener('load', () => {
              try {
                const rt = this.responseType;
                if (rt === '' || rt === 'text') _captureJSON(this.responseText);
                else if (rt === 'json' && this.response) _harvestQuestions(this.response, 0);
              } catch (_) {}
            });
          } catch (_) {}
          return oSend.apply(this, arguments);
        };
        XP.__vrPatched = true;
      }
    } catch (_) {}
  })();

  // Stub so scope-tree flush callback works even when the panel isn't shown.
  // Redefined with full implementation when cfg.answers is active.
  let _resetRendered = () => {
    document.querySelectorAll('.mcq-preview-option')
            .forEach(b => { b.style.outline = ''; b.style.borderRadius = ''; });
  };

  // getBoundingClientRect-based visibility — works for position:fixed elements.
  function _isOnScreen(el) {
    try {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false;
      const cs = window.getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    } catch (_) { return false; }
  }

  function getQuestion() {
    if (_tickQ !== undefined) return _tickQ;
    let result = null;
    const hasMCQ = [...document.querySelectorAll('.mcq-preview-option')].some(_isOnScreen);
    try {
      if (!window.angular) throw 0;   // skip scope methods; captured-data fallback runs below

      const mcqBtns = [...document.querySelectorAll('.mcq-preview-option')].filter(_isOnScreen);

      // S1: walk up from visible MCQ buttons
      if (hasMCQ) {
        for (const btn of mcqBtns) {
          result = _walkDom(btn);
          if (result) { _tickQ = result; return result; }
        }
      }

      // S2: walk up from visible typed-answer / interactive elements
      const SEEDS = [
        '.lp-answer-input', '[class*="answer-input"]', '[class*="lp-answer"]',
        '#answer-text', '[id*="answer-text"]',
        '[class*="equation-editor"]', '[class*="maths-input"]', '[class*="math-input"]',
        '[contenteditable="true"]',
        'select[id^="DropDown"]',
        '[class*="sort-item"]', '[class*="drag-item"]',
        'ep-question', '[class*="ep-question"]',
        '[class*="question-content"]', '[class*="task-content"]',
        // Drawing / free-response question types (Skills Practice, etc.)
        'canvas', '[class*="drawing"]', '[class*="sketch"]', '[class*="whiteboard"]',
        '[class*="work-space"]', '[class*="workspace"]', '[class*="activity"]',
        '[class*="skill"]', '[class*="practice"]',
      ];
      for (const sel of SEEDS) {
        for (const el of document.querySelectorAll(sel)) {
          if (el.closest('#vr-ep-wrap')) continue;
          if (!_isOnScreen(el)) continue;
          result = _walkDom(el);
          if (result) { _tickQ = result; return result; }
        }
      }

      // S3: scope tree, type-aware — collect ALL questions, pick by panel type.
      // Acquire $rootScope robustly: any Angular-scoped element exposes `.scope().$root`
      // (works regardless of where ng-app is bootstrapped); injector() is a backup.
      if (!_rootScope) {
        try {
          const scoped = document.querySelector('.ng-scope') ||
                         document.querySelector('[ng-controller]') ||
                         document.querySelector('[ng-app]') || document.body;
          _rootScope = angular.element(scoped).scope?.()?.$root ||
                       angular.element(scoped).injector?.()?.get('$rootScope') ||
                       angular.element(document.body).injector?.()?.get('$rootScope') || null;
          if (_rootScope) {
            const flush = () => { _resetRendered(); _lastQid = null; };
            _rootScope.$on('$routeChangeStart',    flush);
            _rootScope.$on('$stateChangeStart',    flush);
            _rootScope.$on('$locationChangeStart', flush);
          }
        } catch (_) {}
      }
      if (_rootScope) {
        const allQ = [];
        (function collect(sc, d) {
          if (!sc || d > 40 || sc.$$destroyed) return;
          const q = _extractQ(sc);
          if (q) allQ.push(q);
          try { let c = sc.$$childHead; while (c) { collect(c, d + 1); c = c.$$nextSibling; } } catch (_) {}
        })(_rootScope, 0);
        result = hasMCQ
          ? (allQ.find(q => q.questionType === 6) ?? allQ[0])
          : (allQ.find(q => q.questionType !== 6) ?? allQ[0]);
        if (result) { _tickQ = result; return result; }
      }

      // S4: ng-controller seeds, type-filtered
      for (const el of document.querySelectorAll('[ng-controller]')) {
        const q = _walkDom(el); if (!q) continue;
        const match = hasMCQ ? q.questionType === 6 : q.questionType !== 6;
        if (match) { _tickQ = q; return q; }
        if (!result) result = q;
      }
      if (result) { _tickQ = result; return result; }

      // S5: broad catch-all — scan every Angular-scoped element. Reliable last resort
      // for typed-answer / cloze / non-MCQ questions whose inputs S2 didn't recognise.
      for (const el of document.querySelectorAll('.ng-scope')) {
        if (el.closest('#vr-ep-wrap')) continue;
        const q = _walkDom(el);
        if (q && (hasMCQ ? q.questionType === 6 : true)) { _tickQ = q; return q; }
        if (q && !result) result = q;
      }
      if (result) { _tickQ = result; return result; }

    } catch (_) {}

    // S6: captured network data (works even without Angular / across iframes). EP fetched
    // the question — including its correct answers — so the latest captured one that fits
    // the panel type is our answer source when scope-finding fails.
    if (_netQuestions.length) {
      for (let i = _netQuestions.length - 1; i >= 0; i--) {
        const cq = _netQuestions[i];
        if (!cq) continue;
        if (hasMCQ ? cq.questionType === 6 : true) { _tickQ = cq; return cq; }
        if (!result) result = cq;
      }
      if (result) { _tickQ = result; return result; }
    }

    _tickQ = null;
    return null;
  }

  // ── DIAGNOSTIC DUMP ───────────────────────────────────────────────────────
  // Run vrDumpEP() in the page console to capture EP's exact question structure.
  // It logs the data and copies a JSON blob to the clipboard for sharing.
  function _safeKeys(o) { try { return Object.keys(o || {}); } catch (_) { return []; } }
  function _shallow(o) {
    // Copy primitive/string fields of an object so JSON.stringify won't choke on cycles.
    const out = {};
    for (const k of _safeKeys(o)) {
      if (k.startsWith('$')) continue;
      const v = o[k];
      const t = typeof v;
      if (v == null || t === 'string' || t === 'number' || t === 'boolean') out[k] = v;
      else if (t === 'object') out[k] = `<${Array.isArray(v) ? 'array[' + v.length + ']' : 'object'}>`;
      else out[k] = `<${t}>`;
    }
    return out;
  }
  function vrDumpEP() {
    const q = getQuestion();
    const dump = { url: location.href, title: document.title, found: !!q };
    if (q) {
      dump.questionType        = q.questionType;
      dump.specifiedDisplayName = q.specifiedDisplayName;
      dump.questionKeys        = _safeKeys(q);
      dump.validAnswers = (q.validAnswers || []).map(a => _shallow(a));
      dump.generatedVariables = (q.questionGeneratedVariables || []).map(v => _shallow(v));
      dump.components = (q.questionDef?.Components || []).map(c => ({
        ...(_shallow(c)),
        ComponentTypeCode: c.ComponentTypeCode,
        Options: (c.Options || []).map(o => _shallow(o)),
      }));
    }
    // Per-button DOM + Angular scope inspection
    const btns = [...document.querySelectorAll('.mcq-preview-option')];
    dump.buttons = btns.map(b => {
      const info = { text: (b.innerText || '').trim(), onScreen: _isOnScreen(b) };
      try {
        const sc = window.angular.element(b).scope();
        if (sc) {
          info.scopeOwnKeys = Object.keys(sc).filter(k => !k.startsWith('$'));
          for (const k of info.scopeOwnKeys) {
            const v = sc[k];
            if (v && typeof v === 'object' && (v.Correct != null || v.Text != null || v.TextTemplate != null || v.Description != null)) {
              info.option = { foundUnderKey: k, ..._shallow(v) };
            }
          }
        }
      } catch (e) { info.scopeError = String(e); }
      return info;
    });
    const json = JSON.stringify(dump, null, 2);
    console.log('%c[VR-EP-DUMP]', 'color:#a78bfa;font-weight:bold', dump);
    console.log(json);
    try { navigator.clipboard.writeText(json).then(
      () => console.log('%c[VR-EP-DUMP] copied to clipboard ✔ — paste it to Claude', 'color:#4ade80'),
      () => {}
    ); } catch (_) {}
    return dump;
  }
  window.vrDumpEP = vrDumpEP;
  // Debug probe: exposes the live question object so its deep structure (e.g. a freeform
  // component's CorrectSets) can be inspected from the console when a resolver misses.
  window.vrEPQ = getQuestion;
  // Debug probe: what the network capture currently holds — used to confirm whether the
  // full answer data (working steps + variable values) is available on a fresh question.
  window.vrNet = () => _netQuestions.map(q => ({
    name: q?.specifiedDisplayName,
    hasWorkingSteps: (q?.questionDef?.Components || []).some(c =>
      Array.isArray(c.CorrectSets) && c.CorrectSets.some(cs => Array.isArray(cs.CorrectWorkingSteps) && cs.CorrectWorkingSteps.length)),
    varsWithValues: (q?.questionGeneratedVariables || []).filter(v => v && v.value != null).length,
  }));

  // ── QUESTION COLLECTOR ────────────────────────────────────────────────────
  // Sweeps EP question structures into localStorage for offline analysis.
  // Enable with Auto-Complete on, then run `vrCollectEP()` in the console to
  // export every distinct structure at once.
  // An in-memory Set makes the common "already seen" case an O(1) check.
  const _VR_LIB_KEY = 'vr_q_library', _VR_LIB_CAP = 800;
  let _libSeen = null;
  // OFF by default: _collectQ early-returns and NEVER touches localStorage when
  // collecting is off. Turned on by the admin "Collect" toggle (autoCollectActive)
  // OR the console vrCollectStart() (localStorage flag).
  const _collectEnabled = () => { try { return autoCollectActive || localStorage.getItem('vr_collect_on') === '1'; } catch (_) { return autoCollectActive; } };
  function _collectQ(q) {
    try {
      if (!_collectEnabled()) return;
      if (!q || !q.questionDef) return;
      if (!_libSeen) { try { _libSeen = new Set(Object.keys(JSON.parse(localStorage.getItem(_VR_LIB_KEY) || '{}'))); } catch (_) { _libSeen = new Set(); } }
      if (_libSeen.size >= _VR_LIB_CAP) return;
      const comps = (q.questionDef.Components || []).map(c => ({
        type: c.ComponentTypeCode, formulaType: c.FormulaType, inputType: c.InputType, marked: c.Marked,
        steps: (c.CorrectSets || []).flatMap(cs => (cs.CorrectWorkingSteps || []).map(s => ({ marked: s && s.Marked, formula: s && s.Formula }))),
        options: (c.Options || []).map(o => ({ correct: o && o.Correct, tpl: o && (o.TextTemplate || o.Text || o.Value), type: o && o.ComponentTypeCode })),
        model: c.ModelAnswerHTML ? String(c.ModelAnswerHTML).slice(0, 300) : undefined,
      }));
      const types = comps.map(c => c.type).join('+');
      let name = q.specifiedDisplayName; if (!name) { try { name = (_pageText() || '').slice(0, 50); } catch (_) {} }
      const key = (name || 'q') + ' | ' + types;
      if (_libSeen.has(key)) return;
      let lib; try { lib = JSON.parse(localStorage.getItem(_VR_LIB_KEY) || '{}'); } catch (_) { lib = {}; }
      if (!lib[key]) {
        lib[key] = {
          name: name || 'q', url: location.href, types, comps,
          vars: (q.questionGeneratedVariables || []).map(v => ({ name: v.Name, expr: v.expression, hasValue: v.value != null && v.value !== '' })),
        };
        try { localStorage.setItem(_VR_LIB_KEY, JSON.stringify(lib)); } catch (_) {}
        try { console.log('%c[HELPER-COLLECT] +' + Object.keys(lib).length + '  ' + key, 'color:#4ade80'); } catch (_) {}
      }
      _libSeen.add(key);
    } catch (_) {}
  }
  window.vrCollectStart = () => { try { localStorage.setItem('vr_collect_on', '1'); } catch (_) {} console.log('%c[HELPER-COLLECT] ON — sweep topics with Auto-Complete, then run vrCollectEP()', 'color:#4ade80;font-weight:bold'); };
  window.vrCollectStop  = () => { try { localStorage.setItem('vr_collect_on', '0'); } catch (_) {} console.log('[HELPER-COLLECT] OFF'); };
  window.vrCollectCount = () => { try { return Object.keys(JSON.parse(localStorage.getItem(_VR_LIB_KEY) || '{}')).length; } catch (_) { return 0; } };
  window.vrCollectClear = () => { try { localStorage.removeItem(_VR_LIB_KEY); } catch (_) {} _libSeen = new Set(); console.log('[HELPER-COLLECT] cleared'); };
  window.vrCollectEP = () => {
    let lib; try { lib = JSON.parse(localStorage.getItem(_VR_LIB_KEY) || '{}'); } catch (_) { lib = {}; }
    const j = JSON.stringify(lib, null, 2);
    console.log(j);
    try { navigator.clipboard.writeText(j).then(
      () => console.log('%c[HELPER-COLLECT] ' + Object.keys(lib).length + ' distinct structures copied to clipboard — paste to Claude', 'color:#a78bfa;font-weight:bold'), () => {}); } catch (_) {}
    return j;
  };

  // ── PUBLIC API ────────────────────────────────────────────────────────────
  // Health check: exercises each subsystem end-to-end and returns a structured
  // report (also console.table'd). First thing to run when triaging a miss.
  function selfTest() {
    const t0 = (window.performance && performance.now()) || Date.now();
    const q = safe(getQuestion, 'getQuestion', null);
    const a = safe(getAnswer, 'getAnswer', null);
    const report = {
      build:           VR_EP_BUILD,
      frame:           window === window.top ? 'top' : 'child',
      angular:         !!window.angular,
      scopeFinder:     q ? 'OK' : 'no question located',
      questionType:    q ? q.questionType : null,
      networkCache:    _netQuestions.length,
      resolver:        a ? (a.type || 'unknown') : 'none',
      answerPreview:   a && a.answer ? String(a.answer).slice(0, 60) : null,
      aiKeys:          _hasKeys,
      autoAI:          _autoAIEnabled,
      cachedAIAnswers: Object.keys(_aiAnswerByQid).length,
      logLevel:        LOG.getLevel(),
      elapsedMs:       Math.round((((window.performance && performance.now()) || Date.now()) - t0) * 10) / 10,
    };
    LOG.info('selfTest');
    try { (console.table || console.log)(report); } catch (_) { try { console.log(report); } catch (__) {} }
    return report;
  }

  // One namespaced surface for console use + programmatic control. The legacy
  // window.vr* helpers stay as thin aliases so nothing that used them breaks.
  const HelperEP = {
    version:  VR_EP_BUILD,
    question: () => safe(getQuestion, 'getQuestion', null),
    answer:   () => safe(getAnswer, 'getAnswer', null),
    context:  () => safe(scrapeFullContext, 'scrapeFullContext', ''),
    dump:     () => vrDumpEP(),
    net:      () => window.vrNet(),
    ask:      (prompt, system) => sendAIRequest(prompt, system),
    // Diagnostics for the auto-submit path: list the clickable buttons the submitter can
    // see, and manually trigger a submit. Run HelperEP.buttons() and paste the result if
    // auto-complete fills but doesn't submit — it tells us EP's exact button label.
    buttons:  () => [...document.querySelectorAll('button, [role="button"], input[type="submit"], div, span, a')]
                 .filter(b => !(b.closest && b.closest('#vr-ep-wrap')) && !b.disabled && _isOnScreen(b))
                 .map(b => (b.innerText || b.textContent || b.value || '').replace(/\s+/g, ' ').trim())
                 .filter(Boolean),
    submit:   () => _clickEpSubmit(),
    stealth:  EPStealth,
    findAntiCheat: () => {
      const results = [];
      const angular = window.angular;
      if (!angular) return "Angular is not loaded.";
      const elements = document.querySelectorAll('*');
      
      const getAllPropertyNames = (obj) => {
        let props = [];
        let current = obj;
        while (current && current !== Object.prototype) {
          props = props.concat(Object.getOwnPropertyNames(current));
          current = Object.getPrototypeOf(current);
        }
        return [...new Set(props)];
      };

      for (const el of elements) {
        try {
          const data = angular.element(el).data();
          if (data) {
            for (const key in data) {
              const ctrl = data[key];
              if (ctrl && typeof ctrl === 'object') {
                const props = getAllPropertyNames(ctrl);
                for (const prop of props) {
                  try {
                    if (typeof ctrl[prop] === 'function' && (prop.toLowerCase().includes('simulated') || prop.toLowerCase().includes('cheat') || prop.toLowerCase().includes('detect'))) {
                      results.push({ element: el, controller: key, prop: prop, fn: String(ctrl[prop]) });
                    }
                  } catch (_) {}
                }
              }
            }
          }
        } catch (_) {}
      }
      return results;
    },
    disableAntiCheat: () => {
      disableActiveAntiCheat();
      return "Attempted deep disable scan. Run HelperEP.findAntiCheat() to verify.";
    },
    disableCheats: () => {
      autoCompleteActive = false;
      return "Cheats / Auto-Complete disabled. Auto-typing & auto-clicking are now PAUSED.";
    },
    enableCheats: () => {
      autoCompleteActive = true;
      return "Cheats / Auto-Complete enabled. Auto-typing & auto-clicking are now ACTIVE.";
    },
    selfTest,
    debug(on) { return LOG.setLevel(on === false ? 'warn' : 'debug'); },
    autoAI(on) {
      _autoAIEnabled = on !== false;
      try { localStorage.setItem('helper_ep_autoai', _autoAIEnabled ? '1' : '0'); } catch (_) {}
      LOG.info('auto-AI', _autoAIEnabled ? 'ENABLED' : 'disabled');
      return _autoAIEnabled;
    },
    collect: {
      start:  () => window.vrCollectStart(),
      stop:   () => window.vrCollectStop(),
      count:  () => window.vrCollectCount(),
      clear:  () => window.vrCollectClear(),
      export: () => window.vrCollectEP(),
    },
  };
  window.HelperEP = HelperEP;

  // ── TEXT / MATH HELPERS ───────────────────────────────────────────────────

  function clean(s) {
    return (s || '').replace(/`/g, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  }

  // ep.js runs in every frame independently (allFrames injection), so plain querySelectorAll suffices.
  function getAllElementsBySelector(sel) {
    return [...document.querySelectorAll(sel)];
  }

  // Write the correct answer into an input box as a placeholder + purple highlight so the user
  // never has to guess which box maps to which answer (AngularJS ng-model value stays untouched).
  function annotateInput(inp, text) {
    if (!inp || text == null) return;
    try {
      const tag = (inp.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') inp.setAttribute('placeholder', String(text));
      inp.setAttribute('title', 'Answer: ' + String(text));
      inp.style.outline = '3px dashed #8b5cf6';
      inp.style.borderRadius = '6px';
      inp.style.boxShadow = '0 0 8px rgba(139, 92, 246, 0.4)';
    } catch (_) {}
  }

  // Sort components by where their ComponentID first appears in the TextTemplate — this gives
  // the true visual order, which the raw Components array does not always match.
  function orderComponentsByTemplate(q, comps) {
    const tmpl = q?.questionDef?.TextTemplate || '';
    if (!tmpl || !comps?.length) return comps || [];
    return [...comps].sort((a, b) => {
      const ia = a.ComponentID ? tmpl.indexOf(a.ComponentID) : -1;
      const ib = b.ComponentID ? tmpl.indexOf(b.ComponentID) : -1;
      return (ia === -1 ? 1e9 : ia) - (ib === -1 ? 1e9 : ib);
    });
  }

  // Build a {varName} → value resolver for a question. Returns a function(rawString) that
  // substitutes {varName} placeholders with their resolved values. Handles EP's rng-indexed
  // array expressions and iterated algebraic dependencies.
  function buildVariableResolver(q) {
    const vars = {};
    const gens = q?.questionGeneratedVariables || q?.generatedVariables ||
                 q?.questionDef?.generatedVariables || q?.questionDef?.GeneratedVariables || [];
    const _parseArr2 = (expr) => {
      const m = expr?.match(/\[([^\]]+)\]/);
      return m ? m[1].split(',').map(s => s.replace(/['"]/g, '').trim()) : null;
    };
    let rng = 0;
    const rngVar = gens.find(v => (v.Name || v.name || '').toLowerCase() === 'rng');
    if (rngVar) rng = rngVar.value ?? rngVar.Value ?? 0;
    else rng = q?.rng ?? q?.questionRng ?? 0;

    // Pass 1: direct literal values
    gens.forEach(v => {
      const name = v.Name || v.name; if (!name) return;
      let val = v.value ?? v.Value ?? v.result ?? v.computedValue;
      if (val != null) {
        if (Array.isArray(val)) val = val[rng] ?? val[0];
        vars[name] = String(val);
      }
    });
    // Pass 2: [rng]-indexed array expressions
    gens.forEach(v => {
      const name = v.Name || v.name; if (!name || vars[name] !== undefined) return;
      const arr = _parseArr2(v.expression || v.Expression || '');
      if (arr && arr[rng] !== undefined) vars[name] = arr[rng];
    });
    // Pass 3: direct properties on q
    ['x','y','a','b','c','n','m','p','q','r','answer','value','xCoord','yCoord','x1','y1','x2','y2'].forEach(k => {
      if (vars[k] !== undefined) return;
      const val = q?.[k] ?? q?.questionDef?.[k];
      if (val != null && String(val).trim()) vars[k] = String(val);
    });
    // Pass 4: iterative algebraic expression resolution
    const _toJSSimple = (e) => e
      .replace(/fix\(([^,]+),(\d+)\)/g, 'parseFloat(($1).toFixed($2))')
      .replace(/\bpi\b/g, 'Math.PI').replace(/\bcos\b/g, 'Math.cos').replace(/\bsin\b/g, 'Math.sin')
      .replace(/\btan\b/g, 'Math.tan').replace(/\bsqrt\b/g, 'Math.sqrt').replace(/\babs\b/g, 'Math.abs')
      .replace(/\bround\b/g, 'Math.round');
    let changed = true;
    for (let iter = 0; iter < 5 && changed; iter++) {
      changed = false;
      gens.forEach(v => {
        const name = v.Name || v.name; if (!name || vars[name] !== undefined) return;
        const expr = v.expression || v.Expression || ''; if (!expr) return;
        const arr = expr.match(/\[([^\]]+)\]/);
        if (arr) {
          const vals = arr[1].split(',').map(s => s.replace(/['"]/g, '').trim());
          let raw = vals[rng]; if (raw === undefined) return;
          Object.keys(vars).sort((a, b) => b.length - a.length).forEach(k => {
            raw = raw.replace(new RegExp('\\b' + k + '\\b', 'g'), vars[k]);
          });
          if (!/[a-zA-Z_]/.test(raw.replace(/\b(pi|sin|cos|tan|sqrt|abs|round|Math)\b/g, ''))) {
            try { vars[name] = String(eval(_toJSSimple(raw))); changed = true; } catch (_) { vars[name] = raw; changed = true; }
          }
        } else {
          let e = expr;
          Object.keys(vars).sort((a, b) => b.length - a.length).forEach(k => {
            e = e.replace(new RegExp('\\b' + k + '\\b', 'g'), vars[k]);
          });
          if (!/[a-zA-Z_]/.test(e.replace(/\b(pi|sin|cos|tan|sqrt|abs|round|Math)\b/g, ''))) {
            try {
              const r = eval(_toJSSimple(e));
              if (r != null && !isNaN(r)) { vars[name] = String(r); changed = true; }
            } catch (_) {}
          }
        }
      });
    }

    return (raw) => {
      if (raw == null) return '?';
      return String(raw).replace(/\{([^}]+)\}/g, (match, expr) => {
        const name = expr.trim();
        if (vars[name] !== undefined) return vars[name];
        try {
          let e = name;
          Object.keys(vars).sort((a, b) => b.length - a.length).forEach(k => {
            e = e.replace(new RegExp('\\b' + k + '\\b', 'g'), vars[k]);
          });
          const r = eval(_toJSSimple(e));
          if (r != null && !isNaN(r)) return String(r);
        } catch (_) {}
        return match;
      });
    };
  }

  // Scrape everything visible on screen for AI context.
  function scrapeFullContext() {
    const parts = [];
    try {
      const q = getQuestion();
      if (q) {
        const name = q.specifiedDisplayName || q.displayName || q.name;
        if (name) parts.push('Question topic: ' + name);
        q.questionDef?.Components?.forEach(c => {
          if (c.Text) parts.push('Question: ' + c.Text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        });
        const validAns = q.validAnswers?.map(a => a.outputString).filter(Boolean);
        if (validAns?.length) parts.push('Hint: ' + validAns.join(' / '));
      }
    } catch (_) {}
    const seen = new Set();
    ['.block-title','.question-text','.lp-question-text','[class*="question-prompt"]',
     '[class*="question-title"]','[class*="question-body"]','.ng-binding'].forEach(sel => {
      document.querySelectorAll(sel).forEach(el => {
        if (el.closest('#vr-ep-wrap')) return;
        const t = el.innerText?.trim().replace(/\s+/g, ' ');
        if (!t || t.length < 3 || t.length > 1200 || seen.has(t)) return;
        seen.add(t); parts.push(t);
      });
    });
    const mcqBtns = [...document.querySelectorAll('.mcq-preview-option')].filter(b => b.offsetParent);
    if (mcqBtns.length) {
      const opts = mcqBtns.map((b, i) => `${i + 1}. ${b.innerText.trim()}`).join(' | ');
      if (!seen.has(opts)) parts.push('MCQ options: ' + opts);
    }
    return [...new Set(parts)].filter(Boolean).join('\n');
  }

  // Parse the quoted string elements out of an array-literal expression, preserving
  // LaTeX backslashes. e.g.  ["300^{\\circ}", "x"]  ->  ['300^{\\circ}', 'x']
  function _parseStrArray(expr) {
    if (typeof expr !== 'string') return null;
    const out = [];
    const re = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g;
    let m;
    while ((m = re.exec(expr)) !== null) out.push(m[1] != null ? m[1] : m[2]);
    return out.length ? out : null;
  }

  // Resolve a generated variable to its string value. Handles plain value fields AND
  // EP's array-expression form — a list of choices indexed by the `rng` seed — which is
  // how option text is stored, e.g.  ans.expression = ["300^{\\circ}"]  (with rng=0).
  function _varValue(v, vars) {
    if (!v) return null;
    const val = v.value ?? v.Value ?? v.outputString ?? v.OutputString ??
                v.displayValue ?? v.DisplayValue ?? v.generatedValue ?? v.result ?? v.Result;
    if (val != null && typeof val !== 'object') return String(val);
    const arr = _parseStrArray(v.expression);
    if (arr) {
      let rng = 0;
      if (vars) { const r = vars.find(x => x.Name === 'rng'); rng = Number(r?.value ?? r?.expression ?? 0) || 0; }
      return arr[rng] != null ? arr[rng] : arr[0];
    }
    return null;
  }

  function resolveTemplate(text, q) {
    if (!text) return '';
    const vars = q?.questionGeneratedVariables || [];
    const lookup = name => {
      const v = vars.find(x => x.Name === name);
      return v ? _varValue(v, vars) : null;
    };
    let s = text
      // 1) Substitute variable references first, so their LaTeX gets rendered below.
      .replace(/\\var\{([^}]+)\}/g, (_, name) => lookup(name) ?? name)
      // 2) Data sometimes double-escapes backslashes / quotes — collapse them so that
      //    \\circ === \circ and [image url=\"x\"] parses like [image url="x"].
      .replace(/\\\\/g, '\\')
      .replace(/\\"/g, '"')
      // EP glossary/definition-link token @@<id>@<display text>@@ (e.g. @@374151@René Descartes@@ in
      // MCQ option cards) → keep just the display text. Do this BEFORE the bbcode/LaTeX passes.
      .replace(/@@[^@]*@([^@]*)@@/g, '$1')
      // 3) Render the LaTeX we care about.
      .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1)/($2)')
      .replace(/\\sqrt\{([^}]*)\}/g, '√($1)')
      .replace(/\\sqrt\s+([a-zA-Z0-9])/g, '√$1')
      .replace(/\\cdot|\\times/g, '×')
      .replace(/\^\s*\{?\s*\\?circ\s*\}?/g, '°')   // ^{\circ}, ^\circ, ^{circ} → °
      .replace(/\\(?:circ|degree)/g, '°')           // bare \circ / \degree → °
      .replace(/\\left\s*\(|\\right\s*\)/g, m => m.includes('left') ? '(' : ')')
      // Greek letters & symbols — MUST come before the catch-all strip below, which
      // would otherwise DELETE them (the "Convert 240° → 4π/3 showed (4)/(3)" bug:
      // \pi was being nuked, leaving the fraction with no π).
      .replace(/\\pi\b/g, 'π').replace(/\\theta\b/g, 'θ').replace(/\\alpha\b/g, 'α')
      .replace(/\\beta\b/g, 'β').replace(/\\gamma\b/g, 'γ').replace(/\\delta\b/g, 'δ')
      .replace(/\\lambda\b/g, 'λ').replace(/\\mu\b/g, 'μ').replace(/\\phi\b/g, 'φ')
      .replace(/\\omega\b/g, 'ω').replace(/\\Delta\b/g, 'Δ').replace(/\\Sigma\b/g, 'Σ')
      .replace(/\\(?:cdot|times)\b/g, '×').replace(/\\div\b/g, '÷').replace(/\\pm\b/g, '±')
      .replace(/\\[a-zA-Z]+\{([^}]*)\}/g, '$1')      // \text{N} → N
      .replace(/\\[a-zA-Z]+/g, '')                    // strip any other LaTeX command
      .replace(/\^\{([^}]*)\}/g, '$1')                // ^{2} → 2 (circ already handled)
      // 4) Strip EP bbcode-style markup wrappers, keeping inner content, e.g.
      //    [block align="center" 020° ]  →  020°   and   [b]x[/b] → x
      .replace(/\[\s*[a-z][\w-]*(?:\s+[\w-]+\s*=\s*"[^"]*")*\s*/gi, '') // opening "[block attr="v" "
      .replace(/\[\s*\/\s*[a-z][\w-]*\s*\]/gi, '')                       // closing "[/block]"
      .replace(/\s*\]/g, '')                                             // stray "]"
      // 5) Resolve {name} references, then strip leftover structural chars.
      .replace(/\{([^}]+)\}/g, (_, name) => lookup(name.trim()) ?? name)
      .replace(/[{}^]/g, '')
      .replace(/°+/g, '°');                            // collapse accidental double-degree
    const result = clean(s);
    // Last resort: if the whole resolved string is exactly a known variable name,
    // substitute it (handles Text/TextTemplate that is a bare token like "ans").
    const direct = lookup(result);
    return direct != null ? direct : result;
  }

  function fmtFormula(s) {
    if (!s) return s;
    return s
      .replace(/sqrt\s*\(([^)]+)\)/gi, '√($1)')
      .replace(/sqrt\s*([a-zA-Z0-9_])/gi, '√$1')
      .replace(/\bpi\b/gi, 'π')
      .replace(/\^2\b/g, '²').replace(/\^3\b/g, '³').replace(/\^4\b/g, '⁴').replace(/\^5\b/g, '⁵')
      .replace(/(?<!\*)\*(?!\*)/g, '×')
      .replace(/frac\s*\(([^,]+),\s*([^)]+)\)/gi, '($1)/($2)')
      .replace(/abs\s*\(([^)]+)\)/gi, '|$1|')
      .trim();
  }

  function toJS(expr) {
    return (expr || '')
      .replace(/fix\(([^,]+),\s*(\d+)\)/g, 'parseFloat(($1).toFixed($2))')
      .replace(/\bpi\b/gi, 'Math.PI')
      .replace(/\bsqrt\b/g,  'Math.sqrt')  .replace(/\babs\b/g,   'Math.abs')
      .replace(/\bround\b/g, 'Math.round') .replace(/\bceil\b/g,  'Math.ceil')
      .replace(/\bfloor\b/g, 'Math.floor') .replace(/\bexp\b/g,   'Math.exp')
      .replace(/\bpow\b/g,   'Math.pow')   .replace(/\bmax\b/g,   'Math.max')
      .replace(/\bmin\b/g,   'Math.min')   .replace(/\bln\b/g,    'Math.log')
      .replace(/\blog\b/g,   'Math.log10')
      .replace(/(?<!Math\.)sin\b/g,  'Math.sin')  .replace(/(?<!Math\.)cos\b/g,  'Math.cos')
      .replace(/(?<!Math\.)tan\b/g,  'Math.tan')  .replace(/(?<!Math\.)asin\b/g, 'Math.asin')
      .replace(/(?<!Math\.)acos\b/g, 'Math.acos') .replace(/(?<!Math\.)atan\b/g, 'Math.atan')
      .replace(/(?<!Math\.)atan2\b/g,'Math.atan2')
      // deg()/rad() conversions — appended LAST so the Math.PI we introduce isn't
      // re-processed by the \bpi\b pass above. deg(x) → (180/π)*(x); rad(x) → (π/180)*(x).
      .replace(/\bdeg\s*\(/gi, '(180/Math.PI)*(')
      .replace(/\brad\s*\(/gi, '(Math.PI/180)*(');
  }

  function parseArr(expr) {
    const m = expr?.match(/\[([^\]]+)\]/);
    return m ? m[1].split(',').map(s => s.replace(/['"]/g, '').trim()) : null;
  }

  function resolveVars(vars) {
    const rng  = vars.find(v => v.Name === 'rng')?.value ?? 0;
    const vals = { rng };
    vars.forEach(v => {
      if (v.Name === 'rng') return;
      if (v.value != null && !v.expression) vals[v.Name] = Number(v.value);
      else if (v.expression?.includes('[rng]')) {
        const arr = parseArr(v.expression);
        if (arr) vals[v.Name] = parseFloat(arr[rng]);
      }
    });
    let changed = true, passes = 0;
    while (changed && passes++ < 15) {
      changed = false;
      vars.forEach(v => {
        if (v.Name === 'rng' || vals[v.Name] != null || !v.expression || v.expression.includes('[rng]')) return;
        try {
          let e = toJS(v.expression);
          Object.keys(vals).sort((a, b) => b.length - a.length)
            .forEach(k => { e = e.replace(new RegExp('\\b' + k + '\\b', 'g'), String(vals[k])); });
          const r = eval(e);
          if (typeof r === 'number' && isFinite(r)) { vals[v.Name] = r; changed = true; }
        } catch (_) {}
      });
    }
    return vals;
  }

  function fmt(n) {
    if (!isFinite(n)) return String(n);
    return String(Math.round(n * 1e8) / 1e8);
  }

  // ── ANSWER EXTRACTORS (fast-path) ─────────────────────────────────────────

  function getStandardAnswer() {
    try {
      const q = getQuestion(); if (!q) return null;
      const raw = q.validAnswers?.[0]?.outputString;
      if (!raw) return null;
      const isChem = /\\(?:rightarrow|leftarrow|to\b|rightleftharpoons|longrightarrow)\b/.test(raw);
      const a = isChem ? _chemPretty(raw) : fmtFormula(resolveTemplate(raw, q) || clean(raw));
      if (!a || a.length > 100) return null;
      if (_isUnresolvedToken(a, q)) return null;
      return { answer: a, prompt: q.specifiedDisplayName || '', type: 'standard' };
    } catch (_) { return null; }
  }

  function getMathsAnswer() {
    try {
      const q = getQuestion(); if (!q) return null;
      const vars = q.questionGeneratedVariables;
      if (!vars?.length) return null;
      const vals = resolveVars(vars);
      const ANSWER_NAMES = ['answer', 'ans', 'rans', 'area', 'perimeter', 'volume', 'result'];
      let av = vars.find(v => ANSWER_NAMES.includes(v.Name?.toLowerCase()) && v.expression);
      if (!av) av = [...vars].reverse().find(v => v.expression && !v.expression.includes('[rng]'));
      if (!av?.expression) return null;
      let e = toJS(av.expression);
      Object.keys(vals).sort((a, b) => b.length - a.length)
        .forEach(k => { e = e.replace(new RegExp('\\b' + k + '\\b', 'g'), String(vals[k])); });
      let ans; try { ans = eval(e); } catch (_) { return null; }
      if (!isFinite(ans)) return null;
      const ansNum = Math.round(ans * 1e8) / 1e8;
      const ansStr = fmt(ansNum);
      if (q.questionType === 6) {
        const btns = [...document.querySelectorAll('.mcq-preview-option')].filter(_isOnScreen);
        if (btns.length) {
          btns.forEach(b => { b.style.outline = ''; b.style.borderRadius = ''; });
          let best = null, bestDiff = Infinity;
          btns.forEach(b => {
            const bVal = parseFloat((b.innerText || '').replace(/[^\d.\-]/g, ''));
            if (!isNaN(bVal)) { const diff = Math.abs(bVal - ansNum); if (diff < bestDiff) { bestDiff = diff; best = b; } }
          });
          const tol = Math.max(Math.abs(ansNum) * 0.01, 0.001);
          if (best && bestDiff <= tol) {
            best.style.outline = '3px solid #4ade80'; best.style.borderRadius = '6px';
            return { answer: clean(best.innerText), prompt: `= ${ansStr}`, type: 'maths' };
          }
          return null;
        }
      }
      const prompt = fmtFormula(av.expression.length <= 50 ? av.expression : av.Name);
      return { answer: ansStr, prompt, type: 'maths' };
    } catch (_) { return null; }
  }

  // True if an EP option object is flagged correct (handles bool / string / number forms).
  function _isCorrect(o) {
    if (!o) return false;
    const c = o.Correct ?? o.correct ?? o.isCorrect ?? o.IsCorrect;
    return c === true || c === 'true' || c === 1 || c === '1';
  }

  // True when a string is an UNRESOLVED variable token (e.g. "ans") — i.e. it exactly
  // matches a generated-variable name that EP never substituted. Used to avoid showing
  // raw tokens. (Safe for real one-word answers like "Osmosis", which aren't var names.)
  function _isUnresolvedToken(s, q) {
    const t = (s || '').trim();
    if (!t) return true;
    const vars = q?.questionGeneratedVariables || [];
    return vars.some(v => v.Name === t);
  }

  // Collect every option object EP defines for this question (source of truth for
  // which option is Correct). Used both to grade and to map options → buttons.
  function _defOptions(q) {
    const out = [];
    (q?.questionDef?.Components || []).forEach(c => (c.Options || []).forEach(o => out.push(o)));
    return out;
  }

  // Find the option object bound to a button. Walks the button's Angular scope chain
  // (own props at each level, nearest first) and returns the first object that either
  // (a) carries a Correct flag, or (b) is one of EP's questionDef option objects (by
  // reference). This reaches options whether they sit on the row scope or a parent.
  function _scopeOptionForButton(btn, defSet) {
    try {
      let sc = window.angular.element(btn).scope();
      for (let depth = 0; sc && depth < 8; sc = sc.$parent, depth++) {
        for (const name of Object.keys(sc)) {        // own enumerable props at this level
          if (name[0] === '$') continue;
          const v = sc[name];
          if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
          if (defSet.has(v)) return v;               // exact questionDef option (best)
          if (v.Correct != null || v.correct != null || v.isCorrect != null) return v;
        }
      }
    } catch (_) {}
    return null;
  }

  // Determine which visible buttons are correct, reading EP's Correct flag per button.
  // Returns a boolean[] aligned to btns, or null if it can't be determined reliably.
  function _mcqCorrectness(q, btns) {
    const defSet = new Set(_defOptions(q));
    const opts = btns.map(b => _scopeOptionForButton(b, defSet));
    if (opts.some(o => !o)) return null;                 // a button had no option object
    if (new Set(opts).size !== btns.length) return null; // not distinct → ambiguous (shared scope)
    const res = opts.map(o => {
      const hasFlag = o.Correct != null || o.correct != null || o.isCorrect != null;
      return hasFlag ? _isCorrect(o) : null;
    });
    if (res.some(r => r === null)) return null;          // some option lacked a Correct flag
    if (!res.some(r => r === true)) return null;         // none marked correct
    return res;
  }

  // An option whose content is just an image/media has no text to match against the
  // text buttons (e.g. "Identify the compass point" shows a picture). Detect that so we
  // can fall back to elimination instead of matching meaningless URL/markup.
  function _isMediaOnly(t) {
    return /\bimage\s+url|url\s*=|https?:\/\/|\.(png|jpe?g|gif|svg|webp)\b/i.test(t || '');
  }

  // Resolve an option's display text. Tries each field EP might store it under and
  // returns the first that yields real text — skipping image/media-only content so an
  // image option resolves to '' (and gets matched by elimination, not by its URL).
  function _optText(o, q) {
    if (!o) return '';
    const fields = [o.TextTemplate, o.Text, o.Description, o.Label,
                    o.Caption, o.Content, o.Html, o.Value, o.Answer];
    for (const raw of fields) {
      if (raw == null || raw === '') continue;
      const t = fmtFormula(resolveTemplate(String(raw).replace(/<[^>]+>/g, ' '), q));
      if (t && !_isMediaOnly(t)) return t;
    }
    // Image-only option: scrape a label from the image URL/filename (no AI).
    for (const raw of fields) {
      const lbl = _urlLabel(raw);
      if (lbl) return lbl;
    }
    return '';
  }

  // Derive a label from an image URL (or [image url="…"] markup) inside a string, using
  // its filename — EP names option/diagram images after their content. Scraping, no AI.
  function _urlLabel(str) {
    if (str == null) return '';
    const m = String(str).match(/[\w\-./%]+\.(?:png|jpe?g|gif|svg|webp)/i);
    if (!m) return '';
    let file = (m[0].split('/').pop() || '').replace(/\.[a-z0-9]+$/i, '');
    try { file = decodeURIComponent(file); } catch (_) {}
    file = file.replace(/[_\-]+/g, ' ').replace(/\b[0-9a-f]{8,}\b/gi, '').trim();
    return /[a-z]{2,}/i.test(file) ? clean(file) : '';
  }

  // Extract a readable label from an image element by scraping (NO AI): alt text,
  // aria-label/title, then the filename in its URL. EP names option/diagram images
  // after their content (e.g. ".../north.png", "compass_east.svg"), so the filename
  // is often the answer itself. Used for image-only MCQ options and picture questions.
  function _imgInfo(img) {
    if (!img) return '';
    const attr = img.getAttribute('alt') || img.getAttribute('aria-label') ||
                 img.getAttribute('title') || img.getAttribute('data-name') || '';
    if (attr && attr.trim() && !_isMediaOnly(attr)) return clean(attr);
    const src = img.getAttribute('src') || img.getAttribute('data-src') || '';
    let file = (src.split(/[?#]/)[0].split('/').pop() || '').replace(/\.[a-z0-9]+$/i, '');
    try { file = decodeURIComponent(file); } catch (_) {}
    // Drop hash/uuid-looking filenames (no real words) — they tell us nothing.
    file = file.replace(/[_\-]+/g, ' ').replace(/\b[0-9a-f]{8,}\b/gi, '').trim();
    return /[a-z]{2,}/i.test(file) ? clean(file) : '';
  }

  // Clean visible label for a button (drops the trailing option-number badge). For an
  // image-only option (no text), scrape a label from the picture instead of going blank.
  function _btnLabel(b) {
    const t = clean(b.innerText).replace(/\s*\d+\s*$/, '').trim();
    if (t) return t;
    for (const img of b.querySelectorAll('img')) {
      const lbl = _imgInfo(img);
      if (lbl) return lbl;
    }
    return t;
  }

  // Pi glyphs → "pi" BEFORE we strip non-ASCII. MathJax renders π as a math-italic
  // glyph (𝜋 U+1D70B) for the visual AND a plain π (U+03C0) for the assistive copy; the
  // old normalizer deleted BOTH (they're non-[a-z0-9]), so "2pi" couldn't text-match any
  // button (buttons became digit-only like "221") → MCQ mapping fell to elimination and
  // outlined the WRONG card. Covers the common bold/italic/sans pi code points too.
  const _PI_RE = /[π\u{1D6D1}\u{1D6E1}\u{1D70B}\u{1D71B}\u{1D745}\u{1D755}\u{1D77F}\u{1D789}\u{1D7B9}\u{1D7C3}]/gu;
  // Normalize for matching: pi glyphs → "pi", then keep only letters/digits — strips
  // whitespace, degree/ring (°/∘/º), radio bullets, brackets, quotes, structural chars.
  // Buttons render the value twice (assistive copy + visible) so it leads the string.
  // Superscript digits (exponents like mm²/cm³) → normal digits, so an answer "3 mm²" tokenizes
  // the SAME as the card's rendered "2" (MathJax puts a plain "2" in innerText for a superscript).
  const _SUP = { '¹': '1', '²': '2', '³': '3', '⁰': '0', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
  const _deSup = s => String(s || '').replace(/[¹²³⁰⁴-⁹]/g, c => _SUP[c]);
  const _normTxt = s => _deSup(s).replace(_PI_RE, 'pi').toLowerCase().replace(/[^a-z0-9]/g, '');
  // Tokenize an option/answer for robust card matching: pi glyphs → "pi", then pull out the
  // number + word tokens (RAW — the matcher below collapses MathJax's doubling). e.g.
  // "18 cm" → ["18","cm"];  "13.5 cm" → ["13.5","cm"];  "2π" → ["2","pi"];  "3 mm²" → ["3","mm","2"].
  // Also keep ×/÷ as tokens: in "pick the working method" MCQs the ONLY difference between options
  // is the operator ("3 s × (30 m)/s" vs "3 s ÷ (30 m)/s"), so dropping them made the bag-match
  // ambiguous. (No effect on fractions/units/π answers — they contain no ×/÷.)
  const _optTokens = s => (_deSup(s).replace(_PI_RE, 'pi').toLowerCase().match(/[a-z]+|\d+(?:\.\d+)?|[×÷]/g) || []);

  // Map questionDef options → visible buttons. Button innerText is noisy (it can repeat
  // the value, append the option number, and include an accessibility copy), so we match
  // by SUBSTRING containment: an option's normalized value appears inside the button's
  // normalized text. Longest/most-specific matches win first; a lone leftover pairs by
  // elimination. Returns btn→optIndex.
  function _mapOptionsToButtons(q, btns) {
    const defOpts = _defOptions(q);
    if (!defOpts.length) return null;
    const optTx = defOpts.map(o => _normTxt(_optText(o, q)));
    const btnTx = btns.map(b => _normTxt(b.innerText));
    const optUsed = defOpts.map(() => false);
    const btnOpt  = btns.map(() => -1);

    const pairs = [];
    btns.forEach((b, bi) => defOpts.forEach((o, oi) => {
      const bt = btnTx[bi], ot = optTx[oi];
      if (!bt || !ot || ot.length < 2) return;
      let score = 0;
      if (bt === ot) score = 10000;                            // exact
      else if (bt.startsWith(ot)) score = 1000 + ot.length;    // value is the button's leading run (best)
      else if (bt.includes(ot)) score = 100 + ot.length;       // value somewhere inside (weaker)
      else if (ot.includes(bt)) score = 50 + bt.length;        // button inside option (rare)
      if (score > 0) pairs.push({ bi, oi, score });
    }));
    pairs.sort((a, b) => b.score - a.score);  // most specific first
    pairs.forEach(({ bi, oi }) => {
      if (btnOpt[bi] === -1 && !optUsed[oi]) { btnOpt[bi] = oi; optUsed[oi] = true; }
    });

    // Elimination — if exactly one button and one option are left, pair them.
    const freeB = btnOpt.map((v, i) => (v === -1 ? i : -1)).filter(i => i >= 0);
    const freeO = optUsed.map((u, i) => (!u ? i : -1)).filter(i => i >= 0);
    if (freeB.length === 1 && freeO.length === 1) { btnOpt[freeB[0]] = freeO[0]; optUsed[freeO[0]] = true; }

    return btnOpt;
  }

  // Diagnostic shown in the panel only when nothing could solve the MCQ, so a screenshot
  // reveals EP's structure (no console needed). Shows where the token values live:
  // the generated variables and the correct option's own fields.
  function _mcqDiag(q, btns) {
    const defOpts = _defOptions(q);
    const correct = defOpts.find(_isCorrect) || {};
    const ansResolved = _optText(correct, q);   // what the resolver actually produces now
    const rng = (q.questionGeneratedVariables || []).find(v => v.Name === 'rng');
    const rngVal = rng ? (rng.value ?? rng.expression ?? '?') : '?';
    const btnStr = btns.map(b => clean(b.innerText)).join('|');
    return `[${VR_EP_BUILD}] rng=${rngVal} ans→"${ansResolved}" btn:${btnStr}`;
  }

  function getMCQAnswer() {
    try {
      const q = getQuestion(); if (!q || q.questionType !== 6) return null;
      const btns = [...document.querySelectorAll('.mcq-preview-option')].filter(_isOnScreen);
      if (!btns.length) return null;
      btns.forEach(b => { b.style.outline = ''; b.style.borderRadius = ''; });

      // ── Strategy A: read EP's Correct flag per button via its own scope (when available) ──
      const correctness = _mcqCorrectness(q, btns);
      if (correctness) {
        const texts = [];
        btns.forEach((b, i) => {
          if (!correctness[i]) return;
          b.style.outline = '3px solid #4ade80'; b.style.borderRadius = '6px';
          _fillTargets.push({ el: b, kind: 'click' });
          texts.push(clean(b.innerText));
        });
        if (texts.length) return {
          answer: texts.join('\n'),
          prompt: texts.length > 1 ? `${texts.length} options highlighted` : 'Select highlighted option',
          type: 'mcq',
        };
      }

      // ── Strategy B: questionDef Correct flag, mapped to buttons by text + elimination ──
      // This solves diagram MCQs (bearings etc.) — the correct option's text may be an
      // unresolved token, but elimination still pins it to the right button.
      const defOpts = _defOptions(q);
      const btnOpt = _mapOptionsToButtons(q, btns);
      if (btnOpt) {
        const texts = [];
        btns.forEach((b, bi) => {
          const oi = btnOpt[bi];
          if (oi >= 0 && _isCorrect(defOpts[oi])) {
            b.style.outline = '3px solid #4ade80'; b.style.borderRadius = '6px';
            _fillTargets.push({ el: b, kind: 'click' });
            // Prefer the clean RESOLVED value (e.g. "135°"); for image options that
            // resolve to '', show the button's own label (e.g. "East").
            texts.push(_optText(defOpts[oi], q) || _btnLabel(b));
          }
        });
        if (texts.length) return {
          answer: texts.join('\n'),
          prompt: texts.length > 1 ? `${texts.length} options highlighted` : 'Select highlighted option',
          type: 'mcq',
        };
      }

      // Couldn't determine — return null so getMaths/getStandard can still try.
      return null;
    } catch (_) { return null; }
  }

  // Build the MCQ diagnostic object (last resort, shown only when nothing solved it).
  function _mcqFailObj() {
    const q = getQuestion();
    const btns = [...document.querySelectorAll('.mcq-preview-option')].filter(_isOnScreen);
    if (!q || q.questionType !== 6 || !btns.length) return null;
    return { answer: '🔍 ' + _mcqDiag(q, btns), prompt: 'MCQ scrape failed — screenshot this', type: 'error' };
  }

  // Parse EP's inline gap markers out of a fill-in-gaps TextTemplate. EP stores the
  // drag-the-words / cloze answers right in the sentence as "[index: answer]", e.g.
  //   "You extend a [0: horizontal] plane from the [1: point of reference] ..."
  // Returns the answers ordered by gap index, or null if there are no such markers.
  function _gapsFromTemplate(tpl, q) {
    if (typeof tpl !== 'string' || !tpl) return null;
    const re = /\[\s*(\d+)\s*:\s*([^\]]+?)\s*\]/g;
    const found = [];
    let m;
    while ((m = re.exec(tpl)) !== null) found.push({ idx: Number(m[1]), text: m[2] });
    if (!found.length) return null;
    // Keep the order the markers appear in the TEMPLATE (= visual reading order = the order
    // click-to-place fills blanks). Do NOT sort by gap index — EP's index numbers can run out
    // of reading order (e.g. cosine rule: `[1: c]…cos([0: C])` is c-then-C visually but 0,1 internally).
    return found.map(g => fmtFormula(resolveTemplate(g.text, q)) || clean(g.text));
  }

  // True if a component is (or contains) a fill-in-gaps / drag-the-words / cloze.
  function _isGapComponent(c) {
    return /FILL_IN_GAPS|CLOZE|GAP|DRAG/i.test(c?.ComponentTypeCode || '') ||
           Array.isArray(c?.Gaps) || Array.isArray(c?.Blanks) ||
           /\[\s*\d+\s*:/.test(c?.TextTemplate || c?.Text || '');
  }

  // Fill-in-gaps / drag-the-words / cloze. EP tags these questionType 6 (same as MCQ),
  // so getAnswer() routes here by component type. Answers come either inline in the
  // TextTemplate ("[0: word]") or from an explicit Gaps/Blanks array.
  // Pull the URL out of an EP `[image url="…"]` option token (or null if it isn't one).
  function _imageTokenUrl(s) {
    const m = String(s || '').match(/\[\s*image\s+url\s*=\s*["']?([^"'\s\]]+)/i);
    return m ? m[1] : null;
  }
  // Best-effort: outline the option card whose picture is the correct answer, by
  // matching the answer image's filename to an <img> on the page. (If the diagrams
  // are inline SVG rather than <img>, nothing matches — the panel still SHOWS the
  // correct picture, which is the main fix.)
  function _highlightImageOption(url) {
    try {
      const file = (String(url).split(/[?#]/)[0].split('/').pop() || '').trim();
      if (file.length < 4) return;
      for (const im of document.querySelectorAll('img')) {
        if (im.closest('#vr-ep-wrap')) continue;   // skip the panel's OWN rendered answer image
        if (!((im.src || im.getAttribute('src') || '').includes(file))) continue;
        let el = im;
        for (let i = 0; i < 6 && el.parentElement; i++) { el = el.parentElement; if (el.offsetWidth > 120 && el.offsetHeight > 70) break; }
        el.style.outline = '3px solid #4ade80'; el.style.borderRadius = '8px';
      }
    } catch (_) {}
  }

  // Outline the TEXT/MATH option card whose value equals the answer. Token-matches
  // (pi-aware, consecutive-duplicate-tolerant, bag-of-words for numeric answers) so
  // MathJax's doubled "18 18 cm cm" still equals "18 cm", and strips a trailing 1-2 digit
  // option-number badge. EXACT token match only, so it can never mis-outline a different option.
  function _highlightTextOption(answer) {
    let hit = false;
    try {
      const want = _optTokens(answer);
      if (!want.length) return false;
      const wk = want.join(' ');
      const wc = want.join('');
      const eqForm = (t) => {
        if (t.join(' ') === wk || t.join('') === wc) return true;
        const ded = []; for (const x of t) if (ded[ded.length - 1] !== x) ded.push(x);
        if (ded.join(' ') === wk || ded.join('') === wc) return true;
        if (t.length && t.length % 2 === 0) {
          const h = t.length / 2, a = t.slice(0, h);
          if (a.join(' ') === t.slice(h).join(' ') && (a.join(' ') === wk || a.join('') === wc)) return true;
        }
        return false;
      };
      const bag = (arr) => { const m = {}; for (const x of arr) m[x] = (m[x] || 0) + 1; return m; };
      const wantBag = bag(want), wantKeys = Object.keys(wantBag);
      const bagOk = want.some(t => /^\d/.test(t));
      const bagMatches = (t) => {
        if (!bagOk) return false;
        const tb = bag(t);
        if (Object.keys(tb).length !== wantKeys.length) return false;
        let k = 0;
        for (const key of wantKeys) {
          const c = tb[key]; if (!c || c % wantBag[key] !== 0) return false;
          const r = c / wantBag[key];
          if (k === 0) k = r; else if (r !== k) return false;
        }
        return k >= 1;
      };
      const dropBadge = (raw) => (raw.length > 1 && /^\d{1,2}$/.test(raw[raw.length - 1])) ? raw.slice(0, -1) : null;
      const matches = (raw) => {
        if (eqForm(raw) || bagMatches(raw)) return true;
        const d = dropBadge(raw);
        return !!d && (eqForm(d) || bagMatches(d));
      };
      const cards = new Set();
      document.querySelectorAll('.mcq-preview-option').forEach(b => cards.add(b));
      document.querySelectorAll('input[type="radio"]').forEach(r => {
        let c = r;
        for (let i = 0; i < 6 && c.parentElement; i++) { c = c.parentElement; if (c.offsetWidth > 90 && c.offsetHeight > 30) break; }
        cards.add(c);
      });
      document.querySelectorAll('button, [role="button"], [ng-click], [class*="option"], [class*="choice"]').forEach(el => {
        if (el.offsetWidth >= 50 && el.offsetHeight >= 22) cards.add(el);
      });
      for (const card of cards) {
        if (!card || card.closest('#vr-ep-wrap') || !_isOnScreen(card)) continue;
        if (matches(_optTokens(card.innerText || card.textContent || ''))) {
          card.style.outline = '3px solid #4ade80'; card.style.borderRadius = '8px'; hit = true;
          _fillTargets.push({ el: card, kind: 'click' });
        }
      }
      if (!hit) {
        try {
          const _q = _qid(getQuestion());
          if (_q && _q !== _optDiagQid) {
            _optDiagQid = _q;
            const dump = [...cards].filter(c => c && !c.closest('#vr-ep-wrap') && _isOnScreen(c))
              .slice(0, 8).map(c => _optTokens(c.innerText || c.textContent || ''));
            console.log('[VR-EP] option-match miss [' + VR_EP_BUILD + '] want=' + JSON.stringify(want) + ' cards=' + JSON.stringify(dump));
          }
        } catch (_) {}
      }
    } catch (_) {}
    return hit;
  }

  // If a gaps/cloze answer is really a single OPTION-card answer, fix the panel:
  //  • image-option token "[image url="…"]" → render the picture + outline the card;
  //  • text/math option (e.g. "2pi") → outline the matching card, keep the text.
  // Applied to the combined gaps/cloze result so it covers getFillGapsAnswer AND getClozeAnswer.
  function _maybeImageAnswer(data) {
    if (!data || data.type === 'image') return data;
    const lines = String(data.answer || '').split('\n').map(s => s.replace(/^\s*\d+\.\s*/, '').trim()).filter(Boolean);
    if (lines.length === 1) {
      const url = _imageTokenUrl(lines[0]);
      if (url) { _highlightImageOption(url); return { answer: url, prompt: 'Correct option — match this diagram', type: 'image' }; }
      if (_highlightTextOption(lines[0])) return { ...data, prompt: 'Correct option highlighted' };
    }
    return data;
  }

  function getFillGapsAnswer() {
    try {
      const q = getQuestion(); if (!q) return null;
      for (const comp of (q.questionDef?.Components || [])) {
        if (!_isGapComponent(comp)) continue;

        // 1) Inline answers embedded in the sentence template (most common).
        const fromTpl = _gapsFromTemplate(comp.TextTemplate || comp.Text || '', q);
        if (fromTpl && fromTpl.some(a => a && a !== '?')) {
          // Image-OPTION answer (e.g. "which diagram is ≈2 radians?"): the option value
          // is an [image url="…"] token, not text. Render the actual picture so the panel
          // shows the answer (instead of the raw token), and outline the matching card.
          const imgUrls = fromTpl.map(_imageTokenUrl);
          if (imgUrls.length === 1 && imgUrls[0]) {
            _highlightImageOption(imgUrls[0]);
            return { answer: imgUrls[0], prompt: 'Correct option — match this diagram', type: 'image' };
          }
          return {
            answer: fromTpl.map((a, i) => `${i + 1}. ${_imageTokenUrl(a) ? '(image option)' : (a || '?')}`).join('\n'),
            prompt: `${fromTpl.length} blank${fromTpl.length > 1 ? 's' : ''} — drag in order`,
            type: 'gaps',
          };
        }

        // 2) Explicit gaps array, each naming its correct word.
        const gaps = comp.Gaps || comp.Blanks || comp.DropZones || comp.DropTargets || comp.Slots;
        if (Array.isArray(gaps) && gaps.length) {
          const answers = gaps.map(g => {
            let val = g?.CorrectOptions?.[0] ?? g?.CorrectOption ?? g?.CorrectAnswer ??
                      g?.Answer ?? g?.Correct ?? g?.Text ?? g?.Value;
            if (val == null && Array.isArray(g?.Options)) val = g.Options.find(_isCorrect);
            return _valText(val, q);
          });
          if (answers.some(Boolean)) {
            return {
              answer: answers.map((a, i) => `${i + 1}. ${a || '?'}`).join('\n'),
              prompt: `${answers.length} blank${answers.length > 1 ? 's' : ''} — drag in order`,
              type: 'gaps',
            };
          }
        }
      }
      return null;
    } catch (_) { return null; }
  }

  // Pull a readable string off an option/value object (or a primitive).
  function _valText(v, q) {
    if (v == null) return '';
    if (typeof v === 'object') v = v.Text ?? v.TextTemplate ?? v.Description ?? v.Label ?? v.Value ?? v.Content ?? v.Answer ?? '';
    return fmtFormula(resolveTemplate(String(v), q)) || '';
  }

  // Drag-the-words / cloze fill-in-the-blanks (chips dragged into gaps). EP stores these
  // under several component/field names, so probe broadly. Two shapes:
  //   (1) a gaps/blanks array, each gap naming its correct word; or
  //   (2) a flat draggable list where correct items carry a gap/position index.
  function getClozeAnswer() {
    try {
      const q = getQuestion(); if (!q) return null;
      for (const c of (q.questionDef?.Components || [])) {
        // Shape 1: explicit gaps/blanks with a correct value each.
        const gaps = c.Gaps || c.Blanks || c.DropZones || c.DropTargets || c.Slots;
        if (Array.isArray(gaps) && gaps.length) {
          const answers = gaps.map((g, i) => {
            let val = g.CorrectOptions?.[0] ?? g.CorrectOption ?? g.CorrectAnswer ?? g.Answer ?? g.Correct;
            if (val == null && Array.isArray(g.Options)) val = g.Options.find(_isCorrect);
            return `${i + 1}. ${_valText(val, q) || '?'}`;
          });
          if (answers.some(a => !a.endsWith('?'))) {
            return { answer: answers.join('\n'), prompt: `${answers.length} blank${answers.length > 1 ? 's' : ''} — drag in order`, type: 'gaps' };
          }
        }
        // Shape 2: flat draggables, correct ones ordered by their gap/position index.
        const opts = c.Options || c.Draggables || c.Items;
        if (Array.isArray(opts) && opts.some(_isCorrect)) {
          const correct = opts.filter(_isCorrect)
            .sort((a, b) => (a.GapIndex ?? a.Position ?? a.Order ?? a.Slot ?? 0) - (b.GapIndex ?? b.Position ?? b.Order ?? b.Slot ?? 0));
          const answers = correct.map((o, i) => `${i + 1}. ${_valText(o, q) || '?'}`);
          if (answers.some(a => !a.endsWith('?'))) {
            return { answer: answers.join('\n'), prompt: `${answers.length} to place`, type: 'gaps' };
          }
        }
      }
      return null;
    } catch (_) { return null; }
  }

  // Generic last-resort diagnostic for a question we found but couldn't solve — shows the
  // component types + where the answer data likely lives, so a screenshot pins it down.
  function _qFailObj(q) {
    try {
      const comps = (q.questionDef?.Components || []).map(c => {
        const code = c.ComponentTypeCode || '?';
        const arrKey = ['Gaps', 'Blanks', 'DropZones', 'DropTargets', 'Slots', 'Options', 'Items', 'Draggables']
          .find(k => Array.isArray(c[k]) && c[k].length);
        if (!arrKey) return code;
        const first = c[arrKey][0] || {};
        return `${code}.${arrKey}[${c[arrKey].length}]{${Object.keys(first).filter(k => k[0] !== '$').slice(0, 7).join(',')}}`;
      }).join(' ');
      return { answer: `🔍 t${q.questionType} ${comps}`.slice(0, 230),
               prompt: `Unhandled type — screenshot this [${VR_EP_BUILD}]`, type: 'error' };
    } catch (_) { return null; }
  }

  // Shown when there's clearly a question on screen but no Angular scope could be found
  // (a getQuestion problem) — turns a silent blank panel into actionable info.
  function _noScopeDiag() {
    try {
      const ifr = document.querySelectorAll('iframe').length;
      const ng  = !!window.angular;
      const sc  = document.querySelectorAll('.ng-scope').length;
      const net = _netQuestions.length;
      let kids = ''; try { kids = ' · ' + _childSummary(); } catch (_) {}
      const body = _pageText().slice(0, 45);
      return { answer: `🔍 no scope · iframes=${ifr} ng=${ng} scopes=${sc} net=${net}${kids} · ${body}`.slice(0, 230),
               prompt: `No scope [${VR_EP_BUILD}] — screenshot this`, type: 'error' };
    } catch (_) { return null; }
  }

  function getDropdownAnswer() {
    try {
      const q = getQuestion(); if (!q) return null;
      let dropdownComps = q.questionDef?.Components?.filter(c => c.ComponentTypeCode === 'DROPDOWN_COMPONENT');
      if (!dropdownComps?.length) return null;
      dropdownComps = orderComponentsByTemplate(q, dropdownComps);
      const isCorrectFlag = (o) =>
        o.Correct === 'true' || o.Correct === true || o.Correct === 1 ||
        o.IsCorrect === true || o.IsCorrect === 'true' || o.isCorrect === true || o.correct === true;
      const selects = getAllElementsBySelector('select[id^="DropDown"], select[id*="DropDown"], select[id*="dropdown"]');
      const resolveVal = buildVariableResolver(q);
      const answers = [];
      dropdownComps.forEach((comp, idx) => {
        const correctOpt = comp.Options?.find(isCorrectFlag);
        if (!correctOpt) { answers.push(`Dropdown ${idx + 1}: ?`); return; }
        const rawText = correctOpt.Description?.trim() || correctOpt.Text?.trim() || correctOpt.TextTemplate?.trim();
        const correctText = resolveVal(rawText) || rawText || '?';
        answers.push(`Dropdown ${idx + 1}: ${correctText}`);
        let sel = comp.ComponentID ? selects.find(s => (s.id || '').includes(comp.ComponentID)) : null;
        if (!sel) sel = selects[idx];
        if (sel) {
          sel.style.outline = '3px dashed #8b5cf6';
          sel.style.borderRadius = '8px';
          sel.style.boxShadow = '0 0 8px rgba(139, 92, 246, 0.4)';
          sel.setAttribute('title', 'Answer: ' + correctText);
        }
      });
      if (!answers.length) return null;
      return { answer: answers.join('  |  '), prompt: `Select from dropdown${dropdownComps.length > 1 ? 's' : ''}`, type: 'dropdown' };
    } catch (_) { return null; }
  }

  function getOrderAnswer() {
    try {
      const q = getQuestion(); if (!q) return null;
      const comps = q.questionDef?.Components; if (!comps?.length) return null;
      const comp = comps.find(c =>
        /sort|order|sequence|rank/i.test(c.ComponentTypeCode || '') ||
        (c.Items?.length && c.Items[0]?.Order != null)
      );
      if (!comp) return null;
      const items = comp.Items || comp.Options || []; if (!items.length) return null;
      const sorted = [...items].sort((a, b) =>
        (a.Order ?? a.Position ?? a.Rank ?? 0) - (b.Order ?? b.Position ?? b.Rank ?? 0)
      );
      return {
        answer: sorted.map((it, i) => `${i + 1}. ${resolveTemplate(it.Text || it.Value || it.Label || '?', q)}`).join('\n'),
        prompt: 'Drag in this order',
        type: 'order',
      };
    } catch (_) { return null; }
  }

  // Convert a small HTML fragment (EP ModelAnswerHTML etc.) to readable plain text,
  // preserving paragraph/line breaks and decoding the common entities.
  function _htmlToText(html) {
    if (html == null) return '';
    const s = String(html)
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\/\s*(?:p|div|li|h[1-6])\s*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'");
    return s.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  }

  // Candidate question objects for DATA extraction, best-first: the live scope question, then
  // network-captured copies of the SAME question (matched by identity). On first load EP gives
  // us a scope SHELL — component types present, but CorrectWorkingSteps / AnswerImageURL /
  // computed variables not yet populated (they fill in on re-render, which is why swapping
  // away+back "fixes" it). The raw network response already has the full data, so we read it
  // from there instead of waiting.
  function _answerQuestions() {
    const out = [];
    const sc = getQuestion();
    if (sc) out.push(sc);
    for (let i = _netQuestions.length - 1; i >= 0; i--) {
      const nq = _netQuestions[i];
      if (!nq || out.indexOf(nq) >= 0) continue;
      // Same question only (never a stale capture): match on contentID OR display name.
      const same = !sc ||
        (sc.contentID != null && nq.contentID === sc.contentID) ||
        (sc.specifiedDisplayName != null && nq.specifiedDisplayName === sc.specifiedDisplayName);
      if (same) out.push(nq);
    }
    return out;
  }

  // Written-response "discuss / explain" questions (LONG_ANSWER_COMPONENT). EP ships the
  // sample response in ModelAnswerHTML — surface it (the same idea as the answer image).
  function _modelFromQ(q) {
    if (!q) return null;
    for (const c of (q.questionDef?.Components || [])) {
      const isWritten = /LONG_ANSWER|WRITTEN|ESSAY|SHORT_ANSWER|TEXT_RESPONSE|DISCUSS/i.test(c.ComponentTypeCode || '');
      const raw = c.ModelAnswerHTML ?? c.ModelAnswer ?? c.SampleAnswer ?? c.SampleAnswerHTML ??
                  c.ExemplarAnswer ?? c.ModelResponse ?? c.ExampleAnswer;
      if (!isWritten && raw == null) continue;
      const text = _htmlToText(raw);
      if (text) return text;
    }
    return null;
  }
  function getLongAnswerModel() {
    try { for (const q of _answerQuestions()) { const t = _modelFromQ(q); if (t) return t; } } catch (_) {}
    return null;
  }

  // Worked-answer image (scratch-pad / drawing). Same shell problem → read across candidates.
  function _answerImage() {
    try {
      for (const q of _answerQuestions()) {
        const u = (q?.questionDef?.Components || [])
          .map(c => c.AnswerImageURL || c.AnswerImageUrl || c.answerImageURL)
          .find(x => typeof x === 'string' && /^https?:\/\//.test(x));
        if (u) return u;
      }
    } catch (_) {}
    return null;
  }

  // Evaluate an EP \var{...} expression numerically — e.g. "round(H* Math.cos(angle*pi/180), 2)".
  // Runs it as JS with the question's numeric variables in scope plus EP's helper functions
  // (a 2-arg round(x,n), trig, pi, deg/rad…). Returns a finite number, or null if it can't eval.
  function _evalExpr(expr, numVars) {
    try {
      const helpers = {
        pi: Math.PI, e: Math.E,
        round: (x, n) => (n == null ? Math.round(x) : parseFloat(Number(x).toFixed(n))),
        fix: (x, n) => parseFloat(Number(x).toFixed(n)),
        sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, pow: Math.pow,
        sin: Math.sin, cos: Math.cos, tan: Math.tan,
        asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
        ln: Math.log, log: (x) => Math.log10(x), floor: Math.floor, ceil: Math.ceil,
        max: Math.max, min: Math.min,
        deg: (x) => x * 180 / Math.PI, rad: (x) => x * Math.PI / 180,
      };
      // Variables OVERRIDE helpers: EP names its angle variables `rad`/`deg` (the radian/degree
      // VALUE), which collide with the deg↔rad helper FUNCTIONS. Helpers-win shadowed the value
      // with a function, so `ans = r*r*0.5*rad` evaluated `98 × (function)` = NaN → "Unhandled
      // type". A same-named variable now wins; helpers apply only where no variable shadows them.
      const scope = Object.assign({}, helpers, numVars);
      const names = Object.keys(scope);
      const safe = String(expr)
        .replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/−/g, '-')
        .replace(/π/g, 'pi')
        .replace(/\^/g, '**');
      const r = new Function(...names, `"use strict"; return (${safe});`)(...names.map(k => scope[k]));
      return (typeof r === 'number' && isFinite(r)) ? r : null;
    } catch (_) { return null; }
  }

  // Compute generated-variable values from their EXPRESSIONS (first-load case). More robust than
  // resolveVars: evaluates via _evalExpr (handles fix/round/trig/atan/asin/deg/rad + inter-var
  // deps), iterating to a fixpoint. Seeds with literal values and [rng]-indexed arrays.
  function _computeVars(vars) {
    const vals = {};
    vars.forEach(v => {
      if (!v || !v.Name) return;
      const raw = v.value ?? v.Value;
      const n = parseFloat(raw);
      if (!isNaN(n) && /^\s*-?\d/.test(String(raw))) vals[v.Name] = n;
    });
    const rngV = vars.find(v => v && v.Name === 'rng');
    if (vals.rng == null && rngV) { const r = parseFloat(rngV.value ?? rngV.expression); if (!isNaN(r)) vals.rng = r; }
    const rngIdx = (vals.rng | 0) || 0;
    vars.forEach(v => {
      if (!v || !v.Name || vals[v.Name] != null || !v.expression || !/\[rng\]/.test(v.expression)) return;
      const m = String(v.expression).match(/\[([^\]]+)\]/);
      if (m) { const a = m[1].split(',').map(s => parseFloat(String(s).replace(/['"]/g, ''))); if (!isNaN(a[rngIdx])) vals[v.Name] = a[rngIdx]; }
    });
    let changed = true, passes = 0;
    while (changed && passes++ < 12) {
      changed = false;
      vars.forEach(v => {
        if (!v || !v.Name || vals[v.Name] != null) return;
        if (v.expression && !/\[rng\]/.test(v.expression)) {
          const r = _evalExpr(v.expression, vals);
          if (r != null) { vals[v.Name] = r; changed = true; return; }
        }
        if (v.functionString) {
          const r = _evalFunc(v.functionString, vals);
          if (r != null) { vals[v.Name] = r; changed = true; }
        }
      });
    }
    return vals;
  }

  // The variable a working step solves for — the LHS before the first '=', e.g. "x" / "y" /
  // "\theta" → "x" / "y" / "θ". Returns '' if it isn't a clean, short variable name.
  function _renderLabel(lhs) {
    let s = String(lhs == null ? '' : lhs).trim();
    if (!s) return '';
    const greek = { theta:'θ', alpha:'α', beta:'β', gamma:'γ', delta:'δ', phi:'φ', omega:'ω',
                    lambda:'λ', mu:'μ', rho:'ρ', sigma:'σ', tau:'τ' };
    s = s.replace(/\\(theta|alpha|beta|gamma|delta|phi|omega|lambda|mu|rho|sigma|tau)\b/gi,
                  (_, g) => greek[g.toLowerCase()] || g)
         .replace(/\\[a-zA-Z]+\{([^}]*)\}/g, '$1')
         .replace(/\\[a-zA-Z]+/g, '')
         .replace(/[{}$\\~]/g, '')
         .trim();
    return (s.length <= 8 && /^[A-Za-zθαβγδφωλμρστ][\w']*$/.test(s)) ? s : '';
  }

  // Render ONE Marked working step → { label, value }, e.g. { label:'z', value:'237.7°' }.
  // label = the variable solved for (LHS before the first '='); value = the RHS of the last '='
  // with every \var{…} resolved (variable name OR evaluated expression) and LaTeX rendered.
  function _renderStep(step, q, allVars, numVars) {
    if (!step || !step.Formula) return null;
    const line = String(step.Formula).split('\n').map(s => s.trim()).filter(Boolean)[0] || '';
    const firstEq = line.indexOf('=');
    let rhs = firstEq >= 0 ? line.slice(line.lastIndexOf('=') + 1) : line;
    rhs = rhs.replace(/\\var\{([^{}]*)\}/g, (m, inner) => {
      inner = inner.trim();
      if (/^[A-Za-z_]\w*$/.test(inner) && allVars[inner] != null) return String(allVars[inner]);
      const val = _evalExpr(inner, numVars);
      return val == null ? '' : fmt(Math.round(val * 1e8) / 1e8);
    });
    // Render LaTeX → text, then strip LaTeX spacing commands (\, \; \: \! and "\ ") plus any
    // stray backslash, so a unit like "\text{~km}" / "\ km" can't leave a slash ("36.1\ km" bug).
    const value = fmtFormula(resolveTemplate(rhs, q))
      .replace(/\\[,;:!\s]/g, ' ').replace(/\\/g, '')
      .replace(/~/g, ' ').replace(/\s+/g, ' ').trim();
    if (!value || value.length > 60 || !/\d/.test(value)) return null;   // must be a real value
    return { label: firstEq >= 0 ? _renderLabel(line.slice(0, firstEq)) : '', value };
  }

  // EP "working / formula" freeform questions (FREEFORM_WORKING_COMPONENT — "calculate the
  // angle / side length…"). validAnswers is empty; each part's answer lives in a component's
  // CorrectSets[].CorrectWorkingSteps[], flagged "Marked": true. A MULTI-PART question has
  // several working components (Part 1: distance, Part 2: angle/bearing…) — we surface EVERY
  // part's answer (each with its OWN unit), not just the last. Pure scraping, no AI.
  function _freeformFromQ(q) {
    try {
      if (!q) return null;
      const comps = (q.questionDef?.Components || []).filter(c =>
        Array.isArray(c.CorrectSets) &&
        (/FREEFORM|WORKING|FORMULA/i.test(c.ComponentTypeCode || '') || c.CorrectSets.length));
      if (!comps.length) return null;

      // Variable maps. On first load EP serves variables as EXPRESSIONS (e.g.
      // "fix(60*cos(30*pi/180),5)") and only computes their values on re-render — which is why
      // swapping away+back used to "fix" it. Compute them ourselves (resolveVars handles
      // fix/cos/pi, [rng] arrays and inter-variable deps like rx→x) so it resolves immediately.
      const vars = q.questionGeneratedVariables || [];
      let computed = {};
      if (vars.some(v => v.Name && v.expression && (v.value == null || v.value === ''))) {
        try { computed = _computeVars(vars); } catch (_) {}
      }
      const allVars = {}, numVars = {};
      vars.forEach(v => {
        if (v.Name == null) return;
        let val = v.value ?? v.Value;
        if ((val == null || val === '') && computed[v.Name] != null) val = computed[v.Name];
        allVars[v.Name] = val;
        const n = parseFloat(val);
        if (!isNaN(n) && /^\s*-?\d/.test(String(val))) numVars[v.Name] = n;
      });
      for (const k in computed) {
        if (numVars[k] == null && typeof computed[k] === 'number' && isFinite(computed[k])) numVars[k] = computed[k];
      }

      // Each part = a Marked:true step (fallback: the component's last step). Collect them all
      // across every working component, labelling each with the variable it solves for
      // (e.g. "x = 36.1 km", "z = 237.7°"). De-dupe consecutive repeats.
      const parts = [];
      for (const comp of comps) {
        const all = [];
        (comp.CorrectSets || []).forEach(cs => (cs.CorrectWorkingSteps || []).forEach(s => { if (s && s.Formula) all.push(s); }));
        const marked = all.filter(s => s.Marked === true);
        const steps = marked.length ? marked : (all.length ? [all[all.length - 1]] : []);
        for (const step of steps) {
          const r = _renderStep(step, q, allVars, numVars);
          if (!r) continue;
          const line = r.label ? `${r.label} = ${r.value}` : r.value;
          if (!parts.length || parts[parts.length - 1].line !== line) parts.push({ ...r, line });
        }
      }
      if (!parts.length) return null;
      if (parts.length === 1) {
        return { answer: parts[0].line, prompt: q.specifiedDisplayName || 'Working answer', type: 'standard' };
      }
      return {
        // Labelled parts show "var = value"; any unlabelled one falls back to a number.
        answer: parts.map((p, i) => p.label ? p.line : `${i + 1}. ${p.value}`).join('\n'),
        prompt: `${parts.length} parts`,
        type: 'standard',
      };
    } catch (_) { return null; }
  }
  // Try the live scope question, then network-captured copies (which carry the full
  // CorrectWorkingSteps + variable values on first load, before EP populates the scope shell).
  function getFreeformAnswer() {
    for (const q of _answerQuestions()) { const a = _freeformFromQ(q); if (a) return a; }
    return null;
  }

  // "Convert X° to radians (in terms of π, fully simplified)" — compute it directly
  // from the generated variables. The working steps reference `gcd`/`gcdnum` JS-function
  // variables that _computeVars can't evaluate, and EP's scratch-pad AnswerImageURL for
  // these is a MISMATCHED example (e.g. a 2π/5 picture on a 108° question), so neither the
  // step-parse nor the image is trustworthy. deg→rad = simplify(deg/180)·π.
  function _degToRadAnswer(q) {
    try {
      const vars = q?.questionGeneratedVariables || [];
      if (!vars.some(v => v && v.expression && /pi\s*\/\s*180/i.test(v.expression))) return null;  // not a deg→rad question
      const degVar = vars.find(v => v.Name === 'deg') ||
                     vars.find(v => v && v.expression && /^\s*\[[\d,\s]+\]\s*\[rng\]/.test(v.expression));
      if (!degVar) return null;
      let deg = parseFloat(degVar.value);
      if (!isFinite(deg)) { try { deg = parseFloat(_computeVars(vars)[degVar.Name]); } catch (_) {} }
      if (!isFinite(deg) && degVar.expression) {   // last resort: index the literal array by rng
        const m = degVar.expression.match(/\[([\d,\s]+)\]\s*\[rng\]/);
        const rngV = vars.find(v => v.Name === 'rng');
        const rng = rngV ? (parseInt(rngV.value, 10) || 0) : 0;
        if (m) { const arr = m[1].split(',').map(x => parseFloat(x.trim())); if (isFinite(arr[rng])) deg = arr[rng]; }
      }
      if (!isFinite(deg)) return null;
      const dnum = Math.round(deg);
      // "Give your answer as a decimal" → numeric value, not the exact π fraction.
      // Round to 2 dp (matches EP's radansROUND = fix(deg*pi/180, 2)).
      if (/\bdecimal\b/i.test(_pageText() || '')) {
        const val = Math.round((deg * Math.PI / 180) * 100) / 100;
        return { answer: String(val), prompt: `${dnum}° → radians (decimal, 2 dp)`, type: 'standard' };
      }
      const g = (a, b) => b ? g(b, a % b) : a;
      const den = 180, gg = g(Math.abs(dnum), den) || 1;
      const n = dnum / gg, d = den / gg;
      const ans = d === 1 ? (n === 1 ? 'π' : n + 'π') : (n === 1 ? 'π/' + d : n + 'π/' + d);
      return { answer: ans, prompt: `${dnum}° → radians (simplified)`, type: 'standard' };
    } catch (_) { return null; }
  }

  // ── SPECIALIST DETECTORS (ported from content-main.js) ─────────────────────

  // "Fill in the coordinates" tables: read (x, y) pairs from DOM rows and annotate inputs.
  function getCoordinateTableAnswer() {
    try {
      const pageText = (document.body?.innerText || '').toLowerCase();
      if (!pageText.includes('coordinate') && !(pageText.includes('bracket') && pageText.includes('comma'))) return null;
      const parseNum = (txt) => {
        const norm = String(txt || '').replace(/[−–—]/g, '-').replace(/[^0-9.\-]/g, '').trim();
        return /^-?\d+(?:\.\d+)?$/.test(norm) ? norm : null;
      };
      for (const table of document.querySelectorAll('table')) {
        const rows = [...table.querySelectorAll('tr')];
        const coords = []; let inputRows = 0;
        for (const tr of rows) {
          const input = tr.querySelector('input, textarea, [contenteditable="true"]');
          if (!input) continue;
          inputRows++;
          const nums = [...tr.querySelectorAll('td, th')].filter(c => !c.contains(input)).map(c => parseNum(c.innerText)).filter(n => n !== null);
          if (nums.length >= 2) {
            const coord = `(${nums[0]}, ${nums[1]})`;
            coords.push(coord);
            annotateInput(input, coord);
          }
        }
        if (coords.length && coords.length === inputRows) {
          return { answer: coords.join('  |  '), prompt: `${coords.length} coordinate${coords.length > 1 ? 's' : ''} (x, y)`, type: 'gaps' };
        }
      }
      return null;
    } catch (_) { return null; }
  }

  // "Find the rule / equation" questions: 2-column (x, y) table, compute y = mx + c.
  function getLinearRuleAnswer() {
    try {
      const pageText = (document.body?.innerText || '').toLowerCase();
      if (!/rule|equation|in terms of/.test(pageText)) return null;
      const hasGapBoxes = [...document.querySelectorAll('input, textarea')].some(inp => {
        if (!/^\d+$/.test(inp.id || '')) return false;
        return (inp.className || '').toLowerCase().includes('textbox') || !!inp.closest('.fill-in-gaps-component, [class*="gap"]');
      });
      if (hasGapBoxes) return null;
      const parseNum = (txt) => {
        const norm = String(txt || '').replace(/[−–—]/g, '-').replace(/[^0-9.\-]/g, '').trim();
        return /^-?\d+(?:\.\d+)?$/.test(norm) ? parseFloat(norm) : null;
      };
      for (const table of document.querySelectorAll('table')) {
        const rows = [...table.querySelectorAll('tr')];
        let pairs = [];
        const rowPairs = [];
        for (const tr of rows) {
          const nums = [...tr.querySelectorAll('td, th')].map(c => parseNum(c.innerText)).filter(n => n !== null);
          if (nums.length === 2) rowPairs.push([nums[0], nums[1]]);
        }
        const numericRows = rows.map(tr => [...tr.querySelectorAll('td, th')].map(c => parseNum(c.innerText)).filter(n => n !== null)).filter(a => a.length >= 3);
        let colPairs = [];
        if (numericRows.length === 2 && numericRows[0].length === numericRows[1].length) {
          colPairs = numericRows[0].map((x, i) => [x, numericRows[1][i]]);
        }
        pairs = colPairs.length >= rowPairs.length ? colPairs : rowPairs;
        if (pairs.length < 2) continue;
        const [x1, y1] = pairs[0], [x2, y2] = pairs[1];
        if (x2 === x1) continue;
        const m = (y2 - y1) / (x2 - x1), c = y1 - m * x1;
        if (!pairs.every(([x, y]) => Math.abs((m * x + c) - y) < 1e-9)) continue;
        const rnd = (n) => Math.round(n * 1e6) / 1e6;
        const mR = rnd(m), cR = rnd(c);
        const mTerm = mR === 1 ? 'x' : mR === -1 ? '-x' : `${mR}x`;
        const cTerm = cR === 0 ? '' : cR > 0 ? ` + ${cR}` : ` - ${Math.abs(cR)}`;
        const equation = `y = ${mTerm}${cTerm}`;
        const headers = [...table.querySelectorAll('th, tr:first-child td')].map(c => (c.innerText || '').trim());
        let worded = '';
        if (headers.length >= 2) {
          const xName = headers[0].replace(/number of/i, '').replace(/[^a-zA-Z ]/g, '').trim().toLowerCase() || 'x';
          const yName = headers[1].replace(/number of/i, '').replace(/[^a-zA-Z ]/g, '').trim().toLowerCase() || 'y';
          const mW = mR === 1 ? '' : mR === -1 ? '-' : `${mR} × `;
          const cW = cR === 0 ? '' : cR > 0 ? ` + ${cR}` : ` - ${Math.abs(cR)}`;
          worded = `${yName} = ${mW}${xName}${cW}`;
        }
        return { answer: worded ? `${equation}\n(${worded})` : equation, prompt: 'Rule / equation (from table)', type: 'maths' };
      }
      return null;
    } catch (_) { return null; }
  }

  // "Expanded form" questions: e.g. "4607 = 4000 + [ ] + [ ]". Annotate boxes with place-value components.
  function getExpandedFormAnswer() {
    try {
      if (!/expanded form/i.test(document.body?.innerText || '')) return null;
      const boxes = [...document.querySelectorAll('input, textarea')].filter(inp => {
        if (!/^\d+$/.test(inp.id || '')) return false;
        const r = inp.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return false;
        return (inp.className || '').toLowerCase().includes('textbox') || !!inp.closest('.fill-in-gaps-component, [class*="gap"]');
      });
      if (!boxes.length) return null;
      let container = boxes[0];
      for (let i = 0; i < 6 && container.parentElement; i++) {
        container = container.parentElement;
        if ((container.innerText || '').includes('=')) break;
      }
      const pageText = document.body?.innerText || '';
      let N = null;
      const numMatch = pageText.match(/number\s+([\d,]+)/i);
      if (numMatch) N = parseInt(numMatch[1].replace(/,/g, ''), 10);
      if (!N) {
        const lhs = (container.innerText || '').split('=')[0].match(/[\d,]+/);
        if (lhs) N = parseInt(lhs[0].replace(/,/g, ''), 10);
      }
      if (!N || isNaN(N)) return null;
      const digits = String(N).split('');
      const comps = digits.map((d, i) => parseInt(d, 10) * Math.pow(10, digits.length - 1 - i)).filter(v => v !== 0);
      if (!comps.length) return null;
      const lineText = container.innerText || '';
      const givenNums = (lineText.match(/\d[\d,]*/g) || []).map(s => parseInt(s.replace(/,/g, ''), 10));
      const givenSet = new Set(givenNums.filter(n => n !== N && comps.includes(n)));
      const toFill = comps.filter(c => !givenSet.has(c));
      if (toFill.length !== boxes.length) return null;
      const answers = boxes.map((box, i) => { annotateInput(box, String(toFill[i])); return `Box ${i + 1}: ${toFill[i]}`; });
      return { answer: answers.join('  |  '), prompt: `Expanded form (${comps.join(' + ')})`, type: 'gaps' };
    } catch (_) { return null; }
  }

  // Sequence / pattern table: extend a linear sequence and annotate missing boxes.
  function getSequenceTableAnswer() {
    try {
      if (!/term|pattern|sequence|table|gap|next/.test((document.body?.innerText || '').toLowerCase())) return null;
      const parseNum = (txt) => {
        const n = String(txt || '').replace(/[−–—]/g, '-').replace(/[^0-9.\-]/g, '').trim();
        return /^-?\d+(?:\.\d+)?$/.test(n) ? parseFloat(n) : null;
      };
      const rnd = (n) => Math.round(n * 1e6) / 1e6;
      const fitAndFill = (pairsGiven, boxesByIndex) => {
        if (pairsGiven.length < 2 || !boxesByIndex.length) return null;
        const [x1, y1] = pairsGiven[0], [x2, y2] = pairsGiven[1];
        if (x2 === x1) return null;
        const m = (y2 - y1) / (x2 - x1), c = y1 - m * x1;
        if (!pairsGiven.every(([x, y]) => Math.abs(m * x + c - y) < 1e-9)) return null;
        return boxesByIndex.map(({ idx, input }, i) => {
          const val = rnd(m * idx + c);
          annotateInput(input, String(val));
          return `Box ${i + 1}: ${val}`;
        });
      };
      for (const table of document.querySelectorAll('table')) {
        const rows = [...table.querySelectorAll('tr')];
        if (!rows.length) continue;
        const grid = rows.map(tr => [...tr.querySelectorAll('td, th')].map(td => ({
          num: parseNum(td.innerText),
          input: td.querySelector('input, textarea, [contenteditable="true"]'),
        })));
        // Vertical layout: col 0 = index, col 1 = value
        {
          const given = [], boxes = [];
          grid.forEach(r => {
            if (r.length < 2 || r[0].num === null) return;
            if (r[1].input) boxes.push({ idx: r[0].num, input: r[1].input });
            else if (r[1].num !== null) given.push([r[0].num, r[1].num]);
          });
          const res = fitAndFill(given, boxes);
          if (res) return { answer: res.join('  |  '), prompt: 'Sequence (computed)', type: 'gaps' };
        }
        // Horizontal layout: row 0 = index, later row = values
        if (grid.length >= 2) {
          const idxRow = grid.find(r => r.filter(c => c.num !== null).length >= 2 && !r.some(c => c.input));
          const valRow = grid.find(r => r.some(c => c.input));
          if (idxRow && valRow && idxRow !== valRow) {
            const given = [], boxes = [];
            for (let i = 0; i < Math.min(idxRow.length, valRow.length); i++) {
              const idx = idxRow[i].num; if (idx === null) continue;
              if (valRow[i].input) boxes.push({ idx, input: valRow[i].input });
              else if (valRow[i].num !== null) given.push([idx, valRow[i].num]);
            }
            const res = fitAndFill(given, boxes);
            if (res) return { answer: res.join('  |  '), prompt: 'Sequence (computed)', type: 'gaps' };
          }
        }
      }
      return null;
    } catch (_) { return null; }
  }

  // NUMBER_BOX_COMPONENT: read answers from Components and annotate the DOM boxes.
  function getNumberBoxAnswer() {
    try {
      const q = getQuestion(); if (!q) return null;
      const boxes = (q.questionDef?.Components || []).filter(c => c.ComponentTypeCode === 'NUMBER_BOX_COMPONENT');
      if (!boxes.length) return null;
      const resolveVal = buildVariableResolver(q);
      const answerMap = {};
      boxes.forEach(c => {
        const raw = c.Options?.[0] ?? c.CorrectAnswer ?? c.Answer ?? '?';
        answerMap[c.ComponentID] = resolveVal(String(raw));
      });
      const template = q.questionDef?.TextTemplate || '';
      const orderedIds = [];
      const re = /\[number-box\s+id=([a-f0-9-]+)/gi; let m2;
      while ((m2 = re.exec(template)) !== null) orderedIds.push(m2[1]);
      const finalAnswers = orderedIds.length
        ? orderedIds.map(id => answerMap[id] ?? '?')
        : boxes.map(c => c.Options?.[0] ?? '?');
      if (orderedIds.length) {
        orderedIds.forEach(id => {
          const inp = document.querySelector(`#${CSS.escape(id)}, [id="${id}"]`);
          if (inp) annotateInput(inp, answerMap[id] ?? '?');
        });
      }
      return {
        answer: finalAnswers.map((v, i) => `Box ${i + 1}: ${v}`).join('  |  '),
        prompt: `${finalAnswers.length} number box answer${finalAnswers.length > 1 ? 's' : ''} (shown in boxes)`,
        type: 'gaps',
      };
    } catch (_) { return null; }
  }

  // Guided example questions: extract gap answers from Angular isolate scopes on input elements.
  function getGuidedExampleAnswer() {
    try {
      if (!window.angular) return null;
      const results = [], seen = new Set();
      const extractVal = (s) => {
        if (!s) return null;
        const val = s.gap?.correctAnswer ?? s.gap?.CorrectAnswer ?? s.gap?.answer ??
          s.step?.answer ?? s.step?.correctAnswer ??
          s.model?.correctAnswer ?? s.model?.answer ??
          s.correctAnswer ?? s.answer ?? s.Answer ?? s.CorrectAnswer;
        if (val != null && String(val).trim()) return String(val).trim();
        return null;
      };
      const allNg = document.querySelectorAll('.ng-isolate-scope, .ng-scope');
      for (const el of allNg) {
        try {
          const iso = window.angular.element(el).isolateScope();
          if (iso) {
            let s = iso;
            for (let d = 0; s && d < 6; s = s.$parent, d++) {
              const val = extractVal(s);
              if (val && !seen.has(val)) { seen.add(val); results.push(val); break; }
            }
          }
        } catch (_) {}
      }
      for (const inp of document.querySelectorAll('input, textarea, [contenteditable="true"]')) {
        try {
          const rect = inp.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0 && !inp.closest('.mq-editable-field, [class*="mathquill"]')) continue;
          const ngModel = inp.getAttribute('ng-model') || inp.getAttribute('data-ng-model') || '';
          let s = window.angular.element(inp).scope();
          if (ngModel && s) {
            const base = ngModel.split('.').slice(0, -1).join('.');
            for (const path of base ? [`${base}.correctAnswer`, `${base}.CorrectAnswer`, `${base}.answer`] : []) {
              try {
                const val = path.split('.').reduce((o, k) => o?.[k], s);
                if (val != null && String(val).trim() && !seen.has(String(val).trim())) {
                  seen.add(String(val).trim()); results.push(String(val).trim());
                }
              } catch (_) {}
            }
          }
          for (let d = 0; s && d < 8; s = s.$parent, d++) {
            const val = extractVal(s);
            if (val && !seen.has(val)) { seen.add(val); results.push(val); break; }
          }
        } catch (_) {}
      }
      if (!results.length) return null;
      return { answer: results.join('  |  '), prompt: `${results.length} guided gap${results.length > 1 ? 's' : ''}`, type: 'gaps' };
    } catch (_) { return null; }
  }

  // Model answer / worked solution for scratch-pad and long-answer questions.
  // Richer than getLongAnswerModel: handles ExplanationTemplate, worked-answer extraction,
  // and image rendering. Supplements rather than replaces getLongAnswerModel.
  function getScratchpadOrExplanationAnswer() {
    try {
      const q = getQuestion(); if (!q) return null;
      let answerImage = null;
      const components = q.questionDef?.Components || q.Components || [];
      const candidates = [];
      for (const c of components) {
        if (c.AnswerImageURL) answerImage = c.AnswerImageURL;
        const cand = c.ModelAnswerHTML || c.ModelAnswerText || c.ModelAnswerString || c.ModelAnswerMarkdown;
        if (cand) candidates.push(cand);
      }
      const rawLen = (s) => String(s).replace(/<[^>]+>|\[[^\]]*\]|\\[a-zA-Z]+|[\s{}]/g, '').length;
      let modelAnswerText = null;
      candidates.forEach(c => { if (!modelAnswerText || rawLen(c) > rawLen(modelAnswerText)) modelAnswerText = c; });
      const explanation = q.questionDef?.ExplanationTemplate || q.ExplanationTemplate;
      if (!answerImage && !modelAnswerText && !explanation) return null;
      if (answerImage && !modelAnswerText && !explanation) return null; // let _answerImage() handle pure images
      const resolveVal = buildVariableResolver(q);
      const stripEP = (raw) => resolveVal(raw || '')
        .replace(/@@[0-9a-fA-F]{6}@([^@]+)@@/g, '$1')
        .replace(/<[^>]+>/g, '\n')
        .replace(/\\+frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '($1)/($2)')
        .replace(/\\+left\s*([\(\[\{])/gi, '$1').replace(/\\+right\s*([\)\]\}])/gi, '$1')
        .replace(/\\+times\b/gi, '×').replace(/\\+cdot\b/gi, '·').replace(/\\+div\b/gi, '÷')
        .replace(/\\+sqrt\s*\{([^{}]+)\}/g, '√($1)')
        .replace(/\[\/?table[^\]]*\]/gi, '\n').replace(/\[\/?[a-z][^\]]*\]/gi, ' ')
        .replace(/\|/g, '\n').replace(/\*\*/g, '').replace(/`+/g, '')
        .replace(/\{|\}/g, '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
      const cleanText = stripEP(modelAnswerText || explanation || '');
      if (!cleanText) return null;
      return { answer: cleanText, image: answerImage || null, prompt: 'Model Answer / Explanation', type: 'model' };
    } catch (_) { return null; }
  }

  function getAnswer() {
    const q = getQuestion();
    if (!q) return null;

    // EP overloads questionType 6 for MANY interactive types (multiple-choice, drag-the-
    // words, fill-in-gaps, cloze…), so we must NOT assume type 6 == MCQ. Route by what's
    // actually present: real MCQ buttons on screen, or a gap/dropdown component in the def.
    const hasMCQ     = [...document.querySelectorAll('.mcq-preview-option')].some(_isOnScreen);
    const comps      = q.questionDef?.Components || [];
    const hasGapComp = comps.some(_isGapComponent);
    const hasDropdown = comps.some(c => c.ComponentTypeCode === 'DROPDOWN_COMPONENT');
    const hasFreeform    = comps.some(c => /FREEFORM|WORKING|FORMULA/i.test(c.ComponentTypeCode || '') || Array.isArray(c.CorrectSets));
    const hasMultiChoice = comps.some(c => c && c.ComponentTypeCode === 'MULTICHOICE_COMPONENT');
    const hasTextBox     = comps.some(c => c && /TEXT_?BOX/i.test(c.ComponentTypeCode || ''));
    // Scratch-pad / drawing questions ship the worked solution as a picture. Read across
    // scope + network candidates (the scope object is a shell on first load).
    const answerImg = _answerImage();

    // 0) DOM-scraping specialists that don't rely on component type detection.
    //    These run first so they can annotate input boxes regardless of question type.
    const coord = getCoordinateTableAnswer(); if (coord) return coord;
    const linRule = getLinearRuleAnswer();     if (linRule) return linRule;
    const expForm = getExpandedFormAnswer();   if (expForm) return expForm;

    // 1) Genuine multiple-choice (buttons exist) → Correct-flag scrape, then numeric MCQ.
    if (hasMCQ) {
      const mcq = getMCQAnswer() || getMathsAnswer() || getStandardAnswer();
      if (mcq) return mcq;
    }

    // 1.5) MULTICHOICE_COMPONENT (radio cards — newer EP MCQ format, distinct from .mcq-preview-option)
    if (hasMultiChoice) {
      const mc = _multiChoiceAnswer(q);
      if (mc) return mc;
    }

    // 2) Drag-the-words / fill-in-gaps / cloze (the case that used to fall through to the
    //    MCQ path and silently fail).
    if (hasGapComp) {
      const gaps = getFillGapsAnswer() || getClozeAnswer();
      if (gaps) return _maybeImageAnswer(gaps);
    }

    // 2.5) NUMBER_BOX_COMPONENT questions (annotates boxes with answers).
    const numBox = getNumberBoxAnswer(); if (numBox) return numBox;

    // 2.6) Sequence / pattern tables (computes and annotates missing values).
    const seq = getSequenceTableAnswer(); if (seq) return seq;

    // 2.7) TEXT_BOX_COMPONENT (short free-text answer stored in component options)
    if (hasTextBox) {
      const tb = _textBoxAnswer(q);
      if (tb) return tb;
    }

    // 3) Dropdown.
    if (hasDropdown) {
      const dd = getDropdownAnswer();
      if (dd) return dd;
    }

    // 3.5) Freeform "working / formula" questions (answer lives in component CorrectSets).
    //      Try the deg→rad direct computation FIRST (its working steps are unparseable
    //      and its answer image is a mismatched EP example), then the generic step-parse.
    if (hasFreeform) {
      const ff = _degToRadAnswer(q) || getFreeformAnswer() || _genVarAnswer(q);
      if (ff) return ff;
    }

    // 3.6) "Show your working / discuss" questions. Guard: ExplanationTemplate exists on EVERY EP
    //      question (including image MCQs), so only call getScratchpadOrExplanationAnswer when the
    //      question has a dedicated written-response / scratchpad component type — otherwise the
    //      explanation text would appear as the "answer" on unrelated question types.
    const hasWrittenComp = comps.some(c => /SCRATCH_PAD|LONG_ANSWER|WRITTEN|ESSAY|TEXT_RESPONSE|DISCUSS/i.test(c.ComponentTypeCode || ''));
    if (hasWrittenComp) {
      const scratchpad = getScratchpadOrExplanationAnswer(); if (scratchpad) return scratchpad;
    }
    const modelText = getLongAnswerModel();
    if (modelText) {
      return { answer: modelText, image: answerImg || null,
               prompt: answerImg ? 'Model answer + sketch image' : 'Model answer', type: 'model' };
    }
    if (answerImg) return { answer: answerImg, prompt: 'Worked answer — tap to view full image', type: 'image' };

    // A question whose answer lives in a dedicated data-component (gaps / dropdown / freeform /
    // scratch-pad image / long-answer). For these we must NOT fall through to getMathsAnswer /
    // getStandardAnswer — those grab an intermediate generated variable (e.g. a stray cosine
    // ratio like 0.86603) and show it as the answer. Use only the dedicated resolver, else wait.
    const recognised = hasGapComp || hasDropdown || hasFreeform || hasMultiChoice || hasTextBox || !!answerImg ||
      comps.some(c => /SCRATCH_PAD|LONG_ANSWER|FREEFORM|WORKING|FORMULA/i.test(c.ComponentTypeCode || ''));

    // 4) Typed-answer (plain maths / language questions only). EP doesn't always store the final
    //    answer as a variable (e.g. Heron's stores only the semiperimeter), so cross-check the
    //    computed var against validAnswers and trust the stored answer if they disagree.
    if (!recognised) {
      const mathsAns = getMathsAnswer();
      const stdAns   = getStandardAnswer();
      if (mathsAns && stdAns) {
        const mn = parseFloat(mathsAns.answer);
        const sn = parseFloat(stdAns.answer);
        if (!isNaN(mn) && !isNaN(sn) && Math.abs(mn - sn) / (Math.abs(sn) || 1) > 0.005) {
          return stdAns; // computed var is an intermediate step, not the answer
        }
      }
      const typed = mathsAns || stdAns || getFillGapsAnswer() || getClozeAnswer()
                 || getDropdownAnswer() || getOrderAnswer();
      if (typed) return _maybeImageAnswer(typed);   // image-option cloze can land here too
    }

    // 4.5) Guided examples (Angular scope walk on isolate scopes of visible inputs).
    const guided = getGuidedExampleAnswer(); if (guided) return guided;

    // 5) Recognised component but not resolved yet — on first render EP serves a shell; the
    //    network-capture fallback usually fills it within a tick. Show a calm "Solving…" and
    //    keep retrying; after a grace period fall through to the diagnostic so gaps stay visible.
    if (recognised && (Date.now() - _qidSeenAt) < 15000) {
      return { answer: '⏳ Solving…', prompt: 'Reading EP answer data…', type: 'pending' };
    }

    // Found the question but no resolver matched → a USEFUL diagnostic (component types,
    // where the data lives) rather than the misleading "no scope" message.
    return hasMCQ ? _mcqFailObj() : _qFailObj(q);
  }

  // ── QUESTION CHANGE DETECTION ─────────────────────────────────────────────

  // Stable fingerprint per question — changes only when the question itself changes.
  // Used to reset the panel/highlights when EP moves to a new question.
  function _qid(q) {
    if (!q) return null;
    try {
      return [
        q.questionType,
        q.specifiedDisplayName,
        q.validAnswers?.[0]?.validAnswerId,
        q.questionDef?.Components?.map(c => (c.ComponentTypeCode || '') + (c.Options?.length ?? '')).join(','),
        q.questionGeneratedVariables?.map(v => v.Name + (v.value ?? v.expression ?? '')).join(','),
      ].join('|');
    } catch (_) { return null; }
  }

  // Visible page text — used as a fallback question fingerprint when no Angular scope
  // is found (drawing / Skills-Practice questions). Excludes the extension's own UI.
  function _pageText() {
    try {
      const clone = document.body.cloneNode(true);
      clone.querySelectorAll(
        '#vr-ep-wrap, #studyspace-extension-root, script, style, nav, header, footer'
      ).forEach(el => el.remove());
      return clone.innerText?.replace(/\s+/g, ' ').trim().slice(0, 1400) || '';
    } catch (_) { return ''; }
  }

  // ════════════════════════════════════
  // AUTO-COMPLETE SUITE — ported from Virtual Reynolds (b83). Drives EP to
  // enter & submit answers. Gated by autoCompleteActive (ep_autocomplete).
  // ════════════════════════════════════

  const _sleep = ms => new Promise(r => setTimeout(r, ms));

  // Rendered (has a real box, not display:none/hidden) but ALLOWS below-the-fold — used for
  // multi-part fill so it can write into answer boxes that haven't been scrolled to yet
  // (MathQuill .write() works off-screen; _isOnScreen wrongly excluded them).
  function _isRendered(el) {
    try {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 && r.height <= 1) return false;
      const cs = window.getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    } catch (_) { return false; }
  }

  function _pressEnter(el) {
    try {
      const enterOpts = { bubbles: true, cancelable: true, view: window, key: 'Enter', code: 'Enter', keyCode: 13, which: 13 };
      el.dispatchEvent(new KeyboardEvent('keydown', enterOpts));
      el.dispatchEvent(new KeyboardEvent('keypress', enterOpts));
      el.dispatchEvent(new KeyboardEvent('keyup', enterOpts));
      try {
        const form = el.closest('form');
        if (form) {
          form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
      } catch (_) {}
      return true;
    } catch (_) { return false; }
  }

  // One real-user-like click GESTURE: pointer/mouse down→up, then the native .click()
  // (a single, real click → Angular ng-click / React onClick fire exactly once, no double-
  // toggle). Covers components that listen on pointer/mouse events as well as plain click.
  async function _simClick(el) {
    try { el.scrollIntoView({ block: 'center' }); } catch (_) {}
    let cx, cy; 
    try { 
      const r = el.getBoundingClientRect(); 
      cx = r.left + r.width / 2 + (Math.random() - 0.5) * 10; 
      cy = r.top + r.height / 2 + (Math.random() - 0.5) * 10; 
    } catch (_) {}

    // Blur active element to simulate native focus shift on mousedown
    const active = document.activeElement;
    if (active && active !== el && active.tagName !== 'BODY') {
      try { active.blur(); } catch (_) {}
    }

    const PE = window.PointerEvent || MouseEvent;
    const opts = { bubbles: true, cancelable: true, view: window };
    if (cx != null && isFinite(cx)) { opts.clientX = cx; opts.clientY = cy; }   // some handlers hit-test by coords
    const fire = (Ctor, type) => { try { el.dispatchEvent(new Ctor(type, opts)); } catch (_) {} };
    
    // Simulate mouse approaching and hovering
    fire(PE, 'pointermove'); fire(MouseEvent, 'mousemove');
    fire(PE, 'pointerenter'); fire(MouseEvent, 'mouseenter');
    fire(PE, 'pointerover'); fire(MouseEvent, 'mouseover');
    
    await _sleep(20 + Math.random() * 50);
    try { el.focus(); } catch (_) {}
    fire(PE, 'pointerdown'); fire(MouseEvent, 'mousedown');
    await _sleep(50 + Math.random() * 100);
    fire(PE, 'pointerup');   fire(MouseEvent, 'mouseup');
    const clickTarget = el.closest('button') || el;
    if (window.angular) {
      try {
        const ngClick = clickTarget.getAttribute('ng-click');
        if (ngClick) {
          const ngEl = window.angular.element(clickTarget);
          const scope = ngEl.scope() || ngEl.isolateScope();
          if (scope) {
            const mockOriginalEvent = {
              isTrusted: true,
              target: clickTarget,
              currentTarget: clickTarget,
              preventDefault: () => {},
              stopPropagation: () => {},
              stopImmediatePropagation: () => {}
            };
            const mockEvent = {
              preventDefault: () => {},
              stopPropagation: () => {},
              stopImmediatePropagation: () => {},
              target: clickTarget,
              currentTarget: clickTarget,
              originalEvent: mockOriginalEvent
            };
            scope.$eval(ngClick, { $event: mockEvent });
            if (!scope.$$phase && !scope.$root.$$phase) {
              scope.$apply();
            }
            return;
          }
        }
      } catch (_) {}
    }
    try { if (typeof clickTarget.click === 'function') { clickTarget.click(); return; } } catch (_) {}
    fire(MouseEvent, 'click');   // fallback only if the native method is unavailable
  }

  function _flashAutoMsg(n) {
    try { console.log('[VR-EP] auto-complete: clicked ' + n + ' option(s)'); } catch (_) {}
    _flashAuto(n ? ('⚡ Auto-Complete: selected ' + n + ' option' + (n > 1 ? 's' : '')) : '⚡ Auto-Complete: no clickable option found');
  }

  // Brief on-screen confirmation (so you can SEE auto-complete fire).
  function _flashAuto(text) {
    try {
      let t = document.getElementById('vr-ep-autoflash');
      if (!t) {
        t = document.createElement('div'); t.id = 'vr-ep-autoflash';
        t.style.cssText = 'position:fixed;bottom:16px;left:14px;z-index:2147483647;background:#065f46;color:#d1fae5;font:600 12px/1.3 "Segoe UI",system-ui,sans-serif;padding:8px 12px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.5);transition:opacity .3s;pointer-events:none;';
        (document.body || document.documentElement).appendChild(t);
      }
      t.textContent = text;
      t.style.opacity = '1';
      clearTimeout(t._hideT); t._hideT = setTimeout(() => { try { t.style.opacity = '0'; } catch (_) {} }, 2200);
    } catch (_) {}
  }

  // EP's "incomplete answer" nag dialog ("Is this your best answer?" / "Have a go!") — a MODAL the user
  // must dismiss. While it's up, ALL auto-actions pause so they (a) don't spam-click behind it and make
  // the page feel frozen/unusable, and (b) the user can freely click "Try again" / "show me the answer".
  function _nagOpen() {
    try {
      return /is this your best answer|have a go!|minimum expectation is|only written \d+\s+paragraph|try writing a bit more/i
        .test(document.body.innerText || '');
    } catch (_) { return false; }
  }

  // Find + click EP's answer-submission button (the "Enter" step). Matches the button's
  // EXACT text (Submit / Check / Confirm), skips our own panel + disabled buttons, so it
  // can never hit "Save & Exit", section items, or nav. Returns true if it clicked one.
  let _submitRetryQid = null, _submitRetries = 0;
  async function _clickEpSubmit() {
    try {
      if (_nagOpen()) { LOG.debug('submit skipped — nag modal open'); return false; }   // don't (re)submit while EP's incomplete-answer nag modal is up
      // Anchored EXACT text match so we never hit "Save & Exit" / "Next" / section nav.
      // Covers every EP submission label seen in the wild: Submit / Check / Confirm /
      // Mark / Enter / Done, each with an optional " answer" / " response" suffix.
      const re = /^(submit|check|confirm|enter|done)(\s+(answer|response))?$|^mark(\s+it)?$/i;
      const seen = [];
      let disabledMatch = null;
      let submitButton = null;

      for (const b of document.querySelectorAll('button, [role="button"], input[type="submit"], div, span, a')) {
        if (b.id === 'vr-ep-min' || (b.closest && b.closest('#vr-ep-wrap'))) continue;
        if (!_isOnScreen(b)) continue;
        const t = (b.innerText || b.textContent || b.value || '').replace(/\s+/g, ' ').trim();
        if (!t) continue;
        if (!re.test(t)) continue;

        // Skip parent containers if they contain a more specific child element matching the regex
        let hasChildMatch = false;
        for (const child of b.querySelectorAll('button, [role="button"], input[type="submit"], div, span, a')) {
          if (child === b) continue;
          const ct = (child.innerText || child.textContent || child.value || '').replace(/\s+/g, ' ').trim();
          if (re.test(ct)) {
            hasChildMatch = true;
            break;
          }
        }
        if (hasChildMatch) continue;

        const parentBtn = b.closest('button, [role="button"], input[type="submit"]');
        const off = b.disabled || b.getAttribute('aria-disabled') === 'true' ||
                    (parentBtn && (parentBtn.disabled || parentBtn.getAttribute('aria-disabled') === 'true'));
        seen.push(t + (off ? ' (disabled)' : ''));
        if (off) { disabledMatch = disabledMatch || b; continue; }   // present but EP hasn't enabled it yet
        submitButton = b;
        break;
      }

      if (submitButton) {
        LOG.debug('submit → clicking button via EPStealth'); 
        await EPStealth.humanClick(submitButton);
        return true;
      }
      // A submit button exists but is still DISABLED — EP validates the typed answer async, so
      // it enables a beat after we fill. Retry for a few seconds instead of giving up once
      // (this is the "fills but never submits" bug: we fired while the button was greyed out).
      if (disabledMatch) {
        const qid = safe(() => _qid(getQuestion()), 'qid');
        if (_submitRetryQid !== qid) { _submitRetryQid = qid; _submitRetries = 0; }
        if (_submitRetries < 100) {
          _submitRetries++;
          LOG.debug('submit — button disabled, retry ' + _submitRetries);
          setTimeout(() => { try { const c = safe(() => _qid(getQuestion()), 'qid'); if (!c || c === qid) _clickEpSubmit(); } catch (_) {} }, 30);
        }
        return false;
      }
      // Nothing matched — log the candidates so `HelperEP.debug(true)` reveals EP's real label.
      LOG.debug('submit — no matching button among:', seen);
    } catch (e) { LOG.debug('submit threw:', (e && e.message) || e); }
    return false;
  }

  // Find the 5th / highest star in a self-mark rating widget. EP's confirmed structure (live probe):
  // DIV.self-rating-stars > .rating-container > DIV.star-item.star-1 … .star-5 (each wraps an
  // NG-INCLUDE.star-svg). The clickable cell is the numbered `.star-item`, NOT the inner svg.
  function _findFifthStar() {
    try {
      const starNum = e => { const m = /\bstar-(\d+)\b/.exec(e.className || ''); return m ? +m[1] : 0; };
      // 1) EP's numbered star cells: class has star-1 … star-5 (NOT the hash class `star<hex>` or `star-rating-ext`)
      let items = [...document.querySelectorAll('.star-item, [class*="star-"]')]
        .filter(e => e && _isOnScreen(e) && !e.closest('#vr-ep-wrap') && /\bstar-\d+\b/.test(e.className || ''));
      items = [...new Set(items)];
      if (items.length) {
        const five = items.find(e => /\bstar-5\b/.test(e.className || ''));
        if (five) return five;                                   // explicit 5th star
        items.sort((a, b) => starNum(a) - starNum(b));
        items.reverse();
        return items[0];                                         // highest-numbered star
      }
      // 2) Generic fallback (non-EP widget): explicit "5 star"/"rate 5" label, else innermost, last = highest
      let stars = [...document.querySelectorAll('[class*="star" i], [aria-label*="star" i], [title*="star" i]')]
        .filter(e => e && _isOnScreen(e) && !e.closest('#vr-ep-wrap'));
      if (!stars.length) return null;
      const byLabel = stars.find(e => {
        const a = ((e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '')).toLowerCase();
        return /\b5\b/.test(a) && /(star|rate|rating|out of)/.test(a);
      });
      if (byLabel) return byLabel;
      stars = stars.filter(e => !stars.some(o => o !== e && e.contains(o)));
      if (stars.length >= 4 && stars.length <= 7) return stars[stars.length - 1];
      return null;
    } catch (_) { return null; }
  }

  // Render chemistry / equation LaTeX to a readable unicode string for the PANEL, e.g.
  // "Cu^{2+}+CO_3^{2-}\rightarrow CuCO_3(s)" → "Cu²⁺ + CO₃²⁻ → CuCO₃(s)". (resolveTemplate would
  // strip the superscripts + arrow, giving the garbled "Cu2++CO_32-".)
  function _chemPretty(latex) {
    try {
      let s = String(latex || '');
      const SUP = { '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹','+':'⁺','-':'⁻','=':'⁼','(':'⁽',')':'⁾','n':'ⁿ','x':'ˣ' };
      const SUB = { '0':'₀','1':'₁','2':'₂','3':'₃','4':'₄','5':'₅','6':'₆','7':'₇','8':'₈','9':'₉','+':'₊','-':'₋','(':'₍',')':'₎' };
      const map = (str, m) => String(str).split('').map(c => m[c] || c).join('');
      // arrows FIRST (before stripping \left/\right — else \right eats the \right of \rightarrow)
      s = s.replace(/\\(longrightarrow|rightarrow|Rightarrow|to)\b/g, ' → ')
           .replace(/\\(leftrightarrow|rightleftharpoons|leftrightharpoons|rightleftarrows)\b/g, ' ⇌ ')
           .replace(/\\(longleftarrow|leftarrow)\b/g, ' ← ')
           .replace(/\\times\b/g, '×').replace(/\\cdot\b/g, '·');
      s = s.replace(/\\left\b|\\right\b/g, '');
      s = s.replace(/\\text\{([^{}]*)\}/g, '$1');
      s = s.replace(/\^\{([^{}]*)\}/g, (m, c) => map(c, SUP)).replace(/\^(\S)/g, (m, c) => map(c, SUP));
      s = s.replace(/_\{([^{}]*)\}/g, (m, c) => map(c, SUB)).replace(/_(\S)/g, (m, c) => map(c, SUB));
      s = s.replace(/\\[a-zA-Z]+/g, '').replace(/[{}$]/g, '');
      s = s.replace(/([⁺⁻)a-z0-9₀₁₂₃₄₅₆₇₈₉])\+([A-Z(])/g, '$1 + $2');   // space the species-separating "+"
      return s.replace(/\s+/g, ' ').trim();
    } catch (_) { return String(latex || ''); }
  }

  // Evaluate a JS-FUNCTION generated variable (EP's `functionString` — statements + a return,
  // e.g. a Euclidean-gcd loop), with the already-resolved vars passed in as locals. _evalExpr
  // can't handle these (it expects a single expression), which is exactly why arc-length /
  // radius working questions used to stall (their answer depends on gcd/gcd1). Returns a finite
  // number or null (null = a dependency isn't resolved yet → retried on the next fixpoint pass).
  function _evalFunc(body, numVars) {
    try {
      if (!body) return null;
      const helpers = {
        pi: Math.PI, e: Math.E,
        round: (x, n) => (n == null ? Math.round(x) : parseFloat(Number(x).toFixed(n))),
        fix: (x, n) => parseFloat(Number(x).toFixed(n)),
        sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, pow: Math.pow,
        sin: Math.sin, cos: Math.cos, tan: Math.tan,
        asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
        ln: Math.log, log: (x) => Math.log10(x), floor: Math.floor, ceil: Math.ceil,
        max: Math.max, min: Math.min,
        deg: (x) => x * 180 / Math.PI, rad: (x) => x * Math.PI / 180,
      };
      const scope = Object.assign({}, helpers, numVars);   // variables win over helpers
      const names = Object.keys(scope);
      const r = new Function(...names, '"use strict";\n' + body)(...names.map(k => scope[k]));
      return (typeof r === 'number' && isFinite(r)) ? r : null;
    } catch (_) { return null; }
  }

  // Convert a scraped answer ("n1 = 6.94 m", "3π/5", "8.94 mm", "237.7°") to clean LaTeX for
  // the MathQuill field — VALUE ONLY (drop a "label =" prefix + trailing unit; EP accepts the
  // bare value). Returns null unless it's a single, confidently-convertible value, so we never
  // type a guess + submit garbage. Pure scraping — the value itself came from EP's own data.
  function _answerToLatex(s) {
    let v = String(s == null ? '' : s).trim();
    if (!v || v.includes('\n')) return null;                          // multi-part / empty → skip
    if (v.includes('=')) v = v.slice(v.lastIndexOf('=') + 1).trim();  // drop "label ="
    v = v.replace(/^[$£€¥]\s*/, '').replace(/\s*[$£€¥]$/, '').trim();  // drop a currency symbol ("$300" → 300)
    v = v.replace(/(\d),(?=\d{3}\b)/g, '$1');                          // drop thousands commas ("1,200" → 1200)
    // ALGEBRAIC expression (variables + operators, e.g. "2m+a", "x^2-4x+3"): type it as LaTeX as-is.
    // Its letters are VARIABLES, not units, so the unit-strip + whitelist below would wrongly reject it.
    // Detected by "+"/"^" OR subtraction BETWEEN terms, with a letter and ONLY math chars.
    const compact = v.replace(/\s+/g, '');
    if (/[a-zA-Z]/.test(compact) &&
        /^[0-9a-zA-Z.+\-*/^()×÷·]+$/.test(compact) &&
        (/[+^]/.test(compact) || /[0-9a-zA-Z)]-[0-9a-zA-Z(]/.test(compact))) {
      return compact.replace(/×/g, '\\times ').replace(/·/g, '\\cdot ').replace(/÷/g, '\\div ').replace(/\*/g, '\\times ');
    }
    // Drop compound unit "km/h", "m/s" (letters on both sides — a real fraction has digits, so it's kept).
    v = v.replace(/\s*[a-zA-Zµ]{1,4}\s*\/\s*[a-zA-Zµ]{1,4}\.?$/, '').trim();
    // Drop trailing unit including area/volume exponents (m², m2, m^2, cm³…). Keeps 'pi'.
    v = v.replace(/\s*[a-zA-Z]{1,4}(?:[²³¹⁰⁴-⁹]|\^?\d)*\.?$/, m => /pi/i.test(m) ? m : '').trim();
    if (!v) return null;
    let t = v.replace(/π/g, '\\pi').replace(/°/g, '^{\\circ}').replace(/×/g, '\\times').replace(/÷/g, '/');
    const fm = t.match(/^(.+?)\s*\/\s*(.+)$/);                        // a/b → \frac{a}{b}
    if (fm && !/\\frac/.test(t)) {
      const strip = x => x.trim().replace(/^\(\s*([^()]*)\s*\)$/, '$1').trim();   // EP writes "(5)/(24)" → 5, 24
      t = '\\frac{' + strip(fm[1]) + '}{' + strip(fm[2]) + '}';
    }
    // Whitelist: after removing known commands + safe chars, nothing unexpected may remain.
    const leftover = t.replace(/\\(?:pi|sqrt|frac|circ|times|cdot|div)/g, '').replace(/[\d.\-+^{}\/\s]/g, '');
    if (leftover.length) return null;
    return t;
  }

  // Fallback for FREEFORM questions whose marked working step won't parse: EP's display answer
  // is conventionally a generated variable `ansR` (rounded for display) or `ans`. Compute it
  // (now that _computeVars can evaluate the gcd JS-functions) and show it with its `unit`.
  // Only used as a last resort inside the recognised freeform branch, so it can't false-match.
  function _genVarAnswer(q) {
    try {
      const vars = q?.questionGeneratedVariables || [];
      if (!vars.length) return null;
      let computed = {}; try { computed = _computeVars(vars); } catch (_) {}
      const pick = (name) => {
        const v = vars.find(x => x && x.Name === name);
        if (!v) return null;
        let val = v.value ?? v.Value;
        if ((val == null || val === '') && computed[name] != null) val = computed[name];
        const n = parseFloat(val);
        return isFinite(n) ? n : null;
      };
      const val = pick('fans') ?? pick('ansR') ?? pick('ansr') ?? pick('ans');   // prefer the rounded display value
      if (val == null) return null;
      const uv = vars.find(x => x && x.Name === 'unit');
      const unit = uv ? String(uv.value ?? uv.Value ?? '').trim() : '';
      const num = fmt(Math.round(val * 1e8) / 1e8);
      return { answer: unit ? `${num} ${unit}` : num, prompt: q.specifiedDisplayName || 'Answer', type: 'standard' };
    } catch (_) { return null; }
  }

  // Resolve an MCQ option TextTemplate like  `{2*arc}` `"{unit}"`  → "18 cm".
  // EP wraps evaluate-regions in backticks and interpolates with {…}: a {expr} is computed
  // against the generated vars; a bare {name} or {"name"} substitutes that variable's value.
  function _resolveOptTemplate(tpl, q, numVars, allVars) {
    if (!tpl) return '';
    let s = String(tpl).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    s = s.replace(/\{([^}]+)\}/g, (_, inner) => {
      inner = inner.trim().replace(/^["']|["']$/g, '');
      if (/^[A-Za-z_]\w*$/.test(inner) && allVars && allVars[inner] != null) return String(allVars[inner]);
      const val = _evalExpr(inner, numVars);
      if (val != null) return fmt(Math.round(val * 1e8) / 1e8);
      return (allVars && allVars[inner] != null) ? String(allVars[inner]) : inner;
    });
    s = s.replace(/[`"]/g, '');         // strip backticks + quotes (style-1 `{expr}` templates)
    s = resolveTemplate(s, q);          // clean bbcode / \var / ^\circ / LaTeX (style-2 templates like "[block align=left \var70.63^\circ ]")
    return s.replace(/\s+/g, ' ').trim();
  }

  // Sort components by where their ComponentID first appears in the question TextTemplate — the true
  // left→right/top→bottom visual order (the raw Components array isn't always in that order).
  function _orderByTemplate(q, comps) {
    try {
      const tmpl = q?.questionDef?.TextTemplate || '';
      if (!tmpl || !comps || comps.length < 2) return comps || [];
      return [...comps].sort((a, b) => {
        const ia = a.ComponentID ? tmpl.indexOf(a.ComponentID) : -1;
        const ib = b.ComponentID ? tmpl.indexOf(b.ComponentID) : -1;
        return (ia === -1 ? 1e9 : ia) - (ib === -1 ? 1e9 : ib);
      });
    } catch (_) { return comps || []; }
  }

  // Option-card multiple-choice (MULTICHOICE_COMPONENT) — the newer EP MCQ that ISN'T a
  // `.mcq-preview-option` button (radio cards instead). EP ships the correct option as
  // Correct:true with a TextTemplate expression; resolve it, show it, and outline the card.
  function _multiChoiceAnswer(q) {
    try {
      if (!q) return null;
      const comps = q.questionDef?.Components || [];
      const mc = comps.find(c => c && c.ComponentTypeCode === 'MULTICHOICE_COMPONENT' && Array.isArray(c.Options) && c.Options.length);
      if (!mc) return null;
      const correct = mc.Options.filter(o => o && (o.Correct === true || o.Correct === 'true'));
      if (!correct.length) return null;
      const vars = q.questionGeneratedVariables || [];
      let computed = {}; try { computed = _computeVars(vars); } catch (_) {}
      const allVars = {}, numVars = {};
      vars.forEach(v => {
        if (v.Name == null) return;
        let val = v.value ?? v.Value;
        if ((val == null || val === '') && computed[v.Name] != null) val = computed[v.Name];
        allVars[v.Name] = val;
        const n = parseFloat(val);
        if (!isNaN(n) && /^\s*-?\d/.test(String(val))) numVars[v.Name] = n;
      });
      for (const k in computed) if (numVars[k] == null && typeof computed[k] === 'number' && isFinite(computed[k])) numVars[k] = computed[k];
      const texts = correct.map(o => _resolveOptTemplate(o.TextTemplate || o.Text || '', q, numVars, allVars)).filter(t => t && /\S/.test(t));
      if (!texts.length) return null;
      let highlighted = false;
      texts.forEach(t => { if (_highlightTextOption(t)) highlighted = true; });
      return {
        answer: texts.join('\n'),
        prompt: highlighted ? 'Correct option highlighted' : (texts.length > 1 ? `${texts.length} correct options` : 'Select this option'),
        type: 'mcq',
      };
    } catch (_) { return null; }
  }

  // Per-freeform-component answer values (LaTeX), in component order — so multi-part fill knows
  // how many values go in each box (and thus when to click "Add a line of working").
  function _freeformByComponent(q) {
    try {
      const comps = (q?.questionDef?.Components || []).filter(c => Array.isArray(c.CorrectSets) && (/FREEFORM|WORKING|FORMULA/i.test(c.ComponentTypeCode || '') || c.CorrectSets.length));
      if (!comps.length) return null;
      const vars = q.questionGeneratedVariables || [];
      let computed = {}; try { computed = _computeVars(vars); } catch (_) {}
      const allVars = {}, numVars = {};
      vars.forEach(v => { if (v.Name == null) return; let val = v.value ?? v.Value; if ((val == null || val === '') && computed[v.Name] != null) val = computed[v.Name]; allVars[v.Name] = val; const n = parseFloat(val); if (!isNaN(n) && /^\s*-?\d/.test(String(val))) numVars[v.Name] = n; });
      for (const k in computed) if (numVars[k] == null && typeof computed[k] === 'number' && isFinite(computed[k])) numVars[k] = computed[k];
      return comps.map(comp => {
        const all = []; (comp.CorrectSets || []).forEach(cs => (cs.CorrectWorkingSteps || []).forEach(s => { if (s && s.Formula) all.push(s); }));
        const marked = all.filter(s => s.Marked === true);
        const steps = marked.length ? marked : (all.length ? [all[all.length - 1]] : []);
        const values = [];
        for (const step of steps) { const r = _renderStep(step, q, allVars, numVars); if (r && r.value) { const lx = _answerToLatex(r.value); if (lx) values.push(lx); } }
        return values;
      });
    } catch (_) { return null; }
  }

  // Find the word-bank tile (not already placed in a blank) whose label matches an answer.
  // CASE-SENSITIVE first ("C" ≠ "c" — cosine-rule tiles), then a lowercase-normalized fallback
  // for word answers (e.g. "shorter") where case doesn't matter.
  function _findGapTile(ans) {
    const wantRaw = String(ans == null ? '' : ans).trim();   // case-sensitive
    const want = _normTxt(ans);                               // normalized fallback
    if (!wantRaw && !want) return null;
    const inBank = el => el && _isOnScreen(el) && !el.closest('.fitg-inline-dropzone, .dropzone-answer');
    const tiles = () => [...document.querySelectorAll('.drag-label')]
      .map(l => ({ lbl: l, tile: l.closest('.draggable') || l })).filter(o => inBank(o.tile));
    for (const { lbl, tile } of tiles()) if ((lbl.textContent || '').trim() === wantRaw) return tile;   // exact case
    for (const { lbl, tile } of tiles()) if (_normTxt(lbl.textContent || '') === want) return tile;       // normalized
    for (const t of document.querySelectorAll('.draggable')) { if (inBank(t) && (t.textContent || '').trim() === wantRaw) return t; }
    for (const t of document.querySelectorAll('.draggable')) { if (inBank(t) && _normTxt(t.textContent || '') === want) return t; }
    return null;
  }

  // Are all fitg dropzones now filled? (empty ones keep the `empty` class.) Used to confirm the
  // clicks actually placed words BEFORE we submit — so we never submit an empty/half-done gap.
  function _gapsAllFilled() {
    const zones = [...document.querySelectorAll('.fitg-inline-dropzone')].filter(_isOnScreen);
    return zones.length > 0 && zones.every(z => !z.classList.contains('empty'));
  }

  // Any recognizable EMPTY gap/blank still present? Covers fitg variants beyond .fitg-inline-dropzone
  // (older drag-the-words use other class names). Used as a "safe to submit" guard.
  function _gapsHasEmpty() {
    try {
      return !!document.querySelector(
        '.fitg-inline-dropzone.empty, [class*="dropzone"].empty, [class*="drop-zone"].empty, ' +
        '.gap.empty, [class*="gap-"].empty, [class*="blank"].empty, .drop-target.empty, .droppable.empty');
    } catch (_) { return false; }
  }

  // AUTO-COMPLETE for DROPDOWN questions ("Complete the sentences" with <select> blanks). The panel
  // answer is "1: bigger\n2: attracts" (component order = reading order). We match each answer to the
  // <select> that actually CONTAINS that option (robust to ordering), set it, fire change, then submit.
  function _findSelOption(sel, want, loose) {
    try {
      const w = _normTxt(want);
      const opts = [...(sel.options || [])];
      const exact = opts.find(o => _normTxt(o.textContent) === w || _normTxt(o.value) === w);
      if (exact) return exact;                                   // exact wins ("No" ≠ "No precipitate")
      return (loose && w.length > 1) ? (opts.find(o => _normTxt(o.textContent).includes(w)) || null) : null;
    } catch (_) { return null; }
  }

  function _applySelect(sel, opt) {
    try {
      sel.focus();
      sel.value = opt.value;
      sel.selectedIndex = opt.index;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));   // Angular/Vue ng-model picks this up
      return true;
    } catch (_) { return false; }
  }

  // Find the long-answer text box: a visible, reasonably-sized textarea / contenteditable in the
  // question area (skips our panel, MathQuill's internal textarea, and tiny inputs like search).
  function _findLongInput() {
    const cands = document.querySelectorAll('textarea, [contenteditable]:not([contenteditable="false"]), div[role="textbox"]');
    for (const el of cands) {
      if (!el || el.closest('#vr-ep-wrap') || el.closest('.mq-editable-field')) continue;
      if (el.classList && el.classList.contains('mq-textarea')) continue;
      if (!_isOnScreen(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 150 || r.height < 28) continue;   // skip tiny inputs
      return el;
    }
    // iframe-based rich editors (TinyMCE classic etc.): the editable is the iframe's <body>
    for (const ifr of document.querySelectorAll('iframe')) {
      try {
        if (!_isOnScreen(ifr)) continue;
        const r = ifr.getBoundingClientRect();
        if (r.width < 150 || r.height < 28) continue;
        const b = ifr.contentDocument && ifr.contentDocument.body;
        if (b && (b.isContentEditable || b.getAttribute('contenteditable') === 'true')) return b;
      } catch (_) {}   // cross-origin iframe → skip
    }
    return null;
  }

  function _readLongInput(el) {
    return (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') ? (el.value || '').trim() : (el.textContent || '').trim();
  }

  async function _writeLongInput(el, text) {
    try {
      el.focus();
      await EPStealth.humanType(text);
      return true;
    } catch (_) { return false; }
  }

  // Find a plain text answer input (NOT MathQuill) in the question area for a TEXT_BOX question.
  function _findTextBoxInput() {
    for (const el of document.querySelectorAll('input[type="text"], input:not([type]), textarea, [contenteditable]:not([contenteditable="false"])')) {
      if (!el || el.closest('#vr-ep-wrap') || el.closest('.mq-editable-field')) continue;
      if (el.classList && el.classList.contains('mq-textarea')) continue;
      if (!_isOnScreen(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 18) continue;
      return el;
    }
    return null;
  }

  // Free-text answer box (TEXT_BOX_COMPONENT) — EP stores the accepted answer(s) as strings in
  // comp.Options (e.g. ["umbra","the umbra"]). The diagnostic `Options[2]{0,1,2,3,4}` = a 5-char
  // string. Defensive: handles string / {Text|Value|…} object / char-indexed object; else null.
  function _textBoxAnswer(q) {
    try {
      const comps = q?.questionDef?.Components || [];
      const tb = comps.find(c => c && /TEXT_?BOX/i.test(c.ComponentTypeCode || '') && Array.isArray(c.Options) && c.Options.length);
      if (!tb) return null;
      const optText = o => {
        if (o == null) return '';
        if (typeof o === 'string') return o;
        if (typeof o === 'object') {
          const named = o.Text ?? o.Value ?? o.Answer ?? o.CorrectText ?? o.Label ?? o.Display ?? o.text;
          if (named != null && named !== '') return String(named);
          const keys = Object.keys(o);
          if (keys.length && keys.every(k => /^\d+$/.test(k))) return keys.sort((a, b) => a - b).map(k => o[k]).join('');
        }
        return '';
      };
      const clean = s => fmtFormula(resolveTemplate(String(s || ''), q)).replace(/\\[,;:!\s]/g, ' ').replace(/\\/g, '').replace(/\s+/g, ' ').trim();
      const all = tb.Options.map(optText).map(clean).filter(Boolean);
      const uniq = [...new Set(all)];
      if (!uniq.length) return null;
      return { answer: uniq[0], prompt: uniq.length > 1 ? ('accepted: ' + uniq.slice(0, 4).join(', ')) : 'Type this answer', type: 'textbox' };
    } catch (_) { return null; }
  }

  // Recover a ProseMirror EditorView from its DOM node (.ProseMirror === view.dom). PM doesn't expose
  // the view, so we look on the node, common framework hooks, and the React fiber tree (TipTap-React
  // stores the Editor — which has .view — as a prop/state up the tree). Returns the EditorView or null.
  function _findPmView(dom) {
    try {
      const isView = o => o && typeof o === 'object' && o.dom === dom && o.state && o.state.doc && typeof o.dispatch === 'function';
      // an EditorView directly, OR a wrapper (TipTap Editor / Vue component) that holds one under a
      // common property name.
      const fromObj = o => {
        if (!o || typeof o !== 'object') return null;
        if (isView(o)) return o;
        for (const vk of ['view', 'editorView', 'pmView', '_view', 'prosemirrorView', 'pm']) { try { if (isView(o[vk])) return o[vk]; } catch (_) {} }
        return null;
      };
      // scan every own property of an object (1 level) for a view/wrapper
      const scan = o => {
        if (!o || typeof o !== 'object') return null;
        const d = fromObj(o); if (d) return d;
        try { for (const k of Object.keys(o)) { const v = fromObj(o[k]); if (v) return v; } } catch (_) {}
        return null;
      };
      for (const k of ['pmView', 'editorView', 'editor', '_editor', '__editor']) { const v = fromObj(dom[k]); if (v) return v; }
      let node = dom;
      for (let d = 0; node && d < 25; d++, node = node.parentElement) {
        // Vue (Vue 2 sets el.__vue__): the view is a prop/data/ref/setup-state of the editor component
        const vm = node.__vue__;
        if (vm && typeof vm === 'object') {
          for (const pool of [vm, vm._data, vm.$data, vm.$refs, vm._setupState]) { const v = scan(pool); if (v) return v; }
        }
        // React fiber (TipTap-React): Editor (with .view) lives in props/state up the fiber tree
        const key = Object.keys(node).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
        if (!key) continue;
        let fiber = node[key];
        for (let i = 0; fiber && i < 80; i++, fiber = fiber.return) {
          for (const c of [fiber.memoizedProps, fiber.memoizedState, fiber.stateNode]) { const v = scan(c); if (v) return v; }
        }
      }
    } catch (_) {}
    return null;
  }

  // Insert text into a ProseMirror EditorView, replacing the existing doc ("1.2.3." template).
  // Build EXPLICIT paragraph block nodes (one per line) so EP's "at least N paragraphs" counter counts
  // them — pasteText treats single newlines as soft breaks (a single block), which fails the requirement.
  function _pmInsertViaView(view, text) {
    try {
      view.focus();
      const lines = String(text).split(/\n+/).map(s => s.trim()).filter(Boolean);
      const state = view.state, schema = state.schema, para = schema.nodes && schema.nodes.paragraph;
      // 1) Explicit paragraph block nodes — exact whole-doc replace, one paragraph per line. Verify the
      //    doc now has at least as many blocks as lines (so a 2-paragraph requirement is satisfied).
      if (para && lines.length) {
        try {
          const nodes = lines.map(l => para.create(null, schema.text(l)));
          view.dispatch(state.tr.replaceWith(0, state.doc.content.size, nodes));
          if (view.state.doc.childCount >= lines.length) return true;
        } catch (_) {}
      }
      // 2) pasteHTML with explicit <p> tags — PM's own HTML parser makes proper paragraph blocks.
      try {
        try { const sz = view.state.doc.content.size; if (sz > 0) view.dispatch(view.state.tr.delete(0, sz)); } catch (_) {}
        const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        if (typeof view.pasteHTML === 'function' && lines.length) { view.pasteHTML(lines.map(l => '<p>' + esc(l) + '</p>').join('')); return true; }
      } catch (_) {}
      // 3) last resort: pasteText / insertText (single block — may fail a paragraph requirement)
      if (typeof view.pasteText === 'function') { view.pasteText(String(text)); return true; }
      view.dispatch(view.state.tr.insertText(String(text)));
      return true;
    } catch (_) { return false; }
  }

  // Grab the MathQuill field instance for an element, across API versions (0.10 has
  // getInterface(2); 0.9 — EP's build — is callable directly: MathQuill(el)).
  function _mqField(el) {
    try {
      const M = window.MathQuill;
      if (!M || !el) return null;
      const f = (typeof M.getInterface === 'function') ? M.getInterface(2)(el) : M(el);
      return (f && (typeof f.write === 'function' || typeof f.latex === 'function')) ? f : null;
    } catch (_) { return null; }
  }

  // Write LaTeX into one MathQuill field via its own API (fires EP's edit handler). Returns ok.
  function _mqWrite(box, latex) {
    const f = _mqField(box); if (!f) return false;
    try { f.focus(); } catch (_) {}
    try { f.latex(''); } catch (_) {}
    try { f.write(latex); } catch (_) { try { f.typedText(latex); } catch (_) { return false; } }
    return true;
  }

  // AUTO-COMPLETE: click the correct MCQ option once per question, after a randomized
  // human-like delay (so it isn't an instant, obviously-bot answer). Guards: only the
  // safe targets the highlighters recorded (MCQ / option-card — never typed/math/drag),
  // once per qid, re-checks the qid after the delay (a swap can't fill the wrong one), and
  // de-dupes to the OUTERMOST element (clicking a nested child too would double-fire →
  // deselect). Then clicks EP's Submit button ("Enter") after a short extra pause.
  function _maybeAutoFill(qid) {
    if (!autoCompleteActive || _autoFillPending || !_fillTargets.length) return;
    if (!qid) { try { qid = _qid(getQuestion()); } catch (_) {} }
    if (!qid || qid === _autoFillQid) return;
    let els = [...new Set(_fillTargets.map(t => t && t.el).filter(Boolean))];
    els = els.filter(e => !els.some(o => o !== e && o.contains && o.contains(e)));  // outermost only
    if (!els.length) return;
    _autoFillPending = true;
    const delay = 150 + Math.random() * 150;   // 0.15–0.3s
    setTimeout(async () => {
      try {
        let cur; try { cur = _qid(getQuestion()); } catch (_) {}
        if (cur && qid && cur !== qid) { _autoFillPending = false; return; }   // moved on — abort
        let n = 0;
        for (const e of els) {
          try { if (document.contains(e) && _isOnScreen(e)) { await _simClick(e); n++; } } catch (_) {}
        }
        _autoFillQid = qid;
        _flashAutoMsg(n);
        // "Enter": after selecting, click EP's Submit button — after a short extra human-like
        // pause, and only if we're still on the same question (never submit a swapped one).
        if (n) setTimeout(async () => {
          try {
            let c; try { c = _qid(getQuestion()); } catch (_) {}
            if ((!c || c === qid) && await _clickEpSubmit()) { try { console.log('[VR-EP] auto-complete: submitted'); } catch (_) {} }
          } catch (_) {}
        }, 10);
      } catch (_) {}
      _autoFillPending = false;
    }, delay);
  }

  // AUTO-COMPLETE for TYPED math questions: write the scraped answer into EP's MathQuill field
  // via its own API (MathQuill(el).write — fires EP's edit handler, no keystrokes/permission),
  // then submit. Once per qid, human-like delay, re-checks the qid, and NEVER overwrites text
  // you've already typed. Only fires for clean single-value answers (else stays reveal-only).
  function _maybeAutoType(qid, data) {
    if (!autoCompleteActive || _autoTypePending || !data) return;
    if (!qid) { try { qid = _qid(getQuestion()); } catch (_) {} }
    // Prefer a pre-built LaTeX (equation answers carry the raw MathQuill LaTeX); else convert the value.
    const latex = (data.type === 'standard' || data.type === 'maths')
      ? (data.latex ? String(data.latex).trim() : _answerToLatex(data.answer))
      : null;
    // Once per question: console diag + a VISIBLE info toast if the answer ISN'T typeable, so a
    // "nothing happened" is explained on-screen (no console needed). Also resets the retry counter.
    if (qid && qid !== _autoTypeDiagQid) {
      _autoTypeDiagQid = qid; _autoTypeTries = 0;
      const elD = [...document.querySelectorAll('.mq-editable-field')].find(e => _isOnScreen(e));
      try { console.log('[VR-EP] auto-type diag: type=' + data.type + ' answer=' + JSON.stringify(data.answer) + ' latex=' + JSON.stringify(latex) + ' visMqBox=' + !!elD); } catch (_) {}
      if (data.type !== 'standard' && data.type !== 'maths') _flashAuto('ℹ️ Auto: answer not a typed value (' + data.type + ')');
      else if (!latex) { if (!_findTextBoxInput()) _flashAuto('ℹ️ Auto: can’t convert "' + String(data.answer).slice(0, 18) + '"'); }
      else if (!elD) { if (!_findTextBoxInput()) _flashAuto('ℹ️ Auto: math box not on screen yet'); }
    }
    if (!latex) return;                          // not a clean typeable value
    if (!qid || qid === _autoTypeQid) return;    // already typed for this question
    if (_autoTypeTries >= 8) return;             // give up after 8 attempts (avoid infinite retry)
    const el = [...document.querySelectorAll('.mq-editable-field')].find(e => _isRendered(e));
    if (!el) {
      // No MathQuill box visible — multi-line freeform starts with none. Click the
      // "Add a line of working" button ONCE per question to spawn a box, then type next tick.
      if (qid && qid !== _autoAddLineQid) {
        _autoAddLineQid = qid;
        const addBtn = [...document.querySelectorAll('button,a')].find(b => _isRendered(b) && /add a line/i.test(b.innerText || ''));
        if (addBtn) {
          (async () => {
            await _simClick(addBtn);
            _flashAuto('⚡ Auto: opening a working line…');
          })();
        }
      }
      return;
    }
    _autoTypePending = true; _autoTypeTries++;
    const delay = 150 + Math.random() * 150;
    setTimeout(async () => {
      try {
        let cur; try { cur = _qid(getQuestion()); } catch (_) {}
        if (cur && qid && cur !== qid) { _autoTypePending = false; return; }   // moved on
        // RE-FIND the box now (the captured one can go stale across an Angular/Vue re-render).
        const box = [...document.querySelectorAll('.mq-editable-field')].find(e => _isRendered(e)) || el;
        try { if (!_isOnScreen(box)) box.scrollIntoView({ block: 'center' }); } catch (_) {}
        const f = _mqField(box);
        if (!f) { _flashAuto('⚠️ Auto type: MathQuill not reachable (retrying)'); _autoTypePending = false; return; }   // retry — don't mark done
        let existing = ''; try { existing = (f.latex() || '').trim(); } catch (_) {}
        if (existing) { _autoTypeQid = qid; _autoTypePending = false; return; }   // already has text → leave it, stop
        try { f.focus(); } catch (_) {}
        try { f.latex(''); } catch (_) {}
        try { f.write(latex); } catch (_) { try { f.typedText(latex); } catch (_) {} }
        let after = ''; try { after = (f.latex() || '').trim(); } catch (_) {}
        try { console.log('[VR-EP] auto-complete: typed "' + latex + '" -> box now "' + after + '"'); } catch (_) {}
        if (after) {
          _flashAuto('⚡ Auto-Complete: typed ' + after);
          _autoTypeQid = qid;   // SUCCESS — stop retrying
          setTimeout(async () => { 
            try { 
              let c2; try { c2 = _qid(getQuestion()); } catch (_) {} 
              if (!c2 || c2 === qid) {
                const ok = await _clickEpSubmit();
                if (!ok) {
                  const mqTextarea = box.querySelector('textarea');
                  _pressEnter(mqTextarea || box);
                }
              } 
            } catch (_) {} 
            _autoTypePending = false;
          }, 10);
          return;
        } else {
          _flashAuto('⚠️ Auto type: write did not take (retrying)');   // retry — don't mark done
        }
      } catch (e) { try { _flashAuto('⚠️ Auto type error: ' + ((e && e.message) || '?')); } catch (_) {} }
      _autoTypePending = false;
    }, delay);
  }

  // MULTI-PART typed auto-fill (BETA): fills EVERY working box, clicking "Add a line of working"
  // for components that need >1 value, then clicks Submit — but ONLY once every expected line is
  // filled (never submits a partial). Once per qid, human delays. ⚠️ value format follows
  // _answerToLatex (angles → "75.39°", lengths → bare "6.94"); if a type marks wrong, that's the lever.
  function _maybeAutoTypeMulti(qid, data) {
    if (!autoCompleteActive || _autoTypePending) return;
    if (data && data.type !== 'standard' && data.type !== 'maths') return;
    if (!qid) { try { qid = _qid(getQuestion()); } catch (_) {} }
    if (!qid || qid === _autoTypeQid) return;
    const boxes0 = [...document.querySelectorAll('.mq-editable-field')].filter(_isRendered);   // include below-the-fold parts
    if (boxes0.length < 2) return;   // single box → handled by _maybeAutoType
    const groups = (_freeformByComponent(getQuestion()) || []).filter(g => g.length);
    if (groups.length < 1 || groups.reduce((n, g) => n + g.length, 0) < 2) return;   // not really multi-value
    const addBtns = [...document.querySelectorAll('button,a')].filter(b => _isOnScreen(b) && /add a line/i.test(b.innerText || ''));
    _autoTypePending = true;
    setTimeout(async () => {
      try {
        let cur; try { cur = _qid(getQuestion()); } catch (_) {}
        if (cur && qid && cur !== qid) { _autoTypePending = false; return; }
        _autoTypeQid = qid;   // attempted (don't loop)
        let filled = 0;
        for (let i = 0; i < groups.length && i < boxes0.length; i++) {
          const vals = groups[i];
          if (_mqWrite(boxes0[i], vals[0])) filled++;
          await _sleep(320);
          for (let j = 1; j < vals.length; j++) {
            if (!addBtns[i]) break;
            const before = new Set(document.querySelectorAll('.mq-editable-field'));
            _simClick(addBtns[i]);
            await _sleep(480);
            const neu = [...document.querySelectorAll('.mq-editable-field')].filter(_isRendered).find(b => !before.has(b));
            if (neu && _mqWrite(neu, vals[j])) { filled++; await _sleep(320); } else break;
          }
        }
        const expected = groups.reduce((n, g) => n + g.length, 0);
        try { console.log('[VR-EP] auto-complete: multi-part filled ' + filled + '/' + expected + ' line(s), ' + groups.length + '/' + boxes0.length + ' parts'); } catch (_) {}
        // Submit only if EVERY value was written AND every box had a value-group (no part left blank).
        if (expected > 0 && filled >= expected && groups.length >= boxes0.length) {
          _flashAuto('⚡ Auto-Complete: filled ' + filled + ' line(s)');
          setTimeout(() => { 
            try { let c2; try { c2 = _qid(getQuestion()); } catch (_) {} if (!c2 || c2 === qid) _clickEpSubmit(); } catch (_) {} 
            _autoTypePending = false;
          }, 150 + Math.random() * 150);
          return;
        } else {
          _flashAuto('⚠️ Auto-Complete: only ' + filled + '/' + expected + ' filled — check before Submit');
        }
      } catch (_) {}
      _autoTypePending = false;
    }, 150 + Math.random() * 150);
  }

  // AUTO-COMPLETE for TEXT_BOX questions: type the short answer into the plain input + submit
  // (a one-word answer like "umbra" — auto-submit is fine, unlike the long-answer model essay).
  function _maybeAutoTextBox(qid, data) {
    if (!autoCompleteActive || _autoTypePending || !data || (data.type !== 'textbox' && data.type !== 'standard')) return;
    if (!qid) { try { qid = _qid(getQuestion()); } catch (_) {} }
    if (!qid || qid === _autoTypeQid) return;
    const text = String(data.answer || '').trim();
    if (!text) return;
    const el = _findTextBoxInput();
    if (!el) return;
    _autoTypePending = true;
    setTimeout(async () => {
      try {
        let cur; try { cur = _qid(getQuestion()); } catch (_) {}
        if (cur && qid && cur !== qid) { _autoTypePending = false; return; }
        _autoTypeQid = qid;
        if (_readLongInput(el)) { _autoTypePending = false; return; }   // don't clobber your own typing
        await _writeLongInput(el, text);
        if (_readLongInput(el)) {
          _flashAuto('⚡ Auto-Complete: typed "' + text.slice(0, 24) + '"');
          // Wait a natural human pause (1-2 seconds) after typing before submit
          setTimeout(async () => { 
            try { 
              let c2; try { c2 = _qid(getQuestion()); } catch (_) {} 
              if (!c2 || c2 === qid) {
                const ok = await _clickEpSubmit();
                if (!ok) {
                  _pressEnter(el);
                }
              } 
            } catch (_) {} 
            _autoTypePending = false;
          }, 10);
          return;
        } else {
          _flashAuto('⚠️ Auto-Complete: couldn’t fill the box — type it from the panel');
        }
      } catch (_) {}
      _autoTypePending = false;
    }, 150 + Math.random() * 150);
  }

  // AUTO-COMPLETE for fill-in-the-gaps / drag-the-words (EP "fitg"): EP drops a tile into the
  // next free blank (reading order) when you CLICK it — so we click the answer tiles in gap
  // order using the REAL mouse gesture (a bare .click() didn't register — EP places on the
  // mousedown→mouseup tap). Then we VERIFY the blanks actually filled before submitting.
  function _maybeAutoGaps(qid, data) {
    if (!autoCompleteActive || _autoGapsPending || !data || data.type !== 'gaps') return;
    if (!document.querySelector('.fitg-component, .fitg-inline-dropzone, .drag-label')) return;
    if (!qid) { try { qid = _qid(getQuestion()); } catch (_) {} }
    if (!qid || qid === _autoGapsQid) return;
    const answers = String(data.answer || '').split('\n').map(s => s.replace(/^\s*\d+\.\s*/, '').trim()).filter(Boolean);
    if (!answers.length || answers.some(a => a === '?' || /image option/i.test(a))) return;   // unknown / image → skip
    _autoGapsPending = true;
    setTimeout(async () => {
      try {
        let cur; try { cur = _qid(getQuestion()); } catch (_) {}
        if (cur && qid && cur !== qid) { _autoGapsPending = false; return; }   // moved on — abort
        _autoGapsQid = qid;   // mark attempted (don't loop) — but only SUBMIT if it really filled
        let placed = 0;
        for (const ans of answers) {
          const tile = _findGapTile(ans);
          if (tile) { await _simClick(tile); placed++; await _sleep(250 + Math.random() * 100); }
          else await _sleep(40);
        }
        await _sleep(100);   // let the DOM settle
        // Filled if EP's known dropzones are all non-empty, OR we placed a tile for EVERY answer and
        // no recognizable empty gap remains (covers drag-the-words variants without .fitg-inline-dropzone).
        const filled = _gapsAllFilled() || (placed > 0 && placed === answers.length && !_gapsHasEmpty());
        try { console.log('[VR-EP] auto-complete: gaps placed', placed + '/' + answers.length, 'filled =', filled); } catch (_) {}
        _flashAuto(filled ? '⚡ Auto-Complete: filled the gaps' : '⚠️ Auto-Complete: gaps didn’t register — place them manually');
        // ONLY submit when EP actually accepted the words (never submit empty/half-done blanks).
        if (filled) {
          setTimeout(async () => { 
            try { let c2; try { c2 = _qid(getQuestion()); } catch (_) {} if (!c2 || c2 === qid) await _clickEpSubmit(); } catch (_) {} 
            _autoGapsPending = false;
          }, 10);
          return;
        }
      } catch (_) {}
      _autoGapsPending = false;
    }, 150 + Math.random() * 150);
  }

  function _maybeAutoDropdown(qid, data) {
    if (!autoCompleteActive || _autoDropdownPending || !data || data.type !== 'dropdown') return;
    if (!qid) { try { qid = _qid(getQuestion()); } catch (_) {} }
    if (!qid || qid === _autoDropdownQid) return;
    // Only the NUMBERED lines are dropdown answers — ignore any appended model-answer text.
    // Helper's getAnswer joins dropdowns as "Dropdown N: value" with "  |  "; VR used
    // newline-separated "N: value". Accept both: split on newlines OR the "  |  " separator,
    // and tolerate an optional "Dropdown " prefix before the number.
    const answers = String(data.answer || '').split(/\n|\s\s\|\s\s/)
      .map(s => { const m = s.match(/^\s*(?:Dropdown\s*)?\d+\s*[:.]\s*(.+)$/i); return m ? m[1].trim() : null; })
      .filter(Boolean);
    if (!answers.length || answers.some(a => a === '?')) return;
    const selects = [...document.querySelectorAll('select')].filter(s => _isRendered(s) && !s.closest('#vr-ep-wrap'));
    if (!selects.length) return;
    _autoDropdownPending = true;
    setTimeout(() => {
      try {
        let cur; try { cur = _qid(getQuestion()); } catch (_) {}
        if (cur && qid && cur !== qid) { _autoDropdownPending = false; return; }   // moved on — abort
        _autoDropdownQid = qid;
        // Two passes: assign EXACT option matches first (so "No" can't grab "No precipitate"), then a
        // substring fallback for any answer still unplaced. Each pass prefers the i-th select (reading
        // order) but falls back to whichever unused select holds the option — handles column-major
        // component order (all "Precipitate?" then all "Name") vs row-major table DOM order.
        let set = 0; const used = new Set(); const done = new Array(answers.length).fill(false);
        const assign = (loose) => {
          for (let i = 0; i < answers.length; i++) {
            if (done[i]) continue;
            let target = (selects[i] && !used.has(selects[i]) && _findSelOption(selects[i], answers[i], loose)) ? selects[i] : null;
            if (!target) target = selects.find(s => !used.has(s) && _findSelOption(s, answers[i], loose));
            const opt = target ? _findSelOption(target, answers[i], loose) : null;
            if (target && opt && _applySelect(target, opt)) { used.add(target); done[i] = true; set++; }
          }
        };
        assign(false); assign(true);
        // Submit when every VISIBLE <select> is filled — EP's data can list MORE dropdown answers than
        // this view renders (e.g. 10 components but only 4 selects shown), so don't gate on answers.length.
        const ok = set > 0 && set === selects.length;
        const hasLong = !!_findLongInput();   // multi-part with a written response → don't auto-submit
        try { console.log('[VR-EP] auto-complete: dropdowns set', set + '/' + selects.length, '(answers=' + answers.length + ') hasLong=' + hasLong); } catch (_) {}
        if (!ok) _flashAuto('⚠️ Auto-Complete: dropdown ' + set + '/' + selects.length + ' — pick the rest manually');
        else if (hasLong) _flashAuto('⚡ Dropdowns set — write the long answer, then submit yourself');
        else {
          _flashAuto('⚡ Auto-Complete: dropdowns set'); 
          setTimeout(async () => { 
            try { let c2; try { c2 = _qid(getQuestion()); } catch (_) {} if (!c2 || c2 === qid) await _clickEpSubmit(); } catch (_) {} 
            _autoDropdownPending = false;
          }, 10); 
          return;
        }
      } catch (_) {}
      _autoDropdownPending = false;
    }, 150 + Math.random() * 150);
  }

  // AUTO-COMPLETE for LONG-ANSWER "discuss / explain" questions: type EP's model answer into the
  // rich-text box, then Submit so the self-mark → ★ → Got it → Next flow can run. The Submit is
  // GATED on a read-back confirming the text actually landed, so it can never submit an empty box.
  // ⚠️ a verbatim model answer is the most detectable thing possible (and teacher-marked essays are
  // best reworded) — but these EP "AI feedback / self-mark" prompts are self-assessed, so we finish them.
  async function _maybeAutoLong(qid, data) {
    if (!autoCompleteActive || _autoLongPending) return;
    if (!qid) { try { qid = _qid(getQuestion()); } catch (_) {} }
    if (!qid || qid === _autoLongQid) return;
    const el = _findLongInput();
    if (!el) return;                              // no long-answer box on this question → nothing to do
    // Model text: from a model-type answer, ELSE probe getLongAnswerModel() directly — so we ALSO fill
    // the long-answer on MULTI-PART questions (dropdowns + written response) where getAnswer returned
    // the dropdown answer. EP ships the model in the data even when the UI only reveals it post-submit.
    let raw = (data && data.type === 'model') ? String(data.answer || '') : '';
    if (!raw) { try { raw = getLongAnswerModel() || ''; } catch (_) {} }
    if (!raw) return;
    // Strip EP's teacher-note lines ("Note: Check with your teacher…") — never part of the answer.
    const text = raw.trim()
      .split('\n')
      .filter(l => !/^\s*note\s*:/i.test(l) && !/check with your teacher/i.test(l))
      .join('\n').trim();
    if (text.length < 3) return;
    _autoLongPending = true;
    setTimeout(async () => {
      try {
        let cur; try { cur = _qid(getQuestion()); } catch (_) {}
        if (cur && qid && cur !== qid) { _autoLongPending = false; return; }   // moved on — abort
        _autoLongQid = qid;
        // Always paste the model answer OVER whatever's in the box — EP pre-fills these with sentence
        // starters / "1.2.3." scaffolds, never real user work, and _writeLongInput select-all-replaces.
        await _writeLongInput(el, text);
        const ok = !!_readLongInput(el);
        if (ok) {
          _flashAuto('⚡ Auto-Complete: model answer filled');
          // Submit only once any dropdowns are also done (don't submit a half-finished table).
          setTimeout(async () => { try {
            let c2; try { c2 = _qid(getQuestion()); } catch (_) {}
            const selEmpty = [...document.querySelectorAll('select')].some(s =>
              _isOnScreen(s) && !s.closest('#vr-ep-wrap') && (s.selectedIndex <= 0 || !(s.value || '').trim()));
            if ((!c2 || c2 === qid) && !selEmpty) await _clickEpSubmit();
          } catch (_) {} 
            _autoLongPending = false;
          }, 10);
        } else {
          _flashAuto('⚠️ Auto-Complete: couldn’t fill — copy it from the panel');
        }
      } catch (_) {}
      _autoLongPending = false;
    }, 150 + Math.random() * 150);
  }

  // Self-mark flow (long-answer / "discuss" questions EP can't auto-grade): after Submit it shows a
  // "Self-mark answer" button → a 1-5 star confidence rating → a "Got it" button. This clicks through
  // it in sequence (one action per call, throttled): Self-mark → 5th (highest) star. "Got it" is
  // handled by _maybeAutoNext (it matches /got it/), so once the star is set the flow auto-advances.
  async function _maybeAutoSelfMark() {
    if (!autoCompleteActive || _nagOpen()) return;     // pause while the "best answer?" nag modal is up
    if (Date.now() - _lastSelfMarkAt < 3500 + Math.random() * 1000) return;   // throttled so it can't spam
    const vis = b => b && !b.disabled && _isOnScreen(b) && !b.closest('#vr-ep-wrap') && b.id !== 'vr-ep-min';
    // On these questions the PRIMARY submit IS "Self-Mark Answer" — so don't click it while a math
    // working box is still EMPTY (we'd skip an unanswered question). Let _maybeAutoType fill it first;
    // once it has content (or there's no math box, i.e. the post-submit star step) we proceed.
    const mathEmpty = [...document.querySelectorAll('.mq-editable-field')].some(el => {
      if (!_isOnScreen(el)) return false;
      let tex = ''; try { const f = _mqField(el); tex = ((f && f.latex()) || '').trim(); } catch (_) {}
      return !tex;
    });
    // Also don't submit while a <select> dropdown is still on its blank/placeholder option, or while a
    // REQUIRED long-answer ("write at least N paragraphs" / a "0/N" counter) is empty — submitting then
    // gets EP's "Have a go!" incomplete nudge. (An OPTIONAL empty long-answer doesn't block — that's
    // the orange "type 3" case, which has no paragraph requirement.)
    const selEmpty = [...document.querySelectorAll('select')].some(s =>
      _isOnScreen(s) && !s.closest('#vr-ep-wrap') && (s.selectedIndex <= 0 || !(s.value || '').trim()));
    let longReqEmpty = false;
    try {
      const li = _findLongInput();
      longReqEmpty = !!li && !_readLongInput(li) && /at least\s+\d+\s+paragraph|\b0\s*\/\s*\d+\b/i.test(document.body.innerText || '');
    } catch (_) {}
    const incomplete = mathEmpty || selEmpty || longReqEmpty;
    // 1) "Self-mark answer" button (gated: only once the answer area isn't incomplete)
    if (!incomplete) for (const b of document.querySelectorAll('button, a, [role="button"], [ng-click], .nice-button')) {
      if (!vis(b)) continue;
      const t = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
      if (/^self[\s-]?mark( answer| my answer)?$/i.test(t) || (/self[\s-]?mark/i.test(t) && t.length <= 24)) {
        await _simClick(b); _lastSelfMarkAt = Date.now();
        try { console.log('[VR-EP] auto-complete: self-mark'); } catch (_) {}
        _flashAuto('⚡ Auto-Complete: self-mark');
        return;
      }
    }
    // 2) the fifth (highest) star of the rating widget
    const star = _findFifthStar();
    if (star) {
      await _simClick(star); _lastSelfMarkAt = Date.now();
      try { console.log('[VR-EP] auto-complete: rated 5 stars'); } catch (_) {}
      _flashAuto('⚡ Auto-Complete: rated 5★');
    }
  }

  // AUTO-REDO: when auto-complete keeps cycling back to the same wrong question, click its
  // "Redo Question" → "Start Again" so the fresh blank gets re-answered + self-marked.
  // HARD-guarded to ONCE per qid (_redoneQids) so a redo that doesn't fix the question can NEVER
  // loop. Text match is icon-tolerant (clean() strips glyphs like ↻/⟳ on "↻ Redo Question").
  async function _maybeAutoRedo(qid) {
    if (!autoCompleteActive || _nagOpen() || _redoPending || !qid) return;
    if (_redoneQids[qid]) return;                                   // already redone once — never again
    if (_advQidLog.filter(x => x === qid).length < 2) return;       // only after we've cycled back to it
    const txt = b => (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
    const clean = b => txt(b).toLowerCase().replace(/[^a-z]+/g, ' ').trim();
    const redoBtn = [...document.querySelectorAll('button, a, [role="button"], [ng-click], .nice-button')]
      .find(b => _isOnScreen(b) && !b.disabled && !b.closest('#vr-ep-wrap') && /^redo( question)?$/.test(clean(b)));
    if (!redoBtn) return;
    _redoneQids[qid] = 1; _redoPending = true;
    try { console.log('[VR-EP] auto-complete: redo — clicking Redo Question for', qid); } catch (_) {}
    _flashAuto('⚡ Redoing a question that needs fixing…');
    await _simClick(redoBtn);
    setTimeout(async () => {
      try {
        const sa = [...document.querySelectorAll('button, a, [role="button"], [role="menuitem"], li, div, span')]
          .find(b => _isOnScreen(b) && !b.closest('#vr-ep-wrap') && /^start again$/.test(clean(b)));
        if (sa) {
          await _simClick(sa);
          _autoTypeQid = _autoLongQid = _autoFillQid = _autoAddLineQid = _autoTypeDiagQid = _autoDropdownQid = _autoGapsQid = null;
          _autoTypeTries = 0;
          try { console.log('[VR-EP] auto-complete: redo — clicked Start Again; re-answering'); } catch (_) {}
          _flashAuto('⚡ Restarted — re-answering…');
          setTimeout(() => { _redoPending = false; }, 1800);
          return;
        }
        try {
          const items = [...document.querySelectorAll('[role="menuitem"], .menu-item, li, button, a')]
            .filter(_isOnScreen).map(txt).filter(t => t && t.length < 26).slice(0, 14);
          console.log('[VR-EP] auto-complete: redo — "Start Again" NOT found; visible items:', items);
        } catch (_) {}
        _flashAuto('ℹ️ Redo: couldn’t find "Start Again" (see console)');
        _redoPending = false;
      } catch (_) { _redoPending = false; }
    }, 550);
  }

  // AUTO-ADVANCE: after a question is graded / a section completes, EP shows a "Next" / "Continue"
  // / "Next Section" button — click it to flow on. Throttled + a pending guard so it never double-
  // clicks. EXACT text match only (won't hit "Save & Exit" etc.).
  function _maybeAutoNext() {
    if (!autoCompleteActive || _autoNextPending || _nagOpen() || _redoPending) return;
    if (Date.now() - _lastAutoNextAt < 600) return;   // throttle so it can't rapid-spam
    const re = /^(next section|next question|next|continue|got it|got it,? thanks)[\s!.]*$/i;
    let btn = null, btnT = '';
    for (const b of document.querySelectorAll('button, a, [role="button"], [ng-click], .nice-button')) {
      if (!b || b.disabled || !_isOnScreen(b) || b.closest('#vr-ep-wrap') || b.id === 'vr-ep-min') continue;
      const t = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
      if (re.test(t) || (/\bgot it\b/i.test(t) && t.length <= 16)) { btn = b; btnT = t; break; }
    }
    if (!btn) return;
    // ANTI-LOOP: if only "Next Question" is available and we've cycled back to an already-redone
    // question (redo didn't fix it — genuinely stuck), stop advancing so we don't loop the section.
    if (/^next question$/i.test(btnT)) {
      let qn = null; try { qn = _qid(getQuestion()); } catch (_) {}
      if (qn && _redoneQids[qn] && _advQidLog.filter(x => x === qn).length >= 3) {
        if (!_loopStopped) { _loopStopped = true; try { console.log('[VR-EP] auto-complete: stopped — looping on an unfixable question'); } catch (_) {} _flashAuto('⚠️ Some questions still need fixing — finish them by hand.'); }
        return;
      }
    } else { _loopStopped = false; }   // real forward button → clear the stop flag
    _autoNextPending = true;
    setTimeout(async () => {
      try {
        if (_isOnScreen(btn) && !btn.disabled) {
          await _simClick(btn);
          _lastAutoNextAt = Date.now();
          if (/^next section$/i.test(btnT)) { _advQidLog = []; _redoneQids = {}; _loopStopped = false; }   // new section → fresh tracking
          try { console.log('[VR-EP] auto-complete: advanced (next/continue)'); } catch (_) {}
          _flashAuto('⚡ Auto-Complete: advancing…');
        }
      } catch (_) {}
      _autoNextPending = false;
    }, 400 + Math.random() * 200);
  }

  // ── AUTO-SKIP ─────────────────────────────────────────────────────────────
  setInterval(() => {
    if (!autoSkipActive) return;
    try {
      if (!document.querySelector('.h-group.v-align-center.expanded-content.information.selected')) return;
      document.querySelectorAll('.continue.arrow.action-bar-button.v-group.ng-isolate-scope button')
              .forEach(b => b.click());
    } catch (_) {}
  }, 100);

  // ── SKIP BUTTONS ──────────────────────────────────────────────────────────
  if (cfg.skipBtns) {
    const style = document.createElement('style');
    style.textContent = `.vr-skip{background:#22c55e;color:#fff;border:none;padding:5px 16px;border-radius:20px;cursor:pointer;font-size:12px;font-weight:700;margin-left:8px;box-shadow:0 2px 8px rgba(34,197,94,.35);transition:background .15s,transform .15s,box-shadow .15s;display:inline-flex;align-items:center;gap:5px}.vr-skip:hover{background:#16a34a;transform:translateY(-1px);box-shadow:0 4px 12px rgba(34,197,94,.45)}.vr-skip:active{transform:translateY(0)}`;
    document.head.appendChild(style);
    // An EP "information" slide (text/content the Skip buttons can actually advance through)
    // is on screen exactly when this element is present. Everything else is a real question.
    const SKIP_INFO_SEL = '.h-group.v-align-center.expanded-content.information.selected';
    function doSkip() {
      if (!document.querySelector(SKIP_INFO_SEL)) return;
      document.querySelectorAll('.continue.arrow.action-bar-button.v-group.ng-isolate-scope button').forEach(b => b.click());
    }
    setInterval(() => {
      const onInfo   = !!document.querySelector(SKIP_INFO_SEL);
      const skip     = document.getElementById('vr-skip');
      const skipSec  = document.getElementById('vr-skip-sec');
      // Non-information task (a real question): the Skip buttons do nothing here, so remove
      // them if they're showing and don't add them.
      if (!onInfo) { if (skip) skip.remove(); if (skipSec) skipSec.remove(); return; }
      if (skip) return;  // already injected for this information slide
      const nav = document.querySelector('.sa-navigation-controls-content.h-group.v-align-center.h-align-space-between.align-right');
      if (!nav) return;
      nav.insertAdjacentHTML('beforeend',
        `<button id="vr-skip" class="vr-skip"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>Skip</button>` +
        `<button id="vr-skip-sec" class="vr-skip"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>Skip Section</button>`
      );
      document.getElementById('vr-skip').onclick = doSkip;
      document.getElementById('vr-skip-sec').onclick = async () => {
        while (document.querySelector(SKIP_INFO_SEL)) {
          doSkip(); await new Promise(r => setTimeout(r, 120));
        }
      };
    }, 500);
  }

  // ── ANSWER PANEL ──────────────────────────────────────────────────────────
  // Auto-Complete can run WITHOUT the answer panel. If the panel is OFF but
  // auto-complete is ON, run a minimal scrape+act loop (no panel UI) in every
  // frame, then stop.
  if (!cfg.answers) {
    if (autoCompleteActive) {
      setInterval(() => { try { _tickQ = undefined; const d = getAnswer(); let _q = null; try { _q = _qid(getQuestion()); } catch (_) {} if (_q) { _advQidLog.push(_q); if (_advQidLog.length > 40) _advQidLog.shift(); } _maybeAutoFill(); _maybeAutoType(undefined, d); _maybeAutoTypeMulti(undefined, d); _maybeAutoTextBox(undefined, d); _maybeAutoGaps(undefined, d); _maybeAutoDropdown(undefined, d); _maybeAutoLong(undefined, d); _maybeAutoSelfMark(); _maybeAutoRedo(_q); _maybeAutoNext(); } catch (_) {} }, 400);
    }
    return;
  }

  const _isTop = (window === window.top);

  // Some EP question types (Skills Practice, etc.) render inside an iframe. ep.js runs
  // in every frame; a child frame has no panel — it finds + highlights its answer locally
  // and relays the text up to the top frame's panel.
  if (!_isTop) {
    setInterval(() => {
      try {
        _tickQ = undefined;
        const data = getAnswer();   // also highlights MCQ buttons within this frame
        try { if (_collectEnabled()) _collectQ(getQuestion()); } catch (_) {}
        if (autoCompleteActive) { _maybeAutoFill(); _maybeAutoType(undefined, data); _maybeAutoTypeMulti(undefined, data); _maybeAutoTextBox(undefined, data); _maybeAutoGaps(undefined, data); _maybeAutoDropdown(undefined, data); _maybeAutoLong(undefined, data); }   // auto-act within this iframe too
        if (data) {
          // Relay any result (answer or diagnostic) up to the top frame's panel.
          try { window.top.postMessage({ type: 'VR_EP_CHILD_ANSWER', data, t: Date.now() }, '*'); } catch (_) {}
        } else {
          // Heartbeat so the top frame's diagnostic can show this child is alive + status.
          try { window.top.postMessage({ type: 'VR_EP_CHILD_HB', net: _netQuestions.length, ng: !!window.angular, t: Date.now() }, '*'); } catch (_) {}
        }
      } catch (_) {}
    }, 500);
    return;
  }

  // Top frame: collect answers + heartbeats relayed from child iframes.
  let _childAnswer = null;
  let _childHB = {};   // keyed by source frame, for the diagnostic
  let _childSeq = 0;
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d) return;
    if (d.type === 'VR_EP_CHILD_ANSWER' && d.data) {
      _childAnswer = { data: d.data, t: d.t || Date.now() };
    } else if (d.type === 'VR_EP_CHILD_HB') {
      _childHB[d.__k || (d.__k = ++_childSeq)] = { net: d.net, ng: d.ng, t: d.t || Date.now() };
    }
  });
  // Summarise live child frames (heartbeats in the last 3s) for the no-scope diagnostic.
  function _childSummary() {
    const now = Date.now();
    const live = Object.values(_childHB).filter(h => now - h.t < 3000);
    if (!live.length) return 'children=0';
    return `children=${live.length} net=[${live.map(h => h.net).join(',')}] ng=[${live.map(h => h.ng ? 1 : 0).join(',')}]`;
  }

  const panelCSS = document.createElement('style');
  panelCSS.id = 'vr-ep-css';
  panelCSS.textContent = `
    #vr-ep-wrap *{box-sizing:border-box;font-family:'Outfit',system-ui,sans-serif;}
    #vr-ep-wrap{position:fixed;top:80px;right:20px;left:auto;z-index:2147483647;width:340px;
      display:flex;flex-direction:column;min-width:260px;min-height:96px;max-width:92vw;max-height:calc(100vh - 120px);
      background:rgba(13,14,18,0.92);border:1px solid rgba(139,92,246,0.25);border-radius:16px;
      box-shadow:0 8px 32px rgba(139,92,246,0.18);
      backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);
      overflow:hidden;user-select:none;color:#fff;
      transition:box-shadow .2s;}
    #vr-ep-wrap:hover{box-shadow:0 12px 48px rgba(139,92,246,0.28);}
    #vr-ep-head{display:flex;align-items:center;justify-content:space-between;flex:0 0 auto;
      padding:12px 14px 10px;border-bottom:1px solid rgba(255,255,255,.06);cursor:grab;}
    #vr-ep-head.grabbing{cursor:grabbing;}
    #vr-ep-title{font-size:14px;font-weight:700;letter-spacing:-0.01em;color:#a78bfa;
      display:flex;align-items:center;gap:6px;}
    #vr-ep-min{background:transparent;border:none;color:#9ca3af;cursor:pointer;
      font-size:15px;line-height:1;padding:2px 7px;border-radius:4px;transition:color .15s,background .15s;}
    #vr-ep-min:hover{color:#fff;background:rgba(255,255,255,.08);}
    #vr-ep-body{padding:12px 14px 12px;flex:1 1 auto;overflow-y:auto;min-height:0;display:flex;flex-direction:column;gap:6px;}
    #vr-ep-badge{display:inline-flex;align-items:center;gap:4px;font-size:11px;
      font-weight:600;color:#9ca3af;letter-spacing:.04em;text-transform:uppercase;}
    #vr-ep-answer-wrap{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.05);
      border-radius:10px;padding:10px 12px;min-height:56px;cursor:pointer;
      display:flex;align-items:center;justify-content:center;transition:background .2s,border-color .2s;}
    #vr-ep-answer-wrap:hover{background:rgba(139,92,246,.06);border-color:rgba(139,92,246,.22);}
    #vr-ep-answer{font-family:'Fira Code','Consolas',monospace;font-size:20px;font-weight:700;
      color:#a78bfa;line-height:1.3;word-break:break-word;white-space:pre-wrap;width:100%;text-align:center;}
    #vr-ep-answer.small{font-size:13px;line-height:1.5;text-align:left;}
    #vr-ep-answer.mcq{color:#60a5fa;}
    #vr-ep-prompt{font-size:10px;color:#6b7280;font-family:'Fira Code','Consolas',monospace;
      overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    #vr-ep-copy{display:none;}
    #vr-ep-copy-btn{width:100%;padding:6px 0;border-radius:8px;border:none;cursor:pointer;
      background:rgba(139,92,246,.15);color:#a78bfa;font-size:11px;font-weight:600;
      letter-spacing:.04em;transition:background .15s;font-family:'Outfit',system-ui,sans-serif;}
    #vr-ep-copy-btn:hover{background:rgba(139,92,246,.28);}
    #vr-ep-copy-btn.mcq{background:rgba(96,165,250,.12);color:#60a5fa;}
    #vr-ep-copy-btn.mcq:hover{background:rgba(96,165,250,.22);}
    #vr-ep-resize{position:absolute;right:0;bottom:0;width:18px;height:18px;cursor:nwse-resize;z-index:6;}
    #vr-ep-resize::after{content:'';position:absolute;right:3px;bottom:3px;width:7px;height:7px;
      border-right:2px solid rgba(139,92,246,.3);border-bottom:2px solid rgba(139,92,246,.3);}
    #vr-ep-resize:hover::after{border-color:rgba(139,92,246,.7);}
    #vr-ep-pill{position:fixed;top:80px;right:20px;left:auto;z-index:2147483647;
      width:40px;height:40px;border-radius:50%;
      background:rgba(13,14,18,0.92);border:1px solid rgba(139,92,246,0.3);
      display:none;align-items:center;justify-content:center;cursor:grab;
      font-size:18px;color:#a78bfa;
      box-shadow:0 4px 20px rgba(139,92,246,.22);
      backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);
      transition:transform .15s,box-shadow .15s;}
    #vr-ep-pill:hover{transform:scale(1.1);box-shadow:0 6px 24px rgba(139,92,246,.35);}
    #vr-ep-pill.grabbing{cursor:grabbing;}
  `;
  if (!document.getElementById('vr-ep-css')) document.head.appendChild(panelCSS);

  const panel = document.createElement('div');
  panel.id = 'vr-ep-wrap';
  panel.innerHTML = `
    <div id="vr-ep-head">
      <span id="vr-ep-title"><span style="font-size:16px">⚡</span> EP HUD Panel</span>
      <button id="vr-ep-min" title="Minimise">✕</button>
    </div>
    <div id="vr-ep-body">
      <div id="vr-ep-badge"></div>
      <div id="vr-ep-answer-wrap" title="Click to copy">
        <div id="vr-ep-answer">—</div>
      </div>
      <div id="vr-ep-prompt"></div>
      <div id="vr-ep-copy"><button id="vr-ep-copy-btn">Copy Answer</button></div>
    </div>
    <div id="vr-ep-resize" title="Drag to resize"></div>
  `;
  document.body.appendChild(panel);

  const pill = document.createElement('div');
  pill.id = 'vr-ep-pill';
  pill.title = 'Show EP Answers';
  pill.textContent = '⚡';
  document.body.appendChild(pill);

  // Apply any already-active Alt+H hide, and ask content.js for the current state in
  // case Alt+H was toggled before this panel finished building (e.g. page reloaded
  // while hidden) — content.js replies with VR_EP_HIDDEN.
  _applyEpHidden(_vrHidden);
  try { window.postMessage({ type: 'VR_EP_READY' }, '*'); } catch (_) {}

  const $ = id => document.getElementById(id);
  $('vr-ep-min').onclick = () => {
    // Park the pill exactly where the panel is now, so minimise -> restore round-trips.
    const r = panel.getBoundingClientRect();
    panel.style.display = 'none';
    pill.style.left = r.left + 'px'; pill.style.top = r.top + 'px'; pill.style.right = 'auto';
    pill.style.display = 'flex';
  };

  // Scale the answer text to the panel size so a resized panel stays readable:
  // big single answers grow fast, wrapped model answers grow gently. Driven by
  // panel WIDTH and clamped so it never gets silly-small or silly-big.
  function applyAdaptiveFont() {
    const el = document.getElementById('vr-ep-answer');
    if (!el) return;
    const w = panel.getBoundingClientRect().width || 230;
    const small = el.classList.contains('small');
    const fs = small ? Math.max(12, Math.min(21, w * 0.058))
                     : Math.max(18, Math.min(46, w * 0.095));
    el.style.fontSize = fs.toFixed(1) + 'px';
  }

  const head = $('vr-ep-head');
  let drag = false, ox = 0, oy = 0;
  head.addEventListener('mousedown', e => {
    if (e.target.tagName === 'BUTTON') return;
    drag = true;
    const r = panel.getBoundingClientRect();
    ox = e.clientX - r.left; oy = e.clientY - r.top;
    head.classList.add('grabbing');
  });

  // Resize from the bottom-right grip; recompute the font live as you drag.
  const grip = $('vr-ep-resize');
  let rz = false, rsx = 0, rsy = 0, rsw = 0, rsh = 0;
  grip.addEventListener('mousedown', e => {
    rz = true;
    const r = panel.getBoundingClientRect();
    rsx = e.clientX; rsy = e.clientY; rsw = r.width; rsh = r.height;
    e.preventDefault(); e.stopPropagation();
  });

  // The minimised pill is independently draggable; a real drag suppresses the
  // click-to-restore so you can park it anywhere without re-opening the panel.
  let pdrag = false, pmoved = false, psx = 0, psy = 0, pox = 0, poy = 0;
  pill.addEventListener('mousedown', e => {
    pdrag = true; pmoved = false; psx = e.clientX; psy = e.clientY;
    const r = pill.getBoundingClientRect();
    pox = e.clientX - r.left; poy = e.clientY - r.top;
    pill.classList.add('grabbing');
    e.preventDefault();
  });
  pill.onclick = () => {
    if (pmoved) { pmoved = false; return; }   // it was a drag, not a tap
    // Restore the panel WHERE THE PILL IS now — it used to teleport back to the
    // panel's old spot because dragging the pill never moved the panel. Clamp so
    // the (wider) panel still fits on screen.
    const pr = pill.getBoundingClientRect();
    panel.style.display = ''; pill.style.display = 'none';
    panel.style.left  = Math.max(0, Math.min(pr.left, innerWidth  - panel.offsetWidth))  + 'px';
    panel.style.top   = Math.max(0, Math.min(pr.top,  innerHeight - panel.offsetHeight)) + 'px';
    panel.style.right = 'auto';
  };

  document.addEventListener('mousemove', e => {
    if (drag) {
      panel.style.left  = Math.max(0, Math.min(e.clientX - ox, innerWidth  - panel.offsetWidth))  + 'px';
      panel.style.top   = Math.max(0, Math.min(e.clientY - oy, innerHeight - panel.offsetHeight)) + 'px';
      panel.style.right = 'auto';
      pill.style.left = panel.style.left;
      pill.style.top  = panel.style.top;
    } else if (rz) {
      const w = Math.max(190, Math.min(rsw + (e.clientX - rsx), innerWidth  * 0.92));
      const h = Math.max(96,  Math.min(rsh + (e.clientY - rsy), innerHeight * 0.92));
      panel.style.width  = w + 'px';
      panel.style.height = h + 'px';
      applyAdaptiveFont();
    } else if (pdrag) {
      if (!pmoved && Math.abs(e.clientX - psx) + Math.abs(e.clientY - psy) > 4) pmoved = true;
      if (!pmoved) return;
      pill.style.left  = Math.max(0, Math.min(e.clientX - pox, innerWidth  - pill.offsetWidth))  + 'px';
      pill.style.top   = Math.max(0, Math.min(e.clientY - poy, innerHeight - pill.offsetHeight)) + 'px';
      pill.style.right = 'auto';
    }
  });
  document.addEventListener('mouseup', () => {
    drag = false; rz = false; pdrag = false;
    head.classList.remove('grabbing'); pill.classList.remove('grabbing');
  });

  // ── ANSWER LOOP ───────────────────────────────────────────────────────────

  const BADGES = {
    standard: '📝 Language', maths: '🧮 Maths', mcq: '🔵 MCQ',
    gaps: '✏️ Fill Gaps', dropdown: '🔽 Dropdown', order: '🔀 Order',
    image: '🖼️ Answer image', model: '🧠 Model answer', pending: '⏳', error: '⚠️',
    ai: '🧠 AI',
  };

  const ansEl    = $('vr-ep-answer');
  const ansWrap  = $('vr-ep-answer-wrap');
  const badgeEl  = $('vr-ep-badge');
  const promptEl = $('vr-ep-prompt');
  const copyWrap = $('vr-ep-copy');
  const copyBtn  = $('vr-ep-copy-btn');
  // Clicks on the wrap box (outside the inner text) also trigger copy.
  ansWrap.addEventListener('click', (e) => { if (e.target !== ansEl && ansEl.onclick) ansEl.onclick(); });

  // Redefine _resetRendered with full implementation now that panel state exists.
  _resetRendered = () => {
    _lastRendered = { type: null, answer: null };
    document.querySelectorAll('.mcq-preview-option')
            .forEach(b => { b.style.outline = ''; b.style.borderRadius = ''; });
  };

  function renderAnswerCore(data) {
    if (!data) {
      badgeEl.textContent  = '';
      ansEl.textContent    = '—';
      ansEl.className      = '';
      promptEl.textContent = 'Waiting for question…';
      copyWrap.style.display = 'none';
      return;
    }
    badgeEl.textContent  = BADGES[data.type] || '📝';
    promptEl.textContent = data.prompt || '';

    const isErr   = data.type === 'error';
    const isMCQ   = data.type === 'mcq';
    const isMulti = !isErr && data.answer.includes('\n');

    // Diagnostic/error: show the message, no copy button.
    if (isErr) {
      ansEl.className = 'small';
      ansEl.textContent = data.answer;
      copyWrap.style.display = 'none';
      return;
    }

    // Still loading (recognised question, EP hasn't finished computing it) — calm, no copy.
    if (data.type === 'pending') {
      ansEl.className = 'small';
      ansEl.textContent = data.answer;   // "⏳ Solving…"
      ansEl.onclick = null;
      copyWrap.style.display = 'none';
      return;
    }

    // Worked-answer image (scratch-pad / drawing questions): render the picture EP shipped,
    // clickable to open full-size. This is how we "answer" image questions without AI.
    if (data.type === 'image') {
      ansEl.className = 'small';
      ansEl.innerHTML = `<img src="${String(data.answer).replace(/"/g, '&quot;')}" alt="answer"
        style="max-width:100%;border-radius:8px;display:block;margin-top:4px;background:#fff;cursor:zoom-in" />`;
      const open = () => { try { window.open(data.answer, '_blank', 'noopener'); } catch (_) {} };
      ansEl.onclick = open;
      copyWrap.style.display = '';
      copyBtn.className = 'mcq';
      copyBtn.textContent = 'Open full image ↗';
      copyBtn.onclick = open;
      return;
    }

    // Written model answer (LONG_ANSWER "discuss / explain" questions), optionally with the
    // sketch answer-image below it. Wrapped, copyable text.
    if (data.type === 'model') {
      const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      ansEl.className = 'small';
      let html = data.answer.split('\n').map(l => `<div style="margin-bottom:5px">${esc(l)}</div>`).join('');
      if (data.image) html += `<img src="${esc(data.image)}" alt="answer"
        style="max-width:100%;border-radius:8px;display:block;margin-top:6px;background:#fff;cursor:zoom-in" />`;
      ansEl.innerHTML = html;
      if (data.image) {
        const im = ansEl.querySelector('img');
        if (im) im.onclick = () => { try { window.open(data.image, '_blank', 'noopener'); } catch (_) {} };
      }
      copyWrap.style.display = '';
      copyBtn.className = '';
      copyBtn.textContent = 'Copy model answer';
      copyBtn.onclick = () => navigator.clipboard.writeText(data.answer).then(() => {
        const o = copyBtn.textContent; copyBtn.textContent = '✓ Copied!';
        setTimeout(() => copyBtn.textContent = o, 1500);
      }).catch(() => {});
      return;
    }

    ansEl.className = [isMCQ ? 'mcq' : '', isMulti ? 'small' : ''].filter(Boolean).join(' ');
    ansEl.innerHTML = isMulti
      ? data.answer.split('\n').map(l => `<div>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>`).join('')
      : '';
    if (!isMulti) ansEl.textContent = data.answer;

    copyWrap.style.display = '';
    copyBtn.className = isMCQ ? 'mcq' : '';
    // MCQ answers are highlighted on the page, so there's nothing to copy.
    copyBtn.textContent = isMCQ ? 'Answer highlighted above ↑' : 'Copy Answer';
    copyBtn.onclick = () => {
      if (isMCQ) return;
      navigator.clipboard.writeText(data.answer).then(() => {
        const orig = copyBtn.textContent;
        copyBtn.textContent = '✓ Copied!';
        setTimeout(() => copyBtn.textContent = orig, 1500);
      }).catch(() => {});
    };
    ansEl.onclick = isMCQ ? null : () => copyBtn.onclick();
  }

  // Wrap so the adaptive font is reapplied on every render (the size mode may
  // have changed between a big single answer and a small wrapped one).
  function renderAnswer(data) { renderAnswerCore(data); applyAdaptiveFont(); }

  setInterval(() => {
   try {
    // Perf: a backgrounded tab has nothing to render and nothing to read — skip the whole
    // tick to save CPU. Only when no automation is armed, so auto-complete/advance that a
    // user may be running in the background is never paused.
    if (document.hidden && !autoCompleteActive) return;

    _tickQ = undefined;
    try { disableActiveAntiCheat(); } catch (_) {}

    // Re-attach if SPA navigation removed the panel
    if (!document.getElementById('vr-ep-wrap') && document.body) {
      document.body.appendChild(panel); document.body.appendChild(pill);
      _resetRendered(); _lastQid = null;
    }

    // URL change (full navigation / task swap) — drop everything question-specific so
    // a stale captured/relayed answer from the previous task can't leak through.
    const href = location.href;
    if (href !== _lastHref) {
      _lastHref = href; _resetRendered(); _lastQid = null;
      _netQuestions.length = 0; _childAnswer = null;
      _advQidLog = []; _redoneQids = {}; _loopStopped = false;   // new task → fresh loop tracking
    }

    const q   = getQuestion();
    const qid = _qid(q) || (() => {
      // No Angular scope (drawing / free-response / Skills-Practice questions): fall back
      // to a page-text fingerprint so the panel still resets when the question changes.
      // Prefix with the (stable) title and skip the first 60 chars of body text (which
      // may hold dynamic scores/progress counts) for a stable fingerprint.
      const t = _pageText();
      if (t.length < 40) return null;
      const fp = (document.title || '').slice(0, 60) + ':' + t.slice(60, 220);
      return 'pg:' + fp;
    })();

    // New question within the same SPA view (clicked "continue", swapped task without a
    // URL change, etc.) — reset highlights + the held answer immediately so the panel
    // never shows the previous question's answer, and drop the stale child relay.
    if (qid !== _lastQid) {
      _lastQid = qid;
      _qidSeenAt = Date.now();
      _resetRendered();
      _childAnswer = null;
    }
    if (qid) { _advQidLog.push(qid); if (_advQidLog.length > 40) _advQidLog.shift(); }   // loop detection for auto-redo

    // Pure scraping: read EP's own answer data (instant, no API/quota needed).
    let data = getAnswer();
    try { if (_collectEnabled()) _collectQ(getQuestion()); } catch (_) {}
    // When the question lives in a child iframe (Skills Practice etc.), this top frame
    // has nothing — use the fresh answer/diagnostic the child relayed up.
    const child = (_childAnswer && (Date.now() - _childAnswer.t) < 3000) ? _childAnswer.data : null;
    if (!data && child) data = child;
    // Auto-Complete: enter/submit the answer (gated; the _maybeAuto* helpers are
    // type-guarded and _maybeAutoFill only acts on highlighter-recorded targets,
    // so diagnostics/errors never trigger a fill).
    if (autoCompleteActive) { try { _maybeAutoFill(qid); _maybeAutoType(qid, data); _maybeAutoTypeMulti(qid, data); _maybeAutoTextBox(qid, data); _maybeAutoGaps(qid, data); _maybeAutoDropdown(qid, data); _maybeAutoLong(qid, data); _maybeAutoSelfMark(); _maybeAutoRedo(qid); _maybeAutoNext(); } catch (_) {} }
    // Still nothing but there's question content on the page → diagnostic, never blank.
    if (!data && qid) data = _noScopeDiag();

    // Auto-AI fallback: if scraping produced no real answer, (opt-in) ask the LLM and/or
    // surface a cached AI answer for this question so it shows instead of the diagnostic.
    _maybeAutoAI(qid, data);
    if (qid && _aiAnswerByQid[qid] && (!data || data.type === 'error')) {
      const ai = _aiAnswerByQid[qid];
      data = { answer: ai.answer, prompt: ai.prompt, type: 'ai' };
    }

    const newType = data?.type   ?? null;
    const newAns  = data?.answer ?? null;

    // Hold a previously shown REAL answer during SPA transitions to avoid flashing
    // "Waiting…". Don't hold a diagnostic/error state (let it clear when data clears).
    if (!data && _lastRendered.answer !== null && _lastRendered.type !== 'error') return;

    if (newType === _lastRendered.type && newAns === _lastRendered.answer) return;
    _lastRendered = { type: newType, answer: newAns };
    renderAnswer(data);
   } catch (err) {
    // Never let a stray error kill the panel — surface it instead of going blank.
    try {
      const a = $('vr-ep-answer'), p = $('vr-ep-prompt');
      if (a) { a.className = 'small'; a.textContent = '🔍 ' + String(err && err.message || err).slice(0, 120); }
      if (p) p.textContent = `tick error [${VR_EP_BUILD}] — screenshot this`;
    } catch (_) {}
   }
  }, 500);

})();
