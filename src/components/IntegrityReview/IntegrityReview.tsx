import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Activity, ArrowLeftRight, Check, CircleAlert, GitCompareArrows, ScanLine } from 'lucide-react';
import styles from './IntegrityReview.module.css';

export type IntegrityFile = {
  id: string;
  studentId: string;
  studentName: string;
  filename: string;
  language: string;
  code: string;
};

type LineRange = { startLine: number; endLine: number };
type Evidence = { left: LineRange; right: LineRange; tokenCount: number };
type SimilarPair = {
  leftId: string;
  rightId: string;
  language?: string;
  score: number;
  leftCoverage: number;
  rightCoverage: number;
  evidence: readonly Evidence[];
};

export type IntegrityScanResult = {
  pairs: readonly SimilarPair[];
  analyzedCount: number;
  skippedCount: number;
  pairCount?: number;
};

type Props = {
  labId: string;
  instructorId: string;
  files: readonly IntegrityFile[];
  scan: (files: readonly IntegrityFile[]) => IntegrityScanResult | Promise<IntegrityScanResult>;
  scanVersion?: string;
};

type Candidate = {
  id: string;
  reviewKey: string;
  persistent: boolean;
  pair: SimilarPair;
  left: IntegrityFile;
  right: IntegrityFile;
};

type Scanned = {
  files: ReadonlyMap<string, IntegrityFile>;
  scanVersion?: string;
  result: IntegrityScanResult;
  candidates: Candidate[];
  finishedAt: Date;
};

const MONITOR_INTERVAL_MS = 6_000;
const REVIEW_KEY_PREFIX = 'labsync:integrity-reviews:v1:';

function readReviews(value: string | null): Set<string> {
  try {
    const stored: unknown = value ? JSON.parse(value) : [];
    if (Array.isArray(stored)) return new Set(stored.filter((entry): entry is string => typeof entry === 'string'));
  } catch {
    // A damaged browser entry can be replaced when a pair is reviewed again.
  }
  return new Set();
}

function loadReviews(storageKey: string): Set<string> {
  try {
    return readReviews(window.localStorage.getItem(storageKey));
  } catch {
    return new Set();
  }
}

function sameFile(left: IntegrityFile | undefined, right: IntegrityFile): boolean {
  return left?.studentId === right.studentId && left.studentName === right.studentName &&
    left.filename === right.filename && left.language === right.language && left.code === right.code;
}

async function fileVersion(file: IntegrityFile): Promise<{ value: string; persistent: boolean }> {
  const contents = JSON.stringify([file.studentId, file.filename, file.language, file.code]);
  try {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(contents));
    return {
      value: Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(''),
      persistent: true,
    };
  } catch {
    // Without Web Crypto the exact version can still be kept for this open view.
    return { value: contents, persistent: false };
  }
}

async function prepareCandidates(
  files: ReadonlyMap<string, IntegrityFile>,
  pairs: readonly SimilarPair[],
): Promise<Candidate[]> {
  const versions = new Map<string, ReturnType<typeof fileVersion>>();
  function versionOf(file: IntegrityFile) {
    let version = versions.get(file.id);
    if (!version) {
      version = fileVersion(file);
      versions.set(file.id, version);
    }
    return version;
  }

  return Promise.all(pairs.map(async (pair) => {
    const left = files.get(pair.leftId);
    const right = files.get(pair.rightId);
    if (!left || !right) throw new Error('Missing snapshot for a matching pair');
    const [leftVersion, rightVersion] = await Promise.all([versionOf(left), versionOf(right)]);
    const reversed = left.id > right.id;
    const id = JSON.stringify(reversed ? [right.id, left.id] : [left.id, right.id]);
    const coverage = reversed ? [pair.rightCoverage, pair.leftCoverage] : [pair.leftCoverage, pair.rightCoverage];
    const evidence = pair.evidence.map(({ left, right, tokenCount }) => JSON.stringify([
      reversed ? right : left, reversed ? left : right, tokenCount,
    ])).sort();
    const reviewKey = JSON.stringify([
      id, reversed ? rightVersion.value : leftVersion.value, reversed ? leftVersion.value : rightVersion.value,
      pair.score, coverage, evidence,
    ]);
    return { id, reviewKey, persistent: leftVersion.persistent && rightVersion.persistent, pair, left, right };
  }));
}

function linesLabel(range: LineRange) {
  return range.startLine === range.endLine ? `Line ${range.startLine}` : `Lines ${range.startLine}–${range.endLine}`;
}

