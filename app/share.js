import { appUrlFromModule, createShareQr } from './share-url.js';

export function setupSharing() {
  const $ = id => document.getElementById(id);
  const dialog = $('share-dialog');
  const image = $('share-qr');
  const qrStatus = $('share-qr-status');
  const urlField = $('share-url');
  const copyStatus = $('share-copy-status');
  const copyButton = $('share-copy');
  const url = appUrlFromModule(import.meta.url);
  let qrSource;
  let qrPreparing = false;
  urlField.value = url;

  async function open() {
    if ($('help-dialog').open) $('help-dialog').close();
    copyStatus.textContent = '';
    if (!dialog.open) dialog.showModal();
    if (qrPreparing || (qrSource && image.complete && image.naturalWidth)) return;
    qrPreparing = true;
    qrStatus.hidden = false;
    qrStatus.textContent = 'QRコードを準備しています';
    try {
      // Bundled and precached locally. Loading it on demand keeps camera startup
      // independent of the QR encoder and handles a failed load in this dialog.
      const { qrcode } = await import('../vendor/qrcode.js');
      const qr = createShareQr(url, qrcode);
      const svg = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
      qrSource = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      image.src = qrSource;
      await image.decode();
      image.hidden = false;
      qrStatus.hidden = true;
    } catch {
      qrSource = null;
      image.hidden = true;
      qrStatus.textContent = 'QRコードを表示できませんでした。下のURLをコピーして開いてください。';
    } finally {
      qrPreparing = false;
    }
  }

  $('share-button').addEventListener('click', open);
  $('help-share-button')?.addEventListener('click', open);
  $('share-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => $('share-button').focus({ preventScroll: true }));
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  copyButton.addEventListener('click', async () => {
    copyButton.disabled = true;
    copyStatus.textContent = '';
    try {
      await navigator.clipboard.writeText(url);
      copyStatus.textContent = 'リンクをコピーしました。';
    } catch {
      urlField.focus();
      urlField.select();
      urlField.setSelectionRange(0, url.length);
      copyStatus.textContent = 'URLを選択しました。長押し、またはコピー操作でコピーしてください。';
    } finally {
      copyButton.disabled = false;
    }
  });
}
