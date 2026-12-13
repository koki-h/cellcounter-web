// Deterministic evaluation inputs: known bright targets on grayscale backgrounds.
export const cases = [
  ['dark-high', 3, 70, 1, 0, 0, 2],
  ['dark-low', 3, 9, 1, 0, 0, 2],
  ['bright-high', 140, 70, 1, 0, 0, 2],
  ['bright-low', 180, 9, 1, 0, 0, 2],
  ['dark-texture', 2, 15, 1, 3, 0, 2],
  ['bright-texture', 180, 15, 1, 3, 0, 2],
  ['dark-noisy', 3, 12, 3, 2, 0, 2],
  ['bright-noisy', 180, 12, 3, 2, 0, 2],
  ['gradient-low', 140, 15, 1, 1, 20, 2],
  ['dense-low', 150, 12, 1, 2, 0, 12],
  ['dense-high', 120, 80, 2, 2, 0, 12],
  ['mixed-targets', 100, 12, 1, 2, 0, 6],
  ['blank-noise', 150, 0, 1, 2, 0, 0],
  ['blank-flat', 150, 0, 0, 0, 0, 0],
];
export const seeds = [17, 91, 307];
export const area = { areaMin: 240, areaMax: 9000 };
export function syntheticFrame([name, background, contrast, noise, texture, gradient, count], seed) {
  const width = 640, height = 480;
  let state = seed >>> 0;
  const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
  const targets = count === 2 ? [{x:140,y:180,r:19},{x:470,y:290,r:27}]
    : Array.from({length:count}, (_,i) => ({x:80+120*(i%5),y:75+125*Math.floor(i/5),r:18+3*(i%4)}));
  const data = new Uint8ClampedArray(width*height*4);
  // Correlated noise, plus independent bounded pixel noise and an illumination gradient.
  const phase = random() * 2 * Math.PI;
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const i = 4*(y*width+x);
    const target = targets.find(t => (x-t.x)**2+(y-t.y)**2 <= t.r**2);
    const signal = target ? contrast*(name==='mixed-targets' && targets.indexOf(target)%2 ? 5 : 1) : 0;
    const fine = noise*(random()+random()+random()+random()-2)*Math.sqrt(3);
    const coarse = texture*(Math.sin(x/9+phase)*Math.cos(y/11)+0.5*Math.sin((x+y)/19+phase));
    const value = Math.max(0, Math.min(255, Math.round(background + signal + fine + coarse + gradient*(x/(width-1)-0.5))));
    data[i]=data[i+1]=data[i+2]=value; data[i+3]=255;
  }
  return {width,height,data,targets,name,seed};
}
