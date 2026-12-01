var recipePlan = (function(){ var module={exports:{}}; var exports=module.exports;
'use strict';
// Validate the deployed package again on the device. Deployment checks are not
// a reason to trust mutable files when a recipe is about to click the game.
var PROFILE = 'emu-ld-960x540';
var WIDTH = 960, HEIGHT = 540;
var CONSUMES = ['stamina', 'energy', 'sycee', 'fodder', 'jadeOrPay'];
function fail(message) { throw new Error(message); }
function object(value) { return value && typeof value === 'object' && !Array.isArray(value); }
function finite(value) { return typeof value === 'number' && isFinite(value); }
function safeInteger(value) { return finite(value) && Math.floor(value) === value && Math.abs(value) <= 9007199254740991; }
function id(value, name) { if (typeof value !== 'string' || !/^[a-z0-9._-]{1,80}$/.test(value)) fail(name + '无效'); return value; }
function threshold(value) { if (typeof value !== 'number' || !isFinite(value) || value <= 0 || value > 1) fail('模板阈值无效'); return value; }
function assetPath(value) {
  if (typeof value !== 'string' || value.length > 200 || value.indexOf('\\') >= 0) fail('模板路径无效');
  var parts = value.split('/');
  for (var i = 0; i < parts.length; i++) if (!/^[a-z0-9._-]+$/.test(parts[i]) || parts[i] === '.' || parts[i] === '..') fail('模板路径无效');
  if (parts.length !== 3 || parts[0] !== 'assets' || parts[1] !== PROFILE) fail('模板不属于模拟器配置');
  return value;
}
function build(manifest, recipe, sceneId) {
  id(sceneId, '场景 ID');
  if (!object(manifest) || manifest.schema !== 'sgs-workbench/recipe-package' || manifest.schemaVersion !== 1 || !/^pkg-\d{8}-\d{6}$/.test(manifest.packageId || '')) fail('配方 manifest 无效');
  if (!Array.isArray(manifest.files) || !Array.isArray(manifest.scenes) || !object(recipe) || !Array.isArray(recipe.scenes)) fail('配方清单无效');
  var files = {}, fileList = [];
  for (var i = 0; i < manifest.files.length; i++) {
    var file = manifest.files[i];
    if (!object(file) || typeof file.path !== 'string' || files[file.path] || !/^[0-9a-f]{64}$/.test(file.sha256 || '') || !safeInteger(file.bytes) || file.bytes < 0) fail('配方文件清单无效');
    if (file.path === 'recipe.json') fileList.push(file);
    else assetPath(file.path);
    files[file.path] = file;
  }
  fileList = Object.keys(files).map(function (key) { return files[key]; });
  if (!files['recipe.json']) fail('配方缺少 recipe.json');
  var summary = null, scene = null;
  for (i = 0; i < manifest.scenes.length; i++) if (manifest.scenes[i] && manifest.scenes[i].id === sceneId) summary = manifest.scenes[i];
  for (i = 0; i < recipe.scenes.length; i++) if (recipe.scenes[i] && recipe.scenes[i].id === sceneId) scene = recipe.scenes[i];
  if (!summary || !scene || !summary.profileStatus || summary.profileStatus[PROFILE] !== 'bound') fail('场景不存在或未绑定模拟器');
  for (i = 0; i < CONSUMES.length; i++) if (!scene.consumes || scene.consumes[CONSUMES[i]] !== false) fail('最小运行器只接受不消耗资源的场景');
  if (!Array.isArray(scene.elements) || !Array.isArray(scene.steps) || !Array.isArray(scene.branches) || scene.branches.length) fail('场景包含不支持的分支或列表');
  if (scene.steps.length > 20) fail('最小运行器最多支持 20 个步骤');
  var elements = {}, order = [];
  for (i = 0; i < scene.elements.length; i++) {
    var element = scene.elements[i];
    if (!object(element) || elements[element.id]) fail('识别物 ID 重复或无效');
    id(element.id, '识别物 ID');
    if (element.kind !== 'template' || !object(element.bindings) || !object(element.bindings[PROFILE])) fail('最小运行器只接受模板识别物');
    var binding = element.bindings[PROFILE], rect = binding.rect;
    if (!Array.isArray(rect) || rect.length !== 4) fail('模板区域无效');
    for (var j = 0; j < 4; j++) if (!safeInteger(rect[j]) || rect[j] < 0 || rect[j] >= (j % 2 ? HEIGHT : WIDTH)) fail('模板区域越界');
    if (rect[2] <= rect[0] || rect[3] <= rect[1]) fail('模板区域为空');
    var asset = binding.template && assetPath(binding.template.asset);
    if (!asset || !files[asset]) fail('模板素材不在文件清单中: ' + element.id);
    var normalized = { id: element.id, rect: rect.slice(), threshold: threshold(binding.threshold), asset: asset };
    elements[element.id] = normalized; order.push(normalized);
  }
  var steps = [];
  for (i = 0; i < scene.steps.length; i++) {
    var step = scene.steps[i];
    if (!object(step) || ['waitImage', 'tap', 'waitMs'].indexOf(step.type) < 0) fail('不支持的步骤类型: ' + (step && step.type));
    if (step.enabled === false) continue;
    if (step.optional === true) fail('最小运行器不执行可选步骤');
    var copy = { id: step.id || String(i + 1), type: step.type, index: i };
    if (step.type === 'waitMs') {
      if (!finite(step.ms) || step.ms < 0 || step.ms > 60000) fail('等待时间无效');
      copy.ms = step.ms;
    } else {
      var ref = step.type === 'tap' ? step.target && step.target.ref : step.ref;
      if (step.type === 'tap' && (!step.target || step.target.kind !== 'image')) fail('只允许点击识别成功的模板');
      if (!elements[ref]) fail('步骤引用的模板不存在: ' + ref);
      copy.ref = ref;
      copy.threshold = step.type === 'waitImage' ? threshold(step.threshold) : elements[ref].threshold;
      if (step.type === 'waitImage' && (!finite(step.timeoutMs) || step.timeoutMs < 100 || step.timeoutMs > 60000)) fail('等待模板超时无效');
      if (step.type === 'waitImage') copy.timeoutMs = step.timeoutMs;
    }
    steps.push(copy);
  }
  if (!steps.length) fail('场景没有可执行步骤');
  return { packageId: manifest.packageId, sceneId: sceneId, elements: elements, elementOrder: order, steps: steps, files: fileList };
}
module.exports = { build: build, PROFILE: PROFILE, WIDTH: WIDTH, HEIGHT: HEIGHT, assetPath: assetPath };

return module.exports; })();
var recipeInterpreter = (function(){ var module={exports:{}}; var exports=module.exports;
'use strict';
// Only three deterministic actions are implemented. Every failure aborts the
// run; there is no fixed-coordinate or optional-step fallback.
function execute(plan, vision) {
  var events = [];
  try {
  function record(type, step, extra) {
    var event = { type: type, stepIndex: step.index, stepId: step.id, time: new Date().toISOString() };
    if (extra) Object.keys(extra).forEach(function (key) { event[key] = extra[key]; });
    events.push(event);
  }
  for (var i = 0; i < plan.steps.length; i++) {
    var step = plan.steps[i], element = plan.elements[step.ref];
    if (step.type === 'waitMs') {
      record('wait:start', step, { ms: step.ms });
      vision.sleep(step.ms);
      record('wait:done', step);
      continue;
    }
    if (step.type === 'waitImage') {
      var started = Date.now(), hit = null;
      record('image:wait', step, { ref: step.ref, timeoutMs: step.timeoutMs, threshold: step.threshold });
      do {
        hit = vision.findOnce(element, step.threshold);
        if (hit) break;
        if (Date.now() - started >= step.timeoutMs) throw new Error('等待模板超时: ' + step.ref);
        vision.sleep(300);
      } while (true);
      record('image:found', step, { ref: step.ref, hit: hit });
      continue;
    }
    if (step.type === 'tap') {
      record('tap:find', step, { ref: step.ref, threshold: step.threshold });
      var tapStarted = Date.now(), target = null;
      do {
        target = vision.findOnce(element, step.threshold);
        if (target) break;
        if (Date.now() - tapStarted >= 3000) throw new Error('点击前未找到模板: ' + step.ref);
        vision.sleep(300);
      } while (true);
      vision.tap(target);
      record('tap:done', step, { ref: step.ref, hit: target });
    }
  }
  return events;
  } catch (error) {
    try { error.recipeEvents = events; } catch (ignored) {}
    throw error;
  }
}
module.exports = { execute: execute };

return module.exports; })();
var recipeVision = (function(){ var module={exports:{}}; var exports=module.exports;
'use strict';
var GAME_PACKAGE = 'com.sanguosha.mjz.mi';
function create(io) {
  function findOnce(element, threshold) {
    io.checkStop();
    var captured = io.capture(), frame = captured.image, clipped = null;
    try {
      if (!frame || frame.getWidth() !== 960 || frame.getHeight() !== 540) throw new Error('运行帧不是 960x540');
      var template = io.template(element);
      if (!template || template.getWidth() !== element.rect[2] - element.rect[0] || template.getHeight() !== element.rect[3] - element.rect[1]) throw new Error('模板尺寸与绑定区域不符: ' + element.id);
      clipped = io.clip(frame, element.rect[0], element.rect[1], template.getWidth(), template.getHeight());
      var point = io.findImage(clipped, template, { threshold: threshold });
      if (!point) return null;
      var hit = {
        x: element.rect[0] + point.x + Math.round(template.getWidth() / 2),
        y: element.rect[1] + point.y + Math.round(template.getHeight() / 2),
        left: element.rect[0] + point.x,
        top: element.rect[1] + point.y,
        screenshot: captured.path
      };
      if (hit.x < element.rect[0] || hit.x >= element.rect[2] || hit.y < element.rect[1] || hit.y >= element.rect[3]) throw new Error('模板中心越出绑定区域');
      return hit;
    } finally {
      if (clipped) try { clipped.recycle(); } catch (e) { io.log('裁剪图回收失败: ' + e); }
      if (frame) try { frame.recycle(); } catch (e2) { io.log('运行帧回收失败: ' + e2); }
    }
  }
  function assertForeground() {
    var foreground;
    try { foreground = io.currentPackage(); } catch (e) { throw new Error('无法确认前台应用'); }
    if (foreground !== GAME_PACKAGE) throw new Error('游戏不在前台，禁止点击: ' + foreground);
  }
  function tap(hit) {
    io.checkStop();
    assertForeground();
    io.checkStop();
    if (io.click(hit.x, hit.y) === false) throw new Error('AutoJs6 未执行点击');
  }
  function sleep(ms) {
    var end = Date.now() + ms;
    do {
      io.checkStop();
      var remaining = end - Date.now();
      if (remaining <= 0) break;
      io.sleep(Math.min(200, remaining));
    } while (true);
  }
  return { findOnce: findOnce, tap: tap, sleep: sleep, assertForeground: assertForeground };
}
module.exports = { create: create, GAME_PACKAGE: GAME_PACKAGE };

return module.exports; })();
// 独立模拟器配方入口：不调用生产 lifecycle，不读取生产或采集控制文件。
(function () {
    var ROOT = '/storage/emulated/0/Download/autosgs-logs';
    var RECIPES = ROOT + '/recipes', RUNS = ROOT + '/recipe-runs';
    var TASK = ROOT + '/recipe-task.txt', STOP = ROOT + '/recipe-stop.txt';
    var HEART = ROOT + '/recipe-heartbeat.txt';
    var activeRun = null, shotCounter = 0, rootShell = null;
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
    function read(p) { safe(p); if (!new java.io.File(p).isFile()) throw new Error('not a regular file: ' + p); return String(files.read(p)); }
    function readJson(p) { return JSON.parse(read(p)); }
    function heartbeat() { atomic(HEART, JSON.stringify({ at: new Date().getTime(), busy: !!activeRun, runId: activeRun })); }
    function parse(token) {
        var m = /^recipe:([a-z0-9._-]{1,80}):(check|run):(r\d{13}[0-9a-f]{4})$/.exec(token);
        return m ? { sceneId: m[1], command: m[2], rid: m[3] } : null;
    }
    function createRootShell() {
        var process = new java.lang.ProcessBuilder(java.util.Arrays.asList('su')).redirectErrorStream(true).start();
        var writer = new java.io.BufferedWriter(new java.io.OutputStreamWriter(process.getOutputStream(), 'UTF-8'));
        var reader = new java.io.BufferedReader(new java.io.InputStreamReader(process.getInputStream(), 'UTF-8'));
        return {
            exec: function (command) {
                writer.write(command + "; printf '\\n__AUTO_SGS_ROOT_DONE__:%s\\n' \"$?\"\n"); writer.flush();
                for (var lines = 0; lines < 100; lines++) {
                    var line = reader.readLine(); if (line === null) throw new Error('持久 root shell 已退出');
                    var match = /^__AUTO_SGS_ROOT_DONE__:(\d+)$/.exec(String(line).trim());
                    if (match) return { code: Number(match[1]) };
                }
                throw new Error('持久 root shell 输出异常');
            },
            close: function () { try { writer.close(); } catch (e) {} try { reader.close(); } catch (e2) {} process.destroy(); }
        };
    }
    function stopped() {
        safe(STOP); var file = new java.io.File(STOP);
        if (!file.exists()) return false;
        if (!file.isFile() || !file.delete()) throw new Error('无法消费停止请求');
        var error = new Error('用户停止'); error.code = 'STOPPED'; throw error;
    }
    function digest(p) {
        var input = new java.io.FileInputStream(safe(p));
        try {
            var md = java.security.MessageDigest.getInstance('SHA-256'), buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 8192), count;
            while ((count = input.read(buffer)) !== -1) md.update(buffer, 0, count);
            var bytes = md.digest(), hex = '';
            for (var i = 0; i < bytes.length; i++) hex += ('0' + (bytes[i] & 255).toString(16)).slice(-2);
            return hex;
        } finally { input.close(); }
    }
    function load(sceneId) {
        var packageId = read(RECIPES + '/current.txt').trim();
        if (!/^pkg-\d{8}-\d{6}$/.test(packageId)) throw new Error('current.txt 无效');
        var packageDir = RECIPES + '/' + packageId; safe(packageDir);
        if (!new java.io.File(packageDir).isDirectory()) throw new Error('当前配方包不存在');
        var plan = recipePlan.build(readJson(packageDir + '/manifest.json'), readJson(packageDir + '/recipe.json'), sceneId);
        if (plan.packageId !== packageId) throw new Error('配方包指针不一致');
        for (var i = 0; i < plan.files.length; i++) {
            var entry = plan.files[i], p = packageDir + '/' + entry.path, file = new java.io.File(safe(p));
            if (!file.isFile() || file.length() !== entry.bytes || digest(p) !== entry.sha256) throw new Error('设备配方哈希或长度不符: ' + entry.path);
        }
        var templates = {};
        try {
            for (i = 0; i < plan.elementOrder.length; i++) {
                var element = plan.elementOrder[i], image = images.read(packageDir + '/' + element.asset);
                if (!image) throw new Error('模板无法解码: ' + element.id);
                templates[element.id] = image;
                if (image.getWidth() !== element.rect[2] - element.rect[0] || image.getHeight() !== element.rect[3] - element.rect[1]) throw new Error('模板尺寸与绑定区域不符: ' + element.id);
            }
        } catch (error) {
            Object.keys(templates).forEach(function (key) { try { templates[key].recycle(); } catch (ignored) {} });
            throw error;
        }
        return { plan: plan, packageDir: packageDir, templates: templates };
    }
    function pngGeometry(p) {
        var input = new java.io.RandomAccessFile(safe(p), 'r');
        try {
            if (input.length() < 24) throw new Error('截图 PNG 无效');
            var signature = [137, 80, 78, 71, 13, 10, 26, 10];
            for (var i = 0; i < signature.length; i++) if (input.readUnsignedByte() !== signature[i]) throw new Error('截图 PNG 无效');
            input.seek(12); if (input.readInt() !== 0x49484452) throw new Error('截图 IHDR 无效');
            return { width: input.readInt(), height: input.readInt() };
        } finally { input.close(); }
    }
    function capture(runDir) {
        stopped(); heartbeat();
        var path = runDir + '/shot-' + ('000' + (++shotCounter)).slice(-4) + '.png'; safe(path);
        if (new java.io.File(path).exists()) throw new Error('运行截图已存在');
        var result = rootShell.exec('screencap -p ' + path);
        if (result.code !== 0) throw new Error('root screencap 失败: ' + result.code);
        var geometry = pngGeometry(path);
        if (geometry.width !== 960 || geometry.height !== 540) throw new Error('截图尺寸不是 960x540');
        var image = images.read(path);
        if (!image) throw new Error('运行截图无法解码');
        return { image: image, path: path };
    }
    function perform(request, token) {
        var runDir = RUNS + '/' + request.rid; mkdir(runDir);
        activeRun = request.rid; shotCounter = 0; heartbeat();
        var startedAt = new Date().toISOString();
        var loaded = null, events = [], state = 'failed', errorText = null, match = null;
        try {
            loaded = load(request.sceneId);
            var io = {
                capture: function () { return capture(runDir); },
                template: function (element) { return loaded.templates[element.id]; },
                clip: function (image, x, y, w, h) { return images.clip(image, x, y, w, h); },
                findImage: function (image, template, options) { return images.findImage(image, template, options); },
                click: function (x, y) { return click(x, y); },
                currentPackage: function () { return currentPackage(); },
                checkStop: stopped,
                sleep: sleep,
                log: function (message) { console.warn(message); }
            };
            var vision = recipeVision.create(io);
            if (request.command === 'run') {
                vision.assertForeground();
                events = recipeInterpreter.execute(loaded.plan, vision);
                state = 'succeeded';
            } else {
                var first = null;
                for (var i = 0; i < loaded.plan.steps.length; i++) {
                    var step = loaded.plan.steps[i]; if (step.ref) { first = step; break; }
                }
                if (!first) throw new Error('没有可检查的模板步骤');
                match = vision.findOnce(loaded.plan.elements[first.ref], first.threshold);
                events = [{ type: 'check', ref: first.ref, match: match, time: new Date().toISOString() }];
                state = 'checked';
            }
        } catch (error) {
            errorText = String(error && error.message || error);
            if (error && error.recipeEvents) events = error.recipeEvents;
            state = error && error.code === 'STOPPED' ? 'stopped' : 'failed';
            console.error('配方执行失败 [' + request.rid + ']: ' + errorText);
        } finally {
            if (loaded) Object.keys(loaded.templates).forEach(function (key) { try { loaded.templates[key].recycle(); } catch (e) { console.warn('模板回收失败: ' + e); } });
            activeRun = null;
        }
        var result = { schema: 'sgs-workbench/recipe-run', schemaVersion: 1, rid: request.rid, token: token,
            command: request.command, sceneId: request.sceneId, packageId: loaded ? loaded.plan.packageId : null,
            result: state === 'succeeded' || state === 'checked' ? 'ok' : 'error', state: state,
            error: errorText, match: match, events: events, startedAt: startedAt, endedAt: new Date().toISOString() };
        atomic(runDir + '/result.json', JSON.stringify(result, null, 2) + '\n');
        try { atomic(runDir + '/runner.log', JSON.stringify(result, null, 2) + '\n'); } catch (e) { console.error('运行日志写入失败: ' + e); }
        heartbeat(); return result;
    }
    function poll() {
        try {
            heartbeat(); safe(TASK);
            var taskFile = new java.io.File(TASK); if (!taskFile.exists()) return;
            var token = read(TASK), request = parse(token);
            if (!request) {
                if (!taskFile.isFile() || !taskFile.delete()) throw new Error('无法删除无效配方令牌');
                console.error('已拒绝无效配方令牌'); return;
            }
            // Publish busy before removing the occupied slot. Another PC can now
            // never observe an empty slot together with an idle heartbeat.
            activeRun = request.rid; heartbeat();
            if (!taskFile.isFile() || !taskFile.delete()) throw new Error('无法消费配方令牌');
            perform(request, token);
        } catch (error) { console.error('配方轮询异常: ' + error); activeRun = null; }
    }
    safe(ROOT); mkdir(RUNS);
    var noMedia = RUNS + '/.nomedia'; safe(noMedia); if (!new java.io.File(noMedia).exists()) files.write(noMedia, '');
    var lockFile = new java.io.RandomAccessFile(safe(RUNS + '/engine.lock'), 'rw');
    var engineLock = lockFile.getChannel().tryLock(); if (!engineLock) throw new Error('配方运行器已运行');
    events.on('exit', function () { if (rootShell) rootShell.close(); try { engineLock.release(); lockFile.close(); } catch (e) {} });
    rootShell = createRootShell();
    var rootReady = rootShell.exec('true');
    if (rootReady.code !== 0) throw new Error('持久 root shell 初始化失败');
    console.log('模拟器配方运行器已启动'); heartbeat();
    setInterval(poll, 1000); poll();
})();
