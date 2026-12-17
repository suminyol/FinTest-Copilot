import PDFDocument from 'pdfkit';
import type { ReportSummary } from './reports.service.js';

type Doc = InstanceType<typeof PDFDocument>;

const MARGIN = 48;

function heading(doc: Doc, text: string) {
  doc.moveDown(0.8).font('Helvetica-Bold').fontSize(13).fillColor('#0f172a').text(text);
  doc.moveDown(0.3).font('Helvetica').fontSize(10).fillColor('#334155');
}

/** Draws a simple table; adds a page when space runs out. */
function table(doc: Doc, headers: string[], rows: (string | number | null)[][], widths: number[]) {
  const draw = (cells: (string | number | null)[], bold: boolean) => {
    const y = doc.y;
    const height =
      Math.max(
        ...cells.map((c, i) => doc.heightOfString(String(c ?? '-'), { width: widths[i]! - 6 })),
      ) + 6;
    if (y + height > doc.page.height - MARGIN) {
      doc.addPage();
      return draw(cells, bold);
    }
    let x = MARGIN;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    if (bold)
      doc
        .rect(
          MARGIN,
          y,
          widths.reduce((a, b) => a + b, 0),
          height,
        )
        .fill('#e2e8f0');
    doc.fillColor('#0f172a');
    cells.forEach((c, i) => {
      doc.text(String(c ?? '-'), x + 3, y + 3, { width: widths[i]! - 6 });
      x += widths[i]!;
    });
    doc.y = y + height;
    doc.moveTo(MARGIN, doc.y).lineTo(x, doc.y).strokeColor('#cbd5e1').lineWidth(0.5).stroke();
  };
  draw(headers, true);
  if (!rows.length) draw(['No data', ...headers.slice(1).map(() => '')], false);
  rows.forEach((r) => draw(r, false));
  doc.x = MARGIN;
  doc.moveDown(0.5);
}

function toBuffer(doc: Doc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

const describeFilters = (f: ReportSummary['filters']) => {
  const parts = Object.entries(f)
    .filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
  return parts.length ? parts.join(' | ') : 'none (all records)';
};

export function summaryPdf(s: ReportSummary): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    info: { Title: 'FinTest Copilot - QA Summary Report' },
  });
  doc
    .font('Helvetica-Bold')
    .fontSize(18)
    .fillColor('#0f172a')
    .text('FinTest Copilot - QA Summary Report');
  doc.font('Helvetica').fontSize(9).fillColor('#64748b');
  doc.text(`Generated ${s.generatedAt}`);
  doc.text(`Filters: ${describeFilters(s.filters)}`);
  doc.text('All figures are computed from recorded test cases, executions and defects.');

  heading(doc, 'Execution summary');
  const x = s.executions;
  table(
    doc,
    [
      'Total',
      'Passed',
      'Failed',
      'Skipped',
      'Blocked',
      'Running',
      'Pass rate',
      'Manual',
      'Automated',
    ],
    [
      [
        x.total,
        x.passed,
        x.failed,
        x.skipped,
        x.blocked,
        x.running,
        x.passRate === null ? 'n/a' : `${x.passRate}%`,
        x.manual,
        x.automated,
      ],
    ],
    [52, 52, 52, 52, 52, 55, 60, 52, 72],
  );

  heading(doc, 'Test cases');
  const t = s.testCases;
  table(
    doc,
    ['Total', 'Approved', 'Draft', 'Rejected', 'Archived', 'Automated', 'Manual only', 'Executed'],
    [[t.total, t.approved, t.draft, t.rejected, t.archived, t.automated, t.manualOnly, t.executed]],
    [60, 62, 60, 62, 62, 66, 66, 61],
  );

  heading(doc, 'Coverage by feature (approved test cases, latest result)');
  table(
    doc,
    ['Feature', 'Approved', 'Automated', 'Executed', 'Passed', 'Failed', 'Not run', 'Coverage'],
    s.coverageByFeature.map((r) => [
      r.feature,
      r.approved,
      r.automated,
      r.executed,
      r.lastPassed,
      r.lastFailed,
      r.notRun,
      r.coverage === null ? 'n/a' : `${r.coverage}%`,
    ]),
    [127, 55, 60, 55, 50, 50, 50, 52],
  );

  heading(doc, 'Defects');
  doc.text(`Total ${s.defects.total}, open ${s.defects.open}, closed ${s.defects.closed}.`);
  doc.moveDown(0.3);
  table(
    doc,
    ['Open by severity', 'Critical', 'High', 'Medium', 'Low'],
    [
      [
        'Count',
        s.defects.bySeverity.CRITICAL ?? 0,
        s.defects.bySeverity.HIGH ?? 0,
        s.defects.bySeverity.MEDIUM ?? 0,
        s.defects.bySeverity.LOW ?? 0,
      ],
    ],
    [139, 90, 90, 90, 90],
  );

  heading(doc, 'Daily results');
  table(
    doc,
    ['Date', 'Passed', 'Failed', 'Skipped', 'Blocked'],
    s.trend.map((r) => [r.date, r.passed, r.failed, r.skipped, r.blocked]),
    [139, 90, 90, 90, 90],
  );

  heading(doc, 'Recent executions');
  table(
    doc,
    ['Execution', 'Test case', 'Type', 'Status', 'Finished', 'Error'],
    s.recentExecutions.map((e) => [
      e.code,
      `${e.testCase.code} ${e.testCase.title}`,
      e.executionType,
      e.status,
      e.finishedAt?.slice(0, 19).replace('T', ' ') ?? '-',
      e.errorMessage?.slice(0, 120) ?? '',
    ]),
    [62, 150, 66, 52, 80, 89],
  );

  heading(doc, 'Recent defects');
  table(
    doc,
    ['Defect', 'Title', 'Severity', 'Status'],
    s.recentDefects.map((d) => [d.code, d.title, d.severity, d.status]),
    [62, 267, 85, 85],
  );
  return toBuffer(doc);
}

