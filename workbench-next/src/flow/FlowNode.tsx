import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import type { StepKind } from '../types';

export type FlowNodeKind = 'start' | 'end' | 'tapGroup' | StepKind;

export interface FlowNodeData extends Record<string, unknown> {
  kind: FlowNodeKind;
  kindLabel: string;
  title: string;
  detail: string;
  frameName?: string;
  thumb?: string;
  missing?: boolean;
  legacy?: boolean;
  hasIssue?: boolean;
}

export type FlowNode = Node<FlowNodeData, 'flow'>;

const icons: Record<FlowNodeKind, string> = {
  start: '▶',
  end: '■',
  waitImage: '⌖',
  tapImage: '↖',
  tapGroup: '↖',
  waitMs: '◷',
};

export function FlowNodeCard({ data, selected }: NodeProps<FlowNode>) {
  const terminal = data.kind === 'start' || data.kind === 'end';
  return (
    <div
      className={[
        'flow-node-card',
        terminal ? 'terminal' : 'action',
        selected ? 'selected' : '',
        data.missing || data.hasIssue ? 'has-issue' : '',
      ].filter(Boolean).join(' ')}
    >
      {data.kind !== 'start' && (
        <Handle type="target" position={Position.Top} className="flow-handle target" aria-label="入口" />
      )}
      {terminal ? (
        <div className="flow-terminal-body">
          <span className="flow-terminal-icon">{icons[data.kind]}</span>
          <strong>{data.title}</strong>
        </div>
      ) : (
        <>
          <div className="flow-node-kind">
            <span>{icons[data.kind]}</span>
            {data.kindLabel}
            {data.hasIssue && <i className="flow-node-dot" title="此步骤需要检查" />}
          </div>
          <div className="flow-node-main">
            {data.thumb ? (
              <img className="flow-node-thumb" src={data.thumb} alt="" draggable={false} />
            ) : (
              <div className="flow-node-thumb placeholder">{icons[data.kind]}</div>
            )}
            <div className="flow-node-copy">
              <strong title={data.title}>{data.title}</strong>
              <span className="flow-node-detail" title={data.detail}>{data.detail}</span>
              {data.frameName && <small title={data.frameName}>截图：{data.frameName}</small>}
            </div>
          </div>
        </>
      )}
      {data.kind !== 'end' && (
        <Handle type="source" position={Position.Bottom} className="flow-handle source" aria-label="出口" />
      )}
    </div>
  );
}
