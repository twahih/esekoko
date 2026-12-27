import enBase from './locales/en.json';
import frBase from './locales/fr.json';
import rwBase from './locales/rw.json';
import monthsRw from './locales/months.rw.json';

export type Locale = 'rw' | 'en' | 'fr';

type BaseMessages = typeof enBase;

interface ExtraMessages {
  'nav.trending': string;
  'nav.themeLight': string;
  'nav.themeDark': string;
  'nav.back': string;
  'home.trendingNow': string;
  'home.trendingNote': string;
  'home.featuredKicker': string;
  'home.moreMarkets': string;
  'home.noMatches': string;
  'home.clearSearch': string;
  'home.volume': string;
  'home.outcomes': string;
  'trade.quickBuy': string;
  'trade.limitOrder': string;
  'trade.contracts': string;
  'trade.avgPrice': string;
  'trade.maxLoss': string;
  'trade.profit': string;
  'trade.limitPrice': string;
  'trade.quantity': string;
  'trade.estimatedCost': string;
  'trade.noLiquidity': string;
  'trade.filledNotice': string;
  'trade.restingNotice': string;
  'trade.nettedNotice': string;
  'trade.cashOutSuccess': string;
  'trade.cashOutShares': string;
  'trade.youReceive': string;
  'trade.holding': string;
  'trade.perContract': string;
  'trade.pausedAccount': string;
  'trade.placeLimit': string;
  'book.bid': string;
  'book.qty': string;
  'book.spread': string;
  'book.empty': string;
  'book.recentTrades': string;
  'book.time': string;
  'book.side': string;
  'book.price': string;
  'market.rulesAuthNote': string;
  'market.delayPolicy': string;
  'market.revisionPolicy': string;
  'market.cancelPolicy': string;
  'market.determination': string;
  'market.lifecycle': string;
  'market.state.open': string;
  'market.state.closed': string;
  'market.state.determined': string;
  'market.state.disputed': string;
  'market.state.settled': string;
  'market.clarifications': string;
  'market.noClarifications': string;
  'portfolio.summary': string;
  'portfolio.positionsValue': string;
  'portfolio.reserved': string;
  'portfolio.openOrders': string;
  'portfolio.cancelOrder': string;
  'portfolio.orderCancelled': string;
  'portfolio.noOrders': string;
  'portfolio.noPositions': string;
  'portfolio.exploreMarkets': string;
  'portfolio.history': string;
  'portfolio.ledgerEmpty': string;
  'portfolio.estValue': string;
  'portfolio.avgEntry': string;
  'portfolio.pnl': string;
  'wallet.title': string;
  'wallet.playExplainer': string;
  'wallet.depositSuccess': string;
  'wallet.withdrawSuccess': string;
  'wallet.limitExceeded': string;
  'wallet.depositedToday': string;
  'wallet.quickAmounts': string;
  'wallet.resetDemo': string;
  'wallet.resetDone': string;
  'wallet.feeNote': string;
  'wallet.collateralNote': string;
  'wallet.ledger': string;
  'limits.saved': string;
  'limits.breakActive': string;
  'limits.resume': string;
  'limits.pauseHint': string;
  'auth.demoAccount': string;
  'auth.signInTitle': string;
  'auth.signInBackendNote': string;
  'auth.signOutBackendSuccessDesc': string;
  'auth.signUpTitle': string;
  'auth.switchToSignUp': string;
  'auth.switchToSignIn': string;
  'auth.ageError': string;
  'auth.signedInAs': string;
  'auth.bonusNote': string;
  'nba.loading': string;
  'nba.unavailable': string;
  'nba.staleWarning': string;
  'nba.lastUpdated': string;
  'nba.attribution': string;
  'chart.chance': string;
  'chart.volume': string;
  'chart.noHistory': string;
  'ledger.deposit': string;
  'ledger.withdraw': string;
  'ledger.trade': string;
  'ledger.fee': string;
  'ledger.netting': string;
  'ledger.settlement': string;
  'footer.rulesNote': string;
  'nav.suggest': string;
  'nav.admin': string;
  'nav.notifications': string;
  'nav.markAllRead': string;
  'notif.empty': string;
  'wallet.selectMethod': string;
  'wallet.method.momo': string;
  'wallet.method.airtel': string;
  'wallet.method.bank': string;
  'wallet.method.card': string;
  'wallet.phoneHint': string;
  'wallet.bankName': string;
  'wallet.accountNumber': string;
  'wallet.cardNumber': string;
  'wallet.cardExpiry': string;
  'wallet.simulatedTag': string;
  'sug.title': string;
  'sug.subtitle': string;
  'sug.tabExplore': string;
  'sug.tabSubmit': string;
  'sug.interested': string;
  'sug.withdrawInterest': string;
  'sug.disclaimer': string;
  'sug.emptyTitle': string;
  'sug.emptyBody': string;
  'sug.submitCta': string;
  'sug.adminTitle': string;
  'sug.status.submitted': string;
  'sug.status.under_review': string;
  'sug.status.needs_clarification': string;
  'sug.status.approved': string;
  'sug.status.rejected': string;
  'sug.status.listed': string;
  'sug.status.withdrawn': string;
  'kalshi.watch': string;
  'kalshi.unwatch': string;
  'kalshi.watchlist': string;
  'kalshi.watchlistEmpty': string;
  'kalshi.volShort': string;
  'kalshi.outcome': string;
  'kalshi.paysOut': string;
  'kalshi.odds': string;
  'kalshi.getReady': string;
  'kalshi.stepSignIn': string;
  'kalshi.stepDeposit': string;
  'kalshi.stepFirstTrade': string;
  'kalshi.tradeNow': string;
  'kalshi.addFunds': string;
  'kalshi.suggestShort': string;
  'kalshi.marketsCount': string;
  'kalshi.trustIntegrity': string;
  'kalshi.trustIntegrityBody': string;
  'kalshi.trustCollateral': string;
  'kalshi.trustResponsible': string;
  'kalshi.communityKicker': string;
  'kalshi.walletKicker': string;
  'kalshi.momoAirtelBank': string;
  'kalshi.customizeView': string;
  'kalshi.modePrediction': string;
  'kalshi.modeTrader': string;
  'kalshi.modePredictionDesc': string;
  'kalshi.modeTraderDesc': string;
  'kalshi.topMovers': string;
  'kalshi.highestVolume': string;
  'kalshi.closingSoon': string;
  'kalshi.sortBy': string;
  'kalshi.buyTab': string;
  'kalshi.sellTab': string;
  'kalshi.noSideHolding': string;
  'kalshi.tapToPrefill': string;
  'kalshi.timelinePayout': string;
  'kalshi.relatedMarkets': string;
  'kalshi.accountSwitch': string;
  'kalshi.portfolioActivity': string;
  'kalshi.transfersLimits': string;
  'kalshi.language': string;
  'kalshi.copiedLink': string;
  'deposit.momoSub': string;
  'deposit.airtelSub': string;
  'deposit.cardSub': string;
  'deposit.bankSub': string;
  'deposit.mostPopular': string;
  'deposit.playMoney': string;
  'deposit.remainingToday': string;
  'role.admin': string;
  'role.trader': string;
  'notif.new': string;
  'auth.signedOut': string;
  'auth.switchedToAdmin': string;
  'auth.demoAccountsTitle': string;
  'account.title': string;
  'account.fullName': string;
  'account.phone': string;
  'account.role': string;
  'account.modeNote': string;
  'account.sessionsTitle': string;
  'account.sessionsDesc': string;
  'account.currentSession': string;
  'account.switchBtn': string;
  'account.riskTitle': string;
  'account.riskDesc': string;
  'account.preferencesTitle': string;
  'account.tradeSettings': string;
  'account.resources': string;
  'account.resetDemo': string;
  'account.resetDemoDesc': string;
  'account.transfers': string;
  'account.saveLimit': string;
  'sug.interestAdded': string;
  'sug.interestRemoved': string;
  'sug.adminRequiredTitle': string;
  'sug.adminRequiredBody': string;
  'sug.switchAdminBtn': string;
  'sug.suggestInCategory': string;
  'alerts.setAlert': string;
  'alerts.modalTitle': string;
  'alerts.contractSide': string;
  'alerts.currentProb': string;
  'alerts.condition': string;
  'alerts.above': string;
  'alerts.below': string;
  'alerts.targetLabel': string;
  'alerts.alreadyMetNote': string;
  'alerts.pushLabel': string;
  'alerts.pushDesc': string;
  'alerts.pushEnable': string;
  'alerts.pushEnabled': string;
  'alerts.pushDenied': string;
  'alerts.pushUnsupported': string;
  'alerts.pushGrantedToast': string;
  'alerts.pushDeniedToast': string;
  'alerts.createBtn': string;
  'alerts.createdToast': string;
  'alerts.deletedToast': string;
  'alerts.rearmedToast': string;
  'alerts.pausedToast': string;
  'alerts.resumedToast': string;
  'alerts.tabFeed': string;
  'alerts.tabManage': string;
  'alerts.existingForMarket': string;
  'alerts.empty': string;
  'alerts.emptyHint': string;
  'alerts.status.active': string;
  'alerts.status.triggered': string;
  'alerts.status.paused': string;
  'alerts.pause': string;
  'alerts.resume': string;
  'alerts.rearm': string;
  'alerts.delete': string;
  'alerts.nowProb': string;
  'alerts.targetShort': string;
  'alerts.triggeredTitle': string;
  'alerts.triggeredBody': string;
  'alerts.pushBannerTitle': string;
  'alerts.pushBannerBody': string;
  'alerts.manage': string;
  'auth.forgotPassword': string;
  'auth.resetTitle': string;
  'auth.resetDesc': string;
  'auth.resetRequestBtn': string;
  'auth.resetTokenLabel': string;
  'auth.resetNewPassword': string;
  'auth.resetConfirmBtn': string;
  'auth.resetSuccess': string;
  'auth.adminSignInTitle': string;
  'auth.adminSignInDesc': string;
  'auth.totpCodeLabel': string;
  'auth.openFullPage': string;
  'auth.signOutTitle': string;
  'auth.signOutConfirmDesc': string;
  'auth.signOutSuccessTitle': string;
  'auth.signOutSuccessDesc': string;
  'auth.signInAgain': string;
  'auth.backToMarkets': string;
  'auth.backToSignIn': string;
  'account.phoneVerifyTitle': string;
  'account.phoneVerifyDesc': string;
  'account.phoneVerified': string;
  'account.sendCode': string;
  'account.codeLabel': string;
  'account.verifyBtn': string;
  'account.demoCodeShown': string;
  'legal.draftEyebrow': string;
  'legal.draftNotice': string;
  'legal.termsTitle': string;
  'legal.termsBody': string;
  'legal.rulesTitle': string;
  'legal.rulesBody': string;
  'legal.privacyTitle': string;
  'legal.privacyBody': string;
  'legal.responsibleTitle': string;
  'legal.responsibleBody': string;
}

