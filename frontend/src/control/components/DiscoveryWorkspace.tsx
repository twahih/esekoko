import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Bot,
  CheckCircle2,
  ExternalLink,
  Eye,
  Film,
  GitMerge,
  KeyRound,
  Link2,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  Scissors,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  isStepUpRequiredError,
  type AdminProfile,
  type DiscoveryAiBenchmarkResponse,
  type DiscoveryAiConfigResponse,
  type DiscoveryAiConflictResponse,
  type DiscoveryAiJobRecord,
  type DiscoveryAiTestResponse,
  type DiscoveryClusterDetailResponse,
  type DiscoveryEntityRow,
  type DiscoveryLinkableMarketRow,
  type DiscoveryMergeCandidate,
  type DiscoveryOverviewResponse,
  type DiscoveryQueueCluster,
  type DiscoverySourceDeletePreview,
  type DiscoverySourceDetailResponse,
  type DiscoverySourceDuplicateGroup,
  type DiscoverySourceRow,
  type DiscoveryWatchQueueRow,
  type SourceRunRow,
} from '../controlApi';
import { EXCHANGE_CATEGORIES, formatShortEpoch, humanizeStatus, statusTextTone } from '../format';
import { hasCapability } from '../roles';
import type { ParsedControlRoute } from '../routes';
import { StepUpModal } from './StepUpModal';
import { ModalShell, PageHeader, StatusBanner } from './ui';

interface DiscoveryWorkspaceProps {
  route: ParsedControlRoute;
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
  onAdminUpdated?: (admin: AdminProfile) => void;
}

const DISCOVERY_TABS = [
  { label: 'Editorial queue', path: '/control/discovery', section: null },
  { label: 'Watch queue', path: '/control/discovery/watch-queue', section: 'watch-queue' },
  { label: 'RSS & feeds', path: '/control/discovery/feeds', section: 'feeds' },
  { label: 'AI & LLM setup', path: '/control/discovery/ai', section: 'ai' },
];

type QueueBucket =
  | 'needs_review'
  | 'conflicts'
  | 'watch_candidates'
  | 'approved'
  | 'retracted'
  | 'rejected';

const QUEUE_BUCKETS: Array<{ id: QueueBucket; label: string }> = [
  { id: 'needs_review', label: 'Needs Review' },
  { id: 'conflicts', label: 'Conflicts' },
  { id: 'watch_candidates', label: 'Watch Candidates' },
  { id: 'approved', label: 'Approved' },
  { id: 'retracted', label: 'Retracted' },
  { id: 'rejected', label: 'Rejected' },
];

function itemTypeLabel(itemType: string | undefined): string {
  switch (itemType) {
    case 'official_data':
      return 'Official Data';
    case 'youtube_video':
      return 'YouTube';
    case 'x_post':
      return 'X Post';
    default:
      return 'Article';
  }
}

