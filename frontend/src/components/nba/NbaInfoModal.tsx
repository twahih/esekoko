import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useOptionalBackendBridge } from '../../api/ExchangeServicesContext';
import type { BackendNbaStandingsResponse } from '../../api/contracts';
import { extractBackendStandings } from '../../sports/nbaBackendBridge';
import { getStandings, NBA_STAT_LEADERS } from '../../sports/nbaMockData';
import type { NbaStatCategory } from '../../sports/nbaTypes';
import { NbaTeamBadge } from './NbaTeamBadge';

interface NbaInfoModalProps {
  initialTab: 'standings' | 'leaders';
  onClose: () => void;
  onSelectTeam?: (teamCode: string) => void;
}

export const NbaInfoModal: React.FC<NbaInfoModalProps> = ({
  initialTab,
  onClose,
  onSelectTeam,
}) => {
  const [tab, setTab] = useState<'standings' | 'leaders'>(initialTab);
  const [conference, setConference] = useState<'East' | 'West'>('East');
  const [statId, setStatId] = useState<NbaStatCategory['id']>('ppg');
  const [backendStandings, setBackendStandings] = useState<BackendNbaStandingsResponse | null>(null);

  const bridge = useOptionalBackendBridge();
  const isBackendMode = bridge?.services.core.kind === 'backend';

  useEffect(() => {
    if (!isBackendMode || !bridge) return;
    let active = true;
    void bridge.services.core.getNbaStandings().then((res) => {
      if (active && res.ok && res.data) {
        setBackendStandings(res.data);
      }
    });
    return () => {
      active = false;
    };
  }, [isBackendMode, bridge]);

  const rows = useMemo(() => {
    const liveRows = extractBackendStandings(backendStandings, conference);
    return liveRows.length > 0 ? liveRows : getStandings(conference);
  }, [backendStandings, conference]);
  const usingLiveStandings = useMemo(
    () => extractBackendStandings(backendStandings, conference).length > 0,
    [backendStandings, conference]
  );
  const leaderPct = rows[0] ? rows[0].wins / Math.max(1, rows[0].wins + rows[0].losses) : 0;
  const activeStat =
    NBA_STAT_LEADERS.find((c) => c.id === statId) ?? NBA_STAT_LEADERS[0];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        onClick={onClose}
        className="glass-backdrop fixed inset-0"
      />
      <motion.div
        initial={{ y: '100%', opacity: 0.9 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: '100%', opacity: 0.9 }}
        transition={{ type: 'spring', stiffness: 400, damping: 38 }}
        role="dialog"
        aria-modal="true"
        aria-label={tab === 'standings' ? 'NBA Standings' : 'NBA Stat Leaders'}
        className="glass-modal relative z-10 flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-[20px] sm:max-w-[620px] sm:rounded-[16px]"
      >
        <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-4">
          <div className="flex items-center gap-2 rounded-[8px] bg-[var(--field)] p-1">
            <button
              type="button"
              onClick={() => setTab('standings')}
              className={`rounded-[6px] px-3 py-1.5 text-xs font-extrabold transition-colors ${
                tab === 'standings'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              Standings
            </button>
            <button
              type="button"
              onClick={() => setTab('leaders')}
              className={`rounded-[6px] px-3 py-1.5 text-xs font-extrabold transition-colors ${
                tab === 'leaders'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              Stat Leaders
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {tab === 'standings' ? (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex items-center gap-2 border-b border-[var(--line)] px-5 py-3">
              {(['East', 'West'] as const).map((conf) => (
                <button
                  key={conf}
                  type="button"
                  onClick={() => setConference(conf)}
                  className={`rounded-[8px] px-3 py-1.5 text-xs font-bold transition-colors ${
                    conference === conf
                      ? 'bg-[var(--text)] text-[var(--surface)]'
                      : 'bg-[var(--field)] text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {conf}ern Conference
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-x-auto overflow-y-auto px-3 py-3 sm:px-5">
              <table className="w-full min-w-[340px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                    <th className="py-2 pr-1.5 sm:pr-2">#</th>
                    <th className="py-2 pr-2 sm:pr-3">Team</th>
                    <th className="py-2 px-1.5 text-right sm:px-2">W</th>
                    <th className="py-2 px-1.5 text-right sm:px-2">L</th>
                    <th className="py-2 px-1.5 text-right sm:px-2">PCT</th>
                    <th className="py-2 px-1.5 text-right sm:px-2">GB</th>
                    <th className="hidden py-2 px-2 text-right sm:table-cell">L10</th>
                    <th className="py-2 pl-1.5 text-right sm:pl-2">STRK</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]/60">
                  {rows.map((team, idx) => {
                    const pct = team.wins / Math.max(1, team.wins + team.losses);
                    const gb =
                      idx === 0
                        ? '—'
                        : (
                            (rows[0].wins - team.wins + (team.losses - rows[0].losses)) /
                            2
                          ).toFixed(1);
                    const isPlayoffCutoff = idx === 5 || idx === 9;
                    return (
                      <tr
                        key={team.code}
                        onClick={() => {
                          onSelectTeam?.(team.code);
                          onClose();
                        }}
                        className={`cursor-pointer transition-colors hover:bg-[var(--field)]/60 ${
                          isPlayoffCutoff ? 'border-b-2 border-b-[var(--line)]' : ''
                        }`}
                      >
                        <td className="py-2.5 pr-2 font-bold tabular-nums text-[var(--muted)]">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            <NbaTeamBadge teamCode={team.code} size="xs" />
                            <span className="font-bold text-[var(--text)]">
                              {team.shortName}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-bold tabular-nums text-[var(--text)]">
                          {team.wins}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-[var(--muted)]">
                          {team.losses}
                        </td>
                        <td className="py-2.5 px-2 text-right font-semibold tabular-nums text-[var(--text)]">
                          {pct.toFixed(3).replace(/^0/, '')}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-[var(--muted)]">
                          {leaderPct > 0 ? gb : '—'}
                        </td>
                        <td className="hidden py-2.5 px-2 text-right tabular-nums text-[var(--muted)] sm:table-cell">
                          {team.last10}
                        </td>
                        <td
                          className={`py-2.5 pl-2 text-right font-bold tabular-nums ${
                            team.streak.startsWith('W')
                              ? 'text-[var(--primary)]'
                              : team.streak.startsWith('L')
                                ? 'text-[var(--no)]'
                                : 'text-[var(--muted)]'
                          }`}
                        >
                          {team.streak}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-[var(--line)] px-5 py-3">
              {NBA_STAT_LEADERS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setStatId(cat.id)}
                  className={`shrink-0 rounded-[8px] px-3 py-1.5 text-xs font-bold transition-colors ${
                    statId === cat.id
                      ? 'bg-[var(--text)] text-[var(--surface)]'
                      : 'bg-[var(--field)] text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-3">
              <div className="divide-y divide-[var(--line)]/60">
                {activeStat.leaders.map((leader) => (
                  <div
                    key={leader.player}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-5 text-xs font-extrabold tabular-nums text-[var(--muted)]">
                        {leader.rank}
                      </span>
                      <NbaTeamBadge teamCode={leader.teamCode} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[var(--text)]">
                          {leader.player}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {leader.teamCode} · {leader.gamesPlayed} GP
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-base font-extrabold tabular-nums text-[var(--text)]">
                        {leader.value}
                      </div>
                      <div className="text-[10px] font-bold uppercase text-[var(--muted)]">
                        {activeStat.unit}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="border-t border-[var(--line)] bg-[var(--surface-subtle)] px-5 py-2.5 text-[11px] text-[var(--muted)]">
          {usingLiveStandings && tab === 'standings'
            ? 'Live FastAPI standings · Powered by SportScore'
            : <>Sample season data · wired to <code className="font-mono">/api/nba/{tab === 'standings' ? 'standings' : 'games'}</code></>}
        </div>
      </motion.div>
    </div>
  );
};
