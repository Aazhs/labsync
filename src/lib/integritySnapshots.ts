import type { LabLobby, LabStudent } from './lobbyService';
import { getDefaultFiles, getFileLanguage, LANGUAGES } from './store';

export interface IntegritySnapshot {
  id: string;
  studentId: string;
  studentName: string;
  filename: string;
  language: string;
  code: string;
}

/** The live roster stores one file as raw source, or concatenates multiple files with headings. */
function snapshotFiles(code: string, fallbackName: string) {
  const headings = [...code.matchAll(/^\/\/ ===== ([^\r\n]+?) =====\r?$/gm)].filter(
    ({ index }) => index === 0 || code.slice(index - 2, index) === '\n\n'
  );
  if (headings.length < 2 || headings[0].index !== 0) return [{ filename: fallbackName, code }];
  return headings.map((heading, i) => {
    const lineEnd = code.indexOf('\n', heading.index + heading[0].length);
    const next = headings[i + 1];
    return {
      filename: heading[1],
      code: lineEnd === -1 ? '' : code.slice(lineEnd + 1, next ? next.index - 2 : undefined),
    };
  });
}

export function integritySnapshots(lab: LabLobby, students: readonly LabStudent[]): IntegritySnapshot[] {
  const language = LANGUAGES.find((l) => l.name === lab.language);
  const entryName = language ? getDefaultFiles(language)[0].name : 'Code';
  return students.flatMap((student) => {
    const code = student.code_snapshot;
    if (student.room_code !== lab.room_code || !code?.trim()) return [];
    return snapshotFiles(code, student.current_file || entryName)
      .filter((file) => file.code.trim())
      .map((file, i) => ({
        ...file,
        id: JSON.stringify([student.id, file.filename, i]),
        studentId: student.id,
        studentName: student.student_name,
        language: file.filename === 'Code' ? lab.language : getFileLanguage(file.filename),
      }));
  });
}

export function integrityReferences(lab: LabLobby): { code: string; language: string }[] {
  const language = LANGUAGES.find((l) => l.name === lab.language);
  const defaults = language ? getDefaultFiles(language) : [];
  const entryLanguage = defaults[0]?.language ?? lab.language;
  const sharedCode = [lab.starter_code, lab.broadcast_code].filter((code): code is string => !!code?.trim());
  return [
    ...defaults.map(({ language, content }) => ({ language, code: content })),
    ...[...new Set(sharedCode)].map((code) => ({ code, language: entryLanguage })),
  ];
}
