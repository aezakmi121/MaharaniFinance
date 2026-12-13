// Maharani Finance: read-only dashboard. All figures come from get_dashboard() in Supabase.
const UNITS = { ALL: 'All', FARM: 'Farm', STORE: 'Store', 'CC-MIRAI': 'Collection Centre' };
const KIND = {
  '4000': 'Store sales', '4100': 'Milk sold to plant', '4200': 'Other income',
  '5000': 'Milk bought from farmers', '5100': 'Feed used', '5200': 'Salaries', '5210': 'Daily labour',
  '5300': 'Packaging and supplies', '5400': 'Fuel and transport', '5500': 'Electricity',
  '5510': 'Phone and internet', '5600': 'Repairs', '5700': 'Vet and medicine', '5800': 'Rent',
  '5900': 'Other running costs', '5950': 'Not sorted yet'
};
const EVENT = {
  operating_expense: 'Spent', store_daily_close: 'Store sales for the day', plant_sale: 'Milk sold to plant',
  customer_advance_received: 'Customer paid in advance', customer_credit_collection: 'Collected from a customer',
  employee_salary_payment: 'Salary paid', employee_payroll: 'Salary due recorded', employee_advance: 'Advance given to staff',
  employee_opening_advance: 'Old staff advance recorded', owner_funded_expense: 'Paid from someone\'s own money',
  money_transfer: 'Money moved', farmer_payment: 'Farmers paid', vendor_payment: 'Bill paid',
  farmer_settlement: 'Milk bought from farmers', farmer_advance: 'Advance given to a farmer',
  farmer_opening_advance: 'Old farmer advance recorded', reversal: 'Entry undone', test_sale_reversal: 'Test entry removed',
  feed_inventory_purchase: 'Feed bought', feed_consumption: 'Feed used', expense_accrual: 'Bill recorded', record_income: 'Money received'
};

const state = { needPw: false, data: null, unit: 'ALL', monthIdx: null, feedShown: 40, tips: new Set() };
const main = document.getElementById('main');

/* ---------- helpers ---------- */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => Number(v) || 0;
const rupee = v => { const n = Math.round(num(v)); return (n < 0 ? '−₹' : '₹') + Math.abs(n).toLocaleString('en-IN'); };
const parseDay = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const dayText = s => parseDay(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const monthKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthName = k => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }); };
const thisMonth = () => monthKey(new Date());
const lastMonth = () => { const d = new Date(); return monthKey(new Date(d.getFullYear(), d.getMonth() - 1, 1)); };
const daysAgo = s => Math.floor((new Date() - parseDay(s)) / 86400000);
const inUnit = (bu, unit = state.unit) => unit === 'ALL' || bu === unit;
const sum = (rows, f = r => r.amount) => rows.reduce((t, r) => t + num(f(r)), 0);
const unitName = bu => UNITS[bu] || bu || '';
const forUnit = bu => bu ? `for the ${unitName(bu)}` : '';

function block(title, tip, body, id) {
  const open = state.tips.has(title);
  return `<section class="block"${id ? ` id="${id}"` : ''}>
    <div class="head"><h2>${esc(title)}</h2>${tip ? `<button class="tipbtn" type="button" data-tip="${esc(title)}" aria-expanded="${open}" aria-label="What is this?"><span>?</span></button>` : ''}</div>
    ${tip && open ? `<p class="tip">${esc(tip)}</p>` : ''}
    ${body}
  </section>`;
}
function bars(items) {
  const list = items.filter(i => num(i.value) >= 1).sort((a, b) => b.value - a.value);
  if (!list.length) return '<p class="say">Nothing recorded yet.</p>';
  const max = list[0].value;
  return `<ul class="bars">${list.map(i => `<li><div class="lab"><span>${esc(i.label)}</span><b>${rupee(i.value)}</b></div>
    <div class="track"><div class="fill" style="width:${Math.max(2, (i.value / max) * 100).toFixed(1)}%"></div></div></li>`).join('')}</ul>`;
}
function rows(items) {
  return `<dl class="rows">${items.map(i => `<div class="row${i.cls ? ' ' + i.cls : ''}"><dt>${esc(i.k)}${i.ks ? `<small>${esc(i.ks)}</small>` : ''}</dt>
    <dd>${esc(i.v)}${i.vs ? `<small>${esc(i.vs)}</small>` : ''}</dd></div>`).join('')}</dl>`;
}
const balance = (code, unit = state.unit) => sum(state.data.balances.filter(b => b.code === code && inUnit(b.bu, unit)));

