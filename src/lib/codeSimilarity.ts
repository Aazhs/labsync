import { parse } from './visualiser/source';

export interface CodeSimilaritySource {
  code: string;
  language: string;
}

export interface CodeSimilaritySubmission extends CodeSimilaritySource {
  id: string;
  studentId?: string;
}

interface LineRange {
  startLine: number;
  endLine: number;
}

export interface CodeSimilarityPair {
  leftId: string;
  rightId: string;
  language: string;
  score: number;
  leftCoverage: number;
  rightCoverage: number;
  evidence: { left: LineRange; right: LineRange; tokenCount: number }[];
}

export interface CodeSimilarityResult {
  pairs: CodeSimilarityPair[];
  pairCount: number;
  analyzedCount: number;
  skippedCount: number;
}

interface Token extends LineRange {
  symbol: number;
}

interface Submission {
  id: string;
  studentId: string;
  language: string;
  tokens: Token[];
  fingerprints: (string | undefined)[];
  positions: Map<string, number[]>;
  eligibleTokens: number;
}

interface Match {
  left: number;
  right: number;
  length: number;
}

const SHINGLE_SIZE = 12;
const MIN_MATCH_TOKENS = 18;
const MAX_SHINGLE_REPETITIONS = 4;
const MAX_SOURCE_SIZE = 64_000;
const MAX_SOURCE_TOKENS = 4_000;
const MAX_TOTAL_SOURCE_SIZE = 2_000_000;
const MAX_TOTAL_TOKENS = 90_000;
const MAX_SUBMISSIONS = 120;
const MAX_REFERENCES = 8;
const MAX_PAIRS = 50;
const MAX_EVIDENCE = 5;

const identifierNodes = new Set([
  'Definition', 'FieldIdentifier', 'Identifier', 'VariableDefinition', 'VariableName',
]);
const atomicNodes = new Set([
  'AttributeValue', 'CharLiteral', 'CharacterLiteral', 'NumberLiteral', 'RegExp',
  'String', 'StringLiteral', 'SystemLibString', 'Text',
]);

function tokenize(source: string, language: string, symbols: Map<string, number>) {
  if (source.length > MAX_SOURCE_SIZE) return;
  const tree = parse(source, language);
  if (!tree) return;

  const tokens: Token[] = [];
  let line = 1;
  let scanned = 0;
  let consumed = 0;
  const lineAt = (offset: number) => {
    while (scanned < offset) {
      const char = source[scanned++];
      if (char === '\n' || (char === '\r' && source[scanned] !== '\n')) line++;
    }
    return line;
  };
  const append = (value: string, from: number, to: number, identifier = false) => {
    if (tokens.length > MAX_SOURCE_TOKENS) return;
    if (!symbols.has(value)) symbols.set(value, symbols.size + 1);
    tokens.push({
      symbol: symbols.get(value)! * (identifier ? -1 : 1),
      startLine: lineAt(from),
      endLine: lineAt(Math.max(from, to - 1)),
    });
  };
  const appendGap = (end: number) => {
    if (end <= consumed || tokens.length > MAX_SOURCE_TOKENS) return;
    // Some grammars omit punctuation such as C/C++ semicolons from their trees.
    for (const match of source.slice(consumed, end).matchAll(/\w+|[^\s]/gu)) {
      if (tokens.length > MAX_SOURCE_TOKENS) break;
      const from = consumed + match.index;
      append(match[0], from, from + match[0].length);
    }
    consumed = end;
  };

  tree.cursor().iterate(
    (ref) => {
      if (tokens.length > MAX_SOURCE_TOKENS) return false;
      if (ref.name.endsWith('Comment')) {
        appendGap(ref.from);
        consumed = ref.to;
        return false;
      }
      if (language === 'python' && ref.name === 'Body') {
        appendGap(ref.from);
        append('\0block', ref.from, ref.from);
      }
      if (!atomicNodes.has(ref.name) && ref.node.firstChild) return;
      if (ref.from >= ref.to || ref.from < consumed) return;

      appendGap(ref.from);
      const value = source.slice(ref.from, ref.to).trim();
      if (value) append(value, ref.from, ref.to, identifierNodes.has(ref.name));
      consumed = ref.to;
      return false;
    },
    (ref) => {
      if (language === 'python' && ref.name === 'Body') {
        appendGap(ref.to);
        const boundary = Math.max(ref.from, ref.to - 1);
        append('\0end-block', boundary, boundary);
      }
    },
  );
  appendGap(source.length);
  if (tokens.length <= MAX_SOURCE_TOKENS) return tokens;
}

