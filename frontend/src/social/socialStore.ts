import type {
  ModerationAuditEntry,
  SocialActivityItem,
  SocialChatMessage,
  SocialChatRoom,
  SocialComboCard,
  SocialGifItem,
  SocialLeaderboardEntry,
  SocialPositionBadge,
  SocialPost,
  SocialProfileSummary,
  SocialReportItem,
  SocialTargetType,
  SupportMessageItem,
} from './socialTypes';
import {
  SOCIAL_MAX_ATTACHED_POSITIONS,
  SOCIAL_MAX_BIO_LEN,
  SOCIAL_MAX_CHAT_LEN,
  SOCIAL_MAX_POST_LEN,
} from './socialTypes';
import { isSafeGifUrl, searchLocalGifs } from './gifCatalog';

const STORAGE_KEY = 'esekoko_social_store_v2';
const CHANNEL_NAME = 'esekoko_social_live';

interface PersistedSocialState {
  posts: SocialPost[];
  chatRooms: SocialChatRoom[];
  joinedRoomsByUser: Record<string, string[]>;
  chatMessages: SocialChatMessage[];
  likedByUser: Record<string, string[]>;
  savedByUser: Record<string, string[]>;
  blockedByUser: Record<string, string[]>;
  followingByUser: Record<string, string[]>;
  suspendedUsers: Record<string, number>;
  profileBios: Record<string, string>;
  leaderboardOptIn: Record<string, boolean>;
  reports: SocialReportItem[];
  supportMessages: SupportMessageItem[];
  auditLog: ModerationAuditEntry[];
}

const listeners = new Set<() => void>();
const rateBuckets = new Map<string, number[]>();
let channel: BroadcastChannel | null = null;

function ensureChannel() {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = () => {
      emitLocal();
    };
  }
  return channel;
}

function emitLocal() {
  for (const fn of listeners) fn();
}

function broadcast() {
  emitLocal();
  try {
    ensureChannel()?.postMessage({ ts: Date.now() });
  } catch {
    // Ignore BroadcastChannel failures in restricted iframes.
  }
}

