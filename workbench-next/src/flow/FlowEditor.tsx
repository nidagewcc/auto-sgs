import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useViewport,
  type Connection,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { App as AntApp, Button, Collapse, Input, InputNumber, Select } from 'antd';
import { useWorkbench } from '../store';
import type { DeviceProfile, RecipeStep, Scene, StepKind, WorkbenchElement } from '../types';
import { EMU_PROFILE, stepKind, stepRef } from '../types';
import {
  END,
  START,
  defaultPositions,
  nodeId,
  profileFrame,
  reorderSteps,
  validateSteps,
} from './model';
import { FlowNodeCard, type FlowNode, type FlowNodeData } from './FlowNode';
import { SequenceEdge, type SequenceEdge as SequenceEdgeType } from './SequenceEdge';
import { createId } from '../data/sample';

const nodeTypes = { flow: FlowNodeCard };
const edgeTypes = { sequence: SequenceEdge };

const kindNames: Record<StepKind, string> = {
  waitImage: '等待画面出现',
  tapImage: '识别后点击',
  waitMs: '固定等待',
};

function trim(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function ZoomLabel() {
  const { zoom } = useViewport();
  return <span className="flow-zoom-value">{Math.round(zoom * 100)}%</span>;
}

interface NumberPropertyProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onCommit: (value: number) => boolean;
}

function NumberProperty({ value, min, max, step = 1, onCommit }: NumberPropertyProps) {
  const [draft, setDraft] = useState<number | null>(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft === null || !Number.isFinite(draft) || draft < min || draft > max) {
      setDraft(value);
      return;
    }
    if (!onCommit(draft)) setDraft(value);
  };
  return (
    <InputNumber
      value={draft}
      min={min}
      max={max}
      step={step}
      style={{ width: '100%' }}
      onChange={setDraft}
      onBlur={commit}
      onPressEnter={(event) => {
        event.currentTarget.blur();
      }}
    />
  );
}

