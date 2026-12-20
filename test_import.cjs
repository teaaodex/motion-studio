const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const code = fs.readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
function section(start, end) {
  return code.slice(code.indexOf(start), code.indexOf(end, code.indexOf(start)));
}
const context = vm.createContext({TextDecoder, Uint8Array, Error, console, setInterval, clearInterval});
vm.runInContext(section('function readFileBytes', 'function filePick'), context);
(async () => {
  const fake = (name, bytes, type='text/html') => ({name,type,size:bytes.length,arrayBuffer:async()=>Uint8Array.from(bytes).buffer});
  const utf8 = '<!doctype html><h1>日本語</h1>';
  assert.equal(await context.readHTMLFile(fake('test.html', Buffer.from(utf8))),utf8);
  assert.equal(await context.readHTMLFile(fake('test.html', Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(utf8)]))),utf8);
  assert.equal(await context.readHTMLFile(fake('test.html', Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from(utf8,'utf16le')]))),utf8);
  const shift = Buffer.concat([Buffer.from('<meta charset="Shift_JIS"><h1>'),Buffer.from([0x93,0xfa,0x96,0x7b,0x8c,0xea]),Buffer.from('</h1>')]);
  assert.equal(await context.readHTMLFile(fake('test.htm',shift)),'<meta charset="Shift_JIS"><h1>日本語</h1>');
  assert.equal(await context.readHTMLFile(fake('test.htm',Buffer.from([0x93,0xfa,0x96,0x7b,0x8c,0xea]))),'日本語');
  assert.equal(await context.readHTMLFile(fake('file',Buffer.from('<main>ok</main>'))),'<main>ok</main>');
  await assert.rejects(context.readHTMLFile(fake('test.html',Buffer.alloc(0))),/空/);
  await assert.rejects(context.readHTMLFile(fake('test.png',Buffer.from('x'),'image/png')),/HTMLファイル/);
  await assert.rejects(context.readHTMLFile(fake('test.html',Buffer.from([0,0,0]))),/有効なHTML/);
  // FileReader fallback simulates browsers without File.arrayBuffer().
  context.FileReader = class {readAsArrayBuffer(f){this.result=f.bytes;this.onload()}};
  assert.equal(await context.readHTMLFile({name:'file.html',size:8,bytes:Uint8Array.from(Buffer.from('<p>x</p>')).buffer}),'<p>x</p>');
  // Home import passes unchanged source to project creation, and file errors do not create a project.
  const calls=[];
  Object.assign(context,{fresh:html=>({html}),createProject:async(...args)=>calls.push(args),place:'project',folder:'folder'});
  vm.runInContext(section('async function importProjectFile','function uploadMenu'),context);
  await context.importProjectFile(fake('日本語.html',shift));
  assert.equal(calls[0][0].html,'<meta charset="Shift_JIS"><h1>日本語</h1>');
  assert.equal(calls[0][1],'日本語');assert.equal(calls[0][2],'folder');
  await assert.rejects(context.importProjectFile(fake('empty.html',Buffer.alloc(0))));
  assert.equal(calls.length,1);
  // Replacement keeps the old project on read error and clears obsolete interaction data on success.
  let checkpointed=0,source='',snap=0;
  Object.assign(context,{active:'project',navigating:false,confirm:()=>true,sessionToken:1,
    tracks:[{}],actions:[{}],sourceAnimations:[{}],extra:{interaction:{version:1,events:[]}},
    selectedClips:new Set([1]),snapshot:async()=>{snap++},setHTML:s=>{source=s},timeline:()=>{},checkpoint:()=>checkpointed++,fail:e=>{context.error=e}});
  vm.runInContext(section('let replacementRequest','q("#dompanel .sectionhead")'),context);
  await context.replaceHTMLFile(fake('empty.html',Buffer.alloc(0)));
  assert.equal(context.tracks.length,1);assert.equal(snap,0);
  await context.replaceHTMLFile(fake('page.html',Buffer.from(utf8)));
  assert.equal(source,utf8);assert.equal(snap,1);assert.equal(checkpointed,1);
  assert.equal(context.tracks.length,0);assert.equal(context.extra.interaction,undefined);
  // Pending old document cannot be scanned as the new source.
  const oldDoc={URL:'about:srcdoc'}, newDoc={
    URL:'about:srcdoc',readyState:'complete',scripts:[{type:''}],body:{innerText:'',querySelectorAll:()=>[]},
    querySelectorAll:()=>[],querySelector:()=>null
  };
  let status='',interactive=false,scanned=0;
  Object.assign(context,{frame:{contentDocument:oldDoc},previousPreviewDocument:oldDoc,previewDocument:null,
    scan:()=>scanned++,motion:()=>{},updateProjectSummary:()=>{},scheduleThumb:()=>{},
    showPreviewStatus:(m,b)=>{status=m;interactive=b}});
  vm.runInContext(section('function finishPreview','frame.onload ='),context);
  assert.equal(context.finishPreview(false),false);assert.equal(scanned,0);
  context.frame.contentDocument=newDoc;
  assert.equal(context.finishPreview(false),true);assert.equal(scanned,1);
  assert.equal(interactive,true);assert.match(status,/初期画面の生成/);
  console.log('PASS: 15+ import, encoding, replacement and preview-flow assertions');
})().catch(err=>{console.error(err);process.exitCode=1});
