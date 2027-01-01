import type { Locale } from '../i18n';
import type { ExchangeState } from '../types';
import { getMarketPrices, normalizeGroupChances } from '../utils/marketPricing';
import type {
  GenericPredictionOutcome,
  GenericPredictionPick,
  GenericPredictionStatus,
} from './PredictionSplitControl';
import type { DiscoveryPredictionCard, DiscoveryPredictionOption } from './types';

export interface PredictionBreakdown {
  qty: number;
  pricePerContract: number;
  feePerContract: number;
  subtotal: number;
  totalFees: number;
  cost: number;
  possibleReturn: number;
  possibleProfit: number;
  possibleLoss: number;
}

/**
 * Strict display gate for the plain-language Prediction Card:
 * Visible ONLY when the editorial link is approved AND the linked market is open
 * (and has not passed closes_at) with at least one selectable option.
 */
export function isPredictionCardVisible(
  card: DiscoveryPredictionCard | null | undefined,
  nowEpochSeconds: number = Date.now() / 1000
): card is DiscoveryPredictionCard {
  if (!card) return false;
  if (card.link_status && card.link_status !== 'approved') return false;
  if (card.market_status && card.market_status !== 'open') return false;
  if (!Number.isFinite(card.closes_at) || card.closes_at <= nowEpochSeconds) return false;
  if (!Array.isArray(card.options) || card.options.length === 0) return false;
  return true;
}

/**
 * Approved-link display gate: shows open cards as interactive AND paused/closed/settled
 * cards with their status label (disabled so they cannot be ordered). Never shows
 * unapproved ('suggested' / 'rejected') or draft links.
 */
export function isPredictionCardRenderable(
  card: DiscoveryPredictionCard | null | undefined
): card is DiscoveryPredictionCard {
  if (!card) return false;
  if (card.link_status && card.link_status !== 'approved') return false;
  if (card.market_status === 'draft') return false;
  if (!Array.isArray(card.options) || card.options.length === 0) return false;
  return true;
}

export function resolvePredictionStatus(
  card: DiscoveryPredictionCard,
  exchangeState?: ExchangeState | null,
  nowEpochSeconds: number = Date.now() / 1000
): GenericPredictionStatus {
  const backendStatus = card.market_status;
  if (backendStatus && backendStatus !== 'open' && backendStatus !== 'draft') {
    return backendStatus;
  }
  if (exchangeState) {
    const liveMatches = card.options
      .map((opt) => exchangeState.markets.find((m) => String(m.id) === String(opt.market_id)))
      .filter((m): m is NonNullable<typeof m> => Boolean(m));
    if (liveMatches.length > 0) {
      const anyOpen = liveMatches.some((m) => m.status === 'open' && m.closesAt > nowEpochSeconds);
      if (!anyOpen) {
        const statuses = new Set<string>(liveMatches.map((m) => String(m.status)));
        if (statuses.has('paused')) return 'paused';
        if (statuses.has('settled') || statuses.has('determined')) return 'settled';
        if (statuses.has('voided')) return 'voided';
        return 'closed';
      }
    }
  }
  if (Number.isFinite(card.closes_at) && card.closes_at <= nowEpochSeconds) {
    return 'closed';
  }
  return 'open';
}

/**
 * Maps a DiscoveryPredictionCard to strictly generic PredictionSplitControl data.
 * Uses the EXISTING live ExchangeState + getMarketPrices / normalizeGroupChances
 * as the single source of truth so feed odds always match the market page.
 */
