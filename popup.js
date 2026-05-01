document.addEventListener('DOMContentLoaded', () => {
    const whiteBtn = document.getElementById('whiteBtn');
    const blackBtn = document.getElementById('blackBtn');
    const statusEl = document.getElementById('status');
    const moveEl = document.getElementById('bestMove');
    const pieceImg = document.getElementById('pieceImg');
    const themeToggle = document.getElementById('themeToggle');

    // --- Theme Management ---
    const setTheme = (isLight) => {
        if (isLight) {
            document.body.classList.add('light-mode');
            themeToggle.textContent = '☀️';
        } else {
            document.body.classList.remove('light-mode');
            themeToggle.textContent = '🌙';
        }
        chrome.storage.local.set({ lightMode: isLight });
    };

    // Default to Light Mode (true) if not set
    chrome.storage.local.get(['lightMode'], (result) => {
        const isLight = result.lightMode !== undefined ? result.lightMode : true;
        setTheme(isLight);
    });

    themeToggle.addEventListener('click', () => {
        const isLight = document.body.classList.contains('light-mode');
        setTheme(!isLight);
    });

    // --- Analysis Management ---
    const startAnalysis = (turn) => {
        statusEl.textContent = 'Analyzing board state...';
        moveEl.textContent = '----';
        moveEl.classList.add('empty-move');
        pieceImg.classList.remove('visible');
        
        chrome.runtime.sendMessage({ action: 'START_ANALYSIS', turn: turn });
    };

    whiteBtn.addEventListener('click', () => startAnalysis('w'));
    blackBtn.addEventListener('click', () => startAnalysis('b'));

    chrome.runtime.onMessage.addListener((request) => {
        if (request.action === 'UPDATE_STATUS') {
            statusEl.textContent = request.text;
        }
        if (request.action === 'BEST_MOVE_READY') {
            statusEl.textContent = 'Calculation Finished';
            moveEl.textContent = request.bestmove;
            moveEl.classList.remove('empty-move');

            if (request.piece) {
                const color = request.piece === request.piece.toUpperCase() ? 'w' : 'b';
                const type = request.piece.toLowerCase();
                const assetPath = `assets/chessxcom/templates/neo/${color}${type}.png`;
                pieceImg.src = chrome.runtime.getURL(assetPath);
                pieceImg.classList.add('visible');
            }
        }
    });
});





