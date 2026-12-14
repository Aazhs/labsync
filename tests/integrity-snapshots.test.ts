import assert from 'node:assert/strict';
import test from 'node:test';
import { integrityReferences, integritySnapshots } from '../src/lib/integritySnapshots';
import type { LabLobby, LabStudent } from '../src/lib/lobbyService';

const room = '123456';
const lab: LabLobby = {
  id: 'lab-id',
  room_code: room,
  title: 'Lab',
  course: 'Programming',
  teacher_name: 'Instructor',
  language: 'cpp',
  status: 'active',
  created_at: '2026-11-20T00:00:00Z',
  starter_code: 'int main() {}',
  broadcast_code: 'int main() { return 0; }',
};

test('integrity review separates project files and restricts evidence to the selected room', () => {
  const student: LabStudent = {
    id: 'seat-id',
    student_name: 'Student',
    prn: '1',
    room_code: room,
    status: 'coding',
    joined_at: lab.created_at,
    last_seen_at: lab.created_at,
    current_file: 'test.py',
    code_snapshot: '// ===== main.cpp =====\n\nint main() {}\n\n\n// ===== test.py =====\nprint(1)\n',
  };
  const files = integritySnapshots(lab, [student, { ...student, id: 'other', room_code: '654321' }]);
  assert.deepEqual(files.map(({ filename, language, code }) => [filename, language, code]), [
    ['main.cpp', 'cpp', '\nint main() {}\n'],
    ['test.py', 'python', 'print(1)\n'],
  ]);
  assert.notEqual(files[0].id, files[1].id);
  assert.equal(files[0].studentId, files[1].studentId);
});

test('single-file code stays on its original line numbers and lab references use the entry language', () => {
  const files = integritySnapshots(lab, [{
    id: 'seat-id',
    student_name: 'Student',
    prn: '1',
    room_code: room,
    status: 'coding',
    joined_at: lab.created_at,
    last_seen_at: lab.created_at,
    code_snapshot: '// ===== Lesson =====\nint main() {}',
  }]);
  assert.equal(files[0].code, '// ===== Lesson =====\nint main() {}');
  assert.equal(files[0].language, 'cpp');
  assert.deepEqual(integrityReferences(lab).slice(-2), [
    { language: 'cpp', code: lab.starter_code },
    { language: 'cpp', code: lab.broadcast_code },
  ]);
});