export function mapCardToSplitControlData(
  card: DiscoveryPredictionCard,
  locale: Locale,
  exchangeState?: ExchangeState | null,
  nowEpochSeconds: number = Date.now() / 1000
): {
  question: string;
  contextLine: string;
  status: GenericPredictionStatus;
  neutralPair: boolean;
  outcomes: GenericPredictionOutcome[];
  userPick: GenericPredictionPick | null;
} {
  const status = resolvePredictionStatus(card, exchangeState, nowEpochSeconds);

  // Pull live market prices when available; fall back to backend snapshot (never defaults to 50%)
  const rawProbs: Array<number | null> = card.options.map((opt) => {
    if (exchangeState) {
      const liveM = exchangeState.markets.find((m) => String(m.id) === String(opt.market_id));
      if (liveM) {
        const snap = getMarketPrices(exchangeState, liveM, opt.side);
        if (snap.chancePct !== null) {
          return opt.side === 'yes' ? snap.chancePct : 100 - snap.chancePct;
        }
        return null;
      }
    }
    if (opt.has_price === false) return null;
    if (typeof opt.probability_pct === 'number' && Number.isFinite(opt.probability_pct)) {
      return Math.max(0, Math.min(100, Math.round(opt.probability_pct)));
    }
    return null;
  });

  // Normalize mutually-exclusive outcomes (including 2-way binary and 3-way events) to sum to exactly 100%
  const shouldNormalize =
    (card.mutually_exclusive || card.options.length === 2) &&
    rawProbs.length >= 2 &&
    rawProbs.every((p): p is number => p !== null);
  const finalProbs = shouldNormalize
    ? normalizeGroupChances(rawProbs as number[])
    : rawProbs;

  const outcomes: GenericPredictionOutcome[] = card.options.map((opt, idx) => {
    const label = pickLocalizedText(locale, opt.label_en, opt.label_fr, opt.label_rw);
    let askPrice: number | null = opt.ask_price;
    if (exchangeState) {
      const liveM = exchangeState.markets.find((m) => String(m.id) === String(opt.market_id));
      if (liveM) {
        const snap = getMarketPrices(exchangeState, liveM, opt.side);
        if (snap.sideAsk !== null) askPrice = snap.sideAsk;
      }
    }
    return {
      id: `${opt.market_id}-${opt.side}-${idx}`,
      label,
      percentage: finalProbs[idx] ?? null,
      marketId: String(opt.market_id),
      side: opt.side,
      askPrice,
    };
  });

  // Determine neutral Yes/No styling generically from labels / flag (no category checks inside component)
  const isNeutralYesNo =
    Boolean(card.is_yes_no) ||
    (card.options.length === 2 &&
      card.options[0].label_en.trim().toLowerCase() === 'yes' &&
      card.options[1].label_en.trim().toLowerCase() === 'no');

  // Derive question & context strictly from the market payload
  const question = card.question_en
    ? pickLocalizedText(locale, card.question_en, card.question_fr, card.question_rw)
    : pickLocalizedText(locale, card.title_en, card.title_fr, card.title_rw);

  const contextLine = card.context_line_en
    ? pickLocalizedText(locale, card.context_line_en, card.context_line_fr, card.context_line_rw)
    : '';

  // Live user pick from ExchangeState.positions (Record keyed by marketId; falls back to backend user_pick)
  let userPick: GenericPredictionPick | null = null;
  if (exchangeState && exchangeState.positions) {
    for (const opt of outcomes) {
      const pos = exchangeState.positions[opt.marketId];
      if (!pos) continue;
      const qty = opt.side === 'yes' ? pos.yes : pos.no;
      if (qty > 0) {
        userPick = {
          marketId: opt.marketId,
          side: opt.side,
          label: opt.label,
          qty,
        };
        break;
      }
    }
  }
  if (!userPick && card.user_pick && card.user_pick.qty > 0) {
    const matchedOpt = outcomes.find(
      (o) => o.marketId === String(card.user_pick!.market_id) && o.side === card.user_pick!.side
    );
    const pickLabel = matchedOpt
      ? matchedOpt.label
      : pickLocalizedText(
          locale,
          card.user_pick.label_en || (card.user_pick.side === 'yes' ? 'Yes' : 'No'),
          card.user_pick.label_fr,
          card.user_pick.label_rw
        );
    userPick = {
      marketId: String(card.user_pick.market_id),
      side: card.user_pick.side,
      label: pickLabel,
      qty: card.user_pick.qty,
    };
  }

  return {
    question,
    contextLine,
    status,
    neutralPair: isNeutralYesNo,
    outcomes,
    userPick,
  };
}

/**
 * Maps a normalized 1..99 percentage into plain-language odds phrasing (EN / FR / RW).
 */
