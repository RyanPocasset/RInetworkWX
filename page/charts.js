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

  // legend row of network symbols, for charts colored by network
  const netLegend = (el, nets) => {
    const legend = document.createElement('div');
    legend.className = 'ri-leg-row';
    nets.forEach((n) => {
      const it = document.createElement('span');
      it.className = 'ri-leg-item';
      const sv = d3.create('svg').attr('width', 14).attr('height', 14).attr('aria-hidden', 'true');
      sv.append('path').attr('transform', 'translate(7,7)').attr('d', d3.symbol(RI.SYMBOL[n] || d3.symbolCircle, 64)()).style('fill', RI.netColor(n));
      it.appendChild(sv.node());
      it.appendChild(document.createTextNode(n));
      legend.appendChild(it);
    });
    el.appendChild(legend);
  };

  // ---------- land closest to each active airport, COOP or USCRN station
  dash.draw('rep', (el) => {
    const R = dash.data('rep');
    if (!begin(el, [R])) return;
    const rows = R.data;
    if (!rows.length) { el.appendChild(fail()); return; }
    netLegend(el, ['COOP', 'Airport', 'USCRN'].filter((n) => rows.some((r) => r.network === n)));
    const W = Math.max(260, el.clientWidth), rowH = 26;
    const svg = d3.select(el).append('svg').attr('width', W).attr('role', 'img')
      .attr('aria-label', 'Bar chart: Rhode Island land area whose nearest active airport, COOP or USCRN station is each station');
    const full = (r) => r.name + (r.state && r.state !== 'RI' ? ` (${r.state})` : '');
    const vlab = (r) => `${d3.format(',')(r.area_mi2)} mi² · ${r.share_pct}%`;
    const lw = Math.min(textWidth(svg, 'ri-bar-label', rows.map(full)) + 10, W * 0.45);
    // names longer than the label column are cut with an ellipsis (the tooltip has the full name)
    const fit = Math.max(8, Math.floor((lw - 12) / 6.4));
    const label = (r) => (full(r).length > fit ? full(r).slice(0, fit - 1).trimEnd() + '…' : full(r));
    const vw = textWidth(svg, 'ri-bar-value', rows.map(vlab)) + 10;
    const x = d3.scaleLinear().domain([0, d3.max(rows, (r) => +r.area_km2)]).range([lw, Math.max(lw + 20, W - vw)]);
    svg.attr('height', rows.length * rowH + 4);
    const g = svg.append('g').selectAll('g').data(rows).join('g').attr('transform', (r, i) => `translate(0,${i * rowH + 2})`);
    g.append('text').attr('class', 'ri-bar-label').attr('x', lw - 10).attr('y', rowH / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text(label);
    g.append('path').attr('d', (r) => hbar(lw, Math.max(lw + 1, x(+r.area_km2)), 6, rowH - 12)).style('fill', (r) => RI.netColor(r.network));
    g.append('text').attr('class', 'ri-bar-value').attr('x', (r) => x(+r.area_km2) + 6).attr('y', rowH / 2).attr('dy', '0.35em').text(vlab);
    const tip = tipFor(el);
    g.append('rect').attr('class', 'ri-hit').attr('width', W).attr('height', rowH)
      .on('pointermove', (ev, r) => {
        const [mx, my] = d3.pointer(ev, el);
        RI.tipShow(tip, el, mx, my, [full(r), `${RI.NET_LABEL[r.network] || r.network} · ${r.elev_ft} ft`,
          RI.yes(r.temp) ? 'Measures temperature and precipitation' : 'Measures precipitation only',
          `Nearest active station for ${d3.format(',')(r.area_mi2)} mi² of Rhode Island (${r.share_pct}%)`]
          .concat(r.state && r.state !== 'RI' ? [{ text: 'Across the state line, so not drawn on the map', muted: true }] : [{ text: 'Click to find it on the map', muted: true }]));
      })
      .on('pointerleave', () => RI.tipHide(tip))
      .on('click', (ev, r) => { if (r.state === 'RI') RI.goTo('map', r.id); });
    g.style('cursor', (r) => (r.state === 'RI' ? 'pointer' : 'default'));
  });

  // ---------- elevation: land vs active airport, COOP and USCRN stations
  dash.draw('elev', (el) => {
    const E = dash.data('elev_hist'), S = dash.data('stations');
    if (!begin(el, [E, S])) return;
    const bins = E.data.map((b) => ({ lo: +b.lo_ft, hi: +b.hi_ft, share: +b.share, area: +b.area_km2 }));
    const st = S.data.filter((s) => RI.yes(s.in_ri) && RI.yes(s.active_core) && RI.num(s.elev_ft) !== null)
      .map((s) => ({ s, e: +s.elev_ft })).sort((a, b) => a.e - b.e);
    netLegend(el, ['COOP', 'Airport', 'USCRN'].filter((n) => st.some((d) => d.s.network === n)));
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
    // names of stations above 200 ft go below the dots, on as many lines as it takes to keep them apart
    const lines = [];
    const labs = st.filter((d) => d.e >= 200).map((d) => {
      const w = d.s.name.length * 6.4 + 10;
      const x0 = Math.max(m.l, Math.min(W - m.r - w, d.cx - w / 2));
      let li = 0;
      while ((lines[li] || []).some(([a, b]) => !(x0 + w < a || x0 > b))) li++;
      (lines[li] = lines[li] || []).push([x0, x0 + w]);
      return { d, x: x0 + w / 2, li };
    });
    const labT = stripT + stripH + 6, labH = lines.length * 15;
    const H = labT + labH + 26;
    const y = d3.scaleLinear().domain([0, 100 * d3.max(bins, (b) => b.share)]).nice(4).range([histB, m.t]);
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', 'Histogram of Rhode Island land area by elevation, with dots for active airport, COOP and USCRN stations');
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
    svg.append('text').attr('class', 'ri-axis-label').attr('x', m.l).attr('y', stripT - 8).text('Active airport, COOP and USCRN stations');
    svg.append('g').selectAll('path').data(st).join('path')
      .attr('transform', (d) => `translate(${d.cx},${stripT + r + d.k * (2 * r + 3)})`)
      .attr('d', (d) => d3.symbol(RI.SYMBOL[d.s.network] || d3.symbolCircle, 78)())
      .style('fill', (d) => RI.netColor(d.s.network)).style('stroke', 'var(--color-bg)').style('stroke-width', 1.5);
    svg.append('g').selectAll('line').data(labs).join('line').attr('class', 'ri-leader')
      .attr('x1', (L) => L.d.cx).attr('y1', (L) => stripT + 2 * r + L.d.k * (2 * r + 3) + 1)
      .attr('x2', (L) => L.x).attr('y2', (L) => labT + L.li * 15 + 2);
    svg.append('g').selectAll('text').data(labs).join('text').attr('class', 'ri-dot-label')
      .attr('x', (L) => L.x).attr('y', (L) => labT + L.li * 15 + 12).attr('text-anchor', 'middle').text((L) => L.d.s.name);
    const ax = svg.append('g').attr('class', 'ri-axis').attr('transform', `translate(0,${labT + labH + 16})`);
    ax.selectAll('text').data(x.ticks(W < 420 ? 4 : 8)).join('text').attr('x', x).attr('text-anchor', 'middle').text((v, i, a) => v + (i === a.length - 1 ? ' ft' : ''));
    const tip = tipFor(el);
    svg.append('rect').attr('class', 'ri-hit').attr('width', W).attr('height', H)
      .on('pointermove', (ev) => {
        const [mx, my] = d3.pointer(ev, svg.node());
        const [hx, hy] = d3.pointer(ev, el);
        if (my > stripT - 4) {
          const d = st.reduce((a, q) => { const dd = Math.hypot(q.cx - mx, stripT + r + q.k * (2 * r + 3) - my); return dd < a.dd ? { q, dd } : a; }, { q: null, dd: 14 }).q;
          if (d) { RI.tipShow(tip, el, hx, hy, [d.s.name, `${d.e} ft · ${RI.NET_LABEL[d.s.network] || d.s.network}`, RI.yes(d.s.active_temp) ? 'Measures temperature' : 'Precipitation only']); return; }
        } else {
          const b = bins.find((q) => mx >= x(q.lo) && mx < x(q.hi));
          if (b) { RI.tipShow(tip, el, hx, hy, [`${b.lo}–${b.hi} ft`, `${d3.format('.1f')(100 * b.share)}% of Rhode Island’s land (${d3.format(',.0f')(b.area * 0.386102)} mi²)`]); return; }
        }
        RI.tipHide(tip);
      })
      .on('pointerleave', () => RI.tipHide(tip));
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
    // in a fixed-height frame the rows stretch or shrink (11 to 16 px) to fill the chart's height
    const W = Math.max(260, el.clientWidth);
    const rowH = dash.fills && dash.fills(el) ? Math.max(11, Math.min(16, Math.floor((el.clientHeight - 28) / list.length)))
      : W < 480 ? 12 : 14;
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
    rows.append('text').attr('class', (s) => 'ri-gantt-label' + (s.status === 'Active' ? ' is-active' : ''))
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
        svg.style('cursor', RI.listed(s) ? 'pointer' : 'default');
        if (mx < lw) {
          RI.tipShow(tip, el, hx, hy, [s.name, `${RI.NET_LABEL[s.network] || s.network} · ${s.id}`,
            { text: RI.listed(s) ? 'Click to show it on the map' : 'Discontinued, so not on the map', muted: true }]);
          return;
        }
        const yr = years[Math.max(0, Math.min(years.length - 1, Math.floor((mx - lw) / x.step())))];
        const a = idx.get(s.id + ':' + yr);
        RI.tipShow(tip, el, hx, hy, [`${s.name} · ${yr}`, a ? `${temp ? 'Temperature' : 'Precipitation'} on ${a[dk]} of ${a.days} days (${Math.round(100 * a[pk])}%)` : 'No data']);
      })
      .on('pointerleave', () => RI.tipHide(tip))
      .on('click', (ev) => {
        const [, my] = d3.pointer(ev, svg.node());
        const s = list[Math.floor(my / rowH)];
        if (s && RI.listed(s)) RI.goTo('map', s.id);
      });
  });
})();
