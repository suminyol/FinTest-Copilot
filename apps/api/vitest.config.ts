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
          // Inline projects do not inherit root or CLI options such as
          // --hookTimeout, so the timeouts must be set here. They are sized for a
          // hosted database reached over the internet (a few hundred ms per round
          // trip), where one test can need 10+ seconds; on a local database every
          // test finishes in well under a second.
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
