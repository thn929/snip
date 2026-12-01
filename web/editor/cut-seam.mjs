// Decorative joins are baked into the kept pixels; removed pixels are never sampled.
export function drawCutSeam(frame, position, vertical, style, seed = 1, color = "#fffcf5") {
  if (![1,2,3].includes(style)) throw new Error('Invalid cut style');
  const length = vertical ? frame.height : frame.width;
  const extent = vertical ? frame.width : frame.height;
  const size = Math.max(3, Math.min(10, length / 65));
  const center = Math.max(0, Math.min(extent - 1, position));
  function noise(n) { let h=Math.imul(n+seed*1013,1597334677); h^=h>>>15; return (h>>>0)/4294967296; }
  function smooth(t) { const n=Math.floor(t), f=t-n, u=f*f*(3-2*f); return noise(n)*(1-u)+noise(n+1)*u; }
  function paint(along, across, color, alpha=1) {
    const x=vertical?across:along, y=vertical?along:across;
    if(x<0||y<0||x>=frame.width||y>=frame.height)return;
    const i=(y*frame.width+x)*4, oldAlpha=frame.data[i+3]/255, out=alpha+oldAlpha*(1-alpha);
    for(let c=0;c<3;c++)frame.data[i+c]=Math.round((color[c]*alpha+frame.data[i+c]*oldAlpha*(1-alpha))/out);
    frame.data[i+3]=Math.round(out*255);
  }
  const paper=color.slice(1).match(/../g).map(v=>parseInt(v,16)), ink=[86,76,66];
  for(let p=0;p<length;p++) {
    const tear=(smooth(p/(size*1.8))-.5)*size*1.1+(noise(p)-.5)*1.5;
    const triangle=1-4*Math.abs(((p/(size*3.5))%1)-.5);
    const mid=center+(style===1?tear:style===2?triangle*size*.65:0);
    const half=style===1?size*.65+smooth(p/(size*2)+100)*size*.35:style===2?size*.58:size*.45;
    const reach=Math.ceil(size*2.5);
    for(let q=Math.max(0,Math.floor(center-reach));q<=Math.min(extent-1,Math.ceil(center+reach));q++) {
      const distance=q-mid;
      if(Math.abs(distance)<=half) {
        const grain=style===1?Math.round(noise(p+q*length)*6):0;
        paint(p,q,paper.map(v=>v-grain));
      } else if(distance>half && distance<half+1.8) paint(p,q,ink,.22*(1-(distance-half)/1.8));
      if(style===3) {
        const spacing=size*3.8, phase=p%spacing;
        const offset=(phase/spacing-.5)*size*2.5;
        const onCross=Math.abs(q-center-offset)<1.25 || Math.abs(q-center+offset)<1.25;
        if(phase>size*.65 && phase<spacing-size*.65 && onCross)paint(p,q,ink,.98);
      }
    }
  }
  return frame;
}
