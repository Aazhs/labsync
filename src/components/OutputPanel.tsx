'use client';

import { useRef, useEffect, useState } from 'react';
import { useIDEStore, type OutputLine } from '@/lib/store';
import {
  Terminal as TerminalIcon,
  CircleCheck,
  CircleX,
  AlertTriangle,
  Clock,
  MemoryStick,
  Trash2,
  ArrowRight,
  Lightbulb,
  Keyboard,
} from 'lucide-react';

interface OutputPanelProps {
  /** Runs the program; with `customStdin`, re-runs it with everything typed so far. `eof` closes the input. */
  onRun?: (customStdin?: string, eof?: boolean) => void;
  onStop?: () => void;
}

/** Consecutive program output and typed input, shown as one terminal stream. */
type Block =
  | { kind: 'stream'; parts: { text: string; typed: boolean }[] }
  | { kind: 'line'; type: OutputLine['type']; text: string };

function toBlocks(output: OutputLine[]): Block[] {
  const blocks: Block[] = [];
  for (const line of output) {
    if (line.type === 'stdout' || line.type === 'stdin') {
      const last = blocks[blocks.length - 1];
      const part = { text: line.type === 'stdin' ? `${line.content}\n` : line.content, typed: line.type === 'stdin' };
      if (last?.kind === 'stream') last.parts.push(part);
      else blocks.push({ kind: 'stream', parts: [part] });
    } else {
      blocks.push({ kind: 'line', type: line.type, text: line.content });
    }
  }
  return blocks;
}

