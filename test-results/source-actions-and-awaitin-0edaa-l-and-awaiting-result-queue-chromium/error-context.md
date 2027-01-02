# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: source-actions-and-awaiting.spec.ts >> live click-through: Discovery source actions, item withdrawal, and awaiting-result queue
- Location: tests/e2e/source-actions-and-awaiting.spec.ts:21:1

# Error details

```
Test timeout of 90000ms exceeded.
```

```
Error: locator.click: Test timeout of 90000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: /^Approved\s+\d+/i })

```

# Page snapshot

```yaml
- generic [ref=f3e3]:
  - complementary [ref=f3e4]:
    - generic [ref=f3e5]:
      - generic [ref=f3e6]:
        - button "eSokoko Control Centre Home" [ref=f3e7] [cursor=pointer]:
          - generic [ref=f3e8]:
            - img "eSokoko" [ref=f3e9]
            - generic [ref=f3e10]: Control
        - button "Collapse sidebar" [ref=f3e11] [cursor=pointer]
      - navigation "Control Centre navigation" [ref=f3e15]:
        - generic [ref=f3e16]:
          - generic [ref=f3e17]: Overview
          - list [ref=f3e18]:
            - listitem [ref=f3e19]:
              - button "Command Overview" [ref=f3e20] [cursor=pointer]
        - generic [ref=f3e28]:
          - generic [ref=f3e29]: Exchange operations
          - list [ref=f3e30]:
            - listitem [ref=f3e31]:
              - button "Markets" [ref=f3e32] [cursor=pointer]
            - listitem [ref=f3e37]:
              - button "Trading" [ref=f3e38] [cursor=pointer]
            - listitem [ref=f3e44]:
              - button "Resolutions & Disputes" [ref=f3e45] [cursor=pointer]
        - generic [ref=f3e54]:
          - generic [ref=f3e55]: Customers & community
          - list [ref=f3e56]:
            - listitem [ref=f3e57]:
              - button "Users & Accounts" [ref=f3e58] [cursor=pointer]
            - listitem [ref=f3e66]:
              - button "Discovery Desk" [ref=f3e67] [cursor=pointer]
            - listitem [ref=f3e74]:
              - button "Suggestions" [ref=f3e75] [cursor=pointer]
            - listitem [ref=f3e80]:
              - button "Moderation & Support" [ref=f3e81] [cursor=pointer]
        - generic [ref=f3e87]:
          - generic [ref=f3e88]: Integrity & systems
          - list [ref=f3e89]:
            - listitem [ref=f3e90]:
              - button "Finance" [ref=f3e91] [cursor=pointer]
            - listitem [ref=f3e97]:
              - button "Data Sources 2" [ref=f3e98] [cursor=pointer]:
                - generic [ref=f3e99]: Data Sources
                - generic [ref=f3e105]: "2"
            - listitem [ref=f3e106]:
              - button "Platform Health" [ref=f3e107] [cursor=pointer]
            - listitem [ref=f3e112]:
              - button "Governance" [ref=f3e113] [cursor=pointer]
      - generic [ref=f3e119]:
        - generic [ref=f3e120]:
          - generic [ref=f3e121]: Preinstall QA Owner
          - generic [ref=f3e122]: Owner · 2FA active
        - button "Sign out" [ref=f3e123] [cursor=pointer]
  - generic [ref=f3e127]:
    - banner [ref=f3e128]:
      - navigation "Breadcrumb" [ref=f3e130]:
        - button "Control Centre" [ref=f3e132] [cursor=pointer]
        - generic [ref=f3e133]: Discovery Desk
      - generic [ref=f3e137]:
        - generic [ref=f3e138]: Simulation desk
        - button "Search markets, accounts… Ctrl+K" [ref=f3e139] [cursor=pointer]:
          - generic [ref=f3e143]: Search markets, accounts…
          - generic [ref=f3e144]: Ctrl+K
        - button "Switch to dark theme" [ref=f3e145] [cursor=pointer]
        - link "Marketplace" [ref=f3e148] [cursor=pointer]:
          - /url: /
    - main [ref=f3e152]:
      - generic [ref=f3e153]:
        - generic [ref=f3e154]:
          - generic [ref=f3e155]:
            - heading "Discovery Desk" [level=1] [ref=f3e156]
            - paragraph [ref=f3e157]: Review stories, edit headlines, attach markets, and publish or retract with a clear audit trail.
          - button "Refresh" [ref=f3e159] [cursor=pointer]
        - generic [ref=f3e166]:
          - generic [ref=f3e167]:
            - button "Editorial queue" [ref=f3e168] [cursor=pointer]
            - button "Watch queue" [ref=f3e169] [cursor=pointer]
            - button "RSS & feeds" [ref=f3e170] [cursor=pointer]
            - button "AI & LLM setup" [ref=f3e171] [cursor=pointer]
          - generic [ref=f3e172]:
            - button "AI off — manual review active" [ref=f3e173] [cursor=pointer]
            - button "Quotas" [ref=f3e178] [cursor=pointer]
        - generic [ref=f3e185]:
          - generic [ref=f3e186]:
            - tablist "Story queue buckets" [ref=f3e187]:
              - tab "Needs Review 0" [selected] [ref=f3e188] [cursor=pointer]:
                - generic [ref=f3e189]: Needs Review
                - generic [ref=f3e190]: "0"
              - tab "Conflicts 0" [ref=f3e191] [cursor=pointer]:
                - generic [ref=f3e192]: Conflicts
                - generic [ref=f3e193]: "0"
              - tab "Watch Candidates 0" [ref=f3e194] [cursor=pointer]:
                - generic [ref=f3e195]: Watch Candidates
                - generic [ref=f3e196]: "0"
              - tab "Live / Approved 1" [ref=f3e197] [cursor=pointer]:
                - generic [ref=f3e198]: Live / Approved
                - generic [ref=f3e199]: "1"
              - tab "Retracted 0" [ref=f3e200] [cursor=pointer]:
                - generic [ref=f3e201]: Retracted
                - generic [ref=f3e202]: "0"
              - tab "Rejected 0" [ref=f3e203] [cursor=pointer]:
                - generic [ref=f3e204]: Rejected
                - generic [ref=f3e205]: "0"
            - generic [ref=f3e206]:
              - searchbox "Search stories…" [ref=f3e208]
              - combobox "Filter by format" [ref=f3e209]:
                - option "All formats" [selected]
                - option "Articles"
                - option "Official Data"
                - option "YouTube"
              - combobox "Filter by category" [ref=f3e210]:
                - option "All categories" [selected]
                - option "Uncategorised"
                - option "Economy"
                - option "Sports"
                - option "Culture"
                - option "Weather & farming"
                - option "Finance"
                - option "Companies"
                - option "Tech & business"
              - button "Re-run clustering" [ref=f3e211] [cursor=pointer]
          - generic [ref=f3e216]:
            - generic [ref=f3e217]:
              - generic [ref=f3e218]:
                - generic [ref=f3e219]: Stories (0)
                - generic [ref=f3e220]: Use J / K to step
              - generic [ref=f3e221]:
                - generic [ref=f3e222]: No stories in this view
                - paragraph [ref=f3e223]: Switch tabs above or refresh feeds to bring in new stories.
            - generic [ref=f3e225]:
              - generic [ref=f3e229]: Select a story to review
              - paragraph [ref=f3e230]: Edit headlines and summaries, verify sources, attach a live prediction market, or inspect the complete editorial journal.
```

