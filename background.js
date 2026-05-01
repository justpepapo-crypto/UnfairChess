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
    if (request.action === 'START_ANALYSIS') {
        // 1. Tell the popup/widget that we started
        sendResponse({ status: 'started' });

        // 2. Find the active tab
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (!tabs || tabs.length === 0) return;
            const activeTab = tabs[0];

            // 3. Take a screenshot of the entire visible window
            chrome.tabs.captureVisibleTab(activeTab.windowId, { format: 'png' }, (dataUrl) => {
                if (chrome.runtime.lastError) {
                    console.error("Screenshot error:", chrome.runtime.lastError);
                    return;
                }

                // 4. Send the screenshot data to the content script for cropping
                chrome.tabs.sendMessage(activeTab.id, {
                    action: 'PROCESS_SCREENSHOT',
                    imageUri: dataUrl
                });
            });
        });
    }

    if (request.action === 'PROCESS_CV') {
        // 5. Spin up the offscreen document (if not already running)
        setupOffscreenDocument('offscreen.html').then(() => {
            // 6. Forward the cropped image to offscreen.js for OpenCV processing
            chrome.runtime.sendMessage({
                action: 'RUN_CV',
                croppedDataUrl: request.croppedDataUrl
            }, (response) => {
                if (response && response.board) {
                    console.log("[UnfairChess Background] Received 2D Board Array!");
                    console.table(response.board);
                }
                // 7. Send the final results back to the content script
                sendResponse(response);
            });
        });
        
        return true; // Keep channel open
    }

    if (request.action === 'START_ENGINE') {
        console.log("[UnfairChess Background] Relaying START_ENGINE request to Offscreen...");
        chrome.runtime.sendMessage({
            action: 'START_ANALYSIS',
            fen: request.fen
        }, (response) => {
            console.log("[UnfairChess Background] Received Best Move:", response);
            sendResponse(response);
        });
        return true;
    }
});
