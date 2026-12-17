/* Carnot (repo scm-sim): buyer mockup. Plain JavaScript, no build step. All data is synthetic. */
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
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (Math.abs(n) >= 1e4) return '$' + Math.round(n / 1e3) + 'k';
    return '$' + n.toLocaleString('en-US');
  };
  const moneyFull = (n) => '$' + Math.round(n).toLocaleString('en-US');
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
  const KEY = 'carnot-v2';
  let S = {
    view: 'team', period: 'r13', from: '', to: '', oq: 'this', fixes: {}, dup: {}, tags: {}, notes: {}, done: {}, watch: {},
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
  const inView = (l) => S.view === 'team' || l.curBuyerId === S.view;
  const viewName = () => (S.view === 'team' ? 'Team lead' : BUY[S.view].name);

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
    if (S.period === 'tq') return { from: qStart(NOW), to: NOW, label: qName(NOW) + ' to date' };
    if (S.period === 'pq') { const ps = qStart(addD(qStart(NOW), -1)); return { from: ps, to: qEnd(ps), label: qName(ps) }; }
    if (S.period === 'custom' && S.from && S.to && S.from <= S.to) return { from: S.from, to: S.to > NOW ? NOW : S.to, label: fmtDs(S.from) + ' to ' + fmtDs(S.to) };
    return { from: addD(NOW, -90), to: NOW, label: 'Rolling 13 weeks' };
  }
  const inPeriod = (l, p) => l.needDate >= p.from && l.needDate <= p.to;
  const scope = (p) => INC.filter((l) => inView(l) && inPeriod(l, p || period()));

  function periodBar() {
    const p = period();
    const opt = (v, t) => `<option value="${v}" ${S.period === v ? 'selected' : ''}>${t}</option>`;
    return `<div class="row periodbar">
      <label class="row" style="gap:6px"><span class="muted">Period</span>
        <select data-act="period">${opt('r13', 'Rolling 13 weeks')}${opt('tq', 'This quarter to date')}${opt('pq', 'Previous quarter')}${opt('custom', 'Choose dates')}</select></label>
      ${S.period === 'custom' ? `<label class="row" style="gap:6px"><span class="muted">From</span><input type="date" data-act="from" value="${esc(S.from || addD(NOW, -90))}" min="${DATA_FROM}" max="${NOW}"></label>
        <label class="row" style="gap:6px"><span class="muted">To</span><input type="date" data-act="to" value="${esc(S.to || NOW)}" min="${DATA_FROM}" max="${NOW}"></label>` : ''}
      <span class="muted">${fmtD(p.from)} (${cw(p.from)}) to ${fmtD(p.to)} (${cw(p.to)}). Lines count by need date.</span>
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
  const ALL = [['summary', 'Account summary'], ['late', 'Late lines'], ['patterns', 'Patterns'], ['open', 'Open orders'], ['check', 'Data check']];
  const screens = () => ALL.filter((s) => s[0] !== 'check' || S.view === 'team');
  let screen = 'summary';

  function renderTop() {
    $('#steps').innerHTML = screens().map(([id, name]) => `<button data-go="${id}" ${id === screen ? 'aria-current="page"' : ''}>${name}</button>`).join('');
    const sel = $('#viewas');
    sel.innerHTML = `<option value="team">Team lead</option>` + M.buyers.map((b) => `<option value="${b.id}">${b.name}</option>`).join('');
    sel.value = S.view;
    $('#clock').innerHTML = `<strong>${cw(TODAY)}</strong> · ${fmtD(TODAY)}<span class="muted"> · data as of ${fmtDs(NOW)}</span>`;
  }

  function render() {
    if (!screens().some((s) => s[0] === screen)) screen = 'summary';
    INC = compute();
    renderTop();
    const fn = { summary: rSummary, late: rLate, patterns: rPatterns, open: rOpen, check: rCheck }[screen];
    $('#view').innerHTML = fn();
    save();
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
    const bc = stops.filter((l) => l.cls !== 'A');
    const out = LINES.filter((l) => l.past && !l.planned && !included(l) && inPeriod(l, p) && inView(l)).length;
    const parts3 = [['Line stop', stopC, '#7aa2e3', `${H} h × ${moneyFull(RATE)}`], ['Expedite', exp, '#e0a458', 'Freight, overtime, premium'], ['Waiting kits', wait, '#8fbf9f', `Kit value × ${Math.round(CARRY * 100)}% × days late ÷ 365`]];
    const cls = ['A', 'B', 'C'].map((c) => {
      const x = sc.filter((l) => l.cls === c), lt = x.filter((l) => l.late);
      return { c, n: x.length, v: sum(x, (l) => l.value), lt: lt.length, lv: sum(lt, (l) => l.value), h: sum(x, (l) => l.stopH), s: x.filter((l) => l.stopH > 0).length };
    });
    return `
    <div class="row" style="justify-content:space-between;align-items:flex-end">
      <div><h1>Account summary</h1><p class="lede">${esc(viewName())} · ${esc(p.label)}</p></div>
      <button class="btn" data-act="report">Report a discrepancy</button>
    </div>
    ${periodBar()}
    ${out ? `<p class="muted">${out} PO lines in this period are not counted because their data does not join cleanly. ${S.view === 'team' ? 'See Data check.' : 'The Team lead is checking them.'}</p>` : ''}
    <div class="grid tiles">
      <div class="card tile"><div class="l">POs placed</div><div class="v">${money(sum(placed, (l) => l.value))}</div><div class="s">${poCount} POs, ${placed.length} lines released in the period</div></div>
      <div class="card tile"><div class="l">On-time delivery</div><div class="v">${pct(onTime, sc.length)}</div><div class="s">${onTime} of ${sc.length} PO lines due were received by the need date</div></div>
      <div class="card tile"><div class="l">Late lines</div><div class="v">${late.length}</div><div class="s">${money(sum(late, (l) => l.value))} of value · ${late.filter((l) => !l.received).length} still open</div></div>
      <div class="card tile"><div class="l">Line stop hours</div><div class="v">${H} h</div><div class="s">${stops.length} stops</div></div>
      <div class="card tile"><div class="l">Cost of the misses</div><div class="v">${money(total)}</div><div class="s">Line stop, expedite and waiting kits</div></div>
    </div>

    <div class="grid cols2" style="margin-top:12px">
      <div class="card">
        <h3 style="margin-top:0">What the misses cost</h3>
        <div class="stack" role="img" aria-label="Split of the cost">${parts3.map((x) => `<i style="width:${total ? (100 * x[1]) / total : 0}%;background:${x[2]}"></i>`).join('')}</div>
        <table style="margin-top:8px"><tbody>
        ${parts3.map((x) => `<tr><td><span class="sw" style="background:${x[2]}"></span>${x[0]}<div class="muted">${x[3]}</div></td><td class="num">${money(x[1])}</td><td class="num">${pct(x[1], total)}</td></tr>`).join('')}
        <tr><td><strong>Total</strong></td><td class="num"><strong>${money(total)}</strong></td><td></td></tr>
        </tbody></table>
        <p class="muted">Not counted: customer penalties, lost sales, late machine shipments.</p>
      </div>
      <div class="card">
        <h3 style="margin-top:0">Line stops by class of the part that arrived last</h3>
        <table><tbody>${cls.map((r) => `<tr><td>${clsChip(r.c)}</td><td class="num">${r.s} stops</td><td class="num">${r.h} h</td></tr>`).join('')}</tbody></table>
        <p class="muted">${stops.length ? `${bc.length} of ${stops.length} stops waited for a class B or C part. Every build needs its whole kit, so a cheap part stops the line as hard as an expensive one.` : 'No stops in this period.'}</p>
        <h3>Inputs (assumptions)</h3>
        <p class="muted">${moneyFull(RATE)} per line stop hour (placeholder, no benchmark). Carrying rate ${Math.round(CARRY * 100)}% a year (no source yet).</p>
      </div>
    </div>

    <h2>By value class</h2>
    <div class="tablewrap"><table>
      <thead><tr><th>Class</th><th class="num">PO lines due</th><th class="num">Value</th><th class="num">Late lines</th><th class="num">Late %</th><th class="num">Late value</th><th class="num">Stop hours</th></tr></thead>
      <tbody>${cls.map((r) => `<tr><td>${clsChip(r.c)}</td><td class="num">${r.n}</td><td class="num">${money(r.v)}</td><td class="num">${r.lt}</td><td class="num">${pct(r.lt, r.n)}</td><td class="num">${money(r.lv)}</td><td class="num">${r.h}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="muted">Class is set by line value. A is the top group of lines, about 65% of the value.</p>`;
  }

  /* ----- Late lines ----- */
  const TAGS = ['Quality hold', 'Demand change', 'Design change', 'Supplier capacity', 'Other'];

  function rLate() {
    let ls = scope().filter((l) => l.late);
    if (S.clsF !== 'all') ls = ls.filter((l) => l.cls === S.clsF);
    if (S.causeF !== 'all') ls = ls.filter((l) => { const c = causeOf(l); return S.causeF === 'Manual' ? c.kind === 'manual' : c.text === S.causeF; });
    ls.sort((a, b) => (S.rankBy === 'stop' ? (b.stopH - a.stopH || b.exp - a.exp) : (b.exp - a.exp || b.stopH - a.stopH)) || b.daysLate - a.daysLate);
    const seg = (key, val, label) => `<button data-act="set" data-k="${key}" data-v="${val}" aria-pressed="${S[key] === val}">${label}</button>`;
    return `
    <h1>Late lines</h1>
    <p class="lede">${esc(viewName())}. A line is late if it arrived after the need date, or is still open past it. Select a line to see why, record a cause or report a discrepancy.</p>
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
        <dt>Supplier</dt><dd>${esc(l.supplier.name)} · assigned to ${esc(BUY[l.curBuyerId].name)}${l.supplier.prevBuyerId ? ` (was ${esc(BUY[l.supplier.prevBuyerId].name)})` : ''}</dd>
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
      rows = [...groupBy(sc, key)].map(([k, a]) => ({ k, n: a.length, late: a.filter(f).length, h: sum(a, (l) => l.stopH), c: sum(a, (l) => l.cost) }));
      if (sup) rows = rows.filter((r) => r.n >= 5);
      rows.sort((a, b) => (S.patTab === 'class' ? a.k.localeCompare(b.k) : b.late / b.n - a.late / a.n || b.late - a.late));
      if (sup) rows = rows.slice(0, 12);
    }
    const val = (r) => (S.patTab === 'cause' ? r.late : r.late / r.n);
    const maxv = Math.max(0.0001, ...rows.map(val));
    const stops = sc.filter((l) => l.stopH > 0).sort((a, b) => b.stopH - a.stopH).slice(0, 10);
    return `
    <h1>Patterns</h1>
    <p class="lede">${esc(viewName())}. Cuts of the late lines.</p>
    ${periodBar()}
    <div class="row" style="margin:10px 0"><span class="seg">${tabs.map(([id, n]) => `<button data-act="set" data-k="patTab" data-v="${id}" aria-pressed="${S.patTab === id}">${n}</button>`).join('')}</span></div>
    ${patternNote(sc)}
    <div class="tablewrap"><table>
      <thead><tr><th>${tabs.find((t) => t[0] === S.patTab)[1]}</th>${S.patTab === 'cause' ? '' : '<th class="num">PO lines</th>'}<th class="num">${sup ? 'Late, supplier side' : 'Late'}</th>${S.patTab === 'cause' ? '' : `<th class="num">${sup ? 'Share' : 'Late %'}</th>`}<th style="width:22%"></th><th class="num">Stop h</th><th class="num">Cost</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.k)}</td>${S.patTab === 'cause' ? '' : `<td class="num">${r.n}</td>`}<td class="num">${r.late}</td>${S.patTab === 'cause' ? '' : `<td class="num">${pct(r.late, r.n)}</td>`}
          <td><div class="bar ${val(r) === maxv ? 'bad' : ''}"><i style="width:${(100 * val(r)) / maxv}%"></i></div></td><td class="num">${r.h}</td><td class="num">${money(r.c)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No data.</td></tr>'}</tbody>
    </table></div>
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
      return g ? `<div class="note-box warn"><strong>${esc(g[0])}</strong> is late on ${g[2]} of ${g[1]} PO lines (${pct(g[2], g[1])}), not counting lines we released late.</div>` : '';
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
    const mine = LINES.filter(inView);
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
    const whyRev = (g) => { const r = d.hi.rate[g.sid]; return `Late on ${r.late} of ${r.n} PO lines in the last 13 weeks (${pct(r.late, r.n)}), not counting lines we released late.`; };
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

  /* ----- Data check (Team lead) ----- */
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
    const fix = (l) => {
      if (l.dq === 'format') return S.fixes[l.id] ? `<span class="chip good">Matched</span> <button class="btn" data-act="unfix" data-id="${l.id}">Undo</button>` : `<button class="btn" data-act="fix" data-id="${l.id}">Match to ${esc(l.pn)}</button>`;
      if (l.dq === 'dup') return S.dup[l.key] === l.id ? '<span class="chip good">Kept</span>' : S.dup[l.key] ? '<span class="chip">Left out</span>' : `<button class="btn" data-act="pickDup" data-key="${esc(l.key)}" data-id="${l.id}">Keep this row</button>`;
      if (l.dq === 'unit') return '<span class="muted">Ask the plant. Not summed, not converted.</span>';
      return '';
    };
    const opt = (v, t, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(t)}</option>`;
    return `
    <h1>Data check</h1>
    <p class="lede">Every PO line, every supplier. The ${AGENT.info[0].toLowerCase()} flags rows that do not join cleanly. Nothing changes until you approve it. Source: ${esc(M.meta.source)}, as of ${fmtD(NOW)}.</p>
    <h2>Reported by buyers <span class="chip">${open.length}</span></h2>
    ${S.reports.length ? `<div class="tablewrap"><table><thead><tr><th>From</th><th>Line</th><th>Issue</th><th>Note</th><th>Status</th><th></th></tr></thead><tbody>
      ${S.reports.map((r, i) => `<tr><td>${esc(BUY[r.by] ? BUY[r.by].name : 'Team lead')}</td><td>${esc(r.line || r.ref)}</td><td>${esc(r.issue)}</td><td>${esc(r.note)}</td>
        <td>${r.status === 'open' ? '<span class="chip warn">Open</span>' : `<span class="chip">${esc(r.status)}</span>`}</td>
        <td>${r.status === 'open' ? `<button class="btn" data-act="rep" data-i="${i}" data-s="Fixed">Mark fixed</button> <button class="btn" data-act="rep" data-i="${i}" data-s="Dismissed">Dismiss</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">No reports yet. Buyers report from the Account summary or from a line.</p>'}
    <h2>PO lines</h2>
    <div class="row" style="margin:8px 0">
      <label class="row" style="gap:6px"><input type="checkbox" data-act="dcIssues" ${f.issuesOnly ? 'checked' : ''}> Only rows with an issue or a report</label>
      <select data-act="dcBuyer" aria-label="Buyer">${opt('all', 'All buyers', f.buyer)}${M.buyers.map((b) => opt(b.id, b.name, f.buyer)).join('')}</select>
      <select data-act="dcSup" aria-label="Supplier">${opt('all', 'All suppliers', f.supplier)}${M.suppliers.map((s) => opt(s.id, s.name, f.supplier)).join('')}</select>
      <input type="search" data-act="dcQ" placeholder="Search PO, part, line" value="${esc(f.q)}" aria-label="Search">
      ${fmtRows.length ? `<button class="btn" data-act="fixAll">Match all ${fmtRows.length} part numbers</button>` : ''}
      <span class="sp"></span><span class="muted">${total} rows</span>
    </div>
    <div class="tablewrap"><table>
      <thead><tr><th>Line</th><th>PO</th><th>Part as on the PO</th><th>Supplier</th><th>Buyer</th><th>Need</th><th>Status</th><th>Issue</th><th></th></tr></thead>
      <tbody>${ls.map((l) => `<tr><td>${l.id}</td><td>${esc(l.po)}</td><td>${esc(l.pnShown)}<div class="muted">${esc(l.desc)}</div></td><td>${esc(l.supplier.name)}</td><td>${esc(BUY[l.curBuyerId].name)}</td>
        <td>${fmtDs(l.needDate)}</td><td>${status(l)}</td><td>${l.dq ? esc(ISSUE[l.dq]) : S.reports.some((r) => r.line === l.id) ? 'Reported by a buyer' : ''}</td><td>${fix(l)}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No rows.</td></tr>'}</tbody>
    </table></div>
    ${total > ls.length ? `<div class="row end" style="margin-top:8px"><button class="btn" data-act="dcMore">Show more</button></div>` : ''}`;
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

  const buyerSign = () => (S.view === 'team' ? '[Buyer name]' : BUY[S.view].name);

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
  function go(id) { screen = id; history.replaceState(null, '', location.search + '#' + id); render(); window.scrollTo(0, 0); $('#view').focus({ preventScroll: true }); }

  function onClick(e) {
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
      case 'actAll': S.actAll = !S.actAll; render(); break;
      case 'dcMore': S.dc.limit += 100; render(); break;
      case 'rep': S.reports[Number(ds.i)].status = ds.s; render(); break;
      case 'set': S[ds.k] = ds.v; render(); break;
      case 'openLine': dlgState = { mode: 'line', id: ds.id }; showDlg(); break;
      case 'tag': S.tags[ds.id] = ds.tag; render(); dlgState = { mode: 'line', id: ds.id }; showDlg(); break;
      case 'saveNote': {
        const v = (($('#note-text') || {}).value || '').trim();
        if (v) S.notes[ds.id] = { text: v, by: S.view === 'team' ? LBY[ds.id].curBuyerId : S.view, date: NOW };
        render(); dlgState = { mode: 'line', id: ds.id }; showDlg(); break;
      }
      case 'report': dlgState = { mode: 'report', line: ds.line || '' }; showDlg(); break;
      case 'sendReport': {
        const ref = (($('#rep-ref') || {}).value || '').trim();
        const line = LINES.find((l) => l.id.toLowerCase() === ref.toLowerCase()) || LINES.find((l) => l.po === ref);
        if (!line) { $('#rep-err').textContent = 'No line or PO with that number.'; break; }
        if (!inView(line)) { $('#rep-err').textContent = 'That line belongs to another buyer.'; break; }
        S.reports.push({ by: S.view, line: line.id, ref, issue: $('#rep-issue').value, note: $('#rep-note').value, status: 'open' });
        save();
        dlg.innerHTML = `<div class="dlg-b"><p><strong>Sent to the Team lead.</strong> Report on ${esc(line.id)} (PO ${esc(line.po)}).</p><div class="dlg-f"><button class="btn primary" data-act="close">Close</button></div></div>`;
        break;
      }
      case 'item': dlgState = { mode: 'list', item: ds.item }; showDlg(); break;
      case 'action': dlgState = { mode: 'draft', item: ds.item, ap: ds.ap, edit: false }; showDlg(); break;
      case 'edit': dlgState.edit = true; showDlg(); break;
      case 'doneEdit': dlgState.text = ($('#edit-text') || {}).value; dlgState.edit = false; showDlg(); break;
      case 'back': dlgState = dlgState.item.startsWith('line:') ? { mode: 'line', id: dlgState.item.slice(5) } : { mode: 'list', item: dlgState.item }; showDlg(); break;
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
    if (t.id === 'viewas') { S.view = t.value; render(); return; }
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
    if (screens().some((s) => s[0] === h) && h !== screen) { screen = h; render(); }
  });

  const h0 = location.hash.slice(1);
  if (ALL.some((s) => s[0] === h0)) screen = h0;
  render();
})();
