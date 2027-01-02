import { expect, test } from '@playwright/test';
import { apiGet, apiWrite, baseUrl, signUp } from './support';

test('separate users retain authenticated balances and server-backed watchlists', async ({
  browser,
}, testInfo) => {
  const aliceContext = await browser.newContext();
  const bobContext = await browser.newContext();
  const alice = await aliceContext.newPage();
  const bob = await bobContext.newPage();
  try {
    await signUp(alice, 'E2E Alice', '0789010001');
    await signUp(bob, 'E2E Bob', '0789010002');

    const aliceMe = await apiGet(alice, '/api/me');
    const bobMe = await apiGet(bob, '/api/me');
    expect((await aliceMe.json()).balance).toBe(50_000);
    expect((await bobMe.json()).balance).toBe(50_000);

    const marketsResponse = await alice.context().request.get(`${baseUrl}/api/markets`);
    expect(marketsResponse.ok()).toBeTruthy();
    const markets = await marketsResponse.json() as Array<{ id: number; title: string; status: string; event_id?: number | null }>;
    expect(markets.length).toBeGreaterThan(0);
    const market = markets.find((m) => m.status === 'open' && !m.event_id)
      ?? markets.find((m) => m.status === 'open')
      ?? markets[0];
    const marketArticle = alice.locator('article')
      .filter({ hasText: market.title })
      .filter({ has: alice.getByRole('button', { name: 'Add to watchlist' }) })
      .first();
    await marketArticle.scrollIntoViewIfNeeded();
    await expect(marketArticle).toBeVisible();
    await marketArticle.getByRole('button', { name: 'Add to watchlist' }).click();
    await expect.poll(async () => {
      const response = await apiGet(alice, '/api/watchlist');
      return response.json();
    }).toEqual([market.id]);

    await alice.reload();
    await expect.poll(async () => {
      const response = await apiGet(alice, '/api/me');
      return response.status();
    }).toBe(200);
    expect((await (await apiGet(alice, '/api/watchlist')).json()).map(Number))
      .toEqual([market.id]);
    expect(await (await apiGet(bob, '/api/watchlist')).json()).toEqual([]);
    await testInfo.attach('account-watchlist-persisted.png', {
      body: await alice.screenshot(),
      contentType: 'image/png',
    });

    const makerOrder = await apiWrite(bob, '/api/orders', {
      market_id: market.id, side: 'no', price: 40, qty: 5, tif: 'gtc',
    });
    expect(makerOrder.ok()).toBeTruthy();
    await alice.reload();
    const marketCard = alice.locator('article')
      .filter({ hasText: market.title })
      .filter({ has: alice.getByRole('button', { name: /^Yes\b/i }) })
      .first();
    await marketCard.scrollIntoViewIfNeeded();
    await marketCard.getByRole('button', { name: /^Yes\b/i }).click();
    const modeToggle = alice.locator('button[aria-haspopup="menu"]').filter({ hasText: /RWF amount|Contracts|Limit order/i }).first();
    await modeToggle.waitFor();
    await modeToggle.click();
    await alice.getByRole('menuitemradio', { name: /Contracts/i }).click();
    await alice.getByLabel('Contracts').fill('5');
    await alice.getByRole('button', { name: 'Review Buy', exact: true }).click();
    const submitBuy = alice.getByRole('button', { name: 'Submit Buy', exact: true });
    await expect(submitBuy).toBeEnabled();
    await submitBuy.click();
    await expect.poll(async () => {
      const response = await apiGet(alice, '/api/me');
      const me = await response.json();
      return me.positions.some((position: { market_id: number; yes: number }) =>
        position.market_id === market.id && position.yes > 0
      );
    }).toBe(true);
    const aliceAfterTrade = await (await apiGet(alice, '/api/me')).json();
    const bobAfterTrade = await (await apiGet(bob, '/api/me')).json();
    expect(aliceAfterTrade.balance).toBe(49_695);
    expect(bobAfterTrade.balance).toBe(49_795);
    expect(aliceAfterTrade.positions.find(
      (position: { market_id: number }) => position.market_id === market.id
    )?.yes).toBe(5);
    expect(bobAfterTrade.positions.find(
      (position: { market_id: number }) => position.market_id === market.id
    )?.no).toBe(5);
    const detail = await (await alice.context().request.get(
      `${baseUrl}/api/markets/${market.id}`
    )).json();
    expect(detail.recent_trades.some((trade: { qty: number }) => trade.qty === 5)).toBe(true);
    await testInfo.attach('five-contract-match.png', {
      body: await alice.screenshot(),
      contentType: 'image/png',
    });

    const restingOrder = await apiWrite(alice, '/api/orders', {
      market_id: market.id, side: 'yes', price: 1, qty: 3, tif: 'gtc',
    });
    expect((await restingOrder.json()).resting).toBe(3);
    const availableBeforeCancel = (await (
      await apiGet(alice, '/api/me')
    ).json()).available;
    await alice.reload();
    await alice.getByRole('button', { name: 'My positions', exact: true }).first().click();
    await alice.getByTestId('portfolio-tab-orders').click();
    await alice.getByRole('button', { name: 'Cancel', exact: true }).first().click();
    await expect.poll(async () => {
      const response = await apiGet(alice, '/api/me');
      return (await response.json()).orders.length;
    }).toBe(0);
    const availableAfterCancel = (await (
      await apiGet(alice, '/api/me')
    ).json()).available;
    expect(availableAfterCancel).toBe(availableBeforeCancel + 6);
    await testInfo.attach('order-cancelled-collateral-released.png', {
      body: await alice.screenshot(),
      contentType: 'image/png',
    });

    const cashoutBid = await apiWrite(bob, '/api/orders', {
      market_id: market.id, side: 'yes', price: 50, qty: 5, tif: 'gtc',
    });
    expect((await cashoutBid.json()).resting).toBe(5);
    await alice.getByTestId('portfolio-tab-open').click();
    await alice.getByRole('button', { name: 'Cash out', exact: true }).first().click();
    const confirmCashout = alice
      .getByRole('dialog')
      .getByRole('button', { name: /^Sell\b/ });
    await expect(confirmCashout).toBeEnabled();
    await confirmCashout.click();
    await expect.poll(async () => {
      const response = await apiGet(alice, '/api/me');
      const me = await response.json();
      return me.positions.some((position: { market_id: number; yes: number }) =>
        position.market_id === market.id && position.yes > 0
      );
    }).toBe(false);
    expect((await (await apiGet(alice, '/api/me')).json()).balance)
      .toBeGreaterThan(49_695);
    await expect(alice.getByRole('dialog')).toHaveCount(0);
    await expect(alice.getByRole('button', { name: 'RWF 49,940' })).toBeVisible();
    await expect(alice.getByRole('button', { name: /Positions (RWF 0|0)/i })).toBeVisible();

    await testInfo.attach('cashout-completed.png', {
      body: await alice.screenshot(),
      contentType: 'image/png',
    });
  } finally {
    await aliceContext.close();
    await bobContext.close();
  }
});
