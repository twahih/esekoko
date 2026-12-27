import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  Building2,
  CircleDollarSign,
  Gavel,
  LayoutDashboard,
  LogOut,
  PlugZap,
  Search,
  Settings,
  Shield,
  Users,
  Wallet,
} from "lucide-react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { formatRwf } from "@/i18n";
import {
  ApiError,
  adminLogin,
  adminLogout,
  approveAdminDetermination,
  assignAdminRole,
  closeAdminMarket,
  cloneAdminMarket,
  configureAdminLiquidity,
  createAdminMarket,
  decideAdminDispute,
  editAdminMarket,
  enableTotp,
  getAdminAccount,
  getAdminAudit,
  getAdminDashboard,
  getAdminFinance,
  getAdminLiquidity,
  getAdminMarkets,
  getAdminRisk,
  getAdminSettings,
  getAdminUser,
  getAdminUsers,
  getMarket,
  importAdminMarkets,
  pauseAdminMarket,
  proposeAdminDetermination,
  rejectAdminDetermination,
  resumeAdminMarket,
  scheduleAdminMarket,
  setAdminRiskLimit,
  setAdminUserLimit,
  setEmergencyStop,
  setupTotp,
  suspendAdminUser,
  toggleAdminLiquidity,
  type AdminAccount,
  type Market,
} from "@/lib/api";
import IntegrationsPage from "@/admin/IntegrationsPage";
import "./admin.css";

const roleNames = {
  owner: "Owner",
  market_creator: "Market creator",
  resolver: "Resolver",
  support: "Support",
  finance: "Finance",
  read_only: "Read-only",
};

function formatTimestamp(value: number) {
  return new Date(value * 1000).toLocaleString();
}

function ErrorPanel({ error }: { error: unknown }) {
  return (
    <p className="admin-error" role="alert">
      {error instanceof ApiError ? `${error.code}: ${error.message}` : "Request failed"}
    </p>
  );
}

function LoadingPanel() {
  return <div className="admin-state">Loading…</div>;
}

function PageHeading({ eyebrow, title, description }: {
  eyebrow: string;
  title: string;
  description?: string;
}) {
  return (
    <header className="admin-page-heading">
      <p>{eyebrow}</p>
      <h1>{title}</h1>
      {description && <span>{description}</span>}
    </header>
  );
}

