/* scm-sim: buyer mockup, V1. Plain JavaScript, no build step. All data is invented. */
(function () {
  'use strict';
  const M = window.MOCK;
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const SUP = Object.fromEntries(M.suppliers.map((s) => [s.id, s]));
  const BUY = Object.fromEntries(M.buyers.map((b) => [b.id, b]));
  const PART = Object.fromEntries(M.parts.map((p) => [p.pn, p]));
  const RATE = M.meta.assumptions.lineHourCost;
  const CARRY = M.meta.assumptions.carryingRate;
  const ASOF = M.meta.asOf;

  /* ---------- dates and numbers ---------- */
  const DAY = 86400000;
  const T = (s) => Date.parse(s + 'T00:00:00Z');
  const diff = (a, b) => Math.round((T(a) - T(b)) / DAY);
  const addD = (s, n) => new Date(T(s) + n * DAY).toISOString().slice(0, 10);
  const fmtD = (s) => (s ? new Date(T(s)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'none');
  const fmtDs = (s) => (s ? new Date(T(s)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'none');
  const money = (n) => {
    n = Math.round(n);
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e4) return '$' + Math.round(n / 1e3) + 'k';
    return '$' + n.toLocaleString('en-US');
  };
  const moneyFull = (n) => '$' + Math.round(n).toLocaleString('en-US');
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '0%');
  const sum = (arr, f) => arr.reduce((t, x) => t + f(x), 0);

  /* ---------- session state (this tab only) ---------- */
  const KEY = 'scm-sim-v1';
  let S = {
    view: 'team', fixFormat: false, dup: {}, tags: {}, notes: {}, done: {}, watch: {},
    rfq: { sent: false, offset: 0 }, rankBy: 'stop', clsF: 'all', causeF: 'all', patTab: 'supplier',
  };
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) S = Object.assign(S, JSON.parse(raw));
  } catch (e) { /* storage can be blocked. The app still works without it. */ }
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } };

  /* ---------- lines ---------- */
  const LINES = M.lines.map((l) => {
    const o = Object.assign({}, l);
    o.supplier = SUP[l.supplierId];
    o.curBuyerId = o.supplier.buyerId;
    o.late = !!l.receiptDate && diff(l.receiptDate, l.needDate) > 0;
    o.daysLate = o.late ? diff(l.receiptDate, l.needDate) : 0;
    o.latestRelease = addD(l.needDate, -l.leadDays);
    o.buyerLateBy = Math.max(0, diff(l.releaseDate, o.latestRelease));
    o.supplierLateBy = l.actualShip ? Math.max(0, diff(l.actualShip, l.promisedShip)) : 0;
    const br = o.buyerLateBy > 0, sr = o.supplierLateBy > 0;
    o.auto = br && sr ? 'Both' : br ? 'Buyer' : sr ? 'Supplier' : null;
    return o;
  });
  const LBY = Object.fromEntries(LINES.map((l) => [l.id, l]));

  const included = (l) => {
    if (!l.dq) return true;
    if (l.dq === 'format') return S.fixFormat;
    if (l.dq === 'dup') return S.dup[l.key] === l.id;
    return false;
  };
  const inView = (l) => S.view === 'team' || l.curBuyerId === S.view;
  const viewName = () => (S.view === 'team' ? 'Team lead' : BUY[S.view].name);

  function compute() {
    LINES.forEach((l) => { l.stopH = 0; l.exp = 0; l.wait = 0; l.cost = 0; });
    const inc = LINES.filter(included);
    const kit = {};
    inc.forEach((l) => { if (!l.late) kit[l.buildId] = (kit[l.buildId] || 0) + l.value; });
    inc.forEach((l) => { l.stopH = l.stopHours; l.exp = l.expedite; });
    M.builds.forEach((b) => {
      const bl = LBY[b.blocking];
      if (included(bl) && bl.daysLate > 0) bl.wait = (kit[b.id] || 0) * CARRY * bl.daysLate / 365;
    });
    inc.forEach((l) => { l.cost = l.stopH * RATE + l.exp + l.wait; });
    return inc;
  }
  let INC = compute();
  const scope = () => INC.filter(inView);

  // A late line counts against the supplier unless the only cause is our own late release.
  const supplierSideLate = (l) => l.late && l.auto !== 'Buyer';
  const causeOf = (l) => {
    if (l.auto) return { text: l.auto, kind: 'auto', label: 'Auto · ' + l.auto };
    const m = S.tags[l.id] || l.manualCause;
    if (m) return { text: m, kind: 'manual', label: 'Manual · ' + m };
    return { text: 'Unexplained', kind: 'none', label: 'Unexplained' };
  };
  const noteOf = (l) => S.notes[l.id] || l.note;
  const canSee = (l) => S.view === 'team' || l.curBuyerId === S.view;
  const stopTag = (l) => (l.stopH > 0 ? (l.cls === 'A' ? '<span class="chip good">Excusable</span>' : '<span class="chip bad">Not excusable</span>') : '');
  const clsChip = (c) => `<span class="chip">${c}</span>`;

  /* ---------- screens ---------- */
  const SCREENS = [
    ['check', 'Data check'], ['summary', 'Quarter summary'], ['late', 'Late lines'],
    ['patterns', 'Patterns'], ['next', 'Next quarter'],
  ];
  let screen = 'check';

  function renderNav() {
    $('#steps').innerHTML = SCREENS.map(([id, name], i) =>
      `<button data-go="${id}" ${id === screen ? 'aria-current="page"' : ''}><span class="n">${i + 1}</span>${name}</button>`).join('');
    const sel = $('#viewas');
    sel.innerHTML = `<option value="team">Team lead (sees all)</option>` +
      M.buyers.map((b) => `<option value="${b.id}">${b.name} (own suppliers)</option>`).join('');
    sel.value = S.view;
  }

  function render() {
    INC = compute();
    renderNav();
    const fn = { check: rCheck, summary: rSummary, late: rLate, patterns: rPatterns, next: rNext }[screen];
    $('#view').innerHTML = fn();
    save();
  }

  /* ----- 1. Data check ----- */
  function rCheck() {
    const fmt = LINES.filter((l) => l.dq === 'format');
    const open = LINES.filter((l) => l.dq === 'open');
    const unit = LINES.filter((l) => l.dq === 'unit');
    const dups = LINES.filter((l) => l.dq === 'dup');
    const keys = [...new Set(dups.map((l) => l.key))];
    const dupWait = dups.filter((l) => !S.dup[l.key]).length;
    const dupOut = dups.filter((l) => S.dup[l.key] && S.dup[l.key] !== l.id).length;
    const waiting = (S.fixFormat ? 0 : fmt.length) + dupWait;
    const excluded = open.length + unit.length + dupOut;
    const matched = INC.length;
    const fmtLate = fmt.filter((l) => l.late);
    const fmtStop = sum(fmt, (l) => l.stopHours);
    const fmtVal = sum(fmt, (l) => l.value);
    const ex = fmt.slice(0, 3).map((l) => `<code>${esc(l.pnShown)}</code> → <code>${esc(l.pn)}</code>`).join(', ');
    const biggest = fmt.slice().sort((a, b) => b.stopHours - a.stopHours)[0];
    return `
    <h1>1. Data check</h1>
    <p class="lede">Before you review the quarter, check what the sample export can and cannot tell you. Lines that do not join cleanly stay out of the ranking until they are fixed.</p>
    <div class="card">
      <dl class="kv">
        <dt>Source</dt><dd>${esc(M.meta.source)}. One source, nothing to join across systems.</dd>
        <dt>Export as of</dt><dd><strong>${fmtD(ASOF)}</strong></dd>
        <dt>Receipts covered</dt><dd>${fmtD(M.meta.periodFrom)} to ${fmtD(M.meta.periodTo)}</dd>
      </dl>
    </div>

    ${S.fixFormat ? '' : `
    <div class="callout" style="border-color:var(--brand)">
      <strong class="big">Decision needed: approve or reject one fix</strong>
      <p><strong>Part numbers written two ways.</strong> ${ex}. The PO has the short form, the item master has the long form.</p>
      <p>It touches <strong>${fmt.length} lines</strong> worth ${money(fmtVal)}. ${fmtLate.length} of them are late and they hold <strong>${fmtStop} line stop hours</strong>. The largest is <strong>${esc(biggest.desc)}</strong> (lead time ${biggest.leadDays} days).</p>
      <p><strong>Approve:</strong> the ${fmt.length} lines join on the item master and enter the review. <strong>Reject:</strong> they stay out, and so do their hours.</p>
      <div class="row"><button class="btn primary" data-act="fixFormat">Approve this fix</button></div>
    </div>`}

    <h2>What the check found</h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Issue</th><th class="num">Lines</th><th>Proposed fix</th><th>Status</th></tr></thead>
      <tbody>
        <tr><td><strong>Part number written two ways</strong><div class="muted">${ex}</div></td><td class="num">${fmt.length}</td>
          <td>Match them on the item master. Applied only after your yes.</td>
          <td>${S.fixFormat ? `<span class="chip good">Approved</span> <button class="btn" data-act="undoFormat">Undo</button>` : '<span class="chip warn">Waiting for your decision</span>'}</td></tr>
        <tr><td><strong>Receipt date missing</strong><div class="muted">${open.map((l) => l.id).join(', ')}</div></td><td class="num">${open.length}</td>
          <td>No fix. The line is still open. It is not counted late and not counted on time.</td><td><span class="chip">Open, left out</span></td></tr>
        <tr><td><strong>Same line key twice</strong><div class="muted">${keys.length} keys, ${dups.length} rows</div></td><td class="num">${keys.length}</td>
          <td>No automatic fix. You pick the real line for each key.</td>
          <td>${dupWait ? `<span class="chip warn">${keys.filter((k) => !S.dup[k]).length} of ${keys.length} waiting</span>` : '<span class="chip good">All picked</span>'}</td></tr>
        <tr><td><strong>Quantity unit differs</strong><div class="muted">${unit.map((l) => l.id).join(', ')}</div></td><td class="num">${unit.length}</td>
          <td>No fix. The PO says each, the receipt says box of 12. Flagged, not summed, not converted.</td><td><span class="chip">Left out</span></td></tr>
      </tbody>
    </table></div>

    <h2>Pick the real line for each repeated key</h2>
    <div class="grid cols3">
      ${keys.map((k) => {
        const rows = dups.filter((l) => l.key === k);
        return `<div class="card"><strong>Key ${esc(k)}</strong>
          ${rows.map((l) => `<div class="list-item"><div class="grow"><div class="t">${esc(l.id)} · ${esc(l.desc)}</div>
            <div class="why">${esc(l.supplier.name)} · qty ${l.qty} · ${money(l.value)}</div></div>
            <button class="btn ${S.dup[k] === l.id ? 'primary' : ''}" data-act="pickDup" data-key="${esc(k)}" data-id="${l.id}" aria-pressed="${S.dup[k] === l.id}">${S.dup[k] === l.id ? 'Kept' : 'Keep this'}</button></div>`).join('')}
        </div>`;
      }).join('')}
    </div>

    <h2>Counts</h2>
    <div class="card">
      <p><strong>${LINES.length}</strong> lines in = <strong>${matched}</strong> in the review + <strong>${waiting}</strong> waiting for a fix + <strong>${excluded}</strong> left out with no automatic fix.
      ${matched + waiting + excluded === LINES.length ? '<span class="ok">Reconciled.</span>' : '<span class="bad-t">Does not add up.</span>'}</p>
      <p class="muted">The check covers the whole export, whichever buyer you view as.</p>
    </div>
    <div class="row end" style="margin-top:12px"><button class="btn primary" data-go="summary">Next: Quarter summary</button></div>`;
  }

  /* ----- 2. Quarter summary ----- */
  function rSummary() {
    const sc = scope();
    const late = sc.filter((l) => l.late);
    const spend = sum(sc, (l) => l.value);
    const lateVal = sum(late, (l) => l.value);
    const H = sum(sc, (l) => l.stopH);
    const stopC = H * RATE, exp = sum(sc, (l) => l.exp), wait = sum(sc, (l) => l.wait);
    const total = stopC + exp + wait;
    const stops = sc.filter((l) => l.stopH > 0);
    const notEx = stops.filter((l) => l.cls !== 'A');
    const notExH = sum(notEx, (l) => l.stopH);
    const top = stops.slice().sort((a, b) => b.stopH - a.stopH)[0];
    const topC = stops.filter((l) => l.cls === 'C').sort((a, b) => b.stopH - a.stopH)[0];
    const waitingLines = LINES.length - INC.length;
    const parts3 = [['Line stop', stopC, '#7aa2e3', `${H} h × ${moneyFull(RATE)}`], ['Expedite', exp, '#e0a458', 'Freight, overtime, premium'], ['Waiting kits', wait, '#8fbf9f', `Kit value × ${Math.round(CARRY * 100)}% × days late ÷ 365`]];
    const cls = ['A', 'B', 'C'].map((c) => {
      const x = sc.filter((l) => l.cls === c), lt = x.filter((l) => l.late);
      return { c, n: x.length, sp: sum(x, (l) => l.value), lt: lt.length, lv: sum(lt, (l) => l.value), h: sum(x, (l) => l.stopH) };
    });
    return `
    <h1>2. Quarter summary</h1>
    <p class="lede">${fmtD(M.meta.periodFrom)} to ${fmtD(M.meta.periodTo)}. Viewing as <strong>${esc(viewName())}</strong>.
    ${waitingLines ? `<span class="muted">${waitingLines} lines are not in these numbers yet (see Data check).</span>` : ''}</p>
    <div class="grid tiles">
      <div class="card tile"><div class="l">PO lines</div><div class="v">${sc.length}</div><div class="s">${new Set(sc.map((l) => l.supplierId)).size} suppliers</div></div>
      <div class="card tile"><div class="l">Spend</div><div class="v">${money(spend)}</div><div class="s">Bought this quarter, not stock on hand</div></div>
      <div class="card tile"><div class="l">Late lines</div><div class="v">${late.length}</div><div class="s">${pct(late.length, sc.length)} of lines · ${money(lateVal)} of value</div></div>
      <div class="card tile"><div class="l">Line stop hours</div><div class="v">${H} h</div><div class="s">${stops.length} stops</div></div>
      <div class="card tile"><div class="l">Cost of the misses</div><div class="v">${money(total)}</div><div class="s">${pct(total, spend)} of spend</div></div>
    </div>

    <div class="grid cols2" style="margin-top:12px">
      <div class="card">
        <h3 style="margin-top:0">What the misses cost</h3>
        <div class="stack" role="img" aria-label="Split of the cost">${parts3.map((p) => `<i style="width:${total ? (100 * p[1]) / total : 0}%;background:${p[2]}"></i>`).join('')}</div>
        <table style="margin-top:8px"><tbody>
        ${parts3.map((p) => `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${p[2]};margin-right:6px"></span>${p[0]}<div class="muted">${p[3]}</div></td><td class="num">${money(p[1])}</td><td class="num">${pct(p[1], total)}</td></tr>`).join('')}
        <tr><td><strong>Total</strong></td><td class="num"><strong>${money(total)}</strong></td><td></td></tr>
        </tbody></table>
        <p class="muted">Not counted: customer penalties, lost sales, late machine shipments. They can be larger.</p>
      </div>
      <div class="card">
        <h3 style="margin-top:0">Inputs (assumptions)</h3>
        <table><tbody>
          <tr><td>Cost per line stop hour</td><td class="num">${moneyFull(RATE)}</td></tr>
          <tr><td>Carrying rate</td><td class="num">${Math.round(CARRY * 100)}% a year</td></tr>
        </tbody></table>
        <p class="muted">The line hour cost is a placeholder with no benchmark. The carrying rate has no source yet. Tell us the real values in the feedback space. Line stop hours and expedite cost stay separate on every ranking.</p>
      </div>
    </div>

    <div class="callout">
      <strong class="big">Where the line stops came from</strong>
      <p>${stops.length ? `<strong>${notEx.length} of ${stops.length}</strong> stops, ${notExH} of ${H} hours (${pct(notExH, H)}), were held up by a <strong>class B or C part</strong>. A line that waits for a class A part is excusable. A line that waits for a class C part is not.` : 'No stops in this view.'}</p>
      ${top ? `<p class="muted">Longest stop: ${top.stopH} h, ${esc(top.desc)} (class ${top.cls}). ${topC ? `Longest class C stop: ${topC.stopH} h, ${esc(topC.desc)}, a part worth ${money(topC.value)}.` : ''}</p>` : ''}
    </div>

    <h2>By value class</h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Class</th><th class="num">Lines</th><th class="num">Spend</th><th class="num">Late lines</th><th class="num">Late %</th><th class="num">Late value</th><th class="num">Stop hours</th></tr></thead>
      <tbody>${cls.map((r) => `<tr><td>${clsChip(r.c)}</td><td class="num">${r.n}</td><td class="num">${money(r.sp)}</td><td class="num">${r.lt}</td><td class="num">${pct(r.lt, r.n)}</td><td class="num">${money(r.lv)}</td><td class="num">${r.h}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="muted">Class is set by line value. A is the top group of lines, about 65% of spend. Each build needs a kit of A, B and C parts. The build stops if any one is missing.</p>
    <div class="row end" style="margin-top:12px"><button class="btn" data-go="check">Back</button><button class="btn primary" data-go="late">Next: Late lines</button></div>`;
  }

  /* ----- 3. Late lines ----- */
  const TAGS = ['Quality hold', 'Demand change', 'Design change', 'Supplier capacity', 'Other'];

  function rLate() {
    let ls = scope().filter((l) => l.late);
    if (S.clsF !== 'all') ls = ls.filter((l) => l.cls === S.clsF);
    if (S.causeF !== 'all') {
      ls = ls.filter((l) => {
        const c = causeOf(l);
        return S.causeF === 'Manual' ? c.kind === 'manual' : c.text === S.causeF;
      });
    }
    ls.sort((a, b) => (S.rankBy === 'stop' ? (b.stopH - a.stopH || b.exp - a.exp) : (b.exp - a.exp || b.stopH - a.stopH)) || b.daysLate - a.daysLate);
    const seg = (key, val, label) => `<button data-act="set" data-k="${key}" data-v="${val}" aria-pressed="${S[key] === val}">${label}</button>`;
    return `
    <h1>3. Late lines</h1>
    <p class="lede">A line is late if the receipt came after the need date. Viewing as <strong>${esc(viewName())}</strong>. Select a line to see why and to record a cause or a note.</p>
    <div class="row" style="margin:10px 0">
      <span class="muted">Rank by</span>
      <span class="seg">${seg('rankBy', 'stop', 'Line stop hours')}${seg('rankBy', 'exp', 'Expedite cost')}</span>
      <span class="muted">Class</span>
      <span class="seg">${['all', 'A', 'B', 'C'].map((c) => seg('clsF', c, c === 'all' ? 'All' : c)).join('')}</span>
      <label class="row" style="gap:6px"><span class="muted">Cause</span>
        <select data-act="causeF">${['all', 'Buyer', 'Supplier', 'Both', 'Manual', 'Unexplained'].map((c) => `<option value="${c}" ${S.causeF === c ? 'selected' : ''}>${c === 'all' ? 'All' : c}</option>`).join('')}</select></label>
      <span class="sp"></span><span class="muted">${ls.length} lines</span>
    </div>
    <div class="tablewrap"><table>
      <thead><tr><th>Line</th><th>Part and supplier</th><th>Class</th><th class="num">Days late</th><th class="num">Stop h</th><th class="num">Expedite</th><th>Cause</th><th></th></tr></thead>
      <tbody>${ls.map((l) => {
        const c = causeOf(l);
        const cc = c.kind === 'none' ? 'warn' : '';
        return `<tr class="click" tabindex="0" data-act="openLine" data-id="${l.id}">
          <td>${l.id}</td>
          <td><strong>${esc(l.desc)}</strong><div class="muted">${esc(l.supplier.name)} · ${esc(l.family)}</div></td>
          <td>${clsChip(l.cls)}</td><td class="num">${l.daysLate}</td>
          <td class="num">${l.stopH ? l.stopH + ' ' : '0'}${stopTag(l)}</td><td class="num">${l.exp ? moneyFull(l.exp) : '0'}</td>
          <td><span class="chip ${cc}">${esc(c.label)}</span></td><td>${noteOf(l) ? '<span title="Has a note">📝</span>' : ''}</td></tr>`;
      }).join('') || '<tr><td colspan="8" class="muted">No lines match.</td></tr>'}</tbody>
    </table></div>
    <div class="row end" style="margin-top:12px"><button class="btn" data-go="summary">Back</button><button class="btn primary" data-go="patterns">Next: Patterns</button></div>`;
  }

  function lineDialog(l) {
    const c = causeOf(l);
    const supLines = LINES.filter((x) => x.supplierId === l.supplierId && noteOf(x) && included(x) && x.id !== l.id);
    const n = noteOf(l);
    const isDesign = (S.tags[l.id] || '') === 'Design change' || (n && /revision/i.test(n.text));
    const buyerRuleTxt = l.buyerLateBy ? `Released ${l.buyerLateBy} days after the latest release date (${fmtDs(l.latestRelease)}). <span class="chip">Buyer</span>` : `Released on time (latest release was ${fmtDs(l.latestRelease)}).`;
    const supRuleTxt = l.supplierLateBy ? `Shipped ${l.supplierLateBy} days after the promised date. <span class="chip">Supplier</span>` : 'Shipped on the promised date.';
    return `
    <div class="dlg-h"><h2 id="dlg-title">${l.id} · ${esc(l.desc)}</h2>${clsChip(l.cls)}<button class="btn" data-act="close">Close</button></div>
    <div class="dlg-b">
      <dl class="kv">
        <dt>Supplier</dt><dd>${esc(l.supplier.name)} · assigned to ${esc(BUY[l.curBuyerId].name)}${l.supplier.prevBuyerId ? ` (was ${esc(BUY[l.supplier.prevBuyerId].name)})` : ''}</dd>
        <dt>Part</dt><dd>${esc(l.pn)} · ${esc(l.family)}</dd>
        <dt>Build (kit)</dt><dd>${esc(l.buildId)}, kit date ${fmtD(l.needDate)}</dd>
        <dt>Order</dt><dd>PO ${esc(l.po)} · ${l.qty} × ${moneyFull(l.unit)} = ${moneyFull(l.value)} · ${esc(l.poType)}</dd>
        <dt>Need date</dt><dd>${fmtD(l.needDate)} (lead time ${l.leadDays} days)</dd>
        <dt>PO release</dt><dd>${fmtD(l.releaseDate)}. ${buyerRuleTxt}</dd>
        <dt>Supplier ship</dt><dd>Promised ${fmtD(l.promisedShip)}, actual ${fmtD(l.actualShip)}. ${supRuleTxt}</dd>
        <dt>Receipt</dt><dd>${fmtD(l.receiptDate)} · <strong>${l.daysLate} days late</strong></dd>
        <dt>Impact</dt><dd>${l.stopH} line stop hours ${stopTag(l)} · expedite ${moneyFull(l.exp)}${l.wait ? ` · waiting kit ${moneyFull(l.wait)}` : ''}</dd>
        <dt>Cause</dt><dd><span class="chip ${c.kind === 'none' ? 'warn' : ''}">${esc(c.label)}</span></dd>
      </dl>
      ${c.kind === 'auto' ? '<p class="muted">The cause comes from the dates. You can still add a note.</p>' : `
      <h3>Record the cause</h3>
      <div class="row">${TAGS.map((t) => `<button class="btn ${c.text === t ? 'primary' : ''}" data-act="tag" data-id="${l.id}" data-tag="${t}">${t}</button>`).join('')}</div>`}
      <h3>Note</h3>
      ${n ? `<div class="note-box"><div>${esc(n.text)}</div><div class="muted">${esc(BUY[n.by] ? BUY[n.by].name : n.by)} · ${fmtD(n.date)}</div></div>` : '<p class="muted">No note on this line.</p>'}
      <textarea id="note-text" placeholder="Add a short note. It comes back when you open this supplier or part again." aria-label="Note"></textarea>
      <div class="row end" style="margin-top:8px"><button class="btn primary" data-act="saveNote" data-id="${l.id}">Save note</button></div>
      ${supLines.length ? `<h3>Other notes on ${esc(l.supplier.name)}</h3>${supLines.slice(0, 4).map((x) => `<div class="note-box"><div>${esc(noteOf(x).text)}</div><div class="muted">${x.id} · ${esc(BUY[noteOf(x).by] ? BUY[noteOf(x).by].name : '')} · ${fmtD(noteOf(x).date)}</div></div>`).join('')}` : ''}
      ${isDesign ? `<h3>Approach</h3><div class="list-item"><div class="grow"><div class="t">Draft a notice to affected suppliers</div><div class="why">A drawing revision was issued after the PO.</div></div><span class="chip agent">Agent drafts, human decides</span><button class="btn" data-act="approach" data-item="line:${l.id}" data-ap="notice">Open draft</button></div>` : ''}
    </div>`;
  }

  /* ----- 4. Patterns ----- */
  function groupBy(arr, f) { const m = new Map(); arr.forEach((x) => { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return m; }

  function rPatterns() {
    const sc = scope();
    const tabs = [['supplier', 'Supplier'], ['family', 'Part family'], ['cause', 'Cause'], ['class', 'Class']];
    const key = { supplier: (l) => l.supplier.name, family: (l) => l.family, class: (l) => 'Class ' + l.cls, cause: (l) => (l.late ? causeOf(l).text : null) }[S.patTab];
    let rows;
    const sup = S.patTab === 'supplier';
    if (S.patTab === 'cause') {
      const g = groupBy(sc.filter((l) => l.late), key);
      rows = [...g].map(([k, a]) => ({ k, n: a.length, late: a.length, h: sum(a, (l) => l.stopH), c: sum(a, (l) => l.cost) }));
      rows.sort((a, b) => b.late - a.late);
    } else {
      const g = groupBy(sc, key);
      const f = sup ? supplierSideLate : (l) => l.late;
      rows = [...g].map(([k, a]) => ({ k, n: a.length, late: a.filter(f).length, own: a.filter((l) => l.late && l.auto === 'Buyer').length, h: sum(a, (l) => l.stopH), c: sum(a, (l) => l.cost) }));
      if (sup) rows = rows.filter((r) => r.n >= 5);
      rows.sort((a, b) => (S.patTab === 'class' ? a.k.localeCompare(b.k) : b.late / b.n - a.late / a.n || b.late - a.late));
      if (sup) rows = rows.slice(0, 12);
    }
    const maxv = Math.max(1, ...rows.map((r) => (S.patTab === 'cause' ? r.late : r.late / r.n)));
    const note = patternNote(sc);
    const stops = sc.filter((l) => l.stopH > 0).sort((a, b) => b.stopH - a.stopH).slice(0, 10);
    return `
    <h1>4. Patterns</h1>
    <p class="lede">Cuts of the late lines. Viewing as <strong>${esc(viewName())}</strong>.</p>
    <div class="row" style="margin:10px 0"><span class="seg">${tabs.map(([id, n]) => `<button data-act="set" data-k="patTab" data-v="${id}" aria-pressed="${S.patTab === id}">${n}</button>`).join('')}</span></div>
    ${note}
    <div class="tablewrap"><table>
      <thead><tr><th>${tabs.find((t) => t[0] === S.patTab)[1]}</th>${S.patTab === 'cause' ? '' : '<th class="num">Lines</th>'}<th class="num">${sup ? 'Late, supplier side' : 'Late'}</th>${S.patTab === 'cause' ? '' : `<th class="num">${sup ? 'Share' : 'Late %'}</th>`}<th style="width:22%"></th><th class="num">Stop h</th><th class="num">Cost</th></tr></thead>
      <tbody>${rows.map((r) => {
        const v = S.patTab === 'cause' ? r.late : r.late / r.n;
        return `<tr><td>${esc(r.k)}</td>${S.patTab === 'cause' ? '' : `<td class="num">${r.n}</td>`}<td class="num">${r.late}</td>${S.patTab === 'cause' ? '' : `<td class="num">${pct(r.late, r.n)}</td>`}
          <td><div class="bar ${v === maxv ? 'bad' : ''}"><i style="width:${(100 * v) / maxv}%"></i></div></td><td class="num">${r.h}</td><td class="num">${money(r.c)}</td></tr>`;
      }).join('') || '<tr><td colspan="7" class="muted">No data.</td></tr>'}</tbody>
    </table></div>

    <h2>Top ten delays by line stop hours</h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Line</th><th>Part and supplier</th><th>Class</th><th class="num">Days late</th><th class="num">Stop h</th><th>Cause</th><th></th></tr></thead>
      <tbody>${stops.map((l) => `<tr class="click" tabindex="0" data-act="openLine" data-id="${l.id}"><td>${l.id}</td>
        <td><strong>${esc(l.desc)}</strong><div class="muted">${esc(l.supplier.name)}</div></td><td>${clsChip(l.cls)}</td><td class="num">${l.daysLate}</td>
        <td class="num">${l.stopH}</td><td><span class="chip ${causeOf(l).kind === 'none' ? 'warn' : ''}">${esc(causeOf(l).label)}</span></td><td>${stopTag(l)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No stops.</td></tr>'}</tbody>
    </table></div>
    <div class="row end" style="margin-top:12px"><button class="btn" data-go="late">Back</button><button class="btn primary" data-go="next">Next: Next quarter</button></div>`;
  }

  function patternNote(sc) {
    if (S.patTab === 'supplier') {
      const g = [...groupBy(sc, (l) => l.supplier.name)].filter(([, a]) => a.length >= 5)
        .map(([k, a]) => [k, a.length, a.filter(supplierSideLate).length]).sort((a, b) => b[2] / b[1] - a[2] / a[1])[0];
      return g ? `<div class="note-box warn"><strong>${esc(g[0])}</strong> is late on ${g[2]} of ${g[1]} lines (${pct(g[2], g[1])}), not counting lines we released late.</div>` : '';
    }
    if (S.patTab === 'family' || S.patTab === 'cause') {
      const bl = sc.filter((l) => l.late && (l.auto === 'Buyer' || l.auto === 'Both'));
      const fam = [...groupBy(bl, (l) => l.family)].sort((a, b) => b[1].length - a[1].length)[0];
      if (!fam) return '';
      const total = sc.filter((l) => l.late && l.family === fam[0]).length;
      const byB = [...groupBy(fam[1], (l) => l.buyerId)].sort((a, b) => b[1].length - a[1].length)[0];
      return `<div class="note-box warn"><strong>${esc(fam[0])}</strong>: ${fam[1].length} of ${total} late lines were released after the latest release date. ${byB[1].length} of them were placed by ${esc(BUY[byB[0]].name)}.</div>`;
    }
    const notEx = sc.filter((l) => l.stopH > 0 && l.cls !== 'A');
    const all = sc.filter((l) => l.stopH > 0);
    return `<div class="note-box warn">Class A lines are ${pct(sc.filter((l) => l.late && l.cls === 'A').length, sc.filter((l) => l.late).length)} of late lines, but ${pct(notEx.length, all.length)} of line stops came from class B or C parts.</div>`;
  }

  /* ----- 5. Next quarter ----- */
  function lateRateBySupplier() {
    const g = groupBy(INC, (l) => l.supplierId);
    const out = {};
    g.forEach((a, k) => { out[k] = { n: a.length, late: a.filter(supplierSideLate).length }; });
    return out;
  }

  function nextData() {
    const rate = lateRateBySupplier();
    const repeat = new Set(Object.keys(rate).filter((k) => rate[k].n >= 5 && rate[k].late / rate[k].n >= 0.6));
    const lates = INC.filter((l) => l.late);
    const fam = groupBy(lates, (l) => l.family);
    const buyerFam = new Set();
    fam.forEach((a, f) => { const b = a.filter((l) => l.auto === 'Buyer' || l.auto === 'Both').length; if (b >= 6 && b / a.length >= 0.5) buyerFam.add(f); });
    const lateParts = new Set(lates.map((l) => l.pn));
    const noteParts = new Set(LINES.filter((l) => noteOf(l) && /revision/i.test(noteOf(l).text)).map((l) => l.pn));
    const usedParts = new Set(INC.map((l) => l.pn));
    const planned = M.planned.filter((p) => S.view === 'team' || SUP[p.supplierId].buyerId === S.view);
    const review = [], act = [], auto = [], rest = [];
    const revBy = {};
    planned.forEach((p) => {
      const stable = usedParts.has(p.pn) && !lateParts.has(p.pn) && !noteParts.has(p.pn);
      p.stable = stable;
      const days = diff(p.releaseBy, ASOF);
      if (repeat.has(p.supplierId)) { (revBy[p.supplierId] = revBy[p.supplierId] || []).push(p); }
      else if (days <= 14 || buyerFam.has(p.family)) {
        p.why = days < 0 ? `Release-by date passed ${-days} days before the export` : days <= 14 ? `Release by ${fmtDs(p.releaseBy)}, ${days} days after the export date` : '';
        if (buyerFam.has(p.family)) p.why += (p.why ? '. ' : '') + `${p.family}: last quarter many lines were released after the latest release date`;
        act.push(p);
      } else if (stable && p.cls === 'C') {
        p.why = 'On time on every line last quarter, no change after the PO, class C';
        auto.push(p);
      } else rest.push(p);
    });
    Object.keys(revBy).forEach((sid) => review.push({ id: 'rev:' + sid, supplierId: sid, lines: revBy[sid], rate: rate[sid] }));
    return { review, act, auto, rest, buyerFam };
  }

  const doneChips = (itemId) => Object.keys(S.done).filter((k) => k.startsWith(itemId + '|')).map((k) => `<span class="chip good">✓ ${esc(S.done[k].title)} (simulated)</span>`).join(' ');

  function rNext() {
    const d = nextData();
    const poRow = (p) => `<div class="list-item"><div class="grow">
        <div class="t">${esc(p.desc)} <span class="muted">${esc(p.pn)}</span></div>
        <div class="why">${esc(SUP[p.supplierId].name)} · qty ${p.qty} · ${esc(p.poType)} · release by <strong>${fmtDs(p.releaseBy)}</strong> · need ${fmtDs(p.needDate)}</div>
        <div class="why">${esc(p.why)}</div><div>${doneChips('po:' + p.id)}</div></div>
        <div>${clsChip(p.cls)}</div><button class="btn" data-act="item" data-item="po:${p.id}">Approaches</button></div>`;
    const revRow = (r) => {
      const names = [...new Set(r.lines.map((p) => p.desc))];
      return `<div class="list-item"><div class="grow">
        <div class="t">${esc(SUP[r.supplierId].name)}</div>
        <div class="why">Late on ${r.rate.late} of ${r.rate.n} lines last quarter (${pct(r.rate.late, r.rate.n)}), not counting lines we released late. ${r.lines.length} planned lines: ${esc(names.slice(0, 3).join(', '))}${names.length > 3 ? ' and more' : ''}.</div>
        <div>${doneChips(r.id)}</div></div><button class="btn" data-act="item" data-item="${r.id}">Approaches</button></div>`;
    };
    return `
    <h1>5. Next quarter</h1>
    <p class="lede">${fmtD(M.meta.nextFrom)} to ${fmtD(M.meta.nextTo)}. Planned lines with a release-by date in the quarter (need date minus lead time). Last quarter's misses cannot be fixed, so every action here applies to upcoming parts. Viewing as <strong>${esc(viewName())}</strong>.</p>
    <div class="grid cols3">
      <section class="card"><h2 style="margin-top:0">Act first <span class="chip">${d.act.length}</span></h2>
        ${d.act.map(poRow).join('') || '<p class="muted">Nothing here.</p>'}</section>
      <section class="card"><h2 style="margin-top:0">Review or replace <span class="chip">${d.review.length}</span></h2>
        ${d.review.map(revRow).join('') || '<p class="muted">Nothing here.</p>'}</section>
      <section class="card"><h2 style="margin-top:0">Safe to automate <span class="chip">${d.auto.length}</span></h2>
        <p class="muted">Many ERPs can already do this. Check if yours does.</p>
        ${d.auto.map(poRow).join('') || '<p class="muted">Nothing here.</p>'}</section>
    </div>
    <p class="muted" style="margin-top:8px">${d.rest.length} more planned lines are not flagged.</p>
    ${trackerHtml()}
    <div class="row end" style="margin-top:12px"><button class="btn" data-go="patterns">Back</button></div>`;
  }

  /* ----- approaches and drafts ----- */
  const TAGCLS = (t) => (t === 'Rule' ? 'rule' : t === 'Human' ? 'human' : 'agent');
  let dlgState = null;

  function getItem(id) {
    if (id.startsWith('po:')) { const p = M.planned.find((x) => x.id === id.slice(3)); return { id, type: 'po', p }; }
    if (id.startsWith('rev:')) { const sid = id.slice(4); const d = nextData(); const r = d.review.find((x) => x.supplierId === sid); return { id, type: 'rev', r, sup: SUP[sid] }; }
    if (id.startsWith('line:')) return { id, type: 'line', l: LBY[id.slice(5)] };
    return null;
  }

  function approachesFor(it) {
    if (it.type === 'po') {
      const d = nextData();
      const inAuto = d.auto.some((x) => x.id === it.p.id);
      if (inAuto) return [{ id: 'auto', tag: 'Rule', title: 'Release the ready PO and follow up with the supplier, after you confirm', sub: 'A fixed setting does the work. You confirm the release.' }];
      const a = [{ id: 'po', tag: 'Agent', title: 'Draft the PO, ready to confirm', sub: it.p.poType === 'BPA release' ? 'A release against the blanket purchase agreement.' : 'A standard PO.' }];
      if (d.buyerFam.has(it.p.family)) a.push({ id: 'remind', tag: 'Rule', title: `Set an earlier release reminder for ${it.p.family}`, sub: 'The reminder fires 10 days before the latest release date.' });
      return a;
    }
    if (it.type === 'rev') return [
      { id: 'chase', tag: 'Agent', title: 'Draft a chase email for the planned lines', sub: 'One email to this supplier. It says nothing about other suppliers.' },
      { id: 'rfq', tag: 'Agent drafts, human decides', title: 'Draft a supplier RFQ package for alternates', sub: 'One email per approved alternate. You send each one.' },
      { id: 'watch', tag: 'Human', title: 'Keep on the review list and note why', sub: 'No automation helps. Write down why.' },
    ];
    return [];
  }

  function openItem(id) {
    dlgState = { mode: 'list', item: id };
    showDlg();
  }

  function showDlg() {
    const dlg = $('#dlg');
    dlg.innerHTML = dlgHtml();
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }

  function itemTitle(it) {
    if (it.type === 'po') return `${it.p.desc} · ${SUP[it.p.supplierId].name}`;
    if (it.type === 'rev') return it.sup.name;
    return it.l.desc;
  }

  function dlgHtml() {
    const st = dlgState;
    if (st.mode === 'line') return lineDialog(LBY[st.id]);
    const it = getItem(st.item);
    if (st.mode === 'list') {
      const aps = approachesFor(it);
      const why = it.type === 'rev' ? `Late on ${it.r.rate.late} of ${it.r.rate.n} lines last quarter.` : it.type === 'po' ? `Release by ${fmtD(it.p.releaseBy)}.` : '';
      return `<div class="dlg-h"><h2 id="dlg-title">${esc(itemTitle(it))}</h2><button class="btn" data-act="close">Close</button></div>
      <div class="dlg-b"><p class="muted">${why} Each approach says who acts. An agent never acts alone: it drafts, and you confirm, edit or cancel.</p>
      ${aps.map((a) => `<div class="list-item"><div class="grow"><div class="t">${esc(a.title)}</div><div class="why">${esc(a.sub)}</div>
        ${S.done[it.id + '|' + a.id] ? '<span class="chip good">✓ Done (simulated)</span>' : ''}</div>
        <span class="chip ${TAGCLS(a.tag)}">${esc(a.tag)}</span><button class="btn" data-act="approach" data-item="${it.id}" data-ap="${a.id}">Open</button></div>`).join('')}</div>`;
    }
    return draftHtml(it, st.ap, st.edit);
  }

  function buyerSign() { return S.view === 'team' ? '[Buyer name]' : BUY[S.view].name; }

  function draftText(it, ap) {
    if (ap === 'po') {
      const p = it.p, s = SUP[p.supplierId];
      return `${p.poType === 'BPA release' ? 'RELEASE AGAINST BLANKET PO' : 'PURCHASE ORDER'} (draft)
Supplier:      ${s.name}
Part:          ${p.pn}  ${p.desc}
Quantity:      ${p.qty}
Unit price:    ${moneyFull(p.unit)} (last price paid)
Line value:    ${moneyFull(p.qty * p.unit)}
Need date:     ${fmtD(p.needDate)}
Release by:    ${fmtD(p.releaseBy)}   (lead time ${p.leadDays} days)
Ship to:       Main plant, receiving
Buyer:         ${buyerSign()}`;
    }
    if (ap === 'auto') {
      const p = it.p;
      return `RULE (draft)
If a planned line is class C, on time on every line last quarter and unchanged since the PO,
then release the ready PO on its release-by date and send the supplier a follow-up.

Applies to: ${p.pn} ${p.desc}, ${SUP[p.supplierId].name}, release by ${fmtD(p.releaseBy)}.
The buyer confirms each release. Nothing is sent without that.`;
    }
    if (ap === 'remind') {
      return `RULE (draft)
For part family "${it.p.family}":
remind ${buyerSign()} 10 days before the latest release date (need date minus lead time).
Reason: last quarter many lines in this family were released after that date.`;
    }
    if (ap === 'chase') {
      const r = it.r, s = it.sup;
      const lines = r.lines.map((p) => `  - ${p.desc} (${p.pn}), qty ${p.qty}, need ${fmtD(p.needDate)}`).join('\n');
      return `=== SUPPLIER EMAIL, DRAFT, ${s.name} ===
To: ${s.email}
Subject: Delivery commitments for upcoming orders

Hello,

Last quarter ${r.rate.late} of ${r.rate.n} lines from you shipped after the promised date. Before we release the next orders, please confirm ship dates you can keep for:
${lines}

Please reply by ${fmtD(addD(ASOF, 7))}. If a date is at risk, tell us now and say what you need from us.

Regards,
${buyerSign()}
=== END ===`;
    }
    if (ap === 'notice') {
      const l = it.l;
      const sups = [...new Set(LINES.filter((x) => x.pn === l.pn).map((x) => SUP[x.supplierId].name))];
      return `=== SUPPLIER EMAIL, DRAFT ===
To: ${sups.join(', ')}
Subject: Drawing revision for ${l.pn}

Hello,

A drawing revision for ${l.desc} (${l.pn}) was issued after PO ${l.po}. Please confirm which revision you are building to and tell us if the change affects price or lead time.

Regards,
${buyerSign()}
=== END ===`;
    }
    return '';
  }

  /* RFQ package */
  function rfqData(it) {
    const parts = [...new Set(it.r.lines.map((p) => p.pn))].map((pn) => PART[pn]);
    const incumbent = it.supplierId || it.r.supplierId;
    const single = parts.filter((p) => p.approved.filter((id) => id !== incumbent).length === 0);
    const quotable = parts.filter((p) => !single.includes(p));
    const cands = M.suppliers.filter((s) => s.id !== incumbent && quotable.some((p) => p.family === s.family));
    const usage = (p) => sum(INC.filter((l) => l.pn === p.pn), (l) => l.qty);
    const open = (p) => sum(it.r.lines.filter((x) => x.pn === p.pn), (x) => x.qty);
    return { parts, single, quotable, cands, usage, open, incumbent };
  }

  function rfqEmail(s, d) {
    const held = !s.approved;
    const rows = d.quotable.filter((p) => p.family === s.family).map((p) =>
      `  - ${p.desc} (${p.pn})\n    Use ${fmtDs(M.meta.periodFrom)} to ${fmtDs(M.meta.periodTo)}: ${d.usage(p)} (as of ${fmtDs(ASOF)}). Planned next quarter: ${d.open(p)}. Forecast: none supplied.`).join('\n');
    return `=== SUPPLIER EMAIL, ${held ? 'HELD' : 'DRAFT'}, ${s.name} ===
${held ? 'HELD: not confirmed approved. Send only if you decide so.\n' : ''}To: ${s.email}
Subject: Request for quotation, reply by ${fmtD(addD(ASOF, 7))}

Hello,

We ask you to quote the parts below. Please reply by ${fmtD(addD(ASOF, 7))} in this format:
  - Unit price at each quantity, listed separately
  - Tooling price and who owns the tooling
  - Lead time: first article and production, listed separately
  - Minimum order quantity
  - Currency and how long the quote is valid
  - Anything you exclude, listed

Parts:
${rows}

Regards,
${buyerSign()}
=== END ===`;
  }

  function rfqBody(it) {
    const d = rfqData(it);
    return `
    ${d.single.length ? `<div class="note-box bad"><strong>Single source.</strong> ${d.single.map((p) => esc(p.desc)).join(', ')}: ${esc(SUP[d.incumbent].name)} is the only approved supplier. No RFQ goes out for it. Qualifying an alternate comes first, and that takes time.</div>` : ''}
    <h3>Internal. Stays with you.</h3>
    <div class="card">
      <p><strong>Candidates.</strong> ${d.cands.map((s) => `${esc(s.name)} ${s.approved ? '<span class="chip good">approved</span>' : '<span class="chip warn">not confirmed approved</span>'}`).join(' · ')}</p>
      <p><strong>What we pay today.</strong> ${d.quotable.map((p) => `${esc(p.desc)} ${moneyFull(p.unit)}`).join(' · ')}. Never goes into a draft. No target price is set.</p>
      <p><strong>Missing from the package.</strong></p>
      <ul>
        <li>Drawing and revision: not found by search of the mock drawing library (it holds none).</li>
        <li>Quality clause set: not found in the mock plant profile.</li>
        <li>First article date and production schedule: not supplied.</li>
      </ul>
      <p class="muted">The mock cannot check the drawing revision against the item master. A real package stops here until someone confirms it.</p>
    </div>
    <h3>Drafts to send (one per supplier)</h3>
    ${d.cands.map((s) => `<pre class="draft">${esc(rfqEmail(s, d))}</pre>`).join('')}
    <p class="muted">Reading returned bids, comparing them and awarding are not in V1.</p>`;
  }

  function draftHtml(it, ap, edit) {
    const aps = approachesFor(it);
    const a = aps.find((x) => x.id === ap) || { id: ap, tag: 'Agent drafts, human decides', title: 'Draft a notice to affected suppliers' };
    const isRfq = ap === 'rfq', isWatch = ap === 'watch';
    const done = S.done[it.id + '|' + ap];
    let body;
    if (isRfq) body = rfqBody(it);
    else if (isWatch) body = `<p>Write why this supplier stays on the review list.</p><textarea id="watch-text" aria-label="Why">${esc((S.watch[it.id] && S.watch[it.id].text) || '')}</textarea>`;
    else {
      const t = (dlgState.text != null ? dlgState.text : draftText(it, ap));
      body = edit ? `<textarea id="edit-text" style="min-height:260px" aria-label="Edit draft">${esc(t)}</textarea>` : `<pre class="draft">${esc(t)}</pre>`;
    }
    const confirmLabel = isRfq ? 'Confirm: I sent these' : isWatch ? 'Save to review list' : a.tag === 'Rule' ? 'Confirm and set the rule' : 'Confirm';
    return `<div class="dlg-h"><h2 id="dlg-title">${esc(a.title)}</h2><span class="sim">Simulated</span></div>
    <div class="dlg-b">
      <p><span class="chip ${TAGCLS(a.tag)}">${esc(a.tag)}</span> <span class="muted">${esc(itemTitle(it))}</span></p>
      ${done ? '<div class="note-box"><strong>Done.</strong> In a real setup this would now run. Here only a status changed.</div>' : ''}
      ${body}
      <div class="dlg-f">
        <button class="btn" data-act="back">Back</button>
        ${isRfq || isWatch ? '' : `<button class="btn" data-act="${edit ? 'doneEdit' : 'edit'}">${edit ? 'Done editing' : 'Edit'}</button>`}
        <button class="btn" data-act="cancel">Cancel</button>
        <button class="btn primary" data-act="confirm" data-item="${it.id}" data-ap="${ap}" ${done ? 'disabled' : ''}>${confirmLabel}</button>
      </div></div>`;
  }

  /* RFQ tracker */
  function trackerHtml() {
    if (!S.rfq.sent) return '';
    const sid = Object.keys(S.done).map((k) => k.split('|')).find((x) => x[1] === 'rfq');
    if (!sid) return '';
    const it = getItem(sid[0]);
    if (!it || !it.r) return '';
    const d = rfqData(it);
    const today = addD(ASOF, S.rfq.offset), due = addD(ASOF, 7);
    const rows = d.cands.filter((s) => s.approved).map((s, i) => {
      const replied = i === 0 && S.rfq.offset >= 4;
      const past = Math.max(0, diff(today, due));
      return `<tr><td>${esc(s.name)}</td><td>${fmtDs(ASOF)}</td><td>${fmtDs(due)}</td>
        <td>${replied ? '<span class="chip good">Replied</span>' : past > 0 ? '<span class="chip bad">No response</span>' : '<span class="chip">Sent, waiting</span>'}</td>
        <td class="num">${replied ? '' : past || ''}</td>
        <td>${!replied && past > 0 ? `<button class="btn" data-act="chase" data-sid="${s.id}">Draft a chase</button>` : ''}</td></tr>`;
    });
    return `<h2>Supplier RFQ tracker <span class="sim">Simulated</span></h2>
    <p class="muted">Today in the mock: <strong>${fmtD(today)}</strong>. A quiet supplier shows as no response, never declined. The event stays open until you close it.</p>
    <div class="row" style="margin:6px 0"><button class="btn" data-act="clock" data-n="3">+3 days</button><button class="btn" data-act="clock" data-n="10">+10 days</button><button class="btn" data-act="clock" data-n="0">Reset</button></div>
    <div class="tablewrap"><table><thead><tr><th>Supplier</th><th>Sent</th><th>Due</th><th>Status</th><th class="num">Days past due</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }

  /* ---------- events ---------- */
  function go(id) { screen = id; history.replaceState(null, '', '#' + id); render(); window.scrollTo(0, 0); $('#view').focus({ preventScroll: true }); }

  function onClick(e) {
    const g = e.target.closest('[data-go]');
    if (g) { go(g.dataset.go); return; }
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const a = t.dataset.act, ds = t.dataset;
    const dlg = $('#dlg');
    switch (a) {
      case 'fixFormat': S.fixFormat = true; render(); break;
      case 'undoFormat': S.fixFormat = false; render(); break;
      case 'pickDup': S.dup[ds.key] = ds.id; render(); break;
      case 'set': S[ds.k] = ds.v; render(); break;
      case 'openLine': dlgState = { mode: 'line', id: ds.id }; showDlg(); break;
      case 'tag': S.tags[ds.id] = ds.tag; save(); render(); dlgState = { mode: 'line', id: ds.id }; showDlg(); break;
      case 'saveNote': {
        const v = ($('#note-text') || {}).value || '';
        if (v.trim()) { S.notes[ds.id] = { text: v.trim(), by: S.view === 'team' ? 'b1' : S.view, date: ASOF }; if (S.view === 'team') S.notes[ds.id].by = LBY[ds.id].curBuyerId; }
        save(); render(); dlgState = { mode: 'line', id: ds.id }; showDlg(); break;
      }
      case 'item': openItem(ds.item); break;
      case 'approach': dlgState = { mode: 'draft', item: ds.item, ap: ds.ap, edit: false }; showDlg(); break;
      case 'edit': dlgState.edit = true; showDlg(); break;
      case 'doneEdit': dlgState.text = ($('#edit-text') || {}).value; dlgState.edit = false; showDlg(); break;
      case 'back': dlgState.item.startsWith('line:') ? (dlgState = { mode: 'line', id: dlgState.item.slice(5) }) : (dlgState = { mode: 'list', item: dlgState.item }); showDlg(); break;
      case 'cancel': case 'close': dlg.close(); break;
      case 'confirm': {
        const it = getItem(ds.item);
        const ap = approachesFor(it).find((x) => x.id === ds.ap) || { title: 'Draft a notice to affected suppliers' };
        if (ds.ap === 'watch') S.watch[it.id] = { text: ($('#watch-text') || {}).value || '' };
        if (ds.ap === 'rfq') S.rfq.sent = true;
        S.done[ds.item + '|' + ds.ap] = { title: ap.title };
        save(); dlg.close(); render(); break;
      }
      case 'clock': S.rfq.offset = ds.n === '0' ? 0 : S.rfq.offset + Number(ds.n); render(); break;
      case 'chase': {
        const s = SUP[ds.sid];
        dlgState = { mode: 'chasePlain', sid: ds.sid };
        $('#dlg').innerHTML = `<div class="dlg-h"><h2 id="dlg-title">Chase draft for ${esc(s.name)}</h2><span class="sim">Simulated</span></div><div class="dlg-b">
          <pre class="draft">${esc(`=== SUPPLIER EMAIL, DRAFT, ${s.name} ===\nTo: ${s.email}\nSubject: Reminder: quotation request, due ${fmtD(addD(ASOF, 7))}\n\nHello,\n\nWe have not received your quotation yet. Please reply by ${fmtD(addD(ASOF, S.rfq.offset + 3))}, or tell us if you will not quote.\n\nRegards,\n${buyerSign()}\n=== END ===`)}</pre>
          <p class="muted">The chase says nothing about other suppliers or their quotes.</p>
          <div class="dlg-f"><button class="btn" data-act="close">Close</button></div></div>`;
        if (!dlg.open) dlg.showModal();
        break;
      }
      default: break;
    }
  }

  document.addEventListener('click', onClick);
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr.click')) { e.preventDefault(); e.target.click(); }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'viewas') { S.view = e.target.value; render(); }
    else if (e.target.dataset && e.target.dataset.act === 'causeF') { S.causeF = e.target.value; render(); }
  });
  window.addEventListener('hashchange', () => {
    const h = location.hash.slice(1);
    if (SCREENS.some((s) => s[0] === h) && h !== screen) { screen = h; render(); }
  });

  const h0 = location.hash.slice(1);
  if (SCREENS.some((s) => s[0] === h0)) screen = h0;
  render();
})();
