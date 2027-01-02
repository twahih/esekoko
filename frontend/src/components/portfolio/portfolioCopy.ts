import type { Locale } from '../../i18n';

export interface PortfolioScreenCopy {
  portfolio: string;
  positions: string;
  cash: string;
  reserved: string;
  deposit: string;
  withdraw: string;
  hideBalances: string;
  showBalances: string;
  activity: string;
  tabOpen: string;
  tabPending: string;
  tabClosed: string;
  allCategories: string;
  searchPlaceholder: string;
  sortNewest: string;
  sortValue: string;
  sortPnl: string;
  sortPayout: string;
  sortClosing: string;
  awaitingResult: string;
  openForTrading: string;
  marketValue: string;
  cashOutEstimate: string;
  unrealizedPnl: string;
  realizedPnl: string;
  totalCost: string;
  payoutIfRight: string;
  profitIfRight: string;
  mostYouCanLose: string;
  contracts: string;
  averagePrice: string;
  feesPaid: string;
  closingTime: string;
  resultSource: string;
  resolutionRule: string;
  myPosition: string;
  fillsAndOrders: string;
  noFillsOrOrders: string;
  buyMore: string;
  sell: string;
  share: string;
  sellNow: string;
  setMyPrice: string;
  youReceive: string;
  quantity: string;
  all: string;
  fillable: string;
  gross: string;
  fee: string;
  profitOrLoss: string;
  limitPrice: string;
  noBidsTitle: string;
  noBidsHint: string;
  partialLiquidity: string;
  sellRestLimit: string;
  largeLossWarning: string;
  reservedCashTitle: string;
  cancelOrder: string;
  openOrdersTitle: string;
  noOpenOrders: string;
  closedTitle: string;
  noClosedPositions: string;
  noOpenPositions: string;
  browseMarkets: string;
  cashBreakdownTitle: string;
  availableCash: string;
  reservedInOrders: string;
  pendingDeposits: string;
  pendingWithdrawals: string;
  withdrawable: string;
  activityTitle: string;
  filterAll: string;
  filterTrades: string;
  filterCash: string;
  exportCsv: string;
  exportPdf: string;
  receiptTitle: string;
  reference: string;
  time: string;
  market: string;
  price: string;
  balanceBefore: string;
  balanceAfter: string;
  status: string;
  close: string;
  shareCardTitle: string;
  cardMyPick: string;
  cardMyPosition: string;
  cardResult: string;
  showAmounts: string;
  asOf: string;
  linkCopied: string;
  won: string;
  lost: string;
  refunded: string;
  pts: string;
  entryDotHint: string;
  depositMarkerHint: string;
  retry: string;
  errorLoading: string;
  emptyActivity: string;
}

