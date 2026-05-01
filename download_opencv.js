const https = require('https');
const fs = require('fs');
const path = require('path');

const files = [
    { name: 'stockfish.js', url: 'https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.wasm.js' },
    { name: 'stockfish.wasm', url: 'https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.wasm' }
];

files.forEach(f => {
    const targetPath = path.join(__dirname, f.name);
    const file = fs.createWriteStream(targetPath);
    console.log(`Downloading ${f.name}...`);

    https.get(f.url, response => {
        response.pipe(file);
        file.on('finish', () => {
            file.close();
            console.log(`✅ ${f.name} downloaded.`);
        });
    }).on('error', err => {
        console.error(`❌ Error downloading ${f.name}:`, err.message);
    });
});

