import { formatMoney, formatNumber, type Locale } from '../i18n';
import type { LocalizedText, Market, Side } from '../types';
import { formatDateTimeWithZone } from './time';

export interface MarketWordingFields {
  yesLabel?: LocalizedText;
  noLabel?: LocalizedText;
  yesCondition?: LocalizedText;
  noCondition?: LocalizedText;
  shortLabel?: LocalizedText;
  title?: LocalizedText;
  wordingComplete?: boolean;
  wordingMissing?: string[];
  wordingReviewed?: boolean;
}

const DEFAULT_SIDE_LABEL: Record<Side, Record<Locale, string>> = {
  yes: { en: 'Yes', fr: 'Oui', rw: 'Yego' },
  no: { en: 'No', fr: 'Non', rw: 'Oya' },
};

const DEFAULT_CONDITION: Record<Side, Record<Locale, string>> = {
  yes: {
    en: 'if the answer is Yes',
    fr: 'si la réponse est Oui',
    rw: 'niba igisubizo ari Yego',
  },
  no: {
    en: 'if the answer is No',
    fr: 'si la réponse est Non',
    rw: 'niba igisubizo ari Oya',
  },
};

function pickLocalized(text: LocalizedText | undefined, locale: Locale): string {
  if (!text) return '';
  const direct = text[locale]?.trim();
  if (direct) return direct;
  return '';
}

/**
 * Plain outcome label for either side of any market category.
 * Uses the market's authored label in the requested language, falling back
 * cleanly to localized Yes / No when missing.
 */
export function getOutcomeLabel(
  market: MarketWordingFields | null | undefined,
  side: Side,
  locale: Locale,
): string {
  if (market) {
    const authored = pickLocalized(side === 'yes' ? market.yesLabel : market.noLabel, locale);
    if (authored) return authored;
    if (side === 'yes') {
      const short = pickLocalized(market.shortLabel, locale);
      if (short) return short;
    }
  }
  return DEFAULT_SIDE_LABEL[side][locale];
}

/**
 * Plain win condition for either side of any market category.
 * Falls back to a whole localized sentence ("if the answer is Yes") when missing.
 */
export function getWinCondition(
  market: MarketWordingFields | null | undefined,
  side: Side,
  locale: Locale,
): string {
  if (market) {
    const authored = pickLocalized(
      side === 'yes' ? market.yesCondition : market.noCondition,
      locale,
    );
    if (authored) return authored;
  }
  return DEFAULT_CONDITION[side][locale];
}

/**
 * True when the market is missing an authored win condition in the active language.
 */
export function isUsingFallbackCondition(
  market: MarketWordingFields | null | undefined,
  side: Side,
  locale: Locale,
): boolean {
  if (!market) return true;
  return !pickLocalized(side === 'yes' ? market.yesCondition : market.noCondition, locale);
}

/**
 * Whole-sentence summary leading every order ticket.
 * Never stitches fragments; every locale is written as a complete grammatical sentence.
 */
export function formatTicketSummarySentence(params: {
  market: MarketWordingFields;
  side: Side;
  action: 'buy' | 'sell';
  payRwf: number;
  getRwf: number;
  contracts: number;
  locale: Locale;
}): string {
  const { market, side, action, payRwf, getRwf, contracts, locale } = params;
  const condition = getWinCondition(market, side, locale);
  const label = getOutcomeLabel(market, side, locale);
  const pay = formatMoney(payRwf, locale);
  const get = formatMoney(getRwf, locale);
  const qty = formatNumber(contracts, locale);

  if (action === 'sell') {
    if (locale === 'fr') {
      return `Vous vendez ${qty} contrats « ${label} » et recevez ${get} après frais.`;
    }
    if (locale === 'rw') {
      return `Uragurisha kontaro ${qty} za « ${label} », ubone ${get} hamwe n'ikiguzi gikuwemo.`;
    }
    return `You sell ${qty} ${label} contracts and receive ${get} after fees.`;
  }

  if (locale === 'fr') {
    return `Vous payez ${pay} pour recevoir ${get} ${condition}.`;
  }
  if (locale === 'rw') {
    return `Wishyura ${pay} kugira ngo ubone ${get} ${condition}.`;
  }
  return `You pay ${pay} to get ${get} ${condition}.`;
}

/**
 * Whole-sentence pick description for position cards and portfolio summaries.
 */
export function formatPositionPickSentence(
  market: MarketWordingFields,
  side: Side,
  contracts: number,
  locale: Locale,
): string {
  const label = getOutcomeLabel(market, side, locale);
  const condition = getWinCondition(market, side, locale);
  const qty = formatNumber(contracts, locale);

  if (locale === 'fr') {
    return `${qty} sur « ${label} » — gagne ${condition}.`;
  }
  if (locale === 'rw') {
    return `${qty} kuri « ${label} » — utsinda ${condition}.`;
  }
  return `${qty} on ${label} — wins ${condition}.`;
}

