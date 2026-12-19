import { createContext } from 'react';
import type { CanvasFocusView, CanvasNodeData } from '../../types';

export interface CanvasNodeActionsValue {
  onInspect?: (data: CanvasNodeData) => void;
  onDelete?: (nodeId: string) => void;
  onConnectFromNode?: (nodeId: string) => void;
  getLinkedBoardsForNode?: (
    data: CanvasNodeData
  ) => Array<{ canvasId: string; canvasName: string; locationLabel: string }>;
  onJumpToCanvas?: (canvasId: string) => void;
  getFocusViewsForNode?: (nodeId: string) => CanvasFocusView[];
  activeFocusViewId?: string | null;
  onEnterFocusView?: (focusViewId: string) => void;
}

export const CanvasNodeActionsContext = createContext<CanvasNodeActionsValue>({});
