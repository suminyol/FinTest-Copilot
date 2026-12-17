/** DTOs returned by the QA platform API (`/api/qa`). */

export type Permission =
  | 'qa:read'
  | 'testcases:read-drafts'
  | 'testcases:write'
  | 'testcases:review'
  | 'executions:run'
  | 'defects:write'
  | 'ai:use'
  | 'reports:read'
  | 'settings:manage'
  | 'users:manage';

export type Priority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type TestType =
  'FUNCTIONAL' | 'REGRESSION' | 'INTEGRATION' | 'BOUNDARY' | 'SECURITY' | 'UI' | 'API';
export type TestCaseStatus = 'DRAFT' | 'APPROVED' | 'REJECTED' | 'ARCHIVED';
export type ExecutionStatus = 'PENDING' | 'RUNNING' | 'PASSED' | 'FAILED' | 'SKIPPED' | 'BLOCKED';
export type DefectStatus =
  'NEW' | 'ASSIGNED' | 'OPEN' | 'IN_PROGRESS' | 'FIXED' | 'RETEST' | 'CLOSED' | 'REOPENED';
export type DefectSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type DefectPriority = 'HIGH' | 'MEDIUM' | 'LOW';

export interface Meta {
  priorities: Priority[];
  testTypes: TestType[];
  testCaseStatuses: TestCaseStatus[];
  executionStatuses: ExecutionStatus[];
  defectSeverities: DefectSeverity[];
  defectPriorities: DefectPriority[];
  defectStatuses: DefectStatus[];
}

