import type {
  AppNotification,
  BuyQuote,
  CashoutQuote,
  Category,
  ExchangeState,
  LedgerEntry,
  Market,
  MarketEvent,
  MarketSuggestion,
  Order,
  OrderResult,
  PaymentMethod,
  Position,
  PricePoint,
  Side,
  StoredUser,
  SuggestionHistoryEntry,
  SuggestionInterest,
  SuggestionNote,
  TimeInForce,
  Trade,
  UserWalletSnapshot,
} from './types';

export const PAYOUT = 100; // RWF per winning contract
export const FEE_PER_CONTRACT = 1; // RWF per contract per side
export const MAX_QTY = 10_000;
export const MAKER_USER_ID = 'house_liquidity_maker';
export const USER_ID = 'demo_trader';
export const STORAGE_KEY = 'esekoko_exchange_state_v1';

const KIGALI_OFFSET_MS = 2 * 3600 * 1000;

function kigaliIso(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 0, 0, 0) - KIGALI_OFFSET_MS;
}

/** Deterministic PRNG so step-line charts look realistic and stay consistent across reloads */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildStepHistory(seed: number, endYes: number, points = 76): PricePoint[] {
  const rand = mulberry32(seed);
  const now = Date.now();
  const spanMs = 30 * 24 * 3600 * 1000; // 30 days
  const raw: number[] = [endYes, endYes];
  let curr = endYes;
  for (let i = 2; i < points; i++) {
    const move = rand() < 0.3 ? 0 : Math.round((rand() - 0.5) * 4);
    curr = Math.max(4, Math.min(96, curr + move));
    raw.push(curr);
  }
  raw.reverse();
  raw[raw.length - 2] = endYes;
  raw[raw.length - 1] = endYes;

  return raw.map((yes, idx) => ({
    ts: now - spanMs + Math.round((idx / (points - 1)) * spanMs),
    yes,
  }));
}

function seedMakerBook(marketId: string, fairYes: number, now: number): Order[] {
  const levels = [
    { offset: 1, qty: 260 },
    { offset: 3, qty: 420 },
    { offset: 6, qty: 650 },
    { offset: 10, qty: 900 },
  ];
  const orders: Order[] = [];
  let seq = 0;

  for (const lvl of levels) {
    const yesBid = Math.max(1, Math.min(98, fairYes - lvl.offset));
    orders.push({
      id: `mk_${marketId}_y_${seq++}`,
      userId: MAKER_USER_ID,
      marketId,
      side: 'yes',
      price: yesBid,
      qty: lvl.qty,
      remaining: lvl.qty,
      status: 'open',
      createdAt: now - 3600_000 + seq * 1000,
    });

    const noBid = Math.max(1, Math.min(98, PAYOUT - fairYes - lvl.offset));
    orders.push({
      id: `mk_${marketId}_n_${seq++}`,
      userId: MAKER_USER_ID,
      marketId,
      side: 'no',
      price: noBid,
      qty: lvl.qty,
      remaining: lvl.qty,
      status: 'open',
      createdAt: now - 3600_000 + seq * 1000,
    });
  }
  return orders;
}

