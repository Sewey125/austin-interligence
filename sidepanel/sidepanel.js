// sidepanel.js

function initializeSidepanel() {
  // --- DOM Elements ---
  const tabBtnChat = document.getElementById('tab-btn-chat');
  const tabBtnHacks = document.getElementById('tab-btn-hacks');
  const tabBtnBrowser = document.getElementById('tab-btn-browser');
  const tabBtnTools = document.getElementById('tab-btn-tools');
  const tabBtnSettings = document.getElementById('tab-btn-settings');
  
  const chatView = document.getElementById('chat-view');
  const hacksView = document.getElementById('hacks-view');
  const browserView = document.getElementById('browser-view');
  const toolsView = document.getElementById('tools-view');
  const settingsView = document.getElementById('settings-view');

  // Tools View Elements
  const molarInput = document.getElementById('molar-input');
  const molarResult = document.getElementById('molar-result');
  const quadA = document.getElementById('quad-a');
  const quadB = document.getElementById('quad-b');
  const quadC = document.getElementById('quad-c');
  const quadResult = document.getElementById('quad-result');
  const convertInput = document.getElementById('convert-input');
  const convertCategory = document.getElementById('convert-category');
  const convertFrom = document.getElementById('convert-from');
  const convertTo = document.getElementById('convert-to');
  const convertResult = document.getElementById('convert-result');

  // AI Chat Elements
  const modelSelect = document.getElementById('model-select');
  const messagesContainer = document.getElementById('messages-container');
  const chatInput = document.getElementById('chat-input');
  const btnSend = document.getElementById('btn-send');
  const btnClearChat = document.getElementById('btn-clear-chat');

  // EP Hacks Elements
  const epConnectionStatus = document.getElementById('ep-connection-status');
  const sidebarSnitchToggle = document.getElementById('sidebar-snitch-toggle');
  const sidebarSkipToggle = document.getElementById('sidebar-skip-toggle');
  const scrapedType = document.getElementById('scraped-type');
  const scrapedAnswer = document.getElementById('scraped-answer');
  const providerSelect = document.getElementById('provider-select');
  const aiAnswerBox = document.getElementById('ai-answer-box');

  // Stealth Browser Elements — the browser owns its own DOM refs inside initBrowser().
  // These two are still referenced by the selection context-menu handler below.
  const browserAddress = document.getElementById('browser-address');
  const btnBrowserGo = document.getElementById('btn-browser-go');

  // Settings Elements
  const geminiKeyInput = document.getElementById('gemini-key');
  const claudeKeyInput = document.getElementById('claude-key');
  const btnSaveSettings = document.getElementById('btn-save-settings');
  const saveStatus = document.getElementById('save-status');

  // Screen Snip and Page Context Elements
  const btnGhostToggle = document.getElementById('btn-ghost-toggle');
  const btnScreenSnip = document.getElementById('btn-screen-snip');
  const btnPageContext = document.getElementById('btn-page-context');
  const badgePageActive = document.getElementById('badge-page-active');
  const imagePreviewContainer = document.getElementById('image-preview-container');
  const imagePreviewImg = document.getElementById('image-preview-img');
  const btnRemoveImage = document.getElementById('btn-remove-image');

  // Ghost skins containers
  const ghostSkinEp = document.getElementById('ghost-skin-ep');
  const ghostSkinDocs = document.getElementById('ghost-skin-docs');
  const ghostSkinSlides = document.getElementById('ghost-skin-slides');

  // --- State Variables ---
  let keys = { gemini: false, claude: false };
  let chatHistory = [];
  let currentScrapedContext = '';
  
  let antiSnitchActive = true;
  let autoSkipActive = false;

  // Query parameters from host page
  const urlParams = new URLSearchParams(window.location.search);
  const parentHost = urlParams.get('host') || '';
  const parentUrl = urlParams.get('url') || '';

  let croppedImageBase64 = null;
  let webpageContextText = '';
  let webpageContextTitle = '';
  let pendingSnipSolve = false;

  // --- Tab Switching ---
  const tabBtnMessages = document.getElementById('tab-btn-messages');
  const messagesView = document.getElementById('messages-view');
  const tabBtnKahoot = document.getElementById('tab-btn-kahoot');
  const kahootView = document.getElementById('kahoot-view');
  const tabBtnLocalAI = document.getElementById('tab-btn-localai');
  const localaiView = document.getElementById('localai-view');

  const tabButtons = [tabBtnChat, tabBtnHacks, tabBtnBrowser, tabBtnTools, tabBtnSettings, tabBtnMessages, tabBtnKahoot, tabBtnLocalAI];
  const views = [chatView, hacksView, browserView, toolsView, settingsView, messagesView, kahootView, localaiView];

  function switchTab(activeBtn, targetView) {
    tabButtons.forEach(btn => btn.classList.remove('active'));
    views.forEach(v => v.classList.remove('active'));
    
    activeBtn.classList.add('active');
    targetView.classList.add('active');
  }

  tabBtnChat.addEventListener('click', () => switchTab(tabBtnChat, chatView));
  tabBtnHacks.addEventListener('click', () => switchTab(tabBtnHacks, hacksView));
  tabBtnBrowser.addEventListener('click', () => switchTab(tabBtnBrowser, browserView));
  tabBtnTools.addEventListener('click', () => switchTab(tabBtnTools, toolsView));
  tabBtnSettings.addEventListener('click', () => switchTab(tabBtnSettings, settingsView));
  tabBtnMessages.addEventListener('click', () => switchTab(tabBtnMessages, messagesView));
  tabBtnKahoot.addEventListener('click', () => switchTab(tabBtnKahoot, kahootView));
  if (tabBtnLocalAI) tabBtnLocalAI.addEventListener('click', () => switchTab(tabBtnLocalAI, localaiView));

  // --- Local AI Engine Selector Logic ---
  const localEngineSelect = document.getElementById('local-engine-select');
  const ollamaGroup = document.getElementById('ollama-settings-group');
  const chromeAIGroup = document.getElementById('chrome-ai-settings-group');
  
  if (localEngineSelect) {
    localEngineSelect.addEventListener('change', (e) => {
      if (e.target.value === 'ollama') {
        ollamaGroup.style.display = 'block';
        chromeAIGroup.style.display = 'none';
      } else {
        ollamaGroup.style.display = 'none';
        chromeAIGroup.style.display = 'block';
      }
    });
  }

  // --- Initialize Configs & History ---
  loadSettings();
  loadChatHistory();
  initEPState();
  initBrowser();
  initTools();
  initPureScrapeToggles();
  initKahootToggles();
  initDataControls();

  // --- Auto-resize input ---
  chatInput.addEventListener('input', () => {
    chatInput.style.height = 'auto';
    chatInput.style.height = Math.min(chatInput.scrollHeight, 80) + 'px';
  });

  // --- Theme System ---
  const THEME_DEFS = {
    blurple: {
      dark: {
        '--primary-rgb':   '99,102,241',  '--primary-hover': 'rgb(129,140,248)',
        '--bg-dark-rgb':   '18,18,20',    '--bg-panel-rgb':  '24,24,27',    '--bg-input-rgb':  '39,39,42',
        '--text-main':     '#e4e4e7',     '--text-muted':    '#a1a1aa',     '--text-faint':    '#71717a',
        '--secondary':     '#4f46e5',
        '--border-color':  'rgba(255,255,255,0.07)', '--border-strong': 'rgba(255,255,255,0.12)', '--border-glow': 'rgba(255,255,255,0.1)',
      },
      light: {
        '--primary-rgb':   '79,70,229',   '--primary-hover': 'rgb(67,56,202)',
        '--bg-dark-rgb':   '248,248,252', '--bg-panel-rgb':  '255,255,255', '--bg-input-rgb':  '241,241,248',
        '--text-main':     '#18181b',     '--text-muted':    '#52525b',     '--text-faint':    '#a1a1aa',
        '--secondary':     '#4338ca',
        '--border-color':  'rgba(0,0,0,0.08)', '--border-strong': 'rgba(0,0,0,0.15)', '--border-glow': 'rgba(79,70,229,0.1)',
      },
    },
    sequoia: {
      dark: {
        '--primary-rgb':   '194,100,66',  '--primary-hover': 'rgb(222,142,104)',
        '--bg-dark-rgb':   '26,19,16',    '--bg-panel-rgb':  '32,25,18',    '--bg-input-rgb':  '40,32,26',
        '--text-main':     '#e8dbd0',     '--text-muted':    '#7a6858',     '--text-faint':    '#4a3828',
        '--secondary':     '#9e3822',
        '--border-color':  'rgba(194,100,66,0.1)', '--border-strong': 'rgba(194,100,66,0.18)', '--border-glow': 'rgba(194,100,66,0.12)',
      },
      light: {
        '--primary-rgb':   '180,80,48',   '--primary-hover': 'rgb(155,60,30)',
        '--bg-dark-rgb':   '250,246,242', '--bg-panel-rgb':  '255,255,255', '--bg-input-rgb':  '245,238,230',
        '--text-main':     '#1c0e06',     '--text-muted':    '#5a4030',     '--text-faint':    '#9a7a68',
        '--secondary':     '#9e3822',
        '--border-color':  'rgba(0,0,0,0.08)', '--border-strong': 'rgba(0,0,0,0.14)', '--border-glow': 'rgba(180,80,48,0.12)',
      },
    },
    midnight: {
      dark: {
        '--primary-rgb':   '96,165,250',  '--primary-hover': 'rgb(147,197,253)',
        '--bg-dark-rgb':   '12,15,26',    '--bg-panel-rgb':  '17,22,34',    '--bg-input-rgb':  '24,32,53',
        '--text-main':     '#dbeafe',     '--text-muted':    '#5e80a0',     '--text-faint':    '#3a5070',
        '--secondary':     '#1d4ed8',
        '--border-color':  'rgba(96,165,250,0.1)', '--border-strong': 'rgba(96,165,250,0.18)', '--border-glow': 'rgba(96,165,250,0.12)',
      },
      light: {
        '--primary-rgb':   '37,99,235',   '--primary-hover': 'rgb(29,78,216)',
        '--bg-dark-rgb':   '239,246,255', '--bg-panel-rgb':  '255,255,255', '--bg-input-rgb':  '225,240,255',
        '--text-main':     '#0f172a',     '--text-muted':    '#334155',     '--text-faint':    '#64748b',
        '--secondary':     '#1d4ed8',
        '--border-color':  'rgba(0,0,0,0.08)', '--border-strong': 'rgba(0,0,0,0.14)', '--border-glow': 'rgba(37,99,235,0.12)',
      },
    },
    dusk: {
      dark: {
        '--primary-rgb':   '192,132,252', '--primary-hover': 'rgb(216,180,254)',
        '--bg-dark-rgb':   '18,15,24',    '--bg-panel-rgb':  '26,20,36',    '--bg-input-rgb':  '35,28,48',
        '--text-main':     '#f3e8ff',     '--text-muted':    '#8060a0',     '--text-faint':    '#503060',
        '--secondary':     '#7c3aed',
        '--border-color':  'rgba(192,132,252,0.1)', '--border-strong': 'rgba(192,132,252,0.18)', '--border-glow': 'rgba(192,132,252,0.12)',
      },
      light: {
        '--primary-rgb':   '147,51,234',  '--primary-hover': 'rgb(126,34,206)',
        '--bg-dark-rgb':   '250,245,255', '--bg-panel-rgb':  '255,255,255', '--bg-input-rgb':  '243,232,255',
        '--text-main':     '#1a0a2e',     '--text-muted':    '#52475e',     '--text-faint':    '#8b80a0',
        '--secondary':     '#7c3aed',
        '--border-color':  'rgba(0,0,0,0.08)', '--border-strong': 'rgba(0,0,0,0.14)', '--border-glow': 'rgba(147,51,234,0.12)',
      },
    },
  };

  function applyTheme(name, mode) {
    mode = mode || 'dark';
    const palette = THEME_DEFS[name] || THEME_DEFS.blurple;
    const t = palette[mode] || palette.dark;
    const root = document.documentElement;
    for (const [p, v] of Object.entries(t)) root.style.setProperty(p, v);
    root.style.colorScheme = mode;
    document.querySelectorAll('.theme-swatch').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.theme === name);
    });
    document.querySelectorAll('.mode-pill-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    chrome.storage.local.set({ austin_theme: name, austin_theme_mode: mode });
  }

  document.querySelectorAll('.theme-swatch').forEach(btn => {
    btn.addEventListener('click', () => {
      const activeMode = document.querySelector('.mode-pill-btn.active')?.dataset.mode || 'dark';
      applyTheme(btn.dataset.theme, activeMode);
    });
  });

  document.querySelectorAll('.mode-pill-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const activeSwatch = document.querySelector('.theme-swatch.active');
      applyTheme(activeSwatch ? activeSwatch.dataset.theme : 'blurple', btn.dataset.mode);
    });
  });

  // --- Settings Controller ---
  function loadSettings() {
    chrome.storage.local.get([
      'gemini_api_key',
      'claude_api_key',
      'preferred_model',
      'ollama_url',
      'ollama_model',
      'local_engine',
      'austin_sidebar_opacity',
      'austin_sidebar_blur',
      'austin_theme',
      'austin_theme_mode'
    ], (result) => {
      geminiKeyInput.value = result.gemini_api_key || '';
      claudeKeyInput.value = result.claude_api_key || '';

      const ollamaUrlInput = document.getElementById('ollama-url');
      const ollamaModelInput = document.getElementById('ollama-model');
      const localEngineSelect = document.getElementById('local-engine-select');

      if (ollamaUrlInput && result.ollama_url) ollamaUrlInput.value = result.ollama_url;
      if (ollamaModelInput && result.ollama_model) ollamaModelInput.value = result.ollama_model;
      if (localEngineSelect && result.local_engine) {
        localEngineSelect.value = result.local_engine;
        localEngineSelect.dispatchEvent(new Event('change'));
      }

      keys.gemini = !!result.gemini_api_key;
      keys.claude = !!result.claude_api_key;

      if (result.preferred_model) {
        modelSelect.value = result.preferred_model;
      }

      applyTheme(result.austin_theme || 'blurple', result.austin_theme_mode || 'dark');
    });
  }

  btnSaveSettings.addEventListener('click', () => {
    const geminiKey = geminiKeyInput.value.trim();
    const claudeKey = claudeKeyInput.value.trim();
    const model = modelSelect.value;
    const ollamaUrl = document.getElementById('ollama-url')?.value.trim() || 'http://localhost:11434/api/generate';
    const ollamaModel = document.getElementById('ollama-model')?.value.trim() || 'llama3';
    const localEngine = document.getElementById('local-engine-select')?.value || 'ollama';

    chrome.storage.local.set({
      gemini_api_key: geminiKey,
      claude_api_key: claudeKey,
      preferred_model: model,
      ollama_url: ollamaUrl,
      ollama_model: ollamaModel,
      local_engine: localEngine
    }, () => {
      keys.gemini = !!geminiKey;
      keys.claude = !!claudeKey;

      saveStatus.textContent = 'Configuration saved!';
      saveStatus.className = 'save-status success';
      
      // Sync controls back to injection page if active
      syncControlsToPage();

      alert('API Key and Configuration saved successfully!');

      setTimeout(() => {
        saveStatus.textContent = '';
        saveStatus.className = 'save-status';
      }, 3000);
    });
  });

  // --- Chat View Controller ---
  function loadChatHistory() {
    chrome.storage.local.get(['chat_history'], (result) => {
      chatHistory = result.chat_history || [];
      if (chatHistory.length > 0) {
        messagesContainer.innerHTML = '';
        chatHistory.forEach(msg => {
          appendMessageUI(msg.role, msg.content);
        });
        scrollToBottom();
      }
    });
  }

  function saveChatHistory() {
    chrome.storage.local.set({ chat_history: chatHistory });
  }

  btnClearChat.addEventListener('click', () => {
    if (confirm('Clear chat history?')) {
      chatHistory = [];
      saveChatHistory();
      messagesContainer.innerHTML = `
        <div class="chat-welcome">
          <div class="welcome-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg></div>
          <h3>AI Chat Workspace</h3>
          <p>Query Gemini and Claude models directly in the sidebar.</p>
        </div>
      `;
    }
  });

  function isHtmlContent(text) {
    return /<(svg|canvas|html|!DOCTYPE)[^>]*>/i.test(text) ||
           /```html[\s\S]*?```/i.test(text);
  }

  function extractHtml(text) {
    const codeBlock = text.match(/```(?:html)?\s*([\s\S]*?)```/i);
    if (codeBlock) return codeBlock[1].trim();
    return text.trim();
  }

  function formatMarkdown(text) {
    if (!text) return '';
    let escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // Code blocks
    escaped = escaped.replace(/```(\w*)\n([\s\S]*?)```/g, (match, lang, code) => {
      return `<pre><code class="language-${lang}">${code.trim()}</code></pre>`;
    });

    // Inline code
    escaped = escaped.replace(/`([^`]+)`/g, '<code>$1</code>');

    // Bold text
    escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    return escaped.replace(/\n/g, '<br>');
  }

  function addMessageActions(bubble, content) {
    const ICON_SPEAK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>';
    const ICON_STOP  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="1"></rect></svg>';
    const ICON_TYPE  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 16h10"></path></svg>';

    const actionsDiv = document.createElement('div');
    actionsDiv.style.marginTop = '12px';
    actionsDiv.style.display = 'flex';
    actionsDiv.style.justifyContent = 'flex-end';
    actionsDiv.style.gap = '6px';

    const typeBtn = document.createElement('button');
    typeBtn.className = 'msg-action-btn';
    typeBtn.innerHTML = ICON_TYPE + '<span>Auto-Type</span>';
    typeBtn.onclick = () => {
      if (typeBtn.disabled) return;
      typeBtn.disabled = true;
      let cd = 3;
      typeBtn.innerHTML = ICON_TYPE + `<span>Focus target… (${cd}s)</span>`;
      const iv = setInterval(() => {
        cd--;
        if (cd > 0) {
          typeBtn.innerHTML = ICON_TYPE + `<span>Focus target… (${cd}s)</span>`;
        } else {
          clearInterval(iv);
          typeBtn.disabled = false;
          typeBtn.innerHTML = ICON_TYPE + '<span>Auto-Type</span>';
          chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
            if (tabs[0]) {
              chrome.tabs.sendMessage(tabs[0].id, {type: 'EXECUTE_AUTO_TYPE', text: content})
                .catch((err) => console.warn("Could not send auto-type command to tab:", err));
            }
          });
        }
      }, 1000);
    };

    const speakBtn = document.createElement('button');
    speakBtn.className = 'msg-action-btn';
    speakBtn.style.minWidth = '78px';
    speakBtn.style.justifyContent = 'center';
    speakBtn.innerHTML = ICON_SPEAK + '<span>Speak</span>';
    speakBtn.onclick = () => {
      try {
        if (window.speechSynthesis.speaking) {
          window.speechSynthesis.cancel();
          speakBtn.innerHTML = ICON_SPEAK + '<span>Speak</span>';
          return;
        }
        const clean = content.replace(/[*#`_>~]/g, '').replace(/\s+/g, ' ').trim();
        const u = new SpeechSynthesisUtterance(clean);
        u.rate = 1;
        u.onend = () => { speakBtn.innerHTML = ICON_SPEAK + '<span>Speak</span>'; };
        speakBtn.innerHTML = ICON_STOP + '<span>Stop</span>';
        window.speechSynthesis.speak(u);
      } catch (_) {}
    };

    actionsDiv.appendChild(speakBtn);
    actionsDiv.appendChild(typeBtn);
    bubble.appendChild(actionsDiv);
  }

  function appendMessageUI(role, content, imageUrl = null) {
    const welcome = messagesContainer.querySelector('.chat-welcome');
    if (welcome) welcome.remove();

    const bubble = document.createElement('div');
    bubble.className = `message-bubble ${role}`;

    if (role === 'error') {
      bubble.textContent = content;
    } else if (role === 'loading') {
      bubble.innerHTML = `
        <div class="typing-container">
          <span class="thinking-text">Thinking</span>
          <div class="typing-indicator">
            <span></span>
            <span></span>
            <span></span>
          </div>
        </div>
      `;
    } else if (role === 'assistant' && isHtmlContent(content)) {
      const htmlSrc = extractHtml(content);
      const iframe = document.createElement('iframe');
      iframe.srcdoc = htmlSrc;
      iframe.style.cssText = 'width:100%;min-height:300px;border:none;border-radius:8px;background:#fff;display:block;';
      iframe.sandbox = 'allow-scripts';
      iframe.onload = () => {
        try {
          const h = iframe.contentDocument.body.scrollHeight;
          if (h > 50) iframe.style.height = h + 16 + 'px';
        } catch(e) {}
      };
      bubble.style.maxWidth = '100%';
      bubble.style.background = 'transparent';
      bubble.style.border = 'none';
      bubble.style.padding = '0';
      bubble.appendChild(iframe);
    } else {
      bubble.innerHTML = formatMarkdown(content);
      if (imageUrl) {
        const img = document.createElement('img');
        img.src = imageUrl;
        img.style.maxWidth = '100%';
        img.style.borderRadius = '8px';
        img.style.marginTop = '8px';
        img.style.display = 'block';
        bubble.appendChild(img);
      }
      if (role === 'assistant') {
        addMessageActions(bubble, content);
      }
    }
    
    messagesContainer.appendChild(bubble);
    scrollToBottom();
    return bubble;
  }

  function scrollToBottom() {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }

  // Keep the view pinned to the newest text while streaming, but don't yank the user
  // back down if they've scrolled up to read something. Pass force=true to always snap.
  function autoScroll(force) {
    const distanceFromBottom =
      messagesContainer.scrollHeight - messagesContainer.scrollTop - messagesContainer.clientHeight;
    if (force || distanceFromBottom < 90) {
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }
  }

  btnSend.addEventListener('click', handleSendMessage);
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  });

  async function handleSendMessage() {
    const text = chatInput.value.trim();
    if (!text && !croppedImageBase64) return;

    chatInput.value = '';
    chatInput.style.height = '36px';

    appendMessageUI('user', text, croppedImageBase64);
    chatHistory.push({ role: 'user', content: text || '[Sent Image]' });
    saveChatHistory();

    const loadingBubble = appendMessageUI('loading', '');
    const model = modelSelect.value;
    
    let provider = 'gemini';
    if (model.startsWith('claude')) provider = 'claude';
    if (model === 'local-offline') {
      const engine = document.getElementById('local-engine-select')?.value || 'ollama';
      provider = engine;
    }

    let finalPrompt = text;
    if (webpageContextText) {
      finalPrompt = `[Webpage Context: Title: "${webpageContextTitle}"\nURL: "${parentUrl}"\nContent: "${webpageContextText.slice(0, 15000)}"]\n\nUser Question: ${text || 'Explain or summarize this page.'}`;
    }

    const sendImage = croppedImageBase64;

    // Reset preview/badge state
    if (croppedImageBase64) {
      croppedImageBase64 = null;
      imagePreviewContainer.style.display = 'none';
      imagePreviewImg.src = '';
    }
    if (webpageContextText) {
      webpageContextText = '';
      webpageContextTitle = '';
      badgePageActive.style.display = 'none';
    }

    if (provider === 'chrome_ai') {
      // Execute directly in the sidepanel using Chrome's built-in AI
      try {
        if (!window.ai || !window.ai.createTextSession) {
          throw new Error("window.ai is not available. Please ensure chrome://flags/#prompt-api-for-gemini-nano is enabled.");
        }
        const session = await window.ai.createTextSession();
        // Construct prompt with history context
        let historyContext = chatHistory.slice(-7, -1).map(m => `${m.role === 'user' ? 'Human' : 'Assistant'}: ${m.content}`).join('\n');
        let fullPrompt = historyContext ? `${historyContext}\nHuman: ${finalPrompt}\nAssistant:` : finalPrompt;
        
        const response = await session.prompt(fullPrompt);
        loadingBubble.remove();
        appendMessageUI('assistant', response);
        chatHistory.push({ role: 'assistant', content: response });
        saveChatHistory();
      } catch (err) {
        loadingBubble.remove();
        appendMessageUI('error', `Chrome AI Error: ${err.message}`);
      }
    } else {
      const bgPayload = {
        provider,
        model: provider === 'ollama' ? (document.getElementById('ollama-model')?.value || 'llama3') : model,
        prompt: finalPrompt,
        image: sendImage,
        history: chatHistory.slice(-7, -1)
      };

      if (provider === 'ollama') {
        bgPayload.ollamaUrl = document.getElementById('ollama-url')?.value.trim() || 'http://localhost:11434/api/generate';
        bgPayload.model = document.getElementById('ollama-model')?.value.trim() || 'llama3';
        
        chrome.runtime.sendMessage({ type: 'ASK_AI', ...bgPayload }, (response) => {
          loadingBubble.remove();
          if (response?.success) {
            appendMessageUI('assistant', response.data);
            chatHistory.push({ role: 'assistant', content: response.data });
            saveChatHistory();
          } else {
            appendMessageUI('error', response?.error || 'Failed to contact Ollama server.');
          }
        });
        return;
      }

      // Streaming for Gemini and Claude — done directly in the panel. This page is an
      // extension document that has host_permissions for both API hosts, so it can fetch
      // them cross-origin and read the SSE stream itself. Routing the stream through the
      // service worker is unreliable (MV3 workers buffer/stall streamed response bodies
      // and can be killed mid-response), which is why streamed replies showed nothing.
      loadingBubble.remove();

      const streamBubble = document.createElement('div');
      streamBubble.className = 'message-bubble assistant msg-enter';
      const contentSpan = document.createElement('span');
      // The blinking caret is a CSS ::after on this element, so it always hugs the end
      // of the live-rendered markdown without us managing a separate cursor node.
      contentSpan.className = 'stream-content stream-live';
      streamBubble.appendChild(contentSpan);
      messagesContainer.appendChild(streamBubble);
      autoScroll(true);

      let accumulated = '';
      let renderQueued = false;
      // Render markdown progressively (not just at the end) so there's no jarring
      // reflow when the reply completes. Throttle to one paint per frame so a burst
      // of small SSE deltas can't thrash layout.
      function paintStream() {
        renderQueued = false;
        contentSpan.innerHTML = formatMarkdown(accumulated);
        autoScroll();
      }

      streamChat(bgPayload, (piece) => {
        accumulated += piece;
        if (!renderQueued) {
          renderQueued = true;
          requestAnimationFrame(paintStream);
        }
      }).then((full) => {
        const finalText = full || accumulated;
        if (isHtmlContent(finalText)) {
          streamBubble.remove();
          appendMessageUI('assistant', finalText);
        } else {
          contentSpan.classList.remove('stream-live');
          contentSpan.innerHTML = formatMarkdown(finalText);
          addMessageActions(streamBubble, finalText);
        }
        chatHistory.push({ role: 'assistant', content: finalText });
        saveChatHistory();
        autoScroll();
      }).catch((err) => {
        streamBubble.className = 'message-bubble error';
        streamBubble.textContent = err.message || 'Failed to contact AI API.';
      });
    }
  }

  // Stream a chat completion straight from the panel. Calls onChunk(pieceText) for each
  // delta as it arrives and resolves with the full text. Throws on HTTP/API errors so the
  // caller can show them inline (no more silent "nothing happened").
  async function streamChat({ provider, model, prompt, image, history }, onChunk) {
    let base64Data = null;
    if (image) base64Data = image.startsWith('data:') ? image.split(',')[1] : image;

    let url, headers, body;
    if (provider === 'claude') {
      const { claude_api_key } = await chrome.storage.local.get('claude_api_key');
      if (!claude_api_key) throw new Error('Missing Claude API Key. Configure it in the Settings panel.');
      url = 'https://api.anthropic.com/v1/messages';
      headers = {
        'content-type': 'application/json',
        'x-api-key': claude_api_key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      };
      const messages = (history || []).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
      const userContent = [];
      if (base64Data) userContent.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: base64Data } });
      if (prompt) userContent.push({ type: 'text', text: prompt });
      if (!userContent.length) userContent.push({ type: 'text', text: '' });
      messages.push({ role: 'user', content: userContent });
      body = { model: model || 'claude-haiku-4-5', max_tokens: 1024, stream: true, messages };
    } else {
      const { gemini_api_key } = await chrome.storage.local.get('gemini_api_key');
      if (!gemini_api_key) throw new Error('Missing Gemini API Key. Configure it in the Settings panel.');
      const targetModel = model || 'gemini-2.0-flash';
      url = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:streamGenerateContent?alt=sse&key=${gemini_api_key}`;
      headers = { 'Content-Type': 'application/json' };
      const contents = (history || []).map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
      const parts = [];
      if (prompt) parts.push({ text: prompt });
      if (base64Data) parts.push({ inlineData: { mimeType: 'image/png', data: base64Data } });
      if (!parts.length) parts.push({ text: '' });
      contents.push({ role: 'user', parts });
      body = { contents };
    }

    const resp = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!resp.ok || !resp.body) {
      const errBody = await resp.json().catch(() => ({}));
      const msg = errBody?.error?.message || `HTTP ${resp.status}`;
      throw new Error(`${provider === 'claude' ? 'Anthropic' : 'Google'} API: ${msg}`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '', full = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith('data:')) continue;
        const raw = t.slice(5).trim();
        if (!raw || raw === '[DONE]') continue;
        let json;
        try { json = JSON.parse(raw); } catch (_) { continue; }
        let piece = '';
        if (provider === 'claude') {
          if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') piece = json.delta.text || '';
          else if (json.type === 'error') throw new Error(`Anthropic API: ${json.error?.message || 'stream error'}`);
        } else {
          piece = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
        }
        if (piece) { full += piece; onChunk(piece); }
      }
    }
    return full;
  }

  // --- EP Hacks Sync Controller ---
  function initEPState() {
    // Get initial EP state
    chrome.storage.local.get(['ep_hacks_state', 'ep_hacks_state_control'], (result) => {
      const state = result.ep_hacks_state;
      const controls = result.ep_hacks_state_control || { antiSnitchActive: true, autoSkipActive: false };

      antiSnitchActive = controls.antiSnitchActive;
      autoSkipActive = controls.autoSkipActive;

      updateToggleUI(sidebarSnitchToggle, antiSnitchActive);
      updateToggleUI(sidebarSkipToggle, autoSkipActive);

      if (state) {
        updateEPStateUI(state);
      }
    });

    // Toggle click listeners
    sidebarSnitchToggle.addEventListener('click', () => {
      antiSnitchActive = !antiSnitchActive;
      updateToggleUI(sidebarSnitchToggle, antiSnitchActive);
      syncControlsToPage();
    });

    sidebarSkipToggle.addEventListener('click', () => {
      autoSkipActive = !autoSkipActive;
      updateToggleUI(sidebarSkipToggle, autoSkipActive);
      syncControlsToPage();
    });

  }

  function updateToggleUI(el, active) {
    if (active) {
      el.classList.add('active');
    } else {
      el.classList.remove('active');
    }
  }

  // --- EP pure-scrape (no-AI) answer revealer toggles ---
  // These persist to the storage keys ep.js reads (via content-isolated.js +
  // background.js). Generic: each toggle just flips one boolean storage key.
  function wireStorageToggle(el, key) {
    if (!el) return;
    chrome.storage.local.get([key], (r) => updateToggleUI(el, !!r[key]));
    el.addEventListener('click', () => {
      const active = !el.classList.contains('active');
      updateToggleUI(el, active);
      chrome.storage.local.set({ [key]: active });
    });
  }

  function initPureScrapeToggles() {
    wireStorageToggle(document.getElementById('sidebar-ep-answers-toggle'), 'ep_answers');
    wireStorageToggle(document.getElementById('sidebar-ep-autocomplete-toggle'), 'ep_autocomplete');
    wireStorageToggle(document.getElementById('sidebar-ep-autoplay-toggle'), 'ep_autoplay');
    wireStorageToggle(document.getElementById('sidebar-ep-skipbtns-toggle'), 'ep_skipbtns');
    wireStorageToggle(document.getElementById('sidebar-ep-exambpass-toggle'), 'ep_exambpass');
  }

  // --- Kahoot helper toggles ---
  function initKahootToggles() {
    wireStorageToggle(document.getElementById('sidebar-kahoot-answers-toggle'), 'kahoot_answers');
    wireStorageToggle(document.getElementById('sidebar-kahoot-autoanswer-toggle'), 'kahoot_autoanswer');
    wireStorageToggle(document.getElementById('sidebar-kahoot-autojoin-toggle'), 'kahoot_autojoin');
    wireStorageToggle(document.getElementById('sidebar-kahoot-stealth-toggle'), 'kahoot_stealth');
  }

  // --- Settings → Data management ---
  function initDataControls() {
    const clearBtn = document.getElementById('btn-clear-chat-history');
    const resetBtn = document.getElementById('btn-reset-extension');

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (!confirm('Clear all saved chat history?')) return;
        chatHistory = [];
        saveChatHistory();
        messagesContainer.innerHTML = `
          <div class="chat-welcome">
            <div class="welcome-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg></div>
            <h3>AI Chat Workspace</h3>
            <p>Query Gemini and Claude models directly in the sidebar.</p>
          </div>
        `;
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (!confirm('Reset the extension? This clears your API keys, settings, and all data. This cannot be undone.')) return;
        chrome.storage.local.clear(() => location.reload());
      });
    }
  }


  function syncControlsToPage() {
    chrome.storage.local.set({
      ep_hacks_state_control: {
        antiSnitchActive,
        autoSkipActive,
        preferredProvider: providerSelect.value
      }
    });
  }

  providerSelect.addEventListener('change', syncControlsToPage);

  function updateEPStateUI(state) {
    epConnectionStatus.textContent = 'Connected';
    epConnectionStatus.className = 'status-badge connected';

    if (state.lastType) {
      scrapedType.textContent = 
        state.lastType === 'maths'      ? 'Maths Formula' :
        state.lastType === 'mcq'        ? 'Multiple Choice' :
        state.lastType === 'gaps'       ? 'Fill in Gaps' :
        state.lastType === 'dropdown'   ? 'Dropdown' :
        state.lastType === 'scratchpad' ? 'Model Answer' :
        state.lastType === 'ai'         ? 'AI Suggested' : 'Standard text';
      scrapedType.classList.remove('empty');
    } else {
      scrapedType.textContent = 'Waiting for active question...';
      scrapedType.classList.add('empty');
    }

    if (state.lastAnswer) {
      if (state.lastAnswerIsHTML) {
        scrapedAnswer.innerHTML = state.lastAnswer;
        scrapedAnswer.style.display = 'block';
        scrapedAnswer.style.textAlign = 'left';
      } else {
        scrapedAnswer.textContent = state.lastAnswer;
        scrapedAnswer.style.display = 'flex';
        scrapedAnswer.style.textAlign = 'center';
      }
      scrapedAnswer.classList.remove('empty');
      
      // Update AI answer box if the state was solved by AI
      if (state.lastType === 'ai') {
        aiAnswerBox.textContent = state.lastAnswer;
        aiAnswerBox.classList.remove('empty');
      } else {
        // Reset/clear AI answer box for local scraped questions to avoid confusion
        aiAnswerBox.textContent = 'No suggestions yet. Trigger Ask AI helper to query.';
        aiAnswerBox.classList.add('empty');
      }
    } else {
      scrapedAnswer.textContent = 'N/A';
      scrapedAnswer.style.display = 'flex';
      scrapedAnswer.style.textAlign = 'center';
      scrapedAnswer.classList.add('empty');
      
      aiAnswerBox.textContent = 'No suggestions yet. Trigger Ask AI helper to query.';
      aiAnswerBox.classList.add('empty');
    }

    currentScrapedContext = state.lastQuestionText || '';
  }

  // --- Listen for EP state changes ---
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.ep_hacks_state) {
      updateEPStateUI(changes.ep_hacks_state.newValue);
    }
  });

  // --- Stealth Browser Controller (multi-tab) ---
  function initBrowser() {
    const HOME_URL = 'https://www.google.com/webhp?igu=1';

    // Inline icons (line style, matching the rest of the UI)
    const ICON = {
      reload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>',
      stop:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
      lock:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>',
      warn:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>',
      search: '<svg class="br-sgfav" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>',
    };

    const el = {
      tabs:     document.getElementById('br-tabs'),
      newtab:   document.getElementById('br-newtab'),
      back:     document.getElementById('btn-browser-back'),
      fwd:      document.getElementById('btn-browser-forward'),
      reload:   document.getElementById('btn-browser-reload'),
      home:     document.getElementById('br-home'),
      secure:   document.getElementById('br-secure'),
      favicon:  document.getElementById('br-favicon'),
      addr:     document.getElementById('browser-address'),
      bookmark: document.getElementById('br-bookmark'),
      go:       document.getElementById('btn-browser-go'),
      suggest:  document.getElementById('br-suggest'),
      menuBtn:  document.getElementById('br-menu-btn'),
      menu:     document.getElementById('br-menu'),
      progress: document.getElementById('br-progress'),
      marks:    document.getElementById('br-bookmarks'),
      frames:   document.getElementById('br-frames'),
      private:  document.getElementById('br-private'),
      privateBadge: document.getElementById('br-private-badge'),
    };

    const tabs = [];               // { id, stack:[url], si, title, favicon, zoom, loading, loaded }
    const frames = new Map();      // tabId -> <iframe>
    let activeId = null;
    let bookmarks = [];            // { url, title }
    let history = [];              // { url, title, ts }
    let progTimer = null;
    let incognito = false;         // private mode: don't log history or restore the session

    const uid = () => 't' + Math.random().toString(36).slice(2, 9);
    const active = () => tabs.find(t => t.id === activeId) || null;
    const curUrl = (t) => (t && t.si >= 0 ? t.stack[t.si] : '');
    const esc = (s) => (s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function resolveUrl(input) {
      let s = (input || '').trim();
      if (!s) return null;
      if (/^(https?|file|chrome|about):/i.test(s)) return s;
      const looksDomain = /^[^\s]+\.[^\s]{2,}(\/.*)?$/.test(s) && !s.includes(' ');
      if (looksDomain) return 'https://' + s;
      return 'https://www.google.com/search?igu=1&q=' + encodeURIComponent(s);
    }
    function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return url || ''; } }
    function faviconFor(url) { try { return 'https://www.google.com/s2/favicons?sz=32&domain=' + new URL(url).hostname; } catch (_) { return ''; } }

    function persist() {
      chrome.storage.local.set({
        br_bookmarks: bookmarks,
        br_history: history.slice(-300),
        // In private mode we never write the open tabs, so a private session can't be restored.
        br_session: incognito ? [] : tabs.map(t => ({ url: curUrl(t), title: t.title })),
      });
    }

    // ---- iframe lifecycle ----
    function makeFrame(tab) {
      const f = document.createElement('iframe');
      f.className = 'br-frame';
      f.setAttribute('allow', 'clipboard-read; clipboard-write; autoplay; encrypted-media; fullscreen; picture-in-picture');
      f.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
      f.style.display = 'none';
      f.addEventListener('load', () => {
        tab.loading = false;
        finishProgress();
        // best-effort real title (same-origin frames only; cross-origin throws)
        try { const d = f.contentDocument; if (d && d.title) tab.title = d.title; } catch (_) {}
        renderAll();
      });
      frames.set(tab.id, f);
      el.frames.appendChild(f);
      return f;
    }
    function loadFrame(tab) {
      const f = frames.get(tab.id) || makeFrame(tab);
      const url = curUrl(tab);
      if (!url) return;
      tab.loading = true;
      tab.loaded = true;
      startProgress();
      f.src = url;
    }

    // ---- navigation stack ----
    function pushNav(tab, url) {
      tab.stack = tab.stack.slice(0, tab.si + 1);
      tab.stack.push(url);
      tab.si = tab.stack.length - 1;
    }
    function navigate(input) {
      const url = resolveUrl(input);
      if (!url) return;
      let tab = active();
      if (!tab) { createTab(url); return; }
      pushNav(tab, url);
      tab.favicon = faviconFor(url);
      tab.title = hostOf(url);
      loadFrame(tab);
      addHistory(url);
      renderAll();
    }
    function goBack() { const t = active(); if (t && t.si > 0) { t.si--; loadFrame(t); renderAll(); } }
    function goForward() { const t = active(); if (t && t.si < t.stack.length - 1) { t.si++; loadFrame(t); renderAll(); } }
    function reloadOrStop() {
      const t = active(); if (!t) return;
      const f = frames.get(t.id); if (!f) return;
      if (t.loading) { f.src = 'about:blank'; tab_stop(t); }
      else loadFrame(t);
    }
    function tab_stop(t) { t.loading = false; finishProgress(); renderAll(); }

    // ---- tabs ----
    function createTab(url, opts) {
      const activate = !opts || opts.activate !== false;
      const tab = { id: uid(), stack: [], si: -1, title: 'New Tab', favicon: '', zoom: 1, loading: false, loaded: false };
      tabs.push(tab);
      makeFrame(tab);
      if (url) { pushNav(tab, url); tab.favicon = faviconFor(url); tab.title = hostOf(url); }
      if (activate) {
        activeId = tab.id;
        if (url) { loadFrame(tab); addHistory(url); }
      }
      renderAll();
      persist();
      return tab;
    }
    function activateTab(id) {
      activeId = id;
      const t = active();
      if (t && !t.loaded && curUrl(t)) loadFrame(t);
      renderAll();
    }
    function closeTab(id) {
      const idx = tabs.findIndex(t => t.id === id);
      if (idx === -1) return;
      const f = frames.get(id); if (f) f.remove();
      frames.delete(id);
      tabs.splice(idx, 1);
      if (activeId === id) {
        const next = tabs[idx] || tabs[idx - 1];
        if (next) activeId = next.id;
        else { activeId = null; createTab(HOME_URL); return; }
        const t = active();
        if (t && !t.loaded && curUrl(t)) loadFrame(t);
      }
      renderAll();
      persist();
    }

    // ---- history & bookmarks ----
    function addHistory(url) {
      if (incognito || !url || url === 'about:blank') return;
      if (history.length && history[history.length - 1].url === url) return;
      history.push({ url, title: hostOf(url), ts: Date.now() });
      if (history.length > 300) history = history.slice(-300);
      persist();
    }
    function isBookmarked(url) { return !!url && bookmarks.some(b => b.url === url); }
    function toggleBookmark() {
      const t = active(); const url = curUrl(t); if (!url) return;
      if (isBookmarked(url)) bookmarks = bookmarks.filter(b => b.url !== url);
      else bookmarks.unshift({ url, title: t.title || hostOf(url) });
      renderBookmarks(); updateOmnibox(); persist();
    }

    // ---- private / no-history mode ----
    function setIncognito(on) {
      incognito = on;
      browserView.classList.toggle('incognito', on);
      el.private.classList.toggle('on', on);
      el.privateBadge.style.display = on ? 'inline-flex' : 'none';
      el.addr.placeholder = on ? 'Private — pages you visit won’t be saved' : 'Search Google or type a URL';
      if (on) chrome.storage.local.set({ br_session: [] });  // wipe any stored tabs so private ones can't restore
      else persist();
    }

    // ---- zoom ----
    function applyZoom(t) { if (!t) return; const f = frames.get(t.id); if (f) f.style.zoom = String(t.zoom || 1); }
    function zoom(delta) { const t = active(); if (!t) return; t.zoom = Math.min(2.5, Math.max(0.5, (t.zoom || 1) + delta)); applyZoom(t); updateMenuZoom(); }

    // ---- progress bar (simulated; real load % isn't available cross-origin) ----
    function startProgress() {
      clearInterval(progTimer);
      const p = el.progress; p.style.opacity = '1'; let w = 8; p.style.width = w + '%';
      progTimer = setInterval(() => { w = Math.min(90, w + (90 - w) * 0.14 + 1); p.style.width = w + '%'; }, 180);
    }
    function finishProgress() {
      clearInterval(progTimer);
      const p = el.progress; p.style.width = '100%';
      setTimeout(() => { p.style.opacity = '0'; setTimeout(() => { p.style.width = '0%'; }, 260); }, 180);
    }

    // ---- rendering ----
    function renderAll() { syncFrames(); renderTabs(); updateOmnibox(); updateNav(); }
    function syncFrames() {
      frames.forEach((f, tid) => { f.style.display = tid === activeId ? 'block' : 'none'; });
      applyZoom(active());
    }
    function renderTabs() {
      el.tabs.innerHTML = '';
      tabs.forEach(t => {
        const d = document.createElement('div');
        d.className = 'br-tab' + (t.id === activeId ? ' active' : '');
        d.title = curUrl(t) || t.title;
        const fav = t.loading
          ? '<span class="br-spin"></span>'
          : (t.favicon ? `<img src="${t.favicon}" class="br-tabfav">` : '<span class="br-tabfav-dot"></span>');
        d.innerHTML = `${fav}<span class="br-tabtitle">${esc(t.title || 'New Tab')}</span><button class="br-tabclose" title="Close">✕</button>`;
        d.addEventListener('click', (e) => {
          if (e.target.closest('.br-tabclose')) closeTab(t.id);
          else activateTab(t.id);
        });
        d.addEventListener('auxclick', (e) => { if (e.button === 1) closeTab(t.id); });
        el.tabs.appendChild(d);
      });
    }
    function updateOmnibox() {
      const t = active(); const url = curUrl(t);
      if (document.activeElement !== el.addr) el.addr.value = url || '';
      const secure = /^https:/i.test(url || '');
      el.secure.innerHTML = url ? (secure ? ICON.lock : ICON.warn) : ICON.lock;
      el.secure.className = 'br-secure' + (secure || !url ? ' ok' : ' warn');
      if (t && t.favicon) { el.favicon.src = t.favicon; el.favicon.style.display = 'block'; }
      else el.favicon.style.display = 'none';
      el.bookmark.classList.toggle('on', isBookmarked(url));
    }
    function updateNav() {
      const t = active();
      el.back.disabled = !(t && t.si > 0);
      el.fwd.disabled = !(t && t.si < t.stack.length - 1);
      el.reload.innerHTML = (t && t.loading) ? ICON.stop : ICON.reload;
    }
    function renderBookmarks() {
      el.marks.innerHTML = '';
      if (!bookmarks.length) { el.marks.style.display = 'none'; return; }
      el.marks.style.display = 'flex';
      bookmarks.slice(0, 40).forEach(b => {
        const btn = document.createElement('button');
        btn.className = 'br-mark'; btn.title = b.url;
        btn.innerHTML = `<img class="br-markfav" src="${faviconFor(b.url)}"><span>${esc(b.title || hostOf(b.url))}</span>`;
        btn.addEventListener('click', () => navigate(b.url));
        btn.addEventListener('auxclick', (e) => {
          if (e.button === 1) { bookmarks = bookmarks.filter(x => x.url !== b.url); renderBookmarks(); updateOmnibox(); persist(); }
        });
        el.marks.appendChild(btn);
      });
    }

    // ---- omnibox suggestions (from bookmarks + history) ----
    function showSuggest(q) {
      q = (q || '').trim();
      const rows = [];
      if (q) {
        const isNav = /^https?:\/\//i.test(q) || (/^[^\s]+\.[^\s]{2,}/.test(q) && !q.includes(' '));
        rows.push({ url: resolveUrl(q), label: isNav ? q : 'Search Google for “' + q + '”', search: !isNav });
      }
      const ql = q.toLowerCase();
      const pool = [
        ...bookmarks.map(b => ({ url: b.url, label: b.title || b.url })),
        ...history.slice().reverse().map(h => ({ url: h.url, label: h.title || h.url })),
      ];
      const seen = new Set();
      for (const it of pool) {
        if (rows.length >= 8) break;
        if (!it.url || seen.has(it.url)) continue;
        if (ql && !(it.url.toLowerCase().includes(ql) || (it.label || '').toLowerCase().includes(ql))) continue;
        seen.add(it.url); rows.push({ url: it.url, label: it.label });
      }
      if (!rows.length) { hideSuggest(); return; }
      el.suggest.innerHTML = rows.map(r =>
        `<div class="br-sg" data-url="${encodeURIComponent(r.url)}">${r.search ? ICON.search : `<img src="${faviconFor(r.url)}" class="br-sgfav">`}<span>${esc(r.label)}</span></div>`
      ).join('');
      el.suggest.style.display = 'block';
      el.suggest.querySelectorAll('.br-sg').forEach(row => {
        row.addEventListener('mousedown', (e) => {
          e.preventDefault();
          navigate(decodeURIComponent(row.dataset.url));
          hideSuggest(); el.addr.blur();
        });
      });
    }
    function hideSuggest() { el.suggest.style.display = 'none'; }

    // ---- menu ----
    function updateMenuZoom() { const z = document.getElementById('br-zoom-val'); const t = active(); if (z && t) z.textContent = Math.round((t.zoom || 1) * 100) + '%'; }

    // ---- wire events ----
    el.addr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { hideSuggest(); navigate(el.addr.value); el.addr.blur(); }
      else if (e.key === 'Escape') { hideSuggest(); el.addr.blur(); }
    });
    el.addr.addEventListener('input', () => showSuggest(el.addr.value));
    el.addr.addEventListener('focus', () => { el.addr.select(); showSuggest(el.addr.value); });
    el.addr.addEventListener('blur', () => setTimeout(hideSuggest, 120));
    el.go.addEventListener('click', () => navigate(el.addr.value));
    el.back.addEventListener('click', goBack);
    el.fwd.addEventListener('click', goForward);
    el.reload.addEventListener('click', reloadOrStop);
    el.home.addEventListener('click', () => navigate(HOME_URL));
    el.newtab.addEventListener('click', () => createTab(HOME_URL));
    el.private.addEventListener('click', () => setIncognito(!incognito));
    el.bookmark.addEventListener('click', toggleBookmark);
    el.menuBtn.addEventListener('click', (e) => { e.stopPropagation(); el.menu.style.display = el.menu.style.display === 'none' ? 'block' : 'none'; updateMenuZoom(); });
    document.addEventListener('click', (e) => { if (!el.menu.contains(e.target) && e.target !== el.menuBtn) el.menu.style.display = 'none'; });

    el.menu.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act; const t = active(); const url = curUrl(t);
      if (act === 'newtab') createTab(HOME_URL);
      else if (act === 'copy') { if (url) navigator.clipboard.writeText(url).catch(() => {}); }
      else if (act === 'openext') { if (url) chrome.tabs.create({ url }); }
      else if (act === 'zoomin') zoom(0.1);
      else if (act === 'zoomout') zoom(-0.1);
      else if (act === 'zoomreset') { if (t) { t.zoom = 1; applyZoom(t); updateMenuZoom(); } }
      else if (act === 'clearhist') { history = []; persist(); }
      else if (act === 'clearmarks') { bookmarks = []; renderBookmarks(); updateOmnibox(); persist(); }
      if (act !== 'zoomin' && act !== 'zoomout' && act !== 'zoomreset') el.menu.style.display = 'none';
    });

    // Keyboard shortcuts — only while the browser view is on screen
    document.addEventListener('keydown', (e) => {
      if (!browserView.classList.contains('active')) return;
      const meta = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (meta && e.shiftKey && k === 'n') { e.preventDefault(); setIncognito(!incognito); }
      else if (meta && k === 't') { e.preventDefault(); createTab(HOME_URL); }
      else if (meta && k === 'l') { e.preventDefault(); el.addr.focus(); }
      else if (meta && k === 'd') { e.preventDefault(); toggleBookmark(); }
      else if (meta && k === 'r') { e.preventDefault(); reloadOrStop(); }
      else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); goBack(); }
      else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); goForward(); }
    });

    // ---- boot: restore bookmarks/history + last session's tabs ----
    chrome.storage.local.get(['br_bookmarks', 'br_history', 'br_session'], (r) => {
      bookmarks = r.br_bookmarks || [];
      history = r.br_history || [];
      renderBookmarks();
      const session = (r.br_session || []).filter(s => s && s.url);
      if (session.length) session.forEach((s, i) => createTab(s.url, { activate: i === 0 }));
      else createTab(HOME_URL);
    });
  }



  // --- Selection Context Menu Message Listener ---
  window.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== 'AUSTIN_CONTEXT_ACTION') return;

    const { action, text } = event.data;
    if (!text) return;

    if (action === 'SEARCH_STEALTH') {
      switchTab(tabBtnBrowser, browserView);
      browserAddress.value = text;
      btnBrowserGo.click();
    } else if (action === 'ASK_AI_CONTEXT') {
      switchTab(tabBtnChat, chatView);
      chatInput.value = `Translate, explain, or answer this selection:\n"${text}"`;
      chatInput.style.height = 'auto';
      chatInput.style.height = Math.min(chatInput.scrollHeight, 80) + 'px';
      chatInput.focus();
      handleSendMessage();
    }
  });

  // --- Ghost Mode, Screen Snipping, Page Context, and Image Remove Event Listeners ---
  function getGhostSkinForHost(host, url) {
    if (host.includes('educationperfect.com')) {
      return 'ep';
    } else if (host.includes('docs.google.com')) {
      if (url.includes('/presentation/')) {
        return 'slides';
      }
      return 'docs';
    } else {
      return 'docs'; // Default fallback
    }
  }

  btnGhostToggle.addEventListener('click', () => {
    const skinType = getGhostSkinForHost(parentHost, parentUrl);
    
    // Hide all skins first
    ghostSkinEp.style.display = 'none';
    ghostSkinDocs.style.display = 'none';
    ghostSkinSlides.style.display = 'none';
    
    // Show matching skin
    if (skinType === 'ep') {
      ghostSkinEp.style.display = 'flex';
    } else if (skinType === 'slides') {
      ghostSkinSlides.style.display = 'flex';
    } else {
      ghostSkinDocs.style.display = 'flex';
    }
  });

  document.querySelectorAll('.ghost-exit-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      ghostSkinEp.style.display = 'none';
      ghostSkinDocs.style.display = 'none';
      ghostSkinSlides.style.display = 'none';
    });
  });

  btnScreenSnip.addEventListener('click', () => {
    window.parent.postMessage({
      type: 'AUSTIN_SIDEBAR_TO_CONTENT',
      action: 'START_SCREEN_SNIP'
    }, '*');
  });

  btnPageContext.addEventListener('click', () => {
    window.parent.postMessage({
      type: 'AUSTIN_SIDEBAR_TO_CONTENT',
      action: 'GET_PAGE_TEXT'
    }, '*');
  });

  badgePageActive.addEventListener('click', () => {
    webpageContextText = '';
    webpageContextTitle = '';
    badgePageActive.style.display = 'none';
  });

  btnRemoveImage.addEventListener('click', () => {
    croppedImageBase64 = null;
    imagePreviewContainer.style.display = 'none';
    imagePreviewImg.src = '';
  });

  // --- Quick-ask chips (chat view) ---
  document.querySelectorAll('.quick-ask-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      // "Snip & Solve": start the screen snipper; when the crop returns we auto-send.
      if (chip.dataset.snip) {
        pendingSnipSolve = true;
        window.parent.postMessage({ type: 'AUSTIN_SIDEBAR_TO_CONTENT', action: 'START_SCREEN_SNIP' }, '*');
        return;
      }
      const p = chip.dataset.prompt || '';
      const existing = chatInput.value.trim();
      chatInput.value = existing ? (existing + '\n\n' + p) : p;
      handleSendMessage();
    });
  });

  // --- Export chat as a text file ---
  const btnExportChat = document.getElementById('btn-export-chat');
  if (btnExportChat) {
    btnExportChat.addEventListener('click', () => {
      if (!chatHistory.length) { alert('No chat to export yet.'); return; }
      const text = chatHistory.map((m) => {
        const who = m.role === 'assistant' ? 'AI' : (m.role === 'user' ? 'You' : m.role);
        return who + ':\n' + m.content + '\n';
      }).join('\n');
      const blob = new Blob([text], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'helper-chat-' + new Date().toISOString().slice(0, 10) + '.txt';
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  // --- Quick Notepad (persisted across pages via chrome.storage) ---
  const notepadInput = document.getElementById('notepad-input');
  const notepadSaved = document.getElementById('notepad-saved');
  const notepadClear = document.getElementById('notepad-clear');
  if (notepadInput) {
    chrome.storage.local.get(['helper_notepad'], (r) => { notepadInput.value = r.helper_notepad || ''; });
    let noteTimer = null;
    notepadInput.addEventListener('input', () => {
      if (notepadSaved) notepadSaved.textContent = 'Saving…';
      clearTimeout(noteTimer);
      noteTimer = setTimeout(() => {
        chrome.storage.local.set({ helper_notepad: notepadInput.value }, () => {
          if (notepadSaved) notepadSaved.textContent = 'Saved ✓';
        });
      }, 400);
    });
    if (notepadClear) {
      notepadClear.addEventListener('click', () => {
        if (!notepadInput.value || confirm('Clear all notes?')) {
          notepadInput.value = '';
          chrome.storage.local.set({ helper_notepad: '' });
          if (notepadSaved) notepadSaved.textContent = 'Saved ✓';
        }
      });
    }
  }

  // --- Focus / Pomodoro Timer ---
  (function initPomodoro() {
    const disp = document.getElementById('pomo-display');
    const statusEl = document.getElementById('pomo-status');
    const startPause = document.getElementById('pomo-startpause');
    const resetBtn = document.getElementById('pomo-reset');
    if (!disp || !startPause) return;

    let total = 25 * 60, remaining = total, running = false, tick = null;
    const fmt = (s) => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    const render = () => { disp.textContent = fmt(remaining); };

    function beep() {
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.connect(g); g.connect(ctx.destination);
        o.type = 'sine'; o.frequency.value = 880;
        g.gain.setValueAtTime(0.3, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.7);
        o.start(); o.stop(ctx.currentTime + 0.7);
      } catch (_) {}
    }
    function stop() {
      running = false; clearInterval(tick); tick = null;
      startPause.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0;"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>Start';
    }
    function start() {
      running = true; startPause.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0;"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>Pause';
      statusEl.textContent = 'Focusing…';
      tick = setInterval(() => {
        remaining--;
        render();
        if (remaining <= 0) {
          stop(); remaining = total; render();
          statusEl.textContent = 'Done! Take a break.';
          beep();
        }
      }, 1000);
    }

    startPause.addEventListener('click', () => {
      if (running) { stop(); statusEl.textContent = 'Paused'; }
      else { start(); }
    });
    resetBtn.addEventListener('click', () => {
      stop(); remaining = total; render(); statusEl.textContent = 'Ready to focus';
    });
    document.querySelectorAll('.pomo-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.pomo-preset').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        stop();
        total = parseInt(btn.dataset.min, 10) * 60;
        remaining = total; render();
        statusEl.textContent = 'Ready to focus';
      });
    });
    render();
  })();

  // --- Tools & Calculators Logic ---
  function initTools() {
    // 1. Chemistry Molar Mass
    const elementMasses = {
      H: 1.008, He: 4.0026, Li: 6.94, Be: 9.0122, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Ne: 20.18,
      Na: 22.99, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, Ar: 39.948, K: 39.098, Ca: 40.078,
      Sc: 44.956, Ti: 47.867, V: 50.942, Cr: 51.996, Mn: 54.938, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38,
      Ga: 69.723, Ge: 72.63, As: 74.922, Se: 78.971, Br: 79.904, Kr: 83.798, Rb: 85.468, Sr: 87.62, Y: 88.906, Zr: 91.224,
      Nb: 92.906, Mo: 95.95, Tc: 98, Ru: 101.07, Rh: 102.91, Pd: 106.42, Ag: 107.87, Cd: 112.41, In: 114.82, Sn: 118.71,
      Sb: 121.76, Te: 127.6, I: 126.9, Xe: 131.29, Cs: 132.91, Ba: 137.33, La: 138.91, Ce: 140.12, Pr: 140.91, Nd: 144.24,
      Pm: 145, Sm: 150.36, Eu: 151.96, Gd: 157.25, Tb: 158.93, Dy: 162.5, Ho: 164.93, Er: 167.26, Tm: 168.93, Yb: 173.05,
      Lu: 174.97, Hf: 178.49, Ta: 180.95, W: 183.84, Re: 186.21, Os: 190.23, Ir: 192.22, Pt: 195.08, Au: 196.97, Hg: 200.59,
      Tl: 204.38, Pb: 207.2, Bi: 208.98, Po: 209, At: 210, Rn: 222, Fr: 223, Ra: 226, Ac: 227, Th: 232.04, Pa: 231.04,
      U: 238.03, Np: 237, Pu: 244, Am: 243, Cm: 247, Bk: 247, Cf: 251, Es: 252, Fm: 257, Md: 258, No: 259, Lr: 262,
      Rf: 267, Db: 268, Sg: 271, Bh: 272, Hs: 270, Mt: 276, Ds: 281, Rg: 280, Cn: 285, Nh: 284, Fl: 289, Mc: 288, Lv: 293,
      Ts: 294, Og: 294
    };

    function calculateMolarMass(formula) {
      formula = formula.trim().replace(/\s+/g, '');
      if (!formula) return 0;
      let i = 0;
      function parse() {
        let mass = 0;
        while (i < formula.length) {
          if (formula[i] === '(') {
            i++;
            const subMass = parse();
            let multStr = '';
            while (i < formula.length && /\d/.test(formula[i])) {
              multStr += formula[i];
              i++;
            }
            const mult = multStr ? parseInt(multStr) : 1;
            mass += subMass * mult;
          } else if (formula[i] === ')') {
            i++;
            return mass;
          } else {
            if (/[A-Z]/.test(formula[i])) {
              let element = formula[i];
              i++;
              while (i < formula.length && /[a-z]/.test(formula[i])) {
                element += formula[i];
                i++;
              }
              let countStr = '';
              while (i < formula.length && /\d/.test(formula[i])) {
                countStr += formula[i];
                i++;
              }
              const count = countStr ? parseInt(countStr) : 1;
              const elMass = elementMasses[element];
              if (elMass === undefined) throw new Error("Unknown element: " + element);
              mass += elMass * count;
            } else {
              throw new Error("Invalid character: " + formula[i]);
            }
          }
        }
        return mass;
      }
      return parse();
    }

    molarInput.addEventListener('input', () => {
      const val = molarInput.value;
      if (!val.trim()) {
        molarResult.textContent = 'Enter formula...';
        molarResult.classList.remove('error');
        return;
      }
      try {
        const mass = calculateMolarMass(val);
        molarResult.textContent = `${mass.toFixed(4)} g/mol`;
        molarResult.classList.remove('error');
      } catch (err) {
        molarResult.textContent = err.message;
        molarResult.classList.add('error');
      }
    });

    // 2. Quadratic Equation Solver
    function solveQuadratic() {
      const a = parseFloat(quadA.value);
      const b = parseFloat(quadB.value);
      const c = parseFloat(quadC.value);

      if (isNaN(a) || isNaN(b) || isNaN(c)) {
        quadResult.textContent = 'Enter valid coefficients';
        quadResult.classList.add('error');
        return;
      }
      quadResult.classList.remove('error');

      if (a === 0) {
        if (b === 0) {
          quadResult.textContent = c === 0 ? 'Infinite solutions' : 'No solution';
        } else {
          quadResult.textContent = `x = ${(-c / b).toFixed(4)}`;
        }
        return;
      }

      const disc = b * b - 4 * a * c;
      if (disc > 0) {
        const x1 = (-b + Math.sqrt(disc)) / (2 * a);
        const x2 = (-b - Math.sqrt(disc)) / (2 * a);
        quadResult.textContent = `x₁ = ${x1.toFixed(4)}  |  x₂ = ${x2.toFixed(4)}`;
      } else if (disc === 0) {
        const x = -b / (2 * a);
        quadResult.textContent = `x = ${x.toFixed(4)} (double root)`;
      } else {
        const real = (-b / (2 * a)).toFixed(4);
        const imag = (Math.sqrt(-disc) / (2 * a)).toFixed(4);
        quadResult.textContent = `x₁ = ${real} + ${imag}i  |  x₂ = ${real} - ${imag}i`;
      }
    }

    quadA.addEventListener('input', solveQuadratic);
    quadB.addEventListener('input', solveQuadratic);
    quadC.addEventListener('input', solveQuadratic);
    solveQuadratic(); // initial call

    // 3. Unit Converter
    const lengthUnits = {
      m: 1, cm: 0.01, mm: 0.001, km: 1000,
      in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344
    };
    const massUnits = {
      g: 1, kg: 1000, mg: 0.001, lb: 453.59237, oz: 28.349523
    };

    function populateSelects(category) {
      convertFrom.innerHTML = '';
      convertTo.innerHTML = '';
      let units = [];
      if (category === 'length') {
        units = Object.keys(lengthUnits);
      } else if (category === 'mass') {
        units = Object.keys(massUnits);
      } else if (category === 'temp') {
        units = ['C', 'F', 'K'];
      }

      units.forEach(unit => {
        const opt1 = document.createElement('option');
        opt1.value = unit;
        opt1.textContent = unit;
        convertFrom.appendChild(opt1);

        const opt2 = document.createElement('option');
        opt2.value = unit;
        opt2.textContent = unit;
        convertTo.appendChild(opt2);
      });

      if (units.length >= 2) {
        convertTo.selectedIndex = 1;
      }
    }

    function runConversion() {
      const val = parseFloat(convertInput.value);
      if (isNaN(val)) {
        convertResult.textContent = 'Enter a valid number';
        convertResult.classList.add('error');
        return;
      }
      convertResult.classList.remove('error');

      const cat = convertCategory.value;
      const from = convertFrom.value;
      const to = convertTo.value;

      if (from === to) {
        convertResult.textContent = val.toString();
        return;
      }

      if (cat === 'length') {
        const meters = val * lengthUnits[from];
        const result = meters / lengthUnits[to];
        convertResult.textContent = result.toFixed(6).replace(/\.?0+$/, '');
      } else if (cat === 'mass') {
        const grams = val * massUnits[from];
        const result = grams / massUnits[to];
        convertResult.textContent = result.toFixed(6).replace(/\.?0+$/, '');
      } else if (cat === 'temp') {
        let kelvin;
        if (from === 'C') kelvin = val + 273.15;
        else if (from === 'F') kelvin = (val - 32) * 5/9 + 273.15;
        else kelvin = val;

        let result;
        if (to === 'C') result = kelvin - 273.15;
        else if (to === 'F') result = (kelvin - 273.15) * 9/5 + 32;
        else result = kelvin;

        convertResult.textContent = result.toFixed(4).replace(/\.?0+$/, '');
      }
    }

    convertCategory.addEventListener('change', () => {
      populateSelects(convertCategory.value);
      runConversion();
    });

    convertFrom.addEventListener('change', runConversion);
    convertTo.addEventListener('change', runConversion);
    convertInput.addEventListener('input', runConversion);

    populateSelects('length');
    runConversion();

    // 4. Accordion Toggle
    document.querySelectorAll('.formula-header').forEach(header => {
      header.addEventListener('click', () => {
        const cat = header.dataset.cat;
        const body = document.getElementById(`formula-cat-${cat}`);
        const chevron = header.querySelector('.chevron');
        if (body) {
          const isActive = body.classList.toggle('active');
          if (chevron) {
            chevron.textContent = isActive ? '▲' : '▼';
          }
        }
      });
    });
  }

  // Listen to messages from content-isolated.js
  window.addEventListener('message', (event) => {
    if (!event.data) return;

    // Screen crop response
    if (event.data.type === 'AUSTIN_SCREEN_CROP_RESPONSE') {
      croppedImageBase64 = event.data.dataUrl;
      imagePreviewImg.src = croppedImageBase64;
      imagePreviewContainer.style.display = 'block';
      // "Snip & Solve" chip: image has arrived, fire the solve prompt automatically.
      if (pendingSnipSolve) {
        pendingSnipSolve = false;
        chatInput.value = 'Solve this. Give the final answer and clear working.';
        handleSendMessage();
      }
    }
    // Page text response
    else if (event.data.type === 'AUSTIN_PAGE_TEXT_RESPONSE') {
      webpageContextText = event.data.text || '';
      webpageContextTitle = event.data.title || '';
      if (webpageContextText) {
        badgePageActive.style.display = 'inline-block';
        badgePageActive.textContent = '✓ Page Context Active';
      } else {
        badgePageActive.style.display = 'none';
      }
    }
  });

  // --- Firebase + WebRTC ---
  const FB_BASE = 'https://virtual-joseph-reynolds-default-rtdb.asia-southeast1.firebasedatabase.app';
  const FB_CHAT = `${FB_BASE}/chat/messages`;
  const FB_CALLS = `${FB_BASE}/calls/main`;

  const msgFeed      = document.getElementById('msg-feed');
  const msgStatus    = document.getElementById('msg-status');
  const msgNameInput = document.getElementById('msg-name-input');
  const msgTextInput = document.getElementById('msg-text-input');
  const msgSendBtn   = document.getElementById('msg-send-btn');
  const msgCallBtn   = document.getElementById('msg-call-btn');
  const callOverlay  = document.getElementById('call-overlay');
  const videoGrid    = document.getElementById('video-grid');
  const callTitle    = document.getElementById('call-title');
  const callPeerCount= document.getElementById('call-peer-count');
  const btnToggleMic = document.getElementById('btn-toggle-mic');
  const btnToggleCam = document.getElementById('btn-toggle-cam');
  const btnEndCall   = document.getElementById('btn-end-call');

  // --- State ---
  let myPeerId         = null;
  let myStream         = null;
  let peerConns        = {};   // peerId -> RTCPeerConnection
  let callActive       = false;
  let currentCallId    = null;
  let currentCardKey   = null;
  let processedSignals = new Set();
  let micMuted         = false;
  let camOff           = false;
  let signalInterval   = null;
  let heartbeatInterval= null;

  const ICE = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'turn:openrelay.metered.ca:80',  username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' },
  ];

  // --- Firebase helpers ---
  const fbGet    = (path) => fetch(`${FB_BASE}/${path}.json`).then(r => r.json());
  const fbSet    = (path, d) => fetch(`${FB_BASE}/${path}.json`, { method:'PUT',  headers:{'Content-Type':'application/json'}, body: JSON.stringify(d) });
  const fbPost   = (path, d) => fetch(`${FB_BASE}/${path}.json`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(d) }).then(r => r.json());
  const fbDelete = (path)    => fetch(`${FB_BASE}/${path}.json`, { method:'DELETE' });

  // --- Chat message rendering ---
  function renderMessage(key, data) {
    if (document.getElementById('msg-' + key)) return;
    const el = document.createElement('div');
    el.id = 'msg-' + key;
    const myName = msgNameInput.value.trim();
    const time = new Date(data.ts || data.timestamp || Date.now()).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});

    if (data.type === 'call') {
      el.className = 'message-bubble assistant';
      el.style.cssText = 'max-width:100%;background:transparent;border:none;padding:4px 0;';
      const ended = data.ended;
      el.innerHTML = `
        <div class="call-card">
          <div class="call-card-info">
            <span class="call-card-label">📹 ${ended ? 'Call ended' : 'Video call'}</span>
            <span class="call-card-meta">${data.username || 'Someone'} started · ${time}</span>
          </div>
          ${ended
            ? `<button class="call-card-join ended" disabled>Ended</button>`
            : `<button class="call-card-join" data-callid="${data.callId}" data-cardkey="${key}">Join</button>`
          }
        </div>`;
      el.querySelector('.call-card-join:not(.ended)')?.addEventListener('click', () => joinCall(data.callId, key));
    } else {
      const sender = data.name || data.username || 'Anonymous';
      const body   = data.text || data.message || '';
      const isMe   = sender === myName;
      el.className = 'message-bubble ' + (isMe ? 'user' : 'assistant');
      el.style.maxWidth = '85%';
      el.innerHTML = `<div style="font-size:10px;opacity:0.6;margin-bottom:3px;">${sender} · ${time}</div><div>${body}</div>`;
    }
    msgFeed.appendChild(el);
    msgFeed.scrollTop = msgFeed.scrollHeight;
  }

  async function fetchMessages() {
    try {
      const res = await fetch(`${FB_CHAT}.json`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (data) {
        Object.entries(data)
          .sort((a, b) => a[0].localeCompare(b[0]))
          .forEach(([k, v]) => renderMessage(k, v));
      }
      msgStatus.textContent = 'Live';
      msgStatus.className = 'status-badge connected';
    } catch(e) {
      msgStatus.textContent = 'Error';
      msgStatus.className = 'status-badge disconnected';
    }
  }

  function getDisplayName() {
    return localStorage.getItem('vr_name') || msgNameInput.value.trim() || '';
  }

  async function sendMessage() {
    const name = getDisplayName();
    const text = msgTextInput.value.trim();
    if (!text) return;
    if (!name) { msgNameInput.focus(); msgNameInput.placeholder = '⚠ Enter your name first!'; return; }
    msgTextInput.value = '';
    try {
      const ts = Date.now();
      await fbPost('chat/messages', {
        name, username: name,
        text, message: text,
        ts, timestamp: ts
      });
      fetchMessages();
    } catch(e) {}
  }

  msgSendBtn.addEventListener('click', sendMessage);
  msgTextInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });

  const _savedName = localStorage.getItem('vr_name') || '';
  chrome.storage.local.get('msgName', (r) => {
    const name = _savedName || r.msgName || '';
    if (name) { msgNameInput.value = name; }
    else { msgNameInput.focus(); msgNameInput.placeholder = '⚠ Set your name'; }
  });
  msgNameInput.addEventListener('input', () => {
    const name = msgNameInput.value.trim();
    localStorage.setItem('vr_name', name);
    chrome.storage.local.set({ msgName: name });
    msgNameInput.placeholder = 'Your name';
  });

  // --- WebRTC helpers ---
  function genPeerId() { return 'p_' + Math.random().toString(36).slice(2) + Date.now().toString(36); }
  function genId(prefix) { return prefix + Math.random().toString(36).substr(2, 9); }

  function addVideoTile(peerId, stream, label) {
    if (document.getElementById('tile-' + peerId)) return;
    const tile = document.createElement('div');
    tile.className = 'video-tile';
    tile.id = 'tile-' + peerId;
    const video = document.createElement('video');
    video.autoplay = true;
    video.playsInline = true;
    if (peerId === myPeerId) video.muted = true;
    video.srcObject = stream;
    const lbl = document.createElement('div');
    lbl.className = 'video-tile-label';
    lbl.textContent = label;
    tile.appendChild(video);
    tile.appendChild(lbl);
    videoGrid.appendChild(tile);
    updateGrid();
  }

  function removeVideoTile(peerId) {
    document.getElementById('tile-' + peerId)?.remove();
    updateGrid();
  }

  function updateGrid() {
    const count = videoGrid.children.length || 1;
    const cols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
    videoGrid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    callPeerCount.textContent = `${count} participant${count !== 1 ? 's' : ''}`;
  }

  async function sendSignal(toPeerId, payload) {
    await fbPost(`calls/main/signals/${toPeerId}`, { ...payload, from: myPeerId, ts: Date.now() });
  }

  function createPeerConnection(remotePeerId) {
    if (peerConns[remotePeerId]) return peerConns[remotePeerId];
    const pc = new RTCPeerConnection({ iceServers: ICE });
    peerConns[remotePeerId] = pc;

    if (myStream) myStream.getTracks().forEach(t => pc.addTrack(t, myStream));

    const remoteStream = new MediaStream();
    pc.ontrack = (e) => {
      remoteStream.addTrack(e.track);
      const peerName = remotePeerId.slice(0, 6);
      addVideoTile(remotePeerId, remoteStream, peerName);
    };

    pc.onicecandidate = (e) => {
      if (e.candidate) sendSignal(remotePeerId, { type: 'ice', candidate: e.candidate });
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
        removeVideoTile(remotePeerId);
        pc.close();
        delete peerConns[remotePeerId];
      }
    };

    return pc;
  }

  async function pollSignals() {
    if (!myPeerId) return;
    try {
      const signals = await fbGet(`calls/main/signals/${myPeerId}`);
      if (!signals) return;
      for (const [msgId, sig] of Object.entries(signals)) {
        if (processedSignals.has(msgId)) continue;
        processedSignals.add(msgId);
        await fbDelete(`calls/main/signals/${myPeerId}/${msgId}`);

        const { from, type, sdp, candidate } = sig;
        const pc = createPeerConnection(from);

        if (type === 'offer') {
          await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp }));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendSignal(from, { type: 'answer', sdp: answer.sdp });
        } else if (type === 'answer') {
          await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp }));
        } else if (type === 'ice') {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        }
      }
    } catch(e) {}
  }

  async function connectToPeer(remotePeerId) {
    const pc = createPeerConnection(remotePeerId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await sendSignal(remotePeerId, { type: 'offer', sdp: offer.sdp });
  }

  async function startCall() {
    const name = getDisplayName();
    if (!name) { msgNameInput.focus(); msgNameInput.placeholder = '⚠ Enter your name first!'; return; }

    try {
      myStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    } catch(e) {
      try { myStream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch(e2) { return; }
    }

    myPeerId = genPeerId();
    currentCallId = genId('call_');
    callActive = true;

    await fbSet(`calls/main/peers/${myPeerId}`, { name: localStorage.getItem('vr_name') || name, ts: Date.now() });
    await fbSet(`calls/main/active/main`, { callId: currentCallId, startedAt: Date.now(), peak: 1 });

    const cardData = { type: 'call', callId: currentCallId, username: name, ts: Date.now(), ended: false };
    const result = await fbPost('chat/messages', cardData);
    currentCardKey = result.name;

    showCallUI(name);
    addVideoTile(myPeerId, myStream, name + ' (You)');

    heartbeatInterval = setInterval(() => fbSet(`calls/main/peers/${myPeerId}/ts`, Date.now()), 5000);
    signalInterval = setInterval(pollSignals, 1500);
  }

  async function joinCall(callId, cardKey) {
    const name = getDisplayName();
    if (!name) { msgNameInput.focus(); msgNameInput.placeholder = '⚠ Enter your name first!'; return; }

    try {
      myStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    } catch(e) {
      try { myStream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch(e2) { return; }
    }

    myPeerId = genPeerId();
    currentCallId = callId;
    currentCardKey = cardKey;
    callActive = true;

    await fbSet(`calls/main/peers/${myPeerId}`, { name: localStorage.getItem('vr_name') || name, ts: Date.now() });

    showCallUI(name);
    addVideoTile(myPeerId, myStream, name + ' (You)');

    const peers = await fbGet('calls/main/peers');
    if (peers) {
      for (const pid of Object.keys(peers)) {
        if (pid !== myPeerId) await connectToPeer(pid);
      }
    }

    heartbeatInterval = setInterval(() => fbSet(`calls/main/peers/${myPeerId}/ts`, Date.now()), 5000);
    signalInterval = setInterval(pollSignals, 1500);
  }

  async function endCall() {
    callActive = false;
    clearInterval(signalInterval);
    clearInterval(heartbeatInterval);

    for (const pc of Object.values(peerConns)) pc.close();
    peerConns = {};
    processedSignals.clear();

    if (myStream) { myStream.getTracks().forEach(t => t.stop()); myStream = null; }
    if (myPeerId) { await fbDelete(`calls/main/peers/${myPeerId}`); myPeerId = null; }
    if (currentCardKey) {
      await fbSet(`chat/messages/${currentCardKey}/ended`, true);
      const card = document.querySelector(`#msg-${currentCardKey} .call-card-join`);
      if (card) { card.textContent = 'Ended'; card.classList.add('ended'); card.disabled = true; }
    }

    callOverlay.style.display = 'none';
    videoGrid.innerHTML = '';
    currentCallId = null;
    currentCardKey = null;
  }

  function showCallUI(name) {
    callOverlay.style.display = 'flex';
    callTitle.textContent = 'Live Call';
  }

  btnToggleMic.addEventListener('click', () => {
    if (!myStream) return;
    micMuted = !micMuted;
    myStream.getAudioTracks().forEach(t => t.enabled = !micMuted);
    btnToggleMic.textContent = micMuted ? '🔇' : '🎤';
    btnToggleMic.classList.toggle('muted', micMuted);
  });

  btnToggleCam.addEventListener('click', () => {
    if (!myStream) return;
    camOff = !camOff;
    myStream.getVideoTracks().forEach(t => t.enabled = !camOff);
    btnToggleCam.textContent = camOff ? '🚫' : '📷';
    btnToggleCam.classList.toggle('muted', camOff);
  });

  btnEndCall.addEventListener('click', endCall);
  msgCallBtn.addEventListener('click', () => { if (!callActive) startCall(); else endCall(); });

  fetchMessages();
  setInterval(fetchMessages, 3000);
}

