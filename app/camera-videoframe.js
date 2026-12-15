// Direct native VideoFrame readback, without browser RGB conversion options.
// YUV frames use the original 8-bit Y samples, replicated into RGB for the
// existing processor. Limited range is deliberately not expanded.
export function supportsVideoFrame(Frame = globalThis.VideoFrame) {
  return typeof Frame === 'function' && typeof Frame.prototype.copyTo === 'function' &&
    typeof Frame.prototype.allocationSize === 'function';
}
const yuv = new Set(['NV12','I420','I420A','I422','I422A','I444','I444A']);
const rgb = new Set(['RGBA','RGBX','BGRA','BGRX']);
// Safari can expose unrotated landscape NV12 even when the video element is portrait.
const orientationSessions = new WeakMap();
export function resetVideoFrameOrientation(video) {
  // Pending reads retain their old session object. When copyTo finishes they
  // can only update that detached session, never the next camera's cache.
  orientationSessions.delete(video);
}
const referenceEdge = 24;
function orientationReference(video) {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = referenceEdge;
    const ctx = canvas.getContext('2d', {willReadFrequently:true});
    ctx.drawImage(video, 0, 0, referenceEdge, referenceEdge);
    return ctx.getImageData(0,0,referenceEdge,referenceEdge).data;
  } catch { return null; }
}
function correlation(a,b) {
  let sa=0,sb=0,saa=0,sbb=0,sab=0;
  for(let i=0;i<a.length;i++){sa+=a[i];sb+=b[i];saa+=a[i]*a[i];sbb+=b[i]*b[i];sab+=a[i]*b[i];}
  const n=a.length, denominator=Math.sqrt(Math.max(0,n*saa-sa*sa)*Math.max(0,n*sbb-sb*sb));
  return denominator>0?(n*sab-sa*sb)/denominator:0;
}
function inferQuarterTurn(reference, sample, w, h, flip) {
  if(!reference || reference.length!==referenceEdge*referenceEdge*4) return {rotation:90,confidence:false};
  const target=[], clockwise=[], counter=[];
  for(let y=0;y<referenceEdge;y++) for(let x=0;x<referenceEdge;x++){
    const i=(y*referenceEdge+x)*4;
    target.push(.299*reference[i]+.587*reference[i+1]+.114*reference[i+2]);
    const u=(flip?referenceEdge-1-x:x), v=y;
    // Average several native samples per cell; reference is orientation-only.
    let a=0,b=0;
    for(const dy of [.25,.75]) for(const dx of [.25,.75]){
      const sx=Math.min(w-1,Math.floor((v+dy)*w/referenceEdge));
      const sy=Math.min(h-1,Math.floor((u+dx)*h/referenceEdge));
      a+=sample(sx,h-1-sy); b+=sample(w-1-sx,sy);
    }
    clockwise.push(a/4); counter.push(b/4);
  }
  const a=correlation(target,clockwise),b=correlation(target,counter);
  return {rotation:a>=b?90:270,confidence:Math.max(a,b)>.25&&Math.abs(a-b)>.12};
}
export async function readVideoFrame(video, size, Frame = globalThis.VideoFrame, getReference = orientationReference) {
  if (!supportsVideoFrame(Frame)) throw new Error('VideoFrame.copyTo に対応していません。');
  let frame;
  let details = 'constructor';
  try {
    frame = new Frame(video);
    const rect = frame.visibleRect;
    const w = rect?.width, h = rect?.height, reportedRotation = frame.rotation || 0;
    let rotation = reportedRotation;
    const flip = !!frame.flip, native = frame.format;
    const color = frame.colorSpace;
    details = `format=${native}, visible=${w}x${h}, display=${frame.displayWidth}x${frame.displayHeight}, rotation=${rotation}, flip=${flip}, target=${size.width}x${size.height}`;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w<1 || h<1 ||
        w*h>16_777_216 || ![0,90,180,270].includes(rotation)) throw Error('無効なフレーム寸法・向き');
    const rotated = rotation===90 || rotation===270;
    const exact = (rotated?h:w)===size.width && (rotated?w:h)===size.height &&
      frame.displayWidth===size.width && frame.displayHeight===size.height;
    const implicit = !exact && rotation===0 && w!==h && w===size.height && h===size.width &&
      frame.displayWidth===w && frame.displayHeight===h;
    if (!exact && !implicit) throw Error('解析サイズと異なります（縮小・画素縦横比補正は未対応）');
    const key = [w,h,size.width,size.height,flip].join(':');
    let orientationSession = implicit ? orientationSessions.get(video) : null;
    if (implicit && !orientationSession) {
      orientationSession = { cached: null };
      orientationSessions.set(video, orientationSession);
    }
    const cached = orientationSession?.cached;
    // Read reference before awaiting copyTo, as close in time as possible to new Frame(video).
    const reference = implicit && cached?.key!==key ? getReference(video) : null;
    const isY=yuv.has(native), isRGB=rgb.has(native);
    if (!isY && !isRGB) throw Error('未対応のネイティブ画素形式');
    const length=frame.allocationSize();
    if (!Number.isSafeInteger(length) || length<1 || length>100_663_296) throw Error('不正なバッファサイズ');
    const bytes=new Uint8Array(length);
    const planes=await frame.copyTo(bytes);
    const plane=planes[0], bpp=isY?1:4;
    if (!plane || !Number.isSafeInteger(plane.offset) || !Number.isSafeInteger(plane.stride) ||
        plane.offset<0 || plane.stride<w*bpp || plane.offset+(h-1)*plane.stride+w*bpp>bytes.length) throw Error('不正な画素配置');
    const data=new Uint8ClampedArray(size.width*size.height*4);
    const bgr=native==='BGRA'||native==='BGRX';
    let orientationSource = 'metadata';
    if(implicit){
      const sample=(x,y)=>{const i=plane.offset+y*plane.stride+x*bpp;return isY?bytes[i]:.299*bytes[i+(bgr?2:0)]+.587*bytes[i+1]+.114*bytes[i+(bgr?0:2)];};
      if(cached?.key===key){rotation=cached.rotation;orientationSource='reference-cached';}
      else {const inferred=inferQuarterTurn(reference,sample,w,h,flip);rotation=inferred.rotation;orientationSource=inferred.confidence?'reference':'estimated (low confidence)';if(inferred.confidence)orientationSession.cached={key,rotation};}
    }
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      let dx=x,dy=y;
      if(rotation===90){dx=h-1-y;dy=x;}
      else if(rotation===180){dx=w-1-x;dy=h-1-y;}
      else if(rotation===270){dx=y;dy=w-1-x;}
      if(flip)dx=size.width-1-dx;
      const s=plane.offset+y*plane.stride+x*bpp, d=(dy*size.width+dx)*4;
      if(isY)data[d]=data[d+1]=data[d+2]=bytes[s];
      else{data[d]=bytes[s+(bgr?2:0)];data[d+1]=bytes[s+1];data[d+2]=bytes[s+(bgr?0:2)];}
      data[d+3]=255;
    }
    const metadata={nativeFormat:native,copyFormat:isY?'native Y (raw 8-bit, no range expansion)':native,
      colorSpace:[color?.primaries,color?.transfer,color?.matrix,color?.fullRange==null?null:color.fullRange?'full':'limited'].filter(x=>x!=null).join(', ')||'unknown',
      frameGeometry:details, appliedRotation:rotation, orientationSource, planeStride:plane.stride};
    return {data,width:size.width,height:size.height,metadata};
  } catch(error) { throw new Error(`${error.name}: ${error.message} [${details}]`); }
  finally { frame?.close(); }
}
