var captureProtocol = (function(){ var module={exports:{}}; var exports=module.exports;
'use strict';
// Pure capture protocol rules; no device or UI side effects.
(function (root) {
  function failure(code, message) { var e = new Error(message); e.code = code; throw e; }
  function sceneId(s) {
    if (typeof s !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(s) || s === '_discard') failure(2, '非法场景 id');
    return s;
  }
  function parse(token) {
    var m = /^capture:([a-z0-9_-]{1,64}):(start|stop|retry):(r\d{13}[0-9a-f]{4})$/.exec(token || '');
    if (!m) return null;
    try { sceneId(m[1]); } catch (_) { return null; }
    return { scene: m[1], command: m[2], rid: m[3] };
  }
  function slot(existing, proposed) {
    if (!parse(proposed)) failure(2, '非法采集令牌');
    if (existing == null) return 'write';
    failure(2, '采集令牌槽已占用: ' + existing);
  }
  function heartbeat(value, now) {
    if (!/^\d{13}$/.test(String(value || ''))) failure(9, '采集引擎离线，请在 AutoJs6 手动启动');
    var age = now - Number(value);
    if (age < -2000 || age > 10000) failure(9, '采集引擎离线，请在 AutoJs6 手动启动');
  }
  function canRetry(manifest, scene) {
    return !!manifest && manifest.sceneId === scene && (manifest.state === 'failed' || manifest.state === 'recording');
  }
  function canPull(manifest) { return !!manifest && manifest.state === 'closed'; }
  var api = { sceneId: sceneId, parse: parse, slot: slot, heartbeat: heartbeat, canRetry: canRetry, canPull: canPull };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.captureProtocol = api;
})(this);

return module.exports; })();
var captureState = (function(){ var module={exports:{}}; var exports=module.exports;
'use strict';
// Pure session transitions. Persistence and UI code must serialize calls to this module.
(function (root) {
  function start(scene, instance, session, time) {
    return { schema: 'sgs-workbench/capture-session', schemaVersion: 1,
      sceneId: scene, instanceId: instance, sessionId: session, state: 'recording',
      frame: { width: 960, height: 540 }, startedAt: time, endedAt: null,
      frameCount: 0, frames: [], rejected: [], lastError: null, discardReason: null };
  }
  function copy(m) { return JSON.parse(JSON.stringify(m)); }
  function append(m, time) {
    if (!m || m.state !== 'recording') throw new Error('会话不在录制中');
    var result = copy(m), seq = result.frames.length + 1;
    if (seq > 999) throw new Error('会话帧数达到上限');
    var file = ('00' + seq).slice(-3) + '.png';
    result.frames.push({ seq: seq, file: file, savedAt: time, width: 960, height: 540, geometryMismatch: false });
    result.frameCount = seq;
    return result;
  }
  function frameRejected(m, time, width, height) {
    if (!m || m.state !== 'recording') throw new Error('会话不在录制中');
    if (typeof width !== 'number' || typeof height !== 'number' || width <= 0 || height <= 0 || width % 1 !== 0 || height % 1 !== 0) throw new Error('无效帧尺寸');
    var result = copy(m);
    if (result.rejected === undefined) result.rejected = [];
    if (!Array.isArray(result.rejected)) throw new Error('无效拒帧记录');
    result.rejected.push({ at: time, reason: 'geometry', width: width, height: height });
    return result;
  }
  function fail(m, reason, time) {
    if (!m || m.state !== 'recording') throw new Error('会话不在录制中');
    var result = copy(m); result.state = 'failed'; result.lastError = reason; result.endedAt = time; return result;
  }
  function close(m, time) {
    if (!m || m.state !== 'recording') throw new Error('会话不在录制中');
    var result = copy(m); result.state = 'closed'; result.endedAt = time; return result;
  }
  function discard(m, time) {
    if (!m || (m.state !== 'recording' && m.state !== 'failed')) throw new Error('会话不可重录');
    var result = copy(m); result.discardReason = m.state === 'failed' ? 'failed-retry' : 'user-retry';
    result.state = 'discarded'; result.endedAt = time; return result;
  }
  var api = { start: start, append: append, frameRejected: frameRejected, fail: fail, close: close, discard: discard };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.captureState = api;
})(this);

return module.exports; })();
var captureRetryTransaction = (function(){ var module={exports:{}}; var exports=module.exports;
'use strict';
// Called only while the capture runtime holds its frame/command mutex.
// Operations are injected so the same transition can be tested without Android.
(function (root) {
  function run(ops, current, scene) {
    if (!current || current.sceneId !== scene || (current.state !== 'recording' && current.state !== 'failed')) {
      throw new Error('没有可重录的当前场景');
    }
    var oldDir = ops.currentDir(), moved = false, destination = null;
    try {
      // The caller must hold the mutex before entering: any in-flight frame has
      // completed, and new frame writers cannot enter until this function returns.
      destination = ops.discardPath(current);
      ops.move(oldDir, destination);
      moved = true;
      ops.writeDiscarded(destination, current);
      var next = ops.createSession(scene, current.instanceId);
      return { oldSessionId: current.sessionId, newSessionId: next.sessionId, manifest: next };
    } catch (error) {
      if (moved) {
        try { ops.restore(destination, oldDir, current); }
        catch (restoreError) {
          var composite = new Error('重录失败且回退失败，需要人工处理：' + error + '；' + restoreError);
          composite.cause = error;
          composite.recoveryFailed = true;
          composite.oldDir = oldDir;
          composite.discardDir = destination;
          throw composite;
        }
      }
      throw error;
    }
  }
  // Recovery is deliberately conservative: an unexpected layout is never repaired by guessing.
  function reconcile(ops, tx) {
    if (!tx || ['moving', 'moved', 'created', 'committed'].indexOf(tx.phase) < 0) throw new Error('invalid capture transaction');
    ops.validate(tx);
    var oldExists = ops.exists(tx.oldDir), discarded = ops.exists(tx.discardDir), fresh = ops.exists(tx.newDir);
    if (ops.hasUnexpected(tx) || (oldExists && discarded) || (!oldExists && !discarded)) throw new Error('capture transaction requires manual recovery');
    if (tx.phase === 'moving' && oldExists && !fresh) { ops.removeTx(); return null; }
    if (oldExists || !discarded) throw new Error('capture transaction requires manual recovery');
    if (tx.phase === 'moving' || tx.phase === 'moved') {
      ops.validateOld(tx);
      // Validate the already-created session before modifying either directory.
      // It can exist when the process dies before persisting the created phase.
      if (fresh) ops.validateNew(tx);
      ops.finishDiscard(tx);
      if (!fresh) ops.createNew(tx);
      tx.phase = 'created'; ops.saveTx(tx);
    } else {
      if (!fresh) throw new Error('capture transaction requires manual recovery');
      ops.validateOld(tx); ops.validateNew(tx);
    }
    ops.finishNew(tx);
    tx.phase = 'committed'; ops.saveTx(tx);
    if (ops.complete) ops.complete(tx);
    ops.removeTx();
    return tx.newDir;
  }
  // The caller serializes frame writes and persists each stage before the next action.
  function runDurable(ops, tx) {
    ops.validate(tx);
    if (ops.exists(tx.oldDir) !== true || ops.exists(tx.discardDir) || ops.exists(tx.newDir) || ops.hasUnexpected(tx)) throw new Error('capture transaction requires manual recovery');
    tx.phase = 'moving'; ops.saveTx(tx);
    ops.move(tx.oldDir, tx.discardDir);
    tx.phase = 'moved'; ops.saveTx(tx);
    ops.validateOld(tx); ops.finishDiscard(tx); ops.createNew(tx);
    tx.phase = 'created'; ops.saveTx(tx);
    ops.finishNew(tx);
    tx.phase = 'committed'; ops.saveTx(tx);
    if (ops.complete) ops.complete(tx);
    ops.removeTx();
    return tx.newDir;
  }
  var api = { run: run, reconcile: reconcile, runDurable: runDurable };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.captureRetryTransaction = api;
})(this);

return module.exports; })();
// 独立采集入口：不调用生产 lifecycle，也不操作生产引擎或生产控制文件。
(function () {
    var ROOT = '/storage/emulated/0/Download/autosgs-logs';
    var CAP = ROOT + '/capture', TASK = ROOT + '/capture-task.txt';
    var HEART = ROOT + '/capture-heartbeat.txt', INSTANCE = ROOT + '/instance.txt';
    var TX = ROOT + '/capture-tx.json', RECEIPTS = ROOT + '/capture-receipts';
    var current = null, dir = null, disposed = false, ball = null, boxView = null, ballLp = null, recoveryLocked = false;
    var mutex = new java.util.concurrent.locks.ReentrantLock();
    var main = new android.os.Handler(android.os.Looper.getMainLooper());
    var wm = context.getSystemService(android.content.Context.WINDOW_SERVICE);
    var density = context.getResources().getDisplayMetrics().density;
    function px(n) { return Math.round(n * density); }
    function safe(p) {
        if (p !== ROOT && p.indexOf(ROOT + '/') !== 0) throw new Error('path outside project');
        if (String(new java.io.File(p).getCanonicalPath()) !== p) throw new Error('unsafe canonical path: ' + p);
        return p;
    }
    function mkdir(p) { safe(p); var f = new java.io.File(p); if (!f.isDirectory() && !f.mkdir()) throw new Error('mkdir failed: ' + p); safe(p); }
    function atomic(p, text) {
        safe(p); var tmp = p + '.tmp'; safe(tmp);
        if (new java.io.File(tmp).exists()) throw new Error('temporary file exists: ' + tmp);
        files.write(tmp, String(text));
        if (!new java.io.File(tmp).renameTo(new java.io.File(p))) throw new Error('rename failed: ' + p);
    }
    function save(m) { atomic(dir + '/session-manifest.json', JSON.stringify(m, null, 2) + '\n'); }
    function now() { return new Date().toISOString(); }
    function id() {
        var fmt = new java.text.SimpleDateFormat('yyyyMMdd-HHmmss');
        return String(fmt.format(new java.util.Date())) + '-' + ('0000' + Math.floor(Math.random() * 1679616).toString(36)).slice(-4);
    }
    function paint() { main.post(new java.lang.Runnable({run:function () {
        if (!ball || disposed) return;
        var shape = new android.graphics.drawable.GradientDrawable();
        shape.setShape(android.graphics.drawable.GradientDrawable.RECTANGLE);
        shape.setCornerRadius(px(10));
        shape.setColor(android.graphics.Color.parseColor(recoveryLocked || (current && current.state === 'failed') ? '#a03030' : current && current.state === 'recording' ? '#375f4c' : '#666666'));
        ball.setBackground(shape);
    }})); }
    // UI visibility must be acknowledged before screencap; never capture on timeout.
    function setBallVisible(visible) {
        var latch = new java.util.concurrent.CountDownLatch(1), error = null;
        var accepted = main.post(new java.lang.Runnable({run:function () {
            try { if (!boxView || disposed) throw new Error('capture window unavailable'); boxView.setVisibility(visible ? android.view.View.VISIBLE : android.view.View.INVISIBLE); }
            catch (e) { error = e; } finally { latch.countDown(); }
        }}));
        if (!accepted || !latch.await(3, java.util.concurrent.TimeUnit.SECONDS)) throw new Error('capture window visibility timeout');
        if (error) throw error;
    }
    function markFailed(reason) {
        if (current && current.state === 'recording') {
            current = captureState.fail(current, reason, now());
            try { save(current); } catch (e) { console.error('无法记录失败: ' + e); }
        }
        paint();
    }
    function start(scene) {
        if (current) throw new Error('already-recording');
        captureProtocol.sceneId(scene);
        var instance = String(files.read(safe(INSTANCE))).trim();
        if (!/^ld-\d+$/.test(instance)) throw new Error('invalid instance id');
        var scenePath = CAP + '/' + scene; mkdir(scenePath);
        var session = id(); dir = scenePath + '/' + session;
        safe(dir); if (new java.io.File(dir).exists()) throw new Error('session exists');
        mkdir(dir); current = captureState.start(scene, instance, session, now()); save(current); paint();
    }
    // The same mutex serializes screenshots, retry and stop. Transaction paths are
    // reconstructed from validated IDs; no arbitrary transaction path is trusted.
    function txOps() {
        function sessionId(s) { if (typeof s !== 'string' || !/^\d{8}-\d{6}-[a-z0-9]{4}$/.test(s)) throw new Error('invalid session id'); }
        function manifest(path, tx, expected) {
            safe(path); var m = JSON.parse(String(files.read(path + '/session-manifest.json')));
            if (m.schema !== 'sgs-workbench/capture-session' || m.schemaVersion !== 1 || m.sceneId !== tx.sceneId || m.sessionId !== expected || m.instanceId !== tx.instanceId || !Array.isArray(m.frames) || m.frameCount !== m.frames.length) throw new Error('invalid transaction manifest');
            return m;
        }
        return {
            validate: function (tx) {
                captureProtocol.sceneId(tx.sceneId); sessionId(tx.oldSessionId); sessionId(tx.newSessionId);
                var request = captureProtocol.parse(tx.token);
                if (!request || request.command !== 'retry' || request.scene !== tx.sceneId || request.rid !== tx.rid) throw new Error('invalid transaction request');
                if (tx.oldSessionId === tx.newSessionId || !/^ld-\d+$/.test(tx.instanceId)) throw new Error('invalid transaction identity');
                var base = CAP + '/' + tx.sceneId;
                if (tx.oldDir !== base + '/' + tx.oldSessionId || tx.discardDir !== base + '/_discard/' + tx.oldSessionId || tx.newDir !== base + '/' + tx.newSessionId) throw new Error('invalid transaction paths');
                safe(tx.oldDir); safe(tx.discardDir); safe(tx.newDir);
            },
            exists: function (p) { safe(p); return new java.io.File(p).isDirectory(); },
            hasUnexpected: function (tx) {
                var names = files.listDir(CAP + '/' + tx.sceneId) || [];
                for (var i = 0; i < names.length; i++) {
                    var name = String(names[i]);
                    if (!/^\d{8}-\d{6}-[a-z0-9]{4}$/.test(name) || name === tx.oldSessionId || name === tx.newSessionId) continue;
                    var path = CAP + '/' + tx.sceneId + '/' + name; safe(path);
                    var m = JSON.parse(String(files.read(path + '/session-manifest.json')));
                    if (m.state === 'recording' || m.state === 'failed') return true;
                }
                return false;
            },
            saveTx: function (tx) { tx.updatedAt = now(); atomic(TX, JSON.stringify(tx, null, 2) + '\n'); },
            removeTx: function () { safe(TX); if (new java.io.File(TX).exists() && !new java.io.File(TX).delete()) throw new Error('transaction removal failed'); },
            move: function (from, to) { safe(from); safe(to); if (new java.io.File(to).exists() || !new java.io.File(from).renameTo(new java.io.File(to))) throw new Error('discard move failed'); },
            validateOld: function (tx) { var m = manifest(tx.discardDir, tx, tx.oldSessionId); if (['recording', 'failed', 'discarded'].indexOf(m.state) < 0) throw new Error('invalid old state'); },
            validateNew: function (tx) { var m = manifest(tx.newDir, tx, tx.newSessionId); if (m.state !== 'recording' || m.frameCount !== 0) throw new Error('invalid new state'); },
            finishDiscard: function (tx) {
                var m = manifest(tx.discardDir, tx, tx.oldSessionId);
                if (m.state !== 'discarded') atomic(tx.discardDir + '/session-manifest.json', JSON.stringify(captureState.discard(m, now()), null, 2) + '\n');
            },
            createNew: function (tx) {
                mkdir(tx.newDir);
                atomic(tx.newDir + '/session-manifest.json', JSON.stringify(captureState.start(tx.sceneId, tx.instanceId, tx.newSessionId, now()), null, 2) + '\n');
            },
            finishNew: function (tx) { this.validateNew(tx); },
            complete: function (tx) {
                var path = RECEIPTS + '/' + tx.rid + '.json'; safe(path);
                if (new java.io.File(path).exists()) {
                    var existing = JSON.parse(String(files.read(path)));
                    if (existing.rid !== tx.rid || existing.token !== tx.token || existing.result !== 'ok' || existing.oldSessionId !== tx.oldSessionId || existing.newSessionId !== tx.newSessionId) throw new Error('conflicting retry receipt');
                    return;
                }
                atomic(path, JSON.stringify({rid:tx.rid, token:tx.token, command:'retry', sceneId:tx.sceneId, result:'ok', state:'recording', oldSessionId:tx.oldSessionId, newSessionId:tx.newSessionId, time:now(), error:null, recoveryRequired:false, transactionPath:null}) + '\n');
            },
            loadNew: function (tx) { return manifest(tx.newDir, tx, tx.newSessionId); }
        };
    }
    function retry(scene, parsed, token) {
        if (recoveryLocked) throw new Error('recovery locked');
        captureProtocol.sceneId(scene);
        // Recheck all scenes even when memory has a session: retry must never guess
        // which session to move after a restart or when another scene is active.
        var candidates = findActiveSessions();
        if (candidates.length !== 1 || candidates[0].manifest.sceneId !== scene) throw new Error('no unique retryable session');
        if (current && (current.sceneId !== scene || current.sessionId !== candidates[0].manifest.sessionId || dir !== candidates[0].path)) throw new Error('current session mismatch');
        current = candidates[0].manifest; dir = candidates[0].path;
        var base = CAP + '/' + scene, discard = base + '/_discard'; mkdir(discard);
        var freshId = id();
        var tx = { schema: 'sgs-workbench/capture-transaction', schemaVersion: 1, sceneId: scene, instanceId: current.instanceId,
            oldSessionId: current.sessionId, newSessionId: freshId, oldDir: dir,
            discardDir: discard + '/' + current.sessionId, newDir: base + '/' + freshId, rid: parsed.rid, token: token, updatedAt: now() };
        var ops = txOps();
        captureRetryTransaction.runDurable(ops, tx);
        dir = tx.newDir; current = ops.loadNew(tx);
        paint(); return current;
    }
    function reconcileTx() {
        safe(TX); if (!new java.io.File(TX).exists()) return false;
        var tx = JSON.parse(String(files.read(TX))), ops = txOps();
        if (tx.schema !== 'sgs-workbench/capture-transaction' || tx.schemaVersion !== 1) throw new Error('invalid transaction schema');
        var result = captureRetryTransaction.reconcile(ops, tx);
        if (result) { dir = result; current = ops.loadNew(tx); return true; }
        return false;
    }
    function stop() {
        if (!current) return;
        if (current.state === 'failed') { paint(); return; } // Keep the failed session addressable for retry.
        if (current.state === 'recording') { current = captureState.close(current, now()); save(current); }
        current = null; dir = null; paint();
    }
    function pngGeometry(file) {
        var f = new java.io.RandomAccessFile(safe(file), 'r');
        try {
            if (f.length() < 24) throw new Error('invalid PNG');
            var sig = [137,80,78,71,13,10,26,10];
            for (var i = 0; i < sig.length; i++) if (f.readUnsignedByte() !== sig[i]) throw new Error('invalid PNG');
            f.seek(12); if (f.readInt() !== 0x49484452) throw new Error('invalid PNG');
            var width = f.readInt(), height = f.readInt();
            if (width <= 0 || height <= 0) throw new Error('invalid PNG geometry');
            return { width: width, height: height };
        } finally { f.close(); }
    }
    function shot() {
        if (!mutex.tryLock()) return;
        var temp = null, ownedTemp = false;
        try {
            if (recoveryLocked || !current || current.state !== 'recording') { toast('未开始采集'); return; }
            var next = captureState.append(current, now());
            var target = dir + '/' + next.frames[next.frames.length - 1].file;
            temp = target + '.tmp';
            safe(target); safe(temp);
            if (new java.io.File(target).exists() || new java.io.File(temp).exists()) throw new Error('frame or temporary file exists');
            var result;
            try {
                setBallVisible(false);
                // Allow several display refreshes for SurfaceFlinger to compose the hidden window.
                sleep(150);
                ownedTemp = true;
                result = shell('screencap -p ' + temp, true);
            } finally {
                try { setBallVisible(true); }
                catch (restoreError) {
                    console.error('悬浮球恢复失败: ' + restoreError);
                    // A transient UI scheduling failure must not leave the control permanently hidden.
                    try { setBallVisible(true); } catch (retryError) { console.error('悬浮球再次恢复失败: ' + retryError); }
                    throw restoreError;
                }
            }
            if (result.code !== 0) { markFailed('capture'); return; }
            var geometry = pngGeometry(temp);
            if (geometry.width !== 960 || geometry.height !== 540) {
                var rejected = captureState.frameRejected(current, now(), geometry.width, geometry.height);
                save(rejected); current = rejected;
                console.warn('截图尺寸不符，已拒绝本帧: ' + geometry.width + 'x' + geometry.height); toast('截图尺寸不符，请切换横屏'); return;
            }
            safe(target); safe(temp);
            if (new java.io.File(target).exists() || !new java.io.File(temp).renameTo(new java.io.File(target))) throw new Error('frame rename failed');
            ownedTemp = false;
            save(next); current = next; paint(); toast(current.sceneId + ' 已存 ' + ('00' + current.frameCount).slice(-3));
        } catch (e) { console.error('采集失败: ' + e); markFailed('io'); }
        finally {
            if (ownedTemp && temp) {
                try { safe(temp); var tmpFile = new java.io.File(temp); if (tmpFile.exists() && (!tmpFile.isFile() || !tmpFile.delete())) throw new Error('temporary frame cleanup failed'); }
                catch (cleanupError) { console.error('临时截图清理失败: ' + cleanupError); markFailed('io'); }
            }
            mutex.unlock();
        }
    }
    function cleanReceipts() {
        safe(RECEIPTS);
        var names = (files.listDir(RECEIPTS) || []).filter(function (n) { return /^r\d{13}[0-9a-f]{4}\.json$/.test(String(n)); }).sort();
        while (names.length > 50) {
            var p = RECEIPTS + '/' + names.shift(), f = new java.io.File(p);
            try { safe(p); if (f.isFile() && !f.delete()) console.warn('无法清理旧回执: ' + p); }
            catch (e) { console.warn('跳过不安全回执: ' + p); }
        }
    }
    function receipt(parsed, token, result, oldId, error) {
        if (!parsed) return;
        var p = RECEIPTS + '/' + parsed.rid + '.json'; safe(p);
        if (new java.io.File(p).exists()) throw new Error('receipt already exists');
        atomic(p, JSON.stringify({rid:parsed.rid, token:token, command:parsed.command, sceneId:parsed.scene, result:result,
            state:result === 'ok' ? (current ? current.state : 'closed') : 'failed', oldSessionId:oldId,
            newSessionId:current ? current.sessionId : null, time:now(), error:error ? String(error) : null,
            recoveryRequired:recoveryLocked, transactionPath:recoveryLocked ? TX : null}) + '\n');
        cleanReceipts();
    }
    function poll() {
        if (!mutex.tryLock()) return;
        var parsed = null, token = null, requestSessionId = current ? current.sessionId : null;
        try {
            atomic(HEART, String(new Date().getTime()));
            safe(TASK);
            if (!new java.io.File(TASK).exists()) return;
            token = String(files.read(TASK));
            parsed = captureProtocol.parse(token);
            if (!parsed) { console.warn('删除无效采集令牌'); if (!new java.io.File(TASK).delete()) throw new Error('无法删除无效令牌'); return; }
            if (recoveryLocked && parsed.command !== 'stop') { if (!new java.io.File(TASK).delete()) throw new Error('无法删除令牌'); throw new Error('需要人工恢复'); }
            if (!new java.io.File(TASK).delete()) throw new Error('无法消费令牌');
            if (parsed.command === 'start') start(parsed.scene);
            else if (parsed.command === 'stop') stop();
            else if (parsed.command === 'retry') retry(parsed.scene, parsed, token);
            if (parsed.command !== 'retry') receipt(parsed, token, 'ok', requestSessionId, null);
        } catch (e) {
            console.error('采集轮询异常: ' + e);
            if (new java.io.File(TX).exists()) { recoveryLocked = true; console.error('需人工恢复: ' + TX); paint(); }
            else if (!parsed || parsed.command !== 'retry') markFailed('io');
            // A retained transaction may already be committed; only reconciliation
            // can decide its outcome. Never publish an error that contradicts it.
            if (!new java.io.File(TX).exists()) {
                try { receipt(parsed, token, 'error', requestSessionId, e); }
                catch (receiptError) { console.error('无法写入采集失败回执: ' + receiptError); }
            }
        }
        finally { mutex.unlock(); }
    }
    function findActiveSessions() {
        safe(CAP);
        var instance = String(files.read(safe(INSTANCE))).trim();
        if (!/^ld-\d+$/.test(instance)) throw new Error('invalid instance id');
        var scenes = files.listDir(CAP), recovered = [];
        if (!scenes) throw new Error('cannot list capture directory');
        for (var i = 0; i < scenes.length; i++) {
            var scene = String(scenes[i]);
            try { captureProtocol.sceneId(scene); } catch (ignored) { continue; }
            var scenePath = CAP + '/' + scene; safe(scenePath);
            if (!new java.io.File(scenePath).isDirectory()) continue;
            var sessions = files.listDir(scenePath);
            if (!sessions) throw new Error('cannot list scene directory: ' + scenePath);
            for (var j = 0; j < sessions.length; j++) {
                var session = String(sessions[j]);
                if (!/^\d{8}-\d{6}-[a-z0-9]{4}$/.test(session)) continue;
                var path = scenePath + '/' + session, manifestPath = path + '/session-manifest.json';
                safe(path); safe(manifestPath);
                if (!new java.io.File(path).isDirectory() || !new java.io.File(manifestPath).isFile()) throw new Error('missing session manifest: ' + path);
                var m = JSON.parse(String(files.read(manifestPath)));
                if (m.schema !== 'sgs-workbench/capture-session' || m.schemaVersion !== 1 || m.sceneId !== scene || m.sessionId !== session || m.instanceId !== instance || !Array.isArray(m.frames) || m.frameCount !== m.frames.length || ['recording', 'failed', 'closed'].indexOf(m.state) < 0) throw new Error('invalid session manifest: ' + path);
                if (m.state === 'recording' || m.state === 'failed') recovered.push({ manifest: m, path: path });
            }
        }
        return recovered;
    }
    function recoverInterrupted() {
        var recovered = findActiveSessions();
        if (recovered.length > 1) throw new Error('multiple interrupted sessions; inspect manually');
        if (recovered.length === 1 && recovered[0].manifest.state === 'recording') {
            dir = recovered[0].path; current = recovered[0].manifest;
            markFailed('interrupted');
        }
    }
    function show() {
        var latch = new java.util.concurrent.CountDownLatch(1), error = null;
        main.post(new java.lang.Runnable({run:function () { try {
            var box = new android.widget.TextView(context);
            box.setText('截图'); box.setTextColor(android.graphics.Color.WHITE);
            box.setTextSize(14); box.setGravity(android.view.Gravity.CENTER);
            box.setTag('auto-sgs-capture:ball'); ball = box;
            var lp = new android.view.WindowManager.LayoutParams();
            lp.type = android.os.Build.VERSION.SDK_INT >= 26 ? 2038 : android.view.WindowManager.LayoutParams.TYPE_PHONE;
            lp.format = android.graphics.PixelFormat.RGBA_8888; lp.flags = android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
            lp.width = px(52); lp.height = px(42); lp.gravity = android.view.Gravity.TOP | android.view.Gravity.LEFT;
            var metrics = context.getResources().getDisplayMetrics(), prefs = context.getSharedPreferences('auto-sgs-capture-ball', 0);
            var maxX = Math.max(0, metrics.widthPixels - lp.width), maxY = Math.max(0, metrics.heightPixels - lp.height);
            lp.x = Math.max(0, Math.min(maxX, prefs.getInt('x', maxX - px(6))));
            lp.y = Math.max(0, Math.min(maxY, prefs.getInt('y', px(100))));
            ballLp = lp;
            var sx = 0, sy = 0, bx = 0, by = 0, moved = false;
            box.setOnTouchListener(new android.view.View.OnTouchListener({onTouch:function (v, event) {
                var action = event.getAction();
                if (action === 0) { sx = event.getRawX(); sy = event.getRawY(); bx = lp.x; by = lp.y; moved = false; return true; }
                if (action === 2) {
                    var dx = event.getRawX() - sx, dy = event.getRawY() - sy;
                    if (Math.abs(dx) > px(8) || Math.abs(dy) > px(8)) moved = true;
                    if (moved) { lp.x = Math.max(0, Math.min(maxX, Math.round(bx + dx))); lp.y = Math.max(0, Math.min(maxY, Math.round(by + dy))); wm.updateViewLayout(v, lp); }
                    return true;
                }
                if (action === 1 || action === 3) {
                    if (moved) { prefs.edit().putInt('x', lp.x).putInt('y', lp.y).apply(); return true; }
                    if (action === 3) return true;
                    threads.start(shot);
                    return true;
                }
                return true;
            }}));
            lp.setTitle('auto-sgs-capture:ball'); wm.addView(box, lp); boxView = box;
        } catch (e) { error = e; } finally { latch.countDown(); } }}));
        if (!latch.await(3, java.util.concurrent.TimeUnit.SECONDS) || error) throw new Error('无法显示悬浮球: ' + error);
    }
    safe(ROOT); mkdir(CAP);
    var noMedia = CAP + '/.nomedia'; safe(noMedia); if (!new java.io.File(noMedia).exists()) files.write(noMedia, '');
    // 锁只属于采集进程，确保同入口重复启动时不会出现两个令牌消费者。
    var lockFile = new java.io.RandomAccessFile(safe(CAP + '/engine.lock'), 'rw');
    var engineLock = lockFile.getChannel().tryLock(); if (!engineLock) throw new Error('采集引擎已运行');
    mkdir(RECEIPTS); cleanReceipts();
    try { if (!reconcileTx()) recoverInterrupted(); } catch (e) { recoveryLocked = true; console.error('需人工恢复，检查事务及相关路径: ' + TX + '；' + e); }
    show(); paint();
    events.on('exit', function () { disposed = true; try { main.post(new java.lang.Runnable({run:function () { try { if (boxView) wm.removeViewImmediate(boxView); } catch (e) { console.error('悬浮窗清理失败: ' + e); } }})); } catch (e) { console.error('无法调度悬浮窗清理: ' + e); } try { engineLock.release(); lockFile.close(); } catch (e) {} });
    setInterval(poll, 3000); poll();
})();
