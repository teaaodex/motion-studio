const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(process.argv[2] || path.join(__dirname, 'index.html'), 'utf8');
function data(source, id) {
  const marker = '<script id="' + id + '" type="application/json">';
  const from = source.indexOf(marker);
  assert.notEqual(from, -1);
  return JSON.parse(source.slice(from + marker.length, source.indexOf('</script>', from + marker.length)));
}
const bundled = data(html, 'studio-bundled-files');
assert.equal(Object.keys(bundled.projects).length, 3);
assert.deepEqual(bundled.projects['チャットUI演出'], JSON.parse(fs.readFileSync('default-sample.json', 'utf8')));
assert.match(bundled.demo, /<dialog/);
assert.match(bundled.icon192, /^data:image\/png;base64,/);
assert.match(bundled.files['AI_FORMAT.md'], /JSON/);
assert.match(bundled.files['render.py'], /playwright/);
const shell = data(html, 'studio-shell-data');
const template = Buffer.from(shell, 'base64').toString('utf8');
assert.equal(data(template, 'studio-shell-data'), '');
const releaseVersion = fs.readFileSync('build_release.py', 'utf8').match(/^VERSION = '([^']+)'/m)[1];
const expectedTitle = 'HTML Motion Studio v' + releaseVersion;
for (const page of [html, template]) {
  assert(page.includes('<title>' + expectedTitle + '</title>'));
  const labels = [...page.matchAll(/<span data-studio-version>([^<]+)<\/span>/g)];
  assert.deepEqual(labels.map(match => match[1]), ['v' + releaseVersion, 'v' + releaseVersion]);
}
assert.equal(JSON.parse(fs.readFileSync('manifest.webmanifest', 'utf8')).name, expectedTitle);

assert.equal(data(template, 'studio-portable-data'), null);
assert.ok(!template.includes(' data-studio-hosted="true"'));
assert.ok(!/<link[^>]+href="manifest\.webmanifest"/.test(template));
const context = vm.createContext({atob, Uint8Array, TextDecoder, console});
vm.runInContext(template.slice(template.indexOf('function safeEmbeddedJSON'), template.indexOf('let portableURL')), context);
const backup = {format:'MotionStudio/1', at:1, records:{catalog:{items:[],tags:[]}},
  prefs:{}, local:{}, arbitrary:'日本語 </script><script>bad()</script> &'};
const portable = context.portableHTML(backup, shell);
assert.deepEqual(data(portable, 'studio-portable-data'), backup);
assert.equal(data(portable, 'studio-shell-data'), shell);
assert.equal(context.portableHTML(backup, data(portable, 'studio-shell-data')), portable);
assert.ok(!portable.includes(backup.arbitrary));
vm.runInContext(template.slice(template.indexOf('function memoryStorage'),template.indexOf('const studioLocal')),context);
const storage = context.memoryStorage();
storage.setItem('studio-pos-test','x');
assert.deepEqual(Object.keys(storage), ['studio-pos-test']);
assert.equal(storage.getItem('studio-pos-test'),'x');
storage.removeItem('studio-pos-test');
assert.equal(storage.getItem('studio-pos-test'),null);
// Exercise the actual fetch interception code in the isolated runtime.
const runtimeStart = template.lastIndexOf('  const originalFetch = window.fetch.bind(window);');
const runtimeEnd = template.indexOf('  function selector(node)', runtimeStart);
let delegated = 0;
const fetchContext = vm.createContext({
  window:{fetch:async()=>{delegated++;return new Response('fallback')}},
  document:{querySelector:()=>({textContent:JSON.stringify({'data.json':'{"hello":"日本語"}'})})},
  Response, DOMException, console
});
vm.runInContext(template.slice(runtimeStart,runtimeEnd),fetchContext);
(async()=>{
  const response = await fetchContext.window.fetch('./data.json');
  assert.deepEqual(await response.json(),{hello:'日本語'});
  await fetchContext.window.fetch('https://example.com/data.json');
  await fetchContext.window.fetch('./data.json',{method:'POST'});
  assert.equal(delegated,2);
  // Booting a portable backup must not touch any browser DB, even on a hosted origin.
  const warning = {};
  let drawn = false;
  const bootContext = vm.createContext({
    portableMode:true, portableText:JSON.stringify(backup), temp:false, catalog:null, memory:null,
    prefs:{}, validateRecords:records=>assert.equal(records.catalog.items.length,0),
    copy:value=>JSON.parse(JSON.stringify(value)), studioLocal:storage,
    safeMigratedPrefs:p=>p, applyUI:()=>{}, $:()=>warning, drawHome:()=>{drawn=true;},
    navigator:new Proxy({}, {get(){throw Error('browser storage access')}}),
    indexedDB:new Proxy({}, {get(){throw Error('IndexedDB access')}})
  });
  const bootStart=template.lastIndexOf('async function boot()');
  vm.runInContext(template.slice(bootStart,template.indexOf('boot().catch',bootStart)),bootContext);
  await bootContext.boot();
  assert.equal(bootContext.temp,true);
  assert.equal(drawn,true);
  assert.match(warning.textContent,/HTMLに内蔵/);
  // Selecting a portable HTML from an existing Studio reaches restore, not material creation.
  let restored;
  const importContext = vm.createContext({
    readHTMLFile:async()=>portable, restorePreview:async b=>{restored=b;}, active:null,
    fresh:()=>{throw Error('portable interpreted as an ordinary material')},
    createProject:()=>{throw Error('portable interpreted as an ordinary project')}
  });
  const importStart=template.lastIndexOf('async function importProjectFile');
  vm.runInContext(template.slice(importStart,template.indexOf('function uploadMenu',importStart)),importContext);
  await importContext.importProjectFile({name:'portable.html',type:'text/html'});
  assert.equal(JSON.stringify(restored),JSON.stringify(backup));
  console.log('PASS: standalone data, portable round trip and boot, restore routing, storage fallback, local JSON fetch');
})().catch(e=>{console.error(e);process.exitCode=1});
