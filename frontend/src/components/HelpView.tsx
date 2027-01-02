import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ChevronDown, HelpCircle, Send } from 'lucide-react';
import type { Locale } from '../i18n';
import { useOptionalBackendBridge } from '../api/ExchangeServicesContext';
import { listMockSupportMessages, submitMockSupportMessage } from '../social/socialStore';
import type { SupportMessageItem } from '../social/socialTypes';

interface HelpViewProps {
  locale: Locale;
  viewerId: string;
  viewerHandle: string;
  isSignedIn: boolean;
  onBack: () => void;
  onRequireAuth?: () => void;
  onNotify?: (message: string) => void;
}

const HELP_COPY: Record<
  Locale,
  {
    title: string;
    subtitle: string;
    back: string;
    faqTitle: string;
    contactTitle: string;
    contactSubtitle: string;
    topicLabel: string;
    subjectPlaceholder: string;
    bodyPlaceholder: string;
    submit: string;
    sending: string;
    myMessages: string;
    emptyMessages: string;
    signInPrompt: string;
    topics: Array<{ value: string; label: string }>;
    faqs: Array<{ q: string; a: string }>;
  }
> = {
  en: {
    title: 'Help Center',
    subtitle: 'Learn how Esekoko markets, play-money trading, social moderation, and resolution work.',
    back: 'Back',
    faqTitle: 'Frequently asked questions',
    contactTitle: 'Send a message to Support',
    contactSubtitle: 'Your message goes straight to the Esekoko Admin support inbox.',
    topicLabel: 'Topic',
    subjectPlaceholder: 'Short summary (min 3 characters)',
    bodyPlaceholder: 'Describe your question or issue (min 10 characters)...',
    submit: 'Send to Support',
    sending: 'Sending…',
    myMessages: 'Your recent messages',
    emptyMessages: 'No support messages sent yet.',
    signInPrompt: 'Sign in to send a message to Support.',
    topics: [
      { value: 'general', label: 'General question' },
      { value: 'trading', label: 'Trading & orders' },
      { value: 'resolution', label: 'Market rules & resolution' },
      { value: 'moderation', label: 'Social moderation & safety' },
      { value: 'account', label: 'Account & security' },
    ],
    faqs: [
      {
        q: 'How do Yes / No contracts pay out?',
        a: 'Every contract trades between 1 and 99 RWF. If your side matches the official verified outcome, each contract pays 100 RWF. Void markets refund 50 RWF per contract.',
      },
      {
        q: 'Is Esekoko using real money?',
        a: 'No. The current pilot runs strictly on play money for testing and learning. Do not treat simulated balances or payment confirmations as real money transfers.',
      },
      {
        q: 'How does social moderation work?',
        a: 'You can report any post or block any user from the overflow menu (…). Reported posts enter the Admin moderation queue where staff can hide, restore, dismiss, or suspend accounts with an audit record.',
      },
      {
        q: 'Why do some comments show a position badge?',
        a: 'Position badges are strictly optional. Traders only show a badge when they explicitly attach a position via “Add a position” in the composer.',
      },
    ],
  },
  fr: {
    title: "Centre d'aide",
    subtitle: 'Comprenez le fonctionnement des marchés Esekoko, du trading simulé, de la modération et des résolutions.',
    back: 'Retour',
    faqTitle: 'Questions fréquentes',
    contactTitle: 'Contacter le support',
    contactSubtitle: "Votre message est envoyé directement à l'équipe d'administration Esekoko.",
    topicLabel: 'Sujet',
    subjectPlaceholder: 'Résumé court (min. 3 caractères)',
    bodyPlaceholder: 'Décrivez votre question ou problème (min. 10 caractères)...',
    submit: 'Envoyer au support',
    sending: 'Envoi…',
    myMessages: 'Vos messages récents',
    emptyMessages: 'Aucun message envoyé pour le moment.',
    signInPrompt: 'Connectez-vous pour écrire au support.',
    topics: [
      { value: 'general', label: 'Question générale' },
      { value: 'trading', label: 'Trading et ordres' },
      { value: 'resolution', label: 'Règles et résolution' },
      { value: 'moderation', label: 'Modération et sécurité' },
      { value: 'account', label: 'Compte et sécurité' },
    ],
    faqs: [
      {
        q: 'Comment sont payés les contrats Oui / Non ?',
        a: 'Chaque contrat se négocie entre 1 et 99 RWF. Si votre côté correspond au résultat officiel vérifié, chaque contrat rapporte 100 RWF. Un marché annulé rembourse 50 RWF par contrat.',
      },
      {
        q: "Esekoko utilise-t-il de l'argent réel ?",
        a: 'Non. Ce pilote fonctionne uniquement avec de la monnaie virtuelle. Ne considérez pas les soldes ou dépôts simulés comme des transferts réels.',
      },
      {
        q: 'Comment fonctionne la modération ?',
        a: 'Vous pouvez signaler une publication ou bloquer un utilisateur via le menu (…). Les signalements vont dans la file de modération Admin avec un journal d’audit.',
      },
      {
        q: 'Pourquoi certains commentaires affichent-ils une position ?',
        a: 'Le badge de position est totalement facultatif et n’apparaît que si l’utilisateur choisit « Ajouter une position ».',
      },
    ],
  },
  rw: {
    title: 'Ubufasha',
    subtitle: 'Menya uko amasoko ya Esekoko, igurisha ry’imikino, imigenzurire y’ibiganiro n’imikemurire bikora.',
    back: 'Subira inyuma',
    faqTitle: 'Ibibazo bikunze kubazwa',
    contactTitle: 'Ohereza ubutumwa ku bafasha',
    contactSubtitle: 'Ubutumwa bwawe bugera butaziguye kuri Admin ya Esekoko.',
    topicLabel: 'Ingingo',
    subjectPlaceholder: 'Incamake ngufi (nibura inyuguti 3)',
    bodyPlaceholder: 'Sobanura ikibazo cyangwa icyifuzo cyawe (nibura inyuguti 10)...',
    submit: 'Ohereza kuri Support',
    sending: 'Birimo koherezwa…',
    myMessages: 'Ubutumwa bwawe bwa vuba',
    emptyMessages: 'Nta butumwa bwoherejwe kugeza ubu.',
    signInPrompt: 'Injira muri konti yawe kugira ngo wohereze ubutumwa kuri Support.',
    topics: [
      { value: 'general', label: 'Ikibazo rusange' },
      { value: 'trading', label: 'Gucuruza n’amabwiriza' },
      { value: 'resolution', label: 'Amategeko n’isozwa ry’isoko' },
      { value: 'moderation', label: 'Imigenzurire y’ibiganiro n’umutekano' },
      { value: 'account', label: 'Konti n’umutekano' },
    ],
    faqs: [
      {
        q: 'Amasezerano ya Yego / Oya yishyura ate?',
        a: 'Buri masezerano agurwa hagati ya 1 na 99 RWF. Iyo uruhande rwawe rutsinze, wishyurwa 100 RWF kuri buri masezerano. Isoko riteshejwe agaciro risubiza 50 RWF.',
      },
      {
        q: 'Ese Esekoko ikoresha amafaranga nyayo?',
        a: 'Oya. Iki cyiciro gikoresha amafaranga y’ikigeragezo gusa (play money). Ntibikwiriye gufatwa nk’ubwishyu nyabwo.',
      },
      {
        q: 'Imigenzurire y’ibiganiro ikora ite?',
        a: 'Ushobora gutanga raporo y’igitekerezo cyangwa gufunga umukoresha ukoresheje utudomo (…). Raporo zijya mu mirongo ya Admin hagamijwe kuzigenzura no kubika amateka.',
      },
      {
        q: 'Kuki bamwe bagaragaza umwanya bafite mu isoko?',
        a: 'Kugaragaza umwanya ni ku bushake gusa; bigaragara gusa iyo umukoresha ahisemo « Add a position ».',
      },
    ],
  },
};

