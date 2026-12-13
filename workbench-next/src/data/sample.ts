import { EMU_PROFILE, REAL_PROFILE, type Project, type Section } from '../types';

export function createId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

export function createProject(): Project {
  const daily: Section = { id: 'daily', name: '日常任务', scenes: [] };
  const sceneId = createId('scene');
  daily.scenes.push({
    id: sceneId,
    name: '我的第一个场景',
    description: '',
    schedule: 'repeat',
    order: 10,
    tier: 'B',
    entry: { from: 'home', desc: '主城起始' },
    onFail: 'skipAndLog',
    consumes: { stamina: false, energy: false, sycee: false, fodder: false, jadeOrPay: false },
    frames: [],
    elements: [],
    steps: [],
  });
  return {
    version: 1,
    profiles: [
      { id: REAL_PROFILE, label: '真机 2772×1280', frame: { width: 2772, height: 1280 }, ratio: 2772 / 1280 },
      { id: EMU_PROFILE, label: '模拟器 960×540', frame: { width: 960, height: 540 }, ratio: 960 / 540 },
    ],
    sections: [
      daily,
      { id: 'dunhuang', name: '敦煌密窟', scenes: [] },
      { id: 'event', name: '特殊活动', scenes: [] },
    ],
  };
}
