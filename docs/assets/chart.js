// Monthly values are sampled after all trades and distributions on the last available day.
const tickLabel = (n, rate) => {
  const v = rate ? n * 100 : n;
  const unit = rate ? '%' : Math.abs(v) >= 1e8 ? '亿' : Math.abs(v) >= 1e4 ? '万' : '';
  const q = unit === '亿' ? 1e8 : unit === '万' ? 1e4 : 1;
  return (v < 0 ? '−' : '') + (rate ? '' : '$') + Number((Math.abs(v) / q).toPrecision(4)) + unit;
};

export function drawChart(el, run, metric, selected, showCost, onPoint) {
  const n = run.months,
    w = el.clientWidth,
    h = el.clientHeight;
  if (!w || !h) return;
  const rate = metric === 'roi';
  const series = run.results
    .filter((r) => selected.has(r.id))
    .map((s) => ({
      color: s.color,
      id: s.id,
      values: s.points.map((p) => p[metric]),
    }));
  if (showCost && metric === 'value')
    series.unshift({ color: '#8799b4', id: 'cost', values: run.results[0].points.map((p) => p.cost) });
  const values = series.flatMap((s) => s.values).filter((v) => v !== null);
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values);
  const range = (max - min || 1) / (h < 280 ? 4 : 5);
  const scale = 10 ** Math.floor(Math.log10(range));
  const step = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10].find((s) => s * scale >= range) * scale;
  const lo = Math.floor(min / step),
    hi = Math.max(lo + 1, Math.ceil(max / step));
  const labels = Array.from({ length: hi - lo + 1 }, (_, i) => tickLabel((lo + i) * step, rate));
  const left = Math.max(38, Math.max(...labels.map((l) => l.length)) * 7 + 13),
    right = w - 11,
    top = 12,
    base = h - 29;
  const X = (i) => (n === 1 ? (left + right) / 2 : left + (i * (right - left)) / (n - 1));
  const Y = (v) => base - ((v / step - lo) / (hi - lo)) * (base - top);
  const tickCount = Math.max(2, Math.floor((right - left) / (n <= 24 ? 76 : 58)) + 1);
  let svg =
    '<defs><linearGradient id="wash" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#3878fb" stop-opacity=".14"/><stop offset="1" stop-color="#3878fb" stop-opacity=".012"/></linearGradient></defs>';
  for (let i = lo; i <= hi; i++) {
    const y = Y(i * step);
    svg +=
      '<path d="M' +
      left +
      ' ' +
      y +
      'H' +
      right +
      '" stroke="' +
      (i === 0 ? '#d8e1ee' : '#e1e7f0') +
      '" ' +
      (i === 0 ? '' : 'stroke-dasharray="3 4"') +
      '/>';
    svg +=
      '<text x="' + (left - 10) + '" y="' + (y + 4) + '" text-anchor="end">' + labels[i - lo] + '</text>';
  }
  const dates = run.results[0].points.map((p) => p.date);
  let ticks = [];
  if (n > 24) {
    const firstYear = Number(dates[0].slice(0, 4)),
      lastYear = Number(dates.at(-1).slice(0, 4));
    const stride = Math.ceil((lastYear - firstYear + 1) / tickCount);
    for (let i = 0; i < n; i++)
      if (
        (i === 0 || dates[i].slice(5, 7) === '01') &&
        (lastYear - Number(dates[i].slice(0, 4))) % stride === 0
      )
        ticks.push(i);
    if (ticks.length > 1 && X(ticks[1]) - X(ticks[0]) < 44) ticks.shift();
    if (ticks[0] !== 0 && X(ticks[0]) - left > 45) ticks.unshift(0);
  } else {
    const count = Math.min(n, tickCount);
    ticks = Array.from({ length: count }, (_, j) => Math.round((j * (n - 1)) / Math.max(count - 1, 1)));
  }
  for (const i of ticks) {
    const t = n > 24 ? dates[i].slice(0, 4) : dates[i].slice(0, 7);
    svg +=
      '<text x="' +
      X(i) +
      '" y="' +
      (h - 4) +
      '" text-anchor="' +
      (X(i) > w - 26 ? 'end' : 'middle') +
      '">' +
      t +
      '</text>';
  }
  const lines = [],
    dots = [];
  for (const s of series) {
    let path = '',
      start = -1;
    s.values.forEach((v, i) => {
      if (v == null) return;
      if (start < 0) start = i;
      path += (path ? 'L' : 'M') + X(i).toFixed(2) + ',' + Y(v).toFixed(2);
    });
    if (start < 0) continue;
    if (s.id === 'high' && !rate)
      svg += '<path d="' + path + 'L' + right + ',' + Y(0) + 'H' + X(start) + 'Z" fill="url(#wash)"/>';
    const dash = s.id === 'cost' ? 'stroke-dasharray="6 5"' : s.id === 'even' ? 'stroke-dasharray="4 3"' : '';
    lines.push(
      '<path d="' +
        path +
        '" stroke="' +
        s.color +
        '" stroke-width="' +
        (s.id === 'high' ? 2.7 : s.id === 'cost' ? 1.6 : 2.15) +
        '" ' +
        dash +
        '/>',
    );
    dots.push(
      '<circle id="dot-' + s.id + '" r="4.1" fill="' + s.color + '" stroke="white" stroke-width="1.6"/>',
    );
  }
  el.innerHTML =
    '<svg viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" aria-hidden="true">' +
    svg +
    lines.join('') +
    '<g id="guide" visibility="hidden"><path stroke="#8496b5" stroke-dasharray="3 4" d="M0 ' +
    top +
    'V' +
    base +
    '"/></g>' +
    dots.join('') +
    '</svg>';
  let pinned = false,
    index = n - 1;
  const guide = el.querySelector('#guide');
  function mark(i, active) {
    index = Math.min(n - 1, Math.max(0, i));
    guide.setAttribute('visibility', active ? 'visible' : 'hidden');
    guide.setAttribute('transform', 'translate(' + X(index) + ' 0)');
    for (const s of series) {
      const dot = el.querySelector('#dot-' + s.id),
        v = s.values[index];
      if (!dot) continue;
      dot.setAttribute('visibility', v == null ? 'hidden' : 'visible');
      dot.setAttribute('cx', X(index));
      dot.setAttribute('cy', Y(v));
    }
    onPoint(index, active);
  }
  const position = (e) =>
    Math.round(((e.clientX - el.getBoundingClientRect().left - left) / (right - left)) * (n - 1));
  el.onpointermove = (e) => {
    if (!pinned && e.pointerType !== 'touch') mark(position(e), true);
  };
  el.onpointerleave = () => {
    if (!pinned) mark(n - 1, false);
  };
  el.onclick = (e) => {
    const i = Math.max(0, Math.min(n - 1, position(e)));
    pinned = !pinned || i !== index;
    mark(pinned ? i : n - 1, pinned);
  };
  el.onkeydown = (e) => {
    if (e.key === 'Escape') {
      pinned = false;
      mark(n - 1, false);
    }
    if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      pinned = true;
      mark(index + (e.key === 'ArrowLeft' ? -1 : 1), true);
    }
  };
  mark(n - 1, false);
}
