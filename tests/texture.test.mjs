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

test('pixel mosaic uses only chosen ink and a neutral accent, is opaque and survives history', () => {
  const width=80,height=40;
  const source={width,height,data:new Uint8ClampedArray(width*height*4)};
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)source.data.set(x<40?[240,240,240,255]:[32,64,96,255],(y*width+x)*4);
  const project=new Project(source);
  project.addBox({x:0,y:0,w:width,h:height,color:'#ff0000',texture:7});
  const pixels=flatten(project.frame).data, colors=new Set();
  for(let i=0;i<pixels.length;i+=4){assert.equal(pixels[i+3],255);colors.add(Array.from(pixels.slice(i,i+3)).join(','));}
  assert.deepEqual(colors,new Set(['255,0,0','224,226,230']));
  // The pattern is independent of all covered pixels.
  for(const half of [0,40]) {
    const seen=new Set();
    for(let y=0;y<height;y++)for(let x=half;x<half+40;x++)seen.add(Array.from(pixels.slice((y*width+x)*4,(y*width+x)*4+3)).join(','));
    assert.deepEqual(seen,colors);
  }
  const other=new Project({...source,data:new Uint8ClampedArray(source.data.length).fill(255)});
  other.addBox({x:0,y:0,w:width,h:height,color:"#ff0000",texture:7});
  assert.deepEqual(flatten(other.frame).data,pixels);
  project.undo();project.redo();
  assert.deepEqual(flatten(project.frame).data,pixels);
  assert.deepEqual(flatten(new Project(source,project.serialize().edits).frame).data,pixels);
});

test('pixel accents contrast with both dark and light primary colors', async () => {
  const {pixelSecondary,texturePixels}=await import('../web/editor/texture.mjs');
  for(const [color,accent] of [['#000000',[224,226,230]],['#ffffff',[48,52,58]],['#ffff00',[48,52,58]]]) {
    assert.deepEqual(pixelSecondary(color),accent);
    const image=texturePixels(color,7,80,40,1);
    const colors=new Set();
    for(let i=0;i<image.data.length;i+=4)colors.add([...image.data.slice(i,i+3)].join(','));
    assert.equal(colors.size,2);assert(colors.has(accent.join(',')));
  }
});

test('tape and censored cover the entire selection independently of source and survive serialization', async () => {
  const {texturePixels} = await import('../web/editor/texture.mjs');
  for (const style of [8,9]) for (const [w,h] of [[1,1],[120,32],[32,120],[100,80]]) {
    const pixels = texturePixels('#102030',style,w,h,7);
    for (let y=0;y<h;y++) for(let x=0;x<w;x++)
      assert.equal(pixels.data[((y+pixels.pad)*pixels.width+x+pixels.pad)*4+3],255);
    assert.deepEqual(pixels,texturePixels('#102030',style,w,h,7));
    const source = value => ({width:w,height:h,data:new Uint8ClampedArray(w*h*4).fill(value)});
    const a = new Project(source(17)), b = new Project(source(240));
    for (const project of [a,b]) project.addBox({x:0,y:0,w,h,color:'#102030',texture:style});
    assert.deepEqual(flatten(a.frame).data,flatten(b.frame).data);
    const saved = a.serialize();
    const restored = new Project(source(17),saved.edits,saved.redo);
    assert.deepEqual(flatten(a.frame).data,flatten(restored.frame).data);

  }
});

