import type { Parser } from '@lezer/common';
import { parser as cpp } from '@lezer/cpp';
import { parser as java } from '@lezer/java';
import { parser as javascript } from '@lezer/javascript';
import { parser as python } from '@lezer/python';
import { highlightTree, tagHighlighter, tags } from '@lezer/highlight';
import type { CodeLanguage, CodeObject } from './model';

/**
 * Syntax highlighting and layout for code blocks, drawn straight onto the canvas so
 * code exports exactly as it looks. Uses the same lezer grammars as the IDE; C uses the
 * C++ grammar.
 */

export const CODE_LANGUAGES: Array<{ id: CodeLanguage; label: string }> = [
  { id: 'c', label: 'C' },
  { id: 'cpp', label: 'C++' },
  { id: 'java', label: 'Java' },
  { id: 'python', label: 'Python' },
  { id: 'javascript', label: 'JavaScript' },
];

export const CODE_LANGUAGE_LABEL = Object.fromEntries(CODE_LANGUAGES.map((l) => [l.id, l.label])) as Record<CodeLanguage, string>;

/** Starter code for a new block. */
export const CODE_STARTERS: Record<CodeLanguage, string> = {
  c: '#include <stdio.h>\n\nint main(void) {\n    printf("Hello\\n");\n    return 0;\n}',
  cpp: 'struct Node {\n    int data;\n    Node* next;\n};',
  java: 'class Node {\n    int data;\n    Node next;\n}',
  python: 'class Node:\n    def __init__(self, data):\n        self.data = data\n        self.next = None',
  javascript: 'class Node {\n  constructor(data) {\n    this.data = data;\n    this.next = null;\n  }\n}',
};

const PARSERS: Record<CodeLanguage, Parser> = { c: cpp, cpp, java, python, javascript };

type TokenClass = 'keyword' | 'type' | 'string' | 'number' | 'comment' | 'function' | 'operator' | 'meta' | 'constant' | 'variable';

const highlighter = tagHighlighter([
  { tag: [tags.keyword, tags.controlKeyword, tags.definitionKeyword, tags.moduleKeyword, tags.operatorKeyword, tags.modifier, tags.self], class: 'keyword' },
  { tag: [tags.typeName, tags.standard(tags.typeName), tags.className, tags.namespace], class: 'type' },
  { tag: [tags.string, tags.special(tags.string), tags.character, tags.escape], class: 'string' },
  { tag: [tags.number, tags.integer, tags.float], class: 'number' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment], class: 'comment' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.function(tags.definition(tags.variableName))], class: 'function' },
  { tag: [tags.operator, tags.arithmeticOperator, tags.logicOperator, tags.compareOperator, tags.derefOperator, tags.bitwiseOperator, tags.updateOperator], class: 'operator' },
  { tag: [tags.processingInstruction, tags.meta, tags.macroName], class: 'meta' },
  { tag: [tags.bool, tags.null, tags.atom, tags.constant(tags.variableName)], class: 'constant' },
]);

export interface CodeTheme {
  background: string;
  header: string;
  border: string;
  gutter: string;
  text: string;
  label: string;
  tokens: Record<TokenClass, string>;
}

export const CODE_THEMES: Record<CodeObject['theme'], CodeTheme> = {
  light: {
    background: '#fbfbfa',
    header: '#f0f1f3',
    border: '#dcdee3',
    gutter: '#a0a4ad',
    text: '#1f2330',
    label: '#5f6472',
    tokens: {
      keyword: '#8b2fc9', type: '#1d6fa5', string: '#a3550b', number: '#0b7a5b', comment: '#7c8494',
      function: '#2450d6', operator: '#5f6472', meta: '#b3261e', constant: '#0b7a5b', variable: '#1f2330',
    },
  },
  dark: {
    background: '#1c2130',
    header: '#242a3b',
    border: '#2f3649',
    gutter: '#5d6681',
    text: '#e4e7ef',
    label: '#9aa3bb',
    tokens: {
      keyword: '#d19bff', type: '#6ec7ff', string: '#f0b36e', number: '#7ee0b8', comment: '#7f89a3',
      function: '#8fb4ff', operator: '#b8c0d4', meta: '#ff8a80', constant: '#7ee0b8', variable: '#e4e7ef',
    },
  },
};

export interface CodeRun {
  text: string;
  token: TokenClass | null;
}

/** Tabs are shown as 4 spaces so indentation is preserved exactly on the canvas. */
export function normaliseCode(code: string): string {
  return code.replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
}

/** Splits code into lines of coloured runs. */
export function highlightCode(code: string, language: CodeLanguage): CodeRun[][] {
  const src = normaliseCode(code);
  const marks: Array<{ from: number; to: number; token: TokenClass }> = [];
  try {
    highlightTree(PARSERS[language].parse(src), highlighter, (from, to, cls) => {
      marks.push({ from, to, token: cls.split(' ')[0] as TokenClass });
    });
  } catch {
    // An unparsable fragment is still shown, just without colour.
  }
  marks.sort((a, b) => a.from - b.from);

  const lines: CodeRun[][] = [[]];
  const push = (text: string, token: TokenClass | null) => {
    const parts = text.split('\n');
    parts.forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ text: part, token });
    });
  };
  let pos = 0;
  for (const m of marks) {
    if (m.from < pos) continue; // nested marks: the outer one already covered this text
    if (m.from > pos) push(src.slice(pos, m.from), null);
    push(src.slice(m.from, m.to), m.token);
    pos = m.to;
  }
  if (pos < src.length) push(src.slice(pos), null);
  return lines;
}

/** IBM Plex Mono advance width, as a fraction of the font size. */
export const MONO_ADVANCE = 0.6;

export interface CodeLayout {
  width: number;
  height: number;
  header: number;
  padX: number;
  padY: number;
  gutter: number;
  lineHeight: number;
  charWidth: number;
}

/** Box size and inner metrics for a code block, sized to fit its code. */
export function codeLayout(code: string, fontSize: number): CodeLayout {
  const lines = normaliseCode(code).split('\n');
  const charWidth = fontSize * MONO_ADVANCE;
  const lineHeight = fontSize * 1.5;
  const header = fontSize * 1.8;
  const padX = fontSize * 0.9;
  const padY = fontSize * 0.6;
  const gutter = (String(lines.length).length + 1.5) * charWidth;
  const cols = Math.max(12, ...lines.map((l) => l.length));
  return {
    width: padX * 2 + gutter + cols * charWidth,
    height: header + padY * 2 + lines.length * lineHeight,
    header,
    padX,
    padY,
    gutter,
    lineHeight,
    charWidth,
  };
}