export function DiscoveryWorkspace({
  route,
  api,
  admin,
  onNavigate,
  onDataChanged,
  onAdminUpdated,
}: DiscoveryWorkspaceProps) {
  const canReview = hasCapability(admin, 'discovery_review');
  const canEscalate = hasCapability(admin, 'discovery_escalate');
  const canAllowlist = hasCapability(admin, 'discovery_allowlist_write');

  const activeSection = route.section ?? null;

  const [overview, setOverview] = useState<DiscoveryOverviewResponse | null>(null);
  const [bucket, setBucket] = useState<QueueBucket>('needs_review');
  const [itemTypeFilter, setItemTypeFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [queueItems, setQueueItems] = useState<DiscoveryQueueCluster[]>([]);
  const [selectedClusterId, setSelectedClusterId] = useState<number | null>(null);
  const [detail, setDetail] = useState<DiscoveryClusterDetailResponse | null>(null);

  const [watchItems, setWatchItems] = useState<DiscoveryWatchQueueRow[]>([]);
  const [sources, setSources] = useState<DiscoverySourceRow[]>([]);
  const [entities, setEntities] = useState<DiscoveryEntityRow[]>([]);
  const [markets, setMarkets] = useState<DiscoveryLinkableMarketRow[]>([]);

  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error' | 'warn' | 'info'; text: string } | null>(null);

  // Editable cluster fields
  const [editCategory, setEditCategory] = useState('Economy');
  const [titleEn, setTitleEn] = useState('');
  const [titleFr, setTitleFr] = useState('');
  const [titleRw, setTitleRw] = useState('');
  const [summaryEn, setSummaryEn] = useState('');
  const [summaryFr, setSummaryFr] = useState('');
  const [summaryRw, setSummaryRw] = useState('');
  const [decisionReason, setDecisionReason] = useState('Verified source alignment and editorial clarity');

  // Soft link builder state
  const [linkTargetType, setLinkTargetType] = useState<'entity' | 'market'>('entity');
  const [linkTargetId, setLinkTargetId] = useState<string>('');
  const [linkKind, setLinkKind] = useState<'about' | 'official_release' | 'prediction_card'>('about');

  // Escalate modal
  const [escalateOpen, setEscalateOpen] = useState(false);
  const [escalateTitle, setEscalateTitle] = useState('');
  const [escalateCategory, setEscalateCategory] = useState('Economy');
  const [escalateNotes, setEscalateNotes] = useState('');

  // Stage 5 clustering merge state
  const [mergeCandidates, setMergeCandidates] = useState<DiscoveryMergeCandidate[]>([]);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [mergeReason, setMergeReason] = useState('Consolidate duplicate coverage of the same story');

  // Thumbnail fallback tracking
  const [brokenThumbs, setBrokenThumbs] = useState<Record<number, boolean>>({});

  // Feed allowlist form
  const [feedName, setFeedName] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [feedKind, setFeedKind] = useState<
    'news_rss' | 'official_rss' | 'youtube_api' | 'youtube_atom' | 'x_api'
  >('news_rss');
  const [feedPublisher, setFeedPublisher] = useState('');
  const [feedCategory, setFeedCategory] = useState('Economy');
  const [feedLanguage, setFeedLanguage] = useState<'en' | 'fr' | 'rw'>('en');
  const [feedLicense, setFeedLicense] = useState('');
  const [feedPollInterval, setFeedPollInterval] = useState('1800');
  const [feedMaxResults, setFeedMaxResults] = useState('10');
  const [feedRequestLimit, setFeedRequestLimit] = useState('120');
  const [feedApiKey, setFeedApiKey] = useState('');
  const [feedReason, setFeedReason] = useState('Add verified Discovery publisher to allowlist');
  const [stepUpOpen, setStepUpOpen] = useState(false);
  const [pendingAllowlistSubmit, setPendingAllowlistSubmit] = useState(false);

  // Full source lifecycle, duplicate warnings, edit modal, run history & delete preview
  const [duplicateGroups, setDuplicateGroups] = useState<DiscoverySourceDuplicateGroup[]>([]);
  const [sourceDetailOpen, setSourceDetailOpen] = useState(false);
  const [sourceDetailLoading, setSourceDetailLoading] = useState(false);
  const [sourceDetail, setSourceDetail] = useState<DiscoverySourceDetailResponse | null>(null);
  const [sourceRunsHistory, setSourceRunsHistory] = useState<SourceRunRow[]>([]);
  const [editSrcName, setEditSrcName] = useState('');
  const [editSrcAddress, setEditSrcAddress] = useState('');
  const [editSrcPublisher, setEditSrcPublisher] = useState('');
  const [editSrcCategory, setEditSrcCategory] = useState('Economy');
  const [editSrcLang, setEditSrcLang] = useState<'en' | 'fr' | 'rw'>('en');
  const [editSrcLicense, setEditSrcLicense] = useState('');
  const [editSrcPoll, setEditSrcPoll] = useState('1800');
  const [editSrcMaxResults, setEditSrcMaxResults] = useState('10');
  const [editSrcLimit, setEditSrcLimit] = useState('120');
  const [editSrcApiKey, setEditSrcApiKey] = useState('');
  const [editSrcClearSecret, setEditSrcClearSecret] = useState(false);
  const [editSrcReplies, setEditSrcReplies] = useState(false);
  const [editSrcRetweets, setEditSrcRetweets] = useState(false);
  const [editSrcReason, setEditSrcReason] = useState('Update Discovery source configuration');

  const [deletePreviewOpen, setDeletePreviewOpen] = useState(false);
  const [deletePreviewLoading, setDeletePreviewLoading] = useState(false);
  const [deletePreview, setDeletePreview] = useState<DiscoverySourceDeletePreview | null>(null);
  const [deleteReason, setDeleteReason] = useState('Remove redundant or retired Discovery source');

  // Single / bulk item withdrawal selection in Evidence & Provenance
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(new Set());
  const [withdrawReason, setWithdrawReason] = useState('Withdrawn by editorial operator');

  // XML snapshot modal
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [snapFeedUrl, setSnapFeedUrl] = useState('https://statistics.gov.rw/rss.xml');
  const [snapKind, setSnapKind] = useState<'news_rss' | 'official_rss' | 'youtube_atom'>('official_rss');
  const [snapPublisher, setSnapPublisher] = useState('NISR');
  const [snapCategory, setSnapCategory] = useState('Economy');
  const [snapLang, setSnapLang] = useState<'en' | 'fr' | 'rw'>('en');
  const [snapLicense, setSnapLicense] = useState('CC BY 4.0');
  const [snapXml, setSnapXml] = useState('');

  // Stage 7 AI & LLM setup state
  const [aiConfigData, setAiConfigData] = useState<DiscoveryAiConfigResponse | null>(null);
  const [aiProvider, setAiProvider] = useState('nvidia');
  const [aiModel, setAiModel] = useState('meta/llama-3.1-8b-instruct');
  const [aiBaseUrl, setAiBaseUrl] = useState('https://integrate.api.nvidia.com/v1');
  const [aiApiKeyInput, setAiApiKeyInput] = useState('');
  const [aiClearKey, setAiClearKey] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiMonthlyCap, setAiMonthlyCap] = useState('10.00');
  const [aiBusy, setAiBusy] = useState<'none' | 'test' | 'save' | 'benchmark' | 'draft' | 'conflict'>('none');
  const [aiTestResult, setAiTestResult] = useState<DiscoveryAiTestResponse | null>(null);
  const [aiBenchmarkLimit, setAiBenchmarkLimit] = useState<number>(50);
  const [aiBenchmark, setAiBenchmark] = useState<DiscoveryAiBenchmarkResponse | null>(null);
  const [aiConflictResult, setAiConflictResult] = useState<DiscoveryAiConflictResponse | null>(null);
  const [aiJobs, setAiJobs] = useState<DiscoveryAiJobRecord[]>([]);

  const syncAiFormFromConfig = useCallback((cfgRes: DiscoveryAiConfigResponse) => {
    setAiConfigData(cfgRes);
    const cfg = cfgRes.config;
    const prov = cfg.provider || 'nvidia';
    const spec = cfgRes.providers.find((p) => p.id === prov) ?? cfgRes.providers[0];
    setAiProvider(prov);
    setAiModel(cfg.model || spec?.default_models[0]?.id || 'meta/llama-3.1-8b-instruct');
    setAiBaseUrl(cfg.base_url || spec?.default_base_url || 'https://integrate.api.nvidia.com/v1');
    setAiEnabled(Boolean(cfg.configured_enabled));
    setAiMonthlyCap(Number(cfg.monthly_cap_usd ?? 10).toFixed(2));
    setAiClearKey(false);
    if (cfgRes.latest_benchmark) {
      setAiBenchmark(cfgRes.latest_benchmark);
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, entRes, mktRes] = await Promise.all([
        api.getDiscoveryOverview(),
        api.listDiscoveryEntities(),
        api.listDiscoveryLinkableMarkets(),
      ]);
      setOverview(ov);
      setEntities(entRes.items);
      setMarkets(mktRes.items);
      setSources(ov.sources);

      if (activeSection === 'watch-queue') {
        const w = await api.getDiscoveryWatchQueue();
        setWatchItems(w.items);
      } else if (activeSection === 'feeds') {
        const s = await api.listDiscoverySources(true);
        setSources(s.items);
        setDuplicateGroups(s.duplicate_groups ?? []);
      } else if (activeSection === 'ai') {
        const aiRes = await api.getDiscoveryAiConfig();
        syncAiFormFromConfig(aiRes);
      } else {
        const q = await api.getDiscoveryQueue({
          bucket,
          item_type: itemTypeFilter || undefined,
          category: categoryFilter || undefined,
          q: searchQuery.trim() || undefined,
          limit: 50,
        });
        setQueueItems(q.items);
        if (q.items.length > 0) {
          setSelectedClusterId((prev) =>
            prev && q.items.some((item) => item.id === prev) ? prev : q.items[0].id
          );
        } else {
          setSelectedClusterId(null);
          setDetail(null);
        }
      }
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setLoading(false);
    }
  }, [api, activeSection, bucket, itemTypeFilter, categoryFilter, searchQuery, syncAiFormFromConfig]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const loadClusterDetail = useCallback(
    async (clusterId: number | null) => {
      if (!clusterId || activeSection !== null) {
        setDetail(null);
        setMergeCandidates([]);
        setMergeTargetId('');
        setAiJobs([]);
        return;
      }
      try {
        const [d, mc, jobsRes] = await Promise.all([
          api.getDiscoveryClusterDetail(clusterId),
          api.getDiscoveryMergeCandidates(clusterId).catch(() => ({ cluster_id: clusterId, candidates: [] })),
          api.getDiscoveryClusterAiJobs(clusterId).catch(() => ({ cluster_id: clusterId, jobs: [] })),
        ]);
        setDetail(d);
        setMergeCandidates(mc.candidates);
        setMergeTargetId(mc.candidates[0] ? String(mc.candidates[0].id) : '');
        setAiJobs(jobsRes.jobs);
        setEditCategory(d.cluster.category || 'Economy');
        setTitleEn(d.cluster.title_en || '');
        setTitleFr(d.cluster.title_fr || '');
        setTitleRw(d.cluster.title_rw || '');
        setSummaryEn(d.cluster.summary_en || '');
        setSummaryFr(d.cluster.summary_fr || '');
        setSummaryRw(d.cluster.summary_rw || '');
        setSelectedItemIds(new Set());
        setAiConflictResult(null);
      } catch (err) {
        setNotice({ tone: 'error', text: formatApiError(err) });
      }
    },
    [api, activeSection]
  );

  useEffect(() => {
    void loadClusterDetail(selectedClusterId);
  }, [selectedClusterId, loadClusterDetail]);

  const hasActiveAiJob = aiJobs.some((j) => j.status === 'pending' || j.status === 'running');
  const activeDraftJob = aiJobs.find(
    (j) => (j.job_type === 'process' || j.job_type === 'link_suggest') && (j.status === 'pending' || j.status === 'running')
  );
  const activeConflictJob = aiJobs.find(
    (j) => j.job_type === 'conflict_check' && (j.status === 'pending' || j.status === 'running')
  );

  useEffect(() => {
    if (!selectedClusterId || !hasActiveAiJob) return;
    let cancelled = false;
    const prevActiveIds = new Set(
      aiJobs.filter((j) => j.status === 'pending' || j.status === 'running').map((j) => j.job_id)
    );
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const jobsRes = await api.getDiscoveryClusterAiJobs(selectedClusterId);
          if (cancelled) return;
          setAiJobs(jobsRes.jobs);
          const finishedJob = jobsRes.jobs.find(
            (j) => prevActiveIds.has(j.job_id) && (j.status === 'completed' || j.status === 'failed')
          );
          if (finishedJob) {
            if (finishedJob.status === 'completed') {
              if (finishedJob.job_type === 'conflict_check') {
                setAiConflictResult({
                  job_id: finishedJob.job_id,
                  cluster_id: finishedJob.cluster_id,
                  provider: finishedJob.provider ?? '',
                  model: finishedJob.model ?? '',
                  conflict_detected: Boolean(finishedJob.conflict_detected),
                  confidence: Number(finishedJob.confidence ?? 0),
                  flagged_conflict: Boolean(finishedJob.flagged_conflict),
                  summary: finishedJob.summary ?? 'Conflict check completed',
                  x_items_excluded: 0,
                  estimated_usd: Number(finishedJob.estimated_usd ?? 0),
                });
                setNotice({
                  tone: finishedJob.conflict_detected ? 'warn' : 'ok',
                  text: finishedJob.conflict_detected
                    ? `Conflict flagged on Cluster #${selectedClusterId}: ${finishedJob.summary ?? 'Review sources'}`
                    : `Conflict check completed: ${finishedJob.summary ?? 'No material conflict detected.'}`,
                });
              } else {
                setNotice({
                  tone: 'ok',
                  text: `AI draft completed (job #${finishedJob.job_id}, ${finishedJob.suggested_links_added ?? 0} suggested link${finishedJob.suggested_links_added === 1 ? '' : 's'}). Review and click Approve & Publish when ready.`,
                });
              }
              await Promise.all([loadWorkspace(), loadClusterDetail(selectedClusterId)]);
            } else {
              setNotice({
                tone: 'error',
                text: `AI job #${finishedJob.job_id} failed: ${finishedJob.error ?? 'Unknown error'}`,
              });
            }
          }
        } catch {
          // Keep polling quietly on transient network hiccups while job is active
        }
      })();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [api, selectedClusterId, hasActiveAiJob, aiJobs, loadWorkspace, loadClusterDetail]);

  // Keep link target ID synced with selected list
  useEffect(() => {
    if (linkTargetType === 'entity') {
      setLinkTargetId(entities[0] ? String(entities[0].id) : '');
    } else {
      setLinkTargetId(markets[0] ? String(markets[0].id) : '');
    }
  }, [linkTargetType, entities, markets]);

  async function handleSaveBrief(revert = false) {
    if (!detail) return;
    setBusyAction(true);
    setNotice(null);
    try {
      await api.updateDiscoveryCluster(detail.cluster.id, {
        category: editCategory,
        title_en: titleEn,
        title_fr: titleFr,
        title_rw: titleRw,
        summary_en: summaryEn,
        summary_fr: summaryFr,
        summary_rw: summaryRw,
        revert_to_excerpt: revert,
        reason: revert ? 'Reverted summary to attributed verbatim excerpt' : decisionReason || 'Updated trilingual editorial brief',
      });
      setNotice({
        tone: 'ok',
        text: revert ? 'Reverted to verbatim publisher excerpt.' : 'Saved trilingual editorial brief.',
      });
      await Promise.all([loadWorkspace(), loadClusterDetail(detail.cluster.id)]);
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleClusterDecision(action: 'approve_publish' | 'hold' | 'reject' | 'retract') {
    if (!detail) return;
    setBusyAction(true);
    setNotice(null);
    try {
      await api.decideDiscoveryCluster(
        detail.cluster.id,
        action,
        decisionReason.trim() || `Editorial action: ${action}`
      );
      setNotice({
        tone: action === 'reject' || action === 'retract' ? 'warn' : 'ok',
        text: `Cluster #${detail.cluster.id} marked ${action.replace(/_/g, ' ')}.`,
      });
      await loadWorkspace();
      await loadClusterDetail(detail.cluster.id);
      onDataChanged();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleCreateSoftLink(e: FormEvent) {
    e.preventDefault();
    if (!detail || !linkTargetId) return;
    setBusyAction(true);
    setNotice(null);
    try {
      await api.createDiscoverySoftLink(detail.cluster.id, {
        target_type: linkTargetType,
        target_id: Number(linkTargetId),
        link_kind: linkKind,
        approve_immediately: false,
        reason: 'Editorial soft context link added for review',
      });
      setNotice({ tone: 'ok', text: 'Soft context link added (awaiting approval).' });
      await loadClusterDetail(detail.cluster.id);
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSoftLinkDecision(linkId: number, decision: 'approve' | 'reject') {
    if (!detail) return;
    setBusyAction(true);
    setNotice(null);
    try {
      await api.decideDiscoverySoftLink(
        linkId,
        decision,
        decision === 'approve'
          ? 'Approved soft link after verifying source and market scope'
          : 'Rejected irrelevant or unverified soft link'
      );
      setNotice({ tone: 'ok', text: `Soft link #${linkId} ${decision}d.` });
      await loadClusterDetail(detail.cluster.id);
      await loadWorkspace();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleWatchQueue(contentItemId: number, existingWatchId?: number) {
    if (!detail) return;
    setBusyAction(true);
    setNotice(null);
    try {
      if (existingWatchId) {
        await api.removeDiscoveryWatchQueue(existingWatchId);
        setNotice({ tone: 'info', text: 'Removed YouTube item from active Watch batch.' });
      } else {
        await api.addDiscoveryWatchQueue({
          content_item_id: contentItemId,
          status: 'published',
          reason: 'Curated YouTube upload for finite Watch queue',
        });
        setNotice({ tone: 'ok', text: 'Added YouTube clip to active finite Watch queue.' });
      }
      await Promise.all([loadWorkspace(), loadClusterDetail(detail.cluster.id)]);
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleEscalateSubmit(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await api.escalateDiscoveryCluster(detail.cluster.id, {
        title: escalateTitle,
        category: escalateCategory,
        notes: escalateNotes,
      });
      setEscalateOpen(false);
      setNotice({
        tone: 'ok',
        text: `Escalated to Market Operations as Suggestion #${res.suggestion_id}.`,
      });
      onDataChanged();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleItemLock(itemId: number, currentlyLocked: boolean) {
    if (!detail) return;
    setBusyAction(true);
    setNotice(null);
    try {
      const nextLocked = !currentlyLocked;
      await api.setDiscoveryItemClusterLock(itemId, {
        locked: nextLocked,
        reason: nextLocked
          ? 'Lock item assignment to protect from automated re-clustering'
          : 'Unlock item for automated deterministic re-clustering',
      });
      setNotice({
        tone: 'info',
        text: nextLocked
          ? `Item #${itemId} locked (cluster_lock=1). Automated clustering will not move it.`
          : `Item #${itemId} unlocked.`,
      });
      await loadClusterDetail(detail.cluster.id);
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSplitItem(itemId: number, itemTitle: string) {
    if (!detail) return;
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await api.splitDiscoveryClusterItem(detail.cluster.id, {
        content_item_id: itemId,
        title_en: itemTitle,
        category: detail.cluster.category || 'Economy',
        reason: `Split item #${itemId} into independent story cluster`,
      });
      setNotice({
        tone: 'ok',
        text: `Split item #${itemId} into new story cluster #${res.new_cluster_id} (cluster_lock=1).`,
      });
      await loadWorkspace();
      await loadClusterDetail(detail.cluster.id);
      onDataChanged();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleMergeCluster(e: FormEvent) {
    e.preventDefault();
    if (!detail || !mergeTargetId) return;
    setBusyAction(true);
    setNotice(null);
    try {
      const targetId = Number(mergeTargetId);
      const res = await api.mergeDiscoveryClusters(detail.cluster.id, {
        target_cluster_id: targetId,
        reason: mergeReason.trim() || `Merged cluster #${detail.cluster.id} into #${targetId}`,
      });
      setNotice({
        tone: 'ok',
        text: `Merged cluster #${detail.cluster.id} into #${targetId} (${res.moved_item_ids.length} item${res.moved_item_ids.length === 1 ? '' : 's'} locked, ${res.links_moved} link${res.links_moved === 1 ? '' : 's'} preserved).`,
      });
      setSelectedClusterId(targetId);
      await loadWorkspace();
      await loadClusterDetail(targetId);
      onDataChanged();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleRunClustering() {
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await api.runDiscoveryClustering('Manual trigger of deterministic clustering pass');
      setNotice({
        tone: 'ok',
        text: `Clustering complete: ${res.moved_count} moved, ${res.locked_skipped} locked item${res.locked_skipped === 1 ? '' : 's'} skipped.`,
      });
      await loadWorkspace();
      if (selectedClusterId) {
        await loadClusterDetail(selectedClusterId);
      }
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function submitAllowlistFeed() {
    setBusyAction(true);
    setNotice(null);
    const isYoutube = feedKind === 'youtube_api' || feedKind === 'youtube_atom';
    const isX = feedKind === 'x_api';
    const parsedPoll = Number.parseInt(feedPollInterval, 10);
    const parsedMax = Number.parseInt(feedMaxResults, 10);
    const parsedLimit = Number.parseInt(feedRequestLimit, 10);
    try {
      await api.addDiscoverySource({
        name: feedName,
        feed_url: isYoutube || isX ? undefined : feedUrl,
        channel_ref: isYoutube ? feedUrl : undefined,
        x_handle: isX ? feedUrl : undefined,
        feed_kind: feedKind,
        publisher_name: feedPublisher,
        default_category: feedCategory,
        language: feedLanguage,
        attribution_license: feedLicense,
        poll_interval_seconds: Number.isFinite(parsedPoll) ? parsedPoll : undefined,
        max_results: Number.isFinite(parsedMax) ? parsedMax : undefined,
        request_limit: Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined,
        api_key: (isYoutube || isX) && feedApiKey.trim() ? feedApiKey.trim() : undefined,
        enabled: true,
        reason: feedReason,
      });
      setFeedName('');
      setFeedUrl('');
      setFeedPublisher('');
      setFeedLicense('');
      setFeedApiKey('');
      setPendingAllowlistSubmit(false);
      setNotice({
        tone: 'ok',
        text: isX
          ? 'Official X account saved (excluded from AI training/summarization).'
          : isYoutube
            ? 'YouTube channel saved and ready for Discovery ingestion.'
            : 'Allowlisted RSS/Atom source saved cleanly.',
      });
      await loadWorkspace();
    } catch (err) {
      if (isStepUpRequiredError(err)) {
        setPendingAllowlistSubmit(true);
        setStepUpOpen(true);
      } else {
        setNotice({ tone: 'error', text: formatApiError(err) });
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAddSourceSubmit(e: FormEvent) {
    e.preventDefault();
    await submitAllowlistFeed();
  }

  async function openSourceDetail(sourceId: number) {
    setSourceDetailOpen(true);
    setSourceDetailLoading(true);
    setEditSrcApiKey('');
    setEditSrcClearSecret(false);
    try {
      const [det, runsRes] = await Promise.all([
        api.getDiscoverySourceDetail(sourceId),
        api.getDiscoverySourceRuns(sourceId, 50).catch(() => ({ source_id: sourceId, items: [] })),
      ]);
      setSourceDetail(det);
      setSourceRunsHistory(runsRes.items.length > 0 ? runsRes.items : det.runs ?? []);
      const cfg = det.config || {};
      setEditSrcName(det.name || '');
      setEditSrcAddress(String(cfg.channel_input || cfg.handle || cfg.feed_url || ''));
      setEditSrcPublisher(String(cfg.publisher_name || ''));
      setEditSrcCategory(String(cfg.default_category || 'Economy'));
      setEditSrcLang((String(cfg.language || 'en') as 'en' | 'fr' | 'rw') || 'en');
      setEditSrcLicense(String(cfg.attribution_license || ''));
      setEditSrcPoll(String(cfg.poll_interval_seconds ?? det.schedule_seconds ?? 1800));
      setEditSrcMaxResults(String(cfg.max_results ?? 10));
      setEditSrcLimit(String(det.request_limit ?? 120));
      setEditSrcReplies(Boolean(cfg.include_replies));
      setEditSrcRetweets(Boolean(cfg.include_retweets));
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
      setSourceDetailOpen(false);
    } finally {
      setSourceDetailLoading(false);
    }
  }

  async function handleSaveSourceEdit(e: FormEvent) {
    e.preventDefault();
    if (!sourceDetail) return;
    setBusyAction(true);
    setNotice(null);
    const cfg = sourceDetail.config || {};
    const fKind = String(cfg.feed_kind || 'news_rss');
    const isYoutube = (sourceDetail.source_key || '').startsWith('youtube_data_api') || fKind === 'youtube_api';
    const isX = (sourceDetail.source_key || '').startsWith('x_api') || fKind === 'x_api';
    const parsedPoll = Number.parseInt(editSrcPoll, 10);
    const parsedMax = Number.parseInt(editSrcMaxResults, 10);
    const parsedLimit = Number.parseInt(editSrcLimit, 10);
    try {
      await api.updateDiscoverySource(sourceDetail.id, {
        name: editSrcName.trim(),
        feed_url: !isYoutube && !isX ? editSrcAddress.trim() : undefined,
        channel_ref: isYoutube ? editSrcAddress.trim() : undefined,
        x_handle: isX ? editSrcAddress.trim() : undefined,
        publisher_name: editSrcPublisher.trim(),
        default_category: editSrcCategory,
        language: editSrcLang,
        attribution_license: editSrcLicense.trim(),
        poll_interval_seconds: Number.isFinite(parsedPoll) ? parsedPoll : undefined,
        max_results: Number.isFinite(parsedMax) ? parsedMax : undefined,
        request_limit: Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined,
        api_key: editSrcApiKey.trim() || undefined,
        clear_secret: editSrcClearSecret,
        include_replies: isX ? editSrcReplies : undefined,
        include_retweets: isX ? editSrcRetweets : undefined,
        reason: editSrcReason.trim() || 'Update Discovery source settings',
      });
      setNotice({ tone: 'ok', text: `Saved settings for ${editSrcName.trim()}.` });
      await Promise.all([loadWorkspace(), openSourceDetail(sourceDetail.id)]);
    } catch (err) {
      if (isStepUpRequiredError(err)) {
        setStepUpOpen(true);
      } else {
        setNotice({ tone: 'error', text: formatApiError(err) });
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleArchiveOrRestoreSource(src: DiscoverySourceRow) {
    setBusyAction(true);
    setNotice(null);
    try {
      if (src.archived) {
        await api.restoreDiscoverySource(src.id, false, `Restore Discovery source ${src.name}`);
        setNotice({ tone: 'ok', text: `Restored "${src.name}" (remains paused until enabled).` });
      } else {
        await api.archiveDiscoverySource(src.id, `Archive Discovery source ${src.name}`);
        setNotice({ tone: 'warn', text: `Archived "${src.name}" and stopped its scheduled jobs.` });
      }
      await loadWorkspace();
    } catch (err) {
      if (isStepUpRequiredError(err)) {
        setStepUpOpen(true);
      } else {
        setNotice({ tone: 'error', text: formatApiError(err) });
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function openDeleteSourcePreview(src: DiscoverySourceRow) {
    setDeletePreviewOpen(true);
    setDeletePreviewLoading(true);
    setDeletePreview(null);
    try {
      const preview = await api.previewDeleteDiscoverySource(src.id);
      setDeletePreview(preview);
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
      setDeletePreviewOpen(false);
    } finally {
      setDeletePreviewLoading(false);
    }
  }

  async function handleConfirmDeleteSource(e: FormEvent) {
    e.preventDefault();
    if (!deletePreview) return;
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await api.deleteDiscoverySource(
        deletePreview.id,
        deleteReason.trim() || 'Delete Discovery feed source'
      );
      setDeletePreviewOpen(false);
      setDeletePreview(null);
      setSourceDetailOpen(false);
      setNotice({
        tone: 'warn',
        text: `Deleted source #${res.id} (${res.sync_jobs_deleted} job(s), ${res.deleted_items_count} item(s) removed; ${res.preserved_items_count} market/activity-linked item(s) preserved).`,
      });
      await loadWorkspace();
    } catch (err) {
      if (isStepUpRequiredError(err)) {
        setStepUpOpen(true);
      } else {
        setNotice({ tone: 'error', text: formatApiError(err) });
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleWithdrawOrRestoreItems(itemIds: number[], action: 'withdraw' | 'restore') {
    if (itemIds.length === 0) return;
    setBusyAction(true);
    setNotice(null);
    const reason =
      withdrawReason.trim() ||
      (action === 'withdraw' ? 'Withdrawn by editorial operator' : 'Restored by editorial operator');
    try {
      if (action === 'withdraw') {
        const res = await api.withdrawDiscoveryItems(itemIds, reason);
        setNotice({
          tone: 'warn',
          text: `Withdrew ${res.withdrawn_item_ids.length} item(s) from Today feed, Watch & Search (will not be re-published on refresh).`,
        });
      } else {
        const res = await api.restoreDiscoveryItems(itemIds, reason);
        const clusterMoves = (res.restored_clusters ?? []).map(
          (c) => `Story #${c.id} moved to ${c.bucket}`
        );
        const moveSuffix =
          clusterMoves.length > 0
            ? ` ${clusterMoves.join('; ')}.`
            : res.restored_cluster_ids.length > 0
              ? ` Restored ${res.restored_cluster_ids.length} story cluster(s): #${res.restored_cluster_ids.join(', #')}.`
              : '';
        setNotice({
          tone: 'ok',
          text: `Restored ${res.restored_item_ids.length} item(s).${moveSuffix}`,
        });
      }
      setSelectedItemIds(new Set());
      await loadWorkspace();
      if (selectedClusterId) {
        await loadClusterDetail(selectedClusterId);
      }
      onDataChanged();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleTestSource(sourceId: number) {
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await api.testDiscoverySource(sourceId);
      if (!res.ok) {
        setNotice({
          tone: 'warn',
          text: res.detail ?? 'API credential is not configured in backend environment.',
        });
      } else if (res.username) {
        setNotice({
          tone: 'ok',
          text: `X API verified: @${res.username} (${res.user_id ?? ''}) · since_id: ${res.since_id ?? 'initial'}.`,
        });
      } else if (res.channel_id) {
        setNotice({
          tone: 'ok',
          text: `YouTube API verified: ${res.channel_title ?? res.channel_id} (${res.channel_id}) · Uploads ${res.uploads_playlist_id ?? ''} · ${res.sample_video_count ?? 0} uploads visible.`,
        });
      } else {
        setNotice({
          tone: 'ok',
          text: `Source check passed (${res.feed_url ?? 'robots.txt allowed'}).`,
        });
      }
      await loadWorkspace();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
      await loadWorkspace();
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSyncXDeletions() {
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await api.syncXDeletions();
      setNotice({
        tone: res.deleted_count > 0 ? 'warn' : 'ok',
        text: `X deletion sync complete: checked ${res.checked} active post${res.checked === 1 ? '' : 's'}, retracted ${res.deleted_count} deleted/suspended, billed $${res.billed_usd.toFixed(3)}.`,
      });
      await loadWorkspace();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleSourceEnabled(src: DiscoverySourceRow) {
    setBusyAction(true);
    setNotice(null);
    try {
      await api.updateDiscoverySource(src.id, {
        enabled: !src.enabled,
        reason: `${src.enabled ? 'Pause' : 'Enable'} Discovery source ${src.name}`,
      });
      setNotice({
        tone: 'info',
        text: `${src.name} ${src.enabled ? 'paused' : 'enabled'}.`,
      });
      await loadWorkspace();
    } catch (err) {
      if (isStepUpRequiredError(err)) {
        setStepUpOpen(true);
      } else {
        setNotice({ tone: 'error', text: formatApiError(err) });
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleIngestSource(sourceId: number) {
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await api.runDiscoverySourceIngest(sourceId);
      const reqInfo = typeof res.requests_used === 'number' ? `, ${res.requests_used} API calls` : '';
      setNotice({
        tone: 'ok',
        text: `Ingest complete: ${res.items_seen} seen, ${res.items_created} created, ${res.items_deduped} deduped${reqInfo}.`,
      });
      await loadWorkspace();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleSnapshotSubmit(e: FormEvent) {
    e.preventDefault();
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await api.ingestDiscoveryPreview({
        feed_url: snapFeedUrl,
        feed_kind: snapKind,
        publisher_name: snapPublisher,
        default_category: snapCategory,
        language: snapLang,
        attribution_license: snapLicense,
        xml_payload: snapXml,
        is_test_data: true,
      });
      setSnapshotOpen(false);
      setSnapXml('');
      setNotice({
        tone: 'ok',
        text: `Snapshot ingested cleanly: ${res.items_created} new story clusters created (${res.items_deduped} deduped).`,
      });
      await loadWorkspace();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  // ---- Stage 7: Easy Pluggable AI / LLM Handlers ----
  function handleSelectAiProvider(providerId: string) {
    setAiProvider(providerId);
    setAiTestResult(null);
    const spec = aiConfigData?.providers.find((p) => p.id === providerId);
    if (spec) {
      setAiBaseUrl(spec.default_base_url || '');
      const hasCurrentModel = spec.default_models.some((m) => m.id === aiModel);
      if (!hasCurrentModel && spec.default_models[0]) {
        setAiModel(spec.default_models[0].id);
      }
    }
  }

  async function handleTestAiConnection() {
    setAiBusy('test');
    setNotice(null);
    setAiTestResult(null);
    try {
      const res = await api.testDiscoveryAiConfig({
        provider: aiProvider,
        model: aiModel.trim(),
        base_url: aiBaseUrl.trim() || undefined,
        api_key: aiApiKeyInput.trim() || undefined,
      });
      setAiTestResult(res);
      setNotice({
        tone: 'ok',
        text: `Connected to ${res.provider}/${res.model} in ${res.latency_ms}ms.`,
      });
      const aiRes = await api.getDiscoveryAiConfig();
      setAiConfigData(aiRes);
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setAiBusy('none');
    }
  }

  async function handleSaveAiConfig(e: FormEvent) {
    e.preventDefault();
    setAiBusy('save');
    setNotice(null);
    const parsedCap = Number.parseFloat(aiMonthlyCap);
    try {
      await api.saveDiscoveryAiConfig({
        provider: aiProvider,
        model: aiModel.trim(),
        base_url: aiBaseUrl.trim() || undefined,
        api_key: aiApiKeyInput.trim() || undefined,
        clear_api_key: aiClearKey,
        enabled: aiEnabled,
        monthly_cap_usd: Number.isFinite(parsedCap) ? parsedCap : 10,
      });
      setAiApiKeyInput('');
      setAiClearKey(false);
      setNotice({
        tone: 'ok',
        text: `Saved AI provider configuration (${aiProvider} / ${aiModel.trim()}).`,
      });
      await loadWorkspace();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setAiBusy('none');
    }
  }

  async function handleRunRwBenchmark() {
    setAiBusy('benchmark');
    setNotice(null);
    try {
      const report = await api.runDiscoveryAiBenchmarkRw(aiBenchmarkLimit);
      setAiBenchmark(report);
      setNotice({
        tone: report.pass_rate_pct >= 80 ? 'ok' : 'warn',
        text: `Kinyarwanda evaluation finished: ${report.valid_json_count}/${report.items_evaluated} valid (${report.pass_rate_pct.toFixed(1)}%), avg ${report.avg_latency_ms}ms.`,
      });
      await loadWorkspace();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setAiBusy('none');
    }
  }

  async function handleAiDraftCluster() {
    if (!detail) return;
    setAiBusy('draft');
    setBusyAction(true);
    setNotice(null);
    try {
      const queued = await api.runDiscoveryAiDraft(detail.cluster.id);
      const jobsRes = await api.getDiscoveryClusterAiJobs(detail.cluster.id).catch(() => null);
      if (jobsRes) setAiJobs(jobsRes.jobs);
      setNotice({
        tone: 'info',
        text: queued.deduplicated
          ? `AI draft is already ${queued.status} as job #${queued.job_id}. Status updates automatically.`
          : `AI draft queued as background job #${queued.job_id} (${queued.provider ?? ''}/${queued.model ?? ''}).`,
      });
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setAiBusy('none');
      setBusyAction(false);
    }
  }

  async function handleAiConflictCheck() {
    if (!detail) return;
    setAiBusy('conflict');
    setBusyAction(true);
    setNotice(null);
    try {
      const queued = await api.runDiscoveryAiConflictCheck(detail.cluster.id);
      const jobsRes = await api.getDiscoveryClusterAiJobs(detail.cluster.id).catch(() => null);
      if (jobsRes) setAiJobs(jobsRes.jobs);
      setNotice({
        tone: 'info',
        text: queued.deduplicated
          ? `AI conflict check is already ${queued.status} as job #${queued.job_id}. Status updates automatically.`
          : `AI conflict check queued as background job #${queued.job_id} (${queued.provider ?? ''}/${queued.model ?? ''}).`,
      });
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setAiBusy('none');
      setBusyAction(false);
    }
  }

  const bucketCountMap: Record<QueueBucket, number> = {
    needs_review: overview?.counts.needs_review ?? 0,
    conflicts: overview?.counts.conflicts ?? 0,
    watch_candidates: overview?.counts.watch_candidates ?? 0,
    approved: overview?.counts.approved ?? 0,
    retracted: overview?.counts.retracted ?? 0,
    rejected: overview?.counts.rejected ?? 0,
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Discovery Desk"
        subtitle="Manual editorial review, trilingual briefs, copyright-safe source provenance, Watch queue curation, and allowlisted RSS/Atom feeds."
        actions={
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            disabled={loading}
            className="h-8 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {/* Sub-navigation + Stage 2 AI/X Posture Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {DISCOVERY_TABS.map((tab) => {
            const active = tab.section === activeSection;
            return (
              <button
                key={tab.path}
                type="button"
                onClick={() => onNavigate(tab.path)}
                className={`h-8 px-3 rounded-[6px] text-[12px] cursor-pointer cc-transition ${
                  active ? 'cc-tab-active' : 'cc-tab-idle'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[12px] text-[var(--cc-muted)]">
          <button
            type="button"
            onClick={() => onNavigate('/control/discovery/ai')}
            className="inline-flex items-center gap-1.5 hover:text-[var(--cc-ink)] cursor-pointer"
            title="Configure AI provider, model, and API key"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
            <span>{overview?.ai_posture.status_label ?? 'AI off — manual review active'}</span>
          </button>
          <span className="cc-mono">
            AI spend: ${(overview?.ai_posture.monthly_spend_usd ?? 0).toFixed(2)} / $
            {(overview?.ai_posture.monthly_cap_usd ?? 10).toFixed(2)}
          </span>
          <span>X API: {overview?.x_posture.status_label ?? 'Awaiting budget approval (Stage 4)'}</span>
          <span className="cc-mono">
            X spend: ${(overview?.x_posture.monthly_spend_usd ?? 0).toFixed(2)} / $
            {(overview?.x_posture.monthly_cap_usd ?? 12).toFixed(2)}
          </span>
          <span className="cc-mono">
            YouTube API: {overview?.youtube_posture?.api_key_configured ? 'Configured (backend env)' : 'Key unset'}
          </span>
          <span className="cc-mono">
            News RSS: {overview?.source_caps.news_rss_configured ?? 0} /{' '}
            {overview?.source_caps.news_rss_limit ?? 3}
          </span>
        </div>
      </div>

      {notice && <StatusBanner tone={notice.tone}>{notice.text}</StatusBanner>}

      {activeSection === 'ai' ? (
        (() => {
          const providers = aiConfigData?.providers ?? [];
          const activeSpec = providers.find((p) => p.id === aiProvider) ?? providers[0];
          const presetModels = activeSpec?.default_models ?? [];
          const isPresetModel = presetModels.some((m) => m.id === aiModel);
          const posture = aiConfigData?.config ?? overview?.ai_posture;

          return (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              {/* Left Column: Simple Provider / Model / Key Configuration */}
              <div className="xl:col-span-7 space-y-4">
                <div className="cc-card p-4 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[var(--cc-border)]">
                    <div>
                      <h2 className="text-[14px] font-bold text-[var(--cc-ink)] inline-flex items-center gap-1.5">
                        <Bot className="h-4 w-4 text-[var(--cc-primary)]" />
                        LLM Provider &amp; Model Configuration
                      </h2>
                      <p className="text-[12px] text-[var(--cc-muted)] mt-0.5">
                        Select any provider, pick or enter a model slug, paste your API key, and test connection. Keys are encrypted server-side and never sent back to the browser.
                      </p>
                    </div>
                    <div className="text-right space-y-0.5">
                      <div
                        className={`text-[12px] font-semibold ${
                          posture?.ai_enabled ? 'text-[var(--cc-ok)]' : 'text-[var(--cc-muted)]'
                        }`}
                      >
                        {posture?.status_label ?? 'AI off — manual review active'}
                      </div>
                      <div className="text-[11px] cc-mono text-[var(--cc-subtle)]">
                        {posture?.has_api_key
                          ? posture.api_key_source === 'ui'
                            ? `Saved UI key: ${posture.api_key_masked ?? 'configured'}`
                            : `Env key: ${posture.api_key_masked ?? 'configured'}`
                          : 'No API key saved'}
                      </div>
                    </div>
                  </div>

                  {posture?.budget_exhausted && (
                    <StatusBanner tone="warn">
                      Monthly AI spend cap (${Number(posture.monthly_cap_usd ?? 10).toFixed(2)}) reached — AI kill-switch active and manual editorial review continues unaffected.
                    </StatusBanner>
                  )}

                  {!canAllowlist && (
                    <StatusBanner tone="info">
                      Viewing in read-only mode. Updating LLM keys or switching providers requires System Operator, Platform Admin, or Owner permissions.
                    </StatusBanner>
                  )}

                  <form onSubmit={handleSaveAiConfig} className="space-y-4">
                    {/* 1. Provider Selection */}
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-semibold text-[var(--cc-ink)]">
                        1. Choose LLM Provider
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {(providers.length > 0
                          ? providers
                          : [
                              {
                                id: 'nvidia',
                                label: 'NVIDIA NIM',
                                tagline: 'Free & open weights via integrate.api.nvidia.com',
                                default_base_url: 'https://integrate.api.nvidia.com/v1',
                                allow_custom_base_url: true,
                                key_placeholder: 'nvapi-...',
                                default_models: [],
                              },
                            ]
                        ).map((prov) => {
                          const selected = aiProvider === prov.id;
                          return (
                            <button
                              key={prov.id}
                              type="button"
                              disabled={!canAllowlist || aiBusy !== 'none'}
                              onClick={() => handleSelectAiProvider(prov.id)}
                              className={`text-left p-2.5 rounded-[6px] border cc-transition cursor-pointer disabled:opacity-60 ${
                                selected
                                  ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)]'
                                  : 'border-[var(--cc-border)] hover:bg-[var(--cc-surface-hover)]'
                              }`}
                            >
                              <div className="text-[12px] font-semibold text-[var(--cc-ink)]">
                                {prov.label}
                              </div>
                              <div className="text-[11px] text-[var(--cc-muted)] truncate mt-0.5">
                                {prov.tagline ?? prov.default_base_url}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 2. Model Picker & Custom Slug */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-[var(--cc-ink)]">
                          2. Preset Model
                        </span>
                        <select
                          aria-label="Preset LLM model"
                          disabled={!canAllowlist || aiBusy !== 'none'}
                          value={isPresetModel ? aiModel : '__custom__'}
                          onChange={(e) => {
                            if (e.target.value !== '__custom__') {
                              setAiModel(e.target.value);
                            }
                          }}
                          className="w-full h-9 px-2.5 cc-input text-[12px]"
                        >
                          {presetModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                          <option value="__custom__">Custom model slug…</option>
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-[var(--cc-ink)]">
                          Model ID / Slug
                        </span>
                        <input
                          type="text"
                          required
                          disabled={!canAllowlist || aiBusy !== 'none'}
                          value={aiModel}
                          onChange={(e) => setAiModel(e.target.value)}
                          placeholder="e.g. meta/llama-3.1-8b-instruct"
                          className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                        />
                      </label>
                    </div>

                    {/* 3. API Key */}
                    <div className="space-y-1.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-[var(--cc-ink)] inline-flex items-center gap-1.5">
                          <KeyRound className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                          3. API Key ({activeSpec?.label ?? aiProvider})
                        </span>
                        <input
                          type="password"
                          autoComplete="off"
                          disabled={!canAllowlist || aiBusy !== 'none'}
                          value={aiApiKeyInput}
                          onChange={(e) => setAiApiKeyInput(e.target.value)}
                          placeholder={
                            posture?.has_api_key
                              ? 'Key saved — leave blank to keep current key, or paste a new key'
                              : activeSpec?.key_placeholder ?? 'Paste provider API key'
                          }
                          className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                        />
                      </label>
                      {canAllowlist && posture?.api_key_source === 'ui' && (
                        <label className="inline-flex items-center gap-2 text-[11px] text-[var(--cc-muted)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={aiClearKey}
                            onChange={(e) => setAiClearKey(e.target.checked)}
                          />
                          Remove saved UI API key
                        </label>
                      )}
                    </div>

                    {/* 4. Endpoint URL, Monthly Cap, and Toggle */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <label className="block space-y-1 sm:col-span-2">
                        <span className="text-[11px] font-semibold text-[var(--cc-ink)]">
                          API Base URL (HTTPS)
                        </span>
                        <input
                          type="url"
                          disabled={
                            !canAllowlist ||
                            aiBusy !== 'none' ||
                            activeSpec?.allow_custom_base_url === false
                          }
                          value={aiBaseUrl}
                          onChange={(e) => setAiBaseUrl(e.target.value)}
                          placeholder="https://integrate.api.nvidia.com/v1"
                          className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono disabled:opacity-70"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-[var(--cc-ink)]">
                          Monthly Cap ($ USD)
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          step={0.5}
                          disabled={!canAllowlist || aiBusy !== 'none'}
                          value={aiMonthlyCap}
                          onChange={(e) => setAiMonthlyCap(e.target.value)}
                          className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[var(--cc-ink)] cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canAllowlist || aiBusy !== 'none'}
                          checked={aiEnabled}
                          onChange={(e) => setAiEnabled(e.target.checked)}
                        />
                        Enable AI assistance for Discovery editors
                      </label>

                      {canAllowlist && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={aiBusy !== 'none'}
                            onClick={() => void handleTestAiConnection()}
                            className="h-8.5 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Play className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                            {aiBusy === 'test' ? 'Testing…' : 'Test Connection'}
                          </button>
                          <button
                            type="submit"
                            disabled={aiBusy !== 'none'}
                            className="h-8.5 px-4 cc-btn-primary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {aiBusy === 'save' ? 'Saving…' : 'Save AI Configuration'}
                          </button>
                        </div>
                      )}
                    </div>
                  </form>

                  {aiTestResult && (
                    <div className="cc-card-subtle p-3 space-y-1 text-[12px]">
                      <div className="font-semibold text-[var(--cc-ok)]">
                        Connection verified · {aiTestResult.provider} / {aiTestResult.model} ·{' '}
                        <span className="cc-mono">{aiTestResult.latency_ms}ms</span>
                      </div>
                      <div className="text-[11px] text-[var(--cc-muted)] cc-mono">
                        Reply: {JSON.stringify(aiTestResult.reply)} ·{' '}
                        {aiTestResult.input_tokens} in / {aiTestResult.output_tokens} out tokens · $
                        {aiTestResult.estimated_usd.toFixed(6)}
                      </div>
                    </div>
                  )}

                  <div className="cc-card-subtle p-3 text-[11px] text-[var(--cc-muted)] space-y-1">
                    <div className="font-semibold text-[var(--cc-ink)]">
                      Editorial Safety Guardrails (Enforced Server-Side)
                    </div>
                    <div>
                      • AI only drafts titles, summaries (<span className="font-medium">Summary assisted · Source verified</span>), suggested links (<span className="cc-mono">status=suggested</span>), and conflict checks.
                    </div>
                    <div>
                      • AI cannot publish stories, approve links, create/open/modify/settle markets, or inspect X API posts (<span className="cc-mono">x_post</span> strictly excluded).
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column: Kinyarwanda Evaluation, Usage Ledger & Agent Jobs */}
              <div className="xl:col-span-5 space-y-4">
                <div className="cc-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[13px] font-bold text-[var(--cc-ink)]">
                        Kinyarwanda Quality Gate
                      </h3>
                      <p className="text-[11px] text-[var(--cc-muted)]">
                        Evaluates ingested RSS/Official/YouTube items (excludes X posts) and checks Kinyarwanda coherence before turning on background AI drafts.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Benchmark sample count"
                      value={aiBenchmarkLimit}
                      onChange={(e) => setAiBenchmarkLimit(Number(e.target.value))}
                      className="h-8 px-2 cc-input text-[12px]"
                    >
                      <option value={10}>10 items</option>
                      <option value={25}>25 items</option>
                      <option value={50}>50 items (full gate)</option>
                    </select>
                    {canReview && (
                      <button
                        type="button"
                        disabled={aiBusy !== 'none' || !posture?.ai_enabled}
                        onClick={() => void handleRunRwBenchmark()}
                        className="h-8 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Activity className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                        {aiBusy === 'benchmark'
                          ? 'Running evaluation…'
                          : `Evaluate ${aiBenchmarkLimit} Items (Kinyarwanda)`}
                      </button>
                    )}
                  </div>

                  {aiBenchmark ? (
                    <div className="space-y-2.5 pt-1">
                      <div className="grid grid-cols-3 gap-2 text-center cc-card-subtle p-2.5">
                        <div>
                          <div className="text-[10px] text-[var(--cc-subtle)] uppercase">Valid RW</div>
                          <div className="text-[14px] font-bold cc-mono text-[var(--cc-ink)]">
                            {aiBenchmark.valid_json_count}/{aiBenchmark.items_evaluated} (
                            {aiBenchmark.pass_rate_pct.toFixed(0)}%)
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--cc-subtle)] uppercase">Avg latency</div>
                          <div className="text-[14px] font-bold cc-mono text-[var(--cc-ink)]">
                            {aiBenchmark.avg_latency_ms}ms
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--cc-subtle)] uppercase">Cost</div>
                          <div className="text-[14px] font-bold cc-mono text-[var(--cc-ink)]">
                            ${aiBenchmark.estimated_usd.toFixed(4)}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5 max-h-60 overflow-y-auto">
                        {aiBenchmark.samples.slice(0, 12).map((s) => (
                          <div key={s.item_id} className="cc-card-subtle p-2 text-[11px] space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--cc-ink)] truncate">
                                Item #{s.item_id}
                              </span>
                              <span className={s.valid_json ? 'text-[var(--cc-ok)] font-semibold' : 'text-[var(--cc-critical)] font-semibold'}>
                                {s.valid_json ? 'VALID' : 'CHECK'} · {s.latency_ms}ms
                              </span>
                            </div>
                            <div className="text-[var(--cc-subtle)] truncate">EN: {s.source_title}</div>
                            <div className="text-[var(--cc-ink)]">RW: {s.title_rw}</div>
                            <div className="text-[var(--cc-muted)]">{s.summary_rw}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-[var(--cc-muted)]">
                      No benchmark recorded yet. Save an active provider key and run the Kinyarwanda check above.
                    </div>
                  )}
                </div>

                {/* Usage Ledger & Agent Jobs */}
                <div className="cc-card p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[13px] font-bold text-[var(--cc-ink)]">
                      Monthly Spend &amp; Token Usage
                    </h3>
                    <span className="text-[11px] cc-mono text-[var(--cc-muted)]">
                      ${Number(posture?.monthly_spend_usd ?? 0).toFixed(4)} / $
                      {Number(posture?.monthly_cap_usd ?? 10).toFixed(2)}
                    </span>
                  </div>
                  {(aiConfigData?.recent_usage.length ?? 0) === 0 ? (
                    <div className="text-[11px] text-[var(--cc-muted)]">
                      No LLM calls recorded yet.
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {aiConfigData?.recent_usage.map((u) => (
                        <div
                          key={u.id}
                          className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-[var(--cc-border)] last:border-0"
                        >
                          <span className="cc-mono text-[var(--cc-ink)] truncate">
                            {u.service} · {u.model_or_endpoint}
                          </span>
                          <span className="cc-mono text-[var(--cc-muted)] shrink-0">
                            {u.input_tokens_or_units}+{u.output_tokens} tok · ${u.estimated_usd.toFixed(5)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {(aiConfigData?.recent_jobs.length ?? 0) > 0 && (
                    <div className="pt-2 border-t border-[var(--cc-border)] space-y-1">
                      <div className="text-[11px] font-bold text-[var(--cc-ink)]">
                        Recent Background AI Jobs
                      </div>
                      <div className="space-y-1 max-h-32 overflow-y-auto">
                        {aiConfigData?.recent_jobs.map((job) => (
                          <div key={job.id} className="flex items-center justify-between gap-2 text-[11px] text-[var(--cc-muted)]">
                            <span className="cc-mono">
                              #{job.id} {job.job_type}
                            </span>
                            <span className={statusTextTone(job.status)}>{job.status}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()
      ) : activeSection === 'watch-queue' ? (
        <div className="cc-card overflow-hidden">
          <div className="px-4 py-3 cc-card-header flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">
                Finite Watch Queue ({watchItems.length})
              </h2>
              <p className="text-[12px] text-[var(--cc-muted)]">
                Curated YouTube uploads displayed in the official IFrame Player without auto-looping or infinite scroll.
              </p>
            </div>
            <span className="text-[11px] cc-mono text-[var(--cc-subtle)]">
              End state: &ldquo;You&apos;re all caught up&rdquo;
            </span>
          </div>

          {watchItems.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[var(--cc-muted)]">
              No active YouTube items are queued yet. Select any YouTube candidate in the Editorial queue to add it.
            </div>
          ) : (
            <div className="divide-y divide-[var(--cc-border)]">
              {watchItems.map((item, idx) => (
                <div
                  key={item.id}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[var(--cc-surface-hover)]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="cc-mono text-[12px] text-[var(--cc-subtle)] w-6 text-right shrink-0">
                      {idx + 1}.
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[var(--cc-ink)] truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-[var(--cc-muted)] flex flex-wrap items-center gap-1.5">
                        <span>{item.publisher_name}</span>
                        <span>·</span>
                        <span className="cc-mono">{item.batch_date} CAT</span>
                        <span>·</span>
                        <span className={statusTextTone(item.status)}>{humanizeStatus(item.status)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={item.canonical_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-7 px-2.5 cc-btn-secondary text-[11px] inline-flex items-center gap-1"
                    >
                      YouTube
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    {canReview && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={async () => {
                          setBusyAction(true);
                          try {
                            await api.removeDiscoveryWatchQueue(item.id);
                            setNotice({ tone: 'info', text: `Removed Watch item #${item.id}.` });
                            await loadWorkspace();
                          } catch (err) {
                            setNotice({ tone: 'error', text: formatApiError(err) });
                          } finally {
                            setBusyAction(false);
                          }
                        }}
                        className="h-7 px-2.5 cc-btn-secondary text-[11px] text-[var(--cc-critical)] cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
              <div className="px-4 py-4 cc-card-subtle text-center">
                <div className="text-[13px] font-semibold text-[var(--cc-ink)]">
                  You&apos;re all caught up
                </div>
                <div className="text-[11px] text-[var(--cc-muted)] mt-0.5">
                  Finite daily Watch batch ends here — zero infinite recommendations.
                </div>
              </div>
            </div>
          )}
        </div>
      ) : activeSection === 'feeds' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-7 cc-card overflow-hidden">
            <div className="px-4 py-3 cc-card-header flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">
                  Allowlisted RSS, Official, YouTube &amp; X API Feeds
                </h2>
                <p className="text-[12px] text-[var(--cc-muted)]">
                  RSS/Atom respects robots.txt; YouTube uses Data API v3; X uses official pay-per-use API v2 with since_id cursoring, deletion sync, and strict AI exclusion.
                </p>
              </div>
              {canReview && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleSyncXDeletions()}
                    className="h-8 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Sync X Deletions
                  </button>
                  <button
                    type="button"
                    onClick={() => setSnapshotOpen(true)}
                    className="h-8 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Ingest Snapshot (Manual/Test)
                  </button>
                </div>
              )}
            </div>

            {duplicateGroups.length > 0 && (
              <div className="px-4 py-2.5 bg-[var(--cc-warning-bg,rgba(234,179,8,0.1))] border-b border-[var(--cc-border)] text-[12px] text-[var(--cc-warning)] flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Duplicate addresses detected:</span>{' '}
                  {duplicateGroups
                    .map((g) => `${g.canonical_address || g.address_key || 'unknown address'} (#${g.source_ids.join(', #')})`)
                    .join(' · ')}.
                  Nothing is deleted automatically — review, archive, or delete redundant sources below.
                </div>
              </div>
            )}

            {sources.length === 0 ? (
              <div className="p-8 text-center text-[13px] text-[var(--cc-muted)]">
                No Discovery RSS, YouTube, or X channels configured yet. Add an allowlisted feed or ingest a verified snapshot.
              </div>
            ) : (
              <div className="divide-y divide-[var(--cc-border)]">
                {sources.map((src) => {
                  const cfg = src.config || {};
                  const fKind = String(cfg.feed_kind || 'news_rss');
                  const pub = String(cfg.publisher_name || src.name);
                  const lang = String(cfg.language || 'en').toUpperCase();
                  const fUrl = String(cfg.channel_input || cfg.feed_url || '');
                  const resolvedCh = String(cfg.resolved_channel_id || '');
                  const pollSecs = Number(src.schedule_seconds ?? cfg.poll_interval_seconds ?? 0);
                  const lic = String(cfg.attribution_license || '');
                  const isManual = src.schedule_mode === 'manual' || pollSecs === 0;
                  const dupIds = src.duplicate_of_ids ?? [];
                  return (
                    <div
                      key={src.id}
                      className={`px-4 py-3 flex flex-wrap items-start justify-between gap-3 ${
                        src.archived ? 'opacity-65 bg-[var(--cc-surface-subtle)]' : ''
                      }`}
                    >
                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold text-[var(--cc-ink)]">
                            #{src.id} {src.name}
                          </span>
                          <span className={`text-[11px] font-medium ${statusTextTone(src.health)}`}>
                            {humanizeStatus(src.health)}
                          </span>
                          {src.archived ? (
                            <span className="text-[10px] font-semibold text-[var(--cc-warning)]">Archived</span>
                          ) : !src.enabled ? (
                            <span className="text-[10px] font-medium text-[var(--cc-muted)]">Paused</span>
                          ) : null}
                          {isManual && (
                            <span className="text-[10px] font-semibold text-[var(--cc-subtle)] cc-mono">Manual</span>
                          )}
                          {dupIds.length > 0 && (
                            <span className="text-[10px] font-semibold text-[var(--cc-warning)] inline-flex items-center gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              Duplicate of #{dupIds.join(', #')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--cc-muted)] flex flex-wrap items-center gap-1.5">
                          <span>{fKind}</span>
                          <span>·</span>
                          <span>{pub}</span>
                          <span>·</span>
                          <span>{lang}</span>
                          <span>·</span>
                          <span className="cc-mono">
                            {isManual ? 'Manual only' : `Poll ${Math.max(1, Math.round(pollSecs / 60))}m`}
                          </span>
                          {typeof src.request_limit === 'number' && src.request_limit > 0 && (
                            <>
                              <span>·</span>
                              <span className="cc-mono">
                                Quota {src.requests_used_today ?? 0}/{src.request_limit}
                              </span>
                            </>
                          )}
                          {lic && (
                            <>
                              <span>·</span>
                              <span className="text-[var(--cc-primary)] font-medium">{lic}</span>
                            </>
                          )}
                          <span>·</span>
                          <span className="cc-mono">Last run: {formatShortEpoch(src.last_success)}</span>
                          {src.next_run && !src.archived && src.enabled && !isManual && (
                            <>
                              <span>·</span>
                              <span className="cc-mono">Next: {formatShortEpoch(src.next_run)}</span>
                            </>
                          )}
                          {src.backoff_until && (
                            <>
                              <span>·</span>
                              <span className="cc-mono text-[var(--cc-warning)]">
                                Backoff until {formatShortEpoch(src.backoff_until)}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="text-[11px] cc-mono text-[var(--cc-subtle)] truncate max-w-[540px]">
                          {fUrl}
                          {resolvedCh && !fUrl.includes(resolvedCh) ? ` (${resolvedCh})` : ''}
                          {fKind === 'x_api' && cfg.since_id ? ` · since_id ${String(cfg.since_id)}` : ''}
                          {Boolean(cfg.has_custom_secret) ? ' · Custom API key saved' : ''}
                          {fKind === 'x_api' ? ' · No AI training' : ''}
                        </div>
                        {src.last_error && (
                          <div className="text-[11px] text-[var(--cc-critical)]">{src.last_error}</div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void openSourceDetail(src.id)}
                          className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Details / Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleTestSource(src.id)}
                          className="h-8 px-2.5 cc-btn-secondary text-[12px] cursor-pointer disabled:opacity-50"
                        >
                          Test
                        </button>
                        {canAllowlist && !src.archived && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleToggleSourceEnabled(src)}
                            className="h-8 px-2.5 cc-btn-secondary text-[12px] cursor-pointer disabled:opacity-50"
                          >
                            {src.enabled ? 'Pause' : 'Resume'}
                          </button>
                        )}
                        {canReview && !src.archived && (
                          <button
                            type="button"
                            disabled={busyAction || !src.enabled}
                            onClick={() => void handleIngestSource(src.id)}
                            className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-50 cursor-pointer"
                          >
                            Refresh now
                          </button>
                        )}
                        {canAllowlist && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleArchiveOrRestoreSource(src)}
                            className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {src.archived ? (
                              <>
                                <Undo2 className="h-3 w-3" />
                                Restore
                              </>
                            ) : (
                              <>
                                <Archive className="h-3 w-3" />
                                Archive
                              </>
                            )}
                          </button>
                        )}
                        {canAllowlist && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void openDeleteSourcePreview(src)}
                            className="h-8 px-2.5 cc-btn-secondary text-[12px] text-[var(--cc-critical)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="xl:col-span-5 cc-card p-4 space-y-3">
            <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Add Allowlisted Feed / Channel</h2>
            {!canAllowlist ? (
              <StatusBanner tone="info">
                Adding allowlisted feeds requires System Operator, Platform Admin, or Owner approval with TOTP confirmation.
              </StatusBanner>
            ) : (
              <form onSubmit={handleAddSourceSubmit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">Source label</span>
                    <input
                      type="text"
                      required
                      value={feedName}
                      onChange={(e) => setFeedName(e.target.value)}
                      placeholder={
                        feedKind === 'x_api'
                          ? 'e.g. BNR Official'
                          : feedKind === 'youtube_api'
                            ? 'e.g. Isango Star'
                            : 'e.g. NISR Statistics Releases'
                      }
                      className="w-full h-8.5 px-2.5 cc-input text-[12px]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">Feed kind</span>
                    <select
                      value={feedKind}
                      onChange={(e) =>
                        setFeedKind(
                          e.target.value as
                            | 'news_rss'
                            | 'official_rss'
                            | 'youtube_api'
                            | 'youtube_atom'
                            | 'x_api'
                        )
                      }
                      className="w-full h-8.5 px-2 cc-input text-[12px]"
                    >
                      <option value="news_rss">News RSS (max 3 in V1)</option>
                      <option value="official_rss">Official Source (NISR / BNR)</option>
                      <option value="youtube_api">YouTube Data API v3 (URL, @handle, or UC...)</option>
                      <option value="youtube_atom">YouTube Channel (Legacy Atom -&gt; API)</option>
                      <option value="x_api">X (Twitter) API v2 (@handle or x.com URL)</option>
                    </select>
                  </label>
                </div>

                {feedKind === 'x_api' ? (
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">
                      Official X @handle, profile URL, or numeric user ID
                    </span>
                    <input
                      type="text"
                      required
                      value={feedUrl}
                      onChange={(e) => setFeedUrl(e.target.value)}
                      placeholder="@CentralBankRw or https://x.com/CentralBankRw"
                      className="w-full h-8.5 px-2.5 cc-input text-[12px] cc-mono"
                    />
                  </label>
                ) : feedKind === 'youtube_api' || feedKind === 'youtube_atom' ? (
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">
                      YouTube Channel URL, @handle, or Channel ID
                    </span>
                    <input
                      type="text"
                      required
                      value={feedUrl}
                      onChange={(e) => setFeedUrl(e.target.value)}
                      placeholder="https://www.youtube.com/@IsangoStar or UCt6xcbKhUohgLai1kTIfxyA"
                      className="w-full h-8.5 px-2.5 cc-input text-[12px] cc-mono"
                    />
                  </label>
                ) : (
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">HTTPS Feed URL</span>
                    <input
                      type="url"
                      required
                      value={feedUrl}
                      onChange={(e) => setFeedUrl(e.target.value)}
                      placeholder="https://statistics.gov.rw/rss.xml"
                      className="w-full h-8.5 px-2.5 cc-input text-[12px] cc-mono"
                    />
                  </label>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">
                      {feedKind === 'youtube_api' || feedKind === 'youtube_atom' || feedKind === 'x_api'
                        ? 'Publisher (optional)'
                        : 'Publisher'}
                    </span>
                    <input
                      type="text"
                      required={
                        feedKind !== 'youtube_api' &&
                        feedKind !== 'youtube_atom' &&
                        feedKind !== 'x_api'
                      }
                      value={feedPublisher}
                      onChange={(e) => setFeedPublisher(e.target.value)}
                      placeholder={
                        feedKind === 'x_api'
                          ? 'Auto from X'
                          : feedKind === 'youtube_api'
                            ? 'Auto from YouTube'
                            : 'NISR'
                      }
                      className="w-full h-8.5 px-2.5 cc-input text-[12px]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">Category</span>
                    <select
                      value={feedCategory}
                      onChange={(e) => setFeedCategory(e.target.value)}
                      className="w-full h-8.5 px-2 cc-input text-[12px]"
                    >
                      {EXCHANGE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">Language</span>
                    <select
                      value={feedLanguage}
                      onChange={(e) => setFeedLanguage(e.target.value as 'en' | 'fr' | 'rw')}
                      className="w-full h-8.5 px-2 cc-input text-[12px]"
                    >
                      <option value="en">EN</option>
                      <option value="fr">FR</option>
                      <option value="rw">RW</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">
                      Poll interval sec (0 = Manual)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={86400}
                      step={60}
                      value={feedPollInterval}
                      onChange={(e) => setFeedPollInterval(e.target.value)}
                      className="w-full h-8.5 px-2.5 cc-input text-[12px] cc-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">
                      {feedKind === 'x_api' ? 'Max posts / poll' : 'Max items / poll'}
                    </span>
                    <input
                      type="number"
                      min={feedKind === 'x_api' ? 5 : 1}
                      max={feedKind === 'x_api' ? 100 : 50}
                      value={feedMaxResults}
                      onChange={(e) => setFeedMaxResults(e.target.value)}
                      className="w-full h-8.5 px-2.5 cc-input text-[12px] cc-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">
                      Daily request limit
                    </span>
                    <input
                      type="number"
                      min={1}
                      value={feedRequestLimit}
                      onChange={(e) => setFeedRequestLimit(e.target.value)}
                      className="w-full h-8.5 px-2.5 cc-input text-[12px] cc-mono"
                    />
                  </label>
                </div>

                {(feedKind === 'youtube_api' || feedKind === 'youtube_atom' || feedKind === 'x_api') && (
                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[var(--cc-muted)]">
                      {feedKind === 'x_api' ? 'Custom X Bearer Token (optional)' : 'Custom YouTube API Key (optional)'}
                    </span>
                    <input
                      type="password"
                      value={feedApiKey}
                      onChange={(e) => setFeedApiKey(e.target.value)}
                      placeholder="Leave blank to use .env server key"
                      className="w-full h-8.5 px-2.5 cc-input text-[12px] cc-mono"
                    />
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--cc-muted)]">Attribution / License</span>
                  <input
                    type="text"
                    value={feedLicense}
                    onChange={(e) => setFeedLicense(e.target.value)}
                    placeholder="Official YouTube Data API v3 / CC BY 4.0"
                    className="w-full h-8.5 px-2.5 cc-input text-[12px]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[var(--cc-muted)]">Audit reason</span>
                  <input
                    type="text"
                    required
                    value={feedReason}
                    onChange={(e) => setFeedReason(e.target.value)}
                    className="w-full h-8.5 px-2.5 cc-input text-[12px]"
                  />
                </label>

                <button
                  type="submit"
                  disabled={busyAction}
                  className="h-8.5 px-3.5 cc-btn-primary text-[12px] cursor-pointer disabled:opacity-50"
                >
                  Save allowlisted feed
                </button>
              </form>
            )}
          </div>
        </div>
      ) : (
        /* Editorial Queue: 3-Pane Split Inspector */
        <div className="space-y-3">
          {/* Bucket Filters */}
          <div className="cc-card p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {QUEUE_BUCKETS.map((b) => {
                const active = bucket === b.id;
                const count = bucketCountMap[b.id];
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBucket(b.id)}
                    className={`h-8 px-2.5 rounded-[6px] text-[12px] inline-flex items-center gap-1.5 cursor-pointer cc-transition ${
                      active ? 'cc-tab-active' : 'cc-tab-idle'
                    }`}
                  >
                    <span>{b.label}</span>
                    <span className="cc-mono text-[11px] opacity-80">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by format"
                value={itemTypeFilter}
                onChange={(e) => setItemTypeFilter(e.target.value)}
                className="h-8 px-2 cc-input text-[12px]"
              >
                <option value="">All formats</option>
                <option value="article">Articles</option>
                <option value="official_data">Official Data</option>
                <option value="youtube_video">YouTube</option>
              </select>
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-8 px-2 cc-input text-[12px]"
              >
                <option value="">All categories</option>
                <option value="Uncategorised">Uncategorised</option>
                {EXCHANGE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter headlines or publisher…"
                className="h-8 px-2.5 cc-input text-[12px] w-48"
              />
              {canReview && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleRunClustering()}
                  className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <GitMerge className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                  Re-run clustering
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            {/* Left Pane — Queue */}
            <div className="xl:col-span-4 cc-card overflow-hidden">
              <div className="px-4 py-2.5 cc-card-header flex items-center justify-between">
                <span className="text-[12px] font-bold text-[var(--cc-ink)]">
                  Queue ({queueItems.length})
                </span>
                <span className="text-[11px] text-[var(--cc-subtle)]">{overview?.counts.entities ?? 0} entities</span>
              </div>

              {queueItems.length === 0 ? (
                <div className="p-6 text-center text-[12px] text-[var(--cc-muted)]">
                  No clusters in this bucket. Ingest an RSS, Official, or YouTube Atom feed to begin editorial review.
                </div>
              ) : (
                <div className="divide-y divide-[var(--cc-border)] max-h-[720px] overflow-y-auto">
                  {queueItems.map((item) => {
                    const selected = selectedClusterId === item.id;
                    const lead = item.lead_item;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedClusterId(item.id)}
                        className={`w-full text-left px-4 py-3 cursor-pointer cc-transition ${
                          selected
                            ? 'bg-[var(--cc-accent-bg)] border-l-2 border-l-[var(--cc-primary)]'
                            : 'hover:bg-[var(--cc-surface-hover)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--cc-muted)]">
                          <span>
                            {itemTypeLabel(lead?.item_type)} · {lead?.publisher_name ?? 'Editorial'} ·{' '}
                            {(lead?.language ?? 'en').toUpperCase()}
                          </span>
                          <span className={`font-semibold ${statusTextTone(item.status)}`}>
                            {humanizeStatus(item.status)}
                          </span>
                        </div>
                        <div className="mt-1 text-[13px] font-semibold text-[var(--cc-ink)] line-clamp-2">
                          {item.title_en}
                        </div>
                        <div className="mt-1.5 text-[11px] text-[var(--cc-subtle)] flex flex-wrap items-center gap-1.5 cc-tabular">
                          <span>{item.category}</span>
                          {Boolean(item.category_lock) && (
                            <span className="font-semibold text-[var(--cc-warning)]">Locked</span>
                          )}
                          <span>·</span>
                          <span>{formatShortEpoch(item.last_updated_at)}</span>
                          <span>·</span>
                          <span>{item.source_count} sources</span>
                          {Number(item.withdrawn_count ?? 0) > 0 && (
                            <>
                              <span>·</span>
                              <span className="text-[var(--cc-warning)] font-medium">
                                {item.withdrawn_count} withdrawn
                              </span>
                            </>
                          )}
                          <span>·</span>
                          <span>{item.links.length} links</span>
                          {item.summary_origin === 'ai_assisted' && (
                            <>
                              <span>·</span>
                              <span className="text-[var(--cc-primary)] font-medium">
                                Summary assisted · Source verified
                              </span>
                            </>
                          )}
                          {item.watch_queue_item && (
                            <>
                              <span>·</span>
                              <span className="text-[var(--cc-primary)] font-medium">Watch queued</span>
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Center Pane — Evidence & Provenance */}
            <div className="xl:col-span-4 cc-card overflow-hidden">
              <div className="px-4 py-2.5 cc-card-header flex items-center justify-between">
                <span className="text-[12px] font-bold text-[var(--cc-ink)]">
                  Evidence &amp; Provenance
                </span>
                {detail && (
                  <span className="cc-mono text-[11px] text-[var(--cc-subtle)]">
                    Cluster #{detail.cluster.id}
                  </span>
                )}
              </div>

              {!detail ? (
                <div className="p-6 text-center text-[12px] text-[var(--cc-muted)]">
                  Select a cluster from the queue to inspect canonical outbound links, attributed excerpts, and SHA-256 archived digests.
                </div>
              ) : (
                <div className="p-4 space-y-4">
                  {canReview && detail.items.length > 0 && (
                    <div className="cc-card-subtle px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--cc-muted)]">
                        <input
                          type="checkbox"
                          checked={
                            detail.items.length > 0 &&
                            detail.items.every((ci) => selectedItemIds.has(ci.id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedItemIds(new Set(detail.items.map((ci) => ci.id)));
                            } else {
                              setSelectedItemIds(new Set());
                            }
                          }}
                        />
                        Select all ({detail.items.length})
                      </label>
                      {selectedItemIds.size > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() =>
                              void handleWithdrawOrRestoreItems(Array.from(selectedItemIds), 'withdraw')
                            }
                            className="h-7 px-2.5 cc-btn-danger text-[11px] cursor-pointer disabled:opacity-50"
                          >
                            Withdraw selected ({selectedItemIds.size})
                          </button>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() =>
                              void handleWithdrawOrRestoreItems(Array.from(selectedItemIds), 'restore')
                            }
                            className="h-7 px-2.5 cc-btn-secondary text-[11px] cursor-pointer disabled:opacity-50"
                          >
                            Restore selected ({selectedItemIds.size})
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {detail.items.map((ci) => {
                    const thumbBroken = Boolean(brokenThumbs[ci.id]);
                    const isWithdrawn = Boolean(ci.withdrawn);
                    return (
                      <div
                        key={ci.id}
                        className={`cc-card-subtle p-3.5 space-y-2.5 ${isWithdrawn ? 'opacity-70' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 text-[11px] text-[var(--cc-muted)]">
                            {canReview && (
                              <input
                                type="checkbox"
                                checked={selectedItemIds.has(ci.id)}
                                onChange={() =>
                                  setSelectedItemIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(ci.id)) next.delete(ci.id);
                                    else next.add(ci.id);
                                    return next;
                                  })
                                }
                                aria-label={`Select item #${ci.id}`}
                              />
                            )}
                            <span>
                              {itemTypeLabel(ci.item_type)} · {ci.publisher_name} ·{' '}
                              {ci.language.toUpperCase()}
                              {ci.is_test_data ? ' · Test fixture' : ''}
                              {isWithdrawn ? ' · Withdrawn' : ''}
                            </span>
                          </div>
                          <a
                            href={ci.canonical_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] font-semibold text-[var(--cc-primary)] inline-flex items-center gap-1 shrink-0 hover:underline"
                          >
                            Read source
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>

                        <div className="text-[13px] font-semibold text-[var(--cc-ink)]">{ci.title}</div>

                        {ci.item_type === 'youtube_video' && (
                          <div className="overflow-hidden rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface)]">
                            {ci.thumbnail_url && !thumbBroken ? (
                              <img
                                src={ci.thumbnail_url}
                                alt={ci.title}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setBrokenThumbs((prev) => ({ ...prev, [ci.id]: true }))
                                }
                                className="w-full h-36 object-cover"
                              />
                            ) : (
                              <div className="w-full h-28 flex flex-col items-center justify-center text-[var(--cc-muted)] gap-1">
                                <Film className="h-5 w-5" />
                                <span className="text-[11px]">
                                  Official YouTube video ID: {ci.external_id ?? 'N/A'}
                                </span>
                              </div>
                            )}
                          </div>
                        )}

                        <p className="text-[12px] text-[var(--cc-muted)] leading-relaxed">
                          {ci.excerpt || 'No excerpt text supplied by feed.'}
                        </p>

                        <div className="pt-2 border-t border-[var(--cc-border)] space-y-1 text-[11px] text-[var(--cc-subtle)]">
                          <div>Attribution: {ci.attribution_text}</div>
                          <div className="cc-mono">
                            Archived evidence · SHA-256:{' '}
                            {ci.payload_sha256 ? `${ci.payload_sha256.slice(0, 16)}…` : 'Manual snapshot'}
                          </div>
                          <div>Published: {formatShortEpoch(ci.published_at)}</div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {ci.cluster_lock === 1 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cc-primary)]">
                              <Lock className="h-3 w-3" />
                              Locked (cluster_lock=1)
                            </span>
                          )}
                          {canReview && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleToggleItemLock(ci.id, ci.cluster_lock === 1)}
                              className="h-7 px-2.5 cc-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              {ci.cluster_lock === 1 ? (
                                <>
                                  <Unlock className="h-3 w-3" />
                                  Unlock
                                </>
                              ) : (
                                <>
                                  <Lock className="h-3 w-3" />
                                  Lock
                                </>
                              )}
                            </button>
                          )}
                          {canReview && detail.items.length >= 2 && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleSplitItem(ci.id, ci.title)}
                              className="h-7 px-2.5 cc-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Scissors className="h-3 w-3" />
                              Split to new story
                            </button>
                          )}
                          {ci.item_type === 'youtube_video' && canReview && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() =>
                                void handleToggleWatchQueue(ci.id, ci.watch_queue_item?.id)
                              }
                              className="h-7 px-2.5 cc-btn-secondary text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Film className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                              {ci.watch_queue_item ? 'Remove from Watch Queue' : 'Add to Watch Queue'}
                            </button>
                          )}
                          {canReview && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() =>
                                void handleWithdrawOrRestoreItems([ci.id], isWithdrawn ? 'restore' : 'withdraw')
                              }
                              className={`h-7 px-2.5 text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                isWithdrawn ? 'cc-btn-secondary' : 'cc-btn-danger'
                              }`}
                            >
                              {isWithdrawn ? 'Restore item' : 'Withdraw'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Pane — Summary, Soft Links & Actions */}
            <div className="xl:col-span-4 cc-card overflow-hidden">
              <div className="px-4 py-2.5 cc-card-header flex items-center justify-between">
                <span className="text-[12px] font-bold text-[var(--cc-ink)]">
                  Summary, Soft Links &amp; Decision
                </span>
                {detail && (
                  <span className={`text-[11px] font-semibold ${statusTextTone(detail.cluster.status)}`}>
                    {humanizeStatus(detail.cluster.status)}
                  </span>
                )}
              </div>

              {!detail ? (
                <div className="p-6 text-center text-[12px] text-[var(--cc-muted)]">
                  Select a story cluster to edit trilingual briefs, review soft links, or publish/retract.
                </div>
              ) : (
                <div className="p-4 space-y-4">
                  {/* Trilingual Brief Form */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-[11px] font-semibold text-[var(--cc-ink)]">
                          Category &amp; Trilingual Brief
                        </label>
                        {detail.cluster.summary_origin === 'ai_assisted' && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--cc-accent-bg)] text-[var(--cc-primary)]">
                            Summary assisted · Source verified
                          </span>
                        )}
                      </div>
                      {canReview && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleSaveBrief(true)}
                          className="text-[11px] text-[var(--cc-muted)] hover:text-[var(--cc-ink)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Revert to verbatim excerpt
                        </button>
                      )}
                    </div>

                    {canReview && (
                      <div className="cc-card-subtle p-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyAction || aiBusy !== 'none' || Boolean(activeDraftJob) || !overview?.ai_posture.ai_enabled}
                            onClick={() => void handleAiDraftCluster()}
                            className="h-7 px-2.5 cc-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Sparkles className="h-3 w-3 text-[var(--cc-primary)]" />
                            {aiBusy === 'draft' || activeDraftJob
                              ? activeDraftJob?.status === 'running'
                                ? `Drafting (#${activeDraftJob.job_id})…`
                                : activeDraftJob
                                ? `Draft queued (#${activeDraftJob.job_id})…`
                                : 'Queueing draft…'
                              : 'Draft EN/FR/RW + Links (AI)'}
                          </button>
                          <button
                            type="button"
                            disabled={busyAction || aiBusy !== 'none' || Boolean(activeConflictJob) || !overview?.ai_posture.ai_enabled}
                            onClick={() => void handleAiConflictCheck()}
                            className="h-7 px-2.5 cc-btn-secondary text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <ShieldAlert className="h-3 w-3 text-[var(--cc-warning)]" />
                            {aiBusy === 'conflict' || activeConflictJob
                              ? activeConflictJob?.status === 'running'
                                ? `Checking (#${activeConflictJob.job_id})…`
                                : activeConflictJob
                                ? `Check queued (#${activeConflictJob.job_id})…`
                                : 'Queueing check…'
                              : 'AI Conflict Check'}
                          </button>
                        </div>
                        {aiJobs.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 pt-1 text-[10px] text-[var(--cc-muted)]">
                            {aiJobs.slice(0, 3).map((j) => (
                              <span
                                key={j.job_id}
                                title={j.error ?? `${j.provider ?? ''}/${j.model ?? ''}`}
                                className={
                                  j.status === 'failed'
                                    ? 'text-[var(--cc-danger)] font-semibold'
                                    : j.status === 'completed'
                                    ? 'text-[var(--cc-ok)] font-medium'
                                    : 'text-[var(--cc-warning)] font-medium'
                                }
                              >
                                {j.job_type === 'conflict_check' ? 'Conflict' : 'Draft'} #{j.job_id}:{' '}
                                {j.status === 'pending'
                                  ? 'Queued'
                                  : j.status === 'running'
                                  ? 'Running'
                                  : j.status === 'completed'
                                  ? 'Completed'
                                  : `Failed${j.error ? ` (${j.error.slice(0, 60)})` : ''}`}
                              </span>
                            ))}
                          </div>
                        )}
                        {!overview?.ai_posture.ai_enabled && (
                          <div className="text-[10px] text-[var(--cc-muted)] flex flex-wrap items-center gap-1.5">
                            <span>AI off — configure a model &amp; key to enable AI drafts.</span>
                            <button
                              type="button"
                              onClick={() => onNavigate('/control/discovery/ai')}
                              className="text-[var(--cc-primary)] font-semibold hover:underline cursor-pointer"
                            >
                              Open AI &amp; LLM setup
                            </button>
                          </div>
                        )}
                        {aiConflictResult && (
                          <div className="text-[11px] pt-1 border-t border-[var(--cc-border)] space-y-0.5">
                            <div
                              className={
                                aiConflictResult.conflict_detected
                                  ? 'text-[var(--cc-warning)] font-semibold'
                                  : 'text-[var(--cc-ok)] font-semibold'
                              }
                            >
                              {aiConflictResult.summary} ({Math.round(aiConflictResult.confidence * 100)}%)
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="space-y-1">
                      <select
                        value={editCategory}
                        disabled={!canReview}
                        onChange={(e) => setEditCategory(e.target.value)}
                        className="w-full h-8 px-2 cc-input text-[12px]"
                      >
                        <option value="Uncategorised">Uncategorised</option>
                        {EXCHANGE_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      {Boolean(detail?.cluster.category_lock) && (
                        <p className="text-[11px] font-medium text-[var(--cc-muted)]">
                          Category locked by editor — AI drafts will keep this value.
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <input
                        type="text"
                        disabled={!canReview}
                        value={titleEn}
                        onChange={(e) => setTitleEn(e.target.value)}
                        placeholder="Headline (EN)"
                        className="w-full h-8 px-2.5 cc-input text-[12px]"
                      />
                      <textarea
                        rows={2}
                        disabled={!canReview}
                        value={summaryEn}
                        onChange={(e) => setSummaryEn(e.target.value)}
                        placeholder="Summary (EN)"
                        className="w-full p-2 cc-input text-[12px]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <input
                          type="text"
                          disabled={!canReview}
                          value={titleFr}
                          onChange={(e) => setTitleFr(e.target.value)}
                          placeholder="Titre (FR)"
                          className="w-full h-8 px-2 cc-input text-[11px]"
                        />
                        <textarea
                          rows={2}
                          disabled={!canReview}
                          value={summaryFr}
                          onChange={(e) => setSummaryFr(e.target.value)}
                          placeholder="Résumé (FR)"
                          className="w-full p-2 cc-input text-[11px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <input
                          type="text"
                          disabled={!canReview}
                          value={titleRw}
                          onChange={(e) => setTitleRw(e.target.value)}
                          placeholder="Umutwe (RW)"
                          className="w-full h-8 px-2 cc-input text-[11px]"
                        />
                        <textarea
                          rows={2}
                          disabled={!canReview}
                          value={summaryRw}
                          onChange={(e) => setSummaryRw(e.target.value)}
                          placeholder="Incamake (RW)"
                          className="w-full p-2 cc-input text-[11px]"
                        />
                      </div>
                    </div>

                    {canReview && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleSaveBrief(false)}
                        className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
                      >
                        Save brief
                      </button>
                    )}
                  </div>

                  {/* Soft Links */}
                  <div className="pt-3 border-t border-[var(--cc-border)] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold text-[var(--cc-ink)] inline-flex items-center gap-1.5">
                        <Link2 className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                        Soft Links ({detail.links.length})
                      </span>
                      <span className="text-[11px] text-[var(--cc-subtle)]">
                        Prediction Card shows only while approved &amp; market is open
                      </span>
                    </div>

                    {detail.links.length === 0 ? (
                      <div className="text-[11px] text-[var(--cc-muted)]">
                        No soft links attached yet.
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {detail.links.map((lk) => (
                          <div
                            key={lk.id}
                            className="cc-card-subtle px-2.5 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-[12px] font-medium text-[var(--cc-ink)] truncate">
                                {lk.target_label ?? `${lk.target_type} #${lk.target_id}`}
                              </div>
                              <div className="text-[11px] text-[var(--cc-muted)]">
                                {lk.link_kind} · {lk.origin} ·{' '}
                                <span className={statusTextTone(lk.status)}>{lk.status}</span>
                              </div>
                            </div>
                            {canReview && lk.status !== 'approved' && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => void handleSoftLinkDecision(lk.id, 'approve')}
                                  className="h-6.5 px-2 cc-btn-primary text-[11px] cursor-pointer"
                                >
                                  Approve link
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => void handleSoftLinkDecision(lk.id, 'reject')}
                                  className="h-6.5 px-2 cc-btn-secondary text-[11px] cursor-pointer"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {canReview && (
                      <form onSubmit={handleCreateSoftLink} className="grid grid-cols-12 gap-1.5 pt-1">
                        <select
                          aria-label="Soft link target type"
                          value={linkTargetType}
                          onChange={(e) => setLinkTargetType(e.target.value as 'entity' | 'market')}
                          className="col-span-4 h-8 px-1.5 cc-input text-[11px]"
                        >
                          <option value="entity">Entity</option>
                          <option value="market">Market</option>
                        </select>
                        <select
                          aria-label="Soft link target"
                          value={linkTargetId}
                          onChange={(e) => setLinkTargetId(e.target.value)}
                          className="col-span-5 h-8 px-1.5 cc-input text-[11px]"
                        >
                          {linkTargetType === 'entity'
                            ? entities.map((en) => (
                                <option key={en.id} value={en.id}>
                                  {en.name_en} ({en.entity_type})
                                </option>
                              ))
                            : markets.map((mk) => (
                                <option key={mk.id} value={mk.id}>
                                  #{mk.id} {mk.title} ({mk.status})
                                </option>
                              ))}
                        </select>
                        <button
                          type="submit"
                          disabled={busyAction || !linkTargetId}
                          className="col-span-3 h-8 px-2 cc-btn-secondary text-[11px] cursor-pointer"
                        >
                          Add link
                        </button>
                      </form>
                    )}
                  </div>

                  {/* Publish / Hold / Reject / Escalate */}
                  {canReview && (
                    <div className="pt-3 border-t border-[var(--cc-border)] space-y-2">
                      <input
                        type="text"
                        value={decisionReason}
                        onChange={(e) => setDecisionReason(e.target.value)}
                        placeholder="Audit reason for publish / reject / retract…"
                        className="w-full h-8 px-2.5 cc-input text-[12px]"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleClusterDecision('approve_publish')}
                          className="h-8 px-3 cc-btn-primary text-[12px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve &amp; Publish
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleClusterDecision('hold')}
                          className="h-8 px-2.5 cc-btn-secondary text-[12px] cursor-pointer"
                        >
                          Hold
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleClusterDecision('reject')}
                          className="h-8 px-2.5 cc-btn-secondary text-[12px] text-[var(--cc-critical)] cursor-pointer"
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleClusterDecision('retract')}
                          className="h-8 px-2.5 cc-btn-danger text-[12px] cursor-pointer"
                        >
                          Retract
                        </button>
                      </div>

                      {canEscalate && (
                        <button
                          type="button"
                          onClick={() => {
                            setEscalateTitle(detail.cluster.title_en);
                            setEscalateCategory(detail.cluster.category || 'Economy');
                            setEscalateNotes(detail.cluster.summary_en || '');
                            setEscalateOpen(true);
                          }}
                          className="h-8 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ShieldAlert className="h-3.5 w-3.5 text-[var(--cc-warning)]" />
                          Escalate Market Opportunity
                        </button>
                      )}
                    </div>
                  )}

                  {/* Stage 5: Merge into another story */}
                  {canReview && (
                    <div className="pt-3 border-t border-[var(--cc-border)] space-y-2">
                      <div className="text-[12px] font-bold text-[var(--cc-ink)] inline-flex items-center gap-1.5">
                        <GitMerge className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                        Merge into another story
                      </div>
                      {mergeCandidates.length === 0 ? (
                        <div className="text-[11px] text-[var(--cc-muted)]">
                          No other active clusters within ±7 days to merge into.
                        </div>
                      ) : (
                        <form onSubmit={handleMergeCluster} className="space-y-1.5">
                          <select
                            aria-label="Merge target cluster"
                            value={mergeTargetId}
                            onChange={(e) => setMergeTargetId(e.target.value)}
                            className="w-full h-8 px-2 cc-input text-[11px]"
                          >
                            {mergeCandidates.map((cand) => (
                              <option key={cand.id} value={cand.id}>
                                #{cand.id} {cand.title_en} ({cand.category} · score {cand.score.toFixed(2)}
                                {cand.period_conflict ? ' · period conflict' : ''})
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={mergeReason}
                            onChange={(e) => setMergeReason(e.target.value)}
                            placeholder="Audit reason for merge…"
                            className="w-full h-8 px-2.5 cc-input text-[11px]"
                          />
                          <button
                            type="submit"
                            disabled={busyAction || !mergeTargetId}
                            className="h-8 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <GitMerge className="h-3.5 w-3.5" />
                            Merge cluster
                          </button>
                        </form>
                      )}
                    </div>
                  )}

                  {/* Revision History */}
                  <div className="pt-3 border-t border-[var(--cc-border)] space-y-1.5">
                    <div className="text-[11px] font-bold text-[var(--cc-ink)]">
                      Revision History ({detail.revisions.length})
                    </div>
                    <div className="space-y-1 max-h-40 overflow-y-auto">
                      {detail.revisions.map((rev) => (
                        <div key={rev.id} className="text-[11px] text-[var(--cc-muted)]">
                          <span className="font-semibold text-[var(--cc-ink)]">{rev.action}</span> ·{' '}
                          <span>{rev.actor_name ?? rev.actor_type}</span> ·{' '}
                          <span className="cc-mono">{formatShortEpoch(rev.created_at)}</span>
                          {rev.reason ? ` — ${rev.reason}` : ''}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Escalate Market Opportunity Modal */}
      <ModalShell
        open={escalateOpen}
        title="Escalate Market Opportunity"
        onClose={() => setEscalateOpen(false)}
      >
        <form onSubmit={handleEscalateSubmit} className="space-y-3">
          <p className="text-[12px] text-[var(--cc-muted)]">
            Sends a suggestion to Market Operations for evaluation. Editorial Operators never create or open markets directly.
          </p>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[var(--cc-muted)]">Proposed Market Question</span>
            <input
              type="text"
              required
              value={escalateTitle}
              onChange={(e) => setEscalateTitle(e.target.value)}
              className="w-full h-8.5 px-2.5 cc-input text-[12px]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[var(--cc-muted)]">Category</span>
            <select
              value={escalateCategory}
              onChange={(e) => setEscalateCategory(e.target.value)}
              className="w-full h-8.5 px-2 cc-input text-[12px]"
            >
              {EXCHANGE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[var(--cc-muted)]">Resolution context</span>
            <textarea
              rows={3}
              value={escalateNotes}
              onChange={(e) => setEscalateNotes(e.target.value)}
              className="w-full p-2.5 cc-input text-[12px]"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEscalateOpen(false)}
              className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyAction}
              className="h-8 px-3.5 cc-btn-primary text-[12px] cursor-pointer"
            >
              Send to Market Operations
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Manual XML Snapshot Modal */}
      <ModalShell
        open={snapshotOpen}
        title="Ingest XML Snapshot (Manual / Test)"
        maxWidthClass="max-w-[600px]"
        onClose={() => setSnapshotOpen(false)}
      >
        <form onSubmit={handleSnapshotSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--cc-muted)]">Feed kind</span>
              <select
                value={snapKind}
                onChange={(e) => setSnapKind(e.target.value as 'news_rss' | 'official_rss' | 'youtube_atom')}
                className="w-full h-8.5 px-2 cc-input text-[12px]"
              >
                <option value="official_rss">Official Source (NISR / BNR)</option>
                <option value="news_rss">News RSS</option>
                <option value="youtube_atom">YouTube Channel Atom</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--cc-muted)]">Publisher</span>
              <input
                type="text"
                required
                value={snapPublisher}
                onChange={(e) => setSnapPublisher(e.target.value)}
                className="w-full h-8.5 px-2.5 cc-input text-[12px]"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-[11px] font-medium text-[var(--cc-muted)]">Canonical HTTPS feed URL</span>
              <input
                type="url"
                required
                value={snapFeedUrl}
                onChange={(e) => setSnapFeedUrl(e.target.value)}
                className="w-full h-8.5 px-2.5 cc-input text-[12px] cc-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--cc-muted)]">Category</span>
              <select
                value={snapCategory}
                onChange={(e) => setSnapCategory(e.target.value)}
                className="w-full h-8.5 px-2 cc-input text-[12px]"
              >
                {EXCHANGE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--cc-muted)]">Language</span>
              <select
                value={snapLang}
                onChange={(e) => setSnapLang(e.target.value as 'en' | 'fr' | 'rw')}
                className="w-full h-8.5 px-2 cc-input text-[12px]"
              >
                <option value="en">EN</option>
                <option value="fr">FR</option>
                <option value="rw">RW</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--cc-muted)]">Attribution / License</span>
              <input
                type="text"
                value={snapLicense}
                onChange={(e) => setSnapLicense(e.target.value)}
                className="w-full h-8.5 px-2.5 cc-input text-[12px]"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[var(--cc-muted)]">RSS 2.0 / Atom XML Snapshot</span>
            <textarea
              rows={6}
              required
              value={snapXml}
              onChange={(e) => setSnapXml(e.target.value)}
              placeholder="<rss version='2.0'><channel>...</channel></rss>"
              className="w-full p-2.5 cc-input text-[11px] cc-mono"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSnapshotOpen(false)}
              className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyAction}
              className="h-8 px-3.5 cc-btn-primary text-[12px] cursor-pointer"
            >
              Ingest XML Snapshot
            </button>
          </div>
        </form>
      </ModalShell>

      <StepUpModal
        open={stepUpOpen}
        api={api}
        actionLabel="modifying an allowlisted Discovery feed"
        onClose={() => {
          setStepUpOpen(false);
          setPendingAllowlistSubmit(false);
        }}
        onVerified={(res) => {
          setStepUpOpen(false);
          if (onAdminUpdated) {
            onAdminUpdated({
              ...admin,
              step_up_valid: true,
              step_up_expires_at: res.step_up_expires_at,
            });
          }
          if (pendingAllowlistSubmit) {
            void submitAllowlistFeed();
          }
        }}
      />

      {/* Source Details, Masked Config, Run History & Full Edit Modal */}
      <ModalShell
        open={sourceDetailOpen}
        title={sourceDetail ? `Source #${sourceDetail.id} — ${sourceDetail.name}` : 'Source details'}
        maxWidthClass="max-w-[780px]"
        onClose={() => setSourceDetailOpen(false)}
      >
        {sourceDetailLoading || !sourceDetail ? (
          <div className="p-6 text-center text-[12px] text-[var(--cc-muted)]">Loading source details…</div>
        ) : (
          <div className="space-y-4 text-[12px]">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 cc-card-subtle p-3">
              <div>
                <div className="text-[10px] text-[var(--cc-subtle)] uppercase">Health</div>
                <div className={`font-semibold ${statusTextTone(sourceDetail.health)}`}>
                  {humanizeStatus(sourceDetail.health)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--cc-subtle)] uppercase">Schedule</div>
                <div className="cc-mono text-[var(--cc-ink)]">
                  {sourceDetail.schedule_mode === 'manual'
                    ? 'Manual'
                    : sourceDetail.schedule_seconds
                      ? `${Math.max(1, Math.round(sourceDetail.schedule_seconds / 60))}m`
                      : 'Scheduled'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--cc-subtle)] uppercase">Last success</div>
                <div className="cc-mono text-[var(--cc-ink)]">{formatShortEpoch(sourceDetail.last_success)}</div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--cc-subtle)] uppercase">Next run</div>
                <div className="cc-mono text-[var(--cc-ink)]">
                  {sourceDetail.next_run ? formatShortEpoch(sourceDetail.next_run) : '—'}
                </div>
              </div>
            </div>

            {sourceDetail.last_error && (
              <StatusBanner tone="error">{sourceDetail.last_error}</StatusBanner>
            )}
            {sourceDetail.backoff_until && (
              <StatusBanner tone="warn">
                Error backoff active until {formatShortEpoch(sourceDetail.backoff_until)}.
              </StatusBanner>
            )}

            <form onSubmit={handleSaveSourceEdit} className="space-y-2.5 border-t border-[var(--cc-border)] pt-3">
              <div className="text-[12px] font-bold text-[var(--cc-ink)]">Saved settings</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--cc-muted)]">Source label</span>
                  <input
                    type="text"
                    required
                    disabled={!canAllowlist}
                    value={editSrcName}
                    onChange={(e) => setEditSrcName(e.target.value)}
                    className="w-full h-8 px-2.5 cc-input"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--cc-muted)]">Feed URL / Channel / X handle</span>
                  <input
                    type="text"
                    required
                    disabled={!canAllowlist}
                    value={editSrcAddress}
                    onChange={(e) => setEditSrcAddress(e.target.value)}
                    className="w-full h-8 px-2.5 cc-input cc-mono"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--cc-muted)]">Publisher</span>
                  <input
                    type="text"
                    disabled={!canAllowlist}
                    value={editSrcPublisher}
                    onChange={(e) => setEditSrcPublisher(e.target.value)}
                    className="w-full h-8 px-2.5 cc-input"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--cc-muted)]">Category</span>
                  <select
                    disabled={!canAllowlist}
                    value={editSrcCategory}
                    onChange={(e) => setEditSrcCategory(e.target.value)}
                    className="w-full h-8 px-2 cc-input"
                  >
                    {EXCHANGE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--cc-muted)]">Language</span>
                  <select
                    disabled={!canAllowlist}
                    value={editSrcLang}
                    onChange={(e) => setEditSrcLang(e.target.value as 'en' | 'fr' | 'rw')}
                    className="w-full h-8 px-2 cc-input"
                  >
                    <option value="en">EN</option>
                    <option value="fr">FR</option>
                    <option value="rw">RW</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--cc-muted)]">Interval sec (0 = Manual, min 300)</span>
                  <input
                    type="number"
                    min={0}
                    max={86400}
                    disabled={!canAllowlist}
                    value={editSrcPoll}
                    onChange={(e) => setEditSrcPoll(e.target.value)}
                    className="w-full h-8 px-2.5 cc-input cc-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--cc-muted)]">Daily request limit</span>
                  <input
                    type="number"
                    min={1}
                    disabled={!canAllowlist}
                    value={editSrcLimit}
                    onChange={(e) => setEditSrcLimit(e.target.value)}
                    className="w-full h-8 px-2.5 cc-input cc-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--cc-muted)]">Max items / poll</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    disabled={!canAllowlist}
                    value={editSrcMaxResults}
                    onChange={(e) => setEditSrcMaxResults(e.target.value)}
                    className="w-full h-8 px-2.5 cc-input cc-mono"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--cc-muted)]">Attribution / License</span>
                  <input
                    type="text"
                    disabled={!canAllowlist}
                    value={editSrcLicense}
                    onChange={(e) => setEditSrcLicense(e.target.value)}
                    className="w-full h-8 px-2.5 cc-input"
                  />
                </label>
                {((sourceDetail.source_key || '').startsWith('youtube_data_api') ||
                  (sourceDetail.source_key || '').startsWith('x_api') ||
                  String(sourceDetail.config?.feed_kind || '') === 'youtube_api' ||
                  String(sourceDetail.config?.feed_kind || '') === 'x_api') && (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--cc-muted)]">
                      API Key / Bearer Token{' '}
                      {Boolean(sourceDetail.config?.has_custom_secret) ? '(Saved — blank keeps current)' : '(Optional)'}
                    </span>
                    <input
                      type="password"
                      disabled={!canAllowlist || editSrcClearSecret}
                      value={editSrcApiKey}
                      onChange={(e) => setEditSrcApiKey(e.target.value)}
                      placeholder={
                        Boolean(sourceDetail.config?.has_custom_secret)
                          ? '******** (leave blank to keep)'
                          : 'Leave blank to use .env key'
                      }
                      className="w-full h-8 px-2.5 cc-input cc-mono"
                    />
                  </label>
                )}
              </div>
              {Boolean(sourceDetail.config?.has_custom_secret) && canAllowlist && (
                <label className="inline-flex items-center gap-2 text-[11px] text-[var(--cc-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editSrcClearSecret}
                    onChange={(e) => setEditSrcClearSecret(e.target.checked)}
                  />
                  Remove saved per-source custom secret (revert to server .env key)
                </label>
              )}
              {((sourceDetail.source_key || '').startsWith('x_api') ||
                String(sourceDetail.config?.feed_kind || '') === 'x_api') && (
                <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--cc-muted)]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canAllowlist}
                      checked={editSrcReplies}
                      onChange={(e) => setEditSrcReplies(e.target.checked)}
                    />
                    Include replies
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canAllowlist}
                      checked={editSrcRetweets}
                      onChange={(e) => setEditSrcRetweets(e.target.checked)}
                    />
                    Include retweets
                  </label>
                </div>
              )}
              {canAllowlist && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <input
                    type="text"
                    required
                    value={editSrcReason}
                    onChange={(e) => setEditSrcReason(e.target.value)}
                    placeholder="Audit reason…"
                    className="flex-1 min-w-[200px] h-8 px-2.5 cc-input text-[11px]"
                  />
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="h-8 px-3.5 cc-btn-primary text-[12px] cursor-pointer disabled:opacity-50"
                  >
                    Save changes
                  </button>
                </div>
              )}
            </form>

            {/* Run history table */}
            <div className="border-t border-[var(--cc-border)] pt-3 space-y-2">
              <div className="text-[12px] font-bold text-[var(--cc-ink)]">
                Recent run history ({sourceRunsHistory.length})
              </div>
              {sourceRunsHistory.length === 0 ? (
                <div className="text-[11px] text-[var(--cc-muted)]">No sync runs recorded yet for this source.</div>
              ) : (
                <div className="overflow-x-auto max-h-52 border border-[var(--cc-border)] rounded">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="cc-table-head font-semibold">
                        <th className="px-2.5 py-1.5">Run</th>
                        <th className="px-2.5 py-1.5">Job</th>
                        <th className="px-2.5 py-1.5">Outcome</th>
                        <th className="px-2.5 py-1.5 text-right">HTTP</th>
                        <th className="px-2.5 py-1.5 text-right">Items</th>
                        <th className="px-2.5 py-1.5">Error</th>
                        <th className="px-2.5 py-1.5">Started</th>
                      </tr>
                    </thead>
                    <tbody className="cc-table-body">
                      {sourceRunsHistory.map((r) => (
                        <tr key={r.id} className="cc-table-row">
                          <td className="px-2.5 py-1.5 cc-mono text-[var(--cc-subtle)]">#{r.id}</td>
                          <td className="px-2.5 py-1.5 cc-mono">{r.job_type}</td>
                          <td className={`px-2.5 py-1.5 font-medium ${statusTextTone(r.outcome ?? '')}`}>
                            {humanizeStatus(r.outcome)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right cc-mono">{r.http_status ?? '—'}</td>
                          <td className="px-2.5 py-1.5 text-right cc-mono">
                            {r.records_changed ?? r.records_written ?? 0}
                          </td>
                          <td className="px-2.5 py-1.5 text-[var(--cc-critical)] max-w-[180px] truncate">
                            {r.error || '—'}
                          </td>
                          <td className="px-2.5 py-1.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                            {formatShortEpoch(r.started ?? r.created)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </ModalShell>

      {/* Delete Source Impact Preview Modal */}
      <ModalShell
        open={deletePreviewOpen}
        title={deletePreview ? `Delete "${deletePreview.name}"?` : 'Delete Discovery source'}
        maxWidthClass="max-w-[480px]"
        onClose={() => setDeletePreviewOpen(false)}
      >
        {deletePreviewLoading || !deletePreview ? (
          <div className="p-6 text-center text-[12px] text-[var(--cc-muted)]">Calculating impact…</div>
        ) : (
          <form onSubmit={handleConfirmDeleteSource} className="space-y-3 text-[12px]">
            <div className="cc-card-subtle p-3 space-y-1 text-[var(--cc-ink)]">
              <div>
                Scheduled jobs to remove: <span className="cc-mono font-semibold">{deletePreview.sync_jobs_count}</span>
              </div>
              <div>
                Run history entries to remove:{' '}
                <span className="cc-mono font-semibold">{deletePreview.sync_runs_count}</span>
              </div>
              <div>
                Unlinked feed items to delete:{' '}
                <span className="cc-mono font-semibold">{deletePreview.disposable_items_count}</span>
              </div>
              <div className="text-[var(--cc-ok)] font-medium">
                Items linked to markets or user activity (preserved):{' '}
                <span className="cc-mono font-semibold">{deletePreview.preserved_items_count}</span>
              </div>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] text-[var(--cc-muted)]">Audit reason *</span>
              <input
                type="text"
                required
                minLength={3}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                className="w-full h-8 px-2.5 cc-input"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletePreviewOpen(false)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="h-8 px-3 cc-btn-danger text-[12px] cursor-pointer disabled:opacity-50"
              >
                Delete source
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}
