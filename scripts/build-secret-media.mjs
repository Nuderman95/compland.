import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

const root=process.cwd(), out=path.join(root,'dist'), assetDir=path.join(out,'images','gta6','secretos');
const keys=['map','photo','weaponImage','hdImage'];
const hosts=new Set(['i0.wp.com','media.gtaboom.com','alcasthq.com','meowdb.com','space4games.com','cdn.shopify.com','cdn.mos.cms.futurecdn.net','wantedkit.com','gta6-bulgaria.com']);
const html=await fs.readFile(path.join(root,'index.html'),'utf8');
const match=html.match(/<script id="secrets-script">[\s\S]*?const data=(\[[^\n]*?\]);/);
if(!match)throw new Error('Secret guide dataset not found');
const data=JSON.parse(match[1]);
const urls=[...new Set(data.flatMap(x=>keys.map(k=>x[k]).filter(Boolean)))];
await fs.rm(out,{recursive:true,force:true});await fs.mkdir(assetDir,{recursive:true});
const excluded=new Set(['dist','node_modules','scripts','package.json','package-lock.json','vercel.json','README.md']);
for(const e of await fs.readdir(root,{withFileTypes:true})){
 if(e.name.startsWith('.')||excluded.has(e.name)||e.isSymbolicLink())continue;
 await fs.cp(path.join(root,e.name),path.join(out,e.name),{recursive:true,force:true});
}
const cacheDir=path.join(root,'.vercel','cache','secret-media-v1');
await fs.mkdir(cacheDir,{recursive:true});
const manifest={};let done=0,failed=0,totalBytes=0;
const hash=x=>crypto.createHash('sha256').update(x).digest('hex').slice(0,24);
async function getBytes(raw){
 let url=new URL(raw);
 for(let i=0;i<4;i++){
  if(url.protocol!=='https:'||!hosts.has(url.hostname)||url.username||url.password)throw new Error('Unapproved image source');
  const res=await fetch(url,{signal:AbortSignal.timeout(11000),redirect:'manual',headers:{'User-Agent':'COMPland/1.0 (editorial image optimizer)','Accept':'image/webp,image/png,image/jpeg,image/*'}});
  if(res.status>=300&&res.status<400&&res.headers.get('location')){url=new URL(res.headers.get('location'),url);continue;}
  if(!res.ok)throw new Error('HTTP '+res.status);
  const len=Number(res.headers.get('content-length')||0);
  if(len>16*1024*1024)throw new Error('Image too large');
  const reader=res.body.getReader(), chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16*1024*1024){await reader.cancel();throw new Error('Image too large');}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
  return Buffer.concat(chunks);
 }
 throw new Error('Too many redirects');
}
async function optimize(url){
 const key=hash(url), cached=path.join(cacheDir,key+'.bin');
 let buf;try{buf=await fs.readFile(cached);await sharp(buf,{limitInputPixels:40000000}).metadata();}catch{buf=await getBytes(url);await sharp(buf,{limitInputPixels:40000000}).metadata();await fs.writeFile(cached,buf);}
 const meta=await sharp(buf,{limitInputPixels:40000000}).metadata();
 if(!meta.width||!meta.height)throw new Error('Invalid image dimensions');
 const natural=meta.orientation>=5&&meta.orientation<=8?meta.height:meta.width;
 const widths=[...new Set([Math.min(natural,400),Math.min(natural,800),Math.min(natural,1440)])];
 const entry={width:natural,variants:[]};const digest=hash(buf);
 for(const width of widths){
  const filename=digest+'-'+width+'.webp',file=path.join(assetDir,filename);
  const bytes=await sharp(buf,{limitInputPixels:40000000}).rotate().resize({width,withoutEnlargement:true}).webp({quality:width<=400?76:width<=800?82:87,effort:4}).toBuffer();
  await fs.writeFile(file,bytes);totalBytes+=bytes.length;
  entry.variants.push({w:width,url:'/images/gta6/secretos/'+filename});
 }
 manifest[url]=entry;done++;
}
let cursor=0;await Promise.all(Array.from({length:8},async()=>{while(cursor<urls.length){const url=urls[cursor++];try{await optimize(url);}catch(e){failed++;console.warn('Image unavailable:',url,e.message);}}}));
const serialized=JSON.stringify(manifest).replace(/</g,'\\u003c');
const marker='<script id="secrets-script">';
if(!html.includes(marker))throw new Error('Guide script marker missing');
await fs.writeFile(path.join(out,'index.html'),html.replace(marker,()=>'<script>window.COMPlandSecretMedia='+serialized+';</script>\n'+marker));
await fs.writeFile(path.join(assetDir,'manifest.json'),JSON.stringify({total:urls.length,optimized:done,failed,bytes:totalBytes,assets:manifest},null,2));
console.log('Secret guide media:',done+'/'+urls.length,'optimized;',failed,'source failures;',totalBytes,'bytes');
