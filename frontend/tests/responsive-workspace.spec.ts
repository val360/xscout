import { expect, test, type Page } from '@playwright/test';

const laptop = { width: 1512, height: 982 };
const phone = { width: 393, height: 852 };
const canvasKey = 'xscout.canvas.v3';

function quote(ticker: string) {
  const values = ['1d', '5d', '2w', '1m', '3m', '6m', '1y', '5y'].flatMap((period, i) => [
    [`change${period}`, i % 2 ? '-10.26%' : '+2.38%'],
    [`change${period}Class`, i % 2 ? 'negative' : 'positive'],
  ]);
  return { ticker, price: '$243.27', marketCap: '$1.24T', ...Object.fromEntries(values) };
}

async function library(page: Page) {
  const lists: { id: string; name: string; tickers: string[] }[] = [];
  await page.route('**/api/ticker-lists', (route) => {
    if (route.request().method() === 'POST') {
      const list = { id: `list-${lists.length}`, ...route.request().postDataJSON() };
      lists.push(list);
      return route.fulfill({ status: 201, json: list });
    }
    return route.fulfill({ json: { lists } });
  });
  await page.route('**/api/ticker-lists/*', (route) => {
    const index = lists.findIndex((item) => route.request().url().endsWith(`/${item.id}`));
    lists[index] = { ...lists[index], ...route.request().postDataJSON() };
    return route.fulfill({ json: lists[index] });
  });
  await page.route('**/api/watchlists/performance', (route) => {
    const { tickers } = route.request().postDataJSON();
    return route.fulfill({ json: { rows: tickers.map(quote), errors: [] } });
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Create watchlist' })).toBeVisible();
}

async function createStarter(page: Page) {
  await page.getByRole('button', { name: 'Start with Big Tech' }).click();
  const dialog = page.getByRole('dialog', { name: 'New watchlist' });
  await expect(dialog.getByLabel('New list name')).toHaveValue('Big Tech');
  await dialog.getByRole('button', { name: 'Create watchlist' }).click();
  await expect(page.getByRole('table', { name: 'Watchlist performance' })).toContainText('MSFT');
  await expect(page.getByRole('button', { name: 'Refresh all' })).toBeEnabled();
}

async function checkWidth(page: Page) {
  const overflowing = await page
    .locator('body, .topbar, .workspace-tabs, .card-stack, .table-wrap, main, dialog[open]')
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.scrollWidth > element.clientWidth + 1)
        .map((element) => element.className || element.tagName),
    );
  expect(overflowing).toEqual([]);
}

test.describe('touch workspace', () => {
  test.use({ viewport: phone, isMobile: true, hasTouch: true });

  test('start, change period, edit tickers and switch layouts without a reload', async ({
    page,
  }) => {
    await library(page);
    await page.getByText('Browse starter lists').tap();
    await page.getByLabel('Search lists').fill('aapl');
    await expect(page.getByRole('button', { name: 'Start with Energy' })).toHaveCount(0);
    await checkWidth(page);
    await createStarter(page);
    await checkWidth(page);
    await expect(page.getByText('Cap $1.24T')).toHaveCount(5);
    await page.getByLabel('Performance period').selectOption({ label: '5Y' });
    await expect(page.getByText('-10.26%')).toHaveCount(5);
    await page.getByLabel('Ticker symbol to add').fill('nvda');
    await page.getByRole('button', { name: 'Add', exact: true }).tap();
    await expect(page.getByText('NVDA')).toBeVisible();
    await page.getByRole('button', { name: 'Remove NVDA' }).tap();
    await expect(page.getByText('NVDA')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('MSFT')).toBeVisible();
    await page.getByLabel('Freeform canvas').tap();
    await expect(page.locator('.react-flow__node')).toBeInViewport({ ratio: 0.98 });
    const summary = page.getByRole('button', { name: 'Open Big Tech in stack' });
    await expect(summary.locator('.positive')).toHaveText('5');
    await summary.tap();
    await expect(page.locator('.card-stack .ticker-node')).toHaveCount(1);
    await page.getByLabel('Choose theme').tap();
    await page.getByRole('button', { name: 'Dark theme' }).tap();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('group', { name: 'Colour theme' })).toBeHidden();
    await page.reload();
    await expect(page.getByText('MSFT')).toBeVisible();
    await checkWidth(page);
  });

  test('jump between stacked cards and unpin without deleting the saved list', async ({ page }) => {
    await library(page);
    await page.getByRole('button', { name: 'Lists', exact: true }).tap();
    await createStarter(page);
    // Hold the second quote request across the initial scroll and layout.
    let release!: () => void;
    const quotesReady = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      '**/api/watchlists/performance',
      async (route) => {
        await quotesReady;
        await route.fallback();
      },
      { times: 1 },
    );
    await page.getByLabel('New watchlist').tap();
    await page.getByLabel('New list name').fill('Second list');
    await page.getByLabel('New list tickers').fill('AMD, TSM, NVDA, INTC, AVGO');
    await page.getByRole('button', { name: 'Create watchlist' }).tap();
    await expect(page.getByText('AVGO')).toBeInViewport();
    release();
    await expect(page.getByRole('button', { name: 'Refresh all' })).toBeEnabled();
    await expect(page.getByText('AVGO')).toBeInViewport();
    await page.getByRole('button', { name: 'Watchlists 2' }).tap();
    await page.getByRole('button', { name: 'Show Big Tech on the canvas' }).tap();
    await expect(page.getByText('AAPL')).toBeInViewport();
    await page.getByRole('button', { name: 'Remove Big Tech from the canvas' }).tap();
    await page.getByRole('button', { name: 'Watchlists 1' }).tap();
    await page.getByRole('button', { name: 'Add Big Tech to canvas' }).tap();
    await expect(page.getByText('MSFT')).toBeInViewport();
    await checkWidth(page);
  });

  test('the phone tab bar stays reachable in portrait and landscape', async ({ page }) => {
    await library(page);
    await page.route('**/api/watts/dashboard**', (route) =>
      route.fulfill({
        json: {
          northStar: { lede: 'Power markets', spreads: [] },
          panels: [
            {
              id: 'compute',
              title: 'Compute',
              metrics: [],
              tickers: ['MSFT'],
              rows: [
                {
                  ticker: 'MSFT',
                  name: 'Microsoft',
                  windows: {},
                  price: '$243.27',
                  sparkline: [1, 3],
                },
              ],
            },
          ],
        },
      }),
    );
    await page.route('**/api/monitor', (route) =>
      route.fulfill({
        json: { alerts: [], recaps: [], accounts: [], sources: [], running: false },
      }),
    );
    for (const viewport of [phone, { width: 852, height: 393 }]) {
      await page.setViewportSize(viewport);
      await page.getByRole('tab', { name: 'Watts' }).tap();
      await expect(page.getByText('Microsoft')).toBeVisible();
      await checkWidth(page);
      await page.getByRole('tab', { name: 'X Monitor' }).tap();
      await page.getByRole('button', { name: 'Daily recaps' }).tap();
      await expect(page.getByText('No recaps yet')).toBeVisible();
      await checkWidth(page);
      await page.getByRole('tab', { name: 'Canvas' }).tap();
      await expect(page.getByText('Browse starter lists')).toBeInViewport({ ratio: 1 });
    }
    await page.setViewportSize(phone);
  });
});

