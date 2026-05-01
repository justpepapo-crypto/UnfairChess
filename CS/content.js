// --- 1. Utility: Send Status Update to Popup ---
function reportStatus(text) {
    chrome.runtime.sendMessage({ action: 'UPDATE_STATUS', text: text });
}

// --- 2. Smart Board Finder ---
function findChessboardCoordinates() {
    const knownSelectors = ['chess-board', '.cg-wrap', '#board', '.chessboard', '.board'];
    
    for (let selector of knownSelectors) {
        const el = document.querySelector(selector);
        if (el) return el.getBoundingClientRect();
    }

    const allDivs = document.querySelectorAll('div, table');
    let bestMatch = null;
    let maxArea = 0;

    allDivs.forEach(el => {
        const rect = el.getBoundingClientRect();
        const isVisible = rect.width > 0 && rect.height > 0;
        const isSquare = Math.abs(rect.width - rect.height) < 15;
        const area = rect.width * rect.height;

        if (isVisible && isSquare && area > 40000 && area > maxArea) {
            maxArea = area;
            bestMatch = rect;
        }
    });

    return bestMatch;
}

// --- 3. Message Listener ---
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'PROCESS_SCREENSHOT') {
        reportStatus('Cropping board...');

        const rawImageUri = request.imageUri;
        const requestedTurn = request.turn; 
        const boardRect = findChessboardCoordinates();

        if (!boardRect) {
            reportStatus('Error: Board not found');
            return;
        }

        const img = new Image();
        img.onload = () => {
            const dpr = window.devicePixelRatio || 1;
            const canvas = document.createElement('canvas');
            canvas.width = boardRect.width * dpr;
            canvas.height = boardRect.height * dpr;
            const ctx = canvas.getContext('2d');
            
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
            reportStatus('Vision Engine...');
            
            chrome.runtime.sendMessage({
                action: 'PROCESS_CV',
                croppedDataUrl: croppedDataUrl
            }, (response) => {
                if (response && response.status === "success") {
                    const boardEl = document.querySelector('chess-board, .board, #board');
                    const isFlipped = boardEl ? boardEl.classList.contains('flipped') : false;

                    const fen = generateFen(response.board, requestedTurn, isFlipped);
                    
                    reportStatus('Stockfish...');
                    chrome.runtime.sendMessage({
                        action: 'START_ENGINE',
                        fen: fen
                    }, (engineResponse) => {
                        if (engineResponse && engineResponse.bestmove) {
                            const startSq = engineResponse.bestmove.substring(0, 2);
                            const pieceChar = getPieceAt(response.board, startSq, isFlipped);
                            
                            chrome.runtime.sendMessage({
                                action: 'BEST_MOVE_READY',
                                bestmove: engineResponse.bestmove,
                                piece: pieceChar
                            });
                        }
                    });
                    
                } else {
                    reportStatus('Error: CV Failed');
                }
            });
        };
        img.src = rawImageUri;
    }
});

// Helper to find piece at algebraic square
function getPieceAt(board, square, isFlipped) {
    const files = 'abcdefgh';
    const file = square[0];
    const rank = parseInt(square[1]);
    
    let fileIdx = files.indexOf(file);
    let rankIdx = 8 - rank;
    
    if (isFlipped) {
        fileIdx = 7 - fileIdx;
        rankIdx = 7 - rankIdx;
    }
    
    return board[rankIdx] ? board[rankIdx][fileIdx] : null;
}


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
            const piece = board[row][col];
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
    
    return `${fen} ${turn} KQkq - 0 1`;
}


