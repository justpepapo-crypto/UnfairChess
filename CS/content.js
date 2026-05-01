// --- 1. The Floating Widget ---
function injectWidget() {
    // Avoid injecting multiple times
    if (document.getElementById('unfairchess-widget')) return;

    const btn = document.createElement('button');
    btn.id = 'unfairchess-widget';
    btn.innerText = '♟️ Analyze';
    btn.style.cssText = `
        position: fixed;
        bottom: 20px;
        right: 20px;
        z-index: 999999;
        padding: 12px 16px;
        background-color: #43b581;
        color: white;
        border: none;
        border-radius: 8px;
        font-family: sans-serif;
        font-weight: bold;
        font-size: 14px;
        cursor: pointer;
        box-shadow: 0 4px 6px rgba(0,0,0,0.3);
        transition: transform 0.2s;
    `;

    btn.onmouseover = () => btn.style.transform = 'scale(1.05)';
    btn.onmouseout = () => btn.style.transform = 'scale(1)';

    btn.addEventListener('click', () => {
        btn.innerText = 'Wait...';
        // Send message to background.js to trigger screenshot
        chrome.runtime.sendMessage({ action: 'START_ANALYSIS' });
    });

    document.body.appendChild(btn);
}

// Inject the widget immediately
injectWidget();

// --- 2. Smart Board Finder ---
function findChessboardCoordinates() {
    // Priority 1: Known platforms (Chess.com, Lichess)
    const knownSelectors = ['chess-board', '.cg-wrap', '#board', '.chessboard', '.board'];
    
    for (let selector of knownSelectors) {
        const el = document.querySelector(selector);
        if (el) {
            console.log(`[UnfairChess] Found board using selector: ${selector}`);
            return el.getBoundingClientRect();
        }
    }

    // Priority 2: DOM Heuristic (Find the largest square-ish element on screen)
    // Useful for arbitrary chess blogs or unknown sites
    const allDivs = document.querySelectorAll('div, table');
    let bestMatch = null;
    let maxArea = 0;

    allDivs.forEach(el => {
        const rect = el.getBoundingClientRect();
        const isVisible = rect.width > 0 && rect.height > 0;
        const isSquare = Math.abs(rect.width - rect.height) < 15; // 15px tolerance
        const area = rect.width * rect.height;

        // A chess board is usually quite large (e.g. > 200x200)
        if (isVisible && isSquare && area > 40000 && area > maxArea) {
            maxArea = area;
            bestMatch = rect;
        }
    });

    if (bestMatch) {
        console.log("[UnfairChess] Found board using heuristic (largest square element).");
        return bestMatch;
    }

    console.warn("[UnfairChess] Could not automatically find the chessboard.");
    return null;
}

