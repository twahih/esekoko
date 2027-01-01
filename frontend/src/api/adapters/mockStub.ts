/**
 * Release-build replacement stub for MockAdapter.
 *
 * When building with VITE_API_MODE=backend (npm run build:release), Vite aliases
 * mockAdapter to this stub so no demo data, simulated payments, or mock logic
 * can ever enter a production bundle.
 */
export class MockAdapter {
  readonly kind = 'backend' as const;

  constructor(_getState?: unknown, _setState?: unknown) {
    throw new Error(
      'MockAdapter is excluded from backend release builds. Set VITE_API_MODE=mock only for local development.'
    );
  }
}
