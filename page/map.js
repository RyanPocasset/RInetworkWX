// Station map, its legend and the station detail panel.
(function () {
  const RI = window.RI;
  const BG = {
    gap_temp: { field: 'd_temp_km', label: 'Distance to the nearest active temperature station', unit: 'km', max: 30, ticks: [0, 10, 20, 30] },
    gap_prcp: { field: 'd_prcp_km', label: 'Distance to the nearest active precipitation station', unit: 'km', max: 30, ticks: [0, 10, 20, 30] },
    elev: { field: 'elev_ft', label: 'Elevation', unit: 'ft', max: 800, ticks: [0, 200, 400, 600, 800] },
  };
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
    bg: RI.val('#bgLayer', 'gap_temp'),
    color: RI.val('#colorBy', 'network'),
    hist: RI.checked('#showHist', false),
    border: RI.checked('#showBorder', true),
    marine: RI.checked('#showMarine', true),
  });

  const metricDomain = (rows, key) => {
    if (key === 'cov') return [0, 100];
    const v = rows.map((s) => RI.num(s[CM[key].field])).filter((x) => x !== null);
    if (key === 'record') return [0, d3.max(v) || 1];
    return [d3.min(v) || 0, d3.max(v) || 1];
  };

  function stationList(S, L, o) {
    const out = [];
    for (const s of S) {
      const inri = RI.yes(s.in_ri);
      if (!inri && !o.border) continue;
      if (inri && s.status !== 'Active' && !o.hist) continue;
      out.push({ kind: 'ghcn', id: s.id, net: s.network, lon: +s.lon, lat: +s.lat, s, inri, active: s.status === 'Active' });
    }
    if (o.marine) {
      for (const d of L) {
        if (d.kind === 'Marine' && RI.num(d.lat) !== null) {
          out.push({ kind: 'marine', id: 'coops:' + d.coops_id, net: 'Marine', lon: +d.lon, lat: +d.lat, d, inri: true, active: true });
        }
      }
    }
    const rank = (p) => (p.kind === 'marine' ? 6 : RI.NETS.indexOf(p.net)) + (p.active ? 10 : 0) + (p.inri ? 20 : 0);
    return out.sort((a, b) => rank(a) - rank(b));
  }

  const faded = (p, o) => {
    if (p.kind === 'marine') return o.bg === 'gap_temp' || o.bg === 'gap_prcp';
    if (o.bg === 'gap_temp') return !RI.yes(p.s.active_temp);
    if (o.bg === 'gap_prcp') return !RI.yes(p.s.active_prcp);
    return false;
  };

  function fillOf(p, o, ramp, dom) {
    if (p.kind === 'marine') return 'var(--color-fg-muted)';
    if (!p.active) return null;
    if (o.color === 'network') return RI.netColor(p.net);
    const v = RI.num(p.s[CM[o.color].field]);
    if (v === null) return null;
    return ramp((v - dom[0]) / (dom[1] - dom[0] || 1));
  }

  function stationLines(p, o) {
    if (p.kind === 'marine') {
      const d = p.d;
      return [d.dem_name, { text: `NOAA CO-OPS ${d.coops_id} · not in GHCN-Daily`, muted: true }, d.parameters, 'On DEM’s list (marine)'];
    }
    const s = p.s;
    const lines = [s.name, { text: `${RI.NET_LABEL[s.network] || s.network} · ${s.id}`, muted: true }];
    const where = RI.yes(s.in_ri) ? s.town : `${s.state}, ${RI.fmtNum(s.dist_ri_km, 1)} km from RI`;
    lines.push(`${where} · ${s.elev_ft === null || s.elev_ft === undefined ? 'elevation n/a' : s.elev_ft + ' ft'}`);
    lines.push(s.status === 'Active' ? `Active · last report ${RI.fmtDate(s.last_date)}` : `Discontinued · data ${s.first_year}–${s.last_year}`);
    if (o.color !== 'network') {
      const c = CM[o.color], v = RI.num(s[c.field]);
      lines.push(`${c.label}: ${v === null ? 'n/a' : RI.fmtNum(v, o.color === 'p30' ? 2 : undefined) + (c.unit === '%' ? '%' : ' ' + c.unit)}`);
    }
    if (RI.yes(s.on_dem_list)) lines.push(`On DEM’s list as “${s.dem_listed}”`);
    lines.push({ text: 'Click for its record', muted: true });
    return lines;
  }

  function cellLines(g, byId) {
    const t = byId.get(g.temp_id), p = byId.get(g.prcp_id);
    return [
      g.town,
      `Elevation ${g.elev_ft === null ? 'n/a' : g.elev_ft + ' ft'}`,
      `Nearest temperature station: ${t ? t.name : g.temp_id}, ${RI.fmtNum(g.d_temp_km, 1)} km`,
      `Nearest precipitation station: ${p ? p.name : g.prcp_id}, ${RI.fmtNum(g.d_prcp_km, 1)} km`,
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
      const S = dash.data('stations'), G = dash.data('grid'), B = dash.data('basemap'), L = dash.data('dem_list');
      const all = [S, G, B, L];
      if (all.some((d) => d.status === 'loading')) { el.classList.add('dash-skeleton'); return; }
      el.classList.remove('dash-skeleton');
      const o = opts();
      const w = Math.max(280, el.clientWidth);
      const h = Math.round(Math.max(380, Math.min(w * 1.12, 780)));
      el.style.height = h + 'px';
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
        const p0 = proj([rel.west, rel.north]), p1 = proj([rel.east, rel.south]);
        b.append('image').attr('href', rel.url).attr('x', p0[0]).attr('y', p0[1])
          .attr('width', p1[0] - p0[0]).attr('height', p1[1] - p0[1])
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
          const v = RI.num(g[layer.field]);
          if (v === null) continue;
          const a = proj([+g.x0, +g.y0 + dy]), c = proj([+g.x0 + dx, +g.y0]);
          const x0 = snap(a[0]), y0 = snap(a[1]);
          ctx.fillStyle = `rgba(${ink.r},${ink.g},${ink.b},${alpha(v / layer.max).toFixed(3)})`;
          ctx.fillRect(x0, y0, snap(c[0]) - x0, snap(c[1]) - y0);
        }
        ctx.restore();
      }

      // top: boundaries and labels
      const t = m.top;
      t.attr('aria-label', 'Map of Rhode Island GHCN-Daily stations by network, with shading for ' + (layer ? layer.label.toLowerCase() : 'terrain'));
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
      const pts = stationList(S.data, L.data, o);
      const dom = o.color !== 'network' ? metricDomain(pts.filter((p) => p.kind === 'ghcn' && p.active).map((p) => p.s), o.color) : null;
      const ramp = o.color !== 'network' ? RI.seq(el) : null;
      pts.forEach((p) => { const xy = proj([p.lon, p.lat]); p.x = xy[0]; p.y = xy[1]; p.fill = fillOf(p, o, ramp, dom); p.fade = faded(p, o); });
      const vis = pts.filter((p) => p.x >= -6 && p.x <= w + 6 && p.y >= -6 && p.y <= h + 6);
      const gS = t.append('g').attr('class', 'ri-stations');
      gS.selectAll('circle').data(vis.filter((p) => p.kind === 'ghcn' && RI.yes(p.s.on_dem_list))).join('circle')
        .attr('class', 'ri-demring').attr('cx', (p) => p.x).attr('cy', (p) => p.y).attr('r', 8.5)
        .style('opacity', (p) => (p.fade ? 0.3 : 1));
      const sym = (p) => d3.symbol(RI.SYMBOL[p.net] || d3.symbolCircle, RI.SYM_SIZE[p.net] || 50)();
      gS.selectAll('path').data(vis).join('path')
        .attr('class', 'ri-sym')
        .attr('transform', (p) => `translate(${p.x},${p.y})`)
        .attr('d', sym)
        .style('fill', (p) => p.fill || 'var(--color-bg)')
        .style('stroke', (p) => (p.fill ? 'var(--color-bg)' : (o.color === 'network' && p.kind === 'ghcn' ? RI.netColor(p.net) : 'var(--color-fg-muted)')))
        .style('stroke-width', (p) => (p.fill ? 1.2 : 1.4))
        .style('opacity', (p) => (p.fade ? 0.25 : p.inri ? 1 : 0.75));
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
    if (o.marine) item(legendSymbol('Marine', 'var(--color-fg-muted)', 'var(--color-bg)'), 'DEM marine (not in GHCN-D)');
    const ring = document.createElementNS(svgNS, 'svg');
    ring.setAttribute('width', '16'); ring.setAttribute('height', '16'); ring.setAttribute('aria-hidden', 'true');
    const c = document.createElementNS(svgNS, 'circle');
    c.setAttribute('cx', '8'); c.setAttribute('cy', '8'); c.setAttribute('r', '6.5'); c.setAttribute('class', 'ri-demring');
    ring.appendChild(c);
    item(ring, 'On DEM’s list');
    if (o.hist) item(legendSymbol('COOP', 'var(--color-bg)', 'var(--color-fg-muted)'), 'Discontinued (hollow)');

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
    if (o.bg === 'gap_temp' || o.bg === 'gap_prcp') {
      const note = document.createElement('span');
      note.className = 'ri-leg-note';
      note.textContent = o.bg === 'gap_temp' ? 'Faded: stations not measuring temperature' : 'Faded: stations not measuring precipitation';
      scales.appendChild(note);
    }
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
    const ticks = x.domain().filter((yr, i, a) => i === 0 || i === a.length - 1 || (a.length > 12 && yr % every === 0 && yr - a[0] > every / 2 && a[a.length - 1] - yr > every / 2));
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

  function miniLine(host, rows, key, label, unit, digits, tip) {
    const pts = rows.filter((r) => r[key] !== null);
    if (pts.length < 3) return false;
    host.appendChild(mk('div', 'ri-mini-cap', label));
    const W = Math.max(220, host.clientWidth || 300), H = 96, m = { l: 40, r: 8, t: 6, b: 18 };
    const x = d3.scaleLinear().domain(d3.extent(rows, (r) => r.year)).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain(d3.extent(pts, (r) => r[key])).nice(4).range([H - m.b, m.t]);
    const svg = d3.select(host).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', label);
    svg.append('g').attr('class', 'ri-grid').selectAll('line').data(y.ticks(3)).join('line')
      .attr('x1', m.l).attr('x2', W - m.r).attr('y1', y).attr('y2', y);
    svg.append('g').attr('class', 'ri-axis').selectAll('text').data(y.ticks(3)).join('text')
      .attr('x', m.l - 6).attr('y', y).attr('dy', '0.35em').attr('text-anchor', 'end').text((v) => d3.format(digits ? '.1f' : 'd')(v));
    const xt = x.ticks(Math.max(2, Math.floor(W / 90))).filter((v) => Number.isInteger(v));
    svg.append('g').attr('class', 'ri-axis').selectAll('text').data(xt).join('text')
      .attr('x', x).attr('y', H - 4).attr('text-anchor', 'middle').text((v) => v);
    const line = d3.line().defined((r) => r[key] !== null).x((r) => x(r.year)).y((r) => y(r[key]));
    const full = d3.range(d3.min(rows, (r) => r.year), d3.max(rows, (r) => r.year) + 1).map((yr) => rows.find((r) => r.year === yr) || { year: yr, [key]: null });
    svg.append('path').attr('class', 'ri-line').attr('d', line(full)).style('stroke', dash.colors[0]);
    const lone = full.filter((r, i) => r[key] !== null && (i === 0 || full[i - 1][key] === null) && (i === full.length - 1 || full[i + 1][key] === null));
    svg.append('g').selectAll('circle').data(lone).join('circle').attr('cx', (r) => x(r.year)).attr('cy', (r) => y(r[key])).attr('r', 2.5).style('fill', dash.colors[0]);
    const dot = svg.append('circle').attr('class', 'ri-hover-dot').attr('r', 4).style('fill', dash.colors[0]).style('opacity', 0);
    svg.append('rect').attr('class', 'ri-hit').attr('x', m.l).attr('width', W - m.l - m.r).attr('height', H)
      .on('pointermove', (ev) => {
        const [mx] = d3.pointer(ev, svg.node());
        const yr = Math.round(x.invert(mx));
        const r = pts.reduce((a, q) => (Math.abs(q.year - yr) < Math.abs(a.year - yr) ? q : a), pts[0]);
        dot.attr('cx', x(r.year)).attr('cy', y(r[key])).style('opacity', 1);
        const [hx, hy] = d3.pointer(ev, tip.parentNode);
        RI.tipShow(tip, tip.parentNode, hx, hy, [String(r.year), `${label}: ${d3.format(digits ? '.1f' : '.2f')(r[key])} ${unit}`]);
      })
      .on('pointerleave', () => { dot.style('opacity', 0); RI.tipHide(tip); });
    return true;
  }

  dash.draw('detail', (el) => {
    const S = dash.data('stations'), A = dash.data('annual'), L = dash.data('dem_list');
    if (S.status === 'loading') { el.classList.add('dash-skeleton'); return; }
    el.classList.remove('dash-skeleton');
    el.replaceChildren();
    if (S.status !== 'ok') { el.appendChild(mk('p', 'ri-fail', 'Failed to load')); return; }
    const tip = mk('div', 'ri-tip');
    const sel = RI.state.sel || '';

    if (sel.startsWith('coops:') && L.status === 'ok') {
      const d = L.data.find((r) => 'coops:' + r.coops_id === sel);
      if (d) {
        const where = 'dem_name=' + RI.enc(d.dem_name);
        el.appendChild(mark(mk('h3', 'ri-detail-title', d.dem_name), 'dem_list', 'dem_name', where));
        el.appendChild(mk('p', 'ri-detail-sub', 'NOAA CO-OPS tide station · ' + d.coops_id));
        const dl = mk('dl', 'ri-dl');
        const add = (k, v, f) => { dl.appendChild(mk('dt', null, k)); dl.appendChild(f ? mark(mk('dd', null, v), 'dem_list', f, where) : mk('dd', null, v)); };
        add('Location', d.location, 'location');
        add('Established', String(d.dem_est), 'dem_est');
        add('Measures', d.parameters, 'parameters');
        add('GHCN-Daily', d.note, 'note');
        el.appendChild(dl);
        const a = mk('a', 'ri-link', 'Station page on NOAA Tides & Currents');
        a.href = d.url; a.rel = 'noopener'; a.target = '_blank';
        el.appendChild(a);
        el.appendChild(tip);
        return;
      }
    }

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
    badges.appendChild(f('span', 'ri-badge ' + (s.status === 'Active' ? 'is-ok' : 'is-muted'), s.status === 'Active' ? 'Active' : 'Discontinued', 'status'));
    if (RI.yes(s.ushcn)) badges.appendChild(f('span', 'ri-badge', 'USHCN', 'ushcn'));
    if (RI.yes(s.on_dem_list)) badges.appendChild(f('span', 'ri-badge', 'On DEM’s list', 'on_dem_list'));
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
    else row('Distance from RI', [f('span', null, String(s.dist_ri_km), 'dist_ri_km'), ' km']);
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
    if (RI.yes(s.on_dem_list)) row('DEM listing', [f('span', null, s.dem_listed, 'dem_listed')]);
    el.appendChild(dl);

    const links = mk('p', 'ri-links');
    const a1 = mk('a', 'ri-link', 'NCEI station page');
    a1.href = s.cdo_url; a1.rel = 'noopener'; a1.target = '_blank';
    const a2 = mk('a', 'ri-link', 'Daily data (CSV)');
    a2.href = s.csv_url; a2.rel = 'noopener'; a2.target = '_blank';
    links.appendChild(a1); links.appendChild(document.createTextNode(' · ')); links.appendChild(a2);
    el.appendChild(links);

    if (RI.yes(s.in_ri) && A.status === 'ok') {
      const rows = A.data.filter((r) => r.id === s.id).map((r) => ({
        year: +r.year, p: RI.num(r.prcp_pct) || 0, t: RI.num(r.temp_pct) || 0, pd: +r.prcp_days, td: +r.temp_days, days: +r.days,
        pin: RI.num(r.prcp_in), tf: RI.num(r.tavg_f),
      }));
      if (rows.length) {
        const box = mk('div', 'ri-detail-charts');
        box.setAttribute('data-source', 'annual');
        el.appendChild(box);
        box.appendChild(mk('div', 'ri-mini-cap', 'Share of days with data, by year'));
        const sh = mk('div');
        box.appendChild(sh);
        strip(sh, rows, rows.some((r) => r.td > 0), tip);
        const c1 = mk('div'), c2 = mk('div');
        box.appendChild(c1); box.appendChild(c2);
        miniLine(c1, rows, 'tf', 'Annual mean temperature', '°F', 1, tip);
        miniLine(c2, rows, 'pin', 'Annual precipitation', 'in', 0, tip);
        box.appendChild(mk('p', 'ri-cap', 'Annual values only for years with at least 95% of days reported. Raw station data, not adjusted for station moves or instrument changes.'));
      }
    }
    el.appendChild(tip);
  });
})();
