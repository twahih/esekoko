export type SocialTargetType = 'market' | 'event' | 'nba_game' | 'global';

export type SocialHubTab = 'feed' | 'chats' | 'profile' | 'leaderboard';

export interface SocialPositionBadge {
  marketId: string;
  label: string;
  side: 'yes' | 'no';
  contracts?: number;
  costRwf?: number | null;
  chancePct?: number | null;
  payoutRwf?: number | null;
  league?: string;
  matchup?: string;
}

export interface SocialComboLeg {
  marketId: string;
  league: string;
  matchup: string;
  pickLabel: string;
  side: 'yes' | 'no';
  chancePct: number;
  hit?: boolean;
}

export interface SocialComboCard {
  id: string;
  title: string;
  hitCount?: number;
  legs: SocialComboLeg[];
  costRwf: number;
  payoutRwf: number;
  multiplierLabel?: string;
  status: 'open' | 'won' | 'lost';
}

export interface SocialGifItem {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
  width: number;
  height: number;
  provider: 'local' | 'giphy' | 'tenor' | 'klipy' | 'url';
}

export interface SocialPost {
  id: string;
  targetType: SocialTargetType;
  targetId: string;
  targetTitle?: string;
  category?: string;
  parentId: string | null;
  authorId: string;
  authorHandle: string;
  authorVerified?: boolean;
  body: string;
  gifUrl?: string | null;
  gifTitle?: string | null;
  positions: SocialPositionBadge[];
  combo?: SocialComboCard | null;
  reactionsCount?: number;
  status: 'active' | 'hidden';
  likesCount: number;
  replyCount: number;
  likedByMe: boolean;
  savedByMe: boolean;
  createdAt: number;
  replies: SocialPost[];
}

export interface SocialActivityItem {
  id: string;
  marketId: string;
  title: string;
  side: 'yes' | 'no';
  contracts: number;
  priceRwf: number;
  amountRwf: number;
  createdAt: number;
  trader?: string;
}

export interface SocialChatRoom {
  id: string;
  name: string;
  category: string;
  description: string;
  membersCount: number;
  scopeType: SocialTargetType;
  scopeId: string;
  isJoined: boolean;
  createdBy?: string;
}

export interface SocialChatMessage {
  id: string;
  scopeType: SocialTargetType;
  scopeId: string;
  authorId: string;
  authorHandle: string;
  body: string;
  gifUrl?: string | null;
  gifTitle?: string | null;
  positions: SocialPositionBadge[];
  createdAt: number;
}

export interface SocialReportItem {
  reportId: string;
  postId: string;
  targetType: SocialTargetType;
  targetId: string;
  body: string;
  gifUrl?: string | null;
  postStatus: 'active' | 'hidden';
  authorId: string;
  authorHandle: string;
  authorSuspended: boolean;
  reporterHandle: string;
  reason: string;
  reportStatus: 'open' | 'resolved' | 'dismissed';
  reportedAt: number;
}

export interface SocialLeaderboardEntry {
  rank: number;
  userId: string;
  handle: string;
  profitRwf: number | null;
  volumeRwf: number | null;
  copiedCount: number;
  score: number;
  category: string;
  isFollowing: boolean;
  verified?: boolean;
}

export interface SocialProfileSummary {
  userId: string;
  handle: string;
  bio?: string;
  verified?: boolean;
  followers: number;
  following: number;
  postsCount: number;
  tradesCount?: number;
  returnRwf?: number;
  volumeRwf?: number;
  rankBadge?: string;
  categories?: string[];
  leaderboardOptIn?: boolean;
  isFollowing: boolean;
  comboPositions?: SocialComboCard[];
  recommended: Array<{
    userId: string;
    handle: string;
    pnlLabel?: string;
    postsCount: number;
    isFollowing: boolean;
  }>;
}

export interface SupportMessageItem {
  id: string;
  userId: string;
  userHandle: string;
  topic: string;
  subject: string;
  body: string;
  locale: 'en' | 'fr' | 'rw';
  status: 'open' | 'in_progress' | 'resolved';
  adminNote: string;
  createdAt: number;
  resolvedAt?: number | null;
}

export interface ModerationAuditEntry {
  id: string;
  actor: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  createdAt: number;
}

export interface AttachablePositionOption {
  marketId: string;
  title: string;
  side: 'yes' | 'no';
  contracts: number;
  avgPrice?: number;
  currentValueRwf?: number;
  costRwf?: number;
  status: 'open' | 'closed';
}

export const SOCIAL_MAX_POST_LEN = 800;
export const SOCIAL_MAX_CHAT_LEN = 400;
export const SOCIAL_MAX_ATTACHED_POSITIONS = 5;
export const SOCIAL_MAX_BIO_LEN = 180;
