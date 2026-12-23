/* scm-sim: supply chain mockup. Plain JavaScript, no build step. All data is synthetic. */
(function () {
  'use strict';
  const M = window.MOCK;
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- dates ---------- */
  const DAY = 86400000;
  const T = (s) => Date.parse(s + 'T00:00:00Z');
  const diff = (a, b) => Math.round((T(a) - T(b)) / DAY);
  const addD = (s, n) => new Date(T(s) + n * DAY).toISOString().slice(0, 10);
  const fmtD = (s) => (s ? new Date(T(s)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'none');
  const fmtDs = (s) => (s ? new Date(T(s)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'none');
  const isoWeek = (s) => {
    const d = new Date(T(s));
    d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // Thursday of the same week
    const y = d.getUTCFullYear();
    return { y, w: Math.ceil(((d - Date.UTC(y, 0, 1)) / DAY + 1) / 7) };
  };
  const cw = (s) => 'CW' + isoWeek(s).w;
  const qStart = (s) => { const d = new Date(T(s)); return new Date(Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1)).toISOString().slice(0, 10); };
  const qEnd = (s) => { const d = new Date(T(qStart(s))); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 3, 0)).toISOString().slice(0, 10); };
  const qName = (s) => { const d = new Date(T(s)); return 'Q' + (Math.floor(d.getUTCMonth() / 3) + 1) + ' ' + d.getUTCFullYear(); };

  // Today, or ?today=YYYY-MM-DD to try another week.
  const qp = new URLSearchParams(location.search).get('today');
  const TODAY = /^\d{4}-\d{2}-\d{2}$/.test(qp || '') ? qp : new Date().toISOString().slice(0, 10);
  // Move all data by whole weeks so it always ends in the current week.
  const SHIFT = Math.floor(diff(TODAY, M.meta.anchor) / 7) * 7;
  const NOW = addD(M.meta.anchor, SHIFT); // the export date, a Friday
  const sh = (s) => (s ? addD(s, SHIFT) : s);

  /* ---------- numbers ---------- */
  const money = (n) => {
    n = Math.round(n);
    if (n < 0) return '−' + money(-n);
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (Math.abs(n) >= 1e4) return '$' + Math.round(n / 1e3) + 'k';
    return '$' + n.toLocaleString('en-US');
  };
  const moneyFull = (n) => (Math.round(n) < 0 ? '−' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('en-US');
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '0%');
  const sum = (arr, f) => arr.reduce((t, x) => t + f(x), 0);
  function groupBy(arr, f) { const m = new Map(); arr.forEach((x) => { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return m; }

  /* ---------- reference data ---------- */
  const SUP = Object.fromEntries(M.suppliers.map((s) => [s.id, s]));
  const BUY = Object.fromEntries(M.buyers.map((b) => [b.id, b]));
  const PART = Object.fromEntries(M.parts.map((p) => [p.pn, p]));
  const BLD = Object.fromEntries(M.builds.map((b) => [b.id, Object.assign({}, b, { kitDate: sh(b.kitDate) })]));
  const RATE = M.meta.assumptions.lineHourCost;
  const CARRY = M.meta.assumptions.carryingRate;
  const DATA_FROM = addD(sh(M.builds[0].kitDate), -2);

  /* ---------- session state (this tab only) ---------- */
  const KEY = 'scm-sim-v3';
  let S = {
    view: 'lead', srcTab: 'overview', srcPart: '', srcIn: {}, props: [], budget: 20000, sentDemand: false, period: 'r13', from: '', to: '', oq: 'this', fixes: {}, dup: {}, tags: {}, notes: {}, done: {}, watch: {}, cover: {},
    reports: [], rfq: { sent: false, offset: 0, item: null }, rankBy: 'stop', clsF: 'all', causeF: 'all', patTab: 'supplier',
    dc: { issuesOnly: true, buyer: 'all', supplier: 'all', q: '', limit: 100 },
  };
  try { const raw = sessionStorage.getItem(KEY); if (raw) S = Object.assign(S, JSON.parse(raw)); } catch (e) { /* storage may be blocked */ }
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } };

  /* ---------- lines ---------- */
  const LINES = M.lines.map((l) => {
    const o = Object.assign({}, l);
    ['needDate', 'releaseBy', 'releaseDate', 'promisedShip', 'actualShip', 'receiptDate'].forEach((k) => { o[k] = sh(l[k]); });
    if (l.note) o.note = Object.assign({}, l.note, { date: sh(l.note.date) });
    o.supplier = SUP[l.supplierId];
    o.curBuyerId = o.supplier.buyerId;
    o.planned = !o.releaseDate;
    o.received = !!o.receiptDate;
    o.past = o.needDate <= NOW;
    o.open = !o.planned && !o.received;
    o.late = o.past && !o.planned && (o.received ? diff(o.receiptDate, o.needDate) > 0 : true);
    o.daysLate = o.late ? (o.received ? diff(o.receiptDate, o.needDate) : diff(NOW, o.needDate)) : 0;
    if (!o.planned) {
      o.buyerLateBy = Math.max(0, diff(o.releaseDate, o.releaseBy));
      const shipRef = o.actualShip || (o.past && o.promisedShip < NOW ? NOW : null);
      o.supplierLateBy = shipRef ? Math.max(0, diff(shipRef, o.promisedShip)) : 0;
      const br = o.buyerLateBy > 0, sr = o.supplierLateBy > 0;
      o.auto = br && sr ? 'Both' : br ? 'Buyer' : sr ? 'Supplier' : null;
      o.expected = o.received ? o.receiptDate : addD(o.promisedShip, o.transitDays);
      o.atRisk = o.open && !o.past && o.expected > o.needDate;
      o.overdue = o.open && o.past;
    }
    return o;
  });
  const LBY = Object.fromEntries(LINES.map((l) => [l.id, l]));

  const included = (l) => {
    if (!l.dq) return true;
    if (l.dq === 'format') return !!S.fixes[l.id];
    if (l.dq === 'dup') return S.dup[l.key] === l.id;
    return false;
  };
  /* ---------- people and access rights ----------
     A title is what a person does. A right is what the system lets them see and do.
     Chen is a buyer by title and also has sourcing rights. */
  const PEOPLE = [
    { id: 'lead', name: 'Maya', title: 'Purchasing team lead', rights: ['buyer', 'lead'] },
    { id: 'b1', name: 'Asha', title: 'Buyer', rights: ['buyer'], buyerId: 'b1' },
    { id: 'b2', name: 'Ben', title: 'Buyer', rights: ['buyer'], buyerId: 'b2' },
    { id: 'b3', name: 'Chen', title: 'Buyer', rights: ['buyer', 'sourcing'], buyerId: 'b3' },
    { id: 'b4', name: 'Dara', title: 'Buyer', rights: ['buyer'], buyerId: 'b4' },
    { id: 'fin', name: 'Farah', title: 'Finance controller', rights: ['finance'] },
    { id: 'src', name: 'Sam', title: 'Strategic sourcing manager', rights: ['sourcing'] },
    { id: 'dp', name: 'Dev', title: 'Demand planner', rights: ['demand'] },
  ];
  const RIGHT = { buyer: 'Buyer', lead: 'Team lead', finance: 'Finance', sourcing: 'Sourcing', demand: 'Demand planning' };
  if (!PEOPLE.some((p) => p.id === S.view)) S.view = 'lead';
  const ME = () => PEOPLE.find((p) => p.id === S.view);
  const has = (r) => ME().rights.includes(r);
  const nameOf = (id) => (BUY[id] ? BUY[id].name : (PEOPLE.find((p) => p.id === id) || { name: id }).name);
  const inView = (l) => !ME().buyerId || l.curBuyerId === ME().buyerId;
  /* The team lead can give one open order to another buyer, for example during a vacation.
     It moves the work only: past results stay with the supplier's own buyer. */
  const workerOf = (l) => S.cover[l.id] || l.curBuyerId;
  const inWork = (l) => !ME().buyerId || workerOf(l) === ME().buyerId;
  const buyerPick = (l) => `<select data-act="cover" data-id="${l.id}" aria-label="Buyer for ${esc(l.desc)}, PO ${esc(l.po)}">${M.buyers.map((b) => `<option value="${b.id}" ${workerOf(l) === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`;
  const viewName = () => ME().name + ', ' + ME().title + (ME().buyerId ? ' (own suppliers)' : '');

  function compute() {
    LINES.forEach((l) => { l.stopH = 0; l.exp = 0; l.wait = 0; l.cost = 0; });
    const inc = LINES.filter((l) => l.past && !l.planned && included(l));
    const kit = {};
    inc.forEach((l) => { if (!l.late) kit[l.buildId] = (kit[l.buildId] || 0) + l.value; });
    inc.forEach((l) => { l.stopH = l.stopHours; l.exp = l.expedite; });
    Object.values(BLD).forEach((b) => {
      const bl = b.blocking && LBY[b.blocking];
      if (bl && included(bl) && bl.daysLate > 0) bl.wait = (kit[b.id] || 0) * CARRY * bl.daysLate / 365;
    });
    inc.forEach((l) => { l.cost = l.stopH * RATE + l.exp + l.wait; });
    return inc;
  }
  let INC = compute();

  /* ---------- periods ---------- */
  function period() {
    const y = NOW.slice(0, 4);
    if (S.period === 'fy') return { from: y + '-01-01', to: NOW, label: 'FY' + y + ' to date' };
    if (S.period === 'pfy') { const py = String(Number(y) - 1); return { from: py + '-01-01', to: py + '-12-31', label: 'FY' + py }; }
    if (S.period === 'tq') return { from: qStart(NOW), to: NOW, label: qName(NOW) + ' to date' };
    if (S.period === 'pq') { const ps = qStart(addD(qStart(NOW), -1)); return { from: ps, to: qEnd(ps), label: qName(ps) }; }
    if (S.period === 'custom' && S.from && S.to && S.from <= S.to) return { from: S.from, to: S.to > NOW ? NOW : S.to, label: fmtDs(S.from) + ' to ' + fmtDs(S.to) };
    return { from: addD(NOW, -90), to: NOW, label: 'Rolling 13 weeks' };
  }
  const inPeriod = (l, p) => l.needDate >= p.from && l.needDate <= p.to;
  const scope = (p) => INC.filter((l) => inView(l) && inPeriod(l, p || period()));

  function periodBar(dateBasis) {
    const p = period();
    const opt = (v, t) => `<option value="${v}" ${S.period === v ? 'selected' : ''}>${t}</option>`;
    return `<div class="row periodbar">
      <label class="row" style="gap:6px"><span class="muted">Period</span>
        <select data-act="period">${opt('r13', 'Rolling 13 weeks')}${opt('tq', 'This quarter to date')}${opt('pq', 'Previous quarter')}${opt('fy', 'Financial year to date')}${opt('pfy', 'Previous financial year')}${opt('custom', 'Choose dates')}</select></label>
      ${S.period === 'custom' ? `<label class="row" style="gap:6px"><span class="muted">From</span><input type="date" data-act="from" value="${esc(S.from || addD(NOW, -90))}" min="${DATA_FROM}" max="${NOW}"></label>
        <label class="row" style="gap:6px"><span class="muted">To</span><input type="date" data-act="to" value="${esc(S.to || NOW)}" min="${DATA_FROM}" max="${NOW}"></label>` : ''}
      <span class="muted">${fmtD(p.from)} (${cw(p.from)}) to ${fmtD(p.to)} (${cw(p.to)}). ${dateBasis || 'Deliveries count by need date.'}${S.period === 'fy' || S.period === 'pfy' ? ' Financial year = calendar year (assumption).' : ''}</span>
      ${p.from < DATA_FROM ? `<span class="chip warn">The synthetic data starts ${fmtD(DATA_FROM)}</span>` : ''}
    </div>`;
  }

  /* ---------- causes and labels ---------- */
  const supplierSideLate = (l) => l.late && l.auto !== 'Buyer';
  const causeOf = (l) => {
    if (l.auto) return { text: l.auto, kind: 'auto', label: 'Auto · ' + l.auto };
    const m = S.tags[l.id] || l.manualCause;
    if (m) return { text: m, kind: 'manual', label: 'Manual · ' + m };
    return { text: 'Unexplained', kind: 'none', label: 'Unexplained' };
  };
  const noteOf = (l) => S.notes[l.id] || l.note;
  const clsChip = (c) => `<span class="chip">${c}</span>`;
  const AGENT = {
    inv: ['Inventory control agent', 'inv'], sup: ['Supply control agent', 'sup'], info: ['Information control agent', 'info'],
    rule: ['Rule', 'rule'], buyer: ['Buyer', 'buyer'],
  };
  const agentChip = (k, extra) => `<span class="chip ${AGENT[k][1]}">${AGENT[k][0]}${extra ? ' · ' + extra : ''}</span>`;

  /* ---------- screens ---------- */
  const ALL = [['summary', 'Account summary', 'buyer'], ['late', 'Late deliveries', 'buyer'], ['patterns', 'Analysis', 'buyer'], ['open', 'Open orders', 'buyer'],
    ['finance', 'Finance', 'finance'], ['sourcing', 'Sourcing', 'sourcing'], ['demand', 'Demand', 'demand'], ['check', 'Data check', 'lead', 'finance', 'sourcing', 'demand']];
  const screens = () => ALL.filter((s) => s.slice(2).some(has));
  const canCheck = () => screens().some((s) => s[0] === 'check');
  // The synthetic data message can be closed. It comes back on every screen change and on refresh.
  const showBanner = (on) => { $('#banner').hidden = !on; };
  let screen = 'summary';
  // 'your-data' is a page of its own, outside the demo company: no menu, no synthetic numbers.
  const YOURS = 'your-data';

  function renderTop() {
    $('#steps').innerHTML = screens().map(([id, name]) => `<button data-go="${id}" ${id === screen ? 'aria-current="page"' : ''}>${name}</button>`).join('');
    const sel = $('#viewas');
    sel.innerHTML = PEOPLE.map((p) => `<option value="${p.id}">${p.name}, ${p.title}</option>`).join('');
    sel.value = S.view;
    $('#rights').innerHTML = 'Access: ' + ME().rights.map((r) => `<span class="chip">${RIGHT[r]}</span>`).join(' ');
    $('#clock').innerHTML = `<strong>${cw(TODAY)}</strong> · ${fmtD(TODAY)}<span class="muted"> · data as of ${fmtDs(NOW)}</span>`;
  }

  function rYours() {
    return `<h1>Your data</h1>
    <p class="lede big">Under construction. Stay tuned for updates.</p>`;
  }

  function render() {
    const yours = screen === YOURS;
    document.querySelectorAll('#modes button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.mode === 'mine') === yours)));
    ['#side', '#clock', '#demo-note'].forEach((id) => { $(id).hidden = yours; });
    if (yours) { showBanner(false); $('#view').innerHTML = rYours(); return; }
    if (!screens().some((s) => s[0] === screen)) screen = screens()[0][0];
    INC = compute();
    renderTop();
    const fn = { summary: rSummary, late: rLate, patterns: rPatterns, open: rOpen, check: rCheck, finance: rFinance, sourcing: rSourcing, demand: rDemand }[screen];
    $('#view').innerHTML = fn();
    save();
  }

  /* ----- Team lead: the open work per buyer, and the data problems to fix ----- */
  function leadOverview(soon) {
    const count = (id, f) => LINES.filter((l) => workerOf(l) === id && f(l)).length;
    const rows = M.buyers.map((b) => ({
      b, over: count(b.id, (l) => l.overdue && included(l)), exp: soon.filter((l) => workerOf(l) === b.id).length,
      rel: count(b.id, (l) => l.planned && l.releaseBy <= addD(NOW, 14)),
    })).sort((a, b) => b.over + b.exp - a.over - a.exp);
    const bad = LINES.filter((l) => l.dq && !l.planned && !included(l));
    const reports = S.reports.filter((x) => x.status === 'open').length;
    const issues = Object.keys(ISSUE).map((k) => [ISSUE[k], k === 'dup' ? new Set(bad.filter((l) => l.dq === k && !S.dup[l.key]).map((l) => l.key)).size : bad.filter((l) => l.dq === k).length]).concat([['Reported discrepancies', reports]]).filter((x) => x[1] > 0);
    return `<div class="grid cols2 split">
      <div class="card"><h2>Late orders by buyer</h2><table>
        <thead><tr><th>Buyer</th><th class="num">Overdue</th><th class="num">Expected late</th><th class="num">To release in two weeks</th></tr></thead>
        <tbody>${rows.map((x) => `<tr><td><strong>${esc(x.b.name)}</strong></td><td class="num ${x.over ? 'bad-t' : ''}">${x.over}</td><td class="num">${x.exp}</td><td class="num">${x.rel}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h2>Data problems to fix</h2><table>
        <tbody>${issues.map((x) => `<tr><td>${esc(x[0])}</td><td class="num"><strong>${x[1]}</strong></td></tr>`).join('') || '<tr><td class="muted">Nothing to fix.</td></tr>'}</tbody></table>
        <p><button class="btn" data-go="check">Open Data check</button></p></div>
    </div>`;
  }

  /* ----- A buyer's own orders: what is late, by supplier, and what to release next ----- */
  function buyerOrders(soon) {
    // An overdue order counts the days so far. An order on the way counts the days it is expected to miss by.
    const days = (l) => (l.overdue ? l.daysLate : diff(l.expected, l.needDate));
    const lines = LINES.filter((l) => inWork(l) && l.overdue && included(l)).concat(soon).sort((a, b) => days(b) - days(a));
    const groups = [...groupBy(lines, (l) => l.supplierId)];   // the lines are sorted, so the worst supplier comes first
    const rel = LINES.filter((l) => inWork(l) && l.planned && l.releaseBy <= addD(NOW, 14)).sort((a, b) => a.releaseBy.localeCompare(b.releaseBy));
    return `<h2>Orders late or expected late <span class="chip">${lines.length}</span></h2>
    <div class="tablewrap"><table class="grouped">
      <thead><tr><th>Part</th><th>PO</th><th>Need date</th><th>Expected</th><th class="num">Days late</th><th></th></tr></thead>
      ${groups.map(([sid, ls]) => `<tbody><tr><th colspan="6" scope="rowgroup">${esc(SUP[sid].name)} <span class="muted">· ${ls.length} order${ls.length > 1 ? 's' : ''}</span></th></tr>
        ${ls.map((l) => `<tr class="click" tabindex="0" data-act="openLine" data-id="${l.id}"><td>${esc(l.desc)}${doneChips('open:' + l.id)}</td><td>${esc(l.po)}</td><td>${fmtDs(l.needDate)}</td>
          <td>${l.expected <= NOW ? `<span class="muted">${fmtDs(l.expected)}, passed</span>` : fmtDs(l.expected)}</td><td class="num bad-t">${days(l)}${l.overdue ? ' so far' : ''}</td>
          <td class="num"><button class="btn" data-act="item" data-item="open:${l.id}">Actions</button></td></tr>`).join('')}</tbody>`).join('') || '<tbody><tr><td colspan="6" class="muted">Nothing is late.</td></tr></tbody>'}
    </table></div>

    <h2>To release in the next two weeks <span class="chip">${rel.length}</span></h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Release by</th><th>Part and supplier</th><th class="num">Quantity</th><th class="num">Value</th><th>Need date</th></tr></thead>
      <tbody>${rel.map((l) => `<tr class="click" tabindex="0" data-act="openLine" data-id="${l.id}"><td><strong>${fmtDs(l.releaseBy)}</strong></td><td><strong>${esc(l.desc)}</strong><div class="muted">${esc(l.supplier.name)}</div></td>
        <td class="num">${l.qty.toLocaleString('en-US')}</td><td class="num">${money(l.value)}</td><td>${fmtDs(l.needDate)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nothing to release.</td></tr>'}</tbody>
    </table></div>`;
  }

  /* ----- Account summary ----- */
  function rSummary() {
    const p = period();
    const sc = scope(p);
    const late = sc.filter((l) => l.late);
    const onTime = sc.length - late.length;
    const placed = INC.concat(LINES.filter((l) => !l.past && !l.planned)).filter((l) => inView(l) && l.releaseDate >= p.from && l.releaseDate <= p.to && included(l));
    const poCount = new Set(placed.map((l) => l.po)).size;
    const H = sum(sc, (l) => l.stopH);
    const stopC = H * RATE, exp = sum(sc, (l) => l.exp), wait = sum(sc, (l) => l.wait);
    const total = stopC + exp + wait;
    const stops = sc.filter((l) => l.stopH > 0);
    const out = LINES.filter((l) => l.past && !l.planned && !included(l) && inPeriod(l, p) && inView(l)).length;
    const tile = {
      value: `<div>Order value placed<b>${money(sum(placed, (l) => l.value))}</b><small>${poCount} POs, ${placed.length} lines released in the period</small></div>`,
      onTime: `<div>On-time delivery<b>${pct(onTime, sc.length)}</b><small>${onTime} of ${sc.length} deliveries due arrived by the need date</small></div>`,
      late: `<div>Late deliveries<b>${late.length}</b><small>${money(sum(late, (l) => l.value))} of value · ${late.filter((l) => !l.received).length} still open</small></div>`,
      stops: `<div>Line stop hours<b>${H} h</b><small>${stops.length} stops</small></div>`,
      cost: `<div>Cost of the misses<b>${money(total)}</b><small>Line stop, expedite and waiting kits</small></div>`,
    };
    // A buyer opens on their own orders. Line stop hours and cost stay on the Analysis screen.
    const buyer = !!ME().buyerId;
    const tiles = buyer ? [tile.onTime, tile.value, tile.late] : [tile.value, tile.onTime, tile.late, tile.stops, tile.cost];
    // Orders on the way that will miss a need date in the next 30 days.
    const soon = LINES.filter((l) => inWork(l) && l.atRisk && included(l) && l.needDate <= addD(NOW, 30))
      .sort((a, b) => a.needDate.localeCompare(b.needDate) || b.expected.localeCompare(a.expected));
    return `
    <div class="row" style="justify-content:space-between;align-items:flex-end">
      <div><h1>Account summary</h1><p class="lede">${esc(viewName())} · ${esc(p.label)}</p></div>
      <button class="btn" data-act="report">Report a discrepancy</button>
    </div>
    ${periodBar()}
    ${out ? `<p class="muted">${out} PO lines in this period are not counted because their data does not join cleanly. ${canCheck() ? 'See Data check.' : 'The Team lead is checking them.'}</p>` : ''}
    <div class="kp n${tiles.length}">${tiles.join('')}</div>

    ${buyer ? buyerOrders(soon) : `${leadOverview(soon)}
    <h2>Open orders expected late <span class="chip">${soon.length}</span></h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Part</th><th>Supplier</th><th>PO</th>${has('lead') ? '<th>Buyer</th>' : ''}<th>Need date</th><th>Expected</th><th class="num">Days late</th></tr></thead>
      <tbody>${soon.map((l) => `<tr class="click" tabindex="0" data-act="openLine" data-id="${l.id}"><td><strong>${esc(l.desc)}</strong><div>${esc(l.pn)}</div><div class="muted">${esc(PART[l.pn].about)}</div></td>
        <td>${esc(l.supplier.name)}</td><td>${esc(l.po)}</td>${has('lead') ? `<td>${buyerPick(l)}</td>` : ''}<td>${fmtDs(l.needDate)}</td><td>${fmtDs(l.expected)}</td><td class="num bad-t">${diff(l.expected, l.needDate)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Nothing is expected late.</td></tr>'}</tbody>
    </table></div>`}`;
  }

  /* ----- Late deliveries ----- */
  const TAGS = ['Quality hold', 'Demand change', 'Design change', 'Supplier capacity', 'Other'];

  function rLate() {
    let ls = scope().filter((l) => l.late);
    if (S.clsF !== 'all') ls = ls.filter((l) => l.cls === S.clsF);
    if (S.causeF !== 'all') ls = ls.filter((l) => { const c = causeOf(l); return S.causeF === 'Manual' ? c.kind === 'manual' : c.text === S.causeF; });
    ls.sort((a, b) => (S.rankBy === 'stop' ? (b.stopH - a.stopH || b.exp - a.exp) : (b.exp - a.exp || b.stopH - a.stopH)) || b.daysLate - a.daysLate);
    const seg = (key, val, label) => `<button data-act="set" data-k="${key}" data-v="${val}" aria-pressed="${S[key] === val}">${label}</button>`;
    return `
    <h1>Late deliveries</h1>
    <p class="lede">${esc(viewName())}. A delivery is late if it arrived after the need date, or is still open past it. Select a line to see why, record a cause or report a discrepancy.</p>
    ${periodBar()}
    <div class="row" style="margin:10px 0">
      <span class="muted">Rank by</span><span class="seg">${seg('rankBy', 'stop', 'Line stop hours')}${seg('rankBy', 'exp', 'Expedite cost')}</span>
      <span class="muted">Class</span><span class="seg">${['all', 'A', 'B', 'C'].map((c) => seg('clsF', c, c === 'all' ? 'All' : c)).join('')}</span>
      <label class="row" style="gap:6px"><span class="muted">Cause</span>
        <select data-act="causeF">${['all', 'Buyer', 'Supplier', 'Both', 'Manual', 'Unexplained'].map((c) => `<option value="${c}" ${S.causeF === c ? 'selected' : ''}>${c === 'all' ? 'All' : c}</option>`).join('')}</select></label>
      <span class="sp"></span><span class="muted">${ls.length} lines</span>
    </div>
    <div class="tablewrap"><table>
      <thead><tr><th>Line</th><th>Part and supplier</th><th>Class</th><th class="num">Days late</th><th class="num">Stop h</th><th class="num">Expedite</th><th>Cause</th><th></th></tr></thead>
      <tbody>${ls.map((l) => {
        const c = causeOf(l);
        return `<tr class="click" tabindex="0" data-act="openLine" data-id="${l.id}">
          <td>${l.id}<div class="muted">PO ${esc(l.po)}</div></td>
          <td><strong>${esc(l.desc)}</strong><div class="muted">${esc(l.supplier.name)} · ${esc(l.family)}</div></td>
          <td>${clsChip(l.cls)}</td><td class="num">${l.daysLate}${l.received ? '' : '<div><span class="chip warn">Still open</span></div>'}</td>
          <td class="num">${l.stopH}</td><td class="num">${l.exp ? moneyFull(l.exp) : '0'}</td>
          <td><span class="chip ${c.kind === 'none' ? 'warn' : ''}">${esc(c.label)}</span></td><td>${noteOf(l) ? '<span title="Has a note">📝</span>' : ''}</td></tr>`;
      }).join('') || '<tr><td colspan="8" class="muted">No lines match.</td></tr>'}</tbody>
    </table></div>`;
  }

  function lineDialog(l) {
    const c = causeOf(l);
    const n = noteOf(l);
    const others = LINES.filter((x) => x.supplierId === l.supplierId && x.id !== l.id && noteOf(x)).slice(-4);
    const isDesign = (S.tags[l.id] || '') === 'Design change' || (n && /revision/i.test(n.text));
    const relTxt = l.planned ? `Not released. Release by ${fmtD(l.releaseBy)}.` : l.buyerLateBy ? `${fmtD(l.releaseDate)}. Released ${l.buyerLateBy} days after the latest release date (${fmtDs(l.releaseBy)}).` : `${fmtD(l.releaseDate)}. On time (latest release date ${fmtDs(l.releaseBy)}).`;
    const shipTxt = l.planned ? 'none' : `Promised ${fmtD(l.promisedShip)}, actual ${l.actualShip ? fmtD(l.actualShip) : 'not shipped yet'}.${l.supplierLateBy ? ` ${l.supplierLateBy} days after the promise.` : ''}`;
    return `
    <div class="dlg-h"><h2 id="dlg-title">${l.id} · ${esc(l.desc)}</h2>${clsChip(l.cls)}<button class="btn" data-act="close">Close</button></div>
    <div class="dlg-b">
      <dl class="kv">
        <dt>Supplier</dt><dd>${esc(l.supplier.name)} · assigned to ${esc(nameOf(workerOf(l)))}${l.supplier.prevBuyerId ? ` (was ${esc(BUY[l.supplier.prevBuyerId].name)})` : ''}</dd>
        <dt>Part</dt><dd>${esc(l.pnShown)}${l.pnShown !== l.pn ? ` <span class="chip warn">item master: ${esc(l.pn)}</span>` : ''} · ${esc(l.family)}</dd>
        <dt>Build (kit)</dt><dd>${esc(l.buildId)}, kit date ${fmtD(l.needDate)} (${cw(l.needDate)})</dd>
        <dt>Order</dt><dd>${l.po ? 'PO ' + esc(l.po) + ' · ' : ''}${l.qty} × ${moneyFull(l.unit)} = ${moneyFull(l.value)} · ${esc(l.poType)}</dd>
        <dt>Need date</dt><dd>${fmtD(l.needDate)} (lead time ${l.leadDays} days)</dd>
        <dt>PO release</dt><dd>${relTxt}</dd>
        <dt>Supplier ship</dt><dd>${shipTxt}</dd>
        <dt>Receipt</dt><dd>${l.received ? fmtD(l.receiptDate) : 'Not received'}${l.late ? ` · <strong>${l.daysLate} days late</strong>` : ''}</dd>
        ${l.late ? `<dt>Impact</dt><dd>${l.stopH} line stop hours · expedite ${moneyFull(l.exp)}${l.wait ? ` · waiting kit ${moneyFull(l.wait)}` : ''}</dd>
        <dt>Cause</dt><dd><span class="chip ${c.kind === 'none' ? 'warn' : ''}">${esc(c.label)}</span></dd>` : ''}
      </dl>
      ${l.late && c.kind !== 'auto' ? `<h3>Record the cause</h3><div class="row">${TAGS.map((t) => `<button class="btn ${c.text === t ? 'primary' : ''}" data-act="tag" data-id="${l.id}" data-tag="${t}">${t}</button>`).join('')}</div>` : ''}
      <h3>Note</h3>
      ${n ? `<div class="note-box"><div>${esc(n.text)}</div><div class="muted">${esc(BUY[n.by] ? BUY[n.by].name : n.by)} · ${fmtD(n.date)}</div></div>` : '<p class="muted">No note on this line.</p>'}
      <textarea id="note-text" placeholder="Add a short note. It comes back when you open this supplier or part again." aria-label="Note"></textarea>
      <div class="row end" style="margin-top:8px"><button class="btn" data-act="report" data-line="${l.id}">Report a discrepancy</button><button class="btn primary" data-act="saveNote" data-id="${l.id}">Save note</button></div>
      ${others.length ? `<h3>Other notes on ${esc(l.supplier.name)}</h3>${others.map((x) => `<div class="note-box"><div>${esc(noteOf(x).text)}</div><div class="muted">${x.id} · ${esc(BUY[noteOf(x).by] ? BUY[noteOf(x).by].name : '')} · ${fmtD(noteOf(x).date)}</div></div>`).join('')}` : ''}
      ${isDesign ? `<h3>Actions</h3><div class="list-item"><div class="grow"><div class="t">Draft a notice to the suppliers of this part</div><div class="why">A drawing revision was issued after the PO.</div></div>${agentChip('info', 'buyer decides')}<button class="btn" data-act="action" data-item="line:${l.id}" data-ap="notice">Open</button></div>` : ''}
    </div>`;
  }

  /* ----- What the misses cost, and line stops by class (Analysis) ----- */
  function missesHtml(sc) {
    const H = sum(sc, (l) => l.stopH);
    const stopC = H * RATE, exp = sum(sc, (l) => l.exp), wait = sum(sc, (l) => l.wait);
    const total = stopC + exp + wait;
    const stops = sc.filter((l) => l.stopH > 0);
    const bc = stops.filter((l) => l.cls !== 'A');
    const parts3 = [['Line stop', stopC, `${H} h × ${moneyFull(RATE)}`], ['Expedite', exp, 'Freight, overtime, premium'], ['Waiting kits', wait, `Kit value × ${Math.round(CARRY * 100)}% × days late ÷ 365`]];
    const bars = (rows) => {
      const top = Math.max(...rows.map((x) => x.n));
      return `<div class="bars">${rows.map((x) => `<div class="b ${top && x.n === top ? 'hot' : ''}"><span>${x.name}<small>${x.sub}</small></span><i><u style="width:${top ? (100 * x.n) / top : 0}%"></u></i><b>${x.v}</b></div>`).join('')}</div>`;
    };
    const cls = ['A', 'B', 'C'].map((c) => { const x = stops.filter((l) => l.cls === c); return { c, s: x.length, h: sum(x, (l) => l.stopH) }; });
    return `
    <div class="grid cols2 split">
      <div class="card">
        <h2>What the misses cost</h2>
        ${bars(parts3.map((x) => ({ name: x[0], n: x[1], sub: `${pct(x[1], total)} · ${x[2]}`, v: money(x[1]) })))}
        <p class="total"><strong>Total</strong><strong>${money(total)}</strong></p>
        <p class="muted">Not counted: customer penalties, lost sales, late machine shipments.</p>
      </div>
      <div class="card">
        <h2>Line stops by class of the part that arrived last</h2>
        ${bars(cls.map((r) => ({ name: 'Class ' + r.c, n: r.h, sub: `${r.s} stops`, v: `${r.h} h` })))}
        <p class="muted">${stops.length ? `${bc.length} of ${stops.length} stops waited for a class B or C part. Every build needs its whole kit, so a cheap part stops the line as hard as an expensive one.` : 'No stops in this period.'}</p>
        <h3>Inputs (assumptions)</h3>
        <p class="muted">${moneyFull(RATE)} per line stop hour (placeholder, no benchmark). Carrying rate ${Math.round(CARRY * 100)}% a year (no source yet).</p>
      </div>
    </div>`;
  }

  /* ----- Patterns ----- */
  function rPatterns() {
    const sc = scope();
    const tabs = [['supplier', 'Supplier'], ['family', 'Part family'], ['cause', 'Cause'], ['class', 'Class']];
    const sup = S.patTab === 'supplier';
    const key = { supplier: (l) => l.supplier.name, family: (l) => l.family, class: (l) => 'Class ' + l.cls, cause: (l) => causeOf(l).text }[S.patTab];
    let rows;
    if (S.patTab === 'cause') {
      rows = [...groupBy(sc.filter((l) => l.late), key)].map(([k, a]) => ({ k, n: a.length, late: a.length, h: sum(a, (l) => l.stopH), c: sum(a, (l) => l.cost) }));
      rows.sort((a, b) => b.late - a.late);
    } else {
      const f = sup ? supplierSideLate : (l) => l.late;
      rows = [...groupBy(sc, key)].map(([k, a]) => ({ k, n: a.length, late: a.filter(f).length, v: sum(a, (l) => l.value), lv: sum(a.filter(f), (l) => l.value), h: sum(a, (l) => l.stopH), c: sum(a, (l) => l.cost) }));
      if (sup) rows = rows.filter((r) => r.n >= 5);
      rows.sort((a, b) => (S.patTab === 'class' ? a.k.localeCompare(b.k) : b.late / b.n - a.late / a.n || b.late - a.late));
      if (sup) rows = rows.slice(0, 12);
    }
    const byCls = S.patTab === 'class';
    const val = (r) => (S.patTab === 'cause' ? r.late : r.late / r.n);
    const maxv = Math.max(0.0001, ...rows.map(val));
    const stops = sc.filter((l) => l.stopH > 0).sort((a, b) => b.stopH - a.stopH).slice(0, 10);
    return `
    <h1>Analysis</h1>
    <p class="lede">${esc(viewName())}. Cuts of the late deliveries.</p>
    ${periodBar()}
    <div class="row" style="margin:10px 0"><span class="seg">${tabs.map(([id, n]) => `<button data-act="set" data-k="patTab" data-v="${id}" aria-pressed="${S.patTab === id}">${n}</button>`).join('')}</span></div>
    ${patternNote(sc)}
    <div class="tablewrap"><table>
      <thead><tr><th>${tabs.find((t) => t[0] === S.patTab)[1]}</th>${S.patTab === 'cause' ? '' : `<th class="num">Deliveries due</th>${byCls ? '<th class="num">Value</th>' : ''}`}<th class="num">${sup ? 'Late, supplier side' : 'Late'}</th>${byCls ? '<th class="num">Late value</th>' : ''}${S.patTab === 'cause' ? '' : `<th class="num">${sup ? 'Share' : 'Late %'}</th>`}<th style="width:22%"></th><th class="num">Stop h</th><th class="num">Cost</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.k)}</td>${S.patTab === 'cause' ? '' : `<td class="num">${r.n}</td>${byCls ? `<td class="num">${money(r.v)}</td>` : ''}`}<td class="num">${r.late}</td>${byCls ? `<td class="num">${money(r.lv)}</td>` : ''}${S.patTab === 'cause' ? '' : `<td class="num">${pct(r.late, r.n)}</td>`}
          <td><div class="bar ${val(r) === maxv ? 'bad' : ''}"><i style="width:${(100 * val(r)) / maxv}%"></i></div></td><td class="num">${r.h}</td><td class="num">${money(r.c)}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No data.</td></tr>'}</tbody>
    </table></div>
    ${byCls ? '<p class="muted">Class is set by line value. A is the top group of lines, about 65% of the value.</p>' : ''}
    ${missesHtml(sc)}
    <h2>Top ten delays by line stop hours</h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Line</th><th>Part and supplier</th><th>Class</th><th class="num">Days late</th><th class="num">Stop h</th><th>Cause</th></tr></thead>
      <tbody>${stops.map((l) => `<tr class="click" tabindex="0" data-act="openLine" data-id="${l.id}"><td>${l.id}</td>
        <td><strong>${esc(l.desc)}</strong><div class="muted">${esc(l.supplier.name)}</div></td><td>${clsChip(l.cls)}</td><td class="num">${l.daysLate}</td>
        <td class="num">${l.stopH}</td><td><span class="chip ${causeOf(l).kind === 'none' ? 'warn' : ''}">${esc(causeOf(l).label)}</span></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No stops.</td></tr>'}</tbody>
    </table></div>`;
  }

  function patternNote(sc) {
    if (S.patTab === 'supplier') {
      const g = [...groupBy(sc, (l) => l.supplier.name)].filter(([, a]) => a.length >= 5)
        .map(([k, a]) => [k, a.length, a.filter(supplierSideLate).length]).sort((a, b) => b[2] / b[1] - a[2] / a[1])[0];
      return g ? `<div class="note-box warn"><strong>${esc(g[0])}</strong> is late on ${g[2]} of ${g[1]} deliveries (${pct(g[2], g[1])}), not counting lines we released late.</div>` : '';
    }
    if (S.patTab === 'family' || S.patTab === 'cause') {
      const bl = sc.filter((l) => l.late && (l.auto === 'Buyer' || l.auto === 'Both'));
      const fam = [...groupBy(bl, (l) => l.family)].sort((a, b) => b[1].length - a[1].length)[0];
      if (!fam) return '';
      const total = sc.filter((l) => l.late && l.family === fam[0]).length;
      const byB = [...groupBy(fam[1], (l) => l.buyerId)].sort((a, b) => b[1].length - a[1].length)[0];
      return `<div class="note-box warn"><strong>${esc(fam[0])}</strong>: ${fam[1].length} of ${total} late lines were released after the latest release date. ${byB[1].length} of them were placed by ${esc(BUY[byB[0]].name)}.</div>`;
    }
    const all = sc.filter((l) => l.stopH > 0);
    const bc = all.filter((l) => l.cls !== 'A');
    return `<div class="note-box warn">Class A is ${pct(sc.filter((l) => l.late && l.cls === 'A').length, sc.filter((l) => l.late).length)} of the late lines. ${bc.length} of ${all.length} line stops waited for a class B or C part.</div>`;
  }

  /* ----- Open orders: this quarter and next quarter ----- */
  function recent13() {
    const w = { from: addD(NOW, -90), to: NOW };
    const h = INC.filter((l) => inPeriod(l, w));
    const rate = {};
    groupBy(h, (l) => l.supplierId).forEach((a, k) => { rate[k] = { n: a.length, late: a.filter(supplierSideLate).length }; });
    const repeat = new Set(Object.keys(rate).filter((k) => rate[k].n >= 5 && rate[k].late / rate[k].n >= 0.6));
    const buyerFam = new Set();
    groupBy(h.filter((l) => l.late), (l) => l.family).forEach((a, f) => { const b = a.filter((l) => l.auto === 'Buyer' || l.auto === 'Both').length; if (b >= 6 && b / a.length >= 0.5) buyerFam.add(f); });
    const lateParts = new Set(h.filter((l) => l.late).map((l) => l.pn));
    const notes = new Set(LINES.filter((l) => noteOf(l) && /revision/i.test(noteOf(l).text)).map((l) => l.pn));
    const used = new Set(h.map((l) => l.pn));
    return { rate, repeat, buyerFam, stable: (pn) => used.has(pn) && !lateParts.has(pn) && !notes.has(pn) };
  }

  function quarterWindow() {
    if (S.oq === 'next') { const s = addD(qEnd(NOW), 1); return { from: s, to: qEnd(s), label: qName(s) }; }
    return { from: addD(NOW, 1), to: qEnd(NOW), label: qName(NOW) + ', rest of the quarter' };
  }

  function openData() {
    const q = quarterWindow();
    const hi = recent13();
    const mine = LINES.filter(inWork);
    const attention = mine.filter((l) => (l.overdue && included(l)) || (l.atRisk && l.needDate >= q.from && l.needDate <= q.to))
      .filter((l) => S.oq === 'this' || !l.overdue)
      .sort((a, b) => (a.overdue === b.overdue ? a.needDate.localeCompare(b.needDate) : a.overdue ? -1 : 1));
    const toRelease = mine.filter((l) => l.planned && l.releaseBy >= q.from && l.releaseBy <= q.to);
    const act = [], rev = [], auto = [], rest = [];
    toRelease.forEach((l) => {
      const d = diff(l.releaseBy, NOW);
      if (hi.repeat.has(l.supplierId)) rev.push(l);
      else if (d <= 7 || (hi.buyerFam.has(l.family) && d <= 14)) act.push(l);
      else if (l.cls === 'C' && hi.stable(l.pn)) auto.push(l);
      else rest.push(l);
    });
    const grp = (arr, kind) => [...groupBy(arr, (l) => l.supplierId)].map(([sid, ls]) => ({ id: `grp:${kind}:${sid}`, kind, sid, lines: ls.sort((a, b) => a.releaseBy.localeCompare(b.releaseBy)) }))
      .sort((a, b) => a.lines[0].releaseBy.localeCompare(b.lines[0].releaseBy));
    const builds = [...groupBy(mine.filter((l) => l.needDate >= q.from && l.needDate <= q.to), (l) => l.buildId)].map(([bid, ls]) => ({
      b: BLD[bid], n: ls.length, rec: ls.filter((l) => l.received).length, ok: ls.filter((l) => l.open && !l.atRisk).length,
      risk: ls.filter((l) => l.atRisk), plan: ls.filter((l) => l.planned).length,
    })).sort((a, b) => a.b.kitDate.localeCompare(b.b.kitDate));
    return { q, hi, attention, act: grp(act, 'act'), rev: grp(rev, 'rev'), auto: grp(auto, 'auto'), rest, builds };
  }

  const doneChips = (itemId) => Object.keys(S.done).filter((k) => k.startsWith(itemId + '|')).map((k) => `<span class="chip good">✓ ${esc(S.done[k].title)} (simulated)</span>`).join(' ');

  function rOpen() {
    const d = openData();
    const seg = (v, t) => `<button data-act="set" data-k="oq" data-v="${v}" aria-pressed="${S.oq === v}">${t}</button>`;
    const grpRow = (g, why) => {
      const s = SUP[g.sid];
      const first = g.lines[0];
      return `<div class="list-item"><div class="grow">
        <div class="t">${esc(s.name)} <span class="muted">· ${g.lines.length} line${g.lines.length > 1 ? 's' : ''}</span></div>
        <div class="why">${esc(g.lines.slice(0, 3).map((l) => l.desc).join(', '))}${g.lines.length > 3 ? ' and more' : ''}. First release by <strong>${fmtDs(first.releaseBy)}</strong> (${cw(first.releaseBy)}).</div>
        <div class="why">${esc(why(g))}</div><div>${doneChips(g.id)}</div></div>
        <button class="btn" data-act="item" data-item="${g.id}">Actions</button></div>`;
    };
    const whyAct = (g) => {
      const fam = g.lines.some((l) => d.hi.buyerFam.has(l.family));
      const days = diff(g.lines[0].releaseBy, NOW);
      return (days <= 7 ? `Release due in ${days} days.` : '') + (fam ? ' In the last 13 weeks many lines in this part family were released late.' : '');
    };
    const whyRev = (g) => { const r = d.hi.rate[g.sid]; return `Late on ${r.late} of ${r.n} deliveries in the last 13 weeks (${pct(r.late, r.n)}), not counting lines we released late.`; };
    const whyAuto = () => 'Class C, on time on every line in the last 13 weeks, no change after the PO.';
    return `
    <h1>Open orders</h1>
    <p class="lede">${esc(viewName())}. What is on order and what is still to release. Last quarter's misses cannot be fixed, so every action here is for upcoming builds.</p>
    <div class="row" style="margin:10px 0"><span class="seg">${seg('this', 'This quarter')}${seg('next', 'Next quarter')}</span>
      <span class="muted">${esc(d.q.label)}: ${fmtD(d.q.from)} (${cw(d.q.from)}) to ${fmtD(d.q.to)} (${cw(d.q.to)})</span></div>

    <h2>Builds in the quarter</h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Build</th><th>Kit date</th><th class="num">PO lines</th><th class="num">Received</th><th class="num">On order, on track</th><th class="num">At risk</th><th class="num">To release</th></tr></thead>
      <tbody>${d.builds.map((r) => `<tr><td>${esc(r.b.id)}</td><td>${fmtDs(r.b.kitDate)} <span class="muted">${cw(r.b.kitDate)}</span></td><td class="num">${r.n}</td><td class="num">${r.rec}</td><td class="num">${r.ok}</td>
        <td class="num">${r.risk.length ? `<span class="chip bad">${r.risk.length}</span> <span class="muted">${r.risk.map((l) => l.cls).sort().join(' ')}</span>` : '0'}</td><td class="num">${r.plan}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No builds.</td></tr>'}</tbody>
    </table></div>
    <p class="muted">A build needs its whole kit. One part at risk puts the build at risk, whatever its class.</p>

    <h2>On order and needs attention <span class="chip">${d.attention.length}</span></h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Line</th><th>Part and supplier</th><th>Class</th><th>Need date</th><th>Expected</th><th>Status</th><th></th></tr></thead>
      <tbody>${d.attention.map((l) => `<tr><td>${l.id}<div class="muted">PO ${esc(l.po)}</div></td><td><strong>${esc(l.desc)}</strong><div class="muted">${esc(l.supplier.name)} · ${esc(l.buildId)}</div></td>
        <td>${clsChip(l.cls)}</td><td>${fmtDs(l.needDate)}</td><td>${fmtDs(l.expected)}</td>
        <td>${l.overdue ? `<span class="chip bad">Overdue ${l.daysLate} d</span>` : `<span class="chip warn">At risk, ${diff(l.expected, l.needDate)} d late</span>`}${doneChips('open:' + l.id)}</td>
        <td><button class="btn" data-act="item" data-item="open:${l.id}">Actions</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Nothing needs attention.</td></tr>'}</tbody>
    </table></div>

    <h2>To release</h2>
    <div class="grid cols3">
      <section class="card"><h3 style="margin-top:0">Act first <span class="chip">${d.act.length}</span></h3>${d.act.slice(0, S.actAll ? 999 : 8).map((g) => grpRow(g, whyAct)).join('') || '<p class="muted">Nothing here.</p>'}
        ${d.act.length > 8 ? `<button class="btn" data-act="actAll">${S.actAll ? 'Show fewer' : `Show all ${d.act.length}`}</button>` : ''}</section>
      <section class="card"><h3 style="margin-top:0">Review or replace <span class="chip">${d.rev.length}</span></h3>${d.rev.map((g) => grpRow(g, whyRev)).join('') || '<p class="muted">Nothing here.</p>'}</section>
      <section class="card"><h3 style="margin-top:0">Safe to automate <span class="chip">${d.auto.length}</span></h3><p class="muted">Many ERPs can already do this. Check if yours does.</p>${d.auto.map((g) => grpRow(g, whyAuto)).join('') || '<p class="muted">Nothing here.</p>'}</section>
    </div>
    <p class="muted" style="margin-top:8px">${d.rest.length} more lines to release are not flagged.</p>
    ${trackerHtml()}`;
  }

  /* ----- Data check: everyone but the plain buyers sees it, only the Team lead approves a fix ----- */
  const ISSUE = { format: 'Part number not in the item master', dup: 'Same PO line key twice', unit: 'Unit differs: PO each, receipt box of 12' };

  function rCheck() {
    const f = S.dc;
    let ls = LINES.filter((l) => !l.planned);
    if (f.issuesOnly) ls = ls.filter((l) => l.dq || S.reports.some((r) => r.line === l.id));
    if (f.buyer !== 'all') ls = ls.filter((l) => l.curBuyerId === f.buyer);
    if (f.supplier !== 'all') ls = ls.filter((l) => l.supplierId === f.supplier);
    if (f.q) { const q = f.q.toLowerCase(); ls = ls.filter((l) => [l.id, l.po, l.pnShown, l.pn, l.desc, l.supplier.name].join(' ').toLowerCase().includes(q)); }
    ls.sort((a, b) => b.needDate.localeCompare(a.needDate));
    const total = ls.length;
    ls = ls.slice(0, f.limit);
    const open = S.reports.filter((r) => r.status === 'open');
    const fmtRows = LINES.filter((l) => l.dq === 'format' && !S.fixes[l.id]);
    const status = (l) => (l.planned ? 'To release' : l.received ? (l.late ? 'Received late' : 'Received') : l.overdue ? 'Overdue' : l.atRisk ? 'At risk' : 'On order');
    const lead = has('lead');
    const fix = (l) => {
      if (!lead) return `<button class="btn" data-act="report" data-line="${l.id}">Report</button>`;
      if (l.dq === 'format') return S.fixes[l.id] ? `<span class="chip good">Matched</span> <button class="btn" data-act="unfix" data-id="${l.id}">Undo</button>` : `<button class="btn" data-act="fix" data-id="${l.id}">Match to ${esc(l.pn)}</button>`;
      if (l.dq === 'dup') return S.dup[l.key] === l.id ? '<span class="chip good">Kept</span>' : S.dup[l.key] ? '<span class="chip">Left out</span>' : `<button class="btn" data-act="pickDup" data-key="${esc(l.key)}" data-id="${l.id}">Keep this row</button>`;
      if (l.dq === 'unit') return '<span class="muted">Ask the plant. Not summed, not converted.</span>';
      return '';
    };
    const opt = (v, t, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(t)}</option>`;
    return `
    <h1>Data check</h1>
    <p class="lede">Every PO line, every supplier. The ${AGENT.info[0].toLowerCase()} flags rows that do not join cleanly. Nothing changes until ${lead ? 'you approve' : 'the Team lead approves'} it. Source: ${esc(M.meta.source)}, as of ${fmtD(NOW)}.</p>
    <h2>Reported discrepancies <span class="chip">${open.length}</span></h2>
    ${S.reports.length ? `<div class="tablewrap"><table><thead><tr><th>From</th><th>Line</th><th>Issue</th><th>Note</th><th>Status</th><th></th></tr></thead><tbody>
      ${S.reports.map((r, i) => `<tr><td>${esc(nameOf(r.by))}</td><td>${esc(r.line || r.ref)}</td><td>${esc(r.issue)}</td><td>${esc(r.note)}</td>
        <td>${r.status === 'open' ? '<span class="chip warn">Open</span>' : `<span class="chip">${esc(r.status)}</span>`}</td>
        <td>${lead && r.status === 'open' ? `<button class="btn" data-act="rep" data-i="${i}" data-s="Fixed">Mark fixed</button> <button class="btn" data-act="rep" data-i="${i}" data-s="Dismissed">Dismiss</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">No reports yet.</p>'}
    <h2>PO lines</h2>
    <div class="row" style="margin:8px 0">
      <label class="row" style="gap:6px"><input type="checkbox" data-act="dcIssues" ${f.issuesOnly ? 'checked' : ''}> Only rows with an issue or a report</label>
      <select data-act="dcBuyer" aria-label="Buyer">${opt('all', 'All buyers', f.buyer)}${M.buyers.map((b) => opt(b.id, b.name, f.buyer)).join('')}</select>
      <select data-act="dcSup" aria-label="Supplier">${opt('all', 'All suppliers', f.supplier)}${M.suppliers.map((s) => opt(s.id, s.name, f.supplier)).join('')}</select>
      <input type="search" data-act="dcQ" placeholder="Search PO, part, line" value="${esc(f.q)}" aria-label="Search">
      ${lead && fmtRows.length ? `<button class="btn" data-act="fixAll">Match all ${fmtRows.length} part numbers</button>` : ''}
      <span class="sp"></span><span class="muted">${total} rows</span>
    </div>
    <div class="tablewrap"><table>
      <thead><tr><th>Line</th><th>PO</th><th>Part as on the PO</th><th>Supplier</th><th>Buyer</th><th>Need</th><th>Status</th><th>Issue</th><th></th></tr></thead>
      <tbody>${ls.map((l) => `<tr><td>${l.id}</td><td>${esc(l.po)}</td><td>${esc(l.pnShown)}<div class="muted">${esc(l.desc)}</div></td><td>${esc(l.supplier.name)}</td><td>${esc(BUY[l.curBuyerId].name)}</td>
        <td>${fmtDs(l.needDate)}</td><td>${status(l)}</td><td>${l.dq ? esc(ISSUE[l.dq]) : S.reports.some((r) => r.line === l.id) ? 'Reported' : ''}</td><td>${fix(l)}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No rows.</td></tr>'}</tbody>
    </table></div>
    ${total > ls.length ? `<div class="row end" style="margin-top:8px"><button class="btn" data-act="dcMore">Show more</button></div>` : ''}`;
  }

  /* ---------- shared helpers for the persona screens ---------- */
  const STD = (l) => PART[l.pn].unit;                       // standard cost = item master price
  const ppvOf = (l) => (l.unit - STD(l)) * l.qty;           // positive = unfavorable
  const modelOf = (l) => BLD[l.buildId].model;
  const qKey = (s) => qName(s);
  function hrand(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; }
  const kv = (label, value, sub) => `<div class="card tile"><div class="l">${label}</div><div class="v">${value}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
  const sign = (n) => (n > 0 ? '+' : '') + money(n);

  /* ----- Finance ----- */
  function rFinance() {
    const p = period();
    const all = LINES.filter((l) => !l.planned && included(l));
    const placed = all.filter((l) => l.releaseDate >= p.from && l.releaseDate <= p.to);
    const recd = all.filter((l) => l.received && l.receiptDate >= p.from && l.receiptDate <= p.to);
    const due = INC.filter((l) => inPeriod(l, p));
    const ppv = sum(recd, ppvOf);
    const exp = sum(due, (l) => l.exp);
    const stop = sum(due, (l) => l.stopH) * RATE;
    const early = recd.filter((l) => diff(l.needDate, l.receiptDate) > 7);
    const earlyCost = sum(early, (l) => l.value * CARRY * diff(l.needDate, l.receiptDate) / 365);
    // quarters: two before, this one, next one
    const q0 = qStart(NOW);
    const q1 = qStart(addD(q0, -1));
    const qs = [qStart(addD(q1, -1)), q1, q0];
    const qRows = qs.map((s) => {
      const e = qEnd(s);
      const pl = all.filter((l) => l.releaseDate >= s && l.releaseDate <= e);
      const rc = all.filter((l) => l.received && l.receiptDate >= s && l.receiptDate <= e);
      const du = INC.filter((l) => l.needDate >= s && l.needDate <= e);
      return { q: qName(s), partial: e > NOW, from: s, pl: sum(pl, (l) => l.value), rc: sum(rc, (l) => l.value), ppv: sum(rc, ppvOf), exp: sum(du, (l) => l.exp), stop: sum(du, (l) => l.stopH) * RATE };
    });
    // expedite by who caused it
    const byCause = [['Supplier', 'Supplier shipped late. Check the contract: the cost may be claimed back.'], ['Both', 'Our release was late and the supplier shipped late.'], ['Buyer', 'We released the PO late. Our own cost.'], ['Other', 'Quality, demand change, design change or not explained.']]
      .map(([k, why]) => { const x = due.filter((l) => l.exp > 0 && (k === 'Other' ? !l.auto : l.auto === k)); return { k, why, n: x.length, v: sum(x, (l) => l.exp) }; });
    // open commitments by need date
    const open = LINES.filter((l) => l.open && included(l));
    const nq = addD(qEnd(NOW), 1);
    const buckets = [['Overdue (need date passed)', (l) => l.needDate <= NOW], ['Rest of ' + qName(NOW), (l) => l.needDate > NOW && l.needDate < nq], [qName(nq), (l) => l.needDate >= nq && l.needDate <= qEnd(nq)], ['Later', (l) => l.needDate > qEnd(nq)]]
      .map(([k, f]) => { const x = open.filter(f); return { k, n: x.length, v: sum(x, (l) => l.value) }; });
    const plannedVal = sum(LINES.filter((l) => l.planned && l.releaseBy <= qEnd(nq)), (l) => l.value);
    // top PPV parts in period
    const byPart = [...groupBy(recd, (l) => l.pn)].map(([pn, ls]) => ({ pn, desc: PART[pn].desc, cls: PART[pn].cls, v: sum(ls, ppvOf), q: sum(ls, (l) => l.qty) }))
      .filter((r) => Math.abs(r.v) > 0.5).sort((a, b) => b.v - a.v);
    const bySup = [...groupBy(due.filter((l) => l.exp > 0), (l) => l.supplier.name)].map(([k, ls]) => ({ k, n: ls.length, v: sum(ls, (l) => l.exp) })).sort((a, b) => b.v - a.v).slice(0, 6);
    return `
    <h1>Finance</h1>
    <p class="lede">${esc(viewName())}. All suppliers, all buyers. Money spent, money at risk and money lost to misses.</p>
    ${periodBar('Order value placed counts by release date, receipts by receipt date, misses by need date.')}
    <div class="grid tiles">
      ${kv('Order value placed', money(sum(placed, (l) => l.value)), `${new Set(placed.map((l) => l.po)).size} POs`)}
      ${kv('Received (goods receipt)', money(sum(recd, (l) => l.value)), `${recd.length} PO lines`)}
      ${kv('Purchase price variance', sign(ppv), ppv > 0 ? 'Unfavorable: paid above standard cost' : 'Favorable: paid below standard cost')}
      ${kv('Expedite and premium freight', money(exp), `${due.filter((l) => l.exp > 0).length} lines`)}
      ${kv('Line stop cost', money(stop), `${sum(due, (l) => l.stopH)} h × ${moneyFull(RATE)}`)}
      ${kv('Early receipts, carrying cost', money(earlyCost), `${early.length} lines received more than 7 days early`)}
    </div>

    <h2>By quarter</h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Quarter</th><th class="num">Order value placed</th><th class="num">Received</th><th class="num">PPV</th><th class="num">Expedite</th><th class="num">Line stop cost</th></tr></thead>
      <tbody>${qRows.map((r) => `<tr><td>${r.q}${r.partial ? ' <span class="muted">to date</span>' : ''}${r.from < DATA_FROM ? ' <span class="chip warn">partial data</span>' : ''}</td><td class="num">${money(r.pl)}</td><td class="num">${money(r.rc)}</td><td class="num">${sign(r.ppv)}</td><td class="num">${money(r.exp)}</td><td class="num">${money(r.stop)}</td></tr>`).join('')}</tbody>
    </table></div>

    <div class="grid cols2 split">
      <div class="card">
        <h3 style="margin-top:0">Expedite: who caused it</h3>
        <table><tbody>${byCause.map((r) => `<tr><td><strong>${r.k}</strong><div class="muted">${r.why}</div></td><td class="num">${r.n}</td><td class="num">${money(r.v)}</td></tr>`).join('')}</tbody></table>
        <h3>Expedite by supplier</h3>
        <table><tbody>${bySup.map((r) => `<tr><td>${esc(r.k)}</td><td class="num">${r.n}</td><td class="num">${money(r.v)}</td></tr>`).join('') || '<tr><td class="muted">None in this period.</td></tr>'}</tbody></table>
      </div>
      <div class="card">
        <h3 style="margin-top:0">Open commitments (cash going out)</h3>
        <table><tbody>${buckets.map((r) => `<tr><td>${r.k}</td><td class="num">${r.n} lines</td><td class="num">${money(r.v)}</td></tr>`).join('')}
          <tr><td>Planned, not released yet, through ${qName(nq)}</td><td></td><td class="num">${money(plannedVal)}</td></tr></tbody></table>
        <p class="muted">Open POs are released and not received. Counted at PO price, by need date.</p>
      </div>
    </div>

    <h2>Purchase price variance by part</h2>
    <p class="muted">PPV = (price paid − standard cost) × quantity received. Positive is unfavorable. Standard cost here is the item master price.</p>
    <div class="tablewrap"><table>
      <thead><tr><th>Part</th><th>Class</th><th class="num">Qty received</th><th class="num">PPV</th></tr></thead>
      <tbody>${byPart.slice(0, 5).concat(byPart.slice(-3).reverse().filter((r) => r.v < 0 && !byPart.slice(0, 5).includes(r))).map((r) => `<tr><td>${esc(r.desc)} <span class="muted">${esc(r.pn)}</span></td><td>${clsChip(r.cls)}</td><td class="num">${r.q.toLocaleString('en-US')}</td><td class="num ${r.v > 0 ? 'bad-t' : 'ok'}">${sign(r.v)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No receipts in this period.</td></tr>'}</tbody>
    </table></div>

    <div class="callout">
      <strong>Not in the synthetic data yet</strong>
      <p class="muted">Supplier invoices (goods received not invoiced, three-way match, payment terms), inventory on hand (inventory turns, excess and obsolete stock), budgets and savings targets. These come with the working simulator.</p>
    </div>`;
  }

  /* ----- Sourcing ----- */
  function srcParts() {
    const used = groupBy(INC.filter((l) => l.needDate > addD(NOW, -91)), (l) => l.pn);
    return M.parts.filter((p) => p.cls !== 'A' && used.has(p.pn)).map((p) => ({ p, qty13: sum(used.get(p.pn), (l) => l.qty) }))
      .sort((a, b) => b.qty13 * b.p.unit - a.qty13 * a.p.unit);
  }

  function whatIf(part, qty13, inputs) {
    const given = inputs || S.srcIn;
    const g = (k, d) => (given[k] !== undefined && given[k] !== '' ? Number(given[k]) : d);
    const D = g('D', qty13 * 4);
    const p = g('p', part.unit);
    const S0 = g('S', 42);
    const h = g('h', 22) / 100;
    const moq = g('moq', part.moq);
    const cap = g('cap', part.cls === 'C' ? 26 : 13);
    const br = [0, 1].map((i) => ({ qty: g('q' + i, part.breaks[i] ? part.breaks[i].qty : moq * (i ? 4 : 2)), d: g('d' + i, part.breaks[i] ? part.breaks[i].discount * 100 : 0) / 100 }));
    const opts = [{ qty: moq, d: 0, cur: true }].concat(br).filter((o) => o.qty > 0);
    const rows = opts.map((o) => {
      const pr = p * (1 - o.d);
      const buy = D * pr, ord = (D / o.qty) * S0, car = (o.qty / 2) * pr * h;
      return Object.assign({}, o, { pr, buy, ord, car, tot: buy + ord + car, avg: (o.qty / 2) * pr, cover: (o.qty / D) * 52 });
    });
    const base = rows[0];
    rows.forEach((r) => {
      r.save = base.tot - r.tot; r.extra = r.avg - base.avg; r.ratio = r.extra > 0 ? r.save / r.extra : null;
      r.be = r.cur ? null : Math.max(0, (h * (r.qty - base.qty) / 2 - S0 * D * (1 / base.qty - 1 / r.qty) / p) / (D + h * r.qty / 2));
      r.flags = [];
      if (r.cover > cap) r.flags.push(`Over ${cap} weeks of cover`);
      if (part.size === 'Large' && r.qty > base.qty) r.flags.push('Large part: needs warehouse space');
    });
    return { D, p, S0, h, moq, cap, br, rows };
  }

  function rSourcing() {
    const tabs = [['overview', 'Overview'], ['whatif', 'MOQ and price breaks'], ['suppliers', 'Supplier scorecard'], ['risk', 'Supply risk']];
    const seg = `<span class="seg">${tabs.map(([id, n]) => `<button data-act="set" data-k="srcTab" data-v="${id}" aria-pressed="${S.srcTab === id}">${n}</button>`).join('')}</span>`;
    let body = '';
    if (S.srcTab === 'suppliers') body = srcSuppliers();
    else if (S.srcTab === 'risk') body = srcRisk();
    else if (S.srcTab === 'whatif') body = srcWhatIf();
    else body = srcOverview();
    return `<h1>Sourcing</h1><p class="lede">${esc(viewName())}. All suppliers. Try changes before you pursue them.</p>
    <div class="row" style="margin:10px 0">${seg}</div>${body}`;
  }

  const openDesignChange = (pn) => LINES.some((l) => l.pn === pn && noteOf(l) && /revision/i.test(noteOf(l).text));

  /* The first page of sourcing: price breaks that pay off at today's usage, and suppliers with late orders on the way. */
  function srcOverview() {
    const breaks = srcParts().filter((x) => !openDesignChange(x.p.pn)).map((x) => {
      const best = whatIf(x.p, x.qty13, {}).rows.filter((o) => !o.cur && o.save > 0 && !o.flags.some((f) => f.startsWith('Over'))).sort((a, b) => b.save - a.save)[0];
      return best && { p: x.p, best };
    }).filter(Boolean).sort((a, b) => b.best.save - a.best.save);
    const top = breaks.slice(0, 8);
    const sups = supplierRows().filter((x) => x.risk > 0).sort((a, b) => b.risk - a.risk || a.otd - b.otd);
    return `<h2>Price breaks worth asking for <span class="chip">${breaks.length}</span></h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Part</th><th class="num">MOQ today</th><th class="num">Order quantity</th><th class="num">Discount</th><th class="num">Saves a year</th><th class="num">Extra stock</th><th></th></tr></thead>
      <tbody>${top.map((x) => `<tr><td><strong>${esc(x.p.desc)}</strong> <span class="muted">${esc(x.p.pn)}</span></td><td class="num">${x.p.moq.toLocaleString('en-US')}</td><td class="num">${x.best.qty.toLocaleString('en-US')}</td><td class="num">${+(x.best.d * 100).toFixed(1)}%</td>
        <td class="num ok">${moneyFull(x.best.save)}</td><td class="num">${moneyFull(x.best.extra)}</td><td class="num"><button class="btn" data-act="srcOpen" data-pn="${esc(x.p.pn)}">Open</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">None at today\'s usage.</td></tr>'}</tbody>
    </table></div>
    ${breaks.length > top.length ? `<p class="muted">The ${top.length} largest savings are shown.</p>` : ''}
    <h2>Suppliers at risk <span class="chip">${sups.length}</span></h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Supplier</th><th>Buyer</th><th class="num">Orders expected late, any date</th><th class="num">On time, 13 weeks</th><th class="num">Single-source parts</th></tr></thead>
      <tbody>${sups.map((x) => `<tr><td><strong>${esc(x.s.name)}</strong></td><td>${esc(BUY[x.s.buyerId].name)}</td><td class="num">${x.risk}</td><td class="num ${x.otd < 0.8 ? 'bad-t' : ''}">${Math.round(x.otd * 100)}%</td><td class="num">${x.single || ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">None.</td></tr>'}</tbody>
    </table></div>`;
  }

  function srcWhatIf() {
    const list = srcParts();
    if (!S.srcPart || !list.some((x) => x.p.pn === S.srcPart)) S.srcPart = (list.find((x) => x.p.cls === 'C') || list[0]).p.pn;
    const it = list.find((x) => x.p.pn === S.srcPart);
    const part = it.p;
    const w = whatIf(part, it.qty13);
    const sup = M.suppliers.filter((s) => part.approved.includes(s.id));
    const stops = INC.filter((l) => l.pn === part.pn && l.stopH > 0 && l.needDate > addD(NOW, -91));
    const design = LINES.some((l) => l.pn === part.pn && noteOf(l) && /revision/i.test(noteOf(l).text));
    const inp = (k, v, label, step, unit) => `<label class="fld"><span>${label}</span><span class="row" style="gap:4px"><input type="number" data-si="${k}" value="${esc(+Number(v).toFixed(4))}" step="${step || 'any'}" min="0">${unit ? `<span class="muted">${unit}</span>` : ''}</span></label>`;
    const props = rankProps();
    return `
    <div class="grid cols2">
      <div class="card">
        <label class="fld"><span>Part</span><select data-act="srcPart">${list.map((x) => `<option value="${x.p.pn}" ${x.p.pn === S.srcPart ? 'selected' : ''}>${esc(x.p.desc)} · ${x.p.pn} · class ${x.p.cls}</option>`).join('')}</select></label>
        <p class="muted">${esc(part.family)} · ${esc(part.size)} part · suppliers: ${sup.map((s) => `${esc(s.name)} (${s.region})`).join(', ')}${sup.length === 1 ? ' <span class="chip bad">single source</span>' : ''}</p>
        <p class="muted">Line stops caused by this part in the last 13 weeks: <strong>${stops.length}</strong>${stops.length ? `, ${sum(stops, (l) => l.stopH)} h, ${money(sum(stops, (l) => l.stopH) * RATE)}` : ''}. ${design ? '<span class="chip warn">Open design change: do not stock deep</span>' : ''}</p>
      </div>
      <div class="card">
        <div class="inputs">
          ${inp('D', w.D, 'Usage a year', 1, 'pcs')}${inp('p', w.p, 'Unit price today', 'any', '$')}
          ${inp('moq', w.moq, 'MOQ today', 1, 'pcs')}${inp('S', w.S0, 'Cost per PO', 1, '$')}
          ${inp('h', w.h * 100, 'Carrying rate', 1, '% a year')}${inp('cap', w.cap, 'Cover limit', 1, 'weeks')}
          ${inp('q0', w.br[0].qty, 'Price break 1', 1, 'pcs')}${inp('d0', w.br[0].d * 100, 'Discount 1', 0.5, '%')}
          ${inp('q1', w.br[1].qty, 'Price break 2', 1, 'pcs')}${inp('d1', w.br[1].d * 100, 'Discount 2', 0.5, '%')}
        </div>
        <p class="muted">Usage defaults to 4 × the last 13 weeks. Cost per PO and carrying rate are assumptions. Change any value and the table updates.</p>
      </div>
    </div>

    <h2>Yearly total cost per option</h2>
    <p class="muted">Total = purchase (D × p) + ordering (D ÷ Q × cost per PO) + carrying (Q ÷ 2 × p × rate). Shortage cost is not in the formula yet: see line stops above.</p>
    <div class="tablewrap"><table>
      <thead><tr><th>Order quantity</th><th class="num">Unit price</th><th class="num">Purchase</th><th class="num">Ordering</th><th class="num">Carrying</th><th class="num">Total a year</th><th class="num">Saves</th><th class="num">Extra avg stock</th><th class="num">Saves per $ of stock</th><th class="num">Cover</th><th class="num">Break-even discount</th></tr></thead>
      <tbody>${w.rows.map((r, i) => `<tr><td><strong>${r.qty.toLocaleString('en-US')}</strong>${r.cur ? ' <span class="chip">today</span>' : ''}
        ${r.flags.map((f) => `<div><span class="chip warn">${f}</span></div>`).join('')}
        ${r.cur || r.save <= 0 ? '' : `<div style="margin-top:4px"><button class="btn" data-act="addProp" data-i="${i}">Add to proposals</button></div>`}</td><td class="num">$${r.pr.toFixed(r.pr < 10 ? 3 : 2)}</td><td class="num">${moneyFull(r.buy)}</td><td class="num">${moneyFull(r.ord)}</td><td class="num">${moneyFull(r.car)}</td><td class="num"><strong>${moneyFull(r.tot)}</strong></td>
        <td class="num ${r.save > 0 ? 'ok' : r.save < 0 ? 'bad-t' : ''}">${r.cur ? '' : moneyFull(r.save)}</td><td class="num">${r.cur ? moneyFull(r.avg) : moneyFull(r.extra)}</td><td class="num">${r.ratio == null ? '' : r.ratio.toFixed(2)}</td>
        <td class="num">${r.cover.toFixed(1)}&nbsp;wk</td><td class="num">${r.be == null ? '' : (r.be * 100).toFixed(1) + '%'}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="muted">Break-even discount: the smallest discount at which that quantity costs less than today's MOQ.</p>

    <h2>Proposals against the inventory budget</h2>
    <p class="muted">Each saving above is local. The budget is global: it caps the extra average stock all approved changes may add. Proposals are ranked by savings per dollar of extra stock and accepted from the top until the budget is full. A proposal over its cover limit or on a part with an open design change is blocked.</p>
    <div class="row" style="margin:8px 0"><label class="row" style="gap:6px"><span class="muted">Budget for extra average stock</span><input type="number" data-act="budget" value="${S.budget}" step="1000" min="0" style="width:120px"> <span class="muted">$</span></label>
      <span class="muted">Used ${moneyFull(props.used)} of ${moneyFull(S.budget)} · savings accepted ${moneyFull(props.saved)} a year</span></div>
    <div class="tablewrap"><table>
      <thead><tr><th>Part</th><th class="num">Order qty</th><th class="num">Saves a year</th><th class="num">Extra stock</th><th class="num">Per $</th><th>Status</th><th></th></tr></thead>
      <tbody>${props.list.map((x) => `<tr><td>${esc(x.desc)} <span class="muted">${esc(x.pn)}</span></td><td class="num">${x.qty.toLocaleString('en-US')}</td><td class="num">${moneyFull(x.save)}</td><td class="num">${moneyFull(x.extra)}</td><td class="num">${x.ratio.toFixed(2)}</td>
        <td>${x.status === 'Accepted' ? '<span class="chip good">Accepted</span>' : x.status === 'Over budget' ? '<span class="chip warn">Over budget</span>' : `<span class="chip bad">Blocked: ${esc(x.why)}</span>`}</td>
        <td><button class="btn" data-act="delProp" data-pn="${esc(x.pn)}">Remove</button>${x.status === 'Accepted' ? ` <button class="btn" data-act="moqDraft" data-pn="${esc(x.pn)}">Draft request</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No proposals yet. Add one from the table above.</td></tr>'}</tbody>
    </table></div>`;
  }

  function rankProps() {
    const list = S.props.slice().sort((a, b) => b.ratio - a.ratio);
    let used = 0, saved = 0;
    list.forEach((x) => {
      if (x.block) { x.status = 'Blocked'; x.why = x.block; return; }
      if (used + x.extra <= S.budget) { x.status = 'Accepted'; used += x.extra; saved += x.save; } else x.status = 'Over budget';
    });
    return { list, used, saved };
  }

  function supplierRows() {
    const w = { from: addD(NOW, -90), to: NOW };
    return M.suppliers.map((s) => {
      const ls = INC.filter((l) => l.supplierId === s.id && inPeriod(l, w));
      const rc = ls.filter((l) => l.received);
      const single = M.parts.filter((p) => p.approved.length === 1 && p.approved[0] === s.id).length;
      const risk = LINES.filter((l) => l.supplierId === s.id && l.atRisk).length;
      return { s, n: ls.length, otd: ls.length ? 1 - ls.filter(supplierSideLate).length / ls.length : null, val: sum(ls, (l) => l.value), ppv: sum(rc, ppvOf), exp: sum(ls, (l) => l.exp), single, risk };
    }).filter((r) => r.n > 0).sort((a, b) => a.otd - b.otd);
  }

  function srcSuppliers() {
    const rows = supplierRows();
    return `<p class="muted">Last 13 weeks. On-time delivery here does not count lines we released late. Sorted with the weakest first.</p>
    <div class="tablewrap"><table>
      <thead><tr><th>Supplier</th><th>Region</th><th>Family</th><th>Buyer</th><th class="num">Deliveries due</th><th class="num">Value</th><th class="num">On time</th><th class="num">PPV</th><th class="num">Expedite</th><th class="num">Single-source parts</th><th class="num">Open lines at risk</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.s.name)}${r.s.approved ? '' : ' <span class="chip warn">not approved</span>'}</td><td>${r.s.region}</td><td>${esc(r.s.family)}</td><td>${esc(BUY[r.s.buyerId].name)}</td><td class="num">${r.n}</td><td class="num">${money(r.val)}</td>
        <td class="num ${r.otd < 0.8 ? 'bad-t' : ''}">${Math.round(r.otd * 100)}%</td><td class="num">${sign(r.ppv)}</td><td class="num">${money(r.exp)}</td><td class="num">${r.single || ''}</td><td class="num">${r.risk || ''}</td></tr>`).join('')}</tbody>
    </table></div>`;
  }

  function srcRisk() {
    const used13 = groupBy(INC.filter((l) => l.needDate > addD(NOW, -91)), (l) => l.pn);
    const models = groupBy(LINES, (l) => l.pn);
    const row = (p) => {
      const s = SUP[p.approved[0]];
      const ms = new Set((models.get(p.pn) || []).map(modelOf));
      return `<tr><td>${esc(p.desc)} <span class="muted">${p.pn}</span></td><td>${clsChip(p.cls)}</td><td>${p.approved.map((id) => esc(SUP[id].name)).join(', ')}</td><td>${s.region}</td><td>${p.leadDays} d</td><td class="num">${[...ms].sort().join(', ')}</td><td class="num">${money(sum(used13.get(p.pn) || [], (l) => l.value))}</td></tr>`;
    };
    const single = M.parts.filter((p) => p.approved.length === 1);
    const far = M.parts.filter((p) => p.cls === 'A' && p.approved.length > 1 && p.approved.every((id) => SUP[id].region === 'Overseas'));
    const head = '<thead><tr><th>Part</th><th>Class</th><th>Approved suppliers</th><th>Region</th><th>Lead time</th><th class="num">Used in models</th><th class="num">Value, 13 weeks</th></tr></thead>';
    return `<h2>Single source</h2><p class="muted">One approved supplier. A miss here has no fallback. Qualifying a second source takes time, so start with the parts used in the most models.</p>
    <div class="tablewrap"><table>${head}<tbody>${single.map(row).join('')}</tbody></table></div>
    <h2>Class A, all approved suppliers overseas</h2>
    <div class="tablewrap"><table>${head}<tbody>${far.map(row).join('') || '<tr><td colspan="7" class="muted">None.</td></tr>'}</tbody></table></div>`;
  }

  /* ----- Demand ----- */
  const mKey = (s) => s.slice(0, 7);
  const mAdd = (k, n) => { const [y, m] = k.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  const mName = (k) => new Date(Date.UTC(+k.slice(0, 4), +k.slice(5) - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  const MOD = Object.fromEntries(M.models.map((m) => [m.id, m]));

  function demandData() {
    const cur = mKey(NOW);
    const months = []; for (let i = -5; i <= 6; i++) months.push(mAdd(cur, i));
    const count = {};
    Object.values(BLD).forEach((b) => { const k = b.model + '|' + mKey(b.kitDate); count[k] = (count[k] || 0) + 1; });
    const cut = { m: 'M-450', from: mAdd(cur, 1), to: mAdd(cur, 2), share: 1 };   // planted: M-450 orders for the next two months moved out
    const grid = M.models.map((md) => ({
      md, cells: months.map((k) => {
        const a = count[md.id + '|' + k] || 0;
        const past = k < cur;
        const noise = Math.round((hrand(md.id + k) - 0.5) * 2);
        const lag3 = Math.max(0, Math.round(a * (1 + md.bias)) + noise);
        let latest = past ? null : Math.max(0, Math.round(a * (1 + md.bias / 3)) + (noise > 0 ? 1 : 0));
        let prev = latest;
        if (!past && md.id === cut.m && k >= cut.from && k <= cut.to) latest = Math.round(prev * (1 - cut.share));
        return { k, a, past, lag3, latest, prev };
      }),
    }));
    return { cur, months, grid, cut };
  }

  function rDemand() {
    const d = demandData();
    const acc = d.grid.map((g) => {
      const p = g.cells.filter((c) => c.past && c.k >= DATA_FROM.slice(0, 7));
      const A = sum(p, (c) => c.a), F = sum(p, (c) => c.lag3), E = sum(p, (c) => Math.abs(c.a - c.lag3));
      return { md: g.md, A, F, acc: A ? 1 - E / A : null, bias: A ? (F - A) / A : null };
    });
    const cutLines = LINES.filter((l) => !l.received && modelOf(l) === d.cut.m && mKey(l.needDate) >= d.cut.from && mKey(l.needDate) <= d.cut.to);
    const cutCells = d.grid.find((g) => g.md.id === d.cut.m).cells.filter((c) => c.k >= d.cut.from && c.k <= d.cut.to);
    const drop = sum(cutCells, (c) => c.prev - c.latest);
    const rel = cutLines.filter((l) => !l.planned), pl = cutLines.filter((l) => l.planned);
    const where = [...groupBy(LINES, (l) => l.pn)].map(([pn, ls]) => ({ p: PART[pn], ms: new Set(ls.map(modelOf)), n: ls.length })).filter((x) => x.ms.size === 3).sort((a, b) => b.n - a.n).slice(0, 8);
    const cell = (c, g) => {
      if (c.past) return `<td class="num">${c.a} <span class="muted">/ ${c.lag3}</span></td>`;
      const ch = c.latest - c.prev;
      return `<td class="num ${ch < 0 ? 'bad-t' : ''}">${c.a} <span class="muted">/ ${c.latest}</span>${ch ? `<div class="chip bad">${ch}</div>` : ''}</td>`;
    };
    return `
    <h1>Demand</h1>
    <p class="lede">${esc(viewName())}. Builds by machine model, forecast against actual, and what a forecast change does to parts on order.</p>
    <div class="callout">
      <strong class="big">Forecast change: ${d.cut.m}, ${mName(d.cut.from)} to ${mName(d.cut.to)}, down from ${drop} builds to ${sum(cutCells, (c) => c.latest)}</strong>
      <p>Customer orders for these months moved out. ${sum(cutCells, (c) => c.a)} builds are still scheduled.</p>
      <p>Parts for these builds not yet received: <strong>${rel.length}</strong> PO lines on order (${money(sum(rel, (l) => l.value))}) and <strong>${pl.length}</strong> lines not released yet (${money(sum(pl, (l) => l.value))}). Buyers need to know before they release or expedite.</p>
      <div class="row"><span class="chip">Demand control agent</span><button class="btn" data-act="demandNotice">Draft a notice to the buyers</button>${S.sentDemand ? ' <span class="chip good">✓ Sent (simulated)</span>' : ''}</div>
      <p class="muted">The forecast change is planted in the synthetic data. Which builds are cancelled is the planner's decision, so the notice lists every affected line.</p>
    </div>

    <h2>Parts on order for these builds <span class="chip">${rel.length}</span></h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Part and supplier</th><th>PO</th><th>Buyer</th><th>Need date</th><th class="num">Quantity</th><th class="num">Value</th></tr></thead>
      <tbody>${rel.slice().sort((a, b) => b.value - a.value).slice(0, 10).map((l) => `<tr><td><strong>${esc(l.desc)}</strong><div class="muted">${esc(l.supplier.name)}</div></td><td>${esc(l.po)}</td><td>${esc(nameOf(workerOf(l)))}</td><td>${fmtDs(l.needDate)}</td><td class="num">${l.qty.toLocaleString('en-US')}</td><td class="num">${money(l.value)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">None.</td></tr>'}</tbody>
    </table></div>
    ${rel.length > 10 ? '<p class="muted">The ten largest by value are shown. The notice lists every line.</p>' : ''}

    <h2>Builds per month</h2>
    <p class="muted">Past months: actual builds / forecast made three months before. This month and later: scheduled builds / latest forecast. A red number is the change since last month's forecast.</p>
    <div class="tablewrap"><table>
      <thead><tr><th>Model</th>${d.months.map((k) => `<th class="num">${mName(k)}${k === d.cur ? ' <span class="chip">now</span>' : ''}</th>`).join('')}</tr></thead>
      <tbody>${d.grid.map((g) => `<tr><td><strong>${g.md.id}</strong><div class="muted">${esc(g.md.name)}</div></td>${g.cells.map((c) => cell(c, g)).join('')}</tr>`).join('')}</tbody>
    </table></div>

    <h2>Forecast accuracy, past months</h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Model</th><th class="num">Actual builds</th><th class="num">Forecast (3 months before)</th><th class="num">Accuracy</th><th class="num">Bias</th></tr></thead>
      <tbody>${acc.map((r) => `<tr><td>${r.md.id}</td><td class="num">${r.A}</td><td class="num">${r.F}</td><td class="num">${r.acc == null ? '' : Math.round(r.acc * 100) + '%'}</td>
        <td class="num ${Math.abs(r.bias) > 0.15 ? 'bad-t' : ''}">${r.bias == null ? '' : (r.bias > 0 ? '+' : '') + Math.round(r.bias * 100) + '%'}${r.bias > 0.15 ? ' over-forecast' : r.bias < -0.15 ? ' under-forecast' : ''}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="muted">Accuracy = 1 − sum of |actual − forecast| ÷ sum of actual. Bias = (forecast − actual) ÷ actual. Months before ${mName(DATA_FROM.slice(0, 7))} have no data.</p>

    <h2>Parts used in all three models</h2>
    <p class="muted">A forecast change in any model moves these parts. They are also the best candidates for larger order quantities.</p>
    <div class="tablewrap"><table><thead><tr><th>Part</th><th>Class</th><th>Family</th><th class="num">PO lines, 55 weeks</th></tr></thead>
      <tbody>${where.map((x) => `<tr><td>${esc(x.p.desc)} <span class="muted">${x.p.pn}</span></td><td>${clsChip(x.p.cls)}</td><td>${esc(x.p.family)}</td><td class="num">${x.n}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function demandNoticeHtml() {
    const d = demandData();
    const ls = LINES.filter((l) => !l.received && modelOf(l) === d.cut.m && mKey(l.needDate) >= d.cut.from && mKey(l.needDate) <= d.cut.to);
    const byB = groupBy(ls, (l) => l.curBuyerId);
    const txt = [...byB].map(([b, x]) => `=== NOTICE, DRAFT, to ${nameOf(b)} ===
Subject: ${d.cut.m} forecast reduced for ${mName(d.cut.from)} to ${mName(d.cut.to)}

The latest forecast has fewer ${d.cut.m} builds in these months. Before you release or expedite, check these lines:
${x.map((l) => `  - ${l.planned ? 'Not released' : 'PO ' + l.po}: ${l.desc} (${l.pn}), qty ${l.qty}, need ${fmtD(l.needDate)}, ${l.supplier.name}`).join('\n')}

For lines on order, check the supplier's flexibility in the contract before asking to push out or cancel.
Dev, Demand planning
=== END ===`).join('\n\n');
    return `<div class="dlg-h"><h2 id="dlg-title">Notice to the buyers</h2><span class="sim">Simulated</span></div>
    <div class="dlg-b"><p><span class="chip">Demand control agent</span> <span class="muted">One notice per buyer, only their own suppliers.</span></p>
    <pre class="draft">${esc(txt)}</pre>
    <div class="dlg-f"><button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="demandSend">Confirm</button></div></div>`;
  }

  function moqDraftHtml(x) {
    const s = SUP[PART[x.pn].approved[0]];
    return `<div class="dlg-h"><h2 id="dlg-title">MOQ and price request</h2><span class="sim">Simulated</span></div>
    <div class="dlg-b"><p>${agentChip('sup')}</p>
    <pre class="draft">${esc(`=== SUPPLIER EMAIL, DRAFT, ${s.name} ===
To: ${s.email}
Subject: Order quantity and price for ${x.pn}

Hello,

We plan to order ${x.desc} (${x.pn}) in quantities of ${x.qty.toLocaleString('en-US')} per order.
Please confirm the unit price you can offer at this quantity, the lead time, and any change to packaging or delivery.

Regards,
${ME().name}
=== END ===`)}</pre>
    <p class="muted">The draft does not state the price we expect. The quote comes back to sourcing to compare with the model.</p>
    <div class="dlg-f"><button class="btn" data-act="close">Close</button></div></div>`;
  }

  /* ---------- actions ---------- */
  let dlgState = null;

  function getItem(id) {
    if (id.startsWith('grp:')) {
      const d = openData();
      const g = [...d.act, ...d.rev, ...d.auto].find((x) => x.id === id);
      return g ? { id, type: g.kind, g, sup: SUP[g.sid], hi: d.hi } : null;
    }
    if (id.startsWith('open:')) return { id, type: 'open', l: LBY[id.slice(5)] };
    if (id.startsWith('line:')) return { id, type: 'line', l: LBY[id.slice(5)] };
    return null;
  }

  function actionsFor(it) {
    if (it.type === 'act') {
      const a = [{ id: 'po', who: 'inv', title: 'Draft the PO, ready to confirm', sub: it.g.lines[0].poType === 'BPA release' ? 'A release against the blanket purchase agreement.' : 'A standard PO.' }];
      if (it.g.lines.some((l) => it.hi.buyerFam.has(l.family))) a.push({ id: 'remind', who: 'rule', title: 'Set an earlier release reminder for this part family', sub: 'The reminder fires 10 days before the latest release date.' });
      return a;
    }
    if (it.type === 'auto') return [{ id: 'auto', who: 'rule', title: 'Release the ready POs and follow up with the supplier, after you confirm', sub: 'A fixed setting does the work. You confirm each release.' }];
    if (it.type === 'rev') return [
      { id: 'chase', who: 'sup', title: 'Draft a chase email for the upcoming lines', sub: 'One email to this supplier. It says nothing about other suppliers.' },
      { id: 'rfq', who: 'sup', extra: 'buyer decides', title: 'Draft a supplier RFQ package for alternates', sub: 'One email per approved alternate. You send each one.' },
      { id: 'watch', who: 'buyer', title: 'Keep on the review list and note why', sub: 'No automation helps here. Write down why.' },
    ];
    if (it.type === 'open') return [
      { id: 'chaseOne', who: 'sup', title: 'Draft a chase email for this line', sub: 'Asks the supplier to confirm a ship date that meets the kit date.' },
      { id: 'watch', who: 'buyer', title: 'Note what you agreed with the supplier', sub: 'The note comes back on this supplier.' },
    ];
    if (it.type === 'line') return [{ id: 'notice', who: 'info', extra: 'buyer decides', title: 'Draft a notice to the suppliers of this part', sub: '' }];
    return [];
  }

  function itemTitle(it) {
    if (it.type === 'open' || it.type === 'line') return `${it.l.desc} · ${it.l.supplier.name}`;
    return it.sup.name;
  }

  function showDlg() {
    const dlg = $('#dlg');
    dlg.innerHTML = dlgHtml();
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }

  function dlgHtml() {
    const st = dlgState;
    if (st.mode === 'line') return lineDialog(LBY[st.id]);
    if (st.mode === 'report') return reportHtml(st.line);
    if (st.mode === 'move') return moveHtml(st);
    const it = getItem(st.item);
    if (!it) return `<div class="dlg-b"><p>This item is not in the current view.</p><div class="dlg-f"><button class="btn" data-act="close">Close</button></div></div>`;
    if (st.mode === 'list') {
      return `<div class="dlg-h"><h2 id="dlg-title">${esc(itemTitle(it))}</h2><button class="btn" data-act="close">Close</button></div>
      <div class="dlg-b"><p class="muted">Each action says who does it. An agent never acts alone: it drafts, and you confirm, edit or cancel.</p>
      ${actionsFor(it).map((a) => `<div class="list-item"><div class="grow"><div class="t">${esc(a.title)}</div><div class="why">${esc(a.sub)}</div>
        ${S.done[it.id + '|' + a.id] ? '<span class="chip good">✓ Done (simulated)</span>' : ''}</div>
        ${agentChip(a.who, a.extra)}<button class="btn" data-act="action" data-item="${it.id}" data-ap="${a.id}">Open</button></div>`).join('')}</div>`;
    }
    return draftHtml(it, st.ap, st.edit);
  }

  const buyerSign = () => (ME().buyerId ? ME().name : '[Buyer name]');

  function draftText(it, ap) {
    if (ap === 'po') {
      const ls = it.g.lines, s = it.sup;
      return `${ls[0].poType === 'BPA release' ? 'RELEASE AGAINST BLANKET PO' : 'PURCHASE ORDER'} (draft)
Supplier:   ${s.name}
Buyer:      ${buyerSign()}
Ship to:    Main plant, receiving

${ls.map((l, i) => `${String((i + 1) * 10).padStart(3)}  ${l.pn}  ${l.desc}
     Qty ${l.qty} × ${moneyFull(l.unit)} = ${moneyFull(l.value)}
     Need ${fmtD(l.needDate)} · release by ${fmtD(l.releaseBy)} · lead time ${l.leadDays} days`).join('\n')}

Total: ${moneyFull(sum(ls, (l) => l.value))}`;
    }
    if (ap === 'auto') {
      return `RULE (draft)
If a line is class C, on time on every line in the last 13 weeks and unchanged since the PO,
then release the ready PO on its release-by date and send the supplier a follow-up.

Applies to ${it.g.lines.length} lines from ${it.sup.name}.
The buyer confirms each release. Nothing is sent without that.`;
    }
    if (ap === 'remind') {
      return `RULE (draft)
For part family "${it.g.lines[0].family}":
remind ${buyerSign()} 10 days before the latest release date (need date minus lead time).
Reason: in the last 13 weeks many lines in this family were released after that date.`;
    }
    if (ap === 'chase') {
      const r = it.hi.rate[it.g.sid], s = it.sup;
      return `=== SUPPLIER EMAIL, DRAFT, ${s.name} ===
To: ${s.email}
Subject: Delivery commitments for upcoming orders

Hello,

In the last 13 weeks ${r.late} of ${r.n} lines from you shipped after the promised date. Before we release the next orders, please confirm ship dates you can keep for:
${it.g.lines.map((l) => `  - ${l.desc} (${l.pn}), qty ${l.qty}, need ${fmtD(l.needDate)}`).join('\n')}

Please reply by ${fmtD(addD(NOW, 7))}. If a date is at risk, tell us now and say what you need from us.

Regards,
${buyerSign()}
=== END ===`;
    }
    if (ap === 'chaseOne') {
      const l = it.l;
      return `=== SUPPLIER EMAIL, DRAFT, ${l.supplier.name} ===
To: ${l.supplier.email}
Subject: PO ${l.po}: ship date for ${l.pn}

Hello,

PO ${l.po}, line ${l.id}: ${l.desc} (${l.pn}), qty ${l.qty}.
We need it on site by ${fmtD(l.needDate)}. ${l.overdue ? 'It is now overdue.' : `Your promised ship date of ${fmtD(l.promisedShip)} gets it here after that.`}
Please confirm the earliest ship date you can keep, and tell us if a part shipment is possible.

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

  /* RFQ package (supply control agent) */
  function rfqData(it) {
    const parts = [...new Set(it.g.lines.map((l) => l.pn))].map((pn) => PART[pn]);
    const inc = it.g.sid;
    const single = parts.filter((p) => p.approved.filter((id) => id !== inc).length === 0);
    const quotable = parts.filter((p) => !single.includes(p));
    const cands = M.suppliers.filter((s) => s.id !== inc && quotable.some((p) => p.family === s.family));
    const usage = (p) => sum(INC.filter((l) => l.pn === p.pn && l.needDate > addD(NOW, -91)), (l) => l.qty);
    const plan = (p) => sum(LINES.filter((l) => l.pn === p.pn && !l.past), (l) => l.qty);
    return { parts, single, quotable, cands, usage, plan, inc };
  }

  function rfqEmail(s, d) {
    const held = !s.approved;
    const due = fmtD(addD(NOW, 7));
    const rows = d.quotable.filter((p) => p.family === s.family).map((p) =>
      `  - ${p.desc} (${p.pn})\n    Used in the last 13 weeks: ${d.usage(p)} (as of ${fmtDs(NOW)}). On order and planned for the next two quarters: ${d.plan(p)}. Forecast: none supplied.`).join('\n');
    return `=== SUPPLIER EMAIL, ${held ? 'HELD' : 'DRAFT'}, ${s.name} ===
${held ? 'HELD: not confirmed approved. Send only if you decide so.\n' : ''}To: ${s.email}
Subject: Request for quotation, reply by ${due}

Hello,

We ask you to quote the parts below. Please reply by ${due} in this format:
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
    ${d.single.length ? `<div class="note-box bad"><strong>Single source.</strong> ${d.single.map((p) => esc(p.desc)).join(', ')}: ${esc(SUP[d.inc].name)} is the only approved supplier. No RFQ goes out for it. Qualifying an alternate comes first.</div>` : ''}
    <h3>Internal. Stays with you.</h3>
    <div class="card">
      <p><strong>Candidates.</strong> ${d.cands.map((s) => `${esc(s.name)} ${s.approved ? '<span class="chip good">approved</span>' : '<span class="chip warn">not confirmed approved</span>'}`).join(' · ') || 'None found.'}</p>
      <p><strong>What we pay today.</strong> ${d.quotable.map((p) => `${esc(p.desc)} ${moneyFull(p.unit)}`).join(' · ')}. Never goes into a draft. No target price is set.</p>
      <p><strong>Missing from the package.</strong></p>
      <ul><li>Drawing and revision: not found by search of the synthetic drawing library (it holds none).</li>
        <li>Quality clause set: not found in the synthetic plant profile.</li>
        <li>First article date and production schedule: not supplied.</li></ul>
    </div>
    <h3>Drafts to send (one per supplier)</h3>
    ${d.cands.map((s) => `<pre class="draft">${esc(rfqEmail(s, d))}</pre>`).join('')}
    <p class="muted">Reading returned bids, comparing them and awarding are not in this version.</p>`;
  }

  function draftHtml(it, ap, edit) {
    const a = actionsFor(it).find((x) => x.id === ap);
    const isRfq = ap === 'rfq', isWatch = ap === 'watch';
    const done = S.done[it.id + '|' + ap];
    let body;
    if (isRfq) body = rfqBody(it);
    else if (isWatch) body = `<p>Write it down. It comes back on this supplier.</p><textarea id="watch-text" aria-label="Note">${esc((S.watch[it.id] && S.watch[it.id].text) || '')}</textarea>`;
    else {
      const t = dlgState.text != null ? dlgState.text : draftText(it, ap);
      body = edit ? `<textarea id="edit-text" style="min-height:260px" aria-label="Edit draft">${esc(t)}</textarea>` : `<pre class="draft">${esc(t)}</pre>`;
    }
    const label = isRfq ? 'Confirm: I sent these' : isWatch ? 'Save' : a.who === 'rule' ? 'Confirm and set the rule' : 'Confirm';
    return `<div class="dlg-h"><h2 id="dlg-title">${esc(a.title)}</h2><span class="sim">Simulated</span></div>
    <div class="dlg-b">
      <p>${agentChip(a.who, a.extra)} <span class="muted">${esc(itemTitle(it))}</span></p>
      ${done ? '<div class="note-box"><strong>Done.</strong> In a real setup this would now run. Here only a status changed.</div>' : ''}
      ${body}
      <div class="dlg-f">
        <button class="btn" data-act="back">Back</button>
        ${isRfq || isWatch ? '' : `<button class="btn" data-act="${edit ? 'doneEdit' : 'edit'}">${edit ? 'Done editing' : 'Edit'}</button>`}
        <button class="btn" data-act="close">Cancel</button>
        <button class="btn primary" data-act="confirm" data-item="${it.id}" data-ap="${ap}" ${done ? 'disabled' : ''}>${label}</button>
      </div></div>`;
  }

  /* Report a discrepancy */
  function reportHtml(lineId) {
    const issues = ['Wrong part number', 'Receipt missing or wrong', 'Duplicate PO line', 'Wrong quantity or unit', 'Wrong date', 'Other'];
    return `<div class="dlg-h"><h2 id="dlg-title">Report a discrepancy</h2><span class="sim">Simulated</span></div>
    <div class="dlg-b">
      <p class="muted">The report goes to the Team lead's data check. Nothing changes in the data until the Team lead approves a fix.</p>
      <dl class="kv">
        <dt><label for="rep-ref">Line ID or PO</label></dt><dd><input type="text" id="rep-ref" value="${esc(lineId || '')}" placeholder="For example L0123 or 4500321"></dd>
        <dt><label for="rep-issue">Issue</label></dt><dd><select id="rep-issue">${issues.map((i) => `<option>${i}</option>`).join('')}</select></dd>
        <dt><label for="rep-note">What you see</label></dt><dd><textarea id="rep-note"></textarea></dd>
      </dl>
      <p id="rep-err" class="bad-t" role="alert"></p>
      <div class="dlg-f"><button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="sendReport">Send to Team lead</button></div>
    </div>`;
  }

  /* The team lead gives an order to another buyer: confirm first, then tell the three people involved. */
  function moveHtml(st) {
    const l = LBY[st.id], from = nameOf(st.from), to = nameOf(st.to);
    const people = [ME().name, from, to];
    if (st.step === 'ask') {
      return `<div class="dlg-h"><h2 id="dlg-title">Do you want to confirm changes?</h2></div>
      <div class="dlg-b"><dl class="kv">
        <dt>Part</dt><dd><strong>${esc(l.desc)}</strong> · ${esc(l.pn)}</dd>
        <dt>PO</dt><dd>${esc(l.po)}</dd>
        <dt>Buyer</dt><dd>${esc(from)} → <strong>${esc(to)}</strong></dd></dl>
        <div class="dlg-f"><button class="btn" data-act="close">No</button><button class="btn primary" data-act="moveYes">Yes</button></div></div>`;
    }
    if (st.step === 'sent') {
      return `<div class="dlg-h"><h2 id="dlg-title">Email sent</h2><span class="sim">Simulated</span></div>
      <div class="dlg-b"><p>${people.map(esc).join(', ')}</p>
        <div class="dlg-f"><button class="btn primary" data-act="close">Close</button></div></div>`;
    }
    return `<div class="dlg-h"><h2 id="dlg-title">Send an email informing the change</h2><span class="sim">Simulated</span></div>
    <div class="dlg-b"><pre class="draft">${esc(`To: ${people.join(', ')}
Subject: PO ${l.po} moved from ${from} to ${to}

Hello,

PO ${l.po} is now with ${to}. ${from} had it before.

Part: ${l.desc} (${l.pn})
Supplier: ${l.supplier.name}
Quantity: ${l.qty.toLocaleString('en-US')}
Need date: ${fmtD(l.needDate)}
Expected: ${fmtD(l.expected)}

Regards,
${ME().name}`)}</pre>
      <div class="dlg-f"><button class="btn" data-act="close">Don't send</button><button class="btn primary" data-act="moveSend">Send email</button></div></div>`;
  }

  /* RFQ tracker */
  function trackerHtml() {
    if (!S.rfq.sent || !S.rfq.item) return '';
    const it = getItem(S.rfq.item);
    if (!it) return '';
    const d = rfqData(it);
    const today = addD(NOW, S.rfq.offset), due = addD(NOW, 7);
    const rows = d.cands.filter((s) => s.approved).map((s, i) => {
      const replied = i === 0 && S.rfq.offset >= 4;
      const past = Math.max(0, diff(today, due));
      return `<tr><td>${esc(s.name)}</td><td>${fmtDs(NOW)}</td><td>${fmtDs(due)}</td>
        <td>${replied ? '<span class="chip good">Replied</span>' : past > 0 ? '<span class="chip bad">No response</span>' : '<span class="chip">Sent, waiting</span>'}</td>
        <td class="num">${replied ? '' : past || ''}</td>
        <td>${!replied && past > 0 ? `<button class="btn" data-act="chaseRfq" data-sid="${s.id}">Draft a reminder</button>` : ''}</td></tr>`;
    });
    return `<h2>Supplier RFQ tracker <span class="sim">Simulated</span></h2>
    <p class="muted">${AGENT.sup[0]}. Day in the mock: <strong>${fmtD(today)}</strong>. A quiet supplier shows as no response, never declined. The RFQ stays open until you close it.</p>
    <div class="row" style="margin:6px 0"><button class="btn" data-act="clock" data-n="3">+3 days</button><button class="btn" data-act="clock" data-n="10">+10 days</button><button class="btn" data-act="clock" data-n="0">Reset</button></div>
    <div class="tablewrap"><table><thead><tr><th>Supplier</th><th>Sent</th><th>Due</th><th>Status</th><th class="num">Days past due</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }

  /* ---------- events ---------- */
  function go(id) { showBanner(true); screen = id; history.replaceState(null, '', location.search + '#' + id); render(); window.scrollTo(0, 0); $('#view').focus({ preventScroll: true }); }

  function onClick(e) {
    const md = e.target.closest('[data-mode]');
    if (md) {
      const id = md.dataset.mode === 'mine' ? YOURS : screens()[0][0];
      if ((id === YOURS) !== (screen === YOURS)) go(id);
      return;
    }
    const g = e.target.closest('[data-go]');
    if (g) { go(g.dataset.go); return; }
    const t = e.target.closest('[data-act]');
    if (!t || t.tagName === 'SELECT' || t.tagName === 'INPUT') return;
    const a = t.dataset.act, ds = t.dataset;
    const dlg = $('#dlg');
    switch (a) {
      case 'fix': S.fixes[ds.id] = true; render(); break;
      case 'unfix': delete S.fixes[ds.id]; render(); break;
      case 'fixAll': LINES.filter((l) => l.dq === 'format').forEach((l) => { S.fixes[l.id] = true; }); render(); break;
      case 'pickDup': S.dup[ds.key] = ds.id; render(); break;
      case 'addProp': {
        const it = srcParts().find((x) => x.p.pn === S.srcPart);
        const r = whatIf(it.p, it.qty13).rows[Number(ds.i)];
        const design = LINES.some((l) => l.pn === it.p.pn && noteOf(l) && /revision/i.test(noteOf(l).text));
        S.props = S.props.filter((x) => x.pn !== it.p.pn);
        S.props.push({ pn: it.p.pn, desc: it.p.desc, qty: r.qty, save: r.save, extra: r.extra, ratio: r.ratio || 0,
          block: r.flags.find((f) => f.startsWith('Over')) || (design ? 'open design change' : '') });
        render(); break;
      }
      case 'srcOpen': S.srcPart = ds.pn; S.srcIn = {}; S.srcTab = 'whatif'; render(); window.scrollTo(0, 0); break;
      case 'delProp': S.props = S.props.filter((x) => x.pn !== ds.pn); render(); break;
      case 'moqDraft': dlg.innerHTML = moqDraftHtml(S.props.find((x) => x.pn === ds.pn)); if (!dlg.open) dlg.showModal(); break;
      case 'demandNotice': dlg.innerHTML = demandNoticeHtml(); if (!dlg.open) dlg.showModal(); break;
      case 'demandSend': S.sentDemand = true; dlg.close(); render(); break;
      case 'actAll': S.actAll = !S.actAll; render(); break;
      case 'dcMore': S.dc.limit += 100; render(); break;
      case 'rep': S.reports[Number(ds.i)].status = ds.s; render(); break;
      case 'set': S[ds.k] = ds.v; render(); break;
      case 'openLine': dlgState = { mode: 'line', id: ds.id }; showDlg(); break;
      case 'tag': S.tags[ds.id] = ds.tag; render(); dlgState = { mode: 'line', id: ds.id }; showDlg(); break;
      case 'saveNote': {
        const v = (($('#note-text') || {}).value || '').trim();
        if (v) S.notes[ds.id] = { text: v, by: ME().buyerId || LBY[ds.id].curBuyerId, date: NOW };
        render(); dlgState = { mode: 'line', id: ds.id }; showDlg(); break;
      }
      case 'report': dlgState = { mode: 'report', line: ds.line || '' }; showDlg(); break;
      case 'sendReport': {
        const ref = (($('#rep-ref') || {}).value || '').trim();
        const line = LINES.find((l) => l.id.toLowerCase() === ref.toLowerCase()) || LINES.find((l) => l.po === ref);
        if (!line) { $('#rep-err').textContent = 'No line or PO with that number.'; break; }
        if (!canCheck() && !inView(line) && !inWork(line)) { $('#rep-err').textContent = 'That line belongs to another buyer.'; break; }
        S.reports.push({ by: ME().buyerId || ME().id, line: line.id, ref, issue: $('#rep-issue').value, note: $('#rep-note').value, status: 'open' });
        save();
        dlg.innerHTML = `<div class="dlg-b"><p><strong>Sent to the Team lead.</strong> Report on ${esc(line.id)} (PO ${esc(line.po)}).</p><div class="dlg-f"><button class="btn primary" data-act="close">Close</button></div></div>`;
        break;
      }
      case 'item': dlgState = { mode: 'list', item: ds.item }; showDlg(); break;
      case 'action': dlgState = { mode: 'draft', item: ds.item, ap: ds.ap, edit: false }; showDlg(); break;
      case 'edit': dlgState.edit = true; showDlg(); break;
      case 'doneEdit': dlgState.text = ($('#edit-text') || {}).value; dlgState.edit = false; showDlg(); break;
      case 'back': dlgState = dlgState.item.startsWith('line:') ? { mode: 'line', id: dlgState.item.slice(5) } : { mode: 'list', item: dlgState.item }; showDlg(); break;
      case 'moveYes': {
        const st = dlgState;
        if (st.to === LBY[st.id].curBuyerId) delete S.cover[st.id]; else S.cover[st.id] = st.to;
        st.step = 'mail'; render(); showDlg(); break;
      }
      case 'moveSend': dlgState.step = 'sent'; showDlg(); break;
      case 'close': dlg.close(); break;
      case 'confirm': {
        const it = getItem(ds.item);
        const ap = actionsFor(it).find((x) => x.id === ds.ap);
        if (ds.ap === 'watch') S.watch[it.id] = { text: ($('#watch-text') || {}).value || '' };
        if (ds.ap === 'rfq') { S.rfq.sent = true; S.rfq.item = it.id; S.rfq.offset = 0; }
        S.done[ds.item + '|' + ds.ap] = { title: ap.title };
        save(); dlg.close(); render(); break;
      }
      case 'clock': S.rfq.offset = ds.n === '0' ? 0 : S.rfq.offset + Number(ds.n); render(); break;
      case 'chaseRfq': {
        const s = SUP[ds.sid];
        dlg.innerHTML = `<div class="dlg-h"><h2 id="dlg-title">Reminder for ${esc(s.name)}</h2><span class="sim">Simulated</span></div><div class="dlg-b">
          <p>${agentChip('sup')}</p>
          <pre class="draft">${esc(`=== SUPPLIER EMAIL, DRAFT, ${s.name} ===\nTo: ${s.email}\nSubject: Reminder: quotation request, due ${fmtD(addD(NOW, 7))}\n\nHello,\n\nWe have not received your quotation yet. Please reply by ${fmtD(addD(NOW, S.rfq.offset + 3))}, or tell us if you will not quote.\n\nRegards,\n${buyerSign()}\n=== END ===`)}</pre>
          <p class="muted">The reminder says nothing about other suppliers or their quotes.</p>
          <div class="dlg-f"><button class="btn" data-act="close">Close</button></div></div>`;
        if (!dlg.open) dlg.showModal();
        break;
      }
      default: break;
    }
  }

  function onChange(e) {
    const t = e.target;
    if (t.id === 'viewas') { showBanner(true); S.view = t.value; screen = screens()[0][0]; history.replaceState(null, '', location.search + '#' + screen); render(); return; }
    if (t.dataset && t.dataset.si) { S.srcIn[t.dataset.si] = t.value; render(); const el = document.querySelector(`[data-si="${t.dataset.si}"]`); if (el) el.focus(); return; }
    if (t.dataset && t.dataset.act === 'srcPart') { S.srcPart = t.value; S.srcIn = {}; render(); return; }
    if (t.dataset && t.dataset.act === 'budget') { S.budget = Number(t.value) || 0; render(); return; }
    if (t.dataset && t.dataset.act === 'cover') {
      // The list keeps the old buyer until the change is confirmed.
      const id = t.dataset.id, from = workerOf(LBY[id]), to = t.value;
      t.value = from; dlgState = { mode: 'move', id, from, to, step: 'ask' }; showDlg(); return;
    }
    const a = t.dataset && t.dataset.act;
    if (a === 'causeF') S.causeF = t.value;
    else if (a === 'period') { S.period = t.value; if (t.value === 'custom' && !S.from) { S.from = addD(NOW, -90); S.to = NOW; } }
    else if (a === 'from') S.from = t.value;
    else if (a === 'to') S.to = t.value;
    else if (a === 'dcIssues') { S.dc.issuesOnly = t.checked; S.dc.limit = 100; }
    else if (a === 'dcBuyer') { S.dc.buyer = t.value; S.dc.limit = 100; }
    else if (a === 'dcSup') { S.dc.supplier = t.value; S.dc.limit = 100; }
    else if (a === 'dcQ') { S.dc.q = t.value; S.dc.limit = 100; }
    else return;
    render();
  }

  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr.click')) { e.preventDefault(); e.target.click(); }
  });
  window.addEventListener('hashchange', () => {
    const h = location.hash.slice(1);
    if ((h === YOURS || screens().some((s) => s[0] === h)) && h !== screen) { showBanner(true); screen = h; render(); }
  });

  $('#dlg').addEventListener('close', () => {
    const el = dlgState && dlgState.mode === 'move' && document.querySelector(`[data-act="cover"][data-id="${dlgState.id}"]`);
    if (el) el.focus();
  });
  $('#banner-close').addEventListener('click', () => { showBanner(false); $('#view').focus({ preventScroll: true }); });

  const h0 = location.hash.slice(1);
  if (h0 === YOURS || ALL.some((s) => s[0] === h0)) screen = h0;
  render();
})();
