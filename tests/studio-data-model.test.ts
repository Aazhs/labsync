import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureBoard, fixtureBoardFile } from '../src/lib/studio/fixtures';
import { CANVAS_OBJECT_TYPES, SCHEMA_VERSION, validateBoard } from '../src/lib/studio/model';
import { boardToFile, parseBoardFile } from '../src/lib/studio/ExportManager';

test('the fixture board has one of every object type and is valid', () => {
  const file = fixtureBoardFile();
  const types = new Set(file.pages.flatMap((p) => p.objects.map((o) => o.type)));
  for (const t of CANVAS_OBJECT_TYPES) assert.ok(types.has(t), `fixture is missing a ${t}`);
  const result = validateBoard(file);
  assert.equal(result.ok, true, result.ok ? '' : result.error);
});

test('JSON export then import gives back the same board', () => {
  const { board, pages } = fixtureBoard();
  const text = JSON.stringify(boardToFile(board, pages));
  const result = parseBoardFile(text);
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.deepEqual(result.file.board, board);
  assert.deepEqual(result.file.pages, pages);
});

test('export keeps the board page order', () => {
  const { board, pages } = fixtureBoard();
  const file = boardToFile({ ...board, pageIds: [...board.pageIds].reverse() }, pages);
  assert.deepEqual(file.pages.map((p) => p.id), [...board.pageIds].reverse());
});

function expectError(mutate: (f: ReturnType<typeof fixtureBoardFile>) => unknown, pattern: RegExp) {
  const f = fixtureBoardFile();
  const data = mutate(f) ?? f;
  const result = validateBoard(data);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, pattern);
}

test('import refuses bad files with a clear message', () => {
  assert.match((parseBoardFile('not json') as { error: string }).error, /not valid JSON/);
  expectError(() => ({ hello: 'world' }), /not a Faculty Studio board/);
  expectError(() => [], /not a Faculty Studio board/);
  expectError((f) => void (f.schemaVersion = SCHEMA_VERSION + 1), /newer version/);
  expectError((f) => void (f.pages = []), /no pages/);
  expectError((f) => void (f.board.pageIds = ['x']), /page list does not match/);
  expectError((f) => void (f.pages[1].boardId = 'other'), /different board/);
  expectError((f) => void ((f.pages[0] as { background: string }).background = 'neon'), /unknown background/);
  expectError((f) => void ((f.pages[0].objects[0] as { type: string }).type = 'video'), /unknown type "video"/);
  expectError((f) => void ((f.pages[0].objects[0] as { x: unknown }).x = 'left'), /invalid x/);
  expectError((f) => void f.pages[0].objects.push({ ...f.pages[0].objects[1] }), /two objects with the id/);
  expectError((f) => {
    const s = f.pages[0].objects.find((o) => o.type === 'stroke') as { points: unknown };
    s.points = [[1, 2]];
  }, /invalid stroke points/);
});