export function subscribeSocialUpdates(cb: () => void): () => void {
  ensureChannel();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function checkRateLimit(bucket: string, limit: number, windowMs: number): string | null {
  const now = Date.now();
  const prev = (rateBuckets.get(bucket) ?? []).filter((t) => now - t < windowMs);
  if (prev.length >= limit) {
    return 'You are posting too quickly. Please wait a moment and try again.';
  }
  prev.push(now);
  rateBuckets.set(bucket, prev);
  return null;
}

export function sanitizePlainText(raw: string): string {
  // React renders text safely without raw HTML; also strip control chars.
  return raw.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim();
}

export function formatRelativeTime(tsMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 45) return 'Now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d`;
  return new Date(tsMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

interface TraderCatalogEntry {
  userId: string;
  handle: string;
  verified?: boolean;
  returnRwf: number;
  volumeRwf: number;
  tradesCount: number;
  copiedCount: number;
  rankBadge?: string;
  categories: string[];
  primaryCategory: string;
  combos: SocialComboCard[];
}

const SAMPLE_COMBOS: Record<string, SocialComboCard[]> = {
  'u-hydro': [
    {
      id: 'combo-hydro-1',
      title: '6 MARKETS COMBO',
      costRwf: 125_862,
      payoutRwf: 1_138_788,
      multiplierLabel: '9.0X',
      status: 'open',
      legs: [
        { marketId: 'nba-warriors-suns', league: 'NBA', matchup: 'GS Warriors vs PHX Suns', pickLabel: 'PHX Suns to win', side: 'yes', chancePct: 76 },
        { marketId: 'nba-wolves-nuggets', league: 'NBA', matchup: 'MIN Timberwolves vs DEN Nuggets', pickLabel: 'DEN Nuggets to win', side: 'yes', chancePct: 67 },
        { marketId: 'nba-spurs-lakers', league: 'NBA', matchup: 'SA Spurs vs LA Lakers', pickLabel: 'SA Spurs +4.5', side: 'yes', chancePct: 58 },
        { marketId: 'nba-celtics-heat', league: 'NBA', matchup: 'BOS Celtics vs MIA Heat', pickLabel: 'BOS Celtics to win', side: 'yes', chancePct: 71 },
        { marketId: 'rw-apr-rayon', league: 'RWANDA PREMIER', matchup: 'APR FC vs Rayon Sports', pickLabel: 'Over 1.5 goals', side: 'yes', chancePct: 64 },
        { marketId: 'rw-cpi-q4', league: 'ECONOMY', matchup: 'Rwanda CPI YoY', pickLabel: 'Below 6.5%', side: 'yes', chancePct: 62 },
      ],
    },
    {
      id: 'combo-hydro-2',
      title: '2 MARKETS COMBO',
      costRwf: 149_986,
      payoutRwf: 304_568,
      multiplierLabel: '2.0X',
      status: 'open',
      legs: [
        { marketId: 'rw-rain-kigali', league: 'WEATHER', matchup: 'Kigali Monthly Rainfall', pickLabel: 'Above 90mm', side: 'yes', chancePct: 69 },
        { marketId: 'rw-fx-usd', league: 'FINANCE', matchup: 'USD/RWF Quarter Close', pickLabel: 'Below 1,450', side: 'no', chancePct: 81 },
      ],
    },
  ],
  'u-disciplined': [
    {
      id: 'combo-disc-1',
      title: '5 MARKETS COMBO',
      hitCount: 5,
      costRwf: 490_903,
      payoutRwf: 3_760_985,
      multiplierLabel: '7.7X',
      status: 'won',
      legs: [
        { marketId: 'nba-spurs-lakers', league: 'NBA', matchup: 'SA Spurs vs LA Lakers', pickLabel: 'SA Spurs 1H', side: 'yes', chancePct: 54, hit: true },
        { marketId: 'nba-wolves-nuggets', league: 'NBA', matchup: 'MIN Timberwolves vs DEN Nuggets', pickLabel: 'DEN Nuggets win by over 6.5 points', side: 'yes', chancePct: 48, hit: true },
        { marketId: 'nba-sixers-knicks', league: 'NBA', matchup: 'PHI 76ers vs NY Knicks', pickLabel: 'PHI 76ers to win', side: 'yes', chancePct: 61, hit: true },
        { marketId: 'nba-celtics-heat', league: 'NBA', matchup: 'BOS Celtics vs MIA Heat', pickLabel: 'BOS Celtics to win', side: 'yes', chancePct: 72, hit: true },
        { marketId: 'rw-bnr-rate', league: 'ECONOMY', matchup: 'BNR Policy Rate', pickLabel: 'Hold steady', side: 'yes', chancePct: 83, hit: true },
      ],
    },
  ],
  'u-jarvis': [
    {
      id: 'combo-jarvis-1',
      title: '6 MARKETS COMBO',
      hitCount: 6,
      costRwf: 99_976,
      payoutRwf: 419_639,
      multiplierLabel: '4.2X',
      status: 'won',
      legs: [
        { marketId: 'nba-pelicans-raptors', league: 'NBA', matchup: 'NOP Pelicans vs TOR Raptors', pickLabel: 'TOR Raptors to win', side: 'yes', chancePct: 60, hit: true },
        { marketId: 'rw-apr-rayon', league: 'RWANDA PREMIER', matchup: 'APR FC vs Rayon Sports', pickLabel: 'APR FC to win', side: 'yes', chancePct: 63, hit: true },
        { marketId: 'rw-coffee-export', league: 'ECONOMY', matchup: 'Rwanda Coffee Exports', pickLabel: 'Up YoY', side: 'yes', chancePct: 74, hit: true },
        { marketId: 'rw-kigali-temp', league: 'WEATHER', matchup: 'Kigali Peak Temp', pickLabel: 'Above 27°C', side: 'yes', chancePct: 68, hit: true },
        { marketId: 'rw-momo-vol', league: 'COMPANIES', matchup: 'MoMo Transaction Volume', pickLabel: 'New high', side: 'yes', chancePct: 79, hit: true },
        { marketId: 'rw-fx-eur', league: 'FINANCE', matchup: 'EUR/RWF Close', pickLabel: 'Stay in band', side: 'yes', chancePct: 70, hit: true },
      ],
    },
  ],
};

const TRADER_CATALOG: TraderCatalogEntry[] = [
  {
    userId: 'u-mfn',
    handle: 'mfnimmortals',
    verified: true,
    returnRwf: 4_408_200,
    volumeRwf: 18_420_000,
    tradesCount: 142,
    copiedCount: 44_082,
    rankBadge: '#1 Overall',
    categories: ['Sports', 'Combos'],
    primaryCategory: 'Sports',
    combos: SAMPLE_COMBOS['u-disciplined'],
  },
  {
    userId: 'u-johnny',
    handle: 'Johnnytoo23.',
    returnRwf: 534_300,
    volumeRwf: 9_850_000,
    tradesCount: 118,
    copiedCount: 33_311,
    rankBadge: '#2 Overall',
    categories: ['Sports', 'Finance'],
    primaryCategory: 'Sports',
    combos: SAMPLE_COMBOS['u-hydro'],
  },
  {
    userId: 'u-carter',
    handle: 'Cartermixhaiti',
    returnRwf: 312_400,
    volumeRwf: 6_210_000,
    tradesCount: 84,
    copiedCount: 30_292,
    rankBadge: '#3 Overall',
    categories: ['Economy', 'Sports'],
    primaryCategory: 'Economy',
    combos: SAMPLE_COMBOS['u-jarvis'],
  },
  {
    userId: 'u-jarvis',
    handle: 'JarvisLandry',
    verified: true,
    returnRwf: 10_563_500,
    volumeRwf: 20_018_000,
    tradesCount: 205,
    copiedCount: 22_295,
    rankBadge: '#5 Combos',
    categories: ['Sports', 'Combos'],
    primaryCategory: 'Sports',
    combos: SAMPLE_COMBOS['u-jarvis'],
  },
  {
    userId: 'u-hydro',
    handle: 'HydroParlay',
    returnRwf: 4_604_200,
    volumeRwf: 11_272_200,
    tradesCount: 95,
    copiedCount: 20_476,
    rankBadge: '#83 Combos',
    categories: ['Sports', 'Combos'],
    primaryCategory: 'Sports',
    combos: SAMPLE_COMBOS['u-hydro'],
  },
  {
    userId: 'u-disciplined',
    handle: 'Disciplinedone',
    verified: true,
    returnRwf: 3_760_985,
    volumeRwf: 8_344_600,
    tradesCount: 73,
    copiedCount: 17_528,
    rankBadge: '#12 Combos',
    categories: ['Sports', 'Economy'],
    primaryCategory: 'Sports',
    combos: SAMPLE_COMBOS['u-disciplined'],
  },
  {
    userId: 'u-claude',
    handle: 'ClaudeLocks',
    returnRwf: 1_118_400,
    volumeRwf: 10_222_000,
    tradesCount: 64,
    copiedCount: 18_328,
    categories: ['Economy', 'Finance'],
    primaryCategory: 'Economy',
    combos: SAMPLE_COMBOS['u-hydro'],
  },
  {
    userId: 'u-frog',
    handle: 'qualified.frog0727',
    returnRwf: 4_504_700,
    volumeRwf: 121_240_000,
    tradesCount: 312,
    copiedCount: 11_286,
    categories: ['Finance', 'Companies'],
    primaryCategory: 'Finance',
    combos: SAMPLE_COMBOS['u-jarvis'],
  },
  {
    userId: 'u-bosslife831',
    handle: 'bosslife831',
    returnRwf: 564_800,
    volumeRwf: 3_398_000,
    tradesCount: 47,
    copiedCount: 10_973,
    categories: ['Sports'],
    primaryCategory: 'Sports',
    combos: SAMPLE_COMBOS['u-hydro'],
  },
  {
    userId: 'u-polar',
    handle: 'polar.firefly4597',
    returnRwf: -14_150,
    volumeRwf: 2_209_400,
    tradesCount: 28,
    copiedCount: 8_771,
    categories: ['Weather & farming', 'Economy'],
    primaryCategory: 'Weather & farming',
    combos: SAMPLE_COMBOS['u-hydro'],
  },
  {
    userId: 'u-sunflower',
    handle: 'creative.sunflower0629',
    returnRwf: 314_100,
    volumeRwf: 1_872_800,
    tradesCount: 19,
    copiedCount: 6_410,
    categories: ['Economy', 'Companies'],
    primaryCategory: 'Companies',
    combos: SAMPLE_COMBOS['u-jarvis'],
  },
  {
    userId: 'u-lastname',
    handle: 'LastnameHim',
    returnRwf: 221_200,
    volumeRwf: 3_129_000,
    tradesCount: 51,
    copiedCount: 8_602,
    categories: ['Sports'],
    primaryCategory: 'Sports',
    combos: SAMPLE_COMBOS['u-disciplined'],
  },
];

function defaultChatRooms(): SocialChatRoom[] {
  return [
    {
      id: 'room-basketball',
      name: 'Hoops & NBA Live',
      category: 'Sports',
      description: 'Live game lines, spreads, and buzzer-beater reactions.',
      membersCount: 776,
      scopeType: 'global',
      scopeId: 'room-basketball',
      isJoined: false,
    },
    {
      id: 'room-rwanda-economy',
      name: 'Kigali Macro Desk',
      category: 'Economy',
      description: 'BNR policy rate, CPI prints, and East Africa macro calls.',
      membersCount: 712,
      scopeType: 'global',
      scopeId: 'room-rwanda-economy',
      isJoined: false,
    },
    {
      id: 'room-combos',
      name: 'Combo Builders',
      category: 'Sports',
      description: 'Share multi-leg combos and check correlated market odds.',
      membersCount: 6640,
      scopeType: 'global',
      scopeId: 'room-combos',
      isJoined: false,
    },
    {
      id: 'room-weather',
      name: 'Weather & Harvests',
      category: 'Weather & farming',
      description: 'Rainfall trackers, seasonal forecasts, and coffee yields.',
      membersCount: 565,
      scopeType: 'global',
      scopeId: 'room-weather',
      isJoined: false,
    },
    {
      id: 'room-finance',
      name: 'FX & Rates Alpha',
      category: 'Finance',
      description: 'USD/RWF, Treasury yields, and regional finance markets.',
      membersCount: 447,
      scopeType: 'global',
      scopeId: 'room-finance',
      isJoined: false,
    },
  ];
}

function defaultState(): PersistedSocialState {
  const now = Date.now();
  const clutchGif = searchLocalGifs('clutch', 1)[0];
  return {
    posts: [
      {
        id: 'sp-seed-combo-1',
        targetType: 'global',
        targetId: 'global',
        targetTitle: 'NBA Multi-Leg Combo',
        category: 'Sports',
        parentId: null,
        authorId: 'u-disciplined',
        authorHandle: 'Disciplinedone',
        authorVerified: false,
        body: 'If you TAILED, LIKE/COMMENT AND LET ME KNOW SO I CAN KEEP POSTING!',
        positions: [],
        combo: SAMPLE_COMBOS['u-disciplined'][0],
        reactionsCount: 99,
        status: 'active',
        likesCount: 488,
        replyCount: 2,
        likedByMe: false,
        savedByMe: false,
        createdAt: now - 14 * 3_600_000,
        replies: [
          {
            id: 'sp-seed-combo-1-r1',
            targetType: 'global',
            targetId: 'global',
            parentId: 'sp-seed-combo-1',
            authorId: 'u-pxga',
            authorHandle: 'pxga',
            body: 'Finally, someone sharing winning calls!',
            positions: [],
            status: 'active',
            likesCount: 19,
            replyCount: 0,
            likedByMe: false,
            savedByMe: false,
            createdAt: now - 13 * 3_600_000,
            replies: [],
          },
          {
            id: 'sp-seed-combo-1-r2',
            targetType: 'global',
            targetId: 'global',
            parentId: 'sp-seed-combo-1',
            authorId: 'u-backwealthy',
            authorHandle: 'backwealthy17',
            body: 'BANG keep posting',
            positions: [],
            status: 'active',
            likesCount: 17,
            replyCount: 0,
            likedByMe: false,
            savedByMe: false,
            createdAt: now - 12 * 3_600_000,
            replies: [],
          },
        ],
      },
      {
        id: 'sp-seed-combo-2',
        targetType: 'global',
        targetId: 'global',
        targetTitle: 'Cross-Market Combo',
        category: 'Sports',
        parentId: null,
        authorId: 'u-jarvis',
        authorHandle: 'JarvisLandry',
        authorVerified: true,
        body: 'Watta dahhhh',
        positions: [],
        combo: SAMPLE_COMBOS['u-jarvis'][0],
        reactionsCount: 99,
        status: 'active',
        likesCount: 439,
        replyCount: 2,
        likedByMe: false,
        savedByMe: false,
        createdAt: now - 18 * 3_600_000,
        replies: [
          {
            id: 'sp-seed-combo-2-r1',
            targetType: 'global',
            targetId: 'global',
            parentId: 'sp-seed-combo-2',
            authorId: 'u-puffin',
            authorHandle: 'familiar.puffin2938',
            body: 'Riding this one as my hail mary',
            gifUrl: clutchGif?.url ?? null,
            gifTitle: clutchGif?.title ?? 'Clutch Moment',
            positions: [],
            status: 'active',
            likesCount: 25,
            replyCount: 0,
            likedByMe: false,
            savedByMe: false,
            createdAt: now - 17 * 3_600_000,
            replies: [],
          },
          {
            id: 'sp-seed-combo-2-r2',
            targetType: 'global',
            targetId: 'global',
            parentId: 'sp-seed-combo-2',
            authorId: 'u-jonathan',
            authorHandle: 'Jonathnlane',
            body: '@familiar.puffin2938 same lol — it hit!!',
            positions: [],
            status: 'active',
            likesCount: 4,
            replyCount: 0,
            likedByMe: false,
            savedByMe: false,
            createdAt: now - 14 * 3_600_000,
            replies: [],
          },
        ],
      },
      {
        id: 'sp-seed-1',
        targetType: 'global',
        targetId: 'global',
        targetTitle: 'Esekoko Markets',
        category: 'Sports',
        parentId: null,
        authorId: 'u-bosslife831',
        authorHandle: 'bosslife831',
        body: 'The first 3 smack for each game then smooth coasting 🚢 🌊 🌊',
        positions: [{ marketId: 'seed', label: 'Yes · MVE', side: 'yes', contracts: 12, chancePct: 60, costRwf: 720, payoutRwf: 1200 }],
        status: 'active',
        likesCount: 4,
        replyCount: 1,
        likedByMe: false,
        savedByMe: false,
        createdAt: now - 20 * 60_000,
        replies: [
          {
            id: 'sp-seed-1-r1',
            targetType: 'global',
            targetId: 'global',
            parentId: 'sp-seed-1',
            authorId: 'u-sunflower',
            authorHandle: 'creative.sunflower0629',
            body: 'kool',
            positions: [],
            status: 'active',
            likesCount: 1,
            replyCount: 0,
            likedByMe: false,
            savedByMe: false,
            createdAt: now - 2 * 60_000,
            replies: [],
          },
        ],
      },
      {
        id: 'sp-seed-2',
        targetType: 'global',
        targetId: 'global',
        targetTitle: 'Rwanda CPI & FX',
        category: 'Economy',
        parentId: null,
        authorId: 'u-polar',
        authorHandle: 'polar.firefly4597',
        body: "Let's go — liquidity on the close looks solid today.",
        positions: [{ marketId: 'rw-cpi-q4', label: 'No · CPI above 6.5%', side: 'no', contracts: 40, chancePct: 62, costRwf: 2480, payoutRwf: 4000 }],
        status: 'active',
        likesCount: 2,
        replyCount: 0,
        likedByMe: false,
        savedByMe: false,
        createdAt: now - 44 * 60_000,
        replies: [],
      },
    ],
    chatRooms: defaultChatRooms(),
    joinedRoomsByUser: {},
    chatMessages: [
      {
        id: 'sc-seed-1',
        scopeType: 'global',
        scopeId: 'global',
        authorId: 'u-lastname',
        authorHandle: 'LastnameHim',
        body: 'Watching the spread tighten right before tipoff.',
        positions: [{ marketId: 'seed', label: '5 picks · 1,000 RWF', side: 'yes' }],
        createdAt: now - 9 * 60_000,
      },
      {
        id: 'sc-seed-2',
        scopeType: 'global',
        scopeId: 'global',
        authorId: 'u-chameleon',
        authorHandle: 'amazing.chameleon9288',
        body: 'Anyone fading the early run or riding momentum?',
        positions: [{ marketId: 'seed', label: '22 picks · 500 RWF', side: 'no' }],
        createdAt: now - 4 * 60_000,
      },
      {
        id: 'sc-seed-room-1',
        scopeType: 'global',
        scopeId: 'room-basketball',
        authorId: 'u-hydro',
        authorHandle: 'HydroParlay',
        body: 'Suns vs Warriors line just moved 2 points. Watching the 2nd unit.',
        positions: [{ marketId: 'nba-warriors-suns', label: 'Yes · PHX Suns', side: 'yes' }],
        createdAt: now - 12 * 60_000,
      },
      {
        id: 'sc-seed-room-2',
        scopeType: 'global',
        scopeId: 'room-rwanda-economy',
        authorId: 'u-claude',
        authorHandle: 'ClaudeLocks',
        body: 'CPI consensus still leaning under 6.5% ahead of the NISR release.',
        positions: [{ marketId: 'rw-cpi-q4', label: 'Yes · Below 6.5%', side: 'yes' }],
        createdAt: now - 19 * 60_000,
      },
    ],
    likedByUser: {},
    savedByUser: {},
    blockedByUser: {},
    followingByUser: {},
    suspendedUsers: {},
    profileBios: {},
    leaderboardOptIn: {},
    reports: [],
    supportMessages: [],
    auditLog: [],
  };
}

let memoryState: PersistedSocialState | null = null;

function loadState(): PersistedSocialState {
  if (memoryState) return memoryState;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedSocialState>;
        memoryState = {
          ...defaultState(),
          ...parsed,
          chatRooms: parsed.chatRooms?.length ? parsed.chatRooms : defaultChatRooms(),
        };
        return memoryState;
      }
    } catch {
      // Ignore storage errors and use defaults.
    }
  }
  memoryState = defaultState();
  return memoryState;
}

