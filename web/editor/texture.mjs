import {stampWidth, stampHeight, stampRows} from "./censored-stamp.mjs";
// Seeded patterns independent of source image pixels.
function random(seed) {
  let n = (seed | 0) || 1;
  return () => { n ^= n << 13; n ^= n >>> 17; n ^= n << 5; return (n >>> 0) / 4294967296; };
}
export function markerRadius(width, height) { return Math.max(7, Math.min(12, Math.min(width,height) * .24)); }
export function textureMask(style, width, height, seed = 1, pad = 0, edgesOnly = false) {
  const outputWidth = width + pad * 2, outputHeight = height + pad * 2;
  const mask = new Uint8Array(outputWidth * outputHeight);
  if (!style) return mask;
  const rand = random(seed * 7919 + style * 104729);
  const unit = Math.max(1, Math.min(2.5, Math.min(width, height) / 110));
  function line(ax, ay, bx, by, radius, strength) {
    const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
    const left = Math.max(-pad, Math.floor(Math.min(ax, bx) - radius - 1));
    const right = Math.min(width + pad - 1, Math.ceil(Math.max(ax, bx) + radius + 1));
    const top = Math.max(-pad, Math.floor(Math.min(ay, by) - radius - 1));
    const bottom = Math.min(height + pad - 1, Math.ceil(Math.max(ay, by) + radius + 1));
    if (edgesOnly && left >= 0 && top >= 0 && right < width && bottom < height) return;
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      if (edgesOnly && x >= 0 && y >= 0 && x < width && y < height) continue;
      const t = length ? Math.max(0, Math.min(1, ((x + .5 - ax) * dx + (y + .5 - ay) * dy) / length)) : 0;
      const distance = Math.hypot(x + .5 - ax - dx * t, y + .5 - ay - dy * t);
      const coverage = Math.max(0, Math.min(1, radius + .5 - distance));
      const i = (y + pad) * outputWidth + x + pad;
      mask[i] = Math.max(mask[i], Math.round(coverage * strength));
    }
  }
  function curve(points, radius, strength, variedEnds = false) {
    if ([4, 5].includes(style)) {
      // Bring broad strokes inward instead of clipping or narrowing their tips.
      // A smooth shoulder preserves the wandering path near the perimeter.
      const contain = (value, size) => {
        const inset = Math.min(size * .22, radius * .68);
        const softness = Math.max(1, radius * .18);
        const softMax = (v, lo) => lo + softness * Math.log1p(Math.exp(Math.min(700, (v - lo) / softness)));
        return size - softMax(size - softMax(value, inset), inset);
      };
      points = points.map(([x, y]) => [
        variedEnds && width >= height ? x : contain(x, width),
        variedEnds && height > width ? y : contain(y, height),
      ]);
    }
    // Catmull-Rom curves keep the individual gestures smooth rather than zigzagged.
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[Math.max(0, i - 1)], b = points[i], c = points[i + 1], d = points[Math.min(points.length - 1, i + 2)];
      const steps = Math.max(4, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 5));
      let prev = b;
      for (let j = 1; j <= steps; j++) {
        const t = j / steps, t2 = t * t, t3 = t2 * t;
        const next = [0, 1].map((k) => .5 * (2*b[k] + (-a[k]+c[k])*t + (2*a[k]-5*b[k]+4*c[k]-d[k])*t2 + (-a[k]+3*b[k]-3*c[k]+d[k])*t3));
        line(...prev, ...next, radius * (.85 + .15 * Math.sin((i+t)*1.7)), strength);
        prev = next;
      }
    }
  }
  if ([4, 5].includes(style)) {
    // Broad, gently wandering perimeter passes bury the straight opaque core.
    // Keep their centers inside; only the rounded outer shoulders spill over.
    const radius = markerRadius(width, height) * (style === 6 ? 1 : 1.6);
    const transpose = style === 5 && height > width;
    const perimeterWidth = transpose ? height : width, perimeterHeight = transpose ? width : height;
    for (let edge = 0; edge < 4; edge++) {
      const horizontal = edge < 2, length = horizontal ? perimeterWidth : perimeterHeight;
      const count = Math.max(4, Math.ceil(length / (radius * 1.5)));
      const points = Array.from({ length: count + 1 }, (_, i) => {
        const along = length * i / count;
        const inset = radius * (.48 + rand() * .28);
        const point = horizontal ? [along, edge === 0 ? inset : perimeterHeight - inset]
          : [edge === 2 ? inset : perimeterWidth - inset, along];
        return transpose ? [point[1], point[0]] : point;
      });
      curve(points, radius, 255);
    }
  }
  if (style === 1) {
    // Close, overlapping back-and-forth gestures, with irregular sharp turns.
    for (let row = -12 * unit; row < height + 14 * unit; row += (8 + rand() * 4) * unit) {
      let x = -12 * unit;
      let previous = [x, row + (rand() - .5) * 4 * unit];
      let high = true;
      while (x < width + 12 * unit) {
        x += (3 + rand() * 4) * unit;
        const next = [x, row + (high ? -1 : 1) * (4 + rand() * 5) * unit];
        const radius = (2 + rand() * 1.3) * unit;
        const strength = 255;
        line(...previous, ...next, radius, strength);
        previous = next;
        high = !high;
      }
    }
  } else if (style === 2) {
    // Long diagonal back-and-forth strokes, like a hand-filled hachure swatch.
    const slope = -.62;
    for (let offset = -width; offset < height + width; offset += (9 + rand() * 4) * unit) {
      const bow = (rand() - .5) * 5 * unit;
      const points = Array.from({length: 8}, (_, i) => {
        const x = -12 + (width + 24) * i / 7;
        return [x, offset + x * slope + Math.sin(i * Math.PI / 7) * bow + (rand() - .5) * 1.8 * unit];
      });
      const radius = (2.4 + rand() * 1.1) * unit;
      curve(points, radius, 255);
    }
  } else if (style === 3 || style === 6) {
    const count = style === 6 ? Math.max(10, Math.ceil(width * height / (1600 * unit * unit))) : Math.max(22, Math.ceil(width * height / (480 * unit * unit)));
    for (let i = 0; i < count; i++) {
      const cx = rand() * width, cy = rand() * height;
      const rx = (18 + rand() * 45) * unit, ry = (7 + rand() * 20) * unit;
      const angle = -1.1 + rand() * 1.4, phase = rand() * 6.28;
      const points = Array.from({length: 19}, (_, j) => {
        const t = phase + j / 18 * Math.PI * (2 + rand() * .12);
        const x = Math.cos(t) * rx, y = Math.sin(t) * ry;
        const point = [cx + x*Math.cos(angle)-y*Math.sin(angle)+(rand()-.5)*5*unit, cy+x*Math.sin(angle)+y*Math.cos(angle)+(rand()-.5)*5*unit];
        if (style === 6) {
          // Let broad loops spill unevenly beyond the mask without flat clipping.
          const spill = 3 + (i % 4);
          const soften = (value, size) => value < 0 ? spill * Math.tanh(value / spill)
            : value > size ? size + spill * Math.tanh((value-size) / spill) : value;
          point[0] = soften(point[0], width);
          point[1] = soften(point[1], height);
        }
        return point;
      });
      curve(points, style === 6 ? markerRadius(width,height) * .65 : (2.2 + rand() * 1.5) * unit, 255);
    }
  }
  if (style === 6) {
    // Loose overlapping returns follow every edge, hiding the rectangular core.
    const radius = markerRadius(width, height) * .65;
    for (let edge = 0; edge < 4; edge++) {
      const horizontal = edge < 2, length = horizontal ? width : height;
      const count = Math.max(2, Math.ceil(length / (radius * 2.1)));
      for (let i = 0; i < count; i++) {
        const center = (i + .35 + rand() * .3) * length / count;
        const reach = radius * (1.25 + rand() * 1.2);
        const depth = 3 + rand() * 4, inset = 3 + rand() * 3;
        const phase = rand() * Math.PI * 2, tilt = (rand() - .5) * .55;
        const points = Array.from({length: 23}, (_, j) => {
          const t = phase + j / 22 * Math.PI * 2.25;
          const along = Math.cos(t) * reach;
          const normal = Math.sin(t) * depth + along * tilt;
          const a = center + along, n = inset + normal;
          return horizontal ? [a, edge === 0 ? n : height - n]
            : [edge === 2 ? n : width - n, a];
        });
        curve(points, radius, 255);
      }
    }
  }
  if (style === 4) {
    // Broad felt-tip passes rise from bottom left to upper right.
    const radius = markerRadius(width,height) * 1.6;
    const slope = .68;
    for (let intercept = -radius; intercept <= height + width*slope + radius; intercept += radius * (1.05 + rand()*.4)) {
      const left = Math.max(0,(intercept-height)/slope)+(rand()-.5)*radius*.5;
      const right = Math.min(width,intercept/slope)+(rand()-.5)*radius*.5;
      if(right<=left)continue;
      const bow = (rand()-.5)*radius*.75;
      const points = Array.from({length: 9},(_,i) => {
        const x=left+(right-left)*i/8;
        return [x,intercept-x*slope+Math.sin(i*Math.PI/8)*bow+(rand()-.5)*radius*.3];
      });
      curve(points,radius*(.85+rand()*.3),255);
    }
    return mask;
  }
  if (style === 5) {
    const vertical = height > width, length = vertical ? height : width, breadth = vertical ? width : height;
    const radius = markerRadius(width,height) * 1.6;
    for(let offset=0;offset<=breadth+radius*.4;offset+=radius*(1.05+rand()*.4)) {
      // Independent starts and stops give each broad pass a different overrun.
      // Keep the complete rounded tip within the existing decorative padding.
      const start=(rand()*1.3-.55)*radius, end=length+(rand()*1.3-.75)*radius;
      const bow=(rand()-.5)*radius*.65;
      const points=Array.from({length:9},(_,i)=>{
        const along=start+(end-start)*i/8;
        const across=offset+Math.sin(i*Math.PI/8)*bow+(rand()-.5)*radius*.25;
        return vertical?[across,along]:[along,across];
      });
      curve(points,radius,255,true);
    }
  }
  // Smooth opaque felt-tip strokes, without graphite grain.
  return mask;
}
// Only decorative stroke ends extend beyond the opaque rectangular mask.
export const TEXTURE_PAD = 12;
export function texturePadding(style) { if (style === 9 || style === 7) return 0; if (style === 8) return 48; return style === 6 ? 42 : [4,5].includes(style) ? 32 : TEXTURE_PAD; }
export function texturePixels(color, style, width, height, seed = 1) {
  if (style === 8) return tapePixels(color, width, height, seed);
  if (style === 9) return labelPixels(color, style, width, height, seed);
  if (style === 7) {
    const base = [1,3,5].map(i => parseInt(color.slice(i,i+2),16));
    const secondary = pixelSecondary(color);
    const data = new Uint8ClampedArray(width * height * 4);
    const rand = random(seed * 7919 + 7 * 104729);
    const cell = Math.max(3, Math.min(12, Math.round(Math.min(width,height) / 8)));
    for (let y=0;y<height;y+=cell) for (let x=0;x<width;x+=cell) {
      const ink = rand() < .7 ? base : secondary;
      for(let dy=y;dy<Math.min(height,y+cell);dy++) for(let dx=x;dx<Math.min(width,x+cell);dx++) {
        const i=(dy*width+dx)*4;
        data.set([...ink,255],i);
      }
    }
    return {data,width,height,pad:0};
  }
  const pad = texturePadding(style), outputWidth = width + pad * 2, outputHeight = height + pad * 2;
  const data = new Uint8ClampedArray(outputWidth * outputHeight * 4);
  const marks = textureMask(style, width, height, seed, pad, true);
  const base = [1,3,5].map((i) => parseInt(color.slice(i,i+2),16));
  function edgeNoise(n, edge) {
    let h = Math.imul(n ^ (seed * 31337 + edge * 7919 + style * 1013), 1597334677);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }
  function edgeWave(position, edge) {
    const n = Math.floor(position), f = position - n, smooth = f*f*(3-2*f);
    return edgeNoise(n,edge)*(1-smooth)+edgeNoise(n+1,edge)*smooth;
  }
  for (let y = -pad; y < height + pad; y++) for (let x = -pad; x < width + pad; x++) {
    const inside = x >= 0 && y >= 0 && x < width && y < height;
    const sx = Math.max(0, Math.min(width - 1, x)), sy = Math.max(0, Math.min(height - 1, y));
    const markIndex = (y + pad) * outputWidth + x + pad;
    const amount = marks[markIndex] / 255;
    const i = markIndex * 4;
    if (inside) {
      for (let c = 0; c < 3; c++) data[i+c] = base[c];
      data[i+3] = 255;
    } else {
      // Rasterize the original paths beyond the box, rather than inventing fibers.
      if (!amount) continue;
      if ([4,5,6].includes(style)) {
        data[i]=base[0]; data[i+1]=base[1]; data[i+2]=base[2];
        data[i+3]=Math.round(255*amount);
        continue;
      }
      const outsideX = x < 0 || x >= width;
      const edge = x < 0 ? 0 : x >= width ? 1 : y < 0 ? 2 : 3;
      const distance = Math.max(Math.abs(x-sx),Math.abs(y-sy));
      const along = outsideX ? y : x;
      const reach = Math.min(pad, 2 + edgeWave(along / 6, edge) * 7 + (edgeNoise(Math.round(along),edge+20) > .72 ? 4 : 0));
      if (distance > reach) continue;
      const taper = 1 - Math.pow((distance-1)/reach, 1.8);
      for(let c=0;c<3;c++) data[i+c] = base[c];
      data[i+3] = Math.round(255 * amount * taper);
    }
  }
  return { data, width: outputWidth, height: outputHeight, pad };
}