const COPY: Record<Locale, PortfolioScreenCopy> = {
  en: {
    portfolio: 'Portfolio',
    positions: 'Positions',
    cash: 'Cash',
    reserved: 'Reserved',
    deposit: 'Deposit',
    withdraw: 'Withdraw',
    hideBalances: 'Hide balances',
    showBalances: 'Show balances',
    activity: 'Activity',
    tabOpen: 'Open',
    tabPending: 'Pending',
    tabClosed: 'Closed',
    allCategories: 'All',
    searchPlaceholder: 'Search positions',
    sortNewest: 'Newest',
    sortValue: 'Value',
    sortPnl: 'P/L',
    sortPayout: 'Payout',
    sortClosing: 'Closing soon',
    awaitingResult: 'Awaiting result',
    openForTrading: 'Open',
    marketValue: 'Market value',
    cashOutEstimate: 'Cash-out estimate',
    unrealizedPnl: 'Unrealized P/L',
    realizedPnl: 'Realized P/L',
    totalCost: 'Total cost',
    payoutIfRight: 'Payout if right',
    profitIfRight: 'Profit if right',
    mostYouCanLose: 'Most you can lose',
    contracts: 'Contracts',
    averagePrice: 'Average price',
    feesPaid: 'Fees paid',
    closingTime: 'Closing time',
    resultSource: 'Result source',
    resolutionRule: 'Resolution rule',
    myPosition: 'My position',
    fillsAndOrders: 'Fills & resting orders',
    noFillsOrOrders: 'No resting orders on this market.',
    buyMore: 'Buy more',
    sell: 'Sell',
    share: 'Share',
    sellNow: 'Sell now',
    setMyPrice: 'Set my price',
    youReceive: 'You receive',
    quantity: 'Quantity',
    all: 'All',
    fillable: 'Fillable',
    gross: 'Gross',
    fee: 'Fee',
    profitOrLoss: 'Profit or loss',
    limitPrice: 'Limit price (RWF)',
    noBidsTitle: 'No buyers right now',
    noBidsHint: 'Switch to Set my price to place a limit sell order.',
    partialLiquidity: 'Only {fillable} of {requested} can sell now',
    sellRestLimit: 'Place limit for rest',
    largeLossWarning: 'This sale locks in a loss of {loss}.',
    reservedCashTitle: 'Reserved cash',
    cancelOrder: 'Cancel',
    openOrdersTitle: 'Pending orders',
    noOpenOrders: 'No pending limit orders holding cash or contracts.',
    closedTitle: 'Closed positions',
    noClosedPositions: 'No closed or settled positions yet.',
    noOpenPositions: 'No open positions yet',
    browseMarkets: 'Explore markets',
    cashBreakdownTitle: 'Cash',
    availableCash: 'Available cash',
    reservedInOrders: 'Reserved in orders',
    pendingDeposits: 'Pending deposits',
    pendingWithdrawals: 'Pending withdrawals',
    withdrawable: 'Withdrawable',
    activityTitle: 'Activity',
    filterAll: 'All',
    filterTrades: 'Trades',
    filterCash: 'Cash',
    exportCsv: 'Export CSV',
    exportPdf: 'Statement PDF',
    receiptTitle: 'Receipt',
    reference: 'Reference',
    time: 'Time',
    market: 'Market',
    price: 'Price',
    balanceBefore: 'Balance before',
    balanceAfter: 'Balance after',
    status: 'Status',
    close: 'Close',
    shareCardTitle: 'Share card',
    cardMyPick: 'My pick',
    cardMyPosition: 'My position',
    cardResult: 'Result',
    showAmounts: 'Show amounts',
    asOf: 'As of',
    linkCopied: 'Card & link ready to share',
    won: 'Won',
    lost: 'Lost',
    refunded: 'Refunded',
    pts: 'pts',
    entryDotHint: 'Dot marks your entry',
    depositMarkerHint: 'Dots on baseline mark deposits',
    retry: 'Retry',
    errorLoading: 'Could not refresh portfolio.',
    emptyActivity: 'No matching activity entries.',
  },
  fr: {
    portfolio: 'Portefeuille',
    positions: 'Positions',
    cash: 'Espèces',
    reserved: 'Réservé',
    deposit: 'Déposer',
    withdraw: 'Retirer',
    hideBalances: 'Masquer les soldes',
    showBalances: 'Afficher les soldes',
    activity: 'Activité',
    tabOpen: 'Ouvertes',
    tabPending: 'En attente',
    tabClosed: 'Clôturées',
    allCategories: 'Toutes',
    searchPlaceholder: 'Rechercher une position',
    sortNewest: 'Récentes',
    sortValue: 'Valeur',
    sortPnl: 'G/P',
    sortPayout: 'Gain max',
    sortClosing: 'Clôture proche',
    awaitingResult: 'En attente du résultat',
    openForTrading: 'Ouvert',
    marketValue: 'Valeur de marché',
    cashOutEstimate: 'Estimation de rachat',
    unrealizedPnl: 'G/P latent',
    realizedPnl: 'G/P réalisé',
    totalCost: 'Coût total',
    payoutIfRight: 'Gain si vrai',
    profitIfRight: 'Profit si vrai',
    mostYouCanLose: 'Perte maximale',
    contracts: 'Contrats',
    averagePrice: 'Prix moyen',
    feesPaid: 'Frais payés',
    closingTime: 'Clôture',
    resultSource: 'Source officielle',
    resolutionRule: 'Règle de résolution',
    myPosition: 'Ma position',
    fillsAndOrders: 'Exécutions & ordres',
    noFillsOrOrders: 'Aucun ordre en attente sur ce marché.',
    buyMore: 'Acheter plus',
    sell: 'Vendre',
    share: 'Partager',
    sellNow: 'Vendre maintenant',
    setMyPrice: 'Fixer mon prix',
    youReceive: 'Vous recevez',
    quantity: 'Quantité',
    all: 'Tout',
    fillable: 'Exécutable',
    gross: 'Brut',
    fee: 'Frais',
    profitOrLoss: 'Gain ou perte',
    limitPrice: 'Prix limite (RWF)',
    noBidsTitle: 'Aucun acheteur pour le moment',
    noBidsHint: 'Utilisez Fixer mon prix pour placer une vente limite.',
    partialLiquidity: 'Seulement {fillable} sur {requested} vendables maintenant',
    sellRestLimit: 'Placer le reste en limite',
    largeLossWarning: 'Cette vente entraîne une perte de {loss}.',
    reservedCashTitle: 'Fonds réservés',
    cancelOrder: 'Annuler',
    openOrdersTitle: 'Ordres en attente',
    noOpenOrders: 'Aucun ordre limite en attente.',
    closedTitle: 'Positions clôturées',
    noClosedPositions: 'Aucune position réglée pour le moment.',
    noOpenPositions: 'Aucune position ouverte',
    browseMarkets: 'Explorer les marchés',
    cashBreakdownTitle: 'Espèces',
    availableCash: 'Disponible',
    reservedInOrders: 'Réservé en ordres',
    pendingDeposits: 'Dépôts en attente',
    pendingWithdrawals: 'Retraits en attente',
    withdrawable: 'Retirable',
    activityTitle: 'Activité',
    filterAll: 'Tout',
    filterTrades: 'Ordres',
    filterCash: 'Espèces',
    exportCsv: 'Exporter CSV',
    exportPdf: 'Relevé PDF',
    receiptTitle: 'Reçu',
    reference: 'Référence',
    time: 'Heure',
    market: 'Marché',
    price: 'Prix',
    balanceBefore: 'Solde avant',
    balanceAfter: 'Solde après',
    status: 'Statut',
    close: 'Fermer',
    shareCardTitle: 'Carte de partage',
    cardMyPick: 'Mon choix',
    cardMyPosition: 'Ma position',
    cardResult: 'Résultat',
    showAmounts: 'Afficher les montants',
    asOf: 'Au',
    linkCopied: 'Carte et lien prêts',
    won: 'Gagné',
    lost: 'Perdu',
    refunded: 'Remboursé',
    pts: 'pts',
    entryDotHint: 'Le point indique votre entrée',
    depositMarkerHint: 'Les repères signalent les dépôts',
    retry: 'Réessayer',
    errorLoading: 'Impossible d’actualiser le portefeuille.',
    emptyActivity: 'Aucune activité correspondante.',
  },
  rw: {
    portfolio: 'Porotofoli',
    positions: 'Imyanya',
    cash: 'Amafaranga',
    reserved: 'Afashe',
    deposit: 'Kubitsa',
    withdraw: 'Kubikuza',
    hideBalances: 'Hisha imibare',
    showBalances: 'Erekana imibare',
    activity: 'Ibikorwa',
    tabOpen: 'Bifunguye',
    tabPending: 'Bitegereje',
    tabClosed: 'Byarangiye',
    allCategories: 'Byose',
    searchPlaceholder: 'Shakisha imyanya',
    sortNewest: 'Bishya',
    sortValue: 'Agaciro',
    sortPnl: 'Inyungu/Igihombo',
    sortPayout: 'Ibyo wabona',
    sortClosing: 'Biri hafi gufunga',
    awaitingResult: 'Hategerejwe igisubizo',
    openForTrading: 'Bifunguye',
    marketValue: 'Agaciro ku isoko',
    cashOutEstimate: 'Agaciro ko kuvamo',
    unrealizedPnl: 'Inyungu itarashyirwaho',
    realizedPnl: 'Inyungu yabonetse',
    totalCost: 'Ikiguzi cyose',
    payoutIfRight: 'Ibyo wabona ugatsinda',
    profitIfRight: 'Inyungu ugatsinda',
    mostYouCanLose: 'Igihombo kinini gishoboka',
    contracts: 'Kontaro',
    averagePrice: 'Igiciro mpuzandengo',
    feesPaid: 'Ikiguzi cyishyuwe',
    closingTime: 'Igihe bifungira',
    resultSource: 'Isoko y’igisubizo',
    resolutionRule: 'Amategeko yo gusoza',
    myPosition: 'Umwanya wanjye',
    fillsAndOrders: 'Ibyakozwe n’ibitegereje',
    noFillsOrOrders: 'Nta tegeko ritegereje kuri iri soko.',
    buyMore: 'Gura bindi',
    sell: 'Gurisha',
    share: 'Sangiza',
    sellNow: 'Gurisha ubu',
    setMyPrice: 'Shiraho igiciro',
    youReceive: 'Uzakira',
    quantity: 'Umubare',
    all: 'Byose',
    fillable: 'Bishoboka ubu',
    gross: 'Byose hamwe',
    fee: 'Ikiguzi',
    profitOrLoss: 'Inyungu cyangwa igihombo',
    limitPrice: 'Igiciro ntarengwa (RWF)',
    noBidsTitle: 'Nta baguzi bariho ubu',
    noBidsHint: 'Koresha Shiraho igiciro utange itegeko ryo kugurisha.',
    partialLiquidity: '{fillable} kuri {requested} gusa nibyo bigurishwa ubu',
    sellRestLimit: 'Shiraho igiciro ku bisigaye',
    largeLossWarning: 'Kugurisha ubu biguha igihombo cya {loss}.',
    reservedCashTitle: 'Amafaranga afashe',
    cancelOrder: 'Hagarika',
    openOrdersTitle: 'Amategeko ategereje',
    noOpenOrders: 'Nta tegeko ritegereje ririmo.',
    closedTitle: 'Imyanya yarangiye',
    noClosedPositions: 'Nta mwanya urarangira.',
    noOpenPositions: 'Nta myanya irimo ubu',
    browseMarkets: 'Reba amasoko',
    cashBreakdownTitle: 'Amafaranga',
    availableCash: 'Aboneka',
    reservedInOrders: 'Afashe mu mategeko',
    pendingDeposits: 'Kubitsa gutegereje',
    pendingWithdrawals: 'Kubikuza gutegereje',
    withdrawable: 'Ashobora kubikuzwa',
    activityTitle: 'Ibikorwa',
    filterAll: 'Byose',
    filterTrades: 'Ubucuruzi',
    filterCash: 'Amafaranga',
    exportCsv: 'Sohora CSV',
    exportPdf: 'Raporo PDF',
    receiptTitle: 'Inyemezabuguzi',
    reference: 'Numero y’igikorwa',
    time: 'Igihe',
    market: 'Isoko',
    price: 'Igiciro',
    balanceBefore: 'Ayariho mbere',
    balanceAfter: 'Ayariho nyuma',
    status: 'Imimerere',
    close: 'Funga',
    shareCardTitle: 'Ikarita yo gusangiza',
    cardMyPick: 'Amahitamo yanjye',
    cardMyPosition: 'Umwanya wanjye',
    cardResult: 'Igisubizo',
    showAmounts: 'Erekana amafaranga',
    asOf: 'Kugeza',
    linkCopied: 'Ikarita na link biriteguye',
    won: 'Watsinze',
    lost: 'Watsinzwe',
    refunded: 'Yasubijwe',
    pts: 'pts',
    entryDotHint: 'Akadomo kerekana igiciro winjiriyeho',
    depositMarkerHint: 'Utudomo twerekana amafaranga wabitse',
    retry: 'Ongera ugerageze',
    errorLoading: 'Ntibishoboye kuvugurura porotofoli.',
    emptyActivity: 'Nta bikorwa bihuye n’ishakisha.',
  },
};

export function getPortfolioCopy(locale: Locale): PortfolioScreenCopy {
  return COPY[locale] ?? COPY.en;
}
