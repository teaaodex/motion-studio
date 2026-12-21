// Direct export integration. The editor project and playback state are never modified.
const pcExportDialog = exportDialog;
let directJob = null;
let lastDirectDiagnostics = null;

function exportEnvironment() {
  const ua = navigator.userAgent || "";
  const ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Mac/i.test(ua));
  const browser = ua.match(/(EdgA?|EdgiOS|CriOS|FxiOS|SamsungBrowser|Firefox|Chrome|Version)\/(\d+)/);
  return {
    os:ios ? "iOS/iPadOS" : /Android/i.test(ua) ? "Android" : /Windows/i.test(ua) ? "Windows" : /Mac/i.test(ua) ? "macOS" : /Linux/i.test(ua) ? "Linux" : "unknown",
    browser:browser?.[1] === "Version" ? "Safari" : browser?.[1] || "unknown",
    browserMajor:browser ? Number(browser[2]) : null,
    fileOrigin:location.protocol === "file:",
    secureContext:globalThis.isSecureContext === true,
    visibility:document.visibilityState,
    capabilities:{
      videoEncoder:typeof VideoEncoder === "function",
      videoFrame:typeof VideoFrame === "function",
      mediaRecorder:typeof MediaRecorder === "function",
      worker:typeof Worker === "function",
      imageBitmap:typeof createImageBitmap === "function",
      indexedDB:typeof indexedDB !== "undefined",
      wakeLock:!!navigator.wakeLock
    }
  };
}

function exportResourceCounts(doc) {
  const images = [...(doc.images || [])];
  const fonts = [...(doc.fonts || [])];
  return {
    readyState:doc.readyState || null,
    bodyNodes:doc.body?.childNodes?.length ?? null,
    images:images.length,
    pendingImages:images.filter(image => !image.complete).length,
    unavailableImages:images.filter(image => image.complete && !image.naturalWidth).length,
    fonts:fonts.length,
    loadingFonts:fonts.filter(font => font.status === "loading").length,
    failedFonts:fonts.filter(font => font.status === "error").length
  };
}

