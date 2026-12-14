import test from 'node:test';
import assert from 'node:assert/strict';
import { readVideoFrame, supportsVideoFrame } from '../app/camera-videoframe.js';
class MockFrame {
  constructor(video) { Object.assign(this,video); }
  allocationSize(options) { this.options=options; return this.length ?? 8; }
  async copyTo(data,options) { if(this.fail)throw Error('copy failed'); data.set([3,7,11,255,20,30,40,255]); return this.layout ?? [{offset:0,stride:8}]; }
  close(){this.closed=true; MockFrame.closed++;}
}
MockFrame.closed=0;
const source={visibleRect:{width:2,height:1},displayWidth:2,displayHeight:1,format:'BGRA',colorSpace:{matrix:'bt709',fullRange:true}};
const size={width:2,height:1};
test('direct BGRA readback reorders channels and closes the frame',async()=>{
 const r=await readVideoFrame(source,size,MockFrame);
 assert.deepEqual([...r.data],[11,7,3,255,40,30,20,255]);
 assert.equal(r.metadata.nativeFormat,'BGRA');assert.equal(r.metadata.colorSpace,'bt709, full');
});
test('YUV requests RGBA and rejects incompatible buffer layout',async()=>{
 const r=await readVideoFrame({...source,format:'NV12'},size,MockFrame);
 assert.deepEqual([...r.data],[3,7,11,255,20,30,40,255]);
 assert.equal(r.metadata.copyFormat,'RGBA');
 await assert.rejects(readVideoFrame({...source,format:'NV12',length:3},size,MockFrame),/RGBA/);
 await assert.rejects(readVideoFrame({...source,layout:[{offset:0,stride:4}]},size,MockFrame),/画素配置/);
});
test('unsupported dimensions, rotation and asynchronous failures close resources',async()=>{
 const before=MockFrame.closed;
 await assert.rejects(readVideoFrame({...source,rotation:90},size,MockFrame),/寸法/);
 await assert.rejects(readVideoFrame({...source,fail:true},size,MockFrame),/copy failed/);
 assert.equal(MockFrame.closed,before+2);
 assert.equal(supportsVideoFrame(null),false);
});
