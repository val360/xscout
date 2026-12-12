import { expect, test } from '@playwright/test';

test('manage the X watchlist, open source links and review all recap posts', async ({ page }) => {
  const accounts = [{ handle: 'pennycheck', errors: [] as string[] }];
  const post = {
    id: '10', handle: 'pennycheck', createdAt: '2026-06-01T14:00:00Z', text: 'Test alert',
    url: 'https://x.com/pennycheck/status/10', reason: 'Watchlist',
  };
  const alerts = [post];
  await page.route('**/api/monitor', (route) => route.fulfill({ json: {
    accounts, alerts, running: true, sources: ['public'], lastCheck: post.createdAt,
    recaps: [{ day: '2026-06-01', summary: '2 posts', posts: [
      post, { ...post, id: '11', reason: null, text: 'Quiet post' },
    ] }],
  } }));
  await page.route('**/api/monitor/accounts', async (route) => {
    const handle = route.request().postDataJSON().handle;
    if (handle === '@pennycheck') {
      return route.fulfill({ status: 400, json: { error: 'Already watching @pennycheck.' } });
    }
    accounts.push({ handle: handle.slice(1), errors: [] });
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/monitor/accounts/Example', (route) => {
    expect(route.request().method()).toBe('DELETE');
    accounts.pop();
    return route.fulfill({ status: 204 });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: 'X Monitor' }).click();
  await expect(page).toHaveURL(/#monitor$/);
  await expect(page.getByRole('link', { name: /Test alert/ })).toHaveAttribute('href', post.url);
  await expect(page.getByText(/10:00 AM ET/, { exact: false }).first()).toBeVisible();
  await expect(page.getByText('Quiet post')).toHaveCount(0);
  const input = page.getByLabel('X handle');
  await input.fill('@pennycheck');
  await input.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Already watching');
  await input.fill('@Example');
  await input.press('Enter');
  const remove = page.getByLabel('Remove @Example');
  await expect(remove).toBeVisible();
  await page.reload();
  await remove.click();
  await expect(remove).toHaveCount(0);
  await page.getByRole('button', { name: 'Daily recaps' }).click();
  await page.getByText('View 2 posts').click();
  await expect(page.getByText('Quiet post')).toBeVisible();
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.getByRole('tab', { name: 'Canvas' }).click();
  await expect(page.getByLabel('Ticker list canvas')).toBeVisible();
});

test('desktop notifications skip existing alerts and continue across views', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Notification', { value: class {
      static permission = 'granted';
      static requestPermission = () => Promise.resolve('granted');
      constructor(title: string) { localStorage.setItem('ping', title); }
    } });
  });
  const posts: { id: string; handle: string; reason: string }[] = [];
  posts.push({ id: '1', handle: 'Example', reason: 'Watchlist' });
  await page.route('**/api/monitor', (route) => route.fulfill({ json: {
    accounts: [], alerts: posts.map((post) => ({
      ...post, createdAt: '2026-07-01T14:00:00Z', text: 'Example', url: 'https://x.com/Example',
    })), running: true, sources: ['public'], recaps: [],
  } }));
  await page.clock.install();
  await page.goto('/#monitor');
  await page.getByLabel(/Desktop alerts/).check();
  await page.getByRole('tab', { name: 'Canvas' }).click();
  await page.clock.fastForward(61_000);
  expect(await page.evaluate(() => localStorage.getItem('ping'))).toBeNull();
  posts.push({ id: '2', handle: 'Example', reason: 'Subscriber' });
  await page.clock.fastForward(61_000);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ping'))).toContain('Subscriber');
});
