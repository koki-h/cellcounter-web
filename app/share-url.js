// The module lives in <deployment>/app/. Use that location so project Pages,
// custom domains and nested deployments all share their own app entry point.
export function appUrlFromModule(moduleUrl) {
  const url = new URL('../', moduleUrl);
  if (!['https:', 'http:'].includes(url.protocol)) throw new TypeError('An HTTP(S) app URL is required.');
  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  return url.href;
}

export function createShareQr(url, encoder) {
  const target = new URL(url);
  if (!['https:', 'http:'].includes(target.protocol)) throw new TypeError('An HTTP(S) app URL is required.');
  const qr = encoder(0, 'M');
  // URL serialisation encodes Unicode paths/hosts before QR byte encoding.
  qr.addData(target.href, 'Byte');
  qr.make();
  return qr;
}
