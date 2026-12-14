'use client';

// Left floating toolbar, built entirely from the tool registry: a new tool in the
// registry shows up here (and in the shortcut map) without any change to this file.

import type { ToolDefinition, ToolId } from '@/lib/studio/model';
import { toolIcon } from './ui';

const GROUP_BREAK_AFTER: ToolId[] = ['pan', 'eraser'];

export default function DrawingToolbar({
  tools,
  active,
  onSelect,
}: {
  tools: ToolDefinition[];
  active: ToolId;
  onSelect: (tool: ToolId) => void;
}) {
  return (
    <nav className="st-toolbar" aria-label="Drawing tools" role="toolbar" aria-orientation="vertical">
      {tools.map((t) => {
        const Icon = toolIcon(t.icon);
        const key = t.shortcut === 'Space' ? 'hold Space' : t.shortcut;
        return (
          <div key={t.id} style={{ display: 'contents' }}>
            <button
              className={`btn-icon${active === t.id ? ' active' : ''}`}
              aria-label={`${t.label} (${key})`}
              aria-pressed={active === t.id}
              data-tip={`${t.label} · ${key}`}
              data-tip-side="right"
              onClick={() => onSelect(t.id)}
            >
              <Icon size={18} />
            </button>
            {GROUP_BREAK_AFTER.includes(t.id) && <div className="st-toolbar-sep" role="separator" />}
          </div>
        );
      })}
    </nav>
  );
}