function lead(cls, kicker, value, sub, extra = '') {
  return `<section class="lead ${cls}"><p class="lk">${esc(kicker)}</p><p class="lv">${value}</p>${sub ? `<p class="ls">${esc(sub)}</p>` : ''}${extra}</section>`;
}
function ioBars(inc, out) {
  const max = Math.max(inc, out, 1);
  return `<div class="io lio"><div><span>Money in</span><b>${rupee(inc)}</b><i style="width:${(inc / max * 100).toFixed(1)}%"></i></div>
    <div><span>Money out</span><b>${rupee(out)}</b><i class="out" style="width:${(out / max * 100).toFixed(1)}%"></i></div></div>`;
}
const INCOME_EVENTS = new Set(['store_daily_close', 'plant_sale', 'customer_advance_received', 'customer_credit_collection', 'record_income']);

/* ---------- figures ---------- */
function monthTotals(month, unit = state.unit) {
  const m = state.data.monthly.filter(r => r.month === month && inUnit(r.bu, unit));
  const income = sum(m.filter(r => r.category === 'income'));
  const spent = sum(m.filter(r => r.category === 'expense'));
  return { income, spent, left: income - spent, rows: m };
}
function byKind(rowsIn, category) {
  const out = {};
  rowsIn.filter(r => r.category === category).forEach(r => { const k = KIND[r.code] || r.name; out[k] = (out[k] || 0) + num(r.amount); });
  return Object.entries(out).map(([label, value]) => ({ label, value }));
}
function sourceName(s) {
  if (s === 'Shri Lalita Store cash') return 'Store cash';
  if (s === 'Mirai Collection Centre cash') return 'Collection Centre cash';
  if (s === 'Maharani Farm cash') return 'Farm cash';
  if (s === 'BOB account') return 'BOB account';
  return s.replace(' (own money)', ', own money');
}

function alerts() {
  const d = state.data, u = state.unit, out = [];
  if (num(d.waiting) > 0) out.push({ lvl: 'watch', text: `${d.waiting} message${d.waiting > 1 ? 's are' : ' is'} waiting to be recorded. Answer the question in chat to finish ${d.waiting > 1 ? 'them' : 'it'}.` });
  if (num(d.to_review) > 0) out.push({ lvl: 'watch', text: `${d.to_review} entr${d.to_review > 1 ? 'ies need' : 'y needs'} a quick check in chat.`, href: '#activity' });
  if (u === 'ALL' || u === 'STORE') {
    const last = d.store_days.at(-1);
    if (last && daysAgo(last.date) > 1) out.push({ lvl: 'act', text: `No store closing recorded since ${dayText(last.date)}.`, href: '#business' });
    const cash = balance('1010', 'ALL');
    if (cash > 50000) out.push({ lvl: 'watch', text: `Store cash shows ${rupee(cash)}. That is high, so some bank deposits may not have been recorded.`, href: '#home-cash' });
  }
  d.people.filter(p => inUnit(p.bu) && num(p.owed) > 0 && daysAgo(p.first_date) > 30)
    .forEach(p => out.push({ lvl: 'watch', text: `${p.person} is still owed ${rupee(p.owed)} ${forUnit(p.bu)}, since ${dayText(p.first_date)}.`, href: '#owed' }));
  if (u === 'ALL' || u === 'CC-MIRAI') {
    const c = d.farmer_cycles[0];
    if (c && num(c.still_to_pay) > 1) out.push({ lvl: 'act', text: `Farmers are still to be paid ${rupee(c.still_to_pay)} for ${dayText(c.cycle_start)} to ${dayText(c.cycle_end)}.`, href: '#business' });
  }
  return out.sort((a, b) => (a.lvl === 'act' ? 0 : 1) - (b.lvl === 'act' ? 0 : 1)).slice(0, 3);
}

/* ---------- screens ---------- */
function hero() {
  const u = state.unit, now = monthTotals(thisMonth()), prev = monthTotals(lastMonth());
  const mName = new Date().toLocaleDateString('en-IN', { month: 'long' });
  const max = Math.max(now.income, now.spent, 1);
  const who = u === 'ALL' ? 'all three businesses' : `the ${unitName(u)}`;
  const verdict = now.left >= 0 ? `${mName} so far: more money came in than went out` : `${mName} so far: more money went out than came in`;
  return `<section class="hero" aria-label="This month">
    <p class="hero-k">${esc(verdict)}</p>
    <p class="hero-n ${now.left < 0 ? 'neg' : ''}">${rupee(now.left)}</p>
    <p class="hero-s">${now.left >= 0 ? 'left over' : 'short'} across ${esc(who)}</p>
    <div class="io">
      <div><span>Money in</span><b>${rupee(now.income)}</b><i style="width:${(now.income / max * 100).toFixed(1)}%"></i></div>
      <div><span>Money out</span><b>${rupee(now.spent)}</b><i class="out" style="width:${(now.spent / max * 100).toFixed(1)}%"></i></div>
    </div>
    <p class="hero-f">Last month in full: ${rupee(prev.left)} left over.</p>
  </section>`;
}

