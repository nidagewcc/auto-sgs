import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';

export interface SequenceEdgeData extends Record<string, unknown> {
  index: number;
  onInsert: (index: number) => void;
}

export type SequenceEdge = Edge<SequenceEdgeData, 'sequence'>;

export function SequenceEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}: EdgeProps<SequenceEdge>) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={{ stroke: '#526b75', strokeWidth: 1.8 }} />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan flow-edge-insert"
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
        >
          <button
            type="button"
            title="在此处插入动作"
            aria-label="在此处插入动作"
            onClick={(event) => {
              event.stopPropagation();
              if (data) data.onInsert(data.index);
            }}
          >
            ＋
          </button>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