# Test source

```ts
  263 |   expect(ytDetRes.ok()).toBeTruthy();
  264 |   const ytDetJson = await ytDetRes.json();
  265 |   expect(ytDetJson.config.has_custom_secret).toBe(true);
  266 |   expect(JSON.stringify(ytDetJson)).not.toContain(ytPlainSecret);
  267 | 
  268 |   // 5. Open Details / Edit modal on RSS A -> verify run history table renders
  269 |   const rssARow = page.locator('tr', { hasText: 'QA Primary RSS' }).first();
  270 |   await rssARow.getByRole('button', { name: 'Inspect' }).click();
  271 |   await expect(page.getByText(/Recent run history/)).toBeVisible();
  272 |   await expect(page.locator('[role="dialog"]').getByRole('cell', { name: /^#\d+/ }).first()).toBeVisible();
  273 | 
  274 |   // 6. Test, Pause, Resume, Refresh now
  275 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Test connection' }).click();
  276 |   // Offline container may fail fetch, so accept either ok or warning/error feedback banner — must NOT silently stay blank
  277 |   await expect(page.locator('[role="status"], .cc-banner, div').filter({ hasText: /verified|failed|could not|error|unreachable|invalid|not configured|HTTP/i }).first()).toBeVisible({ timeout: 15_000 });
  278 | 
  279 |   // Verify Pause/Resume works directly on existing DUPLICATE source #1 (QA Primary RSS)
  280 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Pause' }).click();
  281 |   await completeStepUpIfPrompted(page);
  282 |   await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Resume' })).toBeVisible();
  283 | 
  284 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Resume' }).click();
  285 |   await completeStepUpIfPrompted(page);
  286 |   await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Pause' })).toBeVisible();
  287 | 
  288 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Refresh now' }).click();
  289 |   await expect(
  290 |     page.locator('div').filter({ hasText: /Refreshed|Ingested|failed|error|fetch|HTTP|backoff|unavailable|could not/i }).first()
  291 |   ).toBeVisible({ timeout: 15_000 });
  292 |   await page.getByTestId('source-drawer-close').click().catch(async () => {
  293 |     await page.keyboard.press('Escape');
  294 |   });
  295 | 
  296 |   // Also verify Pause/Resume on non-duplicate YouTube source
  297 |   const ytRowUpdated = page.locator('tr', { hasText: 'QA YouTube Channel Updated' }).first();
  298 |   await ytRowUpdated.getByRole('button', { name: 'Inspect' }).click();
  299 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Pause' }).click();
  300 |   await completeStepUpIfPrompted(page);
  301 |   await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Resume' })).toBeVisible();
  302 | 
  303 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Resume' }).click();
  304 |   await completeStepUpIfPrompted(page);
  305 |   await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Pause' })).toBeVisible();
  306 |   await page.getByTestId('source-drawer-close').click().catch(async () => {
  307 |     await page.keyboard.press('Escape');
  308 |   });
  309 | 
  310 |   // 7. Archive and Restore on non-duplicate QA Manual RSS (#4)
  311 |   const manualRowCheck = page.locator('tr', { hasText: 'QA Manual RSS' }).first();
  312 |   await manualRowCheck.getByRole('button', { name: 'Inspect' }).click();
  313 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Archive' }).click();
  314 |   await completeStepUpIfPrompted(page);
  315 |   await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Restore' })).toBeVisible();
  316 | 
  317 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Restore' }).click();
  318 |   await completeStepUpIfPrompted(page);
  319 |   await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Archive' })).toBeVisible();
  320 |   await page.getByTestId('source-drawer-close').click().catch(async () => {
  321 |     await page.keyboard.press('Escape');
  322 |   });
  323 | 
  324 |   // Archive duplicate RSS B (and verify restoring a duplicate shows 409 duplicate warning)
  325 |   const dupRow = page.locator('tr', { hasText: 'QA Duplicate RSS' }).first();
  326 |   await dupRow.getByRole('button', { name: 'Inspect' }).click();
  327 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Archive' }).click();
  328 |   await completeStepUpIfPrompted(page);
  329 |   await expect(page.locator('[role="dialog"]').getByRole('button', { name: 'Restore' })).toBeVisible();
  330 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Restore' }).click();
  331 |   await expect(page.getByText(/Duplicate feed or channel address/i)).toBeVisible();
  332 | 
  333 |   // 8. Delete impact preview + cancel + confirm delete on Duplicate RSS B
  334 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Delete' }).click();
  335 |   const delModal = page.locator('[role="dialog"]').filter({ hasText: 'Delete "QA Duplicate RSS"?' }).first();
  336 |   await expect(delModal.getByText('Delete "QA Duplicate RSS"?')).toBeVisible();
  337 |   await expect(delModal.getByText(/Scheduled jobs to remove:/i)).toBeVisible();
  338 |   await expect(delModal.getByText(/Run history entries to remove:/i)).toBeVisible();
  339 |   await expect(delModal.getByText(/Unlinked feed items to delete:/i)).toBeVisible();
  340 |   await expect(delModal.getByText(/Items linked to markets or user activity \(preserved\):/i)).toBeVisible();
  341 |   await delModal.getByRole('button', { name: 'Cancel' }).click();
  342 |   await expect(page.getByText('QA Duplicate RSS').first()).toBeVisible();
  343 | 
  344 |   await page.locator('[role="dialog"]').getByRole('button', { name: 'Delete' }).click();
  345 |   await expect(delModal.getByText('Delete "QA Duplicate RSS"?')).toBeVisible();
  346 |   await delModal.getByRole('button', { name: 'Delete source' }).click();
  347 |   await completeStepUpIfPrompted(page);
  348 |   await expect(page.getByText('Deleted source #' + seeded.rss_dup)).toBeVisible();
  349 |   await expect(page.locator('tr', { hasText: 'QA Duplicate RSS' })).toHaveCount(0);
  350 | 
  351 |   // 9. Duplicate address rejection when adding via form (offline DNS may fail before duplicate check on example.org)
  352 |   await page.getByRole('button', { name: 'Add source' }).click();
  353 |   await page.getByTestId('add-source-type-news_rss').click();
  354 |   await page.getByLabel(/Source label/i).fill('Should Reject Dup');
  355 |   await page.getByLabel(/HTTPS Feed URL/i).fill('https://news.example.org/rss-qa.xml');
  356 |   await page.getByLabel('Publisher *').fill('Dup Pub');
  357 |   await page.getByLabel(/Audit reason/i).fill('Testing duplicate address rejection');
  358 |   await page.getByTestId('add-source-submit-btn').click();
  359 |   await expect(page.getByText(/already|duplicate|hostname could not be resolved/i).first()).toBeVisible();
  360 | 
  361 |   // 10. Editorial queue: Withdraw and Restore item (single & bulk)
  362 |   await page.goto('/control/discovery');
> 363 |   await page.getByRole('button', { name: /^Approved\s+\d+/i }).click();
      |                                                                ^ Error: locator.click: Test timeout of 90000ms exceeded.
  364 |   await expect(page.getByText('QA Preinstall Test Cluster')).toBeVisible();
  365 |   await page.getByRole('button', { name: /QA Preinstall Test Cluster/i }).click();
  366 |   await expect(page.getByText('QA Article For Withdraw Test')).toBeVisible();
  367 | 
  368 |   await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  369 |   await expect(page.getByText(/Withdrew 1 item/i)).toBeVisible();
  370 |   await expect(page.getByRole('button', { name: 'Restore item' })).toBeVisible();
  371 | 
  372 |   await page.getByRole('button', { name: 'Restore item' }).click();
  373 |   await expect(page.getByText(/Restored 1 item\(s\)\.\s+Story #\d+ moved to Needs Review\./i)).toBeVisible();
  374 |   // Restored cluster moves back to Needs Review
  375 |   await page.getByRole('button', { name: /^Needs Review\s+1/i }).click();
  376 |   await page.getByRole('button', { name: /QA Preinstall Test Cluster/i }).click();
  377 |   await expect(page.getByRole('button', { name: 'Withdraw', exact: true })).toBeVisible();
  378 | 
  379 |   // Bulk select -> withdraw -> restore
  380 |   await page.getByLabel('Select all (1)').check();
  381 |   await page.getByRole('button', { name: 'Withdraw selected (1)' }).click();
  382 |   await expect(page.getByText(/Withdrew 1 item/i)).toBeVisible();
  383 |   await page.getByLabel('Select all (1)').check();
  384 |   await page.getByRole('button', { name: 'Restore selected (1)' }).click();
  385 |   await expect(page.getByText(/Restored 1 item/i)).toBeVisible();
  386 | 
  387 |   // 11. Resolutions -> Awaiting result queue -> Enter result -> propose determination -> dual control check
  388 |   await page.goto('/control/resolutions/awaiting');
  389 |   await expect(page.getByText('QA Closed Market Awaiting Result')).toBeVisible();
  390 |   const awaitingRow = page.locator('tr', { hasText: 'QA Closed Market Awaiting Result' });
  391 |   await expect(awaitingRow.locator('td').nth(4)).toHaveText('1');
  392 |   await awaitingRow.getByRole('button', { name: 'Enter result' }).click();
  393 | 
  394 |   const propModal = page.locator('[role="dialog"]').first();
  395 |   await expect(propModal.getByText('Propose market determination')).toBeVisible();
  396 |   await expect(propModal.locator('input[type="number"]').first()).toHaveValue(String(seeded.market_id));
  397 |   await propModal.locator('input[placeholder="e.g. 21.5%"]').fill('Confirmed YES');
  398 |   await propModal.locator('input[type="url"]').fill('https://statistics.gov.rw/qa-release');
  399 |   await propModal.locator('textarea').fill('Official QA extract confirming outcome YES for browser verification.');
  400 |   await propModal.getByRole('button', { name: 'Submit proposal' }).click();
  401 | 
  402 |   await expect(page.getByText(`Determination proposed for Market #${seeded.market_id}`)).toBeVisible();
  403 |   // Should disappear from Awaiting result queue once proposed
  404 |   await expect(page.locator('tr', { hasText: 'QA Closed Market Awaiting Result' })).toHaveCount(0);
  405 | 
  406 |   // Switch to Determinations & approvals tab -> self-approval must be disabled
  407 |   await page.getByRole('button', { name: 'Determinations & approvals' }).click();
  408 |   await expect(page.getByText('QA Closed Market Awaiting Result').first()).toBeVisible();
  409 |   await expect(page.getByText(/You proposed this determination/i)).toBeVisible();
  410 |   await expect(page.getByRole('button', { name: 'Approve determination' })).toBeDisabled();
  411 | 
  412 |   // 12. Verify no uncaught JS errors or HTTP 500s during the entire click-through
  413 |   expect(pageErrors, `Page errors: ${pageErrors.join('\n')}`).toEqual([]);
  414 |   expect(unexpectedServerErrors, `HTTP 5xx errors: ${unexpectedServerErrors.join('\n')}`).toEqual([]);
  415 |   // Console errors reported if any (ignoring expected pre-login 401 and offline fetch/4xx test-source errors)
  416 |   const severeConsole = consoleErrors.filter(
  417 |     (e) => !/Failed to load resource: the server responded with a status of (400|401|409|422|502|503)/i.test(e)
  418 |   );
  419 |   expect(severeConsole, `Unexpected console errors: ${severeConsole.join('\n')}`).toEqual([]);
  420 | });
  421 | 
```