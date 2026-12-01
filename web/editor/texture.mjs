// Seeded, full-box strokes. No repeated image tiles; no source-image sampling.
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
  function curve(points, radius, strength) {
    if ([4, 5].includes(style)) {
      // Bring broad strokes inward instead of clipping or narrowing their tips.
      // A smooth shoulder preserves the wandering path near the perimeter.
      const contain = (value, size) => {
        const inset = Math.min(size * .22, radius * .68);
        const softness = Math.max(1, radius * .18);
        const softMax = (v, lo) => lo + softness * Math.log1p(Math.exp(Math.min(700, (v - lo) / softness)));
        return size - softMax(size - softMax(value, inset), inset);
      };
      points = points.map(([x, y]) => [contain(x, width), contain(y, height)]);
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
      const start=(rand()-.5)*radius*.65, end=length+(rand()-.5)*radius*.65;
      const bow=(rand()-.5)*radius*.65;
      const points=Array.from({length:9},(_,i)=>{
        const along=start+(end-start)*i/8;
        const across=offset+Math.sin(i*Math.PI/8)*bow+(rand()-.5)*radius*.25;
        return vertical?[across,along]:[along,across];
      });
      curve(points,radius,255);
    }
  }
  // Smooth opaque felt-tip strokes, without graphite grain.
  return mask;
}
// Only decorative stroke ends extend beyond the opaque rectangular mask.
export const TEXTURE_PAD = 12;
export function texturePadding(style) { return style === 6 ? 42 : [4,5].includes(style) ? 32 : TEXTURE_PAD; }
export function texturePixels(color, style, width, height, seed = 1) {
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
