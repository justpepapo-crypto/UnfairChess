// Utility to ensure offscreen document exists
async function setupOffscreenDocument(path) {
    if (await chrome.offscreen.hasDocument()) return;
    
    await chrome.offscreen.createDocument({
        url: path,
        reasons: ['DOM_PARSER'],
        justification: 'Running OpenCV computer vision on chess board'
    });
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    // 1. Trigger from Popup
    if (request.action === 'START_ANALYSIS') {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (!tabs || tabs.length === 0) {
                sendResponse({ status: 'error', message: 'No active tab' });
                return;
            }
            const activeTab = tabs[0];

            chrome.tabs.captureVisibleTab(activeTab.windowId, { format: 'png' }, (dataUrl) => {
                if (chrome.runtime.lastError) {
                    console.error("Screenshot error:", chrome.runtime.lastError);
                    return;
                }

                chrome.tabs.sendMessage(activeTab.id, {
                    action: 'PROCESS_SCREENSHOT',
                    imageUri: dataUrl,
                    turn: request.turn 
                });
            });
        });
        return true;
    }

    // 2. Forward from Content Script
    if (request.action === 'PROCESS_CV') {
        setupOffscreenDocument('offscreen.html').then(() => {
            chrome.runtime.sendMessage({
                action: 'RUN_CV',
                croppedDataUrl: request.croppedDataUrl
            }, (response) => {
                sendResponse(response);
            });
        });
        return true;
    }

    if (request.action === 'START_ENGINE') {
        chrome.runtime.sendMessage({
            action: 'START_ANALYSIS',
            fen: request.fen
        }, (response) => {
            // Relay the final move to the popup
            chrome.runtime.sendMessage({
                action: 'BEST_MOVE_READY',
                bestmove: response.bestmove
            });
            sendResponse(response);
        });
        return true;
    }

    // 3. Relay status updates to Popup
    if (request.action === 'UPDATE_STATUS') {
        chrome.runtime.sendMessage(request);
    }

    // 4. Fallback for offscreen direct relay
    if (request.action === 'BEST_MOVE_READY') {
        chrome.runtime.sendMessage(request);
    }
});

