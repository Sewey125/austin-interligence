// Virtual Reynolds — Kahoot module (MAIN world, document_start).
// Adapted from a Kahoot autosolver/answer-viewer userscript: the original floating
// "Fluxus" panel is removed — features are toggled from the extension Settings and
// relayed here by content.js via window.postMessage({type:'VR_KAHOOT_UPDATE'}).
// Everything is OFF by default; with all features off the script stays passive.
(function () {
    'use strict';

    const CONFIG = {
        defaultNickname: 'Player_' + Math.random().toString(36).slice(2, 6),
        baseDelay: 100,
        stealthMinDelay: 800,
        stealthMaxDelay: 2500,
        retryAttempts: 4,
        retryDelay: 800,
        fetchTimeout: 8000,
        domObserverDebounce: 80,
        answerClickRetries: 5,
        answerClickRetryDelay: 300,
    };

    const state = {
        autoJoin: false,
        autoAnswer: false,
        speedMode: true,
        stealthMode: false,
        answerViewer: false,
        scanPin: false,
        debugLog: false,
        nickname: CONFIG.defaultNickname,
        quizId: null,
        connected: false,
        currentQuestion: -1,
        answeredQuestions: new Set(),
        pendingAnswers: new Set(),
        stats: { correct: 0, total: 0, streak: 0 },
        wsInstances: [],
        quizData: null,
    };

    const featuresEnabled = () => state.answerViewer || state.autoAnswer || state.autoJoin;

    const sleep = ms => new Promise(r => setTimeout(r, ms));

    function getDelay() {
        if (state.stealthMode) {
            const b = CONFIG.stealthMinDelay;
            const r = CONFIG.stealthMaxDelay - CONFIG.stealthMinDelay;
            return b + Math.floor(Math.random() * r * (0.4 + Math.random() * 0.6));
        }
        return state.speedMode ? CONFIG.baseDelay : CONFIG.baseDelay * 3;
    }

    function log(msg) {
        if (state.debugLog) console.log('[VR-Kahoot]', msg);
    }

    // Panel removed — these are no-ops kept so existing call sites stay valid.
    function updatePanelStatus() {}
    function updatePanelQuizInfo() {}
    function updatePanelQuestion() {}

    const NEARBY_KEYS = { a:'sqwz',b:'vghn',c:'xdfv',d:'serfcx',e:'wsdr',f:'drtgvc',g:'ftyhbv',h:'gyujnb',i:'ujko',j:'huikmn',k:'jiolm',l:'kop',m:'njk',n:'bhjm',o:'iklp',p:'ol',q:'wa',r:'edft',s:'aqwedxz',t:'rfgy',u:'yhij',v:'cfgb',w:'qase',x:'zsdc',y:'tghu',z:'asx' };
    async function humanTypeText(el, text) {
        let built = '';
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            const isAlpha = /[a-zA-Z]/.test(ch);
            if (isAlpha && Math.random() < 0.055) {
                const pool = NEARBY_KEYS[ch.toLowerCase()] || 'x';
                const bad = pool[Math.floor(Math.random() * pool.length)];
                built += ch === ch.toUpperCase() ? bad.toUpperCase() : bad;
                setReactInput(el, built);
                await sleep(45 + Math.random() * 35);
                built = built.slice(0, -1);
                setReactInput(el, built);
                await sleep(30 + Math.random() * 30);
            }
            built += ch;
            setReactInput(el, built);
            await sleep(28 + Math.random() * 45);
        }
        if (el.value !== text) setReactInput(el, text);
    }

    function setReactInput(el, value) {
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        const nativeTextareaValueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
        const setter = el.tagName === 'TEXTAREA' ? nativeTextareaValueSetter : nativeInputValueSetter;
        if (setter) setter.call(el, value);
        else el.value = value;
        const tracker = el._valueTracker;
        if (tracker) tracker.setValue(value + ' ');
        el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
        try { el.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' })); } catch (_) {}
    }

    function findEl(sels, ctx = document) {
        for (const s of sels) { try { const e = ctx.querySelector(s); if (e) return e; } catch (_) {} }
        return null;
    }
    function findAllEls(sels, ctx = document) {
        for (const s of sels) { try { const e = ctx.querySelectorAll(s); if (e.length) return Array.from(e); } catch (_) {} }
        return [];
    }
    function waitForEl(sels, timeout = 10000) {
        return new Promise((resolve, reject) => {
            const check = () => findEl(sels);
            const e = check();
            if (e) return resolve(e);
            const t = setTimeout(() => { obs.disconnect(); reject(new Error('waitForEl timeout')); }, timeout);
            const obs = new MutationObserver(() => {
                const e = check();
                if (e) { obs.disconnect(); clearTimeout(t); resolve(e); }
            });
            obs.observe(document.body || document.documentElement, { childList: true, subtree: true });
        });
    }
    function fetchWithTimeout(url, opts = {}, ms = CONFIG.fetchTimeout) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), ms);
        return fetch(url, { ...opts, signal: controller.signal }).finally(() => clearTimeout(timer));
    }
    async function retry(fn, attempts = CONFIG.retryAttempts, delay = CONFIG.retryDelay) {
        for (let i = 0; i < attempts; i++) {
            try { return await fn(); } catch (e) {
                if (i === attempts - 1) throw e;
                await sleep(delay * (1 + i * 0.5));
            }
        }
    }
    function debounce(fn, ms) {
        let tid;
        return function (...args) { clearTimeout(tid); tid = setTimeout(() => fn.apply(this, args), ms); };
    }

    // No persistence — state comes from the extension Settings.
    function saveState() {}

    function normalize(text) {
        if (!text) return '';
        return String(text)
            .replace(/<[^>]*>/g, '').replace(/&[a-z]+;/gi, ' ')
            .normalize('NFD').replace(/[̀-ͯ]/g, '')
            .toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
    }
    function levenshtein(a, b) {
        const m = a.length, n = b.length;
        if (m === 0) return n; if (n === 0) return m;
        const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
        for (let i = 0; i <= m; i++) dp[i][0] = i;
        for (let j = 0; j <= n; j++) dp[0][j] = j;
        for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        }
        return dp[m][n];
    }
    function similarity(a, b) {
        const na = normalize(a), nb = normalize(b);
        if (!na || !nb) return 0;
        if (na === nb) return 1;
        if (na.includes(nb) || nb.includes(na)) return 0.92;
        const maxLen = Math.max(na.length, nb.length);
        const levRatio = maxLen === 0 ? 0 : 1 - levenshtein(na, nb) / maxLen;
        const ta = new Set(na.split(' ').filter(t => t.length > 0));
        const tb = new Set(nb.split(' ').filter(t => t.length > 0));
        const intersection = [...ta].filter(t => tb.has(t)).length;
        const union = new Set([...ta, ...tb]).size;
        const jaccard = union === 0 ? 0 : intersection / union;
        const shortText = Math.min(na.length, nb.length) < 20;
        return shortText ? (levRatio * 0.7 + jaccard * 0.3) : (levRatio * 0.5 + jaccard * 0.5);
    }
    function extractUUID(str) {
        const m = String(str).match(/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/i);
        return m ? m[1] : null;
    }
    function extractChallengePin(str) {
        const m = String(str).match(/\/(?:challenge|solo)\/(\d{6,12})/i);
        return m ? m[1] : null;
    }
    function isChallengeUrl(str) {
        return /\/(?:challenge|solo)\//i.test(String(str)) || /challenge-id=/i.test(String(str));
    }

    function triggerReactClick(btn) {
        if (!btn) return false;
        const fiberKey = Object.keys(btn).find(k => k.startsWith('__reactFiber') || k.startsWith('__reactInternalInstance'));
        const propsKey = Object.keys(btn).find(k => k.startsWith('__reactProps'));
        const mkTrusted = (native) => new Proxy(native, {
            get(target, prop) {
                if (prop === 'isTrusted') return true;
                if (prop === 'nativeEvent') return native;
                if (prop === 'currentTarget' || prop === 'target') return btn;
                const val = target[prop];
                return typeof val === 'function' ? val.bind(target) : val;
            }
        });
        if (propsKey && typeof btn[propsKey]?.onClick === 'function') {
            try { btn[propsKey].onClick(mkTrusted(new MouseEvent('click', { bubbles: true, cancelable: true }))); return true; } catch (_) {}
        }
        if (fiberKey) {
            let fiber = btn[fiberKey], depth = 0;
            while (fiber && depth < 30) {
                const onClick = fiber.memoizedProps?.onClick || fiber.pendingProps?.onClick;
                if (typeof onClick === 'function') {
                    try { onClick(mkTrusted(new MouseEvent('click', { bubbles: true, cancelable: true }))); return true; }
                    catch (_) { try { onClick(new MouseEvent('click', { bubbles: true, cancelable: true })); return true; } catch (_) {} }
                }
                fiber = fiber.return; depth++;
            }
        }
        const rect = btn.getBoundingClientRect();
        const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
        const evOpts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
        btn.dispatchEvent(new PointerEvent('pointerdown', { ...evOpts, pointerId: 1 }));
        btn.dispatchEvent(new MouseEvent('mousedown', evOpts));
        btn.dispatchEvent(new PointerEvent('pointerup', { ...evOpts, pointerId: 1 }));
        btn.dispatchEvent(new MouseEvent('mouseup', evOpts));
        btn.dispatchEvent(new MouseEvent('click', evOpts));
        btn.click();
        return true;
    }

    function simulateSliderDrag(slider, targetValue) {
        const min = parseFloat(slider.min) || 0, max = parseFloat(slider.max) || 100, step = parseFloat(slider.step) || 1;
        targetValue = Math.max(min, Math.min(max, Math.round(targetValue / step) * step));
        const rect = slider.getBoundingClientRect();
        const fraction = (targetValue - min) / (max - min);
        const targetX = rect.left + fraction * rect.width, centerY = rect.top + rect.height / 2;
        slider.focus();
        const eventInit = { bubbles: true, cancelable: true, view: window, clientX: targetX, clientY: centerY, button: 0, buttons: 1 };
        slider.dispatchEvent(new PointerEvent('pointerdown', { ...eventInit, pointerId: 1, pointerType: 'mouse' }));
        slider.dispatchEvent(new MouseEvent('mousedown', eventInit));
        slider.dispatchEvent(new PointerEvent('pointermove', { ...eventInit, pointerId: 1, pointerType: 'mouse' }));
        slider.dispatchEvent(new MouseEvent('mousemove', eventInit));
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (nativeSetter) nativeSetter.call(slider, String(targetValue)); else slider.value = targetValue;
        const tracker = slider._valueTracker;
        if (tracker) tracker.setValue(String(targetValue - 1));
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        slider.dispatchEvent(new Event('change', { bubbles: true }));
        slider.dispatchEvent(new PointerEvent('pointerup', { ...eventInit, pointerId: 1, pointerType: 'mouse' }));
        slider.dispatchEvent(new MouseEvent('mouseup', eventInit));
        return targetValue;
    }

    async function simulateDrag(fromEl, toEl) {
        const fromRect = fromEl.getBoundingClientRect(), toRect = toEl.getBoundingClientRect();
        const fromX = fromRect.left + fromRect.width / 2, fromY = fromRect.top + fromRect.height / 2;
        const toX = toRect.left + toRect.width / 2, toY = toRect.top + toRect.height / 2;
        const dt = new DataTransfer();
        fromEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: fromX, clientY: fromY, pointerId: 1 }));
        await sleep(50);
        const steps = 4;
        for (let i = 1; i <= steps; i++) {
            const x = fromX + (toX - fromX) * (i / steps), y = fromY + (toY - fromY) * (i / steps);
            document.elementFromPoint(x, y)?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1 }));
            await sleep(20);
        }
        toEl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: toX, clientY: toY, pointerId: 1 }));
        fromEl.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: fromX, clientY: fromY }));
        toEl.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: toX, clientY: toY }));
        toEl.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: toX, clientY: toY }));
        toEl.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: toX, clientY: toY }));
        fromEl.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }

    function findPinInPage() {
        const text = document.body ? document.body.innerText : '';
        const explicit = text.match(/(?:game\s*pin|pin\s*code|join\s*code|pin)\s*[:\-]?\s*(\d{6,9})/i);
        if (explicit) return explicit[1];
        const urlPin = new URLSearchParams(window.location.search).get('pin') || new URLSearchParams(window.location.search).get('gameId');
        if (urlPin && /^\d{6,9}$/.test(urlPin)) return urlPin;
        const hashMatch = window.location.hash.match(/(\d{6,9})/);
        if (hashMatch) return hashMatch[1];
        if (state.scanPin) {
            const headings = document.querySelectorAll('h1,h2,h3,[class*="pin"],[class*="code"],[class*="game-id"]');
            for (const h of headings) { const m = h.textContent.match(/\b(\d{6,9})\b/); if (m) return m[1]; }
            const standalone = text.match(/\b(\d{7,9})\b/);
            if (standalone) return standalone[1];
        }
        return null;
    }

    const ANSWER_GROUP_SELECTORS = [
        'button[data-functional-selector^="answer-"]:not([data-functional-selector*="text"])',
        '[data-functional-selector^="answer-"]:not([data-functional-selector*="text"])',
        'button[class*="answer-button" i]', 'button[class*="answerButton" i]',
        '[data-functional-selector="question-choice"]', '[data-functional-selector^="question-choice-"]',
        '[class*="answer"] button', '[class*="choice"] button', '[class*="Answer"] button',
        '[data-testid^="answer-"]', '[class*="answer"] [role="button"]', '[class*="choice"] [role="button"]',
        '[class*="Answer"] [role="button"]', '[class*="answer"] div[class*="block"]',
        '[class*="quiz-board"] button', '[class*="QuizBoard"] button',
    ];
    const SUBMIT_SELECTORS = [
        'button[data-functional-selector="submit-answer"]', 'button[data-functional-selector="submit-button"]',
        'button[data-functional-selector="multi-select-submit-button"]', 'button[type="submit"]',
        'button[class*="submit"]', 'button[class*="Submit"]',
    ];
    const TEXT_INPUT_SELECTORS = [
        'input[data-functional-selector="text-answer-input"]', 'textarea[data-functional-selector="text-answer-input"]',
        'input[type="text"][class*="answer"]', 'textarea[class*="answer"]',
        'input[placeholder*="answer"]', 'input[placeholder*="Answer"]', 'input[placeholder*="type"]', 'input[placeholder*="Type"]',
        'textarea[placeholder*="answer"]', '[class*="question"] input[type="text"]', '[class*="question"] textarea',
        '[class*="Question"] input[type="text"]', '[class*="Question"] textarea', 'main input[type="text"]', 'main textarea',
    ];
    const QUESTION_INDEX_SELECTORS = [
        '[data-functional-selector="question-index-counter"]', '[data-functional-selector="question-index"]',
        '[class*="question-index"]', '[class*="QuestionIndex"]', '[data-testid*="question-number"]',
        '[data-testid*="question-index"]', '[class*="progress-counter"]', '[class*="ProgressCounter"]',
        '[class*="question-count"]', '[class*="QuestionCount"]', '[class*="challenge-progress"]', '[data-functional-selector*="progress"]',
    ];
    const JUMBLE_ITEM_SELECTORS = [
        'button[data-functional-selector^="jumble-answer-"]', '[data-functional-selector^="jumble-answer-"]',
        '[data-functional-selector^="jumble-"] button', '[data-functional-selector^="jumble-"]',
        '[class*="jumble"] button', '[class*="jumble"] div', '[class*="Jumble"] button', '[class*="Jumble"] div',
        '[class*="order"] button', '[class*="order"] div[draggable]', '[class*="Order"] button',
        '[class*="sortable"] button', '[class*="sortable"] div', '[data-testid^="jumble-"]', '[draggable="true"]',
    ];
    const SLIDER_SELECTORS = [
        'input[data-functional-selector="slider-scale"]', 'input[type="range"]',
        '[data-functional-selector*="slider"] input[type="range"]', '[class*="slider"] input[type="range"]',
        '[class*="Slider"] input[type="range"]', '[class*="range"] input[type="range"]',
        '[role="slider"]', '[aria-valuenow]', '[data-functional-selector*="slider"]',
    ];

    const _triedUUIDs = new Set();
    async function loadQuizDataOnce(uuid) {
        if (_triedUUIDs.has(uuid)) return false;
        _triedUUIDs.add(uuid);
        const urls = [`https://kahoot.it/rest/kahoots/${uuid}`, `https://play.kahoot.it/rest/kahoots/${uuid}`];
        for (const url of urls) {
            try {
                const r = await fetchWithTimeout(url, {}, 4000);
                if (r.ok) {
                    const d = await r.json();
                    const json = d.questions ? d : (d.kahoot?.questions ? d.kahoot : null);
                    if (json?.questions) {
                        AnswerEngine.quizData = { quizId: uuid, title: json.title || '?', questions: json.questions };
                        state.quizId = uuid; state.connected = true;
                        log(`Quiz loaded: "${json.title}" (${json.questions.length} Qs)`);
                        return true;
                    }
                }
            } catch (_) {}
        }
        return false;
    }

    const AnswerEngine = {
        quizData: null,
        async loadQuizData(quizId) {
            if (!quizId || typeof quizId !== 'string') return false;
            if (this.quizData?.quizId === quizId) return true;
            return retry(async () => {
                let json = null, lastError = '';
                const urls = [
                    `https://kahoot.it/rest/kahoots/${quizId}`, `https://play.kahoot.it/rest/kahoots/${quizId}`,
                    `https://create.kahoot.it/rest/kahoots/${quizId}`, `https://kahoot.it/rest/kahoots/${quizId}/card/?includeKahoot=true`,
                ];
                for (const url of urls) {
                    try {
                        const r = await fetchWithTimeout(url);
                        if (r.ok) { const d = await r.json(); json = d.questions ? d : (d.kahoot?.questions ? d.kahoot : null); if (json?.questions) break; }
                        else lastError = `HTTP ${r.status}`;
                    } catch (e) { lastError = e.message; }
                }
                if (!json?.questions) throw new Error(lastError || 'No quiz data (private quiz?)');
                this.quizData = { quizId, title: json.title || '?', questions: json.questions };
                state.quizId = quizId;
                log(`Quiz "${this.quizData.title}" — ${json.questions.length} Qs`);
                return true;
            });
        },
        async loadChallengeData(challengeIdOrPin, fallbackPin) {
            if (!challengeIdOrPin && !fallbackPin) return false;
            return retry(async () => {
                let lastError = '';
                const idsToTry = [];
                if (challengeIdOrPin) idsToTry.push(challengeIdOrPin);
                if (challengeIdOrPin && challengeIdOrPin.includes('_')) idsToTry.push(challengeIdOrPin.split('_')[0]);
                if (fallbackPin && fallbackPin !== challengeIdOrPin) idsToTry.push(fallbackPin);
                const bases = ['https://kahoot.it', 'https://play.kahoot.it'];
                const pathTemplates = ['/rest/challenges/{id}', '/rest/challenges/{id}/', '/rest/challenges/pin/{id}', '/rest/challenges/pin/{id}/'];
                for (const id of idsToTry) for (const base of bases) for (const tpl of pathTemplates) {
                    const url = base + tpl.replace('{id}', id);
                    try {
                        const r = await fetchWithTimeout(url);
                        if (!r.ok) { lastError = `HTTP ${r.status}`; continue; }
                        const d = await r.json();
                        const kid = d.kahoot?.uuid || d.kahoot?.id || d.kahootId || d.quizId;
                        if (d.kahoot?.questions) {
                            this.quizData = { quizId: kid || id, title: d.kahoot.title || '?', questions: d.kahoot.questions };
                            state.quizId = kid || id;
                            log(`Challenge "${this.quizData.title}" — ${d.kahoot.questions.length} Qs`);
                            return true;
                        }
                        if (kid) return this.loadQuizData(kid);
                    } catch (e) { lastError = e.message; }
                }
                throw new Error(lastError || 'Challenge fetch failed on all endpoints');
            });
        },
        matchQuestionByText() {
            if (!this.quizData) return null;
            const liveText = this._readLiveQuestionText();
            if (!liveText) return null;
            const liveHasBlanks = /_{2,}|\.{3,}/.test(liveText);
            const liveLen = normalize(liveText).length;
            let bestIdx = -1, bestScore = 0;
            for (let i = 0; i < this.quizData.questions.length; i++) {
                const q = this.quizData.questions[i];
                const qText = q.question || q.title || '';
                let score = similarity(liveText, qText);
                const qType = q.type || q.questionType || 'quiz';
                if (liveHasBlanks && (qType === 'true_false' || qType === 'quiz')) score *= 0.7;
                const qLen = normalize(qText).length;
                if (liveLen > 0 && qLen > 0) {
                    const lenRatio = Math.min(liveLen, qLen) / Math.max(liveLen, qLen);
                    score = score * 0.8 + score * lenRatio * 0.2;
                }
                if (score > bestScore) { bestScore = score; bestIdx = i; }
            }
            return bestScore >= 0.50 ? bestIdx : null;
        },
        _readLiveQuestionText() {
            const sels = [
                '[data-functional-selector="block-title"]', '[data-functional-selector="question-title"]',
                '[class*="question-title"]', '[class*="QuestionTitle"]', '[class*="question-text"]', '[class*="QuestionText"]',
                '[class*="media-text"] p', '[class*="MediaText"] p', '[class*="question"] p', '[class*="Question"] p',
                '[class*="title-text"]', '[class*="TitleText"]', '[class*="block-text"]', '[class*="BlockText"]', 'h1', 'h2', 'h3',
            ];
            for (const sel of sels) {
                try {
                    const els = document.querySelectorAll(sel);
                    for (const el of els) {
                        const text = el.textContent?.trim();
                        if (text && text.length > 10 && text.length < 500) return text;
                    }
                } catch (_) {}
            }
            try {
                const candidates = document.querySelectorAll('p, div, span, h1, h2, h3, h4');
                for (const el of candidates) {
                    if (!el.offsetParent || el.offsetWidth < 200) continue;
                    if (el.children.length > 5) continue;
                    const text = el.textContent?.trim();
                    if (text && text.length > 15 && text.length < 500 && (text.includes('?') || text.includes('___') || text.includes('...'))) return text;
                }
            } catch (_) {}
            return null;
        },
        _readLiveAnswerTexts() {
            return this._getVisibleAnswerBtns().map(b => (b.getAttribute('aria-label') || b.textContent || '').trim());
        },
        mapCorrectToDOMIndices(qi) {
            if (!this.quizData) return [];
            const q = this.quizData.questions[qi];
            if (!q?.choices) return [];
            const liveAnswers = this._readLiveAnswerTexts();
            if (!liveAnswers.length) return [];
            const result = [], usedDomIndices = new Set();
            for (let ci = 0; ci < q.choices.length; ci++) {
                const choice = q.choices[ci];
                if (!choice.correct) continue;
                const choiceText = choice.answer || '';
                let bestDomIdx = -1, bestScore = 0;
                for (let di = 0; di < liveAnswers.length; di++) {
                    if (usedDomIndices.has(di)) continue;
                    const score = similarity(choiceText, liveAnswers[di]);
                    if (score > bestScore) { bestScore = score; bestDomIdx = di; }
                }
                const threshold = choiceText.length < 10 ? 0.4 : 0.45;
                if (bestScore >= threshold && bestDomIdx >= 0) { result.push(bestDomIdx); usedDomIndices.add(bestDomIdx); }
                else if (ci < liveAnswers.length && !usedDomIndices.has(ci)) { result.push(ci); usedDomIndices.add(ci); }
            }
            return result;
        },
        getCorrectTexts(qi) {
            if (!this.quizData) return [];
            const q = this.quizData.questions[qi];
            if (!q?.choices) return [];
            return q.choices.filter(c => c.correct).map(c => c.answer).filter(Boolean);
        },
        getQuestionType(qi) {
            if (!this.quizData) return 'unknown';
            const q = this.quizData.questions[qi];
            return q?.type || q?.questionType || 'quiz';
        },
        getJumbleOrder(qi) {
            if (!this.quizData) return [];
            const q = this.quizData.questions[qi];
            if (!q?.choices) return [];
            return q.choices.map(c => c.answer || '').filter(Boolean);
        },
        highlightCorrect(qi) {
            if (!state.answerViewer && !state.autoAnswer) return;
            document.querySelectorAll('.kb-highlight, .kb-answer-overlay').forEach(e => {
                if (e.classList.contains('kb-answer-overlay')) e.remove();
                else { e.style.outline = ''; e.style.boxShadow = ''; e.classList.remove('kb-highlight'); }
            });
            if (!this.quizData) return;
            const q = this.quizData.questions[qi];
            if (!q) return;
            const qType = q.type || q.questionType || 'quiz';
            let answerText = '';
            if (['jumble', 'puzzle', 'ordering'].includes(qType)) {
                const order = this.getJumbleOrder(qi);
                if (order.length) answerText = order.map((t, i) => `${i + 1}. ${t}`).join('  →  ');
            } else if (qType === 'slider') {
                let val = null;
                if (q.choices?.length) { const c = q.choices.find(c => c.correct); if (c?.answer != null) val = c.answer; }
                if (val == null && q.answer != null) val = q.answer;
                if (val == null && q.choices?.length) for (const c of q.choices) { if (c.answer != null) { val = c.answer; break; } }
                if (val != null) answerText = `→ ${val}`;
            } else if (['open_ended', 'word_cloud', 'brainstorm'].includes(qType)) {
                const texts = this.getCorrectTexts(qi);
                if (texts.length) answerText = `→ ${texts.join(' / ')}`;
            } else {
                const SHAPES = ['▲ Red', '◆ Blue', '● Orange', '■ Green'];
                if (q.choices?.length) {
                    const correctParts = [];
                    for (let i = 0; i < q.choices.length; i++) if (q.choices[i].correct) {
                        const shape = SHAPES[i] || `#${i + 1}`, text = q.choices[i].answer || '';
                        correctParts.push(text ? `${shape} ${text}` : shape);
                    }
                    if (correctParts.length) answerText = `→ ${correctParts.join(' / ')}`;
                }
            }
            if (answerText) {
                const overlay = document.createElement('div');
                overlay.className = 'kb-answer-overlay';
                overlay.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483647;background:rgba(22,163,74,0.95);color:#fff;padding:10px 28px;border-radius:14px;font-size:17px;font-weight:700;font-family:Inter,system-ui,sans-serif;box-shadow:0 4px 24px rgba(0,0,0,0.4);pointer-events:none;max-width:90vw;text-align:center;line-height:1.4;backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.15);white-space:pre-line';
                overlay.textContent = answerText;
                document.body.appendChild(overlay);
            }
            if (['quiz', 'true_false', 'multiple_select_quiz', 'survey'].includes(qType) || (!['slider', 'jumble', 'puzzle', 'ordering', 'open_ended', 'word_cloud', 'brainstorm'].includes(qType) && q.choices)) {
                this._outlineRetry(qi, 0);   // buttons often render a moment after the question
            }
        },
        // Outline the correct button(s); retry for ~2s until the buttons exist.
        _outlineRetry(qi, attempt) {
            let outlined = false;
            try {
                const allBtns = this._getVisibleAnswerBtns();
                const domIndices = this.mapCorrectToDOMIndices(qi);
                for (const di of domIndices) {
                    const btn = allBtns[di];
                    if (btn) { btn.style.outline = '4px solid #22c55e'; btn.style.outlineOffset = '-4px'; btn.style.boxShadow = '0 0 20px rgba(34,197,94,0.6)'; btn.classList.add('kb-highlight'); outlined = true; }
                }
            } catch (_) {}
            if (!outlined && attempt < 8 && (state.answerViewer || state.autoAnswer)) {
                setTimeout(() => this._outlineRetry(qi, attempt + 1), 250);
            }
        },
        // Find the on-screen answer tiles, de-duplicated and ordered so index 0..n
        // matches the quiz order (by data-functional-selector="answer-N", else by
        // reading order). Falls back to geometry if the selectors miss.
        _getVisibleAnswerBtns() {
            const vis = (b) => { if (!b) return false; const r = b.getBoundingClientRect(); if (r.width < 40 || r.height < 30) return false; const s = getComputedStyle(b); return s.visibility !== 'hidden' && s.display !== 'none' && parseFloat(s.opacity) !== 0; };
            let btns = findAllEls(ANSWER_GROUP_SELECTORS).filter(vis);
            btns = btns.filter((b) => !btns.some((o) => o !== b && o.contains(b)));   // keep outermost tile
            if (btns.length < 2 || btns.length > 6) {
                const geo = this._findTilesByGeometry();
                if (geo.length >= 2) btns = geo;
            }
            const idxOf = (b) => {
                const fs = (b.getAttribute && (b.getAttribute('data-functional-selector') || '')) || '';
                const m = fs.match(/answer-(\d+)/);
                if (m) return parseInt(m[1], 10);
                const r = b.getBoundingClientRect();
                return Math.round(r.top) * 100000 + Math.round(r.left);   // reading order
            };
            return btns.sort((a, b) => idxOf(a) - idxOf(b));
        },
        // Selector-independent fallback: the answer tiles are the large, clickable, uniformly-sized
        // LEAF elements forming the answer grid (2 for true/false, 4 for quiz). Found by taking the
        // innermost large clickables (drops the timer/content wrapper) then the largest same-size group.
        _findTilesByGeometry() {
            const vh = window.innerHeight, vw = window.innerWidth;
            const shown = (el) => { const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && parseFloat(s.opacity) !== 0; };
            // Answer tiles are large + CLICKABLE; they can fill most of the screen (true/false = 2 tiles)
            // (confirmed live — they're <button>, no data-functional-selector, labelled by shape).
            const clickable = (el) => el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || !!el.onclick || (() => { try { const k = Object.keys(el).find(k => k.startsWith('__reactProps')); return !!(k && el[k] && typeof el[k].onClick === 'function'); } catch (_) { return false; } })() || (() => { try { return getComputedStyle(el).cursor === 'pointer'; } catch (_) { return false; } })();
            const bigEls = () => Array.from(document.querySelectorAll('button, [role="button"], div, a, li, span, [tabindex]')).filter(el => {
                if (!shown(el)) return false;
                const r = el.getBoundingClientRect();
                return r.width > vw * 0.15 && r.height > vh * 0.10;
            });
            const leaves = (arr) => arr.filter((b) => !arr.some((o) => o !== b && b.contains(o)));   // innermost (leaf) tiles, NOT the wrapping container
            let cands = leaves(bigEls().filter(clickable));
            if (cands.length < 2) cands = leaves(bigEls());   // fallback: the click handler may be delegated to a parent
            if (cands.length < 2) return [];
            // Keep the largest group of similarly-sized cells = the answer grid (drops stray big elements like the timer overlay).
            const garea = (g) => { if (!g.length) return 0; const r = g[0].getBoundingClientRect(); return r.width * r.height * g.length; };
            let best = [];
            for (const seed of cands) {
                const s = seed.getBoundingClientRect();
                const g = cands.filter(o => { const r = o.getBoundingClientRect(); return Math.abs(r.width - s.width) <= s.width * 0.3 && Math.abs(r.height - s.height) <= s.height * 0.3; });
                if (g.length > best.length || (g.length === best.length && garea(g) > garea(best))) best = g;
            }
            best.sort((a, b) => { const A = a.getBoundingClientRect(), B = b.getBoundingClientRect(); return (Math.round(A.top) * 1e5 + Math.round(A.left)) - (Math.round(B.top) * 1e5 + Math.round(B.left)); });
            return (best.length >= 2 && best.length <= 6) ? best : [];
        },
        async _clickCorrectWithRetry(qi) {
            const isMultiSelect = this.getQuestionType(qi) === 'multiple_select_quiz';
            const STAGGER = 80;
            for (let attempt = 0; attempt < CONFIG.answerClickRetries; attempt++) {
                const domIndices = this.mapCorrectToDOMIndices(qi);
                if (!domIndices.length) { if (attempt < CONFIG.answerClickRetries - 1) { await sleep(CONFIG.answerClickRetryDelay); continue; } return false; }
                const allBtns = this._getVisibleAnswerBtns();
                let clicked = 0;
                for (let i = 0; i < domIndices.length; i++) {
                    const btn = allBtns[domIndices[i]];
                    if (btn) { if (isMultiSelect && i > 0) await sleep(STAGGER); triggerReactClick(btn); clicked++; }
                }
                if (isMultiSelect && clicked > 0) { await sleep(STAGGER); const submit = findEl(SUBMIT_SELECTORS); if (submit) triggerReactClick(submit); }
                if (clicked > 0) return true;
                if (attempt < CONFIG.answerClickRetries - 1) await sleep(CONFIG.answerClickRetryDelay);
            }
            return false;
        },
        _clickBlind() {
            const btns = this._getVisibleAnswerBtns();
            if (btns.length >= 2) { triggerReactClick(btns[Math.floor(Math.random() * btns.length)]); return true; }
            return false;
        },
        async _handleOpenEnded(qi) {
            const text = this.getCorrectTexts(qi)[0];
            if (!text) return false;
            let input = null;
            for (let i = 0; i < 3; i++) { input = findEl(TEXT_INPUT_SELECTORS); if (input && input.offsetParent !== null) break; input = null; await sleep(400); }
            if (!input) return false;
            input.focus(); await sleep(50);
            await humanTypeText(input, text); await sleep(80);
            if (input.value !== text) { setReactInput(input, text); await sleep(80); }
            const sub = findEl(SUBMIT_SELECTORS);
            if (sub) { await sleep(100); triggerReactClick(sub); }
            else { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })); input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })); }
            return true;
        },
        async _handleSlider(qi) {
            const q = this.quizData?.questions[qi];
            if (!q) return false;
            let targetValue = null;
            if (q.choices?.length) { const correct = q.choices.find(c => c.correct); if (correct?.answer != null) targetValue = parseFloat(correct.answer); }
            if (targetValue == null && q.answer != null) targetValue = parseFloat(q.answer);
            if (targetValue == null || isNaN(targetValue)) return false;
            await sleep(300);
            const rangeInput = findEl(SLIDER_SELECTORS);
            if (rangeInput) { simulateSliderDrag(rangeInput, targetValue); await sleep(200); const sub = findEl(SUBMIT_SELECTORS); if (sub) triggerReactClick(sub); return true; }
            return false;
        },
        async _handleJumble(qi) {
            const correctOrder = this.getJumbleOrder(qi);
            if (!correctOrder.length) return false;
            await sleep(300);
            let items = [];
            for (let attempt = 0; attempt < 4; attempt++) {
                items = findAllEls(JUMBLE_ITEM_SELECTORS).filter(b => b.offsetParent !== null && b.offsetWidth > 50 && b.offsetHeight > 20);
                if (items.length >= correctOrder.length) break;
                if (items.length < 2) items = this._getVisibleAnswerBtns();
                if (items.length >= correctOrder.length) break;
                await sleep(400);
            }
            if (items.length < 2) return false;
            const itemTexts = items.map(el => (el.getAttribute('aria-label') || el.textContent || '').trim());
            const desiredOrder = [], usedIndices = new Set();
            for (const correctText of correctOrder) {
                let bestIdx = -1, bestScore = 0;
                for (let i = 0; i < itemTexts.length; i++) { if (usedIndices.has(i)) continue; const score = similarity(correctText, itemTexts[i]); if (score > bestScore) { bestScore = score; bestIdx = i; } }
                if (bestIdx >= 0 && bestScore >= 0.35) { desiredOrder.push(bestIdx); usedIndices.add(bestIdx); }
            }
            let clicked = 0;
            for (const domIdx of desiredOrder) { const item = items[domIdx]; if (item) { triggerReactClick(item); clicked++; await sleep(180); } }
            const currentIndices = items.map((_, i) => i);
            for (let targetPos = 0; targetPos < desiredOrder.length; targetPos++) {
                const wantIdx = desiredOrder[targetPos];
                const currentPos = currentIndices.indexOf(wantIdx);
                if (currentPos === targetPos) continue;
                const fromEl = items[currentIndices[currentPos]], toEl = items[currentIndices[targetPos]];
                if (!fromEl || !toEl) continue;
                await simulateDrag(fromEl, toEl); await sleep(150);
                const temp = currentIndices[currentPos];
                currentIndices.splice(currentPos, 1); currentIndices.splice(targetPos, 0, temp);
            }
            await sleep(300);
            const sub = findEl(SUBMIT_SELECTORS);
            if (sub) triggerReactClick(sub);
            return clicked > 0 || desiredOrder.length > 0;
        },
        async answerQuestion(liveQi) {
            if (!state.autoAnswer && !state.answerViewer) return false;
            if (state.answeredQuestions.has(liveQi) || state.pendingAnswers.has(liveQi)) return false;
            state.pendingAnswers.add(liveQi);
            try {
                let qi = liveQi;
                if (this.quizData) {
                    await sleep(150);
                    const matchedIdx = this.matchQuestionByText();
                    if (matchedIdx !== null) qi = matchedIdx;
                }
                this.highlightCorrect(qi);
                if (!state.autoAnswer) return false;
                const qType = this.getQuestionType(qi);
                await sleep(getDelay());
                let ok = false, wasInformed = false;
                switch (qType) {
                    case 'open_ended': case 'word_cloud': case 'brainstorm': ok = await this._handleOpenEnded(qi); wasInformed = ok; break;
                    case 'slider': ok = await this._handleSlider(qi); wasInformed = ok; break;
                    case 'jumble': case 'puzzle': case 'ordering': ok = await this._handleJumble(qi); wasInformed = ok; break;
                    default:
                        if (this.quizData && this.quizData.questions[qi]?.choices?.length) { ok = await this._clickCorrectWithRetry(qi); wasInformed = ok; }
                        break;
                }
                if (ok) { await sleep(150); const sub = findEl(SUBMIT_SELECTORS); if (sub && sub.offsetParent !== null) triggerReactClick(sub); }
                if (!ok && !['open_ended', 'word_cloud', 'slider', 'jumble', 'puzzle', 'ordering', 'brainstorm'].includes(qType)) {
                    if (this._clickBlind()) { ok = true; wasInformed = false; }
                }
                if (ok) state.answeredQuestions.add(liveQi);
                state.stats.total++;
                if (wasInformed) { state.stats.correct++; state.stats.streak++; } else state.stats.streak = 0;
                state.currentQuestion = liveQi;
                return ok;
            } finally { state.pendingAnswers.delete(liveQi); }
        }
    };

    // ── Network interception (always installed at document_start; passive) ──
    const OrigWS = window.WebSocket;
    window.WebSocket = function (...args) {
        const ws = new OrigWS(...args);
        try { const _u = String(args[0] || ''); const _pm = _u.match(/\/cometd\/(\d+)/) || _u.match(/\/(\d{6,9})(?:\/|$)/); if (_pm) state.pin = _pm[1]; } catch (_) {}
        state.wsInstances.push(ws);
        if (state.wsInstances.length > 20) state.wsInstances = state.wsInstances.filter(w => w.readyState <= 1);
        const origAEL = ws.addEventListener.bind(ws);
        ws.addEventListener = function (type, fn, opts) {
            if (type === 'message') return origAEL(type, function (ev) { try { handleWSMsg(ev); } catch (_) {} return fn.call(this, ev); }, opts);
            return origAEL(type, fn, opts);
        };
        let _onmsg = null;
        try {
            Object.defineProperty(ws, 'onmessage', {
                configurable: true,
                get() { return _onmsg; },
                set(fn) {
                    _onmsg = function (ev) { try { handleWSMsg(ev); } catch (_) {} return fn.call(this, ev); };
                    try { Object.getOwnPropertyDescriptor(OrigWS.prototype, 'onmessage').set.call(ws, _onmsg); }
                    catch (_) { origAEL('message', ev => { try { handleWSMsg(ev); } catch (_) {} }); }
                }
            });
        } catch (_) { origAEL('message', ev => { try { handleWSMsg(ev); } catch (_) {} }); }
        const origSend = ws.send.bind(ws);
        ws.send = function (data) { try { if (typeof data === 'string') { (state._wsOut = state._wsOut || []).push({ t: Date.now(), s: data.slice(0, 2000) }); if (state._wsOut.length > 60) state._wsOut.shift(); } sniffOutbound(data); } catch (_) {} return origSend(data); };
        return ws;
    };
    window.WebSocket.prototype = OrigWS.prototype;
    Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });

    function sniffOutbound(data) {
        if (typeof data !== 'string' || !featuresEnabled()) return;
        try {
            const parsed = JSON.parse(data);
            const msgs = Array.isArray(parsed) ? parsed : [parsed];
            for (const m of msgs) { const id = m.data?.quizId || m.data?.kahootId; if (id && !state.quizId) AnswerEngine.loadQuizData(id).catch(() => {}); }
        } catch (_) {}
    }

    function handleWSMsg(ev) {
        if (typeof ev.data !== 'string' || !featuresEnabled()) return;
        try { (state._wsLog = state._wsLog || []).push({ t: Date.now(), s: ev.data.slice(0, 4000) }); if (state._wsLog.length > 100) state._wsLog.shift(); } catch (_) {}
        let msgs;
        try { const p = JSON.parse(ev.data); msgs = Array.isArray(p) ? p : [p]; } catch (_) { return; }
        for (const m of msgs) {
            try { if (m.data && m.data.content) { const _c = parseContent(m.data.content); if (_c && (typeof _c.questionIndex === 'number' || _c.choices || _c.quizQuestionAnswers || _c.type || _c.gameBlockType)) state._lastBlock = _c; } } catch (_) {}
            let qi = -1;
            if (m.channel === '/service/player' && m.data?.content) { const c = parseContent(m.data.content); if (typeof c?.questionIndex === 'number') qi = c.questionIndex; }
            if (qi < 0 && m.data?.gameBlockType) qi = m.data.questionIndex ?? -1;
            if (qi < 0 && typeof m.ext?.questionIndex === 'number') qi = m.ext.questionIndex;
            if (qi < 0 && m.type === 'question') qi = m.questionIndex ?? -1;
            if (qi < 0 && m.data?.id === 2) { const c = parseContent(m.data.content); if (typeof c?.questionIndex === 'number') qi = c.questionIndex; }
            if (qi < 0 && typeof m.data?.questionIndex === 'number') qi = m.data.questionIndex;
            if (qi >= 0) AnswerEngine.answerQuestion(qi);
            if (!state.quizId) {
                const id = m.data?.quizId || m.data?.kahootId || m.quizId || m.kahootId || m.ext?.quizId || m.ext?.kahootId;
                if (id) AnswerEngine.loadQuizData(id).catch(() => {});
            }
            if (!state.quizId && m.data?.content) {
                const c = parseContent(m.data.content);
                const nestedId = c?.quizId || c?.kahootId || c?.uuid || c?.id;
                if (nestedId && /^[a-f0-9-]{36}$/i.test(nestedId)) AnswerEngine.loadQuizData(nestedId).catch(() => {});
            }
            if (!state.quizId) {
                const uuids = JSON.stringify(m).match(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/gi);
                if (uuids) for (const uuid of [...new Set(uuids)]) {
                    if (uuid === '00000000-0000-0000-0000-000000000000' || _triedUUIDs.has(uuid)) continue;
                    loadQuizDataOnce(uuid); break;
                }
            }
        }
    }
    function parseContent(content) {
        if (!content) return null;
        if (typeof content === 'object') return content;
        try { return JSON.parse(content); } catch (_) { return null; }
    }

    const origFetch = window.fetch;
    window.fetch = async function (...args) {
        const resp = await origFetch.apply(this, args);
        try {
            const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
            if (featuresEnabled() && (/\/kahoots\/[a-f0-9-]{36}/i.test(url) || /\/rest\/kahoots/i.test(url))) {
                resp.clone().json().then(data => {
                    const q = data?.questions ? data : data?.kahoot;
                    if (q?.questions && !state.quizId) {
                        const qid = data.uuid || data.id || url.match(/([a-f0-9-]{36})/i)?.[1];
                        if (qid) { AnswerEngine.quizData = { quizId: qid, title: q.title || '?', questions: q.questions }; state.quizId = qid; }
                    }
                }).catch(() => {});
            }
            if (featuresEnabled() && (/\/rest\/challenges\//i.test(url) || /\/challenges\//i.test(url))) {
                resp.clone().json().then(data => {
                    if (data?.kahoot?.questions && !AnswerEngine.quizData) {
                        const kid = data.kahoot.uuid || data.kahoot.id || data.kahootId;
                        AnswerEngine.quizData = { quizId: kid || 'challenge', title: data.kahoot.title || '?', questions: data.kahoot.questions };
                        state.quizId = kid || 'challenge'; state.connected = true;
                    } else if (data?.kahootId && !state.quizId) AnswerEngine.loadQuizData(data.kahootId).catch(() => {});
                }).catch(() => {});
            }
        } catch (_) {}
        return resp;
    };

    const origXHROpen = XMLHttpRequest.prototype.open;
    const origXHRSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) { this._kbUrl = url; return origXHROpen.call(this, method, url, ...rest); };
    XMLHttpRequest.prototype.send = function (...args) {
        const xhrUrl = this._kbUrl || '';
        if (featuresEnabled() && (/\/kahoots\/[a-f0-9-]{36}/i.test(xhrUrl) || /\/rest\/challenges\//i.test(xhrUrl) || /\/challenges\//i.test(xhrUrl))) {
            this.addEventListener('load', function () {
                try {
                    const data = JSON.parse(this.responseText);
                    const q = data?.questions ? data : data?.kahoot;
                    if (q?.questions && !state.quizId) {
                        const qid = data.uuid || data.id || data.kahootId || xhrUrl.match(/([a-f0-9-]{36})/i)?.[1];
                        if (qid) { AnswerEngine.quizData = { quizId: qid, title: q.title || '?', questions: q.questions }; state.quizId = qid; state.connected = true; }
                    }
                    if (!state.quizId && data?.kahootId) AnswerEngine.loadQuizData(data.kahootId).catch(() => {});
                } catch (_) {}
            });
        }
        return origXHRSend.apply(this, args);
    };

    function startPollLoop() {
        let lastCounterText = '', lastQuestionText = '', lastAnsweredQ = -1;
        function frame() {
            try {
                if (!state.autoAnswer && !state.answerViewer) { requestAnimationFrame(frame); return; }
                const counterEl = findEl(QUESTION_INDEX_SELECTORS);
                const counterText = counterEl ? counterEl.textContent : '';
                if (counterText && counterText !== lastCounterText) {
                    lastCounterText = counterText;
                    const qi = parseInt(counterText.replace(/[^\d]/g, '')) - 1;
                    if (!isNaN(qi) && qi >= 0) state.currentQuestion = qi;
                }
                if (!counterEl) {
                    const liveQ = AnswerEngine._readLiveQuestionText?.() || '';
                    if (liveQ && liveQ.length > 3 && liveQ !== lastQuestionText) { lastQuestionText = liveQ; state.currentQuestion = Math.max(0, state.currentQuestion + 1); }
                }
                const answerBtns = findAllEls(ANSWER_GROUP_SELECTORS).filter(b => b.offsetParent !== null && b.offsetWidth > 30 && b.offsetHeight > 20);
                const hasInteractable = answerBtns.length >= 2 || findEl(JUMBLE_ITEM_SELECTORS) || findEl(TEXT_INPUT_SELECTORS) || findEl(SLIDER_SELECTORS) || !!AnswerEngine._readLiveQuestionText?.();
                const qi = state.currentQuestion;
                if (hasInteractable && qi >= 0 && lastAnsweredQ !== qi && !state.answeredQuestions.has(qi) && !state.pendingAnswers.has(qi)) {
                    lastAnsweredQ = qi; AnswerEngine.answerQuestion(qi);
                }
                if (hasInteractable && qi < 0) state.currentQuestion = 0;
            } catch (_) {}
            requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
    }

    function startDOMObserver() {
        let lastQ = -1, lastObservedText = '';
        const check = debounce(() => {
            if (!state.autoAnswer && !state.answerViewer) return;
            const qEl = findEl(QUESTION_INDEX_SELECTORS);
            if (qEl) {
                const qi = parseInt(qEl.textContent.replace(/[^\d]/g, '')) - 1;
                if (!isNaN(qi) && qi >= 0 && qi !== lastQ && !state.answeredQuestions.has(qi) && !state.pendingAnswers.has(qi)) { lastQ = qi; AnswerEngine.answerQuestion(qi); return; }
            }
            const liveQ = AnswerEngine._readLiveQuestionText?.() || '';
            if (liveQ && liveQ.length > 3 && liveQ !== lastObservedText) {
                lastObservedText = liveQ;
                const qi = state.currentQuestion;
                if (qi >= 0 && !state.answeredQuestions.has(qi) && !state.pendingAnswers.has(qi)) { setTimeout(() => { if (!state.answeredQuestions.has(qi) && !state.pendingAnswers.has(qi)) AnswerEngine.answerQuestion(qi); }, 120); return; }
            }
            const btns = findAllEls(ANSWER_GROUP_SELECTORS).filter(b => b.offsetParent !== null && b.offsetWidth > 30);
            if (btns.length >= 2 || findAllEls(JUMBLE_ITEM_SELECTORS).filter(b => b.offsetParent !== null).length >= 2 || findEl(TEXT_INPUT_SELECTORS) || findEl(SLIDER_SELECTORS)) {
                const est = Math.max(0, state.currentQuestion);
                if (!state.answeredQuestions.has(est) && !state.pendingAnswers.has(est)) setTimeout(() => { if (!state.answeredQuestions.has(est) && !state.pendingAnswers.has(est)) { if (state.currentQuestion < 0) state.currentQuestion = 0; AnswerEngine.answerQuestion(est); } }, 100);
            }
        }, CONFIG.domObserverDebounce);
        const obs = new MutationObserver(check);
        const go = () => { if (document.body) obs.observe(document.body, { childList: true, subtree: true }); else setTimeout(go, 100); };
        go();
    }

    const PIN_INPUT_SELECTORS = ['input[name="gameId"]', 'input[placeholder*="PIN"]', 'input[placeholder*="pin"]', 'input[placeholder*="Game"]', 'input[type="tel"]', 'input[data-functional-selector="game-pin-input"]'];
    const JOIN_PIN_BTN_SELECTORS = ['button[data-functional-selector="join-game-pin"]', 'button[type="submit"]', 'form button', 'button[class*="enter"]', 'button[class*="join"]'];
    const NICKNAME_INPUT_SELECTORS = ['input[name="nickname"]', 'input[data-functional-selector="nickname"]', 'input[data-functional-selector="username"]', 'input[placeholder*="ickname"]', 'input[placeholder*="name"]'];
    const JOIN_GAME_BTN_SELECTORS = ['button[data-functional-selector="join-button"]', 'button[data-functional-selector="join-game-button"]', 'button[type="submit"]', 'button[class*="join"]'];

    async function tryAutoJoin() {
        if (!state.autoJoin) return;
        if (/\/(gameblock|challenge|solo|game\/)/.test(location.href)) return;
        const input = findEl(PIN_INPUT_SELECTORS), btn = findEl(JOIN_PIN_BTN_SELECTORS);
        if (!input || !btn) return;
        const pin = findPinInPage();
        if (!pin) return;
        setReactInput(input, pin); await sleep(400); btn.click(); await sleep(2000);
        let nick; try { nick = await waitForEl(NICKNAME_INPUT_SELECTORS, 5000); } catch (_) { return; }
        if (nick) { setReactInput(nick, state.nickname); await sleep(300); const go = findEl(JOIN_GAME_BTN_SELECTORS); if (go) { go.click(); state.connected = true; } }
    }

    async function setupLive() {
        if (!featuresEnabled()) return;
        if (!/\/(gameblock|game\/)/.test(location.href)) return;
        const params = new URLSearchParams(location.search);
        const pin = findPinInPage() || params.get('pin') || params.get('gameId');
        try {
            let qid = params.get('quizId') || params.get('kahootId') || params.get('quiz_id') || null;
            if (pin) for (const base of ['https://kahoot.it', 'https://play.kahoot.it']) {
                try {
                    const r = await fetchWithTimeout(`${base}/reserve/session/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: pin }) });
                    if (r.ok) { const d = await r.json(); qid = d.quizId || d.id || d.kahootId; if (qid) break; }
                } catch (_) {}
            }
            if (qid) { await AnswerEngine.loadQuizData(qid); state.connected = true; }
        } catch (_) {}
    }

    async function setupChallenge() {
        if (!featuresEnabled()) return;
        const pathMatch = location.pathname.match(/\/(?:challenge|solo)\/([a-f0-9-_]+)/i);
        if (!pathMatch) return;
        const pin = pathMatch[1];
        const challengeId = new URLSearchParams(location.search).get('challenge-id') || null;
        try {
            let ok = false;
            if (challengeId) ok = await AnswerEngine.loadChallengeData(challengeId, pin);
            if (!ok) ok = await AnswerEngine.loadChallengeData(pin, null);
            if (!ok) ok = await AnswerEngine.loadQuizData(pin).catch(() => false);
            if (ok) state.connected = true;
        } catch (_) {}
        if (!state.autoJoin) return;
        await sleep(800);
        const start = findEl(['button[data-functional-selector="start-challenge-button"]', 'button[class*="start"]', 'button[data-functional-selector="start-button"]']);
        if (start) {
            start.click(); await sleep(800);
            let nick; try { nick = await waitForEl(NICKNAME_INPUT_SELECTORS, 5000); } catch (_) { return; }
            if (nick) { setReactInput(nick, state.nickname); await sleep(300); const join = findEl(['button[data-functional-selector="join-challenge-button"]', 'button[type="submit"]']); if (join) join.click(); }
        }
    }

    function startQuizIdScanner() {
        let scanCount = 0;
        async function scan() {
            if (state.quizId || scanCount >= 5 || !featuresEnabled()) return;
            scanCount++;
            const qidFromUrl = new URLSearchParams(location.search).get('quizId') || new URLSearchParams(location.search).get('kahootId');
            if (qidFromUrl) { await loadQuizDataOnce(qidFromUrl); if (state.quizId) return; }
            if (!state.quizId) for (const s of document.querySelectorAll('script')) {
                const m = (s.textContent || '').match(/(?:quizId|kahootId|quiz_id|quizUuid)['":\s]+['"]([a-f0-9-]{36})/i);
                if (m) { await loadQuizDataOnce(m[1]); if (state.quizId) return; }
            }
            if (!state.quizId) setTimeout(scan, 5000);
        }
        setTimeout(scan, 2000);
    }

    function runSetupForUrl() {
        if (!featuresEnabled()) return;
        if (/\/(?:challenge|solo)\//.test(location.href)) setupChallenge();
        else if (/\/(gameblock|game\/)/.test(location.href)) setupLive();
        else tryAutoJoin();
    }

    // Config relayed from the extension Settings via content.js.
    function applyKahootConfig(s) {
        if (!s) return;
        state.answerViewer = !!s.answers;
        state.autoAnswer = !!s.autoAnswer;
        state.autoJoin = !!s.autoJoin;
        state.scanPin = !!s.autoJoin;
        state.stealthMode = !!s.stealth;
        if (featuresEnabled()) runSetupForUrl();
        if (!state.answerViewer && !state.autoAnswer) document.querySelectorAll('.kb-answer-overlay').forEach(e => e.remove());
    }
    window.addEventListener('message', (e) => {
        if (e.source !== window || !e.data || e.data.type !== 'VR_KAHOOT_UPDATE') return;
        applyKahootConfig(e.data.settings);
    });

    function init() {
        startPollLoop();
        startDOMObserver();
        startQuizIdScanner();
        runSetupForUrl();
        let lastUrl = location.href;
        const urlCheck = () => {
            if (location.href !== lastUrl) {
                lastUrl = location.href;
                state.answeredQuestions.clear(); state.pendingAnswers.clear(); state.currentQuestion = -1;
                runSetupForUrl();
            }
        };
        const startObs = () => { if (document.body) { new MutationObserver(urlCheck).observe(document.body, { childList: true, subtree: true }); } else setTimeout(startObs, 100); };
        startObs();
        window.addEventListener('popstate', urlCheck);
        window.addEventListener('hashchange', urlCheck);
    }

    // Show the raw + parsed structure of every captured packet containing 'correctChoices',
    // so we can see exactly where the answer lives and how to extract it.
    window.vrKahootResult = function () {
        const all = [...(state._wsLog || []).map(e => ({ dir: 'IN', t: e.t, s: e.s })), ...(state._wsOut || []).map(e => ({ dir: 'OUT', t: e.t, s: e.s }))].sort((a, b) => a.t - b.t);
        const hits = all.filter(e => /correctChoices/i.test(e.s));
        console.log('[VR-Kahoot] packets containing correctChoices:', hits.length);
        hits.forEach((e, i) => {
            console.log('=== result packet', i, '(' + e.dir + ') ===');
            console.log('RAW:', e.s);
            try {
                const p = JSON.parse(e.s); const m = Array.isArray(p) ? p[0] : p;
                const c = (m.data && m.data.content) ? JSON.parse(m.data.content) : m.data;
                console.log('PARSED content:', c);
            } catch (err) { console.log('(parse failed:', err.message + ')'); }
        });
        if (!hits.length) console.log('[VR-Kahoot] none captured yet — answer a question and wait for the result, then re-run.');
    };

    // Timeline: shows WHEN the question, your answer, and the correct-answer result arrive — relative
    // to each other. This decides whether the answer reaches you in time to use it (real-time) or only
    // after the question closes (replay-only).
    window.vrKahootTiming = function () {
        const ev = [];
        (state._wsLog || []).forEach(e => ev.push({ dir: 'IN ', t: e.t, s: e.s }));
        (state._wsOut || []).forEach(e => ev.push({ dir: 'OUT', t: e.t, s: e.s }));
        ev.sort((a, b) => a.t - b.t);
        if (!ev.length) { console.log('[VR-Kahoot] no traffic captured yet'); return; }
        const T0 = ev[0].t;
        const peek = (s) => { try { const p = JSON.parse(s); const m = Array.isArray(p) ? p[0] : p; return (m.data && m.data.content) ? JSON.parse(m.data.content) : (m.data || m); } catch (_) { return undefined; } };
        for (const e of ev) {
            let tag = null;
            if (/correctChoices|"isCorrect"/.test(e.s)) tag = '*** RESULT (correct answer) ***';
            else if (e.dir === 'IN ' && /gameBlockType|numberOfChoices|"type":"quiz"/.test(e.s)) tag = 'QUESTION shown';
            else if (e.dir === 'OUT' && /choice/i.test(e.s)) tag = 'YOUR ANSWER sent';
            if (!tag) continue;
            const c = peek(e.s) || {};
            const info = {};
            ['questionIndex', 'choice', 'correctChoices', 'isCorrect', 'type', 'numberOfChoices'].forEach(k => { if (c && c[k] !== undefined) info[k] = c[k]; });
            console.log('+' + ((e.t - T0) / 1000).toFixed(2) + 's  ' + e.dir + '  ' + tag, info);
        }
        console.log('[VR-Kahoot] ^ if RESULT (correct answer) lands AFTER "YOUR ANSWER sent" by several seconds = answer arrives too late for real-time (replay-only). If it lands within ~0.5s of your answer = real-time possible.');
    };

    // Debug: run vrKahoot() in the page console during a question to see engine state.
    window.vrKahoot = function (qi) {
        const e = AnswerEngine;
        const cur = (typeof qi === 'number') ? qi : Math.max(0, state.currentQuestion);
        const out = {
            features: { answerViewer: state.answerViewer, autoAnswer: state.autoAnswer, autoJoin: state.autoJoin },
            pin: state.pin || null, quizId: state.quizId || null,
            quizLoaded: !!e.quizData, quizTitle: e.quizData ? e.quizData.title : null,
            numQuestions: e.quizData && e.quizData.questions ? e.quizData.questions.length : 0,
            liveQuestion: state.currentQuestion, tilesDetected: 0,
            lastWSBlockKeys: state._lastBlock ? Object.keys(state._lastBlock) : null,
        };
        try { out.tilesDetected = e._getVisibleAnswerBtns().length; } catch (_) {}
        if (e.quizData && e.quizData.questions[cur]) {
            try {
                out.checkedQuestion = cur;
                out.type = e.getQuestionType(cur);
                out.correctAnswer = e.getCorrectTexts(cur);
                out.willHighlightTiles = e.mapCorrectToDOMIndices(cur);
            } catch (err) { out.solveError = String(err); }
        }
        console.log('[VR-Kahoot]', out);
        if (state._lastBlock) console.log('[VR-Kahoot] last WS block:', state._lastBlock);
        return out;
    };

    // Deep probe: harvest every UUID from WS traffic + page + reserve endpoint, then test each
    // against Kahoot's quiz REST API. Tells us definitively whether ANY quiz data is reachable.
    window.vrKahootDump = async function () {
        const UUID = /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/gi;
        const inLog = state._wsLog || [], outLog = state._wsOut || [];
        console.log('[VR-Kahoot] WS in:', inLog.length, 'out:', outLog.length, 'pin:', state.pin, 'quizLoaded:', !!AnswerEngine.quizData);
        // Decode + print every message, content expanded — so we can see results/answers if Kahoot sends them.
        const decode = (s) => { try { const p = JSON.parse(s); const a = Array.isArray(p) ? p : [p]; return a.map(m => ({ ch: m.channel, id: m.data && m.data.id, c: (m.data && m.data.content) ? (() => { try { return JSON.parse(m.data.content); } catch (_) { return m.data.content; } })() : (m.data || m.ext || undefined) })); } catch (_) { return s; } };
        console.log('===== INBOUND (server -> you) ====='); inLog.forEach((e, i) => console.log(i, decode(e.s)));
        console.log('===== OUTBOUND (you -> server) ====='); outLog.forEach((e, i) => console.log(i, decode(e.s)));
        const allBlob = JSON.stringify(inLog) + JSON.stringify(outLog);
        const answerFields = ['correctChoices', 'correctAnswers', 'isCorrect', 'choiceIndex', '\\"choice\\"', 'pointsData', 'correct'].filter(k => allBlob.includes(k.replace(/\\/g, '')));
        console.log('%c[VR-Kahoot] answer-related fields present in WS:', 'font-weight:bold', answerFields.length ? answerFields : 'NONE');
        const uuids = new Set();
        const harvest = (s) => { const m = (s || '').match(UUID); if (m) m.forEach(u => { if (u !== '00000000-0000-0000-0000-000000000000') uuids.add(u.toLowerCase()); }); };
        inLog.forEach(e => harvest(e.s)); outLog.forEach(e => harvest(e.s));
        for (const s of document.querySelectorAll('script')) harvest(s.textContent);
        harvest(location.href); harvest(document.documentElement.innerHTML.slice(0, 200000));
        // reserve/session for this PIN — may expose the quiz reference
        if (state.pin) for (const base of ['https://kahoot.it', 'https://play.kahoot.it']) {
            try {
                const r = await fetch(`${base}/reserve/session/${state.pin}/`, { method: 'GET', cache: 'no-store' });
                const txt = await r.text();
                console.log('[VR-Kahoot] reserve', base, '->', r.status, '| token:', r.headers.get('x-kahoot-session-token') ? 'yes' : 'no');
                console.log('   body:', txt.slice(0, 600));
                harvest(txt);
            } catch (e) { console.log('[VR-Kahoot] reserve', base, 'err', e.message); }
        }
        console.log('[VR-Kahoot] UUIDs found:', [...uuids]);
        // test each UUID against the quiz REST endpoint
        let hit = null;
        for (const u of uuids) {
            for (const url of [`https://kahoot.it/rest/kahoots/${u}`, `https://play.kahoot.it/rest/kahoots/${u}`]) {
                try {
                    const r = await fetch(url, { cache: 'no-store' });
                    if (r.ok) { const d = await r.json(); const q = d.questions ? d : d.kahoot; console.log('%c[VR-Kahoot] ✓ PUBLIC QUIZ FOUND', 'color:lime;font-weight:bold', url, '|', q?.title, '|', (q?.questions || []).length, 'Qs'); hit = u; }
                    else console.log('[VR-Kahoot] ✗', r.status, url);
                } catch (e) { console.log('[VR-Kahoot] ✗ err', url, e.message); }
            }
            if (hit) break;
        }
        console.log(hit ? '[VR-Kahoot] RESULT: quiz IS fetchable (' + hit + ') — answers obtainable, tell Claude.' : '[VR-Kahoot] RESULT: no fetchable quiz — every UUID 404s = private/unlisted, answers NOT obtainable client-side.');
        return { uuids: [...uuids], fetchable: hit };
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
