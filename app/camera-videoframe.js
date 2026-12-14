// Direct native VideoFrame readback, without browser RGB conversion options.
// YUV frames use the original 8-bit Y samples, replicated into RGB for the
// existing processor. Limited range is deliberately not expanded.
export function supportsVideoFrame(Frame = globalThis.VideoFrame) {
  return typeof Frame === 'function' && typeof Frame.prototype.copyTo === 'function' &&
    typeof Frame.prototype.allocationSize === 'function';
}
const yuv = new Set(['NV12','I420','I420A','I422','I422A','I444','I444A']);
const rgb = new Set(['RGBA','RGBX','BGRA','BGRX']);
export async function readVideoFrame(video, size, Frame = globalThis.VideoFrame) {
  if (!supportsVideoFrame(Frame)) throw new Error('VideoFrame.copyTo に対応していません。');
  let frame;
  let details = 'constructor';
  try {
    frame = new Frame(video);
    const rect = frame.visibleRect;
    const w = rect?.width, h = rect?.height, rotation = frame.rotation || 0;
    const flip = !!frame.flip, native = frame.format;
    const color = frame.colorSpace;
    details = `format=${native}, visible=${w}x${h}, display=${frame.displayWidth}x${frame.displayHeight}, rotation=${rotation}, flip=${flip}, target=${size.width}x${size.height}`;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w<1 || h<1 ||
        w*h>16_777_216 || ![0,90,180,270].includes(rotation)) throw Error('無効なフレーム寸法・向き');
    const rotated = rotation===90 || rotation===270;
    if ((rotated?h:w)!==size.width || (rotated?w:h)!==size.height ||
        frame.displayWidth!==size.width || frame.displayHeight!==size.height) throw Error('解析サイズと異なります（縮小・画素縦横比補正は未対応）');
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
      frameGeometry:details, planeStride:plane.stride};
    return {data,width:size.width,height:size.height,metadata};
  } catch(error) { throw new Error(`${error.name}: ${error.message} [${details}]`); }
  finally { frame?.close(); }
}