function MetricCard({ label, value, tone }: {
  label: string;
  value: string | number;
  tone?: "good" | "warn";
}) {
  return (
    <article className={`admin-metric ${tone ? `tone-${tone}` : ""}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

export function AdminLoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const accountQuery = useQuery({ queryKey: ["admin-me"], queryFn: getAdminAccount });
  const loginMutation = useMutation({
    mutationFn: () => adminLogin({
      phone,
      password,
      totp_code: totpCode.trim() || undefined,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin-me"] });
      navigate("/admin", { replace: true });
    },
  });

  if (accountQuery.data) return <Navigate to="/admin" replace />;
  if (accountQuery.isLoading) return <LoadingPanel />;

  return (
    <main className="admin-login">
      <section className="admin-login-card">
        <div className="admin-login-brand">
          <Shield aria-hidden="true" />
          <span>Esekoko Admin</span>
        </div>
        <h1>Secure admin sign-in</h1>
        <p>Admin accounts cannot trade. TOTP is required once enabled.</p>
        <form
          className="admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            loginMutation.mutate();
          }}
        >
          <label>
            <span>Phone number</span>
            <input value={phone} onChange={(event) => setPhone(event.target.value)} required />
          </label>
          <label>
            <span>Password</span>
            <input type="password" value={password}
              onChange={(event) => setPassword(event.target.value)} required />
          </label>
          <label>
            <span>TOTP code (if enabled)</span>
            <input inputMode="numeric" maxLength={6} value={totpCode}
              onChange={(event) => setTotpCode(event.target.value)} />
          </label>
          <Button type="submit" disabled={loginMutation.isPending}>
            {loginMutation.isPending ? "Signing in…" : "Sign in"}
          </Button>
          {loginMutation.isError && <ErrorPanel error={loginMutation.error} />}
        </form>
      </section>
    </main>
  );
}

function DashboardPage() {
  const query = useQuery({ queryKey: ["admin-dashboard"], queryFn: getAdminDashboard });
  if (query.isLoading) return <LoadingPanel />;
  if (query.isError) return <ErrorPanel error={query.error} />;
  const data = query.data!;
  return (
    <>
      <PageHeading eyebrow="Operations" title="Dashboard"
        description="Live market, money, task and integration health." />
      <section className="admin-metric-grid">
        <MetricCard label="Active users" value={data.active_users} />
        <MetricCard label="Volume" value={data.volume} />
        <MetricCard label="Open interest" value={data.open_interest} />
        <MetricCard label="Fees" value={formatRwf(data.fees, "en")} />
        <MetricCard label="Bot P/L" value={formatRwf(data.bot_profit_loss, "en")} />
        <MetricCard label="Ledger" value={data.ledger.zero_sum && data.ledger.balances_match ? "Invariants OK" : "Check required"}
          tone={data.ledger.zero_sum && data.ledger.balances_match ? "good" : "warn"} />
      </section>
      <section className="admin-grid">
        <article className="admin-card">
          <h2>Pending tasks</h2>
          <dl className="admin-definition-list">
            {Object.entries(data.pending_tasks).map(([key, value]) => (
              <div key={key}><dt>{key.replaceAll("_", " ")}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        </article>
        <article className="admin-card">
          <h2>Integration health</h2>
          {Object.entries(data.integrations).map(([key, value]) => (
            <div className="admin-health-row" key={key}>
              <span>{key}</span><strong>{value.provider}</strong><b>{value.status}</b>
            </div>
          ))}
        </article>
      </section>
    </>
  );
}

function marketInput(title: string, rules: string, source: string, closesAt: number) {
  return {
    category: "Economy",
    title,
    rules,
    title_rw: title,
    title_en: title,
    title_fr: title,
    rules_rw: rules,
    rules_en: rules,
    rules_fr: rules,
    source,
    closes_at: closesAt,
    opens_at: 0,
    expected_publication_at: null,
    latest_determination_at: null,
    delay_policy: "Follow the published market rules.",
    revision_policy: "Use the first official publication unless the rules say otherwise.",
    cancellation_policy: "Void if cancelled unless the rules define another outcome.",
  };
}

function MarketsPage() {
  const queryClient = useQueryClient();
  const marketsQuery = useQuery({ queryKey: ["admin-markets"], queryFn: getAdminMarkets });
  const [form, setForm] = useState({
    title: "",
    rules: "",
    source: "",
    closesAt: "",
  });
  const [editing, setEditing] = useState<Market | null>(null);
  const createMutation = useMutation({
    mutationFn: () => createAdminMarket(marketInput(
      form.title,
      form.rules,
      form.source,
      new Date(form.closesAt).getTime() / 1000,
    )),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-markets"] }),
  });
  const editMutation = useMutation({
    mutationFn: (input: Record<string, unknown>) =>
      editAdminMarket(editing!.id, input),
    onSuccess: () => {
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ["admin-markets"] });
    },
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, action }: { id: number; action: "pause" | "resume" | "close" }) =>
      action === "pause" ? pauseAdminMarket(id)
        : action === "resume" ? resumeAdminMarket(id)
          : closeAdminMarket(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-markets"] }),
  });
  const scheduleMutation = useMutation({
    mutationFn: (id: number) => scheduleAdminMarket(id, Date.now() / 1000 + 60,
      Date.now() / 1000 + 86400),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-markets"] }),
  });
  const cloneMutation = useMutation({
    mutationFn: (id: number) => cloneAdminMarket(id, Date.now() / 1000,
      Date.now() / 1000 + 172800),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-markets"] }),
  });
  const importMutation = useMutation({
    mutationFn: importAdminMarkets,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-markets"] }),
  });

  const applyTemplate = (kind: "cpi" | "exchange" | "league") => {
    const templates = {
      cpi: {
        title: "Will urban inflation exceed the CPI threshold?",
        rules: "Yes when the official CPI publication exceeds the stated threshold.",
        source: "NISR Consumer Price Index",
      },
      exchange: {
        title: "Will the USD exchange rate exceed the stated threshold?",
        rules: "Yes when the official exchange rate exceeds the stated threshold.",
        source: "BNR exchange rate",
      },
      league: {
        title: "Will this club win the league?",
        rules: "Yes when the club is declared the league champion.",
        source: "Official league table",
      },
    };
    setForm((current) => ({ ...current, ...templates[kind] }));
  };

  if (marketsQuery.isLoading) return <LoadingPanel />;
  if (marketsQuery.isError) return <ErrorPanel error={marketsQuery.error} />;
  const markets = marketsQuery.data!;

  return (
    <>
      <PageHeading eyebrow="Market operations" title="Markets"
        description="Create, edit, clone, schedule, pause and close markets." />
      <section className="admin-grid">
        <article className="admin-card">
          <h2>Create a draft</h2>
          <div className="admin-template-buttons">
            <Button variant="secondary" onClick={() => applyTemplate("cpi")}>CPI template</Button>
            <Button variant="secondary" onClick={() => applyTemplate("exchange")}>Exchange template</Button>
            <Button variant="secondary" onClick={() => applyTemplate("league")}>League template</Button>
          </div>
          <form className="admin-form" onSubmit={(event) => {
            event.preventDefault();
            createMutation.mutate();
          }}>
            <label><span>Question</span><input value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })} required /></label>
            <label><span>Exact rules</span><textarea value={form.rules}
              onChange={(event) => setForm({ ...form, rules: event.target.value })} required /></label>
            <label><span>Official source</span><input value={form.source}
              onChange={(event) => setForm({ ...form, source: event.target.value })} required /></label>
            <label><span>Closes</span><input type="datetime-local" value={form.closesAt}
              onChange={(event) => setForm({ ...form, closesAt: event.target.value })} required /></label>
            <Button type="submit" disabled={createMutation.isPending}>Create draft</Button>
            {createMutation.isError && <ErrorPanel error={createMutation.error} />}
          </form>
        </article>
        <article className="admin-card">
          <h2>Bulk CSV import</h2>
          <p>Required columns: category,title,rules,source,closes_at.</p>
          <input type="file" accept=".csv,text/csv" onChange={async (event) => {
            const file = event.target.files?.[0];
            if (file) importMutation.mutate(await file.text());
          }} />
          {importMutation.isError && <ErrorPanel error={importMutation.error} />}
          {importMutation.isSuccess && <p className="admin-success">Imported {importMutation.data.ids.length} markets.</p>}
        </article>
      </section>
      {editing && (
        <article className="admin-card">
          <h2>Edit market {editing.id}</h2>
          <form className="admin-form" onSubmit={(event) => {
            event.preventDefault();
          }}>
            <label><span>Question</span><input defaultValue={editing.title}
              name="title" required /></label>
            <label><span>Rules</span><textarea defaultValue={editing.rules}
              name="rules" required /></label>
            <label><span>Source</span><input defaultValue={editing.source}
              name="source" required /></label>
            <label><span>Closes</span><input type="datetime-local"
              defaultValue={new Date(editing.closes_at * 1000).toISOString().slice(0, 16)}
              name="closes" required /></label>
            <Button type="button" onClick={(event) => {
              const formElement = event.currentTarget.closest("form") as HTMLFormElement;
              const data = new FormData(formElement);
              const title = String(data.get("title"));
              const rules = String(data.get("rules"));
              const source = String(data.get("source"));
              const closesAt = new Date(String(data.get("closes"))).getTime() / 1000;
              editMutation.mutate({
                ...marketInput(title, rules, source, closesAt),
                event_id: editing.event_id,
                opens_at: editing.open_at,
                expected_publication_at: editing.expected_publication_at,
                latest_determination_at: editing.latest_determination_at,
              });
            }}>Save edits</Button>
            <Button variant="secondary" type="button" onClick={() => setEditing(null)}>Cancel</Button>
          </form>
        </article>
      )}
      <article className="admin-card admin-table-card">
        <h2>Market queue</h2>
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead><tr><th>ID</th><th>Market</th><th>Status</th><th>Closes</th><th>Actions</th></tr></thead>
            <tbody>
              {markets.map((market) => (
                <tr key={market.id}>
                  <td>{market.id}</td>
                  <td>{market.title}</td>
                  <td><span className="admin-status">{market.status}</span></td>
                  <td>{formatTimestamp(market.closes_at)}</td>
                  <td>
                    <div className="admin-action-row">
                      {market.status === "draft" && (
                        <Button variant="secondary" onClick={() => scheduleMutation.mutate(market.id)}>Schedule</Button>
                      )}
                      {market.status === "open" && (
                        <Button variant="secondary" onClick={() => statusMutation.mutate({ id: market.id, action: "pause" })}>Pause</Button>
                      )}
                      {market.status === "paused" && (
                        <Button variant="secondary" onClick={() => statusMutation.mutate({ id: market.id, action: "resume" })}>Resume</Button>
                      )}
                      {["open", "paused", "draft", "scheduled"].includes(market.status) && (
                        <Button variant="secondary" onClick={() => statusMutation.mutate({ id: market.id, action: "close" })}>Close</Button>
                      )}
                      {["draft", "scheduled"].includes(market.status) && (
                        <Button variant="secondary" onClick={() => setEditing(market)}>Edit</Button>
                      )}
                      <Button variant="secondary" onClick={() => cloneMutation.mutate(market.id)}>Clone</Button>
                      <Link className="admin-preview-link" to={`/markets/${market.id}`}>Preview</Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
    </>
  );
}

function ResolutionPage() {
  const queryClient = useQueryClient();
  const marketsQuery = useQuery({ queryKey: ["admin-markets"], queryFn: getAdminMarkets });
  const queue = useMemo(() =>
    marketsQuery.data?.filter((market) =>
      ["closed", "determined", "disputed"].includes(market.status)) ?? [], [marketsQuery.data]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  useEffect(() => {
    if (selectedId === null && queue[0]) setSelectedId(queue[0].id);
  }, [queue, selectedId]);
  const detailQuery = useQuery({
    queryKey: ["admin-market-detail", selectedId],
    queryFn: () => getMarket(selectedId!),
    enabled: selectedId !== null,
  });
  const [outcome, setOutcome] = useState("yes");
  const [observed, setObserved] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [evidence, setEvidence] = useState("");
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-markets"] });
    queryClient.invalidateQueries({ queryKey: ["admin-market-detail", selectedId] });
  };
  const proposeMutation = useMutation({
    mutationFn: () => proposeAdminDetermination(selectedId!, {
      outcome, observed_value: observed, source_url: sourceUrl, evidence_copy: evidence,
    }),
    onSuccess: refresh,
  });
  const approveMutation = useMutation({
    mutationFn: (determinationId: number) =>
      approveAdminDetermination(selectedId!, determinationId),
    onSuccess: refresh,
  });
  const rejectMutation = useMutation({
    mutationFn: (determinationId: number) =>
      rejectAdminDetermination(selectedId!, determinationId,
        window.prompt("Reason to reject") || "Rejected by admin"),
    onSuccess: refresh,
  });
  const disputeMutation = useMutation({
    mutationFn: ({ id, action }: { id: number; action: "dismiss" | "uphold" }) =>
      decideAdminDispute(selectedId!, id, action,
        window.prompt(`Reason to ${action}`) || `Admin ${action}`),
    onSuccess: refresh,
  });

  if (marketsQuery.isLoading) return <LoadingPanel />;
  if (marketsQuery.isError) return <ErrorPanel error={marketsQuery.error} />;
  const detail = detailQuery.data;
  return (
    <>
      <PageHeading eyebrow="Resolution" title="Resolution queue"
        description="Propose, approve, reject and decide disputes." />
      <section className="admin-grid">
        <article className="admin-card">
          <h2>Queue</h2>
          {queue.map((market) => (
            <button className={`admin-list-button ${selectedId === market.id ? "active" : ""}`}
              key={market.id} onClick={() => setSelectedId(market.id)}>
              <span>{market.title}</span><b>{market.status}</b>
            </button>
          ))}
          {!queue.length && <p>No resolution work is waiting.</p>}
        </article>
        <article className="admin-card">
          {detailQuery.isLoading ? <LoadingPanel /> : detail ? (
            <>
              <h2>{detail.title}</h2>
              <p>Status: <strong>{detail.status}</strong></p>
              {detail.status === "closed" && !detail.determination && (
                <form className="admin-form" onSubmit={(event) => {
                  event.preventDefault();
                  proposeMutation.mutate();
                }}>
                  <label><span>Outcome</span><select value={outcome}
                    onChange={(event) => setOutcome(event.target.value)}>
                    <option value="yes">Yes</option><option value="no">No</option>
                    <option value="void">Void</option>
                  </select></label>
                  <label><span>Observed value</span><input value={observed}
                    onChange={(event) => setObserved(event.target.value)} required /></label>
                  <label><span>Source URL</span><input type="url" value={sourceUrl}
                    onChange={(event) => setSourceUrl(event.target.value)} required /></label>
                  <label><span>Evidence copy</span><textarea value={evidence}
                    onChange={(event) => setEvidence(event.target.value)} required /></label>
                  <Button type="submit" disabled={proposeMutation.isPending}>Propose result</Button>
                </form>
              )}
              {detail.determination?.status === "proposed" && (
                <div className="admin-action-row">
                  <Button onClick={() => approveMutation.mutate(detail.determination!.id)}>Approve</Button>
                  <Button variant="secondary"
                    onClick={() => rejectMutation.mutate(detail.determination!.id)}>Reject</Button>
                </div>
              )}
              {detail.determination && (
                <div className="admin-evidence">
                  <b>{detail.determination.outcome.toUpperCase()}</b>
                  <p>{detail.determination.observed_value}</p>
                  <a href={detail.determination.source_url} target="_blank" rel="noreferrer">
                    Evidence source
                  </a>
                  <p>{detail.determination.evidence_copy}</p>
                </div>
              )}
              {detail.status === "disputed" && detail.disputes.filter((item) => item.status === "open").map((item) => (
                <div className="admin-dispute" key={item.id}>
                  <p>{item.reason}</p>
                  <div className="admin-action-row">
                    <Button variant="secondary"
                      onClick={() => disputeMutation.mutate({ id: item.id, action: "dismiss" })}>Dismiss</Button>
                    <Button variant="secondary"
                      onClick={() => disputeMutation.mutate({ id: item.id, action: "uphold" })}>Uphold</Button>
                  </div>
                </div>
              ))}
              {(proposeMutation.isError || approveMutation.isError || rejectMutation.isError || disputeMutation.isError) &&
                <ErrorPanel error={proposeMutation.error ?? approveMutation.error ??
                  rejectMutation.error ?? disputeMutation.error} />}
            </>
          ) : <p>Select a market.</p>}
        </article>
      </section>
    </>
  );
}

function UsersPage({ role }: { role: AdminAccount["role"] }) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const usersQuery = useQuery({ queryKey: ["admin-users", query], queryFn: () => getAdminUsers(query) });
  const detailQuery = useQuery({
    queryKey: ["admin-user", selectedId],
    queryFn: () => getAdminUser(selectedId!),
    enabled: selectedId !== null,
  });
  const limitMutation = useMutation({
    mutationFn: ({ limit, reason }: { limit: number; reason: string }) =>
      setAdminUserLimit(selectedId!, limit, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-user", selectedId] });
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });
  const suspendMutation = useMutation({
    mutationFn: ({ days, reason }: { days: number; reason: string }) =>
      suspendAdminUser(selectedId!, days, reason),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-user", selectedId] }),
  });
  const canChange = role === "owner" || role === "support";
  if (usersQuery.isLoading) return <LoadingPanel />;
  if (usersQuery.isError) return <ErrorPanel error={usersQuery.error} />;
  const users = usersQuery.data!;
  const detail = detailQuery.data;
  return (
    <>
      <PageHeading eyebrow="Customer operations" title="Users"
        description="Search profiles, positions, ledger activity and responsible-play controls." />
      <section className="admin-search">
        <Search aria-hidden="true" />
        <input placeholder="Search phone or name" value={query}
          onChange={(event) => setQuery(event.target.value)} />
      </section>
      <section className="admin-grid">
        <article className="admin-card">
          {users.map((user) => (
            <button className={`admin-list-button ${selectedId === user.id ? "active" : ""}`}
              key={user.id} onClick={() => setSelectedId(user.id)}>
              <span>{user.name}<small>{user.phone}</small></span>
              <b>{formatRwf(user.balance, "en")}</b>
            </button>
          ))}
        </article>
        <article className="admin-card">
          {detailQuery.isLoading ? <LoadingPanel /> : detail ? (
            <>
              <h2>{detail.user.name}</h2>
              <p>{detail.user.phone} · {detail.user.kyc_status}</p>
              <p>Balance {formatRwf(detail.user.balance, "en")} · limit {formatRwf(detail.user.deposit_limit, "en")}</p>
              {canChange && (
                <div className="admin-grid">
                  <form className="admin-form" onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    limitMutation.mutate({
                      limit: Number(data.get("limit")),
                      reason: String(data.get("reason")),
                    });
                  }}>
                    <h3>Change deposit limit</h3>
                    <input name="limit" type="number" min="100" defaultValue={detail.user.deposit_limit} />
                    <input name="reason" placeholder="Reason" required />
                    <Button type="submit">Save limit</Button>
                  </form>
                  <form className="admin-form" onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    suspendMutation.mutate({
                      days: Number(data.get("days")),
                      reason: String(data.get("reason")),
                    });
                  }}>
                    <h3>Suspend or unsuspend</h3>
                    <input name="days" type="number" min="0" max="3650" defaultValue="1" />
                    <input name="reason" placeholder="Reason" required />
                    <Button type="submit">Apply suspension</Button>
                  </form>
                </div>
              )}
              <h3>Positions</h3>
              {detail.positions.map((position) => (
                <p key={position.market_id}>{position.title}: Yes {position.yes}, No {position.no}</p>
              ))}
              <h3>Recent ledger</h3>
              {detail.ledger.slice(0, 10).map((row) => (
                <p key={row.id}>{formatTimestamp(row.created)} · {row.kind} · {formatRwf(row.amount, "en")}</p>
              ))}
            </>
          ) : <p>Select a user.</p>}
        </article>
      </section>
    </>
  );
}

function FinancePage() {
  const query = useQuery({ queryKey: ["admin-finance"], queryFn: getAdminFinance });
  if (query.isLoading) return <LoadingPanel />;
  if (query.isError) return <ErrorPanel error={query.error} />;
  const finance = query.data!;
  const exportCsv = () => {
    const rows = [["id", "account", "amount", "kind", "reference", "created"],
      ...finance.ledger.map((row) =>
        [row.id, row.account, row.amount, row.kind, row.ref ?? "", row.created])];
    const blob = new Blob([rows.map((row) => row.join(",")).join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "isoko-ledger.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <PageHeading eyebrow="Finance" title="Ledger and payments"
        description="Explore ledger entries, system accounts and payment reconciliation." />
      <div className="admin-action-row">
        <Button onClick={exportCsv}>Export ledger CSV</Button>
      </div>
      <section className="admin-grid">
        <article className="admin-card">
          <h2>System accounts</h2>
          {finance.accounts.map((account) => (
            <p key={account.name}>{account.name}: <strong>{formatRwf(account.balance, "en")}</strong></p>
          ))}
        </article>
        <article className="admin-card">
          <h2>Payments</h2>
          {finance.payments.slice(0, 20).map((payment) => (
            <p key={payment.id}>{payment.user_name} · {payment.direction} ·
              {formatRwf(payment.amount, "en")} · {payment.status}</p>
          ))}
        </article>
      </section>
      <article className="admin-card admin-table-card">
        <h2>Ledger explorer</h2>
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead><tr><th>ID</th><th>Account</th><th>Amount</th><th>Kind</th><th>Reference</th><th>Time</th></tr></thead>
            <tbody>
              {finance.ledger.map((row) => (
                <tr key={row.id}>
                  <td>{row.id}</td><td>{row.account}</td><td>{formatRwf(row.amount, "en")}</td>
                  <td>{row.kind}</td><td>{row.ref ?? ""}</td><td>{formatTimestamp(row.created)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
    </>
  );
}

function RiskPage({ role }: { role: AdminAccount["role"] }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["admin-risk"], queryFn: getAdminRisk });
  const emergencyMutation = useMutation({
    mutationFn: (enabled: boolean) => setEmergencyStop(enabled, "Admin emergency switch"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-risk"] }),
  });
  const limitMutation = useMutation({
    mutationFn: (input: { user_id: number; market_id: number; position_limit: number; reason: string }) =>
      setAdminRiskLimit(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-risk"] }),
  });
  if (query.isLoading) return <LoadingPanel />;
  if (query.isError) return <ErrorPanel error={query.error} />;
  const risk = query.data!;
  const canControl = role === "owner";
  return (
    <>
      <PageHeading eyebrow="Risk" title="Risk and controls"
        description="Large trades, price jumps, self-trades, late trades and position limits." />
      <section className={`admin-emergency ${risk.emergency_stop ? "active" : ""}`}>
        <AlertTriangle aria-hidden="true" />
        <div><h2>Emergency trading stop</h2>
          <p>{risk.emergency_stop ? "All trading is currently stopped." : "Trading is enabled."}</p></div>
        <Button disabled={!canControl}
          onClick={() => emergencyMutation.mutate(!risk.emergency_stop)}>
          {risk.emergency_stop ? "Resume trading" : "Stop all trading"}
        </Button>
      </section>
      {canControl && (
        <article className="admin-card">
          <h2>Set per-market position limit</h2>
          <form className="admin-form admin-form-inline" onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            limitMutation.mutate({
              user_id: Number(data.get("user")),
              market_id: Number(data.get("market")),
              position_limit: Number(data.get("limit")),
              reason: String(data.get("reason")),
            });
          }}>
            <input name="user" type="number" placeholder="User ID" required />
            <input name="market" type="number" placeholder="Market ID" required />
            <input name="limit" type="number" min="1" placeholder="Position limit" required />
            <input name="reason" placeholder="Reason" required />
            <Button type="submit">Set limit</Button>
          </form>
        </article>
      )}
      <article className="admin-card admin-table-card">
        <h2>Trade alerts</h2>
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead><tr><th>Market</th><th>Qty</th><th>Price</th><th>Flags</th></tr></thead>
            <tbody>
              {risk.trades.map((trade) => {
                const flags: string[] = [];
                if (trade.qty >= 100) flags.push("large");
                if (trade.previous_price !== null && Math.abs(trade.yes_price - trade.previous_price) >= 15)
                  flags.push("price jump");
                if (trade.taker_user === trade.maker_user) flags.push("self-trade");
                if (trade.closes_at - trade.created < 3600) flags.push("near close");
                return (
                  <tr key={trade.id}>
                    <td>{trade.title}</td><td>{trade.qty}</td><td>{trade.yes_price}</td>
                    <td>{flags.join(", ") || "none"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </article>
    </>
  );
}

function LiquidityPage() {
  const queryClient = useQueryClient();
  const liquidityQuery = useQuery({ queryKey: ["admin-liquidity"], queryFn: getAdminLiquidity });
  const marketsQuery = useQuery({ queryKey: ["admin-markets"], queryFn: getAdminMarkets });
  const [form, setForm] = useState({
    market_id: 1, fair_price: 50, spread: 10, size: 5, inventory_cap: 100, max_loss: 10000,
  });
  const configureMutation = useMutation({
    mutationFn: () => configureAdminLiquidity(form),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-liquidity"] }),
  });
  const toggleMutation = useMutation({
    mutationFn: (enabled: boolean) => toggleAdminLiquidity(enabled),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-liquidity"] }),
  });
  if (liquidityQuery.isLoading || marketsQuery.isLoading) return <LoadingPanel />;
  if (liquidityQuery.isError) return <ErrorPanel error={liquidityQuery.error} />;
  const liquidity = liquidityQuery.data!;
  const markets = marketsQuery.data!;
  return (
    <>
      <PageHeading eyebrow="Liquidity" title="Liquidity bot"
        description="Play-money maker controls, headroom and kill switch." />
      <section className="admin-emergency">
        <CircleDollarSign aria-hidden="true" />
        <div><h2>Bot bankroll {formatRwf(liquidity.balance, "en")}</h2>
          <p>{liquidity.enabled ? "Quotes enabled" : "Quotes stopped"}</p></div>
        <Button onClick={() => toggleMutation.mutate(!liquidity.enabled)}>
          {liquidity.enabled ? "Kill switch" : "Enable quotes"}
        </Button>
      </section>
      <article className="admin-card">
        <h2>Configure market</h2>
        <form className="admin-form admin-form-inline" onSubmit={(event) => {
          event.preventDefault();
          configureMutation.mutate();
        }}>
          <select value={form.market_id}
            onChange={(event) => setForm({ ...form, market_id: Number(event.target.value) })}>
            {markets.filter((market) => market.status === "open").map((market) =>
              <option value={market.id} key={market.id}>{market.title}</option>)}
          </select>
          {(["fair_price", "spread", "size", "inventory_cap", "max_loss"] as const).map((key) =>
            <input key={key} type="number" value={form[key]}
              onChange={(event) => setForm({ ...form, [key]: Number(event.target.value) })} />)}
          <Button type="submit">Save limits</Button>
        </form>
      </article>
      <article className="admin-card admin-table-card">
        <h2>Configured markets</h2>
        <table className="admin-table">
          <thead><tr><th>Market</th><th>Loss used</th><th>Headroom</th></tr></thead>
          <tbody>
            {liquidity.markets.map((market) =>
              <tr key={market.market_id}>
                <td>{market.title}</td><td>{formatRwf(market.loss_used, "en")}</td>
                <td>{formatRwf(market.remaining_headroom, "en")}</td>
              </tr>)}
          </tbody>
        </table>
      </article>
    </>
  );
}

function SettingsPage({ account }: { account: AdminAccount }) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({ queryKey: ["admin-settings"], queryFn: getAdminSettings });
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const setupMutation = useMutation({
    mutationFn: setupTotp,
    onSuccess: (data) => setSetup(data),
  });
  const enableMutation = useMutation({
    mutationFn: () => enableTotp(totpCode),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-me"] });
      setSetup(null);
    },
  });
  const roleMutation = useMutation({
    mutationFn: ({ userId, role, reason }: { userId: number; role: string; reason: string }) =>
      assignAdminRole(userId, role, reason),
  });
  if (settingsQuery.isLoading) return <LoadingPanel />;
  if (settingsQuery.isError) return <ErrorPanel error={settingsQuery.error} />;
  const settings = settingsQuery.data!;
  return (
    <>
      <PageHeading eyebrow="Settings" title="Admin settings"
        description="TOTP, roles and runtime configuration." />
      <section className="admin-grid">
        <article className="admin-card">
          <h2>TOTP two-factor authentication</h2>
          <p>Status: <strong>{account.totp_enabled ? "Enabled" : "Not enabled"}</strong></p>
          {!account.totp_enabled && (
            <>
              <Button onClick={() => setupMutation.mutate()}>Create TOTP secret</Button>
              {setup && (
                <div className="admin-totp">
                  <p>Secret: <code>{setup.secret}</code></p>
                  <p>Authenticator URI: <code>{setup.uri}</code></p>
                  <input placeholder="6-digit code" value={totpCode}
                    onChange={(event) => setTotpCode(event.target.value)} />
                  <Button onClick={() => enableMutation.mutate()}>Enable TOTP</Button>
                </div>
              )}
            </>
          )}
        </article>
        {account.role === "owner" && (
          <article className="admin-card">
            <h2>Assign admin role</h2>
            <form className="admin-form" onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              roleMutation.mutate({
                userId: Number(data.get("user")),
                role: String(data.get("role")),
                reason: String(data.get("reason")),
              });
            }}>
              <input name="user" type="number" placeholder="Admin user ID" required />
              <select name="role">
                {Object.entries(roleNames).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              </select>
              <input name="reason" placeholder="Reason" required />
              <Button type="submit">Assign role</Button>
            </form>
          </article>
        )}
      </section>
      <article className="admin-card">
        <h2>Runtime settings</h2>
        <dl className="admin-definition-list">
          <div><dt>Mode</dt><dd>{settings.mode}</dd></div>
          <div><dt>Fee</dt><dd>{settings.fee} RWF</dd></div>
          <div><dt>Dispute window</dt><dd>{settings.dispute_window_seconds}s</dd></div>
          <div><dt>Payment provider</dt><dd>{settings.payment_provider}</dd></div>
          <div><dt>Liquidity</dt><dd>{settings.liquidity_enabled ? "Enabled" : "Stopped"}</dd></div>
        </dl>
      </article>
    </>
  );
}

function AuditPage() {
  const query = useQuery({ queryKey: ["admin-audit"], queryFn: getAdminAudit });
  if (query.isLoading) return <LoadingPanel />;
  if (query.isError) return <ErrorPanel error={query.error} />;
  const audit = query.data!;
  return (
    <>
      <PageHeading eyebrow="Audit" title="Append-only audit log"
        description="Admin actions and market lifecycle transitions." />
      <article className="admin-card admin-table-card">
        <h2>Admin actions</h2>
        <table className="admin-table">
          <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
          <tbody>
            {audit.admin.map((row) =>
              <tr key={row.id}>
                <td>{formatTimestamp(row.created)}</td><td>{row.actor_name ?? "System"}</td>
                <td>{row.action}</td><td>{row.target_type} {row.target_id ?? ""}</td>
                <td>{row.details}</td>
              </tr>)}
          </tbody>
        </table>
      </article>
      <article className="admin-card admin-table-card">
        <h2>Market lifecycle</h2>
        <table className="admin-table">
          <thead><tr><th>Time</th><th>Market</th><th>Action</th><th>Transition</th><th>Actor</th></tr></thead>
          <tbody>
            {audit.market.map((row) =>
              <tr key={row.id}>
                <td>{formatTimestamp(row.created)}</td><td>{row.market_id}</td>
                <td>{row.action}</td><td>{row.from_status ?? "created"} → {row.to_status ?? ""}</td>
                <td>{row.actor_name ?? "System"}</td>
              </tr>)}
          </tbody>
        </table>
      </article>
    </>
  );
}

function AdminShell({ account, children }: { account: AdminAccount; children: ReactNode }) {
  const location = useLocation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const logoutMutation = useMutation({
    mutationFn: adminLogout,
    onSuccess: () => {
      queryClient.setQueryData(["admin-me"], null);
      navigate("/admin/login", { replace: true });
    },
  });
  const items = [
    { path: "/admin", label: "Dashboard", icon: LayoutDashboard, roles: ["owner", "read_only"] },
    { path: "/admin/markets", label: "Markets", icon: Building2,
      roles: ["owner", "market_creator", "read_only"] },
    { path: "/admin/resolution", label: "Resolution", icon: Gavel,
      roles: ["owner", "resolver", "read_only"] },
    { path: "/admin/users", label: "Users", icon: Users,
      roles: ["owner", "support", "read_only"] },
    { path: "/admin/finance", label: "Finance", icon: Wallet,
      roles: ["owner", "finance", "read_only"] },
    { path: "/admin/risk", label: "Risk", icon: AlertTriangle, roles: ["owner", "read_only"] },
    { path: "/admin/liquidity", label: "Liquidity", icon: CircleDollarSign, roles: ["owner"] },
    { path: "/admin/integrations", label: "Integrations", icon: PlugZap, roles: ["owner"] },
    { path: "/admin/settings", label: "Settings", icon: Settings, roles: ["owner", "read_only"] },
    { path: "/admin/audit", label: "Audit", icon: Activity, roles: ["owner", "read_only"] },
  ];
  return (
    <div className="admin-frame">
      <aside className="admin-sidebar">
        <Link className="admin-brand" to="/admin"><Shield aria-hidden="true" /><span>Esekoko Admin</span></Link>
        <nav aria-label="Admin navigation">
          {items.filter((item) => item.roles.includes(account.role)).map((item) => (
            <Link key={item.path} className={`admin-nav-link ${location.pathname === item.path ? "active" : ""}`}
              to={item.path}><item.icon aria-hidden="true" /><span>{item.label}</span></Link>
          ))}
        </nav>
      </aside>
      <main className="admin-main">
        <header className="admin-topbar">
          <div><strong>{account.name}</strong><span>{roleNames[account.role]}</span></div>
          <Button variant="secondary" onClick={() => logoutMutation.mutate()}>
            <LogOut aria-hidden="true" /> Sign out
          </Button>
        </header>
        <div className="admin-content">{children}</div>
      </main>
    </div>
  );
}

function AdminPortalPage() {
  const location = useLocation();
  const accountQuery = useQuery({ queryKey: ["admin-me"], queryFn: getAdminAccount });
  if (accountQuery.isLoading) return <LoadingPanel />;
  if (!accountQuery.data) return <Navigate to="/admin/login" replace />;
  const account = accountQuery.data;
  let page;
  if (location.pathname === "/admin" || location.pathname === "/admin/") page = <DashboardPage />;
  else if (location.pathname === "/admin/markets") page = <MarketsPage />;
  else if (location.pathname === "/admin/resolution") page = <ResolutionPage />;
  else if (location.pathname === "/admin/users") page = <UsersPage role={account.role} />;
  else if (location.pathname === "/admin/finance") page = <FinancePage />;
  else if (location.pathname === "/admin/risk") page = <RiskPage role={account.role} />;
  else if (location.pathname === "/admin/liquidity") page = <LiquidityPage />;
  else if (location.pathname === "/admin/integrations") page = <IntegrationsPage />;
  else if (location.pathname === "/admin/settings") page = <SettingsPage account={account} />;
  else if (location.pathname === "/admin/audit") page = <AuditPage />;
  else page = <Navigate to="/admin" replace />;
  return <AdminShell account={account}>{page}</AdminShell>;
}

export function AdminRoutes() {
  return (
    <Routes>
      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route path="/admin/*" element={<AdminPortalPage />} />
    </Routes>
  );
}
