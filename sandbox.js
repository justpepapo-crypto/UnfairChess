let cvReady = false;
const pieceNames = ['wk', 'wq', 'wr', 'wb', 'wn', 'wp', 'bk', 'bq', 'br', 'bb', 'bn', 'bp'];
const templates = {}; // Stores { edge: cv.Mat }
let templatesLoaded = 0;

// Initialize OpenCV safely via polling
function checkOpenCvReady() {
    if (typeof cv !== 'undefined' && typeof cv.Mat !== 'undefined') {
        setup();
    } else {
        console.log("[UnfairChess Sandbox] Waiting for OpenCV.js WebAssembly to compile...");
        setTimeout(checkOpenCvReady, 500);
    }
}
checkOpenCvReady();

function setup() {
    if (cvReady) return;
    cvReady = true;
    console.log("[UnfairChess Sandbox] OpenCV.js initialized. Waiting for templates from bridge...");
}

function generateFEN(board) {
    let fen = "";
    for (let row = 0; row < 8; row++) {
        let empty = 0;
        for (let col = 0; col < 8; col++) {
            let p = board[row][col];
            if (p === "") {
                empty++;
            } else {
                if (empty > 0) {
                    fen += empty;
                    empty = 0;
                }
                fen += p;
            }
        }
        if (empty > 0) fen += empty;
        if (row < 7) fen += "/";
    }
    // Default suffix for turn and rights (will be refined in later phases)
    return fen + " w KQkq - 0 1";
}

