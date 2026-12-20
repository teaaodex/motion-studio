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
