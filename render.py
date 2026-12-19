import argparse,json,math,os,shutil,subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image
from io import BytesIO
from fractions import Fraction

def rate(s):
 return Fraction({'23.976':'24000/1001','29.97':'30000/1001','59.94':'60000/1001'}.get(str(s),str(s)))

def settings(a,d):
 out=d.get('output') or {}
 a.width=a.width or int(out.get('width',3840))
 a.height=a.height or int(out.get('height',2160))
 a.fps=rate(a.fps or out.get('fps',60))
 a.ss=a.ss or float(out.get('ss',2))
 a.format=a.format or out.get('format','png')
 a.transparent=a.transparent or out.get('alpha',False)
 if min(a.width,a.height,a.fps)<1 or not 1<=a.ss<=4 or a.format not in ('png','ffv1','prores'):raise ValueError('Invalid output')
 w,h={'phone':(390,844),'tablet':(768,1024),'desktop':(960,540)}[out.get('screen','desktop')]
 a.end=min(Fraction(str(d['duration'])),a.end if a.end is not None else Fraction(str(d['duration'])))
 if not 0<=a.start<a.end:raise ValueError('Empty render range')
 return w,h,math.ceil((a.end-a.start)*a.fps)


def main():
 p=argparse.ArgumentParser(description='HTML Motion Studio HQ: offline lossless rendering')
 p.add_argument('project',type=Path); p.add_argument('--out',type=Path,default=Path('frames')); p.add_argument('--width',type=int); p.add_argument('--height',type=int); p.add_argument('--fps',type=rate); p.add_argument('--ss',type=float); p.add_argument('--format',choices=['png','ffv1','prores']); p.add_argument('--chromium'); p.add_argument('--transparent',action='store_true'); p.add_argument('--start',type=Fraction,default=Fraction(0)); p.add_argument('--end',type=Fraction); a=p.parse_args()

 d=json.loads(a.project.read_text(encoding='utf-8'))
 if d.get('schemaVersion')==3:
  g=d['global']; m=d.get('materials',[]); flat=[dict(t,selector=x['selector']) for x in m for t in x.get('animations',[])]
  if all('order' in t for t in flat):flat.sort(key=lambda t:t['order'])
  d=dict(output=g.get('output'),html=d['html'],duration=g['duration'],keys=g.get('camera',{}).get('keyframes',[]),cam=g.get('camera',{}).get('current',{}),ease=g.get('camera',{}).get('ease','smooth'),bg=g.get('stage',{}).get('background'),tracks=flat,actions=sorted([dict(t,selector=x['selector']) for x in m for t in x.get('actions',[])],key=lambda t:(t['start'],t.get('order',0))))
 sw,sh,n=settings(a,d); a.out.mkdir(parents=True,exist_ok=True)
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
  vw, vh=a.width,a.height; scale=a.ss
  context=browser.new_context(viewport={'width':vw,'height':vh},device_scale_factor=scale,offline=True)
  page=context.new_page(); page.set_content('''<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}#stage{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden}iframe{position:absolute;width:960px;height:540px;border:0;border-radius:12px;background:white;transform-origin:center}</style><div id="stage"><iframe sandbox="allow-same-origin"></iframe></div>''')
  page.locator('iframe').evaluate("async(el,o)=>{el.style.width=o.w+'px';el.style.height=o.h+'px';await new Promise(ok=>{el.onload=ok;el.srcdoc=o.html})}",dict(w=sw,h=sh,html=d['html'])); page.evaluate('''async()=>{let doc=document.querySelector('iframe').contentDocument;await doc.fonts.ready;await Promise.all([...doc.images].map(i=>i.decode().catch(()=>{})));}''')
  page.evaluate('''bg=>document.querySelector('#stage').style.background=bg''','transparent' if a.transparent else d.get('bg') or '#343e60')
  for i in range(n):
   now=float(a.start+i/a.fps); c=camera(now); page.evaluate('''({c,t,tracks,actions})=>{let s=document.querySelector('#stage'),f=document.querySelector('iframe'),b=Math.min(s.clientWidth/(f.offsetWidth+140),s.clientHeight/(f.offsetHeight+110));s.style.perspective=(c.p*b)+'px';f.style.transform=`translate(${c.x*b}px,${c.y*b}px) scale(${b*c.z}) rotateX(${c.rx}deg) rotateY(${c.ry}deg) rotateZ(${c.rz}deg)`;function applyMotion(doc,tracks,t){for(const a of doc.getAnimations()){if(a.id==='motion-studio-track')a.cancel();else{a.pause();a.currentTime=t*1000}}for(const tr of tracks){let nodes=doc.querySelectorAll(tr.selector);for(const node of nodes){let a=node.animate(tr.keyframes,{duration:tr.duration*1000,fill:'both',easing:tr.easing||'linear'});a.id='motion-studio-track';a.pause();a.currentTime=Math.max(0,Math.min(tr.duration*1000,(t-(tr.start||0))*1000));}}}applyMotion(f.contentDocument,tracks,t);const targets=new Map();for(const a of actions){for(const node of f.contentDocument.querySelectorAll(a.selector)){if(!node.matches('textarea,input:not([type]),input[type=text],input[type=search],input[type=email],input[type=url],input[type=tel]'))continue;if(!targets.has(node))targets.set(node,node.defaultValue);if(t>=a.start){let chars=Array.from(a.text);targets.set(node,chars.slice(0,Math.floor(chars.length*Math.min(1,(t-a.start)/a.duration)+1e-8)).join(''))}}}for(const [node,value] of targets)node.value=value;}''',{'c':c,'t':now,'tracks':d.get('tracks',[]),'actions':d.get('actions',[])})
   raw=page.screenshot(omit_background=a.transparent,scale='device'); im=Image.open(BytesIO(raw)); im=im.resize((a.width,a.height),Image.Resampling.LANCZOS); im.save(a.out/f'frame_{i:06d}.png'); print(f'\r{i+1}/{n}',end='',flush=True)
  browser.close()
 print()
 if a.format!='png':
  codec=['-c:v','ffv1','-level','3','-pix_fmt','bgra'] if a.format=='ffv1' else ['-c:v','prores_ks','-profile:v','4','-pix_fmt','yuva444p10le']; ext='mkv' if a.format=='ffv1' else 'mov'; subprocess.run(['ffmpeg','-n','-framerate',str(a.fps),'-i',str(a.out/'frame_%06d.png'),*codec,str(a.out/f'clip.{ext}')],check=True)
if __name__=='__main__':main()
