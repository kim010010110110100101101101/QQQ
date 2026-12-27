// Input prices are already split-adjusted. Cash distributions are per share on ex-date.
export const defaults = { months: 120, amount: 1000, stop: 10, resume: 8, step: 10, reinvest: true };
export const strategies = [
  { id: 'high', name: '月高定投', color: '#285df1' },
  { id: 'pause', name: '回撤暂停', color: '#e38022' },
  { id: 'extra', name: '回撤加仓', color: '#009c84' },
  { id: 'open', name: '月初定投', color: '#8756d7' },
  { id: 'even', name: '同本金平摊', color: '#54819d' },
];

export function monthIndex(date) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

// A single positive terminal value and a series of contributions give a monotone equation.
export function xirr(flows, finalDate, value) {
  const end = Date.parse(finalDate);
  const terms = flows
    .filter((f) => f.amount > 0)
    .map((f) => [f.amount, (end - Date.parse(f.date)) / 31536000000]);
  if (!terms.some(([, t]) => t > 0) || value <= 0) return null;
  const fv = (r) => terms.reduce((sum, [a, t]) => sum + a * (1 + r) ** t, 0);
  let lo = -1,
    hi = 1;
  if (value <= fv(lo)) return null;
  while (fv(hi) < value && hi < 1e8) hi *= 2;
  if (fv(hi) < value) return null;
  for (let i = 0; i < 64; i++) {
    const mid = (lo + hi) / 2;
    if (fv(mid) < value) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// The pause rule uses successive swing highs. Extra buys use the running all-time high.
// Each row is tagged BEFORE the current close updates either rule.
function annotate(rows, p) {
  let peak = 0,
    swing = 0,
    trough = 0,
    paused = false,
    fired = 0,
    pending = [];
  return rows.map(([date, open, high, low, close, div], index) => {
    const bar = { date, open, high, low, close, div, paused, pending, signalDate: rows[index - 1]?.[0] };
    if (paused) {
      trough = Math.min(trough, close);
      if (close + 1e-9 >= trough * (1 + p.resume / 100)) {
        swing = close;
        paused = false;
      }
    } else {
      swing = Math.max(swing, close);
      if (close <= swing * (1 - p.stop / 100) + 1e-9) {
        paused = true;
        trough = close;
      }
    }
    if (close >= peak) {
      peak = close;
      fired = 0;
    }
    bar.drawdown = close / peak - 1;
    pending = [];
    while (fired < 3 && -bar.drawdown * 100 + 1e-9 >= (fired + 1) * p.step) {
      pending.push(++fired);
    }
    return bar;
  });
}

export function simulate(rows, options = {}) {
  const p = { ...defaults, ...options };
  if (
    ![p.amount, p.stop, p.resume, p.step].every((v) => Number.isFinite(v) && v > 0) ||
    p.step > 33 ||
    p.stop > 99 ||
    p.resume > 100
  )
    throw Error('请检查回测参数');
  const end = p.end || rows.at(-1)[0].slice(0, 7);
  const first = p.start ? monthIndex(p.start) : p.months ? monthIndex(end) - p.months + 1 : -Infinity;
  const days = annotate(
    rows.filter((r) => r[0].slice(0, 7) <= end),
    p,
  ).filter((d) => monthIndex(d.date) >= first);
  if (!days.length) throw Error('所选时间内没有交易日');
  const months = [];
  let bonus = 0;
  for (const day of days) {
    const key = day.date.slice(0, 7);
    if (key !== months.at(-1)?.key) months.push({ key, first: day, high: day, days: [] });
    const m = months.at(-1);
    if (day.high > m.high.high) m.high = day;
    m.days.push(day);
    bonus += day.pending.reduce((sum, tier) => sum + p.amount * tier, 0);
  }

  const results = strategies.map((s) => {
    let shares = 0,
      cash = 0,
      cost = 0,
      income = 0,
      buys = 0,
      skipped = 0,
      additions = 0;
    const log = [],
      points = [];
    for (const m of months) {
      for (const d of m.days) {
        // Purchases made on the ex-date are not entitled to that day's distribution.
        const earned = shares * d.div;
        const order = (amount, price, kind, reason) => {
          cost += amount;
          shares += amount / price;
          if (amount > 0) buys++;
          log.push({ date: d.date, price, amount, cost, kind, reason, units: amount / price });
        };
        if (s.id === 'extra') {
          for (const tier of d.pending) {
            additions++;
            order(
              tier * p.amount,
              d.open,
              '加仓',
              d.signalDate + ' 收盘回撤达 ' + tier * p.step + '%，次日开盘',
            );
          }
        }
        if (s.id === 'open') {
          if (d === m.first) order(p.amount, d.open, '定投', '月初首个交易日开盘');
        } else if (d === m.high) {
          if (s.id === 'pause' && d.paused) {
            skipped++;
            order(0, d.high, '暂停', '前一交易日收盘仍在暂停期，本月跳过');
          } else {
            const even = s.id === 'even';
            order(
              p.amount + (even ? bonus / months.length : 0),
              d.high,
              '定投',
              even ? '按月平摊加仓预算，月内最高价' : '月内最高价',
            );
          }
        }
        income += earned;
        if (p.reinvest) shares += earned / d.close;
        else cash += earned;
      }
      const last = m.days.at(-1);
      const value = shares * last.close + cash;
      points.push({
        date: last.date,
        cost,
        value,
        skipped,
        additions,
        profit: value - cost,
        roi: cost ? value / cost - 1 : null,
      });
    }
    const final = points.at(-1);
    const rate = xirr(log, final.date, final.value);
    return { ...s, ...final, shares, cash, income, buys, skipped, additions, rate, points, log };
  });
  return {
    results,
    bonus,
    months: months.length,
    start: days[0].date,
    end: days.at(-1).date,
    close: days.at(-1).close,
    p,
  };
}
