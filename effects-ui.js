// Selection is editor state only. Presets expand into ordinary project tracks.
const effectSelection = new Set();
const effectExcluded = new Set(["SCRIPT","STYLE","LINK","META","TEMPLATE","NOSCRIPT","BR","WBR"]);
let effectPreview = [], editingEffect = null, effectTab = "effect", rememberedPresetTargets = null;

function effectNodes(root) {
  return [...root.querySelectorAll("*")].filter(node => !effectExcluded.has(node.tagName.toUpperCase()) && !node.closest("[data-ms-effect-overlay]") && node.getClientRects().length);
}
function resetEffectSelection() {
  effectSelection.clear();
  effectPreview = [];
  editingEffect = null;
  rememberedPresetTargets = null;
}
function effectMultiSelected() { return effectSelection.size > 0; }
function previewEffectTracks() { return effectPreview; }
function refreshEffectSelection() {
  if (!effectSelection.size) return;
  for (const button of $("elements").querySelectorAll("button")) {
    button.classList.toggle("selected",effectSelection.has(studioElementSelector(button._node)));
  }
  $("selected").textContent=effectSelection.size+" 要素を選択中";
  $("selector").value="";
  updateEffectEditor();
}
function selectEffectListNode(node,button,event) {
  effectPreview=[];
  editingEffect=null;
  rememberedPresetTargets=null;
  if (event.shiftKey || event.ctrlKey || event.metaKey || $("effectMultiToggle").checked) {
    const selector=studioElementSelector(node);
    if (!effectSelection.size && selectedSelector) effectSelection.add(selectedSelector);
    if (effectSelection.has(selector)) effectSelection.delete(selector);
    else effectSelection.add(selector);
    selectedSelector="";
    $("selected").textContent="要素未選択";
    $("selector").value="";
    for (const item of $("elements").querySelectorAll("button")) {
      item.classList.toggle("selected",effectSelection.has(studioElementSelector(item._node)));
    }
    if (effectSelection.size) {
      $("selected").textContent=effectSelection.size+" 要素を選択中";
      if (localMode!=="motion") setLocal("motion");
    }
    refreshLocal();
  } else {
    effectSelection.clear();
    selectNode(node,button);
  }
  motion();
}
function openEffectTab(next) {
  if (effectTab!==next && effectPreview.length) {
    effectPreview=[];
    motion();
  }
  effectTab=next;
  $("effectCustomTab").setAttribute("aria-selected", String(next==="effect"));
  $("effectPresetTab").setAttribute("aria-selected", String(next==="preset"));
  $("effectCustomPanel").hidden=next!=="effect";
  $("effectPresetPanel").hidden=next!=="preset";
  updateEffectEditor();
}
function presetCandidates() {
  const doc=previewDocument;
  if (!doc) return [];
  const selectors=effectSelection.size ? [...effectSelection] : selectedSelector ? [selectedSelector] : [];
  const nodes=new Set();
  for (const selector of selectors) {
    const node=doc.querySelector(selector);
    if (!node) continue;
    const children=effectSelection.size ? [] : effectNodes(node);
    if (children.length) {
      children.forEach(child=>nodes.add(child));
      if ($("effectIncludeRoot").checked) nodes.add(node);
    } else nodes.add(node);
  }
  return [...nodes].sort((a,b)=>a===b?0:a.compareDocumentPosition(b)&4?-1:1);
}
function updateEffectEditor() {
  if (!$("effectCustomPanel") || !active || localMode!=="motion") return;
  const single=selectedNode(), multiple=effectSelection.size;
  $("effectLegacy").hidden=!single || !!multiple;
  $("effectIncludeRootWrap").hidden=!!multiple || !single || !effectNodes(single).length;
  $("effectTargetSummary").textContent=multiple ? multiple+" 要素を選択中" : selectedSelector || "要素未選択";
  const candidates=presetCandidates();
  const list=$("effectCandidates");
  const selectors=candidates.map(studioElementSelector);
  const signature=JSON.stringify(selectors);
  if (list.dataset.signature!==signature) {
    list.dataset.signature=signature;
    list.replaceChildren();
    for (const [index,node] of candidates.entries()) {
      const selector=selectors[index], label=document.createElement("label");
      const check=document.createElement("input");
      check.type="checkbox";
      check.checked=rememberedPresetTargets?.get(selector) ?? true;
      check.dataset.selector=selector;
      const title=node.localName+(node.id ? " #"+node.id : "")+" "+(node.placeholder||node.textContent||"").trim().slice(0,32);
      label.title=selector;
      label.append(check,document.createTextNode(title.trim()));
      list.append(label);
    }
  }
  showEffectTargetCount();
  const clips=$("effectEditList");
  if (effectTab==="effect") {
    clips.replaceChildren();
    for (const tr of tracks) {
      if (tr.kind!=="effect" || tr.selector!==selectedSelector) continue;
      clips.append(btn((tr.transition?.phase==="in"?"登場":tr.transition?.phase==="out"?"退場":"強調")+" · "+Number(tr.start||0).toFixed(2)+"秒",()=>loadEffectControls(tr),"mini"));
    }
  }
}
function showEffectTargetCount() {
  const checks=[...$("effectCandidates").querySelectorAll("input:checked")];
  const doc=previewDocument;
  const nodes=new Set(checks.map(input=>doc?.querySelector(input.dataset.selector)).filter(Boolean));
  let nested=false;
  for (const node of nodes) {
    for (let parent=node.parentElement;parent;parent=parent.parentElement) {
      if(nodes.has(parent)){nested=true;break;}
    }
    if(nested)break;
  }
  $("effectCandidateCount").textContent=checks.length+" / "+$("effectCandidates").children.length+" 要素"
    +(nested ? " · 親子が選択されています。移動や拡大が重なります。" : "");
}
const effectNumericControls = [
  ["x","横移動（px）",-500,500,1],["y","縦移動（px）",-500,500,1],
  ["scale","拡大率",.2,3,.01],["opacity","不透明度",0,1,.01],
  ["shadow","影の距離（px）",0,80,1],["blur","影のぼかし（px）",0,100,1],
  ["spread","影の広がり（px）",-40,60,1],["outline","輪郭幅（px）",0,24,.5],
  ["tintStrength","色の変化量",0,1,.01],["hold","保持の割合",0,.65,.01],["rebound","戻りの弾み",0,.5,.01],
  ["extent","演出の広がり（px）",1,400,1],["cycles","揺れの回数",1,12,1],
];
function loadEffectControls(track=null) {
  editingEffect=track;
  effectPreview=[];
  const p={...effectDefaults,...track?.params};
  $("ef-use").value=track?.transition?.phase || "accent";
  const transition={...transitionDefaults,...track?.transition};
  for(const name of ["method","direction","distance","zoom","softness","centerX","centerY","curve"]) $("tf-"+name).value=transition[name];
  for(const [name] of effectNumericControls) $("ef-"+name).value=p[name];
  for(const key of ["shape","origin","accent","tint","accentEffect"]) $("ef-"+key).value=p[key];
  $("ef-start").value=track?.start ?? Number(t.toFixed(3));
  $("ef-duration").value=track?.duration ?? .6;
  $("ef-trigger").value=track?.trigger ? "click" : "time";
  updateEffectUse();
  $("ef-apply").textContent=track ? "変更を適用" : "トラックを追加";
  $("effectEditReset").hidden=!track;
  if(track) seek(Math.min(duration(),track.start+Math.min(track.duration*.35,.35)));
}
function effectNumber(id) {
  const n=$(id).valueAsNumber;
  if(!Number.isFinite(n)||!$(id).checkValidity()) throw Error("演出の数値が範囲外です");
  return n;
}
const transitionLabels={fade:"フェード",move:"移動＋フェード",zoom:"拡大・縮小",wipe:"ワイプ",open:"開く・閉じる",circle:"円形リビール",blur:"ぼかし＋フェード",cut:"カット"};
function transitionOptions(allowNone=false) {
  return (allowNone?'<option value="">なし</option>':"")+Object.entries(transitionLabels).map(([id,label])=>'<option value="'+id+'">'+label+'</option>').join("");
}
function updateEffectUse() {
  const emphasis=$("ef-use").value==="accent";
  $("ef-emphasis").hidden=!emphasis;
  $("ef-transition").hidden=emphasis;
  const method=$("tf-method").value;
  for(const [name,methods] of Object.entries({
    direction:["move","wipe","open"],distance:["move"],zoom:["zoom"],softness:["blur"],centerX:["circle"],centerY:["circle"]
  })) $("tf-"+name).closest("label").hidden=!methods.includes(method);
  $("tf-curve").closest("label").hidden=method==="cut";
  const directions=$("tf-direction");
  for(const option of directions.options) {
    const axis=["horizontal","vertical"].includes(option.value);
    option.hidden=method==="open" ? !axis : axis;
    option.disabled=option.hidden;
  }
  if(directions.selectedOptions[0]?.disabled) directions.value=method==="open"?"horizontal":"bottom";
}
function effectTransition(phase) {
  return checkedTransition({phase,method:$("tf-method").value,direction:$("tf-direction").value,
    distance:effectNumber("tf-distance"),zoom:effectNumber("tf-zoom"),softness:effectNumber("tf-softness"),
    centerX:effectNumber("tf-centerX"),centerY:effectNumber("tf-centerY"),curve:$("tf-curve").value});
}
function presetTransition(id) {
  if(id==="focus")return null;
  return checkedTransition({phase:"in",method:id==="fade"?"fade":id==="zoom"?"zoom":id.startsWith("mask-")?id.slice(5):"move"});
}