function FlowWorkspace() {
  const { modal } = AntApp.useApp();
  const project = useWorkbench((state) => state.project);
  const sectionId = useWorkbench((state) => state.sectionId);
  const sceneId = useWorkbench((state) => state.sceneId);
  const profileId = useWorkbench((state) => state.profileId);
  const setFlowOpen = useWorkbench((state) => state.setFlowOpen);
  const mutate = useWorkbench((state) => state.mutate);

  const scene = useMemo(() => project.sections
    .find((section) => section.id === sectionId)?.scenes
    .find((item) => item.id === sceneId) ?? null, [project.sections, sectionId, sceneId]);

  const [quickRef, setQuickRef] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeIndex, setSelectedEdgeIndex] = useState<number | null>(null);
  const [status, setStatus] = useState('主链已载入；点击节点编辑，点击连线中的 ＋ 插入动作');
  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState<FlowNode>([]);
  const [flowEdges, setFlowEdges, onEdgesChange] = useEdgesState<SequenceEdgeType>([]);
  const { fitView, zoomIn, zoomOut, zoomTo } = useReactFlow();

  const templates = useMemo(() => {
    if (!scene) return [];
    const frameIds = new Set(scene.frames
      .filter((frame) => frame.profile === profileId)
      .map((frame) => frame.id));
    return scene.elements.filter((element) => {
      if (element.kind !== 'template') return false;
      const binding = element.bindings[profileId];
      return !!binding && frameIds.has(binding.frameId);
    });
  }, [scene, profileId]);

  useEffect(() => {
    if (quickRef && !templates.some((element) => element.ref === quickRef)) setQuickRef('');
  }, [templates, quickRef]);

  const issues = useMemo(() => scene ? validateSteps(scene.steps, templates) : [], [scene, templates]);
  const issueSteps = useMemo(() => new Set(issues.map((issue) => issue.stepId).filter(Boolean)), [issues]);

  const editScene = useCallback((editor: (draft: Scene) => void) => {
    mutate((draft) => {
      const target = draft.sections.find((section) => section.id === sectionId)?.scenes
        .find((item) => item.id === sceneId);
      if (target) editor(target);
    });
  }, [mutate, sectionId, sceneId]);

  const commitSteps = useCallback((steps: RecipeStep[]) => {
    editScene((draft) => {
      draft.steps = steps;
      draft.flowLayout = { version: 1, positions: defaultPositions(steps) };
    });
  }, [editScene]);

  const handleInsertEdge = useCallback((index: number) => {
    setSelectedNodeId(null);
    setSelectedEdgeIndex(index);
    setStatus(`准备在第 ${index + 1} 个连接位置插入动作`);
  }, []);

  const nodeData = useCallback((kind: FlowNodeData['kind'], step?: RecipeStep): FlowNodeData => {
    if (kind === 'start') {
      return { kind, kindLabel: '开始', title: '进入场景', detail: '' };
    }
    if (kind === 'end') {
      return { kind, kindLabel: '完成', title: '流程结束', detail: '' };
    }
    if (!step) return { kind, kindLabel: kindNames[kind], title: '未知动作', detail: '' };
    if (step.type === 'waitMs') {
      return {
        kind,
        kindLabel: kindNames[kind],
        title: `${(step.ms / 1000).toFixed(step.ms % 1000 ? 1 : 0)} 秒`,
        detail: step.note || '固定等待，不识别画面',
        hasIssue: issueSteps.has(step.id),
      };
    }
    const element = scene?.elements.find((item) => item.ref === stepRef(step));
    const frame = profileFrame(element, scene?.frames ?? [], profileId);
    const missing = !element || !frame;
    const detail = step.note || (step.type === 'waitImage'
      ? `找到后继续 · 最长 ${step.timeoutMs / 1000} 秒`
      : '识别成功后点击模板中心');
    return {
      kind,
      kindLabel: kindNames[kind],
      title: element ? trim(element.label, 18) : '请选择参考图',
      detail: trim(detail, 26),
      frameName: frame?.name,
      thumb: frame?.dataUrl,
      missing,
      hasIssue: issueSteps.has(step.id),
    };
  }, [scene, profileId, issueSteps]);

  const derivedNodes = useMemo<FlowNode[]>(() => {
    if (!scene) return [];
    const positions = { ...defaultPositions(scene.steps), ...scene.flowLayout?.positions };
    const ids = [START, ...scene.steps.map((step) => nodeId(step.id)), END];
    return ids.map((id, index) => {
      const step = index > 0 && index <= scene.steps.length ? scene.steps[index - 1] : undefined;
      const kind: FlowNodeData['kind'] = id === START ? 'start' : id === END ? 'end' : stepKind(step!);
      return {
        id,
        type: 'flow',
        position: positions[id] ?? { x: 10, y: 120 + index * 150 },
        data: nodeData(kind, step),
        selected: selectedNodeId === id,
        draggable: true,
      };
    });
  }, [scene, selectedNodeId, nodeData]);

  const derivedEdges = useMemo<SequenceEdgeType[]>(() => {
    if (!scene) return [];
    const ids = [START, ...scene.steps.map((step) => nodeId(step.id)), END];
    return ids.slice(1).map((target, index) => {
      const source = ids[index];
      return {
        id: `${source}->${target}`,
        source,
        target,
        type: 'sequence',
        data: { index, onInsert: handleInsertEdge },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#526b75', width: 16, height: 16 },
      };
    });
  }, [scene, handleInsertEdge]);

  useEffect(() => setFlowNodes(derivedNodes), [derivedNodes, setFlowNodes]);
  useEffect(() => setFlowEdges(derivedEdges), [derivedEdges, setFlowEdges]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.18, maxZoom: 0.9, duration: 220 });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [scene?.steps.length, fitView]);

  if (!scene) {
    return <div className="flow-fullscreen"><div className="flow-missing-scene">请先选择一个场景。</div></div>;
  }

  const selectedStep = selectedNodeId?.startsWith('step:')
    ? scene.steps.find((step) => nodeId(step.id) === selectedNodeId) ?? null
    : null;
  const selectedIndex = selectedStep ? scene.steps.indexOf(selectedStep) : -1;

  const addSteps = (kinds: StepKind[], index?: number) => {
    if (kinds.some((kind) => kind !== 'waitMs') && !quickRef) {
      setStatus('请先在左侧选择参考图识别物');
      return;
    }
    const insertAt = index ?? scene.steps.length;
    const created = kinds.map((kind) => {
      const step = makeStepForScene(kind, scene.tier);
      if (step.type === 'waitImage') step.ref = quickRef;
      if (step.type === 'tap') step.target.ref = quickRef;
      return step;
    });
    const next = scene.steps.slice();
    next.splice(insertAt, 0, ...created);
    commitSteps(next);
    setSelectedEdgeIndex(null);
    setSelectedNodeId(nodeId(created[0].id));
    setStatus(kinds.length === 2 ? '已生成“等待画面出现 → 识别后点击”' : `已添加“${kindNames[kinds[0]]}”`);
  };

  const deleteStep = (step: RecipeStep) => {
    modal.confirm({
      title: '删除这个动作节点？',
      content: '前后节点会自动连接，截图和识别物不会删除。',
      okText: '删除节点',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        commitSteps(scene.steps.filter((item) => item.id !== step.id));
        setSelectedNodeId(null);
        setStatus('节点已删除，前后节点已自动连接');
      },
    });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' || /INPUT|TEXTAREA|SELECT/.test((event.target as HTMLElement).tagName)) return;
      if (!selectedNodeId?.startsWith('step:')) return;
      const step = scene.steps.find((item) => nodeId(item.id) === selectedNodeId);
      if (step) {
        event.preventDefault();
        deleteStep(step);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const moveStep = (step: RecipeStep, direction: -1 | 1) => {
    const index = scene.steps.indexOf(step);
    const target = index + direction;
    if (target < 0 || target >= scene.steps.length) return;
    const next = scene.steps.slice();
    [next[index], next[target]] = [next[target], next[index]];
    commitSteps(next);
    setSelectedNodeId(nodeId(step.id));
    setStatus('执行顺序已调整');
  };

  const duplicateStep = (step: RecipeStep) => {
    const copy: RecipeStep = JSON.parse(JSON.stringify(step));
    copy.id = createId('step');
    const index = scene.steps.indexOf(step);
    const next = scene.steps.slice();
    next.splice(index + 1, 0, copy);
    commitSteps(next);
    setSelectedNodeId(nodeId(copy.id));
  };

  const updateStep = (stepId: string, updater: (step: RecipeStep) => void) => {
    editScene((draft) => {
      const target = draft.steps.find((item) => item.id === stepId);
      if (target) updater(target);
    });
  };

  const handleConnect = (connection: Connection) => {
    if (!connection.source || !connection.target) return;
    try {
      const next = reorderSteps(scene.steps, connection.source, connection.target);
      commitSteps(next);
      setStatus('已按新连线调整执行顺序');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : '这条连线不能改变顺序');
    }
  };

  const arrange = () => {
    editScene((draft) => {
      draft.flowLayout = { version: 1, positions: defaultPositions(draft.steps) };
    });
    setStatus('已按执行顺序整理节点位置');
    window.setTimeout(() => void fitView({ padding: 0.18, maxZoom: 0.9 }), 30);
  };

  const removeEmptyNodes = () => {
    const empty = scene.steps.filter((step) => step.type !== 'waitMs' && !stepRef(step));
    if (!empty.length) return;
    modal.confirm({
      title: `删除 ${empty.length} 个未选择参考图的节点？`,
      content: '其他步骤、截图和识别物都会保留。',
      okText: '删除空引用节点',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        commitSteps(scene.steps.filter((step) => !empty.includes(step)));
        setSelectedNodeId(null);
        setStatus(`已删除 ${empty.length} 个空引用节点`);
      },
    });
  };

  const selectedRouteName = (id: string): string => {
    if (id === START) return '开始';
    if (id === END) return '完成';
    const step = scene.steps.find((item) => nodeId(item.id) === id);
    if (!step) return '未知节点';
    const element = scene.elements.find((item) => item.ref === stepRef(step));
    return `${kindNames[stepKind(step)]} · ${element?.label ?? '未选择参考图'}`;
  };

  const sourceId = selectedEdgeIndex === 0 ? START : selectedEdgeIndex !== null
    ? nodeId(scene.steps[selectedEdgeIndex - 1]?.id ?? '')
    : '';
  const targetId = selectedEdgeIndex === scene.steps.length ? END : selectedEdgeIndex !== null
    ? nodeId(scene.steps[selectedEdgeIndex]?.id ?? '')
    : '';

  return (
    <div className="flow-fullscreen">
      <header className="flow-topbar">
        <div className="flow-brand-mark">⌁</div>
        <div className="flow-title-copy">
          <span>流程编辑器 2.0</span>
          <strong>{scene.name} · 节点流程</strong>
        </div>
        <div className="flow-topbar-right">
          <span className="flow-autosave">顺序主链 · 自动保存</span>
          <Button onClick={arrange}>整理</Button>
          <Button type="primary" onClick={() => setFlowOpen(false)}>× 关闭</Button>
        </div>
      </header>

      <div className="flow-body">
        <aside className="flow-palette">
          <div className="flow-panel-title"><h2>从参考图生成</h2><span>最快</span></div>
          <p>选一个识别物，一次生成“等待 → 点击”。</p>
          <Select
            showSearch
            value={quickRef || undefined}
            placeholder="选择截图中的参考图…"
            options={templates.map((element) => {
              const frame = profileFrame(element, scene.frames, profileId);
              return { value: element.ref, label: `${element.label}${frame ? ` · ${frame.name}` : ''}` };
            })}
            onChange={(value) => setQuickRef(value)}
            style={{ width: '100%' }}
            optionFilterProp="label"
          />
          <Button type="primary" block disabled={!quickRef} onClick={() => addSteps(['waitImage', 'tapImage'])}>
            ＋ 等待并点击
          </Button>
          <div className="flow-palette-divider" />
          <div className="flow-panel-title"><h2>单个动作</h2><span>点击添加</span></div>
          <p>新动作接到完成节点前，或插入当前选中的连线。</p>
          <div className="flow-action-list">
            {(['waitImage', 'tapImage', 'waitMs'] as StepKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                className="flow-action-card"
                onClick={() => addSteps([kind], selectedEdgeIndex ?? undefined)}
                disabled={kind !== 'waitMs' && !quickRef}
              >
                <span className="flow-action-icon">{kind === 'waitImage' ? '⌖' : kind === 'tapImage' ? '↖' : '◷'}</span>
                <span><strong>{kindNames[kind]}</strong><small>{kind === 'waitImage' ? '识别到目标后继续' : kind === 'tapImage' ? '找到目标并点击中心' : '等待一段时间，不识别画面'}</small></span>
                <i>＋</i>
              </button>
            ))}
          </div>
          <Collapse
            ghost
            className="flow-help"
            items={[{
              key: 'help',
              label: '连线、排序与快捷键',
              children: (
                <div className="flow-help-copy">
                  <p>点击连线中的 ＋，可在该位置插入动作。</p>
                  <p>从节点底部圆点拖到另一节点顶部，可把目标动作移到来源之后。</p>
                  <p>空白处拖动平移，滚轮缩放；Delete 删除选中动作。</p>
                </div>
              ),
            }]}
          />
        </aside>

        <main className="flow-stage">
          <div className="flow-stage-toolbar">
            <div><strong>默认主链</strong><span>按连线顺序依次执行</span></div>
            <div className="flow-zoom-controls">
              <Button size="small" onClick={() => fitView({ padding: 0.18, maxZoom: 0.9 })}>适应</Button>
              <Button size="small" onClick={() => zoomTo(1)}>1:1</Button>
              <Button size="small" onClick={() => zoomOut({ duration: 120 })}>−</Button>
              <ZoomLabel />
              <Button size="small" onClick={() => zoomIn({ duration: 120 })}>＋</Button>
            </div>
          </div>
          <div className="flow-canvas">
            <ReactFlow
              nodes={flowNodes}
              edges={flowEdges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeClick={(_, node) => { setSelectedNodeId(node.id); setSelectedEdgeIndex(null); }}
              onEdgeClick={(_, edge) => {
                const index = edge.data?.index;
                if (typeof index === 'number') handleInsertEdge(index);
              }}
              onPaneClick={() => { setSelectedNodeId(null); setSelectedEdgeIndex(null); }}
              onConnect={handleConnect}
              isValidConnection={(connection) => connection.source !== END
                && connection.target !== START
                && connection.source !== connection.target}
              onNodeDragStop={(_, node) => {
                editScene((draft) => {
                  draft.flowLayout = draft.flowLayout ?? { version: 1, positions: defaultPositions(draft.steps) };
                  draft.flowLayout.positions[node.id] = { x: node.position.x, y: node.position.y };
                });
                setStatus('节点位置已保存；执行顺序仍由连线决定');
              }}
              deleteKeyCode={null}
              minZoom={0.25}
              maxZoom={1.75}
              panOnDrag={[0, 1]}
              zoomOnScroll
              fitView
              fitViewOptions={{ padding: 0.18, maxZoom: 0.9 }}
              proOptions={{ hideAttribution: false }}
            >
              <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="#2a3c45" />
            </ReactFlow>
          </div>
        </main>

        <aside className="flow-inspector">
          {selectedStep ? (
            <StepInspector
              key={selectedStep.id}
              step={selectedStep}
              index={selectedIndex}
              total={scene.steps.length}
              element={scene.elements.find((item) => item.ref === stepRef(selectedStep))}
              frame={profileFrame(scene.elements.find((item) => item.ref === stepRef(selectedStep)), scene.frames, profileId)}
              templates={templates}
              profileId={profileId}
              onMove={(direction) => moveStep(selectedStep, direction)}
              onDuplicate={() => duplicateStep(selectedStep)}
              onDelete={() => deleteStep(selectedStep)}
              onUpdate={(updater) => updateStep(selectedStep.id, updater)}
            />
          ) : selectedNodeId === START || selectedNodeId === END ? (
            <div className="flow-inspector-empty">
              <span>⌁</span>
              <h2>{selectedNodeId === START ? '开始节点' : '完成节点'}</h2>
              <p>{selectedNodeId === START ? '流程从这里开始，不能删除或作为连线终点。' : '所有动作完成后到达这里，不能删除或引出连线。'}</p>
            </div>
          ) : selectedEdgeIndex !== null ? (
            <div className="flow-edge-inspector">
              <span className="flow-kicker">在两步之间插入</span>
              <h2>选择要插入的动作</h2>
              <div className="flow-edge-route">{selectedRouteName(sourceId)}<br />↓<br />{selectedRouteName(targetId)}</div>
              <div className="flow-insert-buttons">
                {(['waitImage', 'tapImage', 'waitMs'] as StepKind[]).map((kind) => (
                  <Button key={kind} block disabled={kind !== 'waitMs' && !quickRef} onClick={() => addSteps([kind], selectedEdgeIndex)}>
                    ＋ {kindNames[kind]}
                  </Button>
                ))}
              </div>
              <p className="flow-inspector-hint">新节点会插入当前连线位置，后续步骤自动顺延。</p>
            </div>
          ) : (
            <div className="flow-overview">
              <span className="flow-kicker">流程概览</span>
              <h2>{scene.steps.length} 个动作节点</h2>
              <p>{issues.length ? `${issues.length} 项需要检查` : '步骤类型和引用检查通过'}</p>
              {issues.length > 0 && (
                <div className="flow-issues">
                  {issues.map((issue, index) => (
                    <button
                      key={`${issue.code}-${issue.stepId ?? index}`}
                      type="button"
                      onClick={() => {
                        if (issue.nodeId) setSelectedNodeId(issue.nodeId);
                      }}
                    >
                      <span>⚠</span>{issue.message}
                    </button>
                  ))}
                </div>
              )}
              {scene.steps.some((step) => step.type !== 'waitMs' && !stepRef(step)) && (
                <Button danger block onClick={removeEmptyNodes}>批量删除空引用节点</Button>
              )}
              <div className="flow-overview-tip">
                <strong>小提示</strong>
                <p>点击动作节点可修改参考图、等待时间和说明；节点位置不决定执行顺序，连线才决定。</p>
              </div>
            </div>
          )}
        </aside>
      </div>

      <footer className="flow-statusbar">
        <span>{status}</span>
        <span>滚轮缩放 · 空白拖动 · Delete 删除动作</span>
      </footer>
    </div>
  );
}

