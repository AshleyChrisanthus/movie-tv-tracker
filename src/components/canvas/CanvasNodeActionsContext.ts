import { createContext } from 'react';
import type { CanvasNodeData } from '../../types';

export interface CanvasNodeActionsValue {
  onInspect?: (data: CanvasNodeData) => void;
  onDelete?: (nodeId: string) => void;
  onConnectFromNode?: (nodeId: string) => void;
}

export const CanvasNodeActionsContext = createContext<CanvasNodeActionsValue>({});
