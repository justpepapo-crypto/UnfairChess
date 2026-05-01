// This acts as a bridge between background.js and the sandbox iframe.
// We must do this because Manifest V3 does not allow 'unsafe-eval',
// which OpenCV.js requires to run. Sandboxed iframes are exempt from this rule!

let messageResolver = null;
const pieceNames = ['wk', 'wq', 'wr', 'wb', 'wn', 'wp', 'bk', 'bq', 'br', 'bb', 'bn', 'bp'];

// 0. Load templates and send them to the sandbox immediately
async function initSandbox() {
    const templates = {};
    for (const piece of pieceNames) {
        const url = chrome.runtime.getURL(`assets/chessxcom/templates/neo/${piece}.png`);
        const resp = await fetch(url);
        const blob = await resp.blob();
        templates[piece] = await new Promise(resolve => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.readAsDataURL(blob);
        });
    }
    
    const iframe = document.getElementById('sandbox');
    iframe.contentWindow.postMessage({
        action: 'LOAD_TEMPLATES',
        templates: templates,
        stockfishUrl: chrome.runtime.getURL('stockfish.js')
    }, '*');
    console.log("[UnfairChess Offscreen] Sent templates and Stockfish URL to Sandbox.");
}

// Ensure the sandbox is initialized when the offscreen document is ready
window.addEventListener('DOMContentLoaded', () => {
    // Give it a tiny bit of time for the iframe script to load its listener
    setTimeout(initSandbox, 500);
});

// 1. Listen for messages from background.js
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'RUN_CV') {
        const iframe = document.getElementById('sandbox');
        messageResolver = sendResponse;
        console.log("[UnfairChess Offscreen] Relaying RUN_CV request to Sandbox...");
        iframe.contentWindow.postMessage({
            action: 'RUN_CV',
            croppedDataUrl: request.croppedDataUrl
        }, '*');
        return true; 
    }

    if (request.action === 'START_ANALYSIS') {
        const iframe = document.getElementById('sandbox');
        // We don't necessarily need a resolver here if it's a one-way trigger,
        // but we'll use one to send the bestmove back if needed synchronously.
        messageResolver = sendResponse; 
        console.log("[UnfairChess Offscreen] Relaying START_ANALYSIS to Sandbox...");
        iframe.contentWindow.postMessage({
            action: 'START_ANALYSIS',
            fen: request.fen,
            depth: request.depth || 15
        }, '*');
        return true;
    }
});

// 2. Listen for replies from the sandbox iframe
window.addEventListener('message', (event) => {
    if (!event.data) return;

    if (event.data.action === 'CV_RESULT') {
        console.log("[UnfairChess Offscreen] Received CV_RESULT from Sandbox.");
        if (messageResolver) {
            messageResolver({
                status: event.data.status,
                board: event.data.board,
                fen: event.data.fen,
                diagnostics: event.data.diagnostics
            });
            messageResolver = null;
        }
    }

    if (event.data.action === 'ENGINE_RESULT') {
        console.log("[UnfairChess Offscreen] Received ENGINE_RESULT from Sandbox. Forwarding to Background...");
        // Since we stored the sendResponse in messageResolver during START_ANALYSIS, use it now.
        if (messageResolver) {
            messageResolver({
                status: 'success',
                bestmove: event.data.bestmove
            });
            messageResolver = null;
        } else {
            // If no resolver (async background call), send a direct message back to background.js
            chrome.runtime.sendMessage({
                action: 'BEST_MOVE_READY',
                bestmove: event.data.bestmove
            });
        }
    }
});
