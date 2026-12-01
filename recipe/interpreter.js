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
