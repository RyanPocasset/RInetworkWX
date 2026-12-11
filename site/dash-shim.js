/* dash-shim.js — a standalone stand-in for the small part of the Claude dashboard API that the page code
   (page/*.js) uses, so the same page runs on GitHub Pages:
     dash.data(id)   -> {status, data, meta, columns}; datasets load from the URLs in window.DASH_DATASETS
     dash.calc(id, {inputs, fn})  values worked out in the browser from loaded datasets
     dash.draw(name, fn | {mount, update})  fills every [data-draw=name]; dash.draw(name) redraws
     dash.colors     series colors (CSS variables from theme.css)
   Drawings rerun when their element changes width, or height for an element that fills a fixed-height frame
   (CSS --dash-fill: 1; dash.fills(el) tells a drawing so), and when the system color scheme changes. */
(function () {
  'use strict';
  const sources = window.DASH_DATASETS || {};
  const store = {};
  const calcs = {};
  const draws = {};
  const made = new WeakMap();
  const sizes = new WeakMap();
  const fills = (el) => getComputedStyle(el).getPropertyValue('--dash-fill').trim() === '1';
  const observed = new WeakSet();

  const loading = () => ({ status: 'loading', data: [], meta: [], columns: [] });

  function runEl(name, el) {
    const spec = draws[name];
    if (!spec) return;
    try {
      if (typeof spec === 'function') spec(el);
      else {
        if (!made.has(el)) { el.replaceChildren(); made.set(el, spec.mount ? spec.mount(el) : undefined); }
        if (spec.update) spec.update(el, made.get(el));
      }
    } catch (err) {
      console.error('[dash] drawing "' + name + '" failed:', err);
    }
    observe(el);
  }

  function run(name) {
    document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => runEl(name, el));
  }

  function runAll() { Object.keys(draws).forEach(run); }

  const ro = 'ResizeObserver' in window ? new ResizeObserver((entries) => {
    entries.forEach((entry) => {
      const el = entry.target;
      const w = Math.round(entry.contentRect.width), h = Math.round(entry.contentRect.height);
      const last = sizes.get(el);
      sizes.set(el, [w, h]);
      if (last === undefined) return;
      if (Math.abs(w - last[0]) < 1 && !(Math.abs(h - last[1]) >= 1 && fills(el))) return;
      const name = el.getAttribute('data-draw');
      requestAnimationFrame(() => runEl(name, el));
    });
  }) : null;

  function observe(el) {
    if (!ro || observed.has(el)) return;
    observed.add(el);
    ro.observe(el);
  }

  function computeCalcs() {
    Object.keys(calcs).forEach((id) => {
      const c = calcs[id];
      const inputs = (c.inputs || []).map((i) => dash.data(i));
      if (inputs.some((d) => d.status === 'loading')) { c.result = { status: 'loading', data: null }; return; }
      if (inputs.some((d) => d.status !== 'ok')) { c.result = { status: 'error', data: null }; return; }
      try {
        c.result = { status: 'ok', data: c.fn.apply(null, inputs.map((d) => d.data)), meta: [] };
      } catch (err) {
        console.error('[dash] calculation "' + id + '" failed:', err);
        c.result = { status: 'error', data: null, message: String(err) };
      }
    });
  }

  async function load(id, url) {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status + ' ' + res.statusText);
      const j = await res.json();
      const rows = Array.isArray(j) ? j : (j && Array.isArray(j.rows) ? j.rows : null);
      store[id] = rows
        ? { status: 'ok', data: rows, meta: (j && j.meta) || [], columns: rows.length ? Object.keys(rows[0]) : [] }
        : { status: 'ok', data: j, meta: [], columns: [] };
    } catch (err) {
      console.error('[dash] could not load "' + id + '" from ' + url + ':', err);
      store[id] = { status: 'error', data: [], meta: [], columns: [], message: String(err) };
    }
  }

  const dash = {
    colors: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => 'var(--series-' + i + ')'),
    data(id) {
      if (store[id]) return store[id];
      if (calcs[id]) return calcs[id].result || { status: 'loading', data: null };
      if (sources[id]) return loading();
      return { status: 'missing', data: [], meta: [], columns: [] };
    },
    calc(id, spec) { calcs[id] = Object.assign({}, spec); },
    draw(name, spec) {
      if (spec === undefined) { run(name); return; }
      draws[name] = spec;
    },
    fills,
    onData(fn) { try { fn(); } catch (err) { console.error(err); } },
    loader() {}, refresh() {}, params() { return {}; }, setParams() {}, resetParams() {}, setLink() {},
    async boot() {
      runAll();
      await Promise.all(Object.keys(sources).map((id) => load(id, sources[id])));
      computeCalcs();
      runAll();
      document.documentElement.classList.add('dash-ready');
    },
  };

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', runAll);
  }
  window.dash = dash;
})();
