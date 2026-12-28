import React from 'react';
import { Landmark } from 'lucide-react';
import type { PaymentMethod } from '../types';

export const MoMoLogo: React.FC<{ className?: string }> = ({ className = 'h-7 w-auto' }) => (
  <svg
    viewBox="0 0 92 32"
    className={className}
    role="img"
    aria-label="MTN MoMo"
  >
    <rect x="0.5" y="0.5" width="91" height="31" rx="6" fill="#FFCB05" stroke="#E0B200" />
    <ellipse cx="22" cy="16" rx="14.5" ry="9.5" fill="none" stroke="#08140F" strokeWidth="2.2" />
    <text
      x="22"
      y="19.3"
      textAnchor="middle"
      fontSize="8.5"
      fontWeight="800"
      fill="#08140F"
      fontFamily="system-ui, -apple-system, sans-serif"
      letterSpacing="-0.03em"
    >
      MTN
    </text>
    <text
      x="43"
      y="20.2"
      fontSize="11.5"
      fontWeight="800"
      fill="#08140F"
      fontFamily="system-ui, -apple-system, sans-serif"
      letterSpacing="-0.04em"
    >
      MoMo
    </text>
  </svg>
);

export const AirtelMoneyLogo: React.FC<{ className?: string }> = ({ className = 'h-7 w-auto' }) => (
  <svg
    viewBox="0 0 104 32"
    className={className}
    role="img"
    aria-label="Airtel Money"
  >
    <rect x="0.5" y="0.5" width="103" height="31" rx="6" fill="#E40000" stroke="#C90000" />
    <path
      d="M17.5 22.8c-4.4 0-6.8-2.6-6.2-6.1.5-3.2 3.3-5.8 7-6.3 3.7-.5 6.4 1.3 6.2 4.3-.2 2.9-2.7 5-5.6 5.2-1.9.1-3.3-.7-3.4-2.1-.1-1.3 1-2.5 2.5-2.6 1-.1 1.8.3 2.1.9"
      fill="none"
      stroke="#FFFFFF"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <text
      x="31"
      y="15.2"
      fontSize="10.5"
      fontWeight="800"
      fill="#FFFFFF"
      fontFamily="system-ui, -apple-system, sans-serif"
      letterSpacing="-0.02em"
    >
      airtel
    </text>
    <text
      x="31"
      y="24.2"
      fontSize="9"
      fontWeight="700"
      fill="#FFE5E5"
      fontFamily="system-ui, -apple-system, sans-serif"
      letterSpacing="0.01em"
    >
      money
    </text>
  </svg>
);

export const BankTransferLogo: React.FC<{ className?: string }> = ({ className = 'h-7' }) => (
  <div
    className={`inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2.5 ${className}`}
    aria-label="Bank transfer"
  >
    <Landmark className="h-3.5 w-3.5 text-[var(--primary)]" />
    <span className="text-[11px] font-extrabold tracking-[-0.02em] text-[var(--text)]">
      Bank
    </span>
  </div>
);

export const CardLogos: React.FC<{ className?: string }> = ({ className = 'h-7 w-auto' }) => (
  <svg
    viewBox="0 0 92 32"
    className={className}
    role="img"
    aria-label="Visa and Mastercard"
  >
    <rect x="0.5" y="0.5" width="91" height="31" rx="6" fill="#FFFFFF" stroke="#DCE2DF" />
    <text
      x="10"
      y="20.5"
      fontSize="12.5"
      fontWeight="800"
      fontStyle="italic"
      fill="#1A1F71"
      fontFamily="system-ui, -apple-system, sans-serif"
      letterSpacing="-0.04em"
    >
      VISA
    </text>
    <circle cx="64" cy="16" r="7.5" fill="#EB001B" />
    <circle cx="74" cy="16" r="7.5" fill="#F79E1B" fillOpacity="0.9" />
  </svg>
);

export const PaymentMethodBadge: React.FC<{ method: PaymentMethod; compact?: boolean }> = ({
  method,
  compact = false,
}) => {
  const cls = compact ? 'h-5 w-auto' : 'h-7 w-auto';
  if (method === 'momo') return <MoMoLogo className={cls} />;
  if (method === 'airtel') return <AirtelMoneyLogo className={cls} />;
  if (method === 'bank') return <BankTransferLogo className={compact ? 'h-5 px-1.5' : 'h-7 px-2.5'} />;
  return <CardLogos className={cls} />;
};
