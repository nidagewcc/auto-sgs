import { useMemo, useState } from 'react';
import { App as AntApp, Button, Checkbox, Dropdown, Form, Input, InputNumber, Modal, Select } from 'antd';
import { useWorkbench } from '../store';
import { createId } from '../data/sample';
import type { Consumes, Scene, SectionId } from '../types';

interface SceneFormValues {
  name: string;
  sectionId: SectionId;
  schedule: 'repeat' | 'daily';
  tier: 'A' | 'B';
  order: number;
  entryDesc: string;
  onFail: 'skipAndLog' | 'abort';
  stamina: boolean;
  energy: boolean;
  sycee: boolean;
  fodder: boolean;
}

interface DialogState {
  mode: 'create' | 'edit' | 'copy';
  sceneId?: string;
}

const chineseName = {
  validator: async (_: unknown, value: string) => {
    if (!value || !/[㐀-鿿]/.test(value)) throw new Error('名称需包含中文');
  },
};

function SceneDialog({ state, onClose }: { state: DialogState; onClose: () => void }) {
  const project = useWorkbench((s) => s.project);
  const currentSectionId = useWorkbench((s) => s.sectionId);
  const mutate = useWorkbench((s) => s.mutate);
  const selectScene = useWorkbench((s) => s.selectScene);
  const [form] = Form.useForm<SceneFormValues>();

  const source = useMemo(() => {
    if (!state.sceneId) return null;
    for (const section of project.sections) {
      const scene = section.scenes.find((item) => item.id === state.sceneId);
      if (scene) return { section, scene };
    }
    return null;
  }, [project.sections, state.sceneId]);

  const initial: SceneFormValues = source ? {
    name: state.mode === 'copy' ? `${source.scene.name}（副本）` : source.scene.name,
    sectionId: source.section.id,
    schedule: source.scene.schedule,
    tier: source.scene.tier,
    order: source.scene.order + (state.mode === 'copy' ? 10 : 0),
    entryDesc: source.scene.entry.desc,
    onFail: source.scene.onFail,
    stamina: source.scene.consumes.stamina,
    energy: source.scene.consumes.energy,
    sycee: source.scene.consumes.sycee,
    fodder: source.scene.consumes.fodder,
  } : {
    name: '',
    sectionId: currentSectionId,
    schedule: 'repeat',
    tier: 'B',
    order: Math.max(0, ...project.sections.find((s) => s.id === currentSectionId)?.scenes.map((s) => s.order) ?? [0]) + 10,
    entryDesc: '主城起始',
    onFail: 'skipAndLog',
    stamina: false,
    energy: false,
    sycee: false,
    fodder: false,
  };

  const submit = async () => {
    const values = await form.validateFields();
    const consumes: Consumes = {
      stamina: !!values.stamina,
      energy: !!values.energy,
      sycee: !!values.sycee,
      fodder: !!values.fodder,
      jadeOrPay: false,
    };
    let newSceneId = state.sceneId;
    let targetSectionId = values.sectionId;

    mutate((draft) => {
      const targetSection = draft.sections.find((section) => section.id === values.sectionId)!;
      if (state.mode === 'edit' && source) {
        const oldSection = draft.sections.find((section) => section.id === source.section.id)!;
        const sceneIndex = oldSection.scenes.findIndex((item) => item.id === source.scene.id);
        if (sceneIndex < 0) return;
        const scene = oldSection.scenes[sceneIndex];
        scene.name = values.name.trim();
        scene.schedule = values.schedule;
        scene.tier = values.tier;
        scene.order = values.order;
        scene.entry.desc = values.entryDesc.trim() || '主城起始';
        scene.onFail = values.onFail;
        scene.consumes = consumes;
        if (oldSection.id !== targetSection.id) {
          oldSection.scenes.splice(sceneIndex, 1);
          targetSection.scenes.push(scene);
        }
      } else {
        const base = state.mode === 'copy' && source ? JSON.parse(JSON.stringify(source.scene)) : {
          id: createId('scene'),
          description: '',
          frames: [],
          elements: [],
          steps: [],
          flowLayout: undefined,
        };
        const scene: Scene = {
          ...base,
          id: createId('scene'),
          name: values.name.trim(),
          schedule: values.schedule,
          tier: values.tier,
          order: values.order,
          entry: { from: 'home', desc: values.entryDesc.trim() || '主城起始' },
          onFail: values.onFail,
          consumes,
        };
        if (state.mode === 'copy') {
          const frameIds = new Map(scene.frames.map((frame) => [frame.id, createId('frame')]));
          scene.frames.forEach((frame) => { frame.id = frameIds.get(frame.id)!; });
          scene.elements.forEach((element) => {
            Object.values(element.bindings).forEach((binding) => {
              if (binding?.frameId && frameIds.has(binding.frameId)) {
                binding.frameId = frameIds.get(binding.frameId)!;
              }
            });
          });
        }
        newSceneId = scene.id;
        targetSectionId = targetSection.id;
        targetSection.scenes.push(scene);
      }
    });
    selectScene(targetSectionId, newSceneId ?? null);
    onClose();
  };

  return (
    <Modal
      open
      title={state.mode === 'edit' ? '编辑场景' : state.mode === 'copy' ? '复制场景' : '新建场景'}
      okText={state.mode === 'edit' ? '保存' : '创建'}
      cancelText="取消"
      onOk={() => void submit()}
      onCancel={onClose}
      width={620}
    >
      <Form form={form} layout="vertical" initialValues={initial} className="scene-form">
        <Form.Item name="name" label="场景名称" rules={[{ required: true, message: '请输入名称' }, chineseName]}>
          <Input autoFocus maxLength={40} />
        </Form.Item>
        <div className="form-grid two">
          <Form.Item name="sectionId" label="所属板块">
            <Select options={project.sections.map((section) => ({ value: section.id, label: section.name }))} />
          </Form.Item>
          <Form.Item name="schedule" label="执行频率">
            <Select options={[{ value: 'repeat', label: '可重复执行' }, { value: 'daily', label: '每天一次' }]} />
          </Form.Item>
          <Form.Item name="tier" label="默认档位">
            <Select options={[{ value: 'A', label: 'A 档 · 资源相关' }, { value: 'B', label: 'B 档 · 日常白嫖' }]} />
          </Form.Item>
          <Form.Item name="order" label="排序权重" rules={[{ required: true }]}>
            <InputNumber style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="entryDesc" label="入口描述">
            <Input />
          </Form.Item>
          <Form.Item name="onFail" label="失败策略">
            <Select options={[{ value: 'skipAndLog', label: '失败：跳过记录' }, { value: 'abort', label: '失败：中止' }]} />
          </Form.Item>
        </div>
        <div className="consumes-box">
          <strong>资源消耗声明</strong>
          <div className="consumes-grid">
            <Form.Item name="stamina" valuePropName="checked" label={null}><Checkbox>体力</Checkbox></Form.Item>
            <Form.Item name="energy" valuePropName="checked" label={null}><Checkbox>精力</Checkbox></Form.Item>
            <Form.Item name="sycee" valuePropName="checked" label={null}><Checkbox>元宝</Checkbox></Form.Item>
            <Form.Item name="fodder" valuePropName="checked" label={null}><Checkbox>粮草</Checkbox></Form.Item>
          </div>
          <p>玉璧 / 充值：永久禁止，不可解锁。</p>
        </div>
      </Form>
    </Modal>
  );
}

