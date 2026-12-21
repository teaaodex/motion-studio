import argparse,json,math,os,shutil,subprocess,sys
from fractions import Fraction
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image
from io import BytesIO

def exact_rate(value):
 f=Fraction(str(value))
 f={Fraction("23.976"):Fraction(24000,1001),Fraction("29.97"):Fraction(30000,1001),Fraction("59.94"):Fraction(60000,1001)}.get(f,f)
 if f<=0:raise ValueError("FPS must be positive")
 return f

def frame_count(start,end,fps):
 return math.ceil((Fraction(str(end))-Fraction(str(start)))*exact_rate(fps))

def main():
 p=argparse.ArgumentParser(description='HTML Motion Studio HQ: offline lossless rendering')
 p.add_argument('project',type=Path); p.add_argument('--out',type=Path,default=Path('frames')); p.add_argument('--width',type=int); p.add_argument('--height',type=int); p.add_argument('--fps',type=exact_rate); p.add_argument('--ss',type=float); p.add_argument('--format',choices=['png','ffv1','prores','mp4']); p.add_argument('--chromium'); p.add_argument('--transparent',action='store_true'); p.add_argument('--start',type=Fraction); p.add_argument('--end',type=Fraction); p.add_argument('--frame',type=int); p.add_argument('--bitrate'); a=p.parse_args()
 d=json.loads(a.project.read_text(encoding='utf-8'))
 out=d.get('output') or d.get('global',{}).get('output') or {}
 st=d.get('studio',{}); settings=st.get('render',{})
 for k,v in [('width',3840),('height',2160),('fps',60),('ss',2),('format','png')]:
  if getattr(a,k) is None:setattr(a,k,out.get(k,v))
 if a.format not in ['png','mp4','ffv1','prores']:p.error('Unknown format')
 if a.start is None and a.end is None and a.frame is None:
  if settings.get('range')=='frame':a.frame=settings['frame']
  if settings.get('range')=='range':a.start,a.end=settings['from'],settings['to']
 if a.frame is not None:a.format='png'
 a.bitrate=a.bitrate or str(settings.get('bitrate',16))+'M'
 a.fps=exact_rate(a.fps); rate=str(a.fps)
 if a.format=='mp4' and (a.width%2 or a.height%2):p.error('MP4 needs even dimensions')
 if min(a.width,a.height,a.fps)<1 or not 1<=a.ss<=4: p.error('Invalid resolution, fps or supersampling')
 if d.get('schemaVersion')==3:
  g=d['global']; m=d.get('materials',[]); flat=[dict(t,selector=x['selector']) for x in m for t in x.get('animations',[])]
  if all('order' in t for t in flat):flat.sort(key=lambda t:t['order'])
  d=dict(html=d['html'],duration=g['duration'],keys=g.get('camera',{}).get('keyframes',[]),cam=g.get('camera',{}).get('current',{}),ease=g.get('camera',{}).get('ease','smooth'),bg=g.get('stage',{}).get('background'),tracks=flat,actions=sorted([dict(t,selector=x['selector']) for x in m for t in x.get('actions',[])],key=lambda t:(t['start'],t.get('order',0))))
 duration=Fraction(str(d['duration']))
 a.transparent=a.transparent or d.get('bg')=='transparent' or out.get('alpha') is True
 start=Fraction(0) if a.start is None else Fraction(str(a.start))
 end=duration if a.end is None else Fraction(str(a.end))
 if a.transparent and a.format=='mp4':p.error('MP4 does not support transparency; use PNG, FFV1 or ProRes')
 if not 0<=start<end<=duration:p.error('Invalid time range')
 if a.frame is not None:
  if not 0<=a.frame<=math.ceil(duration*a.fps):p.error('Frame out of bounds')
  start=min(duration,a.frame/a.fps)
 n=1 if a.frame is not None else frame_count(start,end,a.fps); a.out.mkdir(parents=True,exist_ok=True)
 if any(a.out.glob('frame_*.png')): p.error('Output folder already contains frames; choose an empty folder')
 keys=sorted(d.get('keys',[]),key=lambda k:k['t']); defaults=dict(x=0,y=0,z=1,rx=0,ry=0,rz=0,p=1000)
 def camera(t):
  if not keys:return defaults|d.get('cam',{})
  left=right=keys[0]
  for k in keys:
   if k['t']<=t:left=k
   if k['t']>=t:right=k;break
  else:right=keys[-1]
  u=0 if left==right else max(0,min(1,(t-left['t'])/(right['t']-left['t'])))
  if d.get('ease')=='smooth':u=u*u*(3-2*u)
  if d.get('ease')=='cinematic':u=u**3*(u*(u*6-15)+10)
  return {k:(defaults|left['cam'])[k]*(1-u)+(defaults|right['cam'])[k]*u for k in defaults}
 with sync_playwright() as pw:
  exe=a.chromium or (None if Path(pw.chromium.executable_path).exists() else shutil.which('chromium') or shutil.which('chromium-browser')); browser=pw.chromium.launch(executable_path=exe)
  # Fixed logical viewport; output density is independent of editor size.
  legacy_w,legacy_h={'desktop':(960,540),'phone':(390,844),'tablet':(768,1024)}.get(out.get('screen'),(960,540)); webw=int(st.get('webW',legacy_w)); webh=int(st.get('webH',legacy_h)); vw=webw+140; vh=max(1,round(vw*a.height/a.width)); scale=a.width/vw*a.ss
  context=browser.new_context(service_workers='block',accept_downloads=False,viewport={'width':vw,'height':vh},device_scale_factor=scale,offline=True)
  context.route('**/*',lambda route:route.abort()); page=context.new_page(); failures=set(); page.on('requestfailed',lambda r: failures.add(r.resource_type) if r.resource_type in ('image','font','stylesheet') else None); page.set_content('''<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}#stage{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden}iframe{position:absolute;width:960px;height:540px;border:0;border-radius:12px;background:white;transform-origin:center}</style><div id="stage"><iframe sandbox="allow-same-origin"></iframe></div>''')
  interactive=st.get('interaction')
  if interactive:
   if interactive.get('version')!=1: p.error('Unsupported interaction version')
   events=interactive['events']
   if any(e['time']<0 or e['time']>float(duration) for e in events) or events!=sorted(events,key=lambda e:e['time']):p.error('Invalid interaction timeline')
   page.clock.install(time=__import__('datetime').datetime(2025,1,1))
   page.clock.pause_at(__import__('datetime').datetime(2025,1,1,0,0,1))
   source=Path(__file__).with_name('interaction.js').read_text(encoding='utf-8')
   runtime=source[:source.index('function validateInteraction')]
   page.add_script_tag(content=runtime)
   page.locator('iframe').evaluate("(el,[html,w,h,filter])=>new Promise(resolve=>{el.setAttribute('sandbox','allow-scripts');el.style.width=w+'px';el.style.height=h+'px';el.style.filter=filter;el.onload=()=>resolve(true);el.srcdoc=interactionDocument(html);})",[d['html'],webw,webh,st.get('finish','none')])
   target=page.frames[1]
   if not target.evaluate("typeof motionApplyEvent==='function'"):raise RuntimeError('Interactive runtime did not initialize')
   target.evaluate("async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))}")
   event_index=0
   elapsed_ms=0
  else:
   page.locator('iframe').evaluate('''(el,[html,w,h,filter])=>new Promise(resolve=>{el.onload=()=>resolve(true);el.style.width=w+'px';el.style.height=h+'px';el.style.filter=filter;el.srcdoc=html})''',[d['html'],webw,webh,st.get('finish','none')]); missing=page.evaluate('''async()=>{let doc=document.querySelector('iframe').contentDocument;await doc.fonts.ready;await Promise.all([...doc.images].map(i=>i.decode().catch(()=>{})));return {images:[...doc.images].filter(i=>!i.naturalWidth).length,fonts:[...doc.fonts].filter(f=>f.status==='error').length};}''');
   if missing['images'] or missing['fonts'] or failures: print(f'Warning: missing resources in offline render: {missing}, failed types: {sorted(failures)}. Embed assets before final export.',file=sys.stderr)
  if not interactive:
   page.frames[1].evaluate("""()=>{for(const x of document.querySelectorAll('[data-ms-scroll-y]'))x.scrollTo(+x.dataset.msScrollX,+x.dataset.msScrollY);for(const x of document.querySelectorAll('dialog[data-ms-dialog]')){x.close();x.showModal();}}""")
  page.evaluate('''bg=>document.querySelector('#stage').style.background=bg''','transparent' if a.transparent else d.get('bg') or '#343e60')
  effects_source=Path(__file__).with_name('effects.js').read_text(encoding='utf-8')
  page.frames[1].evaluate("()=>{"+effects_source+";window.motionStudioEffects={applyStudioEffects,clearStudioEffectVisuals};}")
  for i in range(n):
   now=float(start+i/a.fps); c=camera(now)
   if interactive:
    frame_ms=round(now*1000)
    while event_index<len(events) and events[event_index]['time']<=now:
     event=events[event_index]; event_ms=round(event['time']*1000)
     if event_ms>elapsed_ms:page.clock.run_for(event_ms-elapsed_ms)
     target.evaluate("event=>motionApplyEvent(event)",event)
     elapsed_ms=event_ms;event_index+=1
    if frame_ms>elapsed_ms:page.clock.run_for(frame_ms-elapsed_ms)
    elapsed_ms=frame_ms
   page.evaluate('''({c,t,tracks,actions})=>{let s=document.querySelector('#stage'),f=document.querySelector('iframe'),b=Math.min(s.clientWidth/(f.offsetWidth+140),s.clientHeight/(f.offsetHeight+110));s.style.perspective=(c.p*b)+'px';f.style.transform=`translate(${c.x*b}px,${c.y*b}px) scale(${b*c.z}) rotateX(${c.rx}deg) rotateY(${c.ry}deg) rotateZ(${c.rz}deg)`;}''',{'c':c,'t':now})
   page.frames[1].evaluate('''({tracks,actions,t,live,recorded,events})=>{function applyMotion(doc,tracks,t){motionStudioEffects.clearStudioEffectVisuals(doc);for(const a of doc.getAnimations()){if(a.id==='motion-studio-track')a.cancel();else if(!live){a.pause();a.currentTime=t*1000}}for(const tr of tracks){if(tr.off||tr.kind==='effect')continue;let nodes=doc.querySelectorAll(tr.selector);for(const node of nodes){let a=node.animate(tr.keyframes,{duration:(tr.full||tr.duration)*1000,fill:'both',easing:tr.easing||'linear'});a.id='motion-studio-track';a.pause();a.currentTime=((tr.offset||0)+Math.max(0,Math.min(tr.duration,t-(tr.start||0))))*1000;}}}applyMotion(document,tracks,t);motionStudioEffects.applyStudioEffects(document,tracks,t,events);const owned=new Set(recorded.flatMap(selector=>[...document.querySelectorAll(selector)]));const targets=new Map();for(const a of actions){if(a.off)continue;for(const node of document.querySelectorAll(a.selector)){if(!node.matches('textarea,input:not([type]),input[type=text],input[type=search],input[type=email],input[type=url],input[type=tel]'))continue;if(owned.has(node))continue;if(!targets.has(node))targets.set(node,node.defaultValue);if(t>=a.start){let chars=Array.from(a.text);targets.set(node,chars.slice(0,Math.floor(chars.length*Math.min(1,(t-a.start)/a.duration)+1e-8)).join(''))}}}for(const [node,value] of targets)node.value=value;}''',{'tracks':d.get('tracks',[]),'actions':d.get('actions',[]),'t':now,'live':bool(interactive),'events':events[:event_index] if interactive else [],'recorded':list(dict.fromkeys(e['selector'] for e in events[:event_index] if e['type']=='input')) if interactive else []})
   raw=page.screenshot(omit_background=a.transparent,scale='device'); im=Image.open(BytesIO(raw)); im=im.resize((a.width,a.height),Image.Resampling.LANCZOS); im.save(a.out/f'frame_{i:06d}.png'); print(f'\r{i+1}/{n}',end='',flush=True)
  browser.close()
 print()
 if a.format!='png':
  codec,ext={
   'ffv1':(['-c:v','ffv1','-level','3','-pix_fmt','bgra'],'mkv'),
   'prores':(['-c:v','prores_ks','-profile:v','4','-pix_fmt','yuva444p10le'],'mov'),
   'mp4':(['-c:v','libx264','-pix_fmt','yuv420p','-b:v',a.bitrate,'-movflags','+faststart'],'mp4')
  }[a.format]
  subprocess.run(['ffmpeg','-n','-framerate',rate,'-i',str(a.out/'frame_%06d.png'),*codec,str(a.out/f'clip.{ext}')],check=True)
if __name__=='__main__':main()