export function createInitialState(): ExchangeState {
  const now = Date.now();
  const voidClauseEn =
    ' If the source publishes nothing that settles this by 60 days after closing, the market is void (pays RWF 50 per contract).';
  const voidClauseRw =
    ' Niba aho amakuru ava hadatangajwe igisubizo mu minsi 60 nyuma yo gufunga, isoko riraseswa (buri masezerano yishyurwa RWF 50).';
  const voidClauseFr =
    " Si la source ne publie rien permettant de trancher dans les 60 jours suivant la clÃ´ture, le marchÃ© est annulÃ© (50 RWF par contrat).";

  const makeMarket = (
    m: Omit<
      Market,
      | 'latestDeterminationAt'
      | 'delayPolicy'
      | 'revisionPolicy'
      | 'cancellationPolicy'
      | 'status'
      | 'clarifications'
      | 'history'
    >,
    seed: number
  ): Market => ({
    ...m,
    latestDeterminationAt: m.closesAt + 60 * 86400 * 1000,
    delayPolicy: 'Follow the published market rules and wait up to 60 days after closing.',
    revisionPolicy: 'Use the first official publication unless the rules say otherwise.',
    cancellationPolicy:
      'Void if the event is cancelled and the rules do not define another outcome.',
    status: 'open',
    clarifications: [],
    history: buildStepHistory(seed, m.lastYesPrice),
  });

  const markets: Market[] = [
    makeMarket(
      {
        id: 'apr-rpl-2027',
        eventId: 'rpl-2026-27',
        shortLabel: { en: 'APR FC', rw: 'APR FC', fr: 'APR FC' },
        category: 'Sports',
        title: {
          en: 'Will APR FC win the 2026-27 Rwanda Premier League?',
          fr: 'APR FC remportera-t-il la Premier League du Rwanda 2026-27 ?',
          rw: 'Ese APR FC izatwara shampiyona ya 2026-27?',
        },
        rules: {
          en: 'YES if APR FC is officially declared champion of the 2026-27 Rwanda Premier League season.' + voidClauseEn,
          rw: 'YEGO niba APR FC itangajwe ku mugaragaro nk\'umwegukanye shampiyona ya 2026-27.' + voidClauseRw,
          fr: 'OUI si APR FC est officiellement dÃ©clarÃ© champion de la saison 2026-27.' + voidClauseFr,
        },
        source: 'FERWAFA / Rwanda Premier League',
        closesAt: kigaliIso('2027-05-01'),
        volumeContracts: 14820,
        trendingRank: 3,
        seriesColor: 'var(--series-1)',
        lastYesPrice: 46,
      },
      101
    ),
    makeMarket(
      {
        id: 'rayon-rpl-2027',
        eventId: 'rpl-2026-27',
        shortLabel: { en: 'Rayon Sports', rw: 'Rayon Sports', fr: 'Rayon Sports' },
        category: 'Sports',
        title: {
          en: 'Will Rayon Sports win the 2026-27 Rwanda Premier League?',
          fr: 'Rayon Sports remportera-t-il la Premier League du Rwanda 2026-27 ?',
          rw: 'Ese Rayon Sports izatwara shampiyona ya 2026-27?',
        },
        rules: {
          en: 'YES if Rayon Sports is officially declared champion of the 2026-27 Rwanda Premier League season.' + voidClauseEn,
          rw: 'YEGO niba Rayon Sports itangajwe ku mugaragaro nk\'umwegukanye shampiyona ya 2026-27.' + voidClauseRw,
          fr: 'OUI si Rayon Sports est officiellement dÃ©clarÃ© champion de la saison 2026-27.' + voidClauseFr,
        },
        source: 'FERWAFA / Rwanda Premier League',
        closesAt: kigaliIso('2027-05-01'),
        volumeContracts: 11290,
        seriesColor: 'var(--series-2)',
        lastYesPrice: 31,
      },
      202
    ),
    makeMarket(
      {
        id: 'other-rpl-2027',
        eventId: 'rpl-2026-27',
        shortLabel: { en: 'Another club', rw: 'Indi kipe', fr: 'Un autre club' },
        category: 'Sports',
        title: {
          en: 'Will another club win the 2026-27 Rwanda Premier League?',
          fr: 'Un autre club remportera-t-il la Premier League du Rwanda 2026-27 ?',
          rw: 'Ese indi kipe izatwara shampiyona ya 2026-27?',
        },
        rules: {
          en: 'YES if a club other than APR FC or Rayon Sports is officially declared champion of the 2026-27 season.' + voidClauseEn,
          rw: 'YEGO niba indi kipe itari APR FC cyangwa Rayon Sports yegukanye shampiyona ya 2026-27.' + voidClauseRw,
          fr: "OUI si un club autre qu'APR FC ou Rayon Sports est dÃ©clarÃ© champion de la saison 2026-27." + voidClauseFr,
        },
        source: 'FERWAFA / Rwanda Premier League',
        closesAt: kigaliIso('2027-05-01'),
        volumeContracts: 6450,
        seriesColor: 'var(--series-3)',
        lastYesPrice: 23,
      },
      303
    ),
    makeMarket(
      {
        id: 'urban-inflation-dec-2026',
        category: 'Economy',
        title: {
          en: 'Will urban inflation for December 2026 be above 21.5%?',
          fr: "L'inflation urbaine de dÃ©cembre 2026 dÃ©passera-t-elle 21,5 % ?",
          rw: "Ese izamuka ry'ibiciro mu mijyi mu Ukuboza 2026 rizarenga 21.5%?",
        },
        rules: {
          en: "YES if NISR's annual urban CPI change for December 2026 is strictly above 21.5% (November 2026 was 21.5%). First published figure counts." + voidClauseEn,
          rw: "YEGO niba imibare ya NISR y'izamuka ry'ibiciro mu mijyi mu Ukuboza 2026 irenze 21.5% (Ugushyingo 2026 byari 21.5%)." + voidClauseRw,
          fr: "OUI si la variation annuelle de l'IPC urbain du NISR pour dÃ©cembre 2026 dÃ©passe strictement 21,5 %." + voidClauseFr,
        },
        source: 'NISR Consumer Price Index',
        closesAt: kigaliIso('2027-01-09'),
        volumeContracts: 9410,
        lastYesPrice: 63,
      },
      404
    ),
    makeMarket(
      {
        id: 'bnr-rate-2027',
        category: 'Economy',
        title: {
          en: 'Will BNR raise its policy rate at its first 2027 decision?',
          fr: 'La BNR relÃ¨vera-t-elle son taux directeur lors de sa premiÃ¨re dÃ©cision de 2027 ?',
          rw: 'Ese BNR izazamura inyungu fatizo mu cyemezo cyayo cya mbere cya 2027?',
        },
        rules: {
          en: 'YES if the first Monetary Policy Committee decision announced in 2027 sets the Central Bank Rate above 9.5%. Trading is halted before the announcement.' + voidClauseEn,
          rw: 'YEGO niba icyemezo cya mbere cya Komite y\'Amahame y\'Ifaranga mu 2027 gishyize inyungu fatizo hejuru ya 9.5%.' + voidClauseRw,
          fr: 'OUI si la premiÃ¨re dÃ©cision de politique monÃ©taire de 2027 fixe le taux directeur au-dessus de 9,5 %.' + voidClauseFr,
        },
        source: 'National Bank of Rwanda',
        closesAt: kigaliIso('2027-02-10'),
        volumeContracts: 16230,
        trendingRank: 1,
        lastYesPrice: 72,
      },
      505
    ),
    makeMarket(
      {
        id: 'usd-rwf-mar-2027',
        category: 'Economy',
        title: {
          en: 'Will the dollar cost more than RWF 1,500 on 31 March 2027?',
          fr: 'Le dollar coÃ»tera-t-il plus de 1 500 RWF le 31 mars 2027 ?',
          rw: 'Ese idolari rizarenga RWF 1,500 ku wa 31 Werurwe 2027?',
        },
        rules: {
          en: "YES if BNR's average USD rate for 31 March 2027 is strictly above RWF 1,500." + voidClauseEn,
          rw: "YEGO niba igiciro mpuzandengo cy'idolari cya BNR ku wa 31 Werurwe 2027 kirenze RWF 1,500." + voidClauseRw,
          fr: 'OUI si le taux moyen USD publiÃ© par la BNR le 31 mars 2027 dÃ©passe strictement 1 500 RWF.' + voidClauseFr,
        },
        source: 'BNR exchange rate table',
        closesAt: kigaliIso('2027-03-30'),
        volumeContracts: 8140,
        lastYesPrice: 28,
      },
      606
    ),
    makeMarket(
      {
        id: 'food-inflation-jan-2027',
        category: 'Weather & farming',
        title: {
          en: 'Will annual urban food inflation for January 2027 be below 35%?',
          fr: "L'inflation alimentaire urbaine annuelle de janvier 2027 sera-t-elle infÃ©rieure Ã  35 % ?",
          rw: "Ese izamuka ry'ibiciro by'ibiribwa mu mijyi muri Mutarama 2027 rizaba riri munsi ya 35%?",
        },
        rules: {
          en: "YES if NISR's annual change in urban food and non-alcoholic beverage prices for January 2027 is strictly below 35%." + voidClauseEn,
          rw: "YEGO niba izamuka ry'ibiciro by'ibiribwa mu mijyi muri Mutarama 2027 ritangajwe na NISR riri munsi ya 35%." + voidClauseRw,
          fr: "OUI si la variation annuelle des prix alimentaires urbains pour janvier 2027 est infÃ©rieure Ã  35 %." + voidClauseFr,
        },
        source: 'NISR Consumer Price Index',
        closesAt: kigaliIso('2027-02-09'),
        volumeContracts: 7360,
        trendingRank: 4,
        lastYesPrice: 55,
      },
      707
    ),
    makeMarket(
      {
        id: 'kigali-rains-2027',
        category: 'Weather & farming',
        title: {
          en: "Will Kigali's March-May 2027 rains be above normal?",
          fr: 'Les pluies de mars Ã  mai 2027 Ã  Kigali seront-elles supÃ©rieures Ã  la normale ?',
          rw: 'Ese imvura yo kuva muri Werurwe kugeza muri Gicurasi 2027 i Kigali izaba irenze isanzwe?',
        },
        rules: {
          en: "YES if Meteo Rwanda's end-of-season assessment classes March-May 2027 rainfall in Kigali as above normal." + voidClauseEn,
          rw: "YEGO niba raporo ya Meteo Rwanda yemeza ko imvura ya Werurwe-Gicurasi 2027 i Kigali yarenze isanzwe." + voidClauseRw,
          fr: 'OUI si le bilan de fin de saison de Meteo Rwanda classe les pluies Ã  Kigali comme supÃ©rieures Ã  la normale.' + voidClauseFr,
        },
        source: 'Meteo Rwanda',
        closesAt: kigaliIso('2027-03-01'),
        volumeContracts: 5280,
        lastYesPrice: 41,
      },
      808
    ),
    makeMarket(
      {
        id: 'rse-listing-2027',
        category: 'Finance',
        title: {
          en: 'Will a new company list shares on the RSE before July 2027?',
          fr: 'Une nouvelle entreprise sera-t-elle cotÃ©e Ã  la RSE avant juillet 2027 ?',
          rw: "Ese hari sosiyete nshya izashyira imigabane ku isoko ry'imari n'imigabane mbere ya Nyakanga 2027?",
        },
        rules: {
          en: 'YES if shares of a company not listed on 22 December 2026 start trading on the Rwanda Stock Exchange by 30 June 2027. Bonds do not count.' + voidClauseEn,
          rw: "YEGO niba imigabane ya sosiyete itari ku isoko ku wa 22 Ukuboza 2026 itangiye gucuruzwa kuri RSE mbere ya 30 Kamena 2027." + voidClauseRw,
          fr: "OUI si les actions d'une entreprise non cotÃ©e au 22 dÃ©cembre 2026 commencent Ã  s'Ã©changer sur la RSE avant le 30 juin 2027." + voidClauseFr,
        },
        source: 'Rwanda Stock Exchange',
        closesAt: kigaliIso('2027-06-30'),
        volumeContracts: 11850,
        trendingRank: 2,
        lastYesPrice: 18,
      },
      909
    ),
    makeMarket(
      {
        id: 'rdb-investment-2026',
        category: 'Companies',
        title: {
          en: 'Will RDB report higher registered investment for 2026 than for 2025?',
          fr: "Le RDB annoncera-t-il plus d'investissements enregistrÃ©s en 2026 qu'en 2025 ?",
          rw: 'Ese RDB izatangaza ko ishoramari ryanditswe mu 2026 riruta irya 2025?',
        },
        rules: {
          en: 'YES if the total value of registered investments RDB reports for 2026 is above the 2025 total given in the same publication.' + voidClauseEn,
          rw: 'YEGO niba agaciro k\'ishoramari ryanditswe RDB izatangaza ku mwaka wa 2026 karenze aka 2025.' + voidClauseRw,
          fr: 'OUI si le montant total des investissements enregistrÃ©s publiÃ© par le RDB pour 2026 dÃ©passe celui de 2025.' + voidClauseFr,
        },
        source: 'Rwanda Development Board',
        closesAt: kigaliIso('2027-03-31'),
        volumeContracts: 6120,
        lastYesPrice: 67,
      },
      1010
    ),
  ];

  const events: MarketEvent[] = [
    {
      id: 'rpl-2026-27',
      category: 'Sports',
      title: {
        en: 'Who will win the 2026-27 title?',
        rw: 'Ni nde uzatwara shampiyona ya 2026-27?',
        fr: 'Qui remportera le titre 2026-27 ?',
      },
      kicker: {
        en: 'Sports, Rwanda Premier League',
        rw: 'Imikino, Shampiyona y\'u Rwanda',
        fr: 'Sport, Premier League du Rwanda',
      },
      description: {
        en: 'Mutually exclusive outcomes. When one club is settled Yes, the others settle No.',
        rw: 'Ibisubizo bitabangikana. Iyo ikipe imwe yemejwe Yego, izindi ziba Oya.',
        fr: "Issues mutuellement exclusives. Lorsqu'un club est rÃ©solu Oui, les autres sont rÃ©solus Non.",
      },
      mutuallyExclusive: true,
      marketIds: ['apr-rpl-2027', 'rayon-rpl-2027', 'other-rpl-2027'],
      featured: true,
    },
  ];

  const orders: Order[] = markets.flatMap((m) => seedMakerBook(m.id, m.lastYesPrice, now));

  const trades: Trade[] = markets.flatMap((m, idx) => [
    {
      id: `tr_init_${idx}_1`,
      marketId: m.id,
      yesPrice: m.lastYesPrice,
      takerSide: idx % 2 === 0 ? 'yes' : 'no',
      qty: 20 + (idx * 7) % 45,
      createdAt: now - 12 * 60_000 - idx * 30_000,
    },
    {
      id: `tr_init_${idx}_2`,
      marketId: m.id,
      yesPrice: Math.max(2, Math.min(98, m.lastYesPrice + (idx % 2 === 0 ? -1 : 1))),
      takerSide: idx % 2 === 0 ? 'no' : 'yes',
      qty: 12 + (idx * 5) % 30,
      createdAt: now - 48 * 60_000 - idx * 40_000,
    },
  ]);

  const defaultAccounts: StoredUser[] = [
    {
      id: USER_ID,
      name: 'Demo Trader',
      phone: '078 000 0000',
      password: 'demo',
      isAdmin: false,
      createdAt: now - 86400_000,
    },
    {
      id: 'admin_reviewer',
      name: 'Market Review Admin',
      phone: '078 999 9999',
      password: 'admin',
      isAdmin: true,
      createdAt: now - 86400_000,
    },
  ];

  const seedData = buildSeedSuggestions(now);

  const initialLedger: LedgerEntry[] = [
    {
      id: 'led_signup',
      kind: 'deposit',
      amount: 50_000,
      ref: 'signup-play-bonus',
      createdAt: now - 3600_000,
    },
  ];

  const adminWallet: UserWalletSnapshot = {
    balance: 50_000,
    dailyDepositLimit: 100_000,
    depositedToday: 0,
    onBreak: false,
    positions: {},
    ledger: [
      {
        id: 'led_signup_admin',
        kind: 'deposit',
        amount: 50_000,
        ref: 'signup-play-bonus',
        createdAt: now - 3600_000,
      },
    ],
  };

  return {
    version: 1,
    user: {
      id: USER_ID,
      name: 'Demo Trader',
      phone: '078 000 0000',
      isAdmin: false,
      balance: 50_000,
      dailyDepositLimit: 100_000,
      depositedToday: 0,
      onBreak: false,
      signedIn: false,
    },
    accounts: defaultAccounts,
    accountWallets: {
      [USER_ID]: {
        balance: 50_000,
        dailyDepositLimit: 100_000,
        depositedToday: 0,
        onBreak: false,
        positions: {},
        ledger: initialLedger,
      },
      admin_reviewer: adminWallet,
    },
    events,
    markets,
    orders,
    trades,
    positions: {},
    ledger: initialLedger,
    feePerContract: FEE_PER_CONTRACT,
    suggestions: seedData.suggestions,
    suggestionInterests: seedData.interests,
    suggestionHistory: seedData.history,
    suggestionNotes: seedData.notes,
    notifications: seedData.notifications,
  };
}