export type MessageKey = keyof BaseMessages | keyof ExtraMessages;
export type Messages = Record<MessageKey, string>;

const EXTRA: Record<Locale, ExtraMessages> = {
  en: {
    'nav.trending': 'Trending',
    'nav.themeLight': 'Light mode',
    'nav.themeDark': 'Dark mode',
    'nav.back': 'Back to markets',
    'home.trendingNow': 'Trending now',
    'home.trendingNote': 'Play money. Prices reflect live simulated order-book depth.',
    'home.featuredKicker': 'Sports · Rwanda Premier League',
    'home.moreMarkets': 'Open markets',
    'home.noMatches': 'No markets match your search.',
    'home.clearSearch': 'Clear search',
    'home.volume': 'Volume',
    'home.outcomes': 'outcomes',
    'trade.quickBuy': 'Quick buy',
    'trade.limitOrder': 'Limit',
    'trade.contracts': 'Contracts',
    'trade.avgPrice': 'Average price',
    'trade.maxLoss': 'Maximum you can lose',
    'trade.profit': 'Profit if right',
    'trade.limitPrice': 'Limit price (RWF)',
    'trade.quantity': 'Number of contracts',
    'trade.estimatedCost': 'Total cost incl. fee',
    'trade.noLiquidity': 'No matching orders at this price right now.',
    'trade.filledNotice': 'Filled {qty} {side} contracts.',
    'trade.restingNotice': '{qty} contracts resting in the order book.',
    'trade.nettedNotice': 'Netted pair returned {amount}.',
    'trade.cashOutSuccess': 'Cashed out {qty} {side} contracts for {amount}.',
    'trade.cashOutShares': 'Contracts to cash out',
    'trade.youReceive': 'You receive after fee',
    'trade.holding': 'You hold',
    'trade.perContract': 'per contract',
    'trade.pausedAccount': 'Trading is paused during your break.',
    'trade.placeLimit': 'Place limit order',
    'book.bid': 'Bid',
    'book.qty': 'Contracts',
    'book.spread': 'Spread',
    'book.empty': 'No resting orders',
    'book.recentTrades': 'Recent trades',
    'book.time': 'Time',
    'book.side': 'Side',
    'book.price': 'Price',
    'market.rulesAuthNote': 'English rules are authoritative for settlement. Kinyarwanda and French versions are drafts for review.',
    'market.delayPolicy': 'Delay policy',
    'market.revisionPolicy': 'Revision policy',
    'market.cancelPolicy': 'Cancellation policy',
    'market.determination': 'Latest determination',
    'market.lifecycle': 'Market lifecycle',
    'market.state.open': 'Open for trading',
    'market.state.closed': 'Closed',
    'market.state.determined': 'Result proposed',
    'market.state.disputed': 'Dispute window',
    'market.state.settled': 'Settled',
    'market.clarifications': 'Clarifications',
    'market.noClarifications': 'No clarifications have been appended to this market.',
    'portfolio.summary': 'Account summary',
    'portfolio.positionsValue': 'Positions value',
    'portfolio.reserved': 'Reserved in orders',
    'portfolio.openOrders': 'Open limit orders',
    'portfolio.cancelOrder': 'Cancel',
    'portfolio.orderCancelled': 'Order cancelled. Reserved cash released.',
    'portfolio.noOrders': 'You have no open limit orders.',
    'portfolio.noPositions': 'You do not hold any contracts yet.',
    'portfolio.exploreMarkets': 'Browse markets',
    'portfolio.history': 'Account ledger',
    'portfolio.ledgerEmpty': 'No transactions recorded yet.',
    'portfolio.estValue': 'Current value',
    'portfolio.avgEntry': 'Avg cost',
    'portfolio.pnl': 'Unrealised P&L',
    'wallet.title': 'Wallet',
    'wallet.playExplainer': 'Play-money wallet. Deposits and withdrawals are simulated immediately with no real funds involved.',
    'wallet.depositSuccess': 'Added {amount} to your play-money balance.',
    'wallet.withdrawSuccess': 'Withdrew {amount} from your play-money balance.',
    'wallet.limitExceeded': 'This exceeds your daily deposit limit ({remaining} remaining).',
    'wallet.depositedToday': 'Deposited today',
    'wallet.quickAmounts': 'Quick amounts',
    'wallet.resetDemo': 'Reset demo account',
    'wallet.resetDone': 'Demo markets, orders, and balance reset to RWF 50,000.',
    'wallet.feeNote': 'Fee: RWF 1 per contract per side.',
    'wallet.collateralNote': 'Every Yes + No pair is backed by RWF 100 held as collateral.',
    'wallet.ledger': 'Recent ledger entries',
    'limits.saved': 'Daily deposit limit updated.',
    'limits.breakActive': 'Your trading break is active.',
    'limits.resume': 'End break',
    'limits.pauseHint': 'Pause new orders whenever you want to step back.',
    'auth.demoAccount': 'Demo account',
    'auth.signInTitle': 'Sign in to Esekoko',
    'auth.signInBackendNote': 'Use your registered phone number and password. This session is secured by the Isoko play-money server.',
    'auth.signOutBackendSuccessDesc': 'Your server session has ended. Sign back in with your registered account.',
    'auth.signUpTitle': 'Create your Esekoko account',
    'auth.switchToSignUp': 'Need an account? Create one',
    'auth.switchToSignIn': 'Already have an account? Sign in',
    'auth.ageError': 'You must confirm you are 18 or older.',
    'auth.signedInAs': 'Signed in as',
    'auth.bonusNote': 'New play-money accounts start with RWF 50,000.',
    'nba.loading': 'Loading NBA games…',
    'nba.unavailable': 'NBA data unavailable or no games are scheduled.',
    'nba.staleWarning': 'Cached NBA data may be stale.',
    'nba.lastUpdated': 'Last updated',
    'nba.attribution': 'Powered by SportScore',
    'chart.chance': 'Implied chance',
    'chart.volume': 'Vol',
    'chart.noHistory': 'No trade history yet.',
    'ledger.deposit': 'Deposit',
    'ledger.withdraw': 'Withdraw',
    'ledger.trade': 'Contract trade',
    'ledger.fee': 'Trading fee',
    'ledger.netting': 'Matched pair payout',
    'ledger.settlement': 'Settlement',
    'footer.rulesNote': 'Each contract pays RWF 100 if right and RWF 0 if wrong. Fee RWF 1 per contract.',
    'nav.suggest': 'Suggest a market',
    'nav.admin': 'Admin',
    'nav.notifications': 'Notifications',
    'nav.markAllRead': 'Mark all read',
    'notif.empty': 'No notifications yet.',
    'wallet.selectMethod': 'Funding method',
    'wallet.method.momo': 'MTN MoMo',
    'wallet.method.airtel': 'Airtel Money',
    'wallet.method.bank': 'Bank transfer',
    'wallet.method.card': 'Card (Visa / Mastercard)',
    'wallet.phoneHint': 'Mobile money phone number',
    'wallet.bankName': 'Bank',
    'wallet.accountNumber': 'Account number',
    'wallet.cardNumber': 'Card number (last 4 digits shown)',
    'wallet.cardExpiry': 'Expiry (MM/YY)',
    'wallet.simulatedTag': 'Simulated play money â€” no real funds charged',
    'sug.title': 'Suggest a market',
    'sug.subtitle': 'Users suggest and support markets. Esekoko decides which markets get listed.',
    'sug.tabExplore': 'Explore suggestions',
    'sug.tabSubmit': 'Submit a suggestion',
    'sug.interested': "I'm interested",
    'sug.withdrawInterest': 'Withdraw interest',
    'sug.disclaimer': 'Community interest measures demand only. It is not an order, bet, or guarantee of listing.',
    'sug.emptyTitle': 'No market suggestions yet',
    'sug.emptyBody': 'Be the first to propose a clear, objectively verifiable Yes/No question for Esekoko.',
    'sug.submitCta': 'Submit a suggestion',
    'sug.adminTitle': 'Market suggestions review',
    'sug.status.submitted': 'Submitted',
    'sug.status.under_review': 'Under review',
    'sug.status.needs_clarification': 'Needs clarification',
    'sug.status.approved': 'Approved',
    'sug.status.rejected': 'Rejected',
    'sug.status.listed': 'Listed',
    'sug.status.withdrawn': 'Withdrawn',
    'kalshi.watch': 'Add to watchlist',
    'kalshi.unwatch': 'Remove from watchlist',
    'kalshi.watchlist': 'Watchlist',
    'kalshi.watchlistEmpty': 'No saved markets yet. Star any market to track it here.',
    'kalshi.volShort': 'vol',
    'kalshi.outcome': 'Market',
    'kalshi.paysOut': 'Pays out',
    'kalshi.odds': 'Odds',
    'kalshi.getReady': 'Get ready to trade',
    'kalshi.stepSignIn': 'Sign in to your account',
    'kalshi.stepDeposit': 'Deposit play funds',
    'kalshi.stepFirstTrade': 'Place your first trade',
    'kalshi.tradeNow': 'Trade now',
    'kalshi.addFunds': 'Add funds',
    'kalshi.suggestShort': 'Suggest',
    'kalshi.marketsCount': 'markets',
    'kalshi.trustIntegrity': 'Market integrity',
    'kalshi.trustIntegrityBody': 'Objective rules with English-authoritative settlement criteria.',
    'kalshi.trustCollateral': 'Fully collateralized',
    'kalshi.trustResponsible': 'Responsible trading',
    'kalshi.communityKicker': 'Community',
    'kalshi.walletKicker': 'Play wallet',
    'kalshi.momoAirtelBank': 'MoMo, Airtel, Bank & Card',
    'kalshi.customizeView': 'Customize your view',
    'kalshi.modePrediction': 'Prediction',
    'kalshi.modeTrader': 'Trader',
    'kalshi.modePredictionDesc': 'Clean probabilities, payout multipliers, and quick Yes/No buttons.',
    'kalshi.modeTraderDesc': 'Shows live best bid/ask prices and spread directly on each market card.',
    'kalshi.topMovers': 'Top movers',
    'kalshi.highestVolume': 'Highest volume',
    'kalshi.closingSoon': 'Closing soon',
    'kalshi.sortBy': 'Sort by',
    'kalshi.buyTab': 'Buy',
    'kalshi.sellTab': 'Sell',
    'kalshi.noSideHolding': 'You do not hold any {side} contracts in this market yet.',
    'kalshi.tapToPrefill': 'Click any bid to prefill a limit order',
    'kalshi.timelinePayout': 'Timeline and payout',
    'kalshi.relatedMarkets': 'People are also trading',
    'kalshi.accountSwitch': 'Account & switch role',
    'kalshi.portfolioActivity': 'Portfolio & activity',
    'kalshi.transfersLimits': 'Transfers & limits',
    'kalshi.language': 'Language',
    'kalshi.copiedLink': 'Market link copied.',
    'deposit.momoSub': 'Instant · Simulated mobile money',
    'deposit.airtelSub': 'Instant · Simulated mobile money',
    'deposit.cardSub': 'Instant · Visa / Mastercard',
    'deposit.bankSub': 'Rwanda banks · BK, I&M, Equity',
    'deposit.mostPopular': 'Most popular',
    'deposit.playMoney': 'Play money',
    'deposit.remainingToday': '{remaining} left today',
    'role.admin': 'Admin',
    'role.trader': 'Trader',
    'notif.new': 'New',
    'auth.signedOut': 'Signed out.',
    'auth.switchedToAdmin': 'Switched to play-mode Admin reviewer.',
    'auth.demoAccountsTitle': 'Play-mode accounts (switch to test Trader & Admin)',
    'account.title': 'Account & security',
    'account.fullName': 'Full name',
    'account.phone': 'Phone number',
    'account.role': 'Account role',
    'account.modeNote': 'Simulated play-money session stored locally on this device.',
    'account.sessionsTitle': 'Session management',
    'account.sessionsDesc': 'Local demo accounts available on this device.',
    'account.currentSession': 'Current session',
    'account.switchBtn': 'Switch',
    'account.riskTitle': 'Responsible risk management',
    'account.riskDesc': 'Adjust your daily simulated deposit limit or pause new orders.',
    'account.preferencesTitle': 'App settings',
    'account.tradeSettings': 'Trade settings',
    'account.resources': 'Resources & rules',
    'account.resetDemo': 'Reset demo data',
    'account.resetDemoDesc': 'Restore default markets, suggestions, and RWF 50,000 play balance.',
    'account.transfers': 'Transfers',
    'account.saveLimit': 'Save limit',
    'sug.interestAdded': 'Your interest was recorded.',
    'sug.interestRemoved': 'Your interest was withdrawn.',
    'sug.adminRequiredTitle': 'Administrator access required',
    'sug.adminRequiredBody': 'Only authorised administrators can review, approve, reject, or convert community market suggestions.',
    'sug.switchAdminBtn': 'Switch to play-mode Admin account',
    'sug.suggestInCategory': 'Suggest a market in this category',
    'alerts.setAlert': 'Set price alert',
    'alerts.modalTitle': 'Price alert',
    'alerts.contractSide': 'Contract side',
    'alerts.currentProb': 'Current probability',
    'alerts.condition': 'Alert when probability',
    'alerts.above': 'Reaches or above',
    'alerts.below': 'Drops to or below',
    'alerts.targetLabel': 'Target probability (%)',
    'alerts.alreadyMetNote': 'This threshold is already met right now â€” it will trigger immediately.',
    'alerts.pushLabel': 'Browser push notification',
    'alerts.pushDesc': 'In-app alerts always fire even if push is blocked.',
    'alerts.pushEnable': 'Enable push',
    'alerts.pushEnabled': 'Enabled',
    'alerts.pushDenied': 'Blocked in browser',
    'alerts.pushUnsupported': 'In-app only',
    'alerts.pushGrantedToast': 'Browser push notifications enabled.',
    'alerts.pushDeniedToast': 'Push blocked â€” alerts will still appear in-app.',
    'alerts.createBtn': 'Create alert',
    'alerts.createdToast': 'Alert set for {side} {op} {target}%.',
    'alerts.deletedToast': 'Price alert removed.',
    'alerts.rearmedToast': 'Price alert re-armed.',
    'alerts.pausedToast': 'Price alert paused.',
    'alerts.resumedToast': 'Price alert resumed.',
    'alerts.tabFeed': 'Feed',
    'alerts.tabManage': 'Price alerts',
    'alerts.existingForMarket': 'Your alerts on this market',
    'alerts.empty': 'No price alerts yet.',
    'alerts.emptyHint': 'Open any market and tap the alert bell to track target Yes/No probabilities.',
    'alerts.status.active': 'Active',
    'alerts.status.triggered': 'Triggered',
    'alerts.status.paused': 'Paused',
    'alerts.pause': 'Pause',
    'alerts.resume': 'Resume',
    'alerts.rearm': 'Re-arm',
    'alerts.delete': 'Delete',
    'alerts.nowProb': 'Now {prob}%',
    'alerts.targetShort': 'Target {op} {target}%',
    'alerts.triggeredTitle': 'Price alert hit: {side} {op} {target}%',
    'alerts.triggeredBody': '{market} is now at {current}% ({side}).',
    'alerts.pushBannerTitle': 'Get browser alerts',
    'alerts.pushBannerBody': 'Receive instant push alerts when target probabilities hit.',
    'alerts.manage': 'Manage alerts',
    'auth.forgotPassword': 'Forgot your password?',
    'auth.resetTitle': 'Reset your password',
    'auth.resetDesc': 'Demo reset tokens are shown on screen. Production sends them by SMS.',
    'auth.resetRequestBtn': 'Request reset token',
    'auth.resetTokenLabel': 'Demo reset token',
    'auth.resetNewPassword': 'New password (min 8 characters)',
    'auth.resetConfirmBtn': 'Set new password',
    'auth.resetSuccess': 'Password updated. You can now sign in with your new password.',
    'auth.adminSignInTitle': 'Administrator sign-in',
    'auth.adminSignInDesc': 'Admin accounts cannot place trades. TOTP two-factor code is required once enabled.',
    'auth.totpCodeLabel': 'TOTP 6-digit code (if enabled)',
    'auth.openFullPage': 'Open full-page view',
    'auth.signOutTitle': 'Sign out of Esekoko',
    'auth.signOutConfirmDesc': 'End your active play-money session on this device. Open resting orders remain safely tracked.',
    'auth.signOutSuccessTitle': 'You are signed out',
    'auth.signOutSuccessDesc': 'Your session has ended cleanly. Sign back in or switch to another demo account anytime.',
    'auth.signInAgain': 'Sign in again',
    'auth.backToMarkets': 'Back to markets',
    'auth.backToSignIn': 'Back to sign in',
    'account.phoneVerifyTitle': 'Phone verification',
    'account.phoneVerifyDesc': 'Demo SMS verification uses code 123456. Production delivers OTP codes via SMS.',
    'account.phoneVerified': 'Phone number verified.',
    'account.sendCode': 'Send demo code',
    'account.codeLabel': '6-digit verification code',
    'account.verifyBtn': 'Verify phone',
    'account.demoCodeShown': 'Demo SMS code: {code}',
    'legal.draftEyebrow': 'Draft · Needs legal review',
    'legal.draftNotice': 'This document is a working draft for play-money demonstration and requires legal counsel review before public launch.',
    'legal.termsTitle': 'Terms of use',
    'legal.termsBody': 'These draft terms govern a play-money prediction exchange demonstration. Balances carry no monetary value and cannot be redeemed for cash.',
    'legal.rulesTitle': 'Market rules',
    'legal.rulesBody': 'Each contract settles at RWF 100 when the objective YES condition is verified by the stated official source, and RWF 0 otherwise. Voided markets return RWF 50 on each side.',
    'legal.privacyTitle': 'Privacy & audit records',
    'legal.privacyBody': 'Esekoko stores account profile data, encrypted connector credentials, and append-only audit logs required for two-admin resolution integrity. No real-money card numbers are stored.',
    'legal.responsibleTitle': 'Responsible play',
    'legal.responsibleBody': 'Set daily deposit limits, verify your identity, or activate self-exclusion from Account & security whenever you want to step back.',
  },
  rw: {
    'nav.trending': 'Bigezweho',
    'nav.themeLight': 'Urumuri',
    'nav.themeDark': 'Umwijima',
    'nav.back': 'Subira ku masoko',
    'home.trendingNow': 'Ibigezweho ubu',
    'home.trendingNote': 'Amafaranga yo kwitoza. Ibiciro bigaragaza isoko ryigana iry\'ukuri.',
    'home.featuredKicker': 'Imikino · Shampiyona y\'u Rwanda',
    'home.moreMarkets': 'Amasoko afunguye',
    'home.noMatches': 'Nta soko rihura n\'ibyo ushakisha.',
    'home.clearSearch': 'Siba ibyo washatse',
    'home.volume': 'Ingano',
    'home.outcomes': 'ibisubizo',
    'trade.quickBuy': 'Gura vuba',
    'trade.limitOrder': 'Igiciro utanze',
    'trade.contracts': 'Amasezerano',
    'trade.avgPrice': 'Igiciro cy\'impuzandengo',
    'trade.maxLoss': 'Ibyo ushobora gutakaza byose',
    'trade.profit': 'Inyungu iyo uvuze ukuri',
    'trade.limitPrice': 'Igiciro ushaka (RWF)',
    'trade.quantity': 'Umubare w\'amasezerano',
    'trade.estimatedCost': 'Igiciro hamwe na serivisi',
    'trade.noLiquidity': 'Nta byifuzo bihura n\'iki giciro ubu.',
    'trade.filledNotice': 'Waguze amasezerano {qty} ya {side}.',
    'trade.restingNotice': 'Amasezerano {qty} ategereje mu isoko.',
    'trade.nettedNotice': 'Amasezerano ahuye yasubije {amount}.',
    'trade.cashOutSuccess': 'Wagurishije amasezerano {qty} ya {side} ku {amount}.',
    'trade.cashOutShares': 'Amasezerano ushaka kugurisha',
    'trade.youReceive': 'Uhabwa nyuma ya serivisi',
    'trade.holding': 'Ufite',
    'trade.perContract': 'kuri buri masezerano',
    'trade.pausedAccount': 'Gucuruza byahagaze mu karuhuko kawe.',
    'trade.placeLimit': 'Ohereza icyifuzo',
    'book.bid': 'Icyifuzo',
    'book.qty': 'Umubare',
    'book.spread': 'Ikinyuranyo',
    'book.empty': 'Nta byifuzo biri mu isoko',
    'book.recentTrades': 'Ubucuruzi buheruka',
    'book.time': 'Igihe',
    'book.side': 'Uruhande',
    'book.price': 'Igiciro',
    'market.rulesAuthNote': 'Amategeko yo mu Cyongereza niyo afatwa nk\'ukuri mu kwemeza igisubizo. Ikinyarwanda n\'Igifaransa biri mu isuzuma.',
    'market.delayPolicy': 'Iyo byatinze',
    'market.revisionPolicy': 'Iyo byahinduwe',
    'market.cancelPolicy': 'Iyo byasheshwe',
    'market.determination': 'Igihe ntarengwa cyo kwemeza',
    'market.lifecycle': 'Ibyiciro by\'isoko',
    'market.state.open': 'Rirafunguye',
    'market.state.closed': 'Ryafunzwe',
    'market.state.determined': 'Igisubizo cyatanzwe',
    'market.state.disputed': 'Igihe cyo kujurira',
    'market.state.settled': 'Ryarangiye',
    'market.clarifications': 'Ibisobanuro by\'inyongera',
    'market.noClarifications': 'Nta bisobanuro by\'inyongera biratangwa kuri iri soko.',
    'portfolio.summary': 'Incamake ya konti',
    'portfolio.positionsValue': 'Agaciro k\'amasezerano',
    'portfolio.reserved': 'Ayo wabitse mu byifuzo',
    'portfolio.openOrders': 'Ibyifuzo bitegereje',
    'portfolio.cancelOrder': 'Hagarika',
    'portfolio.orderCancelled': 'Icyifuzo cyahagaritswe. Amafaranga yasubijwe.',
    'portfolio.noOrders': 'Nta byifuzo bitegereje ufite.',
    'portfolio.noPositions': 'Nta masezerano ufite ubu.',
    'portfolio.exploreMarkets': 'Reba amasoko',
    'portfolio.history': 'Amateka y\'amafaranga',
    'portfolio.ledgerEmpty': 'Nta gikorwa kirandikwa.',
    'portfolio.estValue': 'Agaciro ubu',
    'portfolio.avgEntry': 'Igiciro waguze',
    'portfolio.pnl': 'Inyungu cyangwa igihombo',
    'wallet.title': 'Ikofi',
    'wallet.playExplainer': 'Ikofi y\'amafaranga yo kwitoza. Gushyiramo no kubikuza bikorwa ako kanya nta mafaranga nyakuri akoreshejwe.',
    'wallet.depositSuccess': 'Washyize {amount} kuri konti yawe yo kwitoza.',
    'wallet.withdrawSuccess': 'Wabikuje {amount} kuri konti yawe yo kwitoza.',
    'wallet.limitExceeded': 'Ibi birenze umubare ntarengwa w\'umunsi (hasigaye {remaining}).',
    'wallet.depositedToday': 'Ayo washyizemo uyu munsi',
    'wallet.quickAmounts': 'Imibare ihari',
    'wallet.resetDemo': 'Subiza konti ku ntangiriro',
    'wallet.resetDone': 'Amasoko n\'amafaranga byasubijwe kuri RWF 50,000.',
    'wallet.feeNote': 'Amafaranga ya serivisi: RWF 1 kuri buri masezerano.',
    'wallet.collateralNote': 'Buri masezerano ya Yego + Oya ahagarikiwe na RWF 100.',
    'wallet.ledger': 'Ibikorwa biheruka',
    'limits.saved': 'Umubare ntarengwa wavuguruwe.',
    'limits.breakActive': 'Akaruhuko ko gucuruza karatangiye.',
    'limits.resume': 'Rangiza akaruhuko',
    'limits.pauseHint': 'Hagarika gucuruza igihe cyose ushaka kwitekerezaho.',
    'auth.demoAccount': 'Konti yo kwitoza',
    'auth.signInTitle': 'Injira muri Esekoko',
    'auth.signInBackendNote': 'Koresha nimero ya terefone wanditse nâ€™ijambo ryâ€™ibanga. Iyi sesiyo ishinzwe nâ€™iseriveri ya Isoko yâ€™amafaranga yo kwitoza.',
    'auth.signOutBackendSuccessDesc': 'Sesiyo yawe ku mugaragaro yarangiye. Ongera winjire ukoreshe konti wanditsemo.',
    'auth.signUpTitle': 'Fungura konti yawe muri Esekoko',
    'auth.switchToSignUp': 'Nta konti ufite? Yifungure',
    'auth.switchToSignIn': 'Usanganywe konti? Injira',
    'auth.ageError': 'Ugomba kwemeza ko ufite imyaka 18 cyangwa irenga.',
    'auth.signedInAs': 'Winjiye nka',
    'auth.bonusNote': 'Konti nshya yo kwitoza itangirana na RWF 50,000.',
    'nba.loading': 'Turimo gushyira amakuru ya NBA…',
    'nba.unavailable': 'Amakuru ya NBA ntabonetse cyangwa nta mikino iteganijwe.',
    'nba.staleWarning': 'Amakuru ya NBA yabitswe ashobora kuba ashaje.',
    'nba.lastUpdated': 'Yavuguruwe bwa nyuma',
    'nba.attribution': 'Amakuru atangwa na SportScore',
    'chart.chance': 'Amahirwe',
    'chart.volume': 'Ingano',
    'chart.noHistory': 'Nta mateka y\'ibiciro arahari.',
    'ledger.deposit': 'Gushyiramo',
    'ledger.withdraw': 'Kubikuza',
    'ledger.trade': 'Kugura amasezerano',
    'ledger.fee': 'Serivisi',
    'ledger.netting': 'Amaserano ahuye',
    'ledger.settlement': 'Icyishyurwa',
    'footer.rulesNote': 'Buri masezerano yishyura RWF 100 iyo uvuze ukuri. Serivisi ni RWF 1.',
    'nav.suggest': 'Saba isoko',
    'nav.admin': 'Ubuyobozi',
    'nav.notifications': 'Ubutumwa',
    'nav.markAllRead': 'Soma byose',
    'notif.empty': 'Nta butumwa burahari.',
    'wallet.selectMethod': 'Uburyo bwo kwishyura',
    'wallet.method.momo': 'MTN MoMo',
    'wallet.method.airtel': 'Airtel Money',
    'wallet.method.bank': 'Banki',
    'wallet.method.card': 'Ikarita (Visa / Mastercard)',
    'wallet.phoneHint': 'Nimero ya telefoni ya mobile money',
    'wallet.bankName': 'Banki',
    'wallet.accountNumber': 'Nimero ya konti',
    'wallet.cardNumber': 'Nimero y\'ikarita',
    'wallet.cardExpiry': 'Igihe irangirira (MM/YY)',
    'wallet.simulatedTag': 'Amafaranga yo kwitoza â€” nta mafaranga nyakuri akurwaho',
    'sug.title': 'Saba isoko',
    'sug.subtitle': 'Abakoresha batanga ibitekerezo kandi bakabishyigikira. Esekoko ihitamo amasoko yemerwa.',
    'sug.tabExplore': 'Reba ibyifuzo',
    'sug.tabSubmit': 'Tanga igitekerezo',
    'sug.interested': 'Ndabishyigikiye',
    'sug.withdrawInterest': 'Kura ijwi',
    'sug.disclaimer': 'Gushyigikira ni ukugaragaza icyifuzo gusa. Si itegeko ryo kugura cyangwa icyemezo ko isoko rizajyaho.',
    'sug.emptyTitle': 'Nta byifuzo by\'amasoko biratangwa',
    'sug.emptyBody': 'Ba uwa mbere utanga ikibazo cya Yego/Oya gisobanutse kandi kigenzurwa.',
    'sug.submitCta': 'Tanga igitekerezo',
    'sug.adminTitle': 'Isuzuma ry\'ibyifuzo by\'amasoko',
    'sug.status.submitted': 'Cyakiriwe',
    'sug.status.under_review': 'Kiri gusuzumwa',
    'sug.status.needs_clarification': 'Bikeneye ibisobanuro',
    'sug.status.approved': 'Cyemejwe',
    'sug.status.rejected': 'Cyanzwe',
    'sug.status.listed': 'Cyashyizwe ku isoko',
    'sug.status.withdrawn': 'Cyasubijwe inyuma',
    'kalshi.watch': 'Shyira mu byo ukurikirana',
    'kalshi.unwatch': 'Kura mu byo ukurikirana',
    'kalshi.watchlist': 'Ibyo nkurikirana',
    'kalshi.watchlistEmpty': 'Nta masoko urabika. Kanda ku nyenyeri kugira ngo uyakurikirane hano.',
    'kalshi.volShort': 'ingano',
    'kalshi.outcome': 'Isoko',
    'kalshi.paysOut': 'Byishyura',
    'kalshi.odds': 'Amahirwe',
    'kalshi.getReady': 'Itegure gucuruza',
    'kalshi.stepSignIn': 'Injira muri konti yawe',
    'kalshi.stepDeposit': 'Shyiramo amafaranga yo kwitoza',
    'kalshi.stepFirstTrade': 'Kora ubucuruzi bwa mbere',
    'kalshi.tradeNow': 'Curuza ubu',
    'kalshi.addFunds': 'Shyiramo',
    'kalshi.suggestShort': 'Saba',
    'kalshi.marketsCount': 'amasoko',
    'kalshi.trustIntegrity': 'Ubunyangamugayo bw\'isoko',
    'kalshi.trustIntegrityBody': 'Amategeko asobanutse n\'uburyo bw\'imibare bugenzurwa.',
    'kalshi.trustCollateral': 'Bihagarikiwe 100%',
    'kalshi.trustResponsible': 'Gucuruza mu buryo bufite inshingano',
    'kalshi.communityKicker': 'Umuryango',
    'kalshi.walletKicker': 'Ikofi yo kwitoza',
    'kalshi.momoAirtelBank': 'MoMo, Airtel, Banki n\'Ikarita',
    'kalshi.customizeView': 'Hindura uko ubireba',
    'kalshi.modePrediction': 'Amahirwe',
    'kalshi.modeTrader': 'Umucuruzi',
    'kalshi.modePredictionDesc': 'Amahirwe ku kigero cy\'ijana n\'uburyo bworoshye bwa Yego/Oya.',
    'kalshi.modeTraderDesc': 'Garagaza ibiciro bya bid/ask n\'ikinyuranyo kuri buri soko.',
    'kalshi.topMovers': 'Ibyahindutse cyane',
    'kalshi.highestVolume': 'Ifite ingano nini',
    'kalshi.closingSoon': 'Ifunga vuba',
    'kalshi.sortBy': 'Tondeka ukurikije',
    'kalshi.buyTab': 'Gura',
    'kalshi.sellTab': 'Gurisha',
    'kalshi.noSideHolding': 'Nta masezerano ya {side} ufite kuri iri soko.',
    'kalshi.tapToPrefill': 'Kanda ku giciro kugira ngo ushyireho limit order',
    'kalshi.timelinePayout': 'Igihe n\'icyishyurwa',
    'kalshi.relatedMarkets': 'Abandi banacuruza',
    'kalshi.accountSwitch': 'Konti & guhindura uruhare',
    'kalshi.portfolioActivity': 'Amasoko yanjye n\'amateka',
    'kalshi.transfersLimits': 'Kwishyura & imipaka',
    'kalshi.language': 'Ururimi',
    'kalshi.copiedLink': 'Ihuza ry\'isoko ryakopiwe.',
    'deposit.momoSub': 'Ako kanya · Mobile money yo kwitoza',
    'deposit.airtelSub': 'Ako kanya · Mobile money yo kwitoza',
    'deposit.cardSub': 'Ako kanya · Visa / Mastercard',
    'deposit.bankSub': 'Amabanki yo mu Rwanda · BK, I&M, Equity',
    'deposit.mostPopular': 'Bikunzwe cyane',
    'deposit.playMoney': 'Amafaranga yo kwitoza',
    'deposit.remainingToday': 'Hasigaye {remaining} uyu munsi',
    'role.admin': 'Umuyobozi',
    'role.trader': 'Umucuruzi',
    'notif.new': 'Gishya',
    'auth.signedOut': 'Wasohotse muri konti.',
    'auth.switchedToAdmin': 'Wahinduriye kuri konti y\'Umuyobozi (yo kwitoza).',
    'auth.demoAccountsTitle': 'Konti zo kwitoza (hindura urebe Umucuruzi n\'Umuyobozi)',
    'account.title': 'Konti n\'umutekano',
    'account.fullName': 'Amazina yose',
    'account.phone': 'Nimero ya telefoni',
    'account.role': 'Uruhare rwa konti',
    'account.modeNote': 'Iyi konti yo kwitoza ibitswe kuri iki gikoresho gusa.',
    'account.sessionsTitle': 'Gucunga konti zikoreshwa',
    'account.sessionsDesc': 'Konti zo kwitoza ziboneka kuri iki gikoresho.',
    'account.currentSession': 'Konti irimo gukoreshwa',
    'account.switchBtn': 'Hindura',
    'account.riskTitle': 'Gucunga imicururize mu mutuzo',
    'account.riskDesc': 'Hindura umupaka wo gushyiramo amafaranga ku munsi cyangwa uhagarike amakomande.',
    'account.preferencesTitle': 'Igenamiterere rya porogaramu',
    'account.tradeSettings': 'Igenamiterere ry\'ubucuruzi',
    'account.resources': 'Amabwiriza n\'ubufasha',
    'account.resetDemo': 'Subiza ku ntangiriro',
    'account.resetDemoDesc': 'Subizaho amasoko asanzwe, ibitekerezo na RWF 50,000 zo kwitoza.',
    'account.transfers': 'Kubitsa no kubikuza',
    'account.saveLimit': 'Bika umupaka',
    'sug.interestAdded': 'Ijwi ryawe ryashyizweho.',
    'sug.interestRemoved': 'Ijwi ryawe ryakuweho.',
    'sug.adminRequiredTitle': 'Bisaba uburenganzira bw\'umuyobozi',
    'sug.adminRequiredBody': 'Abayobozi babifitiye uburenganzira bonyine nibo basuzuma cyangwa bemera ibyifuzo by\'amasoko.',
    'sug.switchAdminBtn': 'Jya kuri konti y\'Umuyobozi (yo kwitoza)',
    'sug.suggestInCategory': 'Saba isoko muri iki cyiciro',
    'alerts.setAlert': 'Shyiraho integuza y\'igiciro',
    'alerts.modalTitle': 'Integuza y\'igiciro',
    'alerts.contractSide': 'Uruhande rw\'amasezerano',
    'alerts.currentProb': 'Amahirwe ariho ubu',
    'alerts.condition': 'Menyesha igihe amahirwe',
    'alerts.above': 'Ageze cyangwa arenga',
    'alerts.below': 'Amanutse cyangwa ari munsi',
    'alerts.targetLabel': 'Amahirwe ugamije (%)',
    'alerts.alreadyMetNote': 'Iki gipimo cyagezweho ubu â€” integuza izahita isohora ubutumwa.',
    'alerts.pushLabel': 'Ubutumwa bwa push kuri browser',
    'alerts.pushDesc': 'Ubutumwa muri porogaramu buhora buza n\'iyo push ifunzwe.',
    'alerts.pushEnable': 'Fungura push',
    'alerts.pushEnabled': 'Birafunguye',
    'alerts.pushDenied': 'Bifunzwe na browser',
    'alerts.pushUnsupported': 'Muri porogaramu gusa',
    'alerts.pushGrantedToast': 'Ubutumwa bwa push bwafunguwe.',
    'alerts.pushDeniedToast': 'Push ifunzwe â€” uzajya ubona ubutumwa muri porogaramu.',
    'alerts.createBtn': 'Shyiraho integuza',
    'alerts.createdToast': 'Integuza yashyizweho kuri {side} {op} {target}%.',
    'alerts.deletedToast': 'Integuza yasibwe.',
    'alerts.rearmedToast': 'Integuza yongeye gukoreshwa.',
    'alerts.pausedToast': 'Integuza yahagaritswe by\'agateganyo.',
    'alerts.resumedToast': 'Integuza yasubukuwe.',
    'alerts.tabFeed': 'Ubutumwa',
    'alerts.tabManage': 'Integuza',
    'alerts.existingForMarket': 'Integuza zawe kuri iri soko',
    'alerts.empty': 'Nta nteguza z\'ibiciro urashyiraho.',
    'alerts.emptyHint': 'Fungura isoko iryo ari ryo ryose ukande kuri kenge kugira ngo ukurikirane amahirwe ya Yego/Oya.',
    'alerts.status.active': 'Irakora',
    'alerts.status.triggered': 'Yagezweho',
    'alerts.status.paused': 'Irahagaritswe',
    'alerts.pause': 'Hagarika',
    'alerts.resume': 'Komeza',
    'alerts.rearm': 'Ongera',
    'alerts.delete': 'Siba',
    'alerts.nowProb': 'Ubu {prob}%',
    'alerts.targetShort': 'Intego {op} {target}%',
    'alerts.triggeredTitle': 'Integuza yagezweho: {side} {op} {target}%',
    'alerts.triggeredBody': '{market} igeze kuri {current}% ({side}).',
    'alerts.pushBannerTitle': 'Akira ubutumwa bwa push',
    'alerts.pushBannerBody': 'Menyeshwa ako kanya amahirwe ugamije nagerwaho.',
    'alerts.manage': 'Genzura integuza',
    'auth.forgotPassword': 'Wibagiwe ijambo ry\'ibanga?',
    'auth.resetTitle': 'Hindura ijambo ry\'ibanga',
    'auth.resetDesc': 'Muri iri gerageza, ikimenyetso cyo guhindura ijambo ry\'ibanga kigaragara hano. Mu buzima busanzwe cyoherezwa kuri SMS.',
    'auth.resetRequestBtn': 'Saba ikimenyetso',
    'auth.resetTokenLabel': 'Ikimenyetso cyo guhindura',
    'auth.resetNewPassword': 'Ijambo ry\'ibanga rishya ( nibura inyuguti 8)',
    'auth.resetConfirmBtn': 'Emeza ijambo rishya',
    'auth.resetSuccess': 'Ijambo ry\'ibanga ryahinduwe. Ubu ushobora kwinjira.',
    'auth.adminSignInTitle': 'Kwinjira kw\'abayobozi',
    'auth.adminSignInDesc': 'Konti z\'abayobozi ntizemerewe gucuruza. Kode ya TOTP irasabwa iyo yafunguwe.',
    'auth.totpCodeLabel': 'Kode ya TOTP y\'imibare 6 (iyo ihari)',
    'auth.openFullPage': 'Fungura ku rupapuro rwose',
    'auth.signOutTitle': 'Sohoka muri Esekoko',
    'auth.signOutConfirmDesc': 'Hagarika iyi sesiyo yo kwitoza kuri iki gikoresho. Ibyifuzo byawe bikomeza kubikwa neza.',
    'auth.signOutSuccessTitle': 'Wasohotse neza',
    'auth.signOutSuccessDesc': 'Sesiyo yawe yarangiye neza. Ushobora kongera kwinjira igihe icyo ari cyo cyose.',
    'auth.signInAgain': 'Ongera winjire',
    'auth.backToMarkets': 'Subira ku masoko',
    'auth.backToSignIn': 'Subira ku kwinjira',
    'account.phoneVerifyTitle': 'Kwemeza nimero ya telefoni',
    'account.phoneVerifyDesc': 'Muri iri gerageza kode ni 123456. Mu buzima busanzwe yoherezwa kuri SMS.',
    'account.phoneVerified': 'Nimero ya telefoni yemejwe.',
    'account.sendCode': 'Ohereza kode y\'igerageza',
    'account.codeLabel': 'Kode y\'imibare 6',
    'account.verifyBtn': 'Emeza telefoni',
    'account.demoCodeShown': 'Kode ya SMS y\'igerageza: {code}',
    'legal.draftEyebrow': 'Inyandiko y\'agateganyo · Ikeneye isuzuma ry\'amategeko',
    'legal.draftNotice': 'Iyi nyandiko ni iy\'igerageza ry\'amafaranga yo kwitoza kandi izasuzumwa n\'abanyamategeko mbere yo gutangira ku mugaragaro.',
    'legal.termsTitle': 'Amategeko yo gukoresha',
    'legal.termsBody': 'Aya mategeko agenga urubuga rwo kwitoza rwa Esekoko. Amafaranga yo kwitoza ntagira agaciro k\'amafaranga nyakuri.',
    'legal.rulesTitle': 'Amabwiriza y\'amasoko',
    'legal.rulesBody': 'Buri masezerano yishyura RWF 100 iyo igisubizo cya Yego cyemejwe n\'isoko ryemewe, na RWF 0 bitabaye ibyo. Isoko risheshejwe risubiza RWF 50 kuri buri ruhande.',
    'legal.privacyTitle': 'Ibanga n\'amateka y\'igenzura',
    'legal.privacyBody': 'Esekoko ibika amakuru ya konti n\'amateka adashobora gusibwa kugira ngo isesengura rikorwe mu mucyo. Nta makuru y\'amakarita nyakuri abikwa.',
    'legal.responsibleTitle': 'Gucuruza mu buryo bufite inshingano',
    'legal.responsibleBody': 'Shyiraho imipaka ya buri munsi, emeza umwirondoro wawe, cyangwa ufate ikiruhuko igihe cyose wumva ubikeneye.',
  },
  fr: {
    'nav.trending': 'Tendances',
    'nav.themeLight': 'Mode clair',
    'nav.themeDark': 'Mode sombre',
    'nav.back': 'Retour aux marchÃ©s',
    'home.trendingNow': 'Tendances du moment',
    'home.trendingNote': 'Argent fictif. Les prix reflÃ¨tent le carnet d\'ordres simulÃ©.',
    'home.featuredKicker': 'Sport · Premier League du Rwanda',
    'home.moreMarkets': 'MarchÃ©s ouverts',
    'home.noMatches': 'Aucun marchÃ© ne correspond Ã  votre recherche.',
    'home.clearSearch': 'Effacer la recherche',
    'home.volume': 'Volume',
    'home.outcomes': 'issues',
    'trade.quickBuy': 'Achat rapide',
    'trade.limitOrder': 'Limite',
    'trade.contracts': 'Contrats',
    'trade.avgPrice': 'Prix moyen',
    'trade.maxLoss': 'Perte maximale possible',
    'trade.profit': 'Gain si vous avez raison',
    'trade.limitPrice': 'Prix limite (RWF)',
    'trade.quantity': 'Nombre de contrats',
    'trade.estimatedCost': 'CoÃ»t total frais inclus',
    'trade.noLiquidity': 'Aucun ordre correspondant Ã  ce prix pour le moment.',
    'trade.filledNotice': '{qty} contrats {side} exÃ©cutÃ©s.',
    'trade.restingNotice': '{qty} contrats placÃ©s dans le carnet.',
    'trade.nettedNotice': 'Paire compensÃ©e : {amount} restituÃ©s.',
    'trade.cashOutSuccess': '{qty} contrats {side} encaissÃ©s pour {amount}.',
    'trade.cashOutShares': 'Contrats Ã  encaisser',
    'trade.youReceive': 'Vous recevez aprÃ¨s frais',
    'trade.holding': 'En portefeuille',
    'trade.perContract': 'par contrat',
    'trade.pausedAccount': 'Les Ã©changes sont en pause.',
    'trade.placeLimit': 'Placer l\'ordre limite',
    'book.bid': 'Offre',
    'book.qty': 'Contrats',
    'book.spread': 'Ã‰cart',
    'book.empty': 'Aucun ordre en attente',
    'book.recentTrades': 'Ã‰changes rÃ©cents',
    'book.time': 'Heure',
    'book.side': 'CÃ´tÃ©',
    'book.price': 'Prix',
    'market.rulesAuthNote': 'Les rÃ¨gles en anglais font foi pour la rÃ©solution. Le kinyarwanda et le franÃ§ais sont des brouillons Ã  relire.',
    'market.delayPolicy': 'Politique de retard',
    'market.revisionPolicy': 'Politique de rÃ©vision',
    'market.cancelPolicy': 'Politique d\'annulation',
    'market.determination': 'Date limite de dÃ©cision',
    'market.lifecycle': 'Cycle du marchÃ©',
    'market.state.open': 'Ouvert aux Ã©changes',
    'market.state.closed': 'Clos',
    'market.state.determined': 'RÃ©sultat proposÃ©',
    'market.state.disputed': 'FenÃªtre de contestation',
    'market.state.settled': 'RÃ©solu',
    'market.clarifications': 'PrÃ©cisions',
    'market.noClarifications': 'Aucune prÃ©cision ajoutÃ©e Ã  ce marchÃ©.',
    'portfolio.summary': 'RÃ©sumÃ© du compte',
    'portfolio.positionsValue': 'Valeur des positions',
    'portfolio.reserved': 'RÃ©servÃ© en ordres',
    'portfolio.openOrders': 'Ordres limites ouverts',
    'portfolio.cancelOrder': 'Annuler',
    'portfolio.orderCancelled': 'Ordre annulÃ©. Fonds rÃ©servÃ©s libÃ©rÃ©s.',
    'portfolio.noOrders': 'Vous n\'avez aucun ordre limite ouvert.',
    'portfolio.noPositions': 'Vous ne dÃ©tenez encore aucun contrat.',
    'portfolio.exploreMarkets': 'Voir les marchÃ©s',
    'portfolio.history': 'Journal du compte',
    'portfolio.ledgerEmpty': 'Aucune transaction enregistrÃ©e.',
    'portfolio.estValue': 'Valeur actuelle',
    'portfolio.avgEntry': 'CoÃ»t moyen',
    'portfolio.pnl': 'Plus/moins-value latente',
    'wallet.title': 'Portefeuille',
    'wallet.playExplainer': 'Portefeuille fictif. Les dÃ©pÃ´ts et retraits sont simulÃ©s instantanÃ©ment sans argent rÃ©el.',
    'wallet.depositSuccess': '{amount} ajoutÃ©s Ã  votre solde fictif.',
    'wallet.withdrawSuccess': '{amount} retirÃ©s de votre solde fictif.',
    'wallet.limitExceeded': 'Ce montant dÃ©passe votre limite quotidienne ({remaining} restants).',
    'wallet.depositedToday': 'DÃ©posÃ© aujourd\'hui',
    'wallet.quickAmounts': 'Montants rapides',
    'wallet.resetDemo': 'RÃ©initialiser le compte dÃ©mo',
    'wallet.resetDone': 'MarchÃ©s, ordres et solde remis Ã  50 000 RWF.',
    'wallet.feeNote': 'Frais : 1 RWF par contrat et par cÃ´tÃ©.',
    'wallet.collateralNote': 'Chaque paire Oui + Non est garantie par 100 RWF bloquÃ©s.',
    'wallet.ledger': 'Ã‰critures rÃ©centes',
    'limits.saved': 'Limite de dÃ©pÃ´t quotidienne mise Ã  jour.',
    'limits.breakActive': 'Votre pause est active.',
    'limits.resume': 'Reprendre',
    'limits.pauseHint': 'Mettez les nouveaux ordres en pause Ã  tout moment.',
    'auth.demoAccount': 'Compte dÃ©mo',
    'auth.signInTitle': 'Connexion Ã  Esekoko',
    'auth.signInBackendNote': 'Utilisez votre numÃ©ro de tÃ©lÃ©phone enregistrÃ© et votre mot de passe. Cette session est sÃ©curisÃ©e par le serveur Isoko en argent fictif.',
    'auth.signOutBackendSuccessDesc': 'Votre session serveur est terminÃ©e. Reconnectez-vous avec votre compte enregistrÃ©.',
    'auth.signUpTitle': 'CrÃ©er un compte Esekoko',
    'auth.switchToSignUp': 'Pas de compte ? En crÃ©er un',
    'auth.switchToSignIn': 'DÃ©jÃ  un compte ? Se connecter',
    'auth.ageError': 'Vous devez confirmer avoir 18 ans ou plus.',
    'auth.signedInAs': 'ConnectÃ© en tant que',
    'auth.bonusNote': 'Les nouveaux comptes fictifs commencent avec 50 000 RWF.',
    'nba.loading': 'Chargement des matchs NBA…',
    'nba.unavailable': 'Données NBA indisponibles ou aucun match prévu.',
    'nba.staleWarning': 'Les données NBA mises en cache peuvent être obsolètes.',
    'nba.lastUpdated': 'Dernière mise à jour',
    'nba.attribution': 'Données proposées par SportScore',
    'chart.chance': 'ProbabilitÃ© implicite',
    'chart.volume': 'Vol',
    'chart.noHistory': 'Aucun historique de prix.',
    'ledger.deposit': 'DÃ©pÃ´t',
    'ledger.withdraw': 'Retrait',
    'ledger.trade': 'Achat de contrat',
    'ledger.fee': 'Frais d\'Ã©change',
    'ledger.netting': 'Compensation de paire',
    'ledger.settlement': 'RÃ¨glement',
    'footer.rulesNote': 'Chaque contrat paie 100 RWF si exact et 0 RWF sinon. Frais 1 RWF par contrat.',
    'nav.suggest': 'Proposer un marchÃ©',
    'nav.admin': 'Admin',
    'nav.notifications': 'Notifications',
    'nav.markAllRead': 'Tout lire',
    'notif.empty': 'Aucune notification pour le moment.',
    'wallet.selectMethod': 'Moyen de paiement',
    'wallet.method.momo': 'MTN MoMo',
    'wallet.method.airtel': 'Airtel Money',
    'wallet.method.bank': 'Virement bancaire',
    'wallet.method.card': 'Carte (Visa / Mastercard)',
    'wallet.phoneHint': 'NumÃ©ro mobile money',
    'wallet.bankName': 'Banque',
    'wallet.accountNumber': 'NumÃ©ro de compte',
    'wallet.cardNumber': 'NumÃ©ro de carte',
    'wallet.cardExpiry': 'Expiration (MM/AA)',
    'wallet.simulatedTag': 'Argent fictif simulÃ© â€” aucun fonds rÃ©el dÃ©bitÃ©',
    'sug.title': 'Proposer un marchÃ©',
    'sug.subtitle': 'Les utilisateurs proposent et soutiennent des marchÃ©s. Esekoko dÃ©cide lesquels sont listÃ©s.',
    'sug.tabExplore': 'Explorer les propositions',
    'sug.tabSubmit': 'Soumettre une proposition',
    'sug.interested': 'Je suis intÃ©ressÃ©',
    'sug.withdrawInterest': 'Retirer mon soutien',
    'sug.disclaimer': "L'intÃ©rÃªt communautaire mesure la demande uniquement. Ce n'est ni un ordre ni une garantie de mise en ligne.",
    'sug.emptyTitle': 'Aucune proposition de marchÃ©',
    'sug.emptyBody': 'Soyez le premier Ã  proposer une question Oui/Non claire et vÃ©rifiable.',
    'sug.submitCta': 'Soumettre une proposition',
    'sug.adminTitle': 'Revue des propositions de marchÃ©',
    'sug.status.submitted': 'Soumis',
    'sug.status.under_review': 'En cours de revue',
    'sug.status.needs_clarification': 'PrÃ©cision requise',
    'sug.status.approved': 'ApprouvÃ©',
    'sug.status.rejected': 'RejetÃ©',
    'sug.status.listed': 'PubliÃ©',
    'sug.status.withdrawn': 'RetirÃ©',
    'kalshi.watch': 'Ajouter aux favoris',
    'kalshi.unwatch': 'Retirer des favoris',
    'kalshi.watchlist': 'Favoris',
    'kalshi.watchlistEmpty': 'Aucun marchÃ© suivi. Cliquez sur une Ã©toile pour le suivre ici.',
    'kalshi.volShort': 'vol',
    'kalshi.outcome': 'MarchÃ©',
    'kalshi.paysOut': 'Paiement',
    'kalshi.odds': 'Cote',
    'kalshi.getReady': 'PrÃªt Ã  Ã©changer',
    'kalshi.stepSignIn': 'Connectez-vous Ã  votre compte',
    'kalshi.stepDeposit': 'DÃ©poser des fonds fictifs',
    'kalshi.stepFirstTrade': 'Passer votre premier ordre',
    'kalshi.tradeNow': 'Ã‰changer',
    'kalshi.addFunds': 'DÃ©poser',
    'kalshi.suggestShort': 'Proposer',
    'kalshi.marketsCount': 'marchÃ©s',
    'kalshi.trustIntegrity': 'IntÃ©gritÃ© du marchÃ©',
    'kalshi.trustIntegrityBody': 'RÃ¨gles objectives avec rÃ©solution de rÃ©fÃ©rence en anglais.',
    'kalshi.trustCollateral': 'EntiÃ¨rement garanti',
    'kalshi.trustResponsible': 'Jeu responsable',
    'kalshi.communityKicker': 'CommunautÃ©',
    'kalshi.walletKicker': 'Portefeuille fictif',
    'kalshi.momoAirtelBank': 'MoMo, Airtel, Banque & Carte',
    'kalshi.customizeView': 'Personnaliser la vue',
    'kalshi.modePrediction': 'PrÃ©diction',
    'kalshi.modeTrader': 'Trader',
    'kalshi.modePredictionDesc': 'ProbabilitÃ©s claires, multiplicateurs et boutons Oui/Non.',
    'kalshi.modeTraderDesc': 'Affiche le meilleur bid/ask et le spread sur chaque carte.',
    'kalshi.topMovers': 'Plus fortes variations',
    'kalshi.highestVolume': 'Plus gros volume',
    'kalshi.closingSoon': 'ClÃ´ture proche',
    'kalshi.sortBy': 'Trier par',
    'kalshi.buyTab': 'Acheter',
    'kalshi.sellTab': 'Vendre',
    'kalshi.noSideHolding': 'Vous ne dÃ©tenez aucun contrat {side} sur ce marchÃ©.',
    'kalshi.tapToPrefill': 'Cliquez sur une offre pour prÃ©remplir un ordre limite',
    'kalshi.timelinePayout': 'Calendrier et paiement',
    'kalshi.relatedMarkets': 'Les autres Ã©changent aussi',
    'kalshi.accountSwitch': 'Compte et rÃ´le',
    'kalshi.portfolioActivity': 'Portefeuille et activitÃ©',
    'kalshi.transfersLimits': 'Transferts et limites',
    'kalshi.language': 'Langue',
    'kalshi.copiedLink': 'Lien du marchÃ© copiÃ©.',
    'deposit.momoSub': 'InstantanÃ© · Mobile money simulÃ©',
    'deposit.airtelSub': 'InstantanÃ© · Mobile money simulÃ©',
    'deposit.cardSub': 'InstantanÃ© · Visa / Mastercard',
    'deposit.bankSub': 'Banques du Rwanda · BK, I&M, Equity',
    'deposit.mostPopular': 'Le plus populaire',
    'deposit.playMoney': 'Argent fictif',
    'deposit.remainingToday': '{remaining} restants aujourd\'hui',
    'role.admin': 'Admin',
    'role.trader': 'Trader',
    'notif.new': 'Nouveau',
    'auth.signedOut': 'DÃ©connectÃ©.',
    'auth.switchedToAdmin': 'BasculÃ© vers le compte Admin (mode dÃ©mo).',
    'auth.demoAccountsTitle': 'Comptes de dÃ©monstration (Trader & Admin)',
    'account.title': 'Compte et sÃ©curitÃ©',
    'account.fullName': 'Nom complet',
    'account.phone': 'NumÃ©ro de tÃ©lÃ©phone',
    'account.role': 'RÃ´le du compte',
    'account.modeNote': 'Session en argent fictif stockÃ©e localement sur cet appareil.',
    'account.sessionsTitle': 'Gestion des sessions',
    'account.sessionsDesc': 'Comptes de dÃ©monstration disponibles sur cet appareil.',
    'account.currentSession': 'Session active',
    'account.switchBtn': 'Basculer',
    'account.riskTitle': 'Gestion responsable du risque',
    'account.riskDesc': 'Ajustez votre limite quotidienne fictive ou mettez les ordres en pause.',
    'account.preferencesTitle': 'ParamÃ¨tres de l\'app',
    'account.tradeSettings': 'PrÃ©fÃ©rences de trading',
    'account.resources': 'Ressources et rÃ¨gles',
    'account.resetDemo': 'RÃ©initialiser la dÃ©mo',
    'account.resetDemoDesc': 'Restaurer les marchÃ©s, suggestions et le solde de 50 000 RWF.',
    'account.transfers': 'Transferts',
    'account.saveLimit': 'Enregistrer',
    'sug.interestAdded': 'Votre soutien a Ã©tÃ© enregistrÃ©.',
    'sug.interestRemoved': 'Votre soutien a Ã©tÃ© retirÃ©.',
    'sug.adminRequiredTitle': 'AccÃ¨s administrateur requis',
    'sug.adminRequiredBody': 'Seuls les administrateurs autorisÃ©s peuvent examiner, approuver, rejeter ou publier les propositions.',
    'sug.switchAdminBtn': 'Basculer vers le compte Admin (dÃ©mo)',
    'sug.suggestInCategory': 'Proposer un marchÃ© dans cette catÃ©gorie',
    'alerts.setAlert': 'CrÃ©er une alerte de prix',
    'alerts.modalTitle': 'Alerte de prix',
    'alerts.contractSide': 'CÃ´tÃ© du contrat',
    'alerts.currentProb': 'ProbabilitÃ© actuelle',
    'alerts.condition': 'Alerter quand la probabilitÃ©',
    'alerts.above': 'Atteint ou dÃ©passe',
    'alerts.below': 'Tombe Ã  ou sous',
    'alerts.targetLabel': 'ProbabilitÃ© cible (%)',
    'alerts.alreadyMetNote': 'Ce seuil est dÃ©jÃ  atteint â€” lâ€™alerte se dÃ©clenchera immÃ©diatement.',
    'alerts.pushLabel': 'Notification push navigateur',
    'alerts.pushDesc': 'Les alertes intÃ©grÃ©es sâ€™affichent toujours mÃªme si le push est bloquÃ©.',
    'alerts.pushEnable': 'Activer push',
    'alerts.pushEnabled': 'ActivÃ©',
    'alerts.pushDenied': 'BloquÃ© dans le navigateur',
    'alerts.pushUnsupported': 'In-app uniquement',
    'alerts.pushGrantedToast': 'Notifications push activÃ©es.',
    'alerts.pushDeniedToast': 'Push bloquÃ© â€” les alertes restent visibles dans lâ€™app.',
    'alerts.createBtn': 'CrÃ©er lâ€™alerte',
    'alerts.createdToast': 'Alerte crÃ©Ã©e pour {side} {op} {target}%.',
    'alerts.deletedToast': 'Alerte supprimÃ©e.',
    'alerts.rearmedToast': 'Alerte rÃ©activÃ©e.',
    'alerts.pausedToast': 'Alerte mise en pause.',
    'alerts.resumedToast': 'Alerte reprise.',
    'alerts.tabFeed': 'Fil',
    'alerts.tabManage': 'Alertes prix',
    'alerts.existingForMarket': 'Vos alertes sur ce marchÃ©',
    'alerts.empty': 'Aucune alerte de prix.',
    'alerts.emptyHint': 'Ouvrez un marchÃ© et touchez la cloche pour suivre vos probabilitÃ©s Oui/Non cibles.',
    'alerts.status.active': 'Active',
    'alerts.status.triggered': 'DÃ©clenchÃ©e',
    'alerts.status.paused': 'En pause',
    'alerts.pause': 'Pause',
    'alerts.resume': 'Reprendre',
    'alerts.rearm': 'RÃ©armer',
    'alerts.delete': 'Supprimer',
    'alerts.nowProb': 'Actuel {prob}%',
    'alerts.targetShort': 'Cible {op} {target}%',
    'alerts.triggeredTitle': 'Alerte atteinte : {side} {op} {target}%',
    'alerts.triggeredBody': '{market} est maintenant Ã  {current}% ({side}).',
    'alerts.pushBannerTitle': 'Activer les alertes push',
    'alerts.pushBannerBody': 'Recevez une alerte instantanÃ©e dÃ¨s quâ€™un seuil est atteint.',
    'alerts.manage': 'GÃ©rer les alertes',
    'auth.forgotPassword': 'Mot de passe oubliÃ© ?',
    'auth.resetTitle': 'RÃ©initialiser le mot de passe',
    'auth.resetDesc': 'En mode dÃ©mo, le jeton sâ€™affiche Ã  lâ€™Ã©cran. En production, il est envoyÃ© par SMS.',
    'auth.resetRequestBtn': 'Demander un jeton',
    'auth.resetTokenLabel': 'Jeton de rÃ©initialisation dÃ©mo',
    'auth.resetNewPassword': 'Nouveau mot de passe (min 8 caractÃ¨res)',
    'auth.resetConfirmBtn': 'Enregistrer le mot de passe',
    'auth.resetSuccess': 'Mot de passe mis Ã  jour. Vous pouvez maintenant vous connecter.',
    'auth.adminSignInTitle': 'Connexion administrateur',
    'auth.adminSignInDesc': 'Les comptes administrateurs ne peuvent pas trader. Le code TOTP est requis sâ€™il est activÃ©.',
    'auth.totpCodeLabel': 'Code TOTP Ã  6 chiffres (si activÃ©)',
    'auth.openFullPage': 'Ouvrir en pleine page',
    'auth.signOutTitle': 'Se dÃ©connecter dâ€™Esekoko',
    'auth.signOutConfirmDesc': 'Terminez votre session fictive sur cet appareil. Vos ordres ouverts restent suivis.',
    'auth.signOutSuccessTitle': 'Vous Ãªtes dÃ©connectÃ©',
    'auth.signOutSuccessDesc': 'Votre session sâ€™est fermÃ©e proprement. Reconnectez-vous ou changez de compte dÃ©mo Ã  tout moment.',
    'auth.signInAgain': 'Se reconnecter',
    'auth.backToMarkets': 'Retour aux marchÃ©s',
    'auth.backToSignIn': 'Retour Ã  la connexion',
    'account.phoneVerifyTitle': 'VÃ©rification du tÃ©lÃ©phone',
    'account.phoneVerifyDesc': 'La vÃ©rification dÃ©mo utilise le code 123456. En production, le code est envoyÃ© par SMS.',
    'account.phoneVerified': 'NumÃ©ro de tÃ©lÃ©phone vÃ©rifiÃ©.',
    'account.sendCode': 'Envoyer le code dÃ©mo',
    'account.codeLabel': 'Code Ã  6 chiffres',
    'account.verifyBtn': 'VÃ©rifier le numÃ©ro',
    'account.demoCodeShown': 'Code SMS dÃ©mo : {code}',
    'legal.draftEyebrow': 'Brouillon · Relecture juridique requise',
    'legal.draftNotice': 'Ce document est un brouillon pour la dÃ©monstration en argent fictif et doit Ãªtre validÃ© par un conseil juridique avant lancement public.',
    'legal.termsTitle': 'Conditions dâ€™utilisation',
    'legal.termsBody': 'Ces conditions provisoires encadrent une dÃ©monstration de marchÃ© de prÃ©diction en argent fictif sans valeur monÃ©taire rÃ©elle.',
    'legal.rulesTitle': 'RÃ¨glement des marchÃ©s',
    'legal.rulesBody': 'Chaque contrat paie 100 RWF si la condition Oui officielle est vÃ©rifiÃ©e et 0 RWF sinon. Un marchÃ© annulÃ© rembourse 50 RWF de chaque cÃ´tÃ©.',
    'legal.privacyTitle': 'ConfidentialitÃ© et piste dâ€™audit',
    'legal.privacyBody': 'Esekoko enregistre les profils de compte, les connecteurs chiffrÃ©s et les journaux dâ€™audit immuables requis pour la gouvernance Ã  deux administrateurs.',
    'legal.responsibleTitle': 'Jeu responsable',
    'legal.responsibleBody': 'Configurez vos limites quotidiennes de dÃ©pÃ´t, vÃ©rifiez votre identitÃ© ou activez une pause depuis Compte et sÃ©curitÃ©.',
  },
};