function buildEffectTracks(forPreset) {
  const selected=forPreset ? [...$("effectCandidates").querySelectorAll("input:checked")].map(input=>input.dataset.selector)
    : effectSelection.size ? [...effectSelection] : selectedSelector ? [selectedSelector] : [];
  if(!selected.length)throw Error("対象要素を選択してください");
  const len=effectNumber(forPreset?"ep-duration":"ef-duration");
  const start=effectNumber(forPreset?"ep-start":"ef-start");
  const order=forPreset?$("ep-order").value:"same";
  if(order==="reverse") selected.reverse();
  const gap=order==="same" ? 0 : effectNumber("ep-gap");
  const phase=$("ef-use").value;
  const transition=forPreset ? presetTransition($("ep-preset").value) : phase==="accent" ? null : effectTransition(phase);
  const params=transition ? undefined : forPreset ? checkedEffect({shadow:0,...effectPresets[$("ep-preset").value]}) :
    checkedEffect(Object.fromEntries([...effectNumericControls.map(([key])=>[key,effectNumber("ef-"+key)]),
      ...["shape","origin","accent","tint","accentEffect"].map(key=>[key,$("ef-"+key).value])]));
  if(forPreset && $("ep-preset").value==="cascade" && (order==="same" || !gap)) throw Error("順番に登場には、要素順または逆順と、0秒より長い間隔を指定してください");
  const click=!forPreset && $("ef-trigger").value==="click";
  const doc=previewDocument;
  if(!doc)throw Error("プレビューの読み込みを待ってください");
  const label=forPreset ? "プリセット "+$("ep-preset").selectedOptions[0].textContent+" "+start.toFixed(2)+"s" : undefined;
  let group=label;
  if (group) {
    let index=2;
    while(tracks.some(track=>track.group===group)) group=label+" ("+index++ +")";
  }
  const first = selected.map((selector,index)=>{
    const node=doc.querySelector(selector);
    if(!node)throw Error("プレビュー内に対象が見つかりません");
    const tr={kind:"effect",selector,start:start+index*gap,duration:len,easing:"linear",keyframes:[{},{}],...(transition?{transition}:{params}),...(group?{group}:{})};
    if(click) {
      tr.trigger={kind:"click",from:start,offset:0};
      const at=resolveEffectStart(tr,doc,node,extra.interaction?.events||[]);
      if(at===null) throw Error("指定時刻以降に、この要素を対象にしたHTML操作Betaのクリックがありません");
      tr.start=at;
      tr.trigger.anchor=at;
    }
    if(tr.start+len>duration()+1e-6)throw Error("全ての演出が作品時間に収まるよう開始・長さ・間隔を調整してください");
    return tr;
  });
  const exitKind=forPreset ? $("ep-exit").value : "";
  if (!exitKind) return first;
  const exitStart=effectNumber("ep-exit-start"), exitLen=effectNumber("ep-exit-length");
  const exitOrder=$("ep-exit-order").value;
  const exitGap=exitOrder==="same" ? 0 : effectNumber("ep-exit-gap");
  const exit=checkedTransition({phase:"out",method:exitKind,direction:$("ep-exit-direction").value});
  const bySelector=new Map(first.map(track=>[track.selector,track]));
  let exitTargets=[...bySelector.keys()];
  if (order==="reverse") exitTargets.reverse();
  if (exitOrder==="reverse") exitTargets.reverse();
  const last=exitTargets.map((selector,index)=>{
    const base=bySelector.get(selector), at=exitStart+index*exitGap;
    if(at<base.start+base.duration-1e-8 || at+exitLen>duration()+1e-6)throw Error("退場は登場・強調の終了後に置き、作品時間内に収めてください");
    return {kind:"effect",selector,start:at,duration:exitLen,easing:"linear",keyframes:[{},{}],transition:exit,group};
  });
  return [...first,...last];
}
function showEffectPreview(forPreset) {
  effectPreview=buildEffectTracks(forPreset);
  const first=effectPreview[0];
  const old=editingEffect;
  const preview=effectPreview;
  // While editing, temporarily substitute the draft only in the preview.
  if (old) effectPreview=preview.map((effect,index)=>index===0?{...effect,replaces:old}:effect);
  stop();
  const phase=first.transition ? .5 : first.params.shape==="enter"?.14:.31;
  seek(first.start+first.duration*phase);
}
function applyEffectEditor(forPreset) {
  const next=buildEffectTracks(forPreset);
  if (!forPreset && editingEffect) {
    const index=tracks.indexOf(editingEffect);
    if(index<0 || next.length!==1 || next[0].selector!==editingEffect.selector)throw Error("編集対象のトラックを選び直してください");
    tracks[index]={...editingEffect,...next[0],trigger:next[0].trigger,transition:next[0].transition,params:next[0].params,full:undefined,offset:undefined};
  } else tracks.push(...next);
  effectPreview=[];
  editingEffect=null;
  $("ef-apply").textContent="トラックを追加";
  $("effectEditReset").hidden=true;
  checkpoint();
  timeline();
  if(forPreset) seek(next[0].start+next[0].duration*.22);
  else motion();
  refreshLocal();
}
function initEffectEditor() {
  const left=document.createElement("div");
  left.className="row";
  left.innerHTML='<button type="button" id="effectSelectAll" class="mini">すべて選択</button><label><input type="checkbox" id="effectMultiToggle"> 複数選択</label>';
  $("domSearch").closest(".field").after(left);
  const section=$("elementFields"), legacy=document.createElement("details");
  legacy.id="effectLegacy";
  legacy.innerHTML="<summary>従来の簡易アニメーション</summary>";
  legacy.append(...section.childNodes);
  section.innerHTML=`<div class="row" role="tablist" aria-label="演出の設定"><button id="effectCustomTab" role="tab" aria-controls="effectCustomPanel">エフェクト</button><button id="effectPresetTab" role="tab" aria-controls="effectPresetPanel">プリセット</button></div>
    <small id="effectTargetSummary"></small>
    <section id="effectCustomPanel" class="effect-editor" role="tabpanel" aria-labelledby="effectCustomTab">
      <div class="row"><label>用途<select id="ef-use"><option value="accent">強調</option><option value="in">登場</option><option value="out">退場</option></select></label>
      <label>開始条件<select id="ef-trigger"><option value="time">指定時刻</option><option value="click">HTML操作Betaのクリック</option></select></label></div>
      <div class="row"><label>開始・検索時刻（秒）<input id="ef-start" type="number" min="0" max="120" step="any" value="0"></label>
      <label>長さ（秒）<input id="ef-duration" type="number" min=".05" max="120" step="any" value=".6"></label>
      <button id="ef-now" type="button">現在位置</button></div>
      <div id="ef-emphasis">
      <div class="row"><label>種類<select id="ef-accentEffect">
        <option value="none">移動・浮き上がり</option><option value="trace">枠線を描く</option><option value="ripple">クリック波紋</option>
        <option value="spotlight">周囲を暗くする</option><option value="shine">光のライン</option><option value="flash">完了フラッシュ</option><option value="shake">短い揺れ</option>
      </select></label><label>動き<select id="ef-shape"><option value="pulse">浮き上がり</option><option value="press">押し込み＋反発</option><option value="enter">従来の登場</option></select></label></div>
      <div class="effect-grid">${effectNumericControls.slice(0,3).map(effectControl).join("")}</div>
      <details><summary>影・輪郭・色・タイミング</summary><div class="effect-grid">${effectNumericControls.slice(3).map(effectControl).join("")}
      <label>輪郭・色の色<input id="ef-accent" type="color" value="#5698ff"></label>
      <label>色の適用先<select id="ef-tint"><option value="none">なし</option><option value="background">背景</option><option value="text">文字</option></select></label>
      <label>拡大の基準<select id="ef-origin"><option value="inherit">素材の設定</option><option value="center">中央</option><option value="top">上</option><option value="bottom">下</option><option value="left">左</option><option value="right">右</option></select></label></div></details>
      </div>
      <div id="ef-transition" class="effect-grid" hidden>
        <label>出方・消え方<select id="tf-method">${transitionOptions()}</select></label>
        <label>方向<select id="tf-direction"><option value="bottom">下</option><option value="top">上</option><option value="left">左</option><option value="right">右</option><option value="horizontal">横に開く</option><option value="vertical">縦に開く</option></select></label>
        <label>距離（px）<input id="tf-distance" type="number" min="0" max="500" step="any"></label>
        <label>倍率<input id="tf-zoom" type="number" min=".05" max="3" step="any"></label>
        <label>ぼかし（px）<input id="tf-softness" type="number" min="0" max="40" step="any"></label>
        <label>円の中心 X（0〜1）<input id="tf-centerX" type="number" min="0" max="1" step="any"></label>
        <label>円の中心 Y（0〜1）<input id="tf-centerY" type="number" min="0" max="1" step="any"></label>
        <label>速度変化<select id="tf-curve"><option value="smooth">両端をなめらかに</option><option value="linear">一定</option><option value="in">加速</option><option value="out">減速</option></select></label>
      </div>
      <div class="row" id="effectEditList"></div><div class="row" id="ef-buttons"></div>
    </section>
    <section id="effectPresetPanel" class="effect-editor" role="tabpanel" aria-labelledby="effectPresetTab" hidden>
      <label>プリセット<select id="ep-preset"><option value="fade">フェードイン</option><option value="rise">下から登場</option><option value="zoom">拡大して登場</option><option value="focus">輪郭で強調</option><option value="cascade">順番に登場</option><option value="mask-wipe">ワイプで登場</option><option value="mask-circle">円形で登場</option></select></label>
      <div class="effect-grid"><label>開始（秒）<input id="ep-start" type="number" min="0" max="120" step="any" value="0"></label>
      <label>長さ（秒）<input id="ep-duration" type="number" min=".05" max="120" step="any" value=".6"></label>
      <label>順序<select id="ep-order"><option value="same">同時</option><option value="forward">要素順</option><option value="reverse">逆順</option></select></label>
      <label>間隔（秒）<input id="ep-gap" type="number" min="0" max="120" step="any" value=".08"></label></div>
      <label>退場<select id="ep-exit">${transitionOptions(true)}</select></label>
      <div id="ep-exit-fields" class="effect-grid" hidden>
        <label>退場開始（秒）<input id="ep-exit-start" type="number" min="0" max="120" step="any" value="2"></label>
        <label>退場の長さ（秒）<input id="ep-exit-length" type="number" min=".05" max="120" step="any" value=".4"></label>
        <label>退場の順序<select id="ep-exit-order"><option value="same">同時</option><option value="forward">要素順</option><option value="reverse">逆順</option></select></label>
        <label>退場の間隔（秒）<input id="ep-exit-gap" type="number" min="0" max="120" step="any" value=".08"></label>
        <label>退場方向<select id="ep-exit-direction"><option value="top">上</option><option value="bottom">下</option><option value="left">左</option><option value="right">右</option></select></label>
      </div>
      <label id="effectIncludeRootWrap"><input id="effectIncludeRoot" type="checkbox"> 外側の要素も含める</label>
      <p id="effectCandidateCount" role="status"></p><div id="effectCandidates" aria-label="適用対象"></div><div class="row" id="ep-buttons"></div>
    </section>`;
  $("effectCustomPanel").prepend(legacy);
  const css=document.createElement("style");
  css.textContent=".effect-editor label{display:block;min-width:0}.effect-editor label>select,.effect-editor label>input:not([type=checkbox]){display:block;width:100%;margin-block:4px 8px}.effect-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 8px}.effect-editor #effectCandidates{max-height:10rem;overflow:auto;overflow-wrap:anywhere;padding:4px}.effect-editor #effectCandidates label{padding:4px}.effect-editor [hidden],.effect-editor[hidden],[id^=effect][hidden]{display:none}";
  document.head.append(css);
  const clearPreview=()=>{effectPreview=[];motion();};
  $("effectCustomTab").onclick=()=>openEffectTab("effect");
  $("effectPresetTab").onclick=()=>{ $("ep-start").value=Number(t.toFixed(3));openEffectTab("preset"); };
  $("ef-use").onchange=updateEffectUse;
  $("tf-method").onchange=updateEffectUse;
  $("ep-exit").onchange=()=>{$("ep-exit-fields").hidden=!$("ep-exit").value;};
  $("ef-now").onclick=()=>{ $("ef-start").value=Number(t.toFixed(3)); };
  $("effectCandidates").onchange=()=>{
    rememberedPresetTargets=new Map([...$("effectCandidates").querySelectorAll("input")].map(input=>[input.dataset.selector,input.checked]));
    showEffectTargetCount();
  };
  $("effectIncludeRoot").onchange=updateEffectEditor;
  $("ep-preset").onchange=()=>{if($("ep-preset").value==="cascade") $("ep-order").value="forward";};
  const reset=btn("新規に戻る",()=>loadEffectControls(),"mini");
  reset.id="effectEditReset";reset.hidden=true;
  const save=btn("トラックを追加",()=>applyEffectEditor(false),"primary");save.id="ef-apply";
  $("ef-buttons").append(btn("試し表示",()=>showEffectPreview(false)),btn("試し表示を解除",clearPreview),reset,save);
  $("ep-buttons").append(btn("試し表示",()=>showEffectPreview(true)),btn("試し表示を解除",clearPreview),btn("プリセットを追加",()=>applyEffectEditor(true),"primary"));
  $("effectSelectAll").onclick=()=>{
    if(!previewDocument)return;
    effectSelection.clear();
    for(const node of effectNodes(previewDocument.body)) effectSelection.add(studioElementSelector(node));
    effectPreview=[];
    editingEffect=null;
    rememberedPresetTargets=null;
    selectedSelector="";
    $("ep-start").value=Number(t.toFixed(3));
    openEffectTab("preset");
    setLocal("motion");
    refreshEffectSelection();
    toggleSide("right",true);
    if(mobile.matches)setPage("cam");
    motion();
  };
  loadEffectControls();
  openEffectTab("effect");
}
function effectControl([key,label,min,max,step]) {
  return `<label>${label}<input id="ef-${key}" type="number" min="${min}" max="${max}" step="${step}"></label>`;
}
initEffectEditor();