function setExportSettings(job, options) {
  job.context.settings = {
    format:options.format,width:options.w,height:options.h,fps:options.fps,
    ss:options.ss,interactive:options.interactive,bitrate:options.bitrate,
    firstTime:options.frames[0],lastTime:options.frames.at(-1)
  };
}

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
  <label>処理方式<select id="directMode"><option value="stable">安定優先（途中保存）</option><option value="fast">高速優先</option></select></label>
  <label><input type="checkbox" id="directInteractive"> HTML操作の記録を反映（Beta）</label>
  <p id="directEstimate" role="status"></p><small id="directWarning"></small>
  <div class="row"><button id="directStart" class="primary">書き出し開始</button><button id="directResume" hidden>前回の続き</button><button id="directPause" disabled>一時停止</button><button id="directCancel" disabled>中止</button></div>
  <progress id="directProgress" max="1" value="0" style="width:100%"></progress><p id="directStatus" role="status"></p><div id="directResult" class="row"></div>
  <div class="row"><button id="directDiagnostics" disabled>診断ログを保存</button>
  <small>書き出し中にも保存できます。素材・プロジェクト名・URLは含めません。</small></div>
  </div><small>再描画方式ではHTMLのCSS表現に一部制約があります。完全なブラウザ描画・特殊な映像形式はPCタブで利用してください。</small>`;
  direct.style.minWidth="0";direct.querySelectorAll("label").forEach(l=>{l.style.cssText="display:flex;flex-direction:column;flex:1;min-width:100px;gap:4px";});
  direct.querySelector('label:has(#directInteractive)').style.cssText="display:flex;align-items:center;gap:6px";
  const pcFoot=[...foot.children].filter(b=>b.textContent!=="閉じる");pcFoot.forEach(b=>b.remove());
  bodyBox.append(tabs,direct,pc);tabs.after(document.createElement("hr"));
  function switchTab(on){if(directJob)return;direct.hidden=!on;pc.hidden=on;nativeTab.classList.toggle("primary",on);pcTab.classList.toggle("primary",!on);
    nativeTab.setAttribute("aria-selected",String(on));pcTab.setAttribute("aria-selected",String(!on));for(const b of pcFoot)on?b.remove():foot.prepend(b);}
  switchTab(true);
  $("directInteractive").checked=!!extra.interaction;
  const checkpointKey = "project:" + active;
  const resumeButton = $("directResume");
  const diagnosticButton = $("directDiagnostics");
  const appVersion = document.querySelector("[data-studio-version]")?.textContent?.trim() || null;
  diagnosticButton.disabled = !lastDirectDiagnostics;
  diagnosticButton.onclick = () => {
    const data = directJob?.diagnostics(appVersion) || lastDirectDiagnostics;
    if (data) download(new Blob([JSON.stringify(data,null,2)], {type:"application/json"}),"motion-export-log.json");
  };
  async function refreshCheckpoint() {
    let db;
    try {
      db = await deadline(openExportCheckpoints(), 4000, "一時保存の確認がタイムアウトしました");
      const saved = await deadline(exportTransaction(db, "readonly", store => store.get(checkpointKey)), 4000, "確認タイムアウト");
      if (resumeButton.isConnected && !directJob) {
        resumeButton.hidden = !saved?.count;
        resumeButton.textContent = saved?.count ? "前回の続き（" + saved.count + "フレーム保存済み）" : "前回の続き";
      }
    } catch {} finally { db?.close(); }
  }
  refreshCheckpoint();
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
  $("directCancel").onclick = () => directJob?.stop("中止しました","cancel-button");
  $("directPause").onclick = () => directJob?.stop("一時停止しました","pause-button");
  $("directStart").onclick = () => start(false);
  resumeButton.onclick = () => start(true);
  async function start(resume) {
    if (directJob) return;
    let requested;
    try { requested = options(); }
    catch (error) { $("directStatus").textContent = error.message; return; }
    const result = $("directResult"), status = $("directStatus"), progress = $("directProgress");
    const job = new ExportJob((i,n,msg) => {
      status.textContent = msg || i + " / " + n + " フレーム";
      progress.value = i / n;
    }, requested.frames.length);
    directJob = job;
    diagnosticButton.disabled = false;
    job.context.environment = exportEnvironment();
    job.context.mode = {selected:$("directMode").value, resume};
    setExportSettings(job,requested);
    const controls = [...direct.querySelectorAll("select,input,#directStart,#directResume")];
    controls.forEach(control => control.disabled = true);
    $("directCancel").disabled = false;
    result.replaceChildren();
    progress.value = 0;
    let db, checkpoint, output;
    let selected = requested;
    const resumable = resume || ($("directMode").value === "stable" && !["recorder","png"].includes(requested.format));
    async function execute() {
      if (resumable) {
        try {
          db = await job.step("一時保存領域の確認", null, 5000, openExportCheckpoints, value => value.close());
        } catch (error) {
          job.check();
          if (resume) throw error;
          job.note("一時保存", null, "unavailable");
          status.textContent = "一時保存を利用できないため、この書き出しは再開できません";
        }
        if (db) {
          let saved = await job.step("前回の書き出し確認", null, 5000,
            () => exportTransaction(db, "readonly", store => store.get(checkpointKey), job.signal));
          if (resume) {
            if (!saved) throw Error("再開できるデータがありません");
            selected = saved.options;
            job.frames = selected.frames.length;
            setExportSettings(job,selected);
          } else {
            if (saved?.count && !confirm("前回の一時保存を削除して、新しく書き出しますか？")) {
              throw Error("一時保存を保持しました。「前回の続き」から再開できます");
            }
            if (saved) await job.step("前回の一時保存を削除", null, 10000, () => removeExportCheckpoint(db, checkpointKey, saved.id));
            saved = {id:Date.now() + "-" + Math.random().toString(36).slice(2), count:0, bytes:0, options:selected};
          }
          checkpoint = exportCheckpoint(db, checkpointKey, saved, job.signal);
          $("directPause").disabled = false;
          job.context.checkpoint = {available:true,initialFrames:saved.count};
          try {
            const capacity = await job.step("保存容量の確認",null,3000,() => navigator.storage?.estimate?.());
            if (Number.isFinite(capacity?.quota) && Number.isFinite(capacity?.usage)) {
              const availableMiB = Math.max(0,(capacity.quota-capacity.usage)/1048576);
              job.context.checkpoint.freeMibBucket = 2**Math.floor(Math.log2(Math.max(1,availableMiB)));
            }
            if (capacity?.quota && capacity.quota <= capacity.usage) throw Error("一時保存領域に空きがありません");
          } catch (error) {
            job.check();
            if (/空きがありません/.test(error.message)) throw error;
          }
        }
      }
      output = await runDirectExport(selected, job, job.report, checkpoint);
      job.check();

    }
    try {
      if (resumable && navigator.locks?.request) {
        await navigator.locks.request("motion-export-" + checkpointKey, {ifAvailable:true}, lock => {
          if (!lock) throw Error("同じプロジェクトを書き出している別のタブを閉じてください");
          return execute();
        });
      } else await execute();
      const name = (selected.p.studio?.name || "motion").replace(/[\\/:*?"<>|]/g, "_") + "." + output.ext;
      result.append(btn("保存", () => download(output.blob, name), "primary"));
      if (navigator.share && typeof File !== "undefined") {
        const file = new File([output.blob], name, {type:output.blob.type});
        try {
          if (navigator.canShare?.({files:[file]})) result.append(btn("共有 / ファイルに保存", () => navigator.share({files:[file]}).catch(error => {
            if (error.name !== "AbortError") status.textContent = error.message;
          })));
        } catch {}
      }
      if (checkpoint) result.append(btn("一時データを削除", async event => {
        const button = event.currentTarget;
        const storage = await deadline(openExportCheckpoints(),5000,"一時保存領域が応答しません");
        try {
          await deadline(removeExportCheckpoint(storage,checkpointKey,checkpoint.manifest.id),10000,"一時データの削除がタイムアウトしました");
          button?.remove();
          refreshCheckpoint();
        } finally { storage.close(); }
      }));
      status.textContent = "書き出し完了 · " + (output.blob.size / 1e6).toFixed(2) + " MB"
        + (selected.format === "recorder" ? "（簡易録画）" : " · " + selected.frames.length + " フレーム")
        + (resumable && !checkpoint ? "（途中保存なし）" : "");
      progress.value = 1;
      job.outcome = "success";
      job.context.output = {format:output.ext,bytes:output.blob.size};
    } catch (error) {
      status.textContent = (job.cancelled ? job.signal.reason.message : error.message)
        + (checkpoint?.manifest.count ? " · " + checkpoint.manifest.count + "フレーム保存済み" : "");
      job.outcome = job.cancelled ? "cancelled" : "failed";
      job.context.error = {
        type:exportDiagnosticType(error),
        signature:exportDiagnosticMessage(error?.message)
      };
    } finally {
      db?.close();
      lastDirectDiagnostics = job.diagnostics(appVersion);
      directJob = null;
      controls.forEach(control => control.disabled = false);
      $("directCancel").disabled = true;
      $("directPause").disabled = true;
      estimate();
      refreshCheckpoint();
    }
  }
}
exportDialog=exportDialogTabs;
const directDismiss=dismiss;
dismiss=function(fromBack=false){
  if (directJob) {
    directJob.note("書き出し画面",null,fromBack ? "back-ignored" : "dismiss-ignored");
    if (fromBack) rearm();
    return;
  }
  return directDismiss(fromBack);
};
function directCheck(job){if(job.cancelled)throw Error("中止しました");}
// Called by the bundled html2canvas build. Load events can fire before handlers
// are installed on nested iframes, especially for an empty srcdoc.
function MotionCaptureWait(operation, stage, capture) {
  return capture ? capture(stage, operation) : deadline(Promise.resolve().then(operation),8000,stage + "の待機がタイムアウトしました");
}

function MotionCaptureCloneReady(frame, root, capture) {
  return MotionCaptureWait(signal => new Promise((resolve,reject) => {
    let timer;
    const expires = Date.now()+8000;
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort",stop);
    };
    const stop = () => { cleanup(); reject(signal?.reason || Error("クローンの待機を中止しました")); };
    function probe() {
      if (signal?.aborted) { stop(); return; }
      if (Date.now() >= expires) { cleanup(); reject(Error("クローンのDOMが準備できません")); return; }
      if (!frame.isConnected) { cleanup(); reject(Error("描画用クローンが取り外されました")); return; }
      const doc = frame.contentDocument;
      capture?.observe?.(doc,doc?.documentElement === root);
      if (doc?.documentElement === root && doc.body && doc.readyState !== "loading") {
        cleanup();
        resolve(frame);
      } else timer = setTimeout(probe,25);
    }
    signal?.addEventListener("abort",stop,{once:true});
    // html2canvas writes and adopts the clone synchronously after calling this helper.
    timer = setTimeout(probe,0);
  }),"クローンのDOM",capture);
}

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
// html2canvas 1.4 reads browser-computed colors during cloning and parsing.
const colorProperties = new Set([
  "color","background-color","background-image","box-shadow","text-shadow",
  "border-top-color","border-right-color","border-bottom-color","border-left-color",
  "outline-color","text-decoration-color","-webkit-text-stroke-color","fill","stroke","stop-color"
]);

function exportColorAdapter(doc) {
  const context = doc.createElement("canvas").getContext("2d",{willReadFrequently:true});
  if (!context) throw Error("色変換用Canvasを作れません");
  const converted = new Map();
  function normalize(value) {
    const matcher = /\b(?:oklch|oklab|lch|lab|hwb|color|color-mix|light-dark)\(|url\(|"|'/gi;
    let result = "", copied = 0, match;
    while ((match = matcher.exec(value))) {
      const token = match[0];
      let end = matcher.lastIndex, depth = 1, quote = "";
      if (token === '"' || token === "'") {
        while (end < value.length) {
          const c = value[end++];
          if (c === "\\") end++;
          else if (c === token) break;
        }
        matcher.lastIndex = end;
        continue;
      }
      while (end < value.length && depth) {
        const c = value[end++];
        if (c === "\\") { end++; continue; }
        if (quote) { if (c === quote) quote = ""; continue; }
        if (c === '"' || c === "'") quote = c;
        else if (c === "(") depth++;
        else if (c === ")") depth--;
      }
      matcher.lastIndex = end;
      if (depth || /^url\(/i.test(token)) continue;
      const color = value.slice(match.index,end);
      if (!converted.has(color)) {
        // Two sentinels distinguish a rejected assignment from a valid matching color.
        context.fillStyle = "#012345"; context.fillStyle = color;
        const first = context.fillStyle;
        context.fillStyle = "#fedcba"; context.fillStyle = color;
        if (first === context.fillStyle) {
          context.clearRect(0,0,1,1);
          context.fillRect(0,0,1,1);
          const [r,g,b,a] = context.getImageData(0,0,1,1).data;
          converted.set(color,"rgba(" + [r,g,b,a/255].join(",") + ")");
        } else converted.set(color,color);
      }
      result += value.slice(copied,match.index) + converted.get(color);
      copied = end;
    }
    return result + value.slice(copied);
  }
  const changes = [];
  const pseudoRules = [];
  const marker = "data-ms-capture-color-" + Math.random().toString(36).slice(2);
  const marked = [];
  let style;
  function read(computed) {
    const values = [];
    for (const key of colorProperties) {
      const value = computed.getPropertyValue(key);
      if (!value || value.indexOf("(") < 0) continue;
      const next = normalize(value);
      if (next !== value) values.push([key,next]);
    }
    return values;
  }
  for (const node of doc.querySelectorAll("*")) {
    if (!node.style || node.matches("style,script,head,meta,link,title")) continue;
    const values = read(doc.defaultView.getComputedStyle(node));
    if (values.length) changes.push([node,values,node.getAttribute("style")]);
    for (const pseudo of ["::before","::after"]) {
      const computed = doc.defaultView.getComputedStyle(node,pseudo);
      if (!computed.content || ["none","normal"].includes(computed.content)) continue;
      const values = read(computed);
      if (values.length) pseudoRules.push([node,pseudo,values]);
    }
  }
  function restore() {
    style?.remove();
    for (const node of marked) node.removeAttribute(marker);
    for (const [node,,original] of changes) {
      if (original === null) node.removeAttribute("style");
      else node.setAttribute("style",original);
    }
    context.canvas.width = context.canvas.height = 1;
  }
  try {
    for (const [node,values] of changes) {
      for (const [key,value] of values) node.style.setProperty(key,value,"important");
    }
    if (pseudoRules.length) {
      style = doc.createElement("style");
      style.textContent = pseudoRules.map(([node,pseudo,values]) => {
        if (!node.hasAttribute(marker)) {
          node.setAttribute(marker,String(marked.length));
          marked.push(node);
        }
        const selector = "[" + marker + '="' + node.getAttribute(marker) + '"]';
        return selector.repeat(8) + pseudo + "{" + values.map(([key,value]) => key + ":" + value + "!important").join(";") + "}";
      }).join("\n");
      doc.head.append(style);
    }
    return {normalize,restore};
  } catch (error) { restore(); throw error; }
}

async function runDirectExport(o,job,report,checkpoint){
  // Browser regression callers may provide only a progress callback.
  if (!(job instanceof ExportJob)) {
    const original = job;
    job = new ExportJob(report, o.frames.length);
    if (original.cancelled) job.stop();
  }
  const {p,w,h,fps,frames,ss,interactive,format,bitrate}=o,video=["auto","mp4","webm"].includes(format),record=format==="recorder";
  if(!(w>=16&&h>=16&&w<=8192&&h<=8192&&w*h<=16777216))throw Error("出力寸法が端末向けの上限を超えています");
  if((video||record)&&(w%2||h%2))throw Error("動画の幅・高さは偶数にしてください");
  if(document.visibilityState==="hidden")throw Error("書き出し中はこの画面を表示してください");
  const sw=p.studio?.webW||960,sh=p.studio?.webH||540,mobile=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.maxTouchPoints>1&&/Mac/i.test(navigator.platform)),budget=mobile?160*1024*1024:512*1024*1024,pixels=mobile?12582912:33554432;
  if(video&&bitrate*frames.length/fps/8>budget*.8)throw Error("推定出力が端末のメモリ上限を超えます。IN〜OUTで分割してください");
  let spec,enc,worker,projection,iframe,bridge,bridgeListener,rec,stream,recDone,recChunks=[],recBytes=0,recError,wake,visibility;
  const savedCount = checkpoint?.manifest.count || 0;
  job.saved = job.done = savedCount;
  const step = (stage,index,ms,operation,dispose) => job.step(stage,index === null ? null : index+1,ms,operation,dispose);
  const releaseCanvas = canvas => { if (canvas) canvas.width = canvas.height = 1; };
  let zip, zipBytes = 0;
  let blob,cache;
  let compatibleColors = false, smallTiles = false;
  try{
    visibility = () => { job.note("画面表示",null,document.hidden ? "hidden" : "visible");
      if (document.hidden) job.stop("画面が切り替わったため停止しました","visibility-hidden"); };
    document.addEventListener("visibilitychange", visibility);
    // A wake lock is optional. A browser that never resolves it cannot block export.
    try {
      Promise.resolve(navigator.wakeLock?.request("screen")).then(lock => {
        if (!visibility || job.cancelled) return lock?.release();
        wake = lock;
      }).catch(() => {});
    } catch {}
    if (video) {
      spec = await step("動画形式の確認",null,15000,() => DirectExport.codecFor(format,w,h,fps,bitrate,probe => {
        job.note("コーデック候補",null,probe.status,null,{codec:probe.codec,acceleration:probe.hardwareAcceleration});
      }));
      job.context.codec = {name:spec.config.codec,container:spec.format,acceleration:spec.config.hardwareAcceleration};
      await step("エンコーダー試験",null,20000,async signal => {
        const test = DirectExport.encoder(spec,w,h,fps,budget);
        const close = () => test.close();
        signal.addEventListener("abort",close,{once:true});
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        try {
          canvas.getContext("2d").fillRect(0,0,w,h);
          await test.add(canvas);
          await test.finish();
        } finally { signal.removeEventListener("abort",close); close(); releaseCanvas(canvas); }
      });
    }
    if ((video || format === "zip") && typeof Worker === "function") {
      try {
        worker = createExportWorker();
        await step("書き出しWorkerの起動",null,5000,() => video ? worker.send("video",[spec,w,h,fps,budget]) : worker.send("zip"));
      } catch (error) {
        worker?.close();
        worker = null;
        job.check();
        job.note("書き出しWorker",null,"main-thread-fallback");
      }
    }
    job.context.encoding = {worker:!!worker};
    if (!worker && video) enc = DirectExport.encoder(spec,w,h,fps,budget);
    if (!worker && format === "zip") zip = new DirectExport.PNGZip();
    projection = DirectExport.projector(w,h);
    job.context.gpu = {maxTexture:projection.maxTexture,sourcePixelBudget:pixels,encodedByteBudget:budget};
    if(w>projection.maxTexture||h>projection.maxTexture)throw Error("端末のGPUが指定解像度に対応していません");
    const frameStyle = `position:fixed;left:0;top:0;width:${sw}px;height:${sh}px;border:0;opacity:0;pointer-events:none`;
    function captureFrame() {
      iframe = document.createElement("iframe");
      iframe.setAttribute("sandbox","allow-same-origin");
      iframe.setAttribute("aria-hidden","true");
      iframe.tabIndex = -1;
      iframe.style.cssText = frameStyle;
      document.body.append(iframe);
    }
    captureFrame();
    // Validate geometry before any lengthy rendering or checkpoint writes.
    for (const time of frames) DirectExport.geometry(w,h,sw,sh,DirectExport.camera(p,time));
    const parsed=new DOMParser().parseFromString(p.html,"text/html");
    const external=[...parsed.querySelectorAll('img[src],link[rel~="stylesheet"][href]')].filter(n=>! /^(data:|blob:|#)/i.test(n.getAttribute("src")||n.getAttribute("href")||""));
    job.context.assets = {
      sourceWidth:sw,sourceHeight:sh,htmlBytes:new Blob([p.html]).size,
      elements:parsed.querySelectorAll("*").length,externalResources:external.length,
      tracks:p.tracks?.length || 0,actions:p.actions?.length || 0
    };
    if(external.length)throw Error("外部画像・CSSが "+external.length+" 件あります。HTMLに埋め込んでから書き出してください");
    let doc,prev=directSource(p.html),eventIndex=0,pending,ready,bridgeError="";
    const events=interactive?(p.studio?.interaction?.events||[]):[];
    if(interactive){
      bridge=document.createElement("iframe");bridge.sandbox="allow-scripts";bridge.style.cssText=iframe.style.cssText;document.body.append(bridge);
      bridgeListener=e=>{if(e.source!==bridge.contentWindow||e.data?.motionInteraction!==1)return;const data=e.data;if(data.runtimeError||data.error){bridgeError=data.runtimeError||data.error;pending?.reject(Error(bridgeError));}if(data.ready)ready?.();if(data.snapshot&&pending){pending.resolve(data.snapshot);pending=null;}};
      addEventListener("message",bridgeListener);
      await step("HTML操作の初期化",null,10000,() => new Promise(r=>{ready=r;bridge.srcdoc=interactionDocument(p.html);}));
    } else if (savedCount < frames.length) {
      doc = await step("HTMLと素材の読み込み",null,40000,() => directFrame(iframe,prev));
    }
    if(record){if(!projection.canvas.captureStream||typeof MediaRecorder==="undefined")throw Error("簡易録画に非対応です");
      stream=projection.canvas.captureStream(fps);const mime=["video/webm;codecs=vp9","video/webm;codecs=vp8","video/mp4"].find(x=>MediaRecorder.isTypeSupported(x));if(!mime)throw Error("録画形式に非対応です");
      rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:bitrate});
      rec.ondataavailable=e=>{recBytes+=e.data.size;if(recBytes>budget){recError=Error("出力メモリ上限に達しました");job.stop(recError.message);}else if(e.data.size)recChunks.push(e.data);};
      recDone=new Promise(resolve=>{rec.onstop=resolve;rec.onerror=e=>{recError=e.error||Error("録画エラー");resolve();};});
    }
    async function encodeFrame(canvas, index) {
      await step("動画エンコード",index,30000,() => {
        if (!worker) return enc.add(canvas);
        const frame = new VideoFrame(canvas, {timestamp:Math.round(index * 1e6 / fps)});
        return worker.send("encode",[frame],[frame]).finally(() => frame.close());
      });
    }
    async function appendPng(png, index) {
      if (zipBytes + png.size > budget) throw Error("PNG連番が出力上限に達しました。IN〜OUTで分割してください");
      const name = "frame_" + String(index).padStart(6,"0") + ".png";
      zipBytes = await step("PNG連番に追加",index,30000,async () => {
        if (worker) return worker.send("append",[name,png]);
        await zip.add(name,png);
        return zip.offset;
      });
    }
    async function renderFrame(i) {
      const time=frames[i];
      job.show("アニメーション評価",i+1);
      applyMotion(doc,p.tracks||[],time);applyActions(doc,p.actions||[],time);
      await Promise.resolve();directCheck(job);
      const g=DirectExport.geometry(w,h,sw,sh,DirectExport.camera(p,time));
      projection.begin();
      if (g.empty) return projection.end(p.bg,video||record);
      const scale = Math.max(1,g.density*ss);
      const regions = DirectExport.tiles(g.region,scale,projection.maxTexture,smallTiles ? Math.min(pixels,1024 * 1024) : pixels);
      job.context.render = {frame:i+1,scale:Math.round(scale*1000)/1000,
        sourceWidth:g.region.width,sourceHeight:g.region.height,tileCount:regions.length,compatibleColors,
        resources:exportResourceCounts(doc)};
      for (const r of regions) {
        let source;
        const animations=doc.getAnimations?.()||[];
        const staticScene=regions.length===1&&!interactive&&!animations.length&&!(p.actions||[]).length&&!(p.tracks||[]).length;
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
          let colors;
          try{
            if (compatibleColors) colors = exportColorAdapter(doc);
            source=await step("HTMLの描画",i,60000,signal => {
              const capture = (stage,operation) => step(stage,i,8000,stageSignal => {
                if (signal.aborted) throw signal.reason;
                return operation(stageSignal);
              });
              let lastObservation = 0;
              capture.observe = (clone,adopted) => {
                const now = Date.now();
                if (now-lastObservation < 200 && job.context.clone?.adopted === adopted && job.context.clone?.readyState === clone?.readyState) return;
                lastObservation = now;
                job.context.clone = {frame:i+1,adopted,...(clone ? exportResourceCounts(clone) : {})};
              };
              return html2canvas(doc.documentElement,{motionCapture:capture,scale,x:r.x,y:r.y,width:r.width,height:r.height,windowWidth:sw,windowHeight:sh,scrollX:0,scrollY:0,backgroundColor:"#fff",logging:false,imageTimeout:5000,removeContainer:true,
              onclone(clone){capture.observe(clone,true);job.show("クローンの描画",i+1);job.note("クローンの描画",i+1,"start");for(const entry of frozen.values()){const target=clone.querySelector('[data-ms-export-node="'+entry.id+'"]');if(!target)continue;target.style.setProperty("animation","none","important");target.style.setProperty("transition","none","important");for(const [k,v] of Object.entries(entry.styles))if(v)target.style.setProperty(k,colors?.normalize(v) ?? v,"important");}}});
            },releaseCanvas);
          } catch (cause) {
            const error = Error(cause?.message || String(cause), {cause});
            error.code = "EXPORT_CAPTURE";
            throw error;
          } finally {
            colors?.restore();
            for(const target of marked){const old=frozen.get(target).old;old===null?target.removeAttribute("data-ms-export-node"):target.setAttribute("data-ms-export-node",old);}}
          if(staticScene)cache={key,scale,source};
        }
        try {
          await step("GPU合成",i,30000,() => projection.tile(source,regions.length===1 ? g : DirectExport.subregion(g,r),sw,sh,p.studio?.finish));
        } finally { if (source && source !== cache?.source) releaseCanvas(source); }
      }
      return projection.end(p.bg,video||record);
    }
    for (let i=savedCount; i<frames.length; i++) {
      job.check();
      if (interactive) {
        if (bridgeError) throw Error("HTML操作: " + bridgeError);
        while (eventIndex < events.length && events[eventIndex].time <= frames[i] + 1e-8) {
          bridge.contentWindow.postMessage({command:"apply",event:events[eventIndex++]},"*");
        }
        const snap = await step("HTML操作の再生",i,10000,() => new Promise((resolve,reject) => {
          pending={resolve,reject};
          bridge.contentWindow.postMessage({command:"snapshot"},"*");
        }));
        const source = directSource(snap);
        if (!doc || source !== prev) {
          prev = source;
          doc = await step("操作後の素材読み込み",i,40000,() => directFrame(iframe,prev));
        }
      }
      let canvas;
      try { canvas = await renderFrame(i); }
      catch (error) {
        job.check();
        if (!["EXPORT_TIMEOUT","EXPORT_CAPTURE"].includes(error.code) && !/GPU/.test(error.message)) throw error;
        if (record) throw error;
        if (/unsupported color function/i.test(error.message)) compatibleColors = true;
        else smallTiles = true;
        job.note("描画の復旧",i+1,compatibleColors ? "srgb-retry" : "tile-retry",error.message);
        if (cache) { releaseCanvas(cache.source); cache = null; }
        // Tear down first so a late html2canvas clone cannot affect the retry.
        iframe.remove();
        projection.dispose();
        projection = DirectExport.projector(w,h);
        captureFrame();
        doc = await step("描画環境の再構築",i,40000,() => directFrame(iframe,prev));
        try { canvas = await renderFrame(i); }
        catch (retryError) {
          job.check();
          throw Error("フレーム " + (i+1) + " の再描画に失敗しました。 " + retryError.message,{cause:retryError});
        }
      }
      if (video && !checkpoint) await encodeFrame(canvas,i);
      else if (record) {
        if(i===0)rec.start(1000);
        await step("簡易録画",i,5000,() => new Promise(r=>setTimeout(r,1000/fps)));
        if(recError) throw recError;
      } else {
        const png = await step("PNG変換",i,30000,() => new Promise((resolve,reject) => {
          canvas.toBlob(value => value?.size ? resolve(value) : reject(Error("PNG生成に失敗しました")),"image/png");
        }));
        if (checkpoint) {
          // Limit persisted data per export even when the browser reports a much higher quota.
          if (checkpoint.manifest.bytes + png.size > 1024 * 1024 * 1024) throw Error("途中保存の1 GB上限に達しました。短い範囲で書き出してください");
          await step("フレームの一時保存",i,15000,signal => checkpoint.write(i,png,signal));
          job.saved = checkpoint.manifest.count;
        } else if (zip || worker) await appendPng(png,i);
        else blob = png;
      }
      job.done = i + 1;
      job.show(checkpoint ? "フレーム保存済み" : video ? "エンコーダーに送信済み" : "フレーム処理済み");
      await new Promise(resolve => setTimeout(resolve,0));
    }
    if (checkpoint) {
      // Release the renderer before decoding saved PNGs or assembling the archive.
      iframe.remove();
      if (cache) { releaseCanvas(cache.source); cache = null; }
      projection.dispose();
      projection = null;
      let canvas;
      try {
        if (video) {
          canvas = document.createElement("canvas");
          canvas.width = w; canvas.height = h;
        }
        for (let i=0; i<frames.length; i++) {
          const png = await step("保存済みフレームの読み込み",i,10000,signal => checkpoint.read(i,signal));
          if (!png?.size) throw Error("保存済みフレームが見つかりません（" + (i+1) + "）");
          if (video) {
            const bitmap = await step("保存済みPNGの復元",i,15000,() => createImageBitmap(png),value => value.close());
            try { canvas.getContext("2d").drawImage(bitmap,0,0); }
            finally { bitmap.close(); }
            await encodeFrame(canvas,i);
          } else await appendPng(png,i);
        }
      } finally { releaseCanvas(canvas); }
    }
    job.check();
    if(video){
      blob=await step("動画の確定",null,30000,() => worker ? worker.send("finish") : enc.finish());
      return {blob,ext:spec.format};
    }
    if(record){
      rec.stop();
      await step("簡易録画の確定",null,15000,() => recDone);
      if(recError)throw recError;
      blob=new Blob(recChunks,{type:rec.mimeType});
      if(!blob.size)throw Error("簡易録画のデータがありません");
      return {blob,ext:rec.mimeType.includes("mp4")?"mp4":"webm"};
    }
    if (format === "zip") blob=await step("ZIPの確定",null,30000,() => worker ? worker.send("finish") : zip.finish());
    return {blob,ext:format};

  } finally {
    if (visibility) {
      document.removeEventListener("visibilitychange",visibility);
      visibility = null;
    }
    if (bridgeListener) removeEventListener("message",bridgeListener);
    // Each resource is independently released even after a device or codec error.
    for (const dispose of [
      () => { if (rec && rec.state !== "inactive") rec.stop(); },
      () => stream?.getTracks().forEach(track => track.stop()),
      () => worker?.close(), () => enc?.close(),
      () => releaseCanvas(cache?.source), () => projection?.dispose(),
      () => iframe?.remove(), () => bridge?.remove(),
      () => wake?.release().catch(() => {})
    ]) { try { dispose(); } catch {} }
  }
}
