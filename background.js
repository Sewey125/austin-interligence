// background.js

// --- Auto-updater (for shared Google-Drive install) ---
// This extension is distributed by syncing its folder through Google Drive and loading it unpacked.
// Chrome does NOT auto-reload unpacked extensions when the files change, but chrome.runtime.reload()
// re-reads the files from disk. So we periodically compare the version currently running in memory
// against the version in the on-disk manifest.json (whatever Drive last synced) and reload when the
// owner has pushed a newer build. RELEASE STEP: bump "version" in manifest.json on every upload —
// that bump is the signal that triggers everyone's auto-reload.
async function checkForUpdate() {
  try {
    const loaded = chrome.runtime.getManifest().version;
    // Cache-buster so we read the current file off disk, not a cached copy.
    const res = await fetch(chrome.runtime.getURL('manifest.json') + '?t=' + Date.now());
    if (!res.ok) return;
    const onDisk = await res.json();
    if (onDisk && onDisk.version && onDisk.version !== loaded) {
      console.log(`[Helper] Update ${loaded} -> ${onDisk.version}, reloading.`);
      chrome.runtime.reload();
    }
  } catch (_) {
    // Half-synced write / parse error — do nothing, try again next tick (avoids reload loops).
  }
}

chrome.alarms.create('helper-update-check', { periodInMinutes: 2 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'helper-update-check') checkForUpdate();
});
chrome.runtime.onStartup.addListener(checkForUpdate);
chrome.runtime.onInstalled.addListener(checkForUpdate);

// Ensure the side panel opens when the user clicks the extension toolbar icon, and set up context menus
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.error("Failed to set side panel behavior:", err));

  // Initialize context menus
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "austin-parent",
      title: "Helper",
      contexts: ["selection"]
    });
    chrome.contextMenus.create({
      id: "austin-search",
      parentId: "austin-parent",
      title: "Search in Stealth Browser",
      contexts: ["selection"]
    });
    chrome.contextMenus.create({
      id: "austin-ask",
      parentId: "austin-parent",
      title: "Ask AI Helper",
      contexts: ["selection"]
    });
  });
});

chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.error("Failed to set side panel behavior:", err));
});

// Handle context menu clicks and forward selection details to the content script
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || !tab.id) return;

  if (info.menuItemId === "austin-search" || info.menuItemId === "austin-ask") {
    const action = info.menuItemId === "austin-search" ? "SEARCH_STEALTH" : "ASK_AI_CONTEXT";
    chrome.tabs.sendMessage(tab.id, {
      type: "AUSTIN_CONTEXT_ACTION",
      action: action,
      text: info.selectionText
    }).catch((err) => console.warn("Failed sending context menu action to tab:", err));
  }
});

// Listener for routing messages (like API requests that bypass CSP)
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'ASK_AI') {
    handleAIRequest(message)
      .then(response => sendResponse({ success: true, data: response }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true; // Keep the message channel open for async response
  }

  if (message.type === 'CAPTURE_VISIBLE_TAB') {
    chrome.tabs.captureVisibleTab(null, { format: 'png' }, (dataUrl) => {
      if (chrome.runtime.lastError) {
        sendResponse({ success: false, error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ success: true, dataUrl });
      }
    });
    return true; // Keep the message channel open for async response
  }

  // EP pure-scraping answer revealer (ep.js) — ported from Virtual Reynolds.
  // Must be injected from the background to bypass EP's page CSP, into the MAIN
  // world (it reads window.angular). window.__vrEP carries the per-feature config;
  // it's set BEFORE ep.js runs so the file's `cfg = window.__vrEP` picks it up.
  // allFrames:true so it also runs inside EP's question iframes (Skills Practice).
  if (message.action === 'INJECT_EP') {
    const tabId = sender.tab?.id;
    if (!tabId) return;
    const cfg = message.cfg;
    chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      func: (config) => { window.__vrEP = config; },
      args: [cfg],
    }).then(() => chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      files: ['ep.js'],
    })).catch(() => {});
    return; // no async response needed
  }
});

// Inject ep.js into late-loading EP question iframes (Skills Practice etc. load
// their iframe AFTER the initial page-load inject). The window.__vrEP_loaded guard
// inside ep.js de-dupes, so re-injecting an already-loaded frame is a no-op.
chrome.webNavigation.onCommitted.addListener((details) => {
  const url = details.url || '';
  if (details.frameId !== 0 && /(education|language)perfect\.com/i.test(url)) {
    chrome.storage.local.get(['ep_answers', 'ep_autoskip', 'ep_autocomplete', 'ep_autoplay', 'ep_skipbtns', 'ep_exambpass'], (s) => {
      if (!(s.ep_answers || s.ep_autoskip || s.ep_autocomplete || s.ep_autoplay || s.ep_skipbtns || s.ep_exambpass)) return;
      const cfg = {
        answers:      !!s.ep_answers,
        autoSkip:     !!s.ep_autoskip,
        autoComplete: !!s.ep_autocomplete,
        autoPlay:     !!s.ep_autoplay,
        skipBtns:     !!s.ep_skipbtns,
        examBypass:   !!s.ep_exambpass,
      };
      const target = { tabId: details.tabId, frameIds: [details.frameId] };
      chrome.scripting.executeScript({ target, world: 'MAIN', func: (c) => { window.__vrEP = c; }, args: [cfg] })
        .then(() => chrome.scripting.executeScript({ target, world: 'MAIN', files: ['ep.js'] }))
        .catch(() => {});
    });
  }
});

