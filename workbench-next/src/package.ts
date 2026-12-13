import { EMU_PROFILE, type ProfileId, type Project, type Scene } from './types';

interface CropGeometry {
  width: number;
  height: number;
}

function timestamp(now: Date): string {
  const p = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('参考图截图无法读取'));
    image.src = dataUrl;
  });
}

async function cropTemplate(
  frame: Scene['frames'][number],
  rect: [number, number, number, number],
  geometry: CropGeometry,
): Promise<string> {
  const image = await loadImage(frame.dataUrl);
  const sx = (image.naturalWidth || image.width) / geometry.width;
  const sy = (image.naturalHeight || image.height) / geometry.height;
  const width = Math.round((rect[2] - rect[0]) * sx);
  const height = Math.round((rect[3] - rect[1]) * sy);
  if (width < 1 || height < 1) throw new Error('参考图区域无效');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器无法创建参考图裁剪画布');
  context.drawImage(image, rect[0] * sx, rect[1] * sy, width, height, 0, 0, width, height);
  return canvas.toDataURL('image/png');
}

export interface EngineerPackage {
  format: 'sgs-workbench/engineer-package';
  formatVersion: 1;
  manifest: Record<string, unknown>;
  recipe: { scenes: unknown[] };
  assets: Record<string, string>;
}

export async function buildEngineerPackage(
  project: Project,
  sectionId: string,
  sceneId: string,
  activeProfile: ProfileId,
  now = new Date(),
): Promise<{ pkg: EngineerPackage; counts: { bound: number; draft: number; missing: number } }> {
  const profile = activeProfile;
  const selectedProfile = project.profiles.find((item) => item.id === EMU_PROFILE);
  const section = project.sections.find((item) => item.id === sectionId);
  const scene = section?.scenes.find((item) => item.id === sceneId);
  if (!scene || !section) throw new Error('请先选择场景');
  if (!selectedProfile || profile !== EMU_PROFILE) throw new Error('请选择模拟器配置导出');
  if (!scene.consumes || scene.consumes.jadeOrPay !== false) {
    throw new Error('场景缺少明确的资源与付费安全声明');
  }

  const assets: Record<string, string> = {};
  const counts = { bound: 0, draft: 0, missing: 0 };
  const elements = [];

  for (const source of scene.elements) {
    const binding = source.bindings[EMU_PROFILE];
    const status = binding?.status === 'bound' ? 'bound' : binding ? 'draft' : 'missing';
    counts[status] += 1;
    const element: Record<string, unknown> = { id: source.ref, kind: source.kind, bindings: {} };
    if (source.text !== undefined) element.text = source.text;
    if (binding) {
      const exportedBinding: Record<string, unknown> = { ...binding };
      delete exportedBinding.status;
      delete exportedBinding.frameId;
      delete exportedBinding.filename;
      delete exportedBinding.assetRef;
      if (source.kind === 'template' && status === 'bound') {
        if (!/^[a-z0-9._-]+$/.test(source.ref)) throw new Error('素材标识无效：' + source.ref);
        const frame = scene.frames.find((item) => item.id === binding.frameId && item.profile === EMU_PROFILE);
        if (!frame?.dataUrl || !Array.isArray(binding.rect)) {
          throw new Error('参考图缺少截图或区域：' + source.ref);
        }
        const key = `assets/${EMU_PROFILE}/${source.ref}.png`;
        assets[key] = await cropTemplate(frame, binding.rect, selectedProfile.frame);
        exportedBinding.template = { asset: key };
      }
      (element.bindings as Record<string, unknown>)[EMU_PROFILE] = exportedBinding;
    }
    elements.push(element);
  }

  const status = counts.missing ? 'missing' : counts.draft ? 'draft' : 'bound';
  const packageId = `pkg-${timestamp(now)}`;
  const exportedAt = now.toISOString();
  const manifest = {
    schema: 'sgs-workbench/recipe-package',
    schemaVersion: 1,
    packageId,
    exportedAt,
    profiles: JSON.parse(JSON.stringify(project.profiles)),
    scenes: [{
      id: scene.id,
      name: scene.name,
      section: section.id,
      profileStatus: { [EMU_PROFILE]: status },
      consumes: JSON.parse(JSON.stringify(scene.consumes)),
    }],
  };
  const recipeScene = {
    id: scene.id,
    name: scene.name,
    section: section.id,
    consumes: JSON.parse(JSON.stringify(scene.consumes)),
    elements,
    steps: JSON.parse(JSON.stringify(scene.steps)),
    branches: [],
  };
  return {
    pkg: {
      format: 'sgs-workbench/engineer-package',
      formatVersion: 1,
      manifest,
      recipe: { scenes: [recipeScene] },
      assets,
    },
    counts,
  };
}

export function downloadJson(filename: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
