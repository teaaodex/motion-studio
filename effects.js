// Frame-time element effects shared by the browser and the PC renderer.
const effectDefaults = Object.freeze({
  shape:"pulse", x:0, y:-16, scale:1.05, opacity:1,
  shadow:6, blur:18, spread:0, outline:0, accent:"#5698ff",
  tint:"none", tintStrength:0, hold:.2, rebound:0, origin:"inherit"
});
const effectPresets = Object.freeze({
  fade:{shape:"enter",y:0,scale:1,opacity:0},
  rise:{shape:"enter",y:24,scale:1,opacity:0},
  zoom:{shape:"enter",y:0,scale:.82,opacity:.2},
  focus:{shape:"pulse",y:0,scale:1,outline:3},
  cascade:{shape:"enter",y:18,scale:.96,opacity:0}
});

function checkedEffect(value) {
  const p={...effectDefaults,...value};
  const bounds={x:[-500,500],y:[-500,500],scale:[.2,3],opacity:[0,1],
    shadow:[0,80],blur:[0,100],spread:[-40,60],outline:[0,24],tintStrength:[0,1],hold:[0,.65],rebound:[0,.5]};
  for(const [key,[min,max]] of Object.entries(bounds)) {
    if(!Number.isFinite(p[key])||p[key]<min||p[key]>max) throw Error("エフェクトの数値が範囲外です: "+key);
  }
  if (!["pulse","enter","press"].includes(p.shape) ||
      !["none","background","text"].includes(p.tint) ||
      !["inherit","center","top","bottom","left","right"].includes(p.origin) ||
      !/^#[a-f\d]{6}$/i.test(p.accent)) throw Error("エフェクトの設定が不正です");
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
  const layers=new Map();
  for(const track of tracks) {
    if(track.kind!=="effect" || track.off) continue;
    const p=checkedEffect(track.params);
    for(const node of doc.querySelectorAll(track.selector)) {
      const start=resolveEffectStart(track,doc,node,events);
      if(start===null || time<start || time>=start+track.duration) continue;
      const phase=effectEnvelope(p,((track.offset||0)+time-start)/(track.full||track.duration));
      const strength=Math.max(0,phase);
      let layer=layers.get(node);
      if(!layer) {
        layer={x:0,y:0,scale:1,opacity:1,shadows:[],outline:null,tint:null,origin:"inherit"};
        layers.set(node,layer);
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
  return layers;
}

function applyStudioEffects(doc, tracks, time, events=[]) {
  for(const [node,layer] of evaluateStudioEffects(doc,tracks,time,events)) {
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
    if(!Object.keys(frame).length) continue;
    const animation=node.animate([frame,frame],{duration:1,fill:"both"});
    animation.id="motion-studio-track";
    animation.pause();
    animation.currentTime=0;
  }
}

if(typeof module!=="undefined") module.exports={effectDefaults,effectPresets,checkedEffect,effectEnvelope,evaluateStudioEffects};