function CodeSnapshot({ file, range, coverage }: { file: IntegrityFile; range: LineRange; coverage: number }) {
  const lines = useMemo(() => file.code.split(/\r\n?|\n/), [file.code]);
  const first = Math.max(1, range.startLine - 2);
  const last = Math.min(lines.length, range.endLine + 2);

  return (
    <figure className={styles.snapshot}>
      <figcaption className={styles.snapshotCaption}>
        <div>
          <strong>{file.studentName}</strong>
          <code>{file.filename}</code>
        </div>
        <span className={styles.coverage}>{coverage}% matched</span>
      </figcaption>
      <div className={styles.lineRange}>{linesLabel(range)}</div>
      <div className={styles.codeViewport} role="region" tabIndex={0} aria-label={`${file.studentName}, ${file.filename}, ${linesLabel(range)}`}>
        <pre className={styles.code}><code>{lines.slice(first - 1, last).map((line, index) => {
          const number = first + index;
          return (
            <span
              className={styles.codeLine}
              data-match={number >= range.startLine && number <= range.endLine}
              key={number}
            >
              <span className={styles.lineNumber} aria-hidden="true">{number}</span>
              <span className={styles.lineContents}>{line || ' '}</span>
            </span>
          );
        })}</code></pre>
      </div>
    </figure>
  );
}

