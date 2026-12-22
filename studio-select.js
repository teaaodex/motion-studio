// Keep the original select as the source of form values and change events.
let openSelect = null, closingSelectMenu = null, selectHistoryPending = null, selectSequence = 0;
const enhancedSelects = new WeakMap();

function closeStudioSelect({back=false, focus=true, after}={}) {
  const active = openSelect;
  if (!active) {
    if (after && selectHistoryPending) selectHistoryPending.push(after);
    return false;
  }
  openSelect = null;
  active.button.setAttribute("aria-expanded","false");
  active.button.removeAttribute("aria-activedescendant");
  active.button.removeAttribute("aria-controls");
  active.abort.abort();
  active.menu.inert = true;
  if (motionAllowed()) {
    closingSelectMenu?.remove();
    const menu = active.menu;
    closingSelectMenu = menu;
    menu.classList.add("select-closing");
    const exit = menu.getAnimations?.().find(animation => animation.animationName === "studio-select-exit");
    const endTime = exit?.effect?.getComputedTiming().endTime;
    if (exit && Number.isFinite(endTime) && endTime > 0) {
      const finish = () => {
        clearTimeout(fallback);
        menu.remove();
        if (closingSelectMenu === menu) closingSelectMenu = null;
      };
      const fallback = setTimeout(finish,endTime+50);
      exit.finished.then(finish,finish);
    } else {
      menu.remove();
      closingSelectMenu = null;
    }
  } else active.menu.remove();
  if (focus && active.button.isConnected && !active.button.disabled) active.button.focus({preventScroll:true});
  if (!back && history.state?.studioSelect === active.id) {
    selectHistoryPending = after ? [after] : [];
    history.back();
  } else after?.();
  return true;
}

function studioSelectBack() {
  if (selectHistoryPending) {
    const callbacks=selectHistoryPending;
    selectHistoryPending=null;
    callbacks.forEach(callback=>callback());
    return true;
  }
  return closeStudioSelect({back:true});
}

function searchMenus(host) {
  for (const select of host.querySelectorAll("select:not([multiple])")) enhanceStudioSelect(select);
}

