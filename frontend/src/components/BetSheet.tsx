import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { getQuote, placeLimitOrder, placeQuickBet, type Market } from "@/lib/api";
import { formatRwf, formatRwfPrice, localizedApiError, localizedMarketTitle, useI18n } from "@/i18n";
import { Button } from "@/components/ui/button";

type Side = "yes" | "no";
type Tab = "quick" | "advanced";

function bestAsk(market: Market, side: Side) {
  return side === "yes" ? market.ask_yes : market.ask_no;
}

export function BetSheet({
  market,
  initialSide,
  open,
  signedIn,
  onClose,
}: {
  market: Market;
  initialSide: Side;
  open: boolean;
  signedIn: boolean;
  onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const [side, setSide] = useState<Side>(initialSide);
  const [tab, setTab] = useState<Tab>("quick");
  const [amount, setAmount] = useState(500);
  const [limitPrice, setLimitPrice] = useState(50);
  const [quantity, setQuantity] = useState(1);
  const [confirmation, setConfirmation] = useState("");
  const quotePrice = bestAsk(market, side);
  const maxPrice = quotePrice === null ? null : Math.min(99, quotePrice + 2);

  useEffect(() => {
    if (open) {
      setSide(initialSide);
      setTab("quick");
      setAmount(500);
      setConfirmation("");
    }
  }, [initialSide, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  const quoteQuery = useQuery({
    queryKey: ["quote", market.id, side, amount, maxPrice],
    queryFn: () => getQuote(market.id, side, amount, maxPrice as number),
    enabled: open && signedIn && tab === "quick" && maxPrice !== null && market.status === "open",
    staleTime: 0,
    retry: false,
  });

  const afterTrade = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["events"] }),
      queryClient.invalidateQueries({ queryKey: ["markets"] }),
      queryClient.invalidateQueries({ queryKey: ["market", market.id] }),
      queryClient.invalidateQueries({ queryKey: ["me"] }),
    ]);
  };

  const quickMutation = useMutation({
    mutationFn: () => {
      if (maxPrice === null) throw new Error("The selected side has no current offer");
      return placeQuickBet(market.id, side, amount, maxPrice);
    },
    onSuccess: async () => {
      await afterTrade();
      setConfirmation(t("trade.betPlaced"));
    },
  });

  const limitMutation = useMutation({
    mutationFn: () => placeLimitOrder(market.id, side, limitPrice, quantity),
    onSuccess: async () => {
      await afterTrade();
      setConfirmation(t("trade.orderPlaced"));
    },
  });

  if (!open) return null;

  const error = quickMutation.error ?? limitMutation.error;
  const errorText = error ? localizedApiError(error, t) : "";

  return (
    <div
      className="sheet-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="bet-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bet-sheet-title"
      >
        <div className="sheet-grabber" aria-hidden="true" />
        <header className="sheet-header">
          <div>
            <p className="eyebrow">{t("trade.ticket")}</p>
            <h2 id="bet-sheet-title">{localizedMarketTitle(market.title, locale, market)}</h2>
          </div>
          <Button variant="ghost" size="icon" aria-label={t("trade.cancel")} onClick={onClose}>
            <X size={20} />
          </Button>
        </header>

        <div className="side-picker" aria-label={t("trade.chooseSide")}>
          {(["yes", "no"] as const).map((item) => {
            const label = t(`answer.${item}`);
            const price = bestAsk(market, item);
            return (
              <Button
                key={item}
                type="button"
                variant={item}
                className={side === item ? "side-selected" : ""}
                aria-pressed={side === item}
                onClick={() => {
                  setSide(item);
                  setConfirmation("");
                  quickMutation.reset();
                  limitMutation.reset();
                }}
              >
                {label} {price === null ? "—" : price}
              </Button>
            );
          })}
        </div>

        <div className="ticket-tabs" role="tablist" aria-label={t("trade.ticket")}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "quick"}
            onClick={() => {
              setTab("quick");
              setConfirmation("");
            }}
          >
            {t("trade.quick")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "advanced"}
            onClick={() => {
              setTab("advanced");
              setConfirmation("");
            }}
          >
            {t("trade.advanced")}
          </button>
        </div>

        {tab === "quick" ? (
          <div className="ticket-content">
            <label className="field-label" htmlFor="bet-amount">{t("trade.amount")}</label>
            <div className="amount-input-wrap">
              {locale !== "fr" && <span>RWF</span>}
              <input
                id="bet-amount"
                type="number"
                min="100"
                max="5000000"
                step="100"
                value={amount}
                onChange={(event) => {
                  setAmount(Math.max(100, Math.min(5_000_000, Number(event.target.value) || 100)));
                  setConfirmation("");
                  quickMutation.reset();
                }}
              />
              {locale === "fr" && <span>RWF</span>}
            </div>
            <div className="amount-chips" aria-label={t("trade.amount")}>
              {[500, 1_000, 5_000, 10_000].map((value) => (
                <button
                  type="button"
                  key={value}
                  className={amount === value ? "amount-chip active" : "amount-chip"}
                  aria-pressed={amount === value}
                  onClick={() => {
                    setAmount(value);
                    setConfirmation("");
                    quickMutation.reset();
                  }}
                >
                  {new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-RW").format(value)}
                </button>
              ))}
            </div>

            {market.status !== "open" ? (
              <p className="ticket-message">{t(`market.status.${market.status}`)}</p>
            ) : !signedIn ? (
              <div className="ticket-message">
                <p>{t("trade.signIn")}</p>
                <a href="/legacy/#/login">{t("nav.signIn")}</a>
              </div>
            ) : maxPrice === null ? (
              <p className="ticket-message">{t("trade.depthEmpty")}</p>
            ) : quoteQuery.isLoading ? (
              <p className="ticket-message" aria-live="polite">{t("state.loading")}</p>
            ) : quoteQuery.error ? (
              <p className="ticket-message error-message" role="alert">{localizedApiError(quoteQuery.error, t)}</p>
            ) : quoteQuery.data ? (
              <div className="quote-summary" aria-live="polite">
                <div><span>{t("trade.contracts")}</span><strong>{quoteQuery.data.contracts}</strong></div>
                <div><span>{t("trade.averagePrice")}</span><strong>
                  {quoteQuery.data.average_price === null ? "—" : formatRwfPrice(quoteQuery.data.average_price, locale)}
                </strong></div>
                <div><span>{t("trade.fee")}</span><strong>{formatRwf(quoteQuery.data.fee, locale)}</strong></div>
                <div><span>{t("trade.maximumPrice")}</span><strong>{formatRwf(maxPrice, locale)}</strong></div>
                <div><span>{t("trade.payout")}</span><strong>{formatRwf(quoteQuery.data.payout, locale)}</strong></div>
                <div><span>{t("trade.profit")}</span><strong>{formatRwf(quoteQuery.data.profit, locale)}</strong></div>
                <div className="quote-total"><span>{t("trade.loss")}</span>
                  <strong>{formatRwf(quoteQuery.data.estimated_cost, locale)}</strong>
                </div>
              </div>
            ) : (
              <p className="ticket-message">{t("trade.depthEmpty")}</p>
            )}

            {confirmation && <p className="success-message" role="status">{confirmation}</p>}
            {errorText && <p className="error-message" role="alert">{errorText}</p>}
            <p className="ticket-disclaimer">{t("trade.confirmPrompt")}</p>
            {confirmation ? (
              <Button className="ticket-confirm" onClick={onClose}>{t("trade.cancel")}</Button>
            ) : (
              <Button
                className="ticket-confirm"
                disabled={
                  !signedIn || maxPrice === null || !quoteQuery.data?.contracts ||
                  quickMutation.isPending || market.status !== "open"
                }
                onClick={() => {
                  setConfirmation("");
                  quickMutation.mutate();
                }}
              >
                {quickMutation.isPending ? t("state.loading") : t("trade.confirm")}
              </Button>
            )}
          </div>
        ) : (
          <div className="ticket-content">
            {market.status !== "open" ? (
              <p className="ticket-message">{t(`market.status.${market.status}`)}</p>
            ) : !signedIn ? (
              <div className="ticket-message">
                <p>{t("trade.signIn")}</p>
                <a href="/legacy/#/login">{t("nav.signIn")}</a>
              </div>
            ) : (
              <>
                <label className="field-label" htmlFor="limit-price">{t("trade.limitPrice")}</label>
                <div className="amount-input-wrap">
                  <input
                    id="limit-price"
                    type="number"
                    min="1"
                    max="99"
                    value={limitPrice}
                    onChange={(event) => setLimitPrice(Math.max(1, Math.min(99, Number(event.target.value) || 1)))}
                  />
                  <span>RWF</span>
                </div>
                <label className="field-label" htmlFor="limit-quantity">{t("trade.quantity")}</label>
                <input
                  id="limit-quantity"
                  className="quantity-input"
                  type="number"
                  min="1"
                  max="10000"
                  value={quantity}
                  onChange={(event) => setQuantity(Math.max(1, Math.min(10_000, Number(event.target.value) || 1)))}
                />
                {confirmation && <p className="success-message" role="status">{confirmation}</p>}
                {errorText && <p className="error-message" role="alert">{errorText}</p>}
                <Button
                  className="ticket-confirm"
                  disabled={limitMutation.isPending || market.status !== "open"}
                  onClick={() => {
                    setConfirmation("");
                    limitMutation.mutate();
                  }}
                >
                  {limitMutation.isPending ? t("state.loading") : t("trade.placeLimit")}
                </Button>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