// Neutral accents keep the chosen ink dominant across bright and dark colors.
export function pixelSecondary(color) {
  const rgb = [1,3,5].map(i => parseInt(color.slice(i,i+2),16));
  const luminance = rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
  return luminance > 150 ? [48,52,58] : [224,226,230];
}

// Both decorative styles cover every selected pixel, including under lettering
// and torn ends. Decoration never samples or reveals the source image.
function labelPixels(color, style, width, height, seed) {
  const pad = texturePadding(style), stride = width + pad * 2;
  const data = new Uint8ClampedArray(stride * (height + pad * 2) * 4);
  const base = [1,3,5].map(i => parseInt(color.slice(i,i+2),16));
  const accent = pixelSecondary(color), rand = random(seed * 7919 + style * 104729);
  const vertical = height > width, length = vertical ? height : width, breadth = vertical ? width : height;
  const put = (along, across, ink) => {
    const x = vertical ? across : along, y = vertical ? along : across;
    data.set([...ink, 255], ((y + pad) * stride + x + pad) * 4);
  };
  for (let across = 0; across < breadth; across++) {
    const left = style === 8 ? 3 + Math.floor(rand() * 8) : 0;
    const right = style === 8 ? 3 + Math.floor(rand() * 8) : 0;
    for (let along = -left; along < length + right; along++) {
      // Subtle opaque edge bands suggest tape without translucent adhesive.
      const edge = style === 8 && (across < 2 || across >= breadth - 2);
      put(along, across, edge ? base.map((c,i) => Math.round(c * .82 + accent[i] * .18)) : base);
    }
  }
  if (style === 9) {
    // Fit the tilted stamp to the short side, then tile at a readable size.
    const angle = -.16, cos = Math.cos(angle), sin = Math.sin(angle);
    const boundsW = stampWidth * cos + stampHeight * Math.abs(sin);
    const boundsH = stampHeight * cos + stampWidth * Math.abs(sin);
    const scale = Math.max(.005, Math.min((length - 2) / boundsW, (breadth - 2) / boundsH, 1.2));
    const tileW = boundsW * scale + 5, tileH = boundsH * scale + 5;
    const columns = Math.max(1, Math.floor(length / tileW));
    const rows = Math.max(1, Math.floor(breadth / tileH));
    const startX = (length - (columns - 1) * tileW) / 2;
    const startY = (breadth - (rows - 1) * tileH) / 2;
    for (let across = 0; across < breadth; across++) for (let along = 0; along < length; along++) {
      const col = Math.max(0, Math.min(columns - 1, Math.round((along - startX) / tileW)));
      const row = Math.max(0, Math.min(rows - 1, Math.round((across - startY) / tileH)));
      const dx = (along + .5 - startX - col * tileW) / scale;
      const dy = (across + .5 - startY - row * tileH) / scale;
      const u = Math.floor(dx * cos + dy * sin + stampWidth / 2);
      const v = Math.floor(-dx * sin + dy * cos + stampHeight / 2);
      let ink = false;
      if (u >= 0 && u < stampWidth && v >= 0 && v < stampHeight) {
        ink = !!(parseInt(stampRows[v][u >> 2],16) & (1 << (3 - (u & 3))));
        // Missing ink is filled with opaque paper, never transparent holes.
        const hash = (x,y) => {
          let n = Math.imul(x + seed * 31, 374761393) ^ Math.imul(y, 668265263);
          n = Math.imul(n ^ (n >>> 13),1274126177);
          return (n >>> 0) / 4294967296;
        };
        if (hash(u >> 2,v >> 2) > .91 || hash(u,v) > .96) ink = false;
      }
      put(along,across,ink ? base : accent);
    }
  }
  return {data, width:stride, height:height+pad*2, pad};
}

