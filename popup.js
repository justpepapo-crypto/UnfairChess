document.addEventListener('DOMContentLoaded', () => {
    const analyzeBtn = document.getElementById('analyzeBtn');
    const statusEl = document.getElementById('status');

    analyzeBtn.addEventListener('click', () => {
        statusEl.textContent = 'Capturing screen...';
        statusEl.style.color = '#b9bbbe';

        // Send a message to the background script to take the screenshot and start the pipeline
        chrome.runtime.sendMessage({ action: 'START_ANALYSIS' }, (response) => {
            if (chrome.runtime.lastError) {
                statusEl.textContent = 'Error: Cannot communicate with background script.';
                statusEl.style.color = '#f04747';
                console.error(chrome.runtime.lastError);
            } else if (response && response.status === 'started') {
                statusEl.textContent = 'Analyzing board...';
                statusEl.style.color = '#43b581';
            } else {
                statusEl.textContent = 'Analysis triggered.';
            }
        });
    });
});
