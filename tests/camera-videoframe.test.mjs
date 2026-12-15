import test from 'node:test';
import assert from 'node:assert/strict';
import {readVideoFrame,supportsVideoFrame,resetVideoFrameOrientation} from '../app/camera-videoframe.js';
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

test('Safari landscape NV12 with portrait video and missing rotation is accepted',async()=>{
 const src={visibleRect:{width:4,height:2},displayWidth:4,displayHeight:2,rotation:0,format:'NV12',bytes:[1,2,3,4,5,6,7,8,128,128,128,128],layout:[{offset:0,stride:4},{offset:8,stride:4}]};
 const result=await readVideoFrame(src,{width:2,height:4},MockFrame,()=>null);
 assert.deepEqual(values(result),[5,1,6,2,7,3,8,4]);
 assert.equal(result.metadata.appliedRotation,90);
 assert.match(result.metadata.orientationSource,/low confidence/);
});
test('orientation reference distinguishes counterclockwise and caches confident direction',async()=>{
 const src={visibleRect:{width:4,height:2},displayWidth:4,displayHeight:2,rotation:0,format:'NV12',bytes:[10,30,60,100,20,50,80,200,128,128,128,128],layout:[{offset:0,stride:4},{offset:8,stride:4}]};
 const expected=[100,200,60,80,30,50,10,20];
 const ref=new Uint8ClampedArray(24*24*4);
 for(let y=0;y<24;y++)for(let x=0;x<24;x++){const v=expected[Math.floor(y/6)*2+Math.floor(x/12)];ref.set([v,v,v,255],(y*24+x)*4);}
 const r=await readVideoFrame(src,{width:2,height:4},MockFrame,()=>ref);
 assert.deepEqual(values(r),expected);assert.equal(r.metadata.appliedRotation,270);
 const next=await readVideoFrame(src,{width:2,height:4},MockFrame,()=>{throw Error('should use cached orientation');});
 assert.equal(next.metadata.orientationSource,'reference-cached');
});

function rotationFixture() {
 const video={visibleRect:{width:4,height:2},displayWidth:4,displayHeight:2,rotation:0,format:'NV12',bytes:[10,30,60,100,20,50,80,200,128,128,128,128],layout:[{offset:0,stride:4},{offset:8,stride:4}]};
 const clockwise=[20,10,50,30,80,60,200,100];
 const counterclockwise=[100,200,60,80,30,50,10,20];
 const reference=expected=>{
  const ref=new Uint8ClampedArray(24*24*4);
  for(let y=0;y<24;y++)for(let x=0;x<24;x++){
   const value=expected[Math.floor(y/6)*2+Math.floor(x/12)];
   ref.set([value,value,value,255],(y*24+x)*4);
  }
  return ref;
 };
 return {video,size:{width:2,height:4},clockwise,counterclockwise,reference};
}

test('reset rechecks orientation when a new camera has the same frame geometry',async()=>{
 const {video,size,clockwise,counterclockwise,reference}=rotationFixture();
 const first=await readVideoFrame(video,size,MockFrame,()=>reference(clockwise));
 assert.deepEqual(values(first),clockwise);
 assert.equal(first.metadata.appliedRotation,90);
 assert.equal(first.metadata.orientationSource,'reference');

 resetVideoFrameOrientation(video);
 const next=await readVideoFrame(video,size,MockFrame,()=>reference(counterclockwise));
 assert.deepEqual(values(next),counterclockwise);
 assert.equal(next.metadata.appliedRotation,270);
 assert.equal(next.metadata.orientationSource,'reference');
 const cached=await readVideoFrame(video,size,MockFrame,()=>assert.fail('new direction should be cached'));
 assert.deepEqual(values(cached),counterclockwise);
 assert.equal(cached.metadata.orientationSource,'reference-cached');
});

test('a pending pre-reset copy cannot overwrite the new camera orientation',async()=>{
 const {video,size,clockwise,counterclockwise,reference}=rotationFixture();
 let release;
 const barrier=new Promise(resolve=>{release=resolve;});
 class DelayedFrame extends MockFrame {
  async copyTo(data,...args) {
   await barrier;
   return super.copyTo(data,...args);
  }
 }
 const oldRead=readVideoFrame(video,size,DelayedFrame,()=>reference(clockwise));
 resetVideoFrameOrientation(video);
 const current=await readVideoFrame(video,size,MockFrame,()=>reference(counterclockwise));
 assert.deepEqual(values(current),counterclockwise);
 assert.equal(current.metadata.orientationSource,'reference');

 release();
 const oldResult=await oldRead;
 assert.deepEqual(values(oldResult),clockwise);
 const next=await readVideoFrame(video,size,MockFrame,()=>assert.fail('current camera direction should remain cached'));
 assert.deepEqual(values(next),counterclockwise);
 assert.equal(next.metadata.appliedRotation,270);
 assert.equal(next.metadata.orientationSource,'reference-cached');
});
