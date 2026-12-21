import { Handle, NodeProps, Position } from 'reactflow';
import { SourceRef } from '../types/FlowViewModel';

export interface NoopNodeData {
  label: string;
  sourceRef?: SourceRef;
  title?: string;
}

/** A command's `noop` exit: dashed, so it is not mistaken for a command. */
export function NoopNode({ data }: NodeProps<NoopNodeData>) {
  return (
    <div className="eventflow-noop-node" title={data.title}>
      <Handle type="target" position={Position.Left} />
      <div className="node-header">
        <strong>{data.label}</strong>
      </div>
    </div>
  );
}