export default function OutputPanel({ onRun, onStop }: OutputPanelProps) {
  const {
    output,
    lastResult,
    activeOutputTab,
    syntaxProblems,
    language,
    isRunning,
    isWaitingForInput,
    terminalHistory,
    programInput,
    setProgramInput,
    setStdin,
    setIsWaitingForInput,
    pushTerminalHistory,
    setActiveOutputTab,
    addOutput,
    clearOutput,
    setTargetPosition,
  } = useIDEStore();

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [cliInput, setCliInput] = useState('');
  const [historyIdx, setHistoryIdx] = useState(-1);

  // Auto-scroll terminal output on new lines
  useEffect(() => {
    if (scrollRef.current && (activeOutputTab === 'output' || activeOutputTab === 'terminal')) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [output, activeOutputTab, isWaitingForInput, isRunning]);

  // When the program is waiting for input, put the cursor where the answer goes
  useEffect(() => {
    if (isWaitingForInput && (activeOutputTab === 'output' || activeOutputTab === 'terminal')) {
      inputRef.current?.focus();
    }
  }, [isWaitingForInput, activeOutputTab]);

  const errorCount = syntaxProblems.filter((p) => p.severity === 'error').length;
  const warningCount = syntaxProblems.filter((p) => p.severity === 'warning').length;
  const totalProblems = syntaxProblems.length;

  const fileExt =
    language.name === 'python'
      ? 'py'
      : language.name === 'javascript'
      ? 'js'
      : language.name === 'java'
      ? 'java'
      : language.name === 'cpp'
      ? 'cpp'
      : 'c';

  /** Sends typed lines to the program (one re-run with all input so far). */
  const send = (lines: string[], eof = false) => {
    lines.forEach((line) => addOutput({ type: 'stdin', content: line, timestamp: Date.now() }));
    const nextStdin = useIDEStore.getState().stdin + lines.map((l) => `${l}\n`).join('');
    setStdin(nextStdin);
    setCliInput('');
    setHistoryIdx(-1);
    setIsWaitingForInput(false);
    if (eof) addOutput({ type: 'system', content: '^D  (end of input)', timestamp: Date.now() });
    onRun?.(nextStdin, eof);
  };

  // Enter sends a line, Ctrl+D ends the input, Esc stops, ↑/↓ recall earlier answers.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (cliInput.trim()) pushTerminalHistory(cliInput);
      send([cliInput]);
    } else if (e.key.toLowerCase() === 'd' && e.ctrlKey) {
      e.preventDefault();
      send(cliInput ? [cliInput] : [], true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setCliInput('');
      if (onStop) onStop();
      else setIsWaitingForInput(false);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (terminalHistory.length === 0) return;
      const nextIdx = historyIdx === -1 ? terminalHistory.length - 1 : Math.max(0, historyIdx - 1);
      setHistoryIdx(nextIdx);
      setCliInput(terminalHistory[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx === -1) return;
      if (historyIdx >= terminalHistory.length - 1) {
        setHistoryIdx(-1);
        setCliInput('');
      } else {
        const nextIdx = historyIdx + 1;
        setHistoryIdx(nextIdx);
        setCliInput(terminalHistory[nextIdx]);
      }
    }
  };

  // Pasting several lines answers several prompts at once; blank lines inside are kept.
  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text').replace(/\r\n?/g, '\n');
    if (!text.includes('\n')) return;
    e.preventDefault();
    const lines = `${cliInput}${text}`.split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    if (lines.length) send(lines);
  };

  const isTerminalActive = activeOutputTab === 'terminal' || activeOutputTab === 'output';

  const classification = lastResult?.classification;
  const diagnosis =
    classification && classification.tier !== 'none' ? (
      <div className={`diagnosis diagnosis-${classification.tier}`}>
        <div className="diagnosis-head">
          <span className="diagnosis-tier">
            {classification.tier === 'syntax' ? 'Syntax error' : classification.tier === 'logic' ? 'Logic error' : 'Conceptual error'}
          </span>
          <span className="diagnosis-category">{classification.category}</span>
          {classification.line && (
            <button
              type="button"
              className="link-btn"
              onClick={() => setTargetPosition({ line: classification.line! })}
            >
              Go to line {classification.line}
            </button>
          )}
        </div>
        <code className="diagnosis-message">{classification.message}</code>
        <p className="diagnosis-hint">{classification.suggestion}</p>
      </div>
    ) : null;

  const inlineInput = (
    <input
      ref={inputRef}
      type="text"
      className="terminal-inline-input"
      value={cliInput}
      onChange={(e) => setCliInput(e.target.value)}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      aria-label="Input for the program"
      placeholder="type here and press Enter"
      autoComplete="off"
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
    />
  );

  return (
    <div className="panel" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Header Tab Bar */}
      <div className="tab-bar">
        <button
          className={`tab ${isTerminalActive ? 'active' : ''}`}
          onClick={() => setActiveOutputTab('terminal')}
        >
          <TerminalIcon size={13} />
          Terminal
        </button>

        <button
          className={`tab ${activeOutputTab === 'input' ? 'active' : ''}`}
          onClick={() => setActiveOutputTab('input')}
          title="Give the program all of its input at once"
        >
          <Keyboard size={13} />
          Input
          {programInput.trim() && <span className="tab-dot" aria-label="(in use)" />}
        </button>

        <button
          className={`tab ${activeOutputTab === 'problems' ? 'active' : ''}`}
          onClick={() => setActiveOutputTab('problems')}
        >
          <CircleX size={13} />
          Problems
          {totalProblems > 0 && (
            <span
              className={`badge ${errorCount > 0 ? 'badge-error' : 'badge-warning'}`}
              style={{ marginLeft: 6 }}
            >
              {totalProblems}
            </span>
          )}
        </button>

        <div style={{ flex: 1 }} />

        {/* Execution status badges */}
        {lastResult && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginRight: 8 }}>
            {lastResult.time && (
              <span className="badge badge-info">
                <Clock size={10} />
                {lastResult.time}s
              </span>
            )}
            {lastResult.memory && (
              <span className="badge badge-info">
                <MemoryStick size={10} />
                {(lastResult.memory / 1024).toFixed(1)}MB
              </span>
            )}
            <span
              className={`badge ${
                lastResult.status.id === 3 ? 'badge-success' : 'badge-error'
              }`}
            >
              {lastResult.status.id === 3 ? <CircleCheck size={10} /> : <CircleX size={10} />}
              {lastResult.status.description}
            </span>
          </div>
        )}

        <button className="btn-icon" onClick={clearOutput} title="Clear terminal">
          <Trash2 size={14} />
        </button>
      </div>

      {/* Content Area */}
      <div style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
        {isTerminalActive ? (
          <div className="terminal-container" onClick={() => isWaitingForInput && inputRef.current?.focus()}>
            <div className="terminal-scroll-area" ref={scrollRef}>
              {output.length === 0 && !isRunning ? (
                <div className="terminal-empty">
                  Press <strong>Run</strong> (⌘↵ / Ctrl+↵) to run your program. If it asks for input, type your answer here and press Enter.
                </div>
              ) : (
                toBlocks(output).map((block, i, blocks) => {
                  if (block.kind === 'stream') {
                    const isLast = i === blocks.length - 1;
                    return (
                      <div key={i} className="terminal-line terminal-stdout">
                        {block.parts.map((part, j) => {
                          // A line break at the very end only matters when the input box follows it.
                          const text =
                            j === block.parts.length - 1 && !(isLast && isWaitingForInput) ? part.text.replace(/\n$/, '') : part.text;
                          return part.typed ? (
                            <span key={j} className="terminal-typed">{text}</span>
                          ) : (
                            <span key={j}>{text}</span>
                          );
                        })}
                        {isLast && isWaitingForInput && inlineInput}
                      </div>
                    );
                  }
                  const cls =
                    block.type === 'system'
                      ? 'terminal-system'
                      : block.type === 'success'
                      ? 'terminal-success'
                      : 'terminal-stderr';
                  return (
                    <div key={i} className={`terminal-line ${cls}`}>
                      {block.text}
                    </div>
                  );
                })
              )}

              {/* The program asked for input before printing anything (or after a message line). */}
              {isWaitingForInput && output[output.length - 1]?.type !== 'stdout' && output[output.length - 1]?.type !== 'stdin' && (
                <div className="terminal-line terminal-stdout">{inlineInput}</div>
              )}

              {isWaitingForInput && (
                <div className="terminal-input-hint">
                  <span>The program is waiting for input.</span>
                  <span><kbd>Enter</kbd> send</span>
                  <button type="button" className="link-btn" onClick={() => send(cliInput ? [cliInput] : [], true)}>
                    <kbd>Ctrl</kbd>+<kbd>D</kbd> end input
                  </button>
                  <button type="button" className="link-btn" onClick={() => (onStop ? onStop() : setIsWaitingForInput(false))}>
                    <kbd>Esc</kbd> stop
                  </button>
                </div>
              )}

              {isRunning && (
                <div className="terminal-line terminal-system terminal-running">
                  <span className="terminal-spinner" aria-hidden /> Running…
                </div>
              )}

              {!isRunning && !isWaitingForInput && diagnosis && <div className="terminal-diagnosis">{diagnosis}</div>}
            </div>
          </div>
        ) : activeOutputTab === 'input' ? (
          <div className="program-input">
            <div className="program-input-head">
              <div>
                <strong>Program input</strong>
                <p>
                  Paste everything your program reads, one value or line per line. When this box has text, <strong>Run</strong> gives
                  it all to the program at once, the way online judges do, instead of asking in the terminal.
                </p>
              </div>
              {programInput && (
                <button type="button" className="link-btn" onClick={() => setProgramInput('')}>
                  Clear
                </button>
              )}
            </div>
            <textarea
              className="program-input-box"
              value={programInput}
              onChange={(e) => setProgramInput(e.target.value)}
              placeholder={'For example:\n3\n10 20 30'}
              spellCheck={false}
              aria-label="Program input"
            />
            <div className="program-input-foot">
              {programInput.trim()
                ? 'Run will use this input. Empty the box to type input in the terminal instead.'
                : 'Empty: Run asks for input in the terminal whenever the program needs it.'}
            </div>
          </div>
        ) : (
          /* Problems Tab */
          <div style={{ padding: '8px 16px', overflowY: 'auto', height: '100%' }}>
            {diagnosis}
            {syntaxProblems.length > 0 ? (
              <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingBottom: 6,
                    borderBottom: '1px solid var(--border)',
                    marginBottom: 4,
                  }}
                >
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Editor checks: {errorCount} {errorCount === 1 ? 'error' : 'errors'}
                    {warningCount > 0 ? `, ${warningCount} ${warningCount === 1 ? 'warning' : 'warnings'}` : ''}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text-faint)' }}>
                    Click an item to jump to code
                  </span>
                </div>

                {syntaxProblems.map((prob) => {
                  const isError = prob.severity === 'error';
                  return (
                    <div
                      key={prob.id}
                      className={`problem-card ${isError ? 'problem-card-error' : 'problem-card-warning'}`}
                      onClick={() => setTargetPosition({ line: prob.line, column: prob.column })}
                      title="Click to jump to line"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {isError ? (
                            <CircleX size={13} style={{ color: 'var(--accent-danger)' }} />
                          ) : (
                            <AlertTriangle size={13} style={{ color: 'var(--accent-warning)' }} />
                          )}
                          <span
                            className={`badge ${isError ? 'badge-error' : 'badge-warning'}`}
                            style={{ fontSize: 10, padding: '1px 6px' }}
                          >
                            {prob.category}
                          </span>
                          <span
                            style={{
                              fontSize: 11,
                              fontFamily: 'var(--font-mono)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            main.{fileExt}:{prob.line}:{prob.column}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--brand-light)' }}>
                          <span>Jump</span>
                          <ArrowRight size={11} />
                        </div>
                      </div>

                      <div
                        style={{
                          fontSize: 12,
                          fontFamily: 'var(--font-mono)',
                          color: isError ? 'var(--accent-danger-light)' : 'var(--accent-warning)',
                          lineHeight: 1.4,
                        }}
                      >
                        {prob.message}
                      </div>

                      {prob.suggestion && (
                        <div
                          style={{
                            fontSize: 11,
                            color: 'var(--text-secondary)',
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 5,
                            marginTop: 2,
                          }}
                        >
                          <Lightbulb size={12} style={{ color: 'var(--brand-light)', flexShrink: 0, marginTop: 1 }} />
                          <span>{prob.suggestion}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : diagnosis ? null : (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: '100%',
                  color: 'var(--text-tertiary)',
                  fontSize: 13,
                  gap: 8,
                }}
              >
                <CircleCheck size={28} style={{ color: 'var(--accent-success)' }} />
                <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>No problems found</span>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Run your code to check it. Any error will be explained here.
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
