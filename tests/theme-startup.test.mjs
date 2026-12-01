import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {palettes} from '../web/palettes.mjs';
const script=await readFile(new URL('../web/theme-startup.js',import.meta.url),'utf8');
function boot(saved={},native=null,dark=false) {
  const paints=[],styles={},root={dataset:{},style:{setProperty:(key,value)=>{styles[key]=value;if(key==='--canvas')paints.push(value)}}};
  const icons={appIcon:{},emptyIcon:{}};
  const context={window:{snipNativePreferences:native},document:{documentElement:root,getElementById:id=>icons[id]},localStorage:{getItem:key=>saved[key]},matchMedia:()=>({matches:dark}),MutationObserver:class{observe(){}disconnect(){}}};
  vm.runInNewContext(script,context);
  return {root,paints,styles,icons,theme:context.window.snipTheme};
}
test('fresh startup paints Wasabi and its icon before app initialization',()=>{
  const result=boot();assert.equal(result.root.dataset.palette,'wasabi');
  assert.deepEqual(result.paints,[palettes.wasabi.light[0]]);
  assert(decodeURIComponent(result.icons.emptyIcon.src).includes('#e9f056'));
});
test('saved browser theme is the first color applied, with no default-color pass',()=>{
  const result=boot({'snip-palette':'plum-noir','snip-appearance':'dark'});
  assert.deepEqual(result.paints,[palettes['plum-noir'].dark[0]]);
  assert.equal(result.theme.appearance,'dark');
});
test('native preferences take precedence and system appearance resolves before paint',()=>{
  const result=boot({'snip-palette':'cool-blue'},{palette:'wasabi',appearance:'system'},true);
  assert.deepEqual(result.paints,[palettes.wasabi.dark[0]]);
  assert.equal(result.root.style.colorScheme,'dark');
});
test('invalid preferences safely fall back to Wasabi and system appearance',()=>{
  const result=boot({'snip-palette':'toString','snip-appearance':'unknown'});
  assert.equal(result.root.dataset.palette,'wasabi');assert.equal(result.theme.appearance,'system');
});

test('Bright Wasabi wordmark stays consistent across saved palettes and appearances', async () => {
  for (const palette of Object.keys(palettes)) {
    for (const appearance of ['light', 'dark']) {
      const result = boot({'snip-palette':palette,'snip-appearance':appearance});
      const expected = await readFile(new URL('../web/assets/snip-icon-light.svg',import.meta.url),'utf8');
      assert.equal(decodeURIComponent(result.icons.emptyIcon.src).replace('data:image/svg+xml,',''),expected.trim(),`${palette} ${appearance}`);
    }
  }
});
