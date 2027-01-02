import { expect, test, type Page } from '@playwright/test';
import { apiWrite, baseUrl, runE2EPython, seedAdminAndAuthenticate, signUp } from './support';

async function post(page: Page, endpoint: string, data?: unknown) {
  return apiWrite(page, endpoint, data);
}

function readReconciliation(marketId: number, userNames: string[]) {
  const snapshot = runE2EPython(
    `import json,sqlite3,sys
con=sqlite3.connect(sys.argv[1])
con.row_factory=sqlite3.Row
market_id=int(sys.argv[2])
names=sys.argv[3:]
users=[dict(row) for row in con.execute(
  "SELECT u.name,u.balance,COALESCE((SELECT SUM(l.amount) FROM ledger l WHERE l.user_id=u.id AND l.account='user'),0) AS ledger_balance "
  "FROM users u WHERE u.name IN (%s)" % ",".join("?" for _ in names), names)]
systems=[dict(row) for row in con.execute(
  "SELECT s.name,s.balance,COALESCE((SELECT SUM(l.amount) FROM ledger l WHERE l.account=s.name),0) AS ledger_balance "
  "FROM system_accounts s")]
result={
  "ledger_sum":con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger").fetchone()[0],
  "user_mismatches":con.execute(
    "SELECT COUNT(*) FROM users u WHERE u.balance<>(SELECT COALESCE(SUM(l.amount),0) FROM ledger l WHERE l.user_id=u.id AND l.account='user')").fetchone()[0],
  "system_mismatches":con.execute(
    "SELECT COUNT(*) FROM system_accounts s WHERE s.balance<>(SELECT COALESCE(SUM(l.amount),0) FROM ledger l WHERE l.account=s.name)").fetchone()[0],
  "fees":con.execute(
    "SELECT COALESCE(SUM(amount),0) FROM ledger WHERE account='fees' "
    "AND ref IN (SELECT 'order:' || id FROM orders WHERE market_id=?)",
    (market_id,)).fetchone()[0],
  "collateral":con.execute(
    "SELECT COALESCE(SUM(amount),0) FROM ledger WHERE account='collateral' "
    "AND (ref IN (SELECT 'order:' || id FROM orders WHERE market_id=?) OR ref='market:' || ?)",
    (market_id, market_id)).fetchone()[0],
  "positions":con.execute("SELECT COUNT(*) FROM positions WHERE market_id=? AND (yes>0 OR no>0)",(market_id,)).fetchone()[0],
  "open_orders":con.execute("SELECT COUNT(*) FROM orders WHERE market_id=? AND status='open'",(market_id,)).fetchone()[0],
  "trades":con.execute("SELECT COUNT(*) FROM trades WHERE market_id=?",(market_id,)).fetchone()[0],
  "ledger_rows":con.execute("SELECT COUNT(*) FROM ledger").fetchone()[0],
  "users":users,
  "systems":systems,
}
print(json.dumps(result))
con.close()`,
    String(marketId),
    ...userNames,
  );
  return JSON.parse(snapshot) as {
    ledger_sum: number;
    user_mismatches: number;
    system_mismatches: number;
    fees: number;
    collateral: number;
    positions: number;
    open_orders: number;
    trades: number;
    ledger_rows: number;
    users: Array<{ name: string; balance: number; ledger_balance: number }>;
    systems: Array<{ name: string; balance: number; ledger_balance: number }>;
  };
}

async function expectHealthyLedger(page: Page) {
  const response = await page.context().request.get(`${baseUrl}/api/health`);
  expect(response.ok()).toBeTruthy();
  const health = await response.json();
  expect(health.database).toMatchObject({
    ok: true,
    ledger_sum: 0,
    user_mismatches: 0,
    system_mismatches: 0,
  });
}

