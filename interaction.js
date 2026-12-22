function interactionRuntime(timeline) {
  const clock = timeline ? createInteractionClock(window) : null;
  let replaying = false;
  const send = payload => parent.postMessage({motionInteraction:1,...payload}, "*");
  // Selected companion JSON files are served from the source HTML itself.
  // All other requests continue to be subject to the existing offline CSP.
  const originalFetch = window.fetch.bind(window);
  let embeddedFiles;
  window.fetch = (input, init) => {
    if (typeof input === "string" && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(input) &&
        ["GET","HEAD"].includes(String(init?.method || "GET").toUpperCase())) {
      let name;
      try {
        name = decodeURIComponent(input.split(/[?#]/)[0].split("/").pop());
        if (!embeddedFiles) {
          const node = document.querySelector('script[type="application/json"][data-motion-studio-json]');
          if (node) embeddedFiles = JSON.parse(node.textContent);
        }
      } catch {}
      if (name && embeddedFiles && Object.hasOwn(embeddedFiles, name)) {
        if (init?.signal?.aborted) return Promise.reject(new DOMException("Aborted","AbortError"));
        return Promise.resolve(new Response(String(init?.method).toUpperCase() === "HEAD" ? null : embeddedFiles[name],
          {headers:{"Content-Type":"application/json;charset=utf-8"}}));
      }
    }
    return originalFetch(input, init);
  };
  function selector(node) {
    if (node === document || node === window) return ":root";
    if (!(node instanceof Element)) return "";
    if (node.id && document.querySelectorAll("#"+CSS.escape(node.id)).length===1) return "#"+CSS.escape(node.id);
    const parts=[];
    while(node && node !== document.documentElement) {
      const siblings=[...node.parentElement.children].filter(x=>x.localName===node.localName);
      parts.unshift(CSS.escape(node.localName)+":nth-of-type("+(siblings.indexOf(node)+1)+")");
      node=node.parentElement;
    }
    return ["html",...parts].join(" > ");
  }
  function record(e) {
    if (replaying || !e.isTrusted) return;
    let node=e.target, target=selector(node);
    if (!target || node.matches?.('input[type=password],input[type=file],[contenteditable]')) return;
    let item={type:e.type,selector:target};
    if(e.type==="click" && e.detail>0 && node instanceof Element) {
      const rect=node.getBoundingClientRect();
      if(rect.width && rect.height) {
        item.rx=Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width));
        item.ry=Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height));
      }
    } else if(e.type==="input") {
      if(!node.matches("input,textarea,select"))return;
      item.value=node.value;item.checked=!!node.checked;
    } else if(e.type==="scroll") {
      node=node===document?document.scrollingElement:node;item.x=node.scrollLeft;item.y=node.scrollTop;
    } else if(e.type.startsWith("pointer")) {
      if(e.type==="pointermove"&&!e.buttons)return;
      item.x=e.clientX;item.y=e.clientY;item.buttons=e.buttons;item.pointerType=e.pointerType;
    }
    send({event:item});
  }
  for(const name of ["click","input","scroll","focusin","pointerover","pointerdown","pointermove","pointerup"])
    document.addEventListener(name,record,true);
  function snapshot(){
    const root=document.documentElement.cloneNode(true), originals=[...document.querySelectorAll("*")];
    [root,...root.querySelectorAll("*")].forEach((el,i)=>{
      const src=originals[i];
      if(el.matches("script,iframe,object,embed,base,meta[http-equiv],link[rel=preload]")){el.remove();return;}
      for(const a of [...el.attributes])if(a.name.startsWith("on"))el.removeAttribute(a.name);
      if(el.matches("input")){el.setAttribute("value",src.type==="password"||src.type==="file"?"":src.value);el.toggleAttribute("checked",src.checked);}
      if(el.matches("textarea"))el.textContent=src.value;
      if(el.matches("option"))el.toggleAttribute("selected",src.selected);
      if(src.scrollTop||src.scrollLeft){el.dataset.msScrollY=src.scrollTop;el.dataset.msScrollX=src.scrollLeft;}
      if(el.matches("dialog[open]"))el.dataset.msDialog="open";
    });
    return "<!doctype html>"+root.outerHTML;
  }
  function apply(a){
    const el=document.querySelector(a.selector);
    if(!el)throw Error("対象要素がありません: "+a.selector);
    if(a.type==="click")el.click();
    else if(a.type==="input"){
      const checked = el.matches("input[type=checkbox],input[type=radio]");
      // A native click already produces input and change for a checkbox or radio.
      if (checked && el.checked === a.checked && el.value === a.value) return;
      el.value=a.value;
      if(checked) el.checked=a.checked;
      el.dispatchEvent(new Event("input",{bubbles:true}));
      el.dispatchEvent(new Event("change",{bubbles:true}));
    }
    else if(a.type==="scroll")(el===document.documentElement?document.scrollingElement:el).scrollTo(a.x,a.y);
    else if(a.type==="focusin")el.focus();
    else if(a.type.startsWith("pointer"))el.dispatchEvent(new PointerEvent(a.type,{bubbles:true,clientX:a.x,clientY:a.y,buttons:a.buttons,pointerType:a.pointerType||"mouse"}));
    else throw Error("未対応の操作");
  }
  window.motionApplyEvent=apply;
  let commands = Promise.resolve();
  addEventListener("message",e=>{
    if (e.source!==parent) return;
    const request = e.data;
    commands = commands.then(async () => {
      if (request?.command==="snapshot") send({snapshot:snapshot(),id:request.id});
      if (request?.command==="apply") apply(request.event);
      if (request?.command==="advance" && clock) {
        replaying = true;
        try {
          for (const event of request.events) {
            await clock.advance(Math.round(event.time*1000));
            apply(event);
            await clock.settle();
          }
          await clock.advance(Math.round(request.time*1000));
          send({snapshot:snapshot(),id:request.id});
        } finally { replaying = false; }
      }
    }).catch(error => send({error:error.message,id:request?.id}));
  });
  addEventListener("error",e=>{if(e.message)send({runtimeError:e.message});});
  addEventListener("unhandledrejection",e=>send({runtimeError:String(e.reason?.message||e.reason)}));
  document.addEventListener("DOMContentLoaded",()=>send({ready:true}),{once:true});
}
function createInteractionClock(view) {
  let now = 0, nextId = 0;
  const timers = new Map(), channel = new view.MessageChannel();
  let complete;
  channel.port1.onmessage = () => { const done = complete; complete = null; done?.(); };
  function settle() {
    return new Promise(resolve => { complete = resolve; channel.port2.postMessage(0); });
  }
  function add(fn, delay, args, repeat = false, animation = false) {
    if (typeof fn !== "function") throw Error("HTML操作のタイマーは関数コールバックを指定してください");
    const interval = Math.max(repeat ? 1 : 0, Number(delay) || 0);
    const id = ++nextId;
    timers.set(id,{fn,args,interval,at:now+interval,repeat,animation});
    return id;
  }
  view.setTimeout = (fn,delay,...args) => add(fn,delay,args);
  view.setInterval = (fn,delay,...args) => add(fn,delay,args,true);
  view.clearTimeout = view.clearInterval = id => timers.delete(Number(id));
  view.requestAnimationFrame = fn => add(fn,1000/60 - now%(1000/60),[],false,true);
  view.cancelAnimationFrame = view.clearTimeout;
  const epoch = view.Date.now();
  const NativeDate = view.Date;
  view.Date = new Proxy(NativeDate,{
    apply() { return new NativeDate(epoch+now).toString(); },
    construct(target,args,newTarget) { return Reflect.construct(target,args.length ? args : [epoch+now],newTarget); },
    get(target, key, receiver) { return key === "now" ? () => Math.floor(epoch+now) : Reflect.get(target,key,receiver); }
  });
  try { Object.defineProperty(view.performance,"now",{value:()=>now,configurable:true}); } catch {}
  async function advance(target) {
    if (!Number.isFinite(target) || target < now) throw Error("HTML操作の時刻が逆行しました");
    let callbacks = 0;
    while (true) {
      let selected;
      for (const entry of timers) {
        if (entry[1].at <= target && (!selected || entry[1].at < selected[1].at)) selected = entry;
      }
      if (!selected) break;
      if (++callbacks > 10000) throw Error("HTML操作のタイマーが多すぎます");
      const [id,timer] = selected;
      now = timer.at;
      if (timer.repeat) timer.at += timer.interval;
      else timers.delete(id);
      timer.fn.apply(view,timer.animation ? [now] : timer.args);
      // Flush promise continuations before moving to a later time.
      await settle();
    }
    now = target;
    await settle();
  }
  return {advance,settle};
}

