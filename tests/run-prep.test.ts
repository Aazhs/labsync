import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanRuntimeMessage,
  fixLineNumbers,
  hasWaitingMarker,
  prepareProgram,
  stripLinePrefix,
  WAITING_MARKER,
} from '../src/lib/runPrep';

const lines = (s: string) => s.split('\n');

test('C and C++ guards keep line numbers with #line 1, and only when the program reads input', () => {
  const c = '#include <stdio.h>\nint main(){int a; scanf("%d",&a); printf("%d", a);}';
  const prepared = prepareProgram(c, 'c', true).code;
  const at = lines(prepared).indexOf('#line 1');
  assert.ok(at > 0);
  assert.deepEqual(lines(prepared).slice(at + 1), lines(c));
  assert.equal(prepareProgram('int main(){return 0;}', 'c', true).code, 'int main(){return 0;}');
  assert.equal(prepareProgram(c, 'c', false).code, c, 'no guard once the input is closed');

  const cpp = '#include <iostream>\nint main(){int a; std::cin >> a;}';
  const out = prepareProgram(cpp, 'cpp', true).code;
  assert.match(out, /std::cin\.exceptions/);
  assert.match(out, /set_terminate/);
  assert.ok(out.endsWith(`#line 1\n${cpp}`));
});

test('Python prelude is removed from traceback line numbers', () => {
  const { code, lineOffset } = prepareProgram('x = input()\nprint(y)', 'python', true);
  assert.ok(lineOffset > 0);
  assert.ok(code.endsWith('x = input()\nprint(y)'));
  const tb = `Traceback (most recent call last):\n  File "script.py", line ${lineOffset + 2}, in <module>\nNameError: name 'y' is not defined`;
  assert.match(fixLineNumbers(tb, lineOffset)!, /line 2, in <module>/);
  // A file with `from __future__` keeps it first, so it gets no prelude.
  assert.equal(prepareProgram('from __future__ import annotations\nprint(1)', 'python', true).lineOffset, 0);
  // def main() without a call still runs.
  assert.match(prepareProgram('def main():\n    print(1)', 'python', false).code, /if __name__ == "__main__":\n {4}main\(\)/);
});

test('JavaScript guard stays on line 1 and is hidden from error output', () => {
  const src = 'null.x';
  const { code, linePrefix } = prepareProgram(src, 'javascript', true);
  assert.ok(linePrefix && code === linePrefix + src);
  assert.ok(!linePrefix.includes('\n'));
  assert.ok(!linePrefix.includes(WAITING_MARKER), 'the marker must not appear in printed source');
  const shown = linePrefix.slice(0, 1000);
  const stderr = `/box/script.js:1\n${shown}\n\nTypeError: Cannot read property 'x' of null\n    at Object.<anonymous> (/box/script.js:1:${linePrefix.length + 6})`;
  const fixed = stripLinePrefix(stderr, linePrefix, src)!;
  assert.ok(!fixed.includes('LabSync'));
  assert.match(fixed, /^\/box\/script\.js:1\nnull\.x\n {5}\^\n/);
  assert.match(fixed, /script\.js:1:6\)/);
  // 'use strict' must stay first.
  assert.equal(prepareProgram("'use strict';\nconsole.log(1)", 'javascript', true).code, "'use strict';\nconsole.log(1)");
});

test('Java: the class that declares main gets the guard, nested classes are skipped, other names still run', () => {
  const nested = 'public class Main {\n  static class Node { int v; }\n  public static void main(String[] a) { new java.util.Scanner(System.in).nextInt(); }\n}';
  const out = prepareProgram(nested, 'java', true).code;
  assert.match(lines(out)[0], /^public class Main \{ static \{ __LabSyncStdin\.install\(\); \}/);
  assert.equal(lines(out)[1], '  static class Node { int v; }');
  assert.match(out, /class __LabSyncStdin extends java\.io\.InputStream/);

  const solution = 'package lab.one;\nimport java.util.*;\npublic class Solution {\n  public static void main(String[] a) { System.out.println(1); }\n}';
  const fixed = prepareProgram(solution, 'java', false).code;
  assert.equal(lines(fixed)[0], '', 'the package line is blanked, keeping line numbers');
  assert.match(fixed, /^class Solution \{/m);
  assert.match(fixed, /class Main \{ public static void main\(String\[\] args\) throws Exception \{ Solution\.main\(args\); \} \}/);
  assert.ok(!fixed.includes('__LabSyncStdin'), 'no guard once the input is closed');
});

test('messages: waiting marker only on its own line; crash noise is cleaned up', () => {
  assert.equal(hasWaitingMarker(`${WAITING_MARKER}\n`), true);
  assert.equal(hasWaitingMarker(`x = '${WAITING_MARKER}'`), false);
  assert.match(
    cleanRuntimeMessage('run.sh: line 1:     3 Segmentation fault      (core dumped) ./a.out\n')!,
    /^Segmentation fault: the program read or wrote memory/,
  );
});
