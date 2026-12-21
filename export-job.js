// Timeout and cancellation scope shared by every asynchronous stage.
class ExportJob {
  constructor(report, frames) {
    this.report = report;
    this.frames = frames;
    this.controller = new AbortController();
    this.started = Date.now();
    this.done = 0;
    this.saved = 0;
    this.log = [];
    this.initial = [];
    this.failures = [];
    this.nextEvent = 0;
    this.nextStep = 0;
    this.activeSteps = new Map();
    this.timings = new Map();
    this.context = {};
    this.outcome = "running";
  }
  diagnostics(appVersion) {
    return {
      version:3, appVersion, outcome:this.outcome,
      elapsedMs:Math.max(0, Date.now()-this.started),
      frames:this.frames, completed:this.done, saved:this.saved,
      ...this.context,
      activeSteps:[...this.activeSteps.values()].map(step => ({
        stage:step.stage,frame:step.frame,id:step.id,timeoutMs:step.timeoutMs,elapsedMs:Math.max(0,Date.now()-step.started)
      })),
      summary:[...this.timings.values()].map(({stage,count,failed,totalMs,maxMs}) => ({
        stage,count,failed,averageMs:Math.round(totalMs/count),maxMs
      })),
      eventCount:this.nextEvent,
      events:[...new Map([...this.initial,...this.failures,...this.log].map(event => [event.seq,event])).values()]
        .sort((a,b) => a.seq-b.seq)
    };
  }
  get signal() { return this.controller.signal; }
  get cancelled() { return this.signal.aborted; }
  set cancelled(value) { if (value) this.stop(); }
  stop(reason = "中止しました", trigger = "request") {
    if (this.cancelled) return;
    this.context.stop = {trigger,elapsedMs:Date.now()-this.started};
    this.note("書き出し中止",null,trigger);
    this.controller.abort(Error(reason));
  }
  check() { if (this.cancelled) throw this.signal.reason; }
  note(stage, frame, detail, message, data) {
    const event = {seq:++this.nextEvent,stage,frame,detail,elapsedMs:Math.max(0,Date.now()-this.started)};
    if (message) event.message = exportDiagnosticMessage(message);
    if (data) Object.assign(event,data);
    if (this.initial.length < 28) this.initial.push(event);
    if (message || detail === "EXPORT_TIMEOUT") {
      this.failures.push(event);
      if (this.failures.length > 24) this.failures.shift();
    }
    this.log.push(event);
    if (this.log.length > 160) this.log.shift();
  }
  show(stage, frame = null) {
    this.report(this.done, this.frames, stage + (frame === null ? "" : " · " + frame + " / " + this.frames)
      + "（完了 " + this.done + "・一時保存 " + this.saved + "）");
  }
  async step(stage, frame, ms, operation, disposeLate) {
    this.check();
    this.show(stage, frame);
    const id = ++this.nextStep;
    this.note(stage, frame, "start",null,{id,timeoutMs:ms});
    this.activeSteps.set(id,{id,stage,frame,timeoutMs:ms,started:Date.now()});
    let failed = true;
    let timer, abort, abandoned = false;
    const scope = new AbortController();
    const started = Date.now();
    try {
      const interrupted = new Promise((_, reject) => {
        abort = () => { abandoned = true; scope.abort(this.signal.reason); reject(this.signal.reason); };
        this.signal.addEventListener("abort", abort, {once:true});
        timer = setTimeout(() => {
          abandoned = true;
          const error = Error(stage + "が " + ms / 1000 + " 秒以内に完了しませんでした" + (frame === null ? "" : "（" + frame + "フレーム目）"));
          error.code = "EXPORT_TIMEOUT";
          scope.abort(error);
          reject(error);
        }, ms);
      });
      const pending = Promise.resolve().then(() => { this.check(); return operation(scope.signal); }).then(value => {
        if (abandoned) disposeLate?.(value);
        return value;
      });
      const value = await Promise.race([pending, interrupted]);
      if (Date.now() - started > ms) {
        disposeLate?.(value);
        const error = Error(stage + "が制限時間を超えました");
        error.code = "EXPORT_TIMEOUT";
        throw error;
      }
      this.check();
      failed = false;
      this.note(stage, frame, "ok",null,{id,durationMs:Math.max(0,Date.now()-started)});
      return value;
    } catch (error) {
      const type = exportDiagnosticType(error);
      this.note(stage, frame, type, error?.message || error,{id,durationMs:Math.max(0,Date.now()-started),errorType:type});
      throw error;
    } finally {
      this.activeSteps.delete(id);
      const durationMs = Math.max(0,Date.now()-started);
      const stats = this.timings.get(stage) || {stage,count:0,failed:0,totalMs:0,maxMs:0};
      stats.count++;
      stats.failed += Number(failed);
      stats.totalMs += durationMs;
      stats.maxMs = Math.max(stats.maxMs,durationMs);
      this.timings.set(stage,stats);
      clearTimeout(timer);
      this.signal.removeEventListener("abort", abort);
    }
  }
}