test('MacBook canvas fits quotes and keeps its geometry after a phone layout switch', async ({
  page,
}) => {
  await page.setViewportSize(laptop);
  await library(page);
  await createStarter(page);
  const table = page.locator('.table-wrap');
  await expect(table).toBeInViewport({ ratio: 1 });
  await checkWidth(page);
  expect(await table.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  const layout = () =>
    page.evaluate((key) => {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
      const node = saved.nodes?.[0];
      return { position: node?.position, style: node?.style, viewport: saved.viewport };
    }, canvasKey);
  await expect.poll(async () => (await layout()).position).toBeTruthy();
  const before = await layout();
  await page.setViewportSize(phone);
  await expect(page.getByLabel('Performance period')).toBeVisible();
  await page.getByRole('button', { name: 'Refresh all' }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect(await layout()).toEqual(before);
  await page.setViewportSize(laptop);
  await expect(page.locator('.react-flow__node')).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('Search lists')).toBeVisible();
  await checkWidth(page);
});

test('keyboard shortcuts and the empty state work with the library collapsed', async ({ page }) => {
  await page.setViewportSize(laptop);
  await library(page);
  await page.keyboard.press('\\');
  await page.getByRole('button', { name: 'Create watchlist' }).click();
  await expect(page.getByLabel('New list name')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByLabel('Show lists panel').click();
  await page.keyboard.press('/');
  await expect(page.getByLabel('Search lists')).toBeFocused();
  await page.getByLabel('Search lists').blur();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await checkWidth(page);
});

test('collapsing watchlists docks all canvas tools outside the card area', async ({ page }) => {
  await page.setViewportSize(laptop);
  await library(page);
  await createStarter(page);
  await page.getByLabel('Hide lists panel').click();

  const rail = page.getByRole('complementary', { name: 'Canvas tools' });
  const canvas = page.getByLabel('Ticker list canvas');
  await expect(rail).toBeVisible();
  await expect(canvas.locator('.react-flow__panel')).toHaveCount(0);
  await expect(rail.getByRole('img', { name: 'Canvas minimap' })).toBeVisible();
  await expect(rail.getByRole('link', { name: 'React Flow attribution' })).toBeVisible();
  const bounds = await rail.boundingBox();
  expect(bounds!.x).toBe(0);
  expect(bounds!.width).toBeLessThanOrEqual(64);
  expect((await canvas.boundingBox())!.x).toBe(bounds!.width);
  for (const tool of await rail.locator('button, select, svg[role="img"], a').all()) {
    const box = await tool.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.width);
  }

  const reset = rail.getByLabel('Reset zoom to 100%');
  await rail.getByLabel('Zoom in').click();
  await expect(reset).toHaveText('120%');
  await rail.getByLabel('Zoom out').click();
  await expect(reset).toHaveText('100%');
  await rail.getByLabel('Fit all lists in view').click();
  await expect(reset).not.toHaveText('100%');
  await reset.click();
  await expect(reset).toHaveText('100%');
  await rail.getByLabel('Scroll wheel behaviour').selectOption('pan');
  await rail.getByLabel('Hide minimap').click();
  await expect(page.locator('.react-flow__minimap')).toHaveCount(0);
  await rail.getByLabel('Show minimap').click();
  await expect(rail.getByRole('img', { name: 'Canvas minimap' })).toBeVisible();

  await rail.getByLabel('Show lists panel').click();
  await expect(rail).toHaveCount(0);
  await expect(page.getByLabel('Search lists')).toBeVisible();
  await expect(canvas.getByLabel('Scroll wheel behaviour')).toHaveValue('pan');
  await expect(canvas.getByRole('img', { name: 'Canvas minimap' })).toBeVisible();
  await expect(page.getByLabel('Zoom in')).toHaveCount(1);
});
