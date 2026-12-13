import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Form, Input, Modal, Segmented } from 'antd';
import { useWorkbench } from '../store';
import { createId } from '../data/sample';
import type { Binding, ElementKind, WorkbenchElement } from '../types';

interface Point { x: number; y: number }
interface PendingElement {
  kind: ElementKind;
  x?: number;
  y?: number;
  rect?: [number, number, number, number];
}

const kindColors: Record<ElementKind, string> = {
  point: '#5fd6bf',
  roi: '#6aa8ff',
  template: '#e8b45f',
  text: '#d68fe8',
};

const kindNames: Record<ElementKind, string> = {
  point: '取点',
  roi: '识别区域',
  template: '参考图',
  text: '文字识别',
};

function ElementNameDialog({ pending, onClose }: { pending: PendingElement; onClose: () => void }) {
  const sectionId = useWorkbench((s) => s.sectionId);
  const sceneId = useWorkbench((s) => s.sceneId);
  const frameId = useWorkbench((s) => s.frameId);
  const profileId = useWorkbench((s) => s.profileId);
  const mutate = useWorkbench((s) => s.mutate);
  const selectElement = useWorkbench((s) => s.selectElement);
  const setRightTab = useWorkbench((s) => s.setRightTab);
  const [form] = Form.useForm<{ label: string }>();

  const submit = async () => {
    const { label } = await form.validateFields();
    const ref = createId(pending.kind);
    const binding: Binding = {
      frameId: frameId!,
      status: pending.kind === 'text' ? 'draft' : 'bound',
      ...(pending.rect ? { rect: pending.rect } : {}),
      ...(pending.x !== undefined && pending.y !== undefined ? { x: pending.x, y: pending.y } : {}),
      ...(pending.kind === 'template' ? { threshold: 0.85, filename: `${ref}.png` } : {}),
    };
    const element: WorkbenchElement = {
      ref,
      label: label.trim(),
      kind: pending.kind,
      text: pending.kind === 'text' ? '' : undefined,
      bindings: { [profileId]: binding },
    };
    mutate((draft) => {
      const scene = draft.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
      scene?.elements.push(element);
    });
    selectElement(ref);
    setRightTab('library');
    onClose();
  };

  return (
    <Modal open title={`新建${kindNames[pending.kind]}`} okText="创建识别物" cancelText="取消" onOk={() => void submit()} onCancel={onClose}>
      <Form form={form} layout="vertical">
        <Form.Item
          name="label"
          label="中文名称"
          rules={[
            { required: true, message: '请输入名称' },
            { validator: async (_, value: string) => { if (!/[㐀-鿿]/.test(value ?? '')) throw new Error('名称需包含中文'); } },
          ]}
        >
          <Input autoFocus maxLength={30} placeholder="例如：邮件入口、领取按钮" />
        </Form.Item>
      </Form>
    </Modal>
  );
}