function interactionDocument(source,timeline=false){
  const doc=new DOMParser().parseFromString(source,"text/html");
  const policy=doc.createElement("meta");
  policy.httpEquiv="Content-Security-Policy";
  policy.content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";
  const bridge=doc.createElement("script");bridge.textContent=createInteractionClock.toString()+";("+interactionRuntime.toString()+")("+timeline+")";
  doc.head.prepend(policy,bridge);
  return "<!doctype html>"+doc.documentElement.outerHTML;
}
function validateInteraction(v,length){
  if(v==null)return;
  if(v.version!==1||!Array.isArray(v.events)||v.events.length>20000)throw Error("HTML操作の形式が不正です");
  let last=0;
  for(const e of v.events){
    if(!Number.isFinite(e.time)||e.time<last||e.time>length||typeof e.selector!=="string"||!e.selector||!["click","input","scroll","focusin","pointerover","pointerdown","pointermove","pointerup"].includes(e.type))throw Error("HTML操作の時刻・対象・種類を確認してください");
    document.createDocumentFragment().querySelector(e.selector);last=e.time;
  }
}
function recordedInputTargets(doc, events, now) {
  const targets = new Set(), selectors = new Set();
  for (const event of events) {
    if (event.time > now+1e-8) break;
    if (event.type !== "input" || selectors.has(event.selector)) continue;
    selectors.add(event.selector);
    for (const node of doc.querySelectorAll(event.selector)) targets.add(node);
  }
  return targets;
}

