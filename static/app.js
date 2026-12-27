"use strict";
const $ = (q) => document.querySelector(q);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rwf = (n) => `RWF ${Number(n).toLocaleString("en-US")}`;
const day = (t) => new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Kigali" });
const dateTime = (t) => new Date(t * 1000).toLocaleString("en-GB", { timeZone: "Africa/Kigali" });
const localInput = (t) => {
  const d = new Date(t);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
let cfg, me, category = "All", side = "yes", countdownTicker;

async function api(path, body, method) {
  const res = await fetch("/api" + path, {
    method: method || (body ? "POST" : "GET"),
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data.detail;
    throw new Error(typeof d === "string" ? d : d ? `${d[0].loc.at(-1)}: ${d[0].msg}` : "Something went wrong");
  }
  return data;
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "show";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.className = ""), 3500);
}

// Run an action, report problems, then redraw.
async function act(fn, done) {
  try {
    const out = await fn();
    if (done) toast(typeof done === "function" ? done(out) : done);
    await render();
  } catch (e) { toast(e.message); }
}

function onSubmit(selector, handler) {
  $(selector)?.addEventListener("submit", (e) => {
    e.preventDefault();
    handler(Object.fromEntries(new FormData(e.target)), e.target);
  });
}

function setupLocaleTabs(root = $("#view")) {
  root?.querySelectorAll(".locale-tab-list").forEach((tabList) => {
    const scope = tabList.parentElement;
    tabList.querySelectorAll("[data-locale-tab]").forEach((tab) => {
      tab.addEventListener("click", () => {
        const locale = tab.dataset.localeTab;
        tabList.querySelectorAll("[data-locale-tab]").forEach((item) => {
          const selected = item.dataset.localeTab === locale;
          item.setAttribute("aria-selected", String(selected));
        });
        scope.querySelectorAll("[data-locale-panel]").forEach((panel) => {
          panel.hidden = panel.dataset.localePanel !== locale;
        });
      });
    });
  });
}

const price = (v) => (v == null ? "no offers" : `${v} RWF`);

function card(m) {
  const tag = ["settled", "voided"].includes(m.status)
    ? `${m.status}: ${m.outcome.toUpperCase()}` : m.status === "closed" ? "Closed" : `Closes ${day(m.closes_at)}`;
  return `<a class="card" href="#/m/${m.id}">
    <span class="mute">${esc(m.event_title || m.category)} · ${tag}</span><h3>${esc(m.title)}</h3>
    <div class="pair"><div class="chip yes">Yes · ${price(m.ask_yes)}</div><div class="chip no">No · ${price(m.ask_no)}</div></div>
    <span class="mute">${m.volume} contracts traded</span></a>`;
}

async function home() {
  const all = await api("/markets");
  const cats = ["All", "Economy", "Sports", "Weather & farming", "Tech & business"];
  $("#view").innerHTML = `<h1>What happens next in Rwanda?</h1>
    <p class="mute">Each contract pays ${rwf(100)} if you are right and nothing if you are wrong.</p>
    <div class="tabs">${cats.map((c) => `<button data-c="${esc(c)}" class="${c === category ? "on" : ""}">${esc(c)}</button>`).join("")}</div>
    <div class="grid">${all.filter((m) => category === "All" || m.category === category).map(card).join("")}</div>`;
  document.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => { category = b.dataset.c; render(); }));
}

function chart(history) {
  if (history.length < 2) return `<p class="mute">The price chart appears after the first trades.</p>`;
  const pts = history.map((p, i) => `${(i / (history.length - 1)) * 600},${100 - p[1]}`).join(" ");
  return `<svg viewBox="0 0 600 100" preserveAspectRatio="none" role="img" aria-label="Yes price over time">
    <line x1="0" x2="600" y1="50" y2="50" stroke="var(--line)"/>
    <polyline points="${pts}" fill="none" stroke="var(--brand)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
    <p class="mute">Yes price, last trade ${history.at(-1)[1]} RWF</p>`;
}

