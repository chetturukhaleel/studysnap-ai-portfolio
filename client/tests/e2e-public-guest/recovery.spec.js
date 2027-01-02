import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('studysnap-welcomed', '1'));
  await page.route('https://studysnap-public-guest-api.onrender.com/health', route => route.abort());
});

test('shows wake status and sample, then restores limits and upload after recovery', async ({ page }) => {
  let checks = 0;
  let sessions = 0;
  await page.route('**/api/public/guest/ready', async (route) => {
    checks++;
    if (checks === 1) return route.fulfill({ status: 503, json: { error: 'Temporarily unavailable', code: 'upstream_unavailable' } });
    return route.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/public/guest/session', async (route) => {
    sessions++;
    return route.fulfill({ json: { limits: { maxVideoBytes: 10485760, maxDurationSeconds: 60, dailyJobsPerGuest: 3 } } });
  });
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('Waking up AI services');
  await expect(page.getByRole('link', { name: /Open the bundled sample lecture/ })).toBeVisible();
  await expect(page.getByText(/Guest limits: 10 MB/)).toBeVisible({ timeout: 10000 });
  await expect(page.getByText('Generate Study Pack', { exact: true }).first()).toBeVisible();
  expect(checks).toBe(2);
  expect(sessions).toBe(1);
});

test('configuration error stops and manual retry restores the interface', async ({ page }) => {
  await page.route('**/api/public/guest/ready', (route) => route.fulfill({ json: { ok: true } }));
  let attempts = 0;
  await page.route('**/api/public/guest/session', async (route) => {
    attempts++;
    if (attempts === 1) return route.fulfill({ status: 503, json: { error: 'Service is not configured.', code: 'configuration_error' } });
    return route.fulfill({ json: { limits: { maxVideoBytes: 10485760, maxDurationSeconds: 60, dailyJobsPerGuest: 3 } } });
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('not configured');
  expect(attempts).toBe(1);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText(/Guest limits: 10 MB/)).toBeVisible();
});