function tiles() {
  const d = state.data, cyc = d.farmer_cycles[0];
  const farm = monthTotals(thisMonth(), 'FARM'), store = monthTotals(thisMonth(), 'STORE'), cc = monthTotals(thisMonth(), 'CC-MIRAI');
  const feed = sum(d.feed.filter(f => f.business === 'FARM'), f => f.value_left);
  const t = [
    (() => { const mk = farmMilk(); return mk.litres
      ? { u: 'FARM', n: `₹${(farm.spent / mk.litres).toFixed(2)}`, what: 'cost per litre', s: `${Math.round(mk.litres).toLocaleString('en-IN')} L produced, ${rupee(farm.spent)} spent this month.` }
      : { u: 'FARM', n: rupee(farm.spent), what: 'spent this month', s: `Feed in stock worth ${rupee(feed)}.` }; })(),
    { u: 'STORE', n: rupee(sum(store.rows.filter(r => r.code === '4000'))), what: 'sold this month', s: `Customers owe ${rupee(balance('1100', 'STORE'))}.` },
    { u: 'CC-MIRAI', n: rupee(cc.left), what: 'left over this month', s: cyc ? `Last fortnight ${Math.round(num(cyc.litres)).toLocaleString('en-IN')} L bought at about ₹${(num(cyc.milk_cost) / Math.max(num(cyc.litres), 1)).toFixed(2)} a litre.` : '' }
  ];
  return `<section class="block"><div class="head"><h2>Your businesses</h2></div><div class="tiles">${t.map(x =>
    `<button type="button" class="tile u-${x.u}" data-go="${x.u}"><span class="tn">${esc(UNITS[x.u])}</span><span class="tv">${x.n}</span><span class="tw">${esc(x.what)}</span><span class="ts">${esc(x.s)}</span></button>`).join('')}</div></section>`;
}

function home() {
  const d = state.data, u = state.unit, a = alerts();
  let html = hero();
  html += `<section class="block needs"><div class="head"><h2>${a.length ? 'Needs you' : 'All clear'}</h2></div>` +
    (a.length ? `<ul class="alerts">${a.map(x => `<li class="${x.lvl}"><span class="dot ${x.lvl}"></span><div><span class="lvl">${x.lvl === 'act' ? 'Act now' : 'Keep an eye'}</span>${esc(x.text)}${x.href ? `<br><a href="${x.href}">See details</a>` : ''}</div></li>`).join('')}</ul>`
      : '<p class="calm">Nothing needs your attention today.</p>') + '</section>';

  if (u === 'ALL') html += tiles();

  const ppl = d.people.filter(p => inUnit(p.bu));
  const ib = d.between_businesses.filter(r => u === 'ALL' || r.owing_business === u || r.owed_to_business === u);
  html += `<section class="block"><div class="head"><h2>Money owed</h2></div><div class="pair">
    <a href="#owed"><span class="pv">${rupee(sum(ppl, p => p.owed))}</span><span class="pl">to people who paid from their own pocket</span></a>
    ${u === 'STORE' || u === 'ALL' ? `<a href="#owed"><span class="pv">${rupee(balance('1100', 'STORE'))}</span><span class="pl">customers owe the Store</span></a>` :
      `<a href="#owed"><span class="pv">${rupee(sum(ib, r => r.amount_owed))}</span><span class="pl">${esc(unitName(u))} owes the Store</span></a>`}
  </div></section>`;

  const places = [
    { code: '1010', label: 'Store counter', show: u === 'ALL' || u === 'STORE' },
    { code: '1030', label: 'Collection Centre', show: u === 'ALL' || u === 'CC-MIRAI' },
    { code: '1020', label: 'Farm', show: u === 'ALL' || u === 'FARM' }
  ].filter(p => p.show).map(p => ({ ...p, value: balance(p.code, 'ALL') })).filter(p => Math.round(p.value) !== 0);
  if (places.length) {
    const storeHigh = places.some(p => p.code === '1010' && p.value > 50000);
    html += block('Cash in hand', 'Cash that should be at each place, worked out from everything recorded in chat: cash sales and money received, minus cash spent and cash deposited.',
      rows(places.map(p => ({ k: p.label, v: rupee(p.value), vs: p.code === '1010' && storeHigh ? 'probably too high' : '', cls: p.code === '1010' && storeHigh ? 'watch' : '' }))) +
      (storeHigh ? '<p class="say watch">Some store cash deposits to BOB were not recorded in the past, so this figure is likely higher than the real cash.</p>' : ''), 'home-cash');
  }

  const now = monthTotals(thisMonth());
  html += block('Where money went this month', 'Money spent this month, by kind, biggest first.', bars(byKind(now.rows, 'expense')));
  const src = {};
  d.sources.filter(s => s.month === thisMonth() && inUnit(s.bu)).forEach(s => { const k = sourceName(s.source); src[k] = (src[k] || 0) + num(s.amount); });
  html += block('Paid from', 'Which money paid for things this month: the BOB account, cash at a place, or someone\'s own pocket. Moving money between cash and bank is not counted.',
    bars(Object.entries(src).map(([label, value]) => ({ label, value }))));
  return html;
}

