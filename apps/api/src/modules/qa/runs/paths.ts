import path from 'node:path';

/** Repository root (works from src/ under tsx and from dist/ after a build: same depth). */
export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../../..');
export const AUTOMATION_DIR = path.join(REPO_ROOT, 'tests', 'automation');
export const DEFAULT_ARTIFACTS_DIR = path.join(REPO_ROOT, 'artifacts', 'runs');
