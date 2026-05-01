const https = require('https');
const fs = require('fs');
const path = require('path');

const targetPath = path.join(__dirname, 'opencv.js');
const file = fs.createWriteStream(targetPath);

console.log("Downloading OpenCV.js... (This is an 8MB file, it may take 10-20 seconds).");

https.get("https://docs.opencv.org/4.8.0/opencv.js", response => {
    response.pipe(file);
    file.on('finish', () => {
        file.close();
        console.log("OpenCV.js successfully downloaded to workspace.");
    });
}).on('error', err => {
    console.error("Error downloading OpenCV.js:", err.message);
});
