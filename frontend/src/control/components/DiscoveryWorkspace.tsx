import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Film,
  Gauge,
  GitMerge,
  Globe,
  History,
  ImagePlus,
  KeyRound,
  Landmark,
  Link2,
  Lock,
  Newspaper,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  Undo2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { SourceLogo } from '../../discovery/SourceLogo';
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
import {
  cleanDeskAttribution,
  EditorialJournalTimeline,
  GuidedDestructiveDialog,
  StoryCardLivePreview,
  storyLifecycleBadge,
  type GuidedActionKind,
} from './DiscoveryDeskParts';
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

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: string }).name === 'AbortError'
  );
}

type DerivedSourceState =
  | 'healthy'
  | 'paused'
  | 'failing'
  | 'unverified'
  | 'quota_limited'
  | 'archived';

function deriveSourceState(src: DiscoverySourceRow): DerivedSourceState {
  if (src.archived) return 'archived';
  if (!src.enabled) return 'paused';
  if (
    typeof src.request_limit === 'number' &&
    src.request_limit > 0 &&
    Number(src.requests_used_today ?? 0) >= src.request_limit
  ) {
    return 'quota_limited';
  }
  const h = String(src.health || '').toLowerCase();
  if (
    ['error', 'down', 'failing', 'degraded', 'failed', 'critical'].includes(h) ||
    Boolean(src.last_error) ||
    Boolean(src.backoff_until && src.backoff_until > Date.now() / 1000)
  ) {
    return 'failing';
  }
  if (src.last_success && ['healthy', 'ok', 'good', 'online'].includes(h)) {
    return 'healthy';
  }
  if (src.last_success) return 'healthy';
  return 'unverified';
}

function sourceStateMeta(state: DerivedSourceState): {
  label: string;
  tone: string;
  Icon: typeof CheckCircle2;
} {
  switch (state) {
    case 'healthy':
      return { label: 'Healthy', tone: 'text-[var(--cc-ok)]', Icon: CheckCircle2 };
    case 'paused':
      return { label: 'Paused', tone: 'text-[var(--cc-muted)]', Icon: PauseCircle };
    case 'failing':
      return { label: 'Failing', tone: 'text-[var(--cc-critical)]', Icon: AlertTriangle };
    case 'quota_limited':
      return { label: 'Quota limited', tone: 'text-[var(--cc-warning)]', Icon: Gauge };
    case 'archived':
      return { label: 'Archived', tone: 'text-[var(--cc-subtle)]', Icon: Archive };
    default:
      return { label: 'Unverified', tone: 'text-[var(--cc-muted)]', Icon: Clock };
  }
}

function sourceTypeLabel(src: DiscoverySourceRow): string {
  const fk = String(src.config?.feed_kind || '').toLowerCase();
  const sk = String(src.source_key || '').toLowerCase();
  if (fk === 'x_api' || sk.startsWith('x_api')) return 'X API';
  if (fk === 'youtube_api' || fk === 'youtube_atom' || sk.startsWith('youtube_data_api')) {
    return 'YouTube';
  }
  if (fk === 'official_rss') return 'Official RSS';
  return 'News RSS';
}

function sourceTypeKey(src: DiscoverySourceRow): 'news_rss' | 'official_rss' | 'youtube' | 'x_api' {
  const fk = String(src.config?.feed_kind || '').toLowerCase();
  const sk = String(src.source_key || '').toLowerCase();
  if (fk === 'x_api' || sk.startsWith('x_api')) return 'x_api';
  if (fk === 'youtube_api' || fk === 'youtube_atom' || sk.startsWith('youtube_data_api')) {
    return 'youtube';
  }
  if (fk === 'official_rss') return 'official_rss';
  return 'news_rss';
}