export const MESSAGES: Record<Locale, Messages> = {
  en: { ...enBase, ...EXTRA.en },
  rw: { ...rwBase, ...EXTRA.rw },
  fr: { ...frBase, ...EXTRA.fr },
};

export function translate(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>
): string {
  const dict = MESSAGES[locale] ?? MESSAGES.en;
  let str = dict[key] ?? MESSAGES.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`{${k}}`, String(v));
    }
  }
  return str;
}

/**
 * Money formatting per BRAND.md:
 * - English and Kinyarwanda: `RWF 1,000`
 * - French: `1 000 RWF`
 */
export function formatMoney(amount: number, locale: Locale): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded);
  const sign = rounded < 0 ? '-' : '';
  if (locale === 'fr') {
    const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F');
    return `${sign}${formatted} RWF`;
  }
  const formatted = abs.toLocaleString('en-US');
  return `${sign}RWF ${formatted}`;
}

export function formatNumber(value: number, locale: Locale): string {
  if (locale === 'fr') {
    return Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F');
  }
  return Math.round(value).toLocaleString('en-US');
}

/**
 * Africa/Kigali date formatting using months.rw.json for Kinyarwanda per BRAND.md.
 */
export function formatKigaliDate(timestampMs: number, locale: Locale): string {
  const date = new Date(timestampMs);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Kigali',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  }).formatToParts(date);

  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const monthIdx = Number(parts.find((p) => p.type === 'month')?.value ?? '1') - 1;
  const year = parts.find((p) => p.type === 'year')?.value ?? '';

  if (locale === 'rw') {
    const monthName = monthsRw[monthIdx] ?? '';
    return `${day} ${monthName} ${year}`;
  }
  return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-GB', {
    timeZone: 'Africa/Kigali',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatKigaliTime(timestampMs: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Kigali',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(timestampMs));
}

export const CATEGORY_LABELS: Record<string, MessageKey> = {
  All: 'category.all',
  Economy: 'category.economy',
  Sports: 'category.sports',
  'Weather & farming': 'category.weather',
  Finance: 'category.finance',
  Companies: 'category.companies',
  'Tech & business': 'category.business',
};