/**
 * Whole-sentence history line for trades, settlements, netting, cash transfers, and fees.
 */
export function formatHistorySentence(params: {
  kind: 'buy' | 'sell' | 'netting' | 'settlement' | 'fee' | 'deposit' | 'withdraw';
  market?: MarketWordingFields | null;
  marketTitle?: string;
  side?: Side;
  contracts?: number;
  amountRwf: number;
  locale: Locale;
}): string {
  const { kind, market, marketTitle, side, contracts, amountRwf, locale } = params;
  const amount = formatMoney(Math.abs(amountRwf), locale);
  const title =
    (market && pickLocalized(market.title, locale)) ||
    marketTitle ||
    (locale === 'fr' ? 'un marché' : locale === 'rw' ? 'isoko' : 'a market');
  const label = side ? getOutcomeLabel(market, side, locale) : '';
  const qty = contracts != null ? formatNumber(contracts, locale) : '';

  if (kind === 'deposit') {
    if (locale === 'fr') return `Vous avez déposé ${amount} sur votre compte.`;
    if (locale === 'rw') return `Wabikije ${amount} kuri konti yawe.`;
    return `You deposited ${amount} into your account.`;
  }
  if (kind === 'withdraw') {
    if (locale === 'fr') return `Vous avez retiré ${amount} de votre compte.`;
    if (locale === 'rw') return `Wakuye ${amount} kuri konti yawe.`;
    return `You withdrew ${amount} from your account.`;
  }
  if (kind === 'fee') {
    if (locale === 'fr') return `Frais de transaction de ${amount} pour « ${title} ».`;
    if (locale === 'rw') return `Ikiguzi cya ${amount} kuri « ${title} ».`;
    return `Trading fee of ${amount} on ${title}.`;
  }
  if (kind === 'netting') {
    if (locale === 'fr') return `Encaissé ${amount} sur « ${title} ».`;
    if (locale === 'rw') return `Wakiriye ${amount} uvuye mu kugurisha umwanya wawe kuri « ${title} ».`;
    return `Cashed out ${amount} on ${title}.`;
  }
  if (kind === 'settlement') {
    if (locale === 'fr') return `Règlement final : vous avez reçu ${amount} sur « ${title} ».`;
    if (locale === 'rw') return `Ubwishyu bwa nyuma: wakiriye ${amount} kuri « ${title} ».`;
    return `Final payout: you received ${amount} on ${title}.`;
  }
  if (kind === 'sell') {
    if (locale === 'fr') {
      return `Vous avez vendu ${qty} « ${label} » sur « ${title} » pour ${amount}.`;
    }
    if (locale === 'rw') {
      return `Wagurishije ${qty} « ${label} » kuri « ${title} » ku giciro cya ${amount}.`;
    }
    return `You sold ${qty} ${label} on ${title} for ${amount}.`;
  }
  if (locale === 'fr') {
    return `Vous avez acheté ${qty} « ${label} » sur « ${title} » pour ${amount}.`;
  }
  if (locale === 'rw') {
    return `Waguze ${qty} « ${label} » kuri « ${title} » ku giciro cya ${amount}.`;
  }
  return `You bought ${qty} ${label} on ${title} for ${amount}.`;
}

/**
 * Whole-sentence share text built from the same market outcome labels & conditions.
 */
export function formatShareSentence(params: {
  market: MarketWordingFields;
  side?: Side;
  chancePct?: number | null;
  locale: Locale;
}): string {
  const { market, side = 'yes', chancePct, locale } = params;
  const title = pickLocalized(market.title, locale);
  const condition = getWinCondition(market, side, locale);
  const label = getOutcomeLabel(market, side, locale);

  if (chancePct != null) {
    if (locale === 'fr') {
      return `${title} — « ${label} » est à ${chancePct} % (${condition}).`;
    }
    if (locale === 'rw') {
      return `${title} — « ${label} » igeze kuri ${chancePct}% (${condition}).`;
    }
    return `${title} — ${label} is at ${chancePct}% (${condition}).`;
  }
  if (locale === 'fr') {
    return `${title} — « ${label} » gagne ${condition}.`;
  }
  if (locale === 'rw') {
    return `${title} — « ${label} » itsinda ${condition}.`;
  }
  return `${title} — ${label} wins ${condition}.`;
}

/**
 * Category-agnostic market status line for position cards:
 * live game score, upcoming start time, next expected data release, or closed/settled state.
 */