function makeStepForScene(kind: StepKind, tier: 'A' | 'B'): RecipeStep {
  const base = { id: createId('step'), note: '', tier, enabled: true, optional: false } as const;
  if (kind === 'waitImage') return { ...base, type: 'waitImage', ref: '', timeoutMs: 8000, threshold: 0.85 };
  if (kind === 'tapImage') return { ...base, type: 'tap', target: { kind: 'image', ref: '' } };
  return { ...base, type: 'waitMs', ms: 1000 };
}

interface StepInspectorProps {
  step: RecipeStep;
  index: number;
  total: number;
  element?: WorkbenchElement;
  frame?: { name: string; dataUrl: string };
  templates: WorkbenchElement[];
  profileId: DeviceProfile['id'];
  onMove: (direction: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onUpdate: (updater: (step: RecipeStep) => void) => void;
}

function StepInspector({
  step, index, total, element, frame, templates, profileId, onMove, onDuplicate, onDelete, onUpdate,
}: StepInspectorProps) {
  const kind = stepKind(step);
  return (
    <div className="step-inspector">
      <span className="flow-kicker">节点设置 · 第 {index + 1} 步</span>
      <h2>{kindNames[kind]}</h2>
      <div className="flow-order-buttons">
        <Button size="small" disabled={index === 0} onClick={() => onMove(-1)}>↑ 上移</Button>
        <Button size="small" disabled={index === total - 1} onClick={() => onMove(1)}>↓ 下移</Button>
        <Button size="small" onClick={onDuplicate}>复制</Button>
      </div>

      {kind !== 'waitMs' && (
        <label className="flow-field">
          <span>参考图识别物</span>
          <Select
            value={stepRef(step) || undefined}
            placeholder="请选择参考图"
            options={templates.map((item) => ({ value: item.ref, label: item.label }))}
            showSearch
            optionFilterProp="label"
            onChange={(ref) => onUpdate((draft) => {
              if (draft.type === 'waitImage') draft.ref = ref;
              if (draft.type === 'tap') draft.target.ref = ref;
            })}
          />
        </label>
      )}

      {element && frame && (
        <div className="flow-preview-card">
          {frame.dataUrl && <img src={frame.dataUrl} alt={`来源截图：${frame.name}`} />}
          <div><strong>{frame.name}</strong><span>{element.label} · {profileId === EMU_PROFILE ? '模拟器' : '真机'}绑定</span></div>
        </div>
      )}

      {step.type === 'waitMs' && (
        <label className="flow-field">
          <span>等待时长（秒）</span>
          <NumberProperty
            value={step.ms / 1000}
            min={0}
            max={60}
            step={0.1}
            onCommit={(seconds) => {
              onUpdate((draft) => { if (draft.type === 'waitMs') draft.ms = Math.round(seconds * 1000); });
              return true;
            }}
          />
        </label>
      )}

      {step.type === 'waitImage' && (
        <details className="flow-parameters" open>
          <summary>识别参数</summary>
          <label className="flow-field">
            <span>最长等待（秒）</span>
            <NumberProperty
              value={step.timeoutMs / 1000}
              min={0.1}
              max={60}
              step={0.1}
              onCommit={(seconds) => {
                onUpdate((draft) => { if (draft.type === 'waitImage') draft.timeoutMs = Math.round(seconds * 1000); });
                return true;
              }}
            />
          </label>
          <label className="flow-field">
            <span>匹配阈值</span>
            <NumberProperty
              value={step.threshold}
              min={0.01}
              max={1}
              step={0.01}
              onCommit={(threshold) => {
                onUpdate((draft) => { if (draft.type === 'waitImage') draft.threshold = threshold; });
                return true;
              }}
            />
          </label>
        </details>
      )}

      <label className="flow-field">
        <span>这一步在干嘛（可选）</span>
        <Input.TextArea
          key={step.note}
          defaultValue={step.note}
          rows={3}
          maxLength={120}
          placeholder="例如：等待邮件入口出现"
          onBlur={(event) => {
            const note = event.target.value.trim();
            if (note !== step.note) onUpdate((draft) => { draft.note = note; });
          }}
        />
      </label>

      <Button danger block onClick={onDelete}>删除此节点</Button>
      <p className="flow-inspector-hint">修改会自动保存；真实运行器仍会校验引用、参数和安全声明。</p>
    </div>
  );
}

export function FlowEditor() {
  return (
    <ReactFlowProvider>
      <FlowWorkspace />
    </ReactFlowProvider>
  );
}
