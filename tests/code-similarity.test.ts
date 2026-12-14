import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeCodeSimilarity } from '../src/lib/codeSimilarity';

const python = `def adjusted_total(samples):
    result = 0
    for sample in samples:
        if sample % 7 == 0:
            result += sample * 3
        else:
            result -= sample // 2
    return result
`;
const renamedPython = `# A different heading

def weighted_score(values):
    total=0 # starting value
    for value in values:
        if value%7==0:
            total+=value*3
        else:
            total-=value//2
    return total
`;

function submission(id: string, code: string, language = 'python', studentId?: string) {
  return { id, code, language, studentId };
}

test('matches renamed and reformatted code with line ranges in both originals', () => {
  const { pairs, analyzedCount } = analyzeCodeSimilarity([
    submission('a', python),
    submission('b', renamedPython),
  ]);

  assert.equal(analyzedCount, 2);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].score, 100);
  assert.equal(pairs[0].leftCoverage, 100);
  assert.equal(pairs[0].rightCoverage, 100);
  assert.deepEqual(pairs[0].evidence.map(({ left, right }) => [left, right]), [
    [{ startLine: 1, endLine: 8 }, { startLine: 3, endLine: 10 }],
  ]);
});

test('excludes starter and instructor code before comparing student work', () => {
  const starter = python;
  const shared = `def badges(levels):
    pending = []
    for name, level in levels:
        if level >= 14 and name:
            pending.append((name, level + 2))
    return pending
`;
  const first = `${starter}\n${shared}\nprint("ready")\n`;
  const second = `${renamedPython}\n${shared}\nraise RuntimeError("finished")\n`;
  const sources = [submission('a', first), submission('b', second)];
  assert.equal(analyzeCodeSimilarity(sources).pairs.length, 1);
  assert.equal(analyzeCodeSimilarity(sources, [{ code: starter, language: 'python' }]).pairs.length, 1);
  assert.deepEqual(analyzeCodeSimilarity(sources, [
    { code: starter, language: 'python' },
    { code: shared, language: 'python' },
  ]).pairs, []);
});

test('separates languages and skips fragments, unknown languages and the same student', () => {
  const result = analyzeCodeSimilarity([
    submission('a.py', python, 'python', 'alice'),
    submission('b.py', renamedPython, 'python', 'alice'),
    submission('tiny1.py', 'x = 0'),
    submission('tiny2.py', 'x = 0'),
    submission('unsupported', python, 'plaintext'),
    submission('large', ' '.repeat(65_000)),
    submission('a.js', 'function count(n) { let x = 0; for (let i = 0; i < n; i++) { x += i; } return x; }', 'javascript'),
  ]);
  assert.deepEqual(result, { pairs: [], pairCount: 0, analyzedCount: 3, skippedCount: 4 });
});

test('ranks full matches ahead of partial matches and reports asymmetric coverage', () => {
  const extra = `def make_greeting(name, prefix):
    title = name.strip().title()
    if title.endswith("!"):
        prefix = "[attention]"
    return f"{prefix} {title}"
`;
  const { pairs, pairCount } = analyzeCodeSimilarity([
    submission('a', python),
    submission('b', renamedPython),
    submission('c', `${extra}\n${python}`),
  ]);

  assert.equal(pairCount, 3);
  assert.deepEqual([pairs[0].leftId, pairs[0].rightId, pairs[0].score], ['a', 'b', 100]);
  const partial = pairs.find(({ leftId, rightId }) => leftId === 'a' && rightId === 'c');
  assert.ok(partial);
  assert.equal(partial.leftCoverage, 100);
  assert.ok(partial.rightCoverage < 75);
  assert.equal(partial.evidence[0].right.startLine, 7);
});

test('does not flag repeated statements with little variation', () => {
  const repetitive = 'console.log("hello");\n'.repeat(30);
  const result = analyzeCodeSimilarity([
    submission('a', repetitive, 'javascript'),
    submission('b', repetitive, 'javascript'),
  ]);
  assert.deepEqual(result.pairs, []);
});

test('caps returned pairs while counting all qualifying pairs', () => {
  const sources = Array.from({ length: 12 }, (_, index) => submission(String(index), python));
  const result = analyzeCodeSimilarity(sources);
  assert.equal(result.pairCount, 66);
  assert.equal(result.pairs.length, 50);
});
