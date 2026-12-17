import { useEffect, useState } from 'react';
import { App as AntApp, Button, InputNumber, Select } from 'antd';
import { createId } from '../data/sample';
import {
  flowUnits,
  makeStep,
  moveFlowUnit,
  nodeId,
  type FlowUnit,
} from '../flow/model';
import { useWorkbench } from '../store';
import { stepKind, stepRef, type RecipeStep, type Scene, type WorkbenchElement } from '../types';

const kindNames = { waitImage: '等待画面出现', tapImage: '识别后点击', waitMs: '固定等待' } as const;

interface FlowStepsEditorProps {
  scene: Scene;
  templates: WorkbenchElement[];
}

export function FlowStepsEditor({ scene, templates }: FlowStepsEditorProps) {
  const { modal } = AntApp.useApp();
  const sectionId = useWorkbench((state) => state.sectionId);
  const sceneId = useWorkbench((state) => state.sceneId);
  const mutate = useWorkbench((state) => state.mutate);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [newRef, setNewRef] = useState('');
  const units = flowUnits(scene.steps);
  const atLimit = scene.steps.length >= 20;
  const pairWouldExceed = scene.steps.length + 2 > 20;

  useEffect(() => {
    setExpandedId(null);
    setNewRef('');
  }, [scene.id]);

  useEffect(() => {
    if (newRef && !templates.some((item) => item.ref === newRef)) setNewRef('');
  }, [templates, newRef]);

  const commit = (steps: RecipeStep[], rearrange = true) => {
    mutate((draft) => {
      const target = draft.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
      if (!target) return;
      target.steps = steps;
      if (rearrange) target.flowLayout = { version: 2, positions: {} };
    });
  };

  const updateUnit = (unit: FlowUnit, updater: (step: RecipeStep) => void) => {
    const ids = new Set(unit.steps.map((step) => step.id));
    mutate((draft) => {
      const target = draft.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
      if (!target) return;
      target.steps.forEach((step) => { if (ids.has(step.id)) updater(step); });
    });
  };

  const move = (unit: FlowUnit, direction: -1 | 1) => {
    const index = units.indexOf(unit);
    if (index < 0) return;
    commit(moveFlowUnit(scene.steps, units, index, direction));
  };

  const duplicate = (unit: FlowUnit) => {
    const copies = unit.steps.map((step) => {
      const copy: RecipeStep = JSON.parse(JSON.stringify(step));
      copy.id = createId('step');
      return copy;
    });
    const next = scene.steps.slice();
    next.splice(unit.firstIndex + unit.steps.length, 0, ...copies);
    commit(next);
    setExpandedId(nodeId(copies[0].id));
  };

  const remove = (unit: FlowUnit) => {
    const ids = new Set(unit.steps.map((step) => step.id));
    modal.confirm({
      title: unit.pair ? '删除这个“等待并点击”动作？' : '删除这个动作？',
      content: '识别物和截图会保留，后续动作会自动前移。',
      okText: '删除动作',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        commit(scene.steps.filter((step) => !ids.has(step.id)));
        setExpandedId(null);
      },
    });
  };

  const addPair = () => {
    if (!newRef || pairWouldExceed) return;
    const wait = makeStep('waitImage', createId('step'), scene.tier);
    const tap = makeStep('tapImage', createId('step'), scene.tier);
    if (wait.type === 'waitImage') wait.ref = newRef;
    if (tap.type === 'tap') tap.target.ref = newRef;
    commit([...scene.steps, wait, tap]);
    setExpandedId(nodeId(wait.id));
  };

  const addWait = () => {
    if (atLimit) return;
    const wait = makeStep('waitMs', createId('step'), scene.tier);
    commit([...scene.steps, wait]);
    setExpandedId(nodeId(wait.id));
  };

  const labelFor = (ref: string) => templates.find((item) => item.ref === ref)?.label ?? '未选择参考图';

  return (
    <div className="flow-steps-editor">
      <div className="step-preview-list">
        {units.map((unit, index) => {
          const first = unit.steps[0];
          const wait = unit.steps.find((step) => step.type === 'waitImage');
          const ref = stepRef(first);
          const missing = unit.steps.some((step) => step.type !== 'waitMs'
            && !templates.some((item) => item.ref === stepRef(step)));
          const title = unit.pair ? '等待并点击' : kindNames[stepKind(first)];
          const detail = first.type === 'waitMs'
            ? `${first.ms / 1000} 秒`
            : `${labelFor(ref)}${wait ? ` · 最长 ${wait.timeoutMs / 1000} 秒` : ''}`;
          const expanded = expandedId === unit.nodeId;
          return (
            <div key={unit.nodeId} className={`flow-step-row${expanded ? ' expanded' : ''}${missing ? ' missing' : ''}`}>
              <button type="button" className="flow-step-main" onClick={() => setExpandedId(expanded ? null : unit.nodeId)}>
                <i>{index + 1}</i>
                <span>
                  <strong>{title}</strong>
                  <small>{detail}</small>
                </span>
                {missing ? <em>待检查</em> : <em className="flow-step-chevron">{expanded ? '收起' : '编辑'}</em>}
              </button>

              {expanded && (
                <div className="flow-step-properties">
                  <div className="flow-step-order">
                    <Button size="small" disabled={index === 0} onClick={() => move(unit, -1)}>↑ 上移</Button>
                    <Button size="small" disabled={index === units.length - 1} onClick={() => move(unit, 1)}>↓ 下移</Button>
                    <Button size="small" onClick={() => duplicate(unit)}>复制</Button>
                  </div>

                  {unit.steps.some((step) => step.type !== 'waitMs') && (
                    <label className="flow-field">
                      <span>识别目标</span>
                      <Select
                        showSearch
                        value={ref || undefined}
                        placeholder="选择参考图"
                        options={templates.map((item) => ({ value: item.ref, label: item.label }))}
                        optionFilterProp="label"
                        onChange={(value) => updateUnit(unit, (step) => {
                          if (step.type === 'waitImage') step.ref = value;
                          if (step.type === 'tap') step.target.ref = value;
                        })}
                      />
                    </label>
                  )}

                  {wait?.type === 'waitImage' && (
                    <div className="flow-step-number-grid">
                      <label className="flow-field">
                        <span>最长等待（秒）</span>
                        <InputNumber
                          min={0.1}
                          max={60}
                          step={0.1}
                          value={wait.timeoutMs / 1000}
                          onChange={(value) => {
                            if (typeof value !== 'number' || value < 0.1 || value > 60) return;
                            updateUnit(unit, (step) => {
                              if (step.type === 'waitImage') step.timeoutMs = Math.round(value * 1000);
                            });
                          }}
                        />
                      </label>
                      <label className="flow-field">
                        <span>匹配阈值</span>
                        <InputNumber
                          min={0.01}
                          max={1}
                          step={0.01}
                          value={wait.threshold}
                          onChange={(value) => {
                            if (typeof value !== 'number' || value <= 0 || value > 1) return;
                            updateUnit(unit, (step) => {
                              if (step.type === 'waitImage') step.threshold = value;
                            });
                          }}
                        />
                      </label>
                    </div>
                  )}

                  {first.type === 'waitMs' && (
                    <label className="flow-field">
                      <span>固定等待（秒）</span>
                      <InputNumber
                        min={0}
                        max={60}
                        step={0.1}
                        value={first.ms / 1000}
                        onChange={(value) => {
                          if (typeof value !== 'number' || value < 0 || value > 60) return;
                          updateUnit(unit, (step) => {
                            if (step.type === 'waitMs') step.ms = Math.round(value * 1000);
                          });
                        }}
                      />
                    </label>
                  )}

                  {unit.pair && <p className="flow-step-hint">目标会同时用于等待和点击；超时与阈值只作用于等待。</p>}
                  <Button danger size="small" block onClick={() => remove(unit)}>删除此动作</Button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flow-list-add">
        <label className="flow-field">
          <span>在末尾添加动作</span>
          <Select
            showSearch
            value={newRef || undefined}
            placeholder="选择截图中的参考图…"
            options={templates.map((item) => ({ value: item.ref, label: item.label }))}
            optionFilterProp="label"
            onChange={setNewRef}
          />
        </label>
        <div className="flow-list-add-buttons">
          <Button type="primary" size="small" disabled={!newRef || pairWouldExceed} onClick={addPair}>＋ 等待并点击</Button>
          <Button size="small" disabled={atLimit} onClick={addWait}>＋ 固定等待</Button>
        </div>
        <small>底层步骤 {scene.steps.length}/20{pairWouldExceed && newRef ? '；再加一组等待并点击会超过上限' : ''}</small>
      </div>
    </div>
  );
}