// Opaque textured paper over the complete mask, with torn shoulders outside.
function tapePixels(color, width, height, seed, maxPixels = Infinity) {
  const pad = texturePadding(8), fullWidth = width + pad * 2, fullHeight = height + pad * 2;
  const ratio = Math.min(1,Math.sqrt(maxPixels/(fullWidth*fullHeight)), Number.isFinite(maxPixels) ? 2048/Math.max(fullWidth,fullHeight) : 1);
  const outputWidth = Math.max(1,Math.floor(fullWidth*ratio)), outputHeight = Math.max(1,Math.floor(fullHeight*ratio));
  const data = new Uint8ClampedArray(outputWidth*outputHeight*4);
  rasterTape(color,width,height,seed,{
    left:-pad,top:-pad,columns:outputWidth,rows:outputHeight,stepX:fullWidth/outputWidth,stepY:fullHeight/outputHeight,
  },(x,y,r,g,b,alpha)=>{
    const i=(y*outputWidth+x)*4;
    data[i]=r;data[i+1]=g;data[i+2]=b;data[i+3]=alpha;
  });
  return {data,width:outputWidth,height:outputHeight,pad};
}

// Editing thumbnails have a fixed memory budget regardless of photo dimensions.
export function texturePreviewPixels(color,style,width,height,seed=1,maxPixels=262144) {
  return style === 8 ? tapePixels(color,width,height,seed,maxPixels) : texturePixels(color,style,width,height,seed);
}

