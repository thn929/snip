import test from 'node:test';
import assert from 'node:assert/strict';
import { Project, flatten } from '../web/editor/project.mjs';
test('textured masks export opaque, source-independent pixels and survive history', () => {
  for (const texture of [1, 2, 3, 4, 5, 6]) {
    const source = (v) => ({width:32,height:32,data:new Uint8ClampedArray(32*32*4).fill(v)});
    const original = source(13);
    const a = new Project(original), b = new Project(source(245));
    const box = {x:0,y:0,w:32,h:32,color:'#102030',texture};
    a.addBox(box); b.addBox(box);
    const pixels = flatten(a.frame).data;
    assert.deepEqual(pixels, flatten(b.frame).data);
    assert(pixels.every((v,i) => i % 4 !== 3 || v === 255));
    for(let i=0;i<pixels.length;i+=4)assert.deepEqual(Array.from(pixels.slice(i,i+4)),[16,32,48,255]);
    a.updateBox({...a.frame.boxes[0],texture:0});
    a.undo(); assert.equal(a.frame.boxes[0].texture,texture);
    a.redo(); assert.equal(a.frame.boxes[0].texture,undefined);
    a.undo();
    const restored = new Project(original, a.serialize().edits, a.serialize().redo);
    assert.deepEqual(flatten(restored.frame).data,pixels);
  }
});

test('whole-box strokes are deterministic, unique per box and do not repeat every 64 pixels', async () => {
  const { textureMask } = await import('../web/editor/texture.mjs');
  for (const style of [1,2,3]) {
    const mask = textureMask(style,240,150,7);
    assert.deepEqual(mask,textureMask(style,240,150,7));
    assert.notDeepEqual(mask,textureMask(style,240,150,8));
    let differences = 0;
    for (let y=0;y<150;y++) for (let x=0;x<176;x++) {
      if(mask[y*240+x] !== mask[y*240+x+64]) differences++;
    }
    assert(differences > 1000);
  }
});

test('frayed sticker edges stay within twelve pixels and leave the whole core opaque', async () => {
  const { texturePixels, TEXTURE_PAD } = await import('../web/editor/texture.mjs');
  for (const style of [1,2,3]) {
    const result = texturePixels('#808080',style,100,70,7);
    let fringe = 0, longStrands = 0;
    for(let y=0;y<result.height;y++) for(let x=0;x<result.width;x++) {
      const alpha = result.data[(y*result.width+x)*4+3];
      if(x>=TEXTURE_PAD && x<100+TEXTURE_PAD && y>=TEXTURE_PAD && y<70+TEXTURE_PAD) assert.equal(alpha,255);
      else if(alpha) {
        fringe++;
        const distance=Math.max(TEXTURE_PAD-x,x-(100+TEXTURE_PAD-1),TEXTURE_PAD-y,y-(70+TEXTURE_PAD-1));
        if(distance>5 && alpha>20)longStrands++;
      }
    }
    assert(fringe>0);
    assert(longStrands>0);
    assert.equal(result.width,100+TEXTURE_PAD*2); assert.equal(result.height,70+TEXTURE_PAD*2);
  }
});

test('edge overruns follow the original stroke paths and use the texture ink color', async()=>{
  const {textureMask,texturePixels,TEXTURE_PAD:pad}=await import('../web/editor/texture.mjs');
  for(const style of [1,2,3]) {
    const width=100,height=70,seed=7;
    const result=texturePixels('#808080',style,width,height,seed);
    const paths=textureMask(style,width,height,seed,pad),core=textureMask(style,width,height,seed),ink=[128,128,128];
    let ends=0;
    for(let y=-pad;y<height+pad;y++)for(let x=-pad;x<width+pad;x++) {
      const i=(y+pad)*result.width+x+pad;
      if(x>=0&&y>=0&&x<width&&y<height)assert.equal(paths[i],core[y*width+x]);
      else if(result.data[i*4+3]) {
        assert(paths[i]>0,'Every extension lies on a real stroke');
        assert.deepEqual(Array.from(result.data.slice(i*4,i*4+3)),ink);
        ends++;
      }
    }
    assert(ends>0);
  }
});

