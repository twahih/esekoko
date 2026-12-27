import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  createAdminApiKey,
  getAdminApiKeys,
  getAdminConnectors,
  getAdminConnectorProposals,
  getAdminConnectorRuns,
  getAdminWebhooks,
  revokeAdminApiKey,
  runAdminConnector,
  saveAdminConnector,
  saveAdminWebhook,
  testAdminConnector,
  testAdminWebhook,
  updateAdminConnector,
  type ConnectorDefinition,
  type ConnectorInstance,
} from "@/lib/api";

function ErrorPanel({ error }: { error: unknown }) {
  return (
    <p className="admin-error" role="alert">
      {error instanceof ApiError ? `${error.code}: ${error.message}` : "Request failed"}
    </p>
  );
}

function ConnectorForm({ definition, instance }: {
  definition: ConnectorDefinition;
  instance?: ConnectorInstance;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(instance?.name ?? definition.name);
  const [enabled, setEnabled] = useState(instance?.enabled ?? false);
  const [config, setConfig] = useState<Record<string, string | number | boolean>>(
    instance?.config ?? {},
  );
  const [testResult, setTestResult] = useState("");
  const saveMutation = useMutation<{ id: number } | { ok: boolean }, unknown, void>({
    mutationFn: () => instance
      ? updateAdminConnector(instance.id, { name, enabled, config })
      : saveAdminConnector({ type: definition.id, name, enabled, config }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-connectors"] }),
  });
  const testMutation = useMutation({
    mutationFn: () => testAdminConnector(instance!.id),
    onSuccess: (result) => setTestResult(
      result.ok ? `Connected: ${result.value ?? result.status ?? "ready"}`
        : `${result.status}: ${result.detail ?? ""}`,
    ),
  });
  const runMutation = useMutation({
    mutationFn: () => runAdminConnector(instance!.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-connectors"] });
      queryClient.invalidateQueries({ queryKey: ["admin-connector-runs", instance!.id] });
    },
  });
  const runsQuery = useQuery({
    queryKey: ["admin-connector-runs", instance?.id],
    queryFn: () => getAdminConnectorRuns(instance!.id),
    enabled: Boolean(instance),
  });

  return (
    <article className="admin-card">
      <div className="admin-action-row">
        <h2>{definition.name}</h2>
        <span className={`admin-status status-${definition.status}`}>{definition.status}</span>
      </div>
      <p>{definition.description}</p>
      {definition.status === "planned" && (
        <p className="admin-error">This connector is reserved but not implemented.</p>
      )}
      <form className="admin-form" onSubmit={(event) => {
        event.preventDefault();
        saveMutation.mutate();
      }}>
        <label><span>Name</span><input value={name}
          onChange={(event) => setName(event.target.value)} required /></label>
        <label><span>Enabled</span><select value={enabled ? "1" : "0"}
          onChange={(event) => setEnabled(event.target.value === "1")}>
          <option value="0">Disabled</option><option value="1">Enabled</option>
        </select></label>
        {definition.schema.map((field) => {
          const value = config[field.key] ?? "";
          if (field.type === "select") {
            return (
              <label key={field.key}><span>{field.label}</span>
                <select value={String(value)}
                  onChange={(event) => setConfig({ ...config, [field.key]: event.target.value })}
                  required={field.required}>
                  <option value="">Select…</option>
                  {field.options?.map((option) => <option value={option} key={option}>{option}</option>)}
                </select>
              </label>
            );
          }
          return (
            <label key={field.key}><span>{field.label}</span>
              <input
                type={field.type === "number" ? "number" : field.type === "url" ? "url" : "text"}
                value={String(value)}
                placeholder={field.type === "secret" ? "Secret (stored encrypted)" : undefined}
                required={field.required}
                onChange={(event) => setConfig({
                  ...config,
                  [field.key]: field.type === "number"
                    ? Number(event.target.value)
                    : event.target.value,
                })}
              />
            </label>
          );
        })}
        <Button type="submit" disabled={saveMutation.isPending}>
          {saveMutation.isPending ? "Saving…" : instance ? "Save configuration" : "Create connector"}
        </Button>
        {saveMutation.isError && <ErrorPanel error={saveMutation.error} />}
      </form>
      {instance && (
        <div className="admin-action-row">
          <Button variant="secondary" onClick={() => testMutation.mutate()}>
            Test connection
          </Button>
          {definition.id === "generic_http_json" && (
            <Button variant="secondary" onClick={() => runMutation.mutate()}>
              Run now
            </Button>
          )}
        </div>
      )}
      {testResult && <p className="admin-success">{testResult}</p>}
      {testMutation.isError && <ErrorPanel error={testMutation.error} />}
      {runMutation.isError && <ErrorPanel error={runMutation.error} />}
      {instance && runsQuery.data && (
        <div className="admin-run-history">
          <h3>Run history</h3>
          {runsQuery.data.slice(0, 5).map((run) => (
            <p key={run.id}>{run.status} · {new Date(run.started_at * 1000).toLocaleString()}
              {run.last_error ? ` · ${run.last_error}` : ""}</p>
          ))}
          {!runsQuery.data.length && <p>No runs yet.</p>}
        </div>
      )}
    </article>
  );
}

function WebhookPanel() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["admin-webhooks"], queryFn: getAdminWebhooks });
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const saveMutation = useMutation({
    mutationFn: () => saveAdminWebhook({ url, secret, event_types: ["test"] }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-webhooks"] }),
  });
  const testMutation = useMutation({
    mutationFn: (id: number) => testAdminWebhook(id),
  });
  if (query.isLoading) return <p>Loading webhooks…</p>;
  if (query.isError) return <ErrorPanel error={query.error} />;
  const webhooks = query.data!;
  return (
    <article className="admin-card">
      <h2>Outbound webhooks</h2>
      <p>Signed with HMAC-SHA256 and retried up to five times. Private/local URLs are blocked.</p>
      <form className="admin-form" onSubmit={(event) => {
        event.preventDefault();
        saveMutation.mutate();
      }}>
        <label><span>Webhook URL</span><input type="url" value={url}
          onChange={(event) => setUrl(event.target.value)} required /></label>
        <label><span>Signing secret</span><input value={secret}
          onChange={(event) => setSecret(event.target.value)} required /></label>
        <Button type="submit">Save webhook</Button>
      </form>
      {webhooks.map((webhook) => (
        <div className="admin-action-row" key={webhook.id}>
          <span>{webhook.url}</span>
          <Button variant="secondary" onClick={() => testMutation.mutate(webhook.id)}>
            Test signed delivery
          </Button>
        </div>
      ))}
      {testMutation.isSuccess && <p className="admin-success">
        Delivery status: {testMutation.data.status} ({testMutation.data.attempts} attempts)
      </p>}
      {(saveMutation.isError || testMutation.isError) &&
        <ErrorPanel error={saveMutation.error ?? testMutation.error} />}
    </article>
  );
}

