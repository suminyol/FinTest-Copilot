import path from 'node:path';

/**
 * Parses Playwright's JSON reporter output. Only fields written by the test
 * runner are used: a status here is exactly what Playwright reported.
 */
export type RunnerStatus = 'PASSED' | 'FAILED' | 'SKIPPED' | 'BLOCKED';

export interface ScenarioResult {
  key: string;
  title: string;
  project: string;
  status: RunnerStatus;
  playwrightStatus: string;
  startedAt: Date;
  finishedAt: Date;
  durationMs: number;
  errorMessage: string | null;
  errorStack: string | null;
  stdout: string[];
  stderr: string[];
  attachments: {
    kind: 'screenshot' | 'trace' | 'video' | 'attachment';
    name: string;
    path: string;
    contentType: string;
  }[];
}

interface JsonResult {
  status: string;
  startTime: string;
  duration: number;
  errors?: { message?: string; stack?: string }[];
  error?: { message?: string; stack?: string };
  stdout?: ({ text?: string } | string)[];
  stderr?: ({ text?: string } | string)[];
  attachments?: { name: string; path?: string; contentType: string }[];
}
interface JsonSuite {
  specs?: {
    title: string;
    tags?: string[];
    tests: { projectName: string; status: string; results: JsonResult[] }[];
  }[];
  suites?: JsonSuite[];
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*m/g;
export const stripAnsi = (s: string) => s.replace(ANSI, '');

/** passed -> PASSED; failed/timedOut -> FAILED; skipped -> SKIPPED; interrupted -> BLOCKED. */
export function mapStatus(playwrightStatus: string): RunnerStatus {
  switch (playwrightStatus) {
    case 'passed':
      return 'PASSED';
    case 'failed':
    case 'timedOut':
      return 'FAILED';
    case 'skipped':
      return 'SKIPPED';
    default:
      return 'BLOCKED';
  }
}

const kindOf = (
  name: string,
  contentType: string,
): ScenarioResult['attachments'][number]['kind'] =>
  name === 'screenshot' || contentType.startsWith('image/')
    ? 'screenshot'
    : name === 'trace'
      ? 'trace'
      : name === 'video'
        ? 'video'
        : 'attachment';

const text = (chunks: JsonResult['stdout']) =>
  (chunks ?? []).map((c) => stripAnsi(typeof c === 'string' ? c : (c.text ?? ''))).filter(Boolean);

/**
 * Returns one result per scenario tag. Attachment paths are made relative to
 * outputRoot; anything outside it is dropped.
 */
export function parseResults(
  report: { suites?: JsonSuite[] },
  outputRoot: string,
): Map<string, ScenarioResult> {
  const results = new Map<string, ScenarioResult>();
  const root = path.resolve(outputRoot);

  const visit = (suite: JsonSuite) => {
    for (const spec of suite.specs ?? []) {
      for (const tag of spec.tags ?? []) {
        const key = tag.replace(/^@/, '');
        for (const t of spec.tests) {
          const r = t.results.at(-1);
          if (!r) continue;
          const startedAt = new Date(r.startTime);
          const durationMs = Math.max(0, Math.round(r.duration));
          const errors = r.errors?.length ? r.errors : r.error ? [r.error] : [];
          const message = errors
            .map((e) => stripAnsi(e.message ?? ''))
            .filter(Boolean)
            .join('\n\n');
          const attachments = (r.attachments ?? [])
            .filter((a) => a.path && path.resolve(a.path).startsWith(root + path.sep))
            .map((a) => ({
              kind: kindOf(a.name, a.contentType),
              name: a.name,
              path: path.relative(root, path.resolve(a.path!)).split(path.sep).join('/'),
              contentType: a.contentType,
            }));
          results.set(key, {
            key,
            title: spec.title,
            project: t.projectName,
            status: mapStatus(r.status),
            playwrightStatus: r.status,
            startedAt,
            finishedAt: new Date(startedAt.getTime() + durationMs),
            durationMs,
            errorMessage: message ? message.slice(0, 8000) : null,
            errorStack: errors[0]?.stack ? stripAnsi(errors[0].stack).slice(0, 16000) : null,
            stdout: text(r.stdout),
            stderr: text(r.stderr),
            attachments,
          });
        }
      }
    }
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const s of report.suites ?? []) visit(s);
  return results;
}
