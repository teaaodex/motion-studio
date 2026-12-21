// Frame-time element effects shared by the browser and the PC renderer.
const effectDefaults = Object.freeze({
  shape:"pulse", x:0, y:-16, scale:1.05, opacity:1,
  shadow:6, blur:18, spread:0, outline:0, accent:"#5698ff",
  tint:"none", tintStrength:0, hold:.2, rebound:0, origin:"inherit",
  accentEffect:"none", extent:100, cycles:3
});
const effectPresets = Object.freeze({
  fade:{shape:"enter",y:0,scale:1,opacity:0},
  rise:{shape:"enter",y:24,scale:1,opacity:0},
  zoom:{shape:"enter",y:0,scale:.82,opacity:.2},
  focus:{shape:"pulse",y:0,scale:1,outline:3},
  cascade:{shape:"enter",y:18,scale:.96,opacity:0}
});

const transitionDefaults = Object.freeze({
  phase:"in", method:"fade", direction:"bottom", distance:24, zoom:.75,
  softness:12, centerX:.5, centerY:.5, curve:"smooth"
});
const transitionKinds = ["fade","move","zoom","wipe","open","circle","blur","cut"];
const accentKinds = ["none","trace","ripple","spotlight","shine","flash","shake"];
const effectVisuals = new WeakMap();

function checkedTransition(value) {
  const p={...transitionDefaults,...value};
  for (const [key,min,max] of [["distance",0,500],["zoom",.05,3],["softness",0,40],["centerX",0,1],["centerY",0,1]]) {
    if (!Number.isFinite(p[key]) || p[key]<min || p[key]>max) throw Error("登場・退場の数値が範囲外です: "+key);
  }
  if (!["in","out"].includes(p.phase)||!transitionKinds.includes(p.method)||
      !["left","right","top","bottom","horizontal","vertical"].includes(p.direction)||
      !["linear","smooth","in","out"].includes(p.curve)) throw Error("登場・退場の設定が不正です");
  return Object.fromEntries(Object.keys(transitionDefaults).map(key=>[key,p[key]]));
}

function transitionEasing(progress, curve) {
  const p=Math.min(1,Math.max(0,progress));
  if(curve==="in") return p*p;
  if(curve==="out") return p*(2-p);
  if(curve==="smooth") return p*p*(3-2*p);
  return p;
}

function transitionFrame(params, progress) {
  const eased=transitionEasing(progress,params.curve);
  const shown=params.method==="cut" ? (params.phase==="in"?1:0) : params.phase==="in"?eased:1-eased;
  const hidden=1-shown;
  const frame={opacity:shown,x:0,y:0,scale:1,clip:null,blur:0};
  if(params.method==="move") {
    frame.x=(params.direction==="left"?-1:params.direction==="right"?1:0)*params.distance*hidden;
    frame.y=(params.direction==="top"?-1:params.direction==="bottom"?1:0)*params.distance*hidden;
  } else if(params.method==="zoom") frame.scale=1+(params.zoom-1)*hidden;
  else if(params.method==="blur") frame.blur=params.softness*hidden;
  else if(shown>0 && shown<1 && ["wipe","open","circle"].includes(params.method)) {
    frame.opacity=1;
    if(params.method==="circle") frame.clip={circle:[params.centerX,params.centerY,shown]};
    else {
      const d=params.direction;
      const vertical=["top","bottom","vertical"].includes(d);
      frame.clip={insets:params.method==="open"
        ? vertical?[hidden/2,0,hidden/2,0]:[0,hidden/2,0,hidden/2]
        : d==="top"?[0,0,hidden,0]:d==="bottom"?[hidden,0,0,0]:d==="right"?[0,0,0,hidden]:[0,hidden,0,0]};
    }
  }
  return frame;
}

function clearStudioEffectVisuals(doc) {
  const owned=effectVisuals.get(doc);
  if(!owned) return;
  owned.overlay?.remove();
  for(const [node,value] of owned.markers) {
    if(value===null) node.removeAttribute("data-ms-capture-effect");
    else node.setAttribute("data-ms-capture-effect",value);
  }
  effectVisuals.delete(doc);
}

