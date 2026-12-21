// Direct export integration. The editor project and playback state are never modified.
const pcExportDialog = exportDialog;
let directJob = null;
function exportDialogTabs(){
  pcExportDialog();
  const pc=document.createElement("section"), direct=document.createElement("section");
  for(const node of [...bodyBox.childNodes])pc.append(node);
  const tabs=document.createElement("div");tabs.className="row";tabs.setAttribute("role","tablist");
  const nativeTab=btn("この端末で書き出し",()=>switchTab(true)),pcTab=btn("PCレンダリング",()=>switchTab(false));
  for(const b of [nativeTab,pcTab]){b.setAttribute("role","tab");tabs.append(b);}
  direct.innerHTML=`<div class="setting-card"><h3>フレーム単位の高画質書き出し</h3><small>プレビューの録画ではありません。指定FPSの全フレームを個別に生成します。</small>
  <div class="row"><label>形式<select id="directFormat"><option value="auto">動画（自動選択）</option><option value="mp4">MP4 / H.264</option><option value="webm">WebM / VP9・VP8</option><option value="zip">PNG連番（ZIP・可逆）</option><option value="png">現在フレーム PNG（可逆）</option><option value="recorder">WebM / MP4（簡易・リアルタイム）</option></select></label>
  <label>解像度<select id="directSize"><option value="project">プロジェクト設定</option><option value="720">短辺720px</option><option value="1080" selected>短辺1080px</option><option value="2160">短辺2160px / 4K相当</option></select></label>
  <label>FPS<select id="directFPS"><option value="project">プロジェクト設定</option><option value="24">24</option><option value="30" selected>30</option><option value="60">60</option></select></label></div>
  <div class="row"><label>範囲<select id="directRange"><option value="all">映像全体</option><option value="range">IN〜OUT</option></select></label>
  <label>動画品質<select id="directBitrate"><option value="auto">解像度・FPSに合わせる</option><option value="16">16 Mbps</option><option value="32">32 Mbps</option><option value="60">60 Mbps</option></select></label>
  <label>描画精度<select id="directSS"><option value="1">出力解像度に最適化</option><option value="1.5">1.5倍</option><option value="2">2倍（高負荷）</option></select></label></div>
  <label><input type="checkbox" id="directInteractive"> HTML操作の記録を反映（Beta）</label>
  <p id="directEstimate" role="status"></p><small id="directWarning"></small>
  <div class="row"><button id="directStart" class="primary">書き出し開始</button><button id="directCancel" disabled>中止</button></div>
  <progress id="directProgress" max="1" value="0" style="width:100%"></progress><p id="directStatus" role="status"></p><div id="directResult" class="row"></div>
  </div><small>再描画方式ではHTMLのCSS表現に一部制約があります。完全なブラウザ描画・特殊な映像形式はPCタブで利用してください。</small>`;
  direct.style.minWidth="0";direct.querySelectorAll("label").forEach(l=>{l.style.cssText="display:flex;flex-direction:column;flex:1;min-width:100px;gap:4px";});
  direct.querySelector('label:has(#directInteractive)').style.cssText="display:flex;align-items:center;gap:6px";
  const pcFoot=[...foot.children].filter(b=>b.textContent!=="閉じる");pcFoot.forEach(b=>b.remove());
  bodyBox.append(tabs,direct,pc);tabs.after(document.createElement("hr"));
  function switchTab(on){if(directJob)return;direct.hidden=!on;pc.hidden=on;nativeTab.classList.toggle("primary",on);pcTab.classList.toggle("primary",!on);
    nativeTab.setAttribute("aria-selected",String(on));pcTab.setAttribute("aria-selected",String(!on));for(const b of pcFoot)on?b.remove():foot.prepend(b);}
  switchTab(true);
  $("directInteractive").checked=!!extra.interaction;
  function options(){
    const p=copy(projectData()),format=$("directFormat").value,short=$("directSize").value;
    let w=p.output.width,h=p.output.height;
    if(short!=="project"){const f=+short/Math.min(w,h);w=Math.round(w*f/2)*2;h=Math.round(h*f/2)*2;}
    const fps=fpsExact($("directFPS").value==="project"?p.output.fps:+$("directFPS").value),single=format==="png";
    const [from,to]=single?[t,t]:$("directRange").value==="range"?bounds():[0,p.duration];
    const frames=DirectExport.times(from,to,fps,single),bit=$("directBitrate").value,bitrate=bit==="auto"?Math.max(4e6,Math.min(100e6,Math.round(w*h*fps*.17))):+bit*1e6;
    return {p,format,w,h,fps,frames,bitrate,ss:+$("directSS").value,interactive:$("directInteractive").checked};
  }
  function estimate(){try{const o=options(),video=["auto","mp4","webm","recorder"].includes(o.format);
    $("directEstimate").textContent=o.w+" × "+o.h+" · "+o.fps.toFixed(3).replace(/\.?0+$/,"")+" fps · "+o.frames.length+" フレーム"+(video?" · 約 "+Math.ceil(o.bitrate*o.frames.length/o.fps/8/1e6)+" MB（目安）":"");
    $("directWarning").textContent=o.format==="recorder"?"簡易録画は実時間依存のため、フレーム落ちやタイミングの誤差が発生する場合があります。":video&&typeof VideoEncoder==="undefined"?"このブラウザではWebCodecsが利用できません。PNG連番またはPCタブを選択してください。":o.interactive?"HTML操作はBetaです。任意のJavaScriptのタイマー・動画・Canvas等は完全には再現できません。":"PNGは圧縮による劣化なし。動画は指定ビットレートの非可逆圧縮です。";
    $("directRange").disabled=o.format==="png";$("directBitrate").disabled=!video;
  }catch(e){$("directEstimate").textContent=e.message;}}
  direct.addEventListener("change",estimate);estimate();
  $("directCancel").onclick=()=>{if(directJob)directJob.cancelled=true;};
  $("directStart").onclick=async()=>{
    if(directJob)return;
    let job={cancelled:false};directJob=job;const result=$("directResult"),status=$("directStatus"),progress=$("directProgress");
    const controls=[...direct.querySelectorAll("select,input,#directStart")];controls.forEach(x=>x.disabled=true);$("directCancel").disabled=false;
    result.replaceChildren();progress.value=0;
    try{const o=options();const out=await runDirectExport(o,job,(i,n,msg)=>{status.textContent=msg||i+" / "+n+" フレーム";progress.value=i/n;});
      if(job.cancelled)throw Error("中止しました");
      const name=(o.p.studio?.name||"motion").replace(/[\\/:*?"<>|]/g,"_")+"."+out.ext;
      const save=btn("保存",()=>download(out.blob,name),"primary");result.append(save);
      if(navigator.share&&typeof File!=="undefined"){const f=new File([out.blob],name,{type:out.blob.type});if(navigator.canShare?.({files:[f]}))result.append(btn("共有 / ファイルに保存",()=>navigator.share({files:[f]}).catch(e=>{if(e.name!=="AbortError")status.textContent=e.message;})));}
      status.textContent="書き出し完了 · "+(out.blob.size/1e6).toFixed(2)+" MB · "+o.frames.length+" フレーム";progress.value=1;
    }catch(e){status.textContent=job.cancelled?"中止しました":e.message;progress.value=0;}
    finally{directJob=null;controls.forEach(x=>x.disabled=false);$("directCancel").disabled=true;estimate();}
  };
}
exportDialog=exportDialogTabs;
const directDismiss=dismiss;
dismiss=function(fromBack=false){if(directJob){directJob.cancelled=true;if(fromBack)rearm();return;}return directDismiss(fromBack);};
function directCheck(job){if(job.cancelled)throw Error("中止しました");}
async function directFrame(docFrame,source){
  await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{docFrame.onload=null;reject(Error("書き出し用HTMLの読み込みがタイムアウトしました"));},15000);
    docFrame.onload=()=>{clearTimeout(timeout);docFrame.onload=null;resolve();};docFrame.srcdoc=source;});
  const doc=docFrame.contentDocument;if(!doc?.body)throw Error("書き出し用HTMLにアクセスできません");
  await deadline(doc.fonts.ready,10000,"フォント待機タイムアウト");
  if([...doc.fonts].some(f=>f.status==="error"))throw Error("読み込めないフォントがあります。フォントをHTMLに埋め込んでください");
  await deadline(Promise.all([...doc.images].map(i=>i.decode?.().catch(()=>{throw Error("未読込画像があります。素材をHTMLに埋め込んでください");}))),15000,"画像待機タイムアウト");
  for(const x of doc.querySelectorAll("[data-ms-scroll-y]"))x.scrollTo(+x.dataset.msScrollX,+x.dataset.msScrollY);
  // html2canvas does not implement the browser top layer. Materialize open dialogs.
  for(const x of doc.querySelectorAll("dialog[data-ms-dialog]")){x.setAttribute("open","");x.style.setProperty("z-index","2147483646","important");x.style.setProperty("position","fixed","important");if(!x.style.top)x.style.top="50%";if(!x.style.left)x.style.left="50%";if(!x.style.transform)x.style.transform="translate(-50%,-50%)";x.style.margin="0";}
  return doc;
}
function directSource(html){
  // No scripts or remote resources in the capture surface. The interactive bridge runs separately.
  const d=new DOMParser().parseFromString(html,"text/html");for(const n of d.querySelectorAll("script,iframe,object,embed,base,meta[http-equiv]"))n.remove();
  const p=d.createElement("meta");p.httpEquiv="Content-Security-Policy";p.content="default-src 'none'; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; media-src data:; base-uri 'none'; form-action 'none'";
  d.head.prepend(p);return "<!doctype html>"+d.documentElement.outerHTML;
}
async function runDirectExport(o,job,report){
  const {p,w,h,fps,frames,ss,interactive,format,bitrate}=o,video=["auto","mp4","webm"].includes(format),record=format==="recorder";
  if(!(w>=16&&h>=16&&w<=8192&&h<=8192&&w*h<=16777216))throw Error("出力寸法が端末向けの上限を超えています");
  if((video||record)&&(w%2||h%2))throw Error("動画の幅・高さは偶数にしてください");
  if(document.visibilityState==="hidden")throw Error("書き出し中はこの画面を表示してください");
  const sw=p.studio?.webW||960,sh=p.studio?.webH||540,mobile=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.maxTouchPoints>1&&/Mac/i.test(navigator.platform)),budget=mobile?160*1024*1024:512*1024*1024,pixels=mobile?12582912:33554432;
  if(video&&bitrate*frames.length/fps/8>budget*.8)throw Error("推定出力が端末のメモリ上限を超えます。IN〜OUTで分割してください");
  let spec,enc,projection,iframe,bridge,bridgeListener,rec,stream,recDone,recChunks=[],recBytes=0,recError,wake,visibility;
  const zip=format==="zip"?new DirectExport.PNGZip():null;
  let blob,cache;
  try{
    if(video){report(0,frames.length,"動画エンコーダーを確認しています…");spec=await DirectExport.codecFor(format,w,h,fps,bitrate);enc=DirectExport.encoder(spec,w,h,fps,budget);}
    projection=DirectExport.projector(w,h);
    if(w>projection.maxTexture||h>projection.maxTexture)throw Error("端末のGPUが指定解像度に対応していません");
    iframe=document.createElement("iframe");iframe.setAttribute("sandbox","allow-same-origin");iframe.style.cssText=`position:fixed;left:-${sw+100}px;top:0;width:${sw}px;height:${sh}px;border:0;pointer-events:none`;document.body.append(iframe);
    const parsed=new DOMParser().parseFromString(p.html,"text/html");
    const external=[...parsed.querySelectorAll('img[src],link[rel~="stylesheet"][href]')].filter(n=>! /^(data:|blob:|#)/i.test(n.getAttribute("src")||n.getAttribute("href")||""));
    if(external.length)throw Error("外部画像・CSSが "+external.length+" 件あります。HTMLに埋め込んでから書き出してください");
    let doc,prev="",eventIndex=0,pending,ready,bridgeError="";
    const events=interactive?(p.studio?.interaction?.events||[]):[];
    if(interactive){
      bridge=document.createElement("iframe");bridge.sandbox="allow-scripts";bridge.style.cssText=iframe.style.cssText;document.body.append(bridge);
      bridgeListener=e=>{if(e.source!==bridge.contentWindow||e.data?.motionInteraction!==1)return;const data=e.data;if(data.runtimeError||data.error){bridgeError=data.runtimeError||data.error;pending?.reject(Error(bridgeError));}if(data.ready)ready?.();if(data.snapshot&&pending){pending.resolve(data.snapshot);pending=null;}};
      addEventListener("message",bridgeListener);
      await deadline(new Promise(r=>{ready=r;bridge.srcdoc=interactionDocument(p.html);}),10000,"HTML操作の初期化タイムアウト");
    }else doc=await directFrame(iframe,directSource(p.html));
    visibility=()=>{if(document.hidden)job.cancelled=true;};document.addEventListener("visibilitychange",visibility);
    try{wake=await navigator.wakeLock?.request("screen");}catch{}
    if(record){if(!projection.canvas.captureStream||typeof MediaRecorder==="undefined")throw Error("簡易録画に非対応です");
      stream=projection.canvas.captureStream(fps);const mime=["video/webm;codecs=vp9","video/webm;codecs=vp8","video/mp4"].find(x=>MediaRecorder.isTypeSupported(x));if(!mime)throw Error("録画形式に非対応です");
      rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:bitrate});
      rec.ondataavailable=e=>{recBytes+=e.data.size;if(recBytes>budget){recError=Error("出力メモリ上限に達しました");job.cancelled=true;}else if(e.data.size)recChunks.push(e.data);};
      recDone=new Promise(resolve=>{rec.onstop=resolve;rec.onerror=e=>{recError=e.error||Error("録画エラー");resolve();};});
    }
    for(let i=0;i<frames.length;i++){
      directCheck(job);const time=frames[i];report(i,frames.length,"描画中 "+(i+1)+" / "+frames.length);
      if(interactive){
        if(bridgeError)throw Error("HTML操作: "+bridgeError);
        while(eventIndex<events.length&&events[eventIndex].time<=time+1e-8)bridge.contentWindow.postMessage({command:"apply",event:events[eventIndex++]},"*");
        const snap=await deadline(new Promise((resolve,reject)=>{pending={resolve,reject};bridge.contentWindow.postMessage({command:"snapshot"},"*");}),10000,"HTML操作のスナップショットがタイムアウトしました");
        if(snap!==prev){doc=await directFrame(iframe,directSource(snap));prev=snap;}
      }
      applyMotion(doc,p.tracks||[],time);applyActions(doc,p.actions||[],time);
      await Promise.resolve();directCheck(job);
      const g=DirectExport.geometry(w,h,sw,sh,DirectExport.camera(p,time));
      let source;
      if(!g.empty){
        const scale=Math.max(1,g.density*ss),r=g.region,tw=Math.ceil(r.width*scale),th=Math.ceil(r.height*scale);
        if(tw>projection.maxTexture||th>projection.maxTexture||tw*th>pixels)throw Error("フレーム "+(i+1)+": 高精細描画が端末のメモリ上限を超えます。精度・解像度を下げるかPCで書き出してください");
        const animations=doc.getAnimations?.()||[];
        const staticScene=!interactive&&!animations.length&&!(p.actions||[]).length&&!(p.tracks||[]).length;
        const key=[r.x,r.y,r.width,r.height].join(",");
        if(staticScene&&cache?.key===key&&cache.scale>=scale)source=cache.source;
        else{
          if(cache){cache.source.width=cache.source.height=1;cache=null;}
          // WAAPI effects do not survive DOM cloning. Freeze their evaluated styles on the clone.
          const marked=[], frozen=new Map();
          for(const a of animations){
            const target=a.effect?.target;if(!(target?.nodeType===1))continue;
            let entry=frozen.get(target);
            if(!entry){entry={id:String(frozen.size),old:target.getAttribute("data-ms-export-node"),styles:{}};frozen.set(target,entry);target.setAttribute("data-ms-export-node",entry.id);marked.push(target);}
            const computed=doc.defaultView.getComputedStyle(target);
            for(const k of a.effect.getKeyframes?.().flatMap(x=>Object.keys(x))||[]){
              if(["offset","computedOffset","easing","composite"].includes(k))continue;
              const prop=k.startsWith("--")?k:k.replace(/[A-Z]/g,c=>"-"+c.toLowerCase());entry.styles[prop]=computed.getPropertyValue(prop);
            }
          }
          try{
            source=await html2canvas(doc.documentElement,{scale,x:r.x,y:r.y,width:r.width,height:r.height,windowWidth:sw,windowHeight:sh,scrollX:0,scrollY:0,backgroundColor:"#fff",logging:false,imageTimeout:5000,removeContainer:true,
              onclone(clone){for(const entry of frozen.values()){const target=clone.querySelector('[data-ms-export-node="'+entry.id+'"]');if(!target)continue;target.style.setProperty("animation","none","important");target.style.setProperty("transition","none","important");for(const [k,v] of Object.entries(entry.styles))if(v)target.style.setProperty(k,v,"important");}}});
          }finally{for(const target of marked){const old=frozen.get(target).old;old===null?target.removeAttribute("data-ms-export-node"):target.setAttribute("data-ms-export-node",old);}}
          if(staticScene)cache={key,scale,source};
        }
      }
      directCheck(job);const c=projection.draw(source,g,sw,sh,p.bg,p.studio?.finish,video||record);if(source&&source!==cache?.source)source.width=source.height=1;
      if(video)await enc.add(c);
      else if(record){if(i===0)rec.start(1000);await new Promise(r=>setTimeout(r,1000/fps));}
      else{const png=await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error("PNG生成に失敗しました")),"image/png"));
        if(zip){if(zip.offset+png.size>budget)throw Error("PNG連番がメモリ上限に達しました。IN〜OUTで分割してください");await zip.add("frame_"+String(i).padStart(6,"0")+".png",png);}else blob=png;}
      report(i+1,frames.length);await new Promise(r=>setTimeout(r,0));
    }
    directCheck(job);report(frames.length,frames.length,"ファイルを組み立てています…");
    if(video){blob=await enc.finish();return {blob,ext:spec.format};}
    if(record){rec.stop();await recDone;if(recError)throw recError;blob=new Blob(recChunks,{type:rec.mimeType});return {blob,ext:rec.mimeType.includes("mp4")?"mp4":"webm"};}
    return {blob:zip?zip.finish():blob,ext:zip?"zip":"png"};
  }finally{
    if(rec&&rec.state!=="inactive")rec.stop();stream?.getTracks().forEach(x=>x.stop());enc?.close();if(cache)cache.source.width=cache.source.height=1;projection?.dispose();iframe?.remove();bridge?.remove();
    if(bridgeListener)removeEventListener("message",bridgeListener);if(visibility)document.removeEventListener("visibilitychange",visibility);try{await wake?.release();}catch{}
  }
}
