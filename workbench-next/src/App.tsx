import { useEffect, useState } from 'react';
import { App as AntApp, Button, ConfigProvider, Result, Select, Spin, Tag, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { useWorkbench, hasUnsavedChanges } from './store';
import { SceneSidebar } from './components/SceneSidebar';
import { FrameColumn } from './components/FrameColumn';
import { AnnotationCanvas } from './components/AnnotationCanvas';
import { RightPanel } from './components/RightPanel';
import { FlowEditor } from './flow/FlowEditor';
import { buildEngineerPackage, downloadJson } from './package';
import { EMU_PROFILE, REAL_PROFILE, type ProfileId } from './types';

function SaveBadge() {
  const status = useWorkbench((s) => s.saveStatus);
  const error = useWorkbench((s) => s.saveError);
  const labels = { saved: '已保存', unsaved: '待保存', saving: '保存中…', error: '保存失败' };
  return <span className={`save-badge ${status}`} title={error ?? '配置保存在本机浏览器，截图保存在 IndexedDB'}><i />{labels[status]}</span>;
}

function WorkbenchShell() {
  const { message } = AntApp.useApp();
  const project = useWorkbench((s) => s.project);
  const hydrated = useWorkbench((s) => s.hydrated);
  const bootstrapError = useWorkbench((s) => s.bootstrapError);
  const sectionId = useWorkbench((s) => s.sectionId);
  const sceneId = useWorkbench((s) => s.sceneId);
  const profileId = useWorkbench((s) => s.profileId);
  const flowOpen = useWorkbench((s) => s.flowOpen);
  const initialize = useWorkbench((s) => s.initialize);
  const selectScene = useWorkbench((s) => s.selectScene);
  const setProfile = useWorkbench((s) => s.setProfile);
  const saveNow = useWorkbench((s) => s.saveNow);
  const [exporting, setExporting] = useState(false);

  useEffect(() => { void initialize(); }, [initialize]);
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasUnsavedChanges()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  if (!hydrated) return <div className="boot-screen"><Spin size="large" /><span>正在读取本机场景与截图…</span></div>;
  if (bootstrapError) {
    return <Result status="error" title="工作台未能安全载入" subTitle={bootstrapError} extra={<Button onClick={() => location.reload()}>重新载入</Button>} />;
  }

  const section = project.sections.find((item) => item.id === sectionId);
  const scene = section?.scenes.find((item) => item.id === sceneId);

  const exportPackage = async () => {
    if (!scene) return;
    setExporting(true);
    try {
      await saveNow();
      const { pkg, counts } = await buildEngineerPackage(project, sectionId, scene.id, profileId);
      downloadJson(`${pkg.manifest.packageId as string}.sgs-pkg.json`, pkg);
      message.success(`工程包已导出：${counts.bound} 已绑定 / ${counts.draft} 草稿 / ${counts.missing} 缺失`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '导出工程包失败');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark">S</span>
          <div><strong>场景工作台</strong><small>AUTO SGS · 2.0</small></div>
        </div>
        <nav className="section-tabs">
          {project.sections.map((item) => (
            <button
              key={item.id}
              type="button"
              className={item.id === sectionId ? 'active' : ''}
              onClick={() => {
                if (item.id !== sectionId) selectScene(item.id, item.scenes[0]?.id ?? null);
              }}
            >
              {item.name}<span>{item.scenes.length}</span>
            </button>
          ))}
        </nav>
        <div className="header-actions">
          <Select
            value={profileId}
            onChange={(value: ProfileId) => setProfile(value)}
            options={project.profiles.map((profile) => ({ value: profile.id, label: profile.label }))}
            style={{ width: 176 }}
          />
          <SaveBadge />
          <Button disabled={!scene || profileId !== EMU_PROFILE} loading={exporting} onClick={() => void exportPackage()}>
            导出工程包
          </Button>
        </div>
      </header>

      <div className="context-bar">
        <div className="breadcrumb"><span>{section?.name}</span><i>/</i><strong>{scene?.name ?? '未选择场景'}</strong></div>
        {scene && (
          <div className="context-meta">
            <Tag>{scene.schedule === 'daily' ? '每天一次' : '可重复执行'}</Tag>
            <span>{scene.frames.length} 张截图</span>
            <span>{scene.elements.length} 个识别物</span>
            <span>{scene.steps.length} 个步骤</span>
            {profileId === REAL_PROFILE && <Tag color="blue">真机 profile</Tag>}
          </div>
        )}
      </div>

      <main className="workbench-grid">
        <SceneSidebar />
        <FrameColumn />
        <AnnotationCanvas />
        <RightPanel />
      </main>

      {flowOpen && <FlowEditor />}
    </div>
  );
}

export default function App() {
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#65c6ad',
          colorInfo: '#65c6ad',
          colorBgBase: '#0c1418',
          colorBgContainer: '#142128',
          colorBgElevated: '#1a2a32',
          colorBorder: '#2b3e47',
          colorBorderSecondary: '#22333c',
          colorText: '#e7eff1',
          colorTextSecondary: '#91a6af',
          borderRadius: 9,
          controlHeight: 32,
          fontSize: 14,
          fontFamily: '"Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif',
        },
        components: {
          Button: { primaryShadow: 'none', fontWeight: 600 },
          Tabs: { horizontalItemPadding: '12px 14px' },
          Modal: { headerBg: '#1a2a32', contentBg: '#142128' },
        },
      }}
    >
      <AntApp>
        <WorkbenchShell />
      </AntApp>
    </ConfigProvider>
  );
}
