document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.getElementById('autoTyperToggle');

    chrome.storage.local.get(['autoTyperEnabled'], (result) => {
        toggle.checked = result.autoTyperEnabled || false;
    });

    toggle.addEventListener('change', () => {
        chrome.storage.local.set({ autoTyperEnabled: toggle.checked });
    });
});
