// Station map, its legend and the station detail panel.
(function () {
  const RI = window.RI;
  const BG = {
    // distances are stored in km and drawn in miles (factor); the farthest land is just under 19 mi
    gap_core: { field: 'd_core_km', factor: RI.KM_MI, label: 'Distance to the nearest active airport, COOP or USCRN station', unit: 'mi', max: 20, ticks: [0, 5, 10, 15, 20] },
    elev: { field: 'elev_ft', label: 'Elevation', unit: 'ft', max: 800, ticks: [0, 200, 400, 600, 800] },
  };
  const CORE = new Set(['Airport', 'COOP', 'USCRN']);
  const CM = {
    record: { field: 'record_years', label: 'Years of record', unit: 'yrs' },
    cov: { field: 'cov_365', label: 'Days with data, last 365', unit: '%' },
    p30: { field: 'prcp_30d_in', label: 'Precipitation, last 30 days', unit: 'in' },
  };
  const alpha = (t) => 0.03 + 0.7 * Math.pow(Math.max(0, Math.min(1, t)), 0.85);

  // Boundary rows carry GeoJSON geometry as text; parse once per load.
  const parsed = new WeakMap();
  RI.basemap = (rows) => {
    if (!Array.isArray(rows)) return null;
    if (parsed.has(rows)) return parsed.get(rows);
    const features = [];
    let relief = null;
    rows.forEach((r) => {
      if (r.kind === 'relief') {
        relief = { west: +r.west, east: +r.east, north: +r.north, south: +r.south, url: r.url };
        return;
      }
      let g = r.geometry;
      if (typeof g === 'string') { try { g = JSON.parse(g); } catch (e) { g = null; } }
      if (g) features.push({ type: 'Feature', properties: { kind: r.kind, name: r.name, state: r.state }, geometry: g });
    });
    const out = { features, relief };
    parsed.set(rows, out);
    return out;
  };

  const opts = () => ({
    bg: RI.val('#bgLayer', 'gap_core'),
    color: RI.val('#colorBy', 'network'),
  });

  const metricDomain = (rows, key) => {
    if (key === 'cov') return [0, 100];
    const v = rows.map((s) => RI.num(s[CM[key].field])).filter((x) => x !== null);
    if (key === 'record') return [0, d3.max(v) || 1];
    return [d3.min(v) || 0, d3.max(v) || 1];
  };

  // active Rhode Island stations, plus any out of service (stations across the state line still count toward the
  // distance shading, and discontinued stations stay off the map)
  function stationList(S) {
    const out = [];
    for (const s of S) {
      if (!RI.yes(s.in_ri) || !RI.listed(s)) continue;
      out.push({ id: s.id, net: s.network, lon: +s.lon, lat: +s.lat, s, active: s.status === 'Active' });
    }
    const rank = (p) => RI.NETS.indexOf(p.net) + (p.active ? 10 : 0);
    return out.sort((a, b) => rank(a) - rank(b));
  }

  const faded = (p, o) => o.bg === 'gap_core' && !CORE.has(p.net);

  function fillOf(p, o, ramp, dom) {
    if (!p.active) return null;
    if (o.color === 'network') return RI.netColor(p.net);
    const v = RI.num(p.s[CM[o.color].field]);
    if (v === null) return null;
    return ramp((v - dom[0]) / (dom[1] - dom[0] || 1));
  }

  function stationLines(p, o) {
    const s = p.s;
    const lines = [s.name, { text: `${RI.NET_LABEL[s.network] || s.network} · ${s.id}`, muted: true }];
    const where = RI.yes(s.in_ri) ? s.town : `${s.state}, ${RI.fmtNum(s.dist_ri_km * RI.KM_MI, 1)} mi from RI`;
    lines.push(`${where} · ${s.elev_ft === null || s.elev_ft === undefined ? 'elevation n/a' : s.elev_ft + ' ft'}`);
    lines.push(s.status === 'Active' ? `Active · last report ${RI.fmtDate(s.last_date)}`
      : RI.listed(s) ? `Out of service · last report ${RI.fmtDate(s.last_date)}` : `Discontinued · data ${s.first_year}–${s.last_year}`);
    if (o.color !== 'network') {
      const c = CM[o.color], v = RI.num(s[c.field]);
      lines.push(`${c.label}: ${v === null ? 'n/a' : RI.fmtNum(v, o.color === 'p30' ? 2 : undefined) + (c.unit === '%' ? '%' : ' ' + c.unit)}`);
    }
    lines.push({ text: 'Click for its record and monthly data', muted: true });
    return lines;
  }

  function cellLines(g, byId) {
    const c = byId.get(g.core_id);
    const name = c ? c.name + (RI.yes(c.in_ri) ? '' : ` (${c.state})`) : g.core_id;
    return [
      g.town,
      `Elevation ${g.elev_ft === null ? 'n/a' : g.elev_ft + ' ft'}`,
      `Nearest airport, COOP or USCRN station: ${name}, ${RI.fmtNum(g.d_core_km * RI.KM_MI, 1)} mi`,
    ];
  }

  dash.draw('map', {
    mount(el) {
      el.replaceChildren();
      const base = d3.select(el).append('svg').attr('class', 'ri-map-base').attr('aria-hidden', 'true');
      const canvas = d3.select(el).append('canvas').attr('class', 'ri-map-grid').attr('aria-hidden', 'true');
      const top = d3.select(el).append('svg').attr('class', 'ri-map-top').attr('role', 'img');
      const tip = document.createElement('div');
      tip.className = 'ri-tip';
      el.appendChild(tip);
      return { base, canvas, top, tip };
    },
    update(el, m) {
      const S = dash.data('stations'), G = dash.data('grid'), B = dash.data('basemap');
      const all = [S, G, B];
      if (all.some((d) => d.status === 'loading')) { el.classList.add('dash-skeleton'); return; }
      el.classList.remove('dash-skeleton');
      const o = opts();
      const w = Math.max(280, el.clientWidth);
      // in a fixed-height frame the map takes the height the page layout leaves it; otherwise its height follows its width
      const fill = dash.fills && dash.fills(el);
      el.style.height = fill ? '' : Math.round(Math.max(380, Math.min(w * 1.12, 780))) + 'px';
      const h = fill ? Math.max(200, el.clientHeight) : parseFloat(el.style.height);
      [m.base, m.top].forEach((s) => s.attr('width', w).attr('height', h).attr('viewBox', `0 0 ${w} ${h}`));
      m.base.selectAll('*').remove();
      m.top.selectAll('*').remove();
      const cv = m.canvas.node();
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px'; cv.style.height = h + 'px';
      const ctx = cv.getContext('2d');
      if (ctx) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h); }
      const base = all.every((d) => d.status === 'ok') ? RI.basemap(B.data) : null;
      if (!base || !base.features.length) {
        m.top.append('text').attr('class', 'ri-fail').attr('x', 16).attr('y', 28).text('Failed to load');
        return;
      }

      const feats = base.features;
      const riTowns = feats.filter((f) => f.properties.kind === 'ri_town');
      const nbTowns = feats.filter((f) => f.properties.kind === 'nb_town');
      const states = feats.filter((f) => f.properties.kind === 'state');
      const riFC = { type: 'FeatureCollection', features: riTowns };
      const proj = d3.geoMercator().fitExtent([[14, 14], [w - 14, h - 14]], riFC);
      const path = d3.geoPath(proj);

      // base: water, land, relief
      const b = m.base;
      b.append('rect').attr('class', 'ri-water').attr('width', w).attr('height', h);
      b.append('g').selectAll('path').data(states).join('path').attr('class', 'ri-land-nb').attr('d', path);
      b.append('g').selectAll('path').data(riTowns).join('path').attr('class', 'ri-land').attr('d', path);
      const rel = base.relief;
      if (rel && rel.url) {
        // shaded relief for Rhode Island only: clipped to the towns, so CT, MA and NY stay flat
        b.append('clipPath').attr('id', 'ri-relief-clip').selectAll('path').data(riTowns).join('path').attr('d', path);
        const p0 = proj([rel.west, rel.north]), p1 = proj([rel.east, rel.south]);
        b.append('image').attr('href', rel.url).attr('x', p0[0]).attr('y', p0[1])
          .attr('width', p1[0] - p0[0]).attr('height', p1[1] - p0[1]).attr('clip-path', 'url(#ri-relief-clip)')
          .attr('preserveAspectRatio', 'none').attr('opacity', o.bg === 'none' ? 0.95 : 0.55);
      }

      // analysis shading on canvas, clipped to RI land
      const grid = G.data;
      const xs = Array.from(new Set(grid.map((g) => +g.x0))).sort((a, c) => a - c);
      const ys = Array.from(new Set(grid.map((g) => +g.y0))).sort((a, c) => a - c);
      const step = (arr, d0) => d3.min(arr.slice(1).map((v, i) => v - arr[i]).filter((d) => d > 1e-6)) || d0;
      const dx = step(xs, 0.012), dy = step(ys, 0.009), minX = xs[0], minY = ys[0];
      const layer = BG[o.bg];
      if (layer && ctx) {
        const ink = RI.ink(el);
        const snap = (v) => Math.round(v * dpr) / dpr;
        ctx.save();
        ctx.beginPath();
        d3.geoPath(proj, ctx)(riFC);
        ctx.clip();
        for (const g of grid) {
          const raw = RI.num(g[layer.field]);
          if (raw === null) continue;
          const v = raw * (layer.factor || 1);
          const a = proj([+g.x0, +g.y0 + dy]), c = proj([+g.x0 + dx, +g.y0]);
          const x0 = snap(a[0]), y0 = snap(a[1]);
          ctx.fillStyle = `rgba(${ink.r},${ink.g},${ink.b},${alpha(v / layer.max).toFixed(3)})`;
          ctx.fillRect(x0, y0, snap(c[0]) - x0, snap(c[1]) - y0);
        }
        ctx.restore();
      }

      // top: boundaries and labels
      const t = m.top;
      t.attr('aria-label', 'Map of Rhode Island weather stations by network, with shading for ' + (layer ? layer.label.toLowerCase() : 'terrain'));
      t.append('g').selectAll('path').data(nbTowns).join('path').attr('class', 'ri-town-nb').attr('d', path);
      t.append('g').selectAll('path').data(riTowns).join('path').attr('class', 'ri-town').attr('d', path);
      t.append('g').selectAll('path').data(states).join('path').attr('class', 'ri-state').attr('d', path);
      if (w >= 600) {
        const placed = [];
        const lab = t.append('g').attr('class', 'ri-town-labels');
        riTowns.map((f) => ({ f, c: path.centroid(f), a: path.area(f) }))
          .sort((p, q) => q.a - p.a)
          .forEach(({ f, c }) => {
            const name = f.properties.name, half = name.length * 2.9, box = [c[0] - half, c[1] - 6, c[0] + half, c[1] + 6];
            if (!Number.isFinite(c[0]) || placed.some((q) => !(box[2] < q[0] || box[0] > q[2] || box[3] < q[1] || box[1] > q[3]))) return;
            placed.push(box);
            lab.append('text').attr('x', c[0]).attr('y', c[1]).attr('dy', '0.35em').text(name);
          });
      }

      // stations
      const pts = stationList(S.data);
      const dom = o.color !== 'network' ? metricDomain(pts.filter((p) => p.active).map((p) => p.s), o.color) : null;
      const ramp = o.color !== 'network' ? RI.seq(el) : null;
      pts.forEach((p) => { const xy = proj([p.lon, p.lat]); p.x = xy[0]; p.y = xy[1]; p.fill = fillOf(p, o, ramp, dom); p.fade = faded(p, o); });
      const vis = pts.filter((p) => p.x >= -6 && p.x <= w + 6 && p.y >= -6 && p.y <= h + 6);
      const gS = t.append('g').attr('class', 'ri-stations');
      const sym = (p) => d3.symbol(RI.SYMBOL[p.net] || d3.symbolCircle, RI.SYM_SIZE[p.net] || 50)();
      gS.selectAll('path').data(vis).join('path')
        .attr('class', 'ri-sym')
        .attr('transform', (p) => `translate(${p.x},${p.y})`)
        .attr('d', sym)
        .style('fill', (p) => p.fill || 'var(--color-bg)')
        .style('stroke', (p) => (p.fill ? 'var(--color-bg)' : (o.color === 'network' ? RI.netColor(p.net) : 'var(--color-fg-muted)')))
        .style('stroke-width', (p) => (p.fill ? 1.2 : 1.4))
        .style('opacity', (p) => (p.fade ? 0.25 : 1));
      const sel = vis.find((p) => p.id === RI.state.sel);
      if (sel) {
        t.append('circle').attr('class', 'ri-selring').attr('cx', sel.x).attr('cy', sel.y).attr('r', 12);
        t.append('path').attr('class', 'ri-sym').attr('transform', `translate(${sel.x},${sel.y})`).attr('d', sym(sel))
          .style('fill', sel.fill || 'var(--color-bg)').style('stroke', sel.fill ? 'var(--color-bg)' : 'var(--color-fg)').style('stroke-width', 1.4);
      }

      // hover and click: nearest station within 16 px, else the grid cell under the pointer
      const byId = new Map(S.data.map((s) => [s.id, s]));
      const cellAt = new Map(grid.map((g) => [Math.round((+g.x0 - minX) / dx) + ',' + Math.round((+g.y0 - minY) / dy), g]));
      const delaunay = d3.Delaunay.from(vis, (p) => p.x, (p) => p.y);
      const nearest = (mx, my) => {
        if (!vis.length) return null;
        const p = vis[delaunay.find(mx, my)];
        return p && Math.hypot(p.x - mx, p.y - my) <= 16 ? p : null;
      };
      const hit = t.append('rect').attr('class', 'ri-hit').attr('width', w).attr('height', h);
      hit.on('pointermove', (ev) => {
        const [mx, my] = d3.pointer(ev, el);
        const p = nearest(mx, my);
        if (p) { hit.style('cursor', 'pointer'); RI.tipShow(m.tip, el, mx, my, stationLines(p, o)); return; }
        hit.style('cursor', 'default');
        const ll = proj.invert([mx, my]);
        const g = ll && cellAt.get(Math.floor((ll[0] - minX) / dx) + ',' + Math.floor((ll[1] - minY) / dy));
        if (g && d3.geoContains(riFC, ll)) { RI.tipShow(m.tip, el, mx, my, cellLines(g, byId)); return; }
        RI.tipHide(m.tip);
      })
        .on('pointerleave', () => RI.tipHide(m.tip))
        .on('click', (ev) => {
          const [mx, my] = d3.pointer(ev, el);
          const p = nearest(mx, my);
          if (p) RI.select(p.id);
        });
    },
  });

  // ---------- legend
  const svgNS = 'http://www.w3.org/2000/svg';
  function legendSymbol(net, fill, stroke) {
    const s = document.createElementNS(svgNS, 'svg');
    s.setAttribute('width', '16'); s.setAttribute('height', '16'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(svgNS, 'path');
    p.setAttribute('d', d3.symbol(RI.SYMBOL[net] || d3.symbolCircle, Math.min(RI.SYM_SIZE[net] || 50, 64))());
    p.setAttribute('transform', 'translate(8,8)');
    p.style.fill = fill; p.style.stroke = stroke; p.style.strokeWidth = '1.2';
    s.appendChild(p);
    return s;
  }
  function gradient(parent, id, colorAt, ticks, max, unit, label) {
    const wrap = document.createElement('div');
    wrap.className = 'ri-leg-scale';
    const cap = document.createElement('div');
    cap.className = 'ri-leg-cap';
    cap.textContent = label;
    wrap.appendChild(cap);
    const W = 180, H = 30;
    const s = d3.select(wrap).append('svg').attr('width', W).attr('height', H).attr('aria-hidden', 'true');
    const lg = s.append('defs').append('linearGradient').attr('id', id);
    d3.range(0, 1.0001, 0.1).forEach((t) => lg.append('stop').attr('offset', t).attr('stop-color', colorAt(t)));
    s.append('rect').attr('x', 6).attr('y', 2).attr('width', W - 12).attr('height', 10).attr('rx', 2).attr('fill', `url(#${id})`).attr('class', 'ri-leg-bar');
    ticks.forEach((v) => {
      const x = 6 + ((W - 12) * v) / max;
      s.append('text').attr('x', x).attr('y', 26).attr('text-anchor', v === 0 ? 'start' : v === max ? 'end' : 'middle').text(v + (v === max ? ' ' + unit : ''));
    });
    parent.appendChild(wrap);
  }

  dash.draw('legend', (el) => {
    const S = dash.data('stations');
    el.replaceChildren();
    const o = opts();
    const row = document.createElement('div');
    row.className = 'ri-leg-row';
    el.appendChild(row);
    const item = (svg, text) => {
      const d = document.createElement('span');
      d.className = 'ri-leg-item';
      d.appendChild(svg);
      d.appendChild(document.createTextNode(text));
      row.appendChild(d);
    };
    RI.NETS.forEach((n) => {
      const f = o.color === 'network' ? RI.netColor(n) : 'var(--color-fg-muted)';
      item(legendSymbol(n, f, 'var(--color-bg)'), n);
    });
    if (S.status === 'ok' && S.data.some((s) => RI.yes(s.in_ri) && s.status !== 'Active' && RI.listed(s))) {
      item(legendSymbol('COOP', 'var(--color-bg)', 'var(--color-fg-muted)'), 'Out of service (hollow)');
    }

    const scales = document.createElement('div');
    scales.className = 'ri-leg-row';
    el.appendChild(scales);
    const layer = BG[o.bg];
    if (layer) {
      const ink = RI.ink(el);
      gradient(scales, 'ri-g-bg', (t) => `rgba(${ink.r},${ink.g},${ink.b},${alpha(t).toFixed(3)})`, layer.ticks, layer.max, layer.unit, layer.label);
    }
    if (o.color !== 'network' && S.status === 'ok') {
      const shown = S.data.filter((s) => s.status === 'Active');
      const dom = metricDomain(shown, o.color);
      const ramp = RI.seq(el);
      const span = dom[1] - dom[0];
      const nice = o.color === 'p30' ? [dom[0], dom[1]].map((v) => Math.round(v * 100) / 100) : [dom[0], dom[1]];
      const ticks = [nice[0] - dom[0], nice[1] - dom[0]];
      const wrap = document.createElement('div');
      scales.appendChild(wrap);
      gradient(wrap, 'ri-g-metric', (t) => ramp(t), ticks, span || 1, CM[o.color].unit, CM[o.color].label + ' (station color)');
      wrap.querySelectorAll('text').forEach((tx, i) => { tx.textContent = (i === 0 ? RI.fmtNum(nice[0], o.color === 'p30' ? 2 : undefined) : RI.fmtNum(nice[1], o.color === 'p30' ? 2 : undefined) + ' ' + CM[o.color].unit).replace(' %', '%'); });
      const note = document.createElement('span');
      note.className = 'ri-leg-note';
      note.textContent = 'Hollow = no value';
      scales.appendChild(note);
    }
    if (o.bg === 'gap_core') {
      const note = document.createElement('span');
      note.className = 'ri-leg-note';
      note.textContent = 'Faded: CoCoRaHS and RAWS stations, which don’t count toward coverage';
      scales.appendChild(note);
    }
    // hold the legend at its tallest height for this width, so the map below doesn't shift between shading options
    const lw = el.clientWidth;
    if (el.dataset.legW !== String(lw)) { el.dataset.legW = String(lw); el.dataset.legH = '0'; el.style.minHeight = ''; }
    const lh = Math.max(+el.dataset.legH, el.offsetHeight);
    el.dataset.legH = String(lh);
    el.style.minHeight = lh + 'px';
  });

  // ---------- station detail
  const mk = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  };
  const mark = (e, src, field, where) => {
    e.setAttribute('data-source', src);
    e.setAttribute('data-field', field);
    if (where) e.setAttribute('data-where', where);
    return e;
  };

  function strip(host, rows, hasTemp, tip) {
    const W = Math.max(220, host.clientWidth || 300);
    const lab = 52, rowH = 14, gap = 4, n = hasTemp ? 2 : 1, H = n * (rowH + gap) + 18;
    const years = d3.range(d3.min(rows, (r) => r.year), d3.max(rows, (r) => r.year) + 1);
    const x = d3.scaleBand().domain(years).range([lab, W - 4]).paddingInner(years.length > 60 ? 0 : 0.12);
    const ramp = RI.seq(host);
    const svg = d3.select(host).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', 'Share of days with data each year');
    const by = new Map(rows.map((r) => [r.year, r]));
    const lines = [{ key: 'p', label: 'Precip' }].concat(hasTemp ? [{ key: 't', label: 'Temp' }] : []);
    lines.forEach((ln, i) => {
      const y = i * (rowH + gap);
      svg.append('text').attr('class', 'ri-axis-label').attr('x', 0).attr('y', y + rowH / 2).attr('dy', '0.35em').text(ln.label);
      svg.append('rect').attr('class', 'ri-strip-bg').attr('x', lab).attr('y', y).attr('width', W - 4 - lab).attr('height', rowH);
      svg.append('g').selectAll('rect').data(rows.filter((r) => r[ln.key] > 0)).join('rect')
        .attr('x', (r) => x(r.year)).attr('y', y).attr('width', Math.max(1, x.bandwidth())).attr('height', rowH)
        .style('fill', (r) => ramp(r[ln.key]));
    });
    const ax = svg.append('g').attr('class', 'ri-axis').attr('transform', `translate(0,${n * (rowH + gap)})`);
    const perYear = (W - 4 - lab) / years.length;
    const every = perYear < 3.2 ? 25 : perYear < 5.5 ? 20 : 10;
    const ticks = x.domain().filter((yr, i, a) => i === 0 || i === a.length - 1 || (a.length > 12 && yr % every === 0 && yr - a[0] > every * 0.8 && a[a.length - 1] - yr > every * 0.4));
    ax.selectAll('text').data(ticks).join('text').attr('x', (yr) => x(yr) + x.bandwidth() / 2).attr('y', 12)
      .attr('text-anchor', (yr, i) => (i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle')).text((yr) => yr);
    svg.append('rect').attr('class', 'ri-hit').attr('x', lab).attr('width', W - lab).attr('height', n * (rowH + gap))
      .on('pointermove', (ev) => {
        const [mx, my] = d3.pointer(ev, svg.node());
        const i = Math.floor((mx - lab) / x.step());
        const yr = years[Math.max(0, Math.min(years.length - 1, i))];
        const r = by.get(yr);
        const [hx, hy] = d3.pointer(ev, tip.parentNode);
        if (!r) { RI.tipShow(tip, tip.parentNode, hx, hy, [String(yr), 'No data']); return; }
        const L = [String(yr), `Precipitation: ${r.pd} of ${r.days} days (${Math.round(100 * r.p)}%)`];
        if (hasTemp) L.push(`Temperature: ${r.td} of ${r.days} days (${Math.round(100 * r.t)}%)`);
        RI.tipShow(tip, tip.parentNode, hx, hy, L);
      })
      .on('pointerleave', () => RI.tipHide(tip));
  }

  // latest month with any value in a station's monthly file: [year index, month index]
  function latestMonth(M) {
    for (let i = M.years.length - 1; i >= 0; i--) {
      for (let m = 11; m >= 0; m--) {
        if (RI.EL_ORDER.some((k) => M.el[k] && M.el[k][i][m] !== null && M.el[k][i][m] !== undefined)) return [i, m];
      }
    }
    return null;
  }

  function latestBlock(el, s) {
    const rec = RI.monthly(s.id);
    if (rec.status === 'loading') { el.appendChild(mk('p', 'ri-cap', 'Loading monthly values…')); return; }
    if (rec.status !== 'ok') return;
    const M = rec.data, at = latestMonth(M);
    if (!at) return;
    const [i, m] = at;
    const box = mk('div', 'ri-latest');
    box.setAttribute('data-source', 'monthly/' + s.id);
    box.appendChild(mk('div', 'ri-mini-cap', `${RI.MONTH[m]} ${M.years[i]}` + (s.status === 'Active' ? ', latest complete month' : ', last month with data')));
    const dl = mk('dl', 'ri-dl');
    RI.EL_ORDER.forEach((k) => {
      const v = M.el[k] ? M.el[k][i][m] : null;
      if (v === null || v === undefined) return;
      const nv = M.normals && M.normals[k] ? M.normals[k].v[m] : null;
      let txt = RI.fmtV(k, v);
      if (nv !== null && nv !== undefined) {
        if (RI.EL[k].unit === 'in') { if (nv > (k === 'snow' ? 1 : 0.05)) txt += ` (${Math.round((100 * v) / nv)}% of normal)`; }
        else txt += ` (${RI.fmtDep(k, v - nv)} vs normal)`;
      }
      const mk2 = M.miss && M.miss[RI.MISSKEY[k]] ? M.miss[RI.MISSKEY[k]][i][m] : null;
      if (mk2) txt += ` · ${mk2} day${mk2 > 1 ? 's' : ''} missing`;
      dl.appendChild(mk('dt', null, RI.EL[k].short));
      dl.appendChild(mk('dd', null, txt));
    });
    box.appendChild(dl);
    el.appendChild(box);
  }

  dash.draw('detail', (el) => {
    const S = dash.data('stations'), A = dash.data('annual');
    if (S.status === 'loading') { el.classList.add('dash-skeleton'); return; }
    el.classList.remove('dash-skeleton');
    el.replaceChildren();
    if (S.status !== 'ok') { el.appendChild(mk('p', 'ri-fail', 'Failed to load')); return; }
    const tip = mk('div', 'ri-tip');
    const sel = RI.state.sel || '';
    const s = S.data.find((r) => r.id === sel) || S.data.find((r) => r.id === 'USW00014765') || S.data[0];
    const where = 'id=' + RI.enc(s.id);
    const f = (tag, cls, text, field) => mark(mk(tag, cls, text), 'stations', field, where);
    el.appendChild(f('h3', 'ri-detail-title', s.name, 'name'));
    const sub = mk('p', 'ri-detail-sub');
    sub.appendChild(f('span', null, RI.NET_LABEL[s.network] || s.network, 'network'));
    sub.appendChild(document.createTextNode(' · '));
    sub.appendChild(f('span', null, s.id, 'id'));
    el.appendChild(sub);

    const badges = mk('div', 'ri-badges');
    const st = s.status === 'Active' ? ['is-ok', 'Active'] : RI.listed(s) ? ['is-warn', 'Out of service'] : ['is-muted', 'Discontinued'];
    badges.appendChild(f('span', 'ri-badge ' + st[0], st[1], 'status'));
    if (RI.yes(s.ushcn)) badges.appendChild(f('span', 'ri-badge', 'USHCN', 'ushcn'));
    if (!RI.yes(s.in_ri)) badges.appendChild(f('span', 'ri-badge is-muted', s.state, 'state'));
    el.appendChild(badges);

    const dl = mk('dl', 'ri-dl');
    const row = (k, parts) => {
      dl.appendChild(mk('dt', null, k));
      const dd = mk('dd');
      parts.forEach((p) => (typeof p === 'string' ? dd.appendChild(document.createTextNode(p)) : dd.appendChild(p)));
      dl.appendChild(dd);
    };
    if (RI.yes(s.in_ri)) row('Town', [f('span', null, s.town, 'town')]);
    else row('Distance from RI', [f('span', null, d3.format('.1f')(s.dist_ri_km * RI.KM_MI), 'dist_ri_km'), ' mi']);
    row('Elevation', s.elev_ft === null ? ['n/a'] : [f('span', null, String(s.elev_ft), 'elev_ft'), ' ft']);
    row('Location', [f('span', null, d3.format('.4f')(s.lat), 'lat'), ', ', f('span', null, d3.format('.4f')(s.lon), 'lon')]);
    row('Data', [f('span', null, s.elements, 'elements')]);
    row('Record', [f('span', null, String(s.first_year), 'first_year'), '–', f('span', null, String(s.last_year), 'last_year')]);
    row('Last report', [f('span', null, RI.fmtDate(s.last_date), 'last_date')]);
    const cov = [];
    if (s.prcp_first_year) cov.push('precip ', f('span', null, String(s.prcp_cov_365), 'prcp_cov_365'), '%');
    if (s.temp_first_year && +s.temp_last_year >= 2025) cov.push(cov.length ? ', temp ' : 'temp ', f('span', null, String(s.temp_cov_365), 'temp_cov_365'), '%');
    if (cov.length) row('Days with data, last 365', cov);
    if (s.status === 'Active' && s.prcp_first_year) {
      if (RI.num(s.prcp_30d_in) !== null) row('Precipitation, last 30 days', [f('span', null, d3.format('.2f')(s.prcp_30d_in), 'prcp_30d_in'), ' in']);
      else row('Precipitation, last 30 days', ['n/a (', f('span', null, String(s.prcp_30d_days), 'prcp_30d_days'), ' of 30 days reported)']);
    }
    if (s.status === 'Active' && RI.num(s.gap_days) >= 7) {
      row('Longest gap, last 2 years', [f('span', null, String(s.gap_days), 'gap_days'), ` days (${RI.fmtDate(s.gap_from)} – ${RI.fmtDate(s.gap_to)})`]);
    }
    el.appendChild(dl);

    const links = mk('p', 'ri-links');
    const a1 = mk('a', 'ri-link', 'NCEI station page');
    a1.href = s.cdo_url; a1.rel = 'noopener'; a1.target = '_blank';
    const a2 = mk('a', 'ri-link', 'Daily data (CSV)');
    a2.href = s.csv_url; a2.rel = 'noopener'; a2.target = '_blank';
    links.appendChild(a1); links.appendChild(document.createTextNode(' · ')); links.appendChild(a2);
    el.appendChild(links);

    if (RI.yes(s.in_ri)) {
      latestBlock(el, s);
      const rec = RI.monthly(s.id);
      if (rec.status === 'ok') {
        // Monthly Station Data sits above the map on the full page, or in another frame on a page that embeds
        // both; with neither, the button opens the full page
        const where = RI.where('station-data');
        const go = mk('a', 'ri-btn', 'Monthly Station Data ' + (where === 'here' ? '↑' : where ? RI.arrow('station-data') : '↗'));
        go.href = RI.fullPage('station-data', s.id);
        if (!where) { go.target = '_blank'; go.rel = 'noopener'; }
        else go.addEventListener('click', (e) => { e.preventDefault(); RI.goTo('station-data', s.id); });
        el.appendChild(mk('div', 'ri-go')).appendChild(go);
      }
    }

    if (RI.yes(s.in_ri) && A.status === 'ok') {
      const rows = A.data.filter((r) => r.id === s.id).map((r) => ({
        year: +r.year, p: RI.num(r.prcp_pct) || 0, t: RI.num(r.temp_pct) || 0, pd: +r.prcp_days, td: +r.temp_days, days: +r.days,
      }));
      if (rows.length) {
        const box = mk('div', 'ri-detail-charts');
        box.setAttribute('data-source', 'annual');
        el.appendChild(box);
        box.appendChild(mk('div', 'ri-mini-cap', 'Share of days with data, by year'));
        const sh = mk('div');
        box.appendChild(sh);
        strip(sh, rows, rows.some((r) => r.td > 0), tip);
      }
    }
    el.appendChild(tip);
  });
})();
