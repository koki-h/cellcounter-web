import test from 'node:test';
import assert from 'node:assert/strict';
import {readVideoFrame,supportsVideoFrame} from '../app/camera-videoframe.js';
class MockFrame {
 constructor(video){Object.assign(this,video);}
 allocationSize(...args){assert.equal(args.length,0);return this.bytes.length;}
 async copyTo(data,...args){assert.equal(args.length,0);if(this.fail)throw Error('copy failed');data.set(this.bytes);return this.layout;}
 close(){MockFrame.closed++;}
}
MockFrame.closed=0;
const source={visibleRect:{width:2,height:1},displayWidth:2,displayHeight:1,format:'BGRA',colorSpace:{matrix:'bt709',fullRange:true},bytes:[3,7,11,255,20,30,40,255],layout:[{offset:0,stride:8}]};
const size={width:2,height:1};
test('native BGRA channel order',async()=>{
 const r=await readVideoFrame(source,size,MockFrame);
 assert.deepEqual([...r.data],[11,7,3,255,40,30,20,255]);
 assert.equal(r.metadata.nativeFormat,'BGRA');
});
const yuv={visibleRect:{width:2,height:2},displayWidth:2,displayHeight:2,format:'NV12',colorSpace:{fullRange:false},bytes:[99,16,24,0,32,235,0,128,128],layout:[{offset:1,stride:3},{offset:7,stride:2}]};
const values=r=>[...r.data].filter((_,i)=>i%4===0);
test('native Y with padded rows and nonzero offset, no range conversion',async()=>{
 const r=await readVideoFrame(yuv,{width:2,height:2},MockFrame);
 assert.deepEqual(values(r),[16,24,32,235]);assert.match(r.metadata.copyFormat,/native Y/);
 assert.equal(r.metadata.colorSpace,'limited');
});
test('rotation then horizontal flip',async()=>{
 const r=await readVideoFrame({...yuv,rotation:90,flip:true},{width:2,height:2},MockFrame);
 assert.deepEqual(values(r),[16,32,24,235]);
});
test('portrait rotation for nonsquare frames',async()=>{
 const r=await readVideoFrame({...source,rotation:90,displayWidth:1,displayHeight:2},{width:1,height:2},MockFrame);
 assert.deepEqual(values(r),[11,40]);
});
test('reject unsupported format, invalid geometry, layout or copy; release frames',async()=>{
 const before=MockFrame.closed;
 await assert.rejects(readVideoFrame({...source,format:'I420P10'},size,MockFrame),/I420P10/);
 await assert.rejects(readVideoFrame({...source,rotation:90},size,MockFrame),/解析サイズ/);
 await assert.rejects(readVideoFrame({...source,layout:[{offset:3,stride:8}]},size,MockFrame),/画素配置/);
 await assert.rejects(readVideoFrame({...source,fail:true},size,MockFrame),/copy failed/);
 assert.equal(MockFrame.closed,before+4);assert.equal(supportsVideoFrame(null),false);
});