export interface PersonRef {
  id: string;
  fullName: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TestCase {
  id: string;
  code: string;
  title: string;
  description: string;
  feature: string;
  objective: string;
  preconditions: string;
  steps: string[];
  testData: string;
  expectedResult: string;
  priority: Priority;
  testType: TestType;
  automationEligible: boolean;
  scenarioKey: string | null;
  automated: boolean;
  status: TestCaseStatus;
  source: 'MANUAL' | 'AI';
  generationId: string | null;
  reviewNote: string | null;
  reviewedBy: PersonRef | null;
  reviewedAt: string | null;
  version: number;
  createdBy: PersonRef;
  createdAt: string;
  updatedAt: string;
  lastExecution: {
    id: string;
    code: string;
    status: ExecutionStatus;
    finishedAt: string | null;
  } | null;
}

export interface FeatureSummary {
  feature: string;
  total: number;
  approved: number;
  draft: number;
  automated: number;
}

export interface Revision {
  id: string;
  version: number;
  action: string;
  snapshot: Partial<TestCase>;
  changedAt: string;
  changedBy: PersonRef;
}

export interface Scenario {
  key: string;
  feature: string;
  title: string;
  description: string;
  layer: 'UI' | 'API';
  specFile: string;
  synced: boolean;
  testCases: { id: string; code: string; status: TestCaseStatus }[];
}

export interface Artifact {
  kind: string;
  name: string;
  path: string;
  contentType: string;
}

export interface ExecutionLog {
  id: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';
  message: string;
  createdAt: string;
}

export interface Execution {
  id: string;
  code: string;
  runId: string | null;
  runCode: string | null;
  testCase: {
    id: string;
    code: string;
    title: string;
    feature: string;
    priority: Priority;
    testType: TestType;
  };
  testCaseVersion: number;
  executionType: 'MANUAL' | 'AUTOMATED';
  scenarioKey: string | null;
  status: ExecutionStatus;
  expectedResult: string;
  actualResult: string | null;
  errorMessage: string | null;
  errorStack: string | null;
  artifacts: Artifact[];
  executedBy: PersonRef | null;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  createdAt: string;
  defects: { id: string; code: string; status: DefectStatus }[];
}

export interface ExecutionDetail extends Execution {
  logs: ExecutionLog[];
  artifactBaseUrl: string | null;
}

export interface RunCounts {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  blocked: number;
  pending: number;
}

export interface Run {
  id: string;
  code: string;
  trigger: 'UI' | 'CLI' | 'CI';
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'ERROR';
  faultFlags: string[];
  environment: string;
  exitCode: number | null;
  errorMessage: string | null;
  reportDir: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  triggeredBy: PersonRef | null;
  counts: RunCounts;
}

export interface RunDetail extends Run {
  logOutput: string | null;
  artifactBaseUrl: string | null;
  reportUrl: string | null;
}

export interface StartRunResult {
  runId: string;
  queued: number;
  manualOnly: { id: string; code: string }[];
}

export interface Defect {
  id: string;
  code: string;
  title: string;
  description: string;
  feature: string;
  testCase: { id: string; code: string; title: string } | null;
  executionId: string | null;
  executionCode: string | null;
  preconditions: string;
  stepsToReproduce: string;
  expectedResult: string;
  actualResult: string;
  environment: string;
  severity: DefectSeverity;
  priority: DefectPriority;
  status: DefectStatus;
  assignee: PersonRef | null;
  reporter: PersonRef;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  linkedExecutionCount: number;
  allowedTransitions: DefectStatus[];
}

export interface DefectHistoryEntry {
  id: string;
  action: string;
  field: string | null;
  fromValue: string | null;
  toValue: string | null;
  note: string | null;
  changedAt: string;
  changedBy: PersonRef;
}

export interface DefectDetail extends Defect {
  history: DefectHistoryEntry[];
  executions: {
    id: string;
    code: string;
    status: ExecutionStatus;
    executionType: 'MANUAL' | 'AUTOMATED';
    errorMessage: string | null;
    finishedAt: string | null;
    runCode: string | null;
    linkedAt: string;
  }[];
}

export interface Assignee extends PersonRef {
  role: string;
}

export interface DefectAnalysis {
  id: string;
  status: 'SUCCEEDED' | 'FAILED';
  output: {
    failure_summary: string;
    possible_root_causes: string[];
    suggested_debugging_steps: string[];
    suggested_severity: string;
    recommended_action: string;
    disclaimer: string;
    input_warnings: string[];
  } | null;
  model: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  latencyMs: number | null;
  createdAt: string;
  executionCode: string | null;
  createdBy: PersonRef;
}

export interface AiStatus {
  enabled: boolean;
  reachable: boolean;
  llmConfigured?: boolean;
  provider?: string;
  model?: string | null;
}

export interface GeneratedCase {
  ref: string;
  title: string;
  objective: string;
  preconditions: string;
  steps: string[];
  testData: string;
  expectedResult: string;
  priority: Priority;
  testType: TestType;
  scenarioType: string;
  automationEligible: boolean;
  scenarioKey: string | null;
  tracesTo: string[];
}

export interface GenerationOutput {
  testCases: GeneratedCase[];
  missingInformation: string[];
  regressionSuggestions: string[];
  discarded: { id: string; title: string; reason: string }[];
}

export interface GenerateInput {
  featureName: string;
  description: string;
  userStory: string;
  acceptanceCriteria: string[];
  businessRules: string[];
  testingTypes: TestType[];
  maxCases: number;
}

export interface GenerationResult extends GenerationOutput {
  id: string;
  status: 'SUCCEEDED' | 'INSUFFICIENT_REQUIREMENTS';
  model: string | null;
  feature: string;
}

export interface GenerationSummary {
  id: string;
  feature: string;
  status: 'SUCCEEDED' | 'INSUFFICIENT_REQUIREMENTS' | 'FAILED';
  model: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  latencyMs: number | null;
  createdAt: string;
  suggestedCount: number;
  savedCount: number;
  createdBy: PersonRef;
}

export interface GenerationDetail {
  id: string;
  feature: string;
  input: GenerateInput;
  status: GenerationSummary['status'];
  output: GenerationOutput | null;
  model: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  latencyMs: number | null;
  createdAt: string;
  savedTestCases: { id: string; code: string; title: string; status: TestCaseStatus }[];
}

export interface Summary {
  generatedAt: string;
  filters: Record<string, unknown>;
  testCases: {
    total: number;
    approved: number;
    draft: number;
    rejected: number;
    archived: number;
    automated: number;
    manualOnly: number;
    executed: number;
  };
  executions: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
    blocked: number;
    running: number;
    pending: number;
    manual: number;
    automated: number;
    passRate: number | null;
  };
  defects: {
    total: number;
    open: number;
    closed: number;
    bySeverity: Record<DefectSeverity, number>;
    byStatus: Partial<Record<DefectStatus, number>>;
  };
  coverageByFeature: {
    feature: string;
    approved: number;
    automated: number;
    executed: number;
    lastPassed: number;
    lastFailed: number;
    notRun: number;
    coverage: number;
  }[];
  trend: { date: string; passed: number; failed: number; skipped: number; blocked: number }[];
  recentExecutions: Execution[];
  recentDefects: {
    id: string;
    code: string;
    title: string;
    severity: DefectSeverity;
    status: DefectStatus;
    createdAt: string;
  }[];
  recentRuns: {
    id: string;
    code: string;
    status: Run['status'];
    trigger: Run['trigger'];
    createdAt: string;
    passed: number;
    failed: number;
    total: number;
  }[];
}

export interface FaultFlag {
  name: string;
  title: string;
  description: string;
  detectedBy: string[];
  active: boolean;
}

export interface StaffUser {
  id: string;
  email: string;
  fullName: string;
  role: 'APPLICANT' | 'ADMIN' | 'QA_ENGINEER' | 'VIEWER';
  isActive: boolean;
  createdAt: string;
}

export interface IntegrityReport {
  checkedAt: string;
  passed: boolean;
  checks: {
    key: string;
    title: string;
    description: string;
    passed: boolean;
    violationCount: number;
    sample: unknown[];
  }[];
}