export function formatPlainOdds(probabilityPct: number, locale: Locale): string {
  const pct = Math.max(1, Math.min(99, Math.round(probabilityPct)));
  if (pct >= 80) {
    if (locale === 'fr') return 'environ 4 sur 5';
    if (locale === 'rw') return 'hafi 4 kuri 5';
    return 'about 4 in 5';
  }
  if (pct >= 70) {
    if (locale === 'fr') return 'environ 3 sur 4';
    if (locale === 'rw') return 'hafi 3 kuri 4';
    return 'about 3 in 4';
  }
  if (pct >= 60) {
    if (locale === 'fr') return 'environ 2 sur 3';
    if (locale === 'rw') return 'hafi 2 kuri 3';
    return 'about 2 in 3';
  }
  if (pct >= 45) {
    if (locale === 'fr') return 'environ 1 sur 2';
    if (locale === 'rw') return 'hafi 1 kuri 2';
    return 'about 1 in 2';
  }
  if (pct >= 30) {
    if (locale === 'fr') return 'environ 1 sur 3';
    if (locale === 'rw') return 'hafi 1 kuri 3';
    return 'about 1 in 3';
  }
  if (pct >= 22) {
    if (locale === 'fr') return 'environ 1 sur 4';
    if (locale === 'rw') return 'hafi 1 kuri 4';
    return 'about 1 in 4';
  }
  if (pct >= 15) {
    if (locale === 'fr') return 'environ 1 sur 5';
    if (locale === 'rw') return 'hafi 1 kuri 5';
    return 'about 1 in 5';
  }
  if (locale === 'fr') return 'moins de 1 sur 6';
  if (locale === 'rw') return 'munsi ya 1 kuri 6';
  return 'less than 1 in 6';
}

/**
 * Exact pre-confirmation Cost / Possible return / Possible loss math for binary RWF 100 payout contracts.
 */
export function computePredictionBreakdown(
  option: Pick<DiscoveryPredictionOption, 'ask_price' | 'fee_per_contract'>,
  rawQty: number
): PredictionBreakdown {
  const qty = Math.max(1, Math.floor(Number.isFinite(rawQty) ? rawQty : 1));
  const rawPrice = typeof option.ask_price === 'number' && Number.isFinite(option.ask_price) ? option.ask_price : 50;
  const pricePerContract = Math.max(1, Math.min(99, Math.round(rawPrice)));
  const feePerContract = Math.max(0, Math.round(option.fee_per_contract));
  const subtotal = qty * pricePerContract;
  const totalFees = qty * feePerContract;
  const cost = subtotal + totalFees;
  const possibleReturn = qty * 100;
  const possibleProfit = possibleReturn - cost;
  const possibleLoss = cost;
  return {
    qty,
    pricePerContract,
    feePerContract,
    subtotal,
    totalFees,
    cost,
    possibleReturn,
    possibleProfit,
    possibleLoss,
  };
}

export function getPredictionCopy(locale: Locale) {
  if (locale === 'fr') {
    return {
      badge: 'Marché lié',
      headline: 'Qui pensez-vous va gagner ?',
      binaryHeadline: 'Que pensez-vous qu’il va se passer ?',
      beforeConfirm: 'Avant de confirmer',
      cost: 'Coût',
      possibleReturn: 'Gain possible',
      possibleLoss: 'Perte possible',
      contractsLabel: 'Contrats',
      feeNote: (fee: number) => `incl. frais de RWF ${fee}/contrat`,
      confirm: 'Confirmer la prévision',
      openTicket: 'Ouvrir le marché',
      verifyToTrade: 'Vérifier le téléphone pour trader',
      verifyTitle: 'Vérifiez votre téléphone pour trader',
      verifyBody:
        'Votre compte Découverte est prêt. Pour passer des ordres ou déposer, vérifiez d’abord votre numéro de téléphone afin de sécuriser vos retraits.',
      verifyAction: 'Vérifier maintenant',
      backToStory: 'Retour à l’article',
      playMoney: 'Argent fictif uniquement',
      noRestingAsk: 'Estimation indicative · pas encore d’ordre en face',
    };
  }
  if (locale === 'rw') {
    return {
      badge: 'Isoko rifitanye isano',
      headline: 'Utekereza ko ari inde uri butsinde?',
      binaryHeadline: 'Utekereza ko ari iki kigiye kuba?',
      beforeConfirm: 'Mbere yo kwemeza',
      cost: 'Ikiguzi',
      possibleReturn: 'Inyungu ishoboka',
      possibleLoss: 'Igihombo gishoboka',
      contractsLabel: 'Amasezerano',
      feeNote: (fee: number) => `harimo ikiguzi cya RWF ${fee}/amasezerano`,
      confirm: 'Emeza igitekerezo',
      openTicket: 'Fungura isoko',
      verifyToTrade: 'Emeza telefoni kugira ngo ucuruze',
      verifyTitle: 'Emeza telefoni kugira ngo ucuruze',
      verifyBody:
        'Konti yawe yo gusoma iriteguye. Mbere yo gucuruza cyangwa kubitsa, banza wemeze nimero yawe ya telefoni ku mpamvu z’umutekano.',
      verifyAction: 'Emeza ubu',
      backToStory: 'Subira ku nkuru',
      playMoney: 'Amafaranga yo gukina gusa',
      noRestingAsk: 'Igereranya ry’agaciro · nta muntu urashyira umugabane',
    };
  }
  return {
    badge: 'Market linked',
    headline: 'Who do you think will win?',
    binaryHeadline: 'What do you think will happen?',
    beforeConfirm: 'Before you confirm',
    cost: 'Cost',
    possibleReturn: 'Possible return',
    possibleLoss: 'Possible loss',
    contractsLabel: 'Contracts',
    feeNote: (fee: number) => `incl. RWF ${fee}/contract fee`,
    confirm: 'Confirm prediction',
    openTicket: 'Open market',
    verifyToTrade: 'Verify phone to trade',
    verifyTitle: 'Verify phone to trade',
    verifyBody:
      'Your Discovery account is ready. First-time traders verify a phone number for Mobile Money and payout security before confirming orders.',
    verifyAction: 'Verify phone now',
    backToStory: 'Back to story',
    playMoney: 'Play money only',
    noRestingAsk: 'Indicative price · no resting counterparty ask yet',
  };
}

