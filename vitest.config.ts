import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';

// Use a specific Chromium when one is provided (for example a preinstalled
// browser); otherwise Playwright uses the one it downloaded.
const executablePath = process.env.OTG_CHROMIUM_PATH || undefined;

export default defineConfig({
  define: { __OTG_VERSION__: JSON.stringify('0.0.0-test') },
  test: {
    globals: true,
    restoreMocks: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'jsdom',
          include: ['tests/unit/**/*.test.ts']
        }
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['tests/browser/**/*.test.ts'],
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: false,
            provider: playwright({ launchOptions: { executablePath } }),
            instances: [{ browser: 'chromium', viewport: { width: 390, height: 844 } }]
          }
        }
      }
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'scripts/lib/**/*.ts'],
      exclude: ['src/**/*.d.ts', 'src/types.ts'],
      reporter: ['text', 'html', 'json-summary'],
      thresholds: {
        // Aggregate thresholds for the whole project…
        lines: 90,
        statements: 90,
        functions: 90,
        branches: 85,
        // …and the same minimums for every file.
        perFile: { lines: 90, statements: 90, functions: 90, branches: 85 }
      }
    }
  }
});
