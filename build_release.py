"""Build a fully offline HTML and an optional hosted/PWA ZIP from the same source."""
import argparse
import base64
import hashlib
import json
import re
import subprocess
import zipfile
from pathlib import Path

FILES = ['index.html', 'interaction.js', 'render.py', 'README.txt', 'README.md', 'AI_FORMAT.md',
         'requirements.txt', 'manifest.webmanifest', 'sw.js', 'icon-192.png', 'icon-512.png',
         'sample.json', 'sample-v3.json', 'default-sample.json', 'portrait-v3.json', 'html2canvas-LICENSE.txt', '.nojekyll',
         'build_release.py', 'test_render.py', 'test_import.py', 'test_import.cjs',
         'test_interactive_render.py', 'test_standalone.cjs', 'interactive-demo.html', 'direct-export.js', 'direct-ui.js', 'test_direct.cjs', 'test_direct_browser.py', 'DIRECT_EXPORT_PLAN.md', 'export-job.js', 'test_export_job.cjs', 'effects.js', 'effects-ui.js', 'test_effects.cjs', 'studio-select.js']
VERSION = '1.3.5-beta.1'
APP_TITLE = f'HTML Motion Studio v{VERSION}'


def script_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).replace(
        '<', r'\u003c').replace('>', r'\u003e').replace('&', r'\u0026')


def replace_data(source, identifier, value):
    start = f'<script id="{identifier}" type="application/json">'
    pattern = re.compile('(' + re.escape(start) + r').*?(</script>)', re.S)
    result, n = pattern.subn(lambda m: m[1] + script_json(value) + m[2], source, count=1)
    if n != 1:
        raise ValueError(f'Missing embedded area: {identifier}')
    return result


def patch_capture_waits(source):
    # html2canvas 1.4.1 attaches load listeners to a nested about:blank iframe.
    # Check the adopted document directly, and bound the font and image waits.
    patches = [
        ('A=In(B).then(function()', 'A=MotionCaptureCloneReady(B,this.documentElement,this.options.motionCapture).then(function()'),
        ('[4,o.fonts.ready]:[3,2]', '[4,MotionCaptureWait(function(){return o.fonts.ready},"クローンのフォント",this.options.motionCapture)]:[3,2]'),
        ('[4,En(o)]:[3,4]', '[4,MotionCaptureWait(function(){return En(o)},"クローンの画像",this.options.motionCapture)]:[3,4]'),
        ('onclone:F.onclone,ignoreElements:', 'onclone:F.onclone,motionCapture:F.motionCapture,ignoreElements:'),
        ('this.bounds=f(this.context,e),Cr(e,4)', 'this.bounds=f(this.context,e),this.motionEffect=MotionStudioReadCaptureEffect(e),Cr(e,4)'),
        ('e.styles.isTransformed()||jB(A)&&t.styles.isTransparent()', 'e.styles.isTransformed()||e.motionEffect||jB(A)&&t.styles.isTransparent()'),
        ('this.effects.push(new os(e,t,r))),0!==this.container.styles.overflowX',
         'this.effects.push(new os(e,t,r))),this.container.motionEffect&&this.effects.push({type:3,target:6,value:this.container.motionEffect,bounds:this.container.bounds}),0!==this.container.styles.overflowX'),
        ('e.element.container.styles.isVisible()?[4,this.renderStackContent(e)]',
         'e.element.container.styles.isVisible()?[4,MotionStudioRenderStack(this,e)]'),
        ('Bs(A)&&(this.path(A.path),this.ctx.clip()),this._activeEffects.push(A)',
         'Bs(A)&&(this.path(A.path),this.ctx.clip()),3===A.type&&MotionStudioCaptureEffect(this.ctx,A.value,A.bounds),this._activeEffects.push(A)'),
    ]
    for original, replacement in patches:
        if source.count(replacement) == 1:
            continue
        if source.count(original) != 1:
            raise ValueError('Unexpected html2canvas source: ' + original)
        source = source.replace(original, replacement, 1)
    return source


