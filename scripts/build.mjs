import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
await rm(dist, { recursive: true, force: true });
await mkdir(path.join(dist, 'vendor'), { recursive: true });
await cp(path.join(root, 'app'), path.join(dist, 'app'), { recursive: true });
let html = await readFile(path.join(root, 'app/index.html'), 'utf8');
html = html.replace('href="./style.css"', 'href="./app/style.css"').replace('src="./main.js"', 'src="./app/main.js"');
await writeFile(path.join(dist, 'index.html'), html);
await rm(path.join(dist, 'app/index.html'));
await cp(path.join(root, 'public'), dist, { recursive: true });
await cp(path.join(root, 'node_modules/@techstark/opencv-js/dist/opencv.js'), path.join(dist, 'vendor/opencv.js'));
await cp(path.join(root, 'node_modules/@techstark/opencv-js/LICENSE'), path.join(dist, 'vendor/OPENCV-JS-LICENSE.txt'));
await cp(path.join(root, 'node_modules/qrcode-generator/dist/qrcode.mjs'), path.join(dist, 'vendor/qrcode.js'));
await cp(path.join(root, 'LICENSE'), path.join(dist, 'LICENSE.txt'));
await cp(path.join(root, 'THIRD_PARTY_NOTICES.md'), path.join(dist, 'THIRD_PARTY_NOTICES.txt'));
await writeFile(path.join(dist, '.nojekyll'), '');

async function filesIn(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const result = [];
  for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name))) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await filesIn(target));
    else result.push(target);
  }
  return result;
}
// Pages upload artifacts omit dotfiles such as .nojekyll. Cache only served assets.
const files = (await filesIn(dist)).filter(file =>
  !path.relative(dist, file).split(path.sep).some(part => part.startsWith('.')));
const digest = createHash('sha256');
for (const file of files) digest.update(path.relative(dist, file)).update(await readFile(file));
const template = await readFile(path.join(root, 'scripts/sw-template.js'), 'utf8');
digest.update('sw-template.js').update(template);
const buildId = '0.1.0-' + digest.digest('hex').slice(0, 12);
await writeFile(path.join(dist, 'index.html'), (await readFile(path.join(dist, 'index.html'), 'utf8')).replaceAll('__BUILD_ID__', buildId));
const urls = ['./', ...files.map(file => './' + path.relative(dist, file).split(path.sep).join('/'))];
await writeFile(path.join(dist, 'sw.js'), template.replace('__BUILD_ID__', JSON.stringify(buildId)).replace('__PRECACHE__', JSON.stringify(urls)));
await writeFile(path.join(dist, 'version.json'), JSON.stringify({ version: '0.1.0', build: buildId, opencv: '4.12.0', experiment: 'camera-webgl' }) + '\n');
console.log(`Built ${files.length} files + service worker (${buildId}). OpenCV is bundled locally; no runtime CDN.`);
