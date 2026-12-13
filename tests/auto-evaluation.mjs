// Experimental comparison only. Does not change the production Auto algorithm.
import { cases, seeds, area, syntheticFrame } from './synthetic-frames.mjs';
import runtime from '@techstark/opencv-js';
import '../app/processor.js';
const { cv } = await new Promise(resolve => runtime.Mat ? resolve({ cv: runtime }) : runtime.then(cv => resolve({ cv })));
function histogram(pixels) {
  const h = new Float64Array(256);
  for (const v of pixels) h[v]++;
  return h;
}
function median(h) {
  const total = h.reduce((a,b)=>a+b,0);
  let n=0, lower, upper;
  for(let i=0;i<h.length;i++){
    n+=h[i];
    if(lower===undefined && n>=Math.floor((total+1)/2)) lower=i;
    if(n>=Math.floor(total/2)+1){upper=i;break;}
  }
  return (lower+upper)/2;
}
export function multiOtsuUpper(h, fallback) {
  const p = new Float64Array(256), s = new Float64Array(256);
  for(let i=0;i<256;i++){p[i]=(i?p[i-1]:0)+h[i];s[i]=(i?s[i-1]:0)+i*h[i];}
  let best=-Infinity, upper=fallback;
  for(let i=0;i<254;i++) for(let j=i+1;j<255;j++){
    const a=p[i],b=p[j]-a,c=p[255]-p[j];
    if(!a||!b||!c)continue;
    const x=s[i],y=s[j]-x,z=s[255]-s[j];
    const value=x*x/a+y*y/b+z*z/c;
    if(value>best){best=value;upper=j;}
  }
  return upper;
}
export function robustFloor(h, otsu) {
  const med=median(h), deviations=new Float64Array(511);
  for(let i=0;i<256;i++) deviations[Math.round(2*Math.abs(i-med))]+=h[i];
  const mad=median(deviations)/2;
  return Math.min(255,Math.max(otsu,Math.floor(med+4*1.4826*mad)));
}
function match(boxes, targets) {
  const pairs=[];
  boxes.forEach((b,i)=>targets.forEach((t,j)=>{
    const x=t.x-t.r,y=t.y-t.r,d=2*t.r+1;
    const intersection=Math.max(0,Math.min(b.x+b.width,x+d)-Math.max(b.x,x))*Math.max(0,Math.min(b.y+b.height,y+d)-Math.max(b.y,y));
    const iou=intersection/(b.width*b.height+d*d-intersection);
    if(iou>=0.5)pairs.push({i,j,iou});
  }));
  pairs.sort((a,b)=>b.iou-a.iou||b.i-a.i||b.j-a.j);
  const used=new Set(),hit=new Set();
  for(const {i,j} of pairs) if(!used.has(i)&&!hit.has(j)){used.add(i);hit.add(j);}
  return {tp:hit.size,fp:boxes.length-hit.size,fn:targets.length-hit.size};
}
export function evaluateFrame(frame, processor) {
  const {width,height,data,targets}=frame;
  const gray=new cv.Mat(height,width,cv.CV_8UC1), enhanced=new cv.Mat(), binary=new cv.Mat();
  const src=new cv.Mat(height,width,cv.CV_8UC4);
  const clahe=new cv.CLAHE(2,new cv.Size(8,8));
  try {
    src.data.set(data);cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY);clahe.apply(gray,enhanced);
    const otsu=cv.threshold(enhanced,binary,0,255,cv.THRESH_BINARY|cv.THRESH_OTSU);
    const h=histogram(enhanced.data);
    const thresholds={otsu,multi:multiOtsuUpper(h,otsu),robust:robustFloor(h,otsu)};
    const metrics={};
    for(const [method,threshold] of Object.entries(thresholds)){
      cv.threshold(enhanced,binary,threshold,255,cv.THRESH_BINARY);
      const contours=new cv.MatVector(),hierarchy=new cv.Mat();
      try {
        cv.findContours(binary,contours,hierarchy,cv.RETR_LIST,cv.CHAIN_APPROX_NONE);
        const boxes=[];
        for(let i=0;i<contours.size();i++){
          const c=contours.get(i);
          try{const a=cv.contourArea(c);if(area.areaMin<=a&&a<=area.areaMax)boxes.push(cv.boundingRect(c));}
          finally{c.delete();}
        }
        const actual=processor.process(frame,{...area,edgeOpacity:0,auto:method==='otsu',lightness:threshold});
        if(actual.count!==boxes.length||actual.threshold!==threshold)throw new Error('Production processor differs from evaluation: '+frame.name+' '+method);
        metrics[method]={threshold,...match(boxes,targets)};
      }finally{contours.delete();hierarchy.delete();}
    }
    return {name:frame.name,seed:frame.seed,expected:targets.length,metrics};
  }finally{gray.delete();enhanced.delete();binary.delete();src.delete();clahe.delete();}
}
export function evaluateAll(){
  const processor=globalThis.CellCounterProcessor.createProcessor(cv);
  try{return cases.flatMap(c=>seeds.map(seed=>evaluateFrame(syntheticFrame(c,seed),processor)));}
  finally{processor.dispose();}
}
export function totals(rows){
  return Object.fromEntries(['otsu','multi','robust'].map(method=>[method,rows.reduce((a,r)=>{
    for(const k of ['tp','fp','fn'])a[k]+=r.metrics[method][k];
    return a;
  },{tp:0,fp:0,fn:0})]));
}