function saveState(next: PersistedSocialState): void {
  memoryState = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors.
    }
  }
  broadcast();
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function decoratePost(
  post: SocialPost,
  viewerId: string,
  likedSet: Set<string>,
  savedSet: Set<string>,
  blockedSet: Set<string>
): SocialPost {
  return {
    ...post,
    likedByMe: likedSet.has(post.id),
    savedByMe: savedSet.has(post.id),
    replies: post.replies
      .filter((r) => r.status === 'active' && !blockedSet.has(r.authorId))
      .map((r) => decoratePost(r, viewerId, likedSet, savedSet, blockedSet)),
  };
}

export function listMockSocialPosts(params: {
  viewerId: string;
  scope: 'event' | 'all';
  targetType: SocialTargetType;
  targetId: string;
  seedPosts?: SocialPost[];
  filter?: 'all' | 'following' | 'saved' | 'likes' | 'replies';
  category?: string;
  authorId?: string;
}): SocialPost[] {
  const s = loadState();
  const likedSet = new Set(s.likedByUser[params.viewerId] ?? []);
  const savedSet = new Set(s.savedByUser[params.viewerId] ?? []);
  const blockedSet = new Set(s.blockedByUser[params.viewerId] ?? []);
  const followingSet = new Set(s.followingByUser[params.viewerId] ?? []);

  const allPosts = [...s.posts];
  if (params.seedPosts) {
    for (const seed of params.seedPosts) {
      if (!allPosts.some((p) => p.id === seed.id)) {
        allPosts.push(seed);
      }
    }
  }

  let items = allPosts.filter((p) => p.status === 'active' && !blockedSet.has(p.authorId));

  if (params.filter === 'saved') {
    items = items.filter((p) => savedSet.has(p.id));
  } else if (params.filter === 'following') {
    items = items.filter((p) => followingSet.has(p.authorId));
  } else if (params.filter === 'likes' && params.authorId) {
    const targetLikes = new Set(s.likedByUser[params.authorId] ?? []);
    items = items.filter((p) => targetLikes.has(p.id));
  } else if (params.filter === 'replies' && params.authorId) {
    const replies: SocialPost[] = [];
    for (const p of items) {
      for (const r of p.replies) {
        if (r.status === 'active' && r.authorId === params.authorId) {
          replies.push(r);
        }
      }
    }
    return replies.map((r) => decoratePost(r, params.viewerId, likedSet, savedSet, blockedSet));
  } else if (params.authorId) {
    items = items.filter((p) => p.authorId === params.authorId);
  } else if (params.scope === 'event') {
    const scoped = items.filter(
      (p) => p.targetType === params.targetType && p.targetId === params.targetId
    );
    items = scoped.length > 0 || !params.seedPosts ? scoped : params.seedPosts;
  }

  if (params.category && params.category !== 'All' && params.category !== 'Following') {
    const cat = params.category.toLowerCase();
    items = items.filter((p) => (p.category ?? 'Sports').toLowerCase() === cat);
  }

  return items
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) => decoratePost(p, params.viewerId, likedSet, savedSet, blockedSet));
}

