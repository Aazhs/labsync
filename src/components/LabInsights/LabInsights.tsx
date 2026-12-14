import { ChartNoAxesCombined, ChevronDown } from 'lucide-react';
import type { ErrorTier, LabStudent } from '@/lib/lobbyService';
import styles from './LabInsights.module.css';

const ATTENTION_STATUSES = [
  { id: 'needs_help', label: 'Asked for help' },
  { id: 'stuck', label: 'Stuck' },
] as const;

const ERROR_LABELS: Record<Exclude<ErrorTier, 'none'>, string> = {
  syntax: 'Syntax',
  logic: 'Logic',
  conceptual: 'Conceptual',
};

type AttentionStatus = (typeof ATTENTION_STATUSES)[number]['id'];

interface LabInsightsProps {
  /** Students with the same effective statuses shown in the seat map. */
  seats: readonly LabStudent[];
  onSelectStudent: (id: string) => void;
  onSelectStatus?: (status: AttentionStatus) => void;
}

function Students({ seats, onSelectStudent }: Pick<LabInsightsProps, 'seats' | 'onSelectStudent'>) {
  return (
    <ul className={styles.students}>
      {seats.map((student) => (
        <li key={student.id}>
          <button
            className={styles.student}
            type="button"
            onClick={() => onSelectStudent(student.id)}
            aria-label={`View ${student.student_name}'s code, PRN ${student.prn}`}
          >
            {student.student_name}
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function LabInsights({ seats, onSelectStudent, onSelectStatus }: LabInsightsProps) {
  if (seats.length === 0) return null;

  const completed = seats.filter(({ status }) => status === 'completed').length;
  const attention = ATTENTION_STATUSES.map(({ id, label }) => ({
    id,
    label,
    students: seats.filter(({ status }) => status === id),
  })).filter(({ students }) => students.length > 0);
  const attentionCount = attention.reduce((count, group) => count + group.students.length, 0);

  const errors = new Map<string, {
    tier: Exclude<ErrorTier, 'none'>;
    category: string;
    students: LabStudent[];
  }>();
  for (const student of seats) {
    const { status, error_tier: tier, error_category: rawCategory } = student;
    if (status === 'completed' || status === 'idle' || !tier || tier === 'none') continue;
    const category = rawCategory?.trim();
    if (!category) continue;

    const key = `${tier}:${category.toLowerCase()}`;
    const group = errors.get(key);
    if (group) group.students.push(student);
    else errors.set(key, { tier, category, students: [student] });
  }
  const commonErrors = Array.from(errors.entries()).sort(([, a], [, b]) =>
    b.students.length - a.students.length || a.category.localeCompare(b.category)
  );

  return (
    <details className={styles.panel}>
      <summary className={styles.summary}>
        <span className={styles.title}>
          <ChartNoAxesCombined size={17} aria-hidden="true" />
          Class insights
        </span>
        <span className={styles.completion}>
          <span className={styles.completionLabel}>
            <span>Marked done</span>
            <span className={styles.completedCount}>{completed} / {seats.length}</span>
          </span>
          <progress
            className={styles.progress}
            value={completed}
            max={seats.length}
            aria-label="Students who marked themselves done"
          />
        </span>
        <span className={styles.summarySignals}>
          <span className={attentionCount > 0 ? styles.attentionAlert : undefined}>
            {attentionCount === 0 ? 'No help flags' : `${attentionCount} need${attentionCount === 1 ? 's' : ''} attention`}
          </span>
          {commonErrors.length > 0 && (
            <span>{commonErrors.length} {commonErrors.length === 1 ? 'error type' : 'error types'}</span>
          )}
        </span>
        <ChevronDown className={styles.chevron} size={16} aria-hidden="true" />
      </summary>

      <div className={styles.body}>
        <section>
          <h2 className={styles.heading}>Needs attention</h2>
          {attention.length === 0 && <p className={styles.description}>No help requests or stuck students.</p>}
          {attention.map(({ id, label, students }) => (
            <div className={styles.group} key={id}>
              <div className={styles.groupHeading}>
                <h3 className={id === 'needs_help' ? styles.help : styles.stuck}>{label} · {students.length}</h3>
                {onSelectStatus && (
                  <button
                    className={styles.action}
                    type="button"
                    onClick={() => onSelectStatus(id)}
                    aria-label={id === 'needs_help' ? 'Show students who asked for help' : 'Show stuck students'}
                  >
                    Show seats
                  </button>
                )}
              </div>
              <Students seats={students} onSelectStudent={onSelectStudent} />
            </div>
          ))}
        </section>

        <section>
          <h2 className={styles.heading}>Latest run errors</h2>
          <p className={styles.description}>
            {commonErrors.length === 0
              ? 'No errors reported by students still working.'
              : 'Grouped by the last reported run for each student still working.'}
          </p>
          {commonErrors.map(([key, { category, tier, students }]) => (
            <div className={styles.group} key={key}>
              <div className={styles.groupHeading}>
                <h3>{category}</h3>
                <span>{ERROR_LABELS[tier]} · {students.length} {students.length === 1 ? 'student' : 'students'}</span>
              </div>
              <Students seats={students} onSelectStudent={onSelectStudent} />
            </div>
          ))}
        </section>
      </div>
    </details>
  );
}
