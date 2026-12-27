import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Moon, Search, Sun } from "lucide-react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import brand from "@esekoko-brand/brand.json";
import { Button } from "@/components/ui/button";
import EventPage from "@/pages/EventPage";
import HomePage from "@/pages/HomePage";
import AccountPage from "@/pages/AccountPage";
import AuthPage from "@/pages/AuthPage";
import NotificationsPage from "@/pages/NotificationsPage";
import PortfolioPage from "@/pages/PortfolioPage";
import WalletPage from "@/pages/WalletPage";
import ResetPage from "@/pages/ResetPage";
import LegalPage from "@/pages/LegalPage";
import { AdminRoutes } from "@/admin/AdminPortal";
import { formatRwf, I18nProvider, useI18n } from "@/i18n";
import { getAccount, getConfig, type Market, type MarketEvent } from "@/lib/api";

function Header({
  signedIn,
  isAdmin,
  accountError,
  accountName,
  available,
  liveState,
  theme,
  toggleTheme,
}: {
  signedIn: boolean;
  isAdmin: boolean;
  accountError: boolean;
  accountName?: string;
  available?: number;
  liveState: "connected" | "reconnecting";
  theme: "light" | "dark";
  toggleTheme: () => void;
}) {
  const { locale, locales, localeNames, setLocale, t } = useI18n();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState(searchParams.get("q") ?? "");

  useEffect(() => {
    setSearch(searchParams.get("q") ?? "");
  }, [searchParams]);

  const logoFile = (theme === "dark" ? brand.logo.dark : brand.logo.light).split("/").pop();

  return (
    <header className="site-header">
      <div className="header-main">
        <Link className="brand-lockup" to="/" aria-label={brand.name}>
          <img src={`/brand-logo/${logoFile}`} alt={brand.name} />
        </Link>
        <nav className="primary-nav" aria-label={t("nav.markets")}>
          <Link className="nav-link active" to="/">{t("nav.markets")}</Link>
          {signedIn && (
            <>
              <Link className="nav-link" to="/portfolio">{t("nav.portfolio")}</Link>
              <Link className="nav-link" to="/wallet">{t("nav.wallet")}</Link>
              <Link className="nav-link" to="/notifications">{t("nav.notifications")}</Link>
            </>
          )}
          {isAdmin && <Link className="nav-link" to="/admin">{t("nav.admin")}</Link>}
        </nav>
        <form
          className="header-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            const next = new URLSearchParams();
            if (search.trim()) next.set("q", search.trim());
            navigate({ pathname: "/", search: next.toString() });
          }}
        >
          <Search size={18} aria-hidden="true" />
          <label className="sr-only" htmlFor="market-search">{t("nav.search")}</label>
          <input
            id="market-search"
            type="search"
            placeholder={t("nav.search")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {search && (
            <button
              className="search-clear"
              type="button"
              aria-label={t("trade.cancel")}
              onClick={() => {
                setSearch("");
                navigate("/");
              }}
            >
              ×
            </button>
          )}
        </form>
        <div className="header-actions">
          <span className={`live-indicator live-${liveState}`} role="status">
            {t(`live.${liveState}`)}
          </span>
          <label className="sr-only" htmlFor="locale-switcher">
            {t("nav.language")}: {localeNames[locale]}
          </label>
          <select
            id="locale-switcher"
            className="locale-select"
            value={locale}
            onChange={(event) => setLocale(event.target.value as typeof locale)}
          >
            {locales.map((item) => (
              <option key={item} value={item} title={localeNames[item]}>{item.toUpperCase()}</option>
            ))}
          </select>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("nav.theme")}
            onClick={toggleTheme}
          >
            {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
          </Button>
          {signedIn ? (
            <Link className="account-link" to="/account">
              <span className="account-avatar" aria-hidden="true">
                {accountName?.slice(0, 1).toLocaleUpperCase(locale)}
              </span>
              <span className="account-balance">
                {available === undefined ? "" : formatRwf(available, locale)}
              </span>
            </Link>
          ) : (
            <>
              {accountError && <span className="header-error" role="status">{t("state.error")}</span>}
              <Link className="sign-in-link" to="/login">{t("nav.signIn")}</Link>
              <Link className="sign-in-link" to="/register">{t("nav.signUp")}</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function AppContent() {
  const { t } = useI18n();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [liveState, setLiveState] = useState<"connected" | "reconnecting">("reconnecting");
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("esekoko.theme");
    return saved === "dark" ? "dark" : "light";
  });
  const configQuery = useQuery({ queryKey: ["config"], queryFn: getConfig });
  const accountQuery = useQuery({
    queryKey: ["me"],
    queryFn: getAccount,
  });

  useEffect(() => {
    const stream = new EventSource("/api/markets/stream");
    const onMarkets = (message: Event) => {
      try {
        const markets = JSON.parse((message as MessageEvent<string>).data) as Market[];
        queryClient.setQueryData(["markets"], markets);
        queryClient.setQueryData<MarketEvent[]>(["events"], (events) => events?.map((event) => ({
          ...event,
          markets: event.markets.map((market) => markets.find((item) => item.id === market.id) ?? market),
        })));
        setLiveState("connected");
      } catch (error) {
        console.error("Could not read market stream snapshot", error);
        setLiveState("reconnecting");
      }
    };
    stream.addEventListener("markets", onMarkets);
    stream.onerror = () => setLiveState("reconnecting");
    return () => {
      stream.removeEventListener("markets", onMarkets);
      stream.close();
    };
  }, [queryClient]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("esekoko.theme", theme);
  }, [theme]);

  const toggleTheme = () => setTheme((current) => current === "dark" ? "light" : "dark");
  const signedIn = Boolean(accountQuery.data);
  if (location.pathname.startsWith("/admin")) {
    return <AdminRoutes />;
  }

  return (
    <div className="app-frame">
      <div className="mode-banner" role="status">
        {configQuery.data?.mode === "play"
          ? t("banner.play")
          : configQuery.isError
            ? t("state.error")
            : configQuery.isLoading
              ? t("state.loading")
                : t("banner.real", { reference: configQuery.data?.licence ?? "" })}
      </div>
      <Header
        signedIn={signedIn}
        isAdmin={Boolean(accountQuery.data?.is_admin)}
        accountError={Boolean(accountQuery.isError)}
        accountName={accountQuery.data?.name}
        available={accountQuery.data?.available}
        liveState={liveState}
        theme={theme}
        toggleTheme={toggleTheme}
      />
      <main className="page-container">
        <Routes>
          <Route path="/" element={<HomePage signedIn={signedIn} />} />
          <Route path="/events" element={<HomePage signedIn={signedIn} />} />
          <Route path="/events/:eventId" element={<EventPage signedIn={signedIn} />} />
          <Route path="/markets/:marketId" element={<EventPage signedIn={signedIn} />} />
          <Route path="/login" element={<AuthPage mode="login" signedIn={signedIn} />} />
          <Route path="/register" element={<AuthPage mode="register" signedIn={signedIn} />} />
          <Route path="/reset" element={<ResetPage />} />
          <Route path="/terms" element={<LegalPage page="terms" />} />
          <Route path="/rules" element={<LegalPage page="rules" />} />
          <Route path="/privacy" element={<LegalPage page="privacy" />} />
          <Route path="/responsible-play" element={<LegalPage page="responsible-play" />} />
          <Route path="/portfolio" element={signedIn ? <PortfolioPage /> : <Navigate to="/login" replace />} />
          <Route path="/wallet" element={signedIn ? <WalletPage /> : <Navigate to="/login" replace />} />
          <Route path="/account" element={signedIn ? <AccountPage /> : <Navigate to="/login" replace />} />
          <Route path="/notifications" element={signedIn ? <NotificationsPage /> : <Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <footer className="site-footer">
        <span>{t("footer.adult")}</span>
        {configQuery.data?.mode === "play" && <span>{t("banner.play")}</span>}
        <nav aria-label="Legal">
          <Link to="/terms">Terms</Link>
          <Link to="/rules">Rules</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/responsible-play">Responsible play</Link>
        </nav>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <AppContent />
    </I18nProvider>
  );
}
