import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

export const baseUrl = process.env.ESEKOKO_E2E_BASE_URL;
const databasePath = process.env.ESEKOKO_E2E_DB_DIR
  ? `${process.env.ESEKOKO_E2E_DB_DIR}/exchange.db`
  : undefined;
const pythonCommand = process.env.ESEKOKO_E2E_PYTHON;
if (!baseUrl || !databasePath || !pythonCommand) {
  throw new Error('Disposable browser-test resources were not configured.');
}

const totpSecret = 'JBSWY3DPEHPK3PXP';
const TAB_SESSION_KEY = 'esekoko_tab_session_token';
const CONTROL_SESSION_KEY = 'esekoko_control_tab_session_token';

export function runE2EPython(code: string, ...args: string[]) {
  return execFileSync(pythonCommand!, ['-c', code, databasePath!, ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
  }).trim();
}

function decodeBase32(value: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let accumulator = 0;
  let bitCount = 0;
  const bytes: number[] = [];
  for (const character of value.replace(/=+$/, '').toUpperCase()) {
    const digit = alphabet.indexOf(character);
    if (digit < 0) throw new Error('Invalid test TOTP secret.');
    accumulator = (accumulator << 5) | digit;
    bitCount += 5;
    if (bitCount >= 8) {
      bitCount -= 8;
      bytes.push((accumulator >>> bitCount) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

export function totpCode(secret: string = totpSecret) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const value = (
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff)
  ) % 1_000_000;
  return String(value).padStart(6, '0');
}

async function getTabAuthHeaders(page: Page): Promise<Record<string, string>> {
  const tokens = await page.evaluate(
    ([appKey, ctrlKey]) => {
      try {
        const token =
          window.sessionStorage.getItem(ctrlKey) ||
          window.sessionStorage.getItem(appKey) ||
          '';
        return { token };
      } catch {
        return { token: '' };
      }
    },
    [TAB_SESSION_KEY, CONTROL_SESSION_KEY]
  );
  if (!tokens.token) return {};
  return {
    'X-Session-Transport': 'bearer',
    Authorization: `Bearer ${tokens.token}`,
  };
}

export async function apiGet(page: Page, endpoint: string) {
  const authHeaders = await getTabAuthHeaders(page);
  return page.context().request.get(`${baseUrl}${endpoint}`, {
    headers: authHeaders,
  });
}

export async function apiWrite(
  page: Page,
  endpoint: string,
  data?: unknown,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE' = 'POST'
) {
  const authHeaders = await getTabAuthHeaders(page);
  const csrfResponse = await page.context().request.get(`${baseUrl}/api/csrf`, {
    headers: authHeaders,
  });
  expect(csrfResponse.ok()).toBeTruthy();
  const { token } = (await csrfResponse.json()) as { token: string };
  const headers = {
    ...authHeaders,
    'X-CSRF-Token': token,
  };
  if (method === 'PATCH') {
    return page.context().request.patch(`${baseUrl}${endpoint}`, { data, headers });
  }
  if (method === 'PUT') {
    return page.context().request.put(`${baseUrl}${endpoint}`, { data, headers });
  }
  if (method === 'DELETE') {
    return page.context().request.delete(`${baseUrl}${endpoint}`, { data, headers });
  }
  return page.context().request.post(`${baseUrl}${endpoint}`, { data, headers });
}

export async function signUp(page: Page, name: string, phone: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create account' }).first().click();
  await page.locator('#page-auth-name').fill(name);
  await page.locator('#page-auth-phone').fill(phone);
  await page.locator('#page-auth-password').fill('safe-e2e-password');
  await page.locator('input[type="checkbox"]').check();
  await page.getByRole('button', { name: 'Create account' }).last().click();
  await expect.poll(async () => (await apiGet(page, '/api/me')).status()).toBe(200);
}

export async function seedAdminAndAuthenticate(page: Page, name: string, phone: string) {
  const changedRows = runE2EPython(
    `import sqlite3,sys
con=sqlite3.connect(sys.argv[1])
cur=con.execute("UPDATE users SET is_admin=1,admin_role='owner',totp_secret=?,totp_enabled=1 WHERE name=?",
                (sys.argv[2],sys.argv[3]))
con.commit()
print(cur.rowcount)
con.close()`,
    totpSecret,
    name,
  );
  expect(changedRows).toBe('1');
  await page.goto('/control');
  await page.locator('#cc-login-phone').fill(phone);
  await page.locator('#cc-login-password').fill('safe-e2e-password');
  await page.locator('#cc-login-totp').fill(totpCode(totpSecret));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Command Overview' })).toBeVisible();
  await expect.poll(async () => (await apiGet(page, '/api/admin/me')).status()).toBe(200);
}
