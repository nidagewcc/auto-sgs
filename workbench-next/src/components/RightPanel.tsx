import { useEffect, useMemo, useState } from 'react';
import { App as AntApp, Button, Input, InputNumber, Select, Tabs, Tag } from 'antd';
import { useWorkbench } from '../store';
import { flowUnits, validateSteps } from '../flow/model';
import { stepKind, stepRef, type WorkbenchElement } from '../types';
import { DevicePanel } from './DevicePanel';

const kindNames = { point: '取点', roi: '识别区域', template: '参考图', text: '文字识别' } as const;
const stepNames = { waitImage: '等待画面出现', tapImage: '识别后点击', waitMs: '固定等待' } as const;

function useScene() {
  const project = useWorkbench((s) => s.project);
  const sectionId = useWorkbench((s) => s.sectionId);
  const sceneId = useWorkbench((s) => s.sceneId);
  return project.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId) ?? null;
}

function FlowTab() {
  const scene = useScene();
  const profileId = useWorkbench((s) => s.profileId);
  const setFlowOpen = useWorkbench((s) => s.setFlowOpen);
  const mutate = useWorkbench((s) => s.mutate);
  const sectionId = useWorkbench((s) => s.sectionId);
  const sceneId = useWorkbench((s) => s.sceneId);
  const templates = useMemo(() => scene?.elements.filter((element) => {
    if (element.kind !== 'template') return false;
    const frameId = element.bindings[profileId]?.frameId;
    return !!frameId && scene.frames.some((frame) => frame.id === frameId && frame.profile === profileId);
  }) ?? [], [scene, profileId]);
  const issues = scene ? validateSteps(scene.steps, templates) : [];
  const units = scene ? flowUnits(scene.steps) : [];

  if (!scene) return <div className="panel-empty">请先选择场景</div>;
  return (
    <div className="right-tab-content">
      <div className="flow-summary-card">
        <span>顺序主链</span>
        <strong>{units.length} 个画布动作</strong>
        <p className={issues.length ? 'has-issues' : 'ok'}>
          {scene.steps.length === 0
            ? '还没有动作，打开画布开始生成。'
            : `${scene.steps.length} 个底层执行步骤 · ${issues.length ? `${issues.length} 项需要检查` : '引用检查通过'}`}
        </p>
        <Button type="primary" block onClick={() => setFlowOpen(true)}>打开节点画布</Button>
      </div>

      <label className="flow-field">
        <span>流程说明（大白话）</span>
        <Input.TextArea
          key={scene.id}
          defaultValue={scene.description}
          rows={4}
          placeholder="例如：进入邮件，领取后关闭窗口。"
          onBlur={(event) => {
            const description = event.target.value.trim();
            if (description === scene.description) return;
            mutate((draft) => {
              const target = draft.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
              if (target) target.description = description;
            });
          }}
        />
      </label>

      <label className="flow-field">
        <span>执行频率</span>
        <Select
          value={scene.schedule}
          style={{ width: '100%' }}
          options={[{ value: 'repeat', label: '可重复执行' }, { value: 'daily', label: '每天一次' }]}
          onChange={(schedule) => mutate((draft) => {
            const target = draft.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
            if (target) target.schedule = schedule;
          })}
        />
      </label>

      <div className="step-preview-list">
        <div className="panel-section-heading"><strong>动作顺序</strong><span>底层步骤 {scene.steps.length}/20</span></div>
        {units.map((unit, index) => {
          const step = unit.steps[0];
          const element = templates.find((item) => item.ref === stepRef(step));
          const missing = unit.steps.some((item) => item.type !== 'waitMs' && !templates.some((candidate) => candidate.ref === stepRef(item)));
          return (
            <button key={unit.nodeId} type="button" onClick={() => setFlowOpen(true)} className={missing ? 'missing' : ''}>
              <i>{index + 1}</i>
              <span>
                <strong>{unit.pair ? '等待并点击' : stepNames[stepKind(step)]}</strong>
                <small>{step.type === 'waitMs' ? `${step.ms / 1000} 秒` : element?.label ?? '未选择参考图'}</small>
              </span>
              {missing && <em>待检查</em>}
            </button>
          );
        })}
      </div>

      <div className="consumes-summary">
        <span>资源声明</span>
        <div>
          {(['stamina', 'energy', 'sycee', 'fodder'] as const).map((key) => (
            <Tag key={key} color={scene.consumes[key] ? 'gold' : 'default'}>
              {{ stamina: '体力', energy: '精力', sycee: '元宝', fodder: '粮草' }[key]}：{scene.consumes[key] ? '允许消耗' : '不消耗'}
            </Tag>
          ))}
        </div>
        <p>玉璧 / 充值：永久禁止</p>
      </div>
    </div>
  );
}