export function AnnotationCanvas() {
  const project = useWorkbench((s) => s.project);
  const sectionId = useWorkbench((s) => s.sectionId);
  const sceneId = useWorkbench((s) => s.sceneId);
  const frameId = useWorkbench((s) => s.frameId);
  const profileId = useWorkbench((s) => s.profileId);
  const selectedRef = useWorkbench((s) => s.selectedElementRef);
  const selectElement = useWorkbench((s) => s.selectElement);
  const setRightTab = useWorkbench((s) => s.setRightTab);

  const scene = project.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
  const profile = project.profiles.find((item) => item.id === profileId)!;
  const frame = scene?.frames.find((item) => item.id === frameId && item.profile === profileId) ?? null;
  const [tool, setTool] = useState<ElementKind | 'select'>('template');
  const [zoom, setZoom] = useState(1);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [pointer, setPointer] = useState<Point | null>(null);
  const [drag, setDrag] = useState<{ start: Point; current: Point } | null>(null);
  const [pending, setPending] = useState<PendingElement | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      setViewport({ width: rect.width, height: rect.height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => { setZoom(1); setDrag(null); }, [frameId, profileId]);

  const elements = useMemo(() => (scene?.elements ?? []).filter((element) => element.bindings[profileId]?.frameId === frameId), [scene?.elements, profileId, frameId]);
  const baseScale = viewport.width > 0 && viewport.height > 0
    ? Math.min((viewport.width - 44) / profile.frame.width, (viewport.height - 86) / profile.frame.height)
    : 1;
  const displayWidth = profile.frame.width * baseScale * zoom;
  const displayHeight = profile.frame.height * baseScale * zoom;

  const eventPoint = (event: React.PointerEvent<SVGSVGElement>): Point | null => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const local = point.matrixTransform(matrix.inverse());
    if (local.x < 0 || local.y < 0 || local.x > profile.frame.width || local.y > profile.frame.height) return null;
    return { x: Math.round(local.x), y: Math.round(local.y) };
  };

  const hitTest = (point: Point): WorkbenchElement | undefined => elements.slice().reverse().find((element) => {
    const binding = element.bindings[profileId]!;
    const tolerance = 22 / Math.max(0.2, baseScale * zoom);
    if (element.kind === 'point' && binding.x !== undefined && binding.y !== undefined) {
      return Math.abs(point.x - binding.x) <= tolerance && Math.abs(point.y - binding.y) <= tolerance;
    }
    const rect = binding.rect;
    if (!rect) return false;
    return point.x >= rect[0] - tolerance && point.x <= rect[2] + tolerance
      && point.y >= rect[1] - tolerance && point.y <= rect[3] + tolerance;
  });

  const selectExisting = (element: WorkbenchElement) => {
    selectElement(element.ref);
    setRightTab('library');
  };

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!frame || event.button !== 0) return;
    const point = eventPoint(event);
    if (!point) return;
    const hit = hitTest(point);
    if (hit || tool === 'select') {
      if (hit) selectExisting(hit);
      return;
    }
    if (tool === 'point') {
      setPending({ kind: 'point', x: point.x, y: point.y });
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ start: point, current: point });
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const point = eventPoint(event);
    setPointer(point);
    if (drag && point) setDrag({ ...drag, current: point });
  };

  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const end = eventPoint(event) ?? drag.current;
    const start = drag.start;
    setDrag(null);
    if (Math.abs(end.x - start.x) < 4 || Math.abs(end.y - start.y) < 4) return;
    setPending({
      kind: tool === 'select' ? 'roi' : tool,
      rect: [
        Math.min(start.x, end.x),
        Math.min(start.y, end.y),
        Math.max(start.x, end.x),
        Math.max(start.y, end.y),
      ],
    });
  };

  const dragRect = drag ? [
    Math.min(drag.start.x, drag.current.x),
    Math.min(drag.start.y, drag.current.y),
    Math.max(drag.start.x, drag.current.x),
    Math.max(drag.start.y, drag.current.y),
  ] as const : null;

  return (
    <section className="annotation-panel">
      <div className="annotation-toolbar">
        <Segmented
          value={tool}
          onChange={(value) => setTool(value as ElementKind | 'select')}
          options={[
            { value: 'select', label: '选择' },
            { value: 'point', label: '取点' },
            { value: 'roi', label: '区域' },
            { value: 'template', label: '参考图' },
            { value: 'text', label: '文字' },
          ]}
        />
        <div className="annotation-zoom">
          <Button size="small" onClick={() => setZoom(1)}>适应</Button>
          <Button size="small" onClick={() => setZoom(1 / baseScale)}>100%</Button>
          <Button size="small" onClick={() => setZoom((value) => Math.max(0.25, value / 1.2))}>−</Button>
          <span>{Math.round(zoom * 100)}%</span>
          <Button size="small" onClick={() => setZoom((value) => Math.min(4, value * 1.2))}>＋</Button>
        </div>
      </div>

      <div className="annotation-stage" ref={stageRef}>
        {frame ? (
          <div className="annotation-screen" style={{ width: displayWidth, height: displayHeight }}>
            <svg
              ref={svgRef}
              viewBox={`0 0 ${profile.frame.width} ${profile.frame.height}`}
              className={`annotation-svg tool-${tool}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={() => { if (!drag) setPointer(null); }}
            >
              {frame.dataUrl && <image href={frame.dataUrl} width={profile.frame.width} height={profile.frame.height} />}
              {elements.map((element) => {
                const binding = element.bindings[profileId]!;
                const color = selectedRef === element.ref ? '#ffe27a' : kindColors[element.kind];
                if (element.kind === 'point' && binding.x !== undefined && binding.y !== undefined) {
                  return (
                    <g key={element.ref} opacity={selectedRef === element.ref ? 1 : 0.88}>
                      <circle cx={binding.x} cy={binding.y} r={19} fill="none" stroke={color} strokeWidth={5} vectorEffect="non-scaling-stroke" />
                      <text x={binding.x + 25} y={binding.y - 18} fill={color} fontSize={26} stroke="#071015" strokeWidth={6} paintOrder="stroke">{element.label}</text>
                    </g>
                  );
                }
                if (!binding.rect) return null;
                const [x1, y1, x2, y2] = binding.rect;
                return (
                  <g key={element.ref} opacity={selectedRef === element.ref ? 1 : 0.82}>
                    <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill={color} fillOpacity={0.07} stroke={color} strokeWidth={selectedRef === element.ref ? 4 : 2.5} vectorEffect="non-scaling-stroke" />
                    <text x={x1 + 6} y={Math.max(28, y1 - 8)} fill={color} fontSize={25} stroke="#071015" strokeWidth={6} paintOrder="stroke">{element.label}</text>
                  </g>
                );
              })}
              {dragRect && (
                <rect
                  x={dragRect[0]} y={dragRect[1]}
                  width={dragRect[2] - dragRect[0]} height={dragRect[3] - dragRect[1]}
                  fill="#ffe27a" fillOpacity={0.1} stroke="#ffe27a" strokeWidth={3}
                  strokeDasharray="10 7" vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
          </div>
        ) : (
          <div className="annotation-empty">
            <span className="annotation-empty-icon">▧</span>
            <h2>{scene ? '选择或导入一张截图' : '先选择一个场景'}</h2>
            <p>截图只保存在本机 IndexedDB，配置中仅保留图片引用。</p>
          </div>
        )}
      </div>

      <footer className="annotation-footer">
        <span>{pointer ? `x ${pointer.x} · y ${pointer.y}` : '移动鼠标查看设备逻辑坐标'}</span>
        <span>{frame ? `${frame.name} · ${frame.width}×${frame.height}` : profile.label}</span>
        <span>{tool === 'select' ? '点击标注可编辑' : tool === 'point' ? '点击画面创建识别点' : '在画面上拖出识别区域'}</span>
      </footer>
      {pending && <ElementNameDialog pending={pending} onClose={() => setPending(null)} />}
    </section>
  );
}
