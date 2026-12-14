'use client';

import { useEffect, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type { CodeLanguage, CodeObject } from '@/lib/studio/model';

/**
 * In-place editor for a code block: the same Monaco editor the IDE uses, laid over the
 * block while it is being edited. Esc, Ctrl/Cmd+Enter or clicking away finishes.
 */

const MONACO_LANGUAGE: Record<CodeLanguage, string> = {
  c: 'c',
  cpp: 'cpp',
  java: 'java',
  python: 'python',
  javascript: 'javascript',
};

interface Props {
  value: string;
  language: CodeLanguage;
  theme: CodeObject['theme'];
  /** Font size in screen pixels (block font size × zoom). */
  fontSize: number;
  fontFamily: string;
  onChange: (value: string) => void;
  onDone: () => void;
}

export default function CodeBlockEditor({ value, language, theme, fontSize, fontFamily, onChange, onDone }: Props) {
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });

  const onMount: OnMount = (editor, monaco) => {
    editor.focus();
    const model = editor.getModel();
    if (model) editor.setPosition(model.getFullModelRange().getEndPosition());
    editor.addCommand(monaco.KeyCode.Escape, () => doneRef.current(), '!suggestWidgetVisible && !findWidgetVisible');
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => doneRef.current());
    editor.onDidBlurEditorWidget(() => doneRef.current());
  };

  return (
    <Editor
      value={value}
      language={MONACO_LANGUAGE[language]}
      theme={theme === 'dark' ? 'vs-dark' : 'vs'}
      onChange={(v) => onChange(v ?? '')}
      onMount={onMount}
      loading={null}
      options={{
        fontSize,
        fontFamily,
        lineHeight: Math.round(fontSize * 1.5),
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        lineNumbersMinChars: 2,
        glyphMargin: false,
        folding: false,
        renderLineHighlight: 'none',
        overviewRulerLanes: 0,
        tabSize: 4,
        insertSpaces: true,
        automaticLayout: true,
        wordWrap: 'off',
        padding: { top: 8, bottom: 8 },
        scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
      }}
    />
  );
}