export function getDiscoveryCopy(locale: Locale) {
  if (locale === 'fr') {
    return {
      today: "Aujourd'hui",
      markets: 'Marchés',
      watch: 'Regarder',
      following: 'Abonnements',
      forYou: 'Pour vous',
      latest: 'Récent',
      all: 'Tout',
      caughtUpTitle: 'Vous êtes à jour',
      caughtUpBody: (count: number) =>
        `Vous avez regardé les ${count} vidéos sélectionnées d'aujourd'hui.`,
      backToToday: "Retour à Aujourd'hui",
      replayWatch: 'Revoir la sélection',
      openStory: 'Lire l’article',
      readSource: 'Lire la source',
      watchOnYoutube: 'Ouvrir sur YouTube',
      save: 'Enregistrer',
      saved: 'Enregistré',
      markWatched: 'Marquer comme vu',
      watched: 'Vu',
      skip: 'Passer',
      aiAssistedBadge: 'Résumé assisté · Source vérifiée',
      officialDataBadge: 'Données officielles',
      attributedPressBadge: 'Presse attribuée',
      youtubeBadge: 'YouTube',
      xPostBadge: 'Publication X',
      communityBadge: 'Communauté',
      marketLinked: 'Marché lié',
      keyDates: 'Dates clés',
      latestOfficialData: 'Dernières données officielles',
      latestWatchClips: 'Clips vidéo sélectionnés',
      sourcesTitle: 'Sources attribuées',
      discussionTitle: 'Discussion communautaire',
      contextTab: 'Contexte',
      noStoriesTitle: 'Aucun article publié pour le moment',
      noStoriesBody:
        'Les rédacteurs publient et valident les résumés dans le Centre de contrôle (Discovery Desk). Aucun contenu automatisé non vérifié n’est affiché.',
      noWatchTitle: 'Aucune vidéo dans la sélection du jour',
      noWatchBody:
        'Lorsque les rédacteurs ajoutent des vidéos YouTube approuvées dans le Discovery Desk, elles apparaissent ici sous forme de file finie.',
      pickTopicsTitle: 'Choisissez 3 thèmes pour commencer',
      pickTopicsBody:
        'Optionnel — personnalisez votre fil « Pour vous » sans aucune étape de connexion supplémentaire.',
      skipForNow: 'Passer pour l’instant',
      saveTopics: 'Enregistrer mes thèmes',
      follow: 'Suivre',
      followingLabel: 'Suivi',
      neutralRankingNote: 'Classé uniquement par fraîcheur, abonnements et diversité des sources.',
      back: 'Retour',
      switchedTo: (label: string) => `Basculé vers ${label}`,
      like: "J'aime",
      liked: 'Aimé',
      comment: 'Commenter',
      comments: 'Commentaires',
      share: 'Partager',
      copiedLink: 'Lien copié',
      report: 'Signaler',
      reportReasonPlaceholder: 'Pourquoi signalez-vous cet élément ?',
      reportSubmitted: 'Signalement envoyé pour examen',
      videoBadge: 'Vidéo',
      watchInFull: 'Regarder en entier',
      cannotEmbed: 'Lecture intégrée impossible — ouvrir sur la source',
      dataSaver: 'Éco données',
      loadVideo: 'Lire la vidéo',
      savedTab: 'Enregistrés',
      savedEmptyTitle: 'Aucun article enregistré',
      savedEmptyBody: 'Appuyez sur Enregistrer sur une histoire ou une vidéo pour la retrouver ici.',
      writeComment: 'Écrire un commentaire...',
      postComment: 'Publier',
      reply: 'Répondre',
      noCommentsYet: 'Aucun commentaire pour le moment. Lancez la discussion.',
      mute: 'Couper le son',
      unmute: 'Activer le son',
      cancel: 'Annuler',
      submitReport: 'Envoyer le signalement',
      moreActions: "Plus d'actions",
      publisherFallback: 'Source vérifiée',
      sensitiveNotice: 'Prévisions masquées pour ce sujet sensible',
      hideStory: "Masquer l'article",
      restoreStory: "Rétablir l'article",
    };
  }
  if (locale === 'rw') {
    return {
      today: 'Uyu munsi',
      markets: 'Amasoko',
      watch: 'Reba',
      following: 'Ibyo ukurikira',
      forYou: 'Ibyawe',
      latest: 'Ibishya',
      all: 'Byose',
      caughtUpTitle: 'Wamaze kubireba byose',
      caughtUpBody: (count: number) =>
        `Warebye amashusho ${count} yatoranyijwe uyu munsi.`,
      backToToday: 'Subira kuri Uyu munsi',
      replayWatch: 'Ongera urebe',
      openStory: 'Soma inkuru',
      readSource: 'Soma isoko',
      watchOnYoutube: 'Fungura kuri YouTube',
      save: 'Bika',
      saved: 'Byabitswe',
      markWatched: 'Byarebwe',
      watched: 'Warebye',
      skip: 'Simbuka',
      aiAssistedBadge: 'Incamake ifashijwe · Isoko ryagenzuwe',
      officialDataBadge: 'Amakuru yemewe',
      attributedPressBadge: 'Itangazamakuru',
      youtubeBadge: 'YouTube',
      xPostBadge: 'Ubutumwa bwa X',
      communityBadge: 'Umuryango',
      marketLinked: 'Isoko rifitanye isano',
      keyDates: 'Amatariki y’ingenzi',
      latestOfficialData: 'Amakuru yemewe aheruka',
      latestWatchClips: 'Amashusho yatoranyijwe',
      sourcesTitle: 'Amasoko y’inkuru',
      discussionTitle: 'Ibitekerezo by’abakoresha',
      contextTab: 'Inkuru',
      noStoriesTitle: 'Nta nkuru zirasohoka ubu',
      noStoriesBody:
        'Abanditsi bemeza kandi bagasohora inkuru mu kigo cy’ubugenzuzi (Discovery Desk). Nta makuru atagenzuwe agaragara hano.',
      noWatchTitle: 'Nta mashusho aratoranywa uyu munsi',
      noWatchBody:
        'Iyo abanditsi bongeyemo amashusho ya YouTube yemewe muri Discovery Desk, agaragara hano ku rutonde rugira iherezo.',
      pickTopicsTitle: 'Hitamo ingingo 3 utangire',
      pickTopicsBody:
        'Si itegeko — tunganya urutonde rwawe rwa « Ibyawe » nta yindi ntambwe yo kwinjira isabwa.',
      skipForNow: 'Simbuka ubu',
      saveTopics: 'Bika amahitamo',
      follow: 'Kurikira',
      followingLabel: 'Urikurikira',
      neutralRankingNote: 'Bishyizwe ku murongo hakurikijwe ibishya, ibyo ukurikira n’amasoko atandukanye gusa.',
      back: 'Subira inyuma',
      switchedTo: (label: string) => `Wahinduriye kuri ${label}`,
      like: 'Kunda',
      liked: 'Byakunzwe',
      comment: 'Igitekerezo',
      comments: 'Ibitekerezo',
      share: 'Sangiza',
      copiedLink: 'Ihuza ryakopowe',
      report: 'Menyesha ikibazo',
      reportReasonPlaceholder: 'Kuki umenyesha iki kibazo?',
      reportSubmitted: 'Raporo yoherejwe kugenzurwa',
      videoBadge: 'Amashusho',
      watchInFull: 'Reba yose',
      cannotEmbed: 'Ntishobora gukinirwa hano — fungura ku isoko',
      dataSaver: 'Bika interineti',
      loadVideo: 'Kina amashusho',
      savedTab: 'Ibyabitswe',
      savedEmptyTitle: 'Nta nkuru zabitswe',
      savedEmptyBody: 'Kanda Bika ku nkuru cyangwa amashusho kugira ngo uzabisange hano.',
      writeComment: 'Andika igitekerezo...',
      postComment: 'Ohereza',
      reply: 'Subiza',
      noCommentsYet: 'Nta bitekerezo biratangwa. Tangira ikiganiro.',
      mute: 'Hagarika ijwi',
      unmute: 'Fungura ijwi',
      cancel: 'Hagarika',
      submitReport: 'Ohereza raporo',
      moreActions: 'Ibindi bikorwa',
      publisherFallback: 'Isoko ryemewe',
      sensitiveNotice: 'Guteza amahirwe byahishwe kuri iyi nkuru',
      hideStory: 'Hisha inkuru',
      restoreStory: 'Garura inkuru',
    };
  }
  return {
    today: 'Today',
    markets: 'Markets',
    watch: 'Watch',
    following: 'Following',
    forYou: 'For You',
    latest: 'Latest',
    all: 'All',
    caughtUpTitle: "You're all caught up",
    caughtUpBody: (count: number) =>
      `You finished today's ${count} curated clip${count === 1 ? '' : 's'}.`,
    backToToday: 'Back to Today',
    replayWatch: 'Replay Watchlist',
    openStory: 'Open Story',
    readSource: 'Read source',
    watchOnYoutube: 'Open on YouTube',
    save: 'Save',
    saved: 'Saved',
    markWatched: 'Mark watched',
    watched: 'Watched',
    skip: 'Skip',
    aiAssistedBadge: 'Summary assisted · Source verified',
    officialDataBadge: 'Official Data',
    attributedPressBadge: 'Attributed Press',
    youtubeBadge: 'YouTube',
    xPostBadge: 'X Post',
    communityBadge: 'Community',
    marketLinked: 'Market linked',
    keyDates: 'Key Dates',
    latestOfficialData: 'Latest Official Data',
    latestWatchClips: 'Latest Watch Clips',
    sourcesTitle: 'Attributed Sources',
    discussionTitle: 'Community Discussion',
    contextTab: 'Context',
    noStoriesTitle: 'No published stories yet',
    noStoriesBody:
      'Editors review and publish attributed stories inside Control Centre (Discovery Desk). Unverified automated drafts are never shown here.',
    noWatchTitle: 'No curated clips scheduled yet',
    noWatchBody:
      'When editors schedule approved YouTube clips in Discovery Desk, they appear here as a finite daily queue.',
    pickTopicsTitle: 'Pick 3 interests to start',
    pickTopicsBody:
      'Optional — personalize your For You feed right away with no extra sign-in wall.',
    skipForNow: 'Skip for now',
    saveTopics: 'Save interests',
    follow: 'Follow',
    followingLabel: 'Following',
    neutralRankingNote: 'Ranked strictly by freshness, followed topics, and source variety.',
    back: 'Back',
    switchedTo: (label: string) => `Switched to ${label}`,
    like: 'Like',
    liked: 'Liked',
    comment: 'Comment',
    comments: 'Comments',
    share: 'Share',
    copiedLink: 'Link copied',
    report: 'Report',
    reportReasonPlaceholder: 'Tell us why you are reporting this',
    reportSubmitted: 'Report sent for review',
    videoBadge: 'Video',
    watchInFull: 'Watch in full',
    cannotEmbed: 'Cannot embed — open at source',
    dataSaver: 'Data Saver',
    loadVideo: 'Play video',
    savedTab: 'Saved',
    savedEmptyTitle: 'No saved stories yet',
    savedEmptyBody: 'Tap Save on any story or video to find it quickly here.',
    writeComment: 'Write a comment...',
    postComment: 'Post',
    reply: 'Reply',
    noCommentsYet: 'No comments yet. Start the discussion.',
    mute: 'Mute',
    unmute: 'Unmute',
    cancel: 'Cancel',
    submitReport: 'Submit report',
    moreActions: 'More actions',
    publisherFallback: 'Verified source',
    sensitiveNotice: 'Predictions are hidden on sensitive topics',
    hideStory: 'Hide story',
    restoreStory: 'Restore story',
  };
}