function IntegrityReviewView({ files, scan, scanVersion, storageKey }: Omit<Props, 'labId' | 'instructorId'> & { storageKey: string }) {
  const [reviews, setReviews] = useState(() => loadReviews(storageKey));
  const [sessionReviews, setSessionReviews] = useState(() => new Map<string, boolean>());
  const [storageFailed, setStorageFailed] = useState(false);
  const [monitoring, setMonitoring] = useState(false);
  const [scanned, setScanned] = useState<Scanned | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [evidenceIndex, setEvidenceIndex] = useState(0);
  const scanInProgress = useRef(false);

  const studentsAvailable = useMemo(() => new Set(files.map(({ studentId }) => studentId)).size, [files]);
  const stale = scanned !== null && (
    scanned.scanVersion !== scanVersion || files.length !== scanned.files.size ||
    files.some((file) => !sameFile(scanned.files.get(file.id), file))
  );
  const canScan = studentsAvailable >= 2;

  async function runScan() {
    if (!canScan || scanInProgress.current) return;
    scanInProgress.current = true;
    setScanning(true);
    setScanError(false);
    try {
      const snapshots = files.map((file) => ({ ...file }));
      const byId = new Map(snapshots.map((file) => [file.id, file]));
      const result = await scan(snapshots);
      const candidates = await prepareCandidates(byId, result.pairs);
      setScanned({ files: byId, scanVersion, result, candidates, finishedAt: new Date() });
    } catch {
      setScanError(true);
    } finally {
      scanInProgress.current = false;
      setScanning(false);
    }
  }

  const refreshIfChanged = useEffectEvent(() => {
    if (document.visibilityState === 'visible' && (!scanned || stale)) void runScan();
  });
  useEffect(() => {
    if (!monitoring) return;
    const interval = window.setInterval(refreshIfChanged, MONITOR_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [monitoring]);

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === storageKey) setReviews(readReviews(event.newValue));
      if (event.key === null) setReviews(new Set());
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [storageKey]);

  function isReviewed(candidate: Candidate) {
    return sessionReviews.get(candidate.reviewKey) ?? reviews.has(candidate.reviewKey);
  }

  function toggleReview(candidate: Candidate) {
    const key = candidate.reviewKey;
    const reviewed = isReviewed(candidate);
    if (candidate.persistent && !storageFailed) {
      try {
        const updated = readReviews(window.localStorage.getItem(storageKey));
        if (reviewed) updated.delete(key);
        else updated.add(key);
        window.localStorage.setItem(storageKey, JSON.stringify([...updated]));
        setReviews(updated);
        return;
      } catch {
        setStorageFailed(true);
      }
    }
    setSessionReviews(new Map(sessionReviews).set(key, !reviewed));
  }

  const candidates = scanned?.candidates ?? [];
  const selected = candidates.find(({ id }) => id === selectedId) ?? candidates[0];
  const selectedEvidenceIndex = selected && selected.id === selectedId && evidenceIndex < selected.pair.evidence.length
    ? evidenceIndex
    : 0;
  const evidence = selected?.pair.evidence[selectedEvidenceIndex];
  const pending = candidates.filter((candidate) => !isReviewed(candidate)).length;
  const pairCount = scanned?.result.pairCount ?? candidates.length;

  return (
    <section className={styles.review} aria-labelledby="integrity-heading">
      <header className={styles.header}>
        <div>
          <h2 id="integrity-heading">Academic integrity</h2>
          <p>Compare the latest student code available in this lab. Use matches to guide a closer review alongside the assignment and any shared starter code.</p>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={`btn btn-secondary ${styles.action}`}
            aria-pressed={monitoring}
            onClick={() => {
              setMonitoring(!monitoring);
              if (!monitoring && (!scanned || stale)) void runScan();
            }}
          >
            <Activity size={16} aria-hidden="true" />
            Live monitoring
          </button>
          <button type="button" className={`btn btn-primary ${styles.action}`} onClick={() => void runScan()} disabled={!canScan || scanning}>
            <ScanLine size={16} aria-hidden="true" />
            {scanning ? 'Scanning…' : scanned ? 'Refresh scan' : 'Run similarity scan'}
          </button>
        </div>
      </header>

      <div className={styles.status} role="status">
        <span>{files.length} {files.length === 1 ? 'snapshot' : 'snapshots'} available from {studentsAvailable} {studentsAvailable === 1 ? 'student' : 'students'}</span>
        {monitoring && <span className={styles.live}><span aria-hidden="true" />Checking for changes while this view is open</span>}
        {scanned && <span>Last scan at {scanned.finishedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</span>}
      </div>

      {scanError && <p className={styles.notice} role="alert"><CircleAlert size={16} aria-hidden="true" />The scan could not finish. Run it again to retry.</p>}
      {stale && <p className={styles.notice} role="status"><CircleAlert size={16} aria-hidden="true" />Lab code has changed. The results shown use snapshots from the last scan.</p>}

      {scanned && (
        <dl className={styles.metrics}>
          <div><dt>Files analyzed</dt><dd>{scanned.result.analyzedCount}</dd></div>
          <div><dt>Files skipped</dt><dd>{scanned.result.skippedCount}</dd></div>
          <div><dt>Matching pairs</dt><dd>{pairCount}</dd></div>
          <div><dt>{pairCount > candidates.length ? 'Shown pairs to review' : 'Awaiting review'}</dt><dd>{pending}</dd></div>
        </dl>
      )}

      {!scanned || !selected ? (
        <div className={styles.empty}>
          <GitCompareArrows size={25} aria-hidden="true" />
          <h3>{scanned ? 'No matching pairs found' : canScan ? 'Ready to compare code' : 'Waiting for more student code'}</h3>
          <p>{scanned
            ? 'The scan compares substantial matched code regions between different students using the same language.'
            : canScan
              ? 'Run a scan to find matching code regions and compare them side by side.'
              : 'A scan needs snapshots from at least two students in this lab.'}
          </p>
        </div>
      ) : (
        <div className={styles.results}>
          <aside className={styles.pairs} aria-label="Matching pairs">
            <h3>Matching pairs</h3>
            {pairCount > candidates.length && <p className={styles.limit}>Showing the {candidates.length} highest-scoring pairs.</p>}
            <ul className={styles.pairList}>
              {candidates.map((candidate) => {
                const reviewed = isReviewed(candidate);
                return (
                  <li key={candidate.id}>
                    <button
                      className={styles.pair}
                      type="button"
                      aria-pressed={selected.id === candidate.id}
                      onClick={() => {
                        setSelectedId(candidate.id);
                        setEvidenceIndex(0);
                      }}
                    >
                      <span className={styles.pairIdentity}>
                        <strong>{candidate.left.studentName} <ArrowLeftRight size={12} aria-hidden="true" /> {candidate.right.studentName}</strong>
                        <span>{candidate.left.filename} · {candidate.right.filename}</span>
                      </span>
                      <span className={styles.pairScore}>
                        <strong>{candidate.pair.score}%</strong>
                        <span>{reviewed ? 'Reviewed' : 'To review'}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          <section className={styles.detail} aria-labelledby="integrity-evidence">
            <header className={styles.detailHeader}>
              <div>
                <h3 id="integrity-evidence">Matching code</h3>
                <p>{selected.pair.score}% similarity across the pair. Each file shows the share of compared tokens that matched.</p>
              </div>
              <button type="button" className={`btn btn-secondary ${styles.action}`} onClick={() => toggleReview(selected)}>
                <Check size={16} aria-hidden="true" />
                {isReviewed(selected) ? 'Reopen review' : 'Mark reviewed'}
              </button>
            </header>
            {!evidence ? <p className={styles.limit}>There are no code ranges to show for this pair.</p> : (
              <>
                <div className={styles.regionControls}>
                  <label>
                    <span>Matched region</span>
                    <select
                      value={selectedEvidenceIndex}
                      onChange={(event) => {
                        setSelectedId(selected.id);
                        setEvidenceIndex(Number(event.target.value));
                      }}
                    >
                      {selected.pair.evidence.map((region, index) => (
                        <option key={index} value={index}>Region {index + 1} of {selected.pair.evidence.length} · {region.tokenCount} tokens</option>
                      ))}
                    </select>
                  </label>
                  <span className={styles.highlightLegend}><span aria-hidden="true" />Matched lines</span>
                </div>
                <div className={styles.comparison} key={`${selected.id}-${selectedEvidenceIndex}`}>
                  <CodeSnapshot file={selected.left} range={evidence.left} coverage={selected.pair.leftCoverage} />
                  <CodeSnapshot file={selected.right} range={evidence.right} coverage={selected.pair.rightCoverage} />
                </div>
              </>
            )}
            <p className={styles.storageNote} role="status">
              {storageFailed || !selected.persistent
                ? 'Review marks are available while this view is open.'
                : 'Review marks for these file versions are saved in this browser.'}
            </p>
          </section>
        </div>
      )}
    </section>
  );
}

export default function IntegrityReview({ labId, instructorId, ...props }: Props) {
  const storageKey = `${REVIEW_KEY_PREFIX}${JSON.stringify([instructorId, labId])}`;
  return <IntegrityReviewView key={storageKey} storageKey={storageKey} {...props} />;
}