function createInteractionPlayback(source, events, width, height) {
  const box = document.createElement("iframe");
  box.sandbox = "allow-scripts";
  box.referrerPolicy = "no-referrer";
  box.setAttribute("aria-hidden","true");
  box.tabIndex = -1;
  box.style.cssText = "position:fixed;left:0;top:0;opacity:0;pointer-events:none;border:0;width:"+width+"px;height:"+height+"px";
  let pending, problem, position = 0, lastTime = -1, nextId = 0, disposed = false;
  let open, rejectOpen;
  const ready = new Promise((resolve,reject) => { open=resolve; rejectOpen=reject; });
  ready.catch(() => {});
  function receive(event) {
    if (event.source !== box.contentWindow || event.data?.motionInteraction !== 1) return;
    const data = event.data;
    if (data.runtimeError) {
      problem=Error(String(data.runtimeError));
      rejectOpen(problem);
      pending?.reject(problem);
    }
    if (data.ready) open();
    if (!pending || data.id !== pending.id) return;
    const reply = pending; pending = null;
    if (data.error) reply.reject(Error(String(data.error)));
    else if (typeof data.snapshot === "string") reply.resolve(data.snapshot);
    else reply.reject(Error("HTML操作の応答が不正です"));
  }
  addEventListener("message",receive);
  box.srcdoc = interactionDocument(source,true);
  document.body.append(box);
  return {
    ready,
    async at(time) {
      await ready;
      if (disposed) throw Error("HTML操作の再生を終了しました");
      if (problem) throw problem;
      if (pending || time < lastTime) throw Error("HTML操作の再生順が不正です");
      const start=position;
      while (position<events.length && events[position].time<=time+1e-8) position++;
      lastTime=time;
      const id=++nextId;
      return new Promise((resolve,reject) => {
        pending={id,resolve,reject};
        box.contentWindow.postMessage({command:"advance",id,time,events:events.slice(start,position)},"*");
      });
    },
    close() {
      if (disposed) return;
      disposed=true;
      removeEventListener("message",receive);
      const error=Error("HTML操作の再生を終了しました");
      rejectOpen(error);
      pending?.reject(error);
      pending=null;
      box.remove();
    }
  };
}

