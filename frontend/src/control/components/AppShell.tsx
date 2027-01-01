import { useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  ChevronRight,
  Database,
  FileText,
  Gavel,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  Newspaper,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Shield,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { AdminProfile, AdminSettings } from '../controlApi';
import { roleLabel } from '../roles';
import {
  CONTROL_DOMAINS,
  CONTROL_NAV_GROUPS,
  type BreadcrumbItem,
  type ControlDomainId,
} from '../routes';
import type { ControlTheme } from '../theme';
import { ThemeToggle } from './ui';

interface AppShellProps {
  admin: AdminProfile;
  activeDomain: ControlDomainId;
  breadcrumbs: BreadcrumbItem[];
  settings: AdminSettings | null;
  queueCounts: Partial<Record<ControlDomainId, number>>;
  theme: ControlTheme;
  onToggleTheme: () => void;
  onNavigate: (path: string) => void;
  onOpenSearch: () => void;
  onLogout: () => void;
  children: ReactNode;
}

const DOMAIN_ICONS: Record<ControlDomainId, typeof LayoutDashboard> = {
  overview: LayoutDashboard,
  discovery: Newspaper,
  markets: BarChart3,
  trading: TrendingUp,
  resolutions: Gavel,
  users: Users,
  suggestions: Lightbulb,
  moderation: FileText,
  finance: Wallet,
  sources: Database,
  health: Activity,
  governance: Shield,
};

export function AppShell({
  admin,
  activeDomain,
  breadcrumbs,
  settings,
  queueCounts,
  theme,
  onToggleTheme,
  onNavigate,
  onOpenSearch,
  onLogout,
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const isHalted = settings?.emergency_stop === true;
  const environmentLabel =
    settings?.mode === 'real' || settings?.mode === 'live'
      ? 'Live exchange'
      : settings?.mode
        ? 'Simulation desk'
        : null;

  function renderNavContent(isMobileDrawer: boolean) {
    const showLabels = isMobileDrawer || !collapsed;
    return (
      <div
        className="cc-glass-rail flex flex-col h-full border-r"
        style={{
          borderColor: 'var(--cc-rail-border)',
          color: 'var(--cc-rail-text)',
        }}
      >
        {/* Esekoko brand header */}
        <div
          className={`h-[52px] shrink-0 border-b flex items-center ${
            showLabels ? 'justify-between px-4' : 'justify-center px-2'
          }`}
          style={{ borderColor: 'var(--cc-rail-border)' }}
        >
          <button
            type="button"
            onClick={() => {
              onNavigate('/control');
              if (isMobileDrawer) setMobileOpen(false);
            }}
            className="flex items-center gap-2 min-w-0 cursor-pointer"
            aria-label="eSokoko Control Centre Home"
          >
            {showLabels ? (
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src="/logo/lockup-dark.svg"
                  alt="eSokoko"
                  className="h-[22px] w-auto shrink-0"
                />
                <span
                  className="text-[11px] font-semibold uppercase tracking-[0.08em] pl-2 border-l"
                  style={{
                    color: 'var(--cc-rail-accent)',
                    borderColor: 'var(--cc-rail-border)',
                  }}
                >
                  Control
                </span>
              </div>
            ) : (
              <img src="/logo/mark-dark.svg" alt="eSokoko" className="h-6 w-6 shrink-0" />
            )}
          </button>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              className="p-1.5 text-[var(--cc-rail-muted)] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            showLabels && (
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="p-1 text-[var(--cc-rail-muted)] hover:text-white cursor-pointer"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )
          )}
        </div>

        {/* Navigation groups */}
        <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4" aria-label="Control Centre navigation">
          {!isMobileDrawer && collapsed && (
            <div className="flex justify-center pb-1">
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="p-2 rounded-[6px] text-[var(--cc-rail-muted)] hover:text-white hover:bg-[var(--cc-rail-hover)] cursor-pointer"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            </div>
          )}

          {CONTROL_NAV_GROUPS.map((group) => {
            const domains = CONTROL_DOMAINS.filter((d) => d.group === group.id);
            return (
              <div key={group.id}>
                {showLabels && (
                  <div
                    className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em]"
                    style={{ color: 'var(--cc-rail-muted)' }}
                  >
                    {group.label}
                  </div>
                )}
                <ul className="space-y-0.5">
                  {domains.map((domain) => {
                    const Icon = DOMAIN_ICONS[domain.id];
                    const active = domain.id === activeDomain;
                    const count = queueCounts[domain.id];
                    return (
                      <li key={domain.id}>
                        <button
                          type="button"
                          onClick={() => {
                            onNavigate(domain.path);
                            if (isMobileDrawer) setMobileOpen(false);
                          }}
                          title={!showLabels ? domain.label : undefined}
                          className={`relative w-full flex items-center rounded-[6px] cc-transition cursor-pointer ${
                            showLabels ? 'justify-between gap-2 px-2.5 h-8.5' : 'justify-center h-9'
                          }`}
                          style={{
                            backgroundColor: active ? 'var(--cc-rail-active)' : undefined,
                            color: active ? '#FFFFFF' : 'var(--cc-rail-text)',
                            fontWeight: active ? 600 : 500,
                          }}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r"
                              style={{ backgroundColor: 'var(--cc-rail-accent)' }}
                            />
                          )}
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className="h-4 w-4 shrink-0"
                              strokeWidth={active ? 2 : 1.75}
                              style={active ? { color: 'var(--cc-rail-accent)' } : undefined}
                            />
                            {showLabels && (
                              <span className="text-[13px] truncate">{domain.label}</span>
                            )}
                          </span>
                          {showLabels && typeof count === 'number' && count > 0 && (
                            <span className="cc-mono text-[11px] font-semibold text-[#FBBF24] shrink-0">
                              {count}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        {/* Pinned operator footer */}
        <div
          className="border-t p-3 shrink-0"
          style={{ borderColor: 'var(--cc-rail-border)' }}
        >
          {showLabels ? (
            <div className="space-y-2.5">
              <div className="min-w-0 px-1">
                <div className="text-[12px] font-semibold text-white truncate">
                  {admin.name}
                </div>
                <div className="text-[11px] truncate" style={{ color: 'var(--cc-rail-muted)' }}>
                  {roleLabel(admin.role)} · {admin.totp_enabled ? '2FA active' : '2FA pending'}
                </div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center justify-center gap-2 h-8 px-3 rounded-[6px] border text-[12px] font-medium hover:text-white cursor-pointer cc-transition"
                style={{
                  borderColor: 'var(--cc-rail-border)',
                  color: 'var(--cc-rail-text)',
                }}
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          ) : (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={onLogout}
                title="Sign out"
                aria-label="Sign out"
                className="p-2 rounded-[6px] text-[var(--cc-rail-text)] hover:text-white hover:bg-[var(--cc-rail-hover)] cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen text-[var(--cc-ink)] flex">
      {/* Desktop fixed left rail */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen cc-transition ${
          collapsed ? 'w-[64px]' : 'w-[244px]'
        }`}
      >
        {renderNavContent(false)}
      </aside>

      {/* Mobile slide-out drawer */}
      {mobileOpen && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-40 lg:hidden flex"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="w-[260px] max-w-[85vw] h-full"
            onClick={(e) => e.stopPropagation()}
          >
            {renderNavContent(true)}
          </aside>
        </div>
      )}

      {/* Main workspace column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Conditional global Emergency Stop banner */}
        {isHalted && (
          <div
            role="alert"
            className="min-h-[38px] bg-[var(--cc-critical)] text-white px-4 lg:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
          >
            <span className="inline-flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Emergency trading stop is active across the exchange. Order entry is suspended.
            </span>
            <button
              type="button"
              onClick={() => onNavigate('/control/trading?tab=risk')}
              className="underline font-semibold hover:opacity-90 cursor-pointer"
            >
              Manage risk controls
            </button>
          </div>
        )}

        {/* Top 52px breadcrumb & workspace bar */}
        <header className="cc-glass-topbar h-[52px] shrink-0 sticky top-0 z-20 px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 -ml-1.5 rounded-[6px] text-[var(--cc-muted)] hover:bg-[var(--cc-surface-subtle)] cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 min-w-0 text-[12px]">
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <span key={`${crumb.path}-${idx}`} className="flex items-center gap-1.5 min-w-0">
                    {idx > 0 && (
                      <ChevronRight className="h-3.5 w-3.5 text-[var(--cc-subtle)] shrink-0" />
                    )}
                    {isLast ? (
                      <span className="font-semibold text-[var(--cc-ink)] truncate">
                        {crumb.label}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onNavigate(crumb.path)}
                        className="text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] truncate cursor-pointer"
                      >
                        {crumb.label}
                      </button>
                    )}
                  </span>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {environmentLabel && !isHalted && (
              <div className="hidden xl:inline-flex items-center h-8 px-2.5 rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] text-[11px] font-medium text-[var(--cc-muted)] whitespace-nowrap shrink-0">
                {environmentLabel}
              </div>
            )}

            <button
              type="button"
              onClick={onOpenSearch}
              className="h-8 px-2.5 sm:px-3 rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] hover:border-[var(--cc-border-strong)] text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] flex items-center gap-2 text-[12px] cursor-pointer cc-transition"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search markets, accounts…</span>
              <span className="hidden md:inline cc-mono text-[11px] text-[var(--cc-subtle)] pl-1">
                Ctrl+K
              </span>
            </button>

            <ThemeToggle theme={theme} onToggle={onToggleTheme} compact />

            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1 h-8 px-2.5 rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface)] hover:bg-[var(--cc-surface-subtle)] text-[12px] font-medium text-[var(--cc-muted)] hover:text-[var(--cc-ink)] cc-transition"
            >
              Marketplace
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </header>

        {/* Scrollable main canvas */}
        <main className="flex-1 px-4 py-6 lg:px-6 lg:py-6 max-w-[1520px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
