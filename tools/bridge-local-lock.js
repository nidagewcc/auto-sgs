'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
function failure(message, dir) { const e = new Error(message + ': ' + path.resolve(dir)); e.code = 10; return e; }
function probe(pid, fn) { try { (fn || ((n) => process.kill(n, 0)))(pid); return 'alive'; } catch (e) { return e.code === 'ESRCH' ? 'dead' : e.code === 'EPERM' ? 'alive' : 'unknown'; } }
function exists(p, f) { try { return f.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } }
function meta(dir, f) { try { const p = path.join(dir, 'meta.json'); const s = f.lstatSync(p); if (!s.isFile() || s.isSymbolicLink()) return null; const m = JSON.parse(f.readFileSync(p, 'utf8')); return m && /^[a-f0-9]{32}$/.test(m.token) && Number.isSafeInteger(m.pid) && m.pid > 0 && typeof m.action === 'string' && Number.isFinite(m.startedAt) ? m : null; } catch (_) { return null; } }
function paths(dir) { const d = path.resolve(dir); if (!['capture.lockd', 'deploy.lockd', 'recipe.lockd', 'input.lockd'].includes(path.basename(d))) throw failure('不支持的锁名称', d); return { dir: d, legacy: d.slice(0, -1) }; }
function checkParents(dir, f) { for (const p of [path.dirname(dir), path.dirname(path.dirname(dir))]) { const s = exists(p, f); if (s && (!s.isDirectory() || s.isSymbolicLink())) throw failure('锁父目录不安全', p); } }
function acquire(lockDir, opts = {}) {
  const f = opts.fsImpl || fs, p = paths(lockDir), now = opts.now || Date.now;
  checkParents(p.dir, f);
  try { if (exists(p.legacy, f)) throw failure('检测到旧版文件锁，请停止所有 bridge 命令后使用 lock release --force', p.legacy); } catch (e) { if (e.code === 10) throw e; throw failure('无法检查旧锁 ' + e.message, p.legacy); }
  try { f.mkdirSync(p.dir); } catch (e) {
    if (e.code !== 'EEXIST') throw failure('创建锁失败 ' + e.message, p.dir);
    let m = null, age = null; try { const s = f.lstatSync(p.dir); age = Math.max(0, now() - s.mtimeMs); if (s.isDirectory() && !s.isSymbolicLink()) m = meta(p.dir, f); } catch (_) {}
    const state = m ? probe(m.pid, opts.isAlive) : 'unknown';
    const detail = '；元数据=' + (m ? JSON.stringify({ pid: m.pid, action: m.action, startedAt: m.startedAt }) : '不可用') + '；锁龄=' + (age === null ? '未知' : age + 'ms' + (age > (opts.ttlMs === undefined ? 120000 : opts.ttlMs) ? '（偏长）' : ''));
    throw failure((state === 'dead' ? '检测到死锁，pid=' + m.pid + ' 已不存在' : state === 'alive' ? '锁持有者仍在运行' : '锁状态无法确认') + detail + '；请先停止所有新旧版本的 bridge 命令，清锁期间不要启动新命令，再运行 node tools/bridge.js lock release --serial <serial> --lock ' + path.basename(p.dir).split('.')[0], p.dir);
  }
  let token;
  const tmp = path.join(p.dir, 'meta.json.tmp'), target = path.join(p.dir, 'meta.json'); let fd;
  try {
    token = (opts.randomToken || (() => crypto.randomBytes(16).toString('hex')))();
    if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('token 无效');
    const ino = f.lstatSync(p.dir).ino;
    fd = f.openSync(tmp, 'wx'); f.writeFileSync(fd, JSON.stringify({ token, pid: process.pid, action: opts.action || '', startedAt: now() })); f.fsyncSync(fd); f.closeSync(fd); fd = undefined;
    f.renameSync(tmp, target);
    return { lockDir: p.dir, token, ino, fsImpl: f };
  } catch (e) {
    if (fd !== undefined) try { f.closeSync(fd); } catch (_) {}
    try { f.unlinkSync(tmp); } catch (_) {}
    try { f.rmdirSync(p.dir); } catch (x) { console.error('锁初始化回滚失败: ' + p.dir + ': ' + x.message); }
    throw failure('锁初始化失败 ' + e.message, p.dir);
  }
}
function release(handle) {
  const f = handle.fsImpl || fs, dir = paths(handle.lockDir).dir;
  try { checkParents(dir, f); const s = f.lstatSync(dir); if (!s.isDirectory() || s.isSymbolicLink() || s.ino !== handle.ino) throw new Error('锁目录已更换'); const m = meta(dir, f); if (!m || m.token !== handle.token) throw new Error('锁令牌不符'); }
  catch (e) { console.error('锁释放跳过 ' + dir + ': ' + e.message); return; }
  try { f.unlinkSync(path.join(dir, 'meta.json')); } catch (e) { console.error('删除锁元数据失败: ' + e.message); }
  try { f.rmdirSync(dir); } catch (e) { console.error('删除锁目录失败: ' + e.message); }
}
function status(lockDir, opts = {}) {
  const f = opts.fsImpl || fs, p = paths(lockDir);
  checkParents(p.dir, f);
  const old = exists(p.legacy, f), s = exists(p.dir, f);
  let m = null, state = 'unknown'; if (s && s.isDirectory() && !s.isSymbolicLink()) { m = meta(p.dir, f); if (m) state = probe(m.pid, opts.isAlive); }
  const age = s ? Math.max(0, (opts.now || Date.now)() - s.mtimeMs) : null;
  return { lockDir: p.dir, legacy: old ? p.legacy : null, type: s ? (s.isDirectory() && !s.isSymbolicLink() ? 'directory' : 'unsafe') : 'none', meta: m, state, ageMs: age, old: age !== null && age > 120000 };
}
// 人工清锁前必须停止所有 bridge 命令，清锁期间不得启动新命令。
function manualRelease(lockDir, opts = {}) {
  const f = opts.fsImpl || fs, p = paths(lockDir), info = status(p.dir, opts);
  console.error('清锁前请确认所有新旧版本的 bridge 命令均已停止，清锁期间不要启动其他命令。');
  if (opts.force) console.error(new Date().toISOString() + ' lock release --force ' + JSON.stringify(info) + ' instance=' + (opts.instanceId || '') + ' serial=' + (opts.serial || ''));
  if (info.legacy) { const s = f.lstatSync(p.legacy); if (!opts.force || !s.isFile() || s.isSymbolicLink()) throw failure('旧锁仅可在确认无其他命令后强制移除', p.legacy); f.unlinkSync(p.legacy); }
  if (info.type === 'none') return;
  if (info.type !== 'directory') throw failure('锁路径不安全', p.dir);
  const entries = f.readdirSync(p.dir);
  if (entries.some(n => !['meta.json', 'meta.json.tmp'].includes(n))) throw failure('锁目录含未知文件，拒绝清理', p.dir);
  if (!opts.force && info.meta && info.state !== 'dead') throw failure('持有者可能仍在运行；确认无其他命令后可用 --force', p.dir);
  if (!opts.force && !info.meta && entries.length) throw failure('锁元数据无效，拒绝清理', p.dir);
  for (const name of entries) { const file = path.join(p.dir, name), st = f.lstatSync(file); if (!st.isFile() || st.isSymbolicLink()) throw failure('锁内容不安全', file); }
  for (const name of entries) { try { f.unlinkSync(path.join(p.dir, name)); } catch (e) { if (e.code !== 'ENOENT') throw failure('清理失败 ' + e.message, p.dir); } }
  try { f.rmdirSync(p.dir); } catch (e) { if (e.code !== 'ENOENT') throw failure('清理失败 ' + e.message, p.dir); }
}
function ensureInstance(base, id) {
  if (!/^ld-[0-9]+$/.test(id)) throw failure('实例 id 无效', base);
  let current = path.resolve(base);
  for (const part of ['_bridge', id]) {
    current = path.join(current, part);
    try { fs.mkdirSync(current); } catch (e) { if (e.code !== 'EEXIST') throw failure('创建锁目录失败 ' + e.message, current); }
    const s = fs.lstatSync(current); if (!s.isDirectory() || s.isSymbolicLink()) throw failure('锁目录不安全', current);
  }
  return current;
}
module.exports = { acquire, release, status, manualRelease, ensureInstance };
