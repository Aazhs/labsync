'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * A small floating form for editing the text of flowchart steps, connectors and
 * data-structure nodes. Enter (or clicking away) saves; Esc cancels.
 */

export interface LabelField {
  key: string;
  label: string;
  value: string;
  placeholder?: string;
  /** A textarea instead of a one-line input (Shift+Enter for a new line). */
  multiline?: boolean;
  hint?: string;
}

interface Props {
  title: string;
  fields: LabelField[];
  left: number;
  top: number;
  onSave: (values: Record<string, string>) => void;
  onCancel: () => void;
}

export default function LabelEditor({ title, fields, left, top, onSave, onCancel }: Props) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, f.value])));
  const formRef = useRef<HTMLFormElement>(null);
  const doneRef = useRef(false);

  const save = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onSave(values);
  };
  const cancel = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onCancel();
  };

  useEffect(() => {
    const first = formRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
    first?.focus();
    first?.select();
  }, []);

  return (
    <form
      ref={formRef}
      aria-label={title}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onBlur={(e) => {
        if (!formRef.current?.contains(e.relatedTarget as Node | null)) save();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          cancel();
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        left,
        top,
        zIndex: 4,
        width: 240,
        padding: 10,
        background: '#ffffff',
        border: '1px solid #e3e5ea',
        borderRadius: 10,
        boxShadow: '0 1px 2px rgba(20,33,61,.06), 0 8px 24px rgba(20,33,61,.12)',
        fontFamily: 'inherit',
        fontSize: 12,
        color: '#1f2330',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <strong style={{ fontSize: 12, fontWeight: 600 }}>{title}</strong>
      {fields.map((f) => {
        const common = {
          id: `label-${f.key}`,
          value: values[f.key],
          placeholder: f.placeholder,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
            setValues((v) => ({ ...v, [f.key]: e.target.value })),
          style: {
            width: '100%',
            boxSizing: 'border-box' as const,
            font: 'inherit',
            fontSize: 13,
            padding: '6px 8px',
            border: '1px solid #d6d9e0',
            borderRadius: 6,
            resize: 'none' as const,
          },
        };
        return (
          <label key={f.key} htmlFor={common.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, color: '#6b7080' }}>
            {f.label}
            {f.multiline ? (
              <textarea
                {...common}
                rows={2}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    save();
                  }
                }}
              />
            ) : (
              <input {...common} />
            )}
            {f.hint && <span style={{ fontSize: 11, color: '#8a8f9c' }}>{f.hint}</span>}
          </label>
        );
      })}
      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
        <button type="button" onClick={cancel} style={{ font: 'inherit', padding: '4px 10px', border: '1px solid #d6d9e0', borderRadius: 6, background: '#fff', cursor: 'pointer' }}>
          Cancel
        </button>
        <button type="submit" style={{ font: 'inherit', padding: '4px 10px', border: 0, borderRadius: 6, background: '#2450d6', color: '#fff', cursor: 'pointer' }}>
          Save
        </button>
      </div>
    </form>
  );
}