function enhanceStudioSelect(select) {
  if (enhancedSelects.has(select) || select.size > 1 || typeof HTMLElement.prototype.showPopover !== "function") return;
  const wrapper=document.createElement("span"), button=document.createElement("button");
  const label=document.createElement("span"), value=document.createElement("span");
  wrapper.className="studio-select";
  button.type="button";
  button.className="studio-select-trigger";
  button.setAttribute("role","combobox");
  button.setAttribute("aria-expanded","false");
  button.setAttribute("aria-haspopup","listbox");
  label.className="studio-select-label";
  value.className="studio-select-value";
  const id="studio-select-"+(++selectSequence);
  label.id=id+"-label";
  value.id=id+"-value";
  const sourceLabel=select.labels?.[0]?.cloneNode(true);
  sourceLabel?.querySelectorAll("select,button,input").forEach(node=>node.remove());
  label.textContent=select.getAttribute("aria-label") || sourceLabel?.textContent.trim() || "選択";
  button.setAttribute("aria-labelledby",label.id+" "+value.id);
  const arrow=document.createElement("span");
  arrow.className="studio-select-arrow";
  arrow.setAttribute("aria-hidden","true");
  button.append(value,arrow);
  select.before(wrapper);
  wrapper.append(select,label,button);
  const nativeTab=select.getAttribute("tabindex");
  const nativeAria=select.getAttribute("aria-hidden");
  select.setAttribute("aria-hidden","true");
  select.tabIndex=-1;
  select.classList.add("studio-select-native");
  enhancedSelects.set(select,button);
  let refreshQueued=false;
  function refresh() {
    refreshQueued=false;
    value.textContent=select.selectedOptions[0]?.label || "選択";
    button.title=value.textContent;
    button.disabled=select.matches(":disabled");
    if (openSelect?.select===select) {
      if (button.disabled || select.closest("[hidden]")) closeStudioSelect({focus:false});
      else openSelect.fill();
    }
  }
  function queueRefresh() {
    if (!refreshQueued) { refreshQueued=true; queueMicrotask(refresh); }
  }
  // Existing code assigns .value directly as well as sending input/change.
  for (const key of ["value","selectedIndex"]) {
    const property=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,key);
    if (!property?.set) continue;
    Object.defineProperty(select,key,{
      configurable:true,get(){return property.get.call(this);},
      set(next){property.set.call(this,next);queueRefresh();}
    });
  }
  const observer=new MutationObserver(queueRefresh);
  observer.observe(select,{subtree:true,attributes:true,childList:true,characterData:true});
  select.addEventListener("input",queueRefresh);
  select.addEventListener("change",queueRefresh);
  select.addEventListener("click",event=>{
    if (!select.classList.contains("studio-select-native")) return;
    event.preventDefault();
    button.focus({preventScroll:true});
    open();
  });
  button.addEventListener("click",()=>openSelect?.select===select ? closeStudioSelect() : open());
  button.addEventListener("keydown",event=>{
    if (!["ArrowDown","ArrowUp","Home","End"].includes(event.key) || openSelect?.select===select) return;
    event.preventDefault();
    open(event.key);
  });
  refresh();

  function open(key) {
    if (button.disabled || select.matches(":disabled") || selectHistoryPending || openSelect) return;
    closingSelectMenu?.remove();
    closingSelectMenu=null;
    const menu=document.createElement("div");
    menu.className="studio-select-menu";
    menu.setAttribute("popover","manual");
    const list=document.createElement("div");
    list.id=id+"-options";
    list.className="studio-select-options";
    list.setAttribute("role","listbox");
    list.setAttribute("aria-labelledby",label.id);
    const search=document.createElement("input");
    search.type="search";
    search.placeholder="候補を検索";
    search.setAttribute("aria-label","候補を検索");
    search.setAttribute("role","combobox");
    search.setAttribute("aria-autocomplete","list");
    search.setAttribute("aria-expanded","true");
    search.setAttribute("aria-controls",list.id);
    const empty=document.createElement("p");
    empty.textContent="候補がありません";
    empty.className="studio-select-empty";
    empty.setAttribute("role","status");
    menu.append(search,list,empty);
    if (motionAllowed()) menu.classList.add("select-opening");
    (select.closest("dialog[open]") || document.body).append(menu);
    try { menu.showPopover(); }
    catch {
      menu.remove();
      if(nativeTab===null) select.removeAttribute("tabindex"); else select.setAttribute("tabindex",nativeTab);
      if(nativeAria===null) select.removeAttribute("aria-hidden"); else select.setAttribute("aria-hidden",nativeAria);
      select.classList.remove("studio-select-native");
      button.remove();
      label.remove();
      observer.disconnect();
      select.focus();
      return;
    }
    const openedId=id+"-"+(++selectSequence);
    try { history.pushState({...history.state,studioSelect:openedId},""); } catch {}
    const abort=new AbortController(), signal=abort.signal;
    let rows=[], cursor=-1;
    function position() {
      if (!button.isConnected || !button.getClientRects().length) {
        closeStudioSelect({focus:false});
        return;
      }
      const rect=button.getBoundingClientRect();
      const viewport=window.visualViewport;
      const left=viewport?.offsetLeft ?? 0, top=viewport?.offsetTop ?? 0;
      const right=left+(viewport?.width ?? innerWidth), bottom=top+(viewport?.height ?? innerHeight);
      const gap=6, edge=8;
      const below=bottom-rect.bottom-gap-edge, above=rect.top-top-gap-edge;
      const up=below<Math.min(260,menu.scrollHeight) && above>below;
      const width=Math.max(0,Math.min(right-left-2*edge,Math.max(rect.width,190)));
      menu.style.width=width+"px";
      menu.style.left=Math.min(right-edge-width,Math.max(left+edge,rect.left))+"px";
      const available=up?above:below;
      // Keep the list usable when a software keyboard leaves little space beside the field.
      const height=Math.max(44,Math.min(320,available>=104?available:bottom-top-2*edge));
      menu.style.maxHeight=height+"px";
      menu.style.top=Math.max(top+edge,Math.min(bottom-edge-menu.offsetHeight,up?rect.top-gap-menu.offsetHeight:rect.bottom+gap))+"px";
      menu.style.transformOrigin=up?"bottom":"top";
    }
    function highlight(index, scroll=true) {
      cursor=index;
      rows.forEach(({element},i)=>element.classList.toggle("keyboard-current",i===index));
      const row=rows[index];
      for (const control of [button,search]) {
        if(row)control.setAttribute("aria-activedescendant",row.element.id);
        else control.removeAttribute("aria-activedescendant");
      }
      if(row && scroll) {
        const item=row.element.getBoundingClientRect(), viewport=list.getBoundingClientRect();
        if(item.top<viewport.top)list.scrollTop-=viewport.top-item.top;
        if(item.bottom>viewport.bottom)list.scrollTop+=item.bottom-viewport.bottom;
      }
    }
    function choose(option) {
      if (optionDisabled(option) || !option.isConnected || select.matches(":disabled")) return;
      const changed=select.selectedIndex!==option.index;
      select.selectedIndex=option.index;
      closeStudioSelect();
      if (changed) {
        select.dispatchEvent(new Event("input",{bubbles:true}));
        select.dispatchEvent(new Event("change",{bubbles:true}));
      }
    }
    function optionDisabled(option) { return option.disabled || option.parentElement?.matches("optgroup:disabled"); }
    function fill() {
      search.hidden=prefs.search==="off" || (prefs.search!=="always" && select.options.length<9);
      const query=search.hidden?"":search.value.normalize("NFKC").toLowerCase().trim();
      const previouslyActive=rows[cursor]?.option;
      rows=[];
      list.replaceChildren();
      for(const option of select.options) {
        if(option.hidden || option.parentElement?.matches("optgroup[hidden]") || !option.label.normalize("NFKC").toLowerCase().includes(query))continue;
        const item=document.createElement("div");
        item.className="studio-select-option";
        item.id=id+"-option-"+option.index;
        item.setAttribute("role","option");
        item.setAttribute("aria-selected",String(option.selected));
        if(optionDisabled(option))item.setAttribute("aria-disabled","true");
        item.textContent=option.label;
        item.onclick=()=>choose(option);
        list.append(item);
        rows.push({element:item,option});
      }
      empty.hidden=rows.length!==0;
      list.hidden=rows.length===0;
      const current=rows.findIndex(row=>row.option===previouslyActive && !optionDisabled(row.option));
      const selected=rows.findIndex(row=>row.option.selected&&!optionDisabled(row.option));
      const first=rows.findIndex(row=>!optionDisabled(row.option));
      const last=rows.findLastIndex(row=>!optionDisabled(row.option));
      highlight(key==="Home"?first:key==="End"?last:current>=0?current:selected>=0?selected:first,false);
      key=null;
      position();
    }
    openSelect={id:openedId,select,button,menu,abort,fill};
    button.setAttribute("aria-expanded","true");
    button.setAttribute("aria-controls",list.id);
    fill();
    highlight(cursor);
    button.focus({preventScroll:true});
    search.addEventListener("input",fill,{signal});
    document.addEventListener("click",event=>{
      if(menu.contains(event.target)||wrapper.contains(event.target))return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeStudioSelect();
    },{capture:true,signal});
    document.addEventListener("keydown",event=>{
      const key=event.key;
      if(!["Escape","Tab","ArrowDown","ArrowUp","Home","End","Enter"," "].includes(key)) return;
      if (key===" " && event.target===search) return;
      if ((key==="Home" || key==="End") && event.target===search) return;
      if (key==="Tab") { closeStudioSelect(); return; }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (key==="Escape") { closeStudioSelect(); return; }
      if (key==="Enter" || key===" ") { if(rows[cursor])choose(rows[cursor].option); return; }
      const step=(key==="ArrowUp"||key==="End")?-1:1;
      let at=key==="Home"?0:key==="End"?rows.length-1:cursor+step;
      while(at>=0&&at<rows.length&&optionDisabled(rows[at].option))at+=step;
      if(at>=0&&at<rows.length)highlight(at);
    },{capture:true,signal});
    window.addEventListener("scroll",event=>{
      if(!menu.contains(event.target))position();
    },{capture:true,signal,passive:true});
    window.addEventListener("resize",position,{signal});
    window.visualViewport?.addEventListener("resize",position,{signal});
    window.visualViewport?.addEventListener("scroll",position,{signal});
  }
}

function installStudioSelects() {
  searchMenus(document);
  new MutationObserver(records=>{
    for(const record of records) {
      if(record.type==="childList") {
        for(const node of record.addedNodes) {
          if(node.nodeType!==1)continue;
          if(node.matches("select:not([multiple])"))enhanceStudioSelect(node);
          else searchMenus(node);
        }
      }
      if(record.type==="attributes" && record.target.matches("fieldset")) {
        for(const select of record.target.querySelectorAll("select")) {
          const button=enhancedSelects.get(select);
          if(button)button.disabled=select.matches(":disabled");
        }
      }
    }
    if(openSelect && (!openSelect.button.isConnected || !openSelect.button.getClientRects().length))
      closeStudioSelect({focus:false});
  }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["disabled","hidden"]});
}
