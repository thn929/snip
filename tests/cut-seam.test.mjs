import test from 'node:test';
import assert from 'node:assert/strict';
import {Project,flatten} from '../web/editor/project.mjs';
function source() {
  const data=new Uint8ClampedArray(120*100*4);
  for(let y=0;y<100;y++)for(let x=0;x<120;x++)data.set([x*2,y*2,(x+y)%255,255],(y*120+x)*4);
  return {width:120,height:100,data};
}
test('decorative joins remove exactly the selected strip, never sample it, and keep distant pixels intact',()=>{
  for(const vertical of [0,1])for(const style of [1,2,3]) {
    const a=source(),b=source(),start=30,end=50;
    for(let y=0;y<100;y++)for(let x=0;x<120;x++)if((vertical?x:y)>=start&&(vertical?x:y)<end)b.data.fill(13,(y*120+x)*4,(y*120+x)*4+4);
    const styled=new Project(a),other=new Project(b),clean=new Project(a);
    const direction=vertical?'vertical':'horizontal', name=['clean','paper-tear','zigzag','stitch'][style];
    styled.cut({start,end,direction,style:name});other.cut({start,end,direction,style:name});clean.cut({start,end,direction});
    assert.deepEqual(styled.frame.data,other.frame.data);
    assert.equal(styled.frame.width,clean.frame.width);assert.equal(styled.frame.height,clean.frame.height);
    let changed=0;
    for(let y=0;y<styled.frame.height;y++)for(let x=0;x<styled.frame.width;x++){
      const i=(y*styled.frame.width+x)*4;
      const actual=styled.frame.data.slice(i,i+4),expected=clean.frame.data.slice(i,i+4);
      if(Math.abs((vertical?x:y)-start)>10)assert.deepEqual(actual,expected);
      if(actual.some((v,j)=>v!==expected[j]))changed++;
    }
    assert(changed>0);
    const saved=flatten(styled.frame);
    styled.undo();assert.deepEqual(styled.frame.data,a.data);styled.redo();assert.deepEqual(flatten(styled.frame),saved);
    const restored=new Project(a,styled.serialize().edits);assert.deepEqual(flatten(restored.frame),saved);
  }
});
test('decorative joins preserve editable masks and reject malformed styles atomically',()=>{
  const p=new Project(source());p.addBox({x:20,y:20,w:60,h:60,color:'#000000'});
  p.cut({start:30,end:50,direction:"horizontal",style:"paper-tear"});assert.equal(p.frame.boxes[0].h,40);
  const image=flatten(p.frame);assert.equal(image.data[(30*120+30)*4],0);
  const previous=p.serialize();assert.throws(()=>p.cut({start:10,end:20,direction:"horizontal",style:"unknown"}));assert.deepEqual(p.serialize(),previous);
  p.resize({width:60,height:40});p.cut({start:1,end:5,direction:"vertical"});p.undo();p.undo();assert.deepEqual(flatten(p.frame),image);
});
test('custom seam colors survive save, undo, and replay while invalid colors are rejected',()=>{
  const p=new Project(source());
  p.cut({start:30,end:50,direction:"horizontal",style:"zigzag",color:"#dc2626"});
  const image=flatten(p.frame);
  assert(image.data.some((v,i)=>i%4===0 && v===220 && image.data[i+1]===38 && image.data[i+2]===38));
  assert.deepEqual(flatten(new Project(source(),p.serialize().edits).frame),image);
  p.undo();p.redo();assert.deepEqual(flatten(p.frame),image);
  const previous=p.serialize();
  assert.throws(()=>p.cut({start:10,end:20,direction:'horizontal',style:'paper-tear',color:'bad'}));
  assert.deepEqual(p.serialize(),previous);
});
