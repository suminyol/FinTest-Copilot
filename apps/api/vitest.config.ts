import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Integration test files share one database, so files run one at a time.
    fileParallelism: false,
    projects: [
      {
        test: {
          name: 'unit',
          include: ['test/*.test.ts', 'test/unit/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'integration',
          include: ['test/integration/**/*.test.ts'],
          globalSetup: ['test/integration/globalSetup.ts'],
          environment: 'node',
          testTimeout: 15_000,
        },
      },
    ],
  },
});
