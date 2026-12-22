"""Browser regression for HTML import, replacement, persistence and script-driven preview."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent


def fixture(name, source, encoding="utf-8"):
    return {"name": name, "mimeType": "text/html", "buffer": source.encode(encoding)}


def choose(page, button, file):
    with page.expect_file_chooser() as chooser:
        page.locator(button).click()
    chooser.value.set_files(file)


def backdrop_point(page):
    box = page.locator("#sheet").bounding_box()
    assert box and box["x"] > 2
    return box["x"] / 2, box["y"] + box["height"] / 2


def click_backdrop(page):
    page.mouse.click(*backdrop_point(page))


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT)))
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            page = browser.new_page()
            page.on("dialog", lambda dialog: dialog.accept())
            page.goto(f"http://127.0.0.1:{server.server_port}/index.html")
            expect(page.locator("#cards button[title='チャット UI']")).to_be_visible()

            page.evaluate("""() => {
                window.sheetCloseEvents=[];
                sheet.addEventListener("animationstart", event => {
                    if(event.target===sheet && event.animationName==="studio-sheet-close")
                        window.sheetCloseEvents.push(["start",sheet.open,sheet.inert]);
                });
                sheet.addEventListener("close", () => window.sheetCloseEvents.push(["close",sheet.open,sheet.inert]));
                prefs.motionMode="on";
                applyPrefs();
            }""")
            sheet = page.locator("#sheet")
            page.locator("#soft").click()
            expect(page.locator("#sheetTitle")).to_have_text("ソフト設定")
            sheet.locator("#sheetTitle").click()
            expect(sheet).to_be_visible()
            # An inside-to-outside drag does not dismiss the modal.
            title_box = sheet.locator("#sheetTitle").bounding_box()
            page.mouse.move(title_box["x"] + 5, title_box["y"] + 5)
            page.mouse.down()
            page.mouse.move(*backdrop_point(page))
            page.mouse.up()
            expect(sheet).to_be_visible()
            click_backdrop(page)
            expect(sheet).not_to_be_visible()
            expect(page.locator("#soft")).to_be_focused()

            page.wait_for_function("sheetCloseEvents.some(event=>event[0]==='close')")
            assert page.evaluate("sheetCloseEvents") == [["start",True,True],["close",False,False]]

            # The standard close button takes the same path, and duplicate requests are ignored.
            page.locator("#soft").click()
            assert page.evaluate("""() => {
                window.sheetCloseEvents=[];
                document.getElementById('dismiss').click();
                dismiss();
                return sheet.open && sheet.inert && sheet.classList.contains('sheet-closing');
            }""")
            expect(sheet).not_to_be_visible()
            page.wait_for_function("sheetCloseEvents.some(event=>event[0]==='close')")
            assert page.evaluate("sheetCloseEvents") == [["start",True,True],["close",False,False]]

            # Replacing a closing sheet cancels its pending close and restores interaction.
            page.locator("#soft").click()
            page.evaluate("""() => {
                dismiss();
                dialog('切替テスト','<p>新しい画面</p>');
            }""")
            expect(page.locator("#sheetTitle")).to_have_text("切替テスト")
            page.wait_for_function("new Promise(resolve=>setTimeout(()=>resolve(sheet.open && !sheet.inert),240))")
            page.locator("#dismiss").click()
            expect(sheet).not_to_be_visible()

            # Reduced motion in auto mode and explicit off close synchronously.
            page.emulate_media(reduced_motion="reduce")
            for mode in ["auto", "off"]:
                page.locator("#soft").click()
                assert page.evaluate("""mode => {
                    prefs.motionMode=mode;
                    applyPrefs();
                    dismiss();
                    return !sheet.open && !sheet.classList.contains('sheet-closing') && !sheet.inert;
                }""", mode)
            page.emulate_media(reduced_motion="no-preference")
            page.evaluate("prefs.motionMode='on'; applyPrefs()")

            # Custom select selection, live synchronization and nested dismissal.
            page.locator("#soft").click()
            theme = page.locator(".studio-select").filter(has=page.locator("#uiTheme")).get_by_role("combobox")
            expect(theme).to_have_attribute("aria-expanded","false")
            page.evaluate("document.getElementById('uiTheme').value='dark'")
            expect(theme).to_have_text("ダーク")
            theme.focus()
            theme.press("ArrowDown")
            menu=page.locator(".studio-select-menu:popover-open:not(.select-closing)")
            expect(menu.get_by_role("option",name="ダーク")).to_have_attribute("aria-selected","true")
            theme.press("ArrowDown")
            theme.press("Enter")
            expect(theme).to_have_text("ライト")
            assert page.locator("#uiTheme").input_value()=="light"
            page.wait_for_function("!selectHistoryPending")
            theme.click()
            expect(menu).to_be_visible()
            click_backdrop(page)
            expect(theme).to_have_attribute("aria-expanded","false")
            expect(sheet).to_be_visible()
            expect(theme).to_be_focused()
            page.wait_for_function("!selectHistoryPending")
            theme.click()
            page.evaluate("history.back()")
            expect(theme).to_have_attribute("aria-expanded","false")
            expect(sheet).to_be_visible()
            page.evaluate("""() => {
              const select=document.getElementById("uiTheme");
              for(let i=0;i<9;i++)select.add(new Option("追加 "+i,"extra"+i));
              select.options[select.options.length-1].disabled=true;
            }""")
            theme.click()
            search=menu.locator("input")
            expect(search).to_be_visible()
            search.fill("追加 8")
            expect(menu.get_by_role("option")).to_have_count(1)
            expect(menu.get_by_role("option")).to_have_attribute("aria-disabled","true")
            search.press("Escape")
            expect(theme).to_have_attribute("aria-expanded","false")
            page.wait_for_function("!selectHistoryPending")
            assert page.locator("#uiTheme").input_value()=="light"
            page.evaluate("dirty=false")
            page.locator("#dismiss").click()
            expect(sheet).not_to_be_visible()

            # Select menus use the same speed and reduced-motion setting as the editor.
            page.locator("#soft").click()
            for speed in [0.5, 2]:
                timing = page.evaluate("""async speed => {
                  prefs.speed=speed;
                  applyUI();
                  const button=document.querySelector('#uiTheme').closest('.studio-select').querySelector('button');
                  button.click();
                  const menu=openSelect.menu;
                  const duration=()=>Number.parseFloat(getComputedStyle(menu).animationDuration)*1000;
                  const enter=duration();
                  closeStudioSelect();
                  const exit=duration();
                  return {enter,exit};
                }""",speed)
                assert abs(timing["enter"]-140/speed)<1, timing
                assert abs(timing["exit"]-95/speed)<1, timing
                page.wait_for_function("!selectHistoryPending && !closingSelectMenu")
            page.emulate_media(reduced_motion="reduce")
            for mode in ["auto","off"]:
                assert page.evaluate("""mode => {
                  prefs.motionMode=mode;
                  applyUI();
                  document.querySelector('#uiTheme').closest('.studio-select').querySelector('button').click();
                  const menu=openSelect.menu;
                  const noOpeningAnimation=getComputedStyle(menu).animationName==='none';
                  closeStudioSelect();
                  return noOpeningAnimation && !menu.isConnected;
                }""",mode)
                page.wait_for_function("!selectHistoryPending")
            page.emulate_media(reduced_motion="no-preference")
            page.evaluate("prefs.motionMode='on'; prefs.speed=1; applyUI()")
            expect(page.locator("#sheetTitle")).to_have_text("ソフト設定")
            page.locator("#dismiss").click()
            expect(sheet).not_to_be_visible()

            # Dirty settings still go through the ordinary confirmation flow.
            page.locator("#soft").click()
            page.locator("#uiEdge").fill("30")
            page.evaluate("""() => {
                window.testOriginalConfirm=window.confirm;
                window.testConfirmCount=0;
                window.confirm=()=>{window.testConfirmCount++;return false;};
            }""")
            click_backdrop(page)
            expect(sheet).to_be_visible()
            assert page.evaluate("window.testConfirmCount === 2 && !sheet.classList.contains('sheet-closing')")
            page.evaluate("window.confirm=()=>++window.testConfirmCount===4")
            click_backdrop(page)
            expect(sheet).not_to_be_visible()
            page.evaluate("window.confirm=window.testOriginalConfirm")
            page.wait_for_function("history.state?.motionSheet !== true")

            mobile = browser.new_page(viewport={"width":390,"height":750},has_touch=True,is_mobile=True)
            mobile.goto(f"http://127.0.0.1:{server.server_port}/index.html")
            expect(mobile.locator("#cards button[title='チャット UI']")).to_be_visible()
            mobile.locator("#soft").tap()
            expect(mobile.locator("#sheet")).to_be_visible()
            mobile_theme=mobile.locator(".studio-select").filter(has=mobile.locator("#uiTheme")).get_by_role("combobox")
            mobile_theme.tap()
            mobile_menu=mobile.locator(".studio-select-menu:popover-open:not(.select-closing)")
            mobile_option=mobile_menu.get_by_role("option",name="ライト")
            expect(mobile_option).to_be_visible()
            mobile_menu.evaluate("el=>Promise.allSettled(el.getAnimations().map(animation=>animation.finished))")
            assert mobile_option.bounding_box()["height"] >= 44
            mobile_option.tap()
            expect(mobile_theme).to_have_text("ライト")
            mobile.wait_for_function("!selectHistoryPending")
            mobile.evaluate("dirty=false")
            mobile.touchscreen.tap(*backdrop_point(mobile))
            expect(mobile.locator("#sheet")).not_to_be_visible()
            mobile.close()

            # The bundled default is a full project, including camera and typing.
            page.locator("#cards button[title='チャット UI']").click()
            expect(page.frame_locator("#frame").locator("#message")).to_be_attached()
            assert page.evaluate("projectData().keys.length === 6 && projectData().actions.length === 1 && projectData().duration === 4")
            page.locator("#projectSettings").click()
            expect(page.locator("#sheetTitle")).to_have_text("プロジェクト設定")
            click_backdrop(page)
            expect(sheet).not_to_be_visible()

            page.locator("#record").click()
            expect(page.locator("#directStart")).to_be_visible()
            page.evaluate("directJob={note:()=>{}}")
            click_backdrop(page)
            expect(sheet).to_be_visible()
            assert page.evaluate("!sheet.classList.contains('sheet-closing')")
            page.evaluate("directJob=null")
            click_backdrop(page)
            expect(sheet).not_to_be_visible()

            page.get_by_role("button",name="その他",exact=True).click()
            page.get_by_role("button",name="HTML単体で保存",exact=True).click()
            expect(page.get_by_role("link",name="HTMLをダウンロード")).to_be_visible()
            click_backdrop(page)
            expect(sheet).not_to_be_visible()
            page.locator("#backToHub").click()
            page.locator("#newItem").click()
            page.locator("#pname").fill("サンプルから作成")
            page.locator("#sheetFoot").get_by_text("作成", exact=True).click()
            expect(page.frame_locator("#frame").locator("#message")).to_be_attached()
            assert page.evaluate("projectData().keys.length === 6 && projectData().actions.length === 1 && projectData().duration === 4")
            page.locator("#backToHub").click()

            # Home picker, source decoding, preview and persisted project.
            source = '<!doctype html><meta charset="Shift_JIS"><h1 id="heading">日本語の素材</h1>'
            choose(page, "#importer", fixture("japanese.html", source, "shift_jis"))
            expect(page.locator("#app")).to_be_visible()
            expect(page.frame_locator("#frame").locator("#heading")).to_have_text("日本語の素材")
            expect(page.locator("#elements")).to_contain_text("日本語の素材")
            expect(page.locator("#projectTitle")).to_have_text("japanese")

            # Replacing HTML should clear actions addressed to elements in the old page.
            page.evaluate("extra.interaction={version:1,events:[{time:0,selector:'#heading',type:'click'}]}")
            dynamic = '<!doctype html><div id="mount"></div><script>document.querySelector("#mount").textContent="Ready";</script>'
            choose(page, "#load", fixture("dynamic.html", dynamic))
            expect(page.frame_locator("#frame").locator("#mount")).to_be_attached()
            expect(page.locator(".preview-panel").get_by_text("HTML操作 · Beta", exact=True)).to_be_visible()
            assert page.evaluate("projectData().studio.interaction === undefined")
            page.locator(".preview-panel").get_by_text("HTML操作 · Beta", exact=True).click()
            expect(page.frame_locator("#irViewport iframe").locator("#mount")).to_have_text("Ready")
            page.locator("#dismiss").click()

            page.locator("#backToHub").click()
            expect(page.locator("#hub")).to_be_visible()
            page.reload()
            expect(page.locator("#cards button[title='japanese']").first).to_be_visible()
            assert page.evaluate("catalog.items.filter(x => x.type === 'project' && x.name === 'japanese').length") == 1
            page.locator("#cards button[title='japanese']").first.click()
            expect(page.frame_locator("#frame").locator("#mount")).to_be_attached()
            assert page.evaluate("projectData().html") == dynamic

            # New project dialog file input.
            page.locator("#backToHub").click()
            page.locator("#newItem").click()
            page.locator("#method").select_option("file")
            page.locator("#startFile").set_input_files(fixture("fragment.html", '<h1 id="fragment">Fragment</h1>'))
            page.locator("#sheetFoot").get_by_text("作成", exact=True).click()
            expect(page.frame_locator("#frame").locator("#fragment")).to_have_text("Fragment")
            assert page.evaluate("projectData().keys.length === 0 && projectData().actions.length === 0")

            # A relative JSON fetch works without a sibling file or an external request.
            material = """<!doctype html><h1 id="mount"></h1><script>
            fetch("./data.json").then(r=>r.json()).then(data=>document.querySelector("#mount").textContent=data.title);
            </script>"""
            choose(page, "#load", fixture("json-source.html", material))
            page.get_by_role("button", name="その他", exact=True).click()
            page.get_by_role("button", name="関連JSONをHTMLに内蔵", exact=True).click()
            page.locator("#companionJSON").set_input_files({
                "name": "data.json", "mimeType": "application/json",
                "buffer": '{"title":"内蔵データ"}'.encode("utf-8"),
            })
            page.locator("#sheetFoot").get_by_text("内蔵する", exact=True).click()
            expect(page.locator("#sheet")).not_to_be_visible()
            page.locator(".preview-panel").get_by_text("HTML操作 · Beta", exact=True).click()
            expect(page.frame_locator("#irViewport iframe").locator("#mount")).to_have_text("内蔵データ")
            page.locator("#dismiss").click()

            # Download a portable Studio, reopen it from file:// without using browser storage,
            # and verify the previous project contents and embedded JSON survived.
            page.get_by_role("button", name="その他", exact=True).click()
            page.get_by_role("button", name="HTML単体で保存", exact=True).click()
            link = page.get_by_role("link", name="HTMLをダウンロード")
            expect(link).to_be_visible()
            with TemporaryDirectory() as folder:
                target = Path(folder) / "portable.html"
                with page.expect_download() as download:
                    link.click()
                download.value.save_as(target)
                reopened = browser.new_page()
                reopened.add_init_script("Object.defineProperty(window,'indexedDB',{get(){throw new Error('Disabled for test')}})")
                reopened.goto(target.as_uri())
                expect(reopened.locator("#storageWarning")).to_contain_text("HTMLに内蔵された作品")
                assert reopened.evaluate("portableMode && temp")
                assert reopened.evaluate("catalog.items.filter(x => x.type === 'project' && x.name === 'japanese').length") == 1
                expect(reopened.locator("#cards button[title='japanese']").first).to_be_visible()
                assert reopened.evaluate("Array.from(memory.values()).some(v=>v?.html?.includes('data-motion-studio-json'))")
                reopened.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
