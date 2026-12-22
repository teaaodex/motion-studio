"""Direct browser export regression. Requires Playwright Chromium with software WebGL."""
import io
import json
import subprocess
import tempfile
import zipfile
from PIL import Image
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parent

def main():
    server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(ROOT)))
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(args=["--enable-webgl","--use-angle=swiftshader","--enable-unsafe-swiftshader"])
            page=browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/index.html")
            expect(page.locator("#cards button[title='チャット UI']")).to_be_visible()
            page.locator("#cards button[title='チャット UI']").click()
            expect(page.locator("#app")).to_be_visible()
            page.locator("#record").click()
            expect(page.locator("#directStart")).to_be_visible()
            page.get_by_role("tab",name="PCレンダリング").click()
            expect(page.locator("#exportPanel")).to_be_visible()
            page.get_by_role("tab",name="この端末で書き出し").click()
            expect(page.locator("#directStart")).to_be_visible()
            page.locator("#dismiss").click()
            page.evaluate("""() => {
              setHTML(`<button id="trigger" onclick="setTimeout(()=>document.querySelector('dialog').showModal(), 180)">Open</button><dialog id="popup"><input id="entry"></dialog>`);
              actions=[{selector:'#entry',start:0,duration:3,text:'Track value'}];
              extra.interaction={version:1,events:[
                {time:.1,type:'click',selector:'#trigger'},
                {time:.35,type:'input',selector:'#entry',value:'Recorded value'}
              ]};
              seek(.15);
            }""")
            frame = page.frame_locator("#frame")
            expect(frame.locator("#popup")).to_be_attached()
            expect(frame.locator("#popup")).not_to_have_attribute("open","")
            page.evaluate("seek(.6)")
            expect(frame.locator("#popup")).to_have_attribute("open","")
            expect(frame.locator("#entry")).to_have_value("Recorded value")
            page.evaluate("seek(.05)")
            expect(frame.locator("#popup")).not_to_have_attribute("open","")
            assert page.evaluate("projectData().html.includes('setTimeout')")
            page.evaluate("timeline()")
            click_marker = page.locator(".interaction-marker[data-operation-type='click']")
            expect(click_marker).to_be_visible()
            click_marker.click()
            page.locator("#opTime").fill("0.8")
            page.locator("#sheetFoot").get_by_text("適用",exact=True).click()
            expect(page.locator("#sheet")).not_to_be_visible()
            assert page.evaluate("projectData().studio.interaction.events.find(e=>e.type==='click').time") == .8
            page.evaluate("seek(.6)")
            expect(frame.locator("#popup")).not_to_have_attribute("open","")
            page.evaluate("seek(1.1)")
            expect(frame.locator("#popup")).to_have_attribute("open","")
            page.get_by_role("button",name="現在位置に追加",exact=True).click()
            page.locator("#opType").select_option("input")
            page.locator("#opTarget").fill("#entry")
            page.locator("#opText").fill("Timeline input")
            page.locator("#sheetFoot").get_by_text("タイムラインに追加",exact=True).click()
            expect(page.locator("#sheet")).not_to_be_visible()
            expect(frame.locator("#entry")).to_have_value("Timeline input")
            page.locator("#undo").click()
            state=page.evaluate("({current:extra.interaction.events, undo:hi, history:historyData.map(s=>JSON.parse(s).studio?.interaction?.events?.length)})")
            assert len(state["current"]) == 2, state
            page.evaluate("seek(1.1)")
            expect(frame.locator("#entry")).to_have_value("Recorded value")
            page.evaluate("""() => {
              delete extra.interaction; actions=[]; tracks=[];
              setHTML('<section id="group"><button id="alpha" style="transform:rotate(10deg)">A</button><button id="beta">B</button></section>');
              seek(0);
            }""")
            expect(page.locator("#elements button").filter(has_text="#alpha")).to_be_visible()
            page.locator("#elements button").filter(has_text="#group").click()
            page.locator('[data-local="motion"]').click()
            page.locator("#effectPresetTab").click()
            expect(page.locator("#effectCandidateCount")).to_contain_text("2 / 2")
            page.locator('#effectCandidates input[data-selector="#beta"]').uncheck()
            page.locator("#ep-buttons").get_by_text("プリセットを追加").click()
            assert page.evaluate("tracks.filter(x=>x.kind==='effect').map(x=>x.selector)") == ["#alpha"]
            page.locator("#effectSelectAll").click()
            expect(page.locator("#effectPresetTab")).to_have_attribute("aria-selected","true")
            expect(page.locator("#effectCandidateCount")).to_contain_text("3 / 3")
            page.locator("#elements button").filter(has_text="#beta").click()
            page.locator("#effectCustomTab").click()
            page.locator("#ef-start").fill("0")
            page.locator("#ef-y").fill("-25")
            page.locator("#ef-buttons").get_by_text("試し表示",exact=True).click()
            assert page.evaluate("tracks.length === 1")
            page.locator("#ef-apply").click()
            assert page.evaluate("tracks.some(x=>x.kind==='effect' && x.selector==='#beta' && x.params.y===-25)")
            assert page.frame_locator("#frame").locator("#beta").evaluate("el=>getComputedStyle(el).transform") != "none"
            page.locator("#effectEditList").get_by_role("button").click()
            page.locator("#ef-y").fill("-35")
            page.locator("#ef-apply").click()
            assert page.evaluate("tracks.find(x=>x.selector==='#beta').params.y") == -35
            assert page.evaluate("projectData().tracks.filter(x=>x.kind==='effect').length") == 2
            page.locator("#undo").click()
            assert page.evaluate("tracks.find(x=>x.selector==='#beta').params.y") == -25
            page.locator("#elements button").filter(has_text="#beta").click()
            page.locator("#effectCustomTab").click()
            page.locator("#ef-use").select_option("out")
            page.locator("#tf-method").select_option("wipe")
            page.locator("#tf-direction").select_option("left")
            page.locator("#ef-start").fill("1")
            page.locator("#ef-duration").fill("1")
            page.locator("#ef-apply").click()
            page.evaluate("seek(1.5)")
            assert "inset" in page.frame_locator("#frame").locator("#beta").evaluate("el=>getComputedStyle(el).clipPath")
            page.evaluate("seek(2.1)")
            assert page.frame_locator("#frame").locator("#beta").evaluate("el=>getComputedStyle(el).opacity") == "0"
            page.evaluate("seek(.1)")
            assert page.frame_locator("#frame").locator("#beta").evaluate("el=>getComputedStyle(el).opacity") == "1"
            # A tiny fixture uses real DOM capture and perspective rendering, and validates
            # frame count and actual pixels with the standard browser image decoder.
            results=page.evaluate("""async () => {
              const cam={x:0,y:0,z:1,rx:0,ry:0,rz:0,p:1000};
              const p={html:'<!doctype html><style>html,body{margin:0;background:red;width:100%;height:100%}</style>',studio:{webW:160,webH:100},bg:'#00ff00',keys:[{t:0,cam},{t:1,cam:{...cam,ry:20,z:2}}],cam,ease:'linear',tracks:[],actions:[]};
              const o={p,w:320,h:240,fps:24,frames:[0,1/24,2/24],ss:1,interactive:false,format:'zip',bitrate:1000000};
              const r=await runDirectExport(o,{cancelled:false},()=>{});
              const png=await runDirectExport({...o,frames:[0],format:'png'},{cancelled:false},()=>{});
              const bitmap=await createImageBitmap(png.blob);const c=document.createElement('canvas');c.width=320;c.height=240;const ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0);
              const center=Array.from(ctx.getImageData(160,120,1,1).data),corner=Array.from(ctx.getImageData(0,0,1,1).data);
              const moved=await runDirectExport({...o,frames:[.4],format:'png',
                p:{...p,keys:[{t:0,cam}],html:'<!doctype html><style>html,body{margin:0;background:red;height:100%}#block{position:absolute;left:65px;top:40px;width:30px;height:20px;background:blue;transform:rotate(5deg)}</style><div id="block"></div>',
                tracks:[{kind:'effect',selector:'#block',start:0,duration:1,params:{x:30,y:0,scale:1,shadow:0}}]}},
                {cancelled:false},()=>{});
              const movedImage=await createImageBitmap(moved.blob);
              ctx.drawImage(movedImage,0,0);
              const shifted=[...ctx.getImageData(192,120,1,1).data], oldPixel=[...ctx.getImageData(160,120,1,1).data];
              movedImage.close();
              const transitionP={...p,keys:[{t:0,cam}],
                html:'<!doctype html><style>html,body{margin:0;background:white;height:100%}#target{position:absolute;left:30px;top:20px;width:100px;height:60px;background:blue}</style><div id="target"><b style="position:absolute;left:70px;top:15px;width:25px;height:30px;background:lime"></b></div>',
                tracks:[{kind:'effect',selector:'#target',start:0,duration:1,transition:checkedTransition({phase:'in',method:'wipe',direction:'left'})},
                        {kind:'effect',selector:'#target',start:2,duration:1,transition:checkedTransition({phase:'out',method:'cut'})}]};
              async function transitionPixels(project,time,points){
                const result=await runDirectExport({...o,p:project,frames:[time],format:'png'},{cancelled:false},()=>{});
                const rendered=await createImageBitmap(result.blob);ctx.drawImage(rendered,0,0);rendered.close();
                return points.map(([x,y])=>[...ctx.getImageData(x,y,1,1).data]);
              }
              const wipe=await transitionPixels(transitionP,.5,[[135,120],[192,120]]);
              const cut=await transitionPixels(transitionP,2.5,[[135,120]]);
              const circleP={...transitionP,tracks:[{...transitionP.tracks[0],transition:checkedTransition({method:'circle'})}]};
              const circle=await transitionPixels(circleP,.5,[[160,120],[115,96]]);
              const blurredP={...transitionP,tracks:[{...transitionP.tracks[0],transition:checkedTransition({method:'blur',softness:12})}]};
              const blurred=await transitionPixels(blurredP,.5,[[104,120]]);
              const accentP={...transitionP,tracks:[{kind:'effect',selector:'#target',start:0,duration:1,params:checkedEffect({accentEffect:'spotlight',opacity:.1})}]};
              const spotlight=await transitionPixels(accentP,.4,[[90,145],[160,120]]);
              const inter=await runDirectExport({...o,frames:[0,1/24],interactive:true,p:{...p,html:`<!doctype html><style>html,body{margin:0;background:red;height:100%}</style><button id="b" onclick="document.body.style.background=\'blue\'">click</button>`,studio:{...p.studio,interaction:{version:1,events:[{time:0,type:'click',selector:'#b'}]}}}}, {cancelled:false},()=>{});
              const timedP={...p,keys:[{t:0,cam}],
                html:`<!doctype html><style>html,body{margin:0;background:red;width:100%;height:100%}</style>
                <button id="timed" onclick="setTimeout(()=>{document.body.style.background='blue'},150)">Play</button>
                <input id="entry" oninput="this.value==='Recorded' && setTimeout(()=>{document.body.style.background='lime'},50)">`,
                actions:[{selector:'#entry',start:0,duration:1,text:'Track'}],
                studio:{...p.studio,interaction:{version:1,events:[
                  {time:.1,type:'click',selector:'#timed'},
                  {time:.35,type:'input',selector:'#entry',value:'Recorded'}
                ]}}};
              const timed=await runDirectExport({...o,p:timedP,frames:[0,.2,.3,.45],interactive:true},{cancelled:false},()=>{});
              const archive = await runDirectExport({...o,frames:Array.from({length:120},(_,i)=>i/30),
                fps:30,p:{...p,keys:[{t:0,cam}]}}, {cancelled:false},()=>{});
              const db=await openExportCheckpoints();
              const options={...o,frames:[0,1/24,2/24],p:{...p,keys:[{t:0,cam}]}};
              const manifest={id:'test',count:0,bytes:0,options};
              let paused=new ExportJob(()=>{},3);
              const first=exportCheckpoint(db,'test',manifest,paused.signal);
              const write=first.write.bind(first);
              first.write=async (...args) => { await write(...args); if(first.manifest.count===1) setTimeout(()=>paused.stop(),0); };
              try { await runDirectExport(options,paused,()=>{},first); } catch (error) { if (!paused.cancelled) throw error; }
              const saved=await exportTransaction(db,'readonly',store=>store.get('test'));
              if(saved.count!==1)throw Error('Checkpoint cancellation count '+saved.count);
              const resumed=new ExportJob(()=>{},3);
              const resumedStore=exportCheckpoint(db,'test',saved,resumed.signal);
              const resumedResult=await runDirectExport(options,resumed,()=>{},resumedStore);
              await resumedStore.remove();
              db.close();
              // No load event is emitted on this surface. The adopted root is the readiness signal.
              const signalJob=new ExportJob(()=>{},1);
              const root=document.createElement('html');
              const surface={isConnected:true,contentDocument:{documentElement:null,body:{},readyState:'complete'}};
              const ready=MotionCaptureCloneReady(surface,root,(stage,operation)=>signalJob.step(stage,1,500,operation));
              setTimeout(()=>{surface.contentDocument.documentElement=root;},40);
              if (await ready!==surface) throw Error('Clone readiness without load event failed');
              const blank=await runDirectExport({...o,format:'png',frames:[0],
                p:{...p,html:'<!doctype html><html><head><style>html,body{margin:0;height:100%;background:blue}</style></head><body></body></html>'}},
                {cancelled:false},()=>{});
              if(!blank.blob.size)throw Error('Empty HTML body capture failed');
              const diagnosticJob=new ExportJob(()=>{},1);
              await runDirectExport({...o,frames:[0],format:'png'},diagnosticJob,()=>{});
              const diagnostic=diagnosticJob.diagnostics('test');
              if (!diagnostic.clone?.adopted || diagnostic.render?.tileCount<1 ||
                  !diagnostic.summary.some(stage=>stage.stage==='クローンのDOM')) throw Error('Capture diagnostics incomplete');
              if (JSON.stringify(diagnostic).includes('background:red')) throw Error('HTML leaked in diagnostics');
              const modern=await runDirectExport({...o,format:'png',frames:[0],p:{...p,
                html:'<!doctype html><style>html,body{margin:0;height:100%;background:oklch(50% .2 250)}body::before{content:"";color:color(display-p3 0 1 0)}</style>'}},
                {cancelled:false},()=>{});
              const adjusted=await createImageBitmap(modern.blob);ctx.drawImage(adjusted,0,0);
              const modernPixel=Array.from(ctx.getImageData(160,120,1,1).data);
              adjusted.close();
              let video=null;
              try{const x=await runDirectExport({...o,format:'webm'}, {cancelled:false},()=>{});video=Array.from(new Uint8Array(await x.blob.arrayBuffer()));}catch(e){if(!/非対応/.test(e.message))throw e;}
              return {zip:Array.from(new Uint8Array(await r.blob.arrayBuffer())),inter:Array.from(new Uint8Array(await inter.blob.arrayBuffer())),center,corner,modernPixel,shifted,oldPixel,wipe,cut,circle,blurred,spotlight,video,timed:Array.from(new Uint8Array(await timed.blob.arrayBuffer())),archive:Array.from(new Uint8Array(await archive.blob.arrayBuffer())),resumed:Array.from(new Uint8Array(await resumedResult.blob.arrayBuffer()))};
            }""")
            assert results["center"][:3]==[255,0,0],results["center"]
            assert results["corner"][:3]==[0,255,0],results["corner"]
            assert results["shifted"][:3]==[0,0,255],results["shifted"]
            assert results["oldPixel"][:3]==[255,0,0],results["oldPixel"]
            assert [pixel[:3] for pixel in results["wipe"]]==[[0,0,255],[255,255,255]],results["wipe"]
            assert results["cut"][0][:3]==[255,255,255],results["cut"]
            assert [pixel[:3] for pixel in results["circle"]]==[[0,0,255],[255,255,255]],results["circle"]
            assert 80<results["blurred"][0][0]<255 and results["blurred"][0][2]>240,results["blurred"]
            assert results["spotlight"][0][0]<180 and results["spotlight"][1][:3]==[0,0,255],results["spotlight"]
            assert results["modernPixel"][2]>100 and results["modernPixel"][0]<80,results["modernPixel"]
            for key,n in [("zip",3),("inter",2),("archive",120),("resumed",3)]:
                with zipfile.ZipFile(io.BytesIO(bytes(results[key]))) as z:
                    assert z.testzip() is None
                    assert len(z.namelist())==n
                    assert z.read(z.namelist()[0]).startswith(b'\x89PNG')
                    if key=="inter":
                        image=Image.open(io.BytesIO(z.read(z.namelist()[0]))).convert("RGB")
                        assert image.getpixel((160,120))==(0,0,255),image.getpixel((160,120))
            with zipfile.ZipFile(io.BytesIO(bytes(results["timed"]))) as timed_zip:
                colors = [Image.open(io.BytesIO(timed_zip.read(name))).convert("RGB").getpixel((160,120))
                          for name in timed_zip.namelist()]
                assert colors == [(255,0,0),(255,0,0),(0,0,255),(0,255,0)],colors
            if results["video"]:
                with tempfile.TemporaryDirectory() as tmp:
                    name=Path(tmp)/"test.webm";name.write_bytes(bytes(results["video"]))
                    probe=json.loads(subprocess.check_output(["ffprobe","-v","error","-count_frames","-show_streams","-of","json",str(name)]))
                    assert int(probe["streams"][0]["nb_read_frames"])==3
            browser.close()
            print("Browser direct export: PNG center/corner, ZIP frame counts, interaction and supported WebCodecs OK")
    finally: server.shutdown()
if __name__=="__main__":main()