// ── Local account auth (convenience lock; PBKDF2 password hash via WebCrypto) ───
// The password is never stored — only a salted PBKDF2-SHA256 hash, used to verify
// login. API keys stay in chrome.storage.local so background.js works unchanged.
const AUTH_ITER = 150000;
function _b64(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))); }
function _fromB64(s) { return Uint8Array.from(atob(s), c => c.charCodeAt(0)); }

async function deriveHash(password, saltBytes, iter) {
  const material = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: iter }, material, 256);
  return _b64(bits);
}

function getAccount() {
  return new Promise(res => chrome.storage.local.get(['austin_account'], r => res(r.austin_account || null)));
}
function getSession() {
  return new Promise(res => chrome.storage.local.get(['austin_session'], r => res(r.austin_session || null)));
}

async function authSignUp(username, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await deriveHash(password, salt, AUTH_ITER);
  await chrome.storage.local.set({
    austin_account: { username, salt: _b64(salt), hash, iter: AUTH_ITER },
    austin_session: { username, ts: Date.now() },
  });
}

async function authLogIn(username, password) {
  const acc = await getAccount();
  if (!acc) return { ok: false, error: 'No account yet — please sign up.' };
  if ((acc.username || '').toLowerCase() !== username.toLowerCase()) {
    return { ok: false, error: 'Wrong username or password.' };
  }
  const hash = await deriveHash(password, _fromB64(acc.salt), acc.iter || AUTH_ITER);
  if (hash !== acc.hash) return { ok: false, error: 'Wrong username or password.' };
  await chrome.storage.local.set({ austin_session: { username: acc.username, ts: Date.now() } });
  return { ok: true };
}