export function formatPositionStatusLine(
  market: Market,
  locale: Locale,
): string {
  if (market.status === 'settled' || market.status === 'determined') {
    if (locale === 'fr') return 'Marché réglé';
    if (locale === 'rw') return 'Isoko ryarishyuwe';
    return 'Market settled';
  }
  if (market.status === 'voided') {
    if (locale === 'fr') return 'Marché annulé — remboursé';
    if (locale === 'rw') return 'Isoko ryahagaritswe — ryasubijwe';
    return 'Market voided — refunded';
  }
  if (market.status === 'closed' || market.status === 'disputed') {
    if (locale === 'fr') return 'Trading fermé — en attente du résultat';
    if (locale === 'rw') return 'Ubucuruzi bwarahagaze — hategerejwe umwanzuro';
    return 'Trading closed — awaiting result';
  }
  const game = market.game;
  if (game) {
    const gStatus = game.status.toLowerCase();
    if (gStatus === 'live' || gStatus === 'in_progress') {
      const score =
        game.awayScore != null && game.homeScore != null
          ? `${game.awayTeamName} ${game.awayScore}–${game.homeScore} ${game.homeTeamName}`
          : `${game.awayTeamName} vs ${game.homeTeamName}`;
      const clock = game.liveMinute || game.statusText || '';
      if (locale === 'fr') return clock ? `En direct · ${score} (${clock})` : `En direct · ${score}`;
      if (locale === 'rw') return clock ? `Birimo kuba · ${score} (${clock})` : `Birimo kuba · ${score}`;
      return clock ? `Live · ${score} (${clock})` : `Live · ${score}`;
    }
    if (gStatus === 'final' || gStatus === 'finished') {
      const score =
        game.awayScore != null && game.homeScore != null
          ? `${game.awayTeamName} ${game.awayScore}–${game.homeScore} ${game.homeTeamName}`
          : `${game.awayTeamName} vs ${game.homeTeamName}`;
      if (locale === 'fr') return `Score final · ${score}`;
      if (locale === 'rw') return `Amanota ya nyuma · ${score}`;
      return `Final score · ${score}`;
    }
    if (game.startTime) {
      const startMs =
        typeof game.startTime === 'number'
          ? game.startTime < 1e12
            ? game.startTime * 1000
            : game.startTime
          : Date.parse(game.startTime);
      if (Number.isFinite(startMs)) {
        const dt = formatDateTimeWithZone(startMs, locale, 'Africa/Kigali');
        if (locale === 'fr') return `Début prévu · ${dt}`;
        if (locale === 'rw') return `Bizatangira · ${dt}`;
        return `Starts · ${dt}`;
      }
    }
  }
  if (market.expectedPublicationAt && market.expectedPublicationAt > 0) {
    const dt = formatDateTimeWithZone(market.expectedPublicationAt, locale, 'Africa/Kigali');
    if (locale === 'fr') return `Prochaine publication · ${dt}`;
    if (locale === 'rw') return `Itangazwa riri imbere · ${dt}`;
    return `Next release · ${dt}`;
  }
  if (market.closesAt && market.closesAt > 0) {
    const dt = formatDateTimeWithZone(market.closesAt, locale, 'Africa/Kigali');
    if (locale === 'fr') return `Clôture · ${dt}`;
    if (locale === 'rw') return `Bifunga · ${dt}`;
    return `Closes · ${dt}`;
  }
  if (locale === 'fr') return 'Marché ouvert';
  if (locale === 'rw') return 'Isoko rirafunguye';
  return 'Market open';
}

/**
 * Plain-language notification text using whole sentences.
 */
export function formatNotificationSentence(params: {
  market: MarketWordingFields;
  event: 'filled' | 'settled_win' | 'settled_loss' | 'voided';
  side: Side;
  amountRwf: number;
  locale: Locale;
}): string {
  const { market, event, side, amountRwf, locale } = params;
  const label = getOutcomeLabel(market, side, locale);
  const amount = formatMoney(amountRwf, locale);
  if (event === 'filled') {
    if (locale === 'fr') return `Votre ordre sur « ${label} » a été exécuté pour ${amount}.`;
    if (locale === 'rw') return `Icyifuzo cyawe kuri « ${label} » cyakozwe kuri ${amount}.`;
    return `Your order on ${label} was filled for ${amount}.`;
  }
  if (event === 'settled_win') {
    if (locale === 'fr') return `Votre position « ${label} » a gagné. ${amount} ont été crédités.`;
    if (locale === 'rw') return `Umwanya wawe kuri « ${label} » watsinze. ${amount} yashyizwe kuri konti yawe.`;
    return `Your ${label} position won. ${amount} has been credited.`;
  }
  if (event === 'voided') {
    if (locale === 'fr') return `Le marché a été annulé. ${amount} ont été remboursés.`;
    if (locale === 'rw') return `Isoko ryahagaritswe. ${amount} yasubijwe kuri konti yawe.`;
    return `The market was voided. ${amount} has been refunded.`;
  }
  if (locale === 'fr') return `Votre position « ${label} » a été réglée sans gain.`;
  if (locale === 'rw') return `Umwanya wawe kuri « ${label} » warangiye udatsinze.`;
  return `Your ${label} position settled with no payout.`;
}

