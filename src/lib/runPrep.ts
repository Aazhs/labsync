// Prepares student code for the batch runner (Judge0) so it behaves like a real terminal.
//
// Judge0 runs a program once with all of its input up front. The IDE makes that feel
// interactive: when the program reads past the input it was given, the run stops with
// WAITING_MARKER, the terminal asks the student for the next line, and the program is run
// again with everything typed so far. A real terminal would block on that read instead.
//
// Every language follows the same rule, whatever API the student used to read input
// (input(), sys.stdin, readline, fs.readFileSync(0), prompt(), scanf, getchar, fgets, cin,
// getline, Scanner, BufferedReader): reading at the end of the input means "ask for more".
// When the student ends the input (Ctrl+D, or runs with the Input tab), `interactive` is
// false and programs see a normal end of file, so "read until EOF" loops finish.
//
// The guards never change the line numbers students see: C, C++, Java and JavaScript keep
// their lines (#line, same-line insertion, appended classes); Python's prelude is removed
// from error messages by fixLineNumbers.

export const WAITING_MARKER = '[LabSync:WAITING_INPUT]';
export const WAITING_EXIT_CODE = 42;

export type RunLanguage = 'python' | 'javascript' | 'c' | 'cpp' | 'java';

export interface PreparedProgram {
  code: string;
  /** Lines added above the student's code; error messages are shifted back by this much. */
  lineOffset: number;
  /** Text put in front of the student's first line (JavaScript); removed from error messages. */
  linePrefix?: string;
}

// ─── Python ────────────────────────────────────────────────────────────────────

// Single-underscore names: double-underscore names inside a class body would be mangled.
const PYTHON_STDIN_GUARD = `import sys as _ls_sys, os as _ls_os
class _LabSyncStdin:
    def __init__(self, f): self._f = f
    def _wait(self):
        try: _ls_sys.stdout.flush()
        except Exception: pass
        _ls_sys.stderr.write(${JSON.stringify(WAITING_MARKER + '\n')}); _ls_sys.stderr.flush(); _ls_os._exit(${WAITING_EXIT_CODE})
    def readline(self, *a):
        line = self._f.readline(*a)
        if not line: self._wait()
        return line
    def read(self, *a):
        data = self._f.read(*a)
        if not data: self._wait()
        return data
    def readlines(self, *a):
        lines = self._f.readlines(*a)
        if not lines: self._wait()
        return lines
    def __iter__(self): return self
    def __next__(self): return self.readline()
    def __getattr__(self, name): return getattr(self._f, name)
_ls_sys.stdin = _LabSyncStdin(_ls_sys.stdin)
`;

