import type { Frame, Project } from './types';

const PROJECT_KEY = 'auto-sgs-workbench-next-v1';
const IMAGE_DB = 'auto-sgs-workbench-next-images';
const IMAGE_STORE = 'frames';

function openImageDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IMAGE_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IMAGE_STORE)) db.createObjectStore(IMAGE_STORE, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('截图数据库打开失败'));
    request.onblocked = () => reject(new Error('截图数据库被其他页面占用，请关闭旧版新工作台页面'));
  });
}

async function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('截图数据库读写失败'));
  });
}

export async function putImage(dataUrl: string): Promise<string> {
  const db = await openImageDb();
  const key = `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  try {
    const tx = db.transaction(IMAGE_STORE, 'readwrite');
    await idbRequest(tx.objectStore(IMAGE_STORE).put({ key, dataUrl }));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('截图保存失败'));
      tx.onabort = () => reject(tx.error ?? new Error('截图保存事务已中止'));
    });
    return key;
  } finally {
    db.close();
  }
}

async function getImage(key: string): Promise<string> {
  const db = await openImageDb();
  try {
    const record = await idbRequest(db.transaction(IMAGE_STORE, 'readonly').objectStore(IMAGE_STORE).get(key)) as
      | { dataUrl?: unknown }
      | undefined;
    if (!record || typeof record.dataUrl !== 'string' || !record.dataUrl.startsWith('data:image/')) {
      throw new Error('截图正文缺失：' + key);
    }
    return record.dataUrl;
  } finally {
    db.close();
  }
}

function visitFrames(project: Project, visit: (frame: Frame) => void): void {
  project.sections.forEach((section) => section.scenes.forEach((scene) => scene.frames.forEach(visit)));
}

export async function hydrateImages(project: Project): Promise<void> {
  const pending: Frame[] = [];
  visitFrames(project, (frame) => {
    if (!frame.dataUrl && frame.imageKey) pending.push(frame);
  });
  await Promise.all(pending.map(async (frame) => {
    frame.dataUrl = await getImage(frame.imageKey!);
  }));
}

export function loadProject(): Project | null {
  const raw = localStorage.getItem(PROJECT_KEY);
  if (!raw) return null;
  const parsed = JSON.parse(raw) as Project;
  if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.sections) || !Array.isArray(parsed.profiles)) {
    throw new Error('新版工作台数据格式无效，未覆盖原数据');
  }
  return parsed;
}

export function serializeProject(project: Project): string {
  visitFrames(project, (frame) => {
    if (frame.dataUrl && !frame.imageKey) throw new Error('截图尚未安全写入 IndexedDB：' + frame.name);
  });
  return JSON.stringify(project, (key, value: unknown) => {
    if (key === 'dataUrl' && typeof value === 'string') return '';
    return value;
  });
}

export function saveProject(project: Project): void {
  localStorage.setItem(PROJECT_KEY, serializeProject(project));
}