async function market(id) {
  const m = await api(`/markets/${id}`);
  const ask = side === "yes" ? m.ask_yes : m.ask_no;
  const held = me?.positions.find((p) => p.market_id === m.id);
  const levels = (s) => m.book[s].map(([p, q]) => `<tr><td class="${s}">${s.toUpperCase()} bid ${p}</td><td class="n">${q}</td></tr>`).join("");
  const ticket = m.status !== "open"
    ? `<b>${["settled", "voided"].includes(m.status) ? `${esc(m.status)}: ${esc(m.outcome).toUpperCase()}` : `Trading ${esc(m.status)}`}</b>
       <p class="mute">${esc(m.evidence || "Waiting for the official result.")}</p>`
    : !me ? `<a href="#/login"><button class="primary">Sign in to trade</button></a>`
    : `<div class="trade-tabs">
        <button type="button" class="on" data-trade-mode="quick">Quick bet</button>
        <button type="button" data-trade-mode="advanced">Advanced · limit order</button>
      </div>
      <section id="quick-panel">
        <div class="pair"><button type="button" class="yes ${side === "yes" ? "on" : ""}" data-s="yes">Buy Yes</button>
        <button type="button" class="no ${side === "no" ? "on" : ""}" data-s="no">Buy No</button></div>
        <div class="tabs amount-picks">
          <button type="button" data-amount="500">RWF 500</button>
          <button type="button" data-amount="1000">RWF 1,000</button>
          <button type="button" data-amount="5000">RWF 5,000</button>
        </div>
        <label>Amount to spend<input id="bet-amount" type="number" min="100" max="5000000" step="100" value="500" required></label>
        <label>Maximum price per contract<input id="bet-max-price" type="number" min="1" max="99"
          value="${Math.min(99, (ask ?? 50) + 2)}" required></label>
        <div id="quote-preview" class="quote-preview" aria-live="polite">Checking available prices…</div>
        <button id="place-quick" class="primary" disabled>Confirm quick bet</button>
        <p class="mute">Immediate-or-cancel: anything not filled now is cancelled. Maximum spend includes fees.</p>
      </section>
      <section id="advanced-panel" hidden><form id="ticket">
        <div class="pair"><button type="button" class="yes ${side === "yes" ? "on" : ""}" data-s="yes">Buy Yes</button>
        <button type="button" class="no ${side === "no" ? "on" : ""}" data-s="no">Buy No</button></div>
        <label>Price per contract (1–99)<input name="price" type="number" min="1" max="99" value="${ask ?? 50}" required></label>
        <label>Contracts<input name="qty" type="number" min="1" max="10000" value="10" required></label>
        <p class="mute" id="cost"></p>
        <button class="primary">Place order</button>
        <p class="mute">You have ${rwf(me.available)} available.${held ? ` You hold ${held.yes} Yes and ${held.no} No. To sell, buy the other side.` : ""}</p>
      </form></section>`;
  const adminBox = me?.is_admin ? adminLifecyclePanel(m) : "";
  const disputeBox = me && m.status === "determined"
    ? `<div class="card"><h2>Dispute this result</h2>
        <form id="file-dispute"><label>Reason<input name="reason" required minlength="10"></label>
          <button>File dispute</button></form></div>` : "";
  $("#view").innerHTML = `<span class="mute">${esc(m.category)} · closes ${day(m.closes_at)} · ${m.volume} traded</span>
    <h1>${esc(m.title)}</h1>
    <div class="cols"><div>
      <div class="card">${chart(m.history)}</div>
      <h2>Order book</h2><div class="card"><table>${levels("yes") + levels("no") || "<tr><td>No open orders yet. Yours will be the first.</td></tr>"}</table></div>
      <h2>How this settles</h2><div class="card"><p>${esc(m.rules)}</p>
        <p>Settled Yes/No pays <b>${rwf(100)}</b> per winning contract; a Void result pays <b>${rwf(50)}</b> per contract on either side.</p>
        ${m.event_title ? `<p class="mute">Event: ${esc(m.event_title)} · ${m.event_mutually_exclusive ? "A Yes result settles other outcomes No." : "Markets in this event settle independently."}</p>` : ""}
        <p class="mute">Official source: ${esc(m.source)}</p>
        <p class="mute">Expected publication: ${m.expected_publication_at ? dateTime(m.expected_publication_at) : "Not specified"} ·
          latest determination: ${m.latest_determination_at ? dateTime(m.latest_determination_at) : "Not specified"}</p>
        <p class="mute">Delay: ${esc(m.delay_policy)}<br>Revision: ${esc(m.revision_policy)}<br>Cancellation: ${esc(m.cancellation_policy)}</p>
        ${m.clarifications?.length ? `<h3>Clarifications</h3>${m.clarifications.map((c) => `<p>${esc(c.text)} <span class="mute">· ${dateTime(c.created)} · ${esc(c.author_name)}</span></p>`).join("")}` : ""}
      </div>
      <h2>Settlement timeline</h2><div class="card">
        ${m.audit.map((a) => `<p><b>${esc(a.action.replaceAll("-", " "))}</b> · ${esc(a.from_status || "created")} → ${esc(a.to_status || "")}
          <span class="mute">${dateTime(a.created)}${a.actor_name ? ` · ${esc(a.actor_name)}` : " · system"}</span></p>`).join("") || `<p class="mute">No lifecycle activity recorded.</p>`}
      </div>
      ${m.disputes.length ? `<h2>Disputes</h2><div class="card">${m.disputes.map((d) => `<p>${esc(d.user_name)} · ${esc(d.status)}: ${esc(d.reason)}</p>`).join("")}</div>` : ""}
    </div><div><div class="card">${ticket}</div>${disputeBox}${adminBox}</div></div>`;
  setupLocaleTabs();
  clearInterval(countdownTicker);
  const deadline = $("#dispute-countdown");
  if (deadline) {
    const updateCountdown = () => {
    const remaining = Math.max(0, Math.ceil(Number(deadline.dataset.deadline) - Date.now() / 1000));
    deadline.textContent = `${Math.floor(remaining / 3600)}h ${Math.floor((remaining % 3600) / 60)}m ${remaining % 60}s remaining`;
    };
    updateCountdown();
    countdownTicker = setInterval(updateCountdown, 1000);
  }

  const form = $("#ticket");
  if (form) {
    const update = () => {
      const p = +form.price.value, q = +form.qty.value;
      $("#cost").textContent = `Cost up to ${rwf(q * (p + cfg.fee))} (fee included). Pays ${rwf(q * 100)} if ${side.toUpperCase()}.`;
    };
    form.oninput = update;
    update();
    onSubmit("#ticket", (f) => act(
      () => api("/orders", { market_id: m.id, side, price: +f.price, qty: +f.qty }),
      (r) => r.resting ? `${r.filled} filled, ${r.resting} waiting for a match` : `${r.filled} filled`));
  }
  let quoteVersion = 0;
  let latestQuote = null;
  const refreshQuote = async () => {
    const version = ++quoteVersion;
    const amount = Number($("#bet-amount").value);
    const maxPrice = Number($("#bet-max-price").value);
    latestQuote = null;
    $("#place-quick").disabled = true;
    if (!Number.isInteger(amount) || amount < 100 || !Number.isInteger(maxPrice) ||
        maxPrice < 1 || maxPrice > 99) {
      $("#quote-preview").textContent = "Enter an amount and a maximum price to see a quote.";
      return;
    }
    $("#quote-preview").textContent = "Checking available prices…";
    try {
      const q = await api("/quote", { market_id: m.id, side, amount, max_price: maxPrice });
      if (version !== quoteVersion) return;
      latestQuote = q;
      $("#quote-preview").innerHTML = q.contracts
        ? `<b>${q.contracts} ${side.toUpperCase()} contracts</b> · average ${price(q.average_price)}
          <div>Fee: ${rwf(q.fee)} · estimated spend: ${rwf(q.estimated_cost)}</div>
          <div>If right: ${rwf(q.payout)} payout · ${rwf(q.profit)} profit</div>`
        : "No contracts are available at this maximum price.";
      $("#place-quick").disabled = q.contracts === 0;
    } catch (e) {
      if (version === quoteVersion) $("#quote-preview").textContent = e.message;
    }
  };
  if ($("#quick-panel")) {
    $("#bet-amount").oninput = refreshQuote;
    $("#bet-max-price").oninput = refreshQuote;
    document.querySelectorAll("[data-amount]").forEach((b) => (b.onclick = () => {
      $("#bet-amount").value = b.dataset.amount;
      refreshQuote();
    }));
    document.querySelectorAll("[data-trade-mode]").forEach((b) => (b.onclick = () => {
      const advanced = b.dataset.tradeMode === "advanced";
      $("#quick-panel").hidden = advanced;
      $("#advanced-panel").hidden = !advanced;
      document.querySelectorAll("[data-trade-mode]").forEach((tab) => tab.classList.toggle("on", tab === b));
    }));
    $("#place-quick").onclick = () => {
      if (!latestQuote?.contracts) return;
      act(() => api("/quick-bets", {
        market_id: m.id, side, amount: latestQuote.amount, max_price: latestQuote.max_price,
      }), (r) => r.contracts
        ? `${r.contracts} filled at ${price(r.average_price)} · spent ${rwf(r.cost)}`
        : "No contracts were filled");
    };
    refreshQuote();
  }
  document.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { side = b.dataset.s; render(); }));
  onSubmit("#schedule-market", (f) => act(() => api(`/admin/markets/${m.id}/schedule`, {
    opens_at: new Date(f.opens_at).getTime() / 1000,
    closes_at: new Date(f.closes_at).getTime() / 1000,
  }), "Market scheduled"));
  document.querySelectorAll("[data-lifecycle]").forEach((b) => (b.onclick = () =>
    act(() => api(`/admin/markets/${m.id}/${b.dataset.lifecycle}`, undefined, "POST"),
      `Market ${b.dataset.lifecycle.replaceAll("-", " ")}`)));
  onSubmit("#determine-market", (f) => act(() => api(`/admin/markets/${m.id}/determine`, f), "Determination proposed"));
  if ($("#approve-determination")) $("#approve-determination").onclick = () => act(
    () => api(`/admin/markets/${m.id}/determinations/${m.determination.id}/approve`, undefined, "POST"),
    "Determination approved");
  if ($("#reject-determination")) $("#reject-determination").onclick = () => {
    const reason = prompt("Reason to reject this proposal");
    if (reason) act(() => api(`/admin/markets/${m.id}/determinations/${m.determination.id}/reject`, {
      reason,
    }), "Determination rejected; it can be proposed again");
  };
  onSubmit("#file-dispute", (f) => act(() => api(`/markets/${m.id}/disputes`, f), "Dispute filed"));
  document.querySelectorAll("[data-dispute]").forEach((b) => (b.onclick = () => {
    const reason = prompt(`Reason to ${b.dataset.dispute} this dispute`);
    if (reason) act(() => api(`/admin/markets/${m.id}/disputes/${b.dataset.disputeId}`, {
      action: b.dataset.dispute, reason,
    }), "Dispute reviewed");
  }));
  onSubmit("#clarification", (f) => act(
    () => api(`/admin/markets/${m.id}/clarifications`, f), "Clarification appended"));
  onSubmit("#adjustment", (f) => act(() => api(`/admin/markets/${m.id}/adjustments`, {
    ...f, user_id: +f.user_id, amount: +f.amount,
  }), "Adjustment proposed"));
  document.querySelectorAll("[data-adjustment]").forEach((b) => (b.onclick = () =>
    act(() => api(`/admin/markets/${m.id}/adjustments/${b.dataset.adjustment}/approve`, undefined, "POST"),
      "Adjustment approved")));
}

