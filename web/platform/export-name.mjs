export function defaultExportName(date = new Date()) {
  const two = (value) => String(value).padStart(2, '0');
  return `snip-${date.getFullYear()}-${two(date.getMonth()+1)}-${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}.png`;
}
export function pngName(value) {
  const name = String(value || '').trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 160);
  return name ? name.replace(/\.png$/i, '') + '.png' : defaultExportName();
}