function buildSeedSuggestions(now: number): {
  suggestions: MarketSuggestion[];
  interests: SuggestionInterest[];
  history: SuggestionHistoryEntry[];
  notes: SuggestionNote[];
  notifications: AppNotification[];
} {
  const day = 86_400_000;
  const suggestions: MarketSuggestion[] = [
    {
      id: 'sug_seed_kic',
      question: 'Will Kigali Innovation City complete Phase 1 campus buildings by December 2027?',
      description: 'Tracks completion of the first academic and R&D campus phase announced by RDB in Kigali Special Economic Zone.',
      category: 'Business',
      closingDate: '2027-12-31',
      resolutionSource: 'Rwanda Development Board (RDB)',
      determinationCriteria: 'Resolves Yes if RDB or Ministry of ICT publishes official confirmation that Phase 1 buildings are completed and handed over on or before 31 Dec 2027.',
      submitterId: 'demo_trader',
      submitterName: 'Demo Trader',
      status: 'approved',
      createdAt: now - 10 * day,
      updatedAt: now - 2 * day,
    },
    {
      id: 'sug_seed_5g',
      question: 'Will MTN Rwanda launch commercial 5G home broadband in Kigali before Q4 2027?',
      description: 'High community interest following spectrum trials and growing demand for faster residential fiber/5G options.',
      category: 'Technology',
      closingDate: '2027-09-30',
      resolutionSource: 'RURA / MTN Rwanda',
      determinationCriteria: 'Resolves Yes if MTN Rwanda publicly launches commercial 5G fixed-wireless broadband plans available to Kigali residents before 1 Oct 2027.',
      submitterId: 'community_aline',
      submitterName: 'Aline U.',
      status: 'under_review',
      createdAt: now - 7 * day,
      updatedAt: now - 3 * day,
    },
    {
      id: 'sug_seed_coffee',
      question: "Will Rwanda's coffee export revenue exceed USD 120 million in FY 2026-27?",
      description: 'Key agricultural export benchmark watched closely by exporters, cooperatives, and macro traders.',
      category: 'Economy',
      closingDate: '2027-08-15',
      resolutionSource: 'National Agricultural Export Development Board (NAEB)',
      determinationCriteria: 'Resolves Yes if NAEB annual report reports total coffee export earnings strictly above USD 120M.',
      submitterId: 'demo_trader',
      submitterName: 'Demo Trader',
      status: 'needs_clarification',
      clarificationRequest: 'Please confirm whether settlement should use the NAEB fiscal-year report (Julâ€“Jun) or calendar year 2027.',
      createdAt: now - 5 * day,
      updatedAt: now - 1 * day,
    },
    {
      id: 'sug_seed_fe',
      question: 'Will Kigali host an official FIA Formula E exhibition race before 2028?',
      description: 'Following recent international motorsport events in Kigali, fans want a market on a Formula E appearance.',
      category: 'Sports',
      closingDate: '2027-12-31',
      resolutionSource: 'FIA / Rwanda Development Board',
      determinationCriteria: 'Resolves Yes if an official FIA-sanctioned Formula E race or exhibition takes place in Rwanda before 1 Jan 2028.',
      submitterId: 'community_eric',
      submitterName: 'Eric N.',
      status: 'submitted',
      createdAt: now - 2 * day,
      updatedAt: now - 2 * day,
    },
  ];

  const interests: SuggestionInterest[] = [
    { suggestionId: 'sug_seed_kic', userId: 'demo_trader', createdAt: now - 9 * day },
    { suggestionId: 'sug_seed_kic', userId: 'community_aline', createdAt: now - 8 * day },
    { suggestionId: 'sug_seed_kic', userId: 'community_eric', createdAt: now - 7 * day },
    { suggestionId: 'sug_seed_kic', userId: 'community_claire', createdAt: now - 6 * day },
    { suggestionId: 'sug_seed_kic', userId: 'community_jean', createdAt: now - 4 * day },
    { suggestionId: 'sug_seed_kic', userId: 'admin_reviewer', createdAt: now - 3 * day },
    { suggestionId: 'sug_seed_5g', userId: 'community_aline', createdAt: now - 7 * day },
    { suggestionId: 'sug_seed_5g', userId: 'demo_trader', createdAt: now - 6 * day },
    { suggestionId: 'sug_seed_5g', userId: 'community_eric', createdAt: now - 5 * day },
    { suggestionId: 'sug_seed_5g', userId: 'community_claire', createdAt: now - 4 * day },
    { suggestionId: 'sug_seed_5g', userId: 'community_jean', createdAt: now - 3 * day },
    { suggestionId: 'sug_seed_coffee', userId: 'demo_trader', createdAt: now - 5 * day },
    { suggestionId: 'sug_seed_coffee', userId: 'community_aline', createdAt: now - 4 * day },
    { suggestionId: 'sug_seed_coffee', userId: 'community_jean', createdAt: now - 3 * day },
    { suggestionId: 'sug_seed_coffee', userId: 'community_claire', createdAt: now - 2 * day },
    { suggestionId: 'sug_seed_fe', userId: 'community_eric', createdAt: now - 2 * day },
    { suggestionId: 'sug_seed_fe', userId: 'community_jean', createdAt: now - 1 * day },
    { suggestionId: 'sug_seed_fe', userId: 'community_aline', createdAt: now - 12 * 3600_000 },
  ];

  const history: SuggestionHistoryEntry[] = [
    {
      id: 'hist_seed_kic_1',
      suggestionId: 'sug_seed_kic',
      actorId: 'demo_trader',
      actorName: 'Demo Trader',
      fromStatus: null,
      toStatus: 'submitted',
      note: 'Suggestion submitted.',
      createdAt: now - 10 * day,
    },
    {
      id: 'hist_seed_kic_2',
      suggestionId: 'sug_seed_kic',
      actorId: 'admin_reviewer',
      actorName: 'Market Review Admin',
      fromStatus: 'submitted',
      toStatus: 'under_review',
      note: 'Checking RDB reporting cadence.',
      createdAt: now - 6 * day,
    },
    {
      id: 'hist_seed_kic_3',
      suggestionId: 'sug_seed_kic',
      actorId: 'admin_reviewer',
      actorName: 'Market Review Admin',
      fromStatus: 'under_review',
      toStatus: 'approved',
      note: 'Clear resolution source; ready to list as a live market.',
      createdAt: now - 2 * day,
    },
    {
      id: 'hist_seed_5g_1',
      suggestionId: 'sug_seed_5g',
      actorId: 'community_aline',
      actorName: 'Aline U.',
      fromStatus: null,
      toStatus: 'submitted',
      note: 'Suggestion submitted.',
      createdAt: now - 7 * day,
    },
    {
      id: 'hist_seed_5g_2',
      suggestionId: 'sug_seed_5g',
      actorId: 'admin_reviewer',
      actorName: 'Market Review Admin',
      fromStatus: 'submitted',
      toStatus: 'under_review',
      note: 'Reviewing definition of commercial residential availability.',
      createdAt: now - 3 * day,
    },
    {
      id: 'hist_seed_coffee_1',
      suggestionId: 'sug_seed_coffee',
      actorId: 'demo_trader',
      actorName: 'Demo Trader',
      fromStatus: null,
      toStatus: 'submitted',
      note: 'Suggestion submitted.',
      createdAt: now - 5 * day,
    },
    {
      id: 'hist_seed_coffee_2',
      suggestionId: 'sug_seed_coffee',
      actorId: 'admin_reviewer',
      actorName: 'Market Review Admin',
      fromStatus: 'submitted',
      toStatus: 'needs_clarification',
      note: 'Requested fiscal vs calendar year clarification.',
      createdAt: now - 1 * day,
    },
    {
      id: 'hist_seed_fe_1',
      suggestionId: 'sug_seed_fe',
      actorId: 'community_eric',
      actorName: 'Eric N.',
      fromStatus: null,
      toStatus: 'submitted',
      note: 'Suggestion submitted.',
      createdAt: now - 2 * day,
    },
  ];

  const notes: SuggestionNote[] = [
    {
      id: 'note_seed_5g_1',
      suggestionId: 'sug_seed_5g',
      adminId: 'admin_reviewer',
      adminName: 'Market Review Admin',
     text: 'Confirm whether pilot/beta 5G hotspots count or only general public retail plans.',
      createdAt: now - 3 * day,
    },
  ];

  const notifications: AppNotification[] = [
    {
      id: 'notif_seed_coffee',
      userId: USER_ID,
      suggestionId: 'sug_seed_coffee',
      title: 'Clarification requested',
      body: 'Admin asked to confirm fiscal vs calendar year for the coffee export revenue suggestion.',
      read: false,
      createdAt: now - 1 * day,
    },
  ];

  return { suggestions, interests, history, notes, notifications };
}

