// Runs inside an opaque-origin frame. Only user-initiated input is recorded.
function interactionRuntime() {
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
    if (!e.isTrusted) return;
    let node=e.target, target=selector(node);
    if (!target || node.matches?.('input[type=password],input[type=file],[contenteditable]')) return;
    let item={type:e.type,selector:target};
    if(e.type==="input") {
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
    send({snapshot:"<!doctype html>"+root.outerHTML});
  }
  function apply(a){
    const el=document.querySelector(a.selector);
    if(!el)throw Error("対象要素がありません: "+a.selector);
    if(a.type==="click")el.click();
    else if(a.type==="input"){el.value=a.value;if(el.matches("input[type=checkbox],input[type=radio]"))el.checked=a.checked;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));}
    else if(a.type==="scroll")(el===document.documentElement?document.scrollingElement:el).scrollTo(a.x,a.y);
    else if(a.type==="focusin")el.focus();
    else if(a.type.startsWith("pointer"))el.dispatchEvent(new PointerEvent(a.type,{bubbles:true,clientX:a.x,clientY:a.y,buttons:a.buttons,pointerType:a.pointerType||"mouse"}));
    else throw Error("未対応の操作");
  }
  window.motionApplyEvent=apply;
  addEventListener("message",e=>{if(e.source!==parent)return;try{if(e.data?.command==="snapshot")snapshot();if(e.data?.command==="apply")apply(e.data.event);}catch(err){send({error:err.message});}});
  document.addEventListener("DOMContentLoaded",()=>send({ready:true}),{once:true});
}
function interactionDocument(source){
  const doc=new DOMParser().parseFromString(source,"text/html");
  const policy=doc.createElement("meta");
  policy.httpEquiv="Content-Security-Policy";
  policy.content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";
  const bridge=doc.createElement("script");bridge.textContent="("+interactionRuntime.toString()+")()";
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
function interactionDialog(){
  const draft=copy(extra.interaction||{version:1,events:[]});
  let recording=false,start=0,timers=[],awaiting=false,ready=false,replay=false;
  dialog("HTML操作 · Beta",'<div class="row"><button id="irStart">先頭から記録</button><button id="irStop">停止</button><button id="irPlay">操作を再生</button><button id="irState">表示状態を別作品に保存</button></div><p id="irStatus" role="status"></p><div id="irLane" aria-label="HTML操作トラック" style="display:flex;gap:4px;overflow:auto"></div><div id="irViewport" style="overflow:auto;max-height:50vh"></div><label>操作タイムライン（秒・JSON）<textarea id="irEvents" class="json-area"></textarea></label>',"作品に適用",async()=>{
    if(recording)stop();const next={version:1,events:JSON.parse($("irEvents").value)};validateInteraction(next,duration());
    await snapshot("HTML操作の変更前");extra.interaction=next;checkpoint();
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
  function reset(){ready=false;box.srcdoc=interactionDocument(html);}
  function receive(e){
    if(e.source!==box.contentWindow||!box.isConnected||!sheet.open||e.data?.motionInteraction!==1)return;
    if(e.data.ready){ready=true;start=performance.now();
      if(recording)timers.push(setTimeout(stop,duration()*1000));
      if(replay)for(const action of draft.events)timers.push(setTimeout(()=>box.contentWindow.postMessage({command:"apply",event:action},"*"),action.time*1000));
      return;}
    if(e.data.error){stop();status.textContent=e.data.error;return;}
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
  const cleanup=new MutationObserver(()=>{if(!box.isConnected||!sheet.open){stop();box.remove();removeEventListener("message",receive);cleanup.disconnect();}});
  cleanup.observe(sheet,{attributes:true,childList:true,subtree:true});
  $("irStart").onclick=()=>{if(field.value.trim()!=="[]"&&!confirm("現在の操作記録を置き換えますか？"))return;stop();draft.events=[];refresh();dirty=true;recording=true;status.textContent="記録中";reset();};
  $("irStop").onclick=stop;
  field.onchange=()=>{try{const next={version:1,events:JSON.parse(field.value)};validateInteraction(next,duration());draft.events=next.events;refresh();}catch(err){status.textContent=err.message;}};
  $("irPlay").onclick=()=>{try{stop();draft.events=JSON.parse(field.value);validateInteraction(draft,duration());replay=true;status.textContent="再生中";reset();}catch(err){status.textContent=err.message;}};
  $("irState").onclick=()=>{if(ready){awaiting=true;box.contentWindow.postMessage({command:"snapshot"},"*");}};
  refresh();reset();
}
