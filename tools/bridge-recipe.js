'use strict';
const path = require('path');
const crypto = require('crypto');
const localLock = require('./bridge-local-lock');
const ROOT = '/storage/emulated/0/Download/autosgs-logs';
const TASK = ROOT + '/recipe-task.txt', STOP = ROOT + '/recipe-stop.txt';
const HEART = ROOT + '/recipe-heartbeat.txt', RUNS = ROOT + '/recipe-runs';
function fail(code, message) { const error = new Error(message); error.code = code; throw error; }
function create(adb, serial, instanceId, base, options = {}) {
  const now = options.now || Date.now, wait = options.wait || (ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms));
  function shell(command) { return adb(['-s', serial, 'shell', command]).toString('utf8').replace(/\r/g, ''); }
  function root() {
    if (shell("if [ -L '" + ROOT + "' ]; then echo BAD; else realpath '" + ROOT + "'; fi").trim() !== ROOT) fail(10, '项目目录不存在或不安全');
  }
  function read(p) {
    root();
    const value = shell("if [ -L '" + p + "' ]; then echo UNSAFE; elif [ -f '" + p + "' ]; then cat '" + p + "'; fi");
    if (value.trim() === 'UNSAFE') fail(10, '设备控制文件为符号链接');
    return value;
  }
  function status() {
    const raw = read(HEART).trim();
    if (!raw) return { online: false, busy: false, runId: null };
    let value;
    try { value = JSON.parse(raw); } catch (_) { fail(4, '配方运行器心跳损坏'); }
    if (!Number.isFinite(value.at) || typeof value.busy !== 'boolean' || (value.runId !== null && !/^r\d{13}[0-9a-f]{4}$/.test(value.runId))) fail(4, '配方运行器心跳无效');
    return { online: now() - value.at >= 0 && now() - value.at <= 10000, busy: value.busy, runId: value.runId, at: value.at };
  }
  function clearStop() {
    const result = shell("if [ -L '" + STOP + "' ]; then echo UNSAFE; elif [ -f '" + STOP + "' ]; then rm '" + STOP + "' && echo CLEARED; elif [ -e '" + STOP + "' ]; then echo UNSAFE; else echo EMPTY; fi").trim();
    if (!['CLEARED', 'EMPTY'].includes(result)) fail(10, '无法清理已结束会话的停止标记');
  }
  function publish(p, value) {
    const lock = p + '.publish-lock', temp = p + '.publish-tmp';
    const command = "if mkdir '" + lock + "' 2>/dev/null; then " +
      "if [ -e '" + p + "' ] || [ -L '" + p + "' ]; then echo OCCUPIED; " +
      "elif [ -e '" + temp + "' ] || [ -L '" + temp + "' ]; then echo UNSAFE; " +
      "elif (set -C; printf '%s' '" + value + "' > '" + temp + "') 2>/dev/null && mv '" + temp + "' '" + p + "'; then echo WRITTEN; else echo UNSAFE; fi; " +
      "rmdir '" + lock + "' 2>/dev/null || echo UNSAFE; else echo LOCKED; fi";
    return shell(command).trim();
  }
  function result(rid) {
    if (!/^r\d{13}[0-9a-f]{4}$/.test(rid || '')) fail(2, '运行 ID 无效');
    const raw = read(RUNS + '/' + rid + '/result.json');
    if (!raw) fail(8, '运行结果不存在: ' + rid);
    let value; try { value = JSON.parse(raw); } catch (_) { fail(4, '运行结果损坏'); }
    if (value.rid !== rid || value.schema !== 'sgs-workbench/recipe-run' || value.schemaVersion !== 1) fail(4, '运行结果不匹配');
    return value;
  }
  function run(action, scene) {
    if (!['check', 'run'].includes(action) || !/^[a-z0-9._-]{1,80}$/.test(scene || '')) fail(2, '配方命令或场景 ID 无效');
    const lockDir = localLock.ensureInstance(base, instanceId);
    const handle = localLock.acquire(path.join(lockDir, 'recipe.lockd'), { action: 'recipe:' + action });
    let rid;
    try {
      root(); const current = status();
      if (!current.online) fail(9, '配方运行器离线，请先在 AutoJs6 启动独立配方入口');
      if (current.busy) fail(8, '已有配方正在执行: ' + current.runId);
      if (read(TASK)) fail(2, '配方令牌槽已占用');
      clearStop();
      rid = 'r' + String(now()) + crypto.randomBytes(2).toString('hex');
      const token = 'recipe:' + scene + ':' + action + ':' + rid;
      const written = publish(TASK, token);
      if (written === 'OCCUPIED' || written === 'LOCKED') fail(2, '配方令牌正在发布或已占用');
      if (written !== 'WRITTEN') fail(10, '配方令牌发布失败，请检查固定临时文件或锁');
    } finally { localLock.release(handle); }
    // Do not hold the PC lock while the device runs: recipe stop must be able
    // to publish its independent stop marker during a long waitImage.
    const until = now() + (options.timeoutMs || 120000);
    while (now() < until) {
      try { return result(rid); } catch (error) { if (error.code !== 8) throw error; }
      wait(500);
    }
    fail(12, '等待配方结果超时，未自动重发；请用 recipe result --run ' + rid + ' 查询');
  }
  function stop() {
    const lockDir = localLock.ensureInstance(base, instanceId);
    const handle = localLock.acquire(path.join(lockDir, 'recipe.lockd'), { action: 'recipe:stop' });
    try {
      root(); if (!status().online) fail(9, '配方运行器离线，无法确认停止请求会被处理');
      const written = publish(STOP, 'stop');
      if (written === 'OCCUPIED') return { requested: true, alreadyPending: true };
      if (written !== 'WRITTEN') fail(10, '停止请求发布失败: ' + written);
      return { requested: true, alreadyPending: false };
    } finally { localLock.release(handle); }
  }
  return { run, stop, status, result };
}
module.exports = { create };