export function createMockSocialPost(input: {
  viewerId: string;
  viewerHandle: string;
  targetType: SocialTargetType;
  targetId: string;
  targetTitle?: string;
  category?: string;
  parentId?: string | null;
  body: string;
  gif?: SocialGifItem | null;
  positions?: SocialPositionBadge[];
}): { ok: true; post: SocialPost } | { ok: false; error: string } {
  const s = loadState();
  if ((s.suspendedUsers[input.viewerId] ?? 0) > Date.now()) {
    return { ok: false, error: 'Your account is currently suspended from posting.' };
  }
  const rlErr = checkRateLimit(
    `post:${input.viewerId}:${input.parentId ? 'reply' : 'top'}`,
    input.parentId ? 15 : 10,
    60_000
  );
  if (rlErr) return { ok: false, error: rlErr };

  const body = sanitizePlainText(input.body);
  if (!body && !input.gif) {
    return { ok: false, error: 'Write a message or choose a GIF.' };
  }
  if (body.length > SOCIAL_MAX_POST_LEN) {
    return { ok: false, error: `Comments must be ${SOCIAL_MAX_POST_LEN} characters or fewer.` };
  }
  if (input.gif && !isSafeGifUrl(input.gif.url)) {
    return { ok: false, error: 'Invalid GIF URL.' };
  }

  const newPost: SocialPost = {
    id: uid('sp'),
    targetType: input.targetType,
    targetId: input.targetId,
    targetTitle: input.targetTitle,
    category: input.category ?? (input.targetType === 'nba_game' ? 'Sports' : 'Economy'),
    parentId: input.parentId ?? null,
    authorId: input.viewerId,
    authorHandle: input.viewerHandle,
    body,
    gifUrl: input.gif?.url ?? null,
    gifTitle: input.gif?.title ?? null,
    positions: (input.positions ?? []).slice(0, SOCIAL_MAX_ATTACHED_POSITIONS),
    status: 'active',
    likesCount: 0,
    replyCount: 0,
    likedByMe: false,
    savedByMe: false,
    createdAt: Date.now(),
    replies: [],
  };

  if (input.parentId) {
    const idx = s.posts.findIndex((p) => p.id === input.parentId);
    if (idx === -1) {
      const fallbackParent: SocialPost = {
        id: input.parentId,
        targetType: input.targetType,
        targetId: input.targetId,
        targetTitle: input.targetTitle,
        category: newPost.category,
        parentId: null,
        authorId: 'u-community',
        authorHandle: 'community.trader',
        body: '',
        positions: [],
        status: 'active',
        likesCount: 0,
        replyCount: 1,
        likedByMe: false,
        savedByMe: false,
        createdAt: Date.now() - 1000,
        replies: [newPost],
      };
      saveState({ ...s, posts: [fallbackParent, ...s.posts] });
    } else {
      const posts = [...s.posts];
      const parent = posts[idx];
      posts[idx] = {
        ...parent,
        replyCount: parent.replies.length + 1,
        replies: [...parent.replies, newPost],
      };
      saveState({ ...s, posts });
    }
  } else {
    saveState({ ...s, posts: [newPost, ...s.posts] });
  }
  return { ok: true, post: newPost };
}