function makeFreshWallet(now = Date.now()): UserWalletSnapshot {
  return {
    balance: 50_000,
    dailyDepositLimit: 100_000,
    depositedToday: 0,
    onBreak: false,
    positions: {},
    ledger: [
      {
        id: `led_signup_${now}_${Math.floor(Math.random() * 1000)}`,
        kind: 'deposit',
        amount: 50_000,
        ref: 'signup-play-bonus',
        createdAt: now,
      },
    ],
  };
}

function saveActiveWalletSnapshot(state: ExchangeState): Record<string, UserWalletSnapshot> {
  const existing = state.accountWallets ?? {};
  return {
    ...existing,
    [state.user.id]: {
      balance: state.user.balance,
      dailyDepositLimit: state.user.dailyDepositLimit,
      depositedToday: state.user.depositedToday,
      onBreak: state.user.onBreak,
      positions: state.positions,
      ledger: state.ledger,
    },
  };
}

export function loadState(): ExchangeState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<ExchangeState>;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.markets)) {
      return createInitialState();
    }
    const base = createInitialState();
    const hasSuggestions = Array.isArray(parsed.suggestions) && parsed.suggestions.length > 0;
    const loadedUserId = parsed.user?.id ?? base.user.id;
    const loadedUser = {
      ...base.user,
      ...(parsed.user ?? {}),
      isAdmin: parsed.user?.isAdmin ?? false,
    };
    const loadedPositions = parsed.positions ?? base.positions;
    const loadedLedger = Array.isArray(parsed.ledger) ? parsed.ledger : base.ledger;
    const loadedWallets: Record<string, UserWalletSnapshot> = {
      ...(base.accountWallets ?? {}),
      ...(parsed.accountWallets ?? {}),
      [loadedUserId]: {
        balance: loadedUser.balance,
        dailyDepositLimit: loadedUser.dailyDepositLimit,
        depositedToday: loadedUser.depositedToday,
        onBreak: loadedUser.onBreak,
        positions: loadedPositions,
        ledger: loadedLedger,
      },
    };
    const migratedMarkets = parsed.markets.map((m) => {
      let next = m;
      if (m.category === 'Tech & business') {
        next = {
          ...next,
          category: (m.id === 'rse-listing-2027' ? 'Finance' : 'Companies') as Category,
        };
      }
      if (Array.isArray(next.history) && next.history.length <= 40) {
        const baseMatch = base.markets.find((bm) => bm.id === next.id);
        if (baseMatch && baseMatch.lastYesPrice === next.lastYesPrice) {
          next = { ...next, history: baseMatch.history };
        }
      }
      return next;
    });
    return {
      ...base,
      ...parsed,
      markets: migratedMarkets,
      user: loadedUser,
      accountWallets: loadedWallets,
      accounts:
        Array.isArray(parsed.accounts) && parsed.accounts.length > 0
          ? parsed.accounts
          : base.accounts,
      suggestions: hasSuggestions ? parsed.suggestions! : base.suggestions,
      suggestionInterests: hasSuggestions && Array.isArray(parsed.suggestionInterests)
        ? parsed.suggestionInterests
        : base.suggestionInterests,
      suggestionHistory: hasSuggestions && Array.isArray(parsed.suggestionHistory)
        ? parsed.suggestionHistory
        : base.suggestionHistory,
      suggestionNotes: hasSuggestions && Array.isArray(parsed.suggestionNotes)
        ? parsed.suggestionNotes
        : base.suggestionNotes,
      notifications:
        Array.isArray(parsed.notifications) && parsed.notifications.length > 0
          ? parsed.notifications
          : base.notifications,
    };
  } catch {
    return createInitialState();
  }
}

