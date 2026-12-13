import { useEffect, useMemo, useState } from 'react';
import { App as AntApp, Button, Input } from 'antd';
import { useWorkbench } from '../store';
import { appendFrames, prepareFrames, type ImportableImage } from '../frames';
import { buildEngineerPackage } from '../package';
import { EMU_PROFILE } from '../types';

interface ControlConfig { url: string; token: string }
interface ActionResult {
  ok?: boolean;
  error?: string;
  packageId?: string;
  cleanupWarning?: boolean;
  frameCount?: number;
  directory?: string;
  sceneId?: string;
  receipt?: { sceneId?: string };
  frames?: ImportableImage[];
  result?: {
    state?: string;
    error?: string;
    match?: { x: number; y: number } | null;
    requested?: boolean;
    alreadyPending?: boolean;
  };
  instances?: { code?: number; stdout?: string };
  recipe?: { code?: number; stdout?: string };
}

const SERIAL_KEY = 'auto-sgs-workbench-next-device-serial';
const actionNames: Record<string, string> = {
  'device-status': '检测模拟器',
  'capture-start': '开始截图',
  'capture-stop': '结束并导入',
  deploy: '部署当前场景',
  'recipe-check': '检查首个参考图',
  'recipe-run': '运行已部署场景',
  'recipe-stop': '停止场景运行',
};
let configPromise: Promise<ControlConfig | null> | null = null;

function loadControlConfig(): Promise<ControlConfig | null> {
  if (window.AutoSGSControlConfig) return Promise.resolve(window.AutoSGSControlConfig);
  if (configPromise) return configPromise;
  configPromise = (async () => {
    if (location.protocol !== 'file:') return null;
    const candidates = [
      new URL('../../_bridge/workbench-control-config.js', location.href).href,
      new URL('../_bridge/workbench-control-config.js', location.href).href,
    ];
    for (const src of candidates) {
      const loaded = await new Promise<boolean>((resolve) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.head.appendChild(script);
      });
      if (loaded && window.AutoSGSControlConfig) return window.AutoSGSControlConfig;
    }
    return null;
  })();
  return configPromise;
}

function lastJson(text?: string): Record<string, unknown> | null {
  if (!text) return null;
  const lines = text.trim().split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try { return JSON.parse(lines[i]) as Record<string, unknown>; } catch { /* keep looking */ }
  }
  return null;
}

