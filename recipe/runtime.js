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