function fingerprint(tokens: Token[]) {
  const identifiers: number[] = [];
  const values: number[] = [];
  const starts: string[] = [];

  for (let start = 0; start <= tokens.length - SHINGLE_SIZE; start++) {
    identifiers.length = 0;
    for (let i = 0; i < SHINGLE_SIZE; i++) {
      const symbol = tokens[start + i].symbol;
      if (symbol > 0) {
        values[i] = symbol;
        continue;
      }
      // Give identifiers local numbers and preserve repeated uses of the same name.
      const index = identifiers.indexOf(symbol);
      values[i] = index < 0 ? -identifiers.push(symbol) : -index - 1;
    }
    starts.push(values.join(','));
  }
  return starts;
}

function comparisonSource(
  source: CodeSimilaritySubmission,
  tokens: Token[],
  reference: Set<string> | undefined,
): Submission {
  const starts = fingerprint(tokens);
  const excluded = new Uint8Array(tokens.length);
  if (reference?.size) {
    starts.forEach((key, start) => {
      if (reference.has(key)) excluded.fill(1, start, start + SHINGLE_SIZE);
    });
  }

  const positions = new Map<string, number[]>();
  const fingerprints = starts.map((key, start) => {
    if (excluded.subarray(start, start + SHINGLE_SIZE).includes(1)) return undefined;
    const occurrences = positions.get(key);
    if (!occurrences) positions.set(key, [start]);
    else if (occurrences.length <= MAX_SHINGLE_REPETITIONS) occurrences.push(start);
    return key;
  });
  for (const [key, occurrences] of positions) {
    if (occurrences.length > MAX_SHINGLE_REPETITIONS) positions.delete(key);
  }

  return {
    id: source.id,
    studentId: source.studentId ?? source.id,
    language: source.language,
    tokens,
    fingerprints,
    positions,
    eligibleTokens: tokens.length - excluded.reduce((total, value) => total + value, 0),
  };
}

function matches(left: Submission, right: Submission) {
  const runs: Match[] = [];
  const active = new Map<number, Match>();
  left.fingerprints.forEach((key, index) => {
    if (!key || !left.positions.has(key)) return;
    for (const other of right.positions.get(key) ?? []) {
      const offset = other - index;
      const run = active.get(offset);
      if (run && run.left + run.length - SHINGLE_SIZE + 1 === index) {
        run.length++;
      } else {
        if (run && run.length >= MIN_MATCH_TOKENS) runs.push(run);
        active.set(offset, { left: index, right: other, length: SHINGLE_SIZE });
      }
    }
  });
  for (const run of active.values()) {
    if (run.length >= MIN_MATCH_TOKENS) runs.push(run);
  }
  runs.sort((a, b) => b.length - a.length || a.left - b.left || a.right - b.right);

  // A repeated fragment contributes to coverage at most once on either side.
  const usedLeft = new Uint8Array(left.tokens.length);
  const usedRight = new Uint8Array(right.tokens.length);
  return runs.filter(({ left, right, length }) => {
    if (
      usedLeft.subarray(left, left + length).includes(1)
      || usedRight.subarray(right, right + length).includes(1)
    ) return false;
    usedLeft.fill(1, left, left + length);
    usedRight.fill(1, right, right + length);
    return true;
  });
}