// Export directly into the destination, without a second full-size tape buffer.
export function paintTape(data, targetWidth, targetHeight, box) {
  const pad=texturePadding(8), left=Math.max(-pad,-box.x), top=Math.max(-pad,-box.y);
  const right=Math.min(box.w+pad,targetWidth-box.x), bottom=Math.min(box.h+pad,targetHeight-box.y);
  rasterTape(box.color,box.w,box.h,box.textureSeed ?? box.id,{
    left,top,columns:Math.max(0,right-left),rows:Math.max(0,bottom-top),stepX:1,stepY:1,
  },(x,y,r,g,b,alpha)=>{
    const i=((y+top+box.y)*targetWidth+x+left+box.x)*4;
    if(alpha===255) {
      data[i]=r;data[i+1]=g;data[i+2]=b;data[i+3]=255;
    } else {
      const a=alpha/255, destinationAlpha=data[i+3]/255;
      const combinedAlpha=a+destinationAlpha*(1-a);
      data[i]=Math.round((r*a+data[i]*destinationAlpha*(1-a))/combinedAlpha);
      data[i+1]=Math.round((g*a+data[i+1]*destinationAlpha*(1-a))/combinedAlpha);
      data[i+2]=Math.round((b*a+data[i+2]*destinationAlpha*(1-a))/combinedAlpha);
      data[i+3]=Math.round(combinedAlpha*255);
    }
  });
}
function rasterTape(color,width,height,seed,region,put) {
  const pad = texturePadding(8);
  const base = [1,3,5].map(i => parseInt(color.slice(i,i+2),16));
  const vertical = height > width, length = vertical ? height : width, breadth = vertical ? width : height;
  const rand = random(seed * 7919 + 8 * 104729);
  // Mix paper finishes and handling marks rather than repeating one wrinkle recipe.
  const finishRoll = rand();
  // Vary the amount of crumpling; every finish still has a visible wrinkle.
  const finish = finishRoll < .2 ? 0 : finishRoll < .4 ? 1 : finishRoll < .7 ? 2 : 3;
  const grainAmount = .045 + rand()*.045;
  const fiberAmount = (finish === 1 ? .145 : .065) + rand()*.045;
  const cloudAmount = .07 + rand()*.10;
  const fiberLength = 8 + rand()*24, fiberWidth = .8 + rand()*1.8;
  const depth = Math.max(9, Math.min(34, breadth * (.13+rand()*.16)));
  const ends = [0,1].map(() => {
    const count = 3+Math.floor(rand()*7), slant = (rand()-.5)*.9;
    return Array.from({length:count+1},(_,i) => depth*Math.max(.08,Math.min(1,.2+rand()*.6+slant*(i/count-.5))));
  });
  const reach = (across, end) => {
    const count=ends[end].length-1;
    const position = Math.max(0,Math.min(breadth-1,across)) / Math.max(1,breadth-1) * count;
    const n = Math.min(count-1,Math.floor(position)), t = position-n;
    return ends[end][n]*(1-t)+ends[end][n+1]*t;
  };
  const unit = Math.max(1,Math.min(3,breadth/100));
  const creaseCount = finish === 0 ? 1 : finish === 2 ? 5 : 2+Math.floor(rand()*2);
  const clusterX = length*(rand()<.5 ? .1+rand()*.2 : .7+rand()*.2);
  const clusterY = breadth*(.2+rand()*.6);
  const creases = Array.from({length:creaseCount},(_,index) => {
    const clustered = finish === 2, longwise = finish === 3 && index === 0;
    return {
      x:clustered ? clusterX+(rand()-.5)*breadth*.35 : length*(.08+rand()*.84),
      y:clustered ? clusterY+(rand()-.5)*breadth*.3 : breadth*(.1+rand()*.8),
      longwise,
      span:(longwise ? length : breadth)*(.18+rand()*.48),
      slope:(rand()-.5)*(longwise ? .25 : 1.9),
      bend:(rand()-.5)*breadth*(clustered ? .5 : .9),
      width:(finish === 3 ? 4+rand()*5 : 1.3+rand()*3)*unit,
      strength:(finish === 0 ? .3 : .45)+rand()*.45,
      polarity:rand()<.5 ? -1 : 1,
    };
  });
  // Keep one definite crease on the strip, including the quieter paper finishes.
  const primary = creases[0];
  primary.x = Math.max(length*.18,Math.min(length*.82,primary.x));
  primary.y = Math.max(breadth*.3,Math.min(breadth*.7,primary.y));
  primary.span = Math.max(primary.span,(primary.longwise ? length : breadth)*.4);
  primary.width = Math.max(primary.width,Math.min(length,breadth)*.025);
  primary.strength = Math.max(.95,primary.strength);
  // Broad, softly rounded buckles sit alongside the sharper handling creases.
  for(let i=0,count=1+Math.floor(rand()*2);i<count;i++) {
    const longwise=rand()<.3;
    creases.push({
      x:length*(.2+rand()*.6), y:breadth*(.25+rand()*.5), longwise,
      span:(longwise ? length : breadth)*(.32+rand()*.4),
      slope:(rand()-.5)*(longwise ? .18 : .8), bend:(rand()-.5)*breadth*.55,
      width:Math.max(3*unit,Math.min(length,breadth)*(.07+rand()*.09)),
      strength:.45+rand()*.25, polarity:rand()<.5 ? -1 : 1,
    });
  }
  // A few soft handling smudges; broken, faint residue remains after wiping.
  const smudges=Array.from({length:2+Math.floor(rand()*2)},()=>({
    x:length*(.08+rand()*.84), y:breadth*(.08+rand()*.84),
    rx:Math.max(8,Math.min(length*.28,breadth*(.35+rand()*.6))),
    ry:Math.max(5,breadth*(.16+rand()*.25)), tilt:(rand()-.5)*.6,
    amount:.12+rand()*.12,
  }));
  const noise = (x,y) => {
    let n = Math.imul(x + seed * 31,374761393) ^ Math.imul(y,668265263);
    n = Math.imul(n ^ (n >>> 13),1274126177);
    return (n >>> 0) / 4294967296;
  };
  // Smooth multiscale noise supplies paper clouds and fine fibers without tiles.
  const smoothNoise = (x,y) => {
    const ix=Math.floor(x), iy=Math.floor(y);
    let fx=x-ix, fy=y-iy; fx=fx*fx*(3-2*fx); fy=fy*fy*(3-2*fy);
    return (noise(ix,iy)*(1-fx)+noise(ix+1,iy)*fx)*(1-fy)
      +(noise(ix,iy+1)*(1-fx)+noise(ix+1,iy+1)*fx)*fy;
  };
  const leftEdge = Array.from({length:breadth},(_,i)=>-reach(i,0));
  const rightEdge = Array.from({length:breadth},(_,i)=>length+reach(i,1));
  const upperEdge = Array.from({length:length+pad*2},(_,i)=>-1-3*smoothNoise((i-pad)/(38*unit),12));
  const lowerEdge = Array.from({length:length+pad*2},(_,i)=>breadth+1+3*smoothNoise((i-pad)/(41*unit),29));
  // Cache the coarse noise lattice and interpolation weights for full-size export.
  // Sampling the same field preserves the paper pattern at every preview size.
  const noiseField = (sx,sy) => {
    const left=Math.floor(-pad/sx), top=Math.floor(-pad/sy);
    const columns=Math.floor((length+pad)/sx)-left+2, rows=Math.floor((breadth+pad)/sy)-top+2;
    const grid=new Float64Array(columns*rows);
    for(let y=0;y<rows;y++)for(let x=0;x<columns;x++)grid[y*columns+x]=noise(x+left,y+top);
    const offsets=(size,spacing,origin,multiplier)=>{
      const indexes=new Int32Array(size+pad*2), weights=new Float64Array(size+pad*2);
      for(let i=0;i<indexes.length;i++) {
        const p=(i-pad)/spacing,n=Math.floor(p),f=p-n;
        indexes[i]=(n-origin)*multiplier;weights[i]=f*f*(3-2*f);
      }
      return {indexes,weights};
    };
    const xs=offsets(length,sx,left,1), ys=offsets(breadth,sy,top,columns);
    return (x,y)=>{
      const xi=x+pad,yi=y+pad,i=xs.indexes[xi]+ys.indexes[yi],fx=xs.weights[xi],fy=ys.weights[yi];
      return (grid[i]*(1-fx)+grid[i+1]*fx)*(1-fy)
        +(grid[i+columns]*(1-fx)+grid[i+columns+1]*fx)*fy;
    };
  };
  const fiberField=noiseField(fiberLength*unit,fiberWidth*unit);
  const cloudField=noiseField(32*unit,26*unit), fineCloudField=noiseField(8*unit,7*unit);
  const shade = (c,light) => light >= 0 ? c+(255-c)*light : c*(1+light);
  // Shared smooth profiles avoid exponential work for every wrinkle pixel.
  const foldProfile=Float64Array.from({length:513},(_,i)=>{
    const d=i/32-8;
    return .32*Math.exp(-((d+.8)**2)*1.6)-.23*Math.exp(-((d-.65)**2)*1.5);
  });
  const preparedCreases=creases.map(crease=>{
    const size=(crease.longwise ? length : breadth)+pad*2;
    const paths=new Float64Array(size), tapers=new Float64Array(size);
    for(let i=0;i<size;i++) {
      const coordinate=i-pad;
      const travel=coordinate-(crease.longwise ? crease.x : crease.y), t=travel/crease.span;
      paths[i]=(crease.longwise ? crease.y : crease.x)+crease.slope*travel+crease.bend*t*t;
      tapers[i]=Math.exp(-t*t*2.8)*crease.strength;
    }
    return {...crease,paths,tapers};
  });
  const leftBoundary=new Float64Array(breadth+pad*2), rightBoundary=new Float64Array(breadth+pad*2);
  for(let i=0;i<leftBoundary.length;i++) {
    const across=i-pad, edgeIndex=Math.max(0,Math.min(breadth-1,across));
    const feather=(smoothNoise(across/(1.7*unit),53)-.5)*1.8;
    leftBoundary[i]=Math.min(-.5,leftEdge[edgeIndex]+feather);
    rightBoundary[i]=Math.max(length+.5,rightEdge[edgeIndex]+feather);
  }
  // Integrate a thin contour band at the output pixel's footprint, including
  // reduced-size previews. The selected rectangle itself always stays opaque.
  const edgeCoverage=(values,position,coordinate,normalStep,tangentStep,sign)=>{
    const n=Math.max(0,Math.min(values.length-2,Math.floor(position)));
    const f=Math.max(0,Math.min(1,position-n)), slope=values[n+1]-values[n];
    const boundary=values[n]+slope*f;
    return Math.max(0,Math.min(1,.5+sign*(coordinate-boundary)/Math.hypot(normalStep,slope*tangentStep)));
  };
  for (let py=0;py<region.rows;py++) for(let px=0;px<region.columns;px++) {
    const cx=region.left+(px+.5)*region.stepX, cy=region.top+(py+.5)*region.stepY;
    const x=Math.floor(cx), y=Math.floor(cy);
    const along = vertical ? y : x, across = vertical ? x : y;
    const left=leftBoundary[across+pad], right=rightBoundary[across+pad];
    const upper = upperEdge[along+pad], lower = lowerEdge[along+pad];
    const x0=cx-region.stepX/2, x1=cx+region.stepX/2, y0=cy-region.stepY/2, y1=cy+region.stepY/2;
    let coverage=1;
    if(!(x0>=0 && x1<=width && y0>=0 && y1<=height)) {
      const a=vertical ? cy : cx, c=vertical ? cx : cy;
      const aStep=vertical ? region.stepY : region.stepX, cStep=vertical ? region.stepX : region.stepY;
      coverage=Math.min(
        edgeCoverage(leftBoundary,c+pad,a,aStep,cStep,1),
        edgeCoverage(rightBoundary,c+pad,a,aStep,cStep,-1),
        edgeCoverage(upperEdge,a+pad,c,cStep,aStep,1),
        edgeCoverage(lowerEdge,a+pad,c,cStep,aStep,-1));
      const coreCoverage=Math.max(0,Math.min(width,x1)-Math.max(0,x0))/region.stepX
        *Math.max(0,Math.min(height,y1)-Math.max(0,y0))/region.stepY;
      coverage=Math.max(coverage,coreCoverage);
    }
    const alpha=Math.round(255*coverage);
    if (alpha) {
      const grain = (noise(x,y)-.5)*grainAmount;
      const fiber = fiberField(along,across), cloud = cloudField(along,across), fineCloud = fineCloudField(along,across);
      const fibers = (fiber-.5)*fiberAmount;
      const clouds = (cloud-.5)*cloudAmount+(fineCloud-.5)*.075;
      let folds = 0;
      for (const crease of preparedCreases) {
        const coordinate=(crease.longwise ? along : across)+pad;
        const distance=((crease.longwise ? across : along)-crease.paths[coordinate])/crease.width*crease.polarity;
        if (Math.abs(distance)>=8) continue;
        const taper=crease.tapers[coordinate], position=(distance+8)*32;
        const n=Math.floor(position), blend=position-n;
        // Paired surface light and shade describe a crumple, with no cast shadow.
        folds += taper*(foldProfile[n]*(1-blend)+foldProfile[n+1]*blend);
      }
      const top = Math.exp(-(across-upper)/1.5)*.08;
      const torn = Math.min(along-left,right-1-along) < 1.4 ? .09 : 0;
      const light = Math.max(-.35,Math.min(.48,.055+grain+fibers+clouds+folds+top+torn));
      let residue=0;
      for(const smudge of smudges) {
        const dx=along-smudge.x, u=dx/smudge.rx, v=(across-smudge.y-dx*smudge.tilt)/smudge.ry;
        const distance=u*u+v*v;
        if(distance>=4)continue;
        const fade=1-distance/4;
        residue+=smudge.amount*fade*fade*fade;
      }
      // Fibrous breaks suggest wiped-away grime, rather than opaque dirt spots.
      const grime=Math.min(.14,residue*(.15+.85*fiber*fiber)*(.3+.7*fineCloud));
      put(px,py,
        Math.round(shade(base[0],light)*(1-grime)+88*grime),
        Math.round(shade(base[1],light)*(1-grime)+72*grime),
        Math.round(shade(base[2],light)*(1-grime)+49*grime),alpha);

    }
  }
}
