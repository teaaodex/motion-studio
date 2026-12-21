const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {execFileSync}=require('node:child_process');
const D=require('./direct-export.js');
const cam={x:0,y:0,z:1,rx:0,ry:0,rz:0,p:1000};
assert.equal(D.times(0,1,30,false).length,30);
assert.equal(D.times(.1,.2,29.97,false).length,3);
assert.equal(D.camera({keys:[{t:2,cam},{t:4,cam:{...cam,z:3}}],ease:'linear'},1).z,1);
assert.equal(D.camera({keys:[{t:2,cam},{t:4,cam:{...cam,z:3}}],ease:'linear'},3).z,2);
assert.equal(D.camera({keys:[{t:2,cam},{t:4,cam:{...cam,z:3}}],ease:'linear'},5).z,3);
const g=D.geometry(1920,1080,960,540,cam);
assert.equal(g.region.width,960);assert.equal(g.region.height,540);assert.equal(g.vertices.length,20);
assert(D.geometry(1920,1080,960,540,{...cam,z:8}).region.width<960);
assert(D.geometry(1920,1080,960,540,{...cam,x:10000}).empty);
assert(D.geometry(1920,1080,960,540,{...cam,rx:20,ry:10}).density>g.density);
(async()=>{
const zip=new D.PNGZip();await zip.add('frame_000000.png',new Blob(['hello']));await zip.add('frame_000001.png',new Blob(['world']));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'motion-direct-'));
try{
 const save=async(name,b)=>fs.writeFileSync(path.join(dir,name),Buffer.from(await b.arrayBuffer()));
 await save('frames.zip',zip.finish());
 execFileSync('python',['-c','import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; assert z.read("frame_000001.png")==b"world"',path.join(dir,'frames.zip')]);
 // Use real H.264 and VP8 bitstreams created by ffmpeg, then remux using our browser muxers.
 const ff=(args)=>execFileSync('ffmpeg',['-v','error','-y',...args]);
 const probe=(name)=>JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',path.join(dir,name)]));
 ff(['-f','lavfi','-i','color=c=blue:s=64x48:r=30','-frames:v','6','-c:v','libx264','-bf','0','-pix_fmt','yuv420p',path.join(dir,'input.mp4')]);
 const original=fs.readFileSync(path.join(dir,'input.mp4'));
 const locate=(tag)=>{const i=original.indexOf(Buffer.from(tag));assert(i>3);return original.subarray(i+4,i-4+original.readUInt32BE(i-4));};
 const packets=JSON.parse(execFileSync('ffprobe',['-v','error','-show_packets','-of','json',path.join(dir,'input.mp4')])).packets;
 const samples=packets.map(p=>({key:p.flags.includes('K'),data:original.subarray(+p.pos,+p.pos + +p.size)}));
 await save('output.mp4',D.mp4(samples,locate('avcC'),64,48,30));
 ff(['-f','lavfi','-i','color=c=red:s=64x48:r=30','-frames:v','6','-c:v','libvpx','-f','ivf',path.join(dir,'input.ivf')]);
 const ivf=fs.readFileSync(path.join(dir,'input.ivf'));let at=32;const vp=[];
 while(at<ivf.length){const n=ivf.readUInt32LE(at),data=ivf.subarray(at+12,at+12+n);vp.push({data,key:(data[0]&1)===0});at+=12+n;}
 await save('output.webm',D.webm(vp,'vp8',64,48,30));
 for(const name of ['output.mp4','output.webm']){const s=probe(name).streams[0];assert.equal(Number(s.nb_read_frames),6);assert.equal(s.width,64);assert.equal(s.height,48);ff(['-i',path.join(dir,name),'-f','null','-']);}
 console.log('Fixed frame schedule, camera, crop, ZIP CRC, MP4 and WebM real decoding: OK');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
