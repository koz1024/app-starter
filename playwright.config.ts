import { defineConfig } from '@playwright/test';
import { BASE_URL, STATE_DIR } from './scripts/lib/verifyEnv';

/**
 * End-to-end tests run against the compiled app of the throwaway verification environment
 * (`npm run verify:up`), never against a dev server or the database on port 3306.
 * Run them with `npm run -s e2e` (see scripts/e2e.ts); specs live next to each module's other
 * tests, in `src/modules/<module>/tests/e2e/<NNN-feature>.e2e.ts`.
 */
export default defineConfig({
  testDir: 'src/modules',
  // `.e2e.ts`, not `.test.ts`: keeps these out of `npm test`, which is database-free.
  testMatch: '**/tests/e2e/**/*.e2e.ts',
  outputDir: `${STATE_DIR}/playwright`,
  // Files run in parallel, the tests inside a file in order: a spec builds its own data
  // (unique names, see `unique()` in the support helpers) and may rely on its own earlier steps.
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: [['dot']],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