export const HelpView: React.FC<HelpViewProps> = ({
  locale,
  viewerId,
  viewerHandle,
  isSignedIn,
  onBack,
  onRequireAuth,
  onNotify,
}) => {
  const bridge = useOptionalBackendBridge();
  const isBackend = bridge?.services.core.kind === 'backend';
  const copy = HELP_COPY[locale] ?? HELP_COPY.en;

  const [openFaq, setOpenFaq] = useState<number>(0);
  const [topic, setTopic] = useState('general');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<SupportMessageItem[]>([]);

  const loadMessages = useCallback(async () => {
    if (!isSignedIn) {
      setMessages([]);
      return;
    }
    if (isBackend && bridge?.services.http) {
      try {
        const data = await bridge.services.http.get<Array<Record<string, unknown>>>('/api/support/messages');
        if (Array.isArray(data)) {
          setMessages(
            data.map((r) => ({
              id: String(r.id),
              userId: viewerId,
              userHandle: viewerHandle,
              topic: String(r.topic ?? 'general'),
              subject: String(r.subject ?? ''),
              body: String(r.body ?? ''),
              locale: (r.locale === 'fr' || r.locale === 'rw' ? r.locale : 'en') as Locale,
              status: (r.status === 'resolved' || r.status === 'in_progress' ? r.status : 'open') as 'open' | 'in_progress' | 'resolved',
              adminNote: String(r.admin_note ?? ''),
              createdAt: Number(r.created ?? Date.now() / 1000) * 1000,
            }))
          );
        }
      } catch {
        // Keep current messages.
      }
      return;
    }
    setMessages(listMockSupportMessages(viewerId));
  }, [bridge, isBackend, isSignedIn, viewerHandle, viewerId]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onRequireAuth?.();
      onNotify?.(copy.signInPrompt);
      return;
    }
    setSending(true);
    try {
      if (isBackend && bridge?.services.http) {
        try {
          await bridge.services.http.post('/api/support/messages', { topic, subject, body, locale });
        } catch (err) {
          onNotify?.(err instanceof Error ? err.message : 'Could not send message.');
          return;
        }
      } else {
        const res = submitMockSupportMessage({
          userId: viewerId,
          userHandle: viewerHandle,
          topic,
          subject,
          body,
          locale,
        });
        if (!res.ok) {
          onNotify?.(res.error);
          return;
        }
      }
      setSubject('');
      setBody('');
      await loadMessages();
      onNotify?.(isBackend ? 'Support message sent to Admin.' : 'Support message sent to Admin inbox (mock mode).');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto max-w-[880px] space-y-6 px-4 pb-28 pt-3 md:space-y-8 md:py-6">
      <div className="space-y-3">
        <button
          type="button"
          onClick={onBack}
          className="hidden items-center gap-1.5 text-xs font-bold text-[var(--muted)] hover:text-[var(--text)] md:inline-flex"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{copy.back}</span>
        </button>
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--field)] text-[var(--primary)]">
            <HelpCircle className="h-5 w-5" />
          </span>
          <div>
            <h1 className="hidden heading-tight text-2xl text-[var(--text)] md:block">{copy.title}</h1>
            <p className="text-xs leading-relaxed text-[var(--muted)]">{copy.subtitle}</p>
          </div>
        </div>
      </div>

      {/* FAQs */}
      <section className="space-y-3">
        <h2 className="heading-tight text-base text-[var(--text)]">{copy.faqTitle}</h2>
        <div className="divide-y divide-[var(--line)] overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
          {copy.faqs.map((faq, idx) => {
            const expanded = openFaq === idx;
            return (
              <div key={faq.q}>
                <button
                  type="button"
                  onClick={() => setOpenFaq(expanded ? -1 : idx)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-bold text-[var(--text)] hover:bg-[var(--field)]/40"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[var(--muted)] transition-transform ${
                      expanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {expanded && (
                  <p className="border-t border-[var(--line)]/60 px-4 py-3 text-xs leading-relaxed text-[var(--muted)]">
                    {faq.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Support message form */}
      <section className="space-y-4 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-5">
        <div>
          <h2 className="heading-tight text-base text-[var(--text)]">{copy.contactTitle}</h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">{copy.contactSubtitle}</p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-bold text-[var(--muted)]">
              {copy.topicLabel}
            </label>
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs font-bold text-[var(--text)]"
            >
              {copy.topics.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value.slice(0, 160))}
            placeholder={copy.subjectPlaceholder}
            className="h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)] placeholder:text-[var(--muted)]"
          />

          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value.slice(0, 2000))}
            placeholder={copy.bodyPlaceholder}
            rows={4}
            className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3 py-2.5 text-xs text-[var(--text)] placeholder:text-[var(--muted)]"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending}
              className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--primary)] px-5 text-xs font-extrabold text-[var(--on-primary)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sending ? copy.sending : copy.submit}</span>
            </button>
          </div>
        </form>

        {isSignedIn && (
          <div className="space-y-2 border-t border-[var(--line)] pt-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[var(--muted)]">
              {copy.myMessages}
            </h3>
            {messages.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">{copy.emptyMessages}</p>
            ) : (
              <div className="space-y-2">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-[10px] border border-[var(--line)] bg-[var(--bg)] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-[var(--text)]">{m.subject}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold capitalize ${
                          m.status === 'resolved'
                            ? 'bg-[#00A870]/15 text-[#00875F] dark:text-[#2EE6A6]'
                            : 'bg-[var(--field)] text-[var(--muted)]'
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-[var(--muted)]">{m.body}</p>
                    {m.adminNote && (
                      <div className="mt-2 rounded-[8px] border border-[var(--line)] bg-[var(--field)]/60 px-2.5 py-1.5 text-[11px] text-[var(--text)]">
                        <span className="font-extrabold">Admin: </span>
                        {m.adminNote}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
