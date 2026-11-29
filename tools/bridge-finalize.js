'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
function validPng(bytes) {
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return false;
  let offset = 8, first = true, ended = false, idat = [];
  while (offset + 12 <= bytes.length) {
    const size = bytes.readUInt32BE(offset), end = offset + 12 + size;
    if (end > bytes.length) return false;
    const name = bytes.toString('ascii', offset + 4, offset + 8);
    if (first && (name !== 'IHDR' || size !== 13 || !bytes.readUInt32BE(offset + 8) || !bytes.readUInt32BE(offset + 12))) return false;
    first = false;
    if (name === 'IDAT') idat.push(bytes.subarray(offset + 8, offset + 8 + size));
    if (name === 'IEND') { ended = size === 0 && end === bytes.length; break; }
    offset = end;
  }
  if (!ended || !idat.length) return false;
  try { return zlib.inflateSync(Buffer.concat(idat), {maxOutputLength: 64 * 1024 * 1024}).length > 0; } catch (_) { return false; }
}
const pkg = require('./bridge-package');
function failure(code, message) { const e = new Error(message); e.code = code; throw e; }
function isObject(x) { return x && typeof x === 'object' && !Array.isArray(x); }
function checkParents(p) {
  let current = path.parse(p).root;
  for (const part of p.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let stat;
    try { stat = fs.lstatSync(current); } catch (e) { if (e.code === 'ENOENT') break; throw e; }
    if (stat.isSymbolicLink()) failure(3, '禁止符号链接: ' + current);
  }
}
function finalize(input, output) {
  if (!input || !output) failure(2, 'finalize 需要 --package 和 --out');
  let x;
  try { x = JSON.parse(fs.readFileSync(input, 'utf8')); } catch (e) { failure(2, '无法读取交换文件: ' + e.message); }
  if (!isObject(x) || x.format !== 'sgs-workbench/engineer-package' || x.formatVersion !== 1 || !isObject(x.manifest) || !isObject(x.recipe) || !isObject(x.assets) || x.manifest.schema !== 'sgs-workbench/recipe-package' || x.manifest.schemaVersion !== 1 || !/^pkg-\d{8}-\d{6}$/.test(x.manifest.packageId || '')) failure(2, '交换文件结构无效');
  const root = path.resolve(output);
  checkParents(root);
  if (fs.existsSync(root) && (!fs.statSync(root).isDirectory() || fs.readdirSync(root).length)) failure(2, '输出目录必须为空');
  const profiles = new Set((Array.isArray(x.manifest.profiles) ? x.manifest.profiles : []).map(p => p && p.id));
  const entries = Object.keys(x.assets).sort();
  for (const key of entries) {
    try { pkg.filePath(key, profiles); if (!/^assets\/[a-z0-9-]+\/[a-z0-9._-]+\.png$/.test(key)) throw Error('素材路径须为 assets/<profile>/<id>.png'); }
    catch (e) { failure(3, e.message); }
  }
  fs.mkdirSync(root, { recursive: true });
  const data = new Map([['recipe.json', Buffer.from(JSON.stringify(x.recipe, null, 2) + '\n')]]);
  for (const key of entries) {
    const value = x.assets[key];
    const match = typeof value === 'string' && /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (!match || match[1].length % 4 || Buffer.from(match[1], 'base64').toString('base64') !== match[1]) failure(1, 'PNG dataURL 无效: ' + key);
    const bytes = Buffer.from(match[1], 'base64');
    if (!validPng(bytes)) failure(1, 'PNG 数据无效: ' + key);
    data.set(key, bytes);
  }
  for (const [key, bytes] of data) {
    const file = path.join(root, ...key.split('/'));
    checkParents(path.dirname(file));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    checkParents(file);
    fs.writeFileSync(file, bytes, {flag:'wx'});
  }
  const m = Object.assign({}, x.manifest, {files: [...data.keys()].sort().map(p => ({path:p, sha256:pkg.hash(data.get(p)), bytes:data.get(p).length}))});
  const manifest = JSON.stringify(m, null, 2) + '\n';
  const tempManifest = path.join(root, 'manifest.json.tmp');
  fs.writeFileSync(tempManifest, manifest, {flag:'wx'});
  let result;
  try { result = pkg.validate(root, {manifestName:'manifest.json.tmp'}); } catch(e) { fs.unlinkSync(tempManifest); failure(3, e.message); }
  fs.renameSync(tempManifest, path.join(root,'manifest.json'));
  return {packageId:m.packageId, files:m.files, warnings:result.warnings};
}
module.exports = {finalize};
