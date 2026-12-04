// Site-only chart: the headline figures at each logged GHCN-Daily update (history/network_history.csv).
(function () {
  const RI = window.RI;
  const SERIES = [
    { key: 'ri_active', label: 'Rhode Island stations active, last 60 days', unit: '' },
    { key: 'ri_active_temp', label: 'Active stations measuring temperature', unit: '' },
    { key: 'pct_land_gt10_temp', label: 'Land more than 10 km from a temperature station', unit: '%' },
  ];
  const parse = d3.utcParse('%Y-%m-%d');

  dash.draw('history', (el) => {
    const H = dash.data('history');
    if (H.status === 'loading') { el.classList.add('dash-skeleton'); return; }
    el.classList.remove('dash-skeleton');
    el.replaceChildren();
    const rows = H.status === 'ok' ? H.data.map((r) => Object.assign({}, r, { date: parse(String(r.window_end)) }))
      .filter((r) => r.date).sort((a, b) => a.date - b.date) : [];
    if (!rows.length) {
      const p = document.createElement('p');
      p.className = 'ri-cap';
      p.textContent = H.status === 'ok' ? 'No updates logged yet.' : 'Failed to load';
      el.appendChild(p);
      return;
    }
    const tip = document.createElement('div');
    tip.className = 'ri-tip';
    const wrap = document.createElement('div');
    wrap.className = 'site-hist-grid';
    el.appendChild(wrap);
    const last = rows[rows.length - 1];
    // lay out every card before measuring any of them: the grid widens a lone card to the full row
    const cards = SERIES.map(() => {
      const card = document.createElement('div');
      card.className = 'site-hist-card';
      wrap.appendChild(card);
      return card;
    });
    SERIES.forEach((s, si) => {
      const card = cards[si];
      const lab = document.createElement('div');
      lab.className = 'ri-tile-label';
      lab.textContent = s.label;
      const val = document.createElement('div');
      val.className = 'ri-tile-value';
      val.textContent = RI.fmtNum(last[s.key]) + s.unit;
      val.setAttribute('data-source', 'history');
      val.setAttribute('data-field', s.key);
      val.setAttribute('data-row', String(H.data.indexOf(H.data.find((r) => r.window_end === last.window_end))));
      card.append(lab, val);
      const sub = document.createElement('div');
      sub.className = 'ri-tile-sub';
      if (rows.length < 2) {
        sub.textContent = 'First logged with data through ' + RI.fmtDate(last.window_end) + '; each new GHCN-Daily release adds a point.';
        card.appendChild(sub);
        return;
      }
      sub.textContent = rows.length + ' updates, ' + RI.fmtDate(rows[0].window_end) + ' to ' + RI.fmtDate(last.window_end);
      card.appendChild(sub);
      const W = Math.max(160, card.clientWidth - 32), H2 = 72, m = { l: 2, r: 2, t: 6, b: 6 };
      const x = d3.scaleUtc().domain(d3.extent(rows, (r) => r.date)).range([m.l, W - m.r]);
      const ext = d3.extent(rows, (r) => +r[s.key]);
      const y = d3.scaleLinear().domain(ext[0] === ext[1] ? [ext[0] - 1, ext[1] + 1] : ext).nice(3).range([H2 - m.b, m.t]);
      const svg = d3.select(card).append('svg').attr('width', W).attr('height', H2).attr('role', 'img')
        .attr('aria-label', s.label + ' at each logged update');
      svg.append('path').attr('class', 'ri-line').style('stroke', dash.colors[0])
        .attr('d', d3.line().x((r) => x(r.date)).y((r) => y(+r[s.key]))(rows));
      const dot = svg.append('circle').attr('class', 'ri-hover-dot').attr('r', 4).style('fill', dash.colors[0]).style('opacity', 0);
      svg.append('rect').attr('class', 'ri-hit').attr('width', W).attr('height', H2)
        .on('pointermove', (ev) => {
          const [mx] = d3.pointer(ev, svg.node());
          const t = x.invert(mx);
          const r = rows.reduce((a, q) => (Math.abs(q.date - t) < Math.abs(a.date - t) ? q : a), rows[0]);
          dot.attr('cx', x(r.date)).attr('cy', y(+r[s.key])).style('opacity', 1);
          const [hx, hy] = d3.pointer(ev, el);
          RI.tipShow(tip, el, hx, hy, [RI.fmtDate(r.window_end), `${s.label}: ${RI.fmtNum(r[s.key])}${s.unit}`,
            { text: 'GHCN-Daily ' + r.ghcnd_version, muted: true }]);
        })
        .on('pointerleave', () => { dot.style('opacity', 0); RI.tipHide(tip); });
    });
    el.appendChild(tip);
  });
})();