function ApiKeyPanel() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["admin-api-keys"], queryFn: getAdminApiKeys });
  const [name, setName] = useState("");
  const [createdKey, setCreatedKey] = useState("");
  const createMutation = useMutation({
    mutationFn: () => createAdminApiKey({
      name,
      scopes: ["markets:read"],
      rate_limit: 60,
    }),
    onSuccess: (result) => {
      setCreatedKey(result.key);
      queryClient.invalidateQueries({ queryKey: ["admin-api-keys"] });
    },
  });
  const revokeMutation = useMutation({
    mutationFn: revokeAdminApiKey,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-api-keys"] }),
  });
  if (query.isLoading) return <p>Loading API keys…</p>;
  if (query.isError) return <ErrorPanel error={query.error} />;
  const apiKeys = query.data!;
  return (
    <article className="admin-card">
      <h2>Partner API keys</h2>
      <p>Read-only markets scope, 60 requests per minute, revocable.</p>
      <form className="admin-form" onSubmit={(event) => {
        event.preventDefault();
        createMutation.mutate();
      }}>
        <label><span>Key name</span><input value={name}
          onChange={(event) => setName(event.target.value)} required /></label>
        <Button type="submit">Create read-only key</Button>
      </form>
      {createdKey && (
        <p className="admin-success">Copy this key now; it will not be shown again:
          <code>{createdKey}</code></p>
      )}
      {apiKeys.map((key) => (
        <div className="admin-action-row" key={key.id}>
          <span>{key.name} · {key.prefix}… · {key.enabled ? "enabled" : "revoked"}</span>
          {key.enabled && <Button variant="secondary"
            onClick={() => revokeMutation.mutate(key.id)}>Revoke</Button>}
        </div>
      ))}
      {(createMutation.isError || revokeMutation.isError) &&
        <ErrorPanel error={createMutation.error ?? revokeMutation.error} />}
    </article>
  );
}

export default function IntegrationsPage() {
  const query = useQuery({ queryKey: ["admin-connectors"], queryFn: getAdminConnectors });
  const proposalsQuery = useQuery({
    queryKey: ["admin-connector-proposals"],
    queryFn: getAdminConnectorProposals,
  });
  if (query.isLoading || proposalsQuery.isLoading) return <p>Loading integrations…</p>;
  if (query.isError) return <ErrorPanel error={query.error} />;
  if (proposalsQuery.isError) return <ErrorPanel error={proposalsQuery.error} />;
  const connectors = query.data!;
  const proposals = proposalsQuery.data!;
  const instances = connectors.instances;
  return (
    <>
      <header className="admin-page-heading">
        <p>Integrations</p>
        <h1>Connector registry</h1>
        <span>Schema-driven configuration. Secrets are encrypted and never returned.</span>
      </header>
      <section className="admin-grid">
        {connectors.registry.map((definition) => {
          const instance = instances.find((item) => item.type === definition.id);
          return <ConnectorForm definition={definition} instance={instance} key={definition.id} />;
        })}
      </section>
      <article className="admin-card">
        <h2>Data-source proposals</h2>
        {proposals.map((proposal) => (
          <div className="admin-evidence" key={proposal.id}>
            <b>{proposal.name} · market {proposal.market_id} · {proposal.proposed_outcome}</b>
            <p>Observed: {proposal.observed_value}</p>
            <p>Source: {proposal.source_url}</p>
            <details><summary>Raw response</summary><pre>{proposal.raw_response}</pre></details>
          </div>
        ))}
        {!proposals.length && <p>No proposals yet.</p>}
      </article>
      <section className="admin-grid">
        <WebhookPanel />
        <ApiKeyPanel />
      </section>
    </>
  );
}