/**
 * Plain-language empty, closed, one-sided, and settled explanations.
 */
export function formatMarketStateNotice(
  state: 'empty' | 'one_sided' | 'closed' | 'settled' | 'voided',
  locale: Locale,
  availableSide?: Side,
  market?: MarketWordingFields,
): { title: string; body: string } {
  if (state === 'settled') {
    if (locale === 'fr') {
      return {
        title: 'Ce marché est réglé',
        body: 'Le résultat final a été confirmé. Consultez l’onglet Réglés dans votre portefeuille pour voir le paiement.',
      };
    }
    if (locale === 'rw') {
      return {
        title: 'Iri soko ryarishyuwe',
        body: 'Igisubizo cya nyuma cyemejwe. Reba igice cya Byarishyuwe muri poritifolio yawe kugira ngo ubone ubwishyu.',
      };
    }
    return {
      title: 'This market is settled',
      body: 'The final outcome has been confirmed. Check the Settled tab in your portfolio for payout details.',
    };
  }
  if (state === 'voided') {
    if (locale === 'fr') {
      return {
        title: 'Ce marché a été annulé',
        body: 'Les ordres ouverts ont été annulés et les positions ont été remboursées selon les règles du marché.',
      };
    }
    if (locale === 'rw') {
      return {
        title: 'Iri soko ryahagaritswe',
        body: 'Ibyifuzo byari bifunguye byahagaritswe kandi abafite imyanya basubijwe amafaranga hakurikijwe amategeko y’isoko.',
      };
    }
    return {
      title: 'This market was voided',
      body: 'Open orders were cancelled and positions were refunded under the published market rules.',
    };
  }
  if (state === 'closed') {
    if (locale === 'fr') {
      return {
        title: 'Le trading est fermé',
        body: 'De nouveaux ordres ne sont plus acceptés. Ce marché attend le résultat officiel avant le règlement.',
      };
    }
    if (locale === 'rw') {
      return {
        title: 'Ubucuruzi bwarahagaze',
        body: 'Ibyifuzo bishya ntibicyakirwa. Iri soko ritegereje igisubizo cyemewe mbere yo kwishyura.',
      };
    }
    return {
      title: 'Trading is closed',
      body: 'New orders are no longer accepted. This market is awaiting the official result before payout.',
    };
  }
  if (state === 'one_sided') {
    const missingSide: Side = availableSide === 'yes' ? 'no' : 'yes';
    const availLabel = availableSide ? getOutcomeLabel(market, availableSide, locale) : '';
    const missLabel = getOutcomeLabel(market, missingSide, locale);
    if (locale === 'fr') {
      return {
        title: 'Un seul côté a un prix pour l’instant',
        body: availLabel
          ? `Vous pouvez acheter « ${availLabel} » immédiatement. Aucun vendeur n’est encore disponible pour « ${missLabel} » — vous pouvez placer un ordre limite sous Avancé.`
          : 'Un seul côté a des ordres ouverts. Placez un ordre limite sous Avancé pour proposer un prix.',
      };
    }
    if (locale === 'rw') {
      return {
        title: 'Uruhande rumwe gusa rufite igiciro ubu',
        body: availLabel
          ? `Ushobora kugura « ${availLabel} » ubu. Nta mugurisha wundi uri kuri « ${missLabel} » — ushobora gushyiraho igiciro muri Ibikomeye.`
          : 'Uruhande rumwe gusa rufite ibyifuzo bifunguye. Shyiraho igiciro muri Ibikomeye.',
      };
    }
    return {
      title: 'Only one side has an instant price',
      body: availLabel
        ? `You can buy ${availLabel} right now. There are no sellers for ${missLabel} yet — you can place a limit order under Advanced.`
        : 'Only one side has resting orders right now. You can place a limit order under Advanced.',
    };
  }
  if (locale === 'fr') {
    return {
      title: 'Aucun prix immédiat pour l’instant',
      body: 'Ce marché n’a pas encore d’ordres ouverts. Ouvrez Avancé pour placer le premier ordre limite.',
    };
  }
  if (locale === 'rw') {
    return {
      title: 'Nta giciro cy’ako kanya kirahari',
      body: 'Iri soko ntiriragira ibyifuzo bifunguye. Fungura Ibikomeye ushyireho icyifuzo cya mbere.',
    };
  }
  return {
    title: 'No instant price yet',
    body: 'This market has no resting orders right now. Open Advanced to place the first limit order.',
  };
}
