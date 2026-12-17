import type {
  DeviceProfile,
  FlowIssue,
  RecipeStep,
  StepKind,
  WorkbenchElement,
} from '../types';
import { stepRef } from '../types';

export const START = 'flow:start';
export const END = 'flow:end';

export function nodeId(stepId: string): string {
  return `step:${stepId}`;
}

export function makeStep(kind: StepKind, id: string, tier: 'A' | 'B' = 'B'): RecipeStep {
  const base = { id, note: '', tier, enabled: true, optional: false } as const;
  if (kind === 'waitImage') return { ...base, type: 'waitImage', ref: '', timeoutMs: 8000, threshold: 0.85 };
  if (kind === 'tapImage') return { ...base, type: 'tap', target: { kind: 'image', ref: '' } };
  return { ...base, type: 'waitMs', ms: 1000 };
}

export function validateSteps(steps: RecipeStep[], elements: WorkbenchElement[]): FlowIssue[] {
  const issues: FlowIssue[] = [];
  const refs = new Set(elements.filter((element) => element.kind === 'template').map((element) => element.ref));
  if (!steps.length) {
    issues.push({ code: 'empty-chain', message: '主链还没有动作节点' });
  }
  if (steps.length > 20) {
    issues.push({ code: 'too-many', message: '当前运行器最多支持 20 个步骤' });
  }
  steps.forEach((step, index) => {
    if (step.enabled === false) return;
    const prefix = `第 ${index + 1} 步：`;
    if (step.optional) {
      issues.push({ stepId: step.id, nodeId: nodeId(step.id), code: 'invalid-wait', message: prefix + '真实运行器不支持可选步骤' });
    }
    if (step.type === 'waitMs') {
      if (!Number.isFinite(step.ms) || step.ms < 0 || step.ms > 60_000) {
        issues.push({ stepId: step.id, nodeId: nodeId(step.id), code: 'invalid-wait', message: prefix + '等待时间应为 0–60 秒' });
      }
      return;
    }
    const ref = stepRef(step);
    if (!ref || !refs.has(ref)) {
      issues.push({ stepId: step.id, nodeId: nodeId(step.id), code: 'missing-ref', message: prefix + '请选择有效的参考图识别物' });
    }
    if (step.type === 'waitImage') {
      if (!Number.isFinite(step.timeoutMs) || step.timeoutMs < 100 || step.timeoutMs > 60_000) {
        issues.push({ stepId: step.id, nodeId: nodeId(step.id), code: 'invalid-timeout', message: prefix + '等待超时应为 0.1–60 秒' });
      }
      if (!Number.isFinite(step.threshold) || step.threshold <= 0 || step.threshold > 1) {
        issues.push({ stepId: step.id, nodeId: nodeId(step.id), code: 'invalid-timeout', message: prefix + '匹配阈值应大于 0 且不超过 1' });
      }
    }
  });
  if (steps.length && steps.every((step) => !step.enabled)) {
    issues.push({ code: 'all-disabled', message: '所有步骤均已禁用，没有可执行动作' });
  }
  return issues;
}

export function reorderedIds(ids: string[], source: string, target: string): string[] {
  if (ids[0] !== START || ids[ids.length - 1] !== END) throw new Error('主链顺序无效');
  if (!ids.includes(source) || !ids.includes(target)) throw new Error('连线节点不存在');
  if (source === END || target === START || source === target) throw new Error('这条连线不会改变执行顺序');
  const result = ids.slice();
  if (target === END) {
    if (source === START) return result;
    result.splice(result.indexOf(source), 1);
    result.splice(result.length - 1, 0, source);
    return result;
  }
  result.splice(result.indexOf(target), 1);
  result.splice(result.indexOf(source) + 1, 0, target);
  return result;
}

export function reorderSteps(steps: RecipeStep[], sourceNode: string, targetNode: string): RecipeStep[] {
  const ids = [START, ...steps.map((step) => nodeId(step.id)), END];
  const next = reorderedIds(ids, sourceNode, targetNode);
  const byId = new Map(steps.map((step) => [nodeId(step.id), step]));
  return next.filter((id) => id !== START && id !== END).map((id) => byId.get(id)!);
}

export interface FlowUnit {
  nodeId: string;
  firstIndex: number;
  steps: RecipeStep[];
  pair: boolean;
}

export function flowUnits(steps: RecipeStep[], combinePairs = true): FlowUnit[] {
  const units: FlowUnit[] = [];
  for (let index = 0; index < steps.length;) {
    const step = steps[index];
    const next = steps[index + 1];
    const pair = combinePairs
      && step.type === 'waitImage'
      && next?.type === 'tap'
      && stepRef(step) === stepRef(next);
    const unitSteps = pair ? [step, next] : [step];
    units.push({ nodeId: nodeId(step.id), firstIndex: index, steps: unitSteps, pair });
    index += unitSteps.length;
  }
  return units;
}

export function moveFlowUnit(
  steps: RecipeStep[],
  units: FlowUnit[],
  unitIndex: number,
  direction: -1 | 1,
): RecipeStep[] {
  const unit = units[unitIndex];
  const targetUnit = units[unitIndex + direction];
  if (!unit || !targetUnit) return steps.slice();
  const currentIds = new Set(unit.steps.map((step) => step.id));
  const remaining = steps.filter((step) => !currentIds.has(step.id));
  const targetFirst = remaining.findIndex((step) => step.id === targetUnit.steps[0].id);
  if (targetFirst < 0) return steps.slice();
  const insertAt = direction < 0 ? targetFirst : targetFirst + targetUnit.steps.length;
  const next = remaining.slice();
  next.splice(insertAt, 0, ...unit.steps);
  return next;
}

export function defaultPositions(steps: RecipeStep[], combinePairs = true): Record<string, { x: number; y: number }> {
  const units = flowUnits(steps, combinePairs);
  const positions: Record<string, { x: number; y: number }> = {
    [START]: { x: 60, y: 20 },
    [END]: { x: 60, y: 120 + units.length * 150 },
  };
  units.forEach((unit, index) => {
    positions[unit.nodeId] = { x: 10, y: 120 + index * 150 };
  });
  return positions;
}

export function profileFrame(
  element: WorkbenchElement | undefined,
  sceneFrames: { id: string; profile: string; name: string; dataUrl: string }[],
  profile: DeviceProfile['id'],
) {
  const frameId = element?.bindings[profile]?.frameId;
  return sceneFrames.find((frame) => frame.id === frameId && frame.profile === profile);
}
