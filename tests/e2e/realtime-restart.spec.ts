import { expect, test } from '@playwright/test';
import { apiGet, baseUrl, runE2EPython, signUp } from './support';

const backendUrl = process.env.ESEKOKO_E2E_BACKEND_URL;
const controlUrl = process.env.ESEKOKO_E2E_CONTROL_URL;
const controlToken = process.env.ESEKOKO_E2E_CONTROL_TOKEN;
if (!backendUrl || !controlUrl || !controlToken) {
  throw new Error('Disposable backend recovery controls were not configured.');
}

async function controlBackend(action: 'stop-backend' | 'start-backend') {
  const response = await fetch(`${controlUrl}/${action}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${controlToken}` },
  });
  if (!response.ok) {
    throw new Error(`Backend ${action} failed: ${response.status} ${await response.text()}`);
  }
}

test('browser re-synchronizes its session and markets after a real backend restart', async ({
  browser,
}, testInfo) => {
  test.setTimeout(90_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  const syncedMarkets: Array<Array<{ id: number; status: string }>> = [];
  const syncedAccounts: Array<{ balance: number }> = [];
  let recoveryStartedAt = 0;
  let streamConnections = 0;

  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.pathname === '/api/markets/stream' && response.status() === 200) {
      streamConnections += 1;
    }
    if (recoveryStartedAt === 0 || Date.now() < recoveryStartedAt) return;
    if (url.pathname === '/api/markets' && response.request().method() === 'GET') {
      void response.json().then((body) => {
        if (Array.isArray(body)) syncedMarkets.push(body);
      }).catch(() => undefined);
    }
    if (url.pathname === '/api/me' && response.request().method() === 'GET') {
      void response.json().then((body) => {
        if (typeof body.balance === 'number') syncedAccounts.push(body);
      }).catch(() => undefined);
    }
  });

  try {
    await signUp(page, 'Restart Verification User', '0789010501');
    await expect.poll(() => streamConnections).toBeGreaterThan(0);
    const accountBefore = await (await apiGet(page, '/api/me')).json();
    expect(accountBefore.balance).toBe(50_000);

    const marketResponse = await context.request.get(`${baseUrl}/api/markets`);
    const markets = await marketResponse.json() as Array<{
      id: number;
      title: string;
      status: string;
    }>;
    const market = markets.find((candidate) => candidate.status === 'open');
    expect(market).toBeDefined();
    const databaseBefore = JSON.parse(runE2EPython(
      `import json,sqlite3,sys
con=sqlite3.connect(sys.argv[1])
result={
 "ledger_sum":con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger").fetchone()[0],
 "ledger_rows":con.execute("SELECT COUNT(*) FROM ledger").fetchone()[0],
 "balance":con.execute("SELECT balance FROM users WHERE name='Restart Verification User'").fetchone()[0],
}
con.close()
print(json.dumps(result))`,
    ));

    await controlBackend('stop-backend');
    const unavailable = await fetch(`${backendUrl}/api/health`).then(
      () => false,
      () => true,
    );
    expect(unavailable).toBe(true);
    runE2EPython(
      `import sqlite3,sys,time
con=sqlite3.connect(sys.argv[1])
cur=con.execute("UPDATE markets SET closes_at=? WHERE id=? AND status='open'",
                (time.time()-1,int(sys.argv[2])))
con.commit()
if cur.rowcount != 1: raise RuntimeError("Could not age the disposable market close deadline")
con.close()`,
      String(market!.id),
    );
    await page.waitForTimeout(6_000);
    recoveryStartedAt = Date.now();
    await controlBackend('start-backend');

    await expect.poll(
      () => syncedMarkets.some((snapshot) =>
        snapshot.some((item) => item.id === market!.id && item.status === 'closed')
      ),
      { timeout: 60_000 },
    ).toBe(true);
    await expect.poll(
      () => syncedAccounts.some((account) => account.balance === accountBefore.balance),
      { timeout: 60_000 },
    ).toBe(true);
    await expect(page.getByRole('button', { name: 'RWF 50,000' })).toBeVisible();

    const databaseAfter = JSON.parse(runE2EPython(
      `import json,sqlite3,sys
con=sqlite3.connect(sys.argv[1])
result={
 "ledger_sum":con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger").fetchone()[0],
 "ledger_rows":con.execute("SELECT COUNT(*) FROM ledger").fetchone()[0],
 "balance":con.execute("SELECT balance FROM users WHERE name='Restart Verification User'").fetchone()[0],
}
con.close()
print(json.dumps(result))`,
    ));
    expect(databaseAfter).toEqual(databaseBefore);
    const recoveredHealth = await context.request.get(`${baseUrl}/api/health`);
    expect(recoveredHealth.ok()).toBeTruthy();
    expect((await recoveredHealth.json()).database.ok).toBe(true);
    await testInfo.attach('backend-restart-session-resync.png', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  } finally {
    await context.close();
  }
});
