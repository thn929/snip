import test from 'node:test';
import assert from 'node:assert/strict';
import {palettes} from '../web/palettes.mjs';
const luminance = (hex) => {
  const rgb = [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
};
const contrast = (a,b) => (Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
test('all theme text and selected controls retain AA contrast in both appearances', () => {
  for(const [name,palette] of Object.entries(palettes)) for(const mode of ['light','dark']) {
    const [canvas,,ink,muted,,,,selected] = palette[mode], accent = palette[mode][6];
    for(const [a,b] of [[ink,canvas],[muted,canvas],[accent,canvas],[accent,selected]]) {
      assert(contrast(a,b)>=4.5, `${name} ${mode}: ${a} on ${b}`);
    }
  }
});
