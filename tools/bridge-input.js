'use strict';
// One explicit, numeric input command at a time. This is a debug channel for
// the local emulator only; it is not a coordinate fallback for recipes.
function fail(message) { const error = new Error(message); error.code = 2; throw error; }

function assertEmulatorSerial(serial) {
  if (typeof serial !== 'string') fail('必须指定模拟器 serial');
  const emulator = /^emulator-[1-9][0-9]{0,4}$/.test(serial);
  const loopback = /^127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(serial);
  if (!emulator && !loopback) fail('输入通道只允许本机模拟器（emulator-* 或 127.0.0.1:*）');
  return serial;
}

function integer(value, name, min, max) {
  const text = typeof value === 'string' ? value.trim() : value;
  const number = typeof text === 'number' ? text : /^[+-]?\d+$/.test(text) ? Number(text) : NaN;
  if (!Number.isSafeInteger(number) || number < min || number > max) fail(`${name}必须是 ${min}–${max} 的整数`);
  return number;
}

function point(x, y, frame) {
  if (!frame || !Number.isSafeInteger(frame.width) || !Number.isSafeInteger(frame.height) || frame.width <= 0 || frame.height <= 0) {
    fail('无法确认当前模拟器画面尺寸');
  }
  const px = integer(x, 'x', 0, frame.width - 1);
  const py = integer(y, 'y', 0, frame.height - 1);
  return { x: px, y: py };
}

function create(adb, serial, options = {}) {
  assertEmulatorSerial(serial);
  if (typeof adb !== 'function') throw new Error('adb 执行器无效');
  const readFrame = options.frame;
  if (typeof readFrame !== 'function') throw new Error('frame 读取器无效');

  function send(argumentsList) {
    adb(['-s', serial, 'shell', 'input', ...argumentsList]);
  }

  function tap(input) {
    const frame = readFrame(serial);
    const target = point(input && input.x, input && input.y, frame);
    send(['tap', String(target.x), String(target.y)]);
    return {
      ok: true,
      accepted: true,
      effective: 'unconfirmed',
      action: 'tap',
      serial,
      transport: 'adb-input',
      frame: { width: frame.width, height: frame.height },
      ...target,
    };
  }

  function swipe(input) {
    const frame = readFrame(serial);
    const start = point(input && input.x1, input && input.y1, frame);
    const end = point(input && input.x2, input && input.y2, frame);
    const durationMs = integer(input && input.durationMs === undefined ? 300 : input.durationMs, 'durationMs', 50, 5000);
    if (start.x === end.x && start.y === end.y) fail('滑动起点和终点不能相同');
    send(['swipe', String(start.x), String(start.y), String(end.x), String(end.y), String(durationMs)]);
    return {
      ok: true,
      accepted: true,
      effective: 'unconfirmed',
      action: 'swipe',
      serial,
      transport: 'adb-input',
      frame: { width: frame.width, height: frame.height },
      from: start,
      to: end,
      durationMs,
    };
  }

  return { tap, swipe };
}

module.exports = { create, assertEmulatorSerial, integer, point };
