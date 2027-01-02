import { ApiError, HttpClient } from '../../client/httpClient';
import { loadApiConfig } from '../../config/apiConfig';

export function createControlHttpClient(): HttpClient {
  return new HttpClient(
    loadApiConfig({
      mode: 'backend',
      csrfEnabled: true,
      sessionStorageKey: 'esekoko_control_tab_session_token',
    })
  );
}

export function isApiStatus(err: unknown, status: number): boolean {
  return err instanceof ApiError && err.status === status;
}

export function isStepUpRequiredError(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 403) return false;
  if (err.code === 'step_up_required') return true;
  if (err.detail && /step[- ]?up|step_up_required/i.test(err.detail)) return true;
  return false;
}

export function formatApiError(err: unknown): string {
  if (err instanceof ApiError) return err.detail;
  if (err instanceof Error) return err.message;
  return 'Unexpected request failure';
}
