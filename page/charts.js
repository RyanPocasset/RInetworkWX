// Coverage and history charts.
(function () {
  const RI = window.RI;
  const fail = () => { const p = document.createElement('p'); p.className = 'ri-fail'; p.textContent = 'Failed to load'; return p; };
  const begin = (el, sources) => {
    if (sources.some((d) => d.status === 'loading')) { el.classList.add('dash-skeleton'); return false; }
    el.classList.remove('dash-skeleton');
    el.replaceChildren();
    if (sources.some((d) => d.status !== 'ok' || !d.data)) { el.appendChild(fail()); return false; }
    return true;
  };
  const textWidth = (svg, cls, strings) => {
    const t = svg.append('text').attr('class', cls);
    let w = 0;
    strings.forEach((s) => { t.text(s); w = Math.max(w, t.node().getComputedTextLength() || s.length * 6.5); });
    t.remove();
    return w;
  };
  const tipFor = (el) => { const t = document.createElement('div'); t.className = 'ri-tip'; el.appendChild(t); return t; };
  // bar with a square baseline end and a 4px rounded data end
  const hbar = (x0, x1, y0, h) => {
    const r = Math.min(4, (x1 - x0) / 2, h / 2);
    return `M${x0},${y0}H${x1 - r}Q${x1},${y0} ${x1},${y0 + r}V${y0 + h - r}Q${x1},${y0 + h} ${x1 - r},${y0 + h}H${x0}Z`;
  };
  const vbar = (x0, x1, y0, y1) => {
    const r = Math.min(4, (x1 - x0) / 2, (y1 - y0) / 2);
    return `M${x0},${y1}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x1 - r}Q${x1},${y0} ${x1},${y0 + r}V${y1}Z`;
  };

  // ---------- land closest to each temperature station
  dash.draw('rep', (el) => {
    const R = dash.data('rep');
    if (!begin(el, [R])) return;
    const rows = R.data;
    if (!rows.length) { el.appendChild(fail()); return; }
    const W = Math.max(260, el.clientWidth), rowH = 26;
    const svg = d3.select(el).append('svg').attr('width', W).attr('role', 'img')
      .attr('aria-label', 'Bar chart: Rhode Island land area whose nearest active temperature station is each station');
    const label = (r) => r.name + (r.state && r.state !== 'RI' ? ` (${r.state})` : '');
    const vlab = (r) => `${r.area_km2} km² · ${r.share_pct}%`;
    const lw = Math.min(textWidth(svg, 'ri-bar-label', rows.map(label)) + 10, W * 0.45);
    const vw = textWidth(svg, 'ri-bar-value', rows.map(vlab)) + 10;
    const x = d3.scaleLinear().domain([0, d3.max(rows, (r) => +r.area_km2)]).range([lw, Math.max(lw + 20, W - vw)]);
    svg.attr('height', rows.length * rowH + 4);
    const g = svg.append('g').selectAll('g').data(rows).join('g').attr('transform', (r, i) => `translate(0,${i * rowH + 2})`);
    g.append('text').attr('class', 'ri-bar-label').attr('x', lw - 10).attr('y', rowH / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text(label);
    g.append('path').attr('d', (r) => hbar(lw, Math.max(lw + 1, x(+r.area_km2)), 6, rowH - 12)).style('fill', dash.colors[0]);
    g.append('text').attr('class', 'ri-bar-value').attr('x', (r) => x(+r.area_km2) + 6).attr('y', rowH / 2).attr('dy', '0.35em').text(vlab);
    const tip = tipFor(el);
    g.append('rect').attr('class', 'ri-hit').attr('width', W).attr('height', rowH)
      .on('pointermove', (ev, r) => {
        const [mx, my] = d3.pointer(ev, el);
        RI.tipShow(tip, el, mx, my, [label(r), `${RI.NET_LABEL[r.network] || r.network} · ${r.elev_ft} ft`,
          `Nearest active temperature station for ${r.area_km2} km² of Rhode Island (${r.share_pct}%)`]);
      })
      .on('pointerleave', () => RI.tipHide(tip))
      .on('click', (ev, r) => RI.select(r.id));
  });

  // ---------- elevation: land vs temperature stations
  dash.draw('elev', (el) => {
    const E = dash.data('elev_hist'), S = dash.data('stations');
    if (!begin(el, [E, S])) return;
    const bins = E.data.map((b) => ({ lo: +b.lo_ft, hi: +b.hi_ft, share: +b.share, area: +b.area_km2 }));
    const st = S.data.filter((s) => RI.yes(s.in_ri) && RI.yes(s.active_temp) && RI.num(s.elev_ft) !== null)
      .map((s) => ({ s, e: +s.elev_ft })).sort((a, b) => a.e - b.e);
    const W = Math.max(260, el.clientWidth), m = { l: 38, r: 12, t: 12 };
    const histB = 150, r = 5;
    const x = d3.scaleLinear().domain([0, d3.max(bins, (b) => b.hi) || 850]).range([m.l, W - m.r]);
    // dodge station dots into rows
    const levels = [];
    st.forEach((d) => {
      d.cx = x(d.e);
      let k = 0;
      while ((levels[k] || []).some((q) => Math.abs(q - d.cx) < 2 * r + 2)) k++;
      (levels[k] = levels[k] || []).push(d.cx);
      d.k = k;
    });
    const stripT = histB + 26, stripH = Math.max(1, levels.length) * (2 * r + 3);
    const H = stripT + stripH + 26;
    const y = d3.scaleLinear().domain([0, 100 * d3.max(bins, (b) => b.share)]).nice(4).range([histB, m.t]);
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', 'Histogram of Rhode Island land area by elevation, with dots for active temperature stations');
    svg.append('g').attr('class', 'ri-grid').selectAll('line').data(y.ticks(4)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y).attr('y2', y);
    svg.append('g').attr('class', 'ri-axis').selectAll('text').data(y.ticks(4)).join('text')
      .attr('x', m.l - 6).attr('y', y).attr('dy', '0.35em').attr('text-anchor', 'end').text((v) => v + '%');
    svg.append('g').selectAll('path').data(bins).join('path')
      .attr('d', (b) => vbar(x(b.lo) + 1, x(b.hi) - 1, y(100 * b.share), histB)).style('fill', 'var(--cds-chart-muted)');
    svg.append('line').attr('class', 'ri-baseline').attr('x1', m.l).attr('x2', W - m.r).attr('y1', histB).attr('y2', histB);
    // 200-ft reference
    const rx = x(200);
    svg.append('line').attr('class', 'ri-ref').attr('x1', rx).attr('x2', rx).attr('y1', m.t).attr('y2', stripT + stripH);
    svg.append('text').attr('class', 'ri-ref-label').attr('x', rx + 4).attr('y', m.t + 4).attr('dy', '0.7em').text('200 ft');
    svg.append('text').attr('class', 'ri-axis-label').attr('x', m.l).attr('y', stripT - 8).text('Active temperature stations');
    svg.append('g').selectAll('circle').data(st).join('circle')
      .attr('cx', (d) => d.cx).attr('cy', (d) => stripT + r + d.k * (2 * r + 3)).attr('r', r)
      .style('fill', dash.colors[0]).style('stroke', 'var(--color-bg)').style('stroke-width', 1.5);
    svg.append('g').selectAll('text').data(st.filter((d) => d.e >= 200)).join('text').attr('class', 'ri-dot-label')
      .attr('x', (d) => d.cx).attr('y', (d) => stripT + r + d.k * (2 * r + 3) - r - 4)
      .attr('text-anchor', (d) => (d.cx > W - 90 ? 'end' : 'middle')).text((d) => d.s.name);
    const ax = svg.append('g').attr('class', 'ri-axis').attr('transform', `translate(0,${stripT + stripH + 16})`);
    ax.selectAll('text').data(x.ticks(W < 420 ? 4 : 8)).join('text').attr('x', x).attr('text-anchor', 'middle').text((v, i, a) => v + (i === a.length - 1 ? ' ft' : ''));
    const tip = tipFor(el);
    svg.append('rect').attr('class', 'ri-hit').attr('width', W).attr('height', H)
      .on('pointermove', (ev) => {
        const [mx, my] = d3.pointer(ev, svg.node());
        const [hx, hy] = d3.pointer(ev, el);
        if (my > stripT - 4) {
          const d = st.reduce((a, q) => { const dd = Math.hypot(q.cx - mx, stripT + r + q.k * (2 * r + 3) - my); return dd < a.dd ? { q, dd } : a; }, { q: null, dd: 14 }).q;
          if (d) { RI.tipShow(tip, el, hx, hy, [d.s.name, `${d.e} ft · ${RI.NET_LABEL[d.s.network] || d.s.network}`]); return; }
        } else {
          const b = bins.find((q) => mx >= x(q.lo) && mx < x(q.hi));
          if (b) { RI.tipShow(tip, el, hx, hy, [`${b.lo}–${b.hi} ft`, `${d3.format('.1f')(100 * b.share)}% of Rhode Island’s land (${d3.format(',.0f')(b.area)} km²)`]); return; }
        }
        RI.tipHide(tip);
      })
      .on('pointerleave', () => RI.tipHide(tip));
  });

  // ---------- stations reporting each year, by network
  dash.draw('byyear', (el) => {
    const Y = dash.data('by_year');
    if (!begin(el, [Y])) return;
    if (!Y.data.length) { el.appendChild(fail()); return; }
    const temp = RI.val('#histEl', 'prcp') === 'temp';
    const key = temp ? 'temp_stations' : 'prcp_stations';
    const y0 = d3.min(Y.data, (r) => +r.year), y1 = d3.max(Y.data, (r) => +r.year);
    const table = d3.range(y0, y1 + 2).map((yr) => Object.fromEntries([['year', yr]].concat(RI.NETS.map((n) => [n, 0]))));
    Y.data.forEach((r) => { const o = table[+r.year - y0]; if (o && RI.NETS.includes(r.network)) o[r.network] = +r[key]; });
    RI.NETS.forEach((n) => { table[table.length - 1][n] = table[table.length - 2][n]; });
    const series = d3.stack().keys(RI.NETS)(table);
    const legend = document.createElement('div');
    legend.className = 'ri-leg-row';
    RI.NETS.forEach((n) => {
      if (!table.some((o) => o[n] > 0)) return;
      const s = document.createElement('span');
      s.className = 'ri-leg-item';
      const sw = document.createElement('span');
      sw.className = 'ri-swatch';
      sw.style.background = RI.netColor(n);
      s.appendChild(sw);
      s.appendChild(document.createTextNode(n));
      legend.appendChild(s);
    });
    el.appendChild(legend);
    const W = Math.max(260, el.clientWidth), H = 220, m = { l: 34, r: 10, t: 8, b: 22 };
    const x = d3.scaleLinear().domain([y0, y1 + 1]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([0, d3.max(table, (o) => d3.sum(RI.NETS, (n) => o[n])) || 1]).nice(4).range([H - m.b, m.t]);
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', `Stacked area chart of Rhode Island stations reporting ${temp ? 'temperature' : 'precipitation'} each year, by network`);
    svg.append('g').attr('class', 'ri-grid').selectAll('line').data(y.ticks(4)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y).attr('y2', y);
    svg.append('g').attr('class', 'ri-axis').selectAll('text').data(y.ticks(4)).join('text')
      .attr('x', m.l - 6).attr('y', y).attr('dy', '0.35em').attr('text-anchor', 'end').text((v) => v);
    const area = d3.area().curve(d3.curveStepAfter).x((d) => x(d.data.year)).y0((d) => y(d[0])).y1((d) => y(d[1]));
    svg.append('g').selectAll('path').data(series).join('path').attr('class', 'ri-stack').attr('d', area).style('fill', (s) => RI.netColor(s.key));
    svg.append('line').attr('class', 'ri-baseline').attr('x1', m.l).attr('x2', W - m.r).attr('y1', H - m.b).attr('y2', H - m.b);
    const xt = x.ticks(Math.max(3, Math.floor(W / 80))).filter((v) => Number.isInteger(v) && v <= y1);
    svg.append('g').attr('class', 'ri-axis').selectAll('text').data(xt).join('text').attr('x', x).attr('y', H - 6).attr('text-anchor', 'middle').text((v) => v);
    const cross = svg.append('line').attr('class', 'ri-cross').attr('y1', m.t).attr('y2', H - m.b).style('opacity', 0);
    const tip = tipFor(el);
    svg.append('rect').attr('class', 'ri-hit').attr('x', m.l).attr('width', W - m.l - m.r).attr('height', H)
      .on('pointermove', (ev) => {
        const [mx] = d3.pointer(ev, svg.node());
        const yr = Math.max(y0, Math.min(y1, Math.floor(x.invert(mx))));
        const o = table[yr - y0];
        cross.attr('x1', x(yr + 0.5)).attr('x2', x(yr + 0.5)).style('opacity', 1);
        const lines = [`${yr} · ${d3.sum(RI.NETS, (n) => o[n])} stations reporting ${temp ? 'temperature' : 'precipitation'}`];
        RI.NETS.slice().reverse().forEach((n) => { if (o[n]) lines.push(`${n}: ${o[n]}`); });
        const [hx, hy] = d3.pointer(ev, el);
        RI.tipShow(tip, el, hx, hy, lines);
      })
      .on('pointerleave', () => { cross.style('opacity', 0); RI.tipHide(tip); });
  });

  // ---------- each station's record
  dash.draw('gantt', (el) => {
    const A = dash.data('annual'), S = dash.data('stations');
    if (!begin(el, [A, S])) return;
    const temp = RI.val('#histEl', 'prcp') === 'temp';
    const pk = temp ? 'temp_pct' : 'prcp_pct', dk = temp ? 'temp_days' : 'prcp_days';
    const st = S.data.filter((s) => RI.yes(s.in_ri) && s.network !== 'CoCoRaHS');
    const ids = new Set(st.map((s) => s.id));
    const ann = A.data.filter((a) => ids.has(a.id) && +a[pk] > 0);
    const by = d3.group(ann, (a) => a.id);
    const first = (id) => d3.min(by.get(id), (a) => +a.year);
    const list = st.filter((s) => by.has(s.id)).sort((a, b) => first(a.id) - first(b.id) || a.name.localeCompare(b.name));
    if (!list.length) { el.appendChild(fail()); return; }
    const W = Math.max(260, el.clientWidth), rowH = W < 480 ? 12 : 14;
    const y0 = d3.min(ann, (a) => +a.year), y1 = d3.max(A.data, (a) => +a.year);
    const svg = d3.select(el).append('svg').attr('width', W).attr('role', 'img')
      .attr('aria-label', `Each station's record: share of days with ${temp ? 'temperature' : 'precipitation'} data each year`);
    const lw = Math.min(textWidth(svg, 'ri-gantt-label', list.map((s) => s.name)) + 10, W * 0.38);
    const years = d3.range(y0, y1 + 1);
    const x = d3.scaleBand().domain(years).range([lw, W - 6]).paddingInner(0);
    const H = list.length * rowH + 26;
    svg.attr('height', H);
    const ramp = RI.seq(el);
    const rows = svg.append('g').selectAll('g').data(list).join('g').attr('transform', (s, i) => `translate(0,${i * rowH})`);
    rows.append('rect').attr('class', 'ri-strip-bg').attr('x', lw).attr('y', 1).attr('width', W - 6 - lw).attr('height', rowH - 2);
    rows.append('text').attr('class', (s) => 'ri-gantt-label' + (s.status === 'Active' ? ' is-active' : '') + (RI.yes(s.on_dem_list) ? ' is-dem' : ''))
      .attr('x', lw - 8).attr('y', rowH / 2).attr('dy', '0.35em').attr('text-anchor', 'end')
      .text((s) => s.name);
    rows.each(function (s) {
      d3.select(this).selectAll('rect.ri-cell').data(by.get(s.id)).join('rect').attr('class', 'ri-cell')
        .attr('x', (a) => x(+a.year)).attr('y', 1).attr('width', Math.max(1, x.bandwidth())).attr('height', rowH - 2)
        .style('fill', (a) => ramp(+a[pk]));
    });
    const step = years.length > 100 ? 20 : 10;
    const xt = years.filter((yr) => yr % step === 0);
    svg.append('g').attr('class', 'ri-axis').attr('transform', `translate(0,${list.length * rowH + 16})`).selectAll('text').data(xt).join('text')
      .attr('x', (yr) => x(yr) + x.bandwidth() / 2).attr('text-anchor', 'middle').text((yr) => yr);
    const idx = new Map(ann.map((a) => [a.id + ':' + a.year, a]));
    const tip = tipFor(el);
    svg.append('rect').attr('class', 'ri-hit').attr('width', W).attr('height', list.length * rowH)
      .on('pointermove', (ev) => {
        const [mx, my] = d3.pointer(ev, svg.node());
        const s = list[Math.floor(my / rowH)];
        const [hx, hy] = d3.pointer(ev, el);
        if (!s) { RI.tipHide(tip); return; }
        if (mx < lw) { RI.tipShow(tip, el, hx, hy, [s.name, `${RI.NET_LABEL[s.network] || s.network} · ${s.id}`, { text: 'Click to show it on the map', muted: true }]); return; }
        const yr = years[Math.max(0, Math.min(years.length - 1, Math.floor((mx - lw) / x.step())))];
        const a = idx.get(s.id + ':' + yr);
        RI.tipShow(tip, el, hx, hy, [`${s.name} · ${yr}`, a ? `${temp ? 'Temperature' : 'Precipitation'} on ${a[dk]} of ${a.days} days (${Math.round(100 * a[pk])}%)` : 'No data']);
      })
      .on('pointerleave', () => RI.tipHide(tip))
      .on('click', (ev) => {
        const [, my] = d3.pointer(ev, svg.node());
        const s = list[Math.floor(my / rowH)];
        if (s) { RI.select(s.id); document.querySelectorAll('#map').forEach((n) => n.scrollIntoView({ behavior: 'smooth', block: 'start' })); }
      });
  });
})();
