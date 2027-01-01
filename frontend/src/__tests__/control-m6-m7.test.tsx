import { describe, expect, it } from 'bun:test';
import { ApiError, HttpClient } from '../api/client/httpClient';
import { loadApiConfig } from '../api/config/apiConfig';
import {
  ControlApi,
  isStepUpRequiredError,
  type HealthPostgresResponse,
} from '../control/controlApi';
import {
  DEFAULT_ROLE_DEFINITIONS,
  hasCapability,
  isStepUpActive,
  roleLabel,
} from '../control/roles';

describe('M6 & M7 — Institutional RBAC, Step-Up Auth & PG Health contracts', () => {
  it('models all 11 target institutional roles plus legacy resolver with strict maker/checker separation', () => {
    expect(DEFAULT_ROLE_DEFINITIONS.length).toBe(12);
    const ids = DEFAULT_ROLE_DEFINITIONS.map((r) => r.id);
    expect(ids).toContain('owner');
    expect(ids).toContain('platform_admin');
    expect(ids).toContain('market_creator');
    expect(ids).toContain('resolution_operator');
    expect(ids).toContain('resolution_approver');
    expect(ids).toContain('resolver');
    expect(ids).toContain('support');
    expect(ids).toContain('moderator');
    expect(ids).toContain('finance');
    expect(ids).toContain('system_operator');
    expect(ids).toContain('content_operator');
    expect(ids).toContain('read_only');

    expect(roleLabel('resolution_operator')).toContain('Maker');
    expect(roleLabel('resolution_approver')).toContain('Checker');
    expect(roleLabel('resolver')).toContain('Legacy');
    expect(roleLabel('custom_unknown')).toBe('custom unknown');

    // Fallback capability enforcement when server permissions array is absent.
    expect(hasCapability({ role: 'resolution_operator' }, 'determination_propose')).toBe(true);
    expect(hasCapability({ role: 'resolution_operator' }, 'determination_approve')).toBe(false);
    expect(hasCapability({ role: 'resolution_operator' }, 'dispute_resolve')).toBe(false);

    expect(hasCapability({ role: 'resolution_approver' }, 'determination_propose')).toBe(false);
    expect(hasCapability({ role: 'resolution_approver' }, 'determination_approve')).toBe(true);
    expect(hasCapability({ role: 'resolution_approver' }, 'dispute_resolve')).toBe(true);

    expect(hasCapability({ role: 'resolver' }, 'determination_propose')).toBe(true);
    expect(hasCapability({ role: 'resolver' }, 'determination_approve')).toBe(true);

    expect(hasCapability({ role: 'moderator' }, 'moderation_write')).toBe(true);
    expect(hasCapability({ role: 'moderator' }, 'finance_read')).toBe(false);

    expect(hasCapability({ role: 'system_operator' }, 'automation_gates_write')).toBe(true);
    expect(hasCapability({ role: 'system_operator' }, 'webhooks_write')).toBe(true);
    expect(hasCapability({ role: 'system_operator' }, 'api_keys_manage')).toBe(true);
    expect(hasCapability({ role: 'system_operator' }, 'roles_assign')).toBe(false);

    // Server-provided permissions array overrides fallback for non-owners.
    expect(
      hasCapability({ role: 'moderator', permissions: ['custom_cap'] }, 'custom_cap')
    ).toBe(true);
    expect(
      hasCapability({ role: 'moderator', permissions: ['custom_cap'] }, 'moderation_write')
    ).toBe(false);

    // Owner always has capability access.
    expect(hasCapability({ role: 'owner', permissions: [] }, 'roles_assign')).toBe(true);
  });

  it('evaluates step-up expiration timestamps and step_up_required API errors accurately', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    expect(isStepUpActive({ step_up_valid: true, step_up_expires_at: nowSec + 120 })).toBe(true);
    expect(isStepUpActive({ step_up_valid: true, step_up_expires_at: nowSec - 10 })).toBe(false);
    expect(isStepUpActive({ step_up_valid: true, step_up_expires_at: null })).toBe(true);
    expect(isStepUpActive({ step_up_valid: false, step_up_expires_at: null })).toBe(false);

    const stepUpErr = new ApiError(
      'Fresh TOTP step-up verification required.',
      403,
      'Fresh TOTP step-up verification required.',
      'step_up_required'
    );
    expect(isStepUpRequiredError(stepUpErr)).toBe(true);

    const codedErr = new ApiError('Forbidden', 403, 'Re-verify TOTP', 'step_up_required');
    expect(isStepUpRequiredError(codedErr)).toBe(true);

    const ordinary403 = new ApiError(
      'Insufficient role permissions',
      403,
      'Insufficient role permissions'
    );
    expect(isStepUpRequiredError(ordinary403)).toBe(false);

    // Round-trip: FastAPI HTTPException(403, detail={code: "step_up_required", message: ...})
    const client = new HttpClient(
      loadApiConfig({ mode: 'backend', csrfEnabled: false }),
      async () =>
        new Response(
          JSON.stringify({
            detail: { code: 'step_up_required', message: 'Re-enter your 6-digit TOTP code.' },
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        )
    );
    let caught: unknown = null;
    try {
      await client.post('/api/admin/api-keys', { name: 'CI', scopes: [], rate_limit: 60 });
    } catch (err) {
      caught = err;
    }
    expect(isStepUpRequiredError(caught)).toBe(true);
    expect((caught as ApiError).detail).toBe('Re-enter your 6-digit TOTP code.');
  });

  it('binds /api/admin/roles, /api/admin/totp/step-up with CSRF, and PG health contract fields', async () => {
    const seen: Array<{ method: string; url: string; csrf: string | null }> = [];
    const mockFetch = async (input: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      seen.push({
        method: init?.method ?? 'GET',
        url: input,
        csrf: headers.get('X-CSRF-Token'),
      });
      if (input.endsWith('/api/csrf')) {
        return new Response(JSON.stringify({ token: 'm7-csrf' }), { status: 200 });
      }
      if (input.endsWith('/api/admin/roles')) {
        return new Response(
          JSON.stringify({
            roles: ['owner', 'platform_admin', 'resolution_operator', 'resolution_approver', 'resolver'],
            target_roles: ['owner', 'platform_admin', 'resolution_operator', 'resolution_approver'],
            legacy_roles: ['resolver'],
            step_up_actions: ['emergency_stop', 'role_assignment', 'api_key_create'],
          }),
          { status: 200 }
        );
      }
      if (input.endsWith('/api/admin/totp/step-up')) {
        return new Response(
          JSON.stringify({
            ok: true,
            admin_2fa_verified_at: 1700000000,
            step_up_valid: true,
            step_up_expires_at: 1700000300,
            step_up_ttl_seconds: 300,
          }),
          { status: 200 }
        );
      }
      const pgPayload: HealthPostgresResponse = {
        checked_at: 1700000000,
        active_backend: 'sqlite',
        driver_available: false,
        pool_available: false,
        pool_initialized: false,
        capabilities: {
          schema_and_migration_defined: true,
          index_parity_defined: true,
          sqlite_to_pg_copy_cli_present: true,
          request_path_integrated: true,
          concurrency_verified_on_pg: false,
        },
        note: 'Adapter integrated; live PostgreSQL 16 concurrency verification pending.',
      };
      return new Response(JSON.stringify(pgPayload), { status: 200 });
    };

    const api = new ControlApi(
      new HttpClient(loadApiConfig({ mode: 'backend', csrfEnabled: true }), mockFetch)
    );

    const roles = await api.getAdminRoles();
    expect(roles.legacy_roles).toEqual(['resolver']);

    const stepUp = await api.totpStepUp('123456');
    expect(stepUp.step_up_valid).toBe(true);
    expect(stepUp.step_up_ttl_seconds).toBe(300);

    const pgHealth = await api.getHealthPostgres();
    expect(pgHealth.active_backend).toBe('sqlite');
    expect(pgHealth.capabilities.request_path_integrated).toBe(true);
    expect(pgHealth.capabilities.concurrency_verified_on_pg).toBe(false);

    const stepUpCall = seen.find((s) => s.url.endsWith('/api/admin/totp/step-up'));
    expect(stepUpCall?.method).toBe('POST');
    expect(stepUpCall?.csrf).toBe('m7-csrf');
  });
});
