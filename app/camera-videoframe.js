// Experimental direct WebCodecs readback. No Canvas or WebGL conversion.
export function supportsVideoFrame(Frame = globalThis.VideoFrame) {
  return typeof Frame === 'function' && typeof Frame.prototype.copyTo === 'function' &&
    typeof Frame.prototype.allocationSize === 'function';
}
export async function readVideoFrame(video, size, Frame = globalThis.VideoFrame) {
  if (!supportsVideoFrame(Frame)) throw new Error('VideoFrame.copyTo に対応していません。');
  const frame = new Frame(video);
  try {
    const rect = frame.visibleRect;
    if (!rect || rect.width !== size.width || rect.height !== size.height ||
        frame.displayWidth !== size.width || frame.displayHeight !== size.height ||
        (frame.rotation || 0) !== 0 || frame.flip) {
      throw new Error('VideoFrameの寸法・向きが解析サイズと異なります（直接比較のため縮小・回転は未対応）。');
    }
    const native = frame.format;
    const packed = ['RGBA', 'RGBX', 'BGRA', 'BGRX'].includes(native);
    // Copy native packed RGB when possible, avoiding unsupported conversion options.
    const options = packed ? {} : { format: 'RGBA', colorSpace: 'srgb' };
    const length = size.width * size.height * 4;
    if (frame.allocationSize(options) !== length) throw new Error('RGBAの直接取得に対応していません。');
    const data = new Uint8ClampedArray(length);
    const layout = await frame.copyTo(data, options);
    if (layout.length !== 1 || layout[0].offset !== 0 || layout[0].stride !== size.width * 4) {
      throw new Error('予期しないVideoFrame画素配置です。');
    }
    for (let i=0;i<length;i+=4) {
      if (native === 'BGRA' || native === 'BGRX') [data[i],data[i+2]]=[data[i+2],data[i]];
      data[i+3]=255; // opaque camera video
    }
    const color = frame.colorSpace;
    const metadata = { nativeFormat: native || 'unknown', copyFormat: packed ? native : 'RGBA',
      colorSpace: [color?.primaries, color?.transfer, color?.matrix, color?.fullRange == null ? null : color.fullRange ? 'full' : 'limited'].filter(x=>x!=null).join(', ') || 'unknown' };
    return { data, width:size.width, height:size.height, metadata };
  } finally { frame.close(); }
}