function cleanDesc(e) {
  let t = String(e.description || '');
  if (e.type === 'store_daily_close' || e.type === e.description) return '';
  t = t.replace(/^[a-z_]+( for \d{4}-\d{2})?:\s*/i, '').replace(/^User supplied WhatsApp store cash closing, requested expense totals only:\s*/i, '');
  return t;
}
function activity() {
  const list = state.data.activity.filter(e => inUnit(e.bu));
  if (!list.length) return block('What happened', '', '<p class="empty">Nothing recorded yet.</p>');
  const shown = list.slice(0, state.feedShown);
  const week = list.filter(e => daysAgo(e.date) < 7 && !e.undone && e.type !== 'reversal');
  const wIn = sum(week.filter(e => INCOME_EVENTS.has(e.type)));
  const wOut = sum(week.filter(e => !INCOME_EVENTS.has(e.type) && e.type !== 'money_transfer'));
  let feed = '', day = '';
  shown.forEach(e => {
    if (e.date !== day) {
      if (day) feed += '</ul>';
      day = e.date;
      const label = daysAgo(e.date) === 0 ? 'Today' : daysAgo(e.date) === 1 ? 'Yesterday' : parseDay(e.date).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
      feed += `<h3 class="day">${esc(label)}</h3><ul class="feed">`;
    }
    const what = EVENT[e.type] || 'Entry';
    const tag = state.unit === 'ALL' && e.bu ? `<span class="bu u-${esc(e.bu)}">${esc(unitName(e.bu))}</span>` : '';
    const sign = INCOME_EVENTS.has(e.type) ? '+' : '';
    const detail = e.type === 'farmer_settlement' ? `${e.n} farmers` : cleanDesc(e);
    feed += `<li class="${e.undone ? 'undone' : ''}"><div class="line"><span class="what">${esc(what)}</span><b class="${sign ? 'in' : ''}">${sign}${rupee(e.amount)}</b></div>
      ${tag}${e.undone ? '<div class="detail">Undone later</div>' : ''}${detail ? `<div class="detail">${esc(detail)}</div>` : ''}</li>`;
  });
  feed += '</ul>';
  if (list.length > shown.length) feed += `<button class="more" type="button" id="more">Show older entries</button>`;
  return lead('l-' + state.unit, 'Last 7 days', `${week.length} entries`, 'recorded from chat. Amounts with + are money coming in.', ioBars(wIn, wOut)) +
    `<section class="block"><div class="head"><h2>Every entry, newest first</h2></div>${feed}</section>`;
}

function owed() {
  const d = state.data, u = state.unit;
  const pplAll = d.people.filter(p => inUnit(p.bu));
  const owedToUsTotal = (u === 'ALL' || u === 'STORE' ? balance('1100', 'STORE') : 0)
    + (u === 'ALL' || u === 'CC-MIRAI' ? sum(d.farmer_advances.filter(f => num(f.outstanding_balance) > 0), f => f.outstanding_balance) : 0)
    + Math.max(0, balance('1250'));
  let html = `<section class="lead l-${u}"><p class="lk">Who owes whom</p><div class="pair lpair">
    <div><span class="pv">${rupee(sum(pplAll, p => p.owed))}</span><span class="pl">you owe people who paid from their own pocket</span></div>
    <div><span class="pv">${rupee(owedToUsTotal)}</span><span class="pl">customers, farmers and staff owe you</span></div></div></section>`;
  const ib = d.between_businesses.filter(r => u === 'ALL' || r.owing_business === u || r.owed_to_business === u);
  html += block('Between your businesses', 'When one business pays for another (usually the Store\'s BOB account paying for the Farm or Collection Centre), the other business owes it back.',
    ib.length ? rows(ib.map(r => ({ k: `${unitName(r.owing_business)} owes ${unitName(r.owed_to_business)}`, v: rupee(r.amount_owed) })))
      : '<p class="say">Nothing owed between businesses.</p>');

  const ppl = d.people.filter(p => inUnit(p.bu) && (num(p.owed) !== 0 || num(p.paid_by_them) > 0));
  html += block('Paid from their own money', 'Money people paid from their own pocket for the businesses, and how much has been paid back to them.',
    ppl.length ? rows([
      ...ppl.map(p => ({
        k: p.person, ks: `Paid ${rupee(p.paid_by_them)} ${forUnit(p.bu)}, first on ${dayText(p.first_date)}`,
        v: rupee(p.owed), vs: num(p.paid_back) > 0 ? `${rupee(p.paid_back)} paid back` : 'Nothing paid back yet',
        cls: daysAgo(p.first_date) > 30 && num(p.owed) > 0 ? 'watch' : ''
      })),
      { k: 'Still to pay back', v: rupee(sum(ppl, p => p.owed)), cls: 'total' }
    ]) : '<p class="say">Nobody is owed money.</p>');

  const owedToUs = [];
  if (u === 'ALL' || u === 'STORE') {
    const coll = d.customer_collections.find(c => c.month === thisMonth());
    owedToUs.push({ k: 'Store customers', ks: 'Milk and goods taken on credit', v: rupee(balance('1100', 'STORE')), vs: coll ? `${rupee(coll.collected)} collected this month` : '' });
    const adv = -balance('2300', 'STORE');
    if (adv > 0) owedToUs.push({ k: 'Customers paid in advance', ks: 'Goods still to be given against this', v: rupee(adv) });
  }
  if (u === 'ALL' || u === 'CC-MIRAI') {
    const fa = d.farmer_advances.filter(f => num(f.outstanding_balance) > 0);
    if (fa.length) owedToUs.push({ k: 'Farmer advances', ks: `${fa.length} farmer${fa.length > 1 ? 's' : ''}, taken back from their milk payments`, v: rupee(sum(fa, f => f.outstanding_balance)) });
  }
  const staff = balance('1250');
  if (Math.round(staff) > 0) owedToUs.push({ k: 'Staff advances', ks: 'Taken back from salaries', v: rupee(staff) });
  html += block('Owed to the businesses', 'Money others owe you: customer dues, advances given to farmers and staff.',
    owedToUs.length ? rows(owedToUs) : '<p class="say">Nothing owed.</p>');
  return html;
}