test('marker is solid selected-color ink with deterministic broad rounded overruns',async()=>{
  const {texturePixels}=await import('../web/editor/texture.mjs');
  const result=texturePixels('#164bfc',4,120,70,7);
  const pad=result.pad;
  assert.deepEqual(result,texturePixels('#164bfc',4,120,70,7));
  assert.notDeepEqual(result.data,texturePixels('#164bfc',4,120,70,8).data);
  let outside=0;
  for(let y=0;y<result.height;y++)for(let x=0;x<result.width;x++) {
    const i=(y*result.width+x)*4, inside=x>=pad&&x<120+pad&&y>=pad&&y<70+pad;
    if(inside)assert.equal(result.data[i+3],255);
    if(result.data[i+3]) {
      assert.deepEqual(Array.from(result.data.slice(i,i+3)),[22,75,252]);
      if(!inside)outside++;
    }
  }
  assert(outside>300);
});

test('straight marker switches axes for portrait boxes with the same broad tip', async()=>{
  const {textureMask,markerRadius}=await import('../web/editor/texture.mjs');
  const wide=textureMask(5,160,60,9), tall=textureMask(5,60,160,9);
  for(let y=0;y<60;y++)for(let x=0;x<160;x++)assert.equal(wide[y*160+x],tall[x*60+y]);
  assert.equal(markerRadius(160,60),markerRadius(60,160));
});
test('straight, diagonal and scribble retain solid selected ink and distinct broad silhouettes',async()=>{
  const {texturePixels}=await import('../web/editor/texture.mjs');
  const images=[5,4,6].map(style=>texturePixels('#164bfc',style,120,70,7));
  for(const image of images)for(let i=0;i<image.data.length;i+=4)if(image.data[i+3])assert.deepEqual(Array.from(image.data.slice(i,i+3)),[22,75,252]);
  assert.notDeepEqual(images[0].data,images[1].data);assert.notDeepEqual(images[1].data,images[2].data);
});

test('scribble retains loose rounded overruns without clipping', async () => {
  const { texturePixels } = await import('../web/editor/texture.mjs');
  const image = texturePixels('#164bfc', 6, 120, 70, 9);
  let farInk = 0;
  for (let y=0;y<image.height;y++) for(let x=0;x<image.width;x++) {
    const alpha=image.data[(y*image.width+x)*4+3];
    if(x===0||y===0||x===image.width-1||y===image.height-1) assert.equal(alpha,0);
    const distance=Math.max(image.pad-x,x-(image.pad+119),image.pad-y,y-(image.pad+69));
    if(distance>12&&alpha>128) farInk++;
  }
  assert.ok(farInk > 100, 'scribble should retain visible loose loops beyond the tight marker fringe');
});

test('scribble obscures most of each rectangular edge for wide and tall masks', async () => {
  const { texturePixels } = await import('../web/editor/texture.mjs');
  for (const [w,h] of [[180,60],[60,180],[240,200]]) for (const seed of [1,7,19]) {
    const image=texturePixels('#102030',6,w,h,seed), p=image.pad;
    const ink=(x,y)=>image.data[((y+p)*image.width+x+p)*4+3]>128;
    for (const edge of [0,1,2,3]) {
      const horizontal=edge<2, length=horizontal?w:h;
      let covered=0;
      for(let i=0;i<length;i++) {
        if(horizontal ? ink(i,edge===0?-2:h+1) : ink(edge===2?-2:w+1,i)) covered++;
      }
      assert.ok(covered/length>.85, `edge ${edge} of ${w}×${h} should be mostly hidden`);
    }
  }
});

test('edge-only rasterization preserves the exact decorative strokes outside the opaque core', async () => {
  const { textureMask, texturePadding } = await import('../web/editor/texture.mjs');
  for (const style of [1,2,3,4,5,6]) {
    const w=85,h=120,p=texturePadding(style),stride=w+p*2;
    const full=textureMask(style,w,h,7,p),edges=textureMask(style,w,h,7,p,true);
    for(let y=-p;y<h+p;y++) for(let x=-p;x<w+p;x++) {
      if(x>=0&&x<w&&y>=0&&y<h) continue;
      const i=(y+p)*stride+x+p;
      assert.equal(edges[i],full[i]);
    }
  }
});
