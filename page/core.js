// Shared helpers, calculations and control listeners for the RI station network page.
(function () {
  const RI = (window.RI = window.RI || {});
  RI.state = RI.state || { sel: 'USW00014765', sortKey: 'name', sortDir: 1 };
  try {
    const q = new URLSearchParams(window.location.search);
    if (/^[A-Z0-9]{11}$/.test(q.get('station') || '')) RI.state.sel = q.get('station');
  } catch (e) { /* no query string support: keep the default station */ }
  RI.KM_MI = 0.621371; // distances are computed in km and shown in miles
  // stations shown on the map and in the Monthly Station Data list: active, or temporarily out of service
  RI.listed = (s) => !!s && (s.status === 'Active' || s.out_of_service === true || s.out_of_service === 'true');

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

  // ---------- monthly climate values: shared by the station panel and the data viewers (climate.js)
  RI.MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  RI.MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  // sum: annual value is the 12-month total (else the mean); warm: +1 when a higher value reads warm or dry (red),
  // -1 when it reads cool or wet (blue); hi/lo: words for the top and bottom of a ranking.
  RI.EL = {
    tavg: { label: 'Average temperature', short: 'Avg temp', unit: '°F', d: 1, sum: false, warm: 1, hi: 'warmest', lo: 'coldest' },
    tmax: { label: 'Maximum temperature', short: 'Max temp', unit: '°F', d: 1, sum: false, warm: 1, hi: 'warmest', lo: 'coldest' },
    tmin: { label: 'Minimum temperature', short: 'Min temp', unit: '°F', d: 1, sum: false, warm: 1, hi: 'warmest', lo: 'coldest' },
    prcp: { label: 'Precipitation', short: 'Precip', unit: 'in', d: 2, sum: true, warm: -1, hi: 'wettest', lo: 'driest' },
    snow: { label: 'Snowfall', short: 'Snowfall', unit: 'in', d: 1, sum: true, warm: -1, hi: 'snowiest', lo: 'least snowy' },
    hdd: { label: 'Heating degree days', short: 'HDD', unit: 'HDD', d: 0, sum: true, warm: -1, hi: 'highest', lo: 'lowest' },
    cdd: { label: 'Cooling degree days', short: 'CDD', unit: 'CDD', d: 0, sum: true, warm: 1, hi: 'highest', lo: 'lowest' },
  };
  RI.EL_ORDER = ['tavg', 'tmax', 'tmin', 'prcp', 'snow', 'hdd', 'cdd'];
  RI.MISSKEY = { tmax: 'x', tmin: 'n', tavg: 't', hdd: 't', cdd: 't', prcp: 'p', snow: 's' };
  // value with its unit (unit === false leaves the unit off), and a signed departure
  RI.fmtV = (k, v, unit) => (v === null || v === undefined ? '—'
    : d3.format(`,.${RI.EL[k].d}f`)(v) + (unit === false ? '' : ' ' + RI.EL[k].unit));
  RI.fmtDep = (k, v, unit) => {
    if (v === null || v === undefined) return '—';
    const t = d3.format(`+,.${RI.EL[k].d}f`)(v);
    return (Math.abs(v) < 0.5 * Math.pow(10, -RI.EL[k].d) ? t.replace(/^[+−-]/, '±') : t) + (unit === false ? '' : ' ' + RI.EL[k].unit);
  };
  RI.ordinal = (n) => {
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };

  // Station monthly files load on demand from data/monthly/<id>.json (written by build_monthly.py).
  const monthly = new Map();
  RI.monthly = (id) => {
    if (monthly.has(id)) return monthly.get(id);
    const idx = dash.data('monthly_index');
    if (idx.status !== 'ok') return { status: idx.status === 'loading' ? 'loading' : 'none', data: null };
    const rec = { status: 'loading', data: null };
    monthly.set(id, rec);
    if (!idx.data.some((r) => r.id === id)) { rec.status = 'none'; return rec; }
    fetch('data/monthly/' + id + '.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { rec.status = j ? 'ok' : 'error'; rec.data = j; })
      .catch(() => { rec.status = 'error'; })
      .finally(() => { dash.draw('detail'); dash.draw('stdata'); });
    return rec;
  };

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
  // Diverging ramp: t in [-1, 1]; negative toward blue (cool, wet), positive toward red (warm, dry), gray at 0.
  RI.div = (el) => {
    const mid = RI.resolve(el, 'var(--div-mid)');
    const warm = d3.interpolateLab(mid, RI.resolve(el, 'var(--div-warm)'));
    const cool = d3.interpolateLab(mid, RI.resolve(el, 'var(--div-cool)'));
    return (t) => (t >= 0 ? warm(Math.min(1, t)) : cool(Math.min(1, -t)));
  };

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

  // ---------- linked frames
  // On a page that embeds sections in their own iframes (DEM's pages), the frames from this site tell each other
  // which sections they show and keep the selected station in step. A click that scrolls to another section on
  // the full page scrolls to the frame that shows it instead, or opens the full page when no frame does.
  const SECTIONS = ['station-data', 'map', 'coverage', 'history', 'statewide', 'downloads', 'notes'];
  const shown = (id) => { const n = document.getElementById(id); return !!n && n.getClientRects().length > 0; };
  const peers = new Map(); // frame window -> the sections it shows
  const frames = () => {
    try {
      const p = window.parent;
      return !p || p === window ? [] : Array.from({ length: p.length }, (_, i) => p[i]);
    } catch (e) { return []; }
  };
  const send = (w, msg) => {
    try { w.postMessage(Object.assign({ app: 'rinetworkwx' }, msg), window.location.origin); } catch (e) { /* frame gone */ }
  };
  const holder = (section) => { for (const [w, s] of peers) if (s.includes(section)) return w; return null; };
  // where a section is: 'here', the window of the frame that shows it, or null
  RI.where = (section) => (shown(section) ? 'here' : holder(section));
  // the frame showing a section sits above (↑) or below (↓) this one
  RI.arrow = (section) => {
    const f = frames(), w = holder(section);
    return w && f.indexOf(w) < f.indexOf(window) ? '↑' : '↓';
  };
  RI.fullPage = (section, id) => new URL('./?station=' + encodeURIComponent(id) + '#' + section, window.location.href).href;
  // a short note at the foot of the frame; Safari won't let a frame scroll the page to another frame
  let toastTimer = null;
  RI.toast = (text) => {
    let t = document.querySelector('.ri-toast');
    if (!t) { t = document.createElement('div'); t.className = 'ri-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = text;
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-on'), 6000);
  };
  const IN = { 'station-data': 'in Monthly Station Data', map: 'on the Station Map' };
  // show a station in a section: on this page, in the frame that shows that section, or on the full page
  RI.goTo = (section, id) => {
    const w = RI.where(section);
    if (w === 'here') { RI.select(id); RI.scrollTo('#' + section); }
    else if (w) {
      RI.select(id);
      send(w, { t: 'show', id, section });
      const S = dash.data('stations'), s = S.status === 'ok' ? S.data.find((r) => r.id === id) : null;
      const up = RI.arrow(section) === '↑';
      RI.toast(`Showing ${s ? s.name : id} ${IN[section] || ''}, ${up ? 'above ↑' : 'below ↓'}`);
    } else window.open(RI.fullPage(section, id), '_blank', 'noopener');
  };

  RI.select = (id, fromFrame) => {
    RI.state.sel = id;
    dash.draw('detail');
    dash.draw('map');
    dash.draw('stdata');
    if (!fromFrame) peers.forEach((s, w) => send(w, { t: 'select', id }));
  };
  // scroll to a section and keep it there for a few seconds while sections above it redraw (a station's monthly
  // file can arrive mid-scroll), until the reader scrolls or clicks
  let settled = null;
  RI.scrollTo = (sel) => {
    const n = document.querySelector(sel);
    if (!n) return;
    if (settled) settled();
    n.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (!window.ResizeObserver) return;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) { first = false; return; }
      if (Math.abs(n.getBoundingClientRect().top) > 2) n.scrollIntoView({ block: 'start' });
    });
    const evs = ['wheel', 'touchstart', 'keydown', 'mousedown'];
    const stop = () => { ro.disconnect(); evs.forEach((e) => window.removeEventListener(e, stop, true)); clearTimeout(timer); settled = null; };
    const timer = setTimeout(stop, 4000);
    evs.forEach((e) => window.addEventListener(e, stop, true));
    ro.observe(document.body);
    settled = stop;
  };

  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (ev.origin !== window.location.origin || !m || m.app !== 'rinetworkwx' || !ev.source || ev.source === window) return;
    const id = typeof m.id === 'string' && /^[A-Z0-9]{11}$/.test(m.id) ? m.id : null;
    if (m.t === 'hello' || m.t === 'here') {
      const known = peers.has(ev.source);
      peers.set(ev.source, (Array.isArray(m.sections) ? m.sections : []).filter((s) => SECTIONS.includes(s)));
      if (m.t === 'hello') send(ev.source, { t: 'here', sections: SECTIONS.filter(shown) });
      if (!known) dash.draw('detail'); // the station panel's Monthly Station Data button
    } else if (m.t === 'select' && id) {
      if (id !== RI.state.sel) RI.select(id, true);
    } else if (m.t === 'show' && id && SECTIONS.includes(m.section) && shown(m.section)) {
      if (id !== RI.state.sel) RI.select(id, true);
      document.getElementById(m.section).scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
  if (window.parent !== window) {
    // once loaded, introduce this frame to the others on the page; frames that load later introduce themselves
    const hello = () => frames().forEach((w) => { if (w !== window) send(w, { t: 'hello', sections: SECTIONS.filter(shown) }); });
    if (document.readyState === 'complete') hello(); else window.addEventListener('load', hello);
  }

  // ---------- calculations (readers see these in Sources)
  const kmBetween = (a, b) => {
    const r = Math.PI / 180;
    const x = (b.lon - a.lon) * r * Math.cos(((+a.lat + +b.lat) / 2) * r), y = (b.lat - a.lat) * r;
    return 6371 * Math.hypot(x, y);
  };

  dash.calc('kpi', {
    title: 'Headline figures',
    description: 'Station counts, coverage shares and record length behind the headline numbers. Coverage counts active airport, COOP and USCRN stations.',
    inputs: ['stations', 'grid', 'elev_hist'],
    fn: (stations, grid, elev_hist) => {
      const yes = (v) => v === true || v === 'true';
      const ri = stations.filter((s) => yes(s.in_ri));
      const active = ri.filter((s) => s.status === 'Active');
      const core = ri.filter((s) => yes(s.active_core));
      const land = d3.sum(grid, (g) => +g.land_km2);
      const far = grid.reduce((a, g) => (!a || +g.d_core_km > +a.d_core_km ? g : a), null);
      // largest group of active coverage stations within 2 km of one station
      const cl = core.map((s) => ({ s, n: core.filter((t) => kmBetween(s, t) <= 2).length })).sort((a, b) => b.n - a.n)[0];
      const longest = active.slice().sort((a, b) => b.record_years - a.record_years)[0] || {};
      return [{
        ri_total: ri.length,
        ri_active: active.length,
        ri_active_prcp: ri.filter((s) => yes(s.active_prcp)).length,
        ri_active_temp: ri.filter((s) => yes(s.active_temp)).length,
        ri_active_core: core.length,
        core_temp: core.filter((s) => yes(s.active_temp)).length,
        cocorahs_active: active.filter((s) => s.network === 'CoCoRaHS').length,
        core_ge200: core.filter((s) => +s.elev_ft >= 200).length,
        pct_land_ge200: Math.round(100 * d3.sum(elev_hist.filter((b) => +b.lo_ft >= 200), (b) => +b.share)),
        pct_land_gt10_core: Math.round((100 * d3.sum(grid.filter((g) => +g.d_core_km > 10), (g) => +g.land_km2)) / land),
        pct_land_gt5mi_core: Math.round((100 * d3.sum(grid.filter((g) => +g.d_core_km * RI.KM_MI > 5), (g) => +g.land_km2)) / land),
        max_gap_km: far ? +far.d_core_km : null,
        max_gap_mi: far ? Math.round(+far.d_core_km * RI.KM_MI * 10) / 10 : null,
        max_gap_town: far ? far.town : null,
        cluster_n: cl ? cl.n : 0,
        cluster_town: cl ? cl.s.town : null,
        longest_name: longest.name || null,
        longest_years: longest.record_years || null,
        longest_from: longest.first_year || null,
        window_end: ri.length ? ri[0].window_end : null,
        ghcnd_version: ri.length ? ri[0].ghcnd_version : null,
      }];
    },
  });

  dash.calc('demkpi', {
    title: 'DEM list figures',
    description: 'How many stations on DEM’s Weather Stations page are in GHCN-Daily, and active stations missing from it.',
    inputs: ['dem_list', 'stations'],
    fn: (dem_list, stations) => {
      const yes = (v) => v === true || v === 'true';
      return [{
        dem_land: dem_list.filter((d) => d.kind === 'Land').length,
        dem_land_in_ghcnd: dem_list.filter((d) => d.kind === 'Land' && d.ghcn_id).length,
        dem_marine: dem_list.filter((d) => d.kind === 'Marine').length,
        unlisted_n: stations.filter((s) => yes(s.in_ri) && s.status === 'Active' && s.network !== 'CoCoRaHS' && !yes(s.on_dem_list)).length,
        cocorahs_active: stations.filter((s) => yes(s.in_ri) && s.status === 'Active' && s.network === 'CoCoRaHS').length,
      }];
    },
  });

  dash.calc('rep', {
    title: 'Land closest to each station',
    description: 'Rhode Island land (square miles and % of the state) whose nearest active airport, COOP or USCRN station is each station, counting stations across the state line within 30 km.',
    inputs: ['grid', 'stations'],
    fn: (grid, stations) => {
      const by = new Map(stations.map((s) => [s.id, s]));
      const land = d3.sum(grid, (g) => +g.land_km2);
      return d3.rollups(grid, (v) => d3.sum(v, (g) => +g.land_km2), (g) => g.core_id)
        .map(([id, a]) => {
          const s = by.get(id) || {};
          return { id, name: s.name, network: s.network, state: s.state, elev_ft: s.elev_ft, temp: s.active_temp,
            area_km2: Math.round(a), area_mi2: Math.round(a * 0.386102), share_pct: Math.round((1000 * a) / land) / 10 };
        })
        .sort((a, b) => b.area_km2 - a.area_km2);
    },
  });

  // ---------- controls: listen only
  const on = (sel, ev, fn) => document.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
  on('#bgLayer, #colorBy', 'change', () => { dash.draw('map'); dash.draw('legend'); });
  on('#histEl', 'change', () => dash.draw('gantt'));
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