export function toggleMockLike(viewerId: string, postId: string): boolean {
  const s = loadState();
  const current = new Set(s.likedByUser[viewerId] ?? []);
  const adding = !current.has(postId);
  if (adding) current.add(postId);
  else current.delete(postId);

  const delta = adding ? 1 : -1;
  const posts = s.posts.map((p) => {
    if (p.id === postId) return { ...p, likesCount: Math.max(0, p.likesCount + delta) };
    if (p.replies.some((r) => r.id === postId)) {
      return {
        ...p,
        replies: p.replies.map((r) =>
          r.id === postId ? { ...r, likesCount: Math.max(0, r.likesCount + delta) } : r
        ),
      };
    }
    return p;
  });

  saveState({
    ...s,
    posts,
    likedByUser: { ...s.likedByUser, [viewerId]: Array.from(current) },
  });
  return adding;
}

export function toggleMockSave(viewerId: string, postId: string): boolean {
  const s = loadState();
  const current = new Set(s.savedByUser[viewerId] ?? []);
  const adding = !current.has(postId);
  if (adding) current.add(postId);
  else current.delete(postId);
  saveState({
    ...s,
    savedByUser: { ...s.savedByUser, [viewerId]: Array.from(current) },
  });
  return adding;
}

export function blockMockUser(viewerId: string, targetUserId: string): void {
  if (viewerId === targetUserId) return;
  const s = loadState();
  const current = new Set(s.blockedByUser[viewerId] ?? []);
  current.add(targetUserId);
  saveState({
    ...s,
    blockedByUser: { ...s.blockedByUser, [viewerId]: Array.from(current) },
  });
}

