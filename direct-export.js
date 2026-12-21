/* Motion Studio direct export — dependency-free container writers, fixed-clock camera and renderer. */
function makeDirectExport() {
  const bytes = (...a) => new Uint8Array(a);
  const str = s => new TextEncoder().encode(s);
  const u16 = n => bytes(n>>>8,n);
  const u32 = n => bytes(n>>>24,n>>>16,n>>>8,n);
  const le16 = n => bytes(n,n>>>8);
  const le32 = n => bytes(n,n>>>8,n>>>16,n>>>24);
  const zero = n => new Uint8Array(n);
  const len = a => a.reduce((n,b)=>n+b.byteLength,0);
  function join(...a) { const b=new Uint8Array(len(a));let i=0;for(const x of a){b.set(x,i);i+=x.length;}return b; }
  function box(type,...a){return join(u32(8+len(a)),str(type),...a);}
  function full(type,flags,...a){return box(type,u32(flags),...a);}
  const matrix = join(u32(65536),u32(0),u32(0),u32(0),u32(65536),u32(0),u32(0),u32(0),u32(0x40000000));
  function mp4(samples,config,w,h,fps){
    if(!config?.length||!samples.length||!samples[0].key)throw Error("H.264 の初期化情報がありません");
    const ftyp=box("ftyp",str("isom"),u32(512),str("isomiso2avc1mp41"));
    const size=samples.reduce((a,s)=>a+s.data.length,0);
    if(size+ftyp.length+8>=0xffffffff)throw Error("MP4の4GB制限に達しました");
    const durations=samples.map((_,i)=>Math.round((i+1)*1e6/fps)-Math.round(i*1e6/fps));
    const d=durations.reduce((a,b)=>a+b,0), runs=[];
    for(const x of durations){if(runs.length&&runs.at(-1)[1]===x)runs.at(-1)[0]++;else runs.push([1,x]);}
    const avc1=box("avc1",zero(6),u16(1),zero(16),u16(w),u16(h),u32(0x480000),u32(0x480000),u32(0),u16(1),zero(32),u16(24),u16(65535),box("avcC",config));
    const stbl=box("stbl",full("stsd",0,u32(1),avc1),
      full("stts",0,u32(runs.length),...runs.map(([n,x])=>join(u32(n),u32(x)))),
      full("stsc",0,u32(1),u32(1),u32(samples.length),u32(1)),
      full("stsz",0,u32(0),u32(samples.length),...samples.map(s=>u32(s.data.length))),
      full("stco",0,u32(1),u32(ftyp.length+8)),
      full("stss",0,u32(samples.filter(s=>s.key).length),...samples.flatMap((s,i)=>s.key?[u32(i+1)]:[])));
    const minf=box("minf",full("vmhd",1,zero(8)),box("dinf",full("dref",0,u32(1),full("url ",1))),stbl);
    const mdia=box("mdia",full("mdhd",0,zero(8),u32(1000000),u32(d),u16(0x55c4),u16(0)),full("hdlr",0,u32(0),str("vide"),zero(12),str("Video\0")),minf);
    const trak=box("trak",full("tkhd",7,zero(8),u32(1),u32(0),u32(d),zero(16),matrix,u32(w*65536),u32(h*65536)),mdia);
    const moov=box("moov",full("mvhd",0,zero(8),u32(1000000),u32(d),u32(65536),u16(256),zero(10),matrix,zero(24),u32(2)),trak);
    return new Blob([ftyp,u32(size+8),str("mdat"),...samples.map(s=>s.data),moov],{type:"video/mp4"});
  }
  function be(n){const a=[];do{a.unshift(n%256);n=Math.floor(n/256);}while(n);return bytes(...a);}
  function vint(n){for(let k=1;k<=8;k++)if(n<2**(7*k)-1){const a=zero(k);for(let i=k-1;i>=0;i--){a[i]=n%256;n=Math.floor(n/256);}a[0]|=1<<(8-k);return a;}throw Error("WebMサイズ超過");}
  const eb=(id,...a)=>join(be(id),vint(len(a)),...a);
  const ei=(id,n)=>eb(id,be(n));
  const es=(id,s)=>eb(id,str(s));
  function float(n){const a=zero(8);new DataView(a.buffer).setFloat64(0,n);return a;}
  function webm(samples,codec,w,h,fps){
    if(!samples.length||!samples[0].key)throw Error("WebMの先頭フレームがありません");
    const header=eb(0x1a45dfa3,ei(0x4286,1),ei(0x42f7,1),ei(0x42f2,4),ei(0x42f3,8),es(0x4282,"webm"),ei(0x4287,4),ei(0x4285,2));
    const info=eb(0x1549a966,ei(0x2ad7b1,100000),eb(0x4489,float(samples.length*10000/fps)),es(0x4d80,"Motion Studio"),es(0x5741,"Motion Studio"));
    const track=eb(0x1654ae6b,eb(0xae,ei(0xd7,1),ei(0x73c5,1),ei(0x83,1),es(0x86,codec.startsWith("vp09")?"V_VP9":"V_VP8"),ei(0x23e383,Math.round(1e9/fps)),eb(0xe0,ei(0xb0,w),ei(0xba,h))));
    const clusters=[];let start=0, blocks=[];
    function flush(){if(blocks.length){const head=ei(0xe7,start);const total=head.length+len(blocks);clusters.push(be(0x1f43b675),vint(total),head,...blocks);blocks=[];}}
    samples.forEach((s,i)=>{const tick=Math.round(i*10000/fps);if(!blocks.length||tick-start>30000||(s.key&&tick-start>10000)){flush();start=tick;}blocks.push(eb(0xa3,bytes(0x81),u16(tick-start),bytes(s.key?128:0),s.data));});flush();
    return new Blob([header,be(0x18538067),vint(info.length+track.length+len(clusters)),info,track,...clusters],{type:"video/webm"});
  }
  const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let k=0;k<8;k++)i=(i>>>1)^((i&1)?0xedb88320:0);return i>>>0;});
  function crc(a){let c=0xffffffff;for(const n of a)c=(c>>>8)^crcTable[(c^n)&255];return (c^0xffffffff)>>>0;}
  class PNGZip{
    constructor(){this.parts=[];this.central=[];this.offset=0;}
    async add(name,blob){const data=new Uint8Array(await blob.arrayBuffer()),n=str(name),c=crc(data),s=data.length;
      if(this.offset+s+100>0xffffffff||this.central.length>=65534)throw Error("ZIPの上限に達しました。範囲を分割してください");
      const common=join(le16(20),le16(0x800),le16(0),le16(0),le16(33),le32(c),le32(s),le32(s),le16(n.length),le16(0));
      const local=join(le32(0x04034b50),common,n);
      this.central.push(join(le32(0x02014b50),le16(20),common,le16(0),le16(0),le16(0),le32(0),le32(this.offset),n));
      this.parts.push(local,blob);this.offset+=local.length+s;
    }
    finish(){const c=len(this.central);return new Blob([...this.parts,...this.central,join(le32(0x06054b50),le16(0),le16(0),le16(this.central.length),le16(this.central.length),le32(c),le32(this.offset),le16(0))],{type:"application/zip"});}
  }
  function camera(p,time){
    const k=[...p.keys].sort((a,b)=>a.t-b.t);
    if(!k.length)return {...p.cam};
    if(time<=k[0].t)return {...k[0].cam};
    if(time>=k.at(-1).t)return {...k.at(-1).cam};
    let i=k.findIndex(x=>x.t>time),a=k[i-1],b=k[i],u=(time-a.t)/(b.t-a.t);
    if(p.ease==="smooth")u=u*u*(3-2*u);if(p.ease==="cinematic")u=u*u*u*(u*(6*u-15)+10);
    return Object.fromEntries(Object.keys(a.cam).map(x=>[x,a.cam[x]+(b.cam[x]-a.cam[x])*u]));
  }
  function times(from,to,fps,single){return single?[from]:Array.from({length:Math.max(1,Math.ceil((to-from)*fps-1e-8))},(_,i)=>from+i/fps);}
  function geometry(w,h,sw,sh,c){
    const base=Math.min(w/(sw+140),h/(sh+110)),r=k=>c[k]*Math.PI/180,rot=(a,b,k)=>[a*Math.cos(r(k))-b*Math.sin(r(k)),a*Math.sin(r(k))+b*Math.cos(r(k))];
    const corners=[],perspective=c.p*base;
    let density=0;
    for(const [u,v] of [[0,0],[1,0],[0,1],[1,1]]){
      let x=(u-.5)*sw,y=(v-.5)*sh,z=0;
      [x,y]=rot(x,y,"rz");[z,x]=rot(z,x,"ry");[y,z]=rot(y,z,"rx");
      x=x*base*c.z+c.x*base;y=y*base*c.z+c.y*base;z*=base*c.z;
      const q=1-z/perspective;
      if(q<=.005)throw Error("カメラが素材面を横切っています。遠近感または回転を調整してください");
      corners.push([2*x/w,-2*y/h,q,u,v]);
    }
    // Clip the source quadrilateral against the visible frustum in homogeneous coordinates.
    let poly=[corners[0],corners[1],corners[3],corners[2]];
    for(const f of [a=>a[2]+a[0],a=>a[2]-a[0],a=>a[2]+a[1],a=>a[2]-a[1]]){
      const next=[];for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],fa=f(a),fb=f(b);
        if(fa>=0)next.push(a);if((fa>=0)!==(fb>=0)){const t=fa/(fa-fb);next.push(a.map((x,j)=>x+(b[j]-x)*t));}}
      poly=next;
    }
    if(!poly.length)return {empty:true};
    const x=Math.max(0,Math.floor(Math.min(...poly.map(a=>a[3]))*sw)-2),y=Math.max(0,Math.floor(Math.min(...poly.map(a=>a[4]))*sh)-2);
    const right=Math.min(sw,Math.ceil(Math.max(...poly.map(a=>a[3]))*sw)+2),bottom=Math.min(sh,Math.ceil(Math.max(...poly.map(a=>a[4]))*sh)+2);
    const region={x,y,width:right-x,height:bottom-y},vertices=[];
    for(const [u,v] of [[0,0],[1,0],[0,1],[1,1]]){const a=(x+u*region.width)/sw,b=(y+v*region.height)/sh;
      vertices.push(...[0,1,2].map(j=>corners[0][j]+a*(corners[1][j]-corners[0][j])+b*(corners[2][j]-corners[0][j])),u,v);}
    density=base*c.z/Math.min(...poly.map(a=>a[2]))*(1+Math.max(w,h)/(2*perspective)*Math.max(Math.abs(Math.sin(r("rx"))),Math.abs(Math.sin(r("ry")))));
    return {vertices:new Float32Array(vertices),density,region};
  }
  function subregion(geometry, region){
    const full = geometry.region, a = geometry.vertices, vertices = [];
    for (const [u,v] of [[0,0],[1,0],[0,1],[1,1]]) {
      const x = (region.x + u * region.width - full.x) / full.width;
      const y = (region.y + v * region.height - full.y) / full.height;
      for(let j=0;j<3;j++) vertices.push(a[j] + x * (a[5+j]-a[j]) + y * (a[10+j]-a[j]));
      vertices.push(u,v);
    }
    return {region, vertices:new Float32Array(vertices)};
  }
  function tiles(region, scale, maxEdge, maxPixels){
    if (Math.ceil(region.width*scale)<=maxEdge && Math.ceil(region.height*scale)<=maxEdge
      && Math.ceil(region.width*scale)*Math.ceil(region.height*scale)<=maxPixels) return [region];
    const edge = Math.floor(Math.min(maxEdge,Math.sqrt(maxPixels))/scale)-5;
    if (edge < 8) throw Error("描画精度が端末のGPU上限を超えています");
    const parts = [];
    for(let y=0;y<region.height;y+=edge) for(let x=0;x<region.width;x+=edge) {
      const left=Math.max(0,x-2), top=Math.max(0,y-2);
      parts.push({x:region.x+left,y:region.y+top,width:Math.min(region.width,x+edge+2)-left,height:Math.min(region.height,y+edge+2)-top});
      if(parts.length>128) throw Error("必要な分割描画枚数が128を超えています");
    }
    return parts;
  }
  function projector(w,h){
    const c=document.createElement("canvas");c.width=w;c.height=h;
    const gl=c.getContext("webgl",{alpha:true,premultipliedAlpha:false,preserveDrawingBuffer:true,antialias:true});
    if(!gl)throw Error("WebGLが利用できません。PC書き出しを使用してください");
    if(gl.drawingBufferWidth!==w || gl.drawingBufferHeight!==h){
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      c.width=c.height=1;
      throw Error("GPUが指定サイズの描画バッファーを確保できません");
    }
    const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
    const p=gl.createProgram();
    gl.attachShader(p,shader(gl.VERTEX_SHADER,"attribute vec3 position;attribute vec2 uv;varying vec2 tex;void main(){gl_Position=vec4(position.xy,0.,position.z);tex=uv;}"));
    gl.attachShader(p,shader(gl.FRAGMENT_SHADER,"precision mediump float;varying vec2 tex;uniform sampler2D image;uniform vec2 dim;uniform vec4 region;uniform vec2 finish;void main(){vec2 d=abs(region.xy+tex*region.zw-dim*.5)-(dim*.5-12.);if(length(max(d,0.))>12.)discard;vec4 c=texture2D(image,tex);c.rgb*=finish.x;float lum=dot(c.rgb,vec3(.213,.715,.072));c.rgb=mix(vec3(lum),c.rgb,finish.y);gl_FragColor=c;}"));
    gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);const b=gl.createBuffer(),texture=gl.createTexture();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bindTexture(gl.TEXTURE_2D,texture);
    const attr=(n,size,off)=>{const a=gl.getAttribLocation(p,n);gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,size,gl.FLOAT,false,20,off);};attr("position",3,0);attr("uv",2,12);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    const output=document.createElement("canvas");output.width=w;output.height=h;const ctx=output.getContext("2d");
    function begin(){
      if(gl.isContextLost())throw Error("GPUコンテキストを失いました");
      gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    }
    function tile(src,g,sw,sh,finish){
      gl.bufferData(gl.ARRAY_BUFFER,g.vertices,gl.STREAM_DRAW);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src);
      const m=/brightness\(([\d.]+)%\) saturate\(([\d.]+)%\)/.exec(finish||"");
      gl.uniform2f(gl.getUniformLocation(p,"dim"),sw,sh);
      gl.uniform4f(gl.getUniformLocation(p,"region"),g.region.x,g.region.y,g.region.width,g.region.height);
      gl.uniform2f(gl.getUniformLocation(p,"finish"),m?+m[1]/100:1,m?+m[2]/100:1);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      if(gl.isContextLost() || gl.getError()!==gl.NO_ERROR)throw Error("GPU描画エラー");
    }
    function end(bg,opaque){
      ctx.clearRect(0,0,w,h);
      if(opaque){ctx.fillStyle="#000";ctx.fillRect(0,0,w,h);}
      ctx.fillStyle=bg||"#343e60";ctx.fillRect(0,0,w,h);ctx.drawImage(c,0,0);
      return output;
    }
    if (!ctx) { gl.getExtension("WEBGL_lose_context")?.loseContext(); throw Error("出力Canvasを確保できません"); }
    return {canvas:output,maxTexture:Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)),
      begin,tile,end,dispose(){gl.deleteTexture(texture);gl.deleteBuffer(b);gl.deleteProgram(p);gl.getExtension("WEBGL_lose_context")?.loseContext();c.width=c.height=1;output.width=output.height=1;}};
  }
  async function codecFor(format,w,h,fps,bitrate,observe){
    if(typeof VideoEncoder==="undefined"||typeof VideoFrame==="undefined")throw Error("WebCodecs非対応です。PNG連番かPC書き出しを使用してください");
    const level=w*h*fps>3840*2160*30?"34":w*h*fps>1920*1080*30?"33":"2a";
    const candidates=format==="mp4"?["avc1.6400"+level,"avc1.4200"+level]:format==="webm"?["vp09.00.51.08","vp8"]:["avc1.6400"+level,"avc1.4200"+level,"vp09.00.51.08","vp8"];
    for(const codec of candidates){const avc=codec.startsWith("avc");for(const hardwareAcceleration of ["prefer-hardware","no-preference"]){try{
      const config={codec,width:w,height:h,framerate:fps,bitrate,hardwareAcceleration,latencyMode:"realtime",...(avc?{avc:{format:"avc"}}:{})};
      const s=await VideoEncoder.isConfigSupported(config);observe?.({codec,hardwareAcceleration,status:s.supported?"supported":"unsupported"});if(s.supported)return {config:s.config,format:avc?"mp4":"webm"};
    }catch{observe?.({codec,hardwareAcceleration,status:"probe-error"});}}}throw Error("指定された解像度・FPSの動画エンコードに非対応です。PNG連番、解像度変更、またはPC書き出しを使用してください");
  }
  function encoder(spec,w,h,fps,budget){
    const samples=[];let config,error,used=0,index=0;
    const enc=new VideoEncoder({error:e=>error=e,output:(chunk,meta)=>{
      if(meta.decoderConfig?.description)config=new Uint8Array(meta.decoderConfig.description).slice();
      if(chunk.timestamp!==Math.round(samples.length*1e6/fps)){error=Error("エンコーダーがフレームを並べ替えたため安全に結合できません");return;}
      if((used+=chunk.byteLength)>budget){error=Error("端末用の出力メモリ上限に達しました。範囲を分割してください");return;}
      const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);samples.push({data,key:chunk.type==="key"});
    }});
    enc.configure(spec.config);
    return {async add(canvas){if(error)throw error;const timestamp=Math.round(index*1e6/fps),duration=Math.round((index+1)*1e6/fps)-timestamp;
      const f=new VideoFrame(canvas,{timestamp,duration});try{enc.encode(f,{keyFrame:index%Math.max(1,Math.round(fps*2))===0});index++;}finally{f.close();}
      if(enc.encodeQueueSize>=4)await enc.flush();if(error)throw error;
    },async finish(){await enc.flush();if(error)throw error;if(samples.length!==index)throw Error("フレーム不足が検出されました");return spec.format==="mp4"?mp4(samples,config,w,h,fps):webm(samples,spec.config.codec,w,h,fps);},close(){if(enc.state!=="closed")enc.close();}};
  }
  return {mp4,webm,PNGZip,camera,times,geometry,subregion,tiles,projector,codecFor,encoder};
}
const DirectExport = makeDirectExport();
if(typeof module!=="undefined")module.exports=DirectExport;
