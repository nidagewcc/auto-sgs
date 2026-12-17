'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const { pathToFileURL } = require('url');
const ROOT = path.resolve(__dirname, '..');
const BRIDGE = path.join(ROOT, 'tools', 'bridge.js');
const DEFAULT_PORT = 17863;
function fail(message) { const error = new Error(message); error.control = true; throw error; }
function parseJsonLines(text) {
  return String(text || '').split(/\r?\n/).filter(line => /^\s*\{/.test(line)).map(line => JSON.parse(line));
}
function bridgeError(stderr) {
  const lines = String(stderr || '').split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith('bridge:'));
  return lines.length ? lines[lines.length - 1].replace(/^bridge:\s*/, '').slice(0, 500) : '';
}
function lastJson(text, stderr) { const values = parseJsonLines(text); if (!values.length) fail(bridgeError(stderr) || '桥接命令没有返回 JSON'); return values[values.length - 1]; }
function loadConfig(base = ROOT) {
  const dir = path.join(base, '_bridge');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'workbench-control.json');
  let config;
  if (fs.existsSync(file)) {
    config = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!config || !/^[a-f0-9]{64}$/.test(config.token || '') || !Number.isInteger(config.port) || config.port < 1 || config.port > 65535) fail('本机控制台配置损坏，请人工检查: ' + file);
  } else {
    config = { token: crypto.randomBytes(32).toString('hex'), port: DEFAULT_PORT };
    fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n', { flag: 'wx' });
  }
  const browserConfig = 'globalThis.AutoSGSControlConfig=' + JSON.stringify({ url: 'http://127.0.0.1:' + config.port, token: config.token }) + ';\n';
  fs.writeFileSync(path.join(dir, 'workbench-control-config.js'), browserConfig, 'utf8');
  return config;
}
function executeBridge(args, options = {}) {
  const bridge = options.bridge || BRIDGE;
  return new Promise(resolve => {
    execFile(process.execPath, [bridge, ...args], { cwd: options.cwd || ROOT, timeout: 180000, maxBuffer: 128 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), timedOut: !!(error && error.killed) });
    });
  });
}
function checked(result, action) {
  if (!result || result.code !== 0) {
    const detail = result ? bridgeError(result.stderr) : '';
    const error = new Error(action + '失败' + (result && result.timedOut ? '（超时，未自动重发）' : '') + (detail ? '：' + detail : ''));
    error.logs = result || null; throw error;
  }
  return result;
}
function serialOf(body) {
  try { require('./bridge-serial').idFor(body.serial); } catch (_) { fail('模拟器 ADB 序号无效'); }
  return body.serial;
}
function sceneOf(body) { if (!/^[a-z0-9._-]{1,80}$/.test(body.sceneId || '')) fail('当前场景 ID 无效'); return body.sceneId; }
function readPulledFrames(directory) {
  const root = path.resolve(directory), allowed = path.join(ROOT, '_bridge') + path.sep;
  if (!root.startsWith(allowed)) fail('采集拉取目录越界');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'session-manifest.json'), 'utf8'));
  if (manifest.state !== 'closed' || !Array.isArray(manifest.frames) || manifest.frames.length > 50 || manifest.frameCount !== manifest.frames.length) fail('拉取会话清单无效');
  let total = 0;
  const frames = manifest.frames.slice().sort((a, b) => a.seq - b.seq).map(frame => {
    if (!Number.isInteger(frame.seq) || !/^\d{3}\.png$/.test(frame.file || '') || frame.width !== 960 || frame.height !== 540) fail('采集帧名称或尺寸无效');
    const file = path.join(root, frame.file);
    if (path.dirname(file) !== root || fs.lstatSync(file).isSymbolicLink()) fail('采集帧路径不安全');
    const data = fs.readFileSync(file); total += data.length;
    if (data.length > 10 * 1024 * 1024 || total > 64 * 1024 * 1024 || data.length < 24 || data[0] !== 137 || data.toString('ascii', 1, 4) !== 'PNG') fail('采集帧不是有效 PNG 或总量过大');
    return { name: frame.file, dataUrl: 'data:image/png;base64,' + data.toString('base64') };
  });
  return { manifest, frames };
}
async function dispatch(body, execute, base) {
  const actions = ['device-status', 'capture-start', 'capture-stop', 'deploy', 'recipe-check', 'recipe-run', 'recipe-stop', 'input-tap', 'input-swipe'];
  if (!body || !actions.includes(body.action)) fail('不支持的控制台动作');
  const serial = serialOf(body);
  if (body.action === 'input-tap' || body.action === 'input-swipe') {
    const inputModule = require('./bridge-input');
    try { inputModule.assertEmulatorSerial(serial); } catch (error) { fail(error.message); }
    function number(value, name, min, max) {
      try { return inputModule.integer(value, name, min, max); }
      catch (error) { fail(error.message); }
    }
    const tap = body.action === 'input-tap';
    const args = ['input', tap ? 'tap' : 'swipe', '--serial', serial];
    if (tap) {
      args.push('--x', String(number(body.x, 'x', 0, 10000)), '--y', String(number(body.y, 'y', 0, 10000)));
    } else {
      args.push(
        '--x1', String(number(body.x1, 'x1', 0, 10000)), '--y1', String(number(body.y1, 'y1', 0, 10000)),
        '--x2', String(number(body.x2, 'x2', 0, 10000)), '--y2', String(number(body.y2, 'y2', 0, 10000)),
        '--duration', String(number(body.durationMs === undefined ? 300 : body.durationMs, 'durationMs', 50, 5000)),
      );
    }
    const result = await execute(args);
    checked(result, tap ? '发送点击' : '发送滑动');
    return { ok: true, input: lastJson(result.stdout, result.stderr), logs: result };
  }
  if (body.action === 'device-status') {
    const instances = await execute(['instances']);
    const recipe = await execute(['recipe', 'status', '--serial', serial]);
    return { ok: instances.code === 0 && recipe.code === 0, instances, recipe };
  }
  if (body.action === 'capture-start') {
    const result = checked(await execute(['capture', 'start', '--serial', serial, '--scene', sceneOf(body)]), '开始采集');
    return { ok: true, receipt: lastJson(result.stdout), logs: result };
  }
  if (body.action === 'capture-stop') {
    const stopped = checked(await execute(['capture', 'stop', '--serial', serial]), '结束采集');
    const receipt = lastJson(stopped.stdout), scene = receipt.sceneId, session = receipt.oldSessionId;
    if (!/^[a-z0-9._-]{1,80}$/.test(scene || '') || !/^\d{8}-\d{6}-[a-z0-9]{4}$/.test(session || '')) fail('结束采集回执缺少会话信息');
    const pulled = checked(await execute(['capture', 'pull', '--serial', serial, '--scene', scene, '--session', session]), '拉取采集');
    const output = lastJson(pulled.stdout), contents = readPulledFrames(output.directory);
    if (contents.manifest.sceneId !== scene || contents.manifest.sessionId !== session) fail('拉取清单与本次会话不符');
    return { ok: true, sceneId: scene, sessionId: session, directory: output.directory, frameCount: output.frameCount, frames: contents.frames, logs: { stopped, pulled } };
  }
  if (body.action === 'deploy') {
    const scene = sceneOf(body);
    const pkg = body.package;
    if (!pkg || pkg.format !== 'sgs-workbench/engineer-package' || pkg.formatVersion !== 1 || !pkg.manifest || !/^pkg-\d{8}-\d{6}$/.test(pkg.manifest.packageId || '')) fail('当前工程包结构无效');
    const dir = path.join(base, '_bridge', 'control-packages');
    fs.mkdirSync(dir, { recursive: true });
    const id = pkg.manifest.packageId, input = path.join(dir, id + '.sgs-pkg.json'), output = path.join(dir, id);
    fs.writeFileSync(input, JSON.stringify(pkg), { flag: 'wx' });
    require('./bridge-finalize').finalize(input, output);
    const result = await execute(['deploy', '--serial', serial, '--package', output]);
    const switched = result.stdout.includes('current after: ' + id);
    if (!switched) checked(result, '部署');
    return { ok: true, packageId: id, sceneId: scene, directory: output, cleanupWarning: result.code !== 0, logs: result };
  }
  const command = body.action === 'recipe-stop' ? 'stop' : body.action === 'recipe-check' ? 'check' : 'run';
  const args = ['recipe', command, '--serial', serial];
  if (command !== 'stop') args.push('--scene', sceneOf(body));
  const result = await execute(args);
  if (command === 'stop') checked(result, '停止配方');
  const output = lastJson(result.stdout, result.stderr);
  return { ok: result.code === 0 && output.result !== 'error', result: output, logs: result };
}
function createControlServer(options = {}) {
  const config = options.config || loadConfig(options.base || ROOT), execute = options.execute || executeBridge, base = options.base || ROOT;
  let busy = false;
  function originAllowed(origin) { return !origin || origin === 'null' || origin === 'http://127.0.0.1:' + config.port || origin === 'http://localhost:' + config.port; }
  function authorized(req) {
    const token = String(req.headers['x-autosgs-token'] || ''), expected = Buffer.from(config.token), actual = Buffer.from(token);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  }
  function send(req, res, status, value) {
    const origin = req.headers.origin;
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(origin ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {}) });
    res.end(JSON.stringify(value));
  }
  return http.createServer((req, res) => {
    if (!originAllowed(req.headers.origin)) { res.writeHead(403); res.end('Forbidden origin'); return; }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...(req.headers.origin ? { 'Access-Control-Allow-Origin': req.headers.origin } : {}), 'Access-Control-Allow-Headers': 'Content-Type,X-AutoSGS-Token', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Max-Age': '600' }); res.end(); return;
    }
    if (!authorized(req)) { send(req, res, 403, { ok: false, error: '本机控制台令牌无效' }); return; }
    if (req.method === 'GET' && req.url === '/api/status') { send(req, res, 200, { ok: true, service: 'auto-sgs-workbench-control', version: 1 }); return; }
    if (req.method !== 'POST' || req.url !== '/api/action') { send(req, res, 404, { ok: false, error: '未知接口' }); return; }
    let size = 0, ownsBusy = false; const chunks = [];
    req.on('data', chunk => { size += chunk.length; if (size <= 128 * 1024 * 1024) chunks.push(chunk); });
    req.on('end', async () => {
      try {
        if (size > 128 * 1024 * 1024) fail('请求数据过大');
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (busy && body.action !== 'recipe-stop') { send(req, res, 409, { ok: false, error: '已有设备操作正在执行' }); return; }
        if (body.action !== 'recipe-stop') { busy = true; ownsBusy = true; }
        const result = await dispatch(body, execute, base);
        send(req, res, 200, result);
      } catch (error) {
        send(req, res, error.control ? 400 : 500, { ok: false, error: error.message, logs: error.logs || null });
      } finally { if (ownsBusy) busy = false; }
    });
  });
}
function openWorkbench() {
  const entry = process.argv.includes('--open-next')
    ? path.join('workbench-next', 'dist-offline', 'index.html')
    : path.join('workbench', 'index.html');
  const url = pathToFileURL(path.join(ROOT, entry)).href;
  spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
if (require.main === module) {
  const config = loadConfig(), server = createControlServer({ config });
  server.on('error', error => {
    if (error.code === 'EADDRINUSE') console.log('本机控制台已在运行，直接打开工作台。');
    else console.error('本机控制台启动失败: ' + error.message);
    if (process.argv.includes('--open')) openWorkbench();
    if (error.code !== 'EADDRINUSE') process.exitCode = 1;
  });
  server.listen(config.port, '127.0.0.1', () => {
    console.log('AutoSGS 本机控制台：http://127.0.0.1:' + config.port + '（仅本机，不可对外访问）');
    console.log('保持此窗口运行；游戏工作台仍在原来的 index.html 中。');
    if (process.argv.includes('--open')) openWorkbench();
  });
}
module.exports = { createControlServer, loadConfig, dispatch, executeBridge, readPulledFrames };
