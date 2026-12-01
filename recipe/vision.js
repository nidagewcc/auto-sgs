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
