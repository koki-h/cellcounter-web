import { mkdir, writeFile } from 'node:fs/promises';
import { qrcode } from 'qrcode-generator';
import { createShareQr } from '../app/share-url.js';

const url = new URL(process.argv[2] || 'https://koki-h.github.io/cellcounter-web/').href;
const qr = createShareQr(url, qrcode);
const svg = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true,
  title: 'CellCounter Web', alt: 'Open ' + url });
const directory = new URL('../docs/', import.meta.url);
await mkdir(directory, { recursive: true });
await writeFile(new URL('app-qr.svg', directory), svg + '\n');
console.log('README QR: ' + url);
