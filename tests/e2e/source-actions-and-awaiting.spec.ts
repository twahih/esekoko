import { expect, test, type Page } from '@playwright/test';
import {
  apiGet,
  apiWrite,
  runE2EPython,
  seedAdminAndAuthenticate,
  signUp,
  totpCode,
} from './support';

async function completeStepUpIfPrompted(page: Page) {
  const modalInput = page.locator('input[autocomplete="one-time-code"], input[placeholder*="000000"], input[inputmode="numeric"]').first();
  if (await modalInput.isVisible({ timeout: 500 }).catch(() => false)) {
    await modalInput.fill(totpCode());
    const verifyBtn = page.getByRole('button', { name: /verify|confirm|continue/i }).last();
    await verifyBtn.click();
    await expect(modalInput).toBeHidden({ timeout: 5000 });
  }
}

test('live click-through: Discovery source actions, item withdrawal, and awaiting-result queue', async ({ page }) => {
  test.setTimeout(90_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const unexpectedServerErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });
  page.on('response', (res) => {
    if (res.status() >= 500) {
      unexpectedServerErrors.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  });

  // 1. Register and sign in as owner admin (with real TOTP login)
  await signUp(page, 'Preinstall QA Owner', '0789000101');
  await seedAdminAndAuthenticate(page, 'Preinstall QA Owner', '0789000101');

  // Also explicitly perform TOTP step-up via API so we start with a valid session, or let modal fire
  const stepUpRes = await apiWrite(page, '/api/admin/totp/step-up', { code: totpCode() });
  expect(stepUpRes.ok()).toBeTruthy();

  // Register a separate non-admin trader user in a fresh CSRF-clean context (keeps admin session intact)
  const origin = new URL(page.url()).origin;
  const traderCtx = await page.context().browser()!.newContext();
  const traderCsrf = await (await traderCtx.request.get(`${origin}/api/csrf`)).json() as { token: string };
  const traderReg = await traderCtx.request.post(`${origin}/api/register`, {
    data: { phone: '0789000999', name: 'QA Trader Holder', password: 'safe-e2e-password', adult: true },
    headers: { 'X-CSRF-Token': traderCsrf.token },
  });
  expect(traderReg.status()).toBe(200);
  await traderCtx.close();

  // 2. Seed realistic test records directly in the disposable E2E SQLite database:
  //    - RSS source A (enabled, with a recorded sync run)
  //    - RSS source B (duplicate URL of A, paused)
  //    - YouTube API source C (with encrypted custom API key)
  //    - Manual-only RSS source D (poll_interval_seconds=0)
  //    - Published story cluster + content item linked to source A
  //    - Closed market with 1 open position and NO active determination
  const ytPlainSecret = 'AIzaSyLiveBrowserMaskCheckSecret999';
  const seeded = JSON.parse(
    runE2EPython(
      `import json, os, sqlite3, sys, time
from app import connectors
db_path, yt_secret = sys.argv[1], sys.argv[2]
con = sqlite3.connect(db_path)
con.row_factory = sqlite3.Row
key = os.environ.get("CONNECTOR_SECRET_KEY", "dev-only-connector-key")
now = time.time()

enc_rss_a = connectors.encrypt_config({
    "feed_url": "https://news.example.org/rss-qa.xml",
    "feed_kind": "news_rss",
    "publisher_name": "QA News Desk",
    "default_category": "Economy",
    "language": "en",
    "attribution_license": "CC BY 4.0",
    "poll_interval_seconds": 1800,
    "max_results": 10,
}, key)

enc_rss_dup = connectors.encrypt_config({
    "feed_url": "https://news.example.org/rss-qa.xml",
    "feed_kind": "news_rss",
    "publisher_name": "QA News Duplicate",
    "default_category": "Economy",
    "language": "en",
    "poll_interval_seconds": 1800,
    "max_results": 10,
}, key)

enc_yt = connectors.encrypt_config({
    "channel_input": "UC1122334455667788990022",
    "resolved_channel_id": "UC1122334455667788990022",
    "uploads_playlist_id": "UU1122334455667788990022",
    "feed_kind": "youtube_api",
    "publisher_name": "QA YouTube",
    "default_category": "Tech & business",
    "language": "rw",
    "poll_interval_seconds": 3600,
    "max_results": 8,
    "api_key": yt_secret,
}, key)

enc_manual = connectors.encrypt_config({
    "feed_url": "https://manual.example.org/feed.xml",
    "feed_kind": "official_rss",
    "publisher_name": "QA Manual Feed",
    "default_category": "Finance",
    "language": "fr",
    "poll_interval_seconds": 0,
    "max_results": 5,
}, key)

rss_a = int(con.execute(
    "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, request_limit, health, last_success, last_error, created, updated) "
    "VALUES ('rss_atom_qa_a', 'QA Primary RSS', 1, ?, 120, 'healthy', ?, '', ?, ?)",
    (enc_rss_a, now - 600, now, now),
).lastrowid)
con.execute(
    "INSERT INTO sync_jobs (source_id, job_type, schedule_seconds, next_run) VALUES (?, 'discovery_poll', 1800, ?)",
    (rss_a, now + 1200),
)
con.execute(
    "INSERT INTO sync_runs (source_id, job_type, started, ended, outcome, http_status, records_changed, error) "
    "VALUES (?, 'discovery_poll', ?, ?, 'ok', 200, 3, '')",
    (rss_a, now - 600, now - 595),
)

rss_dup = int(con.execute(
    "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, request_limit, health, created, updated) "
    "VALUES ('rss_atom_qa_dup', 'QA Duplicate RSS', 0, ?, 120, 'paused', ?, ?)",
    (enc_rss_dup, now, now),
).lastrowid)

yt_id = int(con.execute(
    "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, request_limit, health, created, updated) "
    "VALUES ('youtube_data_api_qa', 'QA YouTube Channel', 1, ?, 200, 'unknown', ?, ?)",
    (enc_yt, now, now),
).lastrowid)
con.execute(
    "INSERT INTO sync_jobs (source_id, job_type, schedule_seconds, next_run) VALUES (?, 'discovery_poll', 3600, ?)",
    (yt_id, now + 3000),
)

manual_id = int(con.execute(
    "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, request_limit, health, created, updated) "
    "VALUES ('rss_atom_qa_manual', 'QA Manual RSS', 1, ?, 50, 'unknown', ?, ?)",
    (enc_manual, now, now),
).lastrowid)

cluster_id = int(con.execute(
    "INSERT INTO story_clusters (category, title_en, summary_en, status, source_count, first_seen_at, last_updated_at) "
    "VALUES ('Economy', 'QA Preinstall Test Cluster', 'Cluster created for browser verification.', 'published', 1, ?, ?)",
    (now, now),
).lastrowid)
item_id = int(con.execute(
    "INSERT INTO content_items (cluster_id, data_source_id, item_type, canonical_url, content_hash, title, publisher_name, language, excerpt, published_at, fetched_at, status) "
    "VALUES (?, ?, 'article', 'https://news.example.org/qa-article-1', 'qa-hash-art-1', 'QA Article For Withdraw Test', 'QA News Desk', 'en', 'Short excerpt for QA.', ?, ?, 'published')",
    (cluster_id, rss_a, now - 300, now - 300),
).lastrowid)

trader_id = int(con.execute(
    "SELECT id FROM users WHERE COALESCE(is_admin, 0)=0 ORDER BY id LIMIT 1"
).fetchone()["id"])
market_id = int(con.execute(
    "INSERT INTO markets (title, category, status, closes_at, latest_determination_at, yes_label_en, no_label_en, rules, source, created) "
    "VALUES ('QA Closed Market Awaiting Result', 'Economy', 'closed', ?, ?, 'Yes', 'No', 'Official release', 'manual', ?)",
    (now - 7200, now + 86400, now - 86400),
).lastrowid)
con.execute(
    "INSERT INTO positions (user_id, market_id, yes, no) VALUES (?, ?, 5, 0)",
    (trader_id, market_id),
)

con.commit()
con.close()
print(json.dumps({
    "rss_a": rss_a,
    "rss_dup": rss_dup,
    "yt_id": yt_id,
    "manual_id": manual_id,
    "cluster_id": cluster_id,
    "item_id": item_id,
    "market_id": market_id,
}))
`,
      ytPlainSecret
    )
  ) as {
    rss_a: number;
    rss_dup: number;
    yt_id: number;
    manual_id: number;
    cluster_id: number;
    item_id: number;
    market_id: number;
  };

  // 3. Navigate to Discovery Desk -> RSS & feeds
  await page.goto('/control/discovery/feeds');
  await expect(page.getByText('QA Primary RSS').first()).toBeVisible();
  await expect(page.getByText('QA Duplicate RSS').first()).toBeVisible();
  await expect(page.getByText('QA YouTube Channel').first()).toBeVisible();
  await expect(page.getByText('QA Manual RSS').first()).toBeVisible();

  // Check Duplicate warning banner & badge (must show real canonical address, never "undefined")
  const dupBanner = page.locator('div').filter({ hasText: /Duplicate addresses detected:/i }).first();
  await expect(dupBanner).toBeVisible();
  await expect(dupBanner).toContainText('rss-qa.xml');
  await expect(dupBanner).not.toContainText('undefined');
  await expect(page.locator(`[title*="Duplicate of #${seeded.rss_a}"]`).first()).toBeVisible();

  // Check Manual label on poll_interval_seconds=0 source
  const manualRow = page.locator('tr', { hasText: 'QA Manual RSS' }).first();
  await expect(manualRow.getByText('Manual only')).toBeVisible();

  // Check plaintext YouTube secret NEVER appears anywhere in the page HTML
  const initialHtml = await page.content();
  expect(initialHtml).not.toContain(ytPlainSecret);

  // 4. Open Details / Edit modal on YouTube source -> verify masked secret, reload, save edit keeping blank key
  const ytRow = page.locator('tr', { hasText: 'QA YouTube Channel' }).first();
  await ytRow.getByRole('button', { name: 'Inspect' }).click();
  await expect(page.getByText('QA YouTube Channel').first()).toBeVisible();
  await expect(page.getByText('(Saved)').first()).toBeVisible();
  expect(await page.content()).not.toContain(ytPlainSecret);

  // Verify saved fields loaded accurately
  const modal = page.locator('[role="dialog"]').first();
  await expect(modal.getByLabel(/Source label/i)).toHaveValue('QA YouTube Channel');
  await expect(modal.getByLabel(/YouTube channel URL \/ ID/i)).toHaveValue('UC1122334455667788990022');
  await expect(modal.getByLabel(/Publisher/i)).toHaveValue('QA YouTube');
  await expect(modal.getByLabel(/Category/i)).toHaveValue('Tech & business');
  await expect(modal.getByLabel(/Language/i)).toHaveValue('rw');
  await expect(modal.getByLabel(/Poll sec \(0 = Manual\)/i)).toHaveValue('3600');
  await expect(modal.getByLabel(/Daily request limit/i)).toHaveValue('200');
  await expect(modal.getByLabel(/Max items \/ poll/i)).toHaveValue('8');

  // Edit label & category while leaving API key blank
  await modal.getByLabel(/Source label/i).fill('QA YouTube Channel Updated');
  await modal.getByLabel(/Category/i).selectOption('Economy');
  await modal.getByRole('button', { name: 'Save changes' }).click();
  await completeStepUpIfPrompted(page);

  await expect(page.getByText('QA YouTube Channel Updated').first()).toBeVisible();
  await expect(page.getByText('(Saved)').first()).toBeVisible();
  await expect(modal.getByLabel(/Category/i)).toHaveValue('Economy');
  await page.getByTestId('source-drawer-close').click().catch(async () => {
    await page.keyboard.press('Escape');
  });
  await expect(page.getByText(`QA YouTube Channel Updated`).first()).toBeVisible();

  // Confirm DB secret is STILL intact after blank-key save
  const ytDetRes = await apiGet(page, `/api/admin/v2/discovery/sources/${seeded.yt_id}`);
  expect(ytDetRes.ok()).toBeTruthy();
  const ytDetJson = await ytDetRes.json();
  expect(ytDetJson.config.has_custom_secret).toBe(true);
  expect(JSON.stringify(ytDetJson)).not.toContain(ytPlainSecret);

  // 5. Open Details / Edit modal on RSS A -> verify run history table renders
  const rssARow = page.locator('tr', { hasText: 'QA Primary RSS' }).first();
  await rssARow.getByRole('button', { name: 'Inspect' }).click();
  await expect(page.getByText(/Recent run history/)).toBeVisible();
  await expect(page.locator('[role="dialog"]').getByRole('cell', { name: /^#\d+/ }).first()).toBeVisible();

  // 6. Test, Pause, Resume, Refresh now
  await page.locator('[role="dialog"]').getByRole('button', { name: 'Test connection' }).click();
  // Offline container may fail fetch, so accept either ok or warning/error feedback banner — must NOT silently stay blank
  await expect(page.locator('[role="status"], .cc-banner, div').filter({ hasText: /verified|failed|could not|error|unreachable|invalid|not configured|HTTP/i }).first()).toBeVisible({ timeout: 15_000 });

  // Verify Pause/Resume works directly on existing DUPLICATE source #1 (QA Primary RSS)
  await page.locator('[role="dialog"]').getByRole('button', { name: 'Pause' }).click();
  await completeStepUpIfPrompted(page);
  await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Resume' })).toBeVisible();

  await page.locator('[role="dialog"]').getByRole('button', { name: 'Resume' }).click();
  await completeStepUpIfPrompted(page);
  await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Pause' })).toBeVisible();

  await page.locator('[role="dialog"]').getByRole('button', { name: 'Refresh now' }).click();
  await expect(
    page.locator('div').filter({ hasText: /Refreshed|Ingested|failed|error|fetch|HTTP|backoff|unavailable|could not/i }).first()
  ).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('source-drawer-close').click().catch(async () => {
    await page.keyboard.press('Escape');
  });

  // Also verify Pause/Resume on non-duplicate YouTube source
  const ytRowUpdated = page.locator('tr', { hasText: 'QA YouTube Channel Updated' }).first();
  await ytRowUpdated.getByRole('button', { name: 'Inspect' }).click();
  await page.locator('[role="dialog"]').getByRole('button', { name: 'Pause' }).click();
  await completeStepUpIfPrompted(page);
  await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Resume' })).toBeVisible();

  await page.locator('[role="dialog"]').getByRole('button', { name: 'Resume' }).click();
  await completeStepUpIfPrompted(page);
  await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.getByTestId('source-drawer-close').click().catch(async () => {
    await page.keyboard.press('Escape');
  });

  // 7. Archive and Restore on non-duplicate QA Manual RSS (#4)
  const manualRowCheck = page.locator('tr', { hasText: 'QA Manual RSS' }).first();
  await manualRowCheck.getByRole('button', { name: 'Inspect' }).click();
  await page.locator('[role="dialog"]').getByRole('button', { name: 'Archive' }).click();
  await completeStepUpIfPrompted(page);
  await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Restore' })).toBeVisible();

  await page.locator('[role="dialog"]').getByRole('button', { name: 'Restore' }).click();
  await completeStepUpIfPrompted(page);
  await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Archive' })).toBeVisible();
  await page.getByTestId('source-drawer-close').click().catch(async () => {
    await page.keyboard.press('Escape');
  });

  // Archive duplicate RSS B (and verify restoring a duplicate shows 409 duplicate warning)
  const dupRow = page.locator('tr', { hasText: 'QA Duplicate RSS' }).first();
  await dupRow.getByRole('button', { name: 'Inspect' }).click();
  await page.locator('[role="dialog"]').getByRole('button', { name: 'Archive' }).click();
  await completeStepUpIfPrompted(page);
  await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Restore' })).toBeVisible();
  await page.locator('[role="dialog"]').getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText(/Duplicate feed or channel address/i)).toBeVisible();

  // 8. Delete impact preview + cancel + confirm delete on Duplicate RSS B
  await page.locator('[role="dialog"]').getByRole('button', { name: 'Delete' }).click();
  const delModal = page.locator('[role="dialog"]').filter({ hasText: 'Delete "QA Duplicate RSS"?' }).first();
  await expect(delModal.getByText('Delete "QA Duplicate RSS"?')).toBeVisible();
  await expect(delModal.getByText(/Scheduled jobs to remove:/i)).toBeVisible();
  await expect(delModal.getByText(/Run history entries to remove:/i)).toBeVisible();
  await expect(delModal.getByText(/Unlinked feed items to delete:/i)).toBeVisible();
  await expect(delModal.getByText(/Items linked to markets or user activity \(preserved\):/i)).toBeVisible();
  await delModal.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('QA Duplicate RSS').first()).toBeVisible();

  await page.locator('[role="dialog"]').getByRole('button', { name: 'Delete' }).click();
  await expect(delModal.getByText('Delete "QA Duplicate RSS"?')).toBeVisible();
  await delModal.getByRole('button', { name: 'Delete source' }).click();
  await completeStepUpIfPrompted(page);
  await expect(page.getByText('Deleted source #' + seeded.rss_dup)).toBeVisible();
  await expect(page.locator('tr', { hasText: 'QA Duplicate RSS' })).toHaveCount(0);

  // 9. Duplicate address rejection when adding via form (offline DNS may fail before duplicate check on example.org)
  await page.getByRole('button', { name: 'Add source' }).click();
  await page.getByTestId('add-source-type-news_rss').click();
  await page.getByLabel(/Source label/i).fill('Should Reject Dup');
  await page.getByLabel(/HTTPS Feed URL/i).fill('https://news.example.org/rss-qa.xml');
  await page.getByLabel('Publisher *').fill('Dup Pub');
  await page.getByLabel(/Audit reason/i).fill('Testing duplicate address rejection');
  await page.getByTestId('add-source-submit-btn').click();
  await expect(page.getByText(/already|duplicate|hostname could not be resolved/i).first()).toBeVisible();

  // 10. Editorial queue: Withdraw and Restore item (single & bulk)
  await page.goto('/control/discovery');
  await page.getByRole('button', { name: /^Approved\s+\d+/i }).click();
  await expect(page.getByText('QA Preinstall Test Cluster')).toBeVisible();
  await page.getByRole('button', { name: /QA Preinstall Test Cluster/i }).click();
  await expect(page.getByText('QA Article For Withdraw Test')).toBeVisible();

  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await expect(page.getByText(/Withdrew 1 item/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore item' })).toBeVisible();

  await page.getByRole('button', { name: 'Restore item' }).click();
  await expect(page.getByText(/Restored 1 item\(s\)\.\s+Story #\d+ moved to Needs Review\./i)).toBeVisible();
  // Restored cluster moves back to Needs Review
  await page.getByRole('button', { name: /^Needs Review\s+1/i }).click();
  await page.getByRole('button', { name: /QA Preinstall Test Cluster/i }).click();
  await expect(page.getByRole('button', { name: 'Withdraw', exact: true })).toBeVisible();

  // Bulk select -> withdraw -> restore
  await page.getByLabel('Select all (1)').check();
  await page.getByRole('button', { name: 'Withdraw selected (1)' }).click();
  await expect(page.getByText(/Withdrew 1 item/i)).toBeVisible();
  await page.getByLabel('Select all (1)').check();
  await page.getByRole('button', { name: 'Restore selected (1)' }).click();
  await expect(page.getByText(/Restored 1 item/i)).toBeVisible();

  // 11. Resolutions -> Awaiting result queue -> Enter result -> propose determination -> dual control check
  await page.goto('/control/resolutions/awaiting');
  await expect(page.getByText('QA Closed Market Awaiting Result')).toBeVisible();
  const awaitingRow = page.locator('tr', { hasText: 'QA Closed Market Awaiting Result' });
  await expect(awaitingRow.locator('td').nth(4)).toHaveText('1');
  await awaitingRow.getByRole('button', { name: 'Enter result' }).click();

  const propModal = page.locator('[role="dialog"]').first();
  await expect(propModal.getByText('Propose market determination')).toBeVisible();
  await expect(propModal.locator('input[type="number"]').first()).toHaveValue(String(seeded.market_id));
  await propModal.locator('input[placeholder="e.g. 21.5%"]').fill('Confirmed YES');
  await propModal.locator('input[type="url"]').fill('https://statistics.gov.rw/qa-release');
  await propModal.locator('textarea').fill('Official QA extract confirming outcome YES for browser verification.');
  await propModal.getByRole('button', { name: 'Submit proposal' }).click();

  await expect(page.getByText(`Determination proposed for Market #${seeded.market_id}`)).toBeVisible();
  // Should disappear from Awaiting result queue once proposed
  await expect(page.locator('tr', { hasText: 'QA Closed Market Awaiting Result' })).toHaveCount(0);

  // Switch to Determinations & approvals tab -> self-approval must be disabled
  await page.getByRole('button', { name: 'Determinations & approvals' }).click();
  await expect(page.getByText('QA Closed Market Awaiting Result').first()).toBeVisible();
  await expect(page.getByText(/You proposed this determination/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve determination' })).toBeDisabled();

  // 12. Verify no uncaught JS errors or HTTP 500s during the entire click-through
  expect(pageErrors, `Page errors: ${pageErrors.join('\n')}`).toEqual([]);
  expect(unexpectedServerErrors, `HTTP 5xx errors: ${unexpectedServerErrors.join('\n')}`).toEqual([]);
  // Console errors reported if any (ignoring expected pre-login 401 and offline fetch/4xx test-source errors)
  const severeConsole = consoleErrors.filter(
    (e) => !/Failed to load resource: the server responded with a status of (400|401|409|422|502|503)/i.test(e)
  );
  expect(severeConsole, `Unexpected console errors: ${severeConsole.join('\n')}`).toEqual([]);
});