/**
 * Handle incoming API requests for Gemini and Claude
 */
async function handleAIRequest(request) {
  const { provider, model, prompt, system, history, image } = request;

  let base64Data = null;
  if (image) {
    if (image.startsWith('data:')) {
      base64Data = image.split(',')[1];
    } else {
      base64Data = image;
    }
  }

  if (provider === 'gemini') {
    // Get Gemini API Key
    const { gemini_api_key } = await chrome.storage.local.get('gemini_api_key');
    if (!gemini_api_key) {
      throw new Error("Missing Gemini API Key. Configure it in the Settings panel in the Helper sidebar.");
    }

    const targetModel = model || 'gemini-3.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${gemini_api_key}`;

    // Format history and current prompt for Gemini API
    const contents = [];
    if (history && history.length > 0) {
      history.forEach(msg => {
        contents.push({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: msg.content }]
        });
      });
    }

    // Add current user prompt (including multimodal image data if present)
    const userParts = [];
    if (prompt) {
      userParts.push({ text: prompt });
    }
    if (base64Data) {
      userParts.push({
        inlineData: {
          mimeType: 'image/png',
          data: base64Data
        }
      });
    }
    if (userParts.length === 0) {
      userParts.push({ text: '' });
    }

    contents.push({
      role: 'user',
      parts: userParts
    });

    const body = { contents };
    if (system) {
      body.systemInstruction = {
        parts: [{ text: system }]
      };
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      const message = errBody?.error?.message || `HTTP error ${response.status}`;
      throw new Error(`Google API: ${message}`);
    }

    const data = await response.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new Error('Google API returned an empty response.');
    }
    return text;

  } else if (provider === 'claude') {
    // Get Claude API Key
    const { claude_api_key } = await chrome.storage.local.get('claude_api_key');
    if (!claude_api_key) {
      throw new Error("Missing Claude API Key. Configure it in the Settings panel in the Helper sidebar.");
    }

    const targetModel = model || 'claude-haiku-4-5';
    const url = 'https://api.anthropic.com/v1/messages';

    // Format history for Anthropic
    const messages = [];
    if (history && history.length > 0) {
      history.forEach(msg => {
        messages.push({
          role: msg.role === 'assistant' ? 'assistant' : 'user',
          content: msg.content
        });
      });
    }

    // Add current prompt (including multimodal image data if present)
    const userContent = [];
    if (base64Data) {
      userContent.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: 'image/png',
          data: base64Data
        }
      });
    }
    if (prompt) {
      userContent.push({
        type: 'text',
        text: prompt
      });
    }
    if (userContent.length === 0) {
      userContent.push({
        type: 'text',
        text: ''
      });
    }

    messages.push({
      role: 'user',
      content: userContent
    });

    const body = {
      model: targetModel,
      max_tokens: 1024,
      messages: messages
    };

    if (system) {
      body.system = system;
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': claude_api_key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      const message = errBody?.error?.message || `HTTP error ${response.status}`;
      throw new Error(`Anthropic API: ${message}`);
    }

    const data = await response.json();
    const text = data.content?.[0]?.text;
    if (!text) {
      throw new Error('Anthropic API returned an empty response.');
    }
    return text;

  } else if (provider === 'ollama') {
    const targetUrl = request.ollamaUrl || 'http://localhost:11434/api/generate';
    const targetModel = model || 'llama3';

    let body = {};
    if (targetUrl.includes('/api/chat')) {
      const messages = [];
      if (system) messages.push({ role: 'system', content: system });
      if (history && history.length > 0) {
        history.forEach(msg => {
          messages.push({
            role: msg.role === 'assistant' ? 'assistant' : 'user',
            content: msg.content
          });
        });
      }
      const userMsg = { role: 'user', content: prompt || '' };
      if (base64Data) userMsg.images = [base64Data];
      messages.push(userMsg);

      body = {
        model: targetModel,
        messages: messages,
        stream: false
      };
    } else {
      let fullPrompt = prompt || '';
      if (history && history.length > 0) {
        const histContext = history.map(m => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`).join('\n');
        fullPrompt = `${histContext}\nUser: ${fullPrompt}\nAssistant:`;
      }
      body = {
        model: targetModel,
        prompt: fullPrompt,
        stream: false
      };
      if (system) body.system = system;
      if (base64Data) body.images = [base64Data];
    }

    let response;
    try {
      response = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
    } catch (err) {
      throw new Error(`Cannot connect to Ollama server at ${targetUrl}. Is Ollama running locally? (${err.message})`);
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Ollama Server Error (${response.status}): ${errText || response.statusText}`);
    }

    const data = await response.json();
    const resultText = data.message?.content || data.response || (typeof data === 'string' ? data : null);
    if (!resultText) {
      throw new Error('Ollama returned empty response. Make sure the model is pulled (e.g. `ollama run llama3`).');
    }
    return resultText;

  } else {
    throw new Error(`Unknown provider: ${provider}`);
  }
}

