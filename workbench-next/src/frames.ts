import { putImage } from './storage';
import { createId } from './data/sample';
import type { Frame, ProfileId, Project, Scene } from './types';

export interface ImportableImage {
  name: string;
  dataUrl: string;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}

export function imageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth || image.width, height: image.naturalHeight || image.height });
    image.onerror = () => reject(new Error('图片解码失败'));
    image.src = dataUrl;
  });
}

export function validateFrameSize(
  width: number,
  height: number,
  profile: { width: number; height: number },
): { ok: boolean; reason?: 'orientation' | 'ratio'; warning?: 'size' } {
  if ((width > height) !== (profile.width > profile.height)) return { ok: false, reason: 'orientation' };
  if (width * profile.height !== height * profile.width) return { ok: false, reason: 'ratio' };
  return { ok: true, warning: width !== profile.width || height !== profile.height ? 'size' : undefined };
}

export async function prepareFrames(
  items: ImportableImage[],
  profile: ProfileId,
  profileSize: { width: number; height: number },
): Promise<Frame[]> {
  const prepared: Frame[] = [];
  for (const item of items) {
    const dimensions = await imageDimensions(item.dataUrl);
    const geometry = validateFrameSize(dimensions.width, dimensions.height, profileSize);
    if (!geometry.ok) {
      const reason = geometry.reason === 'orientation' ? '横竖屏方向不匹配' : '图片宽高比不匹配';
      throw new Error(`${item.name}：${reason}，请切换到对应设备配置后再导入`);
    }
    const imageKey = await putImage(item.dataUrl);
    prepared.push({
      id: createId('frame'),
      profile,
      name: item.name.replace(/\.(png|jpe?g|webp)$/i, ''),
      note: '',
      order: 0,
      width: dimensions.width,
      height: dimensions.height,
      dataUrl: item.dataUrl,
      imageKey,
    });
  }
  return prepared;
}

export function appendFrames(project: Project, sectionId: string, sceneId: string, frames: Frame[]): void {
  const scene = project.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
  if (!scene) throw new Error('场景已切换，请重新导入');
  const nextOrder = scene.frames.reduce((max, frame) => Math.max(max, frame.order), 0) + 10;
  frames.forEach((frame, index) => { frame.order = nextOrder + index * 10; });
  scene.frames.push(...frames);
}

export function removeFrameBindings(scene: Scene, frameId: string, profile: ProfileId): void {
  scene.elements.forEach((element) => {
    if (element.bindings[profile]?.frameId === frameId) delete element.bindings[profile];
  });
}