const SOURCE_TYPE_CARDS: Array<{
  kind: 'news_rss' | 'official_rss' | 'youtube_api' | 'x_api';
  title: string;
  subtitle: string;
  rule: string;
  Icon: typeof Newspaper;
}> = [
  {
    kind: 'news_rss',
    title: 'News RSS / Atom',
    subtitle: 'Verified newsroom feeds',
    rule: 'Respects robots.txt · V1 limit: 3 active',
    Icon: Newspaper,
  },
  {
    kind: 'official_rss',
    title: 'Official Institution',
    subtitle: 'NISR, BNR & public bodies',
    rule: 'CC BY 4.0 attribution · robots.txt checked',
    Icon: Landmark,
  },
  {
    kind: 'youtube_api',
    title: 'YouTube Channel',
    subtitle: 'URL, @handle, or UC… ID',
    rule: 'Official YouTube Data API v3',
    Icon: Film,
  },
  {
    kind: 'x_api',
    title: 'X (Twitter) Account',
    subtitle: '@handle or profile URL',
    rule: 'Official API v2 · Excluded from AI',
    Icon: Globe,
  },
];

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
  const [linkTargetType, setLinkTargetType] = useState<'entity' | 'market'>('market');
  const [linkTargetId, setLinkTargetId] = useState<string>('');
  const [linkKind, setLinkKind] = useState<'about' | 'official_release' | 'prediction_card'>('prediction_card');
  const [attachMarketSearch, setAttachMarketSearch] = useState('');
  const [attachMarketApproveNow, setAttachMarketApproveNow] = useState(true);
  const [entityToAddId, setEntityToAddId] = useState<string>('');

  // Redesigned 2-pane Editorial Desk navigation & guided dialogs
  const [inspectorTab, setInspectorTab] = useState<'edit' | 'sources' | 'links' | 'journal'>('edit');
  const [editLang, setEditLang] = useState<'en' | 'fr' | 'rw'>('en');
  const [systemStatusOpen, setSystemStatusOpen] = useState(false);
  const [expandedHashes, setExpandedHashes] = useState<Record<number, boolean>>({});
  const [guidedAction, setGuidedAction] = useState<{
    kind: GuidedActionKind;
    itemIds?: number[];
    title: string;
  } | null>(null);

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

  // Redesigned Discovery Desk: search/filter, guided Add Source modal & drawer advanced toggle
  const [sourceSearch, setSourceSearch] = useState('');
  const [sourceStatusFilter, setSourceStatusFilter] = useState<
    'all' | 'healthy' | 'attention' | 'unverified' | 'paused' | 'archived'
  >('all');
  const [sourceTypeFilter, setSourceTypeFilter] = useState<
    'all' | 'news_rss' | 'official_rss' | 'youtube' | 'x_api'
  >('all');
  const [addSourceOpen, setAddSourceOpen] = useState(false);
  const [addSourceStep, setAddSourceStep] = useState<'type' | 'details'>('type');
  const [addAdvancedOpen, setAddAdvancedOpen] = useState(false);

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
  const [logoUploading, setLogoUploading] = useState(false);
  const [backfillingMedia, setBackfillingMedia] = useState(false);
  const logoFileInputRef = useRef<HTMLInputElement | null>(null);

  const [deletePreviewOpen, setDeletePreviewOpen] = useState(false);

  useEffect(() => {
    if (!sourceDetailOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !deletePreviewOpen && !stepUpOpen) {
        event.stopPropagation();
        setSourceDetailOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sourceDetailOpen, deletePreviewOpen, stepUpOpen]);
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

  const workspaceAbortRef = useRef<AbortController | null>(null);
  const workspaceSeqRef = useRef(0);
  const detailAbortRef = useRef<AbortController | null>(null);
  const detailSeqRef = useRef(0);

  const loadWorkspace = useCallback(async (opts?: { preserveSelection?: boolean }) => {
    workspaceAbortRef.current?.abort();
    const controller = new AbortController();
    workspaceAbortRef.current = controller;
    const seq = ++workspaceSeqRef.current;
    const { signal } = controller;

    setLoading(true);
    try {
      const [ov, entRes, mktRes] = await Promise.all([
        api.getDiscoveryOverview(signal),
        api.listDiscoveryEntities('', signal),
        api.listDiscoveryLinkableMarkets('', signal),
      ]);
      if (signal.aborted || workspaceSeqRef.current !== seq) return;
      setOverview(ov);
      setEntities(entRes.items);
      setMarkets(mktRes.items);
      setSources(ov.sources);

      if (activeSection === 'watch-queue') {
        const w = await api.getDiscoveryWatchQueue(undefined, signal);
        if (signal.aborted || workspaceSeqRef.current !== seq) return;
        setWatchItems(w.items);
      } else if (activeSection === 'feeds') {
        const s = await api.listDiscoverySources(true, signal);
        if (signal.aborted || workspaceSeqRef.current !== seq) return;
        setSources(s.items);
        setDuplicateGroups(s.duplicate_groups ?? []);
      } else if (activeSection === 'ai') {
        const aiRes = await api.getDiscoveryAiConfig(signal);
        if (signal.aborted || workspaceSeqRef.current !== seq) return;
        syncAiFormFromConfig(aiRes);
      } else {
        const q = await api.getDiscoveryQueue(
          {
            bucket,
            item_type: itemTypeFilter || undefined,
            category: categoryFilter || undefined,
            q: searchQuery.trim() || undefined,
            limit: 50,
          },
          signal
        );
        if (signal.aborted || workspaceSeqRef.current !== seq) return;
        setQueueItems(q.items);
        if (q.items.length > 0) {
          setSelectedClusterId((prev) =>
            prev && (opts?.preserveSelection || q.items.some((item) => item.id === prev))
              ? prev
              : q.items[0].id
          );
        } else if (!opts?.preserveSelection) {
          setSelectedClusterId(null);
          setDetail(null);
        }
      }
    } catch (err) {
      if (signal.aborted || isAbortError(err) || workspaceSeqRef.current !== seq) return;
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      if (workspaceSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [api, activeSection, bucket, itemTypeFilter, categoryFilter, searchQuery, syncAiFormFromConfig]);

  useEffect(() => {
    void loadWorkspace();
    return () => {
      workspaceAbortRef.current?.abort();
    };
  }, [loadWorkspace]);

  const loadClusterDetail = useCallback(
    async (clusterId: number | null) => {
      detailAbortRef.current?.abort();
      detailAbortRef.current = null;
      const seq = ++detailSeqRef.current;

      if (!clusterId || activeSection !== null) {
        setDetail(null);
        setMergeCandidates([]);
        setMergeTargetId('');
        setAiJobs([]);
        return;
      }

      const controller = new AbortController();
      detailAbortRef.current = controller;
      const { signal } = controller;

      try {
        const [d, mc, jobsRes] = await Promise.all([
          api.getDiscoveryClusterDetail(clusterId, signal),
          api.getDiscoveryMergeCandidates(clusterId, 12, signal).catch((err) => {
            if (isAbortError(err, signal)) throw err;
            return { cluster_id: clusterId, candidates: [] };
          }),
          api.getDiscoveryClusterAiJobs(clusterId, 10, signal).catch((err) => {
            if (isAbortError(err, signal)) throw err;
            return { cluster_id: clusterId, jobs: [] };
          }),
        ]);
        if (signal.aborted || detailSeqRef.current !== seq) return;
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
        if (signal.aborted || isAbortError(err) || detailSeqRef.current !== seq) return;
        setNotice({ tone: 'error', text: formatApiError(err) });
      }
    },
    [api, activeSection]
  );

  useEffect(() => {
    void loadClusterDetail(selectedClusterId);
    return () => {
      detailAbortRef.current?.abort();
    };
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
    const pollController = new AbortController();
    const prevActiveIds = new Set(
      aiJobs.filter((j) => j.status === 'pending' || j.status === 'running').map((j) => j.job_id)
    );
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const jobsRes = await api.getDiscoveryClusterAiJobs(
            selectedClusterId,
            10,
            pollController.signal
          );
          if (cancelled || pollController.signal.aborted) return;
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
      pollController.abort();
      window.clearInterval(timer);
    };
  }, [api, selectedClusterId, hasActiveAiJob, aiJobs, loadWorkspace, loadClusterDetail]);

  // Keep link target ID synced with selected list
  useEffect(() => {
    if (linkTargetType === 'entity') {
      setLinkTargetId(entities[0] ? String(entities[0].id) : '');
      setLinkKind('about');
    } else {
      setLinkTargetId(markets[0] ? String(markets[0].id) : '');
      setLinkKind('prediction_card');
    }
  }, [linkTargetType, entities, markets]);

  useEffect(() => {
    if (entities.length > 0 && !entityToAddId) {
      setEntityToAddId(String(entities[0].id));
    }
  }, [entities, entityToAddId]);

  // Keyboard navigation (J / K or ArrowDown / ArrowUp) inside Editorial Queue
  useEffect(() => {
    if (activeSection !== null) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (guidedAction || escalateOpen || queueItems.length === 0) return;
      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        const curIdx = queueItems.findIndex((q) => q.id === selectedClusterId);
        const nextIdx = Math.min(queueItems.length - 1, curIdx < 0 ? 0 : curIdx + 1);
        setSelectedClusterId(queueItems[nextIdx].id);
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        const curIdx = queueItems.findIndex((q) => q.id === selectedClusterId);
        const prevIdx = Math.max(0, curIdx <= 0 ? 0 : curIdx - 1);
        setSelectedClusterId(queueItems[prevIdx].id);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSection, queueItems, selectedClusterId, guidedAction, escalateOpen]);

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
        reason: revert
          ? 'Reverted summary to attributed verbatim excerpt'
          : decisionReason.trim() || 'Updated trilingual editorial brief',
      });
      setNotice({
        tone: 'ok',
        text: revert ? 'Reverted to verbatim publisher excerpt.' : 'Saved trilingual editorial brief.',
      });
      await Promise.all([loadWorkspace({ preserveSelection: true }), loadClusterDetail(detail.cluster.id)]);
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleClusterDecision(
    action: 'approve_publish' | 'hold' | 'reject' | 'retract',
    reasonOverride?: string
  ) {
    if (!detail) return;
    setBusyAction(true);
    setNotice(null);
    try {
      const reasonText =
        reasonOverride?.trim() ||
        decisionReason.trim() ||
        `Editorial action: ${action.replace(/_/g, ' ')}`;
      await api.decideDiscoveryCluster(detail.cluster.id, action, reasonText);
      setGuidedAction(null);
      setNotice({
        tone: action === 'reject' || action === 'retract' ? 'warn' : 'ok',
        text:
          action === 'approve_publish'
            ? `Story #${detail.cluster.id} is now live in Discovery.`
            : action === 'retract'
            ? `Story #${detail.cluster.id} retracted from public feeds.`
            : action === 'reject'
            ? `Story #${detail.cluster.id} moved to Rejected.`
            : `Story #${detail.cluster.id} placed on hold.`,
      });
      await loadWorkspace({ preserveSelection: true });
      await loadClusterDetail(detail.cluster.id);
      onDataChanged();
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAttachMarketLink(e: FormEvent) {
    e.preventDefault();
    if (!detail || !linkTargetId) return;
    setBusyAction(true);
    setNotice(null);
    try {
      await api.createDiscoverySoftLink(detail.cluster.id, {
        target_type: 'market',
        target_id: Number(linkTargetId),
        link_kind: 'prediction_card',
        approve_immediately: attachMarketApproveNow,
        reason: attachMarketApproveNow
          ? 'Attached and approved prediction card market link'
          : 'Suggested prediction card market link for review',
      });
      setNotice({
        tone: 'ok',
        text: attachMarketApproveNow
          ? 'Market attached and live as a prediction card.'
          : 'Market link added (awaiting approval).',
      });
      await Promise.all([loadClusterDetail(detail.cluster.id), loadWorkspace({ preserveSelection: true })]);
    } catch (err) {
      setNotice({ tone: 'error', text: formatApiError(err) });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleAttachEntityLink(e: FormEvent) {
    e.preventDefault();
    if (!detail || !entityToAddId) return;
    setBusyAction(true);
    setNotice(null);
    try {
      await api.createDiscoverySoftLink(detail.cluster.id, {
        target_type: 'entity',
        target_id: Number(entityToAddId),
        link_kind: 'about',
        approve_immediately: true,
        reason: 'Tagged related topic / entity',
      });
      setNotice({ tone: 'ok', text: 'Topic tag added to story.' });
      await Promise.all([loadClusterDetail(detail.cluster.id), loadWorkspace({ preserveSelection: true })]);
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
        link_kind: linkTargetType === 'market' ? 'prediction_card' : linkKind,
        approve_immediately: false,
        reason: 'Editorial soft context link added for review',
      });
      setNotice({ tone: 'ok', text: 'Link added (awaiting approval).' });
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
      setAddSourceOpen(false);
      setAddSourceStep('type');
      setAddAdvancedOpen(false);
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

  async function handleSourceLogoFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !sourceDetail) return;
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      setNotice({
        tone: 'error',
        text: 'Logo must be a PNG, JPEG, WebP, or GIF image (SVG is not allowed).',
      });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setNotice({ tone: 'error', text: 'Logo file must be 2 MB or smaller.' });
      return;
    }
    setLogoUploading(true);
    setNotice(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read image file'));
        reader.readAsDataURL(file);
      });
      await api.uploadDiscoverySourceLogo(
        sourceDetail.id,
        dataUrl,
        file.name,
        `Upload logo for ${sourceDetail.name}`
      );
      setNotice({ tone: 'ok', text: `Uploaded logo for ${sourceDetail.name}.` });
      await Promise.all([loadWorkspace(), openSourceDetail(sourceDetail.id)]);
    } catch (err) {
      if (isStepUpRequiredError(err)) {
        setStepUpOpen(true);
      } else {
        setNotice({ tone: 'error', text: formatApiError(err) });
      }
    } finally {
      setLogoUploading(false);
    }
  }

  async function handleRemoveSourceLogo() {
    if (!sourceDetail) return;
    setLogoUploading(true);
    setNotice(null);
    try {
      await api.deleteDiscoverySourceLogo(sourceDetail.id, `Remove logo for ${sourceDetail.name}`);
      setNotice({ tone: 'ok', text: `Removed custom logo for ${sourceDetail.name}.` });
      await Promise.all([loadWorkspace(), openSourceDetail(sourceDetail.id)]);
    } catch (err) {
      if (isStepUpRequiredError(err)) {
        setStepUpOpen(true);
      } else {
        setNotice({ tone: 'error', text: formatApiError(err) });
      }
    } finally {
      setLogoUploading(false);
    }
  }

  async function handleBackfillMedia() {
    setBackfillingMedia(true);
    setNotice(null);
    try {
      const res = await api.backfillDiscoveryMedia(20, 10);
      setNotice({
        tone: 'ok',
        text: `Updated ${res.items_updated} article image${res.items_updated === 1 ? '' : 's'} and ${res.sources_updated} source logo${res.sources_updated === 1 ? '' : 's'}.`,
      });
      await loadWorkspace();
    } catch (err) {
      if (isStepUpRequiredError(err)) {
        setStepUpOpen(true);
      } else {
        setNotice({ tone: 'error', text: formatApiError(err) });
      }
    } finally {
      setBackfillingMedia(false);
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

  async function handleWithdrawOrRestoreItems(
    itemIds: number[],
    action: 'withdraw' | 'restore',
    reasonOverride?: string
  ) {
    if (itemIds.length === 0) return;
    setBusyAction(true);
    setNotice(null);
    const reason =
      reasonOverride?.trim() ||
      withdrawReason.trim() ||
      (action === 'withdraw' ? 'Withdrawn by editorial operator' : 'Restored by editorial operator');
    try {
      if (action === 'withdraw') {
        const res = await api.withdrawDiscoveryItems(itemIds, reason);
        setGuidedAction(null);
        setNotice({
          tone: 'warn',
          text: `Withdrew ${res.withdrawn_item_ids.length} source(s) from Today, Watch & Search.`,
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
          text: `Restored ${res.restored_item_ids.length} source(s).${moveSuffix}`,
        });
      }
      setSelectedItemIds(new Set());
      await loadWorkspace({ preserveSelection: true });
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
        subtitle="Review stories, edit headlines, attach markets, and publish or retract with a clear audit trail."
        actions={
          <button
            type="button"
            onClick={() => void loadWorkspace({ preserveSelection: true })}
            disabled={loading}
            className="h-8 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {/* Clean sub-navigation + compact System & Quotas disclosure */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {DISCOVERY_TABS.map((tab) => {
              const active = tab.section === activeSection;
              return (
                <button
                  key={tab.path}
                  type="button"
                  onClick={() => onNavigate(tab.path)}
                  className={`h-8 px-3 rounded-[6px] text-[12px] font-medium cursor-pointer cc-transition ${
                    active ? 'cc-tab-active' : 'cc-tab-idle'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/control/discovery/ai')}
              className="h-8 px-2.5 rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface)] text-[11.5px] text-[var(--cc-muted)] hover:text-[var(--cc-ink)] inline-flex items-center gap-1.5 cursor-pointer"
              title="Configure AI provider, model, and API key"
            >
              <Sparkles
                className={`h-3.5 w-3.5 ${
                  overview?.ai_posture.ai_enabled ? 'text-[var(--cc-primary)]' : 'text-[var(--cc-subtle)]'
                }`}
              />
              <span>
                {overview?.ai_posture.ai_enabled ? 'AI ready' : 'AI off — manual review active'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSystemStatusOpen((o) => !o)}
              aria-expanded={systemStatusOpen}
              className="h-8 px-2.5 rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface)] text-[11.5px] text-[var(--cc-muted)] hover:text-[var(--cc-ink)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Gauge className="h-3.5 w-3.5" />
              <span>Quotas</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${systemStatusOpen ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>

        {systemStatusOpen && (
          <div className="cc-card-subtle px-3.5 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11.5px] text-[var(--cc-muted)]">
            <span>
              <strong className="text-[var(--cc-ink)]">AI:</strong>{' '}
              {overview?.ai_posture.status_label ?? 'AI off — manual review active'}
            </span>
            <span className="cc-mono">
              AI spend: ${(overview?.ai_posture.monthly_spend_usd ?? 0).toFixed(2)} / $
              {(overview?.ai_posture.monthly_cap_usd ?? 10).toFixed(2)}
            </span>
            <span>
              <strong className="text-[var(--cc-ink)]">X API:</strong>{' '}
              {overview?.x_posture.status_label ?? 'Awaiting budget approval (Stage 4)'}
            </span>
            <span className="cc-mono">
              X spend: ${(overview?.x_posture.monthly_spend_usd ?? 0).toFixed(2)} / $
              {(overview?.x_posture.monthly_cap_usd ?? 12).toFixed(2)}
            </span>
            <span className="cc-mono">
              YouTube API:{' '}
              {overview?.youtube_posture?.api_key_configured ? 'Configured' : 'Key unset'}
            </span>
            <span className="cc-mono">
              News RSS: {overview?.source_caps.news_rss_configured ?? 0} /{' '}
              {overview?.source_caps.news_rss_limit ?? 3}
            </span>
          </div>
        )}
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
      ) : activeSection === 'feeds' ? (() => {
        const stateCounts = sources.reduce(
          (acc, src) => {
            const st = deriveSourceState(src);
            acc.total += 1;
            if (st === 'healthy') acc.healthy += 1;
            else if (st === 'failing' || st === 'quota_limited') acc.attention += 1;
            else if (st === 'unverified') acc.unverified += 1;
            else if (st === 'paused') acc.paused += 1;
            else if (st === 'archived') acc.archived += 1;
            if (!src.archived && sourceTypeKey(src) === 'news_rss') acc.newsRss += 1;
            return acc;
          },
          { total: 0, healthy: 0, attention: 0, unverified: 0, paused: 0, archived: 0, newsRss: 0 }
        );

        const q = sourceSearch.trim().toLowerCase();
        const filteredSources = sources.filter((src) => {
          const st = deriveSourceState(src);
          if (sourceStatusFilter === 'healthy' && st !== 'healthy') return false;
          if (sourceStatusFilter === 'attention' && st !== 'failing' && st !== 'quota_limited') return false;
          if (sourceStatusFilter === 'unverified' && st !== 'unverified') return false;
          if (sourceStatusFilter === 'paused' && st !== 'paused') return false;
          if (sourceStatusFilter === 'archived' && st !== 'archived') return false;

          if (sourceTypeFilter !== 'all' && sourceTypeKey(src) !== sourceTypeFilter) return false;

          if (q) {
            const cfg = src.config || {};
            const hay = [
              String(src.id),
              src.name,
              String(cfg.publisher_name || ''),
              String(cfg.feed_url || ''),
              String(cfg.channel_input || ''),
              String(cfg.handle || ''),
              String(cfg.resolved_channel_id || ''),
              sourceTypeLabel(src),
            ]
              .join(' ')
              .toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        const kpiCards: Array<{
          id: typeof sourceStatusFilter;
          label: string;
          count: number;
          toneClass: string;
        }> = [
          { id: 'all', label: 'Total sources', count: stateCounts.total, toneClass: 'text-[var(--cc-ink)]' },
          { id: 'healthy', label: 'Healthy', count: stateCounts.healthy, toneClass: 'text-[var(--cc-ok)]' },
          { id: 'attention', label: 'Needs attention', count: stateCounts.attention, toneClass: 'text-[var(--cc-critical)]' },
          { id: 'unverified', label: 'Unverified', count: stateCounts.unverified, toneClass: 'text-[var(--cc-muted)]' },
          { id: 'paused', label: 'Paused', count: stateCounts.paused, toneClass: 'text-[var(--cc-muted)]' },
          { id: 'archived', label: 'Archived', count: stateCounts.archived, toneClass: 'text-[var(--cc-subtle)]' },
        ];

        return (
          <div className="space-y-4">
            {/* Compact Clickable Health KPI Strip */}
            <div
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5"
              data-testid="discovery-sources-kpis"
            >
              {kpiCards.map((kpi) => {
                const active = sourceStatusFilter === kpi.id;
                return (
                  <button
                    key={kpi.id}
                    type="button"
                    onClick={() => setSourceStatusFilter(active && kpi.id !== 'all' ? 'all' : kpi.id)}
                    className={`cc-card px-3.5 py-2.5 text-left cursor-pointer cc-transition ${
                      active
                        ? 'ring-1 ring-[var(--cc-primary)] bg-[var(--cc-accent-bg)]'
                        : 'hover:bg-[var(--cc-surface-hover)]'
                    }`}
                  >
                    <div className="text-[11px] font-medium text-[var(--cc-muted)] whitespace-nowrap truncate">
                      {kpi.label}
                    </div>
                    <div className={`mt-0.5 text-[20px] font-bold leading-tight tabular-nums ${kpi.toneClass}`}>
                      {kpi.count}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Duplicate Address Alert */}
            {duplicateGroups.length > 0 && (
              <div className="rounded-[10px] border border-[var(--cc-warning)]/35 bg-[var(--cc-warning-bg,rgba(234,179,8,0.08))] px-4 py-2.5 text-[12px] text-[var(--cc-warning)] flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Duplicate addresses detected:</span>{' '}
                  {duplicateGroups
                    .map((g) => `${g.canonical_address || g.address_key || 'unknown address'} (#${g.source_ids.join(', #')})`)
                    .join(' · ')}.
                  Inspect or archive redundant sources below.
                </div>
              </div>
            )}

            {/* Main Full-Width Source Management Card */}
            <div className="cc-card overflow-hidden">
              {/* Header & Search/Filter Toolbar */}
              <div className="px-4 py-3.5 cc-card-header space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-[15px] font-bold text-[var(--cc-ink)]">
                        Allowlisted Sources
                      </h2>
                      <span className="text-[11px] font-medium cc-mono text-[var(--cc-muted)] tabular-nums">
                        News RSS {stateCounts.newsRss}/3
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--cc-muted)] mt-0.5">
                      Manage feeds, health checks, logos, and polling schedules. RSS respects robots.txt; YouTube uses Data API v3; X is excluded from AI.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canReview && (
                      <>
                        <button
                          type="button"
                          disabled={busyAction || backfillingMedia}
                          onClick={() => void handleBackfillMedia()}
                          data-testid="discovery-backfill-media-btn"
                          className="h-9 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <ImagePlus className="h-3.5 w-3.5" />
                          <span>{backfillingMedia ? 'Fetching…' : 'Fetch media'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSnapshotOpen(true)}
                          className="h-9 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>Import snapshot</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleSyncXDeletions()}
                          className="h-9 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Sync X deletions</span>
                        </button>
                      </>
                    )}
                    {canAllowlist && (
                      <button
                        type="button"
                        onClick={() => {
                          setAddSourceStep('type');
                          setAddAdvancedOpen(false);
                          setAddSourceOpen(true);
                        }}
                        data-testid="discovery-add-source-btn"
                        className="h-9 px-3.5 cc-btn-primary text-[12px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Add source</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative flex-1 min-w-[200px] max-w-[380px]">
                    <Search className="pointer-events-none h-3.5 w-3.5 text-[var(--cc-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={sourceSearch}
                      onChange={(e) => setSourceSearch(e.target.value)}
                      placeholder="Search name, publisher, URL, or handle…"
                      data-testid="discovery-sources-search"
                      className="w-full h-9 pl-8 pr-3 cc-input text-[12px]"
                    />
                  </div>
                  <select
                    aria-label="Filter by source type"
                    value={sourceTypeFilter}
                    onChange={(e) => setSourceTypeFilter(e.target.value as typeof sourceTypeFilter)}
                    data-testid="discovery-sources-type-filter"
                    className="h-9 px-2.5 cc-input text-[12px]"
                  >
                    <option value="all">All types</option>
                    <option value="news_rss">News RSS</option>
                    <option value="official_rss">Official RSS</option>
                    <option value="youtube">YouTube</option>
                    <option value="x_api">X API</option>
                  </select>
                  <select
                    aria-label="Filter by source status"
                    value={sourceStatusFilter}
                    onChange={(e) => setSourceStatusFilter(e.target.value as typeof sourceStatusFilter)}
                    data-testid="discovery-sources-status-filter"
                    className="h-9 px-2.5 cc-input text-[12px]"
                  >
                    <option value="all">All statuses</option>
                    <option value="healthy">Healthy</option>
                    <option value="attention">Needs attention</option>
                    <option value="unverified">Unverified</option>
                    <option value="paused">Paused</option>
                    <option value="archived">Archived</option>
                  </select>
                  {(sourceSearch || sourceStatusFilter !== 'all' || sourceTypeFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSourceSearch('');
                        setSourceStatusFilter('all');
                        setSourceTypeFilter('all');
                      }}
                      className="h-9 px-2.5 text-[12px] font-medium text-[var(--cc-muted)] hover:text-[var(--cc-ink)] cursor-pointer whitespace-nowrap"
                    >
                      Clear filters
                    </button>
                  )}
                </div>

                {!canAllowlist && (
                  <div className="text-[11px] text-[var(--cc-muted)]">
                    Adding, pausing, or deleting sources requires System Operator, Platform Admin, or Owner approval with TOTP confirmation.
                  </div>
                )}
              </div>

              {/* Empty States */}
              {sources.length === 0 ? (
                <div className="px-6 py-12 text-center space-y-3">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--cc-surface-subtle)] border border-[var(--cc-border)] text-[var(--cc-muted)]">
                    <Newspaper className="h-5 w-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-[14px] font-semibold text-[var(--cc-ink)]">
                      No Discovery sources configured yet
                    </div>
                    <p className="text-[12px] text-[var(--cc-muted)] max-w-[420px] mx-auto">
                      Add an allowlisted RSS feed, official institution, YouTube channel, or X account to start populating Discover.
                    </p>
                  </div>
                  {canAllowlist && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddSourceStep('type');
                        setAddAdvancedOpen(false);
                        setAddSourceOpen(true);
                      }}
                      className="h-9 px-4 cc-btn-primary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Add first source</span>
                    </button>
                  )}
                </div>
              ) : filteredSources.length === 0 ? (
                <div className="px-6 py-10 text-center space-y-2">
                  <div className="text-[13px] font-semibold text-[var(--cc-ink)]">
                    No sources match your filters
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSourceSearch('');
                      setSourceStatusFilter('all');
                      setSourceTypeFilter('all');
                    }}
                    className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <>
                  {/* Desktop Full-Width Scannable Table */}
                  <div className="hidden lg:block overflow-x-auto" data-testid="discovery-sources-table">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-muted)]">
                          <th className="px-4 py-2.5 w-[38%]">Source</th>
                          <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
                          <th className="px-3 py-2.5 whitespace-nowrap">Schedule</th>
                          <th className="px-3 py-2.5 whitespace-nowrap">Quota</th>
                          <th className="px-3 py-2.5 whitespace-nowrap">Last run</th>
                          <th className="px-4 py-2.5 text-right whitespace-nowrap">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="cc-table-body divide-y divide-[var(--cc-border)]">
                        {filteredSources.map((src) => {
                          const cfg = src.config || {};
                          const pub = String(cfg.publisher_name || src.name);
                          const lang = String(cfg.language || 'en').toUpperCase();
                          const fUrl = String(cfg.channel_input || cfg.handle || cfg.feed_url || '');
                          const pollSecs = Number(src.schedule_seconds ?? cfg.poll_interval_seconds ?? 0);
                          const isManual = src.schedule_mode === 'manual' || pollSecs === 0;
                          const st = deriveSourceState(src);
                          const { label: stLabel, tone: stTone, Icon: StIcon } = sourceStateMeta(st);
                          const dupIds = src.duplicate_of_ids ?? [];
                          const reqLimit = typeof src.request_limit === 'number' && src.request_limit > 0 ? src.request_limit : 0;
                          const reqUsed = Number(src.requests_used_today ?? 0);
                          const quotaPct = reqLimit > 0 ? Math.min(100, Math.round((reqUsed / reqLimit) * 100)) : 0;
                          return (
                            <tr
                              key={src.id}
                              data-testid={`source-row-${src.id}`}
                              className={`cc-table-row hover:bg-[var(--cc-surface-hover)] cc-transition ${
                                src.archived ? 'opacity-65' : ''
                              }`}
                            >
                              <td className="px-4 py-3 align-middle">
                                <button
                                  type="button"
                                  onClick={() => void openSourceDetail(src.id)}
                                  className="flex items-center gap-3 text-left min-w-0 w-full cursor-pointer group"
                                >
                                  <SourceLogo
                                    name={pub}
                                    logoUrl={src.logo_proxy_url || src.logo_url}
                                    sourceId={src.id}
                                    size="md"
                                    shape="rounded"
                                    className="shrink-0"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="truncate text-[13px] font-semibold text-[var(--cc-ink)] group-hover:text-[var(--cc-primary)]">
                                        {src.name}
                                      </span>
                                      <span className="shrink-0 text-[11px] cc-mono text-[var(--cc-subtle)]">
                                        #{src.id}
                                      </span>
                                      {dupIds.length > 0 && (
                                        <span
                                          className="shrink-0 inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--cc-warning)]"
                                          title={`Duplicate of #${dupIds.join(', #')}`}
                                        >
                                          <AlertTriangle className="h-3 w-3" />
                                          Dup
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11.5px] text-[var(--cc-muted)] truncate">
                                      {sourceTypeLabel(src)} · {pub} · {lang}
                                    </div>
                                    <div className="text-[11px] cc-mono text-[var(--cc-subtle)] truncate max-w-[360px]">
                                      {fUrl}
                                    </div>
                                  </div>
                                </button>
                              </td>

                              <td className="px-3 py-3 align-middle whitespace-nowrap">
                                <div className={`inline-flex items-center gap-1.5 text-[12px] font-semibold ${stTone}`}>
                                  <StIcon className="h-3.5 w-3.5 shrink-0" />
                                  <span>{stLabel}</span>
                                </div>
                                {src.backoff_until && src.backoff_until > Date.now() / 1000 && (
                                  <div className="text-[10.5px] text-[var(--cc-warning)] cc-mono mt-0.5">
                                    Retry {formatShortEpoch(src.backoff_until)}
                                  </div>
                                )}
                              </td>

                              <td className="px-3 py-3 align-middle whitespace-nowrap">
                                <div className="text-[12px] text-[var(--cc-ink)] tabular-nums">
                                  {isManual ? 'Manual only' : `Every ${Math.max(1, Math.round(pollSecs / 60))}m`}
                                </div>
                                {!isManual && !src.archived && src.enabled && src.next_run && (
                                  <div className="text-[10.5px] cc-mono text-[var(--cc-subtle)] mt-0.5">
                                    Next {formatShortEpoch(src.next_run)}
                                  </div>
                                )}
                              </td>

                              <td className="px-3 py-3 align-middle whitespace-nowrap">
                                {reqLimit > 0 ? (
                                  <div className="w-[88px] space-y-1">
                                    <div className="text-[11.5px] cc-mono tabular-nums text-[var(--cc-ink)]">
                                      {reqUsed}/{reqLimit}
                                    </div>
                                    <div className="h-1.5 w-full rounded-full bg-[var(--cc-surface-subtle)] overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${
                                          quotaPct >= 100
                                            ? 'bg-[var(--cc-warning)]'
                                            : 'bg-[var(--cc-primary)]'
                                        }`}
                                        style={{ width: `${quotaPct}%` }}
                                      />
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-[12px] text-[var(--cc-subtle)]">—</span>
                                )}
                              </td>

                              <td className="px-3 py-3 align-middle">
                                <div className="text-[11.5px] cc-mono text-[var(--cc-ink)] whitespace-nowrap">
                                  {src.last_success ? formatShortEpoch(src.last_success) : 'Never'}
                                </div>
                                {src.last_error && (
                                  <div
                                    className="text-[11px] text-[var(--cc-critical)] truncate max-w-[180px] mt-0.5"
                                    title={src.last_error}
                                  >
                                    {src.last_error}
                                  </div>
                                )}
                              </td>

                              <td className="px-4 py-3 align-middle text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busyAction}
                                    onClick={() => void openSourceDetail(src.id)}
                                    data-testid={`source-inspect-${src.id}`}
                                    className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                    <span>Inspect</span>
                                  </button>
                                  {canReview && !src.archived && (
                                    <button
                                      type="button"
                                      disabled={busyAction || !src.enabled}
                                      onClick={() => void handleIngestSource(src.id)}
                                      className="h-8 px-2.5 cc-btn-primary text-[12px] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                    >
                                      <RefreshCw className="h-3.5 w-3.5" />
                                      <span>Refresh</span>
                                    </button>
                                  )}
                                  {canAllowlist && !src.archived && (
                                    <button
                                      type="button"
                                      disabled={busyAction}
                                      onClick={() => void handleToggleSourceEnabled(src)}
                                      title={src.enabled ? 'Pause source' : 'Resume source'}
                                      aria-label={src.enabled ? `Pause ${src.name}` : `Resume ${src.name}`}
                                      className="h-8 w-8 cc-btn-secondary inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                                    >
                                      {src.enabled ? (
                                        <PauseCircle className="h-3.5 w-3.5" />
                                      ) : (
                                        <Play className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                                      )}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile / Tablet Breathable Card List */}
                  <div
                    className="lg:hidden divide-y divide-[var(--cc-border)]"
                    data-testid="discovery-sources-cards"
                  >
                    {filteredSources.map((src) => {
                      const cfg = src.config || {};
                      const pub = String(cfg.publisher_name || src.name);
                      const lang = String(cfg.language || 'en').toUpperCase();
                      const fUrl = String(cfg.channel_input || cfg.handle || cfg.feed_url || '');
                      const pollSecs = Number(src.schedule_seconds ?? cfg.poll_interval_seconds ?? 0);
                      const isManual = src.schedule_mode === 'manual' || pollSecs === 0;
                      const st = deriveSourceState(src);
                      const { label: stLabel, tone: stTone, Icon: StIcon } = sourceStateMeta(st);
                      const reqLimit = typeof src.request_limit === 'number' && src.request_limit > 0 ? src.request_limit : 0;
                      const reqUsed = Number(src.requests_used_today ?? 0);
                      return (
                        <div
                          key={src.id}
                          className={`p-4 space-y-3 ${src.archived ? 'opacity-65' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <SourceLogo
                                name={pub}
                                logoUrl={src.logo_proxy_url || src.logo_url}
                                sourceId={src.id}
                                size="md"
                                shape="rounded"
                                className="shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-[14px] font-semibold text-[var(--cc-ink)]">
                                  {src.name}
                                </div>
                                <div className="text-[12px] text-[var(--cc-muted)] truncate">
                                  {sourceTypeLabel(src)} · {pub} · {lang}
                                </div>
                              </div>
                            </div>
                            <span className={`shrink-0 inline-flex items-center gap-1 text-[12px] font-semibold ${stTone}`}>
                              <StIcon className="h-3.5 w-3.5" />
                              {stLabel}
                            </span>
                          </div>

                          <div className="text-[11.5px] cc-mono text-[var(--cc-subtle)] truncate">
                            {fUrl}
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-[11.5px]">
                            <div>
                              <div className="text-[var(--cc-subtle)]">Schedule</div>
                              <div className="font-medium text-[var(--cc-ink)] tabular-nums">
                                {isManual ? 'Manual' : `${Math.max(1, Math.round(pollSecs / 60))}m`}
                              </div>
                            </div>
                            <div>
                              <div className="text-[var(--cc-subtle)]">Quota</div>
                              <div className="font-medium text-[var(--cc-ink)] cc-mono tabular-nums">
                                {reqLimit > 0 ? `${reqUsed}/${reqLimit}` : '—'}
                              </div>
                            </div>
                            <div>
                              <div className="text-[var(--cc-subtle)]">Last run</div>
                              <div className="font-medium text-[var(--cc-ink)] cc-mono truncate">
                                {src.last_success ? formatShortEpoch(src.last_success) : 'Never'}
                              </div>
                            </div>
                          </div>

                          {src.last_error && (
                            <div className="text-[11.5px] text-[var(--cc-critical)] line-clamp-2">
                              {src.last_error}
                            </div>
                          )}

                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() => void openSourceDetail(src.id)}
                              className="flex-1 min-h-[44px] px-3 cc-btn-secondary text-[12.5px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Eye className="h-4 w-4" />
                              <span>Inspect</span>
                            </button>
                            {canReview && !src.archived && (
                              <button
                                type="button"
                                disabled={busyAction || !src.enabled}
                                onClick={() => void handleIngestSource(src.id)}
                                className="flex-1 min-h-[44px] px-3 cc-btn-primary text-[12.5px] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className="h-4 w-4" />
                                <span>Refresh</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })() : (() => {
        // Compute quick per-story derived info
        const detailBadge = detail ? storyLifecycleBadge(detail.cluster.status) : null;
        const isLive = detail?.cluster.status === 'published' || detail?.cluster.status === 'approved';
        const isDirty = Boolean(
          detail &&
            (editCategory !== (detail.cluster.category || 'Uncategorised') ||
              titleEn !== (detail.cluster.title_en ?? '') ||
              titleFr !== (detail.cluster.title_fr ?? '') ||
              titleRw !== (detail.cluster.title_rw ?? '') ||
              summaryEn !== (detail.cluster.summary_en ?? '') ||
              summaryFr !== (detail.cluster.summary_fr ?? '') ||
              summaryRw !== (detail.cluster.summary_rw ?? ''))
        );
        const marketLinks = (detail?.links ?? []).filter((l) => l.target_type === 'market');
        const entityLinks = (detail?.links ?? []).filter((l) => l.target_type !== 'market');
        const activeApprovedMarketLink =
          marketLinks.find((l) => l.status === 'approved' && l.link_kind === 'prediction_card') ??
          marketLinks.find((l) => l.status === 'approved') ??
          null;
        const matchedMarketObj = activeApprovedMarketLink
          ? markets.find((m) => m.id === activeApprovedMarketLink.target_id) ?? null
          : null;
        const filteredMarkets = attachMarketSearch.trim()
          ? markets.filter((mk) => {
              const q = attachMarketSearch.trim().toLowerCase();
              return (
                mk.title.toLowerCase().includes(q) ||
                String(mk.id).includes(q) ||
                mk.category.toLowerCase().includes(q)
              );
            })
          : markets;
        const previewLeadItem = detail?.items.find((ci) => !ci.withdrawn) ?? detail?.items[0] ?? null;
        const previewImg =
          previewLeadItem && previewLeadItem.thumbnail_url
            ? previewLeadItem.item_type === 'youtube_video'
              ? previewLeadItem.thumbnail_url
              : `/api/discovery/media/item/${encodeURIComponent(String(previewLeadItem.id))}`
            : null;
        const currentLangTitle = editLang === 'en' ? titleEn : editLang === 'fr' ? titleFr : titleRw;
        const currentLangSummary = editLang === 'en' ? summaryEn : editLang === 'fr' ? summaryFr : summaryRw;
        const setCurrentLangTitle =
          editLang === 'en' ? setTitleEn : editLang === 'fr' ? setTitleFr : setTitleRw;
        const setCurrentLangSummary =
          editLang === 'en' ? setSummaryEn : editLang === 'fr' ? setSummaryFr : setSummaryRw;
        const withdrawnItemsCount = detail ? detail.items.filter((i) => i.withdrawn).length : 0;
        const pendingLinksCount = (detail?.links ?? []).filter((l) => l.status === 'suggested').length;

        return (
          /* Editorial Queue: Spacious 2-Pane Master-Detail Newsroom Workbench */
          <div className="space-y-3" data-testid="discovery-workbench">
            {/* Compact Queue Filters Bar */}
            <div className="cc-card px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Story queue buckets">
                {QUEUE_BUCKETS.map((b) => {
                  const active = bucket === b.id;
                  const count = bucketCountMap[b.id];
                  const label = b.id === 'approved' ? 'Live / Approved' : b.label;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setBucket(b.id)}
                      className={`h-8 px-2.5 rounded-[6px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer cc-transition ${
                        active ? 'cc-tab-active' : 'cc-tab-idle'
                      }`}
                    >
                      <span>{label}</span>
                      <span className="cc-mono text-[11px] opacity-80">{count}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-[var(--cc-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search stories…"
                    className="h-8 pl-8 pr-2.5 cc-input text-[12px] w-44 sm:w-52"
                  />
                </div>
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
                {canReview && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleRunClustering()}
                    title="Re-run story grouping (respects locked sources)"
                    className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <GitMerge className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                    Re-run clustering
                  </button>
                )}
              </div>
            </div>

            {/* 2-Pane Split: Scannable Queue + Spacious Story Inspector */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left Pane — Clean Scannable Queue */}
              <div className="lg:col-span-4 xl:col-span-4 2xl:col-span-3 cc-card overflow-hidden">
                <div className="px-4 py-2.5 cc-card-header flex items-center justify-between gap-2">
                  <span className="text-[12px] font-bold text-[var(--cc-ink)]">
                    Stories ({queueItems.length})
                  </span>
                  <span className="text-[10.5px] text-[var(--cc-subtle)] hidden sm:inline">
                    Use J / K to step
                  </span>
                </div>

                {queueItems.length === 0 ? (
                  <div className="p-8 text-center space-y-1.5">
                    <div className="text-[12.5px] font-semibold text-[var(--cc-ink)]">
                      No stories in this view
                    </div>
                    <p className="text-[11.5px] text-[var(--cc-muted)]">
                      Switch tabs above or refresh feeds to bring in new stories.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--cc-border)] max-h-[760px] overflow-y-auto">
                    {queueItems.map((item) => {
                      const selected = selectedClusterId === item.id;
                      const lead = item.lead_item;
                      const badge = storyLifecycleBadge(item.status);
                      const marketCount = item.links.filter((l) => l.target_type === 'market').length;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedClusterId(item.id)}
                          data-testid={`queue-story-${item.id}`}
                          className={`w-full text-left px-3.5 py-3 cursor-pointer cc-transition flex flex-col gap-1.5 ${
                            selected
                              ? 'bg-[var(--cc-accent-bg)] ring-1 ring-inset ring-[var(--cc-primary)]/40'
                              : 'hover:bg-[var(--cc-surface-hover)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="inline-flex items-center gap-1.5 min-w-0 truncate text-[var(--cc-muted)]">
                              <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${badge.dot}`} />
                              <span className="truncate font-medium">
                                {cleanDeskAttribution(lead?.publisher_name, lead?.item_type)}
                              </span>
                              <span className="text-[var(--cc-subtle)] shrink-0">
                                {(lead?.language ?? 'en').toUpperCase()}
                              </span>
                            </span>
                            <span className="text-[10.5px] cc-mono text-[var(--cc-subtle)] shrink-0">
                              {formatShortEpoch(item.last_updated_at)}
                            </span>
                          </div>

                          <div className="text-[13px] font-semibold text-[var(--cc-ink)] leading-snug line-clamp-2">
                            {item.title_en}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] text-[var(--cc-subtle)]">
                            <span className="font-medium text-[var(--cc-muted)]">{item.category}</span>
                            <span>{item.source_count} src</span>
                            {marketCount > 0 && (
                              <span className="inline-flex items-center gap-1 font-semibold text-[var(--cc-primary)]">
                                <TrendingUp className="h-3 w-3" />
                                {marketCount} mkt
                              </span>
                            )}
                            {Number(item.withdrawn_count ?? 0) > 0 && (
                              <span className="font-semibold text-[var(--cc-warning)]">
                                {item.withdrawn_count} withdrawn
                              </span>
                            )}
                            {item.watch_queue_item && (
                              <span className="font-semibold text-[var(--cc-primary)]">Watch</span>
                            )}
                            {item.summary_origin === 'ai_assisted' && (
                              <span className="text-[var(--cc-primary)] font-medium">AI</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Pane — Full-Width Spacious Story Workbench */}
              <div className="lg:col-span-8 xl:col-span-8 2xl:col-span-9 cc-card overflow-hidden min-w-0">
                {!detail ? (
                  <div className="p-12 text-center space-y-2">
                    <Newspaper className="h-7 w-7 text-[var(--cc-subtle)] mx-auto" />
                    <div className="text-[14px] font-bold text-[var(--cc-ink)]">
                      Select a story to review
                    </div>
                    <p className="text-[12.5px] text-[var(--cc-muted)] max-w-md mx-auto">
                      Edit headlines and summaries, verify sources, attach a live prediction market, or inspect the complete editorial journal.
                    </p>
                  </div>
                ) : (
                  <div>
                    {/* Sticky Action Header — Always Clear What Story You're On & What To Do Next */}
                    <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--cc-border)] bg-[var(--cc-surface)] space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="min-w-0 sm:flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                            {detailBadge && (
                              <span
                                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border font-semibold ${detailBadge.classes}`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${detailBadge.dot}`} />
                                {detailBadge.label}
                              </span>
                            )}
                            <span className="cc-mono text-[var(--cc-subtle)]">
                              Story #{detail.cluster.id}
                            </span>
                            <span className="text-[var(--cc-subtle)]">·</span>
                            <span className="text-[var(--cc-muted)] font-medium">
                              {detail.cluster.category}
                            </span>
                            <span className="text-[var(--cc-subtle)]">·</span>
                            <span className="text-[var(--cc-muted)]">
                              {detail.items.length} source{detail.items.length === 1 ? '' : 's'}
                            </span>
                            {isDirty && (
                              <span className="text-[11px] font-semibold text-[var(--cc-warning)]">
                                • Unsaved edits
                              </span>
                            )}
                          </div>
                          <h2 className="text-[16px] sm:text-[18px] font-bold text-[var(--cc-ink)] leading-snug line-clamp-2">
                            {titleEn || detail.cluster.title_en}
                          </h2>
                        </div>

                        {canReview && (
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {!isLive ? (
                              <button
                                type="button"
                                disabled={busyAction}
                                data-testid="desk-publish-btn"
                                onClick={() => void handleClusterDecision('approve_publish')}
                                className="h-9 px-3.5 cc-btn-primary text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                Approve &amp; Publish
                              </button>
                            ) : isDirty ? (
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => void handleSaveBrief(false)}
                                className="h-9 px-3.5 cc-btn-primary text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <Check className="h-4 w-4" />
                                Save changes
                              </button>
                            ) : null}

                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleClusterDecision('hold')}
                              className="h-9 px-3 cc-btn-secondary text-[12px] font-medium cursor-pointer disabled:opacity-50"
                            >
                              Hold
                            </button>

                            {isLive ? (
                              <button
                                type="button"
                                disabled={busyAction}
                                data-testid="desk-retract-btn"
                                onClick={() =>
                                  setGuidedAction({
                                    kind: 'retract',
                                    title: detail.cluster.title_en,
                                  })
                                }
                                className="h-9 px-3 cc-btn-danger text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Retract
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busyAction}
                                data-testid="desk-reject-btn"
                                onClick={() =>
                                  setGuidedAction({
                                    kind: 'reject',
                                    title: detail.cluster.title_en,
                                  })
                                }
                                className="h-9 px-3 cc-btn-danger text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Reject
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Focused 4-Tab Story Navigation (Progressive Disclosure) */}
                      <div
                        className="flex items-center gap-1 overflow-x-auto border-t border-[var(--cc-border)]/70 pt-2.5 -mx-1 px-1"
                        role="tablist"
                        aria-label="Story workspace sections"
                      >
                        {(
                          [
                            { id: 'edit', label: 'Edit & Preview', Icon: FileText },
                            {
                              id: 'sources',
                              label: `Sources (${detail.items.length})`,
                              badge: withdrawnItemsCount > 0 ? `${withdrawnItemsCount} withdrawn` : null,
                              Icon: Newspaper,
                            },
                            {
                              id: 'links',
                              label: `Markets & Topics (${detail.links.length})`,
                              badge: pendingLinksCount > 0 ? `${pendingLinksCount} pending` : null,
                              Icon: TrendingUp,
                            },
                            {
                              id: 'journal',
                              label: `Journal (${detail.revisions.length})`,
                              Icon: History,
                            },
                          ] as const
                        ).map((tab) => {
                          const active = inspectorTab === tab.id;
                          const Icon = tab.Icon;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              data-testid={`inspector-tab-${tab.id}`}
                              onClick={() => setInspectorTab(tab.id)}
                              className={`h-8.5 px-3 rounded-[7px] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer cc-transition ${
                                active ? 'cc-tab-active' : 'cc-tab-idle'
                              }`}
                            >
                              <Icon className="h-3.5 w-3.5" />
                              <span>{tab.label}</span>
                              {'badge' in tab && tab.badge && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[var(--cc-warning-bg)] border border-[var(--cc-warning-border)] text-[var(--cc-warning)]">
                                  {tab.badge}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Tab Content Area */}
                    <div className="p-4 sm:p-5">
                      {inspectorTab === 'edit' && (
                        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                          {/* Editor Column (Spacious, Full-Width Labeled Fields) */}
                          <div className="xl:col-span-7 space-y-4">
                            {/* AI Assistance Strip */}
                            {canReview && (
                              <div className="cc-card-subtle px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={
                                      busyAction ||
                                      aiBusy !== 'none' ||
                                      Boolean(activeDraftJob) ||
                                      !overview?.ai_posture.ai_enabled
                                    }
                                    onClick={() => void handleAiDraftCluster()}
                                    className="h-8 px-3 cc-btn-secondary text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                  >
                                    <Sparkles className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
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
                                    disabled={
                                      busyAction ||
                                      aiBusy !== 'none' ||
                                      Boolean(activeConflictJob) ||
                                      !overview?.ai_posture.ai_enabled
                                    }
                                    onClick={() => void handleAiConflictCheck()}
                                    className="h-8 px-3 cc-btn-secondary text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                  >
                                    <ShieldAlert className="h-3.5 w-3.5 text-[var(--cc-warning)]" />
                                    {aiBusy === 'conflict' || activeConflictJob
                                      ? activeConflictJob?.status === 'running'
                                        ? `Checking (#${activeConflictJob.job_id})…`
                                        : activeConflictJob
                                        ? `Check queued (#${activeConflictJob.job_id})…`
                                        : 'Queueing check…'
                                      : 'AI Conflict Check'}
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => void handleSaveBrief(true)}
                                  className="text-[11px] text-[var(--cc-muted)] hover:text-[var(--cc-ink)] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Revert to verbatim excerpt
                                </button>

                                {!overview?.ai_posture.ai_enabled && (
                                  <div className="w-full text-[11px] text-[var(--cc-muted)] flex flex-wrap items-center gap-1.5 pt-0.5">
                                    <span>AI off — configure a model &amp; key to enable drafts.</span>
                                    <button
                                      type="button"
                                      onClick={() => onNavigate('/control/discovery/ai')}
                                      className="text-[var(--cc-primary)] font-semibold hover:underline cursor-pointer"
                                    >
                                      Open AI &amp; LLM setup
                                    </button>
                                  </div>
                                )}

                                {aiJobs.length > 0 && (
                                  <div className="w-full flex flex-wrap items-center gap-2 pt-1 text-[10.5px] text-[var(--cc-muted)]">
                                    {aiJobs.slice(0, 2).map((j) => (
                                      <span
                                        key={j.job_id}
                                        title={j.error ?? `${j.provider ?? ''}/${j.model ?? ''}`}
                                        className={
                                          j.status === 'failed'
                                            ? 'text-[var(--cc-critical)] font-semibold'
                                            : j.status === 'completed'
                                            ? 'text-[var(--cc-primary)] font-medium'
                                            : 'text-[var(--cc-warning)] font-medium'
                                        }
                                      >
                                        {j.job_type === 'conflict_check' ? 'Conflict' : 'Draft'} #{j.job_id}:{' '}
                                        {j.status === 'completed' ? 'Done' : j.status}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {aiConflictResult && (
                                  <div
                                    className={`w-full text-[11.5px] pt-1.5 border-t border-[var(--cc-border)] font-medium ${
                                      aiConflictResult.conflict_detected
                                        ? 'text-[var(--cc-warning)]'
                                        : 'text-[var(--cc-primary)]'
                                    }`}
                                  >
                                    {aiConflictResult.summary} ({Math.round(aiConflictResult.confidence * 100)}%)
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Category */}
                            <div className="space-y-1">
                              <label
                                htmlFor="desk-category-select"
                                className="text-[11.5px] font-semibold text-[var(--cc-ink)]"
                              >
                                Category
                              </label>
                              <select
                                id="desk-category-select"
                                value={editCategory}
                                disabled={!canReview}
                                onChange={(e) => setEditCategory(e.target.value)}
                                className="w-full h-9 px-3 cc-input text-[13px]"
                              >
                                <option value="Uncategorised">Uncategorised</option>
                                {EXCHANGE_CATEGORIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                              {Boolean(detail.cluster.category_lock) && (
                                <p className="text-[11px] text-[var(--cc-muted)]">
                                  Category locked by editor — AI drafts will keep this value.
                                </p>
                              )}
                            </div>

                            {/* Language Tabs for Spacious Editing */}
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1 overflow-x-auto" role="tablist" aria-label="Brief language">
                                  {(
                                    [
                                      { code: 'en', label: 'EN', full: 'English', ok: Boolean(titleEn.trim() && summaryEn.trim()) },
                                      { code: 'fr', label: 'FR', full: 'Français', ok: Boolean(titleFr.trim() && summaryFr.trim()) },
                                      { code: 'rw', label: 'RW', full: 'Kinyarwanda', ok: Boolean(titleRw.trim() && summaryRw.trim()) },
                                    ] as const
                                  ).map((lg) => (
                                    <button
                                      key={lg.code}
                                      type="button"
                                      role="tab"
                                      aria-selected={editLang === lg.code}
                                      title={lg.full}
                                      onClick={() => setEditLang(lg.code)}
                                      className={`h-8 px-3 rounded-[7px] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer cc-transition ${
                                        editLang === lg.code ? 'cc-tab-active' : 'cc-tab-idle'
                                      }`}
                                    >
                                      <span>{lg.full}</span>
                                      <span
                                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                          lg.ok ? 'bg-[var(--cc-primary)]' : 'bg-[var(--cc-warning)]'
                                        }`}
                                      />
                                    </button>
                                  ))}
                                </div>

                                {detail.cluster.summary_origin === 'ai_assisted' && (
                                  <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded border border-[var(--cc-accent-border)] bg-[var(--cc-accent-bg)] text-[var(--cc-primary)] whitespace-nowrap">
                                    Summary assisted · Source verified
                                  </span>
                                )}
                              </div>

                              <label className="block space-y-1.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-[12px] font-semibold text-[var(--cc-ink)]">
                                    Headline ({editLang.toUpperCase()})
                                  </span>
                                  <span className="text-[10.5px] cc-mono text-[var(--cc-subtle)]">
                                    {currentLangTitle.length} chars
                                  </span>
                                </div>
                                <input
                                  type="text"
                                  disabled={!canReview}
                                  value={currentLangTitle}
                                  onChange={(e) => setCurrentLangTitle(e.target.value)}
                                  placeholder={`Write a clear ${editLang.toUpperCase()} headline…`}
                                  className="w-full h-10 px-3 cc-input text-[13.5px] font-medium"
                                />
                              </label>

                              <label className="block space-y-1.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-[12px] font-semibold text-[var(--cc-ink)]">
                                    Summary ({editLang.toUpperCase()})
                                  </span>
                                  <span className="text-[10.5px] cc-mono text-[var(--cc-subtle)]">
                                    {currentLangSummary.length} chars
                                  </span>
                                </div>
                                <textarea
                                  rows={4}
                                  disabled={!canReview}
                                  value={currentLangSummary}
                                  onChange={(e) => setCurrentLangSummary(e.target.value)}
                                  placeholder={`Summarize the story cleanly in ${editLang.toUpperCase()}…`}
                                  className="w-full p-3 cc-input text-[13px] leading-relaxed"
                                />
                              </label>
                            </div>

                            {canReview && (
                              <div className="pt-2 border-t border-[var(--cc-border)] space-y-2.5">
                                <label className="block space-y-1">
                                  <span className="text-[11.5px] font-semibold text-[var(--cc-muted)]">
                                    Journal note (saved with your edit or publish action)
                                  </span>
                                  <input
                                    type="text"
                                    value={decisionReason}
                                    onChange={(e) => setDecisionReason(e.target.value)}
                                    placeholder="e.g. Verified source alignment and editorial clarity"
                                    className="w-full h-9 px-3 cc-input text-[12.5px]"
                                  />
                                </label>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={busyAction}
                                    onClick={() => void handleSaveBrief(false)}
                                    className="h-9 px-4 cc-btn-primary text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    Save brief
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setInspectorTab('links')}
                                    className="h-9 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <TrendingUp className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                                    Manage markets ({marketLinks.length})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setInspectorTab('sources')}
                                    className="h-9 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <Newspaper className="h-3.5 w-3.5 text-[var(--cc-muted)]" />
                                    Inspect sources ({detail.items.length})
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Live Reader Card Preview Column */}
                          <div className="xl:col-span-5">
                            <StoryCardLivePreview
                              lang={editLang}
                              headline={currentLangTitle}
                              summary={currentLangSummary}
                              category={editCategory}
                              publisherName={cleanDeskAttribution(
                                previewLeadItem?.publisher_name,
                                previewLeadItem?.item_type
                              )}
                              sourceCount={detail.items.filter((i) => !i.withdrawn).length || detail.items.length}
                              summaryOrigin={detail.cluster.summary_origin}
                              previewImageUrl={previewImg}
                              linkedMarket={matchedMarketObj}
                              linkedMarketLabel={activeApprovedMarketLink?.target_label}
                            />
                          </div>
                        </div>
                      )}

                      {inspectorTab === 'sources' && (
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h3 className="text-[13px] font-bold text-[var(--cc-ink)]">
                                Attributed Sources ({detail.items.length})
                              </h3>
                              <p className="text-[11.5px] text-[var(--cc-muted)]">
                                Split unrelated articles into their own story, lock verified assignments, or withdraw outdated sources.
                              </p>
                            </div>
                          </div>

                          {canReview && detail.items.length > 0 && (
                            <div className="cc-card-subtle px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                              <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--cc-ink)] font-medium">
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
                                      setGuidedAction({
                                        kind: 'withdraw_bulk',
                                        itemIds: Array.from(selectedItemIds),
                                        title: `${selectedItemIds.size} selected source(s) from Story #${detail.cluster.id}`,
                                      })
                                    }
                                    className="h-7.5 px-2.5 cc-btn-danger text-[11.5px] cursor-pointer disabled:opacity-50"
                                  >
                                    Withdraw selected ({selectedItemIds.size})
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyAction}
                                    onClick={() =>
                                      void handleWithdrawOrRestoreItems(Array.from(selectedItemIds), 'restore')
                                    }
                                    className="h-7.5 px-2.5 cc-btn-secondary text-[11.5px] cursor-pointer disabled:opacity-50"
                                  >
                                    Restore selected ({selectedItemIds.size})
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          <div className="space-y-3">
                            {detail.items.map((ci) => {
                              const thumbBroken = Boolean(brokenThumbs[ci.id]);
                              const isWithdrawn = Boolean(ci.withdrawn);
                              const showHash = Boolean(expandedHashes[ci.id]);
                              const cleanAttr = cleanDeskAttribution(ci.attribution_text, ci.item_type);
                              return (
                                <div
                                  key={ci.id}
                                  className={`cc-card-subtle p-4 space-y-3 ${isWithdrawn ? 'opacity-70' : ''}`}
                                >
                                  <div className="flex flex-col sm:flex-row gap-3.5">
                                    {/* Thumbnail */}
                                    <div className="sm:w-44 shrink-0 overflow-hidden rounded-[8px] border border-[var(--cc-border)] bg-[var(--cc-surface)] aspect-video sm:aspect-auto sm:h-28 flex items-center justify-center">
                                      {ci.item_type === 'youtube_video' ? (
                                        ci.thumbnail_url && !thumbBroken ? (
                                          <img
                                            src={ci.thumbnail_url}
                                            alt={ci.title}
                                            referrerPolicy="no-referrer"
                                            onError={() =>
                                              setBrokenThumbs((prev) => ({ ...prev, [ci.id]: true }))
                                            }
                                            className="w-full h-full object-cover"
                                          />
                                        ) : (
                                          <Film className="h-5 w-5 text-[var(--cc-subtle)]" />
                                        )
                                      ) : ci.thumbnail_url && !thumbBroken ? (
                                        <img
                                          src={`/api/discovery/media/item/${encodeURIComponent(String(ci.id))}`}
                                          alt={ci.title}
                                          referrerPolicy="no-referrer"
                                          onError={() =>
                                            setBrokenThumbs((prev) => ({ ...prev, [ci.id]: true }))
                                          }
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <div className="flex flex-col items-center gap-1 text-[var(--cc-subtle)] px-2 text-center">
                                          <ImagePlus className="h-4 w-4" />
                                          <span className="text-[10px]">No image</span>
                                        </div>
                                      )}
                                    </div>

                                    {/* Source Info */}
                                    <div className="min-w-0 flex-1 space-y-1.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                        <div className="flex items-center gap-2 text-[var(--cc-muted)]">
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
                                          <span className="font-semibold text-[var(--cc-ink)]">
                                            {cleanDeskAttribution(ci.publisher_name, ci.item_type)}
                                          </span>
                                          <span>·</span>
                                          <span>{itemTypeLabel(ci.item_type)}</span>
                                          <span>·</span>
                                          <span>{ci.language.toUpperCase()}</span>
                                          <span>·</span>
                                          <span className="cc-mono">{formatShortEpoch(ci.published_at)}</span>
                                          {isWithdrawn && (
                                            <span className="px-1.5 py-0.5 rounded bg-[var(--cc-warning)]/20 text-[var(--cc-warning)] font-semibold">
                                              Withdrawn
                                            </span>
                                          )}
                                          {ci.cluster_lock === 1 && (
                                            <span
                                              className="inline-flex items-center gap-1 text-[var(--cc-primary)] font-semibold"
                                              title="Protected from automated re-clustering (cluster_lock=1)"
                                            >
                                              <Lock className="h-3 w-3" />
                                              Locked
                                            </span>
                                          )}
                                        </div>

                                        <a
                                          href={ci.canonical_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="font-semibold text-[var(--cc-primary)] inline-flex items-center gap-1 hover:underline shrink-0"
                                        >
                                          Read source
                                          <ExternalLink className="h-3 w-3" />
                                        </a>
                                      </div>

                                      <h4 className="text-[14px] font-bold text-[var(--cc-ink)] leading-snug">
                                        {ci.title}
                                      </h4>
                                      <p className="text-[12px] text-[var(--cc-muted)] leading-relaxed line-clamp-3">
                                        {ci.excerpt || 'No excerpt text supplied by feed.'}
                                      </p>
                                    </div>
                                  </div>

                                  {/* Plain-language Actions Row */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--cc-border)]">
                                    <div className="flex flex-wrap items-center gap-2">
                                      {canReview && detail.items.length >= 2 && (
                                        <button
                                          type="button"
                                          disabled={busyAction}
                                          onClick={() => void handleSplitItem(ci.id, ci.title)}
                                          className="h-8 px-2.5 cc-btn-secondary text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                        >
                                          <Scissors className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                                          Split to new story
                                        </button>
                                      )}
                                      {canReview && (
                                        <button
                                          type="button"
                                          disabled={busyAction}
                                          onClick={() => void handleToggleItemLock(ci.id, ci.cluster_lock === 1)}
                                          className="h-8 px-2.5 cc-btn-secondary text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                          title={
                                            ci.cluster_lock === 1
                                              ? 'Allow automatic clustering to move this source (cluster_lock)'
                                              : 'Keep this source pinned inside this story (cluster_lock)'
                                          }
                                        >
                                          {ci.cluster_lock === 1 ? (
                                            <>
                                              <Unlock className="h-3.5 w-3.5" />
                                              Unlock
                                            </>
                                          ) : (
                                            <>
                                              <Lock className="h-3.5 w-3.5" />
                                              Lock in story
                                            </>
                                          )}
                                        </button>
                                      )}
                                      {ci.item_type === 'youtube_video' && canReview && (
                                        <button
                                          type="button"
                                          disabled={busyAction}
                                          onClick={() =>
                                            void handleToggleWatchQueue(ci.id, ci.watch_queue_item?.id)
                                          }
                                          className="h-8 px-2.5 cc-btn-secondary text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer"
                                        >
                                          <Film className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                                          {ci.watch_queue_item ? 'Remove from Watch Queue' : 'Add to Watch Queue'}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedHashes((prev) => ({
                                            ...prev,
                                            [ci.id]: !prev[ci.id],
                                          }))
                                        }
                                        className="text-[11px] text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <span>Provenance</span>
                                        <ChevronRight
                                          className={`h-3 w-3 transition-transform ${showHash ? 'rotate-90' : ''}`}
                                        />
                                      </button>
                                    </div>

                                    {canReview && (
                                      <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() =>
                                          isWithdrawn
                                            ? void handleWithdrawOrRestoreItems([ci.id], 'restore')
                                            : setGuidedAction({
                                                kind: 'withdraw_item',
                                                itemIds: [ci.id],
                                                title: ci.title,
                                              })
                                        }
                                        className={`h-8 px-3 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                          isWithdrawn ? 'cc-btn-secondary' : 'cc-btn-danger'
                                        }`}
                                      >
                                        {isWithdrawn ? 'Restore item' : 'Withdraw'}
                                      </button>
                                    )}
                                  </div>

                                  {showHash && (
                                    <div className="pt-2 border-t border-[var(--cc-border)]/70 text-[11px] text-[var(--cc-subtle)] flex flex-wrap gap-x-5 gap-y-1">
                                      <span>Attribution: {cleanAttr}</span>
                                      <span className="cc-mono">
                                        Archived evidence · SHA-256:{' '}
                                        {ci.payload_sha256 ? `${ci.payload_sha256.slice(0, 20)}…` : 'Manual snapshot'}
                                      </span>
                                      <span>
                                        Lock flag: <span className="cc-mono">cluster_lock={ci.cluster_lock === 1 ? '1' : '0'}</span>
                                      </span>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* Merge into another story */}
                          {canReview && (
                            <div className="cc-card-subtle p-4 space-y-2.5">
                              <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--cc-ink)]">
                                <GitMerge className="h-4 w-4 text-[var(--cc-primary)]" />
                                Merge into another story
                              </div>
                              <p className="text-[11.5px] text-[var(--cc-muted)]">
                                Combine duplicate coverage of the exact same event into one story.
                              </p>
                              {mergeCandidates.length === 0 ? (
                                <div className="text-[11.5px] text-[var(--cc-subtle)]">
                                  No other active clusters within ±7 days to merge into.
                                </div>
                              ) : (
                                <form onSubmit={handleMergeCluster} className="grid grid-cols-1 md:grid-cols-12 gap-2">
                                  <select
                                    aria-label="Merge target cluster"
                                    value={mergeTargetId}
                                    onChange={(e) => setMergeTargetId(e.target.value)}
                                    className="md:col-span-6 h-9 px-2.5 cc-input text-[12px]"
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
                                    className="md:col-span-4 h-9 px-2.5 cc-input text-[12px]"
                                  />
                                  <button
                                    type="submit"
                                    disabled={busyAction || !mergeTargetId}
                                    className="md:col-span-2 h-9 px-3 cc-btn-secondary text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                  >
                                    <GitMerge className="h-3.5 w-3.5" />
                                    Merge cluster
                                  </button>
                                </form>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {inspectorTab === 'links' && (
                        <div className="space-y-6">
                          {/* Section A: Attached Markets (Prediction Cards) */}
                          <section className="space-y-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <h3 className="text-[13.5px] font-bold text-[var(--cc-ink)] inline-flex items-center gap-1.5">
                                  <TrendingUp className="h-4 w-4 text-[var(--cc-primary)]" />
                                  Attached Markets (Prediction Cards)
                                </h3>
                                <p className="text-[11.5px] text-[var(--cc-muted)] mt-0.5">
                                  Prediction Card shows only while approved &amp; market is open. Attach only directly relevant markets.
                                </p>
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
                                  className="h-8 px-3 cc-btn-secondary text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                                >
                                  <ShieldAlert className="h-3.5 w-3.5 text-[var(--cc-warning)]" />
                                  Escalate Market Opportunity
                                </button>
                              )}
                            </div>

                            {marketLinks.length === 0 ? (
                              <div className="cc-card-subtle p-4 text-[12px] text-[var(--cc-muted)]">
                                No markets attached yet. Pick a live market below or escalate a new opportunity.
                              </div>
                            ) : (
                              <div className="space-y-2">
                                {marketLinks.map((lk) => {
                                  const mk = markets.find((m) => m.id === lk.target_id);
                                  return (
                                    <div
                                      key={lk.id}
                                      className="cc-card-subtle px-3.5 py-3 flex flex-wrap items-center justify-between gap-3"
                                    >
                                      <div className="min-w-0 flex-1 space-y-0.5">
                                        <div className="text-[13px] font-bold text-[var(--cc-ink)]">
                                          {lk.target_label ?? `Market #${lk.target_id}`}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--cc-muted)]">
                                          <span className="font-semibold text-[var(--cc-ink)]">
                                            {lk.link_kind === 'prediction_card' ? 'Prediction Card' : lk.link_kind}
                                          </span>
                                          <span>·</span>
                                          <span className={statusTextTone(lk.status)}>{lk.status}</span>
                                          {mk && (
                                            <>
                                              <span>·</span>
                                              <span>Market {mk.status}</span>
                                            </>
                                          )}
                                          <span>·</span>
                                          <span>by {lk.origin}</span>
                                        </div>
                                      </div>

                                      {canReview && (
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          {lk.status !== 'approved' && (
                                            <button
                                              type="button"
                                              disabled={busyAction}
                                              onClick={() => void handleSoftLinkDecision(lk.id, 'approve')}
                                              className="h-8 px-3 cc-btn-primary text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                                            >
                                              Approve link
                                            </button>
                                          )}
                                          {lk.status !== 'rejected' && (
                                            <button
                                              type="button"
                                              disabled={busyAction}
                                              onClick={() => void handleSoftLinkDecision(lk.id, 'reject')}
                                              className="h-8 px-3 cc-btn-secondary text-[11.5px] text-[var(--cc-critical)] cursor-pointer disabled:opacity-50"
                                            >
                                              {lk.status === 'approved' ? 'Remove' : 'Reject'}
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {canReview && (
                              <form
                                onSubmit={handleAttachMarketLink}
                                className="cc-card-subtle p-3.5 space-y-2.5"
                              >
                                <div className="text-[11.5px] font-bold text-[var(--cc-ink)]">
                                  Attach a Market
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                  <input
                                    type="search"
                                    value={attachMarketSearch}
                                    onChange={(e) => setAttachMarketSearch(e.target.value)}
                                    placeholder="Filter markets…"
                                    className="sm:col-span-4 h-9 px-2.5 cc-input text-[12px]"
                                  />
                                  <select
                                    aria-label="Select market to attach"
                                    value={linkTargetType === 'market' ? linkTargetId : ''}
                                    onChange={(e) => {
                                      setLinkTargetType('market');
                                      setLinkTargetId(e.target.value);
                                      setLinkKind('prediction_card');
                                    }}
                                    className="sm:col-span-5 h-9 px-2.5 cc-input text-[12px]"
                                  >
                                    {filteredMarkets.map((mk) => (
                                      <option key={mk.id} value={mk.id}>
                                        #{mk.id} {mk.title} ({mk.status})
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="submit"
                                    disabled={busyAction || !linkTargetId || linkTargetType !== 'market'}
                                    className="sm:col-span-3 h-9 px-3 cc-btn-primary text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    Attach Market
                                  </button>
                                </div>
                                <label className="inline-flex items-center gap-2 text-[11.5px] text-[var(--cc-muted)] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={attachMarketApproveNow}
                                    onChange={(e) => setAttachMarketApproveNow(e.target.checked)}
                                  />
                                  Approve &amp; display prediction card on this story immediately
                                </label>
                              </form>
                            )}
                          </section>

                          {/* Section B: Related Topics & Entities */}
                          <section className="pt-4 border-t border-[var(--cc-border)] space-y-3">
                            <div>
                              <h3 className="text-[13.5px] font-bold text-[var(--cc-ink)] inline-flex items-center gap-1.5">
                                <Link2 className="h-4 w-4 text-[var(--cc-muted)]" />
                                Related Topics &amp; Entities ({entityLinks.length})
                              </h3>
                              <p className="text-[11.5px] text-[var(--cc-muted)] mt-0.5">
                                Helps readers follow teams, leagues, companies, and institutions across Discovery.
                              </p>
                            </div>

                            {entityLinks.length === 0 ? (
                              <div className="text-[12px] text-[var(--cc-muted)]">
                                No topics or entities tagged yet.
                              </div>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                {entityLinks.map((lk) => (
                                  <div
                                    key={lk.id}
                                    className="inline-flex items-center gap-2 rounded-full border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] pl-3 pr-1.5 py-1 text-[12px]"
                                  >
                                    <span className="font-semibold text-[var(--cc-ink)]">
                                      {lk.target_label ?? `Entity #${lk.target_id}`}
                                    </span>
                                    <span className={`text-[10.5px] font-semibold ${statusTextTone(lk.status)}`}>
                                      {lk.status}
                                    </span>
                                    {canReview && lk.status !== 'approved' && (
                                      <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() => void handleSoftLinkDecision(lk.id, 'approve')}
                                        className="h-6 px-2 rounded-full bg-[var(--cc-primary)]/18 text-[var(--cc-primary)] text-[10.5px] font-bold cursor-pointer hover:bg-[var(--cc-primary)]/28"
                                      >
                                        Approve
                                      </button>
                                    )}
                                    {canReview && lk.status !== 'rejected' && (
                                      <button
                                        type="button"
                                        disabled={busyAction}
                                        onClick={() => void handleSoftLinkDecision(lk.id, 'reject')}
                                        aria-label={`Remove ${lk.target_label ?? lk.target_id}`}
                                        className="h-6 w-6 rounded-full inline-flex items-center justify-center text-[var(--cc-muted)] hover:bg-[var(--cc-critical)]/15 hover:text-[var(--cc-critical)] cursor-pointer"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}

                            {canReview && (
                              <form onSubmit={handleAttachEntityLink} className="flex flex-wrap items-center gap-2 pt-1">
                                <select
                                  aria-label="Select topic or entity"
                                  value={entityToAddId}
                                  onChange={(e) => setEntityToAddId(e.target.value)}
                                  className="h-9 px-2.5 cc-input text-[12px] min-w-[220px]"
                                >
                                  {entities.map((en) => (
                                    <option key={en.id} value={en.id}>
                                      {en.name_en} ({en.entity_type})
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="submit"
                                  disabled={busyAction || !entityToAddId}
                                  className="h-9 px-3.5 cc-btn-secondary text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  Add topic
                                </button>
                              </form>
                            )}
                          </section>
                        </div>
                      )}

                      {inspectorTab === 'journal' && (
                        <EditorialJournalTimeline revisions={detail.revisions} />
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Guided Retract / Reject / Withdraw Modal */}
            {guidedAction && (
              <GuidedDestructiveDialog
                open={Boolean(guidedAction)}
                kind={guidedAction.kind}
                subjectTitle={guidedAction.title}
                count={guidedAction.itemIds?.length ?? 1}
                busy={busyAction}
                onClose={() => setGuidedAction(null)}
                onConfirm={(reason) => {
                  if (guidedAction.kind === 'retract') {
                    return handleClusterDecision('retract', reason);
                  }
                  if (guidedAction.kind === 'reject') {
                    return handleClusterDecision('reject', reason);
                  }
                  if (guidedAction.itemIds?.length) {
                    return handleWithdrawOrRestoreItems(guidedAction.itemIds, 'withdraw', reason);
                  }
                }}
              />
            )}
          </div>
        );
      })()}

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

      {/* Guided Source-Type-Aware Add Source Modal */}
      <ModalShell
        open={addSourceOpen}
        title={addSourceStep === 'type' ? 'Add Discovery source' : `Add ${SOURCE_TYPE_CARDS.find((c) => c.kind === (feedKind === 'youtube_atom' ? 'youtube_api' : feedKind))?.title ?? 'source'}`}
        maxWidthClass="max-w-[640px]"
        onClose={() => {
          setAddSourceOpen(false);
          setAddSourceStep('type');
        }}
      >
        {addSourceStep === 'type' ? (
          <div className="space-y-4">
            <p className="text-[12.5px] text-[var(--cc-muted)]">
              Choose an integration type. Only relevant settings will be shown in the next step.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="add-source-type-grid">
              {SOURCE_TYPE_CARDS.map((card) => {
                const CardIcon = card.Icon;
                const selected = (feedKind === 'youtube_atom' ? 'youtube_api' : feedKind) === card.kind;
                return (
                  <button
                    key={card.kind}
                    type="button"
                    data-testid={`add-source-type-${card.kind}`}
                    onClick={() => {
                      setFeedKind(card.kind);
                      setAddSourceStep('details');
                    }}
                    className={`rounded-[10px] border p-4 text-left cursor-pointer cc-transition flex flex-col gap-1.5 ${
                      selected
                        ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)]'
                        : 'border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] hover:border-[var(--cc-primary)]/60 hover:bg-[var(--cc-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <CardIcon className="h-4 w-4 text-[var(--cc-primary)] shrink-0" />
                      <span className="text-[13px] font-bold text-[var(--cc-ink)]">{card.title}</span>
                    </div>
                    <p className="text-[12px] text-[var(--cc-muted)]">{card.subtitle}</p>
                    <p className="text-[11px] text-[var(--cc-subtle)] pt-1">{card.rule}</p>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <form onSubmit={handleAddSourceSubmit} className="space-y-3.5" data-testid="add-source-details-form">
            <button
              type="button"
              onClick={() => setAddSourceStep('type')}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--cc-muted)] hover:text-[var(--cc-ink)] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Change source type</span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--cc-muted)]">Source label *</span>
                <input
                  type="text"
                  required
                  value={feedName}
                  onChange={(e) => setFeedName(e.target.value)}
                  placeholder={
                    feedKind === 'x_api'
                      ? 'e.g. BNR Official'
                      : feedKind === 'youtube_api' || feedKind === 'youtube_atom'
                        ? 'e.g. Isango Star'
                        : feedKind === 'official_rss'
                          ? 'e.g. NISR Statistics Releases'
                          : 'e.g. KT Press'
                  }
                  className="w-full h-9 px-3 cc-input text-[12px]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--cc-muted)]">
                  {feedKind === 'youtube_api' || feedKind === 'youtube_atom' || feedKind === 'x_api'
                    ? 'Publisher (optional)'
                    : 'Publisher *'}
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
                      : feedKind === 'youtube_api' || feedKind === 'youtube_atom'
                        ? 'Auto from YouTube'
                        : 'e.g. KT Press'
                  }
                  className="w-full h-9 px-3 cc-input text-[12px]"
                />
              </label>
            </div>

            {feedKind === 'x_api' ? (
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--cc-muted)]">
                  Official X @handle, profile URL, or numeric user ID *
                </span>
                <input
                  type="text"
                  required
                  value={feedUrl}
                  onChange={(e) => setFeedUrl(e.target.value)}
                  placeholder="@CentralBankRw or https://x.com/CentralBankRw"
                  className="w-full h-9 px-3 cc-input text-[12px] cc-mono"
                />
              </label>
            ) : feedKind === 'youtube_api' || feedKind === 'youtube_atom' ? (
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--cc-muted)]">
                  YouTube Channel URL, @handle, or Channel ID *
                </span>
                <input
                  type="text"
                  required
                  value={feedUrl}
                  onChange={(e) => setFeedUrl(e.target.value)}
                  placeholder="https://www.youtube.com/@IsangoStar or UC…"
                  className="w-full h-9 px-3 cc-input text-[12px] cc-mono"
                />
              </label>
            ) : (
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--cc-muted)]">
                  HTTPS Feed URL *
                </span>
                <input
                  type="url"
                  required
                  value={feedUrl}
                  onChange={(e) => setFeedUrl(e.target.value)}
                  placeholder={
                    feedKind === 'official_rss'
                      ? 'https://statistics.gov.rw/rss.xml'
                      : 'https://www.ktpress.rw/feed/'
                  }
                  className="w-full h-9 px-3 cc-input text-[12px] cc-mono"
                />
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[var(--cc-muted)]">Default category</span>
                <select
                  value={feedCategory}
                  onChange={(e) => setFeedCategory(e.target.value)}
                  className="w-full h-9 px-2.5 cc-input text-[12px]"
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
                  className="w-full h-9 px-2.5 cc-input text-[12px]"
                >
                  <option value="en">English (EN)</option>
                  <option value="fr">Français (FR)</option>
                  <option value="rw">Kinyarwanda (RW)</option>
                </select>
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
                  placeholder="Leave blank to use server .env key"
                  className="w-full h-9 px-3 cc-input text-[12px] cc-mono"
                />
              </label>
            )}

            {/* Collapsible Advanced Settings */}
            <div className="rounded-[8px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)]">
              <button
                type="button"
                onClick={() => setAddAdvancedOpen((o) => !o)}
                className="w-full px-3 py-2 flex items-center justify-between text-[12px] font-medium text-[var(--cc-muted)] hover:text-[var(--cc-ink)] cursor-pointer"
              >
                <span>Advanced schedule, quota &amp; license</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${addAdvancedOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {addAdvancedOpen && (
                <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-[var(--cc-border)]">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[var(--cc-muted)]">Poll sec (0 = Manual)</span>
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
                      <span className="text-[11px] text-[var(--cc-muted)]">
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
                      <span className="text-[11px] text-[var(--cc-muted)]">Daily request limit</span>
                      <input
                        type="number"
                        min={1}
                        value={feedRequestLimit}
                        onChange={(e) => setFeedRequestLimit(e.target.value)}
                        className="w-full h-8.5 px-2.5 cc-input text-[12px] cc-mono"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--cc-muted)]">Attribution / License</span>
                    <input
                      type="text"
                      value={feedLicense}
                      onChange={(e) => setFeedLicense(e.target.value)}
                      placeholder={
                        feedKind === 'official_rss'
                          ? 'CC BY 4.0'
                          : feedKind === 'youtube_api'
                            ? 'Official YouTube Data API v3'
                            : 'Editorial attribution'
                      }
                      className="w-full h-8.5 px-2.5 cc-input text-[12px]"
                    />
                  </label>
                </div>
              )}
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--cc-muted)]">Audit reason *</span>
              <input
                type="text"
                required
                value={feedReason}
                onChange={(e) => setFeedReason(e.target.value)}
                className="w-full h-9 px-3 cc-input text-[12px]"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--cc-border)]">
              <button
                type="button"
                onClick={() => setAddSourceOpen(false)}
                className="h-9 px-3.5 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction}
                data-testid="add-source-submit-btn"
                className="h-9 px-4 cc-btn-primary text-[12px] cursor-pointer disabled:opacity-50"
              >
                {busyAction ? 'Saving…' : 'Save source'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Contextual Source Detail & Edit Slide-over Drawer */}
      {sourceDetailOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end cc-glass-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Source details"
          data-testid="source-detail-drawer"
          onClick={() => setSourceDetailOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-[600px] flex-col bg-[var(--cc-surface)] border-l border-[var(--cc-border)] shadow-2xl motion-reduce:transition-none"
          >
            {/* Sticky Drawer Header */}
            <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--cc-border)]">
              <div className="flex items-center gap-3 min-w-0">
                {sourceDetail && (
                  <SourceLogo
                    name={String(sourceDetail.config?.publisher_name || sourceDetail.name)}
                    logoUrl={sourceDetail.logo_proxy_url || sourceDetail.logo_url}
                    sourceId={sourceDetail.id}
                    size="md"
                    shape="rounded"
                    className="shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <h2 className="truncate text-[15px] font-bold text-[var(--cc-ink)]">
                    {sourceDetail ? sourceDetail.name : 'Source details'}
                  </h2>
                  {sourceDetail && (() => {
                    const st = deriveSourceState(sourceDetail);
                    const { label, tone, Icon } = sourceStateMeta(st);
                    return (
                      <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--cc-muted)] mt-0.5">
                        <span className="cc-mono">#{sourceDetail.id}</span>
                        <span>·</span>
                        <span>{sourceTypeLabel(sourceDetail)}</span>
                        <span>·</span>
                        <span className={`inline-flex items-center gap-1 font-semibold ${tone}`}>
                          <Icon className="h-3 w-3" />
                          {label}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSourceDetailOpen(false)}
                aria-label="Close source details"
                data-testid="source-drawer-close"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-[var(--cc-muted)] hover:bg-[var(--cc-surface-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-[12px]">
              {sourceDetailLoading || !sourceDetail ? (
                <div className="py-12 text-center text-[12px] text-[var(--cc-muted)]">
                  Loading source details…
                </div>
              ) : (
                <>
                  {/* Quick Operational Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleTestSource(sourceDetail.id)}
                      className="h-8.5 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Activity className="h-3.5 w-3.5" />
                      Test connection
                    </button>
                    {canReview && !sourceDetail.archived && (
                      <button
                        type="button"
                        disabled={busyAction || !sourceDetail.enabled}
                        onClick={() => void handleIngestSource(sourceDetail.id)}
                        className="h-8.5 px-3 cc-btn-primary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Refresh now
                      </button>
                    )}
                    {canAllowlist && !sourceDetail.archived && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={async () => {
                          await handleToggleSourceEnabled(sourceDetail);
                          await openSourceDetail(sourceDetail.id);
                        }}
                        className="h-8.5 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {sourceDetail.enabled ? (
                          <>
                            <PauseCircle className="h-3.5 w-3.5" />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                            Resume
                          </>
                        )}
                      </button>
                    )}
                    {canAllowlist && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={async () => {
                          await handleArchiveOrRestoreSource(sourceDetail);
                          await openSourceDetail(sourceDetail.id);
                        }}
                        className="h-8.5 px-3 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {sourceDetail.archived ? (
                          <>
                            <Undo2 className="h-3.5 w-3.5" />
                            Restore
                          </>
                        ) : (
                          <>
                            <Archive className="h-3.5 w-3.5" />
                            Archive
                          </>
                        )}
                      </button>
                    )}
                    {canAllowlist && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void openDeleteSourcePreview(sourceDetail)}
                        className="ml-auto h-8.5 px-3 cc-btn-secondary text-[12px] text-[var(--cc-critical)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}
                  </div>

                  {/* Health & Schedule Summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 cc-card-subtle p-3.5">
                    <div>
                      <div className="text-[10px] text-[var(--cc-subtle)] uppercase">Schedule</div>
                      <div className="cc-mono font-semibold text-[var(--cc-ink)] mt-0.5">
                        {sourceDetail.schedule_mode === 'manual'
                          ? 'Manual'
                          : sourceDetail.schedule_seconds
                            ? `Every ${Math.max(1, Math.round(sourceDetail.schedule_seconds / 60))}m`
                            : 'Scheduled'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--cc-subtle)] uppercase">Quota today</div>
                      <div className="cc-mono font-semibold text-[var(--cc-ink)] mt-0.5 tabular-nums">
                        {typeof sourceDetail.request_limit === 'number' && sourceDetail.request_limit > 0
                          ? `${sourceDetail.requests_used_today ?? 0}/${sourceDetail.request_limit}`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--cc-subtle)] uppercase">Last success</div>
                      <div className="cc-mono font-semibold text-[var(--cc-ink)] mt-0.5">
                        {sourceDetail.last_success ? formatShortEpoch(sourceDetail.last_success) : 'Never'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--cc-subtle)] uppercase">Next run</div>
                      <div className="cc-mono font-semibold text-[var(--cc-ink)] mt-0.5">
                        {sourceDetail.next_run ? formatShortEpoch(sourceDetail.next_run) : '—'}
                      </div>
                    </div>
                  </div>

                  {sourceDetail.last_error && (
                    <StatusBanner tone="error">{sourceDetail.last_error}</StatusBanner>
                  )}
                  {sourceDetail.backoff_until && sourceDetail.backoff_until > Date.now() / 1000 && (
                    <StatusBanner tone="warn">
                      Error backoff active until {formatShortEpoch(sourceDetail.backoff_until)}.
                    </StatusBanner>
                  )}

                  {/* Publisher / Channel Logo Upload & Preview */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] p-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <SourceLogo
                        name={String(sourceDetail.config?.publisher_name || sourceDetail.name)}
                        logoUrl={sourceDetail.logo_proxy_url || sourceDetail.logo_url}
                        sourceId={sourceDetail.id}
                        size="lg"
                        shape="rounded"
                      />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-bold text-[var(--cc-ink)]">
                          Publisher / Channel logo
                        </div>
                        <div className="text-[11px] text-[var(--cc-muted)]">
                          {sourceDetail.logo_url
                            ? 'Shown on Discover cards, stories, Watch & comments panel.'
                            : 'Upload PNG, JPEG, WebP, or GIF (max 2 MB).'}
                        </div>
                      </div>
                    </div>
                    {canAllowlist && (
                      <div className="flex items-center gap-2">
                        <input
                          ref={logoFileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          onChange={(e) => void handleSourceLogoFileChange(e)}
                          className="hidden"
                          data-testid="source-logo-file-input"
                        />
                        <button
                          type="button"
                          disabled={logoUploading}
                          onClick={() => logoFileInputRef.current?.click()}
                          data-testid="source-logo-upload-btn"
                          className="h-8.5 px-3 cc-btn-secondary text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          {logoUploading
                            ? 'Uploading…'
                            : sourceDetail.logo_url
                              ? 'Replace'
                              : 'Upload'}
                        </button>
                        {sourceDetail.logo_url && (
                          <button
                            type="button"
                            disabled={logoUploading}
                            onClick={() => void handleRemoveSourceLogo()}
                            data-testid="source-logo-remove-btn"
                            className="h-8.5 px-2.5 cc-btn-secondary text-[11.5px] text-[var(--cc-critical)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Settings Form */}
                  <form onSubmit={handleSaveSourceEdit} className="space-y-3 border-t border-[var(--cc-border)] pt-4">
                    <div className="text-[12.5px] font-bold text-[var(--cc-ink)]">Source settings</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] text-[var(--cc-muted)]">Source label</span>
                        <input
                          type="text"
                          required
                          disabled={!canAllowlist}
                          value={editSrcName}
                          onChange={(e) => setEditSrcName(e.target.value)}
                          className="w-full h-8.5 px-2.5 cc-input"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-[var(--cc-muted)]">
                          {sourceTypeKey(sourceDetail) === 'x_api'
                            ? 'X @handle / URL'
                            : sourceTypeKey(sourceDetail) === 'youtube'
                              ? 'YouTube channel URL / ID'
                              : 'HTTPS feed URL'}
                        </span>
                        <input
                          type="text"
                          required
                          disabled={!canAllowlist}
                          value={editSrcAddress}
                          onChange={(e) => setEditSrcAddress(e.target.value)}
                          className="w-full h-8.5 px-2.5 cc-input cc-mono"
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
                          className="w-full h-8.5 px-2.5 cc-input"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-[var(--cc-muted)]">Category</span>
                        <select
                          disabled={!canAllowlist}
                          value={editSrcCategory}
                          onChange={(e) => setEditSrcCategory(e.target.value)}
                          className="w-full h-8.5 px-2 cc-input"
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
                          className="w-full h-8.5 px-2 cc-input"
                        >
                          <option value="en">EN</option>
                          <option value="fr">FR</option>
                          <option value="rw">RW</option>
                        </select>
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] text-[var(--cc-muted)]">Poll sec (0 = Manual)</span>
                        <input
                          type="number"
                          min={0}
                          max={86400}
                          disabled={!canAllowlist}
                          value={editSrcPoll}
                          onChange={(e) => setEditSrcPoll(e.target.value)}
                          className="w-full h-8.5 px-2.5 cc-input cc-mono"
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
                          className="w-full h-8.5 px-2.5 cc-input cc-mono"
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
                          className="w-full h-8.5 px-2.5 cc-input cc-mono"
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
                          className="w-full h-8.5 px-2.5 cc-input"
                        />
                      </label>
                      {(sourceTypeKey(sourceDetail) === 'youtube' || sourceTypeKey(sourceDetail) === 'x_api') && (
                        <label className="block space-y-1">
                          <span className="text-[11px] text-[var(--cc-muted)]">
                            API Key / Token{' '}
                            {Boolean(sourceDetail.config?.has_custom_secret) ? '(Saved)' : '(Optional)'}
                          </span>
                          <input
                            type="password"
                            disabled={!canAllowlist || editSrcClearSecret}
                            value={editSrcApiKey}
                            onChange={(e) => setEditSrcApiKey(e.target.value)}
                            placeholder={
                              Boolean(sourceDetail.config?.has_custom_secret)
                                ? 'Blank keeps current key'
                                : 'Blank uses server .env key'
                            }
                            className="w-full h-8.5 px-2.5 cc-input cc-mono"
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
                    {sourceTypeKey(sourceDetail) === 'x_api' && (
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
                          className="flex-1 min-w-[200px] h-8.5 px-2.5 cc-input text-[11.5px]"
                        />
                        <button
                          type="submit"
                          disabled={busyAction}
                          className="h-8.5 px-4 cc-btn-primary text-[12px] cursor-pointer disabled:opacity-50"
                        >
                          Save changes
                        </button>
                      </div>
                    )}
                  </form>

                  {/* Run History */}
                  <div className="border-t border-[var(--cc-border)] pt-4 space-y-2">
                    <div className="text-[12.5px] font-bold text-[var(--cc-ink)]">
                      Recent run history ({sourceRunsHistory.length})
                    </div>
                    {sourceRunsHistory.length === 0 ? (
                      <div className="text-[11.5px] text-[var(--cc-muted)]">
                        No sync runs recorded yet for this source.
                      </div>
                    ) : (
                      <div className="overflow-x-auto max-h-60 border border-[var(--cc-border)] rounded-[8px]">
                        <table className="w-full text-left border-collapse text-[11px]">
                          <thead>
                            <tr className="cc-table-head font-semibold">
                              <th className="px-2.5 py-2">Run</th>
                              <th className="px-2.5 py-2">Outcome</th>
                              <th className="px-2.5 py-2 text-right">HTTP</th>
                              <th className="px-2.5 py-2 text-right">Items</th>
                              <th className="px-2.5 py-2">Error</th>
                              <th className="px-2.5 py-2">Started</th>
                            </tr>
                          </thead>
                          <tbody className="cc-table-body">
                            {sourceRunsHistory.map((r) => (
                              <tr key={r.id} className="cc-table-row">
                                <td className="px-2.5 py-1.5 cc-mono text-[var(--cc-subtle)]">#{r.id}</td>
                                <td className={`px-2.5 py-1.5 font-medium whitespace-nowrap ${statusTextTone(r.outcome ?? '')}`}>
                                  {humanizeStatus(r.outcome)}
                                </td>
                                <td className="px-2.5 py-1.5 text-right cc-mono">{r.http_status ?? '—'}</td>
                                <td className="px-2.5 py-1.5 text-right cc-mono">
                                  {r.records_changed ?? r.records_written ?? 0}
                                </td>
                                <td className="px-2.5 py-1.5 text-[var(--cc-critical)] max-w-[160px] truncate" title={r.error || undefined}>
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
                </>
              )}
            </div>
          </div>
        </div>
      )}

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
