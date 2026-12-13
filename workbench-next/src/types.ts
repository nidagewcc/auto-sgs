export const REAL_PROFILE = 'device-real-2772x1280';
export const EMU_PROFILE = 'emu-ld-960x540';

export type ProfileId = typeof REAL_PROFILE | typeof EMU_PROFILE;
export type SectionId = 'daily' | 'dunhuang' | 'event';
export type ElementKind = 'point' | 'roi' | 'template' | 'text';
export type StepKind = 'waitImage' | 'tapImage' | 'waitMs';

export interface DeviceProfile {
  id: ProfileId;
  label: string;
  frame: { width: number; height: number };
  ratio: number;
}

export interface Frame {
  id: string;
  profile: ProfileId;
  name: string;
  note: string;
  order: number;
  width: number;
  height: number;
  dataUrl: string;
  imageKey?: string;
}

export interface Binding {
  frameId: string;
  status: 'draft' | 'bound';
  rect?: [number, number, number, number];
  x?: number;
  y?: number;
  threshold?: number;
  filename?: string;
}

export interface WorkbenchElement {
  ref: string;
  label: string;
  kind: ElementKind;
  text?: string;
  bindings: Partial<Record<ProfileId, Binding>>;
}

interface StepBase {
  id: string;
  note: string;
  tier: 'A' | 'B';
  enabled: boolean;
  optional: boolean;
}

export interface WaitImageStep extends StepBase {
  type: 'waitImage';
  ref: string;
  timeoutMs: number;
  threshold: number;
}

export interface TapImageStep extends StepBase {
  type: 'tap';
  target: { kind: 'image'; ref: string };
}

export interface WaitMsStep extends StepBase {
  type: 'waitMs';
  ms: number;
}

export type RecipeStep = WaitImageStep | TapImageStep | WaitMsStep;

export interface Consumes {
  stamina: boolean;
  energy: boolean;
  sycee: boolean;
  fodder: boolean;
  jadeOrPay: false;
}

export interface Scene {
  id: string;
  name: string;
  description: string;
  schedule: 'repeat' | 'daily';
  order: number;
  tier: 'A' | 'B';
  entry: { from: 'home'; desc: string };
  onFail: 'skipAndLog' | 'abort';
  consumes: Consumes;
  frames: Frame[];
  elements: WorkbenchElement[];
  steps: RecipeStep[];
  flowLayout?: FlowLayout;
}

export interface Section {
  id: SectionId;
  name: string;
  scenes: Scene[];
}

export interface FlowLayout {
  version: 1 | 2;
  positions: Record<string, { x: number; y: number }>;
}

export interface Project {
  version: 1;
  profiles: DeviceProfile[];
  sections: Section[];
}

export interface FlowIssue {
  stepId?: string;
  nodeId?: string;
  message: string;
  code: 'empty-chain' | 'too-many' | 'missing-ref' | 'invalid-wait' | 'invalid-timeout' | 'all-disabled';
}

export function stepKind(step: RecipeStep): StepKind {
  if (step.type === 'waitImage') return 'waitImage';
  if (step.type === 'tap') return 'tapImage';
  return 'waitMs';
}

export function stepRef(step: RecipeStep): string {
  if (step.type === 'waitImage') return step.ref;
  if (step.type === 'tap') return step.target.ref;
  return '';
}