export function unblockMockUser(viewerId: string, targetUserId: string): void {
  const s = loadState();
  const current = new Set(s.blockedByUser[viewerId] ?? []);
  current.delete(targetUserId);
  saveState({
    ...s,
    blockedByUser: { ...s.blockedByUser, [viewerId]: Array.from(current) },
  });
}

export function toggleMockFollow(viewerId: string, targetUserId: string): boolean {
  if (viewerId === targetUserId) return false;
  const s = loadState();
  const current = new Set(s.followingByUser[viewerId] ?? []);
  const adding = !current.has(targetUserId);
  if (adding) current.add(targetUserId);
  else current.delete(targetUserId);
  saveState({
    ...s,
    followingByUser: { ...s.followingByUser, [viewerId]: Array.from(current) },
  });
  return adding;
}

export function listMockChatRooms(viewerId: string): SocialChatRoom[] {
  const s = loadState();
  const joined = new Set(s.joinedRoomsByUser[viewerId] ?? []);
  return s.chatRooms.map((room) => ({
    ...room,
    isJoined: joined.has(room.id),
    membersCount: room.membersCount + (joined.has(room.id) ? 1 : 0),
  }));
}

export function toggleMockJoinRoom(viewerId: string, roomId: string): boolean {
  const s = loadState();
  const joined = new Set(s.joinedRoomsByUser[viewerId] ?? []);
  const joining = !joined.has(roomId);
  if (joining) joined.add(roomId);
  else joined.delete(roomId);
  saveState({
    ...s,
    joinedRoomsByUser: { ...s.joinedRoomsByUser, [viewerId]: Array.from(joined) },
  });
  return joining;
}

export function createMockChatRoom(input: {
  viewerId: string;
  viewerHandle: string;
  name: string;
  category: string;
  description?: string;
}): { ok: true; room: SocialChatRoom } | { ok: false; error: string } {
  const name = sanitizePlainText(input.name);
  if (name.length < 3 || name.length > 48) {
    return { ok: false, error: 'Room name must be between 3 and 48 characters.' };
  }
  const s = loadState();
  const id = uid('room');
  const room: SocialChatRoom = {
    id,
    name,
    category: input.category || 'Sports',
    description: sanitizePlainText(input.description ?? '').slice(0, 140),
    membersCount: 1,
    scopeType: 'global',
    scopeId: id,
    isJoined: true,
    createdBy: input.viewerHandle,
  };
  const joined = Array.from(new Set([...(s.joinedRoomsByUser[input.viewerId] ?? []), id]));
  saveState({
    ...s,
    chatRooms: [room, ...s.chatRooms],
    joinedRoomsByUser: { ...s.joinedRoomsByUser, [input.viewerId]: joined },
  });
  return { ok: true, room };
}

export function reportMockPost(input: {
  post: SocialPost;
  reporterHandle: string;
  reason: string;
}): { ok: true; reportId: string } | { ok: false; error: string } {
  const reason = sanitizePlainText(input.reason);
  if (reason.length < 3) {
    return { ok: false, error: 'Please include a short reason for your report.' };
  }
  const s = loadState();
  const item: SocialReportItem = {
    reportId: uid('rep'),
    postId: input.post.id,
    targetType: input.post.targetType,
    targetId: input.post.targetId,
    body: input.post.body,
    gifUrl: input.post.gifUrl ?? null,
    postStatus: input.post.status,
    authorId: input.post.authorId,
    authorHandle: input.post.authorHandle,
    authorSuspended: (s.suspendedUsers[input.post.authorId] ?? 0) > Date.now(),
    reporterHandle: input.reporterHandle,
    reason: reason.slice(0, 400),
    reportStatus: 'open',
    reportedAt: Date.now(),
  };
  saveState({ ...s, reports: [item, ...s.reports] });
  return { ok: true, reportId: item.reportId };
}

export function listMockModerationQueue(): {
  reports: SocialReportItem[];
  auditLog: ModerationAuditEntry[];
} {
  const s = loadState();
  const reports = s.reports.map((r) => ({
    ...r,
    authorSuspended: (s.suspendedUsers[r.authorId] ?? 0) > Date.now(),
  }));
  return { reports, auditLog: s.auditLog };
}

export function moderateMockPost(input: {
  postId: string;
  reportId?: string;
  action: 'hide' | 'restore' | 'dismiss' | 'suspend';
  authorId?: string;
  actor: string;
  reason: string;
  days?: number;
}): void {
  const s = loadState();
  let posts = s.posts;
  let reports = s.reports;
  const suspendedUsers = { ...s.suspendedUsers };

  if (input.action === 'hide') {
    posts = posts.map((p) => {
      if (p.id === input.postId) return { ...p, status: 'hidden' };
      return {
        ...p,
        replies: p.replies.map((r) => (r.id === input.postId ? { ...r, status: 'hidden' } : r)),
      };
    });
    reports = reports.map((r) =>
      r.postId === input.postId ? { ...r, postStatus: 'hidden', reportStatus: 'resolved' } : r
    );
  } else if (input.action === 'restore') {
    posts = posts.map((p) => {
      if (p.id === input.postId) return { ...p, status: 'active' };
      return {
        ...p,
        replies: p.replies.map((r) => (r.id === input.postId ? { ...r, status: 'active' } : r)),
      };
    });
    reports = reports.map((r) => (r.postId === input.postId ? { ...r, postStatus: 'active' } : r));
  } else if (input.action === 'dismiss' && input.reportId) {
    reports = reports.map((r) =>
      r.reportId === input.reportId ? { ...r, reportStatus: 'dismissed' } : r
    );
  } else if (input.action === 'suspend' && input.authorId) {
    suspendedUsers[input.authorId] = Date.now() + (input.days ?? 7) * 86_400_000;
  }

  const auditEntry: ModerationAuditEntry = {
    id: uid('aud'),
    actor: input.actor,
    action: `moderation.${input.action}`,
    targetType: input.action === 'suspend' ? 'user' : 'social_post',
    targetId: input.action === 'suspend' ? input.authorId ?? '' : input.postId,
    reason: sanitizePlainText(input.reason) || 'Moderated by admin',
    createdAt: Date.now(),
  };
  saveState({ ...s, posts, reports, suspendedUsers, auditLog: [auditEntry, ...s.auditLog] });
}

