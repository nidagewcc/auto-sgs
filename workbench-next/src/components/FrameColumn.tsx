import { useMemo, useRef, useState } from 'react';
import { App as AntApp, Button, Dropdown, Form, Input, InputNumber, Modal } from 'antd';
import { useWorkbench } from '../store';
import { createId } from '../data/sample';
import { appendFrames, prepareFrames, readFileAsDataUrl, removeFrameBindings } from '../frames';
import type { Frame } from '../types';

interface FrameFormValues {
  name: string;
  note: string;
  order: number;
}

function FrameDialog({ frame, onClose }: { frame: Frame; onClose: () => void }) {
  const mutate = useWorkbench((s) => s.mutate);
  const sectionId = useWorkbench((s) => s.sectionId);
  const sceneId = useWorkbench((s) => s.sceneId);
  const [form] = Form.useForm<FrameFormValues>();
  const submit = async () => {
    const values = await form.validateFields();
    mutate((draft) => {
      const scene = draft.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
      const target = scene?.frames.find((item) => item.id === frame.id);
      if (target) {
        target.name = values.name.trim();
        target.note = values.note.trim();
        target.order = values.order;
      }
    });
    onClose();
  };
  return (
    <Modal open title="编辑截图" okText="保存" cancelText="取消" onOk={() => void submit()} onCancel={onClose}>
      <Form form={form} layout="vertical" initialValues={{ name: frame.name, note: frame.note, order: frame.order }}>
        <Form.Item name="name" label="截图名称" rules={[{ required: true, message: '请输入名称' }]}><Input /></Form.Item>
        <Form.Item name="note" label="备注"><Input.TextArea rows={3} /></Form.Item>
        <Form.Item name="order" label="排序权重" rules={[{ required: true }]}><InputNumber style={{ width: '100%' }} /></Form.Item>
      </Form>
    </Modal>
  );
}

export function FrameColumn() {
  const { message, modal } = AntApp.useApp();
  const project = useWorkbench((s) => s.project);
  const sectionId = useWorkbench((s) => s.sectionId);
  const sceneId = useWorkbench((s) => s.sceneId);
  const frameId = useWorkbench((s) => s.frameId);
  const profileId = useWorkbench((s) => s.profileId);
  const selectFrame = useWorkbench((s) => s.selectFrame);
  const mutate = useWorkbench((s) => s.mutate);
  const saveNow = useWorkbench((s) => s.saveNow);
  const inputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const scene = project.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
  const profile = project.profiles.find((item) => item.id === profileId)!;
  const frames = useMemo(() => (scene?.frames ?? [])
    .filter((frame) => frame.profile === profileId)
    .sort((a, b) => a.order - b.order), [scene?.frames, profileId]);
  const editing = frames.find((frame) => frame.id === editingId) ?? null;

  const importFiles = async (files: File[]) => {
    if (!scene || !files.length) return;
    setImporting(true);
    try {
      const items = await Promise.all(files.map(async (file) => ({ name: file.name, dataUrl: await readFileAsDataUrl(file) })));
      const prepared = await prepareFrames(items, profileId, profile.frame);
      mutate((draft) => appendFrames(draft, sectionId, scene.id, prepared));
      selectFrame(prepared[prepared.length - 1].id);
      const saved = await saveNow();
      if (!saved) throw new Error('配置未能写入浏览器，请检查存储空间或导出备份');
      message.success(`已导入并保存 ${prepared.length} 张截图`);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '截图导入失败');
    } finally {
      setImporting(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const removeFrame = (frame: Frame) => {
    modal.confirm({
      title: `删除截图“${frame.name}”？`,
      content: '当前设备配置在这张图上的识别物绑定会一并移除，引用它们的步骤会提示缺失。',
      okText: '删除截图',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        mutate((draft) => {
          const target = draft.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
          if (!target) return;
          target.frames = target.frames.filter((item) => item.id !== frame.id);
          removeFrameBindings(target, frame.id, profileId);
        });
        if (frameId === frame.id) selectFrame(frames.find((item) => item.id !== frame.id)?.id ?? null);
      },
    });
  };

  const duplicateFrame = (frame: Frame) => {
    const copy: Frame = { ...frame, id: createId('frame'), name: `${frame.name}（副本）`, order: Math.max(...frames.map((item) => item.order)) + 10 };
    mutate((draft) => {
      const target = draft.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
      target?.frames.push(copy);
    });
    selectFrame(copy.id);
  };

  const dropOn = (targetId: string) => {
    if (!dragId || dragId === targetId || !scene) return;
    const ordered = frames.slice();
    const from = ordered.findIndex((frame) => frame.id === dragId);
    const to = ordered.findIndex((frame) => frame.id === targetId);
    if (from < 0 || to < 0) return;
    const [moved] = ordered.splice(from, 1);
    ordered.splice(to, 0, moved);
    mutate((draft) => {
      const target = draft.sections.find((section) => section.id === sectionId)?.scenes.find((item) => item.id === sceneId);
      if (!target) return;
      ordered.forEach((frame, index) => {
        const item = target.frames.find((candidate) => candidate.id === frame.id);
        if (item) item.order = (index + 1) * 10;
      });
    });
    setDragId(null);
  };

  return (
    <aside className="frame-column">
      <div className="frame-heading">
        <div><span>截图序列</span><small>{frames.length}</small></div>
        <Button size="small" type="primary" loading={importing} disabled={!scene} onClick={() => inputRef.current?.click()}>
          ＋ 导入
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => void importFiles(Array.from(event.target.files ?? []))}
        />
      </div>
      <div className="frame-list">
        {frames.map((frame, index) => (
          <div
            key={frame.id}
            className={`frame-row ${frame.id === frameId ? 'active' : ''} ${dragId === frame.id ? 'dragging' : ''}`}
            draggable
            onDragStart={() => setDragId(frame.id)}
            onDragEnd={() => setDragId(null)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => { event.preventDefault(); dropOn(frame.id); }}
          >
            <button type="button" className="frame-select" onClick={() => selectFrame(frame.id)}>
              {frame.dataUrl ? <img src={frame.dataUrl} alt="" /> : <span className="frame-placeholder">{index + 1}</span>}
              <span><strong>{frame.name}</strong><small>第 {index + 1} 帧{frame.note ? ` · ${frame.note}` : ''}</small></span>
            </button>
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'edit', label: '编辑名称 / 备注' },
                  { key: 'copy', label: '复制截图' },
                  { type: 'divider' },
                  { key: 'delete', label: '删除', danger: true },
                ],
                onClick: ({ key }) => {
                  if (key === 'edit') setEditingId(frame.id);
                  if (key === 'copy') duplicateFrame(frame);
                  if (key === 'delete') removeFrame(frame);
                },
              }}
            >
              <button type="button" className="frame-more" aria-label="截图更多操作">⋯</button>
            </Dropdown>
          </div>
        ))}
        {!frames.length && (
          <div className="frame-empty">
            <span>▧</span>
            <p>{scene ? '导入当前设备的游戏截图，开始框选识别物。' : '请先选择或新建场景。'}</p>
            {!!scene && <Button onClick={() => inputRef.current?.click()}>选择截图</Button>}
          </div>
        )}
      </div>
      <div className="frame-column-foot">顺序可拖拽 · 坐标按 {profile.frame.width}×{profile.frame.height} 保存</div>
      {editing && <FrameDialog frame={editing} onClose={() => setEditingId(null)} />}
    </aside>
  );
}
