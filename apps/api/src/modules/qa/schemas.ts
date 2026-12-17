import { z } from 'zod';
import { requiredText } from '../los/applications/schemas.js';
import { SCENARIO_KEY_PATTERN } from './registry/scenarios.js';

export const PRIORITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export const TEST_TYPES = [
  'FUNCTIONAL',
  'REGRESSION',
  'INTEGRATION',
  'BOUNDARY',
  'SECURITY',
  'UI',
  'API',
] as const;
export const TEST_CASE_STATUSES = ['DRAFT', 'APPROVED', 'REJECTED', 'ARCHIVED'] as const;
export const EXECUTION_STATUSES = [
  'PENDING',
  'RUNNING',
  'PASSED',
  'FAILED',
  'SKIPPED',
  'BLOCKED',
] as const;
export const FINAL_MANUAL_STATUSES = ['PASSED', 'FAILED', 'SKIPPED', 'BLOCKED'] as const;
export const DEFECT_SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export const DEFECT_PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export const DEFECT_STATUSES = [
  'NEW',
  'ASSIGNED',
  'OPEN',
  'IN_PROGRESS',
  'FIXED',
  'RETEST',
  'CLOSED',
  'REOPENED',
] as const;

export type Priority = (typeof PRIORITIES)[number];
export type TestType = (typeof TEST_TYPES)[number];
export type TestCaseStatus = (typeof TEST_CASE_STATUSES)[number];
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];
export type DefectStatus = (typeof DEFECT_STATUSES)[number];

const optionalText = (label: string, max: number) =>
  z
    .string({ error: `${label} must be text` })
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .default('');

export const uuidSchema = z.uuid('Must be a valid id');
export const idParamSchema = z.object({ id: uuidSchema });

export const scenarioKeySchema = z
  .string()
  .trim()
  .regex(SCENARIO_KEY_PATTERN, 'Scenario key must look like AREA-NAME-001');

export const stepsSchema = z
  .array(requiredText('Step', 1000), { error: 'Steps must be a list of text' })
  .min(1, 'At least one step is required')
  .max(50, 'At most 50 steps are allowed');

const testCaseFields = {
  title: requiredText('Title', 200),
  description: optionalText('Description', 4000),
  feature: requiredText('Feature', 100),
  objective: requiredText('Objective', 2000),
  preconditions: optionalText('Preconditions', 4000),
  steps: stepsSchema,
  testData: optionalText('Test data', 4000),
  expectedResult: requiredText('Expected result', 4000),
  priority: z.enum(PRIORITIES, { error: `Priority must be one of ${PRIORITIES.join(', ')}` }),
  testType: z.enum(TEST_TYPES, { error: `Type must be one of ${TEST_TYPES.join(', ')}` }),
  automationEligible: z.boolean().default(false),
  scenarioKey: scenarioKeySchema.nullable().default(null),
};

const scenarioNeedsEligible = (v: { scenarioKey?: string | null; automationEligible?: boolean }) =>
  !v.scenarioKey || v.automationEligible === true;
const scenarioRefine = {
  message: 'A scenario key can only be set on an automation-eligible test case',
  path: ['scenarioKey'],
};

export const createTestCaseSchema = z
  .strictObject({
    ...testCaseFields,
    /** Set when the case comes from an AI generation; it then starts as an AI draft. */
    generationId: uuidSchema.optional(),
  })
  .refine(scenarioNeedsEligible, scenarioRefine);
export type CreateTestCaseInput = z.infer<typeof createTestCaseSchema>;

export const updateTestCaseSchema = z
  .strictObject({
    title: testCaseFields.title.optional(),
    description: z.string().trim().max(4000).optional(),
    feature: testCaseFields.feature.optional(),
    objective: testCaseFields.objective.optional(),
    preconditions: z.string().trim().max(4000).optional(),
    steps: stepsSchema.optional(),
    testData: z.string().trim().max(4000).optional(),
    expectedResult: testCaseFields.expectedResult.optional(),
    priority: testCaseFields.priority.optional(),
    testType: testCaseFields.testType.optional(),
    automationEligible: z.boolean().optional(),
    scenarioKey: scenarioKeySchema.nullable().optional(),
    /** Optimistic concurrency: the version the client edited. */
    version: z.number().int().positive(),
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'version'), 'Nothing to update');
export type UpdateTestCaseInput = z.infer<typeof updateTestCaseSchema>;

export const reviewSchema = z.strictObject({
  note: z.string().trim().max(1000).optional(),
});
export const rejectReviewSchema = z.strictObject({
  note: requiredText('Rejection reason', 1000),
});

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const csvEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.enum(values)));
const dateParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates must be YYYY-MM-DD')
  .optional();

export const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
};

