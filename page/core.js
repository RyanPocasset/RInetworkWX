// Shared helpers, calculations and control listeners for the RI station network page.
(function () {
  const RI = (window.RI = window.RI || {});
  RI.state = RI.state || { sel: 'USW00014765', sortKey: 'name', sortDir: 1 };

  RI.yes = (v) => v === true || v === 'true' || v === 1 || v === '1';
  RI.num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(+v) ? null : +v);
  const parse = d3.utcParse('%Y-%m-%d');
  RI.fmtDate = (s) => {
    const d = s ? parse(String(s).slice(0, 10)) : null;
    return d ? d3.utcFormat('%b %-d, %Y')(d) : '—';
  };
  RI.fmtMonth = (s) => {
    const d = s ? parse(String(s).slice(0, 10)) : null;
    return d ? d3.utcFormat('%b %Y')(d) : '—';
  };
  RI.fmtNum = (v, digits) => {
    const n = RI.num(v);
    if (n === null) return '—';
    if (digits !== undefined) return d3.format(`,.${digits}f`)(n);
    if (Number.isInteger(n)) return Math.abs(n) >= 10000 ? d3.format(',')(n) : String(n);
    return d3.format(',.1f')(n);
  };

  // data-where values: only %, & and = need encoding
  RI.enc = (v) => String(v).replace(/%/g, '%25').replace(/&/g, '%26').replace(/=/g, '%3D');

  RI.NETS = ['CoCoRaHS', 'COOP', 'Airport', 'USCRN', 'RAWS'];
  RI.NET_LABEL = {
    CoCoRaHS: 'CoCoRaHS volunteer',
    COOP: 'NWS Cooperative Observer (COOP)',
    Airport: 'Airport (ASOS/AWOS, WBAN)',
    USCRN: 'U.S. Climate Reference Network',
    RAWS: 'Fire-weather RAWS',
    Marine: 'NOAA tide station (CO-OPS)',
  };
  RI.netColor = (n) => {
    const i = RI.NETS.indexOf(n);
    return i >= 0 && dash.colors && i < dash.colors.length ? dash.colors[i] : 'var(--cds-chart-muted)';
  };
  RI.SYMBOL = {
    CoCoRaHS: d3.symbolCircle, COOP: d3.symbolSquare, Airport: d3.symbolTriangle,
    USCRN: d3.symbolDiamond, RAWS: d3.symbolCross, Marine: d3.symbolWye,
  };
  RI.SYM_SIZE = { CoCoRaHS: 30, COOP: 72, Airport: 84, USCRN: 84, RAWS: 72, Marine: 70 };

  // Resolve a CSS color (incl. var(--x)) to rgb() inside an element, for canvas and interpolation.
  RI.resolve = (el, css) => {
    const p = document.createElement('span');
    p.style.color = css;
    p.style.display = 'none';
    el.appendChild(p);
    const c = getComputedStyle(p).color;
    p.remove();
    return c;
  };
  // One-hue sequential ramp from the surface toward series color 1 (light or dark theme alike).
  RI.seq = (el) => {
    const i = d3.interpolateLab(RI.resolve(el, 'var(--color-bg)'), RI.resolve(el, dash.colors[0]));
    return (t) => i(0.2 + 0.8 * Math.max(0, Math.min(1, t)));
  };
  RI.ink = (el) => d3.rgb(RI.resolve(el, 'var(--color-fg)'));

  RI.val = (sel, dflt) => {
    const e = document.querySelector(sel);
    return e && e.value !== undefined && e.value !== '' ? e.value : dflt;
  };
  RI.checked = (sel, dflt) => {
    const e = document.querySelector(sel);
    return e ? e.checked : dflt;
  };

  // Tooltip helpers: content is built with textContent only.
  RI.tipShow = (tip, host, x, y, lines) => {
    tip.replaceChildren();
    lines.forEach((l, i) => {
      const d = document.createElement('div');
      if (i === 0) d.className = 'ri-tip-title';
      else if (l && l.muted) d.className = 'ri-tip-muted';
      d.textContent = typeof l === 'string' ? l : l.text;
      tip.appendChild(d);
    });
    tip.style.opacity = '1';
    const w = host.clientWidth, tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = x + 14, top = y + 12;
    if (left + tw > w - 4) left = Math.max(4, x - tw - 14);
    if (top + th > host.clientHeight - 4) top = Math.max(4, y - th - 12);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  };
  RI.tipHide = (tip) => { tip.style.opacity = '0'; };

  RI.select = (id) => {
    RI.state.sel = id;
    dash.draw('detail');
    dash.draw('map');
  };

  // ---------- calculations (readers see these in Sources)
  dash.calc('kpi', {
    title: 'Headline figures',
    description: 'Station counts, coverage shares and record length behind the headline numbers.',
    inputs: ['stations', 'grid', 'elev_hist', 'dem_list'],
    fn: (stations, grid, elev_hist, dem_list) => {
      const yes = (v) => v === true || v === 'true';
      const ri = stations.filter((s) => yes(s.in_ri));
      const active = ri.filter((s) => s.status === 'Active');
      const temp = ri.filter((s) => yes(s.active_temp));
      const land = d3.sum(grid, (g) => +g.land_km2);
      const far = grid.reduce((a, g) => (!a || +g.d_temp_km > +a.d_temp_km ? g : a), null);
      // largest group of active temperature stations within 2 km of one station
      const km = (a, b) => {
        const r = Math.PI / 180;
        const x = (b.lon - a.lon) * r * Math.cos(((+a.lat + +b.lat) / 2) * r), y = (b.lat - a.lat) * r;
        return 6371 * Math.hypot(x, y);
      };
      const cl = temp.map((s) => ({ s, n: temp.filter((t) => km(s, t) <= 2).length })).sort((a, b) => b.n - a.n)[0];
      const longest = active.slice().sort((a, b) => b.record_years - a.record_years)[0] || {};
      return [{
        ri_total: ri.length,
        ri_active: active.length,
        ri_active_prcp: ri.filter((s) => yes(s.active_prcp)).length,
        ri_active_temp: temp.length,
        cocorahs_active: active.filter((s) => s.network === 'CoCoRaHS').length,
        temp_ge200: temp.filter((s) => +s.elev_ft >= 200).length,
        pct_land_ge200: Math.round(100 * d3.sum(elev_hist.filter((b) => +b.lo_ft >= 200), (b) => +b.share)),
        pct_land_gt10_temp: Math.round((100 * d3.sum(grid.filter((g) => +g.d_temp_km > 10), (g) => +g.land_km2)) / land),
        max_gap_km: far ? +far.d_temp_km : null,
        max_gap_town: far ? far.town : null,
        cluster_n: cl ? cl.n : 0,
        cluster_town: cl ? cl.s.town : null,
        longest_name: longest.name || null,
        longest_years: longest.record_years || null,
        longest_from: longest.first_year || null,
        dem_land: dem_list.filter((d) => d.kind === 'Land').length,
        dem_land_in_ghcnd: dem_list.filter((d) => d.kind === 'Land' && d.ghcn_id).length,
        dem_marine: dem_list.filter((d) => d.kind === 'Marine').length,
        unlisted_n: active.filter((s) => s.network !== 'CoCoRaHS' && !yes(s.on_dem_list)).length,
        window_end: ri.length ? ri[0].window_end : null,
        ghcnd_version: ri.length ? ri[0].ghcnd_version : null,
      }];
    },
  });

  dash.calc('rep', {
    title: 'Land closest to each temperature station',
    description: 'Rhode Island land (km² and % of the state) whose nearest active temperature station is each station.',
    inputs: ['grid', 'stations'],
    fn: (grid, stations) => {
      const by = new Map(stations.map((s) => [s.id, s]));
      const land = d3.sum(grid, (g) => +g.land_km2);
      return d3.rollups(grid, (v) => d3.sum(v, (g) => +g.land_km2), (g) => g.temp_id)
        .map(([id, a]) => {
          const s = by.get(id) || {};
          return { id, name: s.name, network: s.network, state: s.state, elev_ft: s.elev_ft,
            area_km2: Math.round(a), share_pct: Math.round((1000 * a) / land) / 10 };
        })
        .sort((a, b) => b.area_km2 - a.area_km2);
    },
  });

  dash.calc('by_year', {
    title: 'Stations reporting each year',
    description: 'Rhode Island stations with at least one day of precipitation or temperature data in each year, by network.',
    inputs: ['annual', 'stations'],
    fn: (annual, stations) => {
      const order = ['CoCoRaHS', 'COOP', 'Airport', 'USCRN', 'RAWS'];
      const net = new Map(stations.map((s) => [s.id, s.network]));
      const out = [];
      for (const [year, rows] of d3.groups(annual, (a) => +a.year)) {
        for (const [network, v] of d3.groups(rows, (a) => net.get(a.id))) {
          out.push({ year, network,
            prcp_stations: v.filter((a) => +a.prcp_days > 0).length,
            temp_stations: v.filter((a) => +a.temp_days > 0).length });
        }
      }
      return out.sort((a, b) => a.year - b.year || order.indexOf(a.network) - order.indexOf(b.network));
    },
  });

  // ---------- controls: listen only
  const on = (sel, ev, fn) => document.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
  on('#bgLayer, #colorBy, #showHist, #showBorder, #showMarine', 'change', () => { dash.draw('map'); dash.draw('legend'); });
  on('#histEl', 'change', () => { dash.draw('byyear'); dash.draw('gantt'); });
  on('#tSearch', 'input', () => dash.draw('stable'));
  on('#tNet, #tStatus', 'change', () => dash.draw('stable'));
  document.querySelectorAll('#station-table thead th[data-field]').forEach((th) => {
    th.tabIndex = 0;
    const sort = () => {
      const k = th.getAttribute('data-field');
      RI.state.sortDir = RI.state.sortKey === k ? -RI.state.sortDir : 1;
      RI.state.sortKey = k;
      document.querySelectorAll('#station-table thead th[data-field]').forEach((h) => h.setAttribute('aria-sort', 'none'));
      th.setAttribute('aria-sort', RI.state.sortDir > 0 ? 'ascending' : 'descending');
      dash.draw('stable');
    };
    th.addEventListener('click', sort);
    th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sort(); } });
  });
})();