function authLogOut() { return chrome.storage.local.remove('austin_session'); }
function authResetAccount() { return chrome.storage.local.remove(['austin_account', 'austin_session']); }

// ── Auth gate + onboarding modal ───────────────────────────────────────────────
async function initOnboarding() {
  const backdrop    = document.getElementById('onboarding-backdrop');
  const signupView  = document.getElementById('ob-step-1');
  const skipView    = document.getElementById('ob-step-2');
  const loginView   = document.getElementById('ob-login');

  // Sign-up fields
  const obUsername  = document.getElementById('ob-username');
  const obPassword  = document.getElementById('ob-password');
  const obConfirm   = document.getElementById('ob-password-confirm');
  const obName      = document.getElementById('ob-name');
  const obGemini    = document.getElementById('ob-gemini-key');
  const obClaude    = document.getElementById('ob-claude-key');
  const signupError = document.getElementById('ob-signup-error');

  // Login fields
  const loginUser   = document.getElementById('login-username');
  const loginPass   = document.getElementById('login-password');
  const loginError  = document.getElementById('ob-login-error');

  // Buttons / links
  const saveBtn     = document.getElementById('ob-save-btn');
  const skipBtn     = document.getElementById('ob-skip-btn');
  const goBackBtn   = document.getElementById('ob-go-back-btn');
  const confirmBtn  = document.getElementById('ob-confirm-skip-btn');
  const loginBtn    = document.getElementById('login-submit-btn');
  const toLogin     = document.getElementById('ob-to-login');
  const toSignup    = document.getElementById('ob-to-signup');
  const resetLink   = document.getElementById('ob-reset-account');
  const geminiLink  = document.getElementById('ob-gemini-link');
  const claudeLink  = document.getElementById('ob-claude-link');

  // Settings → Account section
  const accLoggedIn  = document.getElementById('account-logged-in');
  const accLoggedOut = document.getElementById('account-logged-out');
  const accUsername  = document.getElementById('account-username');
  const btnLogout    = document.getElementById('btn-logout');
  const btnCreate    = document.getElementById('btn-create-login');

  geminiLink.addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: 'https://aistudio.google.com/app/apikey' }); });
  claudeLink.addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: 'https://console.anthropic.com/settings/keys' }); });

  function showView(which) {
    backdrop.style.display = 'flex';
    signupView.style.display = which === 'signup' ? 'block' : 'none';
    loginView.style.display  = which === 'login'  ? 'block' : 'none';
    skipView.style.display   = which === 'skip'   ? 'block' : 'none';
    if (signupError) signupError.textContent = '';
    if (loginError) loginError.textContent = '';
  }
  function hideGate() { backdrop.style.display = 'none'; }

  async function refreshAccountUI() {
    const acc = await getAccount();
    const session = await getSession();
    if (acc && session) {
      if (accUsername) accUsername.textContent = acc.username;
      if (accLoggedIn) accLoggedIn.style.display = '';
      if (accLoggedOut) accLoggedOut.style.display = 'none';
    } else {
      if (accLoggedIn) accLoggedIn.style.display = 'none';
      if (accLoggedOut) accLoggedOut.style.display = '';
    }
  }

  // Create account (sign up)
  saveBtn.addEventListener('click', async () => {
    const username  = obUsername.value.trim();
    const password  = obPassword.value;
    const confirm   = obConfirm.value;
    const name      = obName.value.trim();
    const geminiKey = obGemini.value.trim();
    const claudeKey = obClaude.value.trim();

    if (username.length < 3) { signupError.textContent = 'Username must be at least 3 characters.'; return; }
    if (password.length < 4) { signupError.textContent = 'Password must be at least 4 characters.'; return; }
    if (password !== confirm) { signupError.textContent = 'Passwords do not match.'; return; }

    await authSignUp(username, password);

    if (name) {
      localStorage.setItem('vr_name', name);
      chrome.storage.local.set({ msgName: name });
      const inp = document.getElementById('msg-name-input');
      if (inp) inp.value = name;
    }
    if (geminiKey) chrome.storage.local.set({ gemini_api_key: geminiKey });
    if (claudeKey) chrome.storage.local.set({ claude_api_key: claudeKey });
    chrome.storage.local.set({ onboarding_done: true });

    hideGate();
    refreshAccountUI();
  });

  // Log in
  loginBtn.addEventListener('click', async () => {
    const res = await authLogIn(loginUser.value.trim(), loginPass.value);
    if (!res.ok) { loginError.textContent = res.error; return; }
    loginPass.value = '';
    hideGate();
    refreshAccountUI();
  });
  loginPass.addEventListener('keydown', (e) => { if (e.key === 'Enter') loginBtn.click(); });

  // Mode toggles
  toLogin.addEventListener('click', (e) => { e.preventDefault(); showView('login'); });
  toSignup.addEventListener('click', (e) => { e.preventDefault(); showView('signup'); });
  resetLink.addEventListener('click', async (e) => {
    e.preventDefault();
    if (!confirm('Reset your account? This deletes your saved login (your API keys stay saved). You can sign up again.')) return;
    await authResetAccount();
    showView('signup');
    refreshAccountUI();
  });

  // Skip / use without an account (preserves the old no-login path)
  skipBtn.addEventListener('click', () => showView('skip'));
  goBackBtn.addEventListener('click', () => showView('signup'));
  confirmBtn.addEventListener('click', () => {
    chrome.storage.local.set({ onboarding_done: true });
    hideGate();
  });

  // Settings → Account actions
  if (btnLogout) {
    btnLogout.addEventListener('click', async () => {
      await authLogOut();
      await refreshAccountUI();
      showView('login');
    });
  }
  if (btnCreate) {
    btnCreate.addEventListener('click', () => {
      // Pre-fill the sign-up form with any keys/name already saved (migrated user).
      chrome.storage.local.get(['gemini_api_key', 'claude_api_key', 'msgName'], (r) => {
        obGemini.value = r.gemini_api_key || '';
        obClaude.value = r.claude_api_key || '';
        obName.value = r.msgName || localStorage.getItem('vr_name') || '';
        showView('signup');
      });
    });
  }

  // Decide what to show on load.
  const acc = await getAccount();
  const session = await getSession();
  chrome.storage.local.get(['onboarding_done', 'gemini_api_key', 'msgName'], (r) => {
    const hasKeyOrName = r.gemini_api_key || r.msgName || localStorage.getItem('vr_name');
    if (session) {
      hideGate();                                   // already logged in
    } else if (acc) {
      showView('login');                            // has account → must log in (sits under the splash)
    } else if (!r.onboarding_done && !hasKeyOrName) {
      setTimeout(() => showView('signup'), 3500);   // first run → welcome after the splash
    } else {
      hideGate();                                   // migrated user (keys but no login) → don't force it
    }
    refreshAccountUI();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { initializeSidepanel(); initOnboarding(); });
} else {
  initializeSidepanel();
  initOnboarding();
}