// --- 3. Message Listener ---
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'PROCESS_SCREENSHOT') {
        const widget = document.getElementById('unfairchess-widget');
        if (widget) widget.innerText = 'Analyzing...';

        const rawImageUri = request.imageUri;
        const boardRect = findChessboardCoordinates();

        if (!boardRect) {
            alert("UnfairChess: Could not find the board on this page. (Manual crop tool coming later)");
            if (widget) widget.innerText = '♟️ Analyze';
            return;
        }

        console.log("[UnfairChess] Board Coordinates:", boardRect);
        
        const img = new Image();
        img.onload = () => {
            // Handle Retina/high-DPI displays (captureVisibleTab captures physical pixels)
            const dpr = window.devicePixelRatio || 1;
            
            // Create an in-memory canvas
            const canvas = document.createElement('canvas');
            canvas.width = boardRect.width * dpr;
            canvas.height = boardRect.height * dpr;
            const ctx = canvas.getContext('2d');
            
            // Crop the image: drawImage(image, sourceX, sourceY, sourceW, sourceH, destX, destY, destW, destH)
            ctx.drawImage(
                img, 
                boardRect.left * dpr, 
                boardRect.top * dpr, 
                boardRect.width * dpr, 
                boardRect.height * dpr, 
                0, 0, 
                canvas.width, 
                canvas.height
            );
            
            const croppedDataUrl = canvas.toDataURL('image/png');
            console.log("[UnfairChess] Board successfully cropped!");
            
            // DEBUG: Show the cropped image briefly in the corner to verify it worked
            const preview = new Image();
            preview.src = croppedDataUrl;
            preview.style.cssText = 'position:fixed; top:10px; left:10px; z-index:999999; border: 4px solid #43b581; max-width: 200px; box-shadow: 0 0 15px rgba(0,0,0,0.8);';
            document.body.appendChild(preview);
            
            setTimeout(() => {
                preview.remove();
            }, 3000);

            // 5. Send the cropped image to the Background script -> Offscreen Document for OpenCV
            if (widget) widget.innerText = 'OpenCV Running...';
            
            chrome.runtime.sendMessage({
                action: 'PROCESS_CV',
                croppedDataUrl: croppedDataUrl
            }, (response) => {
                if (response && response.status === "success") {
                    console.log("[UnfairChess] OpenCV processed the board successfully!");
                    
                    // 1. Determine whose turn it is
                    let turn = 'w';
                    const pageText = document.body.innerText;
                    if (pageText.includes("Black to move") || pageText.includes("Black's Turn")) {
                        turn = 'b';
                    }
                    
                    // Determine if board is flipped
                    const boardEl = document.querySelector('chess-board, .board, #board');
                    const isFlipped = boardEl ? boardEl.classList.contains('flipped') : false;
                    if (isFlipped) console.log("[UnfairChess] Board is flipped (Black's perspective)");

                    // 2. Generate FEN
                    const fen = generateFen(response.board, turn, isFlipped);
                    console.log("%c FEN: " + fen, "color: #43b581; font-weight: bold; font-size: 14px;");

                    // 3. Trigger Stockfish Analysis
                    if (widget) widget.innerText = 'Stockfish Analyzing...';
                    chrome.runtime.sendMessage({
                        action: 'START_ENGINE',
                        fen: fen
                    }, (engineResponse) => {
                        if (engineResponse && engineResponse.bestmove) {
                            console.log("%c Best Move: " + engineResponse.bestmove, "color: #ff4757; font-weight: bold; font-size: 16px;");
                            if (widget) widget.innerText = 'Move: ' + engineResponse.bestmove;
                            
                            // Highlight the move (Phase 5 placeholder)
                            // drawArrow(engineResponse.bestmove); 
                        }
                    });
                    
                } else {
                    console.error("[UnfairChess] OpenCV error:", response);
                    if (widget) widget.innerText = '⚠️ Error';
                }
                
                // Reset widget after some time
                setTimeout(() => {
                    // if (widget) widget.innerText = '♟️ Analyze';
                }, 5000);
            });
        };
        img.src = rawImageUri;
    }
});

// --- 4. FEN Generator ---
function generateFen(board, turn, isFlipped) {
    let fen = '';
    const rowOrder = isFlipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
    const colOrder = isFlipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

    for (let i = 0; i < 8; i++) {
        const row = rowOrder[i];
        let empty = 0;
        for (let j = 0; j < 8; j++) {
            const col = colOrder[j];
            const piece = board[row][col]; // e.g. 'P', 'k', or ''
            if (piece === '') {
                empty++;
            } else {
                if (empty > 0) {
                    fen += empty;
                    empty = 0;
                }
                fen += piece;
            }
        }
        if (empty > 0) fen += empty;
        if (i < 7) fen += '/';
    }
    
    // Format: [Board] [Turn] [Castling] [EnPassant] [Halfmove] [Fullmove]
    // For now, we use placeholders for castling/ep as they require move history or complex scraping
    return `${fen} ${turn} KQkq - 0 1`;
}