export function DevicePanel() {
  const { modal, message } = AntApp.useApp();
  const project = useWorkbench((s) => s.project);
  const sectionId = useWorkbench((s) => s.sectionId);
  const sceneId = useWorkbench((s) => s.sceneId);
  const profileId = useWorkbench((s) => s.profileId);
  const mutate = useWorkbench((s) => s.mutate);
  const selectFrame = useWorkbench((s) => s.selectFrame);
  const saveNow = useWorkbench((s) => s.saveNow);
  const [serial, setSerial] = useState(() => localStorage.getItem(SERIAL_KEY) ?? 'emulator-5554');
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [service, setService] = useState('正在检测本机控制台…');
  const [status, setStatus] = useState('');
  const [log, setLog] = useState('');

  const scene = useMemo(() => project.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId) ?? null, [project.sections, sectionId, sceneId]);
  const profile = project.profiles.find((item) => item.id === profileId)!;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const config = await loadControlConfig();
      if (!config) {
        if (!cancelled) setService('本机控制台未连接。请使用离线构建页面，并双击项目根目录的「启动工作台-新版.cmd」。');
        return;
      }
      try {
        const response = await fetch(`${config.url}/api/status`, { headers: { 'X-AutoSGS-Token': config.token }, cache: 'no-store' });
        const result = await response.json() as { ok?: boolean; error?: string };
        if (!response.ok || !result.ok) throw new Error(result.error ?? '控制台不可用');
        if (!cancelled) {
          setOnline(true);
          setService('本机控制台已连接（仅监听 127.0.0.1）');
        }
      } catch (error) {
        if (!cancelled) setService(`本机控制台未连接：${error instanceof Error ? error.message : String(error)}`);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const context = (requireScene: boolean) => {
    if (requireScene && !scene) throw new Error('请先选择一个场景');
    if (requireScene && profileId !== EMU_PROFILE) throw new Error('请先切换到模拟器配置');
    return { serial: serial.trim(), sceneId: scene?.id, sceneName: scene?.name };
  };

  const getContext = (requireScene: boolean) => {
    try {
      return context(requireScene);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '设备操作上下文无效');
      return null;
    }
  };

  const perform = async (action: string, body: Record<string, unknown>, describe: (result: ActionResult) => string) => {
    if (!online) return null;
    const config = await loadControlConfig();
    if (!config) return null;
    const ownsBusy = action !== 'recipe-stop';
    if (ownsBusy) setBusy(true);
    setStatus(`正在${actionNames[action] ?? action}…`);
    try {
      const response = await fetch(`${config.url}/api/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AutoSGS-Token': config.token },
        body: JSON.stringify({ action, ...body }),
      });
      const result = await response.json() as ActionResult;
      setLog(describe(result));
      if (!response.ok || result.error) throw new Error(result.error ?? '设备操作失败');
      setStatus('操作完成');
      return result;
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      setStatus(`操作失败：${text}`);
      setLog(text);
      return null;
    } finally {
      if (ownsBusy) setBusy(false);
    }
  };

  const detect = () => perform('device-status', context(false), (result) => {
    if (result.instances?.code !== 0) return '没有连接到在线模拟器。请启动模拟器并核对 ADB 序号。';
    const heartbeat = lastJson(result.recipe?.stdout);
    if (result.recipe?.code !== 0) return '模拟器已连接，但无法读取场景运行器状态。';
    if (!heartbeat?.online) return '模拟器已连接；场景运行器未启动，请在 AutoJs6 中运行 _recipe.js。';
    return heartbeat.busy ? '模拟器和场景运行器已连接，当前有场景正在运行。' : '模拟器和场景运行器均已就绪。';
  });

  const deploy = async () => {
    const current = getContext(true);
    if (!current || !scene) return;
    const saved = await saveNow();
    if (!saved) { message.error('配置尚未保存，已取消部署'); return; }
    const { pkg } = await buildEngineerPackage(project, sectionId, sceneId!, profileId);
    await perform('deploy', { ...current, package: pkg }, (result) => (
      `当前场景已部署。\n版本：${result.packageId ?? '未知'}${result.cleanupWarning ? '\n旧版本清理有警告，但本次部署完成。' : ''}`
    ));
  };

  const stopCapture = async () => {
    const current = getContext(true);
    if (!current || !scene) return;
    let receipt: { serial?: string; sceneId?: string } | null = null;
    try { receipt = JSON.parse(localStorage.getItem('auto-sgs-workbench-next-capture') ?? 'null'); } catch { receipt = null; }
    const result = await perform('capture-stop', receipt?.serial ? receipt : current, (value) => (
      `已停止采集并拉取 ${value.frameCount ?? 0} 张截图。${value.directory ? `\n目录：${value.directory}` : ''}`
    ));
    if (result?.frames?.length && result.sceneId === sceneId) {
      const frames = await prepareFrames(result.frames, profileId, profile.frame);
      mutate((draft) => appendFrames(draft, sectionId, sceneId!, frames));
      selectFrame(frames[frames.length - 1].id);
      await saveNow();
      message.success(`已导入 ${frames.length} 张采集截图`);
    }
    localStorage.removeItem('auto-sgs-workbench-next-capture');
  };

  const run = () => {
    const current = getContext(true);
    if (!current) return;
    modal.confirm({
      title: `运行“${scene?.name}”？`,
      content: '会真实识别并点击游戏。浏览器中尚未部署的修改不会生效。',
      okText: '运行已部署场景',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => perform('recipe-run', current, (result) => {
        if (result.result?.state === 'succeeded') return '场景运行完成，全部步骤已结束。';
        if (result.result?.state === 'stopped') return '场景已停止。';
        return result.result?.error ?? '场景运行未完成，请查看设备结果。';
      }),
    });
  };

  const startCapture = async () => {
    const current = getContext(true);
    if (!current) return;
    const result = await perform('capture-start', current, () => '截图采集已开始，请回游戏点击悬浮「截图」。');
    if (result) {
      localStorage.setItem('auto-sgs-workbench-next-capture', JSON.stringify({
        serial,
        sceneId: result.receipt?.sceneId ?? current.sceneId,
      }));
    }
  };

  const checkFirst = async () => {
    const current = getContext(true);
    if (!current) return;
    await perform('recipe-check', current, (result) => {
      const match = result.result?.match;
      return result.result?.state === 'checked' && match
        ? `已找到首个参考图，中心：(${match.x}, ${match.y})。\n此次没有点击。`
        : '当前画面没有找到首个参考图；此次没有点击。';
    });
  };

  return (
    <div className="device-panel">
      <div className={`control-status ${online ? 'online' : ''}`}>{service}</div>
      <label className="flow-field">
        <span>模拟器 ADB 序号</span>
        <Input value={serial} disabled={busy} onChange={(event) => {
          setSerial(event.target.value);
          localStorage.setItem(SERIAL_KEY, event.target.value.trim());
        }} />
      </label>
      <div className="device-scene">当前场景：{scene?.name ?? '未选择'}</div>
      <Button block disabled={!online || busy} onClick={() => void detect()}>检测模拟器</Button>

      <h3>截图采集</h3>
      <p className="panel-help">开始前先启动 AutoJs6 采集悬浮球；结束后自动拉取并导入当前场景。</p>
      <div className="device-button-grid">
        <Button disabled={!online || busy || !scene} onClick={() => void startCapture()}>开始截图</Button>
        <Button disabled={!online || busy || !scene} onClick={() => void stopCapture()}>结束并导入</Button>
      </div>

      <h3>场景运行</h3>
      <div className="device-actions">
        <Button type="primary" block disabled={!online || busy || !scene} onClick={() => void deploy()}>1. 部署当前场景</Button>
        <Button block disabled={!online || busy || !scene} onClick={() => void checkFirst()}>2. 检查首个参考图</Button>
        <Button danger block disabled={!online || busy || !scene} onClick={run}>3. 运行已部署场景</Button>
        <Button block disabled={!online} onClick={() => void perform('recipe-stop', context(false), () => '停止请求已发送。只停止配方流程，不关闭游戏或 AutoJs6。')}>停止场景运行</Button>
      </div>
      {status && <div className="device-status">{status}</div>}
      {log && <pre className="device-log">{log}</pre>}
    </div>
  );
}
