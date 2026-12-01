import { gateEnvironment, browserLink, browserIntent } from './browser-gate.mjs';
// Install the native port listener before the asynchronous editor import. Android
// can deliver its channel at page-finished while that import is still loading.
import './index.mjs';
const environment = gateEnvironment({ agent: navigator.userAgent, origin: location.origin, hostname: location.hostname, search: location.search });
if (!environment) {
  document.querySelector('.app').hidden = false;
  document.querySelector('.study').hidden = false;
  await import('../app.mjs');
} else {
  const $ = selector => document.querySelector(selector);
  const link = browserLink(location.href);
  $('#browserGateApp').textContent = environment.app;
  $('#browserGatePreview').hidden = !environment.preview;
  $('#browserGateOpen').hidden = !environment.android;
  if (environment.android) $('#browserGateOpen').href = browserIntent(link);
  $('#browserGateUrl').value = link;
  $('#browserGateCopy').onclick = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(link);
      $('#browserGateStatus').textContent = 'Link copied. Paste it into your browser.';
    } catch {
      $('#browserGateUrl').focus();
      $('#browserGateUrl').select();
      $('#browserGateStatus').textContent = 'Touch and hold the selected link, then choose Copy.';
    }
  };
  $('#browserGateOpen').onclick = () => {
    $('#browserGateStatus').textContent = 'If your browser does not open, use the app’s menu or copy the link below.';
  };
  $('#browserGate').hidden = false;
}