// This variable is intentionally initialized before the first asynchronous preview load.
var interactionPreview;
function resetInteractionPreview() {
  const state=interactionPreview;
  interactionPreview=null;
  state?.playback?.close();
}

function requestInteractionPreview(time) {
  if (!active || !extra.interaction) return;
  let state=interactionPreview;
  if (!state) {
    state={latest:time,displayed:null,running:false,snapshot:null,applied:-1};
    interactionPreview=state;
  }
  state.latest=time;
  if (state.running || state.displayed===time || state.failed===time) return;
  state.running=true;
  (async () => {
    try {
      while (interactionPreview===state && state.displayed!==state.latest) {
        const target=state.latest;
        if (!state.playback || target < state.applied) {
          state.playback?.close();
          state.playback=createInteractionPlayback(html,extra.interaction.events,extra.webW||960,extra.webH||540);
          await deadline(state.playback.ready,10000,"HTML操作プレビューの初期化がタイムアウトしました");
        }
        const snapshot=await deadline(state.playback.at(target),12000,"HTML操作プレビューの再生がタイムアウトしました");
        if (interactionPreview!==state) return;
        state.applied=target;
        if (state.latest < target) continue;
        state.displayed=target;
        if (snapshot!==state.snapshot) {
          state.snapshot=snapshot;
          previousPreviewDocument=frame.contentDocument;
          previewDocument=null;
          frame.srcdoc=directSource(snapshot);
        }
      }
    } catch (error) {
      if (interactionPreview!==state) return;
      state.failed=state.latest;
      state.playback?.close();
      state.playback=null;
      showPreviewStatus("HTML操作のプレビュー: "+error.message,true);
    } finally { state.running=false; }
  })();
}

const interactionLabels = {
  click:"クリック", input:"入力", scroll:"スクロール", focusin:"フォーカス",
  pointerover:"ポインターが乗る", pointerdown:"ポインターを押す",
  pointermove:"ポインター移動", pointerup:"ポインターを離す",
};
let showPointerOperations = false;

// All views share this track, including project JSON, undo, preview and export.
function updateInteractionTrack(events, at=t, keepEmpty=false) {
  const track={version:1,events:[...events].sort((a,b)=>a.time-b.time)};
  validateInteraction(track,duration());
  stop();
  clearTimeout(saveTimer);
  saveTimer=null;
  if (track.events.length || keepEmpty) {
    extra.interaction=track;
    resetInteractionPreview();
  } else {
    delete extra.interaction;
    setHTML(html);
  }
  seek(at);
  checkpoint();
  timeline();
}