export function SceneSidebar() {
  const { modal } = AntApp.useApp();
  const project = useWorkbench((s) => s.project);
  const sectionId = useWorkbench((s) => s.sectionId);
  const sceneId = useWorkbench((s) => s.sceneId);
  const selectScene = useWorkbench((s) => s.selectScene);
  const mutate = useWorkbench((s) => s.mutate);
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const section = project.sections.find((item) => item.id === sectionId);
  const scenes = useMemo(() => (section?.scenes ?? []).slice().sort((a, b) => a.order - b.order), [section]);

  const removeScene = (id: string, name: string) => {
    modal.confirm({
      title: `删除场景“${name}”？`,
      content: '截图、识别物和步骤会一并从当前新版工作台删除。已经导出的工程包不受影响。',
      okText: '删除场景',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        const remaining = scenes.filter((scene) => scene.id !== id);
        mutate((draft) => {
          const target = draft.sections.find((item) => item.id === sectionId);
          if (target) target.scenes = target.scenes.filter((scene) => scene.id !== id);
        });
        if (sceneId === id) selectScene(sectionId, remaining[0]?.id ?? null);
      },
    });
  };

  return (
    <aside className="scene-sidebar">
      <div className="sidebar-heading">
        <div><span>场景</span><small>{scenes.length}</small></div>
        <Button size="small" type="primary" onClick={() => setDialog({ mode: 'create' })}>＋ 新建</Button>
      </div>
      <div className="scene-list">
        {scenes.map((scene) => (
          <div key={scene.id} className={`scene-row ${scene.id === sceneId ? 'active' : ''}`}>
            <button type="button" className="scene-select" onClick={() => selectScene(sectionId, scene.id)}>
              <strong>{scene.name}</strong>
              <small>{scene.schedule === 'daily' ? '每天一次' : '可重复执行'} · {scene.steps.length} 步</small>
            </button>
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'edit', label: '编辑' },
                  { key: 'copy', label: '复制' },
                  { type: 'divider' },
                  { key: 'delete', label: '删除', danger: true },
                ],
                onClick: ({ key }) => {
                  if (key === 'edit' || key === 'copy') setDialog({ mode: key, sceneId: scene.id });
                  if (key === 'delete') removeScene(scene.id, scene.name);
                },
              }}
            >
              <button type="button" className="scene-more" aria-label={`${scene.name} 更多操作`}>⋯</button>
            </Dropdown>
          </div>
        ))}
        {!scenes.length && <div className="sidebar-empty">这个板块还没有场景</div>}
      </div>
      {dialog && <SceneDialog state={dialog} onClose={() => setDialog(null)} />}
    </aside>
  );
}
