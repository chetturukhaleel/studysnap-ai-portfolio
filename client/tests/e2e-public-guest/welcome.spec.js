import { test, expect } from '@playwright/test';

test('welcome starts wake while visible, allows keyboard entry and is not repeated', async ({ page }) => {
  let wake = 0; let ready = 0;
  await page.route('https://studysnap-public-guest-api.onrender.com/health', route => { wake++; return route.abort(); });
  await page.route('**/api/public/guest/ready', route => { ready++; return route.fulfill({json:{ok:true}}); });
  await page.route('**/api/public/guest/session', route => route.fulfill({json:{limits:{maxVideoBytes:10485760,maxDurationSeconds:60,dailyJobsPerGuest:3}}}));
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Knowledge in motion.'})).toBeVisible();
  await expect(page.getByRole('button',{name:/Enter StudySnap/})).toBeFocused();
  await expect.poll(() => ready).toBe(1);
  expect(wake).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Guest limits: 10 MB/)).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Knowledge in motion.'})).toHaveCount(0);
});

test('sample is accessible directly from welcome without waiting for readiness', async ({page}) => {
  await page.route('https://studysnap-public-guest-api.onrender.com/health', route => route.abort());
  await page.route('**/api/public/guest/ready', () => {});
  await page.goto('/');
  await page.getByRole('link',{name:/Explore sample lecture/}).click();
  await expect(page).toHaveURL(/\/status\/demo-lecture/);
});