function adminLifecyclePanel(m) {
  const d = m.determination;
  let panel = "";
  if (m.status === "draft") {
    const open = localInput(Date.now() + 60_000);
    const close = localInput(Date.now() + 86_400_000);
    panel = `<h3>Schedule market</h3><form id="schedule-market">
      <label>Opens<input name="opens_at" type="datetime-local" value="${open}" required></label>
      <label>Closes<input name="closes_at" type="datetime-local" value="${close}" required></label>
      <button class="primary">Schedule</button></form>`;
  } else if (m.status === "scheduled") {
    panel = `<p>Scheduled to open ${dateTime(m.open_at)} and close ${dateTime(m.closes_at)}.</p>
      <button data-lifecycle="open" class="primary">Open now</button>
      <button data-lifecycle="close">Close market</button>`;
  } else if (m.status === "open") {
    panel = `<button data-lifecycle="pause">Pause trading</button> <button data-lifecycle="close">Close trading</button>`;
  } else if (m.status === "paused") {
    panel = `<button data-lifecycle="resume" class="primary">Resume trading</button> <button data-lifecycle="close">Close market</button>`;
  } else if (m.status === "closed" && d?.status === "proposed") {
    panel = `<p>Proposed ${esc(d.outcome.toUpperCase())} by ${esc(d.proposer_name)}. A different, unconflicted admin must approve.</p>
      <p>Observed: ${esc(d.observed_value)}<br>Source: ${esc(d.source_url)}</p>
      <button id="approve-determination" class="primary">Approve determination</button>
      <button id="reject-determination">Reject proposal</button>`;
  } else if (m.status === "closed") {
    panel = `<h3>Propose determination</h3><p>Approval is required from a different admin. Evidence is saved with the proposal.</p>
      <form id="determine-market">
        <label>Result<select name="outcome"><option value="yes">Yes</option><option value="no">No</option><option value="void">Void</option></select></label>
        <label>Observed value<input name="observed_value" required maxlength="1000"></label>
        <label>Official source URL<input name="source_url" type="url" required></label>
        <label>Evidence copy / excerpt<textarea name="evidence_copy" required minlength="10"></textarea></label>
        <button class="primary">Propose result</button></form>`;
  } else if (["determined", "disputed"].includes(m.status)) {
    const until = d?.dispute_until ? `${dateTime(d.dispute_until)} · ${Math.max(0, Math.ceil(d.dispute_until - Date.now() / 1000))} seconds remaining` : "";
    panel = `<p><b>Proposed ${esc(d?.outcome?.toUpperCase())}</b> · ${esc(d?.status)} · approved by ${esc(d?.approver_name || "admin")}</p>
      <p>Dispute deadline: ${dateTime(d?.dispute_until)} · <span id="dispute-countdown" data-deadline="${d?.dispute_until}">${esc(until)}</span><br>
      Observed: ${esc(d?.observed_value)} · <a href="${esc(d?.source_url)}" target="_blank" rel="noopener">Source</a></p>
      <p>${esc(d?.evidence_copy)}</p>
      ${m.status === "disputed" ? m.disputes.filter((x) => x.status === "open").map((x) => `
        <p>${esc(x.user_name)}: ${esc(x.reason)}<br>
        <button data-dispute="dismiss" data-dispute-id="${x.id}">Dismiss · restart window</button>
        <button data-dispute="uphold" data-dispute-id="${x.id}">Uphold · reopen closed market</button></p>`).join("") : ""}`;
  }
  let adjustmentPanel = "";
  if (["settled", "voided"].includes(m.status)) {
    adjustmentPanel = `<h3>Post-settlement adjustment</h3>
      <form id="adjustment"><label>User ID<input name="user_id" type="number" min="1" required></label>
        <label>Amount (+/- RWF)<input name="amount" type="number" min="-5000000" max="5000000" required></label>
        <label>Reason<input name="reason" required minlength="10"></label>
        <button>Propose adjustment</button></form>
      ${m.adjustments.map((a) => `<p>User ${a.user_id}: ${a.amount} · ${esc(a.reason)} · ${esc(a.status)}
        ${a.status === "proposed" ? `<button data-adjustment="${a.id}">Approve (second admin)</button>` : ""}</p>`).join("")}`;
  }
  return `<div class="card"><h2>Admin lifecycle</h2>${panel}
    ${m.status !== "settled" && m.status !== "voided" ? `<form id="clarification"><h3>Append clarification</h3>
      <textarea name="text" required minlength="5" placeholder="English clarification"></textarea>
      <details><summary>Translations (RW / EN / FR)</summary>
        <div class="locale-tab-list" role="tablist" aria-label="Clarification language">
          <button type="button" role="tab" data-locale-tab="rw" aria-selected="true">Kinyarwanda</button>
          <button type="button" role="tab" data-locale-tab="en" aria-selected="false">English</button>
          <button type="button" role="tab" data-locale-tab="fr" aria-selected="false">Français</button>
        </div>
        <div data-locale-panel="rw"><label>Kinyarwanda<textarea name="text_rw"></textarea></label></div>
        <div data-locale-panel="en" hidden><label>English<textarea name="text_en"></textarea></label></div>
        <div data-locale-panel="fr" hidden><label>Français<textarea name="text_fr"></textarea></label></div>
      </details><button>Append to rules history</button></form>` : ""}
    ${adjustmentPanel}</div>`;
}

