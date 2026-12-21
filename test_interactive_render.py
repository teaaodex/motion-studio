"""End-to-end renderer check with a visible, script-driven HTML dialog."""
import json,sys,tempfile,subprocess
from pathlib import Path
from PIL import Image
root=Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as work:
    d=Path(work)
    project=json.loads((root/'sample.json').read_text())
    project.update(html='<style>body{background:#fff}dialog{background:#ff0000;width:80vw;height:80vh}</style><button id="open" onclick="document.querySelector(\'dialog\').showModal()">Open</button><dialog>Live</dialog>',duration=1,keys=[],tracks=[],actions=[],cam={},output=dict(width=320,height=180,fps=4,ss=1,format='png'),studio=dict(interaction=dict(version=1,events=[dict(time=.5,type='click',selector='#open')])))
    (d/'p.json').write_text(json.dumps(project))
    subprocess.run([sys.executable,str(root/'render.py'),str(d/'p.json'),'--out',str(d/'frames')],check=True)
    frames=sorted((d/'frames').glob('frame_*.png'))
    assert len(frames)==4
    def red(path):
        return sum(r>240 and g<20 and b<20 for r,g,b in Image.open(path).convert('RGB').getdata())
    assert red(frames[0])==0 and red(frames[2])>500

# PC export uses the same evaluator, including combination with a source transform.
with tempfile.TemporaryDirectory() as work:
    d=Path(work)
    project=json.loads((root/'sample.json').read_text())
    project.update(html='<style>html,body{margin:0;background:red}#sample{position:absolute;left:450px;top:250px;width:60px;height:40px;background:blue;transform:rotate(5deg)}</style><div id="sample"></div>',
        duration=1,keys=[],actions=[],cam={},
        tracks=[dict(kind='effect',selector='#sample',start=0,duration=1,keyframes=[{},{}],params=dict(x=180,y=0,scale=1,shadow=0))],
        output=dict(width=320,height=180,fps=4,ss=1,format='png'))
    (d/'p.json').write_text(json.dumps(project))
    subprocess.run([sys.executable,str(root/'render.py'),str(d/'p.json'),'--out',str(d/'frames')],check=True)
    def color_at(frame, x):
        return Image.open(d/'frames'/f'frame_{frame:06d}.png').convert('RGB').getpixel((x,90))
    assert color_at(0,160)==(0,0,255)
    assert color_at(0,210)==(255,0,0)
    assert color_at(2,160)==(255,0,0)
    assert color_at(2,206)==(0,0,255)

# A reveal must clip descendants, and a spotlight must be removed on later frames.
with tempfile.TemporaryDirectory() as work:
    d=Path(work)
    project=json.loads((root/'sample.json').read_text())
    project.update(html='<style>html,body{margin:0;background:white}#sample{position:absolute;left:360px;top:230px;width:240px;height:80px;background:blue}#child{position:absolute;right:10px;top:20px;width:50px;height:40px;background:lime}</style><div id="sample"><div id="child"></div></div>',
      duration=2,keys=[],actions=[],cam={},
      tracks=[
        dict(kind='effect',selector='#sample',start=0,duration=1,keyframes=[{},{}],transition=dict(phase='in',method='wipe',direction='left',curve='linear')),
        dict(kind='effect',selector='#sample',start=.25,duration=.5,keyframes=[{},{}],params=dict(accentEffect='spotlight',opacity=.1)),
        dict(kind='effect',selector='#sample',start=1.5,duration=.25,keyframes=[{},{}],transition=dict(phase='out',method='cut')),
      ],
      output=dict(width=320,height=180,fps=4,ss=1,format='png'))
    (d/'p.json').write_text(json.dumps(project))
    subprocess.run([sys.executable,str(root/'render.py'),str(d/'p.json'),'--out',str(d/'frames')],check=True)
    def pixel(frame, x, y=90):
        return Image.open(d/'frames'/f'frame_{frame:06d}.png').convert('RGB').getpixel((x,y))
    assert pixel(2,60)[0] < 160
    assert pixel(2,145)==(0,0,255)
    assert pixel(2,187)!=(0,255,0)
    assert pixel(4,60)==(255,255,255)
    assert pixel(4,187)==(0,255,0)
    assert pixel(7,145)==(255,255,255)