function checkedEffect(value) {
  const p={...effectDefaults,...value};
  const bounds={x:[-500,500],y:[-500,500],scale:[.2,3],opacity:[0,1],
    shadow:[0,80],blur:[0,100],spread:[-40,60],outline:[0,24],tintStrength:[0,1],hold:[0,.65],rebound:[0,.5],extent:[1,400],cycles:[1,12]};
  for(const [key,[min,max]] of Object.entries(bounds)) {
    if(!Number.isFinite(p[key])||p[key]<min||p[key]>max) throw Error("エフェクトの数値が範囲外です: "+key);
  }
  if (!["pulse","enter","press"].includes(p.shape) ||
      !["none","background","text"].includes(p.tint) ||
      !["inherit","center","top","bottom","left","right"].includes(p.origin) ||
      !/^#[a-f\d]{6}$/i.test(p.accent) || !accentKinds.includes(p.accentEffect)) throw Error("エフェクトの設定が不正です");
  return Object.fromEntries(Object.keys(effectDefaults).map(key=>[key,p[key]]));
}

function effectEnvelope(params, progress) {
  const p=Math.max(0,Math.min(1,progress));
  const smooth = x => x*x*(3-2*x);
  if(params.shape==="enter") return 1-smooth(p);
  const peak=.28, release=peak+params.hold;
  if(p<peak) {
    if(params.shape==="press") {
      return p<.09 ? -.35*smooth(p/.09) : -.35+1.35*smooth((p-.09)/(.28-.09));
    }
    return smooth(p/peak);
  }
  if(p<=release) return 1;
  const tail=(p-release)/(1-release);
  return 1-smooth(tail)-params.rebound*Math.sin(Math.PI*tail)*tail;
}

function resolveEffectStart(track, doc, node, events) {
  if(!track.trigger) return track.start || 0;
  for(const item of events) {
    if(item.type!=="click" || item.time < (track.trigger.from || 0)-1e-8) continue;
    if(item.selector===track.selector) return item.time+(track.trigger.offset||0)+(track.start-(track.trigger.anchor??track.start));
    let clicked;
    try { clicked=doc.querySelector(item.selector); } catch {}
    if(clicked && node.contains(clicked)) return item.time+(track.trigger.offset||0)+(track.start-(track.trigger.anchor??track.start));
  }
  return null;
}

function evaluateStudioEffects(doc, tracks, time, events=[]) {
  const layers=new Map(), transitions=new Map();
  function layerFor(node) {
    if(!layers.has(node)) layers.set(node,{x:0,y:0,scale:1,opacity:1,shadows:[],outline:null,tint:null,origin:"inherit",clip:null,blur:0,accents:[]});
    return layers.get(node);
  }
  for(const track of tracks) {
    if(track.kind!=="effect" || track.off) continue;
    const p=track.transition ? null : checkedEffect(track.params);
    for(const node of doc.querySelectorAll(track.selector)) {
      const start=resolveEffectStart(track,doc,node,events);
      if(start===null) continue;
      if (track.transition) {
        const state=transitions.get(node)||{first:null,current:null};
        const entry={track,start};
        if(!state.first || start<state.first.start) state.first=entry;
        if(start<=time+1e-8 && (!state.current || start>=state.current.start)) state.current=entry;
        transitions.set(node,state);
        continue;
      }
      if(time<start || time>=start+track.duration) continue;
      const progress=((track.offset||0)+time-start)/(track.full||track.duration);
      const phase=effectEnvelope(p,progress);
      const strength=Math.max(0,phase);
      const layer=layerFor(node);
      if(p.accentEffect==="shake") {
        const shake=Math.sin(progress*Math.PI*2*p.cycles)*(1-progress);
        layer.x+=p.x*shake;
        layer.y+=p.y*shake;
        continue;
      }
      if(p.accentEffect!=="none") {
        layer.accents.push({params:p,progress,strength,event:track.trigger?events.find(item=>item.type==="click"&&item.time>=(track.trigger.from||0)-1e-8&&(item.selector===track.selector||node.contains(doc.querySelector(item.selector)))):null,
          selector:track.selector});
        continue;
      }
      layer.x+=p.x*phase;
      layer.y+=p.y*phase;
      layer.scale*=Math.max(.05,1+(p.scale-1)*phase);
      layer.opacity*=1+(p.opacity-1)*strength;
      if(p.origin!=="inherit") layer.origin=p.origin;
      if(p.shadow && strength>0) layer.shadows.push("0 "+p.shadow*strength+"px "+p.blur*strength+"px "+p.spread*strength+"px rgba(0,0,0,"+.35*strength+")");
      if(p.outline && strength>0) layer.outline={width:p.outline*strength,color:p.accent};
      if(p.tint!=="none" && strength*p.tintStrength>0) layer.tint={property:p.tint==="text"?"color":"backgroundColor",color:p.accent,amount:strength*p.tintStrength};
    }
  }
  for(const [node,state] of transitions) {
    const {current,first}=state;
    if(!current) {
      if(first.track.transition.phase==="in") layerFor(node).opacity=0;
      continue;
    }
    const {track,start}=current;
    const progress=((track.offset||0)+Math.min(track.duration,Math.max(0,time-start)))/(track.full||track.duration);
    const appearance=transitionFrame(track.transition,progress);
    const layer=layerFor(node);
    layer.opacity*=appearance.opacity;
    layer.x+=appearance.x;
    layer.y+=appearance.y;
    layer.scale*=appearance.scale;
    layer.clip=appearance.clip;
    layer.blur=appearance.blur;
  }
  return layers;
}

function applyStudioEffects(doc, tracks, time, events=[]) {
  const layers=evaluateStudioEffects(doc,tracks,time,events);
  const owned={overlay:null,markers:new Map()};
  for(const [node,layer] of layers) {
    const base=doc.defaultView.getComputedStyle(node), frame={};
    if(layer.x || layer.y || layer.scale!==1) {
      frame.transform="translate("+layer.x+"px,"+layer.y+"px) scale("+layer.scale+")"+(base.transform==="none"?"":" "+base.transform);
      if(layer.origin!=="inherit") frame.transformOrigin=layer.origin;
    }
    if(layer.opacity!==1) frame.opacity=Number(base.opacity)*layer.opacity;
    if(layer.outline) layer.shadows.unshift("0 0 0 "+layer.outline.width+"px "+layer.outline.color);
    if(layer.shadows.length) frame.boxShadow=[...layer.shadows,...(base.boxShadow==="none"?[]:[base.boxShadow])].join(", ");
    if(layer.tint) {
      const {property,color,amount}=layer.tint;
      frame[property]="color-mix(in srgb, "+color+" "+amount*100+"%, "+base[property]+")";
    }
    if(layer.clip) {
      if(layer.clip.insets) frame.clipPath="inset("+layer.clip.insets.map(v=>v*100+"%").join(" ")+")";
      else {
        const [x,y,progress]=layer.clip.circle;
        const width=node.offsetWidth || node.getBoundingClientRect().width;
        const height=node.offsetHeight || node.getBoundingClientRect().height;
        const radius=Math.hypot(width*Math.max(x,1-x),height*Math.max(y,1-y))*progress;
        frame.clipPath="circle("+radius+"px at "+x*100+"% "+y*100+"%)";
      }
    }
    if(layer.blur>0) frame.filter=(base.filter==="none"?"":base.filter+" ")+"blur("+layer.blur+"px)";
    if(layer.clip || layer.blur>0) {
      owned.markers.set(node,node.getAttribute("data-ms-capture-effect"));
      node.setAttribute("data-ms-capture-effect",JSON.stringify({clip:layer.clip,blur:layer.blur}));
    }
    if(!Object.keys(frame).length) continue;
    const animation=node.animate([frame,frame],{duration:1,fill:"both"});
    animation.id="motion-studio-track";
    animation.pause();
    animation.currentTime=0;
  }
  for(const [node,layer] of layers) {
    if(!layer.opacity || !layer.accents.length) continue;
    owned.overlay=drawStudioAccents(doc,owned.overlay,node,layer.accents);
  }
  if(owned.overlay || owned.markers.size) effectVisuals.set(doc,owned);
}

function drawStudioAccents(doc, overlay, node, accents) {
  if(!doc.body || !node.getClientRects().length) return overlay;
  const rect=node.getBoundingClientRect(), view=doc.defaultView;
  if(!overlay) {
    overlay=doc.createElement("div");
    overlay.dataset.msEffectOverlay="";
    overlay.setAttribute("aria-hidden","true");
    overlay.style.cssText="position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:2147483647";
    doc.body.append(overlay);
  }
  function box(parent,x,y,w,h,style) {
    if(w<=0||h<=0)return null;
    const element=doc.createElement("div");
    Object.assign(element.style,{position:"absolute",left:x+"px",top:y+"px",width:w+"px",height:h+"px",boxSizing:"border-box"},style);
    parent.append(element);
    return element;
  }
  let {left:x,top:y,width:w,height:h}=rect;
  for(const {params:p,progress,strength,event,selector} of accents) {
    if(p.accentEffect==="trace") {
      const thick=Math.max(1,p.outline||2), length=2*(w+h)*progress;
      box(overlay,x,y,Math.min(w,length),thick,{background:p.accent});
      box(overlay,x+w-thick,y,thick,Math.min(h,length-w),{background:p.accent});
      const lower=Math.min(w,length-w-h);
      box(overlay,x+w-lower,y+h-thick,lower,thick,{background:p.accent});
      const left=Math.min(h,length-2*w-h);
      box(overlay,x,y+h-left,thick,left,{background:p.accent});
    } else if(p.accentEffect==="ripple") {
      const ratioX=event?.selector===selector && Number.isFinite(event.rx)?event.rx:.5;
      const ratioY=event?.selector===selector && Number.isFinite(event.ry)?event.ry:.5;
      const cx=x+w*ratioX,cy=y+h*ratioY;
      const size=Math.max(1,p.extent*progress);
      box(overlay,cx-size/2,cy-size/2,size,size,{border:Math.max(1,p.outline||2)+"px solid "+p.accent,borderRadius:"50%",opacity:String(1-progress)});
    } else if(p.accentEffect==="spotlight") {
      const pad=p.extent/10, left=Math.max(0,x-pad), top=Math.max(0,y-pad),
        right=Math.min(view.innerWidth,x+w+pad), bottom=Math.min(view.innerHeight,y+h+pad);
      const shade={background:"black",opacity:String(.2+.7*(1-p.opacity))};
      shade.opacity=String(Number(shade.opacity)*strength);
      box(overlay,0,0,view.innerWidth,top,shade);
      box(overlay,0,bottom,view.innerWidth,view.innerHeight-bottom,shade);
      box(overlay,0,top,left,bottom-top,shade);
      box(overlay,right,top,view.innerWidth-right,bottom-top,shade);
    } else if(p.accentEffect==="shine") {
      const region=box(overlay,x,y,w,h,{overflow:"hidden",borderRadius:view.getComputedStyle(node).borderRadius});
      if(region) box(region,(w+p.extent)*progress-p.extent,0,p.extent,h,{background:"linear-gradient(90deg, transparent, "+p.accent+", transparent)",opacity:".55"});
    } else if(p.accentEffect==="flash") {
      box(overlay,x,y,w,h,{background:p.accent,opacity:String((1-progress)*.55),borderRadius:view.getComputedStyle(node).borderRadius});
    }
  }
  return overlay;
}

// The bundled DOM capture library does not parse clip-path or filter. This hook
// applies only Studio-authored shapes in the same local coordinates as its painter.
function MotionStudioCaptureEffect(ctx,effect,bounds) {
  if(effect.clip) {
    ctx.beginPath();
    if(effect.clip.insets) {
      const [t,r,b,l]=effect.clip.insets;
      ctx.rect(bounds.left+l*bounds.width,bounds.top+t*bounds.height,
        Math.max(0,bounds.width*(1-l-r)),Math.max(0,bounds.height*(1-t-b)));
    } else if(effect.clip.circle) {
      const [x,y,p]=effect.clip.circle;
      const radius=Math.hypot(bounds.width*Math.max(x,1-x),bounds.height*Math.max(y,1-y))*p;
      ctx.arc(bounds.left+x*bounds.width,bounds.top+y*bounds.height,radius,0,Math.PI*2);
    }
    ctx.clip();
  }
}

// Blur the composed subtree once. Filtering separate paint calls clips shadows
// and makes adjacent shapes bleed through each other at their shared edges.
async function MotionStudioRenderStack(renderer,stack) {
  const blur=stack.element.container.motionEffect?.blur;
  if(!blur) return renderer.renderStackContent(stack);
  renderer.applyEffects([]);
  const destination=renderer.ctx, source=destination.canvas;
  if(typeof destination.filter!=="string") throw Error("このブラウザのCanvasはぼかし描画に非対応です。PCレンダリングを使用してください");
  const pixels=source.width*source.height;
  const used=renderer.motionBlurPixels||0;
  if(used+pixels>33554432) throw Error("ぼかし描画のGPUメモリ上限を超えました。PCレンダリングを使用してください");
  const surface=document.createElement("canvas");
  surface.width=source.width;
  surface.height=source.height;
  const context=surface.getContext("2d");
  if(!context) throw Error("ぼかし描画用Canvasを確保できません。PCレンダリングを使用してください");
  const matrix=destination.getTransform();
  context.setTransform(matrix);
  context.textBaseline=destination.textBaseline;
  renderer.motionBlurPixels=used+pixels;
  renderer.ctx=context;
  try {
    await renderer.renderStackContent(stack);
    renderer.applyEffects([]);
    destination.save();
    try {
      destination.setTransform(1,0,0,1,0,0);
      destination.filter="blur("+blur*Math.hypot(matrix.a,matrix.b)+"px)";
      destination.drawImage(surface,0,0);
    } finally { destination.restore(); }
  } finally {
    renderer.applyEffects([]);
    renderer.ctx=destination;
    renderer.motionBlurPixels=used;
    surface.width=surface.height=1;
  }
}

function MotionStudioReadCaptureEffect(node) {
  const raw=node.getAttribute("data-ms-capture-effect");
  if(!raw)return null;
  try {
    const value=JSON.parse(raw);
    if(!value || !Number.isFinite(value.blur) || value.blur<0 || value.blur>40)return null;
    if(value.clip) {
      const sequence=value.clip.insets||value.clip.circle;
      const n=value.clip.insets?4:3;
      if(!Array.isArray(sequence)||sequence.length!==n||sequence.some(x=>!Number.isFinite(x)||x<0||x>1))return null;
    }
    return value;
  } catch { return null; }
}

if(typeof module!=="undefined") module.exports={effectDefaults,effectPresets,checkedEffect,effectEnvelope,evaluateStudioEffects,checkedTransition,transitionFrame};