function farmMilk(month = thisMonth()) {
  const m = (state.data.farm_milk || []).filter(x => String(x.date).startsWith(month));
  const litres = sum(m, x => x.litres);
  return { days: m, litres, avg: m.length ? litres / m.length : 0 };
}
function farm() {
  const d = state.data, fm = monthTotals(thisMonth(), 'FARM'), milk = farmMilk();
  const perL = milk.litres ? fm.spent / milk.litres : 0;
  const feed = d.feed.filter(f => f.business === 'FARM');
  let html = perL
    ? lead('l-FARM', 'Farm cost per litre, this month', `₹${perL.toFixed(2)}`, `${rupee(fm.spent)} spent ÷ ${Math.round(milk.litres).toLocaleString('en-IN')} L of milk produced. Feed taken from stock and salaries count once they are recorded, so this will rise.`)
    : lead('l-FARM', 'Farm, this month', rupee(fm.spent), 'spent on running the farm');
  if (milk.days.length) {
    const max = Math.max(...milk.days.map(x => num(x.litres)), 1);
    const short = milk.days.filter(x => x.cows && x.cows < Math.max(...milk.days.map(y => y.cows || 0)));
    html += block('Milk produced this month', 'Total farm milk each day, morning and evening together, from the milk report or your chat message.',
      `<p class="big">${Math.round(milk.litres).toLocaleString('en-IN')} L</p><p class="say">about ${milk.avg.toFixed(1)} L a day over ${milk.days.length} days</p>
       <div class="cols" role="img" aria-label="Farm milk each day this month">${milk.days.map(x => `<div class="c" title="${esc(dayText(x.date))}: ${esc(x.litres)} L"><i class="k1 farmbar" style="height:${(num(x.litres) / max * 140).toFixed(1)}px"></i></div>`).join('')}</div>
       <div class="axis"><span>${esc(dayText(milk.days[0].date))}</span><span>${esc(dayText(milk.days.at(-1).date))}</span></div>
       ${short.length ? `<p class="say watch">Fewer cows were recorded on ${esc(short.map(x => dayText(x.date)).join(', '))}.</p>` : ''}`);
  }
  html += block('Feed in stock', 'Feed bought and not yet used up. When new feed of the same kind is bought, the old stock is counted as used unless you say some is left.',
    feed.length ? rows([...feed.map(f => ({
      k: f.item_key.replace(/^./, c => c.toUpperCase()),
      ks: `${f.quantity_left ? Math.round(f.quantity_left).toLocaleString('en-IN') + ' ' + f.unit + ' left, ' : ''}bought ${dayText(f.oldest_purchase)}`,
      v: rupee(f.value_left)
    })), { k: 'Total feed in stock', v: rupee(sum(feed, f => f.value_left)), cls: 'total' }]) : '<p class="say">No feed in stock is recorded.</p>');
  html += block('Farm spending by kind', 'Money spent on the farm this month, by kind, biggest first.', bars(byKind(fm.rows, 'expense')));
  if (!perL) html += block('Cost per litre', 'What one litre of the farm\'s milk costs to produce: all farm spending divided by litres produced.',
    '<p class="say">Send the farm\'s milk litres in chat, for example "farm milk 85 litres today", and this will fill in.</p>');
  return html;
}

