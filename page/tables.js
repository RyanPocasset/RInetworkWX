// Headline numbers and tables.
(function () {
  const RI = window.RI;
  const DASH = '—';

  // Any element with data-draw='kpi' shows one field of the one-row calculation named in its data-source.
  dash.draw('kpi', (el) => {
    const K = dash.data(el.getAttribute('data-source') || 'kpi');
    const f = el.getAttribute('data-field');
    if (!K || K.status === 'loading') { el.textContent = DASH; el.classList.add('dash-skeleton'); return; }
    el.classList.remove('dash-skeleton');
    if (K.status !== 'ok' || !Array.isArray(K.data) || !K.data.length) { el.textContent = DASH; return; }
    const v = K.data[0][f];
    if (v === null || v === undefined) el.textContent = DASH;
    else if (f === 'window_end') el.textContent = RI.fmtDate(v);
    else el.textContent = typeof v === 'number' ? RI.fmtNum(v) : String(v);
  });

  const td = (text, cls) => {
    const c = document.createElement('td');
    if (cls) c.className = cls;
    c.textContent = text === null || text === undefined || text === '' ? DASH : String(text);
    return c;
  };
  const pct = (v) => (RI.num(v) === null ? DASH : `${RI.num(v)}%`);
  const linkTd = (text, href) => {
    const c = document.createElement('td');
    if (href) {
      const a = document.createElement('a');
      a.href = href; a.rel = 'noopener'; a.target = '_blank'; a.textContent = text;
      c.appendChild(a);
    } else c.textContent = text;
    return c;
  };
  const status = (tb, D, cols) => {
    if (D.status === 'loading') { tb.closest('table') && tb.closest('table').classList.add('dash-skeleton'); return false; }
    if (tb.closest('table')) tb.closest('table').classList.remove('dash-skeleton');
    if (D.status !== 'ok') {
      const tr = document.createElement('tr');
      const c = td('Failed to load', 'ri-fail');
      c.colSpan = cols;
      tr.appendChild(c);
      tb.appendChild(tr);
      return false;
    }
    return true;
  };

  // DEM's official list
  dash.draw('demtable', (tb) => {
    const D = dash.data('dem_list');
    tb.replaceChildren();
    if (!status(tb, D, 10)) return;
    D.data.slice().sort((a, b) => a.order - b.order).forEach((r) => {
      const tr = document.createElement('tr');
      if (r.kind === 'Marine') tr.className = 'is-muted';
      if (r.ghcn_status === 'No current GHCN-D station') tr.className = 'is-flag';
      tr.appendChild(td(r.dem_name));
      tr.appendChild(td(r.kind));
      tr.appendChild(linkTd(r.id_display, r.url));
      tr.appendChild(td(r.ghcn_network));
      tr.appendChild(td(r.dem_est, 'num'));
      tr.appendChild(td(r.ghcn_from, 'num'));
      tr.appendChild(td(r.ghcn_last_report ? RI.fmtDate(r.ghcn_last_report) : null, 'ri-date'));
      tr.appendChild(td(pct(r.prcp_cov_365), 'num'));
      tr.appendChild(td(pct(r.temp_cov_365), 'num'));
      tr.appendChild(td(r.note, 'ri-note'));
      tb.appendChild(tr);
    });
  });

  // Active non-CoCoRaHS stations missing from DEM's list
  dash.draw('unlisted', (tb) => {
    const S = dash.data('stations');
    tb.replaceChildren();
    if (!status(tb, S, 9)) return;
    const rows = S.data.filter((s) => RI.yes(s.in_ri) && s.status === 'Active' && s.network !== 'CoCoRaHS' && !RI.yes(s.on_dem_list))
      .sort((a, b) => a.first_year - b.first_year);
    rows.forEach((s) => {
      const tr = document.createElement('tr');
      tr.tabIndex = 0;
      tr.className = 'is-click';
      tr.appendChild(td(s.name));
      tr.appendChild(td(s.id));
      tr.appendChild(td(s.network));
      tr.appendChild(td(s.town));
      tr.appendChild(td(s.elev_ft, 'num'));
      tr.appendChild(td(s.first_year, 'num'));
      tr.appendChild(td(s.elements));
      tr.appendChild(td(pct(s.cov_365), 'num'));
      tr.appendChild(td(s.gap_days, 'num'));
      const go = () => {
        if (document.querySelector('#map')) { RI.select(s.id); RI.scrollTo('#map'); } else window.open('./?station=' + s.id + '#map', '_blank', 'noopener');
      };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      tb.appendChild(tr);
    });
  });

  // All RI stations, filtered and sorted
  const NUMERIC = new Set(['elev_ft', 'first_year', 'cov_365', 'prcp_30d_in']);
  dash.draw('stable', (tb) => {
    const S = dash.data('stations');
    tb.replaceChildren();
    if (!status(tb, S, 9)) return;
    const qEl = document.querySelector('#tSearch'), nEl = document.querySelector('#tNet'), sEl = document.querySelector('#tStatus');
    const q = qEl ? qEl.value.trim().toLowerCase() : '';
    const net = nEl ? nEl.value : '';
    const st = sEl ? sEl.value : 'Active';
    const k = RI.state.sortKey || 'name', dir = RI.state.sortDir || 1;
    const rows = S.data.filter((s) => RI.yes(s.in_ri))
      .filter((s) => !net || s.network === net)
      .filter((s) => !st || s.status === st)
      .filter((s) => !q || [s.name, s.id, s.town, s.ghcn_name].some((v) => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => {
        let va = a[k], vb = b[k];
        if (NUMERIC.has(k)) {
          va = RI.num(va); vb = RI.num(vb);
          if (va === null && vb === null) return 0;
          if (va === null) return 1;
          if (vb === null) return -1;
          return dir * (va - vb);
        }
        return dir * String(va || '').localeCompare(String(vb || ''));
      });
    if (!rows.length) {
      const tr = document.createElement('tr');
      const c = td('No stations match these filters.');
      c.colSpan = 9;
      tr.appendChild(c);
      tb.appendChild(tr);
      return;
    }
    rows.forEach((s) => {
      const tr = document.createElement('tr');
      tr.tabIndex = 0;
      tr.className = 'is-click' + (s.id === RI.state.sel ? ' is-sel' : '');
      tr.appendChild(td(s.name));
      tr.appendChild(td(s.id));
      tr.appendChild(td(s.network));
      tr.appendChild(td(s.town));
      tr.appendChild(td(s.elev_ft, 'num'));
      tr.appendChild(td(s.first_year, 'num'));
      tr.appendChild(td(RI.fmtDate(s.last_date), 'ri-date'));
      tr.appendChild(td(pct(s.cov_365), 'num'));
      tr.appendChild(td(RI.num(s.prcp_30d_in) === null ? null : d3.format('.2f')(s.prcp_30d_in), 'num'));
      const go = () => {
        if (document.querySelector('#map')) { RI.select(s.id); dash.draw('stable'); RI.scrollTo('#map'); }
        else window.open('./?station=' + s.id + '#station-data', '_blank', 'noopener');
      };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      tb.appendChild(tr);
    });
  });
})();