export function saveState(state: ExchangeState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota failures
  }
}

export function otherSide(side: Side): Side {
  return side === 'yes' ? 'no' : 'yes';
}

export function getPosition(state: ExchangeState, marketId: string): Position {
  return (
    state.positions[marketId] ?? {
      marketId,
      yes: 0,
      no: 0,
      yesCostTotal: 0,
      noCostTotal: 0,
    }
  );
}

/**
 * Cash locked by open user orders, matching app/engine.py `reserved()`.
 * Contracts that would close an opposite holding need no cash.
 */
export function getReservedCash(state: ExchangeState, userId: string = state.user.id): number {
  const openOrders = state.orders
    .filter((o) => o.userId === userId && o.status === 'open')
    .sort((a, b) => {
      if (a.marketId !== b.marketId) return a.marketId.localeCompare(b.marketId);
      if (a.side !== b.side) return a.side.localeCompare(b.side);
      if (a.price !== b.price) return b.price - a.price;
      return a.createdAt - b.createdAt;
    });

  let total = 0;
  const cover: Record<string, number> = {};
  for (const o of openOrders) {
    const key = `${o.marketId}:${o.side}`;
    if (cover[key] === undefined) {
      const pos = getPosition(state, o.marketId);
      cover[key] = otherSide(o.side) === 'yes' ? pos.yes : pos.no;
    }
    const closing = Math.min(cover[key], o.remaining);
    cover[key] -= closing;
    total += (o.remaining - closing) * (o.price + state.feePerContract);
  }
  return total;
}

