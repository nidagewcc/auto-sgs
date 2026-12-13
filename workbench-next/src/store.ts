import { create } from 'zustand';
import { produce } from 'immer';
import { createProject } from './data/sample';
import { hydrateImages, loadProject, saveProject } from './storage';
import {
  EMU_PROFILE,
  type ProfileId,
  type Project,
  type SectionId,
} from './types';

type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error';
type RightTab = 'flow' | 'library' | 'device';

interface UiState {
  sectionId: SectionId;
  sceneId: string | null;
  frameId: string | null;
  profileId: ProfileId;
}

interface WorkbenchState extends UiState {
  project: Project;
  hydrated: boolean;
  bootstrapError: string | null;
  saveStatus: SaveStatus;
  saveError: string | null;
  flowOpen: boolean;
  rightTab: RightTab;
  selectedElementRef: string | null;
  initialize: () => Promise<void>;
  mutate: (mutator: (draft: Project) => void) => void;
  saveNow: () => Promise<boolean>;
  selectScene: (sectionId: SectionId, sceneId: string | null) => void;
  selectFrame: (frameId: string | null) => void;
  setProfile: (profileId: ProfileId) => void;
  setFlowOpen: (open: boolean) => void;
  setRightTab: (tab: RightTab) => void;
  selectElement: (ref: string | null) => void;
}

const UI_KEY = 'auto-sgs-workbench-next-ui-v1';
let revision = 0;
let savedRevision = 0;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saveChain: Promise<boolean> = Promise.resolve(true);
let initPromise: Promise<void> | null = null;

function readUi(): Partial<UiState> {
  try {
    return JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') as Partial<UiState>;
  } catch {
    return {};
  }
}

function persistUi(state: UiState): void {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify({
      sectionId: state.sectionId,
      sceneId: state.sceneId,
      frameId: state.frameId,
      profileId: state.profileId,
    }));
  } catch {
    // UI preferences are optional and must not block editing.
  }
}

function firstFrameId(project: Project, sceneId: string | null, profileId: ProfileId): string | null {
  if (!sceneId) return null;
  for (const section of project.sections) {
    const scene = section.scenes.find((item) => item.id === sceneId);
    const frame = scene?.frames.find((item) => item.profile === profileId);
    if (frame) return frame.id;
  }
  return null;
}

function initialUi(project: Project): UiState {
  const saved = readUi();
  const section = project.sections.find((item) => item.id === saved.sectionId) ?? project.sections[0];
  const scene = section.scenes.find((item) => item.id === saved.sceneId) ?? section.scenes[0] ?? null;
  const profileId = project.profiles.some((item) => item.id === saved.profileId)
    ? saved.profileId!
    : EMU_PROFILE;
  const frameId = scene?.frames.find((item) => item.id === saved.frameId && item.profile === profileId)?.id
    ?? scene?.frames.find((item) => item.profile === profileId)?.id
    ?? null;
  return { sectionId: section.id, sceneId: scene?.id ?? null, frameId, profileId };
}

function writeLatest(): boolean {
  if (savedRevision === revision) return true;
  const state = useWorkbench.getState();
  useWorkbench.setState({ saveStatus: 'saving', saveError: null });
  try {
    saveProject(state.project);
    savedRevision = revision;
    useWorkbench.setState({ saveStatus: 'saved', saveError: null });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    useWorkbench.setState({ saveStatus: 'error', saveError: message });
    return false;
  }
}

function enqueueSave(): Promise<boolean> {
  const next = saveChain.then(writeLatest, () => false);
  saveChain = next.catch(() => false);
  return next;
}

export function hasUnsavedChanges(): boolean {
  return savedRevision !== revision;
}

export const useWorkbench = create<WorkbenchState>((set, get) => {
  const initialProject = createProject();
  return {
  project: initialProject,
  ...initialUi(initialProject),
  hydrated: false,
  bootstrapError: null,
  saveStatus: 'saved',
  saveError: null,
  flowOpen: false,
  rightTab: 'flow',
  selectedElementRef: null,

  initialize: () => {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      try {
        const project = loadProject() ?? createProject();
        await hydrateImages(project);
        const ui = initialUi(project);
        revision = 0;
        savedRevision = 0;
        set({ project, ...ui, hydrated: true, bootstrapError: null, saveStatus: 'saved' });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        set({ hydrated: true, bootstrapError: message });
      }
    })();
    return initPromise;
  },

  mutate: (mutator) => {
    set((state) => ({ project: produce(state.project, mutator) }));
    revision += 1;
    set({ saveStatus: 'unsaved', saveError: null });
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      void enqueueSave();
    }, 350);
  },

  saveNow: async () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = undefined;
    }
    return enqueueSave();
  },

  selectScene: (sectionId, sceneId) => {
    const project = get().project;
    const frameId = firstFrameId(project, sceneId, get().profileId);
    set({ sectionId, sceneId, frameId, selectedElementRef: null });
    persistUi({ ...get() });
  },

  selectFrame: (frameId) => {
    set({ frameId, selectedElementRef: null });
    persistUi({ ...get() });
  },

  setProfile: (profileId) => {
    const { project, sceneId } = get();
    set({ profileId, frameId: firstFrameId(project, sceneId, profileId), selectedElementRef: null });
    persistUi({ ...get() });
  },

  setFlowOpen: (flowOpen) => set({ flowOpen }),
  setRightTab: (rightTab) => set({ rightTab }),
  selectElement: (selectedElementRef) => set({ selectedElementRef }),
  };
});

export function activeSection(state: WorkbenchState) {
  return state.project.sections.find((section) => section.id === state.sectionId) ?? null;
}

export function activeScene(state: WorkbenchState) {
  return activeSection(state)?.scenes.find((scene) => scene.id === state.sceneId) ?? null;
}

export function activeFrame(state: WorkbenchState) {
  const scene = activeScene(state);
  return scene?.frames.find((frame) => frame.id === state.frameId) ?? null;
}
