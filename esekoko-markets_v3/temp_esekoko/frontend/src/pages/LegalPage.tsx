import { Link } from "react-router-dom";

const pages = {
  terms: {
    title: "Terms of use",
    text: "These draft terms describe a play-money demonstration. They are not a licence or offer to trade real money.",
  },
  rules: {
    title: "Market rules",
    text: "Each contract pays RWF 100 when the stated Yes condition is met and RWF 0 otherwise. A Void result pays RWF 50 on each side.",
  },
  privacy: {
    title: "Privacy",
    text: "The demo stores account details, encrypted connector secrets and append-only audit records. It does not process real-money payments.",
  },
  "responsible-play": {
    title: "Responsible play",
    text: "This demo uses play money. Use account limits and self-exclusion controls, and never treat demo balances as cash.",
  },
};

export default function LegalPage({ page }: { page: keyof typeof pages }) {
  const content = pages[page];
  return (
    <section className="legal-page card-surface">
      <p className="eyebrow">Draft · needs legal review</p>
      <h1>{content.title}</h1>
      <p>{content.text}</p>
      <p className="muted">This page is a draft and must be reviewed by qualified legal counsel before public use.</p>
      <Link to="/">Back to markets</Link>
    </section>
  );
}
