'use strict';

function idFor(serial) {
  if (typeof serial !== 'string') throw new Error('必须指定模拟器 serial');
  let match = /^emulator-([1-9][0-9]{0,4})$/.exec(serial);
  if (match) {
    const port = Number(match[1]);
    if (port <= 65535) return 'ld-' + port;
  } else {
    match = /^((?:0|[1-9][0-9]{0,2})\.(?:0|[1-9][0-9]{0,2})\.(?:0|[1-9][0-9]{0,2})\.(?:0|[1-9][0-9]{0,2})):([1-9][0-9]{0,4})$/.exec(serial);
    if (match && match[1].split('.').every(part => Number(part) <= 255)) {
      const port = Number(match[2]);
      if (port >= 2 && port <= 65535) return 'ld-' + (port - 1);
    }
  }
  throw new Error('无效模拟器 serial：须为 emulator-<端口> 或 IPv4:<端口>');
}

function parseDevices(output) {
  const result = [];
  for (const line of output.split(/\r?\n/)) {
    const match = /^(\S+)\s+(\S+)/.exec(line);
    if (!match) continue;
    try { result.push({ serial: match[1], instanceId: idFor(match[1]), state: match[2] }); }
    catch (_) { /* 非模拟器或非法 serial */ }
  }
  return result;
}
module.exports = { idFor, parseDevices };