function ElementEditor({ element }: { element: WorkbenchElement }) {
  const { message, modal } = AntApp.useApp();
  const scene = useScene();
  const profileId = useWorkbench((s) => s.profileId);
  const mutate = useWorkbench((s) => s.mutate);
  const sectionId = useWorkbench((s) => s.sectionId);
  const sceneId = useWorkbench((s) => s.sceneId);
  const selectElement = useWorkbench((s) => s.selectElement);
  const [label, setLabel] = useState(element.label);
  const [text, setText] = useState(element.text ?? '');
  const binding = element.bindings[profileId];

  useEffect(() => { setLabel(element.label); setText(element.text ?? ''); }, [element.ref, element.label, element.text]);
  if (!scene || !binding) return null;

  const update = (updater: (target: WorkbenchElement) => void) => {
    mutate((draft) => {
      const targetScene = draft.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
      const target = targetScene?.elements.find((item) => item.ref === element.ref);
      if (target) updater(target);
    });
  };

  const remove = () => {
    modal.confirm({
      title: `删除识别物“${element.label}”？`,
      content: '引用它的步骤会保留，并在流程检查中提示重新选择。',
      okText: '删除识别物',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        mutate((draft) => {
          const targetScene = draft.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
          if (targetScene) targetScene.elements = targetScene.elements.filter((item) => item.ref !== element.ref);
        });
        selectElement(null);
      },
    });
  };

  return (
    <div className="element-editor">
      <div className="panel-section-heading"><strong>{kindNames[element.kind]}设置</strong><Tag color="green">当前端绑定</Tag></div>
      <label className="flow-field">
        <span>中文名称</span>
        <Input
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          onBlur={() => {
            const next = label.trim();
            if (!/[㐀-鿿]/.test(next)) { message.error('名称需包含中文'); setLabel(element.label); return; }
            if (next !== element.label) update((target) => { target.label = next; });
          }}
        />
      </label>
      {element.kind === 'text' && (
        <label className="flow-field">
          <span>期望文字</span>
          <Input
            value={text}
            onChange={(event) => setText(event.target.value)}
            onBlur={() => {
              update((target) => {
                target.text = text;
                const current = target.bindings[profileId];
                if (current) current.status = text.trim() ? 'bound' : 'draft';
              });
            }}
          />
        </label>
      )}
      {element.kind === 'template' && (
        <label className="flow-field">
          <span>匹配阈值</span>
          <InputNumber
            min={0.01}
            max={1}
            step={0.01}
            value={binding.threshold ?? 0.85}
            style={{ width: '100%' }}
            onChange={(value) => {
              if (value !== null && value > 0 && value <= 1) {
                update((target) => { const current = target.bindings[profileId]; if (current) current.threshold = value; });
              }
            }}
          />
        </label>
      )}
      <div className="element-coordinates">
        {binding.rect ? `区域：${binding.rect.join(', ')}` : `坐标：${binding.x}, ${binding.y}`}
      </div>
      <p className="panel-help">如需调整框选位置，请删除后重新框选；后续版本会支持直接拖动标注。</p>
      <Button danger block onClick={remove}>删除此识别物</Button>
    </div>
  );
}

function LibraryTab() {
  const scene = useScene();
  const profileId = useWorkbench((s) => s.profileId);
  const frameId = useWorkbench((s) => s.frameId);
  const selectedRef = useWorkbench((s) => s.selectedElementRef);
  const selectElement = useWorkbench((s) => s.selectElement);
  const selectFrame = useWorkbench((s) => s.selectFrame);
  const elements = scene?.elements.filter((element) => element.bindings[profileId]) ?? [];
  const selected = elements.find((element) => element.ref === selectedRef) ?? null;

  if (!scene) return <div className="panel-empty">请先选择场景</div>;
  return (
    <div className="right-tab-content">
      <div className="panel-section-heading"><strong>当前设备识别物</strong><span>{elements.length}</span></div>
      {!elements.length && <div className="panel-empty compact">在左侧截图画布上取点、框选区域或参考图。</div>}
      <div className="element-list">
        {elements.map((element) => {
          const binding = element.bindings[profileId]!;
          const frame = scene.frames.find((item) => item.id === binding.frameId);
          return (
            <button
              key={element.ref}
              type="button"
              className={`element-row kind-${element.kind} ${selectedRef === element.ref ? 'active' : ''}`}
              onClick={() => {
                selectElement(element.ref);
                if (frame) selectFrame(frame.id);
              }}
            >
              <i />
              <span><strong>{element.label}</strong><small>{kindNames[element.kind]} · {frame?.name ?? '截图已缺失'}</small></span>
              {binding.status === 'draft' && <em>待补全</em>}
            </button>
          );
        })}
      </div>
      {selected ? <ElementEditor element={selected} /> : frameId && <p className="panel-help">点击画布标注或上方列表，可修改名称、阈值和文字。</p>}
    </div>
  );
}

export function RightPanel() {
  const tab = useWorkbench((s) => s.rightTab);
  const setTab = useWorkbench((s) => s.setRightTab);
  const scene = useScene();
  const elementCount = useWorkbench((s) => s.project.sections
    .find((section) => section.id === s.sectionId)?.scenes
    .find((item) => item.id === s.sceneId)?.elements.length ?? 0);
  return (
    <aside className="right-panel">
      <Tabs
        activeKey={tab}
        onChange={(key) => setTab(key as typeof tab)}
        items={[
          { key: 'flow', label: '流程', children: <FlowTab /> },
          { key: 'library', label: `识别物 ${elementCount || ''}`, children: <LibraryTab /> },
          { key: 'device', label: '设备', children: <DevicePanel /> },
        ]}
      />
      {!scene && <div className="right-scene-warning">当前没有选中场景</div>}
    </aside>
  );
}