// Exception strings can contain HTML, selectors or local paths. Keep only recognized
// signatures and a fixed description, with no raw browser or project text.
function exportDiagnosticMessage(message) {
  const value = String(message || "");
  const signatures = [
    [/unsupported color function/i,"unsupported-css-color"],
    [/クローンのDOM|cloned (?:iframe|document)|iframe window/i,"clone-document"],
    [/フォント|\bfont/i,"font"],
    [/クローンの画像|画像|image/i,"image"],
    [/タイムアウト|制限時間|timed? ?out/i,"timeout"],
    [/中止|一時停止|abort/i,"cancelled"],
    [/メモリ|allocat|quota|容量/i,"allocation-or-quota"],
    [/GPU|WebGL|context lost/i,"gpu"],
    [/VideoEncoder|WebCodecs|codec|エンコード|フレーム不足/i,"encoder"],
    [/非対応|not supported/i,"unsupported"],
    [/Worker/i,"worker"],
    [/PNG/i,"png"],
    [/ZIP/i,"zip"],
  ];
  return signatures.find(([pattern]) => pattern.test(value))?.[1] || "unrecognized-error";
}

function exportDiagnosticType(error) {
  const allowed = ["EXPORT_TIMEOUT","EXPORT_CAPTURE","Error","TypeError","RangeError",
    "AbortError","NotSupportedError","InvalidStateError","OperationError","QuotaExceededError",
    "DataError","SecurityError","EncodingError","NotReadableError"];
  for (const value of [error?.code,error?.name]) if (allowed.includes(value)) return value;
  return "Error";
}

function openExportCheckpoints() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("motion-studio-export-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("parts");
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error("一時保存データベースが使用中です"));
    request.onsuccess = () => resolve(request.result);
  });
}

function exportTransaction(db, mode, operation, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return; }
    const transaction = db.transaction("parts", mode);
    const onAbort = () => { try { transaction.abort(); } catch {} };
    signal?.addEventListener("abort", onAbort, {once:true});
    const clean = () => signal?.removeEventListener("abort", onAbort);
    let result;
    transaction.oncomplete = () => { clean(); resolve(result?.result); };
    transaction.onabort = () => { clean(); reject(signal?.reason || transaction.error || Error("一時保存が中断されました")); };
    try { result = operation(transaction.objectStore("parts")); }
    catch (error) { onAbort(); reject(error); }
  });
}

function exportCheckpoint(db, key, manifest, signal) {
  const prefix = [key, manifest.id];
  return {
    manifest,
    read(index, stageSignal = signal) { return exportTransaction(db, "readonly", store => store.get([...prefix, index]), stageSignal); },
    async write(index, blob, stageSignal = signal) {
      const next = {...manifest, count:index+1, bytes:manifest.bytes+blob.size};
      await exportTransaction(db, "readwrite", store => {
        // Atomic commit. The checkpoint never points to a missing frame.
        const existing = store.get(key);
        existing.onsuccess = () => {
          const prior = existing.result;
          if (prior ? prior.id !== manifest.id || prior.count !== index : index !== 0) {
            store.transaction.abort();
            return;
          }
          store.put(blob, [...prefix, index]);
          store.put(next, key);
        };
      }, stageSignal);
      Object.assign(manifest, next);
    },
    remove() { return removeExportCheckpoint(db, key, manifest.id); }
  };
}

function removeExportCheckpoint(db, key, id) {
  return exportTransaction(db, "readwrite", store => {
    store.delete(IDBKeyRange.bound([key,id,0], [key,id,Number.MAX_SAFE_INTEGER]));
    const check = store.get(key);
    check.onsuccess = () => { if (check.result?.id === id) store.delete(key); };
  });
}

if (typeof module !== "undefined") module.exports = {ExportJob};

function exportWorkerMain() {
  const engine = makeDirectExport();
  let encoder, zip;
  self.onmessage = async ({data}) => {
    const {id, command, args} = data;
    try {
      let result;
      if (command === "video") encoder = engine.encoder(...args);
      else if (command === "zip") zip = new engine.PNGZip();
      else if (command === "encode") await encoder.add(args[0]);
      else if (command === "append") { await zip.add(...args); result = zip.offset; }
      else if (command === "finish") result = encoder ? await encoder.finish() : zip.finish();
      self.postMessage({id, result});
    } catch (error) {
      self.postMessage({id, error:error.message || String(error)});
    } finally {
      if (command === "encode") args[0].close();
    }
  };
}

function createExportWorker() {
  const script = new Blob([makeDirectExport.toString(), "\n(", exportWorkerMain.toString(), ")()"], {type:"text/javascript"});
  const url = URL.createObjectURL(script);
  let worker;
  try { worker = new Worker(url); }
  finally { URL.revokeObjectURL(url); }
  let next = 0, waiting, fault;
  function fail(error) {
    fault = error;
    waiting?.reject(error);
    waiting = null;
  }
  worker.onerror = event => fail(Error(event.message || "書き出しWorkerを起動できません"));
  worker.onmessageerror = () => fail(Error("書き出しWorkerの応答を読み取れません"));
  worker.onmessage = ({data}) => {
    if (waiting?.id !== data.id) return;
    const response = waiting;
    waiting = null;
    if (data.error) response.reject(Error(data.error));
    else response.resolve(data.result);
  };
  return {
    send(command, args = [], transfer = []) {
      if (fault) return Promise.reject(fault);
      if (waiting) return Promise.reject(Error("書き出しWorkerは処理中です"));
      return new Promise((resolve, reject) => {
        const id = ++next;
        waiting = {id, resolve, reject};
        try { worker.postMessage({id, command, args}, transfer); }
        catch (error) { waiting = null; reject(error); }
      });
    },
    close() { worker.terminate(); fail(Error("書き出しWorkerを終了しました")); }
  };
}
