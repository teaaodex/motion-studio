"""Build the standalone HTML and ZIP from this exact checkout."""
import argparse, hashlib, json, shutil, subprocess, zipfile
from pathlib import Path

FILES = ['index.html','render.py','README.txt','README.md','AI_FORMAT.md','requirements.txt',
         'manifest.webmanifest','sw.js','icon-192.png','icon-512.png','sample.json','sample-v3.json',
         'portrait-v3.json','html2canvas-LICENSE.txt','.nojekyll','build_release.py','test_render.py']
VERSION='1.1.0'
def main():
    p=argparse.ArgumentParser();p.add_argument('--out',type=Path,default=Path('dist'));a=p.parse_args()
    root=Path(__file__).resolve().parent;a.out.mkdir(parents=True,exist_ok=True)
    try: commit=subprocess.check_output(['git','-C',str(root),'rev-parse','HEAD'],text=True,stderr=subprocess.DEVNULL).strip()
    except (OSError,subprocess.CalledProcessError):commit=None
    prefix='HTML_Motion_Studio_v'+VERSION
    manifest={'version':VERSION,'commit':commit,'sha256':{f:hashlib.sha256((root/f).read_bytes()).hexdigest() for f in FILES}}
    shutil.copyfile(root/'index.html',a.out/(prefix+'.html'))
    with zipfile.ZipFile(a.out/(prefix+'.zip'),'w',zipfile.ZIP_DEFLATED) as z:
        for f in FILES:z.write(root/f,prefix+'/'+f)
        z.writestr(prefix+'/BUILD.json',json.dumps(manifest,indent=2)+'\n')
    (a.out/'BUILD.json').write_text(json.dumps(manifest,indent=2)+'\n')
if __name__=='__main__':main()
