(function () {
  'use strict';
  var config = globalThis.AutoSGSControlConfig;
  var ids = ['controlStatus', 'controlCaptureStart', 'controlCaptureStop', 'controlDeploy', 'controlCheck', 'controlRun', 'controlStop'];
  var buttons = ids.map(function (id) { return document.getElementById(id); });
  var serialInput = document.getElementById('deviceSerial'), service = document.getElementById('controlService');
  var status = document.getElementById('controlStatusText'), log = document.getElementById('controlLog');
  var online = false, busy = false;
  var stateKey = 'auto-sgs-device-control-v1';
  var actionNames = { 'device-status': '检测模拟器', 'capture-start': '开始截图', 'capture-stop': '结束并导入', deploy: '部署当前场景', 'recipe-check': '检查首个参考图', 'recipe-run': '运行已部署场景', 'recipe-stop': '停止场景运行' };
  function readState() { try { return JSON.parse(localStorage.getItem(stateKey) || '{}'); } catch (_) { return {}; } }
  function writeState(patch) { var state = readState(); Object.keys(patch).forEach(function (key) { state[key] = patch[key]; }); localStorage.setItem(stateKey, JSON.stringify(state)); }
  var saved = readState(); if (saved.serial) serialInput.value = saved.serial;
  function context(requireScene) {
    var value = globalThis.WorkbenchApp && WorkbenchApp.getControlContext();
    if (requireScene && (!value || !value.sceneId)) throw new Error('请先选择一个场景');
    if (requireScene && (value.profile !== 'emu-ld-960x540' || value.readOnly)) throw new Error('请先切换到可编辑的模拟器配置');
    return { serial: serialInput.value.trim(), sceneId: value && value.sceneId, sceneName: value && value.sceneName };
  }
  function updateScene() {
    var value = globalThis.WorkbenchApp && WorkbenchApp.getControlContext();
    document.getElementById('controlScene').textContent = value && value.sceneId ? '当前场景：' + value.sceneName : '当前没有选中场景';
  }
  function paintButtons() {
    buttons.forEach(function (button) { button.disabled = !online || (busy && button.id !== 'controlStop'); });
    serialInput.disabled = busy;
  }
  function show(text) { log.textContent = String(text || ''); }
  function lastJson(text) {
    var lines = String(text || '').trim().split(/\r?\n/);
    for (var i = lines.length - 1; i >= 0; i--) { try { return JSON.parse(lines[i]); } catch (_) {} }
    return null;
  }
  function referenceName(result) {
    var events = result.events || [], event = events.find(function (item) { return item.type === 'check' && item.ref; }) || events.find(function (item) { return item.ref; });
    if (!event) return '首个参考图';
    if (globalThis.WorkbenchApp && WorkbenchApp.getElementName) return WorkbenchApp.getElementName(event.ref);
    return event.ref;
  }
  function logError(logs) {
    if (!logs) return '';
    var stderr = String(logs.stderr || '').trim(); if (stderr) return '\n' + stderr.slice(-800);
    var lines = String(logs.stdout || '').trim().split(/\r?\n/).filter(function (line) { return line.trim() && line.trim()[0] !== '{' && line.trim()[0] !== '['; });
    return lines.length ? '\n' + lines[lines.length - 1].slice(-800) : '';
  }
  function describeDeviceStatus(result) {
    var instances = result.instances || {}, recipe = result.recipe || {};
    if (instances.code !== 0) return '没有连接到在线模拟器。\n请启动雷电模拟器，并确认 ADB 序号为 ' + serialInput.value.trim() + '。';
    if (recipe.code !== 0) return '模拟器已连接，但无法读取场景运行器状态。' + logError(recipe);
    var heartbeat = lastJson(recipe.stdout);
    if (!heartbeat || !heartbeat.online) return '模拟器已连接。\n场景运行器未启动，请在 AutoJs6 中启动 _recipe.js。';
    if (heartbeat.busy) return '模拟器和场景运行器已连接。\n当前有场景正在运行。';
    return '模拟器和场景运行器均已就绪。';
  }
  function describe(action, result) {
    if (!result) return '操作失败。';
    if (action === 'device-status') return describeDeviceStatus(result);
    if (result.error) return String(result.error) + logError(result.logs);
    if (action === 'capture-start') return '截图采集已开始，请回游戏点击悬浮「截图」。';
    if (action === 'capture-stop') return '已停止采集并拉取 ' + (result.frameCount || 0) + ' 张截图。';
    if (action === 'deploy') return '当前场景已部署到模拟器。\n部署版本：' + result.packageId + '\n后续修改需要重新部署。' + (result.cleanupWarning ? '\n旧版本清理有警告，但本次部署已完成。' : '');
    if (action === 'recipe-check') {
      var check = result.result || {}, name = referenceName(check);
      if (check.error) return '参考图检查失败：' + check.error;
      if (check.state === 'checked' && check.match) return '已在模拟器当前画面找到「' + name + '」。\n匹配中心：(' + check.match.x + ', ' + check.match.y + ')。\n此次检查没有点击。';
      if (check.state === 'checked') return '当前画面没有找到「' + name + '」。\n此次检查没有点击；请打开对应游戏页面后再试。';
      return '参考图检查未完成。';
    }
    if (action === 'recipe-run') {
      var run = result.result || {};
      if (run.error) return '场景运行失败：' + run.error;
      if (run.state === 'succeeded') return '场景运行完成，全部步骤已结束。';
      if (run.state === 'stopped') return '场景已停止。';
      return '场景运行未完成。';
    }
    if (action === 'recipe-stop') {
      var stopped = result.result || {};
      if (stopped.requested) return '停止请求已发送' + (stopped.alreadyPending ? '，此前已有停止请求在等待处理' : '') + '。\n只停止场景流程，不关闭游戏或 AutoJs6。';
    }
    return result.ok ? '操作完成。' : '操作未完成。' + logError(result.logs);
  }
  async function ping() {
    if (!config || !config.url || !config.token) {
      service.textContent = '本机控制台未启动。请在项目根目录运行 node tools\\workbench-control.js --open。';
      online = false; paintButtons(); return;
    }
    try {
      var response = await fetch(config.url + '/api/status', { headers: { 'X-AutoSGS-Token': config.token }, cache: 'no-store' });
      var result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || '控制台不可用');
      online = true; service.textContent = '本机控制台已连接（仅监听 127.0.0.1）';
    } catch (error) { online = false; service.textContent = '本机控制台未连接：' + error.message + '。请在项目根目录运行 node tools\\workbench-control.js --open。'; }
    paintButtons();
  }
  async function perform(action, body, after) {
    if (!online || (busy && action !== 'recipe-stop')) return null;
    var ownsBusy = action !== 'recipe-stop', name = actionNames[action] || action;
    if (ownsBusy) { busy = true; paintButtons(); }
    status.textContent = '正在' + name + '…'; show('执行中…');
    try {
      var payload = typeof body === 'function' ? await body() : body;
      var response = await fetch(config.url + '/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AutoSGS-Token': config.token }, body: JSON.stringify(Object.assign({ action: action }, payload)) });
      var result = await response.json(); show(describe(action, result));
      if (!response.ok) throw new Error(result.error || '设备操作失败');
      if (result.ok && after) await after(result);
      status.textContent = result.ok ? name + '完成' : name + '未完成，请查看下方说明。';
      return result;
    } catch (error) {
      status.textContent = '操作失败：' + error.message;
      if (!log.textContent || log.textContent === '执行中…') show(error.message);
      return null;
    } finally { if (ownsBusy) busy = false; paintButtons(); updateScene(); }
  }
  serialInput.onchange = function () { writeState({ serial: serialInput.value.trim() }); };
  document.getElementById('controlStatus').onclick = function () { perform('device-status', function () { return context(false); }); };
  document.getElementById('controlCaptureStart').onclick = function () {
    var requested = null;
    perform('capture-start', function () { requested = context(true); return requested; }, async function (result) {
      writeState({ capture: { serial: requested.serial, sceneId: result.receipt.sceneId || requested.sceneId } });
      status.textContent = '采集已开始，请回游戏点悬浮「截图」。';
    });
  };
  document.getElementById('controlCaptureStop').onclick = function () {
    var capture = readState().capture;
    perform('capture-stop', function () { var current = context(true); return capture || current; }, async function (result) {
      var current = context(true);
      if (current.sceneId === result.sceneId && result.frames && result.frames.length) {
        var count = await WorkbenchApp.importFrames(result.frames);
        status.textContent = '已结束采集，并导入 ' + count + ' 张截图。';
      } else status.textContent = '截图已拉取；当前选中场景不同，未自动导入。目录：' + result.directory;
      writeState({ capture: null });
    });
  };
  document.getElementById('controlDeploy').onclick = function () {
    perform('deploy', async function () {
      var current = context(true), pkg = await WorkbenchApp.buildPackage();
      return { serial: current.serial, sceneId: current.sceneId, package: pkg };
    }, async function (result) { status.textContent = '当前场景已部署到模拟器' + (result.cleanupWarning ? '；旧版本清理有警告。' : '。'); });
  };
  document.getElementById('controlCheck').onclick = function () { perform('recipe-check', function () { return context(true); }); };
  document.getElementById('controlRun').onclick = function () {
    var current;
    try { current = context(true); } catch (error) { status.textContent = error.message; return; }
    if (!confirm('将运行模拟器上已部署的「' + current.sceneName + '」场景，会真实识别并点击游戏。浏览器里尚未部署的修改不会生效。是否继续？')) return;
    perform('recipe-run', current);
  };
  document.getElementById('controlStop').onclick = function () { perform('recipe-stop', function () { return context(false); }); };
  document.querySelectorAll('[data-tab="device"]').forEach(function (button) { button.addEventListener('click', updateScene); });
  updateScene(); paintButtons(); ping();
}());