def standalone(root):
    source = patch_capture_waits((root / 'index.html').read_text(encoding='utf-8'))
    source = re.sub(r'// DIRECT_EXPORT_SOURCE_BEGIN.*?// DIRECT_EXPORT_SOURCE_END',
                    lambda _: '// DIRECT_EXPORT_SOURCE_BEGIN\n' +
                    (root / 'direct-export.js').read_text() + '\n' +
                    (root / 'export-job.js').read_text() + '\n' +
                    (root / 'direct-ui.js').read_text() + '\n// DIRECT_EXPORT_SOURCE_END', source, count=1, flags=re.S)
    source, interactions = re.subn(r'// INTERACTION_SOURCE_BEGIN.*?// INTERACTION_SOURCE_END',
                                  lambda _: '// INTERACTION_SOURCE_BEGIN\n' +
                                  (root / 'interaction.js').read_text() + '// INTERACTION_SOURCE_END',
                                  source, count=1, flags=re.S)
    if interactions != 1:
        raise ValueError('Missing interaction source section')
    for marker, filename in [('EFFECT_ENGINE','effects.js'),('EFFECT_UI','effects-ui.js'),('STUDIO_SELECT','studio-select.js')]:
        source, count = re.subn(r'// '+marker+r'_BEGIN.*?// '+marker+r'_END',
                               lambda _: '// '+marker+'_BEGIN\n' + (root / filename).read_text() + '// '+marker+'_END',
                               source, count=1, flags=re.S)
        if count != 1:
            raise ValueError('Missing source section: '+marker)
    source, titles = re.subn(r'<title>[^<]*</title>', f'<title>{APP_TITLE}</title>', source, count=1)
    source, labels = re.subn(r'<span data-studio-version>[^<]*</span>',
                             f'<span data-studio-version>v{VERSION}</span>', source)
    if titles != 1 or labels != 2:
        raise ValueError('Expected an app title and two app version labels')
    source = source.replace(' data-studio-hosted="true"', '', 1)
    files = {
        'projects': {
            name: json.loads((root / filename).read_text(encoding='utf-8'))
            for name, filename in [('基本カメラ', 'sample.json'), ('チャットUI演出', 'default-sample.json'),
                                   ('縦長PV', 'portrait-v3.json')]
        },
        'demo': (root / 'interactive-demo.html').read_text(encoding='utf-8'),
        'icon192': 'data:image/png;base64,' + base64.b64encode((root / 'icon-192.png').read_bytes()).decode('ascii'),
        'files': {
            filename: (root / filename).read_text(encoding='utf-8')
            for filename in ['README.txt', 'AI_FORMAT.md', 'render.py', 'interaction.js',
                             'requirements.txt', 'html2canvas-LICENSE.txt']
        },
    }
    source = replace_data(source, 'studio-bundled-files', files)
    source = replace_data(source, 'studio-shell-data', '')
    source = replace_data(source, 'studio-portable-data', None)
    # The template includes the same app and bundled resources, with an empty template slot.
    # Saving a portable copy fills the slot with this original template, avoiding recursion.
    encoded = base64.b64encode(source.encode('utf-8')).decode('ascii')
    return replace_data(source, 'studio-shell-data', encoded)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--out', type=Path, default=Path('dist'))
    p.add_argument('--update-index', action='store_true', help='also update the hosted index.html')
    args = p.parse_args()
    root = Path(__file__).resolve().parent
    args.out.mkdir(parents=True, exist_ok=True)
    try:
        commit = subprocess.check_output(['git', '-C', str(root), 'rev-parse', 'HEAD'],
                                         text=True, stderr=subprocess.DEVNULL).strip()
    except (OSError, subprocess.CalledProcessError):
        commit = None
    html = standalone(root)
    hosted = html.replace('<html ', '<html data-studio-hosted="true" ', 1)
    pwa_path = root / 'manifest.webmanifest'
    pwa = json.loads(pwa_path.read_text(encoding='utf-8'))
    pwa['name'] = APP_TITLE
    pwa_bytes = (json.dumps(pwa, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
    if args.update_index:
        (root / 'index.html').write_text(hosted, encoding='utf-8')
        pwa_path.write_bytes(pwa_bytes)
    prefix = 'HTML_Motion_Studio_v' + VERSION
    standalone_bytes = html.encode('utf-8')
    (args.out / (prefix + '.html')).write_bytes(standalone_bytes)
    package = {f: (root / f).read_bytes() for f in FILES if f != 'index.html'}
    package['index.html'] = hosted.encode('utf-8')
    package['manifest.webmanifest'] = pwa_bytes
    manifest = {
        'version': VERSION, 'commit': commit,
        'standalone_sha256': hashlib.sha256(standalone_bytes).hexdigest(),
        'sha256': {f: hashlib.sha256(data).hexdigest() for f, data in package.items()},
    }
    with zipfile.ZipFile(args.out / (prefix + '.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
        for f, data in package.items():
            z.writestr(prefix + '/' + f, data)
        z.writestr(prefix + '/BUILD.json', json.dumps(manifest, indent=2) + '\n')
    (args.out / 'BUILD.json').write_text(json.dumps(manifest, indent=2) + '\n')


if __name__ == '__main__':
    main()
