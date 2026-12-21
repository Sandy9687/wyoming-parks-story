/* Wyoming's parks and public lands: scrolling story map + visitation dashboard.
   Data files in data/ are built by build_data.ipynb from NPS and USGS PAD-US sources. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return Math.round(n).toLocaleString(); };
  var mil = function (n) { return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + ' million'; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var C = { nps: '#3B7D3B', state: '#D9662F', teal: '#116E7C', ink: '#152531', dim: '#48606E', faint: '#7C93A0', line: '#C3DCEA' };
  var SERIES = { YELL: '#116E7C', GRTE: '#D9662F', JODR: '#A9790A' };   // fixed order, three series

  // ---------- map ----------
  var map = L.map('map', { zoomSnap: 0.25, scrollWheelZoom: false, zoomControl: true });
  map.attributionControl.setPrefix(false);
  L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSShadedReliefOnly/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Relief: USGS The National Map · Data: NPS, USGS PAD-US', maxZoom: 13, opacity: 0.6
  }).addTo(map);
  var WY = [[40.99, -111.06], [45.01, -104.05]];
  map.fitBounds(WY);
  fetch('../../explorer/data/wy-counties.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (g) {
    if (g) L.geoJSON(g, { interactive: false, style: { color: C.faint, weight: 0.7, fill: false } }).addTo(map);
  }).catch(function () {});

  var npsLayer = L.layerGroup(), stateLayer = L.layerGroup(), npsByCode = {}, stateFeatures = [];

  function legend(items) {
    $('map-legend').innerHTML = items.map(function (i) { return '<div><i style="background:' + i[0] + '"></i>' + esc(i[1]) + '</div>'; }).join('');
    $('map-legend').style.display = items.length ? 'block' : 'none';
  }

  // ---------- small SVG chart helpers ----------
  function hbars(el, rows, opts) {
    var W = 460, rowH = 26, lab = opts.labelW || 170, H = rows.length * rowH + 6, max = Math.max.apply(null, rows.map(function (r) { return r.v; }));
    var svg = rows.map(function (r, i) {
      var w = (W - lab - 90) * r.v / max, y = i * rowH + 3;
      return '<text x="' + (lab - 8) + '" y="' + (y + 15) + '" text-anchor="end" font-size="12" fill="' + C.ink + '">' + esc(r.label) + '</text>' +
        '<rect x="' + lab + '" y="' + (y + 4) + '" width="' + Math.max(w, 1) + '" height="14" rx="2" fill="' + (r.color || opts.color) + '"/>' +
        '<text x="' + (lab + w + 6) + '" y="' + (y + 15) + '" font-size="11.5" fill="' + C.dim + '">' + esc(r.text) + '</text>';
    }).join('');
    el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img">' + svg + '</svg>';
  }

  function lines(el, series, opts) {
    var W = opts.w || 460, H = opts.h || 220, m = { t: 12, r: 96, b: 24, l: 46 };
    var xs = [], ys = [0];
    series.forEach(function (s) { s.pts.forEach(function (p) { xs.push(p[0]); ys.push(p[1]); }); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y1 = Math.max.apply(null, ys) * 1.08;
    var sx = function (x) { return m.l + (x - x0) / (x1 - x0) * (W - m.l - m.r); };
    var sy = function (y) { return H - m.b - y / y1 * (H - m.t - m.b); };
    var grid = [0, .5, 1].map(function (k) {
      return '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + sy(y1 * k) + '" y2="' + sy(y1 * k) + '" stroke="' + C.line + '" stroke-width=".6"/>' +
        '<text x="' + (m.l - 6) + '" y="' + (sy(y1 * k) + 4) + '" text-anchor="end" font-size="10.5" fill="' + C.dim + '">' + (k === 0 ? '0' : y1 * k >= 1e6 ? (y1 * k / 1e6).toFixed(1) + 'M' : fmt(y1 * k / 1e3) + 'k') + '</text>';
    }).join('');
    var xt = [x0, Math.round((x0 + x1) / 2), x1].map(function (x) {
      return '<text x="' + sx(x) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="10.5" fill="' + C.dim + '">' + x + '</text>';
    }).join('');
    var paths = series.map(function (s) {
      var last = s.pts[s.pts.length - 1];
      return '<path d="M' + s.pts.map(function (p) { return sx(p[0]).toFixed(1) + ',' + sy(p[1]).toFixed(1); }).join('L') + '" fill="none" stroke="' + s.color + '" stroke-width="2"/>' +
        (opts.endLabels ? '<text x="' + (sx(last[0]) + 6) + '" y="' + (sy(last[1]) + 4) + '" font-size="11" fill="' + C.ink + '">' + esc(s.name) + '</text>' : '');
    }).join('');
    el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img">' + grid + xt + paths +
      '<line class="hl" y1="' + m.t + '" y2="' + (H - m.b) + '" stroke="' + C.ink + '" stroke-width=".8" visibility="hidden"/>' +
      '<rect class="hit" x="' + m.l + '" y="0" width="' + (W - m.l - m.r) + '" height="' + H + '" fill="transparent"/></svg><div class="readout">Hover over the chart for values.</div>';
    var svg = el.querySelector('svg'), hl = el.querySelector('.hl'), ro = el.querySelector('.readout');
    el.querySelector('.hit').addEventListener('mousemove', function (e) {
      var pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      var x = Math.round(x0 + (pt.matrixTransform(svg.getScreenCTM().inverse()).x - m.l) / (W - m.l - m.r) * (x1 - x0));
      x = Math.max(x0, Math.min(x1, x));
      hl.setAttribute('x1', sx(x)); hl.setAttribute('x2', sx(x)); hl.setAttribute('visibility', 'visible');
      ro.textContent = x + ': ' + series.map(function (s) { var p = s.pts.filter(function (q) { return q[0] === x; })[0]; return s.name + ' ' + (p ? fmt(p[1]) : 'n/a'); }).join('  ·  ');
    });
    el.querySelector('.hit').addEventListener('mouseleave', function () { hl.setAttribute('visibility', 'hidden'); });
  }

  function vbars(el, vals, labels, color) {
    var W = 460, H = 200, m = { t: 14, r: 6, b: 22, l: 44 }, max = Math.max.apply(null, vals) * 1.1, bw = (W - m.l - m.r) / vals.length;
    var sy = function (y) { return H - m.b - y / max * (H - m.t - m.b); };
    var grid = [0, .5, 1].map(function (k) {
      return '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + sy(max * k) + '" y2="' + sy(max * k) + '" stroke="' + C.line + '" stroke-width=".6"/>' +
        '<text x="' + (m.l - 6) + '" y="' + (sy(max * k) + 4) + '" text-anchor="end" font-size="10.5" fill="' + C.dim + '">' + (k === 0 ? '0' : max * k >= 1e6 ? (max * k / 1e6).toFixed(1) + 'M' : fmt(max * k / 1e3) + 'k') + '</text>';
    }).join('');
    var bars = vals.map(function (v, i) {
      var x = m.l + i * bw + 3, y = sy(v);
      return '<rect x="' + x + '" y="' + y + '" width="' + (bw - 6) + '" height="' + (H - m.b - y) + '" rx="2" fill="' + color + '"><title>' + labels[i] + ': ' + fmt(v) + '</title></rect>' +
        '<text x="' + (x + (bw - 6) / 2) + '" y="' + (H - 7) + '" text-anchor="middle" font-size="10.5" fill="' + C.dim + '">' + labels[i] + '</text>';
    }).join('');
    el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img">' + grid + bars + '</svg>';
  }

  // ---------- data ----------
  // On a web server the four data files are fetched. When the page is opened straight from disk (file:///),
  // browsers block fetch, so the same data bundled in data/story_data.js (window.PARKS_DATA) is used instead.
  Promise.all(['land_managers.json', 'nps_units.geojson', 'nps_visitation.json', 'state_parks.geojson'].map(function (f) {
    return fetch('data/' + f).then(function (r) { if (!r.ok) throw new Error(f); return r.json(); });
  })).catch(function (e) {
    if (window.PARKS_DATA) return window.PARKS_DATA;
    throw e;
  }).then(function (d) { build(d[0], d[1], d[2], d[3]); }).catch(function (e) {
    document.querySelector('.story-steps').insertAdjacentHTML('afterbegin', '<p class="step-note">Data could not be loaded (' + esc(e.message) + ').</p>');
  });

  function annual(vis, code) {
    var by = {};
    vis.units[code].monthly.forEach(function (r) { by[r[0]] = (by[r[0]] || 0) + r[2]; });
    return Object.keys(by).map(Number).sort().map(function (y) { return [y, by[y]]; });
  }

  function build(lm, nps, vis, st) {
    var LAST = vis.last_complete_year;
    // --- step 1
    var fed = lm.by_manager_type.filter(function (d) { return d.code === 'FED'; })[0];
    var stat = lm.by_manager_type.filter(function (d) { return d.code === 'STAT'; })[0];
    $('t-fed-pct').textContent = Math.round(fed.pct_of_wyoming) + '%';
    $('t-fed-ac').textContent = mil(fed.acres);
    $('t-stat-pct').textContent = stat.pct_of_wyoming + '%';
    var mgrRows = lm.federal_by_agency.map(function (d) { return { label: d.name, v: d.acres, text: d.pct_of_wyoming + '%', color: C.teal }; });
    mgrRows.push({ label: 'State of Wyoming', v: stat.acres, text: stat.pct_of_wyoming + '%', color: C.state });
    hbars($('chart-managers'), mgrRows, { labelW: 190 });

    // --- NPS layer and step 2
    var npsAc = 0;
    L.geoJSON(nps, {
      style: { color: '#2C5E2C', weight: 1, fillColor: C.nps, fillOpacity: 0.45 },
      onEachFeature: function (f, l) {
        npsByCode[f.properties.UNIT_CODE] = l;
        npsAc += f.properties.acres_in_wy;
        l.bindTooltip('<b>' + esc(f.properties.UNIT_NAME) + '</b><br>' + fmt(f.properties.acres_total) + ' acres');
      }
    }).eachLayer(function (l) { l.addTo(npsLayer); });
    // tiny units get a marker so they are visible at state scale
    nps.features.forEach(function (f) {
      if (f.properties.acres_total < 20000) {
        var c = npsByCode[f.properties.UNIT_CODE].getBounds().getCenter();
        L.circleMarker(c, { radius: 6, color: '#fff', weight: 1.5, fillColor: C.nps, fillOpacity: 1 })
          .bindTooltip(esc(f.properties.UNIT_NAME)).addTo(npsLayer);
      }
    });
    $('t-nps-ac').textContent = mil(npsAc);
    var units = nps.features.map(function (f) { return f.properties; }).sort(function (a, b) { return b.acres_total - a.acres_total; });
    $('list-nps').innerHTML = units.map(function (u) {
      return '<button data-code="' + u.UNIT_CODE + '"><span>' + esc(u.UNIT_NAME) + '</span><span>' + fmt(u.acres_total) + ' ac</span></button>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('#list-nps button'), function (b) {
      b.addEventListener('click', function () { map.flyToBounds(npsByCode[b.dataset.code].getBounds(), { padding: [30, 30], maxZoom: 11 }); });
    });

    // --- step 3: visits
    var SHORT = { YELL: 'Yellowstone', GRTE: 'Grand Teton', JODR: 'Rockefeller Pkwy' };
    var big = ['YELL', 'GRTE', 'JODR'].map(function (c) { return { code: c, name: SHORT[c], color: SERIES[c], pts: annual(vis, c) }; });
    lines($('chart-visits'), big, { endLabels: true, w: 460, h: 220 });
    var y = annual(vis, 'YELL'), g = annual(vis, 'GRTE');
    var lastY = y[y.length - 1][1], lastG = g[g.length - 1][1];
    var y2000 = y.filter(function (p) { return p[0] === vis.first_year; })[0][1];
    var g2000 = g.filter(function (p) { return p[0] === vis.first_year; })[0][1];
    var peakY = y.reduce(function (a, b) { return b[1] > a[1] ? b : a; });
    $('t-big2').innerHTML = 'In ' + LAST + ', Yellowstone counted <b>' + mil(lastY) + '</b> recreation visits and Grand Teton <b>' + mil(lastG) + '</b>. ' +
      'Since ' + vis.first_year + ', Yellowstone visits are up ' + Math.round((lastY / y2000 - 1) * 100) + '% and Grand Teton visits ' + Math.round((lastG / g2000 - 1) * 100) + '%. ' +
      'Yellowstone\'s busiest year in this record was ' + peakY[0] + ' (' + mil(peakY[1]) + ').';

    // --- step 4: seasonality (last 5 complete years)
    var months = new Array(12).fill(0), yrs = {};
    vis.units.YELL.monthly.forEach(function (r) { if (r[0] > LAST - 5) { months[r[1] - 1] += r[2]; yrs[r[0]] = 1; } });
    var nY = Object.keys(yrs).length;
    months = months.map(function (v) { return v / nY; });
    vbars($('chart-season'), months, MONTHS.map(function (m) { return m[0]; }), C.teal);
    var tot = months.reduce(function (a, b) { return a + b; }, 0), jja = months[5] + months[6] + months[7], dec = months[11];
    $('t-season').innerHTML = 'Over ' + (LAST - 4) + ' to ' + LAST + ', <b>' + Math.round(jja / tot * 100) + '%</b> of Yellowstone\'s visits came in June, July and August. ' +
      'July alone averaged ' + mil(months[6]) + ' visits, about ' + Math.round(months[6] / dec) + ' times as many as December.';

    // --- step 5: small units
    var smallCodes = units.map(function (u) { return u.UNIT_CODE; }).filter(function (c) { return ['YELL', 'GRTE', 'JODR'].indexOf(c) < 0; });
    var small = smallCodes.map(function (c) { var a = annual(vis, c); return { code: c, name: vis.units[c].name, v: a[a.length - 1][1] }; }).sort(function (a, b) { return b.v - a.v; });
    hbars($('chart-small'), small.map(function (s) { return { label: s.name.replace(' National Monument', ' NM').replace(' National Historic Site', ' NHS').replace(' National Recreation Area', ' NRA').replace(' NM', ' NM'), v: s.v, text: fmt(s.v), color: C.nps }; }), { labelW: 170 });
    $('t-small').innerHTML = 'Away from the northwest, visits drop fast. Devils Tower, the first national monument, drew <b>' + fmt(small.filter(function (s) { return s.code === 'DETO'; })[0].v) + '</b> visits in ' + LAST +
      ', while Fossil Butte, with its fossil fish beds, had about ' + fmt(small.filter(function (s) { return s.code === 'FOBU'; })[0].v) + '. Bighorn Canyon\'s count covers the whole recreation area, most of which lies in Montana.';

    // --- state parks
    var kindColor = { 'State park': C.state, 'State historic site': '#A9790A', 'State recreation area': '#E9A04F', 'Other state site': '#A9790A' };
    L.geoJSON(st, {
      style: function (f) { return { color: kindColor[f.properties.kind], weight: 1, fillColor: kindColor[f.properties.kind], fillOpacity: 0.55 }; },
      onEachFeature: function (f, l) {
        stateFeatures.push({ p: f.properties, l: l });
        l.bindTooltip('<b>' + esc(f.properties.name) + '</b><br>' + esc(f.properties.kind) + ' · ' + fmt(f.properties.acres) + ' acres');
      }
    }).eachLayer(function (l) { l.addTo(stateLayer); });
    stateFeatures.forEach(function (s) {
      var c = s.l.getBounds().getCenter();
      L.circleMarker(c, { radius: 4.5, color: '#fff', weight: 1.2, fillColor: kindColor[s.p.kind], fillOpacity: 1 })
        .bindTooltip('<b>' + esc(s.p.name) + '</b><br>' + esc(s.p.kind)).addTo(stateLayer);
    });
    var totSt = st.features.reduce(function (a, f) { return a + f.properties.acres; }, 0);
    var top = st.features.map(function (f) { return f.properties; }).sort(function (a, b) { return b.acres - a.acres; });
    var top4 = top.slice(0, 4), top4ac = top4.reduce(function (a, p) { return a + p.acres; }, 0);
    $('t-state').innerHTML = 'Wyoming State Parks manages <b>' + st.features.length + '</b> parks, historic sites and recreation areas covering about <b>' + fmt(totSt) + '</b> acres in PAD-US. ' +
      'The four largest are all reservoirs, ' + top4.map(function (p) { return p.name.replace(' State Park', ''); }).join(', ').replace(/, ([^,]*)$/, ' and $1') +
      ', and together they hold <b>' + Math.round(top4ac / totSt * 100) + '%</b> of state park acreage.';
    $('list-state').innerHTML = top.slice(0, 6).map(function (p) {
      return '<button data-name="' + esc(p.name) + '"><span>' + esc(p.name) + '</span><span>' + fmt(p.acres) + ' ac</span></button>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('#list-state button'), function (b) {
      b.addEventListener('click', function () {
        var s = stateFeatures.filter(function (x) { return x.p.name === b.dataset.name; })[0];
        map.flyToBounds(s.l.getBounds(), { padding: [40, 40], maxZoom: 12 });
      });
    });

    // ---------- scroll steps ----------
    var views = {
      intro: function () { show([npsLayer, stateLayer]); map.flyToBounds(WY, { duration: 0.8 }); legend([[C.nps, 'National Park Service'], [C.state, 'Wyoming State Parks']]); },
      nps: function () { show([npsLayer]); map.flyToBounds(WY, { duration: 0.8 }); legend([[C.nps, 'National Park Service units']]); },
      yell: function () { show([npsLayer]); map.flyToBounds(npsByCode.YELL.getBounds().extend(npsByCode.GRTE.getBounds()), { padding: [20, 20], duration: 1 }); legend([[C.nps, 'Yellowstone, Grand Teton, Rockefeller Parkway']]); },
      season: function () { show([npsLayer]); map.flyToBounds(npsByCode.YELL.getBounds(), { padding: [20, 20], duration: 0.8 }); legend([[C.nps, 'Yellowstone National Park']]); },
      small: function () { show([npsLayer]); map.flyToBounds(WY, { duration: 0.8 }); legend([[C.nps, 'National Park Service units']]); },
      state: function () { show([stateLayer]); map.flyToBounds(WY, { duration: 0.8 }); legend([[C.state, 'State park'], ['#E9A04F', 'State recreation area'], ['#A9790A', 'State historic site']]); },
      history: function () { show([stateLayer]); map.flyToBounds(WY, { duration: 0.8 }); legend([[C.state, 'State park'], ['#E9A04F', 'State recreation area'], ['#A9790A', 'State historic site']]); }
    };
    function show(layers) { [npsLayer, stateLayer].forEach(function (l) { if (layers.indexOf(l) >= 0) l.addTo(map); else map.removeLayer(l); }); }
    var steps = document.querySelectorAll('.step');
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          Array.prototype.forEach.call(steps, function (s) { s.classList.toggle('active', s === e.target); });
          views[e.target.dataset.step]();
        }
      });
    }, { rootMargin: '-45% 0px -45% 0px' });
    Array.prototype.forEach.call(steps, function (s) { io.observe(s); });
    views.intro(); steps[0].classList.add('active');
    // deep link to a step, e.g. #step=state
    var m = /step=(\w+)/.exec(location.hash), target = m && document.querySelector('.step[data-step="' + m[1] + '"]');
    if (target) {
      setTimeout(function () {
        target.scrollIntoView({ block: 'center' });
        Array.prototype.forEach.call(steps, function (s) { s.classList.toggle('active', s === target); });
        views[target.dataset.step]();
      }, 300);
    } else if (location.hash.length > 1) {
      // other anchors (e.g. #dashboard): jump again once the charts have changed the layout
      var el = document.getElementById(location.hash.slice(1));
      if (el) setTimeout(function () { el.scrollIntoView(); }, 300);
    }

    // ---------- dashboard ----------
    var sel = $('unit');
    sel.innerHTML = units.map(function (u) { return '<option value="' + u.UNIT_CODE + '">' + esc(u.UNIT_NAME) + '</option>'; }).join('');
    function dash() {
      var c = sel.value, a = annual(vis, c), last = a[a.length - 1], prev = a[a.length - 2];
      var y19 = a.filter(function (p) { return p[0] === 2019; })[0];
      var mon = new Array(12).fill(0), ny = {};
      vis.units[c].monthly.forEach(function (r) { if (r[0] > LAST - 5) { mon[r[1] - 1] += r[2]; ny[r[0]] = 1; } });
      mon = mon.map(function (v) { return v / Object.keys(ny).length; });
      var busiest = mon.indexOf(Math.max.apply(null, mon));
      $('dash-kpis').innerHTML =
        '<div class="stat"><b>' + fmt(last[1]) + '</b><span>recreation visits in ' + last[0] + '</span></div>' +
        '<div class="stat"><b>' + ((last[1] / prev[1] - 1) * 100 >= 0 ? '+' : '') + ((last[1] / prev[1] - 1) * 100).toFixed(1) + '%</b><span>change from ' + prev[0] + '</span></div>' +
        '<div class="stat"><b>' + (y19 ? ((last[1] / y19[1] - 1) * 100 >= 0 ? '+' : '') + Math.round((last[1] / y19[1] - 1) * 100) + '%' : 'n/a') + '</b><span>change from 2019, before the pandemic</span></div>' +
        '<div class="stat"><b>' + MONTHS[busiest] + '</b><span>busiest month on average, ' + (LAST - 4) + ' to ' + LAST + '</span></div>';
      lines($('dash-annual'), [{ name: vis.units[c].name, color: C.teal, pts: a }], { w: 460, h: 220 });
      vbars($('dash-monthly'), mon, MONTHS.map(function (m) { return m[0]; }), C.teal);
      var byYM = {};
      vis.units[c].monthly.forEach(function (r) { (byYM[r[0]] = byYM[r[0]] || [])[r[1] - 1] = r[2]; });
      document.querySelector('#dash-table tbody').innerHTML = a.slice().reverse().map(function (p, i, arr) {
        var before = arr[i + 1], m = byYM[p[0]] || [], bm = m.indexOf(Math.max.apply(null, m.filter(function (v) { return v != null; })));
        return '<tr><td>' + p[0] + '</td><td>' + fmt(p[1]) + '</td><td>' + (before ? ((p[1] / before[1] - 1) * 100).toFixed(1) + '%' : '') + '</td><td>' + (bm >= 0 ? MONTHS[bm] : '') + '</td></tr>';
      }).join('');
    }
    sel.addEventListener('change', dash);
    dash();
  }
})();