function preparePython(code: string, interactive: boolean): PreparedProgram {
  let body = code;
  const hasMainDef = /^\s*(def|async\s+def)\s+main\s*\(/m.test(body);
  const hasEntrypoint = /__name__\s*==\s*['"]__main__['"]/.test(body) || /^main\s*\(/m.test(body);
  if (hasMainDef && !hasEntrypoint) body = `${body}\n\nif __name__ == "__main__":\n    main()\n`;
  // `from __future__` must stay first in the file; such programs fall back to EOFError detection.
  if (!interactive || /^\s*from\s+__future__\s+import/m.test(body)) return { code: body, lineOffset: 0 };
  return { code: PYTHON_STDIN_GUARD + body, lineOffset: PYTHON_STDIN_GUARD.split('\n').length - 1 };
}

/** Python entry-point guard only, for the visualiser's recordings. */
export function preparePythonEntrypoint(code: string): string {
  return preparePython(code, false).code;
}

// ─── JavaScript (Node.js) ──────────────────────────────────────────────────────

// Written readably here and collapsed onto one line, which is put in front of the student's
// first line so no line numbers move (every statement ends with ';', no line comments).
// - fs.readFileSync(0 | '/dev/stdin') with nothing left waits for input.
// - readline: lines that arrive while no question is pending are queued for the next question
//   (a piped program would otherwise lose them, e.g. `await ask()` chains). When the input
//   ends with a question pending, or with 'line' handlers still listening, the program waits
//   for input before it sees 'close'.
// - process.stdin 'end' with no data at all waits for input.
// - prompt() and require('prompt-sync') read a line synchronously, as students expect.
// The marker is split so that Node's error output, which prints line 1, never contains it.
const JAVASCRIPT_STDIN_GUARD = `;(function(){
var fs=require('fs'),Mod=require('module'),rl=require('readline');
var W=function(){try{fs.writeSync(2,'[LabSync:'+'WAITING_INPUT]\\n');}catch(e){}process.exit(${WAITING_EXIT_CODE});};
var rfs=fs.readFileSync;
fs.readFileSync=function(p){var r=rfs.apply(this,arguments);if((p===0||p==='/dev/stdin')&&r.length===0){W();}return r;};
var ended=false,ifaces=0;
var ci=rl.createInterface;
rl.createInterface=function(){
  var i=ci.apply(this,arguments),queue=[],pending=0;ifaces++;
  var oe=i.emit;i.emit=function(ev,l){
    if(ev==='line'&&!pending&&this.listenerCount('line')===0){queue.push(l);return true;}
    if(ev==='close'&&ended&&!queue.length&&(pending>0||this.listenerCount('line')>0)){W();}
    return oe.apply(this,arguments);};
  var oq=i.question;i.question=function(){
    var a=[].slice.call(arguments),cb=a[a.length-1],q=a[0],out=this.output;
    if(queue.length){var l=queue.shift();if(out&&q){out.write(String(q));}process.nextTick(function(){cb(l);});return;}
    if(ended){if(out&&q){out.write(String(q));}W();}
    pending++;a[a.length-1]=function(){pending--;return cb.apply(this,arguments);};
    return oq.apply(this,a);};
  return i;};
var d=Object.getOwnPropertyDescriptor(process,'stdin');
if(d&&d.get){var g=d.get;Object.defineProperty(process,'stdin',{configurable:true,enumerable:d.enumerable,get:function(){
  var s=g.call(process);
  if(!s.__labsync){s.__labsync=1;var n=0,se=s.emit;s.emit=function(ev,chunk){
    if(ev==='data'&&chunk){n+=chunk.length;}
    if(ev==='end'){ended=true;if(n===0&&ifaces===0){W();}}
    return se.apply(this,arguments);};}
  return s;}});}
var buf='';
function line(){for(;;){
  var k=buf.indexOf('\\n');if(k>=0){var l=buf.slice(0,k);buf=buf.slice(k+1);return l.replace(/\\r$/,'');}
  var b=Buffer.alloc(4096),n;try{n=fs.readSync(0,b,0,4096,null);}catch(e){if(e.code==='EAGAIN'){continue;}if(e.code==='EOF'){n=0;}else{throw e;}}
  if(n===0){if(buf){var rest=buf;buf='';return rest;}W();}
  buf+=b.toString('utf8',0,n);}}
function prompt(q){if(q!==undefined&&q!==null){process.stdout.write(String(q));}return line();}
global.prompt=prompt;
var ol=Mod._load;Mod._load=function(req){if(req==='prompt-sync'){return function(){var p=function(q){return prompt(q);};p.hide=p;p.history=function(){return p;};return p;};}return ol.apply(this,arguments);};
})();`.replace(/\n\s*/g, '');

// Without the guard, prompt() still works: it returns null at the end of the input.
const JAVASCRIPT_PROMPT_ONLY = `;(function(){
var fs=require('fs'),Mod=require('module');
var buf='',eof=false;
function line(){for(;;){
  var k=buf.indexOf('\\n');if(k>=0){var l=buf.slice(0,k);buf=buf.slice(k+1);return l.replace(/\\r$/,'');}
  if(eof){if(buf){var rest=buf;buf='';return rest;}return null;}
  var b=Buffer.alloc(4096),n;try{n=fs.readSync(0,b,0,4096,null);}catch(e){if(e.code==='EAGAIN'){continue;}if(e.code==='EOF'){n=0;}else{throw e;}}
  if(n===0){eof=true;}else{buf+=b.toString('utf8',0,n);}}}
function prompt(q){if(q!==undefined&&q!==null){process.stdout.write(String(q));}return line();}
global.prompt=prompt;
var ol=Mod._load;Mod._load=function(req){if(req==='prompt-sync'){return function(){var p=function(q){return prompt(q);};p.hide=p;p.history=function(){return p;};return p;};}return ol.apply(this,arguments);};
})();`.replace(/\n\s*/g, '');

function prepareJavaScript(code: string, interactive: boolean): PreparedProgram {
  // A shebang or 'use strict' must stay first; leave those files alone.
  if (/^\s*(#!|['"]use strict['"])/.test(code)) return { code, lineOffset: 0 };
  const prefix = interactive ? JAVASCRIPT_STDIN_GUARD : JAVASCRIPT_PROMPT_ONLY;
  return { code: prefix + code, lineOffset: 0, linePrefix: prefix };
}

/**
 * Node prints the source line of an error on line 1 (cut to about 1,000 characters, so only the
 * guard shows), and stack positions on line 1 count the guard's columns. Put the student's own
 * first line back, point the caret at the right column, and move the columns back.
 */
export function stripLinePrefix(text: string | null, prefix: string | undefined, firstLine: string): string | null {
  if (!text || !prefix) return text;
  const head = prefix.slice(0, 48);
  let column = 0;
  const fixed = text.replace(/(\.js:1:)(\d+)/g, (all, start: string, col: string) => {
    const c = Number(col) - prefix.length;
    if (c < 1) return all;
    column ||= c;
    return `${start}${c}`;
  });
  const lines = fixed.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith(head)) continue;
    lines[i] = firstLine;
    if (lines[i + 1] !== undefined && /^\s*\^*\s*$/.test(lines[i + 1])) {
      if (column) lines[i + 1] = `${' '.repeat(column - 1)}^`;
      else lines.splice(i + 1, 1);
    }
  }
  return lines.join('\n');
}

// ─── C and C++ ─────────────────────────────────────────────────────────────────

const C_HELPERS = `static void __labsync_wait(void) { fflush(stdout); fputs(${JSON.stringify(WAITING_MARKER + '\n')}, stderr); _Exit(${WAITING_EXIT_CODE}); }
static int __labsync_scanf(int r) { if (r == EOF || feof(stdin)) __labsync_wait(); return r; }
static int __labsync_getchar(void) { int c = getchar(); if (c == EOF) __labsync_wait(); return c; }
static char *__labsync_fgets(char *b, int n, FILE *f) { char *r = fgets(b, n, f); if (!r && f == stdin) __labsync_wait(); return r; }
`;

const C_MACROS = `#undef getchar
#define scanf(...) __labsync_scanf(scanf(__VA_ARGS__))
#define getchar() __labsync_getchar()
#define fgets(b, n, f) __labsync_fgets(b, n, f)
`;

const C_STDIN_GUARD = `#include <stdio.h>
#include <stdlib.h>
${C_HELPERS}${C_MACROS}#line 1
`;

// cin stops with an exception at the end of the input; the terminate handler turns that into
// "waiting for input" (flushing cout first, which an abort would lose) and leaves every other
// uncaught exception to the normal handler. stdio reads get the same guards as C.
const CPP_STDIN_GUARD = `#include <iostream>
#include <exception>
#include <cstdio>
#include <cstdlib>
${C_HELPERS}namespace std { using ::__labsync_scanf; using ::__labsync_getchar; using ::__labsync_fgets; }
static std::terminate_handler __labsync_prev_terminate = nullptr;
static void __labsync_terminate() {
  if (std::exception_ptr e = std::current_exception()) {
    try { std::rethrow_exception(e); }
    catch (const std::ios_base::failure &) { if (std::cin.eof()) { std::cout.flush(); __labsync_wait(); } }
    catch (...) {}
  }
  if (__labsync_prev_terminate) __labsync_prev_terminate();
  std::abort();
}
struct __LabSyncStdinGuard {
  __LabSyncStdinGuard() { std::cin.exceptions(std::ios_base::eofbit); __labsync_prev_terminate = std::set_terminate(__labsync_terminate); }
};
static __LabSyncStdinGuard __labsync_stdin_guard;
${C_MACROS}#line 1
`;

const READS_STDIN = {
  c: /\b(scanf|getchar|fgets|stdin)\b/,
  cpp: /\b(cin|scanf|getchar|fgets|stdin)\b/,
};

function prepareC(code: string, interactive: boolean): PreparedProgram {
  if (!interactive || !READS_STDIN.c.test(code)) return { code, lineOffset: 0 };
  return { code: C_STDIN_GUARD + code, lineOffset: 0 };
}

function prepareCpp(code: string, interactive: boolean): PreparedProgram {
  if (!interactive || !READS_STDIN.cpp.test(code)) return { code, lineOffset: 0 };
  return { code: CPP_STDIN_GUARD + code, lineOffset: 0 };
}

// ─── Java ──────────────────────────────────────────────────────────────────────

const JAVA_STDIN_CLASS = `
class __LabSyncStdin extends java.io.InputStream {
  private final java.io.InputStream in;
  private __LabSyncStdin(java.io.InputStream in) { this.in = in; }
  static void install() { if (!(System.in instanceof __LabSyncStdin)) System.setIn(new __LabSyncStdin(System.in)); }
  private static void waitForInput() { System.out.flush(); System.err.print(${JSON.stringify(WAITING_MARKER + '\n')}); System.err.flush(); Runtime.getRuntime().halt(${WAITING_EXIT_CODE}); }
  @Override public int read() throws java.io.IOException { int c = in.read(); if (c < 0) waitForInput(); return c; }
  @Override public int read(byte[] b, int off, int len) throws java.io.IOException { if (len == 0) return 0; int n = in.read(b, off, len); if (n < 0) waitForInput(); return n; }
  @Override public int available() throws java.io.IOException { return in.available(); }
}
`;

/** Index of the `}` matching the `{` at `open`, skipping strings, chars and comments; Infinity if unbalanced. */
function matchingBrace(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (ch === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2); if (i < 0) break; i++; continue; }
    if (ch === '"' || ch === "'") {
      if (ch === '"' && src.startsWith('"""', i)) { i = src.indexOf('"""', i + 3); if (i < 0) break; i += 2; continue; }
      for (i++; i < src.length && src[i] !== ch && src[i] !== '\n'; i++) if (src[i] === '\\') i++;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return i;
  }
  return Infinity;
}

/**
 * Java on Judge0 is compiled as Main.java and started with `java Main`. Students often paste
 * code whose main class has another name (Solution, GFG, the file name from their IDE) or a
 * package line; both would fail before running a single line, so they are handled here.
 */
function prepareJava(code: string, interactive: boolean): PreparedProgram {
  // A package line makes `java Main` miss the class. Blank it, keeping the line.
  let out = code.replace(/^([ \t]*)package\s+[\w.]+\s*;/m, '$1');

  const mainAt = out.search(/\bstatic\s+(?:final\s+)?(?:public\s+)?void\s+main\s*\(/);
  if (mainAt < 0) return { code: out, lineOffset: 0 };

  // The class that declares main: the innermost class whose body contains it (a nested
  // `static class Node` declared before main must not be picked).
  const header = /\bclass\s+([A-Za-z_$][\w$]*)[^{;]*\{/g;
  let mainClass: { name: string; braceEnd: number } | null = null;
  for (let m = header.exec(out); m && m.index < mainAt; m = header.exec(out)) {
    const braceEnd = m.index + m[0].length;
    if (matchingBrace(out, braceEnd - 1) > mainAt) mainClass = { name: m[1], braceEnd };
  }
  if (!mainClass) return { code: out, lineOffset: 0 };

  if (interactive) {
    // Same line as the class's opening brace, so line numbers do not move.
    out = `${out.slice(0, mainClass.braceEnd)} static { __LabSyncStdin.install(); }${out.slice(mainClass.braceEnd)}`;
  }

  if (mainClass.name !== 'Main' && !/\bclass\s+Main\b/.test(out)) {
    const name = mainClass.name.replace(/\$/g, '\\$');
    out = out.replace(new RegExp(`\\bpublic\\s+((?:(?:final|abstract|strictfp)\\s+)*class\\s+${name}\\b)`), '$1');
    out += `\nclass Main { public static void main(String[] args) throws Exception { ${mainClass.name}.main(args); } }\n`;
  }
  if (interactive) out += JAVA_STDIN_CLASS;
  return { code: out, lineOffset: 0 };
}

// ─── Entry points ──────────────────────────────────────────────────────────────

export function prepareProgram(code: string, language: RunLanguage, interactive: boolean): PreparedProgram {
  switch (language) {
    case 'python':
      return preparePython(code, interactive);
    case 'javascript':
      return prepareJavaScript(code, interactive);
    case 'c':
      return prepareC(code, interactive);
    case 'cpp':
      return prepareCpp(code, interactive);
    case 'java':
      return prepareJava(code, interactive);
  }
}

/** Shifts Python traceback line numbers back over the prelude ("File "script.py", line 12"). */
export function fixLineNumbers(text: string | null, offset: number): string | null {
  if (!text || !offset) return text;
  return text.replace(/(File "[^"]*", line )(\d+)/g, (all, head: string, n: string) => {
    const line = Number(n) - offset;
    return line >= 1 ? `${head}${line}` : all;
  });
}

/** Judge0's shell wrapper adds noise to crash messages ("run.sh: line 1:     3 Segmentation fault ... ./a.out"). */
export function cleanRuntimeMessage(text: string | null): string | null {
  if (!text) return text;
  return text.replace(/^run\.sh: line \d+:\s+\d+\s+(.+?)\s+(?:\(core dumped\)\s+)?\S*a\.out\s*$/gm, (_all, what: string) =>
    /segmentation fault/i.test(what)
      ? 'Segmentation fault: the program read or wrote memory it does not own (a bad pointer or an index outside an array).'
      : what,
  );
}

/** True when the program stopped to wait for input: the marker on a line of its own. */
export function hasWaitingMarker(text: string | null): boolean {
  return Boolean(text && text.split('\n').some((line) => line.trim() === WAITING_MARKER));
}
