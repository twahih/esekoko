import { expect, test, type Page } from '@playwright/test';
import {
  apiGet,
  apiWrite,
  baseUrl,
  runE2EPython,
  seedAdminAndAuthenticate,
  signUp,
} from './support';

async function openSuggestions(page: Page) {
  await page.getByRole('button', { name: 'Request market' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Request market' });
  await expect(dialog).toBeVisible();
  const communityBtn = dialog.getByRole('button', { name: /^Community/ });
  if (await communityBtn.isVisible()) {
    await communityBtn.click();
  }
}

async function submitSuggestion(page: Page, question: string) {
  await page.getByRole('button', { name: 'Request market' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Request market' });
  await expect(dialog).toBeVisible();
  await dialog.getByPlaceholder('Will BNR cut the central bank rate this quarter?').fill(question);
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByPlaceholder('Make your case!').fill(
    'This synthetic proposal is for isolated browser verification only.',
  );
  await dialog.locator('select').selectOption('Sports');
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByPlaceholder('https://example.com').fill('https://example.test/synthetic-schedule');
  const nextMonth = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  await dialog.locator('input[type="date"]').fill(nextMonth);
  await dialog
    .getByPlaceholder('Resolves YES if the official source confirms the outcome on or before the close date.')
    .fill('Resolve Yes only if the cited synthetic public source confirms the stated outcome.');
  await dialog.getByRole('button', { name: 'Request', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: question, exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
}

async function openAdminQueue(page: Page) {
  await page.goto('/control/suggestions');
  await expect(page.getByRole('heading', { name: 'Market requests' })).toBeVisible();
}

async function selectQueueItem(page: Page, question: string) {
  await page.locator('button').filter({ hasText: question }).first().click();
  await expect(page.getByRole('heading', { name: question, exact: true })).toBeVisible();
}

async function suggestionStatus(page: Page, id: number) {
  const response = await apiGet(page, '/api/suggestions');
  const result = await response.json();
  return result.items.find((item: { id: number }) => item.id === id)?.status;
}

test('community suggestions persist through user interest, admin review, clarification, and rejection', async ({
  browser,
}, testInfo) => {
  test.setTimeout(150_000);
  const ownerContext = await browser.newContext();
  const interestedContext = await browser.newContext();
  const clarificationContext = await browser.newContext();
  const adminContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  const interested = await interestedContext.newPage();
  const clarificationOwner = await clarificationContext.newPage();
  const admin = await adminContext.newPage();
  const ownerName = 'Suggestion Author';
  const interestedName = 'Suggestion Supporter';
  const clarificationOwnerName = 'Clarification Author';
  const adminName = 'Suggestion Reviewer';
  const approvedQuestion = 'Synthetic suggestion approval remains unpublished?';
  const clarificationQuestion = 'Synthetic suggestion receives clarification?';
  const privateNote = 'Private browser verification note.';

  try {
    await signUp(owner, ownerName, '0789010401');
    await signUp(interested, interestedName, '0789010402');
    await signUp(admin, adminName, '0789010403');
    await signUp(clarificationOwner, clarificationOwnerName, '0789010404');
    await seedAdminAndAuthenticate(admin, adminName, '0789010403');

    await submitSuggestion(owner, approvedQuestion);
    const publicSuggestions = await (
      await apiGet(owner, '/api/suggestions')
    ).json();
    const approvedSuggestion = publicSuggestions.items.find(
      (item: { question: string }) => item.question === approvedQuestion,
    );
    expect(approvedSuggestion).toBeDefined();
    const suggestionId = approvedSuggestion.id as number;

    await openSuggestions(interested);
    const publicCard = interested.getByRole('dialog').locator('article').filter({ hasText: approvedQuestion });
    await expect(publicCard).toBeVisible();
    await publicCard.getByRole('button', { name: "I'm interested" }).click();
    await expect(publicCard.getByRole('button', { name: 'Withdraw interest' })).toContainText('1');
    await interested.reload();
    await openSuggestions(interested);
    await expect(
      interested
        .getByRole('dialog')
        .locator('article')
        .filter({ hasText: approvedQuestion })
        .getByRole('button', { name: 'Withdraw interest' }),
    ).toBeVisible();
    const interestCount = runE2EPython(
      `import sqlite3,sys
con=sqlite3.connect(sys.argv[1])
print(con.execute("SELECT COUNT(*) FROM suggestion_interests WHERE suggestion_id=? AND user_id=(SELECT id FROM users WHERE name=?)",
                  (int(sys.argv[2]),sys.argv[3])).fetchone()[0])
con.close()`,
      String(suggestionId),
      interestedName,
    );
    expect(interestCount).toBe('1');

    const unauthorizedEdit = await apiWrite(
      interested,
      `/api/suggestions/${suggestionId}`,
      { status: 'withdrawn' },
      'PATCH',
    );
    expect(unauthorizedEdit.status()).toBe(403);

    await openAdminQueue(admin);
    await selectQueueItem(admin, approvedQuestion);
    await admin.getByPlaceholder('Optional review note or clarification request…').fill(privateNote);
    await admin.getByRole('button', { name: 'Save triage update', exact: true }).click();
    await expect(admin.getByText(privateNote, { exact: true }).first()).toBeVisible();

    const marketCountBeforeApproval = (
      await (await admin.context().request.get(`${baseUrl}/api/markets`)).json()
    ).length as number;
    const triageForm = admin.locator('form').filter({ hasText: 'Save triage update' });
    await triageForm.locator('select').first().selectOption('approved');
    await admin.getByRole('button', { name: 'Save triage update', exact: true }).click();
    await expect.poll(() => suggestionStatus(admin, suggestionId)).toBe('approved');
    const marketsAfterApproval = await (
      await admin.context().request.get(`${baseUrl}/api/markets`)
    ).json();
    expect(marketsAfterApproval).toHaveLength(marketCountBeforeApproval);

    const suggestionAfterApproval = (await (
      await apiGet(admin, '/api/suggestions')
    ).json()).items.find((item: { id: number }) => item.id === suggestionId);
    expect(suggestionAfterApproval.status).toBe('approved');
    expect(suggestionAfterApproval.published_market_id).toBeNull();
    expect(suggestionAfterApproval.notes.some(
      (note: { body: string }) => note.body === privateNote,
    )).toBe(true);
    const ownerView = (await (
      await apiGet(owner, '/api/suggestions')
    ).json()).items.find((item: { id: number }) => item.id === suggestionId);
    expect(ownerView.notes.some(
      (note: { body: string }) => note.body === privateNote,
    )).toBe(false);
    await testInfo.attach('suggestion-approved-not-published.png', {
      body: await admin.screenshot(),
      contentType: 'image/png',
    });

    await submitSuggestion(clarificationOwner, clarificationQuestion);
    await admin.reload();
    await openAdminQueue(admin);
    await selectQueueItem(admin, clarificationQuestion);
    const clarifyForm = admin.locator('form').filter({ hasText: 'Save triage update' });
    await clarifyForm.locator('select').first().selectOption('needs_clarification');
    await admin.getByPlaceholder('Optional review note or clarification request…').fill(
      'Please identify the exact official schedule and the date that controls resolution.',
    );
    await admin.getByRole('button', { name: 'Save triage update', exact: true }).click();
    const clarificationSuggestion = (await (
      await apiGet(admin, '/api/suggestions')
    ).json()).items.find(
      (item: { question: string }) => item.question === clarificationQuestion,
    );
    expect(clarificationSuggestion).toBeDefined();
    await expect.poll(() => suggestionStatus(admin, clarificationSuggestion.id))
      .toBe('needs_clarification');

    await clarificationOwner.reload();
    await openSuggestions(clarificationOwner);
    const clarificationCard = clarificationOwner.getByRole('dialog').locator('article').filter({
      hasText: clarificationQuestion,
    });
    await expect(clarificationCard.getByText(
      'Please identify the exact official schedule and the date that controls resolution.',
    )).toBeVisible();
    await clarificationCard.getByPlaceholder('Reply to reviewer...').fill(
      'The exact synthetic schedule is the only source used for the proposed result.',
    );
    await clarificationCard.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => suggestionStatus(clarificationOwner, clarificationSuggestion.id))
      .toBe('submitted');

    await admin.reload();
    await openAdminQueue(admin);
    await selectQueueItem(admin, clarificationQuestion);
    const rejectForm = admin.locator('form').filter({ hasText: 'Save triage update' });
    await rejectForm.locator('select').first().selectOption('rejected');
    await admin.getByPlaceholder('Optional review note or clarification request…').fill(
      'The proposed resolution source cannot establish the stated outcome.',
    );
    await admin.getByRole('button', { name: 'Save triage update', exact: true }).click();
    await expect.poll(() => suggestionStatus(admin, clarificationSuggestion.id))
      .toBe('rejected');

    await clarificationOwner.reload();
    await openSuggestions(clarificationOwner);
    const rejectedCard = clarificationOwner.getByRole('dialog').locator('article').filter({
      hasText: clarificationQuestion,
    });
    await expect(rejectedCard.getByText(
      'The proposed resolution source cannot establish the stated outcome.',
    )).toBeVisible();
    await testInfo.attach('suggestion-clarification-and-rejection.png', {
      body: await clarificationOwner.screenshot(),
      contentType: 'image/png',
    });
  } finally {
    await ownerContext.close();
    await interestedContext.close();
    await clarificationContext.close();
    await adminContext.close();
  }
});