function editInteractionMarker(operation=null, at=t) {
  const events=extra.interaction?.events || [];
  const existing=operation !== null;
  if(existing && !events.includes(operation)) return;
  const type=operation?.type || "click";
  const time=operation?.time ?? at;
  const selector=operation?.selector || selectedSelector || "";
  dialog(existing ? "HTML操作を編集" : "HTML操作を追加",
    (existing?'<p>'+esc(interactionLabels[type])+'</p>':select("opType","操作",{click:"クリック",input:"入力",scroll:"スクロール",focusin:"フォーカス"},type))+
    field("opTime","時刻（秒）",time,"number",'min="0" step="any" max="'+duration()+'"')+
    field("opTarget","対象のCSSセレクター",selector)+
    '<div id="opInput">'+field("opText","入力する値",operation?.value ?? "")+check("opChecked","チェックを入れる",!!operation?.checked)+'</div>'+
    '<div id="opScroll">'+field("opX","横スクロール（px）",operation?.x ?? 0,"number",'step="any"')+
    field("opY","縦スクロール（px）",operation?.y ?? 0,"number",'step="any"')+'</div>',
    existing?"適用":"タイムラインに追加",()=>{
      const nextType=existing?type:val("opType");
      const next={...operation,type:nextType,selector:val("opTarget").trim(),time:num("opTime",0,duration())};
      if(nextType==="input"){
        if(frame.contentDocument?.querySelector(next.selector)?.matches('input[type="password"],input[type="file"]'))
          throw Error("パスワード欄とファイル欄は記録できません");
        next.value=$("opText").value;
        next.checked=$("opChecked").checked;
      } else if(nextType==="scroll") {
        next.x=num("opX",-1000000,1000000);
        next.y=num("opY",-1000000,1000000);
      }
      const updated=existing?events.map(event=>event===operation?next:event):[...events,next];
      updateInteractionTrack(updated,next.time);
    });
  function showFields() {
    const current=existing?type:val("opType");
    $("opInput").hidden=current!=="input";
    $("opScroll").hidden=current!=="scroll";
  }
  if(!existing)$("opType").onchange=showFields;
  showFields();
  if(existing)foot.prepend(btn("削除",()=>{
    updateInteractionTrack(events.filter(event=>event!==operation),time);
    hideSheet();
  },"danger"));
}

function drawInteractionLane(inner) {
  if(!active) return;
  const events=extra.interaction?.events || [];
  const heading=document.createElement("div");
  heading.className="lane-group extra interaction-tools";
  heading.append(document.createTextNode("HTML操作 · Beta"),
    btn("現在位置に追加",()=>editInteractionMarker(),"mini"),
    btn("操作を記録",interactionDialog,"mini"));
  const auxiliary=events.some(event=>event.type.startsWith("pointer")||event.type==="focusin");
  if(auxiliary) {
    const toggle=btn(showPointerOperations?"主要操作のみ":"補助イベントも表示",()=>{
      showPointerOperations=!showPointerOperations;
      timeline();
      inner.querySelector(".interaction-tools button:last-child")?.focus();
    },"mini");
    toggle.setAttribute("aria-pressed",String(showPointerOperations));
    heading.append(toggle);
  }
  const label=document.createElement("div");
  label.className="lane-name extra";
  label.textContent="操作";
  const lane=document.createElement("div");
  lane.className="lane extra interaction-lane";
  lane.setAttribute("aria-label","HTML操作タイムライン");
  const cursor=document.createElement("div");
  cursor.className="lane-cursor";
  cursor.style.left=t/duration()*100+"%";
  lane.append(cursor);
  inner.append(heading,label,lane);
  lane.addEventListener("click",event=>{
    if (event.target.closest("button")) return;
    const rect=lane.getBoundingClientRect();
    if(!rect.width)return;
    stop();
    seek((event.clientX-rect.left)/rect.width*duration());
  });

  const shown=showPointerOperations?events:events.filter(event=>["click","input","scroll"].includes(event.type));
  if(!shown.length) {
    const empty=document.createElement("small");
    empty.className="interaction-empty";
    empty.textContent=events.length?"補助イベントのみ":"操作がありません";
    lane.append(empty);
    return;
  }
  const spacing=duration()*28/Math.max(140,lane.clientWidth);
  const groups=[];
  for(const operation of shown) {
    const last=groups.at(-1);
    if(last && operation.time-last[0].time<spacing) last.push(operation);
    else groups.push([operation]);
  }
  function place(marker,time) {
    marker.style.left="clamp(12px, "+time/duration()*100+"%, calc(100% - 12px))";
  }
  for(const group of groups) {
    const operation=group[0];
    const title=operation.time.toFixed(3)+"秒 · "+(group.length===1?interactionLabels[operation.type]:group.length+"件");
    const marker=btn(group.length===1?({click:"押",input:"入",scroll:"移"})[operation.type]||"◆":String(group.length),()=>{
      if(skipClick)return;
      stop();
      seek(operation.time);
      if(group.length===1)editInteractionMarker(operation);
      else {
        dialog("近接するHTML操作",'<div class="row" id="opGroup"></div>');
        for(const event of group) $("opGroup").append(btn(event.time.toFixed(3)+"秒 · "+interactionLabels[event.type]+" · "+event.selector,()=>{
          seek(event.time);
          editInteractionMarker(event);
        }));
      }
    },"interaction-marker");
    let drag=null,skipClick=false;
    marker.title=title;
    marker.setAttribute("aria-label",title);
    marker.dataset.operationType=operation.type;
    place(marker,operation.time);
    lane.append(marker);
    if(group.length!==1)continue;
    marker.addEventListener("pointerdown",event=>{
      if(event.button!==0 || !event.isPrimary)return;
      drag={id:event.pointerId,x:event.clientX,moved:false,time:operation.time};
      marker.setPointerCapture(event.pointerId);
    });
    marker.addEventListener("pointermove",event=>{
      if(!drag || drag.id!==event.pointerId)return;
      const dx=event.clientX-drag.x;
      if(!drag.moved && Math.abs(dx)<5)return;
      drag.moved=true;
      const at=operation.time+dx/Math.max(1,lane.clientWidth)*duration();
      drag.time=Math.max(0,Math.min(duration(),Math.round(at*1000)/1000));
      place(marker,drag.time);
      marker.title=drag.time.toFixed(3)+"秒 · "+interactionLabels[operation.type];
    });
    marker.addEventListener("pointercancel",()=>{
      drag=null;
      place(marker,operation.time);
      marker.title=title;
    });
    marker.addEventListener("pointerup",event=>{
      if(!drag || event.pointerId!==drag.id)return;
      const {moved,time}=drag;
      drag=null;
      if(!moved)return;
      skipClick=true;
      updateInteractionTrack(events.map(item=>item===operation?{...item,time}:item),time);
    });
  }
}

