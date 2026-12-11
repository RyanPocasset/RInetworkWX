// Monthly climate data, laid out after the Rutgers NJ State Climate Office monthly pages:
//   #station-data  one station at a time, from its GHCN-Daily record (summarized by build_monthly.py)
//   #statewide     Rhode Island and its five counties from NOAA's nClimDiv, with a county map and a
//                  one-month summary beside it, like the station map and its panel
// Each viewer shows one element: tiles, a chart of one month (or the year) across all years with a
// straight-line trend, and a year-by-month table colored by departure from normal.
(function () {
  const RI = window.RI;
  const EL = RI.EL, MON = RI.MON, MONTH = RI.MONTH;
  const PERIODS = MON.concat(['Year']); // period 12 = the calendar year
  const ok = (v) => v !== null && v !== undefined && !Number.isNaN(v);
  const CELL = 0.62; // strongest table tint, so text stays readable on it
  const ZMAX = 2.5; // standard deviations at which the color saturates

  RI.state.st = RI.state.st || { k: 'tavg', disp: 'value', p: 12 };
  RI.state.dv = RI.state.dv || { region: 'Rhode Island', k: 'tavg', disp: 'value', p: 12, y: null, m: null };

  const mk = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  };

  // ---------- series: { name, years, el: {k: [[12]]}, miss: {key: [[12]]} | null, normals: {k: [12]} }
  function column(S, k, p) {
    const g = S.el[k];
    if (!g) return S.years.map(() => null);
    if (p < 12) return g.map((row) => (ok(row[p]) ? row[p] : null));
    return g.map((row) => (row.every(ok) ? (EL[k].sum ? d3.sum(row) : d3.mean(row)) : null));
  }
  function normalOf(S, k, p) {
    const n = S.normals && S.normals[k];
    if (!n) return null;
    if (p < 12) return ok(n[p]) ? n[p] : null;
    return n.every(ok) ? (EL[k].sum ? d3.sum(n) : d3.mean(n)) : null;
  }
  const missOf = (S, k, i, p) => {
    const g = p < 12 && S.miss ? S.miss[RI.MISSKEY[k]] : null;
    return g && g[i] ? g[i][p] || 0 : 0;
  };
  function stats(S, k, p) {
    const vals = column(S, k, p);
    const pts = [];
    vals.forEach((v, i) => { if (v !== null) pts.push({ i, year: S.years[i], v }); });
    const normal = normalOf(S, k, p);
    const mean = pts.length ? d3.mean(pts, (d) => d.v) : null;
    const sd = pts.length >= 8 ? d3.deviation(pts, (d) => d.v) : null;
    return { vals, pts, normal, mean, base: normal !== null ? normal : mean, sd };
  }
  // -1..1, signed so that warm or dry is positive
  const tone = (st, k, v) => (v === null || !st.sd ? 0 : Math.max(-1, Math.min(1, (v - st.base) / st.sd / ZMAX)) * EL[k].warm);
  function rankText(st, k, v, p) {
    if (v === null || st.pts.length < 10) return null;
    const hi = 1 + st.pts.filter((d) => d.v > v).length;
    const lo = 1 + st.pts.filter((d) => d.v < v).length;
    const tie = st.pts.filter((d) => d.v === v).length > 1 ? ' (tie)' : '';
    const what = p < 12 ? MONTH[p] : 'year';
    return (hi <= lo ? `${RI.ordinal(hi)} ${EL[k].hi}` : `${RI.ordinal(lo)} ${EL[k].lo}`) + ` ${what} of ${st.pts.length}${tie}`;
  }
  function trend(st) {
    const P = st.pts;
    if (P.length < 10 || P[P.length - 1].year - P[0].year < 20) return null;
    const mx = d3.mean(P, (d) => d.year), my = d3.mean(P, (d) => d.v);
    const sxx = d3.sum(P, (d) => (d.year - mx) ** 2);
    if (!sxx) return null;
    const b = d3.sum(P, (d) => (d.year - mx) * (d.v - my)) / sxx;
    return { b, a: my - b * mx, y0: P[0].year, y1: P[P.length - 1].year };
  }
  const depWord = (k, d) => {
    const e = EL[k];
    if (Math.abs(d) < 0.5 * 10 ** -e.d) return 'right at normal';
    const amt = RI.fmtV(k, Math.abs(d));
    if (e.unit === '°F') return `${amt} ${d > 0 ? 'above' : 'below'} normal`;
    return `${amt} ${d > 0 ? 'more' : 'less'} than normal`;
  };
  const pctText = (v, n, k) => (n > (k === 'snow' ? 1 : 0.05) ? `${Math.round((100 * v) / n)}% of normal` : null);

  // ---------- viewer frame: message, tiles, note, chart card with month buttons, table, footer
  function frame(el, onPeriod) {
    el.replaceChildren();
    const F = {
      msg: mk('p', 'cv-msg'), tiles: mk('div', 'ri-tiles cv-tiles'), note: mk('p', 'cv-note'),
      card: mk('div', 'ri-card cv-card'), title: mk('h3', 'ri-h3 cv-title'), periods: mk('div', 'cv-periods'),
      chart: mk('div', 'cv-chart'), key: mk('div', 'ri-leg-row cv-key'), tableWrap: mk('div', 'cv-tablewrap'),
      foot: mk('div', 'cv-foot'), cap: mk('p', 'ri-cap cv-cap'), dl: mk('button', 'ri-btn cv-dl', 'Download CSV'), tip: mk('div', 'ri-tip'),
    };
    F.periods.setAttribute('role', 'group');
    F.periods.setAttribute('aria-label', 'Month shown in the chart');
    PERIODS.forEach((lab, p) => {
      const b = mk('button', 'cv-pbtn', lab);
      b.type = 'button';
      b.title = p < 12 ? MONTH[p] + ' in every year' : 'Calendar-year values';
      b.addEventListener('click', () => onPeriod(p));
      F.periods.appendChild(b);
    });
    F.dl.type = 'button';
    const head = mk('div', 'cv-head');
    head.append(F.title, F.periods);
    F.card.append(head, F.chart, F.key);
    F.foot.append(F.cap, F.dl);
    el.append(F.msg, F.tiles, F.note, F.card, F.tableWrap, F.foot, F.tip);
    return F;
  }
  function showMessage(F, text) {
    F.msg.textContent = text;
    F.msg.style.display = text ? '' : 'none';
    [F.tiles, F.note, F.card, F.tableWrap, F.foot].forEach((n) => { n.style.display = text ? 'none' : ''; });
  }

  function tile(label, value, sub) {
    const t = mk('div', 'ri-tile');
    t.append(mk('div', 'ri-tile-label', label), mk('div', 'ri-tile-value', value));
    if (sub) t.appendChild(mk('div', 'ri-tile-sub', sub));
    return t;
  }

  // o: { k, disp, p, pick: {y, m} | null, onPick(year, p) | null, note, file, kindLabel }
  function render(el, F, S, o) {
    const k = o.k, p = o.p;
    const st = stats(S, k, p);
    const dep = o.disp === 'dep' && st.normal !== null;
    const e = EL[k];
    showMessage(F, st.pts.length ? '' : `No ${e.label.toLowerCase()} values${p < 12 ? ' for ' + MONTH[p] : ''} at ${S.name}.`);
    Array.from(F.periods.children).forEach((b, i) => b.setAttribute('aria-pressed', String(i === p)));
    if (!st.pts.length) return;

    // tiles
    F.tiles.replaceChildren();
    const first = st.pts[0], last = st.pts[st.pts.length - 1];
    const what = p < 12 ? MONTH[p] : 'Year';
    F.tiles.appendChild(tile('Years with data', String(st.pts.length), `${first.year}–${last.year}`));
    const lastDep = st.normal !== null ? (e.unit === 'in' ? pctText(last.v, st.normal, k) : `${RI.fmtDep(k, last.v - st.normal)} vs normal`) : null;
    F.tiles.appendChild(tile(`Latest, ${p < 12 ? MON[p] + ' ' : ''}${last.year}`, RI.fmtV(k, last.v), lastDep || rankText(st, k, last.v, p)));
    const hi = d3.max(st.pts, (d) => d.v), lo = d3.min(st.pts, (d) => d.v);
    const yrs = (v) => {
      const ys = st.pts.filter((d) => d.v === v).map((d) => d.year).reverse();
      return ys.slice(0, 3).join(', ') + (ys.length > 3 ? ` and ${ys.length - 3} more` : '');
    };
    F.tiles.appendChild(tile(`${e.hi[0].toUpperCase() + e.hi.slice(1)} ${p < 12 ? MONTH[p] : 'year'}`, RI.fmtV(k, hi), yrs(hi)));
    F.tiles.appendChild(tile(`${e.lo[0].toUpperCase() + e.lo.slice(1)} ${p < 12 ? MONTH[p] : 'year'}`, RI.fmtV(k, lo), yrs(lo)));
    F.tiles.appendChild(tile('1991–2020 normal', st.normal === null ? '—' : RI.fmtV(k, st.normal), o.normalSrc));
    const tr = trend(st);
    F.tiles.appendChild(tile('Trend per decade', tr ? RI.fmtDep(k, tr.b * 10) : '—',
      tr ? `Straight-line fit, ${tr.y0}–${tr.y1}` : 'Needs 10 or more years spanning 20'));

    F.note.textContent = o.note;
    F.title.textContent = `${S.name}: ${e.label.toLowerCase()}, ${p < 12 ? MONTH[p] : 'calendar year'}` +
      (dep ? `, departure from normal (${e.unit})` : ` (${e.unit})`);

    drawChart(el, F, S, o, st, dep);
    drawTable(el, F, S, o, dep);

    F.cap.textContent = (S.miss ? 'Letters a–e after a value mark 1–5 days missing that month; months missing more are left blank. ' : '') +
      'Colors show each value against ' + (st.normal !== null || anyNormals(S, k) ? 'the 1991–2020 normal' : 'the record’s average') +
      ' for that column: ' + (e.warm > 0 ? 'blue cooler, red warmer' : (k === 'hdd' ? 'blue more heating (colder), red less' : 'blue wetter, red drier')) +
      '. Click a value or a month heading to chart that month' + (o.onPick ? ' and map it' : '') + '.';
    F.dl.onclick = () => download(S, o.file);
  }
  const anyNormals = (S, k) => !!(S.normals && S.normals[k]);

  // ---------- chart: one month (or the year) across all years
  function drawChart(root, F, S, o, st, dep) {
    const host = F.chart;
    host.replaceChildren();
    const k = o.k, p = o.p, e = EL[k];
    const yv = (v) => (dep ? v - st.normal : v);
    const W = Math.max(280, host.clientWidth || root.clientWidth || 600), H = W < 560 ? 220 : 280;
    const m = { l: 50, r: 16, t: 12, b: 24 };
    const y0 = S.years[0], y1 = S.years[S.years.length - 1];
    const x = d3.scaleLinear().domain([y0, Math.max(y1, y0 + 1)]).range([m.l, W - m.r]);
    const vals = st.pts.map((d) => yv(d.v));
    const ref = dep ? 0 : st.normal;
    const ext = d3.extent(ref === null ? vals : vals.concat([ref]));
    const pad = (ext[1] - ext[0]) * 0.06 || 1;
    const y = d3.scaleLinear().domain([ext[0] - pad, ext[1] + pad]).nice(5).range([H - m.b, m.t]);
    const svg = d3.select(host).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', F.title.textContent + ', one point per year');
    const fmtY = d3.format(e.d === 2 ? '.1f' : e.d === 0 ? ',d' : '.0f');
    svg.append('g').attr('class', 'ri-grid').selectAll('line').data(y.ticks(5)).join('line')
      .attr('x1', m.l).attr('x2', W - m.r).attr('y1', y).attr('y2', y);
    svg.append('g').attr('class', 'ri-axis').selectAll('text').data(y.ticks(5)).join('text')
      .attr('x', m.l - 8).attr('y', y).attr('dy', '0.35em').attr('text-anchor', 'end')
      .text((v) => (dep && v > 0 ? '+' : '') + fmtY(v));
    const xt = x.ticks(Math.max(3, Math.floor(W / 80))).filter((v) => Number.isInteger(v));
    svg.append('g').attr('class', 'ri-axis').selectAll('text').data(xt).join('text')
      .attr('x', x).attr('y', H - 6).attr('text-anchor', 'middle').text((v) => v);
    if (ref !== null) {
      svg.append('line').attr('class', dep ? 'ri-baseline' : 'ri-ref cv-normal').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(ref)).attr('y2', y(ref));
    }
    // the series, broken where a year is missing; lone years as dots
    const byYear = new Map(st.pts.map((d) => [d.year, yv(d.v)]));
    const full = d3.range(y0, y1 + 1).map((yr) => ({ year: yr, v: byYear.has(yr) ? byYear.get(yr) : null }));
    const line = d3.line().defined((d) => d.v !== null).x((d) => x(d.year)).y((d) => y(d.v));
    svg.append('path').attr('class', 'ri-line').attr('d', line(full)).style('stroke', dash.colors[0]);
    const lone = full.filter((d, i) => d.v !== null && (i === 0 || full[i - 1].v === null) && (i === full.length - 1 || full[i + 1].v === null));
    svg.append('g').selectAll('circle').data(lone).join('circle').attr('cx', (d) => x(d.year)).attr('cy', (d) => y(d.v)).attr('r', 2.5).style('fill', dash.colors[0]);
    const tr = trend(st);
    if (tr) {
      svg.append('line').attr('class', 'cv-trend')
        .attr('x1', x(tr.y0)).attr('x2', x(tr.y1))
        .attr('y1', y(yv(tr.a + tr.b * tr.y0))).attr('y2', y(yv(tr.a + tr.b * tr.y1)));
    }
    if (o.pick && o.pick.m === p && p < 12) {
      const i = S.years.indexOf(o.pick.y);
      if (i >= 0 && st.vals[i] !== null) {
        svg.append('circle').attr('class', 'cv-pickdot').attr('cx', x(o.pick.y)).attr('cy', y(yv(st.vals[i]))).attr('r', 6);
      }
    }
    // key
    F.key.replaceChildren();
    const keyItem = (cls, text) => {
      const it = mk('span', 'ri-leg-item');
      const sv = d3.create('svg').attr('width', 22).attr('height', 10).attr('aria-hidden', 'true');
      sv.append('line').attr('class', cls).attr('x1', 1).attr('x2', 21).attr('y1', 5).attr('y2', 5).style('stroke', cls === 'ri-line' ? dash.colors[0] : null);
      it.append(sv.node(), document.createTextNode(text));
      F.key.appendChild(it);
    };
    keyItem('ri-line', dep ? 'Departure from normal' : (p < 12 ? MONTH[p] : 'Year') + ' value');
    if (tr) keyItem('cv-trend', `Trend, ${RI.fmtDep(k, tr.b * 10)} per decade`);
    if (!dep && st.normal !== null) keyItem('ri-ref cv-normal', `1991–2020 normal, ${RI.fmtV(k, st.normal)}`);

    // hover: nearest year with a value
    const cross = svg.append('line').attr('class', 'ri-cross').attr('y1', m.t).attr('y2', H - m.b).style('opacity', 0);
    const dot = svg.append('circle').attr('class', 'ri-hover-dot').attr('r', 4).style('fill', dash.colors[0]).style('opacity', 0);
    const near = (mx) => {
      const yr = x.invert(mx);
      return st.pts.reduce((a, d) => (Math.abs(d.year - yr) < Math.abs(a.year - yr) ? d : a), st.pts[0]);
    };
    svg.append('rect').attr('class', 'ri-hit').attr('x', m.l).attr('width', W - m.l - m.r).attr('height', H)
      .style('cursor', o.onPick && p < 12 ? 'pointer' : 'default')
      .on('pointermove', (ev) => {
        const [mx] = d3.pointer(ev, svg.node());
        const d = near(mx);
        cross.attr('x1', x(d.year)).attr('x2', x(d.year)).style('opacity', 1);
        dot.attr('cx', x(d.year)).attr('cy', y(yv(d.v))).style('opacity', 1);
        const [hx, hy] = d3.pointer(ev, root);
        RI.tipShow(F.tip, root, hx, hy, cellLines(S, k, d.i, p, st));
      })
      .on('pointerleave', () => { cross.style('opacity', 0); dot.style('opacity', 0); RI.tipHide(F.tip); })
      .on('click', (ev) => {
        if (!o.onPick || p > 11) return;
        const [mx] = d3.pointer(ev, svg.node());
        o.onPick(near(mx).year, p);
      });
  }

  function cellLines(S, k, i, p, st) {
    const v = st.vals[i];
    const L = [`${p < 12 ? MONTH[p] + ' ' : ''}${S.years[i]}`];
    if (v === null) {
      L.push(p < 12 ? 'No value (more than 5 days missing, or no data)' : 'No annual value (a month is missing)');
      return L;
    }
    L.push(`${EL[k].label}: ${RI.fmtV(k, v)}`);
    if (st.normal !== null) {
      L.push(`${RI.fmtDep(k, v - st.normal)} vs the 1991–2020 normal (${RI.fmtV(k, st.normal)})` +
        (EL[k].unit === 'in' && pctText(v, st.normal, k) ? `, ${pctText(v, st.normal, k)}` : ''));
    }
    const r = rankText(st, k, v, p);
    if (r) L.push(r[0].toUpperCase() + r.slice(1));
    const ms = missOf(S, k, i, p);
    if (ms) L.push({ text: `${ms} day${ms > 1 ? 's' : ''} missing`, muted: true });
    return L;
  }

  // ---------- year-by-month table, newest year first, with summary rows pinned below
  function drawTable(root, F, S, o, dep) {
    const k = o.k, e = EL[k];
    const ramp = RI.div(root);
    const cols = d3.range(13).map((p) => stats(S, k, p));
    const fmt = (v, c) => (v === null ? '' : dep && cols[c].normal !== null ? RI.fmtDep(k, v - cols[c].normal, false) : RI.fmtV(k, v, false));
    const table = mk('table', 'cv-table');
    const thead = mk('thead');
    const hr = mk('tr');
    hr.appendChild(mk('th', 'cv-yr', 'Year'));
    PERIODS.forEach((lab, c) => {
      const th = mk('th', 'num cv-colhead' + (c === o.p ? ' is-sel' : '') + (c === 12 ? ' cv-ann' : ''), c === 12 ? 'Annual' : lab);
      th.dataset.p = c;
      th.tabIndex = 0;
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    const tbody = mk('tbody');
    for (let i = S.years.length - 1; i >= 0; i--) {
      const tr = mk('tr');
      tr.appendChild(mk('th', 'cv-yr', String(S.years[i])));
      for (let c = 0; c < 13; c++) {
        const v = cols[c].vals[i];
        const td = mk('td', 'num' + (c === 12 ? ' cv-ann' : '') + (c === o.p ? ' is-sel' : ''));
        td.dataset.i = i;
        td.dataset.p = c;
        if (v !== null) {
          td.textContent = fmt(v, c);
          const ms = missOf(S, k, i, c);
          if (ms) td.appendChild(mk('span', 'cv-flag', String.fromCharCode(96 + ms)));
          td.style.background = ramp(tone(cols[c], k, v) * CELL);
        } else td.className += ' is-empty';
        if (o.pick && c < 12 && o.pick.y === S.years[i] && o.pick.m === c) td.className += ' is-pick';
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    // summary rows; the normal row always shows the normal itself
    const tfoot = mk('tfoot');
    const rows = [
      ['1991–2020 normal', (c) => cols[c].normal, true],
      ['Average, all years', (c) => cols[c].mean],
      ['Median', (c) => (cols[c].pts.length ? d3.median(cols[c].pts, (d) => d.v) : null)],
      ['Lowest', (c) => (cols[c].pts.length ? d3.min(cols[c].pts, (d) => d.v) : null)],
      ['Highest', (c) => (cols[c].pts.length ? d3.max(cols[c].pts, (d) => d.v) : null)],
      ['Years', (c) => cols[c].pts.length, false, true],
    ];
    rows.forEach(([label, f, isNormal, isCount], r) => {
      const tr = mk('tr', r === 0 ? 'cv-sumfirst' : '');
      const bottom = (rows.length - 1 - r) * 26 + 'px';
      const th = mk('th', 'cv-yr', label);
      th.style.bottom = bottom;
      tr.appendChild(th);
      for (let c = 0; c < 13; c++) {
        const v = f(c);
        const td = mk('td', 'num' + (c === 12 ? ' cv-ann' : '') + (c === o.p ? ' is-sel' : ''));
        td.style.bottom = bottom;
        if (v !== null && v !== undefined) {
          td.textContent = isCount ? String(v) : isNormal || !dep || cols[c].normal === null ? RI.fmtV(k, v, false) : RI.fmtDep(k, v - cols[c].normal, false);
          if (!isCount && !isNormal) td.style.background = ramp(tone(cols[c], k, v) * CELL);
          if (label === 'Lowest' || label === 'Highest') {
            td.title = cols[c].pts.filter((d) => d.v === v).map((d) => d.year).join(', ');
          }
        }
        tr.appendChild(td);
      }
      tfoot.appendChild(tr);
    });
    table.append(thead, tbody, tfoot);
    F.tableWrap.replaceChildren(table);
    F.tableWrap.setAttribute('aria-label', `${S.name}: ${e.label.toLowerCase()} by year and month`);

    const pickPeriod = (c) => { if (o.onPeriod) o.onPeriod(c); };
    thead.addEventListener('click', (ev) => { const th = ev.target.closest('th[data-p]'); if (th) pickPeriod(+th.dataset.p); });
    thead.addEventListener('keydown', (ev) => {
      const th = ev.target.closest('th[data-p]');
      if (th && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); pickPeriod(+th.dataset.p); }
    });
    tbody.addEventListener('pointermove', (ev) => {
      const td = ev.target.closest('td[data-i]');
      if (!td) { RI.tipHide(F.tip); return; }
      const i = +td.dataset.i, c = +td.dataset.p;
      const [hx, hy] = d3.pointer(ev, root);
      RI.tipShow(F.tip, root, hx, hy, cellLines(S, k, i, c, cols[c]));
    });
    tbody.addEventListener('pointerleave', () => RI.tipHide(F.tip));
    tbody.addEventListener('click', (ev) => {
      const td = ev.target.closest('td[data-i]');
      if (!td) return;
      const i = +td.dataset.i, c = +td.dataset.p;
      if (o.onPick && c < 12 && cols[c].vals[i] !== null) o.onPick(S.years[i], c);
      else pickPeriod(c);
    });
  }

  // ---------- CSV: one row per month, every element of the series
  function download(S, file) {
    const ks = RI.EL_ORDER.filter((k) => S.el[k]);
    const unit = { tavg: 'f', tmax: 'f', tmin: 'f', prcp: 'in', snow: 'in', hdd: '', cdd: '' };
    const head = ['year', 'month'].concat(ks.map((k) => (unit[k] ? `${k}_${unit[k]}` : k)));
    const mkeys = S.miss ? ['x', 'n', 't', 'p', 's'].filter((q) => S.miss[q]) : [];
    const mname = { x: 'tmax', n: 'tmin', t: 'tavg_hdd_cdd', p: 'prcp', s: 'snow' };
    mkeys.forEach((q) => head.push(`${mname[q]}_days_missing`));
    const lines = [head.join(',')];
    S.years.forEach((yr, i) => {
      for (let mo = 0; mo < 12; mo++) {
        const vals = ks.map((k) => (ok(S.el[k][i][mo]) ? S.el[k][i][mo] : ''));
        if (vals.every((v) => v === '')) continue;
        const ms = mkeys.map((q) => (S.miss[q][i] && ok(S.miss[q][i][mo]) ? S.miss[q][i][mo] : ''));
        lines.push([yr, mo + 1].concat(vals, ms).join(','));
      }
    });
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ---------- station viewer
  const NET_ORDER = ['COOP', 'Airport', 'USCRN', 'RAWS', 'CoCoRaHS'];
  function fillStations(sel, rows) {
    if (sel.dataset.filled) return;
    sel.dataset.filled = '1';
    sel.replaceChildren();
    const none = mk('option', null, 'Station without monthly values');
    none.value = '';
    none.disabled = true;
    none.hidden = true;
    sel.appendChild(none);
    NET_ORDER.forEach((net) => {
      const list = rows.filter((r) => r.network === net && RI.listed(r)).sort((a, b) => a.name.localeCompare(b.name));
      if (!list.length) return;
      const g = mk('optgroup');
      g.label = net === 'CoCoRaHS' ? 'CoCoRaHS volunteers (precipitation and snow)' : RI.NET_LABEL[net] || net;
      list.forEach((r) => {
        const op = mk('option', null, r.status === 'Active' ? `${r.name} (${r.first}–now)` : `${r.name} (${r.first}–${r.last}, out of service)`);
        op.value = r.id;
        g.appendChild(op);
      });
      sel.appendChild(g);
    });
  }
  // keep an element and display that the series has
  function syncControls(elSel, dispSel, state, has, hasNormal) {
    if (!has(state.k)) state.k = RI.EL_ORDER.find(has) || state.k;
    if (elSel) {
      Array.from(elSel.options).forEach((op) => { op.disabled = !has(op.value); });
      elSel.value = state.k;
    }
    const nOk = hasNormal(state.k);
    if (dispSel) {
      const opt = Array.from(dispSel.options).find((op) => op.value === 'dep');
      if (opt) {
        opt.disabled = !nOk;
        opt.textContent = nOk ? 'Departure from 1991–2020 normal' : 'Departure from normal (none for this element here)';
      }
      dispSel.value = nOk ? state.disp : 'value';
    }
  }

  dash.draw('stdata', {
    mount(el) {
      return frame(el, (p) => { RI.state.st.p = p; dash.draw('stdata'); });
    },
    update(el, F) {
      const I = dash.data('monthly_index'), Sx = dash.data('stations');
      if (I.status === 'loading' || Sx.status === 'loading') { el.classList.add('dash-skeleton'); return; }
      el.classList.remove('dash-skeleton');
      if (I.status !== 'ok') { showMessage(F, 'Failed to load'); return; }
      const sel = document.querySelector('#cvStation');
      if (sel) fillStations(sel, I.data);
      const id = RI.state.sel;
      const row = I.data.find((r) => r.id === id && RI.listed(r));
      const srow = Sx.status === 'ok' ? Sx.data.find((r) => r.id === id) : null;
      if (sel) sel.value = row ? id : '';
      if (!row) {
        F.shown = false;
        el.classList.remove('cv-loading');
        showMessage(F, srow && !RI.listed(srow) ? `${srow.name} is discontinued. Pick an active station above or on the map.`
          : `${srow ? srow.name : id} has no month with enough days of data. Pick another station above or on the map.`);
        return;
      }
      const rec = RI.monthly(id);
      // while another station's file loads, the last one stays up (dimmed), so the page below doesn't jump
      el.classList.toggle('cv-loading', rec.status === 'loading' && !!F.shown);
      if (rec.status === 'loading') { if (!F.shown) showMessage(F, `Loading ${row.name}…`); return; }
      if (rec.status !== 'ok') { F.shown = false; showMessage(F, `Could not load the monthly file for ${row.name}.`); return; }
      F.shown = true;
      const M = rec.data;
      const normals = {};
      Object.keys(M.normals || {}).forEach((k) => { normals[k] = M.normals[k].v; });
      const S = { name: M.name, years: M.years, el: M.el, miss: M.miss, normals };
      const state = RI.state.st;
      syncControls(document.querySelector('#cvEl'), document.querySelector('#cvDisp'), state, (k) => !!M.el[k], (k) => !!normals[k]);
      const note = `${RI.NET_LABEL[M.network] || M.network}, ${M.town}. Monthly values computed from the station’s daily GHCN-Daily record through ${RI.fmtDate(M.end)}; raw observations, not adjusted for station moves or instrument changes.`;
      render(el, F, S, {
        k: state.k, disp: state.disp, p: state.p, pick: null, onPick: null,
        onPeriod: (p) => { state.p = p; dash.draw('stdata'); },
        note, file: `${M.id}_monthly.csv`,
        normalSrc: normals[state.k] ? 'NOAA U.S. Climate Normals' : 'No NOAA normal for this station',
      });
    },
  });

  // ---------- statewide and county (nClimDiv)
  const regions = (C) => (C && Array.isArray(C.regions) ? C.regions : []);
  const regionLabel = (r) => (r.kind === 'state' ? 'Rhode Island (statewide)' : `${r.name} County`);
  const norms = new WeakMap();
  function regionSeries(r) {
    if (norms.has(r)) return norms.get(r);
    const normals = {};
    Object.keys(r.el).forEach((k) => {
      normals[k] = d3.range(12).map((mo) => {
        const xs = r.years.map((yr, i) => (yr >= 1991 && yr <= 2020 ? r.el[k][i][mo] : null)).filter(ok);
        return xs.length >= 25 ? d3.mean(xs) : null;
      });
    });
    const S = { name: regionLabel(r), years: r.years, el: r.el, miss: null, normals };
    norms.set(r, S);
    return S;
  }
  // latest month with a statewide average temperature: {y, m}
  function latest(r) {
    for (let i = r.years.length - 1; i >= 0; i--) {
      for (let mo = 11; mo >= 0; mo--) if (ok(r.el.tavg[i][mo])) return { y: r.years[i], m: mo };
    }
    return null;
  }
  function current(C) {
    const R = regions(C);
    const st = RI.state.dv;
    const state = R.find((r) => r.kind === 'state');
    if (st.y === null && state) Object.assign(st, latest(state));
    const r = R.find((x) => x.name === st.region) || state;
    return { R, r, state, st };
  }
  function redrawDiv() { ['divmap', 'divlegend', 'divsummary', 'divdata'].forEach((n) => dash.draw(n)); }
  function pickMonth(y, m) { Object.assign(RI.state.dv, { y, m }); redrawDiv(); }
  function stepMonth(C, d) {
    const { state, st } = current(C);
    const end = latest(state);
    let n = st.y * 12 + st.m + d;
    n = Math.max(state.years[0] * 12, Math.min(end.y * 12 + end.m, n));
    pickMonth(Math.floor(n / 12), n % 12);
  }

  function fillRegions(sel, R) {
    if (sel.dataset.filled) return;
    sel.dataset.filled = '1';
    sel.replaceChildren();
    R.forEach((r) => { const op = mk('option', null, regionLabel(r)); op.value = r.name; sel.appendChild(op); });
  }

  dash.draw('divdata', {
    mount(el) {
      return frame(el, (p) => { RI.state.dv.p = p; dash.draw('divdata'); });
    },
    update(el, F) {
      const D = dash.data('climdiv');
      if (D.status === 'loading') { el.classList.add('dash-skeleton'); return; }
      el.classList.remove('dash-skeleton');
      const { R, r, st } = current(D.data);
      if (D.status !== 'ok' || !r) { showMessage(F, 'Failed to load'); return; }
      const rs = document.querySelector('#dvRegion');
      if (rs) { fillRegions(rs, R); rs.value = r.name; }
      const S = regionSeries(r);
      syncControls(document.querySelector('#dvEl'), document.querySelector('#dvDisp'), st, (k) => !!r.el[k], (k) => !!S.normals[k]);
      render(el, F, S, {
        k: st.k, disp: st.disp, p: st.p, pick: { y: st.y, m: st.m },
        onPick: (y, m) => { st.p = m; pickMonth(y, m); },
        onPeriod: (p) => { st.p = p; dash.draw('divdata'); },
        note: `NOAA nClimDiv ${r.kind === 'state' ? 'statewide' : 'county'} values: averages over the ${r.kind === 'state' ? 'state' : 'county'} from the 5 km nClimGrid, which NOAA adjusts for station moves and instrument changes. ` +
          (r.kind === 'state' ? 'Statewide degree days are weighted by population. ' : '') + `Release ${fmtRelease(D.data.version)}. Snowfall isn’t part of nClimDiv` +
          (RI.where('station-data') === 'here' ? '; see Monthly Station Data above.' : '; station records have it.'),
        file: `${r.name.toLowerCase().replace(/\s+/g, '-')}_nclimdiv_monthly.csv`,
        normalSrc: 'Average of 1991–2020',
      });
    },
  });
  const fmtRelease = (v) => (v && /^\d{8}$/.test(v) ? RI.fmtDate(`${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}`) : v || '');

  // one-month values for a region: {k: {v, n, dep, rank}}
  function monthSummary(r, y, m) {
    const S = regionSeries(r);
    const i = r.years.indexOf(y);
    const out = {};
    Object.keys(r.el).forEach((k) => {
      const st = stats(S, k, m);
      const v = i >= 0 ? st.vals[i] : null;
      out[k] = { v, n: st.normal, dep: v !== null && st.normal !== null ? v - st.normal : null, rank: rankText(st, k, v, m), st };
    });
    return out;
  }

  // ---------- county map: departure from normal for the chosen month
  const parsedC = new WeakMap();
  function countyFeatures(rows) {
    if (parsedC.has(rows)) return parsedC.get(rows);
    const fs = rows.map((r) => {
      let g = r.geometry;
      if (typeof g === 'string') { try { g = JSON.parse(g); } catch (e) { g = null; } }
      return g ? { type: 'Feature', properties: { name: r.name, fips: r.fips }, geometry: g } : null;
    }).filter(Boolean);
    parsedC.set(rows, fs);
    return fs;
  }
  // label at the centroid of a county's largest piece
  function labelAt(path, f) {
    if (f.geometry.type !== 'MultiPolygon') return path.centroid(f);
    let best = null, area = -1;
    f.geometry.coordinates.forEach((c) => {
      const g = { type: 'Polygon', coordinates: c };
      const a = path.area(g);
      if (a > area) { area = a; best = g; }
    });
    return path.centroid(best);
  }
  const NICE = [0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200, 300, 400, 500];
  function mapScale(C, k, m) {
    const state = regions(C).find((r) => r.kind === 'state');
    const st = stats(regionSeries(state), k, m);
    const raw = (st.sd || 1) * 2;
    return NICE.find((s) => s >= raw) || raw;
  }

  dash.draw('divmap', {
    mount(el) {
      el.replaceChildren();
      const svg = d3.select(el).append('svg').attr('role', 'img');
      const tip = mk('div', 'ri-tip');
      el.appendChild(tip);
      return { svg, tip };
    },
    update(el, mnt) {
      const D = dash.data('climdiv'), K = dash.data('counties'), B = dash.data('basemap');
      if ([D, K, B].some((d) => d.status === 'loading')) { el.classList.add('dash-skeleton'); return; }
      el.classList.remove('dash-skeleton');
      const svg = mnt.svg;
      svg.selectAll('*').remove();
      if ([D, K].some((d) => d.status !== 'ok')) { svg.append('text').attr('class', 'ri-fail').attr('x', 16).attr('y', 28).text('Failed to load'); return; }
      const { R, r: selR, st } = current(D.data);
      const k = st.k, e = EL[k];
      const feats = countyFeatures(K.data);
      const w = Math.max(260, el.clientWidth);
      const h = Math.round(Math.max(320, Math.min(w * 1.15, 620)));
      el.style.height = h + 'px';
      svg.attr('width', w).attr('height', h).attr('viewBox', `0 0 ${w} ${h}`);
      const fc = { type: 'FeatureCollection', features: feats };
      const proj = d3.geoMercator().fitExtent([[12, 12], [w - 12, h - 12]], fc);
      const path = d3.geoPath(proj);
      svg.append('rect').attr('class', 'ri-water').attr('width', w).attr('height', h);
      const base = B.status === 'ok' && RI.basemap ? RI.basemap(B.data) : null;
      if (base) {
        svg.append('g').selectAll('path').data(base.features.filter((f) => f.properties.kind === 'state' && f.properties.name !== 'Rhode Island'))
          .join('path').attr('class', 'ri-land-nb').attr('d', path);
      }
      const L = mapScale(D.data, k, st.m);
      const ramp = RI.div(el);
      const sums = new Map(R.filter((r) => r.kind === 'county').map((r) => [r.name, monthSummary(r, st.y, st.m)[k]]));
      const fill = (name) => {
        const s = sums.get(name);
        return s && s.dep !== null ? ramp(Math.max(-1, Math.min(1, s.dep / L)) * e.warm * 0.9) : 'var(--color-panel)';
      };
      svg.append('g').selectAll('path').data(feats).join('path')
        .attr('class', 'cv-county').attr('d', path).style('fill', (f) => fill(f.properties.name));
      if (base) {
        svg.append('g').selectAll('path').data(base.features.filter((f) => f.properties.kind === 'ri_town')).join('path')
          .attr('class', 'cv-town').attr('d', path);
      }
      svg.append('g').selectAll('path').data(feats).join('path').attr('class', 'cv-county-line').attr('d', path);
      if (selR && selR.kind === 'county') {
        const f = feats.find((x) => x.properties.name === selR.name);
        if (f) svg.append('path').attr('class', 'cv-county-sel').attr('d', path(f));
      } else if (base) {
        const ri = base.features.find((f) => f.properties.kind === 'state' && f.properties.name === 'Rhode Island');
        if (ri) svg.append('path').attr('class', 'cv-county-sel is-state').attr('d', path(ri));
      }
      const lab = svg.append('g').attr('class', 'cv-county-labels');
      feats.forEach((f) => {
        const c = labelAt(path, f);
        if (!Number.isFinite(c[0])) return;
        const s = sums.get(f.properties.name);
        const t = lab.append('text').attr('x', c[0]).attr('y', c[1]);
        t.append('tspan').attr('x', c[0]).attr('dy', '-0.2em').attr('class', 'cv-lab-name').text(f.properties.name);
        t.append('tspan').attr('x', c[0]).attr('dy', '1.2em').attr('class', 'cv-lab-val')
          .text(s && s.v !== null ? (st.disp === 'dep' && s.dep !== null ? RI.fmtDep(k, s.dep) : RI.fmtV(k, s.v)) : '—');
      });
      svg.attr('aria-label', `Map of Rhode Island counties shaded by ${e.label.toLowerCase()} departure from normal, ${MONTH[st.m]} ${st.y}`);
      const hit = svg.append('g').selectAll('path').data(feats).join('path').attr('class', 'ri-hit cv-county-hit').attr('d', path);
      hit.on('pointermove', (ev, f) => {
        const s = sums.get(f.properties.name);
        const [mx, my] = d3.pointer(ev, el);
        const lines = [`${f.properties.name} County · ${MONTH[st.m]} ${st.y}`];
        if (s && s.v !== null) {
          lines.push(`${e.label}: ${RI.fmtV(k, s.v)}`);
          if (s.dep !== null) lines.push(`${RI.fmtDep(k, s.dep)} vs 1991–2020` + (e.unit === 'in' && pctText(s.v, s.n, k) ? ` (${pctText(s.v, s.n, k)})` : ''));
          if (s.rank) lines.push(s.rank[0].toUpperCase() + s.rank.slice(1));
        } else lines.push('No value');
        lines.push({ text: 'Click for this county’s record', muted: true });
        RI.tipShow(mnt.tip, el, mx, my, lines);
      })
        .on('pointerleave', () => RI.tipHide(mnt.tip))
        .on('click', (ev, f) => { ev.stopPropagation(); RI.state.dv.region = f.properties.name; redrawDiv(); });
      svg.on('click', () => { RI.state.dv.region = 'Rhode Island'; redrawDiv(); });
    },
  });

  dash.draw('divlegend', (el) => {
    const D = dash.data('climdiv');
    el.replaceChildren();
    if (D.status !== 'ok') return;
    const { st } = current(D.data);
    const k = st.k, e = EL[k];
    const L = mapScale(D.data, k, st.m);
    const ramp = RI.div(el);
    const row = mk('div', 'ri-leg-row');
    const wrap = mk('div', 'ri-leg-scale');
    wrap.appendChild(mk('div', 'ri-leg-cap', `${e.label}, departure from the 1991–2020 normal, ${MONTH[st.m]} ${st.y}`));
    const W = 240, H = 30;
    const s = d3.select(wrap).append('svg').attr('width', W).attr('height', H).attr('aria-hidden', 'true');
    const lg = s.append('defs').append('linearGradient').attr('id', 'cv-div-g');
    d3.range(0, 1.0001, 0.1).forEach((t) => lg.append('stop').attr('offset', t).attr('stop-color', ramp((t * 2 - 1) * 0.9)));
    s.append('rect').attr('x', 6).attr('y', 2).attr('width', W - 12).attr('height', 10).attr('rx', 2).attr('class', 'ri-leg-bar').attr('fill', 'url(#cv-div-g)');
    // left end is blue: cooler for temperature and cooling degree days, wetter or more heating for the rest
    const left = -L * e.warm, right = L * e.warm;
    [[6, left, 'start'], [W / 2, 0, 'middle'], [W - 6, right, 'end']].forEach(([x, v, a]) => {
      s.append('text').attr('x', x).attr('y', 26).attr('text-anchor', a).text(v === 0 ? 'normal' : RI.fmtDep(k, v));
    });
    row.appendChild(wrap);
    const words = e.unit === '°F' || k === 'cdd' ? ['Cooler', 'Warmer'] : k === 'hdd' ? ['More heating (colder)', 'Less heating'] : ['Wetter', 'Drier'];
    row.appendChild(mk('span', 'ri-leg-note', `Blue: ${words[0].toLowerCase()} · Red: ${words[1].toLowerCase()} · Labels: ${st.disp === 'dep' ? 'departure' : 'value'}`));
    el.appendChild(row);
  });

  dash.draw('divsummary', (el) => {
    const D = dash.data('climdiv');
    if (D.status === 'loading') { el.classList.add('dash-skeleton'); return; }
    el.classList.remove('dash-skeleton');
    el.replaceChildren();
    if (D.status !== 'ok') { el.appendChild(mk('p', 'ri-fail', 'Failed to load')); return; }
    const C = D.data;
    const { r, st, state } = current(C);
    const head = mk('div', 'cv-sumhead');
    const prev = mk('button', 'ri-btn cv-step', '‹');
    prev.type = 'button';
    prev.setAttribute('aria-label', 'Previous month');
    const next = mk('button', 'ri-btn cv-step', '›');
    next.type = 'button';
    next.setAttribute('aria-label', 'Next month');
    const end = latest(state);
    prev.disabled = st.y * 12 + st.m <= state.years[0] * 12;
    next.disabled = st.y * 12 + st.m >= end.y * 12 + end.m;
    prev.addEventListener('click', () => stepMonth(C, -1));
    next.addEventListener('click', () => stepMonth(C, 1));
    const ttl = mk('div', 'cv-sumttl');
    ttl.append(mk('h3', 'ri-detail-title', regionLabel(r)), mk('p', 'ri-detail-sub', `${MONTH[st.m]} ${st.y}` + (st.y === end.y && st.m === end.m ? ', latest month' : '')));
    head.append(prev, ttl, next);
    el.appendChild(head);

    const sum = monthSummary(r, st.y, st.m);
    const t = mk('table', 'ri-table cv-sum');
    const hr = mk('tr');
    ['', 'Value', 'vs 1991–2020', 'Rank since ' + r.first].forEach((h, i) => hr.appendChild(mk('th', i === 1 || i === 2 ? 'num' : null, h)));
    const thead = mk('thead');
    thead.appendChild(hr);
    const tb = mk('tbody');
    const ramp = RI.div(el);
    RI.EL_ORDER.filter((k) => sum[k]).forEach((k) => {
      const s = sum[k];
      const tr = mk('tr', 'is-click' + (k === st.k ? ' is-sel' : ''));
      tr.tabIndex = 0;
      tr.appendChild(mk('td', null, EL[k].label));
      tr.appendChild(mk('td', 'num', RI.fmtV(k, s.v)));
      const dd = mk('td', 'num cv-depcell', s.dep === null ? '—' : RI.fmtDep(k, s.dep) + (EL[k].unit === 'in' && pctText(s.v, s.n, k) ? ` (${Math.round((100 * s.v) / s.n)}%)` : ''));
      if (s.dep !== null) dd.style.background = ramp(tone(s.st, k, s.v) * CELL);
      tr.appendChild(dd);
      tr.appendChild(mk('td', 'cv-rank', s.rank ? s.rank.replace(/ of \d+/, '') : '—'));
      const go = () => { st.k = k; redrawDiv(); };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(); });
      tb.appendChild(tr);
    });
    t.append(thead, tb);
    const wrap = mk('div', 'ri-tablewrap');
    wrap.appendChild(t);
    el.appendChild(wrap);
    const n = sum.tavg && sum.tavg.st ? sum.tavg.st.pts.length : null;
    el.appendChild(mk('p', 'ri-cap cv-sumcap', `Ranks compare ${MONTH[st.m]} ${st.y} with the ${n || ''} ${MONTH[st.m]}s since ${r.first}. Click a row to chart it, a county to switch to it, or the water for the whole state.`));
    const dl = mk('dl', 'ri-dl');
    const add = (k2, v) => { dl.appendChild(mk('dt', null, k2)); dl.appendChild(mk('dd', null, v)); };
    add('Source', 'NOAA nClimDiv, release ' + fmtRelease(C.version));
    add('Normals', '1991–2020 average of the same series');
    el.appendChild(dl);
  });

  // ---------- headline: the latest statewide month
  dash.calc('idxkpi', {
    title: 'Stations with monthly data',
    description: 'Active (or temporarily out of service) stations in the Monthly Station Data list, how many have NOAA 1991–2020 normals, and the earliest year among them.',
    inputs: ['monthly_index'],
    fn: (idx) => {
      const listed = idx.filter(RI.listed);
      return [{
        n_stations: listed.length,
        n_normals: listed.filter((r) => r.normals === 'noaa').length,
        first_year: d3.min(listed, (r) => +r.first),
      }];
    },
  });

  dash.calc('climkpi', {
    title: 'Latest statewide month',
    description: 'Rhode Island statewide values for the latest month in NOAA nClimDiv, against their 1991–2020 average.',
    inputs: ['climdiv'],
    fn: (C) => {
      const state = regions(C).find((r) => r.kind === 'state');
      const at = latest(state);
      const s = monthSummary(state, at.y, at.m);
      const t = s.tavg, p = s.prcp;
      return [{
        month_label: `${MONTH[at.m]} ${at.y}`,
        mon_label: `${MON[at.m]} ${at.y}`,
        tavg_txt: RI.fmtV('tavg', t.v),
        tavg_cmp: t.dep === null ? '' : depWord('tavg', t.dep),
        tavg_sub: [t.dep === null ? null : `${RI.fmtDep('tavg', t.dep)} vs 1991–2020`, t.rank].filter(Boolean).join(' · '),
        prcp_txt: RI.fmtV('prcp', p.v),
        prcp_pct: p.n ? `${Math.round((100 * p.v) / p.n)}%` : '—',
        prcp_sub: [p.n ? `${Math.round((100 * p.v) / p.n)}% of normal` : null, p.rank].filter(Boolean).join(' · '),
        climdiv_release: fmtRelease(C.version),
      }];
    },
  });

  // ---------- controls
  const on = (sel, ev, fn) => document.querySelectorAll(sel).forEach((n) => n.addEventListener(ev, fn));
  on('#cvStation', 'change', (ev) => { if (ev.target.value) RI.select(ev.target.value); });
  on('#cvEl', 'change', (ev) => { RI.state.st.k = ev.target.value; dash.draw('stdata'); });
  on('#cvDisp', 'change', (ev) => { RI.state.st.disp = ev.target.value; dash.draw('stdata'); });
  on('#dvRegion', 'change', (ev) => { RI.state.dv.region = ev.target.value; redrawDiv(); });
  on('#dvEl', 'change', (ev) => { RI.state.dv.k = ev.target.value; redrawDiv(); });
  on('#dvDisp', 'change', (ev) => { RI.state.dv.disp = ev.target.value; redrawDiv(); });
})();
