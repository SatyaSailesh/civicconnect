import { defineConfig } from '@playwright/test';
import process from 'node:process';
import { randomUUID } from 'node:crypto';

process.env.CIVICCONNECT_BROWSER_RUN ||= randomUUID();

export default defineConfig({
    testDir: './e2e', timeout: 180000, workers: 1,
    use: {
        baseURL: 'http://localhost:5174', channel: process.env.PLAYWRIGHT_CHANNEL || undefined, trace: 'retain-on-failure',
        // Exercise the local UI with its built-in font fallback when the public CDN is unavailable.
        launchOptions: { args: ['--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND'] },
    },
    webServer: [
        { command: 'npm run demo --prefix ../backend', url: 'http://127.0.0.1:5001/health', timeout: 120000 },
        { command: 'npm run demo', url: 'http://localhost:5174' },
    ],
});
