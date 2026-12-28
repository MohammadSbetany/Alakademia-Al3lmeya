import { db } from '@/lib/db'
import { execute, withClient } from './cluster'

// A probe for tests: the database itself notes which tables each transaction of the site changed. So a test can prove that
// no change of history was saved without an audit entry in the same transaction, on every path that it runs, also on paths
// that write no entry at all and that no test of one action can see.
// With TEST_AUDIT_PROBE=1 (npm run test:audit-probe) every integration test file checks this at its end.

/** The name of the connection of the built site in a test. The transactions of the test process are marked one by one */
export const SITE_NAME = 'alakademia-site'

/**
 * Every change of a row of these tables needs an audit entry in its transaction (the list "Audit Logging" in
 * .kiro/steering/security.md, and all actions of src/lib/audit). A new table with history belongs here.
 * Left out on purpose: sessions, login attempts and locks, uploads and previews that are not published, reading positions,
 * practice exams, the saved answers and the page of an attempt, and the notes of the operator.
 */
export const AUDITED_TABLES = [
  'users', 'academic_years', 'subjects', 'classes', 'offerings', 'class_subjects', 'teacher_assignments', 'student_actions',
  'class_memberships', 'enrollments', 'enrollment_moves', 'year3_recitations', 'year3_recitation_changes',
  'questions', 'question_versions', 'answer_keys', 'question_imports', 'exams', 'exam_questions', 'exam_makeups',
  'makeup_requests', 'exam_intro_questions', 'book_editions', 'book_files', 'lectures', 'attendance', 'attendance_values',
  'question_reports', 'entered_grades', 'exam_result_decisions', 'grade_releases', 'required_hizb', 'semester_recitations',
  'semester_recitation_changes',
]

/** Columns that the site sets by itself, without a decision of a person. A change of only these is no change of history */
const AUTOMATIC: Record<string, string[]> = {
  // The moment of the release follows from the dates. It is written down by the next change that locks the exam
  exams: ['released_at'],
}

const statements = (): string[] => [
  'CREATE SCHEMA probe',
  'CREATE TABLE probe.changes (txid bigint NOT NULL, tbl text NOT NULL, op text NOT NULL, query text NOT NULL, UNIQUE (txid, tbl, op))',
  // SECURITY DEFINER: the app role has no right on the schema of the probe
  `CREATE FUNCTION probe.note() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  BEGIN
    IF current_setting('probe.site', true) IS DISTINCT FROM '1' AND current_setting('application_name') <> '${SITE_NAME}' THEN
      RETURN NULL;
    END IF;
    IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - TG_ARGV) = (to_jsonb(OLD) - TG_ARGV) THEN RETURN NULL; END IF;
    INSERT INTO probe.changes VALUES (txid_current(), TG_TABLE_NAME, TG_OP, left(current_query(), 300)) ON CONFLICT DO NOTHING;
    RETURN NULL;
  END $$`,
  `DO $$
  DECLARE t text;
  BEGIN
    FOR t IN SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname <> '_prisma_migrations' LOOP
      EXECUTE format('CREATE TRIGGER probe_note AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION probe.note(%s)',
        t, (SELECT string_agg(quote_literal(c), ', ') FROM unnest(ARRAY['updated_at'] || CASE t ${Object.entries(AUTOMATIC)
          .map(([table, columns]) => `WHEN '${table}' THEN ARRAY['${columns.join("', '")}']`)
          .join(' ')} ELSE ARRAY[]::text[] END) AS c));
      -- "Always" and not "origin": the tests that list the triggers of a table count only those of the migrations
      EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER probe_note', t);
    END LOOP;
  END $$`,
]

/** Adds the probe to a migrated database. The address is the one of the owner of the tables */
export async function installAuditProbe(ownerUrl: string): Promise<void> {
  for (const statement of statements()) await execute(ownerUrl, statement)
}

/** They start the transaction for every operation, and for a test that saves its own rows through them to prepare its data */
const RUNNERS = /[\\/]src[\\/]lib[\\/](academics|accounts)[\\/]change\.ts/

/**
 * For tests that call the code of the site in their own process: marks every transaction of an operation in src/.
 * The first caller outside runChange() and changeAccount() decides. What a test saves itself to prepare its data,
 * also through these two, is not marked, and so not checked.
 */
export function markSiteTransactions(): void {
  const start = db.$transaction.bind(db) as (work: unknown, options?: unknown) => Promise<unknown>
  const marked = (work: unknown, options?: unknown) => {
    const callers = (new Error().stack?.split('\n') ?? []).slice(2)
    const caller = callers.find((frame) => !RUNNERS.test(frame))
    // No caller to be seen: checked, so that nothing is missed
    if (typeof work !== 'function' || (caller !== undefined && !/[\\/]src[\\/]/.test(caller))) return start(work, options)
    return start(async (tx: typeof db) => {
      await tx.$executeRaw`SELECT set_config('probe.site', '1', true)`
      return work(tx)
    }, options)
  }
  Object.defineProperty(db, '$transaction', { value: marked, configurable: true })
}

/** False in a test file that builds its own database from the migrations */
export async function hasAuditProbe(ownerUrl: string): Promise<boolean> {
  const [{ found }] = await withClient(ownerUrl, (owner) =>
    owner.$queryRaw<{ found: boolean }[]>`SELECT to_regclass('probe.changes') IS NOT NULL AS found`)
  return found
}

export type ProbeFinding = { problem: string; table: string; change: string; transactions: number; query: string }

/**
 * What the site saved wrongly since the probe was installed: a change of history without an audit entry in the same transaction,
 * or an audit entry in a transaction that changed nothing else. Empty when all is right
 */
export async function auditProbeFindings(ownerUrl: string): Promise<ProbeFinding[]> {
  return withClient(ownerUrl, (owner) => owner.$queryRaw<ProbeFinding[]>`
    WITH audited AS (SELECT DISTINCT txid FROM probe.changes WHERE tbl = 'audit_logs')
    SELECT 'no audit entry' AS problem, c.tbl AS "table", c.op AS change, count(*)::int AS transactions, min(c.query) AS query
    FROM probe.changes c
    WHERE c.tbl = ANY (${AUDITED_TABLES}) AND c.txid NOT IN (SELECT txid FROM audited)
    GROUP BY c.tbl, c.op
    UNION ALL
    SELECT 'entry without a change', 'audit_logs', a.action, count(DISTINCT a.xmin::text)::int, ''
    FROM audit_logs a
    WHERE a.xmin::text::bigint IN (SELECT txid FROM audited)
      AND NOT EXISTS (SELECT 1 FROM probe.changes c WHERE c.txid = a.xmin::text::bigint AND c.tbl <> 'audit_logs')
    GROUP BY a.action
    ORDER BY 1, 2, 3`)
}