// --- Standalone Pro Auto-Typer Logic ---
// --- Pro Auto-Typer (standalone) ---
(function () {
  const standaloneTypeBtn  = document.getElementById('btn-standalone-type');
  const standaloneTypeInput = document.getElementById('standalone-type-input');
  const typerCtrlRow       = document.getElementById('typer-ctrl-row');
  const btnTyperPause      = document.getElementById('btn-typer-pause');
  const btnTyperStop       = document.getElementById('btn-typer-stop');
  if (!standaloneTypeBtn || !standaloneTypeInput) return;

  const ORIGINAL_HTML = standaloneTypeBtn.innerHTML;
  const PAUSE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0;"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>';
  const PLAY_SVG  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:13px;height:13px;flex-shrink:0;"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>';

  let activeTabId = null;
  let paused = false;

  function startTyperUI() {
    standaloneTypeBtn.disabled = true;
    standaloneTypeBtn.innerHTML = '<span>Typing…</span>';
    if (typerCtrlRow) typerCtrlRow.style.display = 'flex';
    paused = false;
    if (btnTyperPause) btnTyperPause.innerHTML = PAUSE_SVG + 'Pause';
  }

  function endTyperUI() {
    standaloneTypeBtn.disabled = false;
    standaloneTypeBtn.innerHTML = ORIGINAL_HTML;
    if (typerCtrlRow) typerCtrlRow.style.display = 'none';
    activeTabId = null;
    paused = false;
  }

  standaloneTypeBtn.addEventListener('click', () => {
    const text = standaloneTypeInput.value.trim();
    if (!text) return;

    standaloneTypeBtn.innerHTML = '<span>Focus target… (3s)</span>';
    standaloneTypeBtn.disabled = true;

    let countdown = 3;
    const iv = setInterval(() => {
      countdown--;
      if (countdown > 0) {
        standaloneTypeBtn.innerHTML = `<span>Focus target… (${countdown}s)</span>`;
      } else {
        clearInterval(iv);
        chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
          if (!tabs[0]) { endTyperUI(); return; }
          activeTabId = tabs[0].id;
          startTyperUI();
          chrome.tabs.sendMessage(activeTabId, {type: 'EXECUTE_AUTO_TYPE', text})
            .catch(() => endTyperUI());
        });
      }
    }, 1000);
  });

  if (btnTyperPause) {
    btnTyperPause.addEventListener('click', () => {
      if (!activeTabId) return;
      paused = !paused;
      chrome.tabs.sendMessage(activeTabId, {type: paused ? 'PAUSE_AUTO_TYPE' : 'RESUME_AUTO_TYPE'}).catch(() => {});
      btnTyperPause.innerHTML = paused ? (PLAY_SVG + 'Resume') : (PAUSE_SVG + 'Pause');
    });
  }

  if (btnTyperStop) {
    btnTyperStop.addEventListener('click', () => {
      if (!activeTabId) return;
      chrome.tabs.sendMessage(activeTabId, {type: 'STOP_AUTO_TYPE'}).catch(() => {});
      endTyperUI();
    });
  }

  // Content script sends this when typing completes naturally
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'TYPING_DONE') endTyperUI();
  });
})();
