// Keyboard shortcuts (B4.2) and remembered tool settings (B4.1).
// One shortcut map: tool keys come from the tool registry, the rest are listed here.

import type { ToolDefinition, ToolId, ToolSettings } from './model';

export type ShortcutAction =
  | { type: 'tool'; tool: ToolId }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'delete' }
  | { type: 'help' }
  | { type: 'zoomIn' }
  | { type: 'zoomOut' }
  | { type: 'zoomReset' }
  | { type: 'nextPage' }
  | { type: 'prevPage' }
  | { type: 'present' };

export interface ShortcutEntry {
  keys: string;
  label: string;
}

/** True when the key press belongs to a text field, title box or code editor. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false;
  const el = target as HTMLElement;
  if (el.isContentEditable) return true;
  return Boolean(el.closest('input, textarea, select, [contenteditable="true"], .monaco-editor, [data-no-shortcuts]'));
}

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const modKey = () => (isMac() ? '⌘' : 'Ctrl');

/** Maps a key event to an action, or null. Never fires while typing. */
export function matchShortcut(e: KeyboardEvent, tools: ToolDefinition[]): ShortcutAction | null {
  if (isTypingTarget(e.target)) return null;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

  if (mod && !e.altKey) {
    if (key === 'z') return e.shiftKey ? { type: 'redo' } : { type: 'undo' };
    if (key === 'y') return { type: 'redo' };
    if (key === '=' || key === '+') return { type: 'zoomIn' };
    if (key === '-') return { type: 'zoomOut' };
    if (key === '0') return { type: 'zoomReset' };
    return null;
  }
  if (e.altKey) return null;
  if (key === 'Delete' || key === 'Backspace') return { type: 'delete' };
  if (key === '?' || (key === '/' && e.shiftKey)) return { type: 'help' };
  if (key === 'PageDown') return { type: 'nextPage' };
  if (key === 'PageUp') return { type: 'prevPage' };
  if (key === 'F5') return { type: 'present' };
  for (const t of tools) {
    if (t.shortcut.length === 1 && t.shortcut.toLowerCase() === key && !e.shiftKey) return { type: 'tool', tool: t.id };
  }
  return null;
}

/** Every shortcut, for the "?" panel. */
export function shortcutList(tools: ToolDefinition[]): { group: string; items: ShortcutEntry[] }[] {
  const m = modKey();
  return [
    { group: 'Tools', items: tools.map((t) => ({ keys: t.shortcut === 'Space' ? 'Hold Space' : t.shortcut, label: t.label })) },
    {
      group: 'Editing',
      items: [
        { keys: `${m}+Z`, label: 'Undo' },
        { keys: `${m}+Shift+Z`, label: 'Redo' },
        { keys: 'Delete', label: 'Delete selection' },
      ],
    },
    {
      group: 'View',
      items: [
        { keys: `${m}+ =`, label: 'Zoom in' },
        { keys: `${m}+ -`, label: 'Zoom out' },
        { keys: `${m}+0`, label: 'Zoom to 100%' },
        { keys: `${m}+scroll`, label: 'Zoom at pointer' },
        { keys: 'PageUp / PageDown', label: 'Previous / next page' },
        { keys: 'F5', label: 'Present' },
        { keys: '?', label: 'Show shortcuts' },
      ],
    },
  ];
}

// ─── Remembered settings ────────────────────────────────────────────────────

const PREFS_KEY = 'labsync_studio_tool_settings';

/** Settings per tool, so e.g. the highlighter keeps its own colour. */
export function loadToolSettings(defaults: Record<ToolId, ToolSettings>): Record<ToolId, ToolSettings> {
  if (typeof window === 'undefined') return defaults;
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') as Partial<Record<ToolId, Partial<ToolSettings>>>;
    const out = { ...defaults };
    for (const id of Object.keys(defaults) as ToolId[]) if (saved[id]) out[id] = { ...defaults[id], ...saved[id] };
    return out;
  } catch {
    return defaults;
  }
}

export function saveToolSettings(settings: Record<ToolId, ToolSettings>): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(settings));
  } catch {}
}

/** A tested palette: readable on white and dark boards and distinct for common colour-blindness. */
export const PALETTE: { name: string; value: string }[] = [
  { name: 'Black', value: '#17171a' },
  { name: 'White', value: '#f4f4ef' },
  { name: 'Blue', value: '#2450d6' },
  { name: 'Navy', value: '#1b2a4a' },
  { name: 'Red', value: '#d42a3c' },
  { name: 'Orange', value: '#e07b00' },
  { name: 'Yellow', value: '#ffd84d' },
  { name: 'Green', value: '#178a4c' },
  { name: 'Purple', value: '#6a45d1' },
  { name: 'Grey', value: '#7c7c83' },
];