// Listen for messages from the Offscreen Document
window.addEventListener('message', (event) => {
    if (!event.data) return;

    if (event.data.action === 'LOAD_TEMPLATES') {
        const templateData = event.data.templates;
        let loaded = 0;
        
        pieceNames.forEach(piece => {
            const img = new Image();
            img.onload = () => {
                const rgba = cv.imread(img);
                const gray = new cv.Mat();
                
                // Blend with neutral gray background to preserve silhouettes
                const bg = new cv.Mat(rgba.rows, rgba.cols, rgba.type(), new cv.Scalar(128, 128, 128, 255));
                for (let i = 0; i < rgba.data.length; i += 4) {
                    const alpha = rgba.data[i + 3] / 255;
                    bg.data[i] = rgba.data[i] * alpha + 128 * (1 - alpha);
                    bg.data[i+1] = rgba.data[i+1] * alpha + 128 * (1 - alpha);
                    bg.data[i+2] = rgba.data[i+2] * alpha + 128 * (1 - alpha);
                }
                cv.cvtColor(bg, gray, cv.COLOR_RGBA2GRAY, 0);
                bg.delete();
                
                // 1. Fuzzy Edge Template (for Shape)
                const edges = new cv.Mat();
                cv.Canny(gray, edges, 40, 120, 3, false);
                cv.GaussianBlur(edges, edges, new cv.Size(3, 3), 0, 0, cv.BORDER_DEFAULT);
                const smallEdge = new cv.Mat();
                cv.resize(edges, smallEdge, new cv.Size(60, 60), 0, 0, cv.INTER_AREA);
                
                // 2. Grayscale Template (for Color/Detail)
                const smallGray = new cv.Mat();
                cv.resize(gray, smallGray, new cv.Size(60, 60), 0, 0, cv.INTER_AREA);
                
                templates[piece] = { edge: smallEdge, gray: smallGray };
                
                rgba.delete();
                gray.delete();
                edges.delete();
                
                loaded++;
                templatesLoaded = loaded;
                if (loaded === pieceNames.length) {
                    console.log("[UnfairChess Sandbox] All dual-templates processed!");
                }
            };
            img.src = templateData[piece];
        });
    }

    if (event.data.action === 'RUN_CV') {
        console.log("[UnfairChess Sandbox] Received image for processing.");
        const processImage = () => {
            if (!cvReady || templatesLoaded < pieceNames.length) {
                console.log(`[UnfairChess Sandbox] Still initializing... (OpenCV: ${cvReady}, Templates: ${templatesLoaded}/12). Retrying in 500ms...`);
                setTimeout(processImage, 500);
                return;
            }

            console.time("CV_Processing");

            const img = new Image();
            img.onload = () => {
                const src = cv.imread(img);
                const srcGray = new cv.Mat();
                cv.cvtColor(src, srcGray, cv.COLOR_RGBA2GRAY, 0);
                
                // 1. Prepare global board edges (more stable for shape matching)
                const allEdges = new cv.Mat();
                cv.Canny(srcGray, allEdges, 40, 120, 3, false);
                cv.GaussianBlur(allEdges, allEdges, new cv.Size(3, 3), 0, 0, cv.BORDER_DEFAULT);

                const sqWidth = src.cols / 8;
                const sqHeight = src.rows / 8;
                const boardArray = [];
                const dsize = new cv.Size(60, 60);
                const diagnosticSummary = [];

                for (let row = 0; row < 8; row++) {
                    const rowArray = [];
                    for (let col = 0; col < 8; col++) {
                        const marginW = Math.floor(sqWidth * 0.05);
                        const marginH = Math.floor(sqHeight * 0.05);
                        const rect = new cv.Rect(
                            Math.floor(col * sqWidth) + marginW, 
                            Math.floor(row * sqHeight) + marginH, 
                            Math.floor(sqWidth) - (2 * marginW), 
                            Math.floor(sqHeight) - (2 * marginH)
                        );
                        
                        const squareEdge = allEdges.roi(rect);
                        const resizedSq = new cv.Mat();
                        cv.resize(squareEdge, resizedSq, dsize, 0, 0, cv.INTER_AREA);
                        
                        const edgeCount = cv.countNonZero(resizedSq);
                        
                        // Lower threshold to be extremely sensitive
                        if (edgeCount < 10) { 
                            rowArray.push('');
                            squareEdge.delete();
                            resizedSq.delete();
                            continue;
                        }

                        // 1. SHAPE MATCHING (Using Edges)
                        let bestShape = '';
                        let highestShapeScore = 0;

                        for (const piece of pieceNames) {
                            const result = new cv.Mat();
                            cv.matchTemplate(resizedSq, templates[piece].edge, result, cv.TM_CCOEFF_NORMED);
                            const maxVal = cv.minMaxLoc(result).maxVal;
                            if (maxVal > highestShapeScore) {
                                highestShapeScore = maxVal;
                                bestShape = piece;
                            }
                            result.delete();
                        }

                        // Log EVERYTHING for debugging missing pieces
                        if (highestShapeScore > 0.05) {
                             console.log(`[Diagnostic-Raw] [${row},${col}] edgeCount:${edgeCount} best:${bestShape} score:${highestShapeScore.toFixed(3)}`);
                        }

                        // 2. COLOR MATCHING
                        if (bestShape && highestShapeScore > 0.10) { // Very lenient threshold
                            const type = bestShape[1];
                            const squareRaw = srcGray.roi(rect);
                            
                            const normSq = new cv.Mat();
                            cv.normalize(squareRaw, normSq, 0, 255, cv.NORM_MINMAX);
                            
                            const resizedRaw = new cv.Mat();
                            cv.resize(normSq, resizedRaw, dsize, 0, 0, cv.INTER_AREA);

                            const resW = new cv.Mat();
                            const resB = new cv.Mat();
                            cv.matchTemplate(resizedRaw, templates['w'+type].gray, resW, cv.TM_CCOEFF_NORMED);
                            cv.matchTemplate(resizedRaw, templates['b'+type].gray, resB, cv.TM_CCOEFF_NORMED);
                            
                            const scoreW = cv.minMaxLoc(resW).maxVal;
                            const scoreB = cv.minMaxLoc(resB).maxVal;
                            
                            let actualColor = (scoreW > scoreB) ? 'w' : 'b';
                            
                            const diag = `[${row},${col}] shape:${type} scoreW:${scoreW.toFixed(2)} scoreB:${scoreB.toFixed(2)} (conf:${highestShapeScore.toFixed(2)})`;
                            diagnosticSummary.push(diag);
                            // console.log(`[Diagnostic] ${diag}`);

                            let finalPiece = (actualColor === 'w') ? type.toUpperCase() : type;
                            rowArray.push(finalPiece);
                            
                            squareRaw.delete();
                            normSq.delete();
                            resizedRaw.delete();
                            resW.delete();
                            resB.delete();
                        } else {
                            rowArray.push('');
                        }

                        resizedSq.delete();
                        squareEdge.delete();
                    }
                    boardArray.push(rowArray);
                }

                src.delete();
                srcGray.delete();
                allEdges.delete();
                
                const finalFen = generateFEN(boardArray);
                console.log(`[UnfairChess Sandbox] Generated FEN: ${finalFen}`);
                
                console.timeEnd("CV_Processing");
                console.log("[UnfairChess Sandbox] CV processing complete. Sending results back.");

                // Send the result back to offscreen.js
                event.source.postMessage({
                    action: 'CV_RESULT',
                    status: 'success',
                    board: boardArray,
                    fen: finalFen,
                    diagnostics: diagnosticSummary
                }, event.origin);
            };
            img.onerror = () => {
                console.error("[UnfairChess Sandbox] Failed to load image data URL.");
                event.source.postMessage({
                    action: 'CV_RESULT',
                    status: 'error',
                    message: 'Image load failed'
                }, event.origin);
            };
            img.src = event.data.croppedDataUrl;
        };
        
        processImage();
    }
});