export const listTestCasesQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: csvEnum(TEST_CASE_STATUSES).optional(),
  feature: z.string().trim().max(100).optional(),
  priority: csvEnum(PRIORITIES).optional(),
  testType: csvEnum(TEST_TYPES).optional(),
  source: z.enum(['MANUAL', 'AI']).optional(),
  automated: bool.optional(),
  ...pagination,
});
export type ListTestCasesQuery = z.infer<typeof listTestCasesQuerySchema>;

export const startManualExecutionSchema = z.strictObject({ testCaseId: uuidSchema });

export const recordManualResultSchema = z
  .strictObject({
    status: z.enum(FINAL_MANUAL_STATUSES, {
      error: `Status must be one of ${FINAL_MANUAL_STATUSES.join(', ')}`,
    }),
    actualResult: requiredText('Actual result', 4000),
    errorMessage: z.string().trim().max(4000).optional(),
    notes: z.string().trim().max(4000).optional(),
  })
  .refine((v) => v.status !== 'FAILED' || !!v.errorMessage, {
    message: 'Describe the failure in errorMessage',
    path: ['errorMessage'],
  });
export type RecordManualResultInput = z.infer<typeof recordManualResultSchema>;

export const listExecutionsQuerySchema = z.object({
  status: csvEnum(EXECUTION_STATUSES).optional(),
  executionType: z.enum(['MANUAL', 'AUTOMATED']).optional(),
  testCaseId: uuidSchema.optional(),
  runId: uuidSchema.optional(),
  feature: z.string().trim().max(100).optional(),
  from: dateParam,
  to: dateParam,
  ...pagination,
});
export type ListExecutionsQuery = z.infer<typeof listExecutionsQuerySchema>;

const defectFields = {
  title: requiredText('Title', 200),
  description: optionalText('Description', 4000),
  feature: requiredText('Feature', 100),
  preconditions: optionalText('Preconditions', 4000),
  stepsToReproduce: requiredText('Steps to reproduce', 8000),
  expectedResult: requiredText('Expected result', 4000),
  actualResult: requiredText('Actual result', 8000),
  environment: requiredText('Environment', 200),
  severity: z.enum(DEFECT_SEVERITIES, {
    error: `Severity must be one of ${DEFECT_SEVERITIES.join(', ')}`,
  }),
  priority: z.enum(DEFECT_PRIORITIES, {
    error: `Priority must be one of ${DEFECT_PRIORITIES.join(', ')}`,
  }),
};

export const createDefectSchema = z.strictObject({
  ...defectFields,
  testCaseId: uuidSchema.optional(),
  executionId: uuidSchema.optional(),
  assigneeId: uuidSchema.optional(),
});
export type CreateDefectInput = z.infer<typeof createDefectSchema>;

export const updateDefectSchema = z
  .strictObject({
    title: defectFields.title.optional(),
    description: z.string().trim().max(4000).optional(),
    feature: defectFields.feature.optional(),
    preconditions: z.string().trim().max(4000).optional(),
    stepsToReproduce: defectFields.stepsToReproduce.optional(),
    expectedResult: defectFields.expectedResult.optional(),
    actualResult: defectFields.actualResult.optional(),
    environment: defectFields.environment.optional(),
    severity: defectFields.severity.optional(),
    priority: defectFields.priority.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateDefectInput = z.infer<typeof updateDefectSchema>;

export const transitionDefectSchema = z.strictObject({
  to: z.enum(DEFECT_STATUSES, { error: `Status must be one of ${DEFECT_STATUSES.join(', ')}` }),
  note: z.string().trim().max(2000).optional(),
  assigneeId: uuidSchema.optional(),
});
export const assignDefectSchema = z.strictObject({ assigneeId: uuidSchema.nullable() });
export const linkExecutionSchema = z.strictObject({ executionId: uuidSchema });
export const commentSchema = z.strictObject({ note: requiredText('Comment', 2000) });

export const listDefectsQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: csvEnum(DEFECT_STATUSES).optional(),
  severity: csvEnum(DEFECT_SEVERITIES).optional(),
  priority: csvEnum(DEFECT_PRIORITIES).optional(),
  feature: z.string().trim().max(100).optional(),
  assigneeId: uuidSchema.optional(),
  testCaseId: uuidSchema.optional(),
  from: dateParam,
  to: dateParam,
  ...pagination,
});
export type ListDefectsQuery = z.infer<typeof listDefectsQuerySchema>;

export const reportFilterSchema = z.object({
  from: dateParam,
  to: dateParam,
  feature: z.string().trim().max(100).optional(),
  testType: csvEnum(TEST_TYPES).optional(),
  priority: csvEnum(PRIORITIES).optional(),
  status: csvEnum(EXECUTION_STATUSES).optional(),
  severity: csvEnum(DEFECT_SEVERITIES).optional(),
  executionType: z.enum(['MANUAL', 'AUTOMATED']).optional(),
});
export type ReportFilter = z.infer<typeof reportFilterSchema>;