test('two-admin TOTP governance settles once and reconciles every account', async ({
  browser,
}, testInfo) => {
  const holderContext = await browser.newContext();
  const counterpartyContext = await browser.newContext();
  const proposerContext = await browser.newContext();
  const approverContext = await browser.newContext();
  const holder = await holderContext.newPage();
  const counterparty = await counterpartyContext.newPage();
  const proposer = await proposerContext.newPage();
  const approver = await approverContext.newPage();
  const holderName = 'Settlement Holder';
  const counterpartyName = 'Settlement Counterparty';
  const proposerName = 'Settlement Proposer';
  const approverName = 'Settlement Approver';

  try {
    await signUp(holder, holderName, '0789010301');
    await signUp(counterparty, counterpartyName, '0789010302');
    await signUp(proposer, proposerName, '0789010303');
    await signUp(approver, approverName, '0789010304');
    await seedAdminAndAuthenticate(proposer, proposerName, '0789010303');
    await seedAdminAndAuthenticate(approver, approverName, '0789010304');

    const marketResponse = await holder.context().request.get(`${baseUrl}/api/markets`);
    expect(marketResponse.ok()).toBeTruthy();
    const markets = await marketResponse.json() as Array<{
      id: number;
      title: string;
      status: string;
    }>;
    const unusedMarketId = Number(runE2EPython(
      `import sqlite3,sys,time
con=sqlite3.connect(sys.argv[1])
row=con.execute(
 "SELECT m.id FROM markets m WHERE m.status='open' AND m.closes_at>? "
 "AND NOT EXISTS (SELECT 1 FROM trades t WHERE t.market_id=m.id) "
 "AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.market_id=m.id AND o.status='open') "
 "AND NOT EXISTS (SELECT 1 FROM market_links ml WHERE ml.market_id=m.id AND (ml.series_code LIKE 'RWA.CPI.%' OR ml.entity_type='game')) "
 "AND LOWER(m.title || ' ' || m.source || ' ' || m.rules) NOT LIKE '%cpi%' "
 "AND LOWER(m.title || ' ' || m.source || ' ' || m.rules) NOT LIKE '%inflation%' "
 "AND LOWER(m.title || ' ' || m.source || ' ' || m.rules) NOT LIKE '%nisr%' "
 "AND LOWER(m.rules) NOT LIKE '%central bank rate%' "
 "ORDER BY m.id LIMIT 1", (time.time(),)).fetchone()
con.close()
print(row[0] if row else "")
`,
    ));
    const market = markets.find((candidate) =>
      candidate.id === unusedMarketId && candidate.status === 'open'
    );
    expect(market).toBeDefined();

    const yesOrder = await post(holder, '/api/orders', {
      market_id: market!.id, side: 'yes', price: 50, qty: 5, tif: 'gtc',
    });
    expect(yesOrder.ok()).toBeTruthy();
    const noOrder = await post(counterparty, '/api/orders', {
      market_id: market!.id, side: 'no', price: 50, qty: 5, tif: 'gtc',
    });
    expect(noOrder.ok()).toBeTruthy();
    expect((await noOrder.json()).filled).toBe(5);
    await expectHealthyLedger(holder);

    const postTrade = readReconciliation(market!.id, [
      holderName, counterpartyName, proposerName, approverName,
    ]);
    expect(postTrade.ledger_sum).toBe(0);
    expect(postTrade.user_mismatches).toBe(0);
    expect(postTrade.system_mismatches).toBe(0);
    expect(postTrade.positions).toBe(2);
    expect(postTrade.open_orders).toBe(0);
    expect(postTrade.trades).toBe(1);
    expect(postTrade.fees).toBe(10);
    expect(postTrade.users.find((user) => user.name === holderName)?.balance).toBe(49_745);
    expect(postTrade.users.find((user) => user.name === counterpartyName)?.balance).toBe(49_745);

    const closed = await post(proposer, `/api/admin/markets/${market!.id}/close`);
    expect(closed.ok()).toBeTruthy();
    await proposer.goto(`/control/resolutions/${market!.id}`);
    await proposer.getByRole('button', { name: 'Propose determination' }).click();
    const proposeModal = proposer.locator('form').filter({ hasText: 'Submit proposal' });
    await proposeModal.locator('input[type="number"]').first().fill(String(market!.id));
    await proposeModal.locator('select').selectOption('yes');
    await proposeModal.getByPlaceholder('e.g. 21.5%').fill('Synthetic final result');
    await proposeModal.getByPlaceholder('https://statistics.gov.rw/...').fill(
      'https://example.test/synthetic-settlement-evidence',
    );
    await proposeModal.getByPlaceholder('Exact quoted text or table extract supporting this outcome.').fill(
      'Synthetic result excerpt recorded for isolated browser verification.',
    );
    await proposeModal.getByRole('button', { name: 'Submit proposal' }).click();
    await expect(proposer.getByText(/Determination proposed for Market #/)).toBeVisible();
    await testInfo.attach('governance-proposal-submitted.png', {
      body: await proposer.screenshot(),
      contentType: 'image/png',
    });

    const proposalResponse = await proposer.context().request.get(
      `${baseUrl}/api/markets/${market!.id}`,
    );
    expect(proposalResponse.ok()).toBeTruthy();
    const details = await proposalResponse.json();
    const determinationId = details.determination.id as number;
    const selfApproval = await post(
      proposer,
      `/api/admin/markets/${market!.id}/determinations/${determinationId}/approve`,
    );
    expect(selfApproval.status()).toBe(403);

    await approver.goto(`/control/resolutions/${market!.id}`);
    await expect(approver.getByText(`Determination #${determinationId}`).first()).toBeVisible();
    await approver.getByRole('button', { name: 'Approve determination' }).click();
    await expect.poll(async () => {
      const response = await holder.context().request.get(
        `${baseUrl}/api/markets/${market!.id}`,
      );
      return (await response.json()).status;
    }, { timeout: 15_000 }).toBe('settled');
    await expectHealthyLedger(holder);

    const settled = readReconciliation(market!.id, [
      holderName, counterpartyName, proposerName, approverName,
    ]);
    expect(settled.ledger_sum).toBe(0);
    expect(settled.user_mismatches).toBe(0);
    expect(settled.system_mismatches).toBe(0);
    expect(settled.positions).toBe(0);
    expect(settled.open_orders).toBe(0);
    expect(settled.trades).toBe(1);
    expect(settled.fees).toBe(10);
    expect(settled.collateral).toBe(0);
    expect(settled.users.find((user) => user.name === holderName)?.balance).toBe(50_245);
    expect(settled.users.find((user) => user.name === counterpartyName)?.balance).toBe(49_745);
    expect(settled.systems.every((account) => account.balance === account.ledger_balance)).toBe(true);

    const ledgerRowsBeforeDuplicate = settled.ledger_rows;
    const duplicateApproval = await post(
      approver,
      `/api/admin/markets/${market!.id}/determinations/${determinationId}/approve`,
    );
    expect(duplicateApproval.status()).toBe(409);
    expect(readReconciliation(market!.id, [
      holderName, counterpartyName, proposerName, approverName,
    ]).ledger_rows).toBe(ledgerRowsBeforeDuplicate);
    await testInfo.attach('governance-settlement-reconciled.png', {
      body: await approver.screenshot(),
      contentType: 'image/png',
    });
  } finally {
    await holderContext.close();
    await counterpartyContext.close();
    await proposerContext.close();
    await approverContext.close();
  }
});
