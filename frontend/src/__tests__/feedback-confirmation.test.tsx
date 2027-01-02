import React from 'react';
import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AnimatedStatusMark,
  buildOrderResultConfig,
  getPaymentMethodLabel,
  getReceiptCopy,
  ToastViewport,
  TransactionResultModal,
} from '../components/feedback';

describe('Animated Fintech Feedback & Transaction Receipts', () => {
  it('renders crisp SVG status marks for success, pending, error, and info', () => {
    const statuses = ['success', 'pending', 'error', 'info'] as const;
    for (const status of statuses) {
      const html = renderToStaticMarkup(<AnimatedStatusMark status={status} size="lg" />);
      expect(html.includes(`data-testid="animated-status-${status}"`)).toBe(true);
      expect(html.includes('<svg')).toBe(true);
      expect(html.includes('<circle')).toBe(true);
      expect(html.includes('<path')).toBe(true);
    }
  });

  it('renders a rich success deposit receipt with hero amount, ledger rows, reference ID, and actions', () => {
    const html = renderToStaticMarkup(
      <TransactionResultModal
        open
        onClose={() => {}}
        config={{
          status: 'success',
          statusLabel: 'Completed',
          title: 'Deposit successful',
          amount: '+RWF 5,000',
          subtitle: 'Your play-money balance is updated and ready to trade.',
          details: [
            { label: 'Method', value: 'MTN MoMo' },
            { label: 'Account', value: '078 123 4567' },
            { label: 'Fee', value: 'RWF 0' },
            { label: 'Available balance', value: 'RWF 55,000', emphasis: 'primary' },
          ],
          referenceId: 'ESK-402',
          referenceLabel: 'Reference',
          primaryLabel: 'Done',
          secondaryAction: { label: 'View wallet', onClick: () => {} },
        }}
      />
    );

    expect(html.includes('data-testid="transaction-result-modal"')).toBe(true);
    expect(html.includes('data-status="success"')).toBe(true);
    expect(html.includes('role="dialog"')).toBe(true);
    expect(html.includes('data-testid="animated-status-success"')).toBe(true);
    expect(html.includes('Completed')).toBe(true);
    expect(html.includes('Deposit successful')).toBe(true);
    expect(html.includes('+RWF 5,000')).toBe(true);
    expect(html.includes('MTN MoMo')).toBe(true);
    expect(html.includes('RWF 55,000')).toBe(true);
    expect(html.includes('ESK-402')).toBe(true);
    expect(html.includes('data-testid="transaction-result-primary"')).toBe(true);
    expect(html.includes('data-testid="transaction-result-secondary"')).toBe(true);
    expect(html.includes('View wallet')).toBe(true);
  });

  it('uses alertdialog semantics and explicit failure copy on error receipts', () => {
    const html = renderToStaticMarkup(
      <TransactionResultModal
        open
        onClose={() => {}}
        config={{
          status: 'error',
          statusLabel: 'Failed',
          title: 'Withdrawal failed',
          amount: 'RWF 25,000',
          subtitle: 'Insufficient available balance.',
          primaryLabel: 'Try again',
        }}
      />
    );

    expect(html.includes('role="alertdialog"')).toBe(true);
    expect(html.includes('data-status="error"')).toBe(true);
    expect(html.includes('data-testid="animated-status-error"')).toBe(true);
    expect(html.includes('Failed')).toBe(true);
    expect(html.includes('Try again')).toBe(true);
  });

  it('renders pending transfer state cleanly and returns empty when closed', () => {
    const openHtml = renderToStaticMarkup(
      <TransactionResultModal
        open
        onClose={() => {}}
        config={{
          status: 'pending',
          statusLabel: 'Pending',
          title: 'Deposit pending',
          amount: '+RWF 10,000',
        }}
      />
    );
    expect(openHtml.includes('data-status="pending"')).toBe(true);
    expect(openHtml.includes('data-testid="animated-status-pending"')).toBe(true);

    const closedHtml = renderToStaticMarkup(
      <TransactionResultModal open={false} onClose={() => {}} config={null} />
    );
    expect(closedHtml.includes('transaction-result-modal')).toBe(false);
  });

  it('uses AnimatedStatusMark inside ToastViewport for success, error, and info toasts', () => {
    const html = renderToStaticMarkup(
      <ToastViewport
        toasts={[
          { id: 't1', tone: 'success', title: 'Saved', durationMs: 3000 },
          { id: 't2', tone: 'error', title: 'Could not save', durationMs: 4000 },
          { id: 't3', tone: 'warning', title: 'Low balance', durationMs: 4000 },
        ]}
        onDismiss={() => {}}
      />
    );

    expect(html.includes('data-testid="animated-status-success"')).toBe(true);
    expect(html.includes('data-testid="animated-status-error"')).toBe(true);
    expect(html.includes('Low balance')).toBe(true);
  });

  it('builds consistent animated receipts for buy, sell, limit, partial, cancelled, and rejected orders', () => {
    const filledBuy = buildOrderResultConfig({
      locale: 'en',
      action: 'buy',
      outcomeLabel: 'Yes',
      ok: true,
      filled: 10,
      totalSpent: 520,
      totalFees: 10,
    });
    expect(filledBuy.status).toBe('success');
    expect(filledBuy.title).toBe('Order filled');
    expect(filledBuy.amount).toBe('10 Yes');

    const restingLimit = buildOrderResultConfig({
      locale: 'en',
      action: 'buy',
      outcomeLabel: 'Yes',
      ok: true,
      isLimit: true,
      limitPrice: 45,
      resting: 25,
    });
    expect(restingLimit.status).toBe('pending');
    expect(restingLimit.title).toBe('Limit order placed');
    expect(restingLimit.amount).toBe('25 Yes');

    const sellLimit = buildOrderResultConfig({
      locale: 'en',
      action: 'sell',
      outcomeLabel: 'No',
      ok: true,
      isLimit: true,
      limitPrice: 60,
      resting: 15,
    });
    expect(sellLimit.status).toBe('pending');
    expect(sellLimit.title).toBe('Sell limit placed');

    const cancelledBuy = buildOrderResultConfig({
      locale: 'en',
      action: 'buy',
      outcomeLabel: 'Yes',
      ok: true,
      cancelled: 10,
    });
    expect(cancelledBuy.status).toBe('error');
    expect(cancelledBuy.title).toBe('Order not filled');

    const cashout = buildOrderResultConfig({
      locale: 'en',
      action: 'sell',
      outcomeLabel: 'Yes',
      ok: true,
      filled: 10,
      netReceived: 620,
    });
    expect(cashout.status).toBe('success');
    expect(cashout.title).toBe('Cash out complete');
    expect((cashout.amount ?? '').includes('+')).toBe(true);

    const longOutcome = buildOrderResultConfig({
      locale: 'en',
      action: 'buy',
      outcomeLabel: 'a Rwandan artist surpass 1M monthly streams on Spotify in Q1 2027',
      sideLabel: 'Yes',
      ok: true,
      isLimit: true,
      limitPrice: 25,
      resting: 25,
    });
    expect(longOutcome.amount).toBe('25 Yes');
    expect(longOutcome.status).toBe('pending');

    const rejected = buildOrderResultConfig({
      locale: 'en',
      action: 'buy',
      outcomeLabel: 'Yes',
      ok: false,
      errorMessage: 'Insufficient balance',
    });
    expect(rejected.status).toBe('error');
    expect(rejected.primaryLabel).toBe('Try again');
  });

  it('provides localized receipt labels and payment method labels in EN, RW, and FR', () => {
    expect(getReceiptCopy('en').status.success).toBe('Completed');
    expect(getReceiptCopy('rw').status.success).toBe('Byakunze');
    expect(getReceiptCopy('fr').status.success).toBe('Confirmé');
    expect(getPaymentMethodLabel('en', 'momo').length > 0).toBe(true);
    expect(getPaymentMethodLabel('en', 'airtel').length > 0).toBe(true);
  });
});