test('tape has opaque torn shoulders, pronounced surface variation and antialiased edges without shadow', async () => {
  const {texturePixels} = await import('../web/editor/texture.mjs');
  for (const [w,h] of [[240,100],[100,240]]) {
    const image=texturePixels('#cc9922',8,w,h,7), {data,width,pad}=image;
    let opaqueOutside=0, shadow=0;
    const surface=new Set();
    for(let y=-pad;y<h+pad;y++) for(let x=-pad;x<w+pad;x++) {
      const i=((y+pad)*width+x+pad)*4, alpha=data[i+3];
      if(x>=0&&x<w&&y>=0&&y<h) {
        assert.equal(alpha,255);
        surface.add(data.slice(i,i+3).join(','));
      } else {
        if(alpha===255)opaqueOutside++;
        if(alpha>0&&alpha<255) {
          shadow++;
          let nearOpaque=false;
          for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++) {
            const nx=x+pad+dx,ny=y+pad+dy;
            if(nx>=0&&ny>=0&&nx<image.width&&ny<image.height&&data[(ny*width+nx)*4+3]===255)nearOpaque=true;
          }
          assert(nearOpaque,'partial coverage stays at the contour, with no distant shadow');
        }
      }
    }
    assert(opaqueOutside>500,'pronounced opaque tears extend beyond the selection');
    assert(shadow>0,'a thin antialiased band smooths the outer contour');
    assert(surface.size>30,'paper surface has pronounced color variation');
    assert.notDeepEqual(data,texturePixels('#cc9922',8,w,h,8).data);
  }
});

test('random tape seeds persist through edits, history and reopening', () => {
  const source={width:120,height:60,data:new Uint8ClampedArray(120*60*4)};
  const a=new Project(source), b=new Project(source);
  const box={x:10,y:10,w:90,h:40,color:'#cc9922',texture:8};
  a.addBox({...box,textureSeed:912341});
  b.addBox({...box,textureSeed:598321});
  assert.notDeepEqual(flatten(a.frame).data,flatten(b.frame).data);
  const original=flatten(a.frame).data;
  a.updateBox({...a.frame.boxes[0],x:11});
  assert.equal(a.frame.boxes[0].textureSeed,912341);
  a.undo();assert.deepEqual(flatten(a.frame).data,original);
  a.redo();assert.equal(a.frame.boxes[0].textureSeed,912341);
  const saved=a.serialize(), reopened=new Project(source,saved.edits,saved.redo);
  assert.equal(reopened.frame.boxes[0].textureSeed,912341);
  assert.deepEqual(flatten(reopened.frame).data,flatten(a.frame).data);
  const invalid=saved.edits.map(op=>op.slice());invalid[0][8]=-1;
  assert.throws(()=>new Project(source,invalid),/texture seed/);
});

test('large tape previews have a bounded buffer and exports match the full raster when clipped or overlapping', async () => {
  const {texturePixels,texturePreviewPixels} = await import('../web/editor/texture.mjs');
  for(const [w,h] of [[6000,4000],[4000,6000],[32768,120]]) {
    const preview=texturePreviewPixels('#dbc594',8,w,h,912341);
    assert(preview.data.byteLength<=1048576);
    assert(Math.max(preview.width,preview.height)<=2048);
  }
  const w=170,h=130, source={width:w,height:h,data:new Uint8ClampedArray(w*h*4).fill(13)};
  const project=new Project(source), expected=new Uint8ClampedArray(source.data);
  for(const box of [
    {x:0,y:2,w:150,h:30,color:'#dbc594',texture:8,textureSeed:39},
    {x:100,y:0,w:40,h:120,color:'#102030',texture:8,textureSeed:91},
  ]) {
    project.addBox(box);
    const p=texturePixels(box.color,8,box.w,box.h,box.textureSeed);
    for(let y=0;y<p.height;y++)for(let x=0;x<p.width;x++) {
      const dx=box.x+x-p.pad,dy=box.y+y-p.pad,from=(y*p.width+x)*4;
      if(dx<0||dy<0||dx>=w||dy>=h||!p.data[from+3])continue;
      const to=(dy*w+dx)*4,a=p.data[from+3]/255,destinationAlpha=expected[to+3]/255;
      const combinedAlpha=a+destinationAlpha*(1-a);
      for(let c=0;c<3;c++) expected[to+c]=Math.round((p.data[from+c]*a+expected[to+c]*destinationAlpha*(1-a))/combinedAlpha);
      expected[to+3]=Math.round(combinedAlpha*255);
    }
  }
  assert.deepEqual(flatten(project.frame).data,expected);
});