function store() {
  const d = state.data, days = d.store_days.slice(-30);
  const last = d.store_days.at(-1);
  const sm = d.store_days.filter(x => String(x.date).startsWith(thisMonth()));
  let html = lead('l-STORE', 'Store, this month', rupee(sum(sm, x => x.total)), `sold in ${sm.length} day${sm.length === 1 ? '' : 's'}, about ${rupee(sum(sm, x => x.total) / Math.max(sm.length, 1))} a day`);
  if (days.length) {
    const max = Math.max(...days.map(x => num(x.cash) + num(x.upi) + num(x.credit)), 1);
    const late = last && daysAgo(last.date) > 1;
    html += block('Daily sales', 'Store sales each day from the closing report, split into cash, UPI and sales on credit.',
      `<p class="say${late ? ' act' : ''}">Last closing recorded: ${dayText(last.date)}${late ? '. Closings after this are missing.' : '.'}</p>
       <div class="cols" role="img" aria-label="Daily store sales for the last ${days.length} days">${days.map(x =>
        `<div class="c" title="${esc(dayText(x.date))}: ${rupee(x.total)}"><i class="k1" style="height:${(num(x.cash) / max * 140).toFixed(1)}px"></i><i class="k2" style="height:${(num(x.upi) / max * 140).toFixed(1)}px"></i><i class="k3" style="height:${(num(x.credit) / max * 140).toFixed(1)}px"></i></div>`).join('')}</div>
       <div class="axis"><span>${esc(dayText(days[0].date))}</span><span>${esc(dayText(days.at(-1).date))}</span></div>
       <div class="key"><span style="--c:var(--bar)">Cash</span><span style="--c:var(--bar-2)">UPI</span><span style="--c:var(--bar-3)">On credit</span></div>`);
    const mm = d.store_days.filter(x => String(x.date).startsWith(thisMonth()));
    html += block('Sales this month', 'Total sales this month from the daily closings.',
      rows([{ k: 'Cash', v: rupee(sum(mm, x => x.cash)) }, { k: 'UPI', v: rupee(sum(mm, x => x.upi)) },
        { k: 'On credit', v: rupee(sum(mm, x => x.credit)) }, { k: 'Total sales', v: rupee(sum(mm, x => x.total)), cls: 'total' }]));
  }
  const coll = d.customer_collections.find(c => c.month === thisMonth());
  html += block('Customer dues', 'Money customers owe the store for milk and goods taken on credit.',
    `<p class="big">${rupee(balance('1100', 'STORE'))}</p><p class="say">${coll ? `${rupee(coll.collected)} collected and ${rupee(coll.new_credit)} newly given on credit this month.` : ''}</p>`);
  return html;
}

function centre() {
  const d = state.data, c = d.farmer_cycles[0], cm = monthTotals(thisMonth(), 'CC-MIRAI');
  let html = lead('l-CC-MIRAI', 'Collection Centre, this month', rupee(cm.left), 'left over after paying for milk', ioBars(cm.income, cm.spent));
  if (c) {
    const perL = num(c.litres) ? num(c.milk_cost) / num(c.litres) : 0;
    html += block('Latest farmer fortnight', 'Milk bought from farmers in the last settled fortnight, and how much is still to be paid to them.',
      `<p class="mid">${esc(dayText(c.cycle_start))} to ${esc(dayText(c.cycle_end))}</p>` + rows([
        { k: 'Farmers', v: String(c.farmers) },
        { k: 'Milk bought', v: `${Math.round(num(c.litres)).toLocaleString('en-IN')} L` },
        { k: 'Cost of milk', v: rupee(c.milk_cost), vs: perL ? `about ₹${perL.toFixed(2)} a litre` : '' },
        { k: 'Sold to plant in these days', v: rupee(c.plant_sales) },
        { k: 'Still to pay farmers', v: rupee(c.still_to_pay), cls: num(c.still_to_pay) > 1 ? 'watch total' : 'total' }
      ]));
  }
  const m = monthTotals(thisMonth(), 'CC-MIRAI');
  html += block('This month', 'Milk sold to the plant and milk bought from farmers this month. Farmer bills are added when each fortnight is settled.',
    rows([{ k: 'Milk sold to plant', v: rupee(sum(m.rows.filter(r => r.code === '4100'))) },
      { k: 'Milk bought from farmers', v: rupee(sum(m.rows.filter(r => r.code === '5000'))) }]));
  const fa = d.farmer_advances.filter(f => num(f.outstanding_balance) > 0).sort((a, b) => b.outstanding_balance - a.outstanding_balance);
  html += block('Farmer advances', 'Advances given to farmers that are still to be taken back from their milk payments.',
    fa.length ? rows(fa.slice(0, 8).map(f => ({ k: f.farmer_name, ks: f.farmer_code ? `Farmer ${f.farmer_code}` : '', v: rupee(f.outstanding_balance) })))
      : '<p class="say">No advances outstanding.</p>');
  return html;
}

function business() {
  const u = state.unit;
  if (u === 'FARM') return farm();
  if (u === 'STORE') return store();
  if (u === 'CC-MIRAI') return centre();
  return farm() + store() + centre();
}