function auth() {
  $("#view").innerHTML = `<div class="narrow">
    <div class="card"><h2>Sign in</h2><form id="login">
      <input name="phone" placeholder="Phone, e.g. 0781234567" inputmode="tel" required>
      <input name="password" type="password" placeholder="Password" required>
      <button class="primary">Sign in</button></form></div>
    <div class="card"><h2>Create account</h2><form id="register">
      <input name="name" placeholder="Full name" required minlength="2">
      <input name="phone" placeholder="Phone, e.g. 0781234567" inputmode="tel" required>
      <input name="password" type="password" placeholder="Password (8+ characters)" required minlength="8">
      <label><input name="adult" type="checkbox" required>I am 18 or older</label><br>
      <button class="primary">Create account</button></form></div></div>`;
  const go = (path) => (f) => act(async () => {
    await api(path, path === "/register" ? { ...f, adult: f.adult === "on" } : f);
    location.hash = "#/";
  });
  onSubmit("#login", go("/login"));
  onSubmit("#register", go("/register"));
}

async function account() {
  if (!me) return auth();
  const rows = (list, fn, empty) => list.length ? `<table>${list.map(fn).join("")}</table>` : `<p class="mute">${empty}</p>`;
  const admin = me.is_admin ? await api("/admin/overview") : null;
  const events = admin ? await api("/events") : [];
  const markets = admin ? await api("/admin/markets") : [];
  const liquidity = admin ? await api("/admin/liquidity") : null;
  $("#view").innerHTML = `<h1>${esc(me.name)}</h1>
    <p><b>${rwf(me.available)}</b> available <span class="mute">of ${rwf(me.balance)}</span></p>
    <div class="cols"><div>
      <h2>Positions</h2><div class="card">${rows(me.positions, (p) => {
        const side = p.yes ? "yes" : "no";
        const qty = p.yes || p.no;
        return `<tr><td><a href="#/m/${p.market_id}">${esc(p.title)}</a></td>
          <td class="n">${qty} ${side.toUpperCase()}</td>
          <td class="n"><button data-cashout="${p.market_id}:${side}" data-qty="${qty}">Cash out</button></td></tr>`;
      }, "Nothing yet.")}</div>
      <h2>Open orders</h2><div class="card">${rows(me.orders, (o) => `<tr><td><a href="#/m/${o.market_id}">${esc(o.title)}</a><br><span class="mute">${o.remaining} ${o.side.toUpperCase()} at ${o.price}</span></td><td class="n"><button data-cancel="${o.id}">Cancel</button></td></tr>`, "No open orders.")}</div>
      <h2>Activity</h2><div class="card">${rows(me.history, (h) => `<tr><td>${esc(h.kind)} <span class="mute">${day(h.created)}</span></td><td class="n">${h.amount > 0 ? "+" : ""}${h.amount.toLocaleString("en-US")}</td></tr>`, "No activity yet.")}</div>
    </div><div>
      <h2>Mobile money</h2><div class="card"><form id="money">
        <input name="amount" type="number" min="100" placeholder="Amount in RWF" required>
        <div class="pair"><button class="primary" value="deposit">Deposit</button><button value="withdraw">Withdraw</button></div></form>
        ${rows(me.payments.filter((p) => p.status === "pending"), (p) => `<tr><td>${p.direction} ${rwf(p.amount)}</td><td class="n"><button data-refresh="${p.id}">Check</button></td></tr>`, "No payments waiting.")}</div>
      <h2>Identity</h2><div class="card">${me.kyc_status === "none" ? `<form id="kyc">
        <input name="national_id" placeholder="16-digit national ID" inputmode="numeric" required>
        <label>Birth date<input name="birth_date" type="date" required></label>
        <button class="primary">Verify</button></form>` : `<p>Status: <b>${esc(me.kyc_status)}</b></p>`}</div>
      <h2>Stay in control</h2><div class="card">
        <form id="limit"><label>Daily deposit limit (now ${rwf(me.deposit_limit)})<input name="amount" type="number" min="100" placeholder="Lower limit" required></label><button>Lower limit</button></form>
        <form id="exclude"><label>Take a break (days)<input name="days" type="number" min="1" max="3650" required></label><button>Block my trading</button></form>
        ${me.excluded_until * 1000 > Date.now() ? `<p>Blocked until ${day(me.excluded_until)}.</p>` : ""}</div>
      ${admin ? `<h2>Admin</h2><div class="card"><p>Collateral held: ${rwf(admin.accounts.collateral)}<br>Fees earned: ${rwf(admin.accounts.fees)}<br>Pending payments: ${admin.pending_payments}</p>
        <button id="reconcile">Reconcile payments</button>
        <h3>Lifecycle queue</h3>${markets.map((m) => `<p><a href="#/m/${m.id}">${esc(m.title)}</a>
          · <b>${esc(m.status)}</b>${m.void_due ? " · overdue; propose Void" : ""}</p>`).join("")}
        ${rows(admin.kyc, (k) => `<tr><td>${esc(k.name)}<br><span class="mute">ID ends ${esc(k.nid_last4)}</span></td><td class="n"><button data-kyc="${k.id}/approve">Approve</button> <button data-kyc="${k.id}/reject">Reject</button></td></tr>`, "No ID checks waiting.")}
        <h2>New event</h2><form id="newevent">
          <select name="category"><option>Economy</option><option>Sports</option><option>Weather &amp; farming</option><option>Tech &amp; business</option></select>
          <input name="title" placeholder="Event title" required minlength="5">
          <textarea name="description" placeholder="Event description"></textarea>
          <details><summary>Translations (RW / EN / FR)</summary>
            <div class="locale-tab-list" role="tablist" aria-label="Event language">
              <button type="button" role="tab" data-locale-tab="rw" aria-selected="true">Kinyarwanda</button>
              <button type="button" role="tab" data-locale-tab="en" aria-selected="false">English</button>
              <button type="button" role="tab" data-locale-tab="fr" aria-selected="false">Français</button>
            </div>
            <div data-locale-panel="rw"><label>Kinyarwanda title<input name="title_rw" maxlength="160"></label>
              <label>Kinyarwanda description<textarea name="description_rw" maxlength="1000"></textarea></label></div>
            <div data-locale-panel="en" hidden><label>English title<input name="title_en" maxlength="160"></label>
              <label>English description<textarea name="description_en" maxlength="1000"></textarea></label></div>
            <div data-locale-panel="fr" hidden><label>Français title<input name="title_fr" maxlength="160"></label>
              <label>Français description<textarea name="description_fr" maxlength="1000"></textarea></label></div>
          </details>
          <label><input name="mutually_exclusive" type="checkbox"> Outcomes are mutually exclusive</label>
          <button>Create event</button></form>
        <h2>New market</h2><form id="newmarket">
          <select name="category"><option>Economy</option><option>Sports</option><option>Weather &amp; farming</option><option>Tech &amp; business</option></select>
          <select name="event_id"><option value="">Standalone market</option>
            ${events.map((event) => `<option value="${event.id}">${esc(event.title)}</option>`).join("")}
          </select>
          <input name="title" placeholder="Yes/no question" required minlength="10">
          <textarea name="rules" placeholder="Exact Yes condition and RWF 100 / RWF 50 void payout" required minlength="20"></textarea>
          <details><summary>Translations (RW / EN / FR)</summary>
            <div class="locale-tab-list" role="tablist" aria-label="Market language">
              <button type="button" role="tab" data-locale-tab="rw" aria-selected="true">Kinyarwanda</button>
              <button type="button" role="tab" data-locale-tab="en" aria-selected="false">English</button>
              <button type="button" role="tab" data-locale-tab="fr" aria-selected="false">Français</button>
            </div>
            <div data-locale-panel="rw"><label>Kinyarwanda title<input name="title_rw" maxlength="160"></label>
              <label>Kinyarwanda settlement rules<textarea name="rules_rw" maxlength="2000"></textarea></label></div>
            <div data-locale-panel="en" hidden><label>English title<input name="title_en" maxlength="160"></label>
              <label>English settlement rules<textarea name="rules_en" maxlength="2000"></textarea></label></div>
            <div data-locale-panel="fr" hidden><label>Français title<input name="title_fr" maxlength="160"></label>
              <label>Français settlement rules<textarea name="rules_fr" maxlength="2000"></textarea></label></div>
          </details>
          <input name="source" placeholder="Official source" required>
          <label>Expected publication<input name="expected_publication_at" type="datetime-local"></label>
          <label>Latest determination date<input name="latest_determination_at" type="datetime-local"></label>
          <label>Closes<input name="closes_at" type="datetime-local" required></label>
          <button class="primary">Create draft</button></form></div>` : ""}
      ${admin ? `<h2>Liquidity bot</h2><div class="card">
        <p>Play-money only · global switch is <b>${liquidity.enabled ? "ON" : "OFF"}</b> · bankroll ${rwf(liquidity.balance)}</p>
        ${liquidity.markets.map((m) => `<p>${esc(m.title)} · worst-case loss ${rwf(m.loss_used)} · remaining headroom ${rwf(m.remaining_headroom)}</p>`).join("")}
        <button id="maker-switch" class="${liquidity.enabled ? "" : "primary"}">${liquidity.enabled ? "Kill switch: stop quotes" : "Enable configured quotes"}</button>
        <form id="maker-config">
          <label>Market<select name="market_id" required>${markets.filter((m) => m.status === "open")
            .map((m) => `<option value="${m.id}">${esc(m.title)}</option>`).join("")}</select></label>
          <label>Fair Yes price<input name="fair_price" type="number" min="2" max="98" value="50" required></label>
          <label>Total spread<input name="spread" type="number" min="2" max="98" value="10" required></label>
          <label>Size per side<input name="size" type="number" min="1" max="10000" value="5" required></label>
          <label>Inventory cap per side<input name="inventory_cap" type="number" min="1" max="100000" value="100" required></label>
          <label>Maximum worst-case loss (RWF)<input name="max_loss" type="number" min="1" value="10000" required></label>
          <p class="mute">Risk is net cash spent less returns and guaranteed contract value, plus open-order risk reserves.</p>
          <button>Save market limits</button>
        </form></div>` : ""}
      <p><button id="logout">Sign out</button></p>
    </div></div>`;

  setupLocaleTabs();
  $("#money").onsubmit = (e) => {
    e.preventDefault();
    const kind = e.submitter.value;
    const amount = +new FormData(e.target).get("amount");
    act(() => api("/" + kind, { amount }), (r) => `Payment ${r.status}`);
  };
  onSubmit("#kyc", (f) => act(() => api("/kyc", f), (r) => `ID ${r.status}`));
  onSubmit("#limit", (f) => act(() => api("/limits/deposit", { amount: +f.amount }), "Limit lowered"));
  onSubmit("#exclude", (f) => confirm(`Block trading for ${f.days} days? You cannot undo this.`) && act(() => api("/limits/exclude", { days: +f.days }), "Trading blocked"));
  onSubmit("#newmarket", (f) => act(() => api("/admin/markets", {
    ...f, event_id: f.event_id ? Number(f.event_id) : null,
    closes_at: new Date(f.closes_at).getTime() / 1000,
    expected_publication_at: f.expected_publication_at
      ? new Date(f.expected_publication_at).getTime() / 1000 : null,
    latest_determination_at: f.latest_determination_at
      ? new Date(f.latest_determination_at).getTime() / 1000 : null,
  }), "Draft created; open it from the lifecycle queue to schedule"));
  onSubmit("#newevent", (f) => act(() => api("/admin/events", {
    ...f, mutually_exclusive: f.mutually_exclusive === "on",
  }), "Event created"));
  onSubmit("#maker-config", (f) => act(() => api("/admin/liquidity/markets", {
    market_id: +f.market_id, fair_price: +f.fair_price, spread: +f.spread,
    size: +f.size, inventory_cap: +f.inventory_cap, max_loss: +f.max_loss,
  }), "Liquidity settings saved"));
  if ($("#maker-switch")) $("#maker-switch").onclick = () => act(
    () => api("/admin/liquidity/kill", { enabled: !liquidity.enabled }),
    liquidity.enabled ? "Liquidity bot stopped" : "Liquidity bot enabled");
  document.querySelectorAll("[data-cashout]").forEach((b) => (b.onclick = async () => {
    const [marketId, side] = b.dataset.cashout.split(":");
    const qty = Number(b.dataset.qty);
    try {
      const quote = await api("/quote/cashout", { market_id: +marketId, side, qty });
      if (!quote.contracts) return toast("No immediate buyers are available to cash out.");
      const message = `Cash out ${quote.contracts} ${side.toUpperCase()} contracts for about ${rwf(quote.receive)}?`;
      if (confirm(message)) act(
        () => api("/positions/cashout", { market_id: +marketId, side, qty: quote.contracts }),
        (result) => `Received ${rwf(result.receive)} for ${result.contracts} contracts`);
    } catch (e) { toast(e.message); }
  }));
  document.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = () => act(() => api(`/orders/${b.dataset.cancel}`, undefined, "DELETE"), "Order cancelled")));
  document.querySelectorAll("[data-refresh]").forEach((b) => (b.onclick = () => act(() => api(`/payments/${b.dataset.refresh}/refresh`, undefined, "POST"), (r) => `Payment ${r.status}`)));
  document.querySelectorAll("[data-kyc]").forEach((b) => (b.onclick = () => act(() => api(`/admin/kyc/${b.dataset.kyc}`, undefined, "POST"), "Done")));
  if ($("#reconcile")) $("#reconcile").onclick = () => act(() => api("/admin/reconcile", undefined, "POST"), "Checked");
  $("#logout").onclick = () => act(async () => { await api("/logout", undefined, "POST"); location.hash = "#/"; });
}

async function render() {
  cfg = cfg || (await api("/config"));
  me = await api("/me").catch(() => null);
  const logo = $("#brand-logo");
  if (logo) {
    logo.src = cfg.brand.logo.light;
    logo.alt = cfg.brand.name;
  }
  document.documentElement.lang = cfg.brand.default_locale;
  document.title = `${cfg.brand.name} · Markets`;
  document.querySelector(".logo").setAttribute("aria-label", cfg.brand.name);
  $("#banner").textContent = cfg.mode === "play" ? "Play money. Nothing here has cash value." : `Licence ${cfg.licence}`;
  $("#nav").innerHTML = `<a href="#/">Markets</a>` + (me ? `<a href="#/account">${rwf(me.available)}</a>` : `<a href="#/login">Sign in</a>`);
  const [, page, id] = location.hash.split("/");
  if (page === "m") await market(id);
  else if (page === "account") await account();
  else if (page === "login") auth();
  else await home();
}

window.onhashchange = () => { window.scrollTo(0, 0); render().catch((e) => toast(e.message)); };
render().catch((e) => toast(e.message));
