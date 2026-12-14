// The one place where the workspace (Person B) picks up the canvas engine (Person A).
//
// Until Person A's real implementations land, these point at the mocks in ./mocks.
// When store.ts, DrawingEngine.ts and canvas/WhiteboardCanvas.tsx are merged, Person A
// changes these exports (in a small PR) and nothing else in the workspace has to move.

export { createMockStore as createStudioStore } from './mocks/mockStore';
export { MOCK_TOOL_REGISTRY as TOOL_REGISTRY, DEFAULT_TOOL_SETTINGS } from './mocks/toolRegistry';
export { mockRenderPage as renderPage } from './mocks/renderPage';

/** Lazily loaded so the canvas never renders on the server. */
export const loadWhiteboardCanvas = () => import('./mocks/MockWhiteboardCanvas');
