// The one place where the workspace (Person B) picks up the canvas engine (Person A).

export { createStudioStore } from './store';
export { TOOLS as TOOL_REGISTRY, DEFAULT_TOOL_SETTINGS_BY_TOOL as DEFAULT_TOOL_SETTINGS } from './tools';
export { renderPageFrame as renderPage } from '@/components/studio/canvas/renderPage';

/** Lazily loaded so the canvas never renders on the server. */
export const loadWhiteboardCanvas = () => import('@/components/studio/canvas/WhiteboardCanvas');