export function getAvailableCash(state: ExchangeState): number {
  return Math.max(0, state.user.balance - getReservedCash(state, state.user.id));
}

/** Grouped resting bids per side, best first: [[price, qty], ...] */
export function getOrderBook(
  state: ExchangeState,
  marketId: string
): { yes: Array<[number, number]>; no: Array<[number, number]> } {
  const group = (side: Side) => {
    const map = new Map<number, number>();
    for (const o of state.orders) {
      if (o.marketId === marketId && o.side === side && o.status === 'open' && o.remaining > 0) {
        map.set(o.price, (map.get(o.price) ?? 0) + o.remaining);
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0] - a[0])
      .slice(0, 6);
  };
  return { yes: group('yes'), no: group('no') };
}

export function getBestAsk(state: ExchangeState, marketId: string, side: Side): number {
  const contra = otherSide(side);
  let bestBid = 0;
  for (const o of state.orders) {
    if (
      o.marketId === marketId &&
      o.side === contra &&
      o.status === 'open' &&
      o.remaining > 0 &&
      o.price > bestBid
    ) {
      bestBid = o.price;
    }
  }
  if (bestBid > 0) return Math.max(1, Math.min(99, PAYOUT - bestBid));
  const market = state.markets.find((m) => m.id === marketId);
  if (!market) return 50;
  return side === 'yes' ? market.lastYesPrice : PAYOUT - market.lastYesPrice;
}

/** Exact port of app/engine.py `quote_buy` */
export function quoteBuy(
  state: ExchangeState,
  marketId: string,
  side: Side,
  amount: number,
  maxPrice?: number
): BuyQuote {
  const fee = state.feePerContract;
  const contra = otherSide(side);
  const effectiveMax = maxPrice ?? Math.min(99, getBestAsk(state, marketId, side) + 8);

  const grouped = new Map<number, number>();
  for (const o of state.orders) {
    if (
      o.marketId === marketId &&
      o.side === contra &&
      o.status === 'open' &&
      o.remaining > 0 &&
      o.userId !== state.user.id
    ) {
      grouped.set(o.price, (grouped.get(o.price) ?? 0) + o.remaining);
    }
  }

  const levels = Array.from(grouped.entries()).sort((a, b) => b[0] - a[0]);
  let budgetLeft = Math.max(0, Math.floor(amount));
  let contracts = 0;
  let cost = 0;
  let feeTotal = 0;

  for (const [bid, depth] of levels) {
    const ask = PAYOUT - bid;
    if (ask > effectiveMax) continue;
    const unitTotal = ask + fee;
    const canBuy = Math.floor(budgetLeft / unitTotal);
    if (canBuy <= 0) break;
    const qty = Math.min(canBuy, depth);
    contracts += qty;
    cost += qty * ask;
    feeTotal += qty * fee;
    budgetLeft -= qty * unitTotal;
  }

  const payout = contracts * PAYOUT;
  return {
    marketId,
    side,
    amount,
    maxPrice: effectiveMax,
    contracts,
    averagePrice: contracts > 0 ? Math.round((cost / contracts) * 100) / 100 : null,
    estimatedCost: cost + feeTotal,
    maxCost: contracts * (effectiveMax + fee),
    fee: feeTotal,
    payout,
    profit: payout - cost - feeTotal,
  };
}

/** Exact port of app/engine.py `quote_cashout` */
export function quoteCashout(
  state: ExchangeState,
  marketId: string,
  side: Side,
  qty: number
): CashoutQuote {
  const fee = state.feePerContract;
  const pos = getPosition(state, marketId);
  const held = side === 'yes' ? pos.yes : pos.no;
  const reqQty = Math.min(Math.max(0, Math.floor(qty)), held);

  const grouped = new Map<number, number>();
  for (const o of state.orders) {
    if (
      o.marketId === marketId &&
      o.side === side &&
      o.status === 'open' &&
      o.remaining > 0 &&
      o.userId !== state.user.id
    ) {
      grouped.set(o.price, (grouped.get(o.price) ?? 0) + o.remaining);
    }
  }

  const levels = Array.from(grouped.entries()).sort((a, b) => b[0] - a[0]);
  let remaining = reqQty;
  let contracts = 0;
  let proceeds = 0;
  let feeTotal = 0;

  for (const [bid, depth] of levels) {
    if (remaining <= 0) break;
    const filled = Math.min(remaining, depth);
    contracts += filled;
    remaining -= filled;
    proceeds += filled * Math.max(0, bid - fee);
    feeTotal += filled * fee;
  }

  return {
    marketId,
    side,
    requested: reqQty,
    contracts,
    averagePrice:
      contracts > 0 ? Math.round(((proceeds + feeTotal) / contracts) * 100) / 100 : null,
    fee: feeTotal,
    receive: proceeds,
    unfilled: reqQty - contracts,
  };
}