export function listMockChatMessages(params: {
  viewerId: string;
  scopeType: SocialTargetType;
  scopeId: string;
}): { items: SocialChatMessage[]; membersCount: number } {
  const s = loadState();
  const blocked = new Set(s.blockedByUser[params.viewerId] ?? []);
  const items = s.chatMessages
    .filter((m) => m.scopeType === params.scopeType && m.scopeId === params.scopeId && !blocked.has(m.authorId))
    .sort((a, b) => a.createdAt - b.createdAt);
  const matchingRoom = s.chatRooms.find((r) => r.scopeId === params.scopeId);
  const authors = new Set(items.map((m) => m.authorId));
  return {
    items,
    membersCount: matchingRoom ? matchingRoom.membersCount : Math.max(12, authors.size + 11),
  };
}

export function sendMockChatMessage(input: {
  viewerId: string;
  viewerHandle: string;
  scopeType: SocialTargetType;
  scopeId: string;
  body: string;
  gif?: SocialGifItem | null;
  positions?: SocialPositionBadge[];
}): { ok: true; message: SocialChatMessage } | { ok: false; error: string } {
  const s = loadState();
  if ((s.suspendedUsers[input.viewerId] ?? 0) > Date.now()) {
    return { ok: false, error: 'Your account is currently suspended from chat.' };
  }
  const rlErr = checkRateLimit(`chat:${input.viewerId}`, 25, 60_000);
  if (rlErr) return { ok: false, error: rlErr };
  const body = sanitizePlainText(input.body);
  if (!body && !input.gif) return { ok: false, error: 'Type a message or pick a GIF.' };
  if (body.length > SOCIAL_MAX_CHAT_LEN) {
    return { ok: false, error: `Chat messages must be ${SOCIAL_MAX_CHAT_LEN} characters or fewer.` };
  }
  if (input.gif && !isSafeGifUrl(input.gif.url)) {
    return { ok: false, error: 'Invalid GIF URL.' };
  }
  const msg: SocialChatMessage = {
    id: uid('sc'),
    scopeType: input.scopeType,
    scopeId: input.scopeId,
    authorId: input.viewerId,
    authorHandle: input.viewerHandle,
    body,
    gifUrl: input.gif?.url ?? null,
    gifTitle: input.gif?.title ?? null,
    positions: (input.positions ?? []).slice(0, 2),
    createdAt: Date.now(),
  };
  saveState({ ...s, chatMessages: [...s.chatMessages, msg] });
  return { ok: true, message: msg };
}

export function submitMockSupportMessage(input: {
  userId: string;
  userHandle: string;
  topic: string;
  subject: string;
  body: string;
  locale: 'en' | 'fr' | 'rw';
}): { ok: true; message: SupportMessageItem } | { ok: false; error: string } {
  const rlErr = checkRateLimit(`support:${input.userId}`, 5, 3_600_000);
  if (rlErr) return { ok: false, error: rlErr };
  const subject = sanitizePlainText(input.subject);
  const body = sanitizePlainText(input.body);
  if (subject.length < 3) return { ok: false, error: 'Subject must be at least 3 characters.' };
  if (body.length < 10) return { ok: false, error: 'Message must be at least 10 characters.' };
  const s = loadState();
  const msg: SupportMessageItem = {
    id: uid('sup'),
    userId: input.userId,
    userHandle: input.userHandle,
    topic: input.topic || 'general',
    subject: subject.slice(0, 160),
    body: body.slice(0, 2000),
    locale: input.locale,
    status: 'open',
    adminNote: '',
    createdAt: Date.now(),
  };
  saveState({ ...s, supportMessages: [msg, ...s.supportMessages] });
  return { ok: true, message: msg };
}

export function listMockSupportMessages(viewerId?: string): SupportMessageItem[] {
  const s = loadState();
  if (!viewerId) return s.supportMessages;
  return s.supportMessages.filter((m) => m.userId === viewerId);
}

export function resolveMockSupportMessage(input: {
  id: string;
  status: 'in_progress' | 'resolved';
  adminNote: string;
  actor: string;
}): void {
  const s = loadState();
  const supportMessages = s.supportMessages.map((m) =>
    m.id === input.id
      ? {
          ...m,
          status: input.status,
          adminNote: sanitizePlainText(input.adminNote).slice(0, 600),
          resolvedAt: input.status === 'resolved' ? Date.now() : null,
        }
      : m
  );
  const auditEntry: ModerationAuditEntry = {
    id: uid('aud'),
    actor: input.actor,
    action: `support.${input.status}`,
    targetType: 'support_message',
    targetId: input.id,
    reason: sanitizePlainText(input.adminNote) || `Marked ${input.status}`,
    createdAt: Date.now(),
  };
  saveState({ ...s, supportMessages, auditLog: [auditEntry, ...s.auditLog] });
}

export function updateMockProfileBio(viewerId: string, bio: string): void {
  const s = loadState();
  saveState({
    ...s,
    profileBios: {
      ...s.profileBios,
      [viewerId]: sanitizePlainText(bio).slice(0, SOCIAL_MAX_BIO_LEN),
    },
  });
}

export function getMockLeaderboardOptIn(viewerId: string): boolean {
  const s = loadState();
  return Boolean(s.leaderboardOptIn[viewerId]);
}

export function setMockLeaderboardOptIn(viewerId: string, optIn: boolean): void {
  const s = loadState();
  saveState({
    ...s,
    leaderboardOptIn: { ...s.leaderboardOptIn, [viewerId]: optIn },
  });
}