function month() {
  const months = [...new Set(state.data.monthly.map(r => r.month))].sort();
  if (!months.length) return block('Monthly summary', '', '<p class="empty">Nothing recorded yet.</p>');
  if (state.monthIdx == null || state.monthIdx >= months.length) state.monthIdx = months.length - 1;
  const mk = months[state.monthIdx], t = monthTotals(mk);
  let html = `<div class="pager"><button type="button" id="prev" ${state.monthIdx === 0 ? 'disabled' : ''}>Earlier</button>
    <strong>${esc(monthName(mk))}</strong><button type="button" id="next" ${state.monthIdx === months.length - 1 ? 'disabled' : ''}>Later</button></div>`;
  html += lead('l-' + state.unit, 'Left over', rupee(t.left), 'money earned minus money spent. Feed counts when it is used.', ioBars(t.income, t.spent));
  if (state.unit === 'ALL') {
    html += block('By business', 'How each business did this month.', rows(['FARM', 'STORE', 'CC-MIRAI'].map(b => {
      const x = monthTotals(mk, b); return { k: UNITS[b], ks: `${rupee(x.income)} earned, ${rupee(x.spent)} spent`, v: rupee(x.left) };
    })));
  }
  const mm = (state.data.farm_milk_months || []).find(x => x.month === mk);
  if (mm && num(mm.litres) > 0 && (state.unit === 'ALL' || state.unit === 'FARM')) {
    const fs = monthTotals(mk, 'FARM').spent;
    html += block('Farm milk and cost per litre', 'Farm spending in this month divided by the milk the farm produced in this month.', rows([
      { k: 'Milk produced', ks: mm.days ? `about ${(num(mm.litres) / mm.days).toFixed(1)} L a day` : '', v: `${Math.round(num(mm.litres)).toLocaleString('en-IN')} L` },
      { k: 'Farm spending', v: rupee(fs) },
      { k: 'Cost per litre', v: `₹${(fs / num(mm.litres)).toFixed(2)}`, cls: 'total' }
    ]) + '<p class="say">Feed taken from stock and salaries count only once they are recorded.</p>');
  }
  html += block('Money earned', 'Sales and other income this month.', bars(byKind(t.rows, 'income')));
  html += block('Money spent', 'Running costs this month, by kind, biggest first.', bars(byKind(t.rows, 'expense')));
  return html;
}

function setPwPanel() {
  return `<section class="lead setpw"><p class="lk">Set a password</p>
    <p class="ls">You signed in with an email link. Choose a password so next time you can sign in straight away, without waiting for an email.</p>
    <form id="pw-form"><label for="newpw">New password (at least 8 characters)</label>
    <input id="newpw" type="password" autocomplete="new-password" minlength="8" required>
    <button type="submit">Save password</button></form><p id="pw-msg" class="note" role="status"></p></section>`;
}