/** Exact port of app/engine.py `place_order` */
export function placeOrder(
  prevState: ExchangeState,
  marketId: string,
  side: Side,
  price: number,
  qty: number,
  tif: TimeInForce = 'gtc'
): OrderResult {
  const fail = (error: string): OrderResult => ({
    ok: false,
    error,
    filled: 0,
    resting: 0,
    cancelled: 0,
    nettedPairs: 0,
    nettedAmount: 0,
    totalSpent: 0,
    totalFees: 0,
    state: prevState,
  });

  if (!prevState.user.signedIn) return fail('state.error');
  if (prevState.user.onBreak) return fail('trade.pausedAccount');
  if (!Number.isInteger(price) || price < 1 || price > 99) return fail('state.error');
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return fail('state.error');

  const market = prevState.markets.find((m) => m.id === marketId);
  if (!market || market.status !== 'open') return fail('market.closed');

  const now = Date.now();
  const fee = prevState.feePerContract;

  // Shallow clone mutable collections
  const state: ExchangeState = {
    ...prevState,
    user: { ...prevState.user },
    markets: prevState.markets.map((m) => (m.id === marketId ? { ...m, history: [...m.history] } : m)),
    orders: prevState.orders.map((o) => ({ ...o })),
    trades: [...prevState.trades],
    positions: { ...prevState.positions },
    ledger: [...prevState.ledger],
  };

  const targetMarket = state.markets.find((m) => m.id === marketId)!;

  const activeUserId = state.user.id;

  // Prevent self-trading: cancel user's own orders that this would cross
  for (const o of state.orders) {
    if (
      o.userId === activeUserId &&
      o.marketId === marketId &&
      o.side === otherSide(side) &&
      o.status === 'open' &&
      o.price >= PAYOUT - price
    ) {
      o.status = 'cancelled';
    }
  }

  const orderId = `ord_${now}_${Math.floor(Math.random() * 10000)}`;
  const order: Order = {
    id: orderId,
    userId: activeUserId,
    marketId,
    side,
    price,
    qty,
    remaining: qty,
    status: 'open',
    createdAt: now,
  };
  state.orders.push(order);

  // Check collateral reservation
  if (getReservedCash(state, activeUserId) > state.user.balance) {
    return fail('error.balance');
  }

  // Find matching resting maker orders
  const makers = state.orders
    .filter(
      (o) =>
        o.id !== orderId &&
        o.marketId === marketId &&
        o.side === otherSide(side) &&
        o.status === 'open' &&
        o.remaining > 0 &&
        o.price >= PAYOUT - price
    )
    .sort((a, b) => (b.price !== a.price ? b.price - a.price : a.createdAt - b.createdAt));

  let filled = 0;
  let totalSpent = 0;
  let totalFees = 0;
  let nettedPairs = 0;
  let lastYes = targetMarket.lastYesPrice;

  const pos: Position = { ...getPosition(state, marketId) };

  for (const m of makers) {
    if (order.remaining <= 0) break;
    const n = Math.min(order.remaining, m.remaining);
    const fillPrice = PAYOUT - m.price;

    order.remaining -= n;
    m.remaining -= n;
    if (m.remaining === 0) m.status = 'filled';
    if (order.remaining === 0) order.status = 'filled';

    // Update position & cost basis
    if (side === 'yes') {
      pos.yes += n;
      pos.yesCostTotal += n * fillPrice;
    } else {
      pos.no += n;
      pos.noCostTotal += n * fillPrice;
    }

    const pairs = Math.min(pos.yes, pos.no);
    if (pairs > 0) {
      const avgY = pos.yes > 0 ? pos.yesCostTotal / pos.yes : 0;
      const avgN = pos.no > 0 ? pos.noCostTotal / pos.no : 0;
      pos.yes -= pairs;
      pos.no -= pairs;
      pos.yesCostTotal = Math.max(0, pos.yesCostTotal - avgY * pairs);
      pos.noCostTotal = Math.max(0, pos.noCostTotal - avgN * pairs);
      nettedPairs += pairs;
    }

    const cost = n * fillPrice;
    const charge = n * fee;
    totalSpent += cost;
    totalFees += charge;
    filled += n;

    lastYes = side === 'yes' ? fillPrice : m.price;
    targetMarket.volumeContracts += n;

    state.trades.unshift({
      id: `tr_${now}_${filled}_${Math.floor(Math.random() * 1000)}`,
      marketId,
      yesPrice: lastYes,
      takerSide: side,
      qty: n,
      createdAt: now,
    });
  }

  let cancelled = 0;
  if (tif === 'ioc' && order.remaining > 0) {
    cancelled = order.remaining;
    order.remaining = 0;
    order.status = 'cancelled';
  }

  const nettedAmount = nettedPairs * PAYOUT;
  if (filled > 0) {
    state.user.balance += nettedAmount - totalSpent - totalFees;
    state.positions[marketId] = pos;
    if (pos.yes === 0 && pos.no === 0) {
      delete state.positions[marketId];
    }

    state.ledger.unshift({
      id: `led_fee_${now}`,
      kind: 'fee',
      amount: -totalFees,
      ref: orderId,
      marketTitle: targetMarket.title.en,
      createdAt: now,
    });
    if (nettedAmount > 0) {
      state.ledger.unshift({
        id: `led_net_${now}`,
        kind: 'netting',
        amount: nettedAmount,
        ref: orderId,
        marketTitle: targetMarket.title.en,
        createdAt: now,
      });
    }
    state.ledger.unshift({
      id: `led_tr_${now}`,
      kind: 'trade',
      amount: -totalSpent,
      ref: orderId,
      marketTitle: targetMarket.title.en,
      createdAt: now,
    });

    targetMarket.lastYesPrice = lastYes;
    targetMarket.history.push({ ts: now, yes: lastYes });
    if (targetMarket.history.length > 80) {
      targetMarket.history = targetMarket.history.slice(-80);
    }

    // Keep demo market maker stocked around the new trade price for smooth subsequent trading
    const hasMakerDepth =
      state.orders.filter((o) => o.marketId === marketId && o.userId === MAKER_USER_ID && o.status === 'open').length >= 4;
    if (!hasMakerDepth) {
      state.orders.push(...seedMakerBook(marketId, lastYes, now));
    }
  }

  return {
    ok: true,
    orderId,
    filled,
    resting: order.status === 'open' ? order.remaining : 0,
    cancelled,
    nettedPairs,
    nettedAmount,
    totalSpent,
    totalFees,
    state,
  };
}

export function cancelUserOrder(prevState: ExchangeState, orderId: string): ExchangeState {
  return {
    ...prevState,
    orders: prevState.orders.map((o) =>
      o.id === orderId && o.userId === prevState.user.id && o.status === 'open'
        ? { ...o, status: 'cancelled' }
        : o
    ),
  };
}