function interactionDialog(){
  const draft=copy(extra.interaction||{version:1,events:[]});
  let recording=false,start=0,timers=[],awaiting=false,ready=false,replay=false,readyTimer,runtimeError="";
  dialog("HTML操作 · Beta",'<div class="row"><button id="irStart">先頭から記録</button><button id="irStop">停止</button><button id="irPlay">操作を再生</button><button id="irState">表示状態を別作品に保存</button></div><p id="irStatus" role="status"></p><div id="irLane" aria-label="HTML操作トラック" style="display:flex;gap:4px;overflow:auto"></div><div id="irViewport" style="overflow:auto;max-height:50vh"></div><label>操作タイムライン（秒・JSON）<textarea id="irEvents" class="json-area"></textarea></label>',"作品に適用",async()=>{
    if(recording)stop();const next={version:1,events:JSON.parse($("irEvents").value)};validateInteraction(next,duration());
    await snapshot("HTML操作の変更前");
    updateInteractionTrack(next.events,t,true);
  });
  const host=$("irViewport"), box=document.createElement("iframe"), field=$("irEvents"),status=$("irStatus");
  box.title="HTML操作プレビュー";box.setAttribute("sandbox","allow-scripts");box.referrerPolicy="no-referrer";
  box.style.cssText="display:block;width:"+ (extra.webW||960)+"px;height:"+(extra.webH||540)+"px;border:0";
  host.append(box);
  function refresh(){
    field.value=JSON.stringify(draft.events,null,2);
    const lane=$("irLane");lane.replaceChildren();
    for(const event of draft.events){
      const marker=btn(event.time.toFixed(2)+"s · "+event.type,()=>{
        const answer=prompt("操作時刻（秒）",String(event.time));
        if(answer===null)return;
        const time=Number(answer);
        if(!Number.isFinite(time)||time<0||time>duration())throw Error("作品内の時刻を指定してください");
        event.time=time;draft.events.sort((a,b)=>a.time-b.time);dirty=true;refresh();
      });
      lane.append(marker);
    }
  }
  function stop(){if(recording&&$("irLane"))refresh();recording=false;replay=false;timers.forEach(clearTimeout);timers=[];status.textContent=draft.events.length+" 操作";}
  function reset(){
    ready=false;awaiting=false;runtimeError="";clearTimeout(readyTimer);
    status.textContent="HTML操作プレビューを読み込んでいます…";
    box.srcdoc=interactionDocument(html);
    readyTimer=setTimeout(()=>{if(!ready){stop();status.textContent="HTML操作プレビューを初期化できません。素材内のCSPや外部スクリプトを確認してください。";}},10000);
  }
  function receive(e){
    if(e.source!==box.contentWindow||!box.isConnected||!sheet.open||e.data?.motionInteraction!==1)return;
    if(e.data.ready){clearTimeout(readyTimer);ready=true;start=performance.now();
      status.textContent=runtimeError?"素材のJavaScript: "+runtimeError:recording?"記録中":replay?"再生中":"HTML操作が可能です";
      if(recording)timers.push(setTimeout(stop,duration()*1000));
      if(replay)for(const action of draft.events)timers.push(setTimeout(()=>box.contentWindow.postMessage({command:"apply",event:action},"*"),action.time*1000));
      return;}
    if(e.data.error){stop();status.textContent=e.data.error;return;}
    if(e.data.runtimeError){runtimeError=e.data.runtimeError;status.textContent="素材のJavaScript: "+runtimeError;return;}
    if(recording&&ready&&e.data.event){
      const item={...e.data.event,time:Math.min(duration(),Math.round(performance.now()-start)/1000)};
      if(draft.events.length>=20000){stop();return;}
      draft.events.push(item);dirty=true;
    }
    if(awaiting&&typeof e.data.snapshot==="string"){
      awaiting=false;const p=copy(projectData());delete p.studio.interaction;p.html=e.data.snapshot;
      createProject(p,(extra.name||"作品")+"・表示状態",getItem(active)?.parent||"",false).then(()=>status.textContent="表示状態を別作品に保存しました").catch(fail);
    }
  }
  addEventListener("message",receive);
  const cleanup=new MutationObserver(()=>{if(!box.isConnected||!sheet.open){stop();clearTimeout(readyTimer);box.remove();removeEventListener("message",receive);cleanup.disconnect();}});
  cleanup.observe(sheet,{attributes:true,childList:true,subtree:true});
  $("irStart").onclick=()=>{if(field.value.trim()!=="[]"&&!confirm("現在の操作記録を置き換えますか？"))return;stop();draft.events=[];refresh();dirty=true;recording=true;status.textContent="記録中";reset();};
  $("irStop").onclick=stop;
  field.onchange=()=>{try{const next={version:1,events:JSON.parse(field.value)};validateInteraction(next,duration());draft.events=next.events;refresh();}catch(err){status.textContent=err.message;}};
  $("irPlay").onclick=()=>{try{stop();draft.events=JSON.parse(field.value);validateInteraction(draft,duration());replay=true;status.textContent="再生中";reset();}catch(err){status.textContent=err.message;}};
  $("irState").onclick=()=>{if(ready){awaiting=true;box.contentWindow.postMessage({command:"snapshot"},"*");}};
  refresh();reset();
}

