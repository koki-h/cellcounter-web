// Generate lossless PNGs and a ground-truth manifest; no personal photos.
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { PNG } from 'pngjs';
import { cases,seeds,syntheticFrame,area } from './synthetic-frames.mjs';
const dir=resolve(process.argv[2]||'auto-evaluation-images');
await mkdir(dir,{recursive:true});
const manifest=[];
for(const c of cases)for(const seed of seeds){
  const f=syntheticFrame(c,seed),filename=f.name+'-'+seed+'.png';
  const png=new PNG({width:f.width,height:f.height});
  png.data=Buffer.from(f.data);
  await writeFile(join(dir,filename),PNG.sync.write(png));
  manifest.push({filename,expected:f.targets.length,targets:f.targets,area});
}
await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('Wrote '+manifest.length+' images to '+dir);
