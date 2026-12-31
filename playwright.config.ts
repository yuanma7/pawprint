import { defineConfig, devices } from '@playwright/test';

const isCI = !!process.env.CI;
const phone = devices['Pixel 7'];
const accountBuild = 'node_modules/.cache/pawprint-account';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  // In CI, fail if someone leaves a test.only behind.
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  // GitHub's computers are small, so Playwright would run one test at a time there.
  workers: isCI ? 2 : undefined,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    trace: 'on-first-retry',
    // Maps need WebGL. This draws it without a graphics card, which GitHub's computers don't have.
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  projects: [
    {
      name: 'on-device',
      testMatch: ['home.spec.ts', 'dogs.spec.ts', 'places.spec.ts', 'places-tab.spec.ts', 'reminder.spec.ts'],
      use: { ...phone, baseURL: 'http://localhost:4173' },
    },
    {
      name: 'with-account',
      testMatch: ['account.spec.ts', 'photos.spec.ts', 'place-sync.spec.ts', 'sharing.spec.ts', 'nearby.spec.ts', 'shared-places.spec.ts'],
      use: { ...phone, baseURL: 'http://localhost:4174' },
    },
    // Checks the files in supabase/migrations on a throwaway database. No browser needed.
    { name: 'database', testMatch: 'database.spec.ts' },
  ],
  // Playwright builds and starts the app twice, without and with accounts, then stops both.
  // Vite allows one preview per project unless told otherwise, hence --bypass-lock.
  // These settings win over .env.local, so tests never reach a real database.
  webServer: [
    {
      command: 'npm run build && npm run preview',
      url: 'http://localhost:4173',
      reuseExistingServer: false,
      env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '', VITE_GEOAPIFY_KEY: 'test-key' },
    },
    {
      command: `npx vite build --outDir ${accountBuild} --emptyOutDir && npx vite preview --outDir ${accountBuild} --port 4174 --strictPort --bypass-lock`,
      url: 'http://localhost:4174',
      reuseExistingServer: false,
      env: {
        VITE_SUPABASE_URL: 'http://supabase.test',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'test-key',
        VITE_GEOAPIFY_KEY: 'test-key',
      },
    },
  ],
});