function compare(left: Submission, right: Submission): CodeSimilarityPair | undefined {
  const runs = matches(left, right);
  if (!runs.length) return;
  const shared = runs.reduce((total, run) => total + run.length, 0);
  const score = Math.round(200 * shared / (left.eligibleTokens + right.eligibleTokens));
  if (score < 30 && shared < 50) return;

  return {
    leftId: left.id,
    rightId: right.id,
    language: left.language,
    score,
    leftCoverage: Math.round(100 * shared / left.eligibleTokens),
    rightCoverage: Math.round(100 * shared / right.eligibleTokens),
    evidence: runs.slice(0, MAX_EVIDENCE).map((run) => ({
      left: {
        startLine: left.tokens[run.left].startLine,
        endLine: left.tokens[run.left + run.length - 1].endLine,
      },
      right: {
        startLine: right.tokens[run.right].startLine,
        endLine: right.tokens[run.right + run.length - 1].endLine,
      },
      tokenCount: run.length,
    })),
  };
}

function normalizeLanguage(language: string) {
  return language === 'web' ? 'html' : language;
}

export function analyzeCodeSimilarity(
  submissions: readonly CodeSimilaritySubmission[],
  references?: CodeSimilaritySource | readonly CodeSimilaritySource[],
): CodeSimilarityResult {
  const symbols = new Map<string, number>();
  const referenceFingerprints = new Map<string, Set<string>>();
  const unavailableReferences = new Set<string>();
  const baselines = references ? ('code' in references ? [references] : references) : [];
  baselines.forEach(({ code, language: sourceLanguage }, index) => {
    if (!code.trim()) return;
    const language = normalizeLanguage(sourceLanguage);
    const tokens = index < MAX_REFERENCES ? tokenize(code, language, symbols) : undefined;
    if (!tokens) {
      unavailableReferences.add(language);
      return;
    }
    const fingerprints = referenceFingerprints.get(language) ?? new Set<string>();
    for (const key of fingerprint(tokens)) fingerprints.add(key);
    referenceFingerprints.set(language, fingerprints);
  });

  const groups = new Map<string, Submission[]>();
  const ids = new Set<string>();
  let totalSourceSize = 0;
  let totalTokens = 0;
  for (const source of submissions) {
    if (ids.size >= MAX_SUBMISSIONS) break;
    const language = normalizeLanguage(source.language);
    if (
      ids.has(source.id) || unavailableReferences.has(language) || source.code.length > MAX_SOURCE_SIZE
      || totalSourceSize + source.code.length > MAX_TOTAL_SOURCE_SIZE
    ) continue;
    totalSourceSize += source.code.length;
    const tokens = tokenize(source.code, language, symbols);
    if (!tokens || tokens.length < MIN_MATCH_TOKENS || totalTokens + tokens.length > MAX_TOTAL_TOKENS) continue;
    const document = comparisonSource({ ...source, language }, tokens, referenceFingerprints.get(language));
    if (document.eligibleTokens < MIN_MATCH_TOKENS || !document.positions.size) continue;
    totalTokens += tokens.length;
    ids.add(source.id);
    const group = groups.get(language) ?? [];
    group.push(document);
    groups.set(language, group);
  }

  const pairs: CodeSimilarityPair[] = [];
  for (const group of groups.values()) {
    group.forEach((left, index) => {
      for (let i = index + 1; i < group.length; i++) {
        const right = group[i];
        if (left.studentId === right.studentId) continue;
        const pair = compare(left, right);
        if (pair) pairs.push(pair);
      }
    });
  }
  pairs.sort((a, b) => b.score - a.score || b.evidence[0].tokenCount - a.evidence[0].tokenCount);

  return {
    pairs: pairs.slice(0, MAX_PAIRS),
    pairCount: pairs.length,
    analyzedCount: ids.size,
    skippedCount: submissions.length - ids.size,
  };
}