export function pickLocalizedText(
  locale: Locale,
  en: string,
  fr?: string | null,
  rw?: string | null
): string {
  if (locale === 'fr' && fr && fr.trim()) return fr;
  if (locale === 'rw' && rw && rw.trim()) return rw;
  return en;
}

export function formatRelativeCat(epochSeconds: number, locale: Locale): string {
  const diffMin = Math.max(0, Math.round((Date.now() / 1000 - epochSeconds) / 60));
  if (diffMin < 2) {
    return locale === 'fr' ? "à l'instant" : locale === 'rw' ? 'ubu nonaha' : 'just now';
  }
  if (diffMin < 60) {
    return locale === 'fr'
      ? `il y a ${diffMin} min`
      : locale === 'rw'
        ? `hashize imin ${diffMin}`
        : `${diffMin}m ago`;
  }
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) {
    return locale === 'fr'
      ? `il y a ${diffHr} h`
      : locale === 'rw'
        ? `hashize amasaha ${diffHr}`
        : `${diffHr}h ago`;
  }
  try {
    return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-GB', {
      timeZone: 'Africa/Kigali',
      month: 'short',
      day: 'numeric',
    }).format(new Date(epochSeconds * 1000));
  } catch {
    return '';
  }
}

export function formatDurationSeconds(sec?: number | null): string | null {
  if (!sec || sec <= 0) return null;
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function formatLanguageLabel(code: string | null | undefined, locale: Locale): string {
  const c = (code || '').trim().toLowerCase();
  if (c.startsWith('rw') || c.startsWith('kin')) {
    return locale === 'fr' ? 'Kinyarwanda' : 'Kinyarwanda';
  }
  if (c.startsWith('fr')) {
    return locale === 'fr' ? 'Français' : locale === 'rw' ? 'Igifaransa' : 'French';
  }
  if (c.startsWith('en')) {
    return locale === 'fr' ? 'Anglais' : locale === 'rw' ? 'Icyongereza' : 'English';
  }
  return locale === 'fr' ? 'Anglais' : locale === 'rw' ? 'Icyongereza' : 'English';
}

export function formatFullRelativeTime(epochSeconds: number, locale: Locale): string {
  if (!Number.isFinite(epochSeconds) || epochSeconds <= 0) return '';
  const diffMin = Math.max(0, Math.round((Date.now() / 1000 - epochSeconds) / 60));
  if (diffMin < 2) {
    return locale === 'fr' ? "à l'instant" : locale === 'rw' ? 'ubu nonaha' : 'just now';
  }
  if (diffMin < 60) {
    if (locale === 'fr') return `il y a ${diffMin} min`;
    if (locale === 'rw') return `hashize iminota ${diffMin}`;
    return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
  }
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) {
    if (locale === 'fr') return `il y a ${diffHr} heure${diffHr === 1 ? '' : 's'}`;
    if (locale === 'rw') return `hashize amasaha ${diffHr}`;
    return `${diffHr} hour${diffHr === 1 ? '' : 's'} ago`;
  }
  const diffDays = Math.round(diffHr / 24);
  if (diffDays <= 6) {
    if (locale === 'fr') return `il y a ${diffDays} jour${diffDays === 1 ? '' : 's'}`;
    if (locale === 'rw') return `hashize iminsi ${diffDays}`;
    return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
  }
  try {
    return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-GB', {
      timeZone: 'Africa/Kigali',
      month: 'short',
      day: 'numeric',
    }).format(new Date(epochSeconds * 1000));
  } catch {
    return '';
  }
}

export function cleanPublisherLabel(raw: string | null | undefined, itemType?: string): string {
  const cleaned = String(raw || '')
    .replace(/^auto\s+from\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return itemType === 'youtube_video' ? 'YouTube' : 'Verified source';
  }
  if (/^youtube$/i.test(cleaned)) return 'YouTube';
  return cleaned;
}

export function getPublisherInitials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'S';
  if (words.length === 1) return words[0].slice(0, 1).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}
