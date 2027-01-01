import enBase from './locales/en.json';
import frBase from './locales/fr.json';
import rwBase from './locales/rw.json';
import monthsRw from './locales/months.rw.json';
import { toTimestampMs } from './utils/time';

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
  'auth.signUpTitle': string;
  'auth.switchToSignUp': string;
  'auth.switchToSignIn': string;
  'auth.ageError': string;
  'auth.signedInAs': string;
  'auth.bonusNote': string;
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
  'account.modeNoteBackend': string;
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
  'auth.resetDescSms': string;
  'auth.resetUnavailable': string;
  'auth.resetRequestBtn': string;
  'auth.resetTokenLabel': string;
  'auth.resetCodeLabel': string;
  'auth.resetNoticeDemo': string;
  'auth.resetNoticeSmsSent': string;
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
  'account.phoneVerifyDescSms': string;
  'account.phoneVerifyUnavailable': string;
  'account.phoneVerified': string;
  'account.sendCode': string;
  'account.sendCodeSms': string;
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
  'badge.comingSoon': string;
  'badge.sampleData': string;
  'notice.sampleDataDisabled': string;
  'notice.comingSoonRail': string;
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
    'auth.signUpTitle': 'Create your Esekoko account',
    'auth.switchToSignUp': 'Need an account? Create one',
    'auth.switchToSignIn': 'Already have an account? Sign in',
    'auth.ageError': 'You must confirm you are 18 or older.',
    'auth.signedInAs': 'Signed in as',
    'auth.bonusNote': 'New play-money accounts start with RWF 50,000.',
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
    'nav.suggest': 'Request market',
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
    'wallet.simulatedTag': 'Simulated play money — no real funds charged',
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
    'kalshi.suggestShort': 'Request',
    'kalshi.marketsCount': 'markets',
    'kalshi.trustIntegrity': 'Market integrity',
    'kalshi.trustIntegrityBody': 'Objective rules with English-authoritative settlement criteria.',
    'kalshi.trustCollateral': 'Fully collateralized',
    'kalshi.trustResponsible': 'Responsible trading',
    'kalshi.communityKicker': 'Community',
    'kalshi.walletKicker': 'Play wallet',
    'kalshi.momoAirtelBank': 'MTN MoMo active · Airtel, Bank & Card coming soon',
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
    'account.modeNoteBackend': 'Connected to the Esekoko exchange server.',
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
    'sug.suggestInCategory': 'Request a market in this category',
    'alerts.setAlert': 'Set price alert',
    'alerts.modalTitle': 'Price alert',
    'alerts.contractSide': 'Contract side',
    'alerts.currentProb': 'Current probability',
    'alerts.condition': 'Alert when probability',
    'alerts.above': 'Reaches or above',
    'alerts.below': 'Drops to or below',
    'alerts.targetLabel': 'Target probability (%)',
    'alerts.alreadyMetNote': 'This threshold is already met right now — it will trigger immediately.',
    'alerts.pushLabel': 'Browser push notification',
    'alerts.pushDesc': 'In-app alerts always fire even if push is blocked.',
    'alerts.pushEnable': 'Enable push',
    'alerts.pushEnabled': 'Enabled',
    'alerts.pushDenied': 'Blocked in browser',
    'alerts.pushUnsupported': 'In-app only',
    'alerts.pushGrantedToast': 'Browser push notifications enabled.',
    'alerts.pushDeniedToast': 'Push blocked — alerts will still appear in-app.',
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
    'auth.resetDesc': 'Simulated reset tokens are shown on screen for testing. Live deployments deliver them by SMS.',
    'auth.resetDescSms': 'Enter your registered mobile number to receive a password reset code by SMS.',
    'auth.resetUnavailable': 'Password reset by SMS is not configured on this server yet. Contact support or an administrator for account recovery.',
    'auth.resetRequestBtn': 'Request reset token',
    'auth.resetTokenLabel': 'Demo reset token',
    'auth.resetCodeLabel': 'Reset code / token',
    'auth.resetNoticeDemo': 'Simulated test code (fake SMS provider) — enter it below to complete reset.',
    'auth.resetNoticeSmsSent': 'If that account exists, a reset code was sent by SMS.',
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
    'account.phoneVerifyDesc': 'Demo SMS verification uses code 123456. Live deployments deliver OTP codes via SMS.',
    'account.phoneVerifyDescSms': 'Request a 6-digit verification code via SMS to confirm your phone number.',
    'account.phoneVerifyUnavailable': 'SMS phone verification is not configured on this server yet.',
    'account.phoneVerified': 'Phone number verified.',
    'account.sendCode': 'Send demo code',
    'account.sendCodeSms': 'Send SMS code',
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
    'badge.comingSoon': 'Coming soon',
    'badge.sampleData': 'Sample data',
    'notice.sampleDataDisabled': 'Sample data — preview only. Trading is disabled on sample markets.',
    'notice.comingSoonRail': 'Coming soon — only MTN MoMo is active right now.',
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
    'auth.signUpTitle': 'Fungura konti yawe muri Esekoko',
    'auth.switchToSignUp': 'Nta konti ufite? Yifungure',
    'auth.switchToSignIn': 'Usanganywe konti? Injira',
    'auth.ageError': 'Ugomba kwemeza ko ufite imyaka 18 cyangwa irenga.',
    'auth.signedInAs': 'Winjiye nka',
    'auth.bonusNote': 'Konti nshya yo kwitoza itangirana na RWF 50,000.',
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
    'wallet.simulatedTag': 'Amafaranga yo kwitoza — nta mafaranga nyakuri akurwaho',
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
    'kalshi.momoAirtelBank': 'MTN MoMo irakora · Airtel, Banki n’Ikarita biza vuba',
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
    'account.modeNoteBackend': 'Iyi konti ikorana na seriveri ya Esekoko.',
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
    'alerts.alreadyMetNote': 'Iki gipimo cyagezweho ubu — integuza izahita isohora ubutumwa.',
    'alerts.pushLabel': 'Ubutumwa bwa push kuri browser',
    'alerts.pushDesc': 'Ubutumwa muri porogaramu buhora buza n\'iyo push ifunzwe.',
    'alerts.pushEnable': 'Fungura push',
    'alerts.pushEnabled': 'Birafunguye',
    'alerts.pushDenied': 'Bifunzwe na browser',
    'alerts.pushUnsupported': 'Muri porogaramu gusa',
    'alerts.pushGrantedToast': 'Ubutumwa bwa push bwafunguwe.',
    'alerts.pushDeniedToast': 'Push ifunzwe — uzajya ubona ubutumwa muri porogaramu.',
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
    'auth.resetDescSms': 'Injiza nimero yawe ya telefoni wandikishije kugira ngo woherezwe kode yo guhindura ijambo ry\'ibanga kuri SMS.',
    'auth.resetUnavailable': 'Guhindura ijambo ry\'ibanga ukoresheje SMS ntibirategurwa kuri iyi seriveri. Vugisha ubufasha cyangwa umuyobozi kugira ngo bagufashe.',
    'auth.resetRequestBtn': 'Saba ikimenyetso',
    'auth.resetTokenLabel': 'Ikimenyetso cyo guhindura',
    'auth.resetCodeLabel': 'Kode yo guhindura ijambo ry\'ibanga',
    'auth.resetNoticeDemo': 'Kode y\'igerageza (SMS itari iy\'ukuri) — yinjize hasi urangize guhindura ijambo ry\'ibanga.',
    'auth.resetNoticeSmsSent': 'Niba iyo konti ibaho, kode yo guhindura yoherejwe kuri SMS.',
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
    'account.phoneVerifyDescSms': 'Saba kode y\'imibare 6 yoherezwa kuri SMS kugira ngo wemeze nimero yawe ya telefoni.',
    'account.phoneVerifyUnavailable': 'Kwemeza nimero ya telefoni ukoresheje SMS ntibirategurwa kuri iyi seriveri.',
    'account.phoneVerified': 'Nimero ya telefoni yemejwe.',
    'account.sendCode': 'Ohereza kode y\'igerageza',
    'account.sendCodeSms': 'Ohereza kode kuri SMS',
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
    'badge.comingSoon': 'Biza vuba',
    'badge.sampleData': "Amakuru y'igerageza",
    'notice.sampleDataDisabled': "Amakuru y'igerageza gusa — gucuruza kuri aya masoko ntibiratangira.",
    'notice.comingSoonRail': 'Biza vuba — MTN MoMo yonyine niyo ikora ubu.',
  },
  fr: {
    'nav.trending': 'Tendances',
    'nav.themeLight': 'Mode clair',
    'nav.themeDark': 'Mode sombre',
    'nav.back': 'Retour aux marchés',
    'home.trendingNow': 'Tendances du moment',
    'home.trendingNote': 'Argent fictif. Les prix reflètent le carnet d\'ordres simulé.',
    'home.featuredKicker': 'Sport · Premier League du Rwanda',
    'home.moreMarkets': 'Marchés ouverts',
    'home.noMatches': 'Aucun marché ne correspond à votre recherche.',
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
    'trade.estimatedCost': 'Coût total frais inclus',
    'trade.noLiquidity': 'Aucun ordre correspondant à ce prix pour le moment.',
    'trade.filledNotice': '{qty} contrats {side} exécutés.',
    'trade.restingNotice': '{qty} contrats placés dans le carnet.',
    'trade.nettedNotice': 'Paire compensée : {amount} restitués.',
    'trade.cashOutSuccess': '{qty} contrats {side} encaissés pour {amount}.',
    'trade.cashOutShares': 'Contrats à encaisser',
    'trade.youReceive': 'Vous recevez après frais',
    'trade.holding': 'En portefeuille',
    'trade.perContract': 'par contrat',
    'trade.pausedAccount': 'Les échanges sont en pause.',
    'trade.placeLimit': 'Placer l\'ordre limite',
    'book.bid': 'Offre',
    'book.qty': 'Contrats',
    'book.spread': 'Écart',
    'book.empty': 'Aucun ordre en attente',
    'book.recentTrades': 'Échanges récents',
    'book.time': 'Heure',
    'book.side': 'Côté',
    'book.price': 'Prix',
    'market.rulesAuthNote': 'Les règles en anglais font foi pour la résolution. Le kinyarwanda et le français sont des brouillons à relire.',
    'market.delayPolicy': 'Politique de retard',
    'market.revisionPolicy': 'Politique de révision',
    'market.cancelPolicy': 'Politique d\'annulation',
    'market.determination': 'Date limite de décision',
    'market.lifecycle': 'Cycle du marché',
    'market.state.open': 'Ouvert aux échanges',
    'market.state.closed': 'Clos',
    'market.state.determined': 'Résultat proposé',
    'market.state.disputed': 'Fenêtre de contestation',
    'market.state.settled': 'Résolu',
    'market.clarifications': 'Précisions',
    'market.noClarifications': 'Aucune précision ajoutée à ce marché.',
    'portfolio.summary': 'Résumé du compte',
    'portfolio.positionsValue': 'Valeur des positions',
    'portfolio.reserved': 'Réservé en ordres',
    'portfolio.openOrders': 'Ordres limites ouverts',
    'portfolio.cancelOrder': 'Annuler',
    'portfolio.orderCancelled': 'Ordre annulé. Fonds réservés libérés.',
    'portfolio.noOrders': 'Vous n\'avez aucun ordre limite ouvert.',
    'portfolio.noPositions': 'Vous ne détenez encore aucun contrat.',
    'portfolio.exploreMarkets': 'Voir les marchés',
    'portfolio.history': 'Journal du compte',
    'portfolio.ledgerEmpty': 'Aucune transaction enregistrée.',
    'portfolio.estValue': 'Valeur actuelle',
    'portfolio.avgEntry': 'Coût moyen',
    'portfolio.pnl': 'Plus/moins-value latente',
    'wallet.title': 'Portefeuille',
    'wallet.playExplainer': 'Portefeuille fictif. Les dépôts et retraits sont simulés instantanément sans argent réel.',
    'wallet.depositSuccess': '{amount} ajoutés à votre solde fictif.',
    'wallet.withdrawSuccess': '{amount} retirés de votre solde fictif.',
    'wallet.limitExceeded': 'Ce montant dépasse votre limite quotidienne ({remaining} restants).',
    'wallet.depositedToday': 'Déposé aujourd\'hui',
    'wallet.quickAmounts': 'Montants rapides',
    'wallet.resetDemo': 'Réinitialiser le compte démo',
    'wallet.resetDone': 'Marchés, ordres et solde remis à 50 000 RWF.',
    'wallet.feeNote': 'Frais : 1 RWF par contrat et par côté.',
    'wallet.collateralNote': 'Chaque paire Oui + Non est garantie par 100 RWF bloqués.',
    'wallet.ledger': 'Écritures récentes',
    'limits.saved': 'Limite de dépôt quotidienne mise à jour.',
    'limits.breakActive': 'Votre pause est active.',
    'limits.resume': 'Reprendre',
    'limits.pauseHint': 'Mettez les nouveaux ordres en pause à tout moment.',
    'auth.demoAccount': 'Compte démo',
    'auth.signInTitle': 'Connexion à Esekoko',
    'auth.signUpTitle': 'Créer un compte Esekoko',
    'auth.switchToSignUp': 'Pas de compte ? En créer un',
    'auth.switchToSignIn': 'Déjà un compte ? Se connecter',
    'auth.ageError': 'Vous devez confirmer avoir 18 ans ou plus.',
    'auth.signedInAs': 'Connecté en tant que',
    'auth.bonusNote': 'Les nouveaux comptes fictifs commencent avec 50 000 RWF.',
    'chart.chance': 'Probabilité implicite',
    'chart.volume': 'Vol',
    'chart.noHistory': 'Aucun historique de prix.',
    'ledger.deposit': 'Dépôt',
    'ledger.withdraw': 'Retrait',
    'ledger.trade': 'Achat de contrat',
    'ledger.fee': 'Frais d\'échange',
    'ledger.netting': 'Compensation de paire',
    'ledger.settlement': 'Règlement',
    'footer.rulesNote': 'Chaque contrat paie 100 RWF si exact et 0 RWF sinon. Frais 1 RWF par contrat.',
    'nav.suggest': 'Demander un marché',
    'nav.admin': 'Admin',
    'nav.notifications': 'Notifications',
    'nav.markAllRead': 'Tout lire',
    'notif.empty': 'Aucune notification pour le moment.',
    'wallet.selectMethod': 'Moyen de paiement',
    'wallet.method.momo': 'MTN MoMo',
    'wallet.method.airtel': 'Airtel Money',
    'wallet.method.bank': 'Virement bancaire',
    'wallet.method.card': 'Carte (Visa / Mastercard)',
    'wallet.phoneHint': 'Numéro mobile money',
    'wallet.bankName': 'Banque',
    'wallet.accountNumber': 'Numéro de compte',
    'wallet.cardNumber': 'Numéro de carte',
    'wallet.cardExpiry': 'Expiration (MM/AA)',
    'wallet.simulatedTag': 'Argent fictif simulé — aucun fonds réel débité',
    'sug.title': 'Proposer un marché',
    'sug.subtitle': 'Les utilisateurs proposent et soutiennent des marchés. Esekoko décide lesquels sont listés.',
    'sug.tabExplore': 'Explorer les propositions',
    'sug.tabSubmit': 'Soumettre une proposition',
    'sug.interested': 'Je suis intéressé',
    'sug.withdrawInterest': 'Retirer mon soutien',
    'sug.disclaimer': "L'intérêt communautaire mesure la demande uniquement. Ce n'est ni un ordre ni une garantie de mise en ligne.",
    'sug.emptyTitle': 'Aucune proposition de marché',
    'sug.emptyBody': 'Soyez le premier à proposer une question Oui/Non claire et vérifiable.',
    'sug.submitCta': 'Soumettre une proposition',
    'sug.adminTitle': 'Revue des propositions de marché',
    'sug.status.submitted': 'Soumis',
    'sug.status.under_review': 'En cours de revue',
    'sug.status.needs_clarification': 'Précision requise',
    'sug.status.approved': 'Approuvé',
    'sug.status.rejected': 'Rejeté',
    'sug.status.listed': 'Publié',
    'sug.status.withdrawn': 'Retiré',
    'kalshi.watch': 'Ajouter aux favoris',
    'kalshi.unwatch': 'Retirer des favoris',
    'kalshi.watchlist': 'Favoris',
    'kalshi.watchlistEmpty': 'Aucun marché suivi. Cliquez sur une étoile pour le suivre ici.',
    'kalshi.volShort': 'vol',
    'kalshi.outcome': 'Marché',
    'kalshi.paysOut': 'Paiement',
    'kalshi.odds': 'Cote',
    'kalshi.getReady': 'Prêt à échanger',
    'kalshi.stepSignIn': 'Connectez-vous à votre compte',
    'kalshi.stepDeposit': 'Déposer des fonds fictifs',
    'kalshi.stepFirstTrade': 'Passer votre premier ordre',
    'kalshi.tradeNow': 'Échanger',
    'kalshi.addFunds': 'Déposer',
    'kalshi.suggestShort': 'Demander',
    'kalshi.marketsCount': 'marchés',
    'kalshi.trustIntegrity': 'Intégrité du marché',
    'kalshi.trustIntegrityBody': 'Règles objectives avec résolution de référence en anglais.',
    'kalshi.trustCollateral': 'Entièrement garanti',
    'kalshi.trustResponsible': 'Jeu responsable',
    'kalshi.communityKicker': 'Communauté',
    'kalshi.walletKicker': 'Portefeuille fictif',
    'kalshi.momoAirtelBank': 'MTN MoMo actif · Airtel, Banque & Carte bientôt disponibles',
    'kalshi.customizeView': 'Personnaliser la vue',
    'kalshi.modePrediction': 'Prédiction',
    'kalshi.modeTrader': 'Trader',
    'kalshi.modePredictionDesc': 'Probabilités claires, multiplicateurs et boutons Oui/Non.',
    'kalshi.modeTraderDesc': 'Affiche le meilleur bid/ask et le spread sur chaque carte.',
    'kalshi.topMovers': 'Plus fortes variations',
    'kalshi.highestVolume': 'Plus gros volume',
    'kalshi.closingSoon': 'Clôture proche',
    'kalshi.sortBy': 'Trier par',
    'kalshi.buyTab': 'Acheter',
    'kalshi.sellTab': 'Vendre',
    'kalshi.noSideHolding': 'Vous ne détenez aucun contrat {side} sur ce marché.',
    'kalshi.tapToPrefill': 'Cliquez sur une offre pour préremplir un ordre limite',
    'kalshi.timelinePayout': 'Calendrier et paiement',
    'kalshi.relatedMarkets': 'Les autres échangent aussi',
    'kalshi.accountSwitch': 'Compte et rôle',
    'kalshi.portfolioActivity': 'Portefeuille et activité',
    'kalshi.transfersLimits': 'Transferts et limites',
    'kalshi.language': 'Langue',
    'kalshi.copiedLink': 'Lien du marché copié.',
    'deposit.momoSub': 'Instantané · Mobile money simulé',
    'deposit.airtelSub': 'Instantané · Mobile money simulé',
    'deposit.cardSub': 'Instantané · Visa / Mastercard',
    'deposit.bankSub': 'Banques du Rwanda · BK, I&M, Equity',
    'deposit.mostPopular': 'Le plus populaire',
    'deposit.playMoney': 'Argent fictif',
    'deposit.remainingToday': '{remaining} restants aujourd\'hui',
    'role.admin': 'Admin',
    'role.trader': 'Trader',
    'notif.new': 'Nouveau',
    'auth.signedOut': 'Déconnecté.',
    'auth.switchedToAdmin': 'Basculé vers le compte Admin (mode démo).',
    'auth.demoAccountsTitle': 'Comptes de démonstration (Trader & Admin)',
    'account.title': 'Compte et sécurité',
    'account.fullName': 'Nom complet',
    'account.phone': 'Numéro de téléphone',
    'account.role': 'Rôle du compte',
    'account.modeNote': 'Session en argent fictif stockée localement sur cet appareil.',
    'account.modeNoteBackend': 'Session connectée au serveur d’échange Esekoko.',
    'account.sessionsTitle': 'Gestion des sessions',
    'account.sessionsDesc': 'Comptes de démonstration disponibles sur cet appareil.',
    'account.currentSession': 'Session active',
    'account.switchBtn': 'Basculer',
    'account.riskTitle': 'Gestion responsable du risque',
    'account.riskDesc': 'Ajustez votre limite quotidienne fictive ou mettez les ordres en pause.',
    'account.preferencesTitle': 'Paramètres de l\'app',
    'account.tradeSettings': 'Préférences de trading',
    'account.resources': 'Ressources et règles',
    'account.resetDemo': 'Réinitialiser la démo',
    'account.resetDemoDesc': 'Restaurer les marchés, suggestions et le solde de 50 000 RWF.',
    'account.transfers': 'Transferts',
    'account.saveLimit': 'Enregistrer',
    'sug.interestAdded': 'Votre soutien a été enregistré.',
    'sug.interestRemoved': 'Votre soutien a été retiré.',
    'sug.adminRequiredTitle': 'Accès administrateur requis',
    'sug.adminRequiredBody': 'Seuls les administrateurs autorisés peuvent examiner, approuver, rejeter ou publier les propositions.',
    'sug.switchAdminBtn': 'Basculer vers le compte Admin (démo)',
    'sug.suggestInCategory': 'Demander un marché dans cette catégorie',
    'alerts.setAlert': 'Créer une alerte de prix',
    'alerts.modalTitle': 'Alerte de prix',
    'alerts.contractSide': 'Côté du contrat',
    'alerts.currentProb': 'Probabilité actuelle',
    'alerts.condition': 'Alerter quand la probabilité',
    'alerts.above': 'Atteint ou dépasse',
    'alerts.below': 'Tombe à ou sous',
    'alerts.targetLabel': 'Probabilité cible (%)',
    'alerts.alreadyMetNote': 'Ce seuil est déjà atteint — l’alerte se déclenchera immédiatement.',
    'alerts.pushLabel': 'Notification push navigateur',
    'alerts.pushDesc': 'Les alertes intégrées s’affichent toujours même si le push est bloqué.',
    'alerts.pushEnable': 'Activer push',
    'alerts.pushEnabled': 'Activé',
    'alerts.pushDenied': 'Bloqué dans le navigateur',
    'alerts.pushUnsupported': 'In-app uniquement',
    'alerts.pushGrantedToast': 'Notifications push activées.',
    'alerts.pushDeniedToast': 'Push bloqué — les alertes restent visibles dans l’app.',
    'alerts.createBtn': 'Créer l’alerte',
    'alerts.createdToast': 'Alerte créée pour {side} {op} {target}%.',
    'alerts.deletedToast': 'Alerte supprimée.',
    'alerts.rearmedToast': 'Alerte réactivée.',
    'alerts.pausedToast': 'Alerte mise en pause.',
    'alerts.resumedToast': 'Alerte reprise.',
    'alerts.tabFeed': 'Fil',
    'alerts.tabManage': 'Alertes prix',
    'alerts.existingForMarket': 'Vos alertes sur ce marché',
    'alerts.empty': 'Aucune alerte de prix.',
    'alerts.emptyHint': 'Ouvrez un marché et touchez la cloche pour suivre vos probabilités Oui/Non cibles.',
    'alerts.status.active': 'Active',
    'alerts.status.triggered': 'Déclenchée',
    'alerts.status.paused': 'En pause',
    'alerts.pause': 'Pause',
    'alerts.resume': 'Reprendre',
    'alerts.rearm': 'Réarmer',
    'alerts.delete': 'Supprimer',
    'alerts.nowProb': 'Actuel {prob}%',
    'alerts.targetShort': 'Cible {op} {target}%',
    'alerts.triggeredTitle': 'Alerte atteinte : {side} {op} {target}%',
    'alerts.triggeredBody': '{market} est maintenant à {current}% ({side}).',
    'alerts.pushBannerTitle': 'Activer les alertes push',
    'alerts.pushBannerBody': 'Recevez une alerte instantanée dès qu’un seuil est atteint.',
    'alerts.manage': 'Gérer les alertes',
    'auth.forgotPassword': 'Mot de passe oublié ?',
    'auth.resetTitle': 'Réinitialiser le mot de passe',
    'auth.resetDesc': 'En mode démo, le jeton s’affiche à l’écran. En production, il est envoyé par SMS.',
    'auth.resetDescSms': 'Entrez votre numéro de téléphone enregistré pour recevoir un code de réinitialisation par SMS.',
    'auth.resetUnavailable': 'La réinitialisation du mot de passe par SMS n’est pas encore configurée sur ce serveur. Contactez le support ou un administrateur.',
    'auth.resetRequestBtn': 'Demander un jeton',
    'auth.resetTokenLabel': 'Jeton de réinitialisation démo',
    'auth.resetCodeLabel': 'Code / jeton de réinitialisation',
    'auth.resetNoticeDemo': 'Code de test simulé (fournisseur SMS factice) — saisissez-le ci-dessous pour terminer.',
    'auth.resetNoticeSmsSent': 'Si ce compte existe, un code de réinitialisation a été envoyé par SMS.',
    'auth.resetNewPassword': 'Nouveau mot de passe (min 8 caractères)',
    'auth.resetConfirmBtn': 'Enregistrer le mot de passe',
    'auth.resetSuccess': 'Mot de passe mis à jour. Vous pouvez maintenant vous connecter.',
    'auth.adminSignInTitle': 'Connexion administrateur',
    'auth.adminSignInDesc': 'Les comptes administrateurs ne peuvent pas trader. Le code TOTP est requis s’il est activé.',
    'auth.totpCodeLabel': 'Code TOTP à 6 chiffres (si activé)',
    'auth.openFullPage': 'Ouvrir en pleine page',
    'auth.signOutTitle': 'Se déconnecter d’Esekoko',
    'auth.signOutConfirmDesc': 'Terminez votre session fictive sur cet appareil. Vos ordres ouverts restent suivis.',
    'auth.signOutSuccessTitle': 'Vous êtes déconnecté',
    'auth.signOutSuccessDesc': 'Votre session s’est fermée proprement. Reconnectez-vous ou changez de compte démo à tout moment.',
    'auth.signInAgain': 'Se reconnecter',
    'auth.backToMarkets': 'Retour aux marchés',
    'auth.backToSignIn': 'Retour à la connexion',
    'account.phoneVerifyTitle': 'Vérification du téléphone',
    'account.phoneVerifyDesc': 'La vérification démo utilise le code 123456. En production, le code est envoyé par SMS.',
    'account.phoneVerifyDescSms': 'Demandez un code de vérification à 6 chiffres envoyé par SMS pour confirmer votre numéro.',
    'account.phoneVerifyUnavailable': 'La vérification téléphonique par SMS n’est pas encore configurée sur ce serveur.',
    'account.phoneVerified': 'Numéro de téléphone vérifié.',
    'account.sendCode': 'Envoyer le code démo',
    'account.sendCodeSms': 'Envoyer le code SMS',
    'account.codeLabel': 'Code à 6 chiffres',
    'account.verifyBtn': 'Vérifier le numéro',
    'account.demoCodeShown': 'Code SMS démo : {code}',
    'legal.draftEyebrow': 'Brouillon · Relecture juridique requise',
    'legal.draftNotice': 'Ce document est un brouillon pour la démonstration en argent fictif et doit être validé par un conseil juridique avant lancement public.',
    'legal.termsTitle': 'Conditions d’utilisation',
    'legal.termsBody': 'Ces conditions provisoires encadrent une démonstration de marché de prédiction en argent fictif sans valeur monétaire réelle.',
    'legal.rulesTitle': 'Règlement des marchés',
    'legal.rulesBody': 'Chaque contrat paie 100 RWF si la condition Oui officielle est vérifiée et 0 RWF sinon. Un marché annulé rembourse 50 RWF de chaque côté.',
    'legal.privacyTitle': 'Confidentialité et piste d’audit',
    'legal.privacyBody': 'Esekoko enregistre les profils de compte, les connecteurs chiffrés et les journaux d’audit immuables requis pour la gouvernance à deux administrateurs.',
    'legal.responsibleTitle': 'Jeu responsable',
    'legal.responsibleBody': 'Configurez vos limites quotidiennes de dépôt, vérifiez votre identité ou activez une pause depuis Compte et sécurité.',
    'badge.comingSoon': 'Bientôt disponible',
    'badge.sampleData': "Données d'exemple",
    'notice.sampleDataDisabled': "Données d'exemple uniquement — les échanges sont désactivés.",
    'notice.comingSoonRail': 'Bientôt disponible — seul MTN MoMo est actif pour le moment.',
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
 * Consistent contract price formatting matching currency convention:
 * - English & Kinyarwanda: `RWF 36`
 * - French: `36 RWF`
 */
export function formatPrice(price: number, locale: Locale): string {
  return formatMoney(price, locale);
}

/**
 * Formats trading volume in **contracts** (never falsely prefixed with RWF).
 */
export function formatVolumeContracts(count: number, locale: Locale): string {
  const num = formatNumber(count, locale);
  if (locale === 'fr') return `${num} contrats`;
  if (locale === 'rw') return `${num} amasezerano`;
  return `${num} contracts`;
}

/**
 * Africa/Kigali date formatting using months.rw.json for Kinyarwanda per BRAND.md.
 * Accepts Unix seconds, ms, or ISO strings; returns '—' for unset/zero/invalid values.
 */
export function formatKigaliDate(
  timestamp: number | string | null | undefined,
  locale: Locale
): string {
  const timestampMs = toTimestampMs(timestamp);
  if (timestampMs === null) return '—';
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

export function formatKigaliTime(timestamp: number | string | null | undefined): string {
  const timestampMs = toTimestampMs(timestamp);
  if (timestampMs === null) return '—';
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
  Culture: 'category.culture',
  'Weather & farming': 'category.weather',
  Finance: 'category.finance',
  Companies: 'category.companies',
  'Tech & business': 'category.business',
};
