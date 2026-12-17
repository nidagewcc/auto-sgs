import { describe, expect, it } from 'vitest';
import {
  END,
  START,
  defaultPositions,
  flowUnits,
  makeStep,
  moveFlowUnit,
  nodeId,
  reorderedIds,
  reorderSteps,
  validateSteps,
} from '../src/flow/model';
import { createProject } from '../src/data/sample';
import { serializeProject } from '../src/storage';
import type { WorkbenchElement } from '../src/types';

const mail: WorkbenchElement = { ref: 'mail', label: '邮件入口', kind: 'template', bindings: {} };

describe('flow model', () => {
  it('creates supported steps with safe defaults', () => {
    expect(makeStep('waitImage', 's1')).toMatchObject({ type: 'waitImage', ref: '', timeoutMs: 8000, threshold: 0.85 });
    expect(makeStep('tapImage', 's2')).toMatchObject({ type: 'tap', target: { kind: 'image', ref: '' } });
    expect(makeStep('waitMs', 's3')).toMatchObject({ type: 'waitMs', ms: 1000 });
  });

  it('reports empty chains and missing references', () => {
    expect(validateSteps([], [])[0].code).toBe('empty-chain');
    const steps = [makeStep('waitImage', 's1'), makeStep('tapImage', 's2')];
    const issues = validateSteps(steps, [mail]);
    expect(issues).toHaveLength(2);
    expect(issues.every((issue) => issue.code === 'missing-ref')).toBe(true);
    steps[0].type === 'waitImage' && (steps[0].ref = 'mail');
    steps[1].type === 'tap' && (steps[1].target.ref = 'mail');
    expect(validateSteps(steps, [mail])).toEqual([]);
  });

  it('reorders the target node after the source node', () => {
    const ids = [START, 'a', 'b', 'c', END];
    expect(reorderedIds(ids, START, 'b')).toEqual([START, 'b', 'a', 'c', END]);
    expect(reorderedIds(ids, 'a', 'c')).toEqual([START, 'a', 'c', 'b', END]);
    expect(reorderedIds(ids, 'c', END)).toEqual([START, 'a', 'b', 'c', END]);
  });

  it('maps reordered node ids back to stable steps', () => {
    const steps = [makeStep('waitMs', 'a'), makeStep('waitMs', 'b'), makeStep('waitMs', 'c')];
    const next = reorderSteps(steps, nodeId(steps[0].id), nodeId(steps[2].id));
    expect(next.map((step) => step.id)).toEqual(['a', 'c', 'b']);
  });

  it('moves a visual action as one unit without splitting wait/tap', () => {
    const wait = makeStep('waitImage', 'w');
    const tap = makeStep('tapImage', 't');
    const pause = makeStep('waitMs', 'p');
    wait.type === 'waitImage' && (wait.ref = 'mail');
    tap.type === 'tap' && (tap.target.ref = 'mail');
    const steps = [wait, tap, pause];
    const units = flowUnits(steps);
    expect(moveFlowUnit(steps, units, 0, 1).map((step) => step.id)).toEqual(['p', 'w', 't']);
    expect(moveFlowUnit(steps, units, 1, 1).map((step) => step.id)).toEqual(['w', 't', 'p']);
    expect(moveFlowUnit(steps, units, 0, -1).map((step) => step.id)).toEqual(['w', 't', 'p']);
  });

  it('builds deterministic compact positions', () => {
    const steps = [makeStep('waitMs', 'a')];
    const positions = defaultPositions(steps);
    expect(positions[START]).toEqual({ x: 60, y: 20 });
    expect(positions[nodeId('a')]).toEqual({ x: 10, y: 120 });
    expect(positions[END]).toEqual({ x: 60, y: 270 });
  });

  it('groups only adjacent wait/tap pairs with the same target', () => {
    const wait = makeStep('waitImage', 'w');
    const tap = makeStep('tapImage', 't');
    wait.type === 'waitImage' && (wait.ref = 'mail');
    tap.type === 'tap' && (tap.target.ref = 'mail');
    const units = flowUnits([wait, tap, makeStep('waitMs', 'pause')]);
    expect(units.map((unit) => unit.steps.length)).toEqual([2, 1]);
    expect(units[0].pair).toBe(true);
    expect(flowUnits([wait, tap], false)).toHaveLength(2);
    expect(defaultPositions([wait, tap])[END]).toEqual({ x: 60, y: 270 });
    tap.type === 'tap' && (tap.target.ref = 'other');
    expect(flowUnits([wait, tap])[0].pair).toBe(false);
  });
});

describe('project serialization', () => {
  it('strips image data URLs but keeps image keys', () => {
    const project = createProject();
    project.sections[0].scenes[0].frames.push({
      id: 'f1', profile: 'emu-ld-960x540', name: '主城', note: '', order: 10,
      width: 960, height: 540, dataUrl: 'data:image/png;base64,secret', imageKey: 'img_test',
    });
    const encoded = JSON.parse(serializeProject(project));
    expect(encoded.sections[0].scenes[0].frames[0].dataUrl).toBe('');
    expect(encoded.sections[0].scenes[0].frames[0].imageKey).toBe('img_test');
    expect(serializeProject(project)).not.toContain('secret');
  });

  it('refuses to discard an unsaved image body', () => {
    const project = createProject();
    project.sections[0].scenes[0].frames.push({
      id: 'f1', profile: 'emu-ld-960x540', name: '主城', note: '', order: 10,
      width: 960, height: 540, dataUrl: 'data:image/png;base64,secret',
    });
    expect(() => serializeProject(project)).toThrow(/尚未安全写入 IndexedDB/);
  });
});
