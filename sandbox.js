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
                
                // Blend with gray background to preserve internal details (white vs black lines)
                if (rgba.channels() === 4) {
                    const bg = new cv.Mat(rgba.rows, rgba.cols, rgba.type(), new cv.Scalar(128, 128, 128, 255));
                    // Simple alpha composition
                    for (let i = 0; i < rgba.data.length; i += 4) {
                        const alpha = rgba.data[i + 3] / 255;
                        bg.data[i] = rgba.data[i] * alpha + 128 * (1 - alpha);
                        bg.data[i + 1] = rgba.data[i + 1] * alpha + 128 * (1 - alpha);
                        bg.data[i + 2] = rgba.data[i + 2] * alpha + 128 * (1 - alpha);
                    }
                    cv.cvtColor(bg, gray, cv.COLOR_RGBA2GRAY, 0);
                    bg.delete();
                } else {
                    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY, 0);
                }
                
                // Fuzzy Edge Extraction
                const edges = new cv.Mat();
                cv.Canny(gray, edges, 40, 120, 3, false); // Slightly more sensitive Canny
                cv.GaussianBlur(edges, edges, new cv.Size(3, 3), 0, 0, cv.BORDER_DEFAULT);
                
                const smallEdge = new cv.Mat();
                cv.resize(edges, smallEdge, new cv.Size(60, 60), 0, 0, cv.INTER_AREA);
                
                templates[piece] = { edge: smallEdge };
                
                rgba.delete();
                gray.delete();
                edges.delete();
                
                loaded++;
                templatesLoaded = loaded;
                if (loaded === pieceNames.length) {
                    console.log("[UnfairChess Sandbox] All 12 fuzzy-edge templates processed!");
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
                
                // Prepare whole board edges
                const allEdges = new cv.Mat();
                cv.Canny(srcGray, allEdges, 50, 150, 3, false);
                cv.GaussianBlur(allEdges, allEdges, new cv.Size(3, 3), 0, 0, cv.BORDER_DEFAULT);

                const sqWidth = src.cols / 8;
                const sqHeight = src.rows / 8;
                const boardArray = [];
                const dsize = new cv.Size(60, 60);
                const diagnosticSummary = [];

                for (let row = 0; row < 8; row++) {
                    const rowArray = [];
                    for (let col = 0; col < 8; col++) {
                        // Reduced margin from 15% to 5% to avoid cropping pieces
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
                        if (edgeCount < 30) {
                            rowArray.push('');
                            resizedSq.delete();
                            squareEdge.delete();
                            continue;
                        }

                        // Template Matching
                        let bestMatch = '';
                        let highestScore = 0;

                        for (const piece of pieceNames) {
                            const result = new cv.Mat();
                            cv.matchTemplate(resizedSq, templates[piece].edge, result, cv.TM_CCOEFF_NORMED);
                            
                            const minMax = cv.minMaxLoc(result);
                            if (minMax.maxVal > highestScore) {
                                highestScore = minMax.maxVal;
                                bestMatch = piece;
                            }
                            result.delete();
                        }

                        // Validation Logic
                        if (bestMatch && highestScore > 0.28) { 
                            const detectedColor = bestMatch[0]; 
                            let type = bestMatch[1];
                            
                            // Peak Brightness Logic
                            const squareRaw = srcGray.roi(rect);
                            const minMaxSq = cv.minMaxLoc(squareRaw);
                            const meanVal = cv.mean(squareRaw)[0];
                            squareRaw.delete();

                            let actualColor = detectedColor;
                            
                            // If we see very bright pixels, it's definitely a White piece
                            if (minMaxSq.maxVal > 210) {
                                actualColor = 'w';
                            } else if (meanVal < 130) {
                                actualColor = 'b';
                            }
                            
                            // Update Diagnostic with more info
                            const diag = `[${row},${col}] match:${bestMatch} score:${highestScore.toFixed(2)} mean:${meanVal.toFixed(0)} max:${minMaxSq.maxVal.toFixed(0)}`;
                            diagnosticSummary.push(diag);
                            console.log(`[Diagnostic] ${diag}`);

                            if (actualColor === 'w') type = type.toUpperCase();
                            rowArray.push(type);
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
                
                console.timeEnd("CV_Processing");
                console.log("[UnfairChess Sandbox] CV processing complete. Sending results back.");

                // Send the result back to offscreen.js
                event.source.postMessage({
                    action: 'CV_RESULT',
                    status: 'success',
                    board: boardArray,
                    diagnostics: diagnosticSummary // Send all diagnostics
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