export function depositPlayFunds(
  prevState: ExchangeState,
  amount: number,
  method: PaymentMethod = 'momo',
  accountHint?: string
): { ok: boolean; error?: string; remaining?: number; state: ExchangeState } {
  if (!prevState.user.signedIn) return { ok: false, error: 'state.error', state: prevState };
  const clean = Math.round(amount);
  if (clean < 100) return { ok: false, error: 'state.error', state: prevState };
  const remaining = Math.max(0, prevState.user.dailyDepositLimit - prevState.user.depositedToday);
  if (clean > remaining) {
    return { ok: false, error: 'wallet.limitExceeded', remaining, state: prevState };
  }
  const now = Date.now();
  return {
    ok: true,
    state: {
      ...prevState,
      user: {
        ...prevState.user,
        balance: prevState.user.balance + clean,
        depositedToday: prevState.user.depositedToday + clean,
      },
      ledger: [
        {
          id: `led_dep_${now}`,
          kind: 'deposit',
          amount: clean,
          ref: `sim-${method}-deposit-${now}`,
          method,
          accountHint: accountHint?.trim() || undefined,
          createdAt: now,
        },
        ...prevState.ledger,
      ],
    },
  };
}

export function withdrawPlayFunds(
  prevState: ExchangeState,
  amount: number,
  method: PaymentMethod = 'momo',
  accountHint?: string
): { ok: boolean; error?: string; state: ExchangeState } {
  if (!prevState.user.signedIn) return { ok: false, error: 'state.error', state: prevState };
  const clean = Math.round(amount);
  if (clean < 100) return { ok: false, error: 'state.error', state: prevState };
  if (clean > getAvailableCash(prevState)) {
    return { ok: false, error: 'error.balance', state: prevState };
  }
  const now = Date.now();
  return {
    ok: true,
    state: {
      ...prevState,
      user: {
        ...prevState.user,
        balance: prevState.user.balance - clean,
      },
      ledger: [
        {
          id: `led_wd_${now}`,
          kind: 'withdraw',
          amount: -clean,
          ref: `sim-${method}-withdraw-${now}`,
          method,
          accountHint: accountHint?.trim() || undefined,
          createdAt: now,
        },
        ...prevState.ledger,
      ],
    },
  };
}

function normalizePhone(phone: string): string {
  return phone.replace(/\s+/g, '').trim();
}

export function registerAccount(
  prevState: ExchangeState,
  name: string,
  phone: string,
  password: string
): { ok: boolean; error?: string; state: ExchangeState } {
  const cleanName = name.trim();
  const cleanPhone = phone.trim();
  if (cleanName.length < 2) {
    return { ok: false, error: 'Please enter your full name.', state: prevState };
  }
  if (normalizePhone(cleanPhone).length < 8) {
    return { ok: false, error: 'Please enter a valid phone number.', state: prevState };
  }
  if (password.length < 4) {
    return { ok: false, error: 'Password must be at least 4 characters.', state: prevState };
  }
  const exists = prevState.accounts.some(
    (a) => normalizePhone(a.phone) === normalizePhone(cleanPhone)
  );
  if (exists) {
    return { ok: false, error: 'An account with this phone number already exists.', state: prevState };
  }
  const now = Date.now();
  const newUser: StoredUser = {
    id: `usr_${now}_${Math.floor(Math.random() * 1000)}`,
    name: cleanName,
    phone: cleanPhone,
    password,
    isAdmin: false,
    createdAt: now,
  };
  const wallets = saveActiveWalletSnapshot(prevState);
  const freshWallet = makeFreshWallet(now);
  return {
    ok: true,
    state: {
      ...prevState,
      accounts: [...prevState.accounts, newUser],
      accountWallets: { ...wallets, [newUser.id]: freshWallet },
      user: {
        id: newUser.id,
        name: newUser.name,
        phone: newUser.phone,
        isAdmin: false,
        balance: freshWallet.balance,
        dailyDepositLimit: freshWallet.dailyDepositLimit,
        depositedToday: freshWallet.depositedToday,
        onBreak: freshWallet.onBreak,
        signedIn: true,
      },
      positions: freshWallet.positions,
      ledger: freshWallet.ledger,
    },
  };
}

export function signInAccount(
  prevState: ExchangeState,
  phone: string,
  password: string
): { ok: boolean; error?: string; state: ExchangeState } {
  const match = prevState.accounts.find(
    (a) =>
      normalizePhone(a.phone) === normalizePhone(phone) && a.password === password
  );
  if (!match) {
    return { ok: false, error: 'Phone number or password did not match.', state: prevState };
  }
  const wallets = saveActiveWalletSnapshot(prevState);
  const targetWallet = wallets[match.id] ?? makeFreshWallet();
  return {
    ok: true,
    state: {
      ...prevState,
      accountWallets: { ...wallets, [match.id]: targetWallet },
      user: {
        id: match.id,
        name: match.name,
        phone: match.phone,
        isAdmin: match.isAdmin,
        balance: targetWallet.balance,
        dailyDepositLimit: targetWallet.dailyDepositLimit,
        depositedToday: targetWallet.depositedToday,
        onBreak: targetWallet.onBreak,
        signedIn: true,
      },
      positions: targetWallet.positions,
      ledger: targetWallet.ledger,
    },
  };
}

export function switchDemoAccount(
  prevState: ExchangeState,
  accountId: string
): ExchangeState {
  const target = prevState.accounts.find((a) => a.id === accountId);
  if (!target) return prevState;
  const wallets = saveActiveWalletSnapshot(prevState);
  const targetWallet = wallets[target.id] ?? makeFreshWallet();
  return {
    ...prevState,
    accountWallets: { ...wallets, [target.id]: targetWallet },
    user: {
      id: target.id,
      name: target.name,
      phone: target.phone,
      isAdmin: target.isAdmin,
      balance: targetWallet.balance,
      dailyDepositLimit: targetWallet.dailyDepositLimit,
      depositedToday: targetWallet.depositedToday,
      onBreak: targetWallet.onBreak,
      signedIn: true,
    },
    positions: targetWallet.positions,
    ledger: targetWallet.ledger,
  };
}

export function signOutAccount(prevState: ExchangeState): ExchangeState {
  return {
    ...prevState,
    user: {
      ...prevState.user,
      signedIn: false,
    },
  };
}

export function markAllNotificationsRead(prevState: ExchangeState): ExchangeState {
  return {
    ...prevState,
    notifications: prevState.notifications.map((n) =>
      n.userId === prevState.user.id ? { ...n, read: true } : n
    ),
  };
}

