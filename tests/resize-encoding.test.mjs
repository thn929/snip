import test from 'node:test';
import assert from 'node:assert/strict';
import { createResizeEncoder } from '../web/editor/resize-encoding.mjs';
test('resize encoding bounds queued work and reuses the unchanged source frame', async () => {
  const messages=[], worker={postMessage(message){messages.push(message);},terminate(){}};
  const encode=createResizeEncoder(()=>worker,()=>{throw new Error('unexpected fallback');});
  const frame={width:100,height:100};
  const first=encode(frame,90,90), skipped=encode(frame,70,70);
  const rejected=assert.rejects(skipped,/superseded/);
  const latest=encode(frame,50,50);
  assert.equal(messages.length,1);
  worker.onmessage({data:{id:1,currentBytes:1000,bytes:900}});
  assert.equal(messages.length,2);
  assert.equal(messages[1].width,50);
  assert.equal(messages[1].frame,undefined);
  worker.onmessage({data:{id:2,currentBytes:1000,bytes:500}});
  assert.equal((await first).bytes,900); assert.equal((await latest).bytes,500); await rejected;
  const changed={width:50,height:50}, next=encode(changed,25,25);
  assert.equal(messages[2].frame,changed);
  worker.onmessage({data:{id:3,currentBytes:500,bytes:250}}); await next;
});
test('unsupported worker encoding falls back without losing pending requests', async () => {
  const worker={postMessage(){},terminate(){}};
  let calls=0;
  const encode=createResizeEncoder(()=>worker,async()=>({bytes:++calls}));
  const a=encode({},20,20),b=encode({},10,10);
  worker.onmessage({data:{id:1,unavailable:true}});
  await Promise.all([a,b]); await encode({},5,5);
  assert.equal(calls,3);
});

test('a send failure while starting queued work falls back and settles every request', async () => {
  let sends = 0, terminated = false;
  const worker = {
    postMessage() { if (++sends === 2) throw new Error('Worker unavailable'); },
    terminate() { terminated = true; },
  };
  const encode = createResizeEncoder(() => worker, async (frame, width) => ({ bytes: width }));
  const first = encode({}, 20, 20), second = encode({}, 10, 10);
  assert.doesNotThrow(() => worker.onmessage({ data: { id: 1, bytes: 20 } }));
  assert.equal((await first).bytes, 20);
  assert.equal((await second).bytes, 10);
  assert.equal((await encode({}, 5, 5)).bytes, 5);
  assert(terminated);
});

test('an initial send failure uses fallback instead of rejecting the preview', async () => {
  const worker = { postMessage() { throw new Error('Clone failed'); }, terminate() {} };
  const encode = createResizeEncoder(() => worker, async () => ({ bytes: 42 }));
  assert.equal((await encode({}, 10, 10)).bytes, 42);
});