export interface ExecutionReport {
  execution: {
    code: string;
    runCode: string | null;
    executionType: string;
    scenarioKey: string | null;
    status: string;
    startedAt: string | null;
    finishedAt: string | null;
    durationMs: number | null;
    expectedResult: string;
    actualResult: string | null;
    errorMessage: string | null;
    executedBy: { fullName: string } | null;
    logs: { level: string; message: string }[];
    artifacts: { kind: string; name: string }[];
  };
  testCase: {
    code: string;
    title: string;
    feature: string;
    objective: string;
    preconditions: string;
    steps: string[];
    testData: string;
    priority: string;
    testType: string;
  };
  defects: { code: string; title: string; severity: string; status: string }[];
  analyses: {
    defectCode: string;
    createdAt: string;
    output: {
      failure_summary: string;
      possible_root_causes: string[];
      suggested_debugging_steps: string[];
      suggested_severity: string;
      recommended_action: string;
    };
  }[];
}

export function executionPdf(r: ExecutionReport): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    info: { Title: `Execution report ${r.execution.code}` },
  });
  const e = r.execution;
  doc.font('Helvetica-Bold').fontSize(18).fillColor('#0f172a').text(`Execution report ${e.code}`);
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#64748b')
    .text(`Generated ${new Date().toISOString()}`);

  heading(doc, 'Result');
  table(
    doc,
    ['Status', 'Type', 'Run', 'Scenario', 'Started', 'Finished', 'Duration'],
    [
      [
        e.status,
        e.executionType,
        e.runCode,
        e.scenarioKey,
        e.startedAt,
        e.finishedAt,
        e.durationMs === null ? '-' : `${e.durationMs} ms`,
      ],
    ],
    [55, 70, 55, 85, 85, 85, 64],
  );
  doc.text(`Executed by: ${e.executedBy?.fullName ?? 'Test runner'}`);

  heading(doc, `Test case ${r.testCase.code}: ${r.testCase.title}`);
  doc.text(
    `Feature: ${r.testCase.feature}   Priority: ${r.testCase.priority}   Type: ${r.testCase.testType}`,
  );
  doc.text(`Objective: ${r.testCase.objective}`);
  if (r.testCase.preconditions) doc.text(`Preconditions: ${r.testCase.preconditions}`);
  doc.text('Steps:');
  r.testCase.steps.forEach((s, i) => doc.text(`  ${i + 1}. ${s}`));
  if (r.testCase.testData) doc.text(`Test data: ${r.testCase.testData}`);

  heading(doc, 'Expected vs actual');
  doc.font('Helvetica-Bold').text('Expected');
  doc.font('Helvetica').text(e.expectedResult);
  doc.font('Helvetica-Bold').text('Actual');
  doc.font('Helvetica').text(e.actualResult ?? '-');
  if (e.errorMessage) {
    doc.font('Helvetica-Bold').text('Error');
    doc.font('Courier').fontSize(8).text(e.errorMessage.slice(0, 4000));
    doc.font('Helvetica').fontSize(10);
  }

  heading(doc, 'Artifacts');
  doc.text(e.artifacts.length ? e.artifacts.map((a) => `${a.kind}: ${a.name}`).join('\n') : 'None');

  heading(doc, 'Linked defects');
  table(
    doc,
    ['Defect', 'Title', 'Severity', 'Status'],
    r.defects.map((d) => [d.code, d.title, d.severity, d.status]),
    [62, 267, 85, 85],
  );

  heading(doc, 'AI failure analysis (suggestions only)');
  if (!r.analyses.length) doc.text('No AI analysis recorded.');
  for (const a of r.analyses) {
    doc.font('Helvetica-Bold').text(`${a.defectCode} - ${a.createdAt}`);
    doc.font('Helvetica').text(a.output.failure_summary);
    doc.text(
      `Suggested severity: ${a.output.suggested_severity}. Recommended action: ${a.output.recommended_action}`,
    );
    a.output.possible_root_causes.forEach((c) => doc.text(`  - ${c}`));
    doc.moveDown(0.4);
  }

  heading(doc, 'Logs');
  doc.font('Courier').fontSize(7.5);
  const logs = e.logs.slice(-200);
  doc.text(
    logs.length
      ? logs
          .map((l) => `[${l.level}] ${l.message}`)
          .join('\n')
          .slice(0, 20_000)
      : 'No logs.',
  );
  return toBuffer(doc);
}