// --- Streaming AI via long-lived port ---
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'ai-stream') return;
  port.onMessage.addListener(async (message) => {
    if (message.type !== 'STREAM_AI') return;
    try {
      await handleAIStream(message, port);
    } catch (err) {
      try { port.postMessage({ type: 'error', error: err.message }); } catch (_) {}
    }
  });
});

async function handleAIStream(request, port) {
  const { provider, model, prompt, system, history, image } = request;

  let base64Data = null;
  if (image) {
    base64Data = image.startsWith('data:') ? image.split(',')[1] : image;
  }

  function send(msg) {
    try { port.postMessage(msg); } catch (_) {}
  }

  async function readSSE(response, onChunk) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const raw = line.slice(6).trim();
        if (raw === '[DONE]') continue;
        try { onChunk(JSON.parse(raw)); } catch (_) {}
      }
    }
  }

  if (provider === 'gemini') {
    const { gemini_api_key } = await chrome.storage.local.get('gemini_api_key');
    if (!gemini_api_key) throw new Error('Missing Gemini API Key. Configure it in Settings.');

    const targetModel = model || 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:streamGenerateContent?key=${gemini_api_key}&alt=sse`;

    const contents = [];
    if (history?.length) {
      history.forEach(msg => contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }]
      }));
    }
    const userParts = [];
    if (prompt) userParts.push({ text: prompt });
    if (base64Data) userParts.push({ inlineData: { mimeType: 'image/png', data: base64Data } });
    if (!userParts.length) userParts.push({ text: '' });
    contents.push({ role: 'user', parts: userParts });

    const body = { contents };
    if (system) body.systemInstruction = { parts: [{ text: system }] };

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      throw new Error(`Google API: ${errBody?.error?.message || `HTTP ${response.status}`}`);
    }

    await readSSE(response, (json) => {
      const chunk = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (chunk) send({ type: 'chunk', text: chunk });
    });

  } else if (provider === 'claude') {
    const { claude_api_key } = await chrome.storage.local.get('claude_api_key');
    if (!claude_api_key) throw new Error('Missing Claude API Key. Configure it in Settings.');

    const targetModel = model || 'claude-haiku-4-5';
    const url = 'https://api.anthropic.com/v1/messages';

    const messages = [];
    if (history?.length) {
      history.forEach(msg => messages.push({
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        content: msg.content
      }));
    }
    const userContent = [];
    if (base64Data) userContent.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: base64Data } });
    if (prompt) userContent.push({ type: 'text', text: prompt });
    if (!userContent.length) userContent.push({ type: 'text', text: '' });
    messages.push({ role: 'user', content: userContent });

    const body = { model: targetModel, max_tokens: 1024, messages, stream: true };
    if (system) body.system = system;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': claude_api_key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      throw new Error(`Anthropic API: ${errBody?.error?.message || `HTTP ${response.status}`}`);
    }

    await readSSE(response, (json) => {
      if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') {
        send({ type: 'chunk', text: json.delta.text });
      }
    });

  } else if (provider === 'ollama') {
    const targetUrl = request.ollamaUrl || 'http://localhost:11434/api/generate';
    const targetModel = model || 'llama3';

    let body = {};
    if (targetUrl.includes('/api/chat')) {
      const messages = [];
      if (system) messages.push({ role: 'system', content: system });
      if (history?.length) {
        history.forEach(msg => messages.push({
          role: msg.role === 'assistant' ? 'assistant' : 'user',
          content: msg.content
        }));
      }
      const userMsg = { role: 'user', content: prompt || '' };
      if (base64Data) userMsg.images = [base64Data];
      messages.push(userMsg);

      body = { model: targetModel, messages, stream: true };
    } else {
      let fullPrompt = prompt || '';
      if (history?.length) {
        const histContext = history.map(m => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`).join('\n');
        fullPrompt = `${histContext}\nUser: ${fullPrompt}\nAssistant:`;
      }
      body = { model: targetModel, prompt: fullPrompt, stream: true };
      if (system) body.system = system;
      if (base64Data) body.images = [base64Data];
    }

    let response;
    try {
      response = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
    } catch (err) {
      throw new Error(`Cannot connect to Ollama server at ${targetUrl}. Is Ollama running locally? (${err.message})`);
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Ollama Stream Error (${response.status}): ${errText || response.statusText}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const json = JSON.parse(line);
          const chunk = json.message?.content || json.response;
          if (chunk) send({ type: 'chunk', text: chunk });
        } catch (_) {}
      }
    }
    if (buffer.trim()) {
      try {
        const json = JSON.parse(buffer);
        const chunk = json.message?.content || json.response;
        if (chunk) send({ type: 'chunk', text: chunk });
      } catch (_) {}
    }

  } else {
    throw new Error(`Unknown provider for streaming: ${provider}`);
  }

  send({ type: 'done' });
}
