export function socialBrowser(agent = '') {
  if (/Instagram/i.test(agent)) return 'Instagram';
  if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(agent)) return 'Facebook';
  return null;
}
export function gateEnvironment({ agent, origin, hostname, search }) {
  if (origin === 'https://appassets.androidplatform.net') return null;
  const previewHost = ['localhost', '127.0.0.1'].includes(hostname);
  const preview = previewHost ? new URLSearchParams(search).get('browser-preview') : null;
  const app = preview === 'instagram' ? 'Instagram' : preview === 'facebook' ? 'Facebook' : socialBrowser(agent);
  return app ? { app, android: !!preview || /Android/i.test(agent), preview: !!preview } : null;
}
export function browserLink(href) {
  const url = new URL(href);
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Expected a website URL');
  url.searchParams.delete('browser-preview');
  return url.href;
}
export function browserIntent(href) {
  const url = new URL(browserLink(href));
  // snip has no fragment routes. Do not allow URL contents to inject intent fields.
  url.hash = '';
  const address = (url.host + url.pathname + url.search).replace(/;/g, '%3B');
  return `intent://${address}#Intent;scheme=${url.protocol.slice(0,-1)};S.browser_fallback_url=${encodeURIComponent(url.href)};end`;
}
