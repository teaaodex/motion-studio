const assert = require("node:assert/strict");
const {ExportJob} = require("./export-job.js");
const engine = require("./direct-export.js");

(async () => {
  const job = new ExportJob(() => {},120);
  assert.equal(await job.step("描画",1,100,() => 7),7);
  let scope;
  await assert.rejects(job.step("描画",1,10,signal => { scope=signal; return new Promise(() => {}); }), {code:"EXPORT_TIMEOUT"});
  assert(scope.aborted);
  assert.equal(await job.step("再試行",1,100,() => 8),8);
  let resolveLate, disposed = false;
  const pending = job.step("PNG変換",1,1000,() => new Promise(resolve => { resolveLate=resolve; }),() => { disposed=true; });
  await Promise.resolve();
  job.stop("一時停止しました");
  await assert.rejects(pending,/一時停止しました/);
  resolveLate(1);
  await Promise.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert(disposed);
  const collector = new ExportJob(() => {},120);
  const privateValue = "SECRET body <input> file:///private/name";
  await assert.rejects(collector.step("HTMLの描画",1,500,() => { throw Error(privateValue); }));
  for (let i=0;i<250;i++) collector.note("通常処理",i,"ok");
  let release;
  const running = collector.step("クローンの画像",120,500,() => new Promise(resolve => { release=resolve; }));
  await Promise.resolve();
  const report = collector.diagnostics("v1.3.1-beta.4");
  assert.equal(report.version,3);
  assert.equal(report.activeSteps[0].stage,"クローンの画像");
  assert(report.events.some(event => event.stage==="HTMLの描画" && event.message==="unrecognized-error"));
  assert(!JSON.stringify(report).includes("SECRET"));
  assert(!JSON.stringify(report).includes("file:"));
  assert(report.summary.some(item => item.stage==="HTMLの描画" && item.failed===1));
  release();
  await running;
  const crop = {x:4,y:6,width:300,height:200};
  const tiles = engine.tiles(crop,2,256,65536);
  assert(tiles.length>1);
  for (const tile of tiles) {
    assert(tile.width*2<=256 && tile.height*2<=256);
  }
  assert.equal(tiles.at(-1).x + tiles.at(-1).width,304);
  assert.equal(tiles.at(-1).y + tiles.at(-1).height,206);
  console.log("Export watchdog, cancellation, late disposal and tile bounds OK");
})().catch(error => { console.error(error); process.exitCode=1; });

// Exercise the production export loop with browser surfaces stubbed. A never-resolving
// first capture must be discarded and retried, and the archive must contain 120 entries.
async function testExportLoop(firstCapture) {
  const vm = require("node:vm");
  const fs = require("node:fs");
  const source = fs.readFileSync("direct-ui.js","utf8");
  let captures = 0, surfaces = 0, disposed = 0, attached = 0;
  const frameDoc = {body:{},documentElement:{},fonts:[],images:[],querySelectorAll:() => [],getAnimations:() => []};
  frameDoc.fonts.ready = Promise.resolve();
  const document = {
    hidden:false,visibilityState:"visible",
    addEventListener(){},removeEventListener(){},
    body:{append(frame){attached++;frame.attached=true;}},
    createElement(){
      return {style:{},setAttribute(){},contentDocument:frameDoc,
        set srcdoc(value){setTimeout(() => this.onload?.(),0);},
        remove(){if(this.attached){attached--;this.attached=false;}}};
    }
  };
  const context = vm.createContext({
    console, Blob, setTimeout, clearTimeout, document,
    navigator:{userAgent:"test"}, ExportJob,
    DOMParser:class { parseFromString(){return {querySelectorAll:() => []};} },
    DirectExport:{...engine,projector(){
      surfaces++;
      return {maxTexture:4096,begin(){},tile(){},end(){
        return {toBlob(resolve){resolve(new Blob(["frame"]));}};
      },dispose(){disposed++;}};
    }},
    html2canvas(){return ++captures===1 ? firstCapture() : Promise.resolve({width:32,height:32});},
    applyMotion(){},applyActions(){},exportDialog(){},dismiss(){},
    deadline(promise){return promise;}
  });
  vm.runInContext(source.replace(/function directSource\(html\)\{[\s\S]*?\n\}/,"function directSource(html){ return html; }"),context);
  const actualFrames=engine.times(0,4,30,false);
  const job = new ExportJob(() => {},actualFrames.length);
  const notes=[];
  const note=job.note.bind(job);
  job.note=(stage,frame,detail)=>{notes.push(stage);note(stage,frame,detail);};
  const step = job.step.bind(job);
  job.step = (stage,frame,ms,run,cleanup) => step(stage,frame,stage==="HTMLの描画"?15:ms,run,cleanup);
  const cam={x:0,y:0,z:1,rx:0,ry:0,rz:0,p:1000};
  const result=await context.runDirectExport({
    p:{html:"<div></div>",keys:[{t:0,cam}],cam,studio:{webW:80,webH:60}},
    format:"zip",w:160,h:120,fps:30,frames:actualFrames,ss:1,bitrate:1e6,interactive:false
  },job,()=>{});
  assert.equal(job.done,120);
  assert(notes.includes("描画の復旧"));
  assert.equal(surfaces,2);
  assert.equal(disposed,2);
  assert.equal(attached,0);
  const archive=Buffer.from(await result.blob.arrayBuffer());
  assert.equal(archive.readUInt16LE(archive.length-12),120);
  console.log("Injected first-frame stall recovered, 120 ZIP entries verified");
}
testExportLoop(() => new Promise(() => {})).then(() => testExportLoop(() => Promise.reject(Error("Canvas allocation failed")))).catch(error => { console.error(error); process.exitCode=1; });