export function listMockLeaderboard(params: {
  viewerId: string;
  viewerHandle: string;
  timeframe: '7d' | '30d' | 'all';
  category: string;
  sort: 'profit' | 'volume' | 'copied';
}): SocialLeaderboardEntry[] {
  const s = loadState();
  const following = new Set(s.followingByUser[params.viewerId] ?? []);
  const mult = params.timeframe === '30d' ? 2.4 : params.timeframe === 'all' ? 5.1 : 1;

  const base: SocialLeaderboardEntry[] = TRADER_CATALOG.map((t) => ({
    rank: 0,
    userId: t.userId,
    handle: t.handle,
    verified: t.verified,
    profitRwf: Math.round(t.returnRwf * mult),
    volumeRwf: Math.round(t.volumeRwf * mult),
    copiedCount: Math.round(t.copiedCount * (params.timeframe === 'all' ? 2.2 : params.timeframe === '30d' ? 1.5 : 1)),
    score: 0,
    category: t.primaryCategory,
    isFollowing: following.has(t.userId),
  }));

  if (s.leaderboardOptIn[params.viewerId]) {
    const myPosts = s.posts.filter((p) => p.authorId === params.viewerId).length;
    base.push({
      rank: 0,
      userId: params.viewerId,
      handle: params.viewerHandle || 'You',
      profitRwf: 0,
      volumeRwf: 0,
      copiedCount: myPosts * 2,
      score: 0,
      category: 'Sports',
      isFollowing: false,
    });
  }

  const filtered =
    params.category === 'All categories'
      ? base
      : base.filter((e) => e.category.toLowerCase() === params.category.toLowerCase());

  filtered.sort((a, b) => {
    if (params.sort === 'profit') return (b.profitRwf ?? 0) - (a.profitRwf ?? 0);
    if (params.sort === 'volume') return (b.volumeRwf ?? 0) - (a.volumeRwf ?? 0);
    return b.copiedCount - a.copiedCount;
  });

  return filtered.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
    score:
      params.sort === 'profit'
        ? entry.profitRwf ?? 0
        : params.sort === 'volume'
          ? entry.volumeRwf ?? 0
          : entry.copiedCount,
  }));
}

export function getMockProfile(
  viewerId: string,
  handle: string,
  authorId: string
): SocialProfileSummary {
  const s = loadState();
  const following = new Set(s.followingByUser[viewerId] ?? []);
  const catalog = TRADER_CATALOG.find((t) => t.userId === authorId || t.handle.toLowerCase() === handle.toLowerCase());

  let followers = catalog ? Math.max(0, Math.round(catalog.copiedCount / 40)) : 0;
  for (const list of Object.values(s.followingByUser)) {
    if (list.includes(authorId)) followers += 1;
  }

  const postsCount = s.posts.filter((p) => p.authorId === authorId && p.status === 'active').length;
  const recommendedBase = [
    { userId: 'u-jarvis', handle: 'JarvisLandry', pnlLabel: '+105,635 RWF', postsCount: 12 },
    { userId: 'u-frog', handle: 'qualified.frog0727', pnlLabel: '+45,047 RWF', postsCount: 8 },
    { userId: 'u-claude', handle: 'ClaudeLocks', pnlLabel: '+11,184 RWF', postsCount: 6 },
    { userId: 'u-hydro', handle: 'HydroParlay', pnlLabel: '+46,042 RWF', postsCount: 10 },
    { userId: 'u-johnny', handle: 'Johnnytoo23.', pnlLabel: '+5,343 RWF', postsCount: 9 },
  ];

  const isSelf = authorId === viewerId;

  return {
    userId: catalog?.userId ?? authorId,
    handle: catalog?.handle ?? handle,
    bio: s.profileBios[authorId] ?? '',
    verified: catalog?.verified ?? false,
    followers,
    following: (s.followingByUser[authorId] ?? []).length,
    postsCount: isSelf ? postsCount : Math.max(postsCount, catalog ? 10 : 1),
    tradesCount: catalog?.tradesCount ?? 0,
    returnRwf: catalog?.returnRwf ?? 0,
    volumeRwf: catalog?.volumeRwf ?? 0,
    rankBadge: catalog?.rankBadge,
    categories: catalog?.categories ?? [],
    leaderboardOptIn: Boolean(s.leaderboardOptIn[authorId]),
    isFollowing: following.has(catalog?.userId ?? authorId),
    comboPositions: catalog?.combos ?? [],
    recommended: recommendedBase
      .filter((r) => r.userId !== (catalog?.userId ?? authorId))
      .slice(0, 5)
      .map((r) => ({ ...r, isFollowing: following.has(r.userId) })),
  };
}

export function getRecommendedTraders(viewerId: string): SocialProfileSummary['recommended'] {
  const s = loadState();
  const following = new Set(s.followingByUser[viewerId] ?? []);
  return [
    { userId: 'u-jarvis', handle: 'JarvisLandry', pnlLabel: '+105,635 RWF', postsCount: 12, isFollowing: following.has('u-jarvis') },
    { userId: 'u-frog', handle: 'qualified.frog0727', pnlLabel: '+45,047 RWF', postsCount: 8, isFollowing: following.has('u-frog') },
    { userId: 'u-claude', handle: 'ClaudeLocks', pnlLabel: '+11,184 RWF', postsCount: 6, isFollowing: following.has('u-claude') },
    { userId: 'u-hydro', handle: 'HydroParlay', pnlLabel: '+46,042 RWF', postsCount: 10, isFollowing: following.has('u-hydro') },
    { userId: 'u-johnny', handle: 'Johnnytoo23.', pnlLabel: '+5,343 RWF', postsCount: 9, isFollowing: following.has('u-johnny') },
  ];
}

export function searchMockGifs(query = '', limit = 12): SocialGifItem[] {
  return searchLocalGifs(query, limit);
}

export function filterMockActivity(
  items: SocialActivityItem[],
  minAmountRwf: number
): SocialActivityItem[] {
  if (minAmountRwf <= 0) return items;
  return items.filter((a) => a.amountRwf >= minAmountRwf);
}