/* ---------- render and events ---------- */
const SCREENS = { home, activity, owed, business, month };
function tab() { const h = location.hash.slice(1); return SCREENS[h] ? h : (h === 'home-cash' ? 'home' : 'home'); }
function render(keepScroll) {
  if (!state.data) return;
  const t = tab();
  document.querySelectorAll('.tabs a').forEach(a => { if (a.dataset.tab === t) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.querySelectorAll('.units button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.unit === state.unit)));
  document.body.dataset.unit = state.unit;
  const y = window.scrollY;
  try { main.innerHTML = (state.needPw ? setPwPanel() : '') + SCREENS[t](); }
  catch (err) { console.error(err); main.innerHTML = '<p class="empty">This screen could not be shown. Pull down to refresh, or try again later.</p>'; }
  if (keepScroll) window.scrollTo(0, y);
  else if (location.hash === '#home-cash') document.getElementById('home-cash')?.scrollIntoView();
  else window.scrollTo(0, 0);
}
document.querySelector('.units').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  state.unit = b.dataset.unit; state.feedShown = 40;
  try { localStorage.setItem('unit', state.unit); } catch {}
  render();
});
main.addEventListener('submit', async e => {
  if (e.target.id !== 'pw-form') return;
  e.preventDefault();
  const pw = document.getElementById('newpw').value, m = document.getElementById('pw-msg');
  if (pw.length < 8) { m.textContent = 'Use at least 8 characters.'; return; }
  m.textContent = 'Saving…';
  const { error } = await client.auth.updateUser({ password: pw, data: { has_password: true } });
  if (error) { m.textContent = `The password could not be saved: ${error.message}`; return; }
  state.needPw = false; render(true);
  freshBtn.textContent = 'Password saved';
  setTimeout(() => state.data && setFresh(), 4000);
});
main.addEventListener('click', e => {
  const go = e.target.closest('[data-go]');
  if (go) { state.unit = go.dataset.go; try { localStorage.setItem('unit', state.unit); } catch {} if (location.hash === '#business') render(); else location.hash = '#business'; return; }
  const tipb = e.target.closest('[data-tip]');
  if (tipb) { const k = tipb.dataset.tip; state.tips.has(k) ? state.tips.delete(k) : state.tips.add(k); render(true); return; }
  if (e.target.id === 'more') { state.feedShown += 40; render(true); return; }
  if (e.target.id === 'prev') { state.monthIdx--; render(true); return; }
  if (e.target.id === 'next') { state.monthIdx++; render(true); }
});
window.addEventListener('hashchange', () => render());

/* ---------- loading data ---------- */
const freshBtn = document.getElementById('refresh');
let client = null;
function setFresh() {
  const t = new Date(state.data.generated_at);
  freshBtn.textContent = `Updated ${t.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}
async function load() {
  freshBtn.textContent = 'Updating…';
  try {
    let data;
    if (new URLSearchParams(location.search).has('demo')) {
      data = await (await fetch('sample.json', { cache: 'no-store' })).json();
    } else {
      const { data: d, error } = await client.rpc('get_dashboard');
      if (error) throw error;
      data = d;
    }
    state.data = data;
    try { localStorage.setItem('last', JSON.stringify(data)); } catch {}
    setFresh(); render(true);
  } catch (err) {
    console.error(err);
    if (err && (err.code === '42501' || /not allowed/i.test(err.message || ''))) {
      main.innerHTML = '<p class="empty">This email is not on the list of people who can see the figures. Ask Anshul to add it, or sign in with another email.</p><button class="more" type="button" id="signout">Sign out</button>';
      document.getElementById('signout').onclick = async () => { await client.auth.signOut(); location.reload(); };
      freshBtn.textContent = '';
      return;
    }
    let cached = null; try { cached = JSON.parse(localStorage.getItem('last')); } catch {}
    if (cached) { state.data = cached; render(true); freshBtn.textContent = `Offline. Showing ${new Date(cached.generated_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`; }
    else { main.innerHTML = '<p class="empty">The figures could not be loaded. Check the internet connection, then tap Refresh at the top.</p>'; freshBtn.textContent = 'Refresh'; }
  }
}
freshBtn.addEventListener('click', load);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.data) load(); });

function showSignin() {
  document.body.classList.add('out');
  main.hidden = true;
  freshBtn.textContent = '';
  const sec = document.getElementById('signin'); sec.hidden = false;
  const msg = document.getElementById('signin-msg'), btn = document.querySelector('#signin-form button');
  const hp = new URLSearchParams(location.hash.slice(1));
  if (hp.get('error_code') === 'otp_expired') msg.textContent = 'That sign-in link has expired or was already used. Each new link cancels the older ones, so always open the newest email.';
  else if (hp.get('error')) msg.textContent = 'Sign-in did not finish. Please ask for a new link.';
  if (hp.get('error')) history.replaceState(null, '', location.pathname);
  const emailEl = document.getElementById('email'), pwEl = document.getElementById('password'), linkBtn = document.getElementById('link-btn');
  document.getElementById('signin-form').addEventListener('submit', async e => {
    e.preventDefault();
    if (!pwEl.value) { msg.textContent = 'Type your password, or use the email link below.'; pwEl.focus(); return; }
    msg.textContent = 'Signing in…'; btn.disabled = true;
    const { error } = await client.auth.signInWithPassword({ email: emailEl.value.trim(), password: pwEl.value });
    btn.disabled = false;
    if (error) { msg.textContent = /invalid/i.test(error.message) ? 'That email and password do not match. Check them and try again.' : `Could not sign in: ${error.message}`; return; }
    try { await client.auth.updateUser({ data: { has_password: true } }); } catch {}
    location.replace(location.pathname + '#home'); location.reload();
  });
  linkBtn.addEventListener('click', async () => {
    const email = emailEl.value.trim();
    if (!email) { msg.textContent = 'Type your email first.'; emailEl.focus(); return; }
    msg.textContent = 'Sending…'; linkBtn.disabled = true;
    const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error && /rate limit/i.test(error.message)) msg.textContent = 'Too many sign-in emails were sent in the last hour. Please wait about an hour, then press once.';
    else if (error) msg.textContent = `The link could not be sent: ${error.message}`;
    else msg.textContent = `Link sent to ${email}. Open the newest email in this same browser and tap the link.`;
    setTimeout(() => { linkBtn.disabled = false; }, 60000);
  });
}

async function start() {
  try { const u = localStorage.getItem('unit'); if (u && UNITS[u]) state.unit = u; } catch {}
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (new URLSearchParams(location.search).has('demo')) return load();
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm');
  const cfg = window.DASH_CONFIG;
  client = createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const { data: { session } } = await client.auth.getSession();
  if (!session) return showSignin();
  state.needPw = !session.user?.user_metadata?.has_password;
  if (!SCREENS[location.hash.slice(1)]) history.replaceState(null, '', location.pathname + '#home');
  load();
}
start();
