(() => {
  const $ = (id) => document.getElementById(id);
  const cvs = $('c'), ctx = cvs.getContext('2d');
  let VW = 960, VH = 600;
  const SET = (() => { let o = {}; try { o = JSON.parse(localStorage.getItem('pitstopgp.prefs') || '{}') || {}; } catch (e) {} return Object.assign({ zoom: 1.25, text: 1, cb: false, low: false, autoPause: true, coach: true, decide: true }, o); })();      // player preferences, kept on this device
  const savePrefs = () => { try { localStorage.setItem('pitstopgp.prefs', JSON.stringify(SET)); } catch (e) {} };
  const BVW = 960, BVH = 600; let ZOOM = SET.zoom;      // the world is drawn 25% larger than its logical size so the cars read clearly; the HUD is not scaled
  const camW = () => VW / ZOOM, camH = () => VH / ZOOM;
  let dpr = SET.low ? 1 : Math.min(window.devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.5 : 2);      // phones draw at 1.5x: sharp enough on a small screen, far fewer pixels to fill      // low-power mode draws at one pixel per CSS pixel
  cvs.width = VW * dpr; cvs.height = VH * dpr;
  // phones: a tighter view so the cars stay readable, and a layout that fits the screen
  function placeBox() {        // on a phone the Box button sits at the top of the screen, away from the circuit, so it is not tapped by accident
    const bb = document.getElementById('boxBtn'), bt = document.getElementById('boxTop'), st = document.getElementById('strat'); if (!bb || !bt || !st) return;
    let rv = false; try { rv = document.body.classList.contains('phone') && !document.body.classList.contains('land') && SET.rv !== false; } catch (e) {} document.body.classList.toggle('rv', rv);
    const top = document.body.classList.contains('phone'), want = rv ? document.getElementById('rvBoxSlot') : top ? bt : st; if (bb.parentNode !== want) want.prepend(bb); bt.hidden = !top || st.hidden || rv; document.getElementById('rvBoxSlot').hidden = !rv || st.hidden;
  }
  function setView() {
    const phone = matchMedia('(max-width: 720px), (max-height: 520px) and (pointer: coarse)').matches, land = phone && innerWidth > innerHeight;
    document.body.classList.toggle('phone', phone); document.body.classList.toggle('land', land); placeBox();
    let w = BVW, h = BVH;
    if (phone) { const r = cvs.getBoundingClientRect(); h = land ? 330 : 420; w = land && r.height > 50 ? Math.round(h * r.width / r.height) : 500; }
    if (w !== VW || h !== VH) { VW = w; VH = h; cvs.width = VW * dpr; cvs.height = VH * dpr; cvs.style.aspectRatio = land ? 'auto' : VW + ' / ' + VH; if (typeof camSnap !== 'undefined') camSnap = true; }
  }
  const TSC = 1.9, WXK = TSC / 1.3, WS = 3.2 * TSC, RK = 1.7 * TSC, WW = BVW * WS, WH = BVH * WS, RS = Math.min(dpr, 1.25) / TSC;     // the circuits are 30% bigger than they first were (about 3.4 times the screen); the camera follows your car. The track art is drawn at a slightly lower resolution so the bigger world takes no more memory
  const cam = { x: 0, y: 0 }; let camSnap = true;

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const wrapPi = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };

  // ---------- Constants ----------
  const TW = 32, WALL = TW + 20, DS = 5;           // half track width, wall distance, sample spacing
  const PIT_LIMIT = 120, TANK = 100, REFUEL_RATE = 11, TYRE_TIME = 3.0, REPAIR_RATE = 0.22, TEMP_FRESH = 0.22;
  const RACE_LAPS = 10, LENK = 3.2 / 2.6;     // circuits are longer than before, so per-second wear and burn are scaled down to keep the per-lap numbers
  const BAL_WEAR = 0.65, BAL_FUEL = 1.3;      // race balance: tyres wear about a third slower and a tank goes 30% further than before, so a one-stop race is possible and two stops is a choice, not a rule
  const TANK_K = 1.4, WEAR_BASE = 0.41 / LENK * BAL_WEAR, FUEL_BASE = 0.5 / LENK / TANK_K / BAL_FUEL;     // TANK_K: the tank holds 1.4x the laps it used to (same 160 kg), so a full tank lasts about half a race
      // global scale of tyre wear and fuel burn per second (tuned per circuit with wearK and burn)
  const SLOT_N = 12, SLOT_W = 40, SLOT_GAP = 4, PITCH = SLOT_W + SLOT_GAP, SLOT_H = 28, MY = 3, ENTRY_W = 0, EXIT_W = 0, PIT_IN = 130, PIT_EARLY_IN = 50;     // the white line closes the pit lane except at the entry and exit; the pit entry road leaves the main straight PIT_IN px after the last corner, not on the corner's exit
  const COMP = {
    S: { name: 'Soft', grip: 1.06, wk: 1.45, vmax: 347, col: '#ef476f' },      // like the real thing: each step softer is worth about a second a lap and wears out about half as fast again
    M: { name: 'Medium', grip: 1, wk: 1, vmax: 346, col: '#ffb703' },
    H: { name: 'Hard', grip: 0.965, wk: 0.5, vmax: 345, col: '#e9edf2' },
    W: { name: 'Wet', grip: 0.92, wk: 1.35, vmax: 326, col: '#4895ef' },
    I: { name: 'Intermediate', grip: 0.95, wk: 1.2, vmax: 336, col: '#2ec4b6' }
  };
  const CORNER_A = 265;
  const TEMP = { S: { hk: 1.45, kc: 0.25, lo: .3, hi: .78, b: 0.014 }, M: { hk: 1.3, kc: 0.2, lo: .4, hi: .8, b: 0.012 }, H: { hk: 1.26, kc: 0.14, lo: .5, hi: .9, b: 0 }, W: { hk: .9, kc: 0.2, lo: .3, hi: .75 }, I: { hk: 1.0, kc: 0.2, lo: .3, hi: .77 } };   // heating rate, cooling rate (a hard tyre holds its heat but warms slowly) and the grip window
  // grip against wear, shaped like a real tyre's life: a small peak while it is brand new, a slow steady fade (about 8% grip, a few percent of lap time, by the end of the stint), the fade quickening as the rubber thins, then a cliff once it is about 60% worn
  const trackTempHtml = (d) => { const a = d.ambient == null ? 0.45 : d.ambient, k = a >= 0.48 ? ['Hot', 'Softs run above their window and overheat, especially in dirty air: they wear faster and lose grip.'] : a <= 0.36 ? ['Cool', 'Hards struggle to reach their window: on cold rubber they can grain, losing grip for a lap or so.'] : ['Mild', 'All three compounds work in their window.'];
    return '<div class="lab" style="margin-top:8px">Track temperature</div><div class="wx"><b>' + k[0] + '</b><div class="dim" style="margin-top:4px">' + k[1] + '</div></div>' + (d.highWear ? '<div class="lab" style="margin-top:8px">Tyre wear</div><div class="wx"><b>High</b><div class="dim" style="margin-top:4px">A rough, abrasive surface: tyres last about a quarter less, so fresh tyres are worth a lot and cars on new rubber can pass in the corners.</div></div>' : ''); };
  const cliffRoll = () => window.__det ? 0 : (Math.random() - 0.5) * 0.1;      // how far this set's cliff sits from 60% worn: positive means it goes off early
  const CLIFF_SPAN = 0.05;
  const wearGrip = (w) => w < 0.6 ? 1 + 0.012 * Math.max(0, 1 - w / 0.05) - 0.08 * w / 0.6 - 0.025 * Math.max(0, (w - 0.42) / 0.18) ** 2 : Math.max(0.35, 0.895 - 1.0 * (w - 0.6));      // B: worn tyres fall away more, so fresh and old tyres meet with a real speed difference
  const tyreBlanket = (ty) => { const t = TEMP[ty]; return t ? Math.max(TEMP_FRESH, t.lo - 0.02) : TEMP_FRESH; };      // tyre blankets: fresh tyres leave the pits warm, just at the bottom of their working window, so a stop costs less on the out-lap
  const tempGrip = (c) => { const t = TEMP[c.tyre]; return c.temp < t.lo ? 1 - 0.35 * (t.lo - c.temp) / t.lo : c.temp > t.hi ? 1 - 0.1 * Math.min(1, (c.temp - t.hi) / 0.2) : 1; };      // an overheated tyre slides: some grip lost, and it wears much faster (see the wear rate)

  // ---------- Track building ----------
  function stadiumPts(cx, cy, L, R) {
    cx *= WS; cy *= WS; L *= WS; R *= RK;
    const o = [];
    for (let x = cx - L; x < cx + L; x += 10) o.push({ x, y: cy + R });
    for (let a = Math.PI / 2; a > -Math.PI / 2; a -= 0.05) o.push({ x: cx + L + R * Math.cos(a), y: cy + R * Math.sin(a) });
    for (let x = cx + L; x > cx - L; x -= 10) o.push({ x, y: cy - R });
    for (let a = -Math.PI / 2; a > -1.5 * Math.PI; a -= 0.05) o.push({ x: cx - L + R * Math.cos(a), y: cy + R * Math.sin(a) });
    return o;
  }
  // smooth circuit: a straight along mainY from xs to xe, then a spline through the control points [x, y] and back to the straight
  const freePts = (a) => a.map(([x, y]) => ({ x, y }));      // a freeform layout: the engine finds the start straight and turns the circuit to suit
  function splinePath(C, xs, xe, y) {
    const P = [[xe, y]].concat(C, [[xs, y]]).map((v) => [v[0] * WS, v[1] * WS]), n = P.length, out = [];
    const tan = (i) => i === 0 ? [Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) * 0.9, 0] : i === n - 1 ? [Math.hypot(P[n - 1][0] - P[n - 2][0], P[n - 1][1] - P[n - 2][1]) * 0.9, 0] : [(P[i + 1][0] - P[i - 1][0]) * 0.5, (P[i + 1][1] - P[i - 1][1]) * 0.5];
    for (let x = xs * WS; x < xe * WS; x += 10) out.push({ x, y: y * WS });
    for (let i = 0; i < n - 1; i++) {
      const a = P[i], b = P[i + 1], ta = tan(i), tb = tan(i + 1), len = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.max(4, Math.ceil(len / 5));
      for (let k = 0; k < steps; k++) {
        const t = k / steps, t2 = t * t, t3 = t2 * t, h1 = 2 * t3 - 3 * t2 + 1, h2 = -2 * t3 + 3 * t2, h3 = t3 - 2 * t2 + t, h4 = t3 - t2;
        out.push({ x: h1 * a[0] + h2 * b[0] + h3 * ta[0] + h4 * tb[0], y: h1 * a[1] + h2 * b[1] + h3 * ta[1] + h4 * tb[1] });
      }
    }
    return out;
  }
  // polygon with a fillet of radius r at every corner: [x, y, r]
  function roundPoly(V) {
    V = V.map((v) => [v[0] * WS, v[1] * WS, v[2] * RK]);
    const n = V.length, out = [];
    for (let i = 0; i < n; i++) {
      const [px, py, r] = V[i], A = V[(i - 1 + n) % n], B = V[(i + 1) % n];
      let ux = A[0] - px, uy = A[1] - py, wx = B[0] - px, wy = B[1] - py;
      const ul = Math.hypot(ux, uy), wl = Math.hypot(wx, wy); ux /= ul; uy /= ul; wx /= wl; wy /= wl;
      const phi = Math.acos(clamp(ux * wx + uy * wy, -1, 1)), t = r / Math.tan(phi / 2);
      const bx = ux + wx, by = uy + wy, bl = Math.hypot(bx, by), d = r / Math.sin(phi / 2);
      const cx = px + bx / bl * d, cy = py + by / bl * d;
      const a1 = Math.atan2(py + uy * t - cy, px + ux * t - cx), sw = wrapPi(Math.atan2(py + wy * t - cy, px + wx * t - cx) - a1);
      const steps = Math.max(2, Math.ceil(Math.abs(sw) * r / 3));
      for (let k = 0; k <= steps; k++) { const a = a1 + sw * k / steps; out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }); }
      out.tooLong = out.tooLong || t * 1 > Math.min(ul, wl) * 0.5 + 1e-6 && false;
    }
    return out;
  }
  const TRACKS = [
    {
      name: 'Alpine Ring', line: 'AEkAUwBQAD4AHv/1//r////3/97/u//U//QACwAdACcAQwBxAKAAxwDsARcBQAFqAY0BqwHJAd4B7AH0AfQB9AH0AfQB9AH0AfQB8wHyAfAB7gHrAegB5AHgAdsB1wHSAcwBxgHBAboBtAGtAaYBnwGYAZEBigGCAXsBcwFsAWQBXQFVAU4BRwFAATkBMgErASQBHgEXAREBCwEGAQAA+wD2APIA7gDqAOYA4gDfAN0A2gDYANYA1QDUANMA0gDSANMA0wDUANUA1wDZANsA3gDhAOQA6ADrAPAA9AD5AP4BAwEIAQ4BFAEaASABJwEtATQBOwFCAUkBUAFYAV8BZgFuAXUBfAGEAYsBkgGZAaABpwGuAbQBuwHBAccBzAHRAdcB4AHiAeQB4gHgAdwB3QHfAe0B+wIAAhACHAIqAjoCRAJKAkoCPAImAgABwgFsAPYAYv/o/4v/Lv8Y/xb/bv/KAEUArAEGAVcBkAG7Ad4B7wH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB+AICAhQCIwIwAkQCVQJnAnECdAJ4AnYCZAJEAh0B6QGmAU8A5ABn/+z/af79/sv+qf7G/wf/cAA6AOIBWAG0AfcCGwIzAkYCQgIuAg8B/AHiAcABnQF9AV4BNgEKANsApwBwAD8ACf/P/5f/Y/8o/ur+rv51/jv+Bf3X/a79jf1y/Vj9Sf06/TX9MP0x/UL9ZP2U/dH+IP5o/qn+9v9F/5b/9QAsAGcAqAD/AVYBTgFRAWoBjgG0AYgBRAEIAN8AsABM//H/qv9y/0n/Mv8r/yr/Lv82/0L/Uf9b/5b/3QAAAKwBDwFaAZEBwAHTAdgB2wHCAZMBVwEAAKgAYQAG/47/Df7n/sP+i/5T/in+Tv5w/oj+jv6Q/uP/Sf+T/7gAGADEAToBhgGwAd4B9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB7wHlAdsBxwGqAYoBXAEiAOEArgCEAEsAFQAbACMAHQAzAIEAwQDwAS0BaQGVAbkB0wHfAeoB7wH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfkB/gIDAgUCCAIKAhICFgIcAiECJwIrAjQCPwI/AjsCKwIYAf4B3AG1AX8BNgDcAIkASv/2/4X/Ef70/tT+m/5a/j3+bP6s/u3/H/9e/7gACgBJAHcAlgCtAK8AsACxAK8ArwCVAEYABv8Z/rr+hP5i/mz+hf6q/tv/Ef9M/5j/xf/XAAQASACQAH4AhQCiAMcAwwCTAG8AUQA7//X/rv9v/zz/Dv7h/rv+mv53/l7+RP4y/iP+Gf4P/gz+DP4M/gz+DP4M/gz+DP4M/gz+DP4M/gz+DP4M/gz+Dv4Q/hT+Gf4h/ir+OP5L/mT+hP6g/sT+7P8U/z3/Z/+L/7H/xv/T/+v/1/+8/6r/av80/wr+wf6G/lz+Pf4p/h7+F/4Z/iX+MP5C/lH+X/5v/nv+gv6Q/qD+tv7M/uL+/P8X/zX/U/9z/5T/tv/Z//wAGwA6AFkAdQCQAKsAygDqAQoBJwFEAWwBkQG6AewCFQI2AlcCgAKeArECxwLQAssCwQKoAn4CPgHlAX0A+QBb/9P/T/7z/o7+Pv49/lP+X/65/0D/rAA9AMEBLAF+AbUB2wHvAfQB9AH0AfQB9AH0AfQB7AHiAdQBugGhAYMBZQFEASIBAADgAMEAmQByAE8ATQBIADkAJQAQACwAUwBvAHUAjADMAO0A+ADqAOkBAgEPARABBgESASYBLwE4AUQBTAFQAVIBUgFMATwBJQESAPkA5ADWAMQAtACqAKQAngCaAJQAigCIAH4AeABsAF4=', turns: 11, tank: 5.4, life: { S: 3.4, M: 4.7, H: 9.7 }, km: 2.66, corners: 11, lapT: 54, ot: { avg: 59, pct: 20, runs: 6 }, pit: 7.6, hint: ['aero', 'chassis'], burn: 0.682, lpt: 5.1, wearK: 1.00, blurb: "A short, steep lap in the hills: a few long straights joined by tight corners, a big climb and very little time to rest. Easy to pass into the slow corners.",
      free: true, gen: () => freePts([[486.7,1584.5],[517.5,1610.6],[554.3,1627.2],[594.3,1632.8],[658.6,1632.8],[722.8,1632.8],[787.0,1632.8],[851.3,1632.8],[915.5,1632.8],[979.7,1632.8],[1044.0,1632.8],[1108.2,1632.8],[1172.5,1632.8],[1236.7,1632.8],[1300.9,1632.8],[1365.2,1632.8],[1429.4,1632.8],[1493.6,1632.8],[1557.9,1632.8],[1622.1,1632.8],[1686.4,1632.8],[1750.6,1632.8],[1814.8,1632.8],[1830.8,1630.1],[1845.0,1622.2],[1855.7,1610.0],[1893.1,1549.2],[1930.5,1488.5],[1967.9,1427.7],[2005.3,1367.0],[2042.7,1306.2],[2080.0,1245.4],[2087.4,1226.7],[2087.9,1206.5],[2081.4,1187.4],[2047.0,1125.1],[2012.6,1062.8],[1978.3,1000.4],[1943.9,938.1],[1909.5,875.8],[1875.1,813.4],[1864.1,776.0],[1870.1,737.5],[1891.8,705.2],[1946.1,653.6],[2000.5,602.0],[2054.8,550.4],[2076.6,519.3],[2084.7,482.3],[2077.8,445.0],[2057.0,413.3],[2025.6,392.1],[1957.5,363.8],[1889.3,335.4],[1821.2,307.0],[1792.9,300.0],[1763.9,301.8],[1736.7,312.3],[1678.4,345.6],[1620.1,378.9],[1561.9,412.1],[1503.6,445.4],[1445.3,478.7],[1387.1,512.0],[1359.9,537.0],[1346.2,571.3],[1348.7,608.2],[1368.2,673.3],[1387.7,738.5],[1407.3,803.6],[1409.9,839.6],[1397.1,873.3],[1371.2,898.4],[1316.0,932.3],[1260.9,966.2],[1205.7,1000.2],[1150.6,1034.1],[1095.4,1068.1],[1040.3,1102.0],[1019.5,1111.6],[997.0,1116.0],[974.2,1114.9],[903.0,1103.1],[831.7,1091.2],[760.5,1079.3],[689.3,1067.4],[618.1,1055.6],[546.8,1043.7],[475.6,1031.8],[451.4,1033.0],[429.8,1044.0],[414.6,1062.9],[380.6,1131.0],[346.5,1199.2],[312.4,1267.3],[300.7,1303.4],[300.0,1341.4],[310.5,1377.8],[331.2,1409.6],[383.0,1467.9],[434.9,1526.2]]), laps: 12, ambient: 0.35,
      pal: { bg: '#10231a', grass: '#1f4a34', gravel: '#8d8a63', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Castle Run', line: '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', turns: 15, tank: 3.7, life: { S: 2.0, M: 2.8, H: 5.8 }, km: 4.00, highWear: true, corners: 15, lapT: 74, ot: { avg: 65, pct: 40, runs: 6 }, pit: 7.8, hint: ['tyres', 'aero'], burn: 0.716, lpt: 3.5, wearK: 1.16, blurb: "A street-style circuit with sharp ninety-degree corners, a castle section of tight turns and long straights either side. Heavy braking, walls close by and little room for error.",
      gen: () => splinePath([[840,490],[868.0,490.0],[896.0,490.0],[924.0,490.0],[932.0,487.9],[937.9,482.0],[940.0,474.0],[940.0,446.2],[940.0,418.4],[937.1,403.7],[928.8,391.2],[916.3,382.9],[901.6,380.0],[890.0,380.0],[875.0,376.0],[864.0,365.0],[860.0,350.0],[860.0,330.0],[864.0,315.0],[875.0,304.0],[890.0,300.0],[900.0,300.0],[915.0,296.0],[926.0,285.0],[930.0,270.0],[930.0,240.0],[927.0,224.7],[918.3,211.7],[905.3,203.0],[890.0,200.0],[861.8,200.0],[833.6,200.0],[816.8,195.5],[804.5,183.2],[800.0,166.4],[800.0,163.6],[795.5,146.8],[783.2,134.5],[766.4,130.0],[730.0,130.0],[715.0,134.0],[704.0,145.0],[700.0,160.0],[700.0,170.0],[696.0,185.0],[685.0,196.0],[670.0,200.0],[650.0,200.0],[635.0,196.0],[624.0,185.0],[620.0,170.0],[620.0,134.0],[615.4,117.0],[603.0,104.6],[586.0,100.0],[562.0,100.0],[538.0,100.0],[514.0,100.0],[497.0,104.6],[484.6,117.0],[480.0,134.0],[480.0,143.0],[475.7,159.0],[464.0,170.7],[448.0,175.0],[432.0,175.0],[416.0,170.7],[404.3,159.0],[400.0,143.0],[400.0,129.0],[395.4,112.0],[383.0,99.6],[366.0,95.0],[342.8,95.0],[319.5,95.0],[296.2,95.0],[273.0,95.0],[264.0,97.4],[257.4,104.0],[255.0,113.0],[255.0,139.8],[255.0,166.5],[255.0,193.2],[255.0,220.0],[252.0,235.3],[243.3,248.3],[230.3,257.0],[215.0,260.0],[184.0,260.0],[167.0,264.6],[154.6,277.0],[150.0,294.0],[150.0,320.2],[150.0,346.4],[145.5,363.2],[133.2,375.5],[116.4,380.0],[113.6,380.0],[96.8,384.5],[84.5,396.8],[80.0,413.6],[80.0,456.4],[84.5,473.2],[96.8,485.5],[113.6,490.0],[150.0,490.0]], 185, 800, 490), mainY: 490, pitX0: 270, finishX: 670, laps: 12, ambient: 0.45,
      pal: { bg: '#26252b', grass: '#3d4a44', gravel: '#9c9686', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Autodromo Veloce', line: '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', turns: 17, tank: 4.0, life: { S: 2.6, M: 4.0, H: 7.9 }, km: 3.55, corners: 17, lapT: 60, ot: { avg: 58, pct: 20, runs: 6 }, pit: 6.9, hint: ['aero', 'engine'], burn: 0.737, lpt: 3.8, wearK: 0.97, blurb: "The fastest lap in the game: long straights, tight chicanes and fast bends. Low drag and a strong engine rule here, and the tow decides who passes.",
      gen: () => splinePath([[840,490],[865.7,490.0],[891.3,490.0],[917.0,490.0],[926.0,487.6],[932.6,481.0],[935.0,472.0],[935.0,440.8],[935.0,409.6],[934.2,403.6],[931.8,398.1],[928.0,393.5],[919.4,385.4],[914.2,377.0],[914.2,367.0],[919.4,358.6],[928.0,350.5],[931.8,345.9],[934.2,340.4],[935.0,334.4],[935.0,310.6],[935.0,286.8],[935.0,263.0],[935.0,239.1],[935.0,215.3],[933.6,200.5],[929.5,186.1],[922.8,172.8],[913.7,161.0],[902.6,151.0],[881.6,135.4],[860.6,119.9],[839.6,104.3],[818.6,88.8],[805.8,81.2],[791.7,76.6],[776.9,75.0],[752.9,75.0],[729.0,75.0],[705.0,75.0],[681.0,75.0],[657.1,75.0],[633.1,75.0],[609.1,75.0],[603.4,75.7],[598.1,77.9],[593.6,81.4],[578.4,96.6],[573.9,100.1],[568.6,102.3],[562.9,103.0],[549.1,103.0],[543.4,102.3],[538.1,100.1],[533.6,96.6],[518.4,81.4],[513.9,77.9],[508.6,75.7],[502.9,75.0],[480.0,75.0],[457.0,75.0],[434.1,75.0],[411.2,75.0],[388.2,75.0],[382.8,75.2],[377.4,76.0],[372.1,77.2],[347.8,84.0],[323.6,90.8],[299.4,97.6],[275.2,104.3],[262.8,109.4],[251.7,117.1],[242.7,127.0],[226.2,149.9],[209.7,172.8],[193.1,195.7],[190.9,198.5],[188.5,201.1],[185.9,203.5],[164.0,222.3],[142.0,241.2],[120.0,260.0],[120.0,289.9],[120.0,319.7],[120.8,326.2],[123.2,332.2],[127.0,337.5],[135.6,346.6],[141.0,356.4],[141.0,367.6],[135.6,377.4],[125.3,388.3],[122.2,392.3],[120.0,396.8],[118.7,401.7],[113.8,429.5],[112.1,436.3],[109.4,442.7],[105.7,448.6],[92.8,466.0],[89.9,476.4],[94.8,486.1],[104.9,490.0],[127.4,490.0],[150.0,490.0]], 185, 800, 490), mainY: 490, pitX0: 270, finishX: 670, laps: 12, ambient: 0.45,
      pal: { bg: '#1b2a1c', grass: '#2f5236', gravel: '#9a9570', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Lakeside GP', line: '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', turns: 13, tank: 4.0, life: { S: 2.7, M: 3.8, H: 8.0 }, km: 3.62, corners: 13, lapT: 65, ot: { avg: 83, pct: 100, runs: 6 }, pit: 7.5, hint: ['aero', 'engine'], burn: 0.707, lpt: 3.8, wearK: 0.93, blurb: "A fast lakeside lap of long straights and quick ninety-degree bends, with one tight infield loop. Downforce and a good pit crew pay off.",
      free: true, gen: () => freePts([[872.4,324.0],[903.8,308.7],[937.8,300.5],[972.7,300.0],[1007.0,307.1],[1038.9,321.4],[1066.9,342.3],[1114.6,386.8],[1162.4,431.4],[1210.2,475.9],[1258.0,520.5],[1305.7,565.0],[1353.5,609.6],[1401.3,654.1],[1449.1,698.7],[1496.8,743.2],[1544.6,787.8],[1592.4,832.3],[1640.1,876.9],[1687.9,921.4],[1735.7,966.0],[1783.5,1010.5],[1831.2,1055.1],[1879.0,1099.6],[1926.8,1144.2],[1974.6,1188.7],[2022.3,1233.3],[2070.1,1277.8],[2117.9,1322.4],[2165.6,1366.9],[2213.4,1411.5],[2261.2,1456.0],[2309.0,1500.5],[2356.7,1545.1],[2404.5,1589.6],[2452.3,1634.2],[2500.1,1678.7],[2547.8,1723.3],[2595.6,1767.8],[2643.4,1812.4],[2691.1,1856.9],[2700.4,1868.5],[2705.9,1882.1],[2707.4,1896.9],[2703.9,1968.3],[2700.5,2039.8],[2697.0,2111.2],[2693.5,2132.7],[2685.2,2152.9],[2672.6,2170.7],[2627.3,2221.2],[2582.1,2271.7],[2536.8,2322.2],[2491.5,2372.7],[2446.3,2423.2],[2401.0,2473.7],[2355.7,2524.1],[2310.4,2574.6],[2265.2,2625.1],[2219.9,2675.6],[2174.6,2726.1],[2157.5,2740.1],[2136.8,2748.0],[2114.7,2749.1],[2048.2,2742.0],[1981.7,2734.8],[1915.2,2727.7],[1848.7,2720.6],[1782.2,2713.4],[1715.7,2706.3],[1689.0,2700.5],[1664.0,2689.1],[1642.1,2672.6],[1590.5,2624.5],[1538.9,2576.4],[1487.4,2528.3],[1435.8,2480.2],[1384.2,2432.1],[1364.8,2406.7],[1354.8,2376.4],[1355.3,2344.4],[1369.6,2267.5],[1383.9,2190.7],[1398.1,2113.8],[1412.4,2037.0],[1412.4,2006.2],[1401.1,1977.6],[1380.3,1955.0],[1306.2,1899.9],[1232.2,1844.8],[1203.9,1831.1],[1172.6,1828.9],[1142.7,1838.4],[1060.9,1883.0],[979.1,1927.5],[943.4,1938.6],[906.1,1935.2],[872.9,1917.9],[822.9,1877.4],[772.8,1837.0],[722.7,1796.6],[672.7,1756.2],[622.6,1715.8],[597.7,1687.1],[584.1,1651.5],[583.6,1613.5],[594.0,1550.0],[604.4,1486.5],[614.8,1423.0],[625.2,1359.4],[635.7,1295.9],[635.7,1263.2],[625.5,1232.2],[606.1,1206.0],[579.3,1187.2],[513.0,1155.0],[446.7,1122.8],[380.4,1090.6],[349.8,1070.6],[325.2,1043.6],[308.3,1011.2],[300.0,975.6],[300.9,939.1],[311.1,904.0],[339.6,837.8],[368.2,771.6],[396.8,705.4],[425.4,639.2],[440.9,611.2],[461.7,586.9],[486.9,567.3],[541.9,532.5],[597.0,497.8],[652.1,463.0],[707.1,428.3],[762.2,393.5],[817.3,358.7]]), laps: 12, ambient: 0.45,
      pal: { bg: '#1d2430', grass: '#34445c', gravel: '#8e98a8', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Serpent', line: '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', turns: 17, tank: 2.9, life: { S: 2.4, M: 3.5, H: 7.1 }, km: 4.88, corners: 13, lapT: 78, ot: { avg: 62, pct: 40, runs: 6 }, pit: 8.5, hint: ['engine', 'aero'], burn: 0.743, lpt: 2.8, wearK: 0.78, blurb: "A long coiling circuit: a hairpin to start, a three-lane snake through the infield, then a rhythm of esses along the top before the run back to the pits.",
      gen: () => splinePath([[890,478],[945,430],[923,387],[900,360],[860,358],[786,337],[677,377],[583,357],[533,325],[545,262],[603,234],[697,248],[804,212],[888,230],[936,198],[910,135],[858,103],[774,78],[687,128],[599,78],[512,128],[424,78],[337,128],[233,92],[153,73],[90,113],[60,193],[55,300],[60,370],[88,458],[120,482],[150,486]], 185, 800, 490), mainY: 490, pitX0: 270, finishX: 670, laps: 12, ambient: 0.5,
      pal: { bg: '#2e1a14', grass: '#6b3f2a', gravel: '#c19a6b', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Harbour Street', line: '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', turns: 15, tank: 3.4, life: { S: 2.9, M: 4.4, H: 8.2 }, km: 4.41, hard: true, corners: 13, lapT: 76, ot: { avg: 51, pct: 10, runs: 6 }, pit: 8.5, hint: ['engine', 'tyres'], burn: 0.710, lpt: 3.2, wearK: 0.71, blurb: "A blocky street circuit of right-angled corners and kinks around the docks. Narrow, bumpy rhythm and hard to pass.",
      gen: () => splinePath([[890,478],[936,425],[936,380],[882,300],[936,209],[936,130],[900,72],[779,202],[676,202],[659,62],[501,164],[465,209],[408,202],[317,202],[238,202],[225,62],[150,70],[85,110],[127,181],[73,245],[60,390],[88,458],[120,482],[150,486]], 185, 800, 490), mainY: 490, pitX0: 270, finishX: 670, laps: 12, ambient: 0.35,
      pal: { bg: '#14161b', grass: '#262a33', gravel: '#6a6f7a', stripe: 'rgba(255,255,255,.02)' }
    },
    {
      name: 'Old Marina', line: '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', turns: 15, tank: 4.2, life: { S: 2.7, M: 4.0, H: 8.1 }, km: 3.46, corners: 15, lapT: 65, ot: { avg: 66, pct: 50, runs: 6 }, pit: 7.6, hint: ['aero', 'tyres'], burn: 0.696, lpt: 3.9, wearK: 0.96, blurb: "An old-school circuit with a kink on the main straight, a slow hairpin and a long flowing return. Hard on the tyres and hard to pass.",
      free: true, gen: () => freePts([[2934.4,1557.3],[2934.5,1523.8],[2928.2,1490.9],[2915.8,1459.8],[2897.7,1431.6],[2874.6,1407.3],[2847.3,1387.9],[2791.2,1355.5],[2735.1,1323.1],[2679.0,1290.7],[2622.9,1258.3],[2566.8,1226.0],[2510.7,1193.6],[2454.6,1161.2],[2398.6,1128.8],[2342.5,1096.4],[2286.4,1064.1],[2230.3,1031.7],[2174.2,999.3],[2118.1,966.9],[2062.0,934.5],[2006.0,902.2],[1949.9,869.8],[1893.8,837.4],[1837.7,805.0],[1781.6,772.6],[1725.5,740.2],[1669.4,707.9],[1613.3,675.5],[1557.3,643.1],[1501.2,610.7],[1445.1,578.3],[1389.0,546.0],[1332.9,513.6],[1276.8,481.2],[1220.7,448.8],[1164.7,416.4],[1108.6,384.0],[1052.5,351.7],[996.4,319.3],[960.8,304.7],[922.7,300.0],[884.6,305.6],[849.4,321.1],[786.9,359.2],[724.4,397.4],[661.8,435.5],[636.3,456.0],[616.7,482.4],[604.6,512.8],[600.5,545.4],[604.9,577.9],[626.8,659.9],[648.8,741.8],[651.6,780.2],[640.0,816.9],[615.7,846.7],[582.2,865.5],[515.0,887.8],[447.9,910.1],[380.7,932.4],[351.2,947.5],[327.6,970.9],[312.1,1000.3],[306.2,1033.0],[304.7,1097.2],[303.1,1161.5],[301.6,1225.7],[300.0,1290.0],[305.4,1331.1],[323.1,1368.6],[351.4,1398.9],[405.0,1441.0],[458.6,1483.1],[512.1,1525.1],[565.7,1567.2],[619.3,1609.3],[643.3,1623.1],[670.3,1629.4],[698.0,1627.8],[763.7,1614.3],[829.4,1600.7],[895.1,1587.2],[960.8,1573.7],[1001.8,1574.2],[1038.9,1591.8],[1065.3,1623.3],[1100.3,1690.5],[1135.3,1757.7],[1170.3,1824.9],[1205.3,1892.1],[1220.3,1913.9],[1240.2,1931.4],[1263.6,1943.7],[1335.3,1970.5],[1406.9,1997.4],[1478.6,2024.2],[1550.2,2051.0],[1575.7,2056.8],[1601.7,2055.5],[1626.4,2047.2],[1697.7,2012.0],[1769.0,1976.7],[1840.2,1941.5],[1876.1,1932.9],[1912.2,1940.6],[1941.4,1963.2],[1991.0,2023.6],[2040.7,2083.9],[2063.6,2102.2],[2091.8,2109.5],[2120.7,2104.8],[2236.8,2059.4],[2254.7,2055.0],[2273.0,2055.4],[2290.7,2060.5],[2367.9,2094.3],[2445.0,2128.1],[2476.3,2137.7],[2508.9,2140.1],[2541.2,2135.0],[2571.6,2122.7],[2598.3,2103.9],[2649.9,2058.2],[2701.5,2012.5],[2753.1,1966.7],[2804.7,1921.0],[2856.3,1875.2],[2878.7,1851.2],[2896.3,1823.4],[2908.4,1792.9],[2914.7,1760.6],[2921.2,1692.8],[2927.8,1625.1]]), laps: 12, ambient: 0.45,
      pal: { bg: '#2a2a14', grass: '#4a5a2a', gravel: '#a09860', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Hairpin Bay', line: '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', turns: 14, tank: 4.0, life: { S: 2.7, M: 3.9, H: 7.6 }, km: 3.62, corners: 10, lapT: 62, ot: { avg: 65, pct: 50, runs: 6 }, pit: 8.5, hint: ['engine', 'aero'], burn: 0.726, lpt: 3.8, wearK: 0.93, blurb: "A diagonal blast across the headland from a tight hairpin, kinked with esses, then a technical section back to the pits.",
      gen: () => splinePath([[915,488],[937,470],[939,430],[930,362],[890,338],[836,352],[783,326],[717,354],[651,287],[582,226],[515,158],[495,115],[445,120],[407,57],[335,96],[260,65],[184,71],[114,104],[72,151],[92,217],[60,285],[75,350],[60,405],[88,458],[120,482],[150,486]], 185, 800, 490), mainY: 490, pitX0: 270, finishX: 670, laps: 12, ambient: 0.3,
      pal: { bg: '#1a2430', grass: '#7e92a6', gravel: '#b8c2cc', stripe: 'rgba(255,255,255,.05)' }
    },
    {
      name: 'Switchback Pass', line: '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AYoBmQGoAbQBvwHIAdEB2AHfAeQB6AHrAe4B8AHyAfMB8wH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB8wHyAe8B7QHpAeQB3QHWAcwBwgG0AacBlQGDAW0BVwE8ASEBAgDjAL8AmwB0AEwAIf/3/8z/of94/0//KP8B/t7+u/6d/n/+Zv5O/jz+K/4f/hX+EP4M/g7+EP4X/iD+Lf47/k7+Yf53/o7+pf69/tP+6v79/xD/I/8x/zz/Pf9A/z3/Mf8g/xL/HP82/17/jf++/+4AGABCAHIAmQDCAOgBDQEuAUYBZQGDAZwBswHFAdYB4QHrAfAB9AHyAfAB6AHgAdMBxgG0AaIBjAF1AVwBQQElAQgA8gDcAM0AvwC2AK0AqACkAKMAogCjAKUAqACrALAAtQC7AMIAyQDQANkA4QDrAPQA/gEIARMBHgEqATUBQQFNAVoBZgFyAX8BiwGXAaIBrQG2Ab8BxgHNAc8B0QHOAckBwwG7AbYBsQGvAa0BrAGsAa4BsAGzAbYBugG/AcQByQHPAdQB2gHfAeQB6AHsAfAB8gH0AfQB9AHyAe8B6gHlAd0B1AHJAb0BrwGhAZMBhAF3AWoBXgFTAUoBQQE8ATYBNAEzATQBNgE8AUEBSgFUAWABbAF6AYkBmAGoAbgBxwHVAeIB6wHzAfQB9AHtAeUB2QHMAb0BrgGeAY8BgAFyAWYBWgFRAUgBQgE9AToBOQE6ATwBQQFGAU8BVwFiAW0BegGIAZYBpAGxAb8BywHWAd8B5gHsAfAB8gH0AfMB8gHvAewB5wHiAdwB1QHOAccBvwG3AbABqAGhAZsBlQGPAYoBhgGDAYABgAF/AYEBgwGIAY0BjQGMAYMBegFqAVoBRQEwARgBAADmAMsArwCTAHcAWgA9ACAAA//l/8n/rP+P/3P/WP88/yH/B/7u/tT+vf6l/o/+ev5n/lT+Q/40/if+G/4U/g3+DP4M/g7+Ef4c/jT+Vf54/pz+wf7p/xL/PP9n/5P/v//rABcAQQBrAJQAvADhAQUBJgFHAWQBgAGXAa4BwAHRAd0B6QHuAfMB8wHxAegB3gHJAbMBlQFyAUkBEwDZAJkAUQAA/7T/cv9C/y3/LP87/1j/ff+h/8f/7gAXAD4AZQCTALsA4wELATQBXAGCAakBxwHjAe0B7wHlAdABowFeAPUAaf/R/z/+2P6m/p7+tv7n/yn/df/SADAAiADVASIBYgGSAbsB3wHvAfQB9AH0Ae8B5QHWAccBswGfAYYBbQFHASAA7gCxAGsAIf/U/4z/PA==', turns: 13, tank: 2.7, life: { S: 1.8, M: 2.5, H: 4.7 }, km: 5.40, hard: true, corners: 12, lapT: 92, ot: { avg: 70, pct: 70, runs: 6 }, pit: 7.3, hint: ['engine', 'tyres'], burn: 0.728, lpt: 2.6, wearK: 0.97, blurb: "A mountain road that sweeps round a huge arc, doubles back through a hairpin and climbs to a fast finish.",
      gen: () => splinePath([[890,478],[935,425],[858,344],[930,289],[930,165],[898,87],[697,143],[708,260],[691,339],[639,382],[587,339],[570,260],[581,143],[519,87],[458,114],[398,87],[92,87],[60,165],[150,192],[269,177],[350,200],[393,270],[350,340],[269,363],[150,348],[60,405],[88,458],[100,482],[140,486]], 185, 800, 490), mainY: 490, pitX0: 270, finishX: 670, laps: 12, ambient: 0.3,
      pal: { bg: '#1e1428', grass: '#3d2a57', gravel: '#8c7fa3', stripe: 'rgba(255,255,255,.025)' }
    },
    {
      name: 'Desert Arena', line: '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', turns: 13, tank: 3.8, life: { S: 1.8, M: 2.4, H: 4.8 }, km: 3.94, highWear: true, corners: 13, lapT: 68, ot: { avg: 61, pct: 30, runs: 6 }, pit: 7.0, hint: ['tyres', 'chassis'], burn: 0.713, lpt: 3.6, wearK: 1.39, blurb: "Long straights joined by hairpins and a stadium section. Strong brakes and good traction matter, and there is room to pass into the hairpins.",
      gen: () => splinePath([[840,490],[866.3,490.0],[892.7,490.0],[919.0,490.0],[927.0,487.9],[932.9,482.0],[935.0,474.0],[935.0,450.2],[935.0,426.4],[935.0,402.6],[935.0,378.8],[935.0,355.0],[935.0,331.2],[935.0,307.4],[934.5,302.7],[932.9,298.2],[930.5,294.1],[914.8,273.6],[899.2,253.1],[883.5,232.7],[873.6,223.2],[861.3,217.1],[847.8,215.0],[828.0,215.0],[813.5,217.9],[801.1,226.1],[792.9,238.5],[790.0,253.0],[790.0,262.0],[787.1,276.5],[778.9,288.9],[766.5,297.1],[752.0,300.0],[738.0,300.0],[723.5,297.1],[711.1,288.9],[702.9,276.5],[700.0,262.0],[700.0,239.1],[700.0,216.2],[700.0,193.3],[700.0,170.4],[697.1,153.7],[688.9,139.0],[676.2,127.8],[660.5,121.5],[636.7,116.4],[612.8,111.3],[589.0,106.2],[565.2,101.1],[561.7,100.5],[558.2,100.1],[554.7,100.0],[528.5,100.0],[502.4,100.0],[476.2,100.0],[450.0,100.0],[440.0,102.7],[432.7,110.0],[430.0,120.0],[430.0,143.3],[430.0,166.7],[430.0,190.0],[427.0,205.3],[418.3,218.3],[405.3,227.0],[390.0,230.0],[368.0,230.0],[353.5,227.1],[341.1,218.9],[332.9,206.5],[330.0,192.0],[330.0,153.6],[325.7,135.7],[313.8,121.5],[296.9,114.2],[266.1,108.9],[235.4,103.5],[222.2,102.9],[209.3,105.3],[197.3,110.7],[177.5,122.8],[157.7,134.9],[137.8,147.0],[118.0,159.1],[107.7,167.4],[99.9,178.1],[95.3,190.5],[90.0,213.5],[84.7,236.5],[79.3,259.5],[74.0,282.5],[72.8,293.9],[74.1,305.3],[78.0,316.1],[90.3,340.5],[102.5,365.0],[114.7,389.4],[117.6,396.6],[119.4,404.1],[120.0,411.8],[120.0,443.7],[120.0,475.6],[121.9,482.8],[127.2,488.1],[134.4,490.0],[150.0,490.0]], 185, 800, 490), mainY: 490, pitX0: 270, finishX: 670, laps: 12, ambient: 0.5,
      pal: { bg: '#3a2f22', grass: '#6b5a3e', gravel: '#c2a878', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Ardennes', line: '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', turns: 16, tank: 2.2, life: { S: 1.6, M: 2.3, H: 4.7 }, km: 5.92, corners: 16, lapT: 104, ot: { avg: 77, pct: 80, runs: 6 }, pit: 7.3, hint: ['engine', 'tyres'], burn: 0.712, lpt: 2.1, wearK: 0.99, blurb: "The longest circuit, built like the old road courses: a long climb, a deep forest loop, fast sweeping bends and a final chicane.",
      gen: () => splinePath([[912,488],[938,466],[936,432],[905,405],[853,354],[750,368],[681,347],[639,281],[681,215],[750,194],[853,208],[930,165],[898,87],[782,109],[720,55],[660,109],[598,55],[557,117],[566,199],[552,255],[512,295],[471,255],[457,199],[466,117],[415,107],[371,55],[92,87],[60,165],[145,192],[258,177],[335,200],[377,270],[335,341],[258,364],[145,348],[60,405],[88,458],[100,482],[140,486]], 185, 800, 490), mainY: 490, pitX0: 270, finishX: 670, laps: 12, ambient: 0.35,
      pal: { bg: '#10231a', grass: '#1f4a34', gravel: '#8d8a63', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Ridgeline', line: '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', turns: 15, tank: 4.1, life: { S: 2.6, M: 4.0, H: 7.9 }, km: 3.48, corners: 15, lapT: 58, ot: { avg: 79, pct: 90, runs: 6 }, pit: 7.1, hint: ['engine', 'tyres'], burn: 0.734, lpt: 3.9, wearK: 1.00, blurb: "A long diagonal straight, a chicane, sweeping fast bends and a tight chicane before the line. Rain is never far away.",
      gen: () => splinePath([[840,490],[868.5,490.0],[897.0,490.0],[911.5,487.1],[923.9,478.9],[932.1,466.5],[935.0,452.0],[935.0,429.1],[935.0,406.2],[934.2,399.1],[931.8,392.3],[928.0,386.2],[906.9,359.8],[902.0,350.1],[901.5,339.3],[905.5,329.2],[917.1,311.9],[920.6,304.0],[921.3,295.3],[919.2,286.9],[910.5,267.5],[906.1,260.1],[899.9,254.1],[892.4,249.8],[871.7,241.3],[850.9,232.8],[830.2,224.3],[809.5,215.7],[788.7,207.2],[768.0,198.7],[747.3,190.2],[726.6,181.7],[705.8,173.1],[685.1,164.6],[664.4,156.1],[643.6,147.6],[622.9,139.1],[602.2,130.6],[581.5,122.0],[560.7,113.5],[540.0,105.0],[509.5,96.3],[506.6,95.3],[503.8,94.0],[501.2,92.3],[487.8,83.0],[477.8,78.9],[467.0,79.5],[457.5,84.7],[454.8,87.1],[444.9,92.7],[433.6,93.9],[422.8,90.6],[405.6,81.1],[401.8,79.4],[397.8,78.3],[393.6,77.9],[364.4,77.3],[335.1,76.7],[305.9,76.1],[302.0,76.2],[298.1,76.6],[294.2,77.3],[265.9,83.5],[237.5,89.6],[209.1,95.8],[197.2,99.8],[186.3,106.1],[177.0,114.6],[158.9,135.0],[140.8,155.4],[122.6,175.8],[115.8,185.7],[111.5,197.0],[110.0,209.0],[110.0,239.5],[110.0,270.0],[130.8,290.8],[137.6,302.8],[137.1,316.5],[129.7,328.0],[121.1,335.7],[114.3,345.4],[112.5,357.2],[116.1,368.5],[122.9,379.9],[126.6,391.9],[124.2,404.3],[116.2,414.1],[95.0,430.0],[84.6,461.2],[84.5,474.8],[92.5,485.8],[105.4,490.0],[127.7,490.0],[150.0,490.0]], 185, 800, 490), mainY: 490, pitX0: 270, finishX: 670, laps: 12, ambient: 0.45,
      pal: { bg: '#10231a', grass: '#1f4a34', gravel: '#8d8a63', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Hungary Park', line: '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', turns: 20, tank: 3.6, life: { S: 2.4, M: 3.3, H: 6.7 }, km: 4.05, hard: true, corners: 20, lapT: 71, ot: { avg: 50, pct: 0, runs: 6 }, pit: 7.7, hint: ['aero', 'tyres'], burn: 0.719, lpt: 3.4, wearK: 0.94, blurb: "Tight and twisty with hardly any straights: a car that turns well and looks after its tyres beats raw speed. Passing is hard.",
      gen: () => splinePath([[840,490],[864.7,490.0],[889.4,490.0],[903.5,487.8],[916.2,481.3],[926.3,471.2],[932.8,458.5],[935.0,444.4],[935.0,406.8],[932.3,390.7],[924.6,376.3],[912.7,365.2],[893.2,352.1],[873.6,339.1],[864.6,335.0],[854.6,334.2],[845.0,336.6],[820.9,347.1],[796.8,357.7],[786.2,360.2],[775.4,358.7],[765.8,353.5],[747.2,338.3],[728.6,323.2],[718.4,308.4],[717.8,290.4],[727.0,274.9],[745.5,257.8],[764.0,240.6],[768.2,237.3],[772.9,234.7],[778.0,233.0],[808.6,225.4],[839.2,217.7],[845.9,215.2],[851.8,211.3],[856.8,206.2],[877.8,178.9],[884.4,165.8],[885.9,151.2],[882.0,137.0],[873.3,125.2],[841.8,95.9],[833.6,90.3],[824.0,87.3],[814.1,87.2],[786.3,91.0],[758.5,94.8],[730.7,98.5],[724.0,100.2],[717.8,103.3],[712.4,107.6],[691.2,128.8],[670.0,150.0],[656.7,158.2],[641.2,159.6],[626.7,154.0],[605.8,139.6],[584.8,125.2],[574.9,120.5],[564.0,119.2],[553.2,121.5],[524.9,132.5],[496.6,143.6],[486.0,145.7],[475.4,144.3],[465.8,139.3],[446.9,125.2],[428.0,111.0],[409.1,96.8],[402.8,93.1],[395.9,90.8],[388.7,90.0],[365.7,90.0],[342.8,90.0],[319.9,90.0],[308.1,92.1],[297.8,98.1],[290.3,107.3],[272.0,139.8],[259.5,152.5],[242.3,157.1],[225.1,152.4],[195.0,134.7],[179.6,129.9],[163.6,132.2],[150.3,141.3],[129.7,163.7],[121.9,177.5],[121.3,193.4],[127.9,207.8],[149.7,235.5],[155.5,247.9],[155.1,261.6],[148.8,273.7],[132.6,292.3],[116.5,311.0],[109.8,323.4],[109.2,337.5],[114.7,350.5],[133.2,376.4],[138.6,390.6],[136.4,405.6],[127.0,417.7],[114.0,427.7],[105.1,440.9],[105.9,456.9],[116.2,469.2],[150.0,490.0]], 185, 800, 490), mainY: 490, pitX0: 270, finishX: 670, laps: 12, ambient: 0.46,
      pal: { bg: '#2a2a14', grass: '#4a5a2a', gravel: '#a09860', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Silver Sweep', line: 'AccBwQG7AbUBrgGoAaEBmgGSAYsBgwF7AXQBbAFjAVsBUwFKAUIBOQExASgBHwEXAQ4BBQD9APQA7ADjANsA0gDKAMEAuQCxAKkAoQCZAJIAigCDAHsAdABtAGYAYABZAFMATABGAEAAOwA1ADAAKgAlACAAHAAXABMADwAKAAcAAwAA//z/+f/2//P/8f/u/+z/6v/o/+b/5P/i/+H/4P/e/93/3P/c/9v/2v/a/9r/2f/Z/9n/2f/Z/9n/2v/a/9r/2//b/9z/3P/d/93/3v/f/+D/4P/h/+L/4//j/+T/5f/m/+f/5//o/+n/6f/q/+v/6//s/+z/7f/t/+7/7v/v/+//7//v/+//8P/w//D/8P/v/+//7//v/+//7v/u/+7/7f/t/+z/7P/r/+v/6v/p/+n/6P/n/+b/5v/l/+T/4//j/+L/4f/g/+D/3//e/97/3f/d/9z/3P/b/9v/2//b/9r/2v/a/9r/2//b/9v/3P/c/93/3v/f/+D/4f/i/+T/5f/n/+n/6//t/+//8v/0//f/+v/9AAAABAAHAAsADwATABcAHAAgACUAKgAvADUAOgBAAEYASwBSAFgAXgBlAGwAcgB5AIAAiACPAJcAngCmAK4AtgC+AMYAzgDWAN8A5wDvAPgBAAEJAREBGgEiASsBMwE8AUQBTQFVAV0BZQFtAXUBfQGEAYwBkwGaAaEBqAGvAbUBuwHBAccBzAHRAdYB2wHfAeMB6wHzAgICFAIgAjACRQJYAmACYgJbAlECPwIrAg0B5gG7AYIBNwDkAIMADv+d/2b/Nf8R/v7+9f79/xz/Y/+3AAoAXACrAO0BIwFSAXkBmQG1AcYB1wHiAe0B8gH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfkB/gIDAgoCEgIaAiECKwI8AkACOQIvAh4CBgHrAb4BgQE5ANoAbwAS/6D/Vv88/yb/BP8a/4UADwB4ANoBIAFMAXgBmQGxAcIB0gHgAeMB5AHfAdIBwAGsAZgBeAFUASoA/QDJAI8ATwAN/8r/jf9Q/xz+7/7B/p7+fP5j/lP+Q/46/jv+Qf5I/lX+Z/5+/pb+sf7U/v3/KP9b/5n/1gAQAFIAjgDfAQYBNgFgAY4BuwHhAe8B9AH0AfQB9AH0AfQB9AH0AfQB9AHsAd4BxgGhAXcBTQErARUBDQEBAOMAyADAAMoA2ADpAP0BDwEbAScBMgE8AUYBTwFVAVsBXwFiAWMBZAFhAV4BVwFPAUQBNwErAR4BCQDtAMwAqQCHAGoAVgBIADkAMQA0AD0ARgBRAGQAfgCfAMEA6AEPATIBVAF2AZIBqAG+Ac0B2gHjAeoB7wH0Ae8B4QHUAcYBuQGsAZ4BkAGCAXQBZgFXAUcBNgEjAQ4A9QDXALIAjQBsAEsAJ//+/9f/sf+U/5H/nv+t/8T/5wAPAEEAewC6AP0BSAGUAckB5wHtAdYBoQFFAP8AzQCKADD/1P94/yr+8P7Z/tD+zf7U/t3+8P8L/y7/X/+j//AAOgCEAMQA/AE3AWgBigGsAcwB4AHqAe8B9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AHsAd4BzwG4AZ0BggFmAUUBLAESAPQA2wDFAKgAjQB3AFkAMwAfABMABwAbAC4APABHAFYAYQBnAGsAcwB3AHsAgACIAIYAhwCGAHwAcgBlAFcASQA8ADYAMQArACcAIgAeABsAGAAVABQAEwAUABUAGQAeACYALgA7AEgAWwBvAIgAogDBAOABBAEiAUMBYwGDAaMBvAHPAeIB7wH0AfQB9AHmAdMBvgGnAY8BeQFjAVABPgEwASIBGAEPAQkBBAEAAP0A+gD3APUA8gDvAOsA5gDhANoA0gDHALsArACbAIUAaQBLACcAAv/S/5z/a/80/wv+4P61/qT+l/6I/oH+gP6C/o3+pv7G/u3/EP80/17/gP+c/7j/z//n//wADwAhACsANAA+AEcAUQBdAGkAewCOAKYAvgDaAPcBFgE2AVUBeQGUAa8ByQHYAeQB6gHvAfMB9AH0AewB5QHeAdEBwgGrAZMBeQFkAU4BOQEfAP8A5QDOALgAogCRAIQAfAB3AGwAYABYAFIARQA0ACEABP/m/8z/qv+N/5D/kf+a/6//0QAEAEgAigDCAO8BHQFGAWYBgAGSAaUBrwG5AcAByQHPAdcB3QHlAewB8AH0AfQB9AHxAe4B5wHgAdUBygG6AaoBlQF/AWMBRgEkAQEA3gC1AIcAVAAk//T/xf+p/5f/kv+Z/6j/vP/eABQASAB8AKgA1QD6ARoBOAFWAXUBjgGnAcEB0gHeAekB7gHzAfQB8wHuAegB3AHQAb4BrAGSAXYBVAEwAQsA3QCqAGsAIf/k/6T/ZP8x/vb+0f6t/pD+df5c/kT+Nf4n/iH+HP4e/iL+Lf44/kv+X/52/o3+sP7Z/wj/N/9q/5z/zf/4ABwAOwBQAGQAdwCCAIYAggB8AGkATAAoAAD/1v+m/3T/QP8M/tf+of51/lP+Nf4j/hT+DP4M/hb+Jf48/l/+hP6t/t7/Ev9B/3n/tf/nAB4AXACTAMMA8gEqAWEBlQG9AdoB6wH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB7wHqAdcBoQFdAR8A4wCvAIMAVAAnAAb/6P/L/6//nP+P/4P/fv95/2//Z/9X/0T/J/8G/vP/Bv8R/yf/Pf9a/4D/sv/sACMAVACDAKwA1gD8ASEBRwFoAXwBgQF0AVcBKADtALcAgABNACkACv/1/+z/5v/n/+j/5//f/9X/xP+m/3v/Pv74/rX+i/59/nT+cf6E/pz+t/7g/w7/Tv+i//gAXACzAPcBRAGAAbEB2AHqAfQB9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AHxAe8B7AHqAeYB4wHfAdsB1gHSAcwBxw==', turns: 16, tank: 3.5, life: { S: 1.8, M: 2.5, H: 4.8 }, km: 4.15, highWear: true, corners: 16, lapT: 69, ot: { avg: 59, pct: 30, runs: 6 }, pit: 7.5, hint: ['tyres', 'engine'], burn: 0.728, lpt: 3.3, wearK: 1.32, blurb: "A flowing run of fast linked bends, a quick back section and a heavy-braking corner to finish. Downforce is king.",
      gen: () => splinePath([[840,490],[865.7,490.0],[891.3,490.0],[917.0,490.0],[926.0,487.6],[932.6,481.0],[935.0,472.0],[935.0,450.0],[935.0,428.0],[935.0,406.0],[935.0,384.0],[935.0,362.0],[935.0,340.0],[934.1,333.9],[931.3,328.4],[927.1,324.0],[902.1,305.2],[877.2,286.3],[864.8,279.0],[851.1,274.6],[836.8,273.3],[822.5,275.2],[809.0,280.2],[806.0,281.8],[791.0,285.9],[775.5,283.9],[762.1,276.0],[752.8,263.5],[749.2,255.8],[744.5,241.1],[743.7,225.8],[746.9,210.7],[753.8,197.0],[764.1,185.5],[785.3,167.1],[799.0,157.8],[814.6,152.0],[831.1,150.0],[874.8,150.0],[891.5,146.3],[905.2,136.0],[913.3,121.0],[915.4,113.6],[915.1,97.1],[905.6,83.5],[890.1,77.6],[864.2,75.8],[838.2,74.0],[812.3,72.2],[786.3,70.4],[782.1,70.3],[777.9,70.6],[773.8,71.3],[750.2,76.4],[726.6,81.4],[703.1,86.5],[679.5,91.5],[655.9,96.6],[645.3,98.0],[634.7,97.8],[624.2,96.1],[601.7,90.4],[579.2,84.8],[556.6,79.2],[534.1,73.5],[524.8,72.2],[515.5,72.8],[506.5,75.4],[485.7,83.7],[465.0,92.0],[444.2,100.3],[428.4,104.3],[412.0,103.8],[396.4,98.9],[371.1,87.0],[345.8,75.1],[338.5,72.4],[330.9,71.0],[323.1,71.0],[298.3,72.9],[273.6,74.9],[248.8,76.9],[224.0,78.9],[215.0,80.4],[206.5,83.6],[198.6,88.3],[175.0,105.5],[151.3,122.7],[127.7,139.9],[116.4,150.5],[108.3,163.7],[103.8,178.6],[103.2,194.1],[105.6,218.9],[108.0,243.7],[111.0,256.8],[117.5,268.6],[126.9,278.2],[146.4,293.6],[155.7,305.2],[158.9,319.8],[155.4,334.2],[145.8,345.6],[110.9,371.8],[104.3,377.7],[98.9,384.7],[94.8,392.6],[84.9,416.3],[75.0,440.0],[75.0,466.0],[78.2,478.0],[87.0,486.8],[99.0,490.0],[124.5,490.0],[150.0,490.0]], 185, 800, 490), mainY: 490, pitX0: 270, finishX: 670, laps: 12, ambient: 0.4,
      pal: { bg: '#1d2430', grass: '#34445c', gravel: '#8e98a8', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Paulista Park', line: 'AfQB9AH0AfQB9AH0AfQB9AHuAeIBzwG3AZUBaQEyAO8AqQBeACb/5/+Y/1X/IP8O/vH+yf6T/ov+iv55/lj+Qf5a/mX+Yf5S/mH+if6m/rX+u/7//0b/hf+9//0AUAChAOoBKwFmAZQBtQHQAeMB8AH0AfQB9AH0AfQB9AH0AfQB8AHiAdEBugGaAXkBVQEoAPkAygCXAGAAK//x/83/of9v/1j/WP9J/z3/X/+H/6X/zwANAEcAgwDBAPQBJgFUAX8BogG9AdEB3QHqAe8B9AH0AfAB6wHhAdgBygG9AasBmgGFAXEBWQFCASgBDgDyANYAuQCbAH0AXwBAACEAAv/i/8P/pf+G/2j/Sv8s/xD+9P7Z/r/+p/6P/nr+Zv5U/kT+Nv4p/h/+Fv4K/f799v3v/fD97P3v/fn+Cv4o/kb+X/6E/qz+4P8V/07/lf/T//cAJABZAFgAXABsAFkANAAY//X/wP+L/1j/If7z/sP+kf5r/k7+Mf4g/hH+DP4M/gz+DP4M/gz+DP4M/gz+DP4M/gz+Ef4Z/iH+Kv41/kT+Wv54/p3+xv79/yD/Nv9a/4j/f/9v/3H/h/92/1z/Yf+C/6v/vP/uAEEAeACBAJ4AsgDQAKkAgwBYADH/8f+2/3r/RP8Z/u/+zf6s/pL+ef5k/lD+PP4s/iX+Fv4R/gz+DP4M/gz+HP45/mj+qf7O/u//I/9Q/07/W/98/4T/Xv9J/0f/Lv8S/wL+9v7w/vD+/v8O/yD/Pv9i/4r/s//iAA8APgBqAJgAwwDnAQsBMQFTAXABjAGnAboBzwHnAfMB9AH0AfQB6gHbAb4BmAFhARUBDADsALQAZv/6/9D/qv99/zj+6/7r/xX/Mf9M/2P/h//RABsAYgCgAN8BHgFPAX0BmwGpAasBmAF2AT8A9gDGAI0AUAAD/+r/1f+r/3L/Yf9S/zX/If8w/0b/U/9g/4P/uP/T/9X/+AAyAF4AfwClANcA/wEpAUwBbgGUAbIBxgHWAeAB5QHlAeMB4QHhAeEB3gHVAcoBvgGvAaABjgF7AWYBUQE5ASEBCwDyANcAuwCVAHIATgApAA0ACAAaADcAUwBrAIMAmQCxAMkA4QD3AQsBGQErATwBTAFbAWkBdgGCAY4BmAGiAasBswG6AcIByAHOAdMB2AHcAeAB4wHmAekB6wHtAe8B8AH0AfQB9AH4AfkCAAIMAhICGAIdAh8CHwIfAhsCEAIAAesB0AGzAZIBaAFCARoA6gCyAH8AQf/5/6v/Zf88/wf/Af8D/wH/JP9H/2//k/+n/7X/t/+q/5r/j/9+/2b/Tf8z/xb++f7d/sT+sf6h/pD+g/57/nT+ZP5j/mf+ev6c/sr/A/81/1j/hv+q/6X/sf/F/6n/j/+C/2n/Q/8i/wX+7f7a/sv+v/68/rn+tP64/sL+yf7Q/t7+8f8I/yD/PP9Y/3b/lP+z/9P/8gAQAC4ASwBlAIAAlgCrAMMA2gDrAPYA/AEAAQEA+ADrAOIA1AC+AJ8AjwCAAGcASAAcACYALwAnABX//QAoAE0AcQCMAK4A7wEuAWABigGuAcgB1gHoAe8B9AH0AfQB9AH0AfQB9AH0Ae8B6AHYAcoBtQGWAXcBUwErAQUA3wC4AJAAZQA+ACEAGQAG/+j/vv+K/4n/j/+X/63/uf/VAB0AWACGAKoAyQD7ASMBSAFjAXsBjAGWAZoBnQGgAaYBqwGvAbQBuAHAAccBzgHWAd4B4AHiAeUB6gHvAfQB9AH0AfQB9AH0AfQB7wHiAe4B6AHLAZYBpAGaAXUBKgE/AVIBVgFOAWwBjgGtAb4B0QHlAe8B9AH0AfQB9AH0AfQB9AH0AfQB9AH0Ae0B4AHTAcMBswGgAY0BeAFjAUwBNQEcAQQA6gDQALUAmwCAAGQASQAtABL/8f/R/7H/lf94/1r/N/8a/v3+4v7I/q/+l/6B/mz+Wv5I/jr+J/4X/g3+AP35/fD95v3c/dn93P3o/f3+H/5L/of+xP8O/1j/fP+z//UASQBrAGAAcQCfAOAA1wC0AKcAuADdAL4AjwBzAFAAQgAX/9j/4P/p/9P/o/9e/4H/kv+A/0n/J/9R/1//Vf81/1r/s///ADYAXAC+ARMBTwF/AaUBwAHUAeUB7wH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB9AHvAeUB2wHOAb0BqQGOAXMBUgEzAQwA3wCuAHUAOQAJ//0AGQBGAHMAoQDHAPABGAE7AVgBcAGIAZoBrAG7AcgB0gHcAeMB6QHtAfEB8gH0AfQB9AHzAfIB8AHtAeoB5wHiAd4B2QHUAc4ByAHBAboBswGsAaQBnAGTAYsBggF5AW8BZgFdAVMBSQE/ATYBLAEiARgBDgEEAPoA8ADmANwA0gDJAL8AtgCtAKQAmwCSAIoAgQB5AHEAagBiAFsAVQBOAEgAQgA8ADcAMgAuACkAJQAiAB4AGwAZABcAFQATABIAEQARABEAEQASABMAFQAXABkAGwAeACEAJQApAC0AMgA2ADwAQQBHAE0AVABaAGEAaABwAHcAfwCHAJAAmAChAKoAswC8AMUAzwDYAOIA7AD1AP8BCQETAR0BJgEwAToBRAFNAVcBYAFpAXIBewGEAY0BlQGdAaUBrQG0AbsBwgHIAc4B1AHZAd4B4gHmAeoB7QHvAfEB+AH+AgMCBgIGAgcCCQINAg4CDQIQAhECDwIIAfoB5AHLAawBiQFeASsBBADhALEAewBOAEsAQwA6ACcAPgBsAI0AnwC/AQEBNgFfAXQBkwHHAeUB9AH0AfQB9AH0', turns: 16, tank: 3.7, life: { S: 1.8, M: 2.4, H: 4.8 }, km: 3.93, highWear: true, corners: 16, lapT: 74, ot: { avg: 66, pct: 50, runs: 6 }, pit: 8.2, hint: ['tyres', 'aero'], burn: 0.694, lpt: 3.5, wearK: 1.39, blurb: "A long main straight into a quick S, a long back straight and a twisty infield. Mixed weather is common, and overtaking is possible on the long straights.",
      free: true, gen: () => freePts([[1217.0,2900.1],[1181.5,2894.0],[1148.5,2879.3],[1120.3,2856.9],[1098.5,2828.2],[1065.7,2771.3],[1032.8,2714.4],[1000.0,2657.5],[967.1,2600.7],[934.3,2543.8],[901.5,2486.9],[868.6,2430.0],[835.8,2373.1],[802.9,2316.2],[770.1,2259.4],[737.2,2202.5],[704.4,2145.6],[671.6,2088.7],[638.7,2031.8],[605.9,1974.9],[573.0,1918.1],[540.2,1861.2],[507.4,1804.3],[474.5,1747.4],[441.7,1690.5],[408.8,1633.6],[376.0,1576.8],[343.1,1519.9],[340.2,1513.8],[338.0,1507.5],[336.7,1500.9],[327.5,1430.0],[318.4,1359.1],[309.2,1288.3],[300.0,1217.4],[304.7,1180.8],[326.7,1151.3],[360.5,1136.3],[397.2,1139.9],[414.6,1146.3],[452.6,1150.9],[488.7,1137.9],[515.1,1110.2],[526.3,1073.5],[531.4,995.5],[536.4,917.4],[541.4,839.3],[544.6,767.0],[547.7,694.6],[550.8,622.2],[553.9,549.9],[557.0,477.5],[564.6,446.2],[583.6,420.1],[611.0,403.2],[673.5,379.7],[736.0,356.3],[798.6,332.9],[861.1,309.5],[902.3,300.0],[944.5,301.6],[984.8,314.3],[1044.3,342.0],[1103.8,369.8],[1163.2,397.5],[1222.7,425.3],[1254.2,446.1],[1278.3,475.3],[1292.8,510.2],[1310.4,580.5],[1328.0,650.7],[1345.6,721.0],[1363.2,791.3],[1380.7,861.6],[1390.8,886.3],[1407.2,907.4],[1428.8,923.1],[1496.1,958.8],[1563.5,994.6],[1630.8,1030.4],[1647.1,1041.4],[1660.8,1055.4],[1671.4,1071.9],[1701.5,1131.4],[1731.6,1190.8],[1761.6,1250.3],[1791.7,1309.8],[1821.8,1369.3],[1851.8,1428.7],[1881.9,1488.2],[1912.0,1547.7],[1915.6,1555.7],[1918.6,1564.0],[1920.9,1572.5],[1937.0,1642.6],[1953.0,1712.7],[1969.1,1782.8],[1985.1,1853.0],[1987.6,1885.0],[1980.6,1916.4],[1964.7,1944.3],[1941.4,1966.4],[1912.6,1980.8],[1880.9,1986.0],[1758.0,1988.1],[1717.8,1980.0],[1684.6,1955.9],[1664.6,1920.1],[1642.3,1847.2],[1619.9,1774.3],[1597.6,1701.3],[1575.3,1628.4],[1562.0,1601.1],[1540.7,1579.4],[1513.8,1565.4],[1452.2,1544.9],[1390.5,1524.4],[1328.9,1504.0],[1296.4,1498.5],[1263.7,1502.9],[1233.8,1517.0],[1209.6,1539.4],[1193.2,1568.0],[1186.1,1600.2],[1181.6,1669.9],[1177.1,1739.6],[1172.6,1809.3],[1168.1,1879.0],[1169.6,1905.2],[1177.2,1930.2],[1190.6,1952.7],[1233.2,2007.6],[1275.8,2062.6],[1318.4,2117.5],[1360.9,2172.5],[1403.5,2227.4],[1446.1,2282.4],[1488.6,2337.3],[1531.2,2392.3],[1573.8,2447.2],[1587.8,2471.1],[1595.4,2497.7],[1596.0,2525.3],[1589.3,2589.0],[1582.5,2652.7],[1575.8,2716.4],[1569.1,2780.1],[1560.8,2815.2],[1544.1,2847.2],[1519.9,2874.0],[1489.8,2894.0],[1455.7,2905.8],[1419.7,2908.8],[1352.1,2905.9],[1284.6,2903.0]]), laps: 12, ambient: 0.47,
      pal: { bg: '#3a2f22', grass: '#6b5a3e', gravel: '#c2a878', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Anatolia Park', line: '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', turns: 14, tank: 3.8, life: { S: 1.8, M: 2.4, H: 4.8 }, km: 3.84, highWear: true, corners: 14, lapT: 74, ot: { avg: 69, pct: 60, runs: 6 }, pit: 7.8, hint: ['aero', 'tyres'], burn: 0.697, lpt: 3.6, wearK: 1.44, blurb: "Traced from Istanbul Park and driven anticlockwise like the real thing: a plunging first corner, then turn 8, a long, fast four-apex left that punishes the tyres.",
      free: true, gen: () => freePts([[2074.6,121.3],[2055.4,119.7],[2036.3,118.5],[2017.1,117.0],[1998.0,115.8],[1978.8,114.6],[1959.7,113.0],[1940.5,111.8],[1921.4,110.3],[1902.2,109.0],[1883.1,107.5],[1863.9,106.3],[1844.8,105.0],[1825.6,103.6],[1806.5,102.3],[1787.3,100.8],[1768.2,99.6],[1749.0,98.3],[1729.9,97.3],[1711.0,100.1],[1693.4,107.8],[1679.2,120.6],[1669.4,136.9],[1663.8,155.2],[1662.5,174.4],[1661.4,193.6],[1660.7,212.7],[1659.9,231.9],[1659.1,251.1],[1658.4,270.3],[1656.3,289.4],[1652.2,308.1],[1646.0,326.2],[1638.0,343.7],[1628.8,360.6],[1617.9,376.3],[1605.0,390.5],[1591.0,403.7],[1576.1,415.8],[1559.9,426.0],[1542.9,434.9],[1525.7,443.5],[1507.9,450.7],[1489.6,456.4],[1471.0,461.0],[1452.3,465.6],[1433.7,470.2],[1415.1,474.8],[1396.3,479.0],[1377.3,481.8],[1358.3,484.2],[1339.2,486.0],[1320.0,487.5],[1300.8,488.4],[1281.7,489.1],[1262.5,489.6],[1243.3,489.2],[1224.1,488.1],[1205.0,486.2],[1185.9,484.2],[1166.8,482.3],[1147.7,480.4],[1128.6,478.3],[1109.6,475.9],[1090.7,472.4],[1072.0,468.2],[1053.4,463.6],[1034.7,458.9],[1016.1,454.3],[997.6,449.2],[979.3,443.5],[961.2,437.1],[943.6,429.5],[926.0,421.8],[908.1,414.8],[889.6,409.9],[870.5,408.3],[851.3,409.7],[832.7,414.3],[815.3,422.3],[799.1,432.6],[785.0,445.5],[772.9,460.4],[762.7,476.7],[754.8,494.2],[749.5,512.6],[746.1,531.5],[743.0,550.4],[740.2,569.4],[736.1,588.1],[726.8,604.7],[712.7,617.7],[695.5,626.1],[676.6,628.9],[657.8,626.3],[640.1,618.9],[622.3,611.5],[604.4,604.8],[586.1,598.9],[567.7,593.6],[549.0,589.2],[529.9,589.7],[511.7,595.8],[496.0,606.5],[484.2,621.6],[476.6,639.1],[473.9,658.1],[471.9,677.2],[470.0,696.3],[469.1,715.5],[471.3,734.5],[478.6,752.3],[489.5,768.0],[502.5,782.1],[516.3,795.5],[530.4,808.5],[544.4,821.7],[558.3,834.9],[572.3,848.1],[586.4,861.1],[600.2,874.4],[614.3,887.4],[628.2,900.6],[642.2,913.8],[656.1,927.0],[670.3,940.0],[684.1,953.3],[698.2,966.4],[712.1,979.5],[726.2,992.6],[740.0,1005.9],[754.1,1019.0],[768.1,1032.2],[782.0,1045.3],[796.0,1058.5],[810.1,1071.5],[823.9,1084.8],[838.0,1097.9],[852.0,1111.1],[866.0,1124.2],[879.9,1137.5],[894.0,1150.5],[907.9,1163.7],[921.9,1176.9],[935.8,1190.0],[949.6,1203.4],[962.5,1217.6],[974.0,1233.0],[983.5,1249.6],[987.9,1268.2],[986.3,1287.3],[978.6,1304.8],[966.2,1319.4],[950.2,1329.8],[932.3,1336.6],[913.8,1341.7],[894.8,1344.6],[875.6,1345.3],[856.5,1343.8],[837.6,1340.4],[819.2,1335.1],[801.5,1327.7],[784.2,1319.3],[767.0,1310.7],[749.9,1302.0],[732.7,1293.5],[715.6,1284.8],[698.5,1276.1],[681.3,1267.5],[664.3,1258.7],[647.4,1249.5],[630.6,1240.2],[613.9,1230.7],[597.3,1221.1],[580.5,1211.7],[563.8,1202.4],[547.2,1192.7],[530.6,1183.1],[514.2,1173.1],[498.0,1162.8],[481.8,1152.5],[465.4,1142.5],[448.4,1133.6],[430.4,1127.1],[411.3,1125.1],[392.3,1127.0],[373.4,1130.8],[354.6,1134.6],[335.9,1138.8],[317.2,1143.0],[298.5,1147.5],[280.7,1154.6],[265.1,1165.7],[252.1,1179.8],[240.8,1195.3],[229.9,1211.1],[218.8,1226.8],[208.2,1242.8],[198.6,1259.4],[192.4,1277.5],[190.4,1296.5],[192.3,1315.6],[196.1,1334.4],[200.7,1353.1],[205.6,1371.7],[210.8,1390.1],[217.4,1408.1],[225.1,1425.7],[233.2,1443.1],[241.8,1460.3],[251.3,1477.0],[260.7,1493.7],[270.7,1510.1],[282.4,1525.3],[296.7,1538.0],[313.3,1547.7],[331.2,1554.5],[349.6,1559.8],[368.4,1563.7],[387.4,1568.0],[406.6,1568.0],[425.8,1568.0],[445.0,1568.0],[464.2,1568.0],[483.4,1568.0],[502.6,1568.0],[521.8,1568.0],[541.0,1568.0],[560.2,1568.0],[579.4,1568.0],[598.6,1568.0],[617.8,1568.0],[637.0,1568.0],[656.2,1568.0],[675.4,1568.0],[694.6,1568.0],[713.8,1568.0],[733.0,1568.0],[752.2,1568.0],[771.4,1568.0],[790.6,1568.0],[809.8,1568.0],[829.0,1568.0],[848.2,1568.0],[867.4,1568.0],[886.6,1568.0],[905.8,1568.0],[925.0,1568.0],[944.2,1568.0],[963.4,1568.0],[982.6,1568.0],[1001.8,1568.0],[1021.0,1568.0],[1040.2,1568.0],[1059.4,1568.0],[1078.6,1568.0],[1097.8,1568.0],[1117.0,1568.0],[1136.2,1568.0],[1155.3,1568.0],[1174.2,1563.6],[1191.3,1555.2],[1205.7,1542.5],[1215.5,1526.1],[1220.1,1507.5],[1219.9,1488.4],[1215.7,1469.7],[1212.1,1450.8],[1211.3,1431.7],[1214.3,1412.8],[1220.6,1394.7],[1229.7,1377.7],[1240.2,1361.7],[1251.0,1345.8],[1262.0,1330.1],[1272.8,1314.2],[1283.5,1298.2],[1294.5,1282.5],[1305.3,1266.6],[1316.1,1250.8],[1327.0,1235.0],[1337.9,1219.1],[1348.6,1203.3],[1359.7,1187.5],[1370.5,1171.7],[1381.3,1155.8],[1392.3,1140.1],[1403.0,1124.2],[1413.9,1108.3],[1424.8,1092.6],[1435.5,1076.6],[1446.4,1060.8],[1457.3,1045.0],[1468.2,1029.2],[1478.9,1013.3],[1489.9,997.5],[1500.8,981.7],[1511.5,965.8],[1522.6,950.1],[1533.4,934.2],[1544.1,918.3],[1555.1,902.5],[1565.9,886.7],[1576.6,870.8],[1587.6,855.0],[1598.4,839.2],[1609.2,823.3],[1620.2,807.5],[1631.1,791.7],[1643.3,776.9],[1657.1,763.6],[1672.5,752.2],[1688.9,742.1],[1705.7,732.9],[1723.1,724.8],[1741.0,717.9],[1759.5,712.6],[1778.2,708.3],[1797.0,704.4],[1815.8,700.6],[1834.5,696.4],[1853.3,692.6],[1872.1,688.7],[1890.9,684.6],[1909.7,680.7],[1928.5,676.9],[1947.3,672.9],[1966.1,668.9],[1984.9,665.0],[2003.6,661.1],[2022.4,657.1],[2041.2,653.2],[2060.0,649.4],[2078.8,645.2],[2097.6,641.4],[2116.4,637.5],[2135.2,633.4],[2154.0,629.6],[2172.8,625.7],[2191.5,621.5],[2210.3,617.7],[2229.1,613.9],[2247.9,609.7],[2266.7,605.9],[2285.5,602.0],[2304.2,597.9],[2323.1,594.0],[2341.9,590.2],[2360.6,586.0],[2379.4,582.2],[2398.2,578.3],[2417.0,574.4],[2435.8,570.3],[2454.6,566.5],[2473.4,562.5],[2492.2,558.5],[2511.0,554.7],[2529.8,550.8],[2548.5,546.7],[2567.3,542.8],[2586.1,539.0],[2604.9,534.8],[2623.7,531.0],[2642.5,527.2],[2661.3,523.0],[2680.1,519.2],[2698.9,515.3],[2717.6,511.2],[2736.4,507.3],[2755.1,502.8],[2772.0,494.0],[2785.8,480.8],[2794.7,463.9],[2798.0,445.1],[2794.8,426.2],[2786.5,409.0],[2772.5,395.9],[2756.5,385.3],[2742.3,372.6],[2731.7,356.7],[2726.8,338.2],[2727.0,319.1],[2733.5,301.1],[2741.9,283.9],[2749.9,266.4],[2754.2,247.9],[2752.3,228.8],[2744.8,211.3],[2732.1,197.0],[2716.2,186.4],[2697.6,182.1],[2678.5,180.1],[2659.4,178.4],[2640.3,176.5],[2621.2,174.5],[2602.1,172.8],[2583.0,170.9],[2563.9,168.9],[2544.8,167.2],[2525.7,165.2],[2506.6,163.3],[2487.5,161.4],[2468.4,159.6],[2449.3,157.7],[2430.2,155.8],[2411.0,154.0],[2391.9,152.1],[2372.8,150.3],[2353.7,148.4],[2334.6,146.5],[2315.5,144.7],[2296.4,142.8],[2277.3,141.0],[2258.2,139.1],[2239.1,137.3],[2220.0,135.4],[2200.9,133.4],[2181.8,131.7],[2162.7,129.8],[2143.6,127.8],[2124.5,125.8],[2105.3,124.2],[2086.2,122.4]]), laps: 12, ambient: 0.42,
      pal: { bg: '#1f2616', grass: '#3d5a2c', gravel: '#a39a6a', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Gulf Marina', line: '/hz+LP4+/lP+Z/5+/pb+sP7L/ur/Cv8q/0r/cP+W/7z/4gAHAC0AUQB2AJoAvQDeAP0BIAFEAWIBfwGcAcAB4AH4AhUCKgI7AkQCSAJGAjoCHAHzAb4BewEvANUAcQAU/7T/bP80/vD+3f61/q7+tf6w/vL/J/91/9AAHABvALYA9AErAVcBfAGWAakBuwHJAdcB3gHpAe8B9AH0AfQB9AH0AfQB9AH0AfQB9AH0AfQB7wHbAb4BkQFVAQoAtgBbAAX/nv9R/wD+xP6U/mL+VP5D/kr+Zv58/qn+2P8N/0L/bf+i/8//9gAkAFQAgACwAOYBJQFNAXQBmgG1AdUB5QHgAdsB0QHUAc4BzAHMAccBzAHKAc4BzgHKAcwBxwHMAdEB3QHqAe4B9AHmAdYBwwGgAYQBWAEwAQoA3wC1AIMAUQAk//n/0v+s/43/b/9Z/0T/Lf8V/vj+3f7I/r3+tf61/rf+u/7D/s7+2/7o/vX+//8P/yb/M/9B/0n/Vv9s/4P/nf+3/9P/8AAOAC0ASgBoAIQAnwC2AMwA4wD6AQwBHgEuAT4BTwFfAW8BfgGIAZIBngGrAbYBuAG4AbcBtQG5AcYB0gHjAe4B/QINAhsCJwIzAj4CRwJKAkcCNwIRAdUBiAFJAOkArABfABD/wf9p/zP+9/7i/sX+p/6h/or+pv7B/tv/C/8k/13/jP/hAEgAnwDrASoBXAGIAaQBugHNAdcB3wHlAeoB7wH0AfQB9AHzAfIB8QHvAe0B6gHnAeQB4AHdAdgB1AHPAcoBxQHAAboBtAGuAagBogGbAZUBjgGHAYABeQFyAWsBZAFdAVUBTgFHAUABOQExASoBIwEcARUBDwEIAQEA+wD0AO4A6ADiANwA1gDQAMsAxgDAALsAtwCyAK0AqQClAKEAnQCZAJYAkgCPAIwAiQCGAIQAgQB/AH0AewB5AHcAdQB0AHIAcQBwAG4AbQBsAGsAagBpAGgAZwBmAGQAYwBiAGEAXwBeAF0AWwBZAFcAVQBTAFAATQBLAEcARABAADwAOAAzAC4AKQAjAB0AFwAQABAAEAAPAA4AEAATAA8ACwAOAA4AIgBAAF4AhwCuANAA9AEGAQwBDgEFAQAA+wD4APYA9gD4APsA/wEDAQgBDgEUARsBIwErATMBPAFKAVgBZgF3AYgBmQGlAbABtwG9AcMBywHXAd8B4gHeAdwB2wHgAegB8QIEAhoCMAJAAk4CVQJVAkwCOAITAdsBggENAJEABP9f/vv+zP6J/nr+df54/rD+3/8+/6cADwCCANwBGQFVAXMBhwGbAakBtAG6AbcBswGqAZ4BhQFpAUEBDADWAJkAYAAn//D/uP+E/0v/G/7v/sb+qP6E/mn+T/47/i/+JP4f/hz+GP4T/gz+DP4M/gz+DP4M/gz+DP4M/gz+Ev4g/in+Mv48/kf+V/5o/nr+jv6e/q7+wf7U/uj/Av8c/zb/WP97/6L/0gAIADgAaQCfAMwA/QE5AXUBpgHeAhUCQAJmAocCpwKmAqEClQJ1Al4CGAHMAXgBGwDHAG8AFv/U/4j/Pv78/rz+jf5X/j7+Qv45/kD+Of4+/kr+Tf5h/mn+dv6K/pT+pf6z/sH+0f7g/u/+/f8M/xr/I/8s/zP/QP9M/13/cv+R/8T/8wAtAGIAmADQAQUBOQFrAYwBqgHHAdMB5AHoAegB5QHcAdABwwG6AbEBqwGmAaQBogGnAawBswG5Ab8BxQHOAdcB3wHjAeIB4gHlAe8B9wH4AfYB9AHqAdsBygGuAYwBZQEsAPYArgB5AD4AAf/L/4X/Xf8k/vv+1P6t/pX+dP5x/mr+X/5k/lr+Xv5S/kz+Vv5K/lT+Sv5I/k3+Tf5c/l/+aP5r/m3+gf6N/qj+vv7Y/wf/H/9M/2v/jf+v/8T/7QAGACUAQQBZAHUAjgCkAK8AtwC2ALEArwCvAK8ArQCKAFAAGQAA/yT+0v5//k7+QP4+/kn+Z/6Z/tv/KP+D/+EAQQCHANYA+AESASEA9QDNAJAASQAA/6z/W/8X/t/+rf6F/mL+Tv5E/j3+Ov5A/kb+SP5K/j7+L/4i/gz+E/4f/jH+Xf57/sX/B/9O/67//AA+AJMA0gEdAVIBeAGqAbMBzgHLAbkBuwGsAbEBqAGlAbIBqAHBAa8BrgGoAYgBgAFDAQsAzwB/AC//4f+d/1L/G/71/sz+lf6E/l/+Tv5Q/jr+V/5c/m7+jf6g/s7+6P8E/yf/Pf9F/0v/Rv8r/w/+7v68/qr+d/5f/j7+Nf5k/nj+pP7U/wL/Rv+NAAoAbQDFARQBTAF5AZMBrAG9AboBrwGcAX8BVQE7AQ8A4wC8AJkAcQBFABwAAv91/xX+x/59/kT+GP3z/dP9wP28/b79xf3Y/fL+D/44/mP+mf7c/yX/hP/fADoAewDEAP0BHAFEAT0BLQEZAOcAugB8AEQAB//B/4f/Tf8b/uP+rP54/lD+Mv4i/hv+IP42/k/+hP7D/xb/gf/oAEAApQDaAQ8BNQEyATsBIwEaARQBDQEjASoBSQFHAS8BJADuAMcAlgBqAED/+//F/4X/S/8R/tn+rf6J/mn+S/4y/h7+E/4M/gz+DP4M/gz+DP4M/g3+Dv4P/hD+Dv4M/gz+DP4M/gz+DP4M/gz+DP4M/gz+DP4M/gz+DP4M/gz+DP4Q', turns: 16, tank: 3.9, life: { S: 2.5, M: 3.5, H: 7.0 }, km: 3.76, corners: 16, lapT: 73, ot: { avg: 54, pct: 10, runs: 6 }, pit: 7.0, hint: ['engine', 'chassis'], burn: 0.690, lpt: 3.7, wearK: 1.00, blurb: "Traced from Yas Marina: two long straights into heavy stops at the chicane and the hairpin, then a twisty hotel section. Outside the two big stops, passing is very hard.",
      free: true, gen: () => freePts([[1737.9,1051.2],[1729.2,1034.1],[1720.7,1016.9],[1712.3,999.6],[1703.8,982.4],[1695.4,965.1],[1686.7,948.0],[1678.2,930.8],[1669.7,913.6],[1661.2,896.4],[1652.8,879.1],[1644.0,862.0],[1635.6,844.8],[1627.1,827.6],[1618.7,810.3],[1610.3,793.1],[1601.5,776.0],[1593.1,758.7],[1584.6,741.5],[1575.7,724.5],[1564.6,708.9],[1549.8,696.8],[1531.9,690.0],[1512.8,688.9],[1494.3,693.9],[1477.2,702.4],[1460.8,712.4],[1444.6,722.7],[1428.3,732.9],[1412.0,743.0],[1395.7,753.2],[1379.4,763.4],[1363.1,773.5],[1346.9,783.8],[1330.6,793.8],[1314.3,804.1],[1298.0,814.2],[1281.8,824.4],[1265.6,834.8],[1250.2,846.2],[1236.0,859.1],[1224.2,874.2],[1215.4,891.2],[1209.6,909.5],[1207.0,928.5],[1206.4,947.7],[1206.5,966.9],[1207.0,986.1],[1207.7,1005.3],[1207.7,1024.5],[1207.0,1043.7],[1204.6,1062.7],[1201.1,1081.6],[1196.0,1100.1],[1189.4,1118.1],[1181.2,1135.5],[1171.8,1152.2],[1161.3,1168.2],[1148.9,1182.9],[1134.9,1196.0],[1119.7,1207.7],[1103.1,1217.4],[1085.5,1225.0],[1067.2,1230.8],[1048.4,1234.7],[1029.4,1237.1],[1010.2,1238.2],[991.1,1239.2],[971.9,1240.1],[952.7,1241.5],[933.6,1242.9],[914.4,1244.1],[895.3,1245.9],[876.3,1248.6],[857.4,1252.1],[838.6,1256.0],[819.8,1259.9],[801.4,1265.1],[782.9,1270.5],[764.9,1277.2],[747.1,1284.4],[729.6,1292.2],[712.2,1300.4],[695.0,1308.7],[677.6,1316.9],[660.3,1325.4],[643.0,1333.5],[625.7,1341.9],[608.5,1350.3],[591.1,1358.5],[573.9,1367.0],[556.6,1375.3],[539.2,1383.5],[522.0,1392.0],[504.7,1400.4],[487.5,1408.9],[470.2,1417.3],[453.0,1425.7],[435.8,1434.2],[418.5,1442.6],[403.1,1453.9],[391.6,1469.1],[385.4,1487.3],[384.6,1506.3],[389.9,1524.7],[399.9,1541.0],[414.9,1553.0],[431.3,1562.9],[449.1,1568.0],[468.3,1568.0],[487.5,1568.0],[506.7,1568.0],[525.9,1568.0],[545.1,1568.0],[564.3,1568.0],[583.5,1568.0],[602.7,1568.0],[621.9,1568.0],[641.1,1568.0],[660.3,1568.0],[679.5,1568.0],[698.7,1568.0],[717.9,1568.0],[737.1,1568.0],[756.3,1568.0],[775.5,1568.0],[794.7,1568.0],[813.9,1568.0],[833.1,1568.0],[852.3,1568.0],[871.5,1568.0],[890.7,1568.0],[909.9,1568.0],[929.1,1568.0],[948.3,1568.0],[967.5,1568.0],[986.7,1568.0],[1005.9,1568.0],[1025.1,1568.0],[1044.3,1568.0],[1063.5,1568.0],[1082.7,1568.0],[1101.9,1568.0],[1121.1,1568.0],[1140.3,1568.0],[1159.5,1568.0],[1178.7,1568.0],[1197.9,1568.0],[1217.1,1568.0],[1236.3,1568.0],[1255.5,1568.0],[1274.7,1568.0],[1293.9,1568.0],[1313.1,1568.0],[1332.3,1568.0],[1351.5,1568.0],[1370.7,1568.0],[1389.9,1568.0],[1409.1,1568.0],[1428.3,1568.0],[1447.5,1568.0],[1466.7,1568.0],[1485.9,1568.0],[1505.1,1568.0],[1524.3,1568.0],[1543.5,1568.0],[1562.7,1568.0],[1581.9,1568.0],[1601.1,1568.0],[1620.1,1565.7],[1638.9,1561.6],[1657.7,1557.6],[1676.7,1555.6],[1695.9,1555.2],[1715.1,1555.2],[1734.3,1555.2],[1753.5,1555.2],[1772.7,1555.2],[1791.9,1555.2],[1811.1,1555.2],[1830.3,1555.2],[1849.5,1555.2],[1868.7,1555.2],[1887.9,1555.2],[1907.1,1555.2],[1926.3,1555.2],[1945.5,1555.2],[1964.7,1555.2],[1983.9,1555.2],[2003.1,1555.2],[2022.3,1555.2],[2041.5,1555.2],[2060.7,1555.2],[2079.9,1555.1],[2099.1,1554.2],[2118.0,1551.1],[2135.4,1543.2],[2149.8,1530.7],[2160.0,1514.4],[2166.6,1496.4],[2173.0,1478.3],[2181.8,1461.3],[2192.8,1445.6],[2204.3,1430.3],[2216.2,1415.1],[2229.0,1400.8],[2243.0,1387.8],[2258.0,1375.8],[2273.4,1364.3],[2288.5,1352.5],[2303.4,1340.4],[2317.8,1327.6],[2331.8,1314.5],[2345.2,1300.8],[2357.8,1286.3],[2369.8,1271.3],[2381.5,1256.1],[2392.6,1240.4],[2403.3,1224.5],[2413.5,1208.2],[2423.2,1191.7],[2432.1,1174.7],[2440.6,1157.4],[2448.2,1139.8],[2455.4,1122.0],[2462.6,1104.2],[2469.2,1086.2],[2475.8,1068.2],[2482.3,1050.1],[2488.5,1031.9],[2494.9,1013.8],[2501.4,995.8],[2507.8,977.7],[2514.4,959.7],[2521.5,941.8],[2529.8,924.5],[2540.7,908.8],[2554.1,895.0],[2569.9,884.2],[2586.6,874.7],[2603.4,865.5],[2619.7,855.3],[2634.8,843.4],[2648.4,829.9],[2659.8,814.5],[2669.0,797.7],[2675.7,779.7],[2680.2,761.0],[2683.0,742.1],[2684.3,722.9],[2685.1,703.7],[2685.0,684.5],[2684.2,665.3],[2682.7,646.2],[2680.2,627.2],[2676.9,608.3],[2672.2,589.7],[2666.8,571.2],[2661.5,552.8],[2656.9,534.1],[2653.8,515.2],[2652.5,496.1],[2652.7,476.9],[2654.2,457.7],[2656.0,438.6],[2657.9,419.5],[2659.9,400.4],[2661.6,381.3],[2663.8,362.2],[2665.8,343.1],[2667.8,324.1],[2670.1,305.0],[2672.1,285.9],[2674.3,266.8],[2676.2,247.7],[2677.7,228.6],[2678.4,209.4],[2677.3,190.2],[2673.2,171.5],[2666.2,153.7],[2655.9,137.6],[2642.7,123.7],[2627.2,112.4],[2609.7,104.6],[2591.1,100.1],[2571.9,98.6],[2552.9,100.7],[2534.3,105.6],[2516.7,113.2],[2500.5,123.4],[2485.8,135.7],[2473.3,150.2],[2463.1,166.5],[2455.7,184.2],[2451.0,202.8],[2449.0,221.9],[2449.6,241.0],[2452.4,260.0],[2456.3,278.8],[2460.9,297.4],[2465.5,316.1],[2470.1,334.7],[2474.7,353.4],[2479.3,372.0],[2483.9,390.6],[2488.9,409.2],[2493.4,427.8],[2497.8,446.5],[2502.0,465.3],[2505.0,484.2],[2505.3,503.4],[2501.8,522.2],[2493.8,539.6],[2483.5,555.8],[2471.6,570.9],[2459.9,586.1],[2449.0,601.9],[2438.8,618.2],[2428.5,634.3],[2418.4,650.7],[2407.9,666.8],[2398.6,683.5],[2392.1,701.6],[2390.1,720.6],[2392.2,739.6],[2396.7,758.3],[2400.2,777.2],[2400.2,796.3],[2395.0,814.8],[2384.7,830.9],[2370.8,844.0],[2354.4,853.9],[2336.2,859.7],[2317.1,860.6],[2298.6,855.8],[2282.2,846.0],[2269.3,831.9],[2258.9,815.8],[2249.7,798.9],[2240.5,782.1],[2229.8,766.2],[2216.2,752.7],[2199.6,743.2],[2180.9,738.8],[2161.8,739.6],[2143.0,743.5],[2124.6,749.1],[2106.4,755.1],[2088.5,762.1],[2071.6,771.0],[2056.9,783.4],[2046.3,799.3],[2040.7,817.6],[2039.8,836.7],[2042.8,855.7],[2047.5,874.3],[2054.1,892.3],[2061.5,910.0],[2069.9,927.3],[2078.5,944.4],[2087.4,961.4],[2096.1,978.5],[2105.0,995.6],[2113.7,1012.7],[2122.7,1029.6],[2131.5,1046.7],[2140.2,1063.8],[2149.0,1080.9],[2157.9,1097.9],[2166.4,1115.1],[2174.5,1132.5],[2181.3,1150.4],[2186.9,1168.8],[2190.5,1187.6],[2191.2,1206.8],[2188.3,1225.7],[2181.2,1243.5],[2170.9,1259.7],[2158.4,1274.3],[2144.5,1287.5],[2129.8,1299.8],[2114.1,1310.9],[2098.4,1321.9],[2083.1,1333.4],[2069.0,1346.5],[2056.7,1361.2],[2045.5,1376.8],[2033.0,1391.3],[2017.9,1403.1],[2000.2,1410.4],[1981.3,1413.7],[1962.2,1413.4],[1943.4,1409.6],[1926.3,1401.0],[1912.3,1388.0],[1900.9,1372.5],[1891.5,1355.8],[1882.7,1338.7],[1874.2,1321.5],[1865.4,1304.5],[1856.9,1287.2],[1848.2,1270.1],[1839.5,1253.0],[1830.9,1235.9],[1822.2,1218.8],[1813.5,1201.6],[1805.0,1184.4],[1796.3,1167.3],[1787.7,1150.2],[1779.0,1133.0],[1770.3,1115.9],[1761.7,1098.7],[1753.0,1081.7],[1744.5,1064.4]]), laps: 12, ambient: 0.5,
      pal: { bg: '#2a2318', grass: '#5a4c35', gravel: '#c9b98a', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Magdalena Park', line: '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', turns: 17, tank: 4.6, life: { S: 2.7, M: 4.0, H: 8.0 }, km: 3.22, corners: 17, lapT: 61, ot: { avg: 74, pct: 70, runs: 6 }, pit: 7.9, hint: ['engine', 'aero'], burn: 0.683, lpt: 4.4, wearK: 1.05, blurb: "Traced from Mexico City's Hermanos Rodriguez circuit, as a mirror image: a very long main straight into a tight first-corner complex, fast esses, and the slow stadium section before the line. Thin air means little downforce.",
      free: true, gen: () => freePts([[717.8,1568.0],[737.0,1568.0],[756.2,1568.0],[775.4,1568.0],[794.6,1568.0],[813.8,1568.0],[833.0,1568.0],[852.2,1568.0],[871.4,1568.0],[890.6,1568.0],[909.8,1568.0],[929.0,1568.0],[948.2,1568.0],[967.4,1568.0],[986.6,1568.0],[1005.8,1568.0],[1025.0,1568.0],[1044.2,1568.0],[1063.4,1568.0],[1082.6,1568.0],[1101.8,1568.0],[1121.0,1568.0],[1140.2,1568.0],[1159.4,1568.0],[1178.6,1568.0],[1197.8,1568.0],[1217.0,1568.0],[1236.2,1568.0],[1255.4,1568.0],[1274.6,1568.0],[1293.8,1568.0],[1313.0,1568.0],[1332.2,1568.0],[1351.4,1568.0],[1370.6,1568.0],[1389.8,1568.0],[1409.0,1568.0],[1428.2,1568.0],[1447.4,1568.0],[1466.6,1568.0],[1485.8,1568.0],[1505.0,1568.0],[1524.2,1568.0],[1543.4,1568.0],[1562.6,1568.0],[1581.8,1568.0],[1601.0,1568.0],[1620.2,1568.0],[1639.4,1568.0],[1658.6,1568.0],[1677.8,1568.0],[1697.0,1568.0],[1716.2,1568.0],[1735.4,1568.0],[1754.6,1568.0],[1773.8,1568.0],[1793.0,1568.0],[1812.2,1568.0],[1831.4,1568.0],[1850.6,1568.0],[1869.8,1568.0],[1889.0,1568.0],[1908.2,1568.0],[1927.4,1568.0],[1946.6,1568.0],[1965.8,1568.0],[1985.0,1568.0],[2004.2,1568.0],[2023.4,1568.0],[2042.6,1568.0],[2061.8,1568.0],[2081.0,1568.0],[2100.2,1568.0],[2119.4,1568.0],[2138.6,1568.0],[2157.8,1568.0],[2177.0,1568.0],[2196.2,1568.0],[2215.4,1568.0],[2234.6,1568.0],[2253.8,1568.0],[2273.0,1568.0],[2292.2,1568.0],[2311.4,1568.0],[2330.6,1568.0],[2349.8,1568.0],[2369.0,1568.0],[2388.2,1568.0],[2407.4,1568.0],[2426.6,1568.0],[2445.8,1568.0],[2465.0,1568.0],[2484.2,1568.0],[2503.4,1568.0],[2522.6,1568.0],[2541.8,1568.0],[2561.0,1568.0],[2580.1,1568.0],[2593.5,1553.9],[2606.2,1539.6],[2615.4,1522.9],[2618.6,1504.0],[2618.9,1484.9],[2619.0,1465.7],[2621.9,1446.7],[2628.8,1428.8],[2641.4,1414.5],[2657.1,1403.4],[2673.2,1393.0],[2686.8,1379.6],[2695.7,1362.7],[2699.9,1344.0],[2700.5,1324.9],[2700.1,1305.7],[2698.8,1286.5],[2697.3,1267.4],[2694.8,1248.3],[2691.5,1229.4],[2687.4,1210.7],[2682.8,1192.0],[2677.8,1173.5],[2671.9,1155.2],[2665.8,1137.0],[2659.2,1119.0],[2652.0,1101.2],[2644.5,1083.5],[2637.1,1065.8],[2629.7,1048.1],[2622.1,1030.5],[2614.8,1012.7],[2607.4,995.0],[2599.9,977.4],[2592.4,959.7],[2585.0,942.0],[2577.6,924.2],[2570.0,906.6],[2562.6,888.9],[2555.2,871.2],[2547.6,853.6],[2540.1,835.9],[2532.9,818.1],[2525.5,800.4],[2517.8,782.8],[2510.2,765.2],[2502.4,747.6],[2494.4,730.2],[2486.3,712.8],[2478.2,695.4],[2470.1,677.9],[2462.1,660.5],[2454.1,643.0],[2446.0,625.6],[2437.9,608.3],[2429.9,590.8],[2421.8,573.4],[2413.8,555.9],[2405.7,538.6],[2397.5,521.2],[2389.5,503.7],[2381.5,486.3],[2373.5,468.8],[2365.4,451.4],[2357.3,434.0],[2349.2,416.6],[2341.2,399.2],[2333.2,381.7],[2325.6,364.1],[2322.3,345.3],[2323.9,326.2],[2331.3,308.6],[2343.2,293.6],[2358.3,281.9],[2370.3,267.1],[2378.3,249.7],[2380.3,230.7],[2376.7,211.9],[2367.3,195.3],[2354.3,181.2],[2340.7,167.6],[2327.0,154.2],[2313.0,141.1],[2296.5,131.3],[2278.0,126.6],[2258.9,127.7],[2241.2,134.9],[2226.3,146.8],[2216.5,163.2],[2211.2,181.6],[2210.2,200.8],[2210.1,220.0],[2209.9,239.2],[2209.8,258.4],[2209.6,277.6],[2209.3,296.8],[2209.3,316.0],[2209.0,335.2],[2209.0,354.4],[2208.7,373.6],[2208.6,392.8],[2208.3,411.9],[2208.3,431.1],[2208.0,450.3],[2208.0,469.5],[2207.7,488.7],[2207.7,507.9],[2207.4,527.1],[2207.4,546.3],[2207.0,565.5],[2207.0,584.7],[2206.0,603.9],[2202.6,622.8],[2194.4,640.0],[2181.3,653.8],[2165.1,664.1],[2147.8,672.4],[2130.2,680.2],[2112.7,688.1],[2095.6,696.8],[2079.1,706.4],[2063.5,717.7],[2049.1,730.4],[2036.7,745.0],[2025.9,760.9],[2015.9,777.2],[2005.8,793.6],[1994.1,808.8],[1980.2,822.0],[1964.5,832.9],[1947.3,841.4],[1929.1,847.5],[1910.2,851.2],[1891.1,852.6],[1871.9,853.0],[1852.7,853.4],[1833.5,853.6],[1814.3,853.8],[1795.1,854.1],[1775.9,854.4],[1756.7,854.7],[1737.5,854.9],[1718.3,855.3],[1699.2,856.2],[1680.2,858.8],[1662.2,865.3],[1646.6,876.4],[1634.5,891.2],[1624.9,907.8],[1616.2,924.9],[1607.8,942.2],[1599.1,959.3],[1589.0,975.6],[1576.5,990.1],[1561.3,1001.8],[1544.3,1010.8],[1526.7,1018.3],[1508.8,1025.2],[1490.8,1032.0],[1472.8,1038.7],[1454.8,1045.3],[1436.7,1051.8],[1418.7,1058.5],[1400.8,1065.2],[1382.8,1071.9],[1364.6,1078.1],[1346.4,1084.1],[1327.8,1089.2],[1309.1,1093.4],[1290.2,1096.7],[1271.1,1099.0],[1252.0,1100.5],[1232.9,1102.1],[1213.7,1102.5],[1194.5,1102.7],[1175.3,1103.0],[1156.1,1103.0],[1136.9,1103.0],[1117.7,1103.4],[1098.5,1103.4],[1079.3,1103.4],[1060.1,1103.7],[1040.9,1103.7],[1021.7,1103.8],[1002.5,1104.0],[983.3,1104.0],[964.1,1104.2],[944.9,1104.3],[925.7,1104.3],[906.5,1104.6],[887.3,1104.6],[868.1,1104.6],[848.9,1105.0],[829.7,1105.0],[810.5,1105.0],[791.3,1105.3],[772.1,1105.3],[752.9,1105.6],[733.7,1105.6],[714.6,1106.1],[695.7,1109.5],[678.2,1117.2],[664.0,1129.9],[653.9,1146.2],[648.1,1164.5],[643.9,1183.2],[640.1,1202.0],[636.2,1220.8],[632.4,1239.6],[628.6,1258.4],[624.4,1277.2],[619.7,1295.8],[613.9,1314.1],[603.6,1330.1],[588.8,1342.3],[571.0,1349.0],[551.9,1350.2],[533.2,1346.1],[516.4,1336.8],[498.5,1330.1],[479.4,1328.7],[460.4,1331.3],[441.5,1334.7],[422.4,1336.1],[403.2,1336.1],[384.0,1335.7],[364.9,1337.0],[347.1,1343.9],[331.9,1355.6],[320.9,1371.2],[315.1,1389.4],[314.8,1408.5],[319.2,1427.1],[325.9,1445.1],[333.9,1462.6],[342.8,1479.6],[353.2,1495.7],[365.5,1510.4],[379.4,1523.7],[394.5,1535.4],[410.8,1545.6],[428.0,1554.1],[446.1,1560.5],[464.7,1565.1],[483.8,1568.0],[503.0,1568.0],[522.2,1568.0],[541.4,1568.0],[560.6,1568.0],[579.8,1568.0],[599.0,1568.0],[618.2,1568.0],[637.4,1568.0],[656.6,1568.0],[675.8,1568.0],[695.0,1568.0],[714.2,1568.0]]), laps: 12, ambient: 0.4,
      pal: { bg: '#232318', grass: '#4a5530', gravel: '#b0a278', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Strip Circuit', line: 'AggCEwIZAh4CHwIbAhoCEgH+AeYBwQGSAV4BJwDmAKcAeAAjAAT/xf+V/2b/K/8V/vL+9P7l/tj+5v7Z/uj+6/7u/vT+7/8B/wn/HP80/0T/ZP97/57/vv/gAAUAJwBVAH8AsgDPAOgA/gEKAQQA/wEEAP4BDwEXATIBSgFNAWQBbQGHAZwBtwHYAeUB9AHoAdYBxAGVAXUBSwEqARcBCwEQAQAA/QD4AOkA1gCmAHwAPv/4/7v/e/9B/w7+5/6//pb+dv5b/jz+Kf4e/hn+Ev4N/gz+DP4N/g7+Ef4U/hz+JP4v/jr+Rv5S/lz+Z/5z/oD+j/6e/q3+u/7I/tX+4/7x/v//Df8c/yr/N/9E/03/VP9g/23/ef+F/4//mf+g/6f/rP+x/7j/wP/F/8r/zv/S/9P/1P/U/9P/1f/W/9f/1//T/8//yv/F/8H/vf+5/7X/rv+n/5z/kf+J/4D/d/9t/2P/Wf9N/0L/Mv8h/xP/B/77/u7+4f7U/sX+t/6m/pb+if59/nH+Zf5Y/kr+Pv4y/iX+GP4L/gT99f3m/dv92f3c/er9/v4V/jX+Xv6J/sL/Cf9S/6b/7QA/AHIAvQDjAPwBGgD7AOcAuQCIAFz/4f+B/zH+8f7J/rX+r/6y/rn+yP7d/vX/C/8j/zr/WP9y/4z/pv/C/9wAAAAfAD0AawCVALIAwwDIAMwAwADHAMQAugDAALIAzQDkAPsBKQFNAWoBeAF7AXIBVAFOAUwBSgFKAVMBYAFaAVwBUAFCAS4A/wDUAJsAVgAH/7H/gf9E/y//Jv8q/2n/qwAnAKwBEwGEAd4B3gH0AfABywHAAX8BOwDoAIYAL//h/3j/QP7z/sX+xP6o/rv+r/67/sz+zP8C/xz/XP+n//AAWACqAP8BTAGHAbcB3wH0AfQB9AH0AfQB9AH0AfQB9AHxAeoB4gHaAdIBwwGyAZ0BiAFxAVkBQAEmAQ0A8wDaAMAAqACQAHwAaQBZAEoAPAAtACMAGgASAAoABP/9//z/+v/3/+//6f/i/+H/4f/o/+7//gAXADQAWgCBAKkAyADyAQoBKAFEAVkBdwF8AYgBjwGRAZIBlQGZAZABggF3AV4BQgEbAO8AwACdAIQAagBYAEUAMwAjABMADP/9/+z/2//K/7z/q/+V/4f/e/9v/2f/Xf9H/yv/Cf70/tj+zf7J/sD+w/7Q/tz+6v76/xP/If87/1X/bP+P/7P/6QAfAFoAlgDKAP4BJQFIAWABcwF3AWoBVAEvAP8AwQBq//7/d/8j/s3+gf5g/iz+Jv4k/ij+d/7B/yD/jQAKAIcA6wEwAWQBiQGnAb0ByAHSAdUB3gHlAewB9AH0AfQB9AH0AfQB8gHvAesB5gHgAdsB1AHOAccBvwG5AbIBqwGkAZ0BlQGMAYIBdwFsAWEBVgFGATUBIwEQAP0A6QDVAMAArACYAIIAbABVAD8AKgAV////6P/Y/9L/0//V/9H/zf/M/83/yf/E/73/tv+x/6z/rf+v/7r/xv/T/+D/7P/4AAQADwAaACQALgA3AD4ARQBKAE8AUgBVAFUAVABRAE0ATABLAEgARAA+ADgAMgAsACgAJAAgAB0AGwAaABsAHQAdABgAEQAJAAL/+//o/87/9AAXADkAWgB2AJEAqgDCANgA7QEAARMBIwEzAUEBTgFaAWUBbwF4AX8BhgGLAZABlAGXAZkBmwGbAZsBmgGZAZYBlAGQAY0BiAGEAX4BeQFyAWwBZQFeAVcBTwFHAT8BNwEvASYBHQEUAQwBAwD6APEA6ADfANYAzgDFALwAtACsAKQAnACUAIwAhQB+AHcAcABqAGQAXgBYAFMATgBJAEUAQQA9ADoANwA0ADIALwAuACwALAArACsAKwArACwALQAvADAAMwA1ADgAOwA/AEMARwBLAFAAVQBaAGAAZgBsAHIAeQCAAIcAjgCWAJ4ApgCuALYAvgDHANAA2QDhAOsA9AD9AQYBDwEYASIBKwE0AT0BRgFQAVgBYQFqAXMBewGEAYwBlAGcAaMBqwGyAbgBvwHFAcsB0QHWAdsB4AHjAecB8gH8AhACKwJDAlACXQJqAnICcwJwAmMCSwIlAeUBjgEbAIT/2v9R/yL/JP8d/wv+/f8M/yX/Qv+qAAMANgBTAFAAKgAA/8f/gv9T/yb++v7r/tf+3v7t/wL/K/9J/3X/oP/MAAMAMwBrAJ4AyQDsAQ0BIgExAT0BSgFXAWMBbgF0AXkBfQGBAYIBgwGAAXwBeQF2AXQBcwFyAXIBcAFuAWoBZwFjAWABWwFXAVIBTAFGAUEBOwE0AS0BJQEgARsBGAEWARQBEgEQAQ4BDQEMAQwBDQENAQ0BCQEFAQYBCAEIAQkBCAEHAQYBBgEHAQkBCgEMAQ4BEAESARMBEwETARMBEwEQAQ0BCgEGAQIA/gD6APUA7gDnAN4AzwC8AKkAnACPAIEAeQBxAHAAbgByAHYAeAB8AHsAdABuAGUAWwBTAEQAMAAZ//r/0v+s/4b/aP9d/07/Tf9M/1D/Zv9y/5H/q//H/+T/+QAbADgAVQB0AI8ArQDHAN0A9gEJARoBKwE7AUcBUwFeAWkBegGLAZcBnAGiAacBrgG1Ab0BxgHNAdMB1gHcAeQB9w==', turns: 17, tank: 4.0, life: { S: 2.5, M: 3.5, H: 6.7 }, km: 3.70, corners: 17, lapT: 66, ot: { avg: 77, pct: 80, runs: 6 }, pit: 8.6, hint: ['engine', 'fuel'], burn: 0.710, lpt: 3.8, wearK: 1.02, blurb: "Traced from the Las Vegas street circuit: a slow twisty start, then a huge flat-out run down the Strip into a heavy chicane. Walls everywhere and top speed is king.",
      free: true, gen: () => freePts([[2442.9,190.4],[2428.4,177.8],[2413.7,165.5],[2398.9,153.3],[2384.3,140.7],[2369.6,128.4],[2353.5,118.0],[2335.3,112.3],[2316.2,113.0],[2298.2,119.2],[2283.0,130.8],[2272.1,146.5],[2266.3,164.8],[2265.5,183.9],[2268.6,202.8],[2275.2,220.8],[2284.3,237.7],[2294.7,253.8],[2306.2,269.2],[2318.9,283.6],[2332.6,297.0],[2345.7,311.1],[2357.1,326.4],[2365.2,343.7],[2370.2,362.3],[2372.2,381.3],[2370.0,400.4],[2365.0,418.9],[2358.0,436.8],[2348.5,453.4],[2336.5,468.3],[2322.8,481.8],[2307.7,493.6],[2291.7,504.3],[2274.4,512.4],[2256.0,518.1],[2237.1,520.9],[2217.9,521.8],[2198.7,522.6],[2179.5,523.4],[2160.3,524.1],[2141.1,524.6],[2122.0,525.4],[2102.8,526.1],[2083.6,526.9],[2064.4,527.4],[2045.2,528.1],[2026.0,528.9],[2006.8,529.6],[1987.6,530.1],[1968.5,530.9],[1949.3,531.6],[1930.1,532.2],[1910.9,532.9],[1891.7,533.6],[1872.5,534.4],[1853.3,534.8],[1834.2,535.6],[1815.0,536.4],[1795.8,537.1],[1776.6,537.6],[1757.4,538.4],[1738.2,539.1],[1719.0,539.8],[1699.8,540.3],[1680.7,541.1],[1661.5,541.9],[1642.3,542.4],[1623.1,543.1],[1603.9,543.9],[1584.7,544.6],[1565.5,545.1],[1546.4,545.9],[1527.2,546.6],[1508.0,547.4],[1488.8,547.8],[1469.6,548.6],[1450.4,549.4],[1431.2,550.1],[1412.1,550.6],[1392.9,551.4],[1373.7,552.1],[1354.5,552.6],[1335.3,553.3],[1316.1,554.1],[1296.9,554.9],[1277.7,555.3],[1258.6,556.1],[1239.4,556.9],[1220.2,557.6],[1201.0,558.1],[1182.1,555.2],[1164.6,547.5],[1149.9,535.3],[1140.1,518.9],[1134.1,500.7],[1133.4,481.5],[1133.4,462.3],[1133.1,443.1],[1133.1,423.9],[1132.8,404.7],[1132.8,385.5],[1132.5,366.3],[1132.4,347.1],[1132.2,327.9],[1131.8,308.7],[1131.2,289.6],[1130.6,270.4],[1129.1,251.2],[1125.7,232.4],[1119.4,214.2],[1109.1,198.1],[1096.3,183.8],[1082.6,170.3],[1068.2,157.7],[1052.8,146.2],[1036.3,136.4],[1019.1,127.9],[1001.3,120.8],[982.9,115.4],[964.0,112.1],[944.9,110.6],[926.0,113.8],[908.8,122.0],[894.8,135.1],[882.8,150.1],[868.9,163.2],[851.7,171.6],[832.8,174.4],[813.9,171.5],[796.5,163.7],[779.4,155.0],[761.3,148.4],[742.3,147.1],[723.7,151.5],[707.4,161.4],[694.8,175.8],[687.2,193.3],[684.4,212.2],[683.8,231.4],[683.8,250.6],[683.8,269.8],[683.8,289.0],[683.8,308.2],[683.8,327.4],[683.8,346.6],[684.2,365.8],[684.2,385.0],[684.2,404.2],[684.2,423.4],[684.2,442.6],[684.2,461.8],[684.2,481.0],[684.5,500.2],[684.5,519.4],[684.5,538.6],[684.2,557.8],[683.4,577.0],[681.8,596.1],[679.6,615.2],[677.5,634.3],[675.2,653.3],[672.9,672.4],[670.2,691.4],[665.7,710.1],[659.0,728.0],[650.3,745.1],[639.2,760.8],[626.3,775.0],[612.8,788.6],[598.1,801.0],[582.2,811.6],[565.3,820.8],[548.4,830.0],[531.5,838.9],[514.3,847.5],[497.0,856.0],[479.6,864.1],[462.2,872.2],[444.8,880.2],[427.3,888.1],[409.9,896.3],[392.5,904.4],[375.9,914.0],[360.8,925.7],[346.8,938.9],[333.9,953.1],[322.2,968.3],[311.7,984.4],[302.8,1001.4],[295.5,1019.1],[289.1,1037.2],[283.5,1055.6],[278.1,1074.0],[272.7,1092.4],[267.9,1111.0],[264.1,1129.8],[260.8,1148.8],[261.0,1167.9],[266.2,1186.3],[276.4,1202.4],[291.2,1214.7],[308.0,1223.9],[325.6,1231.6],[342.8,1240.0],[360.2,1248.1],[377.4,1256.6],[394.7,1265.0],[412.0,1273.2],[429.3,1281.5],[446.7,1289.8],[463.9,1298.2],[481.1,1306.8],[498.3,1315.4],[515.4,1324.1],[532.5,1332.7],[549.7,1341.4],[566.8,1350.1],[583.8,1359.0],[600.8,1367.8],[617.7,1377.0],[634.5,1386.2],[651.3,1395.5],[668.2,1404.7],[685.0,1413.9],[701.9,1423.1],[718.9,1432.0],[736.1,1440.5],[753.7,1448.1],[771.4,1455.7],[789.2,1462.8],[806.9,1470.2],[824.7,1477.4],[842.8,1483.9],[861.1,1489.5],[879.5,1494.9],[898.0,1500.2],[916.5,1505.3],[935.0,1510.3],[953.6,1515.3],[972.1,1520.2],[990.7,1525.1],[1009.2,1530.1],[1027.9,1534.7],[1046.5,1539.3],[1065.2,1543.9],[1083.9,1548.0],[1102.7,1551.9],[1121.6,1555.4],[1140.5,1558.4],[1159.5,1561.5],[1178.5,1564.3],[1197.5,1568.0],[1216.7,1568.0],[1235.9,1568.0],[1255.1,1568.0],[1274.3,1568.0],[1293.5,1568.0],[1312.7,1568.0],[1331.9,1568.0],[1351.1,1568.0],[1370.3,1568.0],[1389.5,1568.0],[1408.7,1568.0],[1427.9,1568.0],[1447.1,1568.0],[1466.3,1568.0],[1485.5,1568.0],[1504.7,1568.0],[1523.9,1568.0],[1543.1,1568.0],[1562.3,1568.0],[1581.5,1568.0],[1600.7,1568.0],[1619.9,1568.0],[1639.1,1568.0],[1658.3,1568.0],[1677.5,1568.0],[1696.7,1568.0],[1715.9,1568.0],[1735.1,1568.0],[1754.3,1568.0],[1773.5,1568.0],[1792.7,1568.0],[1811.9,1568.0],[1831.1,1568.0],[1850.3,1568.0],[1869.5,1568.0],[1888.7,1568.0],[1907.9,1568.0],[1927.1,1568.0],[1946.3,1568.0],[1965.5,1568.0],[1984.7,1568.0],[2003.9,1568.0],[2023.1,1568.0],[2042.3,1568.0],[2061.5,1568.0],[2080.7,1568.0],[2099.9,1568.0],[2119.1,1568.0],[2138.3,1568.0],[2157.5,1568.0],[2176.7,1568.0],[2195.9,1568.0],[2215.1,1568.0],[2234.3,1568.0],[2253.5,1568.0],[2272.7,1568.0],[2291.9,1568.0],[2311.1,1568.0],[2330.3,1568.0],[2349.5,1568.0],[2368.7,1568.0],[2387.9,1568.0],[2407.1,1568.0],[2426.3,1568.0],[2445.5,1568.0],[2464.7,1568.0],[2483.9,1568.0],[2503.1,1568.0],[2522.3,1568.0],[2541.5,1568.0],[2560.7,1568.0],[2579.9,1568.0],[2599.1,1568.0],[2618.3,1568.0],[2637.5,1568.0],[2653.7,1558.1],[2669.6,1547.4],[2682.7,1533.4],[2690.4,1515.9],[2700.1,1499.4],[2712.3,1484.6],[2724.4,1469.7],[2734.8,1453.6],[2742.7,1436.1],[2748.1,1417.7],[2751.4,1398.8],[2753.0,1379.7],[2753.6,1360.5],[2753.5,1341.3],[2753.3,1322.1],[2753.3,1302.9],[2753.1,1283.7],[2753.0,1264.5],[2753.0,1245.3],[2752.7,1226.1],[2752.6,1206.9],[2752.3,1187.7],[2751.7,1168.5],[2750.9,1149.3],[2750.2,1130.1],[2749.4,1111.0],[2748.6,1091.8],[2747.9,1072.6],[2747.1,1053.4],[2746.6,1034.2],[2745.9,1015.0],[2745.1,995.8],[2744.3,976.7],[2743.6,957.5],[2742.8,938.3],[2742.1,919.1],[2741.8,899.9],[2741.1,880.7],[2740.8,861.5],[2740.5,842.3],[2740.1,823.1],[2739.7,804.0],[2739.2,784.8],[2738.8,765.6],[2738.3,746.4],[2737.9,727.2],[2737.4,708.0],[2736.7,688.8],[2735.9,669.6],[2735.1,650.4],[2734.3,631.3],[2733.1,612.1],[2731.0,593.0],[2727.9,574.1],[2724.8,555.1],[2721.5,536.2],[2718.2,517.3],[2714.4,498.5],[2710.2,479.7],[2706.0,461.0],[2701.5,442.4],[2695.0,424.3],[2686.5,407.1],[2675.5,391.4],[2662.7,377.1],[2648.7,364.0],[2634.0,351.6],[2619.5,339.1],[2604.8,326.7],[2590.0,314.5],[2575.3,302.1],[2560.8,289.6],[2546.1,277.2],[2531.3,265.0],[2516.7,252.5],[2502.0,240.1],[2487.2,227.9],[2472.5,215.5],[2458.0,202.9],[2443.2,190.7]]), laps: 12, ambient: 0.3,
      pal: { bg: '#14161f', grass: '#262a38', gravel: '#7f8494', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Montmelo', line: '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', turns: 14, tank: 3.4, life: { S: 1.8, M: 2.2, H: 4.5 }, km: 4.42, highWear: true, corners: 14, lapT: 81, ot: { avg: 80, pct: 90, runs: 6 }, pit: 7.8, hint: ['aero', 'tyres'], burn: 0.707, lpt: 3.2, wearK: 1.38, blurb: "Traced from Barcelona-Catalunya, as a mirror image: the long main straight, the long turn three, the hairpin at the back and a slow stadium section. Hard on the tyres, but the long straight gives a real chance to pass.",
      free: true, gen: () => freePts([[1041.9,1568.0],[1061.1,1568.0],[1080.3,1568.0],[1099.5,1568.0],[1118.7,1568.0],[1137.9,1568.0],[1157.1,1568.0],[1176.3,1568.0],[1195.5,1568.0],[1214.7,1568.0],[1233.9,1568.0],[1253.1,1568.0],[1272.3,1568.0],[1291.5,1568.0],[1310.7,1568.0],[1329.9,1568.0],[1349.1,1568.0],[1368.3,1568.0],[1387.5,1568.0],[1406.7,1568.0],[1425.9,1568.0],[1445.1,1568.0],[1464.3,1568.0],[1483.5,1568.0],[1502.7,1568.0],[1521.9,1568.0],[1541.1,1568.0],[1560.3,1568.0],[1579.5,1568.0],[1598.7,1568.0],[1617.9,1568.0],[1637.1,1568.0],[1656.3,1568.0],[1675.5,1568.0],[1694.7,1568.0],[1713.9,1568.0],[1733.1,1568.0],[1752.3,1568.0],[1771.5,1568.0],[1790.7,1568.0],[1809.9,1568.0],[1829.1,1568.0],[1848.3,1568.0],[1867.5,1568.0],[1886.7,1568.0],[1905.9,1568.0],[1925.1,1568.0],[1944.3,1568.0],[1963.5,1568.0],[1982.7,1568.0],[2001.9,1568.0],[2021.1,1568.0],[2040.3,1568.0],[2059.5,1568.0],[2078.7,1568.0],[2097.9,1568.0],[2117.1,1568.0],[2136.3,1568.0],[2155.5,1568.0],[2174.7,1568.0],[2193.9,1568.0],[2213.1,1568.0],[2232.3,1568.0],[2251.5,1568.0],[2270.7,1568.0],[2289.9,1568.0],[2309.1,1568.0],[2328.3,1568.0],[2347.5,1568.0],[2366.7,1568.0],[2385.9,1568.0],[2405.1,1568.0],[2424.2,1568.0],[2443.0,1562.1],[2460.6,1554.8],[2475.6,1542.9],[2487.2,1527.6],[2495.5,1510.3],[2500.0,1491.7],[2501.6,1472.6],[2501.8,1453.4],[2502.2,1434.2],[2503.8,1415.1],[2508.0,1396.4],[2514.9,1378.5],[2524.3,1361.8],[2536.5,1346.9],[2550.6,1334.0],[2566.8,1323.7],[2584.3,1315.8],[2602.1,1308.7],[2620.1,1301.8],[2638.0,1294.9],[2655.9,1288.1],[2673.8,1281.1],[2691.7,1274.2],[2709.6,1267.3],[2727.4,1260.1],[2744.6,1251.6],[2761.0,1241.7],[2776.5,1230.3],[2791.2,1218.0],[2804.9,1204.5],[2817.0,1189.6],[2827.8,1173.8],[2837.3,1157.1],[2845.8,1139.9],[2853.0,1122.1],[2858.0,1103.6],[2861.3,1084.6],[2862.7,1065.5],[2862.5,1046.3],[2860.3,1027.3],[2856.8,1008.4],[2851.5,990.0],[2845.4,971.8],[2838.0,954.0],[2829.4,936.9],[2819.6,920.4],[2808.5,904.8],[2796.2,890.0],[2782.9,876.2],[2768.4,863.6],[2753.5,851.5],[2738.1,840.1],[2722.0,829.6],[2705.3,820.2],[2688.1,811.6],[2670.4,804.2],[2652.4,797.4],[2634.2,791.4],[2615.9,785.6],[2597.4,780.5],[2578.8,775.9],[2560.0,771.8],[2541.1,768.6],[2522.0,766.4],[2502.8,765.5],[2483.6,765.1],[2464.4,765.1],[2445.2,765.1],[2426.0,765.1],[2406.8,765.1],[2387.6,765.1],[2368.4,765.1],[2349.2,765.1],[2330.0,765.1],[2310.8,765.1],[2291.6,765.1],[2272.4,765.1],[2253.2,765.1],[2234.0,765.1],[2214.8,765.1],[2195.6,765.1],[2176.4,765.1],[2157.2,765.1],[2138.0,765.1],[2118.8,765.1],[2099.6,765.1],[2080.4,765.1],[2061.2,765.1],[2042.0,765.1],[2022.9,765.7],[2003.8,768.0],[1985.6,773.8],[1968.8,783.1],[1954.1,795.4],[1941.3,809.7],[1931.8,826.3],[1925.5,844.4],[1922.6,863.4],[1922.0,882.5],[1923.9,901.6],[1927.8,920.4],[1934.5,938.4],[1943.5,955.4],[1954.0,971.4],[1966.7,985.8],[1980.8,998.8],[1996.1,1010.3],[2012.1,1021.0],[2028.7,1030.6],[2046.1,1038.8],[2064.2,1045.0],[2082.8,1049.6],[2101.8,1052.5],[2120.9,1054.4],[2140.1,1055.9],[2159.2,1057.0],[2178.4,1057.3],[2197.6,1057.3],[2216.8,1057.0],[2236.0,1057.0],[2255.2,1056.6],[2274.4,1056.6],[2293.6,1056.3],[2312.8,1056.3],[2332.0,1056.1],[2351.2,1056.0],[2370.4,1055.8],[2389.6,1055.7],[2408.8,1055.7],[2428.0,1055.4],[2447.2,1055.4],[2466.4,1055.4],[2485.5,1056.3],[2504.2,1060.6],[2521.4,1069.0],[2535.4,1082.0],[2545.3,1098.4],[2550.4,1116.9],[2549.7,1136.0],[2543.9,1154.2],[2533.3,1170.2],[2519.3,1183.2],[2503.9,1194.6],[2487.9,1205.2],[2471.9,1215.9],[2455.9,1226.4],[2439.9,1237.1],[2423.8,1247.5],[2407.9,1258.3],[2391.8,1268.7],[2375.8,1279.3],[2359.8,1290.0],[2343.8,1300.6],[2327.7,1311.0],[2311.7,1321.6],[2295.7,1332.3],[2279.6,1342.7],[2263.1,1352.5],[2246.0,1361.2],[2228.5,1369.1],[2210.7,1376.3],[2192.6,1382.7],[2174.3,1388.6],[2155.7,1393.5],[2137.1,1397.8],[2118.2,1401.2],[2099.1,1403.5],[2080.0,1404.8],[2060.8,1405.1],[2041.6,1405.1],[2022.4,1405.4],[2003.2,1405.4],[1984.0,1405.4],[1964.8,1405.8],[1945.6,1405.8],[1926.4,1405.8],[1907.2,1405.8],[1888.0,1404.8],[1869.0,1402.2],[1850.7,1396.6],[1834.8,1385.9],[1822.1,1371.6],[1813.3,1354.6],[1808.2,1336.1],[1806.2,1317.0],[1806.1,1297.8],[1806.4,1278.6],[1805.7,1259.5],[1803.3,1240.4],[1799.1,1221.7],[1793.1,1203.5],[1785.2,1186.0],[1775.8,1169.3],[1765.3,1153.1],[1754.6,1137.3],[1743.5,1121.5],[1732.6,1105.8],[1721.7,1089.9],[1710.6,1074.3],[1699.8,1058.4],[1688.9,1042.6],[1677.9,1026.9],[1666.9,1011.1],[1656.1,995.3],[1645.2,979.5],[1634.3,963.7],[1623.4,947.9],[1612.5,932.1],[1601.5,916.3],[1590.7,900.4],[1579.6,884.8],[1568.0,869.5],[1554.9,855.4],[1540.4,842.9],[1524.6,832.0],[1507.8,822.8],[1490.2,815.1],[1471.9,809.5],[1452.9,806.4],[1433.7,805.8],[1414.6,806.6],[1395.6,809.4],[1376.9,813.9],[1358.9,820.3],[1341.5,828.5],[1324.7,837.8],[1308.2,847.6],[1291.8,857.5],[1275.2,867.2],[1258.7,877.1],[1242.2,886.8],[1225.7,896.6],[1209.2,906.5],[1192.6,916.2],[1176.2,926.1],[1159.6,935.8],[1143.1,945.6],[1126.6,955.4],[1110.0,965.1],[1093.6,975.0],[1077.0,984.7],[1060.5,994.5],[1044.1,1004.4],[1027.5,1014.1],[1011.0,1024.0],[994.4,1033.7],[977.9,1043.3],[961.4,1053.2],[944.9,1063.0],[928.3,1072.7],[911.9,1082.6],[895.3,1092.3],[878.8,1102.2],[862.3,1111.9],[845.8,1121.7],[829.3,1131.6],[812.7,1141.3],[796.3,1151.2],[779.7,1160.9],[763.2,1170.7],[746.7,1180.5],[730.2,1190.2],[713.7,1200.1],[697.2,1209.9],[680.6,1219.6],[664.2,1229.5],[647.6,1239.2],[631.0,1248.9],[614.6,1258.8],[598.1,1268.5],[581.6,1278.4],[565.0,1288.1],[548.5,1297.8],[532.0,1307.7],[515.4,1317.4],[498.4,1326.3],[480.9,1334.0],[462.1,1337.3],[443.1,1335.4],[425.7,1327.6],[411.6,1314.6],[401.5,1298.4],[395.9,1280.1],[393.4,1261.1],[393.6,1241.9],[396.1,1222.9],[400.5,1204.2],[406.9,1186.1],[414.8,1168.6],[423.8,1151.7],[434.2,1135.6],[446.1,1120.5],[459.8,1107.0],[474.8,1095.1],[490.9,1084.7],[507.5,1075.1],[524.6,1066.4],[542.5,1059.5],[560.8,1053.6],[579.0,1047.5],[596.9,1040.5],[614.3,1032.5],[630.8,1022.6],[645.1,1009.9],[657.0,994.9],[666.4,978.2],[672.2,959.9],[674.9,941.0],[674.5,921.8],[671.1,902.9],[664.0,885.1],[654.5,868.5],[642.4,853.6],[628.1,840.8],[611.7,830.8],[594.0,823.5],[575.3,819.2],[556.2,818.3],[537.2,821.0],[518.6,825.9],[500.3,831.5],[482.0,837.5],[463.8,843.6],[445.6,849.6],[427.4,855.6],[409.2,861.7],[391.0,867.9],[372.7,873.7],[354.5,879.8],[336.3,886.0],[318.1,892.0],[299.8,897.9],[281.6,904.1],[263.4,910.2],[245.5,917.0],[228.2,925.3],[212.1,935.8],[197.5,948.1],[184.3,962.1],[172.7,977.4],[162.4,993.6],[154.4,1011.0],[148.8,1029.4],[145.6,1048.3],[144.3,1067.4],[144.0,1086.6],[144.0,1105.8],[144.0,1125.0],[144.2,1144.2],[144.3,1163.4],[144.8,1182.6],[145.2,1201.8],[145.9,1221.0],[145.7,1240.2],[145.3,1259.4],[145.0,1278.6],[145.0,1297.8],[144.9,1317.0],[144.6,1336.1],[144.6,1355.3],[144.7,1374.5],[145.2,1393.7],[146.8,1412.9],[150.2,1431.7],[156.1,1450.0],[163.9,1467.5],[174.0,1483.9],[185.7,1499.1],[198.7,1513.1],[213.1,1525.8],[228.8,1536.9],[245.4,1546.6],[262.6,1555.0],[281.0,1560.7],[299.8,1564.4],[318.8,1568.0],[338.0,1568.0],[357.2,1568.0],[376.4,1568.0],[395.6,1568.0],[414.8,1568.0],[434.0,1568.0],[453.2,1568.0],[472.4,1568.0],[491.6,1568.0],[510.8,1568.0],[530.0,1568.0],[549.2,1568.0],[568.4,1568.0],[587.6,1568.0],[606.8,1568.0],[626.0,1568.0],[645.2,1568.0],[664.4,1568.0],[683.6,1568.0],[702.8,1568.0],[722.0,1568.0],[741.2,1568.0],[760.4,1568.0],[779.6,1568.0],[798.8,1568.0],[818.0,1568.0],[837.2,1568.0],[856.4,1568.0],[875.6,1568.0],[894.8,1568.0],[914.0,1568.0],[933.2,1568.0],[952.4,1568.0],[971.6,1568.0],[990.8,1568.0],[1010.0,1568.0],[1029.2,1568.0]]), laps: 12, ambient: 0.44,
      pal: { bg: '#202417', grass: '#455a30', gravel: '#b1a274', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Foundry Loop', turns: 17, tank: 5.5, life: { S: 3.4, M: 4.75, H: 9.8 }, km: 2.64, corners: 17, lapT: 52, ot: { avg: 70, pct: 60, runs: 6 }, pit: 6.1, hint: ['engine', 'chassis'], burn: 0.71, lpt: 5.19, wearK: 1.0, blurb: "The shortest home straight in the game and one of the longest back straights. A tight first corner, a twisty climb, then flat out into a heavy-braking hairpin, a chicane and an infield loop.",
      free: true, gen: () => freePts([[975.5,1393.3],[1005.5,1393.3],[1035.5,1393.3],[1065.5,1393.3],[1095.5,1393.3],[1125.5,1393.3],[1155.5,1393.3],[1185.5,1393.3],[1215.5,1393.3],[1245.5,1393.3],[1275.5,1393.3],[1305.5,1393.3],[1335.5,1393.3],[1365.5,1393.3],[1395.5,1393.3],[1425.5,1393.3],[1455.5,1393.3],[1485.5,1393.3],[1515.5,1393.3],[1521.8,1393.0],[1528.0,1392.0],[1534.1,1390.3],[1539.9,1388.1],[1545.5,1385.2],[1550.8,1381.8],[1555.7,1377.9],[1560.1,1373.4],[1564.1,1368.6],[1567.5,1363.3],[1570.3,1357.7],[1572.6,1351.8],[1574.2,1345.8],[1575.2,1339.6],[1575.5,1333.3],[1575.5,1303.3],[1575.5,1273.3],[1575.5,1243.3],[1576.3,1228.9],[1578.7,1214.6],[1582.7,1200.8],[1588.2,1187.4],[1595.1,1174.7],[1603.3,1162.9],[1612.9,1152.1],[1623.6,1142.4],[1635.2,1133.9],[1647.8,1126.8],[1661.1,1121.1],[1689.3,1110.9],[1717.5,1100.6],[1745.6,1090.3],[1773.8,1080.1],[1802.0,1069.8],[1830.2,1059.6],[1842.2,1054.4],[1853.6,1048.0],[1864.3,1040.4],[1874.0,1031.7],[1882.8,1021.9],[1890.4,1011.3],[1896.8,999.9],[1901.9,987.8],[1907.1,975.8],[1913.5,964.4],[1921.1,953.8],[1929.8,944.0],[1939.6,935.3],[1950.2,927.7],[1961.6,921.3],[1973.7,916.1],[2004.2,905.0],[2034.7,893.9],[2065.3,882.8],[2095.8,871.7],[2126.4,860.5],[2156.9,849.4],[2187.4,838.3],[2218.0,827.2],[2232.3,821.1],[2245.8,813.4],[2258.4,804.3],[2269.9,793.8],[2280.1,782.2],[2289.1,769.5],[2296.5,755.8],[2302.4,741.4],[2306.7,726.5],[2309.2,711.2],[2310.1,695.6],[2310.1,665.6],[2310.1,635.6],[2309.6,625.5],[2307.9,615.5],[2305.3,605.8],[2301.6,596.3],[2296.9,587.3],[2291.3,578.9],[2284.8,571.1],[2277.6,564.1],[2269.6,557.8],[2261.6,551.6],[2254.3,544.5],[2247.9,536.7],[2242.3,528.3],[2237.6,519.3],[2233.9,509.9],[2231.2,500.1],[2229.6,490.1],[2229.1,480.0],[2229.1,450.0],[2229.1,420.0],[2228.4,407.5],[2226.4,395.1],[2223.2,382.9],[2218.7,371.2],[2213.0,360.0],[2206.2,349.5],[2198.2,339.7],[2189.4,330.8],[2179.6,322.9],[2169.1,316.1],[2157.9,310.4],[2146.2,305.9],[2134.0,302.6],[2121.6,300.7],[2109.1,300.0],[2078.5,300.0],[2047.9,300.0],[2017.4,300.0],[1986.8,300.0],[1956.2,300.0],[1925.6,300.0],[1895.1,300.0],[1864.5,300.0],[1833.9,300.0],[1803.4,300.0],[1772.8,300.0],[1742.2,300.0],[1711.7,300.0],[1681.1,300.0],[1650.5,300.0],[1619.9,300.0],[1589.4,300.0],[1558.8,300.0],[1528.2,300.0],[1497.7,300.0],[1467.1,300.0],[1436.5,300.0],[1405.9,300.0],[1375.4,300.0],[1344.8,300.0],[1314.2,300.0],[1283.7,300.0],[1253.1,300.0],[1222.5,300.0],[1192.0,300.0],[1161.4,300.0],[1130.8,300.0],[1100.2,300.0],[1069.7,300.0],[1039.1,300.0],[1008.5,300.0],[978.0,300.0],[947.4,300.0],[916.8,300.0],[886.2,300.0],[855.7,300.0],[825.1,300.0],[794.5,300.0],[764.0,300.0],[733.4,300.0],[702.8,300.0],[672.3,300.0],[641.7,300.0],[611.1,300.0],[580.5,300.0],[550.0,300.0],[544.6,300.3],[539.3,301.1],[534.2,302.6],[529.2,304.5],[524.5,307.0],[520.0,310.0],[515.9,313.4],[512.2,317.3],[508.9,321.5],[506.1,326.0],[503.8,330.9],[502.0,335.9],[500.8,341.1],[500.1,346.4],[500.0,351.8],[500.5,357.1],[501.5,362.4],[503.1,367.5],[505.3,372.4],[507.9,377.0],[511.0,381.4],[514.6,385.4],[537.0,407.7],[559.4,430.1],[581.8,452.5],[604.2,474.9],[626.6,497.3],[649.0,519.7],[671.4,542.1],[693.7,564.5],[716.1,586.9],[738.5,609.3],[760.9,631.7],[783.3,654.1],[791.5,663.3],[798.7,673.3],[804.6,684.1],[809.4,695.5],[812.8,707.4],[814.8,719.5],[815.5,731.8],[816.1,741.0],[817.8,750.0],[820.5,758.7],[824.3,767.0],[829.1,774.9],[833.5,781.9],[837.1,789.4],[839.8,797.3],[841.6,805.4],[842.5,813.7],[842.5,822.0],[841.6,830.3],[839.8,838.4],[837.1,846.3],[833.5,853.8],[829.1,860.9],[824.3,868.7],[820.5,877.0],[817.8,885.8],[816.1,894.8],[815.5,903.9],[815.5,933.9],[815.5,963.9],[815.5,993.9],[815.9,1001.2],[817.1,1008.5],[819.0,1015.5],[821.6,1022.4],[824.9,1028.9],[828.9,1035.1],[833.5,1040.7],[838.7,1045.9],[844.4,1050.5],[850.5,1054.5],[857.1,1057.9],[863.9,1060.5],[871.0,1062.4],[878.2,1063.5],[885.5,1063.9],[918.4,1063.9],[951.2,1063.9],[984.1,1063.9],[1017.0,1063.9],[1049.8,1063.9],[1082.7,1063.9],[1115.5,1063.9],[1121.6,1064.2],[1127.6,1065.2],[1133.5,1066.7],[1139.1,1068.9],[1144.5,1071.7],[1149.6,1075.0],[1154.3,1078.8],[1158.6,1083.1],[1162.5,1087.8],[1165.8,1092.9],[1168.5,1098.3],[1170.7,1104.0],[1172.3,1109.9],[1173.2,1115.8],[1173.5,1121.9],[1173.2,1128.0],[1172.3,1134.0],[1170.7,1139.8],[1168.5,1145.5],[1165.8,1150.9],[1162.5,1156.0],[1158.6,1160.7],[1154.3,1165.0],[1149.6,1168.8],[1144.5,1172.1],[1139.1,1174.9],[1133.5,1177.1],[1127.6,1178.6],[1121.6,1179.6],[1115.5,1179.9],[1085.5,1179.9],[1055.5,1179.9],[1025.5,1179.9],[995.5,1179.9],[965.5,1179.9],[958.2,1180.3],[951.0,1181.4],[943.9,1183.3],[937.1,1186.0],[930.5,1189.3],[924.4,1193.3],[918.7,1197.9],[913.5,1203.1],[908.9,1208.8],[904.9,1214.9],[901.6,1221.4],[899.0,1228.3],[897.1,1235.4],[895.9,1242.6],[895.5,1249.9],[895.5,1281.6],[895.5,1313.3],[896.0,1321.6],[897.3,1329.9],[899.4,1338.0],[902.4,1345.8],[906.2,1353.3],[910.8,1360.3],[916.1,1366.8],[922.0,1372.7],[928.5,1378.0],[935.5,1382.6],[943.0,1386.4],[950.8,1389.4],[958.9,1391.5],[967.2,1392.8]]), homeAt: [1245.5, 1393.3], laps: 12, ambient: 0.45,
      pal: { bg: '#1c1f1a', grass: '#33452f', gravel: '#958e74', stripe: 'rgba(255,255,255,.03)' }
    },
    {
      name: 'Millbrook', turns: 10, tank: 5.3, life: { S: 3.27, M: 4.55, H: 9.37 }, km: 2.73, corners: 10, lapT: 50, ot: { avg: 71, pct: 63, runs: 6 }, pit: 2.6, hint: ['engine', 'aero'], burn: 0.71, lpt: 5.05, wearK: 1.0,
      blurb: "The cheapest pit stop in the game. The pit road leaves before the third-last turn and runs straight down the infield, skipping the last three corners, so a stop costs well under half what it does elsewhere. An extra stop, or a stop under the safety car, is cheap here. Long home and back straights.",
      free: true, gen: () => freePts([[560.0,1524.9],[590.4,1524.9],[620.9,1524.9],[651.3,1524.9],[681.7,1524.9],[712.2,1524.9],[742.6,1524.9],[773.0,1524.9],[803.5,1524.9],[833.9,1524.9],[864.3,1524.9],[894.8,1524.9],[925.2,1524.9],[955.7,1524.9],[986.1,1524.9],[1016.5,1524.9],[1047.0,1524.9],[1077.4,1524.9],[1107.8,1524.9],[1138.3,1524.9],[1168.7,1524.9],[1199.1,1524.9],[1229.6,1524.9],[1260.0,1524.9],[1290.4,1524.9],[1320.9,1524.9],[1351.3,1524.9],[1381.7,1524.9],[1412.2,1524.9],[1442.6,1524.9],[1473.0,1524.9],[1503.5,1524.9],[1533.9,1524.9],[1564.3,1524.9],[1594.8,1524.9],[1625.2,1524.9],[1655.7,1524.9],[1686.1,1524.9],[1716.5,1524.9],[1747.0,1524.9],[1777.4,1524.9],[1807.8,1524.9],[1838.3,1524.9],[1868.7,1524.9],[1899.1,1524.9],[1929.6,1524.9],[1960.0,1524.9],[1966.8,1524.5],[1973.5,1523.5],[1980.1,1521.7],[1986.4,1519.3],[1992.5,1516.2],[1998.2,1512.5],[2003.5,1508.2],[2008.3,1503.4],[2012.6,1498.1],[2016.3,1492.4],[2019.4,1486.3],[2021.8,1480.0],[2023.6,1473.4],[2024.6,1466.7],[2025.0,1459.9],[2025.0,1428.8],[2025.0,1397.7],[2025.0,1366.5],[2025.0,1335.4],[2025.0,1304.3],[2025.0,1273.2],[2025.0,1242.1],[2025.0,1211.0],[2025.0,1179.9],[2025.9,1163.9],[2028.4,1148.1],[2032.6,1132.7],[2038.4,1117.8],[2045.8,1103.6],[2054.7,1090.3],[2064.9,1078.0],[2076.4,1066.9],[2089.0,1057.0],[2115.6,1038.4],[2142.2,1019.7],[2168.8,1001.1],[2195.5,982.4],[2222.1,963.8],[2248.7,945.2],[2275.3,926.5],[2301.9,907.9],[2314.5,898.0],[2326.0,886.9],[2336.2,874.6],[2345.1,861.3],[2352.5,847.1],[2358.3,832.2],[2362.5,816.8],[2365.1,801.0],[2365.9,785.0],[2365.9,753.3],[2365.9,721.7],[2365.9,690.0],[2365.9,658.3],[2365.9,626.7],[2365.9,595.0],[2365.9,563.3],[2365.9,531.7],[2365.9,500.0],[2365.9,468.3],[2365.9,436.7],[2365.9,405.0],[2365.3,394.0],[2363.6,383.2],[2360.8,372.6],[2356.8,362.3],[2351.8,352.5],[2345.9,343.3],[2338.9,334.7],[2331.2,327.0],[2322.6,320.1],[2313.4,314.1],[2303.6,309.1],[2293.4,305.1],[2282.7,302.3],[2271.9,300.6],[2260.9,300.0],[2229.5,300.0],[2198.0,300.0],[2166.6,300.0],[2135.2,300.0],[2103.8,300.0],[2072.3,300.0],[2040.9,300.0],[2025.8,300.9],[2010.9,303.5],[1996.4,307.8],[1982.6,313.8],[1969.5,321.4],[1957.3,330.4],[1945.2,339.4],[1932.1,347.0],[1918.2,353.0],[1903.8,357.3],[1888.9,359.9],[1873.8,360.8],[1843.5,360.8],[1813.2,360.8],[1783.0,360.8],[1752.7,360.8],[1722.5,360.8],[1692.2,360.8],[1661.9,360.8],[1631.7,360.8],[1601.4,360.8],[1571.1,360.8],[1540.9,360.8],[1510.6,360.8],[1480.3,360.8],[1450.1,360.8],[1419.8,360.8],[1389.5,360.8],[1359.3,360.8],[1329.0,360.8],[1298.7,360.8],[1268.5,360.8],[1238.2,360.8],[1207.9,360.8],[1177.7,360.8],[1147.4,360.8],[1117.1,360.8],[1086.9,360.8],[1056.6,360.8],[1026.3,360.8],[996.1,360.8],[965.8,360.8],[935.5,360.8],[905.3,360.8],[875.0,360.8],[868.7,361.2],[862.5,362.1],[856.5,363.8],[850.6,366.0],[845.0,368.9],[839.7,372.3],[834.9,376.2],[830.4,380.7],[826.5,385.6],[823.0,390.8],[820.2,396.4],[817.9,402.3],[816.3,408.4],[815.3,414.6],[815.0,420.8],[815.0,451.2],[815.0,481.5],[815.0,511.8],[815.0,542.1],[815.0,572.4],[815.0,602.8],[815.0,633.1],[815.0,663.4],[815.0,693.7],[815.0,724.1],[815.0,754.4],[815.0,784.7],[815.0,815.0],[815.0,845.4],[815.0,875.7],[815.0,906.0],[815.0,936.3],[815.0,966.6],[815.0,997.0],[815.0,1027.3],[815.0,1057.6],[815.0,1087.9],[815.0,1118.3],[815.0,1148.6],[815.0,1178.9],[815.0,1209.2],[815.0,1239.6],[815.0,1269.9],[814.6,1277.2],[813.5,1284.4],[811.6,1291.5],[808.9,1298.3],[805.6,1304.9],[801.6,1311.0],[797.0,1316.7],[791.8,1321.9],[786.1,1326.5],[780.0,1330.5],[773.5,1333.8],[766.6,1336.4],[759.6,1338.3],[752.3,1339.5],[745.0,1339.9],[715.0,1339.9],[685.0,1339.9],[655.0,1339.9],[625.0,1339.9],[595.0,1339.9],[565.0,1339.9],[558.2,1340.2],[551.5,1341.3],[544.9,1343.1],[538.6,1345.5],[532.5,1348.6],[526.8,1352.3],[521.5,1356.6],[516.7,1361.4],[512.4,1366.7],[508.7,1372.4],[505.6,1378.4],[503.2,1384.8],[501.4,1391.4],[500.4,1398.1],[500.0,1404.9],[500.0,1434.9],[500.0,1464.9],[500.3,1471.1],[501.3,1477.4],[502.9,1483.4],[505.2,1489.3],[508.0,1494.9],[511.5,1500.1],[515.4,1505.0],[519.9,1509.5],[524.7,1513.4],[530.0,1516.8],[535.6,1519.7],[541.5,1521.9],[547.5,1523.6],[553.7,1524.5]]), homeAt: [1260.0, 1524.9], pitEarly: 1247, pitJoin: 550, laps: 12, ambient: 0.45,
      pal: { bg: '#1a1e22', grass: '#2f4a3a', gravel: '#9a9278', stripe: 'rgba(255,255,255,.03)' }
    }
  ];
  const NBASE = TRACKS.length, RND_I = NBASE;      // the hand-made circuits; a generated circuit, when there is one, sits after them and never enters a season
  const BASE_I = () => TRACKS.slice(0, NBASE).map((_, i) => i);
  // ---------- Random circuits ----------
  // A layout is drawn like a turtle (stored units, y down, heading in degrees, left turns positive): a home straight heading east, a left turn up the
  // right-hand side, a left turn onto a top straight heading west, a hairpin down the left-hand side and a last left turn back onto the home straight.
  // Each side is a random run of straights, esses, outward kinks and infield loops whose turns cancel, so the lap always closes: the top straight and
  // the last straight down the left are sized to close it. Layouts that cross themselves, crowd the pits or do not fit are thrown away.
  const RND_NAMES = [['Ashford', 'Redwater', 'Kingsmoor', 'Valle Rossa', 'Northgate', 'Black Pine', 'Sandhaven', 'Coldwell', 'Lindmark', 'Torrelago', 'High Fen', 'Orchard Hill', 'Saltmarsh', 'Grey Abbey', 'Westvale', 'Monte Calvo', 'Brightwater', 'Stonebridge', 'Ravensdale', 'Port Alder'], ['Ring', 'Park', 'Circuit', 'Raceway', 'Speedway', 'Loop', 'GP']];
  function rndLayout(seed) {
    let a = seed >>> 0; const R = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const rr = (lo, hi) => lo + (hi - lo) * R(), pick = (arr) => arr[Math.floor(R() * arr.length)];
    const side = () => { const out = [], n = 3 + Math.floor(R() * 3); let loops = 0;
      for (let k = 0; k < n; k++) {
        const kind = pick(['straight', 'esses', 'esses', 'kink', 'kink', 'loop']);
        if (kind === 'straight') out.push(['S', rr(120, 380)]);
        else if (kind === 'esses') { const r = rr(70, 140), g = rr(35, 70) * (R() < 0.5 ? 1 : -1); out.push(['A', r, g], ['A', r, -g], ['S', rr(60, 180)]); }
        else if (kind === 'kink') { const r = rr(90, 200), g = rr(25, 60); out.push(['A', r, -g], ['S', rr(200, 560)], ['A', r, g]); }      // outward and back: spreads the circuit and makes a fast diagonal
        else if (!loops++) { const r1 = rr(60, 90), r2 = rr(52, 75), L = rr(130, 300); out.push(['A', r1, 90], ['S', L], ['A', r2, -180], ['S', L], ['A', r1, 90]); }      // an infield hairpin loop
      }
      return out; };
    const home = rr(560, 980), t1 = rr(50, 110), top = rr(90, 160), hp = rr(45, 70), deep = R() < 0.55, last = rr(60, 110);
    const right = side(), left = side(), dropL = deep ? rr(260, 560) : 0, dropR = rr(100, 150);
    const segs = (B, D) => [['S', home], ['A', t1, 90], ['S', rr0[0]], ...right, ['S', rr0[1]], ['A', top, 90], ['S', B], ...(deep ? [['A', hp, 135], ['S', dropL], ['A', dropR, -45]] : [['A', hp, 90]]), ['S', rr0[2]], ...left, ['S', D], ['A', last, 90]];
    const rr0 = [rr(80, 260), rr(60, 220), rr(80, 260)];
    const walk = (sg) => { let x = 0, y = 0, h = 0; const pts = [[0, 0]];
      for (const q of sg) {
        if (q[0] === 'S') { const n = Math.max(1, Math.ceil(q[1] / 30)); for (let i = 0; i < n; i++) { x += Math.cos(h * Math.PI / 180) * q[1] / n; y -= Math.sin(h * Math.PI / 180) * q[1] / n; pts.push([x, y]); } }
        else { const n = Math.max(3, Math.ceil(Math.abs(q[2]) / 6)), d = q[2] / n; for (let i = 0; i < n; i++) { const hm = (h + d / 2) * Math.PI / 180, c = 2 * q[1] * Math.sin(Math.abs(d) * Math.PI / 360); x += Math.cos(hm) * c; y -= Math.sin(hm) * c; h += d; pts.push([x, y]); } }
      }
      return { x, y, pts }; };
    const e0 = walk(segs(0, 0)), B = e0.x, D = -e0.y;      // the top straight heads west and the last straight south, so each closes one axis
    if (B < 260 || D < 30) return null;
    const pts = walk(segs(B, D)).pts; pts.pop();
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), W = Math.max(...xs) - Math.min(...xs), H = Math.max(...ys) - Math.min(...ys);
    if (W > 2850 || H > 1480 || Math.max(...ys) > 1) return null;
    const N = pts.length, acc = [0]; for (let i = 1; i < N; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const len = acc[N - 1] + Math.hypot(pts[0][0] - pts[N - 1][0], pts[0][1] - pts[N - 1][1]);
    for (let i = 0; i < N; i++) {
      const [x, y] = pts[i];
      if (x > 8 && x < home - 8 && y < -1 && y > -115) return null;      // nothing over the pit complex
      for (let j = i + 1; j < N; j++) { const sep = Math.min(acc[j] - acc[i], len - (acc[j] - acc[i])); if (sep < 230) continue; if (Math.hypot(pts[j][0] - x, pts[j][1] - y) < 78) return null; }      // no section closer than two track widths to another
    }
    const turns = 4 + [...right, ...left].filter((q) => q[0] === 'A').length + (deep ? 1 : 0);
    const ox = 400 - Math.min(...xs), oy = 300 - Math.min(...ys);
    return { pts: pts.map(([x, y]) => [+(x + ox).toFixed(1), +(y + oy).toFixed(1)]), homeAt: [ox + home / 2, oy], turns, name: pick(RND_NAMES[0]) + ' ' + pick(RND_NAMES[1]), wearK: +rr(0.85, 1.3).toFixed(2), pal: TRACKS[Math.floor(R() * NBASE)].pal, backB: B, home, loop: [...right, ...left].some((q) => q[2] === -180) };
  }
  function makeRandomTrack(seed0) {      // find a layout that builds and drives, then measure it like the hand-made circuits
    const keep = { idx: trackIdx };
    for (let k = 0; k < 400; k++) {
      const seed = (seed0 + k * 7919) >>> 0, L = rndLayout(seed); if (!L) continue;
      const def = { name: L.name, rnd: true, seed, free: true, gen: () => freePts(L.pts), homeAt: L.homeAt, turns: L.turns, corners: L.turns, laps: 12, ambient: 0.45, burn: 0.71, wearK: L.wearK, pal: L.pal, km: 3, lapT: 60, tank: 4, lpt: 7, life: { S: 4, M: 5.5, H: 11 }, pit: 7.5, ot: { avg: 60, pct: 40, runs: 6 }, hint: ['aero', 'engine'], blurb: '' };
      try { def.built = buildTrack(def); } catch (e) { continue; }
      TRACKS[RND_I] = def; applyTrack(RND_I); resetRace();
      const m = measureTrack(); if (!m || m.burn <= 0 || m.wear <= 0) { TRACKS.length = RND_I; continue; }
      const pl = pitLossAt(RND_I), drs = Math.max(0, ...TR.drsZones.map((z) => z.len)), lM = 0.6 / m.wear * 0.885;
      def.lapT = Math.round(m.lap * 1.035); def.lpt = +(100 / m.burn).toFixed(2); def.tank = +(def.lpt / 1.84).toFixed(1); def.km = +(TOTAL * 2.4935e-4).toFixed(2);
      def.life = { S: +(0.72 * lM).toFixed(2), M: +lM.toFixed(2), H: +(2.06 * lM).toFixed(2) }; def.pit = pl ? +(pl.loss * 0.94).toFixed(1) : 7.5; def.highWear = def.wearK >= 1.2;
      const ot = clamp(Math.round(48 + drs / 110), 45, 85); def.ot = { avg: ot, pct: clamp(Math.round((ot - 50) * 3), 0, 100), runs: 6 };
      def.hint = [drs > 2300 ? 'engine' : 'aero', def.wearK > 1.12 ? 'tyres' : L.turns >= 15 ? 'aero' : 'chassis'].filter((h, i, a) => a.indexOf(h) === i); if (def.hint.length < 2) def.hint.push('chassis');
      def.blurb = 'A circuit generated just now: ' + L.turns + ' turns, a ' + Math.round(L.home * TSC * 2.4935e-4 * 1000) + ' m home straight and a ' + Math.round(L.backB * TSC * 2.4935e-4 * 1000) + ' m back straight' + (L.loop ? ', with an infield loop' : '') + (def.highWear ? '. The surface is hard on tyres' : '') + '. Pick it again for a new layout.';
      try { localStorage.setItem('pitstopgp.rnd', String(seed)); } catch (e) {}
      return def;
    }
    TRACKS.length = RND_I; return null;
  }
  TRACKS.forEach((t) => { if (t.lpt) t.lpt *= TANK_K * 1.07 * BAL_FUEL; if (t.life) Object.keys(t.life).forEach((k) => { t.life[k] = +(t.life[k] / BAL_WEAR).toFixed(2); }); });      // x1.07: the measured burn in a race is a little lower than the old figures      // laps a full tank lasts, measured before the tank grew
  let TR = null, TOTAL = 1, PIT, BOX, SLOT_X0, SLOT_Y0, LANE_Y;
  const LOC = { i: 0, d: 0, s: 0 };

  // Minimum-curvature racing line: relax lateral offsets so the driven path is as smooth as the track width allows
  const LINEP = { use: 0.85, len: 0.4, late: 2, lead: 0, wm: 7, rmin: 38, kb: 1, lam: 2e-6, look0: 63, lookK: 0.38, scrub: 1.4, ctrl: 1, ke: 1.3, kpsi: 1, ks: 33, prev: 0.16, dvr: 0.12, dvk: 3, emax: 0.2 };      // found by 100 simulated laps of one circuit, then checked on all eleven: about 1.5% quicker than a pure minimum-curvature line
  const LINE0 = { len: 0.4, late: 2, lead: 84, wm: 10 };     // racing-line settings: weight of the shortest-path term, how far the apex is pushed later (px), how far ahead the driver aims (px), and the margin kept from the track edge (px)
  function lineCurv(pts, N, ds) {                       // curvature of the driven line (circle through the line 15 px either side)
    const k = Math.max(1, Math.round(15 / ds)), X = (i) => pts[i].x + pts[i].nx * pts[i].lo, Y = (i) => pts[i].y + pts[i].ny * pts[i].lo;
    for (let i = 0; i < N; i++) {
      const a = (i - k + N) % N, b = (i + k) % N, ax = X(i) - X(a), ay = Y(i) - Y(a), bx = X(b) - X(i), by = Y(b) - Y(i), la = Math.hypot(ax, ay) || 1e-6, lb = Math.hypot(bx, by) || 1e-6, lc = Math.hypot(X(b) - X(a), Y(b) - Y(a)) || 1e-6;
      pts[i].lk = 2 * Math.abs(ax * by - ay * bx) / (la * lb * lc);
    }
  }
  const LSTEP = 3;
  function setLineFrom(pts, N, ds, o) {                  // offsets sampled every LSTEP points, interpolated to every point
    const M = o.length;
    for (let i = 0; i < N; i++) { const f = i / LSTEP, a = Math.floor(f) % M, b = (a + 1) % M, t = f - Math.floor(f); pts[i].lo = o[a] * (1 - t) + o[b] * t; }
    lineCurv(pts, N, ds);
  }
  function racingLine(pts, N, ds, W, def) {
    W = TW - LINEP.wm;
    if (def && def.line && !LINEP.noBaked) {              // the lap-time-optimised line, worked out offline for this circuit
      const bin = atob(def.line), M = Math.floor(N / LSTEP);
      if (bin.length === 2 * M) { const o = new Float64Array(M); for (let i = 0; i < M; i++) { let v = bin.charCodeAt(2 * i) * 256 + bin.charCodeAt(2 * i + 1); if (v > 32767) v -= 65536; o[i] = v / 20; } setLineFrom(pts, N, ds, o); return; }
    }
    const step = 6, M = Math.floor(N / step), o = new Float64Array(M);
    const px = [], py = [], nx = [], ny = [];
    for (let i = 0; i < M; i++) { const p = pts[i * step]; px.push(p.x); py.push(p.y); nx.push(p.nx); ny.push(p.ny); }
    const qx = new Float64Array(M), qy = new Float64Array(M), dx = new Float64Array(M), dy = new Float64Array(M), lo = new Float64Array(M), hi = new Float64Array(M);
    for (let i = 0; i < M; i++) {                       // a car cannot turn tighter than its steering lock allows: where the corner is tighter than that, the line is kept out from the inside edge
      const a = pts[((i - 2) * step + N) % N], c = pts[((i + 2) * step) % N], cr = a.tx * c.ty - a.ty * c.tx, kk = Math.max(pts[i * step].k, pts[((i - 1) * step + N) % N].k, pts[((i + 1) * step) % N].k), Rc = 1 / Math.max(kk, 1e-5), cap = Math.max(-W, Math.min(W, Rc - LINEP.rmin));
      lo[i] = cr < 0 ? -cap : -W; hi[i] = cr > 0 ? cap : W;
    }
    if (LINEP.oio) cornerShape(pts, N, M, lo, hi, step);
    for (let it = 0, IT = LINEP.mcIt || 15000; it < IT; it++) {
      for (let i = 0; i < M; i++) { qx[i] = px[i] + nx[i] * o[i]; qy[i] = py[i] + ny[i] * o[i]; }
      for (let i = 0; i < M; i++) { const a = (i + M - 1) % M, b = (i + 1) % M; dx[i] = qx[a] - 2 * qx[i] + qx[b]; dy[i] = qy[a] - 2 * qy[i] + qy[b]; }
      for (let i = 0; i < M; i++) {
        const a = (i + M - 1) % M, b = (i + 1) % M;
        const gx = 2 * (dx[a] - 2 * dx[i] + dx[b]), gy = 2 * (dy[a] - 2 * dy[i] + dy[b]);
        let gn = gx * nx[i] + gy * ny[i];
        if (LINEP.len) { const ux = qx[i] - qx[a], uy = qy[i] - qy[a], vx = qx[i] - qx[b], vy = qy[i] - qy[b], lu = Math.hypot(ux, uy) || 1, lv = Math.hypot(vx, vy) || 1; gn += 15 * LINEP.len * ((ux / lu + vx / lv) * nx[i] + (uy / lu + vy / lv) * ny[i]); }       // a pull toward the shortest path
        o[i] = clamp(o[i] - 0.03 * gn, lo[i], hi[i]);
      }
    }
    const lateN = LINEP.late / (step * ds);       // a later apex: the whole line is slid forward along the track
    for (let i = 0; i < N; i++) {
      const f = ((i / step - lateN) % M + M) % M, a = Math.floor(f) % M, b = (a + 1) % M, t = f - Math.floor(f);
      pts[i].lo = o[a] * (1 - t) + o[b] * t;
    }
    lineCurv(pts, N, ds);
  }
  const len0 = (N, ds) => N * ds;
  // Minimum-lap-time line: slide the line about until a quasi-steady-state lap (speed limited by grip with downforce, engine power, drag and brakes) is as quick as it can be.
  // Used offline to bake each circuit's line; this gives the classic out-in-out line with a late apex before straights.
  function cornerShape(pts, N, M, lo, hi, STP) {
    STP = STP || LSTEP;      // the classic racing line for every real corner (40 degrees or more) that has a run-up: set up on the outside, clip the apex on the inside, run out to the outside again
    const h = new Float64Array(N); let u = 0;
    for (let i = 0; i < N; i++) { const a = Math.atan2(pts[i].ty, pts[i].tx); if (i) { let d = a - (h[i - 1] - u); d = Math.atan2(Math.sin(d), Math.cos(d)); h[i] = h[i - 1] + d; } else h[i] = a; u = h[i] - a; }
    const span = 8, H = (i) => h[((i % N) + N) % N] + (i >= N ? h[N - 1] - h[0] + (h[1] - h[0]) : i < 0 ? -(h[N - 1] - h[0] + (h[1] - h[0])) : 0);
    const k = new Float64Array(N); for (let i = 0; i < N; i++) k[i] = H(i + span) - H(i - span);
    const segs = []; let i = 0;
    while (i < N) { if (Math.abs(k[i]) < 0.2) { i++; continue; } const sg = Math.sign(k[i]); let j = i; while (j < N && Math.abs(k[j]) >= 0.2 && Math.sign(k[j]) === sg) j++; const turn = Math.abs(H(j) - H(i)); if (turn > 0.7) { let ap = i; for (let q = i; q < j; q++) if (Math.abs(k[q]) > Math.abs(k[ap])) ap = q; segs.push({ i0: i, i1: j, sg, ap }); } i = j; }
    const all = []; i = 0;                       // every bend (any size), to know how much room there is before and after each corner
    while (i < N) { if (Math.abs(k[i]) < 0.12) { i++; continue; } let j = i; while (j < N && Math.abs(k[j]) >= 0.12) j++; all.push([i, j]); i = j; }
    const prevEnd = (s0) => { let best = -1e9; for (const [a, b] of all) { const e = b <= s0 + 1 ? b : b - N; if (e <= s0 - 2 && e > best) best = e; } return best; };
    const nextStart = (s1) => { let best = 1e9; for (const [a, b] of all) { const st = a >= s1 - 1 ? a : a + N; if (st >= s1 + 2 && st < best) best = st; } return best; };
    const setOut = (p, sg, f) => { const j = Math.round(p / STP); const m = ((j % M) + M) % M, W = Math.min(hi[m], -lo[m]); if (sg > 0) hi[m] = Math.max(lo[m], Math.min(hi[m], -f * W)); else lo[m] = Math.min(hi[m], Math.max(lo[m], f * W)); };
    const setIn = (p, sg, f) => { const j = Math.round(p / STP); const m = ((j % M) + M) % M, W = Math.min(hi[m], -lo[m]); if (sg > 0) lo[m] = Math.min(hi[m], Math.max(lo[m], f * W)); else hi[m] = Math.max(lo[m], Math.min(hi[m], -f * W)); };
    const Fo = LINEP.oioOut || 0.5, Fi = LINEP.oioIn || 0.35, Fx = LINEP.oioExit || 0.35, ramp = (x) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
    for (const c of segs) {
      const kp = Math.abs(k[c.ap]);
      const big = Math.abs(H(c.i1) - H(c.i0)) >= 0.78 && kp >= 0.5, mid = Math.abs(H(c.i1) - H(c.i0)) >= (LINEP.oioDeg || 9) && kp >= (LINEP.oioK || 9); if (!big && !mid) continue; const mf = big ? 1 : (LINEP.oioMidF || 0.6);      // medium corners: the same shape, but not pushed as far out      // only real braking corners (45 degrees or more, radius under about 160 px): fast sweeps are taken on the shortest line
      const room = c.i0 - prevEnd(c.i0), A = Math.min(80, Math.floor(room * 0.65));       // the run-up (track points, 5 px each)
      if (A >= (big ? 30 : 40)) for (let p = c.i0 - A; p <= c.i0; p += STP) { const x = (p - (c.i0 - A)) / A; setOut(p, c.sg, mf * Fo * ramp(x / 0.45) * (x > 0.9 ? ramp((1 - x) / 0.1) * 0.5 + 0.5 : 1)); }      // ease out to the edge, hold it to the turn-in point
      const ap = c.ap + Math.round((c.i1 - c.ap) * 0.25), hw = Math.max(4, Math.round((c.i1 - c.i0) * 0.2));           // a slightly late apex
      if (!big) continue;      // a medium corner: only the set-up on the outside before turn-in; the optimiser finds the apex and exit
      for (let p = ap - hw; p <= ap + hw; p += STP) setIn(p, c.sg, mf * Fi * ramp(1 - Math.abs(p - ap) / hw * 0.7));
      const after = nextStart(c.i1) - c.i1, E = Math.min(70, Math.floor(after * 0.6));
      if (E >= 26) for (let p = c.i1; p <= c.i1 + E; p += STP) { const x = (p - c.i1) / E; setOut(p, c.sg, mf * Fx * ramp((x - 0.2) / 0.4) * ramp((1 - x) / 0.25)); }      // and run out to the edge on the exit
    }
  }
  function optimizeLine(tr, o0, effort) {
    const pts = tr.pts, N = tr.N, ds = tr.ds, M = Math.floor(N / LSTEP), W = TW - LINEP.wm;
    const nc = makeCar(PLAYER_T, 0); nc.fuel = 55; nc.tyre = 'M'; nc.wear = 0.05; nc.temp = 0.6;
    const ro = RUBON; RUBON = false; const muN = gripOf(nc); RUBON = ro; const mrN = massRatio(nc), aG0 = GRIP_G * muN * LINEP.use * (1 - LTK * LINEP.use * LINEP.use), vtop = COMP.M.vmax * 0.97, kd = aG0 * DFK / 90000, pf = 0.67;
    const cx = new Float64Array(M), cy = new Float64Array(M), nx = new Float64Array(M), ny = new Float64Array(M), lo = new Float64Array(M), hi = new Float64Array(M);
    for (let j = 0; j < M; j++) {
      const p = pts[j * LSTEP]; cx[j] = p.x; cy[j] = p.y; nx[j] = p.nx; ny[j] = p.ny; const Wj = (p.w || TW) - LINEP.wm;
      const a = pts[((j - 2) * LSTEP + N) % N], c = pts[((j + 2) * LSTEP) % N], cr = a.tx * c.ty - a.ty * c.tx, kk = Math.max(p.k, pts[((j - 1) * LSTEP + N) % N].k, pts[((j + 1) * LSTEP) % N].k), Rc = 1 / Math.max(kk, 1e-5), cap = Math.max(-Wj, Math.min(Wj, Rc - (LINEP.rcap || LINEP.rmin)));
      lo[j] = cr < 0 ? -cap : -Wj; hi[j] = cr > 0 ? cap : Wj;
    }
    if (LINEP.oioOpt) cornerShape(pts, N, M, lo, hi);      // real corners: in from the outside, an apex on the inside, out to the outside
    const qx = new Float64Array(M), qy = new Float64Array(M), L = new Float64Array(M), kap = new Float64Array(M), v = new Float64Array(M), vc = new Float64Array(M);
    const acc = (u, vv) => { const x = vv / (vtop * 1.02), x2 = x * x, x4 = x2 * x2; return Math.min(Math.min(ACC0, PWR / Math.max(vv, 1)) * mrN ** -1, GRIP_X * muN * dfk(vv) * 0.49) * (1 - Math.min(1, x4 * x4)) * u - DRAGK * vv * vv - ROLLK * vv; };
    function evalT(o) {
      for (let j = 0; j < M; j++) { qx[j] = cx[j] + nx[j] * o[j]; qy[j] = cy[j] + ny[j] * o[j]; }
      for (let j = 0; j < M; j++) {
        const n = (j + 1) % M, nk = (j + LINEP.kb) % M, pv = (j + M - LINEP.kb) % M, ax = qx[j] - qx[pv], ay = qy[j] - qy[pv], bx = qx[nk] - qx[j], by = qy[nk] - qy[j], la = Math.hypot(ax, ay) || 1e-6, lb = Math.hypot(bx, by) || 1e-6, lc = Math.hypot(qx[nk] - qx[pv], qy[nk] - qy[pv]) || 1e-6;
        L[j] = Math.hypot(qx[n] - qx[j], qy[n] - qy[j]); kap[j] = 2 * Math.abs(ax * by - ay * bx) / (la * lb * lc);
        const den = kap[j] - kd; vc[j] = Math.min(vtop, den > 1e-7 ? Math.sqrt(aG0 / den) : 1e4); if (LINEP.kmax && kap[j] > LINEP.kmax) vc[j] = Math.min(vc[j], 30); v[j] = vc[j];      // tighter than the steering lock allows: as good as a wall
      }
      for (let k = 0; k < 2 * M; k++) {                    // forward: how fast can the car accelerate out of each corner
        const j = k % M, n = (j + 1) % M, vj = v[j], aL = GRIP_G * muN * dfk(vj), uu = Math.min(0.999, vj * vj * kap[j] / aL), a = acc(Math.sqrt(1 - uu * uu), vj), v2 = vj * vj + 2 * L[j] * a;
        if (v2 < v[n] * v[n]) v[n] = Math.sqrt(Math.max(v2, 25));
      }
      for (let k = 2 * M - 1; k >= 0; k--) {               // backward: how late the car can brake for each corner
        const j = k % M, n = (j + 1) % M, vn = v[n], aL = GRIP_G * muN * dfk(vn), uu = Math.min(0.999, vn * vn * kap[n] / aL), ab = pf * (Math.min(BRKF / mrN, GRIP_X * muN * dfk(vn)) * Math.sqrt(1 - uu * uu) + DRAGK * WGR * vn * vn + ROLLK * vn), v2 = vn * vn + 2 * L[j] * ab;
        if (v2 < v[j] * v[j]) v[j] = Math.sqrt(v2);
      }
      let T = 0; for (let j = 0; j < M; j++) T += 2 * L[j] / (v[j] + v[(j + 1) % M] + 1e-6);
      return T;
    }
    const o = new Float64Array(M); for (let j = 0; j < M; j++) o[j] = clamp(o0 ? o0[j] : pts[j * LSTEP].lo, lo[j], hi[j]);
    const pen = (o) => { let s = 0; for (let j = 0; j < M; j++) { const d = o[(j + M - 1) % M] - 2 * o[j] + o[(j + 1) % M]; s += d * d; } return LINEP.lam * s; };
    let best = evalT(o) + pen(o); const T0 = best, bump = new Float64Array(M); let seed = 91;
    const rnd1 = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const plan = effort === 'none' ? [] : effort === 'fast' ? [[8, 10, 2], [4, 4, 2]] : [[10, 12, 6], [6, 6, 8], [4, 3, 8], [3, 1.5, 8], [2, 0.75, 6]];
    for (const [w, d, sweeps] of plan) for (let sw = 0; sw < sweeps; sw++) {
      const order = Array.from({ length: Math.ceil(M / Math.max(1, Math.floor(w / 2))) }, (_, i) => (i * Math.max(1, Math.floor(w / 2)) + Math.floor(rnd1() * 2)) % M);
      for (let i = order.length - 1; i > 0; i--) { const k = Math.floor(rnd1() * (i + 1)); [order[i], order[k]] = [order[k], order[i]]; }
      for (const j of order) for (const sg of [1, -1]) {
        const keep = []; for (let k = -w; k <= w; k++) { const m = (j + k + M) % M, nv = clamp(o[m] + sg * d * (1 - Math.abs(k) / (w + 1)), lo[m], hi[m]); keep.push(o[m]); o[m] = nv; }
        const T = evalT(o) + pen(o);
        if (T < best - 1e-9) { best = T; break; } else { for (let k = -w; k <= w; k++) o[(j + k + M) % M] = keep[k + w]; }
      }
    }
    evalT(o); return { o: Array.from(o), T0, T1: best, v: Array.from(v), kap: Array.from(kap), sl: LSTEP * ds };
  }
  function placeFree(raw, homeAt) {                           // a freeform layout: find a straight on its outer edge, turn the whole circuit so that straight is level at the bottom, and drive it anticlockwise
    const rs = (arr, step) => { const m = arr.length, a2 = [0]; for (let i = 0; i < m; i++) a2.push(a2[i] + Math.hypot(arr[(i + 1) % m].x - arr[i].x, arr[(i + 1) % m].y - arr[i].y)); const L = a2[m], K = Math.round(L / step), o = []; let j = 0; for (let k = 0; k < K; k++) { const t = k * L / K; while (a2[j + 1] < t) j++; const f = (t - a2[j]) / ((a2[j + 1] - a2[j]) || 1), A = arr[j], B = arr[(j + 1) % m]; o.push({ x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f }); } return { o, step: L / K }; };
    const find = (arr) => {
      const { o, step } = rs(arr, 8), N = o.length, kap = o.map((_, i) => { const a = o[(i - 3 + N) % N], b = o[i], c = o[(i + 3) % N]; const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x); return Math.abs(cr) / ((Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y) * Math.hypot(c.x - a.x, c.y - a.y)) || 1); });
      let start = kap.findIndex((v) => v > 0.002); if (start < 0) return null; let best = null, run = 0, runI = 0;
      for (let q = 1; q <= N; q++) { const i = (start + q) % N; if (kap[i] < 0.00035) { if (!run) runI = i; run++; } else { if (run && (!best || run > best.len)) best = { i0: runI, len: run }; run = 0; } }
      if (run && (!best || run > best.len)) best = { i0: runI, len: run };
      return { o, step, N, runs: null, kap, start };
    };
    const tryDir = (arr) => {
      const F = find(arr); if (!F) return null; const { o, step, N, kap, start } = F, cand = []; let run = 0, runI = 0;
      for (let q = 1; q <= N; q++) { const i = (start + q) % N; if (kap[i] < 0.00035) { if (!run) runI = i; run++; } else { if (run * step >= 700) cand.push({ i0: runI, len: run }); run = 0; } }
      if (run * step >= 700) cand.push({ i0: runI, len: run });
      cand.sort((a, b) => b.len - a.len);
      if (homeAt) { const hd = (c) => { const m = o[(c.i0 + (c.len >> 1)) % N]; return Math.hypot(m.x - homeAt[0] * TSC, m.y - homeAt[1] * TSC); }; cand.sort((a, b) => hd(a) - hd(b)); }      // a layout can name its home straight (otherwise the longest one on the outer edge is used)
      for (const c of cand) {
        const a = o[c.i0], b = o[(c.i0 + c.len - 1) % N], L = Math.hypot(b.x - a.x, b.y - a.y), tx = (b.x - a.x) / L, ty = (b.y - a.y) / L; let mn = 1e9, mx = -1e9;
        for (const q of o) { const d = (q.x - a.x) * ty - (q.y - a.y) * tx; if (d < mn) mn = d; if (d > mx) mx = d; }
        if (mn >= -4) return { o, c, tx, ty, a, b, ok: 'left' }; if (mx <= 4) return { o, c, tx, ty, a, b, ok: 'right' };
      }
      return null;
    };
    raw = raw.map((q) => ({ x: q.x * TSC, y: q.y * TSC }));      // freeform layouts are stored at the original scale
    let r = tryDir(raw); if (r && r.ok === 'right') { r = tryDir(raw.slice().reverse()); }
    if (!r || r.ok !== 'left') throw new Error('freeform layout has no straight of 700 px on its outer edge');
    const th = Math.atan2(r.ty, r.tx), cs = Math.cos(th), sn = Math.sin(th);
    let pts2 = r.o.map((q) => ({ x: (q.x - r.a.x) * cs + (q.y - r.a.y) * sn, y: -(q.x - r.a.x) * sn + (q.y - r.a.y) * cs }));
    const mnx = Math.min(...pts2.map((q) => q.x)), mxx = Math.max(...pts2.map((q) => q.x)), mny = Math.min(...pts2.map((q) => q.y));
    const dx = WW / 2 - (mnx + mxx) / 2, dy = 490 * WS;
    if (mxx - mnx > WW - 160 || -mny > dy - 70) throw new Error('freeform layout does not fit the map: ' + Math.round(mxx - mnx) + ' x ' + Math.round(-mny));
    pts2 = pts2.map((q) => ({ x: q.x + dx, y: Math.abs(q.y) < 0.8 ? dy : q.y + dy }));
    return pts2;
  }
  const pitRoadLen = (sx0, sx1) => Math.max(60, Math.min(200, Math.floor((sx1 - sx0 - 536 - PIT_IN) / 2) - 8));   // length of the curved entry and exit roads: the pit lane is 536 px and starts PIT_IN px into the straight
  function buildTrack(def) {
    const dense = def.free ? placeFree(def.gen(), def.homeAt) : def.gen(), n = dense.length, acc = [0];
    for (let i = 0; i < n; i++) acc.push(acc[i] + Math.hypot(dense[(i + 1) % n].x - dense[i].x, dense[(i + 1) % n].y - dense[i].y));
    const len = acc[n], N = Math.round(len / DS), ds = len / N, pts = [];
    let j = 0;
    for (let k = 0; k < N; k++) {
      const t = k * ds;
      while (acc[j + 1] < t) j++;
      const f = (t - acc[j]) / ((acc[j + 1] - acc[j]) || 1), a = dense[j], b = dense[(j + 1) % n];
      pts.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, s: k * ds });
    }
    for (let i = 0; i < N; i++) {
      const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N], l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      pts[i].tx = (b.x - a.x) / l; pts[i].ty = (b.y - a.y) / l; pts[i].nx = -pts[i].ty; pts[i].ny = pts[i].tx;
    }
    let maxK = 0;
    for (let i = 0; i < N; i++) {
      const a = pts[(i - 4 + N) % N], b = pts[(i + 4) % N];
      pts[i].k = Math.abs(wrapPi(Math.atan2(b.ty, b.tx) - Math.atan2(a.ty, a.tx))) / (8 * ds);
      maxK = Math.max(maxK, pts[i].k);
    }
    { // wider braking zones: like a real circuit, the run into each heavy-braking corner and its apex are widened (about a third), so cars can go side by side into it
      for (const q of pts) q.w = TW;
      const yS = 490 * WS, sx = pts.filter((q) => Math.abs(q.y - yS) < 0.6).map((q) => q.x), sx0 = sx.length ? Math.min(...sx) : 0, sx1 = sx.length ? Math.max(...sx) : 0;
      const rl0 = pitRoadLen(sx0, sx1), pitA = def.pitEarly ? sx0 - 320 : sx0 + PIT_IN, pitB = def.pitEarly ? sx1 : sx0 + PIT_IN + rl0 + 548 + rl0 + 80, RAMP = 140;      // keep the pit entry and exit roads clear: a widened corner exit or braking zone narrows back smoothly before the pit entry and widens only after the exit
      const KC = 0.0045, KS = 0.0022, X = 11;
      for (let i = 0; i < N && !def.hard; i++) {      // the hard-to-pass circuits stay narrow
        if (pts[i].k < KC || pts[(i - 1 + N) % N].k >= KC) continue;
        let j = 1; while (j * ds < 160 && pts[(i - j + N) % N].k < KC) j++;      // the corner's turn-in
        const j0 = j; while (j < N && pts[(i - j + N) % N].k < KS) j++;
        if ((j - j0) * ds < 400) continue;      // only after a real straight
        let e = 0; while (e < N && pts[(i + e) % N].k >= KC) e++;
        const a = Math.round(300 / ds), b = e + Math.round(80 / ds), rp = Math.round(120 / ds);
        for (let m = -a - rp; m <= b + rp; m++) { const t = m < -a ? (m + a + rp) / rp : m > b ? (b + rp - m) / rp : 1, q = pts[(i + m + N) % N]; let ext = X * (0.5 - 0.5 * Math.cos(Math.PI * clamp(t, 0, 1))); if (q.y > yS - 160 && q.x > pitA - RAMP - 200 && q.x < pitB + RAMP) { const u = q.x < pitA ? (pitA - q.x) / RAMP : q.x > pitB ? (q.x - pitB) / RAMP : 0; ext = Math.min(ext, X * (0.5 - 0.5 * Math.cos(Math.PI * clamp(u, 0, 1)))); } q.w = Math.max(q.w, TW + ext); }
      }
    }
    racingLine(pts, N, ds, TW - 16, def);
    let drs = null, drsZones = [];                     // DRS zones: the longest straights, from just after the corner exit to the braking point (up to two)
    { const runs = []; let first = pts.findIndex((q) => q.k >= 0.0012); if (first < 0) first = 0; let run = 0, runI = 0;
      for (let q = 1; q <= N; q++) { const i = (first + q) % N; if (pts[i].k < 0.0012) { if (!run) runI = i; run++; } else { if (run) runs.push({ i0: runI, len: run }); run = 0; } }
      if (run) runs.push({ i0: runI, len: run });
      runs.sort((a, b) => b.len - a.len);
      runs.forEach((rn, idx) => { if (drsZones.length >= 2) return; const L = rn.len * ds; if (L < (idx ? 520 : 450)) return; const len = L - 15 - 105; if (len < (idx ? 330 : 250)) return; drsZones.push({ s0: (pts[rn.i0].s + 15) % len0(N, ds), len }); });
      drs = drsZones[0] || null; }
    const yS = 490 * WS, mainY = pts.some((q) => Math.abs(q.y - yS) < 0.6) ? yS : Math.max(...pts.map((q) => q.y));      // the main straight is laid along a fixed line at the bottom; a tight corner's curve can dip a pixel below it, which must not be mistaken for the straight
    const tr = { def, pts, N, ds, total: len, pal: def.pal, mainY, maxK, drs, drsZones };
    { let cn = 0, inC = false, run = 0; for (let i = 0; i < N; i++) { const hot = pts[i].lk > 0.0022; if (hot) { run++; if (!inC && run >= 6) { inC = true; cn++; } } else { run = 0; inC = false; } } tr.corners = cn; }
    const sx = pts.filter((q) => Math.abs(q.y - mainY) < 0.6).map((q) => q.x), sx0 = Math.min(...sx), sx1 = Math.max(...sx);   // extent of the main straight
    const rl = pitRoadLen(sx0, sx1);
    tr.pitX0 = sx0 + PIT_IN + rl; tr.rl = rl;
    const nearest = (x, y) => { let bi = 0, bd = 1e12; for (let i = 0; i < N; i++) { const dd = (pts[i].x - x) ** 2 + (pts[i].y - y) ** 2; if (dd < bd) { bd = dd; bi = i; } } return bi; };
    if (def.pitEarly) {      // the pit road leaves the inside of the last corner before the corner, so the lane can start right at the corner exit
      const iS = nearest(sx0, mainY), iE = (iS - Math.round(def.pitEarly / ds) + N) % N;
      const e = pts[iE], ex = e.x - e.nx * ((e.w || TW) - 2);
      tr.early = { i: iE }; tr.pitX0 = Math.max(sx0 + PIT_EARLY_IN, ex + (def.pitJoin || 240)); tr.entryS = pts[iE].s;      // the lane starts past the point where the road comes down
    }
    const finishX = tr.pitX0 + 360 + tr.rl + 60;       // the line sits just after the pit exit
    tr.finishS = pts[nearest(finishX, mainY)].s;
    if (!def.pitEarly) tr.entryS = pts[nearest(tr.pitX0 - tr.rl, mainY)].s;
    tr.exitS = pts[nearest(tr.pitX0 + 6 + SLOT_N * PITCH - SLOT_GAP + 6 + tr.rl, mainY)].s;
    tr.trapS = pts[nearest(finishX - 350, mainY)].s;
    {                                                  // map for the corner of the screen
      const bx0 = Math.min(...pts.map((q) => q.x)), bx1 = Math.max(...pts.map((q) => q.x)), by0 = Math.min(...pts.map((q) => q.y)), by1 = Math.max(...pts.map((q) => q.y));
      const k = Math.min(184 / (bx1 - bx0), 104 / (by1 - by0)), c = document.createElement('canvas'); c.width = 400; c.height = 250;
      const g = c.getContext('2d'); g.scale(2, 2);
      const ox = 8 + (184 - (bx1 - bx0) * k) / 2, oy = 10 + (104 - (by1 - by0) * k) / 2;
      g.fillStyle = 'rgba(10,13,18,.82)'; g.beginPath(); g.roundRect(0, 0, 200, 125, 8); g.fill();
      g.strokeStyle = '#6b7684'; g.lineWidth = 4; g.lineJoin = 'round'; g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(ox + (q.x - bx0) * k, oy + (q.y - by0) * k) : g.moveTo(ox + (q.x - bx0) * k, oy + (q.y - by0) * k))); g.closePath(); g.stroke();
      tr.mini = { c, k, bx0, by0, ox, oy };
      const rc = document.createElement('canvas'); rc.width = 776; rc.height = 488;      // weather radar: the whole map around the circuit
      const rg = rc.getContext('2d'); rg.scale(2, 2);
      const rk = Math.min(372 / WW, 210 / WH), rox = (388 - WW * rk) / 2, roy = 30 + (214 - WH * rk) / 2;
      rg.fillStyle = 'rgba(10,13,18,.9)'; rg.beginPath(); rg.roundRect(0, 0, 388, 244, 8); rg.fill();
      rg.fillStyle = 'rgba(30,42,56,.9)'; rg.fillRect(rox, roy, WW * rk, WH * rk);
      rg.strokeStyle = 'rgba(255,255,255,.12)'; rg.lineWidth = 1; rg.beginPath();
      for (let i = 1; i < 4; i++) { rg.moveTo(rox + WW * rk * i / 4, roy); rg.lineTo(rox + WW * rk * i / 4, roy + WH * rk); rg.moveTo(rox, roy + WH * rk * i / 4); rg.lineTo(rox + WW * rk, roy + WH * rk * i / 4); }
      rg.stroke();
      rg.strokeStyle = '#8b95a3'; rg.lineWidth = 3; rg.lineJoin = 'round'; rg.beginPath(); pts.forEach((q, i) => (i ? rg.lineTo(rox + q.x * rk, roy + q.y * rk) : rg.moveTo(rox + q.x * rk, roy + q.y * rk))); rg.closePath(); rg.stroke();
      rg.fillStyle = 'rgba(255,255,255,.55)'; rg.font = '700 11px "Barlow Condensed", Arial Narrow, sans-serif'; rg.fillText('WEATHER RADAR', 10, 18); rg.textAlign = 'right'; rg.fillText('X to close', 378, 18);
      tr.radar = { c: rc, k: rk, ox: rox, oy: roy };
    }
    return tr;
  }
  function checkTrack(tr) {
    const P = tr.pts, N = tr.N, far = Math.round(300 / DS);
    let minSep = 1e9, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < N; i++) {
      x0 = Math.min(x0, P[i].x); x1 = Math.max(x1, P[i].x); y0 = Math.min(y0, P[i].y); y1 = Math.max(y1, P[i].y);
      for (let j = i + far; j < N; j += 2) { const d = Math.hypot(P[i].x - P[j].x, P[i].y - P[j].y); if (Math.min(j - i, N - (j - i)) > far) minSep = Math.min(minSep, d); }
    }
    return { name: tr.def.name, lap: Math.round(tr.total), minRadius: Math.round(1 / tr.maxK), minSep: Math.round(minSep), x: [Math.round(x0 - WALL), Math.round(x1 + WALL)], y: [Math.round(y0 - WALL), Math.round(y1 + WALL)] };
  }

  function locGrid() {                                 // the track's points bucketed into 64 px squares, so finding the nearest one only looks nearby
    const G = 64, P = TR.pts; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of P) { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y; }
    const nx = Math.floor((x1 - x0) / G) + 1, ny = Math.floor((y1 - y0) / G) + 1, cells = Array.from({ length: nx * ny }, () => []);
    P.forEach((p, i) => cells[Math.floor((p.y - y0) / G) * nx + Math.floor((p.x - x0) / G)].push(i));
    return (TR._grid = { G, x0, y0, nx, ny, cells });
  }
  function locate(x, y) {
    const P = TR.pts, N = TR.N, g = TR._grid || locGrid(); let bi = -1, bd = 1e12;
    const cx = Math.floor((x - g.x0) / g.G), cy = Math.floor((y - g.y0) / g.G);
    for (let gy = cy - 1; gy <= cy + 1; gy++) { if (gy < 0 || gy >= g.ny) continue; for (let gx = cx - 1; gx <= cx + 1; gx++) { if (gx < 0 || gx >= g.nx) continue; for (const i of g.cells[gy * g.nx + gx]) { const dx = x - P[i].x, dy = y - P[i].y, dd = dx * dx + dy * dy; if (dd < bd || (dd === bd && i < bi)) { bd = dd; bi = i; } } } }
    if (bi < 0 || bd > g.G * g.G) { bi = 0; bd = 1e12; for (let i = 0; i < N; i++) { const dx = x - P[i].x, dy = y - P[i].y, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; bi = i; } } }      // far from the track: look everywhere
    const p = P[bi], dx = x - p.x, dy = y - p.y;
    LOC.i = bi; LOC.d = dx * p.nx + dy * p.ny; LOC.s = p.s + dx * p.tx + dy * p.ty;
    return LOC;
  }
  function posAt(s, o) {
    s = ((s % TOTAL) + TOTAL) % TOTAL;
    const f = s / TR.ds, i = Math.floor(f) % TR.N, r = f - Math.floor(f), a = TR.pts[i], b = TR.pts[(i + 1) % TR.N];
    return { x: a.x + (b.x - a.x) * r + (a.nx + (b.nx - a.nx) * r) * o, y: a.y + (b.y - a.y) * r + (a.ny + (b.ny - a.ny) * r) * o };
  }
  const headAt = (s) => { const p = TR.pts[Math.floor((((s % TOTAL) + TOTAL) % TOTAL) / TR.ds) % TR.N]; return Math.atan2(p.ty, p.tx); };
  function twAt(s) { s = ((s % TOTAL) + TOTAL) % TOTAL; const f = s / TR.ds, i = Math.floor(f) % TR.N, t = f - Math.floor(f); return (TR.pts[i].w || TW) * (1 - t) + (TR.pts[(i + 1) % TR.N].w || TW) * t; }      // half the track width here
  function lineOff(s) {
    s = ((s % TOTAL) + TOTAL) % TOTAL;
    const f = s / TR.ds, i = Math.floor(f) % TR.N, t = f - Math.floor(f);
    return TR.pts[i].lo * (1 - t) + TR.pts[(i + 1) % TR.N].lo * t;
  }
  function curvAhead(s, dist, onLine) {
    s = ((s % TOTAL) + TOTAL) % TOTAL;
    let i = Math.floor(s / TR.ds), m = 0;
    for (let k = 0; k < dist / TR.ds; k += 2) { const q = TR.pts[(i + k) % TR.N]; m = Math.max(m, onLine ? q.lk : q.k); }
    return m;
  }
  // the pit lane plus the entry road: a wedge that leaves the track at a shallow angle and runs into the lane
  // the entry and exit roads are curved bands (S-bends) between the track edge and the pit lane
  const ROAD_HW = 18, DRAW_HW = 13, ROAD_N = 40, RD = { kind: 0, t: 0 };     // cars may overlap the fences a little before they count as leaving the road
  function roadAt(x, y) {
    if (x < PIT.xa - ROAD_HW || x > PIT.xb + ROAD_HW || y < PIT.ry0 - ROAD_HW || y > PIT.y1 + ROAD_HW) return null;
    for (let k = 0; k < 2; k++) {
      if (k ? x < PIT.x1 - 2 : x > PIT.x0 + 2) continue;      // each road ends where the lane begins
      const pts = k ? PIT.outRoad : PIT.inRoad; let bi = -1, bd = ROAD_HW * ROAD_HW;
      for (let i = 0; i < pts.length; i++) { const dx = x - pts[i].x, dy = y - pts[i].y, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; bi = i; } }
      if (bi >= 0) { RD.kind = k; RD.t = bi / (pts.length - 1); return RD; }
    }
    return null;
  }
  function nearestIdx(pts, x, y) { let bi = 0, bd = 1e12; for (let i = 0; i < pts.length; i++) { const dx = x - pts[i].x, dy = y - pts[i].y, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; bi = i; } } return bi; }
  const nearInRoad = (x, y, m) => { if (!TR.early || x < PIT.xa - m || x > PIT.x0 + m || y < PIT.ry0 - m || y > PIT.y1 + m) return false; for (const q of PIT.inRoad) if ((q.x - x) ** 2 + (q.y - y) ** 2 < m * m) return true; return false; };      // an early pit road across the infield
  const nearPit = (x, y) => (x >= PIT.xa - 10 && x <= PIT.xb + 10 && y >= PIT.y0 - 50 && y <= PIT.y1) || nearInRoad(x, y, ROAD_HW + 14);   // keeps the wall from throwing a car across the infield
  const inPit = (x, y) => (x >= PIT.x0 && x <= PIT.x1 && y >= PIT.y0 && y <= PIT.y1) || roadAt(x, y) !== null;
  const slotCx = (i) => SLOT_X0 + i * PITCH + SLOT_W / 2;
  const slotCy = () => SLOT_Y0 + SLOT_H / 2;

  // ---------- Pre-rendered circuit ----------
  const mk = (k = 1) => { const c = document.createElement('canvas'); c.width = Math.round(WW * RS * k); c.height = Math.round(WH * RS * k); const g = c.getContext('2d'); g.scale(RS * k, RS * k); return [c, g]; };
  const [trackC, tg] = mk();
  const LITE = !!(SET.low || matchMedia('(pointer: coarse)').matches) && !window.__fullGfx;      // phones keep one big track image instead of three: their graphics memory is small, and running out makes every frame slow
  const [skidC, sg] = mk(LITE ? 0.0005 : 0.5);                         // skid-mark archive at half resolution (only copied in when the rubber is repainted)
  const [baseC, bsg] = mk(LITE ? 0.0005 : 1);                           // the bare circuit; trackC = bare circuit + rubber + skid marks, so each frame copies one layer
  const SLOT_COL = ['#f72585', '#4361ee', '#2ec4b6', '#ffb703', '#9b5de5', '#8ac926', '#ff6f59', '#4cc9f0', '#fb8500', '#d00000', '#b5838d', '#80ed99'];

  // ---------- Scenery: everything off the track ----------
  const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16), c = (v) => Math.max(0, Math.min(255, Math.round(v * f))); return 'rgb(' + c(n >> 16) + ',' + c((n >> 8) & 255) + ',' + c(n & 255) + ')'; };
  const DECOR = { 'Anatolia Park': 'tree', 'Gulf Marina': 'sea', 'Magdalena Park': 'tree', 'Strip Circuit': 'city', 'Montmelo': 'tree', 'Old Marina': 'tree', 'Paulista Park': 'rock', 'Old Marina': 'tree', 'Lakeside GP': 'lake', 'Alpine Ring': 'pine', 'Silver Sweep': 'lake', 'Hungary Park': 'tree', 'Ridgeline': 'pine', 'Desert Arena': 'rock', 'Autodromo Veloce': 'tree', 'Castle Run': 'city', 'Arrowhead': 'pine', 'Redstone Ramp': 'rock', 'The Chimney': 'city', 'Cobalt Hill': 'tree', 'Sprint Park': 'tree', 'Ridgeway': 'pine', 'Old Quarter': 'city', 'Sunrise Sweep': 'lake', 'Ardennes': 'pine', 'Harbour Street': 'city', 'Serpent': 'rock', 'Switchback Pass': 'pine', 'Lakeshore': 'lake', 'Coast Road': 'sea', 'Bowl Ring': 'tree', 'Hairpin Bay': 'tree', 'Rocket Mile': 'tree', 'Midnight Esses': 'tree', 'Grand Finale': 'tree' };
  function paintScenery(g, pal, P) {
    let seed = 0; for (const ch of TR.def.name) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const rnd1 = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const kind = DECOR[TR.def.name] || 'tree', CELL = 160, grid = new Map();
    P.forEach((q) => { const key = Math.floor(q.x / CELL) + ',' + Math.floor(q.y / CELL); (grid.get(key) || grid.set(key, []).get(key)).push(q); });
    const dist = (x, y) => { let best = 1e9; const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const l = grid.get((cx + i) + ',' + (cy + j)); if (l) for (const q of l) { const d = Math.hypot(q.x - x, q.y - y); if (d < best) best = d; } } return best; };
    // soft light and shade across the infield and the outer field
    const gr = g.createRadialGradient(WW / 2, WH / 2, 100, WW / 2, WH / 2, WW * 0.62); gr.addColorStop(0, 'rgba(255,255,255,.05)'); gr.addColorStop(1, 'rgba(0,0,0,.28)'); g.fillStyle = gr; g.fillRect(0, 0, WW, WH);
    for (let i = 0; i < 2600; i++) { const x = rnd1() * WW, y = rnd1() * WH, r = 4 + rnd1() * 22; g.fillStyle = rnd1() < 0.5 ? 'rgba(255,255,255,.018)' : 'rgba(0,0,0,.05)'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
    for (let i = 0; i < 5000; i++) { const x = rnd1() * WW, y = rnd1() * WH; g.fillStyle = rnd1() < 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.12)'; g.fillRect(x, y, 2, 2); }
    g.lineJoin = 'round';
    const path = () => { g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); };
    path(); g.lineWidth = 2 * (TW + 190); g.strokeStyle = shade(pal.grass, 0.92); g.globalAlpha = 0.55; g.stroke();      // a mown band around the circuit
    path(); g.lineWidth = 2 * (TW + 90); g.strokeStyle = shade(pal.grass, 1.1); g.globalAlpha = 0.5; g.stroke(); g.globalAlpha = 1;
    const my = TR.mainY, px0 = PIT.xa - 40, px1 = PIT.xb + 40, ok = (x, y, m) => x > 40 && x < WW - 40 && y > 40 && y < WH - 40 && dist(x, y) > TW + WALL + m && !(x > px0 && x < px1 && y > my - 330 && y < my + 40) && !nearInRoad(x, y, 70);
    const water = (cx, cy, rx, ry, col) => { g.save(); g.translate(cx, cy); g.beginPath(); for (let a = 0; a <= TAU + 0.1; a += 0.15) { const w = 1 + 0.1 * Math.sin(a * 3 + cx) + 0.06 * Math.sin(a * 5); g.lineTo(Math.cos(a) * rx * w, Math.sin(a) * ry * w); } g.closePath(); g.fillStyle = shade(col, 0.55); g.fill(); g.lineWidth = 14; g.strokeStyle = 'rgba(255,255,255,.16)'; g.stroke(); g.scale(0.82, 0.82); g.fillStyle = col; g.fill(); g.restore(); };
    let wat = null;
    if (kind === 'lake' || kind === 'sea') {               // the biggest open spot becomes water
      let best = null, bd = 0; for (let k = 0; k < 400; k++) { const x = 200 + rnd1() * (WW - 400), y = 150 + rnd1() * (my - 500); const d = dist(x, y); if (d > bd && ok(x, y, 0)) { bd = d; best = [x, y]; } }
      if (best && bd > 260) { const rx = Math.min(bd - TW - 120, 520), ry = Math.min(bd - TW - 120, 340); wat = [best[0], best[1], rx * 1.2, ry * 1.2]; water(best[0], best[1], rx, ry, '#2d6f93'); }
    }
    const items = []; const want = kind === 'city' ? 170 : kind === 'rock' ? 420 : 900;
    for (let tries = 0; tries < 30000 && items.length < want; tries++) {
      const x = rnd1() * WW, y = rnd1() * WH, m = kind === 'city' ? 55 : 45; if (!ok(x, y, m) || (wat && ((x - wat[0]) / wat[2]) ** 2 + ((y - wat[1]) / wat[3]) ** 2 < 1)) continue;
      if (items.some((t) => (t.x - x) ** 2 + (t.y - y) ** 2 < (kind === 'city' ? 120 : 34) ** 2)) continue;
      items.push({ x, y, r: kind === 'city' ? 16 + rnd1() * 22 : 8 + rnd1() * 13, t: rnd1() });
    }
    items.sort((a, b) => a.y - b.y);
    for (const it of items) {
      const { x, y, r, t } = it;
      if (kind === 'city') {                               // blocks of buildings
        const w = 70 + t * 80, h = 60 + (r - 16) * 4; g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x - w / 2 + 10, y - h / 2 + 12, w, h);
        g.fillStyle = shade('#6f7a8c', 0.5 + t * 0.4); g.fillRect(x - w / 2, y - h / 2, w, h); g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(x - w / 2 + 4, y - h / 2 + 4, w - 8, h - 8);
        g.fillStyle = 'rgba(255,214,120,.55)'; for (let wx = x - w / 2 + 10; wx < x + w / 2 - 8; wx += 16) for (let wy = y - h / 2 + 10; wy < y + h / 2 - 8; wy += 14) if (((wx * 7 + wy * 13) | 0) % 5 > 1) g.fillRect(wx, wy, 6, 5);
      } else if (kind === 'rock') {
        g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(x + 8, y + 9, r * 1.1, r * 0.8, 0, 0, TAU); g.fill();
        g.fillStyle = shade(pal.gravel, 0.5 + t * 0.4); g.beginPath(); for (let a = 0; a < 7; a++) { const an = a / 7 * TAU, rr = r * (0.75 + 0.35 * ((Math.sin(a * 12.9 + x) + 1) / 2)); g.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.8); } g.closePath(); g.fill();
        g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.ellipse(x - r * 0.25, y - r * 0.3, r * 0.4, r * 0.25, 0, 0, TAU); g.fill();
      } else if (kind === 'pine') {
        g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(x + 9, y + 10, r * 0.7, r * 0.9, 0, 0, TAU); g.fill();
        for (let k = 0; k < 3; k++) { g.fillStyle = shade('#2f5d46', 0.75 + k * 0.18 + t * 0.2); g.beginPath(); const rr = r * (1.0 - k * 0.27), yy = y + 8 - k * 9; g.moveTo(x, yy - rr * 1.2); g.lineTo(x + rr * 0.85, yy + rr * 0.5); g.lineTo(x - rr * 0.85, yy + rr * 0.5); g.closePath(); g.fill(); }
        g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.moveTo(x, y - r * 1.2 + 8 - 0); g.lineTo(x + r * 0.3, y - r * 0.4); g.lineTo(x - r * 0.3, y - r * 0.4); g.closePath(); g.fill();
      } else {
        g.fillStyle = 'rgba(0,0,0,.32)'; g.beginPath(); g.ellipse(x + 8, y + 9, r * 1.05, r * 0.85, 0, 0, TAU); g.fill();
        const base = shade(pal.grass, 0.55 + t * 0.35); g.fillStyle = base; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
        g.fillStyle = shade(pal.grass, 0.85 + t * 0.4); g.beginPath(); g.arc(x - r * 0.25, y - r * 0.3, r * 0.62, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,255,255,.1)'; g.beginPath(); g.arc(x - r * 0.4, y - r * 0.45, r * 0.28, 0, TAU); g.fill();
      }
    }
    // grandstand opposite the pits, and sponsor boards
    const fx = TR.pitX0 + 360 + TR.rl + 60, gy = my + TW + 70;
    for (let row = 0; row < 3; row++) { g.fillStyle = shade('#9aa3b2', 0.6 + row * 0.12); g.fillRect(fx - 330, gy + row * 20, 660, 18); }
    for (let i = 0; i < 70; i++) { g.fillStyle = ['#f72585', '#ffb703', '#4cc9f0', '#f1f3f5', '#8ac926'][(i * 7 + (i >> 2)) % 5]; g.globalAlpha = 0.85; g.fillRect(fx - 325 + i * 9.3, gy + 3 + (i % 3) * 20, 5, 9); g.globalAlpha = 1; }
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(fx - 330, gy + 62, 660, 12);
    const BOARDS = ['APEX OIL', 'NITRO COLA', 'VELA BANK', 'TORQUE TOOLS', 'HALO ENERGY', 'MERIDIAN AIR'];
    g.font = '700 22px "Barlow Condensed", Arial Narrow, sans-serif'; g.textAlign = 'center';
    for (let i = 0; i < 6; i++) { const bx = fx - 620 + i * 250 + (i > 2 ? 140 : 0), by = my + TW + 44; g.fillStyle = shade(['#e63946', '#2a9d8f', '#264653', '#e9c46a', '#6a4c93', '#1d3557'][i], 0.9); g.fillRect(bx - 70, by - 12, 140, 24); g.fillStyle = '#fff'; g.fillText(BOARDS[i], bx, by + 7); }
  }
  // kerbs: red and white stripes on the inside of every corner
  function paintKerbs(g, P) {
    for (let i = 0; i < P.length; i++) {
      const q = P[i], nx = P[(i + 6) % P.length]; if (q.k < 0.0045 || (Math.abs(q.y - TR.mainY) < 6 && q.k < 0.006)) continue;
      const turn = Math.sign(wrapPi(Math.atan2(nx.ty, nx.tx) - Math.atan2(q.ty, q.tx))) || 1;
      const e = (q.w || TW) + 2, x = q.x + q.nx * turn * e, y = q.y + q.ny * turn * e, x2 = nx.x + nx.nx * turn * e, y2 = nx.y + nx.ny * turn * e;
      g.strokeStyle = Math.floor(i / 6) % 2 ? '#e63946' : '#f1f3f5'; g.lineWidth = 8; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
    }
  }
  function paintTrack() {
    const g = tg, pal = TR.pal, P = TR.pts;
    g.clearRect(0, 0, WW, WH);
    g.fillStyle = pal.bg; g.fillRect(0, 0, WW, WH);
    for (let x = 0; x < WW; x += 120) { g.fillStyle = pal.stripe; g.fillRect(x, 0, 60, WH); }
    paintScenery(g, pal, P);
    g.lineJoin = 'round'; g.lineCap = 'butt';
    const path = () => { g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); };
    const nearPit = (x, y) => x >= PIT.xa - 20 && x <= PIT.xb + 20 && y >= PIT.y0 - 8 && y <= PIT.y1 + 30;
    const band = (off) => { g.beginPath(); for (const sg of [1, -1]) { P.forEach((p, i) => { const e = (p.w || TW) + off, x = p.x + p.nx * sg * e, y = p.y + p.ny * sg * e; if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); } };      // the area between the two edges at a given offset from each edge, which follows the local track width
    band(24); g.fillStyle = pal.grass; g.fill('evenodd');
    // tyre walls, left open along the pit complex
    for (const sgn of [-1, 1]) for (const pass of [0, 1]) {
      g.beginPath(); let open = false;
      for (const p of P) {
        const x = p.x + p.nx * sgn * ((p.w || TW) + 23), y = p.y + p.ny * sgn * ((p.w || TW) + 23);
        if (nearPit(x, y) || nearInRoad(x, y, DRAW_HW + 12)) { open = false; continue; }
        if (!open) { g.moveTo(x, y); open = true; } else g.lineTo(x, y);
      }
      g.lineWidth = 8; g.setLineDash([18, 18]); g.lineDashOffset = pass ? 18 : 0; g.strokeStyle = pass ? '#c1121f' : '#d9dee6'; g.stroke();
    }
    g.setLineDash([]); g.lineDashOffset = 0;
    band(20); g.fillStyle = pal.gravel; g.fill('evenodd');
    { let acc = 0; for (let i = 0; i < P.length; i++) {      // the rumble strip along both edges, red and white
      const p = P[i], q = P[(i + 1) % P.length], wa = p.w || TW, wb = q.w || TW; acc += TR.ds;
      g.fillStyle = Math.floor(acc / 14) % 2 ? '#c1121f' : '#d9dee6';
      for (const sg of [1, -1]) { g.beginPath(); g.moveTo(p.x + p.nx * sg * wa, p.y + p.ny * sg * wa); g.lineTo(q.x + q.nx * sg * wb, q.y + q.ny * sg * wb); g.lineTo(q.x + q.nx * sg * (wb + 6), q.y + q.ny * sg * (wb + 6)); g.lineTo(p.x + p.nx * sg * (wa + 6), p.y + p.ny * sg * (wa + 6)); g.closePath(); g.fill(); }
    } }
    if (TR.early) {      // the early pit road, drawn under the track surface so its mouth tapers off the inside edge
      const e = P[TR.early.i], lead = []; for (let k = 8; k >= 1; k--) { const q = P[(TR.early.i - k * 3 + P.length) % P.length], o = (q.w || TW) - DRAW_HW - 4 + (8 - k) * 1.2; lead.push({ x: q.x - q.nx * o, y: q.y - q.ny * o }); }
      const rd = lead.concat(PIT.inRoad); g.lineJoin = 'round';
      g.beginPath(); rd.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.lineWidth = 2 * DRAW_HW + 4; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 2 * DRAW_HW - 1; g.strokeStyle = '#2d323a'; g.stroke();
    }
    band(0); g.fillStyle = '#3a3f48'; g.fill('evenodd');
    paintKerbs(g, P);
    path(); g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.22)'; g.setLineDash([22, 26]); g.stroke(); g.setLineDash([]);

    for (const z of TR.drsZones || []) {               // the DRS zones: green edge lines and a marker at each end
      const a = Math.round(z.s0 / TR.ds), n = Math.round(z.len / TR.ds);
      g.lineCap = 'butt'; g.strokeStyle = 'rgba(61,220,151,.75)'; g.lineWidth = 5;
      for (const sgn of [-1, 1]) { g.beginPath(); for (let i = 0; i <= n; i++) { const q = P[(a + i) % P.length]; const x = q.x + q.nx * sgn * (TW - 3), y = q.y + q.ny * sgn * (TW - 3); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); }
      for (const [i0, label] of [[a, 'DRS'], [a + n, 'DRS END']]) { const q = P[i0 % P.length]; g.save(); g.translate(q.x, q.y); g.rotate(Math.atan2(q.ty, q.tx)); g.fillStyle = 'rgba(61,220,151,.7)'; g.fillRect(-2, -TW, 4, 2 * TW); g.font = '700 14px "Barlow Condensed", Arial Narrow, sans-serif'; g.textAlign = 'left'; g.fillStyle = 'rgba(61,220,151,.95)'; g.fillText(label, 8, TW + 18); g.restore(); }
    }
    // pit complex
    const lab = '700 11px "Barlow Condensed", Arial Narrow, sans-serif';
    g.fillStyle = '#2d323a'; g.fillRect(PIT.x0, PIT.y0, PIT.x1 - PIT.x0, PIT.y1 - PIT.y0);
    const roadPath = (rd) => { g.beginPath(); rd.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); };
    g.lineJoin = 'round'; g.lineCap = 'butt';
    {      // the roads peel off the track edge: each is drawn with a short lead-in that starts inside the track, and only the part beside the track shows, so the mouth tapers instead of ending square
      const y1 = PIT.y1, L = 100, lead = (a, b, c2, d) => Array.from({ length: 16 }, (_, i) => { const t = i / 15, u = 1 - t; return { x: u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c2[0] + t * t * t * d[0], y: u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c2[1] + t * t * t * d[1] }; });
      const inD = lead([PIT.xa - L, y1 + DRAW_HW + 2], [PIT.xa - L / 2, y1 + DRAW_HW + 2], [PIT.xa - L / 2, y1 - 1], [PIT.xa, y1 - 1]).concat(PIT.inRoad.slice(1));
      const outD = PIT.outRoad.concat(lead([PIT.xb, y1 - 1], [PIT.xb + L / 2, y1 - 1], [PIT.xb + L / 2, y1 + DRAW_HW + 2], [PIT.xb + L, y1 + DRAW_HW + 2]).slice(1));
      g.save(); g.beginPath(); g.rect(PIT.xa - L - 40, PIT.y0 - 60, PIT.xb - PIT.xa + 2 * L + 80, y1 + 1 - (PIT.y0 - 60)); g.clip();
      const rds = TR.early ? [outD] : [inD, outD];
      for (const rd of rds) { roadPath(rd); g.lineWidth = 2 * DRAW_HW + 4; g.strokeStyle = '#fff'; g.stroke(); }          // fences
      for (const rd of rds) { roadPath(rd); g.lineWidth = 2 * DRAW_HW - 1; g.strokeStyle = '#2d323a'; g.stroke(); }       // surface
      g.restore();
    }
    { const q = PIT.inRoad[8], r = PIT.inRoad[10], a = Math.atan2(r.y - q.y, r.x - q.x); g.strokeStyle = '#ffb703'; g.lineWidth = 3; g.beginPath(); g.moveTo(q.x - Math.sin(a) * 15, q.y + Math.cos(a) * 15); g.lineTo(q.x + Math.sin(a) * 15, q.y - Math.cos(a) * 15); g.stroke(); }   // handover line
    g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.moveTo(TR.early ? (PIT.inRoad.find((q) => q.y > PIT.y1 - 34) || PIT.inRoad[ROAD_N - 1]).x : PIT.x0 + ENTRY_W, PIT.y1); g.lineTo(PIT.x1 - EXIT_W, PIT.y1); g.stroke();   // the white line: no crossing
    g.fillStyle = '#12161c'; g.fillRect(PIT.x0 - 4, PIT.y0 - 18, PIT.x1 - PIT.x0 + 8, 20);
    for (let i = 0; i < SLOT_N; i++) {
      const x = SLOT_X0 + i * PITCH;
      g.fillStyle = SLOT_COL[i]; g.globalAlpha = i === MY ? 1 : .55; g.fillRect(x + 4, PIT.y0 - 13, SLOT_W - 8, 9); g.globalAlpha = 1;
      g.fillStyle = i === MY ? 'rgba(255,183,3,.2)' : 'rgba(255,255,255,.05)'; g.fillRect(x, SLOT_Y0, SLOT_W, SLOT_H);
      g.strokeStyle = i === MY ? '#ffb703' : 'rgba(255,255,255,.35)'; g.lineWidth = i === MY ? 2.5 : 1.5; g.strokeRect(x, SLOT_Y0, SLOT_W, SLOT_H);
    }
    g.font = lab; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,.55)';
    g.fillText('PIT LANE  ·  LIMITER ' + Math.round(PIT_LIMIT * 0.9) + ' KM/H', (PIT.x0 + PIT.x1) / 2, PIT.y1 - 5);
    g.fillStyle = 'rgba(255,255,255,.55)'; if (TR.early) { const q = PIT.inRoad[Math.floor(ROAD_N / 2)]; g.fillText('PIT ENTRY', q.x + 46, q.y - 6); } else g.fillText('PIT ENTRY  ▸', (PIT.xa + PIT.x0) / 2, PIT.y1 + 20); g.fillText('▸  PIT EXIT', (PIT.x1 + PIT.xb) / 2, PIT.y1 + 20);

    // start / finish across the track
    const fp = posAt(TR.finishS, 0), fa = headAt(TR.finishS), n = 8, sq = (2 * TW) / n;
    g.save(); g.translate(fp.x, fp.y); g.rotate(fa);
    for (let r = 0; r < n; r++) for (let c = 0; c < 2; c++) { g.fillStyle = (r + c) % 2 ? '#fff' : '#111'; g.fillRect(-8 + c * 8, -TW + r * sq, 8, sq); }
    g.restore();
    for (let gi = 0; gi < 16; gi++) {                    // the painted grid boxes behind the line
      const s0 = TR.finishS - 16 - 32 * gi, off = gi % 2 ? 14 : -14, q = posAt(s0, off), a = headAt(s0);
      g.save(); g.translate(q.x, q.y); g.rotate(a); g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 2; g.lineCap = 'butt';
      g.beginPath(); g.moveTo(21, -12); g.lineTo(-19, -12); g.lineTo(-19, 12); g.lineTo(21, 12); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.5)'; g.font = '700 9px "Barlow Condensed", Arial Narrow, sans-serif'; g.textAlign = 'center'; g.fillText('P' + (gi + 1), -11, 3); g.textAlign = 'left'; g.restore();
    }
    g.font = lab; g.fillStyle = 'rgba(255,255,255,.6)'; g.fillText('START / FINISH', fp.x + 10, fp.y + TW + 22);
    const tp = posAt(TR.trapS, 0), ta = headAt(TR.trapS);
    g.save(); g.translate(tp.x, tp.y); g.rotate(ta); g.fillStyle = 'rgba(76,201,240,.7)'; g.fillRect(-1.5, -TW, 3, 2 * TW); g.restore();
    g.fillStyle = 'rgba(76,201,240,.9)'; g.fillText('SPEED TRAP', tp.x, tp.y + TW + 22);
    bsg.setTransform(1, 0, 0, 1, 0, 0); bsg.clearRect(0, 0, baseC.width, baseC.height); bsg.drawImage(trackC, 0, 0); bsg.setTransform(RS, 0, 0, RS, 0, 0); rubDirty = true; paintRubber.t = 0; paintRubber.full0 = false;
  }

  const GPX = 36;      // gravity in px/s^2 (1 px is about 0.28 m)
  function makeElev(T, idx) {      // a height profile for each circuit: some flat, some hilly; crests go light, dips load the car up, a few circuits have banked corners
    const N = T.N, ds = T.ds; let sd = 7919 * (idx + 3); const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    const r0 = rnd(), bl = ((TRACKS[idx].name || '') + ' ' + (TRACKS[idx].blurb || '')).toLowerCase(), A = TRACKS[idx].elev != null ? TRACKS[idx].elev : /mountain|hill|climb|valley|forest|crest|plunge|downhill|ridge|ardennes/.test(bl) ? 125 + 40 * r0 : /street|harbour|dock|airfield|flat|city|marina|desert|strip/.test(bl) ? 10 + 12 * r0 : 35 + 45 * r0;      // total rise and fall in px: hilly or flat from the circuit's character
    const hz = new Float32Array(N), sl = new Float32Array(N), kv = new Float32Array(N), gb = new Float32Array(N).fill(1), K = [];
    for (let k = 1; k <= 6; k++) K.push([k, (0.4 + rnd()) / Math.pow(k, 0.9), rnd() * 2 * Math.PI]);
    for (let i = 0; i < N; i++) { let h = 0; for (const [k, a, ph] of K) h += a * Math.sin(2 * Math.PI * k * i / N + ph); hz[i] = h; }
    let lo = Infinity, hi = -Infinity; for (let i = 0; i < N; i++) { lo = Math.min(lo, hz[i]); hi = Math.max(hi, hz[i]); }
    for (let i = 0; i < N; i++) hz[i] = (hz[i] - lo) / (hi - lo || 1) * A;
    const m = Math.max(1, Math.round(30 / ds));
    for (let i = 0; i < N; i++) { const a = hz[(i - m + N) % N], b = hz[i], c = hz[(i + m) % N]; sl[i] = (c - a) / (2 * m * ds); kv[i] = (a - 2 * b + c) / (m * ds * m * ds); }
    if (A > 30 && rnd() < 0.3) { let run = 0; for (let i = 0; i < 2 * N; i++) { const p = T.pts[i % N], r = p.lk > 1e-6 ? 1 / p.lk : 1e9; run = r > 140 && r < 700 ? run + 1 : 0; if (run * ds > 120) for (let j = 0; j < run; j++) gb[(i - j + N) % N] = 1.07; } }      // long sweepers on a banked circuit
    T.hz = hz; T.sl = sl; T.kv = kv; T.gb = gb; T.elevM = Math.round(A * 0.28); T.banked = gb.some((g) => g > 1);
  }
  const elevGrip = (i, v) => (TR.gb ? TR.gb[i] * Math.max(0.86, Math.min(1.14, 1 + 0.5 * v * v * TR.kv[i] / GPX)) : 1);      // a crest unloads the tyres, a compression loads them up
  function elevSvg(idx) {
    if (!TRACKS[idx].built) TRACKS[idx].built = buildTrack(TRACKS[idx]); const T = TRACKS[idx].built; if (!T.hz) makeElev(T, idx);
    const W = 300, H = 34, n = 120, mx = Math.max(...T.hz) || 1; let d = 'M0,' + H; for (let k = 0; k <= n; k++) { const i = Math.floor(k / n * (T.N - 1)); d += ' L' + (k / n * W).toFixed(1) + ',' + (H - 3 - (T.hz[i] / Math.max(mx, 40)) * (H - 8)).toFixed(1); }
    return '<div class="elev"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" width="100%" height="' + H + '"><path d="' + d + ' L' + W + ',' + H + ' Z" fill="rgba(141,153,174,.28)" stroke="#8d99ae" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg><div class="dim" style="font-size:12px">Elevation ' + T.elevM + ' m' + (T.elevM < 8 ? ' · flat' : T.elevM > 22 ? ' · hilly: crests go light, dips add grip' : '') + (T.banked ? ' · banked sweepers' : '') + '</div></div>';
  }
  function applyTrack(idx) {
    if (!TRACKS[idx].built) TRACKS[idx].built = buildTrack(TRACKS[idx]);
    TR = TRACKS[idx].built; TOTAL = TR.total; if (!TR.hz) makeElev(TR, idx);
    const d = TR.def, y1 = TR.mainY - TW;
    PIT = { x0: TR.pitX0, x1: TR.pitX0 + 6 + SLOT_N * PITCH - SLOT_GAP + 6, y0: y1 - 63, y1, xa: TR.pitX0 - TR.rl, ylt: y1 - 29, xb: TR.pitX0 + 6 + SLOT_N * PITCH - SLOT_GAP + 6 + TR.rl };
    {
      const bez = (a, b, c2, d) => Array.from({ length: ROAD_N }, (_, i) => { const t = i / (ROAD_N - 1), u = 1 - t; return { x: u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c2[0] + t * t * t * d[0], y: u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c2[1] + t * t * t * d[1] }; });
      const rl = TR.rl, cyl = (PIT.ylt + PIT.y1) / 2;
      PIT.inRoad = bez([PIT.xa, y1 - 1], [PIT.xa + 0.45 * rl, y1 - 1], [PIT.x0 - 0.45 * rl, cyl], [PIT.x0, cyl]);
      PIT.ry0 = PIT.ylt;
      if (TR.early) {      // from the inside edge before the last corner, across the infield to the lane
        const e = TR.pts[TR.early.i], w = (e.w || TW) - 2, ex = e.x - e.nx * w, ey = e.y - e.ny * w, k1 = 0.6 * Math.abs(cyl - ey), k2 = 0.6 * Math.abs(PIT.x0 - ex);
        PIT.inRoad = bez([ex, ey], [ex + e.tx * k1, ey + e.ty * k1], [PIT.x0 - k2, cyl], [PIT.x0, cyl]);
        PIT.xa = Math.min(...PIT.inRoad.map((q) => q.x)); PIT.ry0 = Math.min(...PIT.inRoad.map((q) => q.y));
      }
      PIT.outRoad = bez([PIT.x1, cyl], [PIT.x1 + 0.45 * rl, cyl], [PIT.xb - 0.45 * rl, y1 - 1], [PIT.xb, y1 - 1]);
    }
    SLOT_X0 = PIT.x0 + 6; SLOT_Y0 = PIT.y0 + 6; LANE_Y = PIT.y1 - 13;
    BOX = { x0: SLOT_X0 + MY * PITCH, x1: SLOT_X0 + MY * PITCH + SLOT_W, y0: SLOT_Y0, y1: SLOT_Y0 + SLOT_H };
    paintTrack();
    $('trackName').textContent = d.name;
  }

  // ---------- Drivers ----------
  const ROSTER = [
    { lineSkill: .95, name: 'Vega', trait: 'brave', type: 'Aggressive', style: 1, color: '#2ec4b6', pace: 300, corner: 1.04, ov: 75, yield: false, pitLaps: 1.2, pitWear: 0.66, tyre: 'S', wk: 1.05, fuelUse: 1, slot: 0, fuel: 85, v: .01 },
    { name: 'Orion', trait: 'smooth', type: 'Smooth', style: -1, color: '#4361ee', pace: 300, corner: 1.0, ov: 55, yield: true, pitLaps: 1.4, pitWear: 0.72, tyre: 'M', wk: .88, fuelUse: .97, slot: 1, fuel: 80, v: .01 },
    { lineSkill: .9, name: 'Kestrel', trait: 'tyres', type: 'Strategist', style: -1, color: '#f72585', pace: 300, corner: .98, ov: 55, yield: true, pitLaps: 1.1, pitWear: 0.75, tyre: 'H', pref: 'H', wk: .9, fuelUse: .88, slot: 2, fuel: 100, v: .01 },
    { lineSkill: .6, name: 'Nova', trait: 'hothead', type: 'Rookie', color: '#9b5de5', pace: 300, corner: .96, ov: 60, yield: false, pitLaps: 1.5, pitWear: 0.6, tyre: 'M', wk: 1, fuelUse: 1, slot: 4, fuel: 75, v: .05, mistakes: true },
    { lineSkill: .85, name: 'Rook', trait: 'drs', type: 'Drafter', color: '#8ac926', pace: 300, corner: 1, ov: 62, yield: true, follow: true, pitLaps: 1.3, pitWear: 0.65, tyre: 'M', wk: 1, fuelUse: 1, slot: 5, fuel: 70, v: .01 },
    { lineSkill: .95, name: 'Blaze', trait: 'hs', type: 'Sprinter', style: 1, color: '#ff6f59', pace: 300, corner: 1.03, ov: 80, yield: false, pitLaps: 1.8, pitWear: 0.6, tyre: 'S', wk: 1.1, fuelUse: 1.02, slot: 6, fuel: 60, v: .01 },
    { name: 'Sable', trait: 'cool', type: 'Veteran', color: '#4cc9f0', pace: 300, corner: 1, ov: 60, yield: true, block: true, kick: true, pitLaps: 1.3, pitWear: 0.68, tyre: 'M', wk: .9, fuelUse: 1, slot: 7, fuel: 90, v: .01 },
    { lineSkill: .9, name: 'Tempest', trait: 'defender', type: 'Defender', color: '#fb8500', pace: 300, corner: 1, ov: 58, yield: false, block: true, pitLaps: 1.3, pitWear: 0.7, tyre: 'M', wk: .95, fuelUse: 1, slot: 8, fuel: 80, v: .01 },
    { lineSkill: .85, name: 'Ember', trait: 'late', type: 'Opportunist', style: 1, color: '#d00000', pace: 300, corner: 1.01, ov: 78, yield: false, pitLaps: 1.6, pitWear: 0.62, tyre: 'S', wk: 1.08, fuelUse: 1.01, slot: 9, fuel: 65, v: .01 },
    { name: 'Quill', trait: 'aero', type: 'Technician', style: -1, color: '#b5838d', pace: 300, corner: .99, ov: 52, yield: true, pitLaps: 1.2, pitWear: 0.78, tyre: 'H', pref: 'H', wk: .9, fuelUse: .94, slot: 10, fuel: 95, v: .01 },
    { lineSkill: .8, name: 'Flint', trait: 'slow', type: 'Gambler', color: '#80ed99', pace: 300, corner: 1.02, ov: 70, yield: false, pitLaps: 2.0, pitWear: 0.58, tyre: 'S', wk: 1.1, fuelUse: 1.02, slot: 11, fuel: 55, v: .03 }
  ];
  const ROSTER0 = ROSTER.map((r) => ({ ...r }));      // the default grid, used by quick races; a career builds its own grid of teams and drivers
  const ARCH = ROSTER0.map(({ name, color, slot, corner, lineSkill, mistakes, ...a }) => ({ ...a, type: a.type === 'Rookie' ? 'Wild' : a.type === 'Veteran' ? 'Calm' : a.type }));      // driving styles: they belong to the driver, not the team
  const TEAM_COLS = { Aurora: '#ffd166', Monarch: '#c9184a', Falcon: '#adb5bd', Vortex: '#7b2cbf', Cobalt: '#0096c7', Sterling: '#dee2e6', Titan: '#8d6e63', Halcyon: '#48cae4', Aegis: '#e76f51', Corsair: '#2a9d8f', Lumen: '#f9c74f', Meridian: '#6d8bc4', Nimbus: '#90e0ef', Pioneer: '#bc6c25', Raptor: '#38b000', Zenith: '#ff4d6d', Harrier: '#cdb4db', Onyx: '#9aa5b1', Polaris: '#a2d2ff', Solstice: '#ffafcc' };
  const RIVALS_N = 7;      // seven rival teams and yours: eight teams, sixteen cars
  const NEW_TEAMS = ['Aegis', 'Corsair', 'Lumen', 'Meridian', 'Nimbus', 'Pioneer', 'Raptor', 'Zenith', 'Harrier', 'Onyx', 'Polaris', 'Solstice'];
  // ---------- Season, parts and research ----------
  const PARTS = [
    { id: 'engine', name: 'Engine', fx: (n) => '+' + n + '% top speed, +' + 3 * n + '% acceleration' },
    { id: 'aero', name: 'Aerodynamics', fx: (n) => '+' + (2.8 * n).toFixed(1).replace('.0', '') + '% cornering grip (most in fast corners), -' + (0.2 * n).toFixed(1) + '% top speed' },
    { id: 'tyres', name: 'Suspension', fx: (n) => '-' + Math.min(70, 8 * n) + '% tyre wear, +' + 3 * n + '% traction, +' + (0.6 * n).toFixed(1).replace('.0', '') + '% mechanical grip (most in slow corners)' },
    { id: 'fuel', name: 'Fuel system', fx: (n) => '-' + Math.min(65, 7 * n) + '% fuel burn: a lighter car, or longer stints' },
    { id: 'crew', name: 'Pit crew', fx: (n) => '+' + 25 * n + '% refuelling speed, +' + 18 * n + '% tyre change and repair speed' },
    { id: 'chassis', name: 'Chassis & brakes', fx: (n) => '-' + Math.min(70, 8 * n) + '% impact damage, ' + n + '% lighter, +' + (2.5 * n).toFixed(1).replace('.0', '') + '% braking' }
  ];
  const FOCUS_BASE = 6, FOCUS_MAX = 6, MAXUP = 10, POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
  const AI_FOCUS = 9, START_MONEY = 335, STAFF_RESERVE = 120, YEARLY_BUDGET = 150, PRIZE = [60, 48, 40, 33, 27, 22, 18, 14, 11, 9, 7, 6, 5, 5, 4, 4], BONUS = 6;      // money is in $ thousands: a start-up budget, then a yearly budget every season
  const usd = (n) => '$' + n + 'k';
  const LEDGER_CATS = { car2: ['Second car', 0], start: ['Start-up budget', 1], yearly: ['Yearly budget', 1], prize: ['Prize money', 1], sponsor: ['Sponsor', 1], goals: ['Season objectives', 1], staff: ['Staff contracts', 0], scout: ['Scouting', 0], build: ['Buildings', 0], upkeep: ['Building upkeep', 0], dev: ['Upgrades fitted', 0], proj: ['Development projects', 0], gamble: ['Regulation bets', 0], penalty: ['Penalties', 0] };
  function ledger(cat, amt, note) {                       // every change in cash is written down, so the finances screen can show where the money went
    if (!season || !amt) return; const L = season.ledger || (season.ledger = { cat: {}, log: [] });
    L.cat[cat] = (L.cat[cat] || 0) + amt; L.log.unshift({ r: season.round, c: cat, a: amt, n: note || '' }); if (L.log.length > 40) L.log.length = 40;
  }
  const BASE_DRV = { pace: 3, cons: 3, care: 3, fussy: 0.5 };       // the reserve driver, used until you hire someone
  // chance of [nothing, +1, +2, +3] at each focus level; whatever is left over is a setback (-1)
  const ODDS = [[1, 0, 0, 0], [0.56, 0.33, 0.05, 0], [0.34, 0.38, 0.16, 0.06], [0.2, 0.36, 0.26, 0.12], [0.12, 0.3, 0.32, 0.2], [0.06, 0.24, 0.34, 0.3], [0.03, 0.18, 0.34, 0.38]];
  const defaultFocus = () => ({ engine: 2, aero: 2, tyres: 2, fuel: 2, crew: 1, chassis: 1 });      // uses the whole free pool of 10
  const SCHEDULE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];   // ten different circuits
  const shuffled = () => { for (let tries = 0; tries < 200; tries++) { const a = BASE_I(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } const pick = a.slice(0, SCHEDULE.length), hard = pick.filter((i) => TRACKS[i].hard).length; if (hard >= 1 && hard <= 3) return pick; } return TRACKS.map((_, i) => i).slice(0, SCHEDULE.length); };      // every season has one to three of the hard-to-pass circuits
  let season = null;
  let postRace = false, garageNext = false;      // just back from a race: the next race's overview leads into the garage, and the garage on to the race setup
  const SCH = () => (season && season.schedule) || SCHEDULE;
  const SKEY = 'pitstopgp.season.v1';
  // Wind tunnel time, as in F1: the higher a team is in the teams' championship, the less development time it gets (85% for the leader up to 110% for last).
  // Set from last season's order, then from the current standings once a few races have been run.
  function tunnelPos(name) {
    let ord = null;
    if (season.round >= 4) ord = teamStandings().map((x) => x[0]);
    else if (season.prevStand) ord = season.prevStand;
    else ord = RTEAMS.map((t) => t.name).sort((a, b) => rivalBudget(b) - rivalBudget(a)).concat(['You']);      // a new team starts at the back
    const i = ord.indexOf(name); return i < 0 ? ord.length : i + 1;
  }
  const tunnelK = (name) => { const n = RTEAMS.length + 1, p = tunnelPos(name); return 0.85 + 0.25 * (p - 1) / Math.max(1, n - 1); };
  const zeroUp = () => ({ engine: 0, aero: 0, tyres: 0, fuel: 0, crew: 0, chassis: 0 });
  // ---- development: research fills a bar for each part; when it is full you choose how to fit the upgrade, and every choice has a trade-off
  const RPP = 24, lvlCost = (l) => Math.round(40 * Math.pow(1.18, l) * (1 + 0.06 * Math.max(0, l - 5))),      // the last few levels cost extra: getting to the very top takes longer
        FIT_FEE = 4, fitLv = (l) => Math.max(1, Math.round(0.8 * (l + 1))), fitCost = (l) => FIT_FEE + fitLv(l), fitCostN = (l, n) => { let t = FIT_FEE; for (let i = 0; i < n; i++) t += fitLv(l + i); return t; };       // research per focus point per race, research for the next level; fitting costs a fee each time the car is changed, plus a little per level, so fewer, bigger upgrades go further under the cap
  const FX0 = { vmax: 0, grip: 0, wear: 0, burn: 0, fail: 0, mass: 0, dmg: 0, tyreT: 0, fuelT: 0 };
  const zeroMods = () => ({ ...FX0 });
  const MODN = { vmax: 'top speed', grip: 'grip', wear: 'tyre wear', burn: 'fuel burn', fail: 'breakdowns', mass: 'weight', dmg: 'damage taken', tyreT: 'tyre-change speed', fuelT: 'refuelling speed' };
  const modText = (m) => Object.entries(m).map(([k, v]) => (v > 0 ? '+' : '−') + (k === 'mass' ? Math.abs(v) + ' kg' : (Math.round(Math.abs(v) * 1000) / 10) + '%') + ' ' + MODN[k]).join(', ');
  const TRADES = {
    engine: [{ name: 'Peak power', mods: { vmax: 0.003, burn: 0.025 } }, { name: 'Reliability', mods: { fail: -0.12, mass: 5 } }],
    aero: [{ name: 'More downforce', mods: { grip: 0.006, wear: 0.02 } }, { name: 'Low drag', mods: { vmax: 0.004, grip: -0.004 } }],
    tyres: [{ name: 'Soft springs', mods: { grip: 0.006, wear: 0.03 } }, { name: 'Stiff springs', mods: { wear: -0.03, grip: -0.004 } }],
    fuel: [{ name: 'Lean mapping', mods: { burn: -0.025, vmax: -0.002 } }, { name: 'Rich mapping', mods: { vmax: 0.003, burn: 0.015 } }],
    crew: [{ name: 'Tyre specialists', mods: { tyreT: 0.08, fuelT: -0.04 } }, { name: 'Fuel specialists', mods: { fuelT: 0.08, tyreT: -0.04 } }],
    chassis: [{ name: 'Lightweight build', mods: { mass: -8, dmg: 0.06 } }, { name: 'Strong build', mods: { dmg: -0.06, mass: 8 } }]
  };
  // mid-season upgrade packages: a short menu every three races, each with a price and a risk
  const PKGS = [
    { name: 'Aero update', cost: 90, risk: 0.25, gain: { aero: 2 }, badText: 'The wind-tunnel numbers did not match the track. Nothing gained.' },
    { name: 'Engine upgrade', cost: 110, risk: 0.3, gain: { engine: 2 }, bad: { up: { engine: -1 } }, badText: 'The new engine was fragile on the dyno and you lost a level.' },
    { name: 'Reliability programme', cost: 70, risk: 0.05, parts: ['engine', 'fuel'], mods: { fail: -0.25 }, badText: 'The fix took longer than planned. Nothing gained.' },
    { name: 'Pit-lane drills', cost: 60, risk: 0.1, gain: { crew: 1 }, mods: { tyreT: 0.04, fuelT: 0.04 }, badText: 'The crew was sloppy in practice. Nothing gained.' },
    { name: 'Weight-saving programme', cost: 80, risk: 0.2, gain: { chassis: 1 }, mods: { mass: -12 }, bad: { mods: { dmg: 0.08 } }, badText: 'Thinner parts: the car is lighter but takes more damage.' },
    { name: 'Tyre-model research', cost: 75, risk: 0.15, gain: { tyres: 1 }, mods: { wear: -0.04 }, badText: 'The tyre model was wrong. Nothing gained.' },
    { name: 'Fuel-system redesign', cost: 85, risk: 0.2, gain: { fuel: 2 }, bad: { up: { fuel: -1 } }, badText: 'The redesign leaked and you lost a level.' },
    { name: 'Big all-round update', cost: 210, risk: 0.4, gain: { engine: 1, aero: 1, tyres: 1, fuel: 1 }, bad: { up: { aero: -1 } }, badText: 'Too many changes at once: the aero went backwards.' }
  ];
  const pkgText = (p) => (p.gain ? Object.entries(p.gain).map(([id, n]) => PARTS.find((x) => x.id === id).name + ' +' + n).join(', ') : '') + (p.gain && p.mods ? ', ' : '') + (p.mods ? modText(p.mods) : '');
  function genPackages() {
    const l = PKGS.slice().sort(() => Math.random() - 0.5).slice(0, 3);
    return { round: season ? season.round : 0, list: l.map((x) => ({ ...x, cost: Math.max(5, Math.round(x.cost * 0.3 * (0.88 + Math.random() * 0.24))), risk: Math.round(clamp(x.risk + (Math.random() - 0.5) * 0.1, 0.03, 0.6) * 20) / 20, done: false })) };
  }
  const GAMBLES = [{ name: 'Small bet', cost: 30, p: 0.55, levels: 2 }, { name: 'Big bet', cost: 75, p: 0.4, levels: 5, rivals: 1 }];
  const gambleAvail = () => !season.done && !season.gamble && season.round >= SCHEDULE.length - 3 && eraOf(season.num + 1) !== eraOf(season.num);
  // regulation eras change every three seasons, and each season has a character of its own
  const E0 = { aero: 1, eng: 1, wear: 1, burn: 1, drs: 1, fail: 1, fuel: 1, tyre: 1, crew: 1, chassis: 1, sc: 1, grip: 1, dirty: 1, ers: 1 };
  const ERAS = [
    { id: 'base', favors: [], name: 'Balanced regulations', text: 'No single part dominates.', ...E0 },
    { id: 'ground', favors: ['aero', 'chassis'], name: 'Ground-effect regulations', text: 'Aerodynamics are worth about 60% more and cornering grip is higher. Cars lose far less grip following closely, but DRS is weaker.', ...E0, aero: 1.6, eng: 0.85, drs: 0.75, grip: 1.04, dirty: 0.55 },
    { id: 'power', favors: ['engine', 'fuel'], name: 'Power-unit regulations', text: 'Engines are worth about 60% more, but burn more fuel and fail more often.', ...E0, aero: 0.85, eng: 1.6, burn: 1.1, fail: 1.2 },
    { id: 'tyre', favors: ['tyres', 'crew'], name: 'Tyre-war regulations', text: 'Tyres wear 25% faster, so suspension and the pit crew matter more.', ...E0, wear: 1.25, tyre: 1.5, crew: 1.3 },
    { id: 'active', favors: ['aero', 'engine'], name: 'Active-aero regulations', text: 'DRS is nearly twice as strong, so cars pass more easily, but cornering grip is lower and following closely is harder.', ...E0, drs: 1.9, grip: 0.97, aero: 0.9, dirty: 1.25 },
    { id: 'economy', favors: ['fuel', 'engine'], name: 'Fuel-economy regulations', text: 'Cars burn 25% more fuel, so you stop more often. The fuel system is worth twice as much.', ...E0, burn: 1.25, fuel: 2, eng: 0.9 },
    { id: 'safety', favors: ['chassis', 'tyres'], name: 'Safety-first regulations', text: 'Cars are heavier and slower in corners, breakdowns are rarer, safety cars are less common and the chassis protects much better.', ...E0, grip: 0.96, fail: 0.45, sc: 0.6, chassis: 1.8, eng: 0.95 },
    { id: 'pits', favors: ['crew', 'tyres'], name: 'Pit-lane regulations', text: 'Pit crews work much faster, so stops are cheap and the pit crew is worth far more. Tyres wear 10% faster.', ...E0, crew: 2.2, wear: 1.1 },
    { id: 'overtake', favors: ['engine', 'fuel'], name: 'Overtake-mode regulations', text: 'No DRS at all. The battery boost is nearly twice as strong instead, so attacks come on every straight, and a flat battery leaves you exposed.', ...E0, drs: 0, ers: 1.9, eng: 1.15 },
    { id: 'durable', favors: ['aero', 'engine'], name: 'Durable-tyre regulations', text: 'Hard-wearing tyres: wear is 30% lower, so one-stop races are common and track position matters more. Tyre development is worth less.', ...E0, wear: 0.7, tyre: 0.7 },
    { id: 'light', favors: ['chassis', 'aero'], name: 'Lightweight regulations', text: 'Lighter, nimbler cars: more cornering grip and closer following, but the tyres work harder (+10% wear) and parts fail a little more often.', ...E0, grip: 1.03, dirty: 0.85, wear: 1.1, fail: 1.15 }
  ];
  const ERAS_OLD = 8;      // careers started before the new eras keep their old cycle up to the current rules
  // a small rule change most seasons, on top of the era
  const TWEAKS = [
    { id: 'none', name: '', text: '', w: 3 },
    { id: 'drsShort', name: 'Shorter DRS zones', text: 'DRS is 15% weaker this year.', mod: { drs: 0.85 }, w: 1 },
    { id: 'softer', name: 'Softer tyre compounds', text: 'Tyres wear 10% faster this year.', mod: { wear: 1.1 }, w: 1 },
    { id: 'harder', name: 'Harder tyre compounds', text: 'Tyres wear 10% slower this year.', mod: { wear: 0.9 }, w: 1 },
    { id: 'flexi', name: 'Flexi-wing clampdown', text: 'Aero upgrades are worth 10% less this year.', mod: { aero: 0.9 }, w: 1 },
    { id: 'fuelflow', name: 'Fuel-flow limit', text: 'Cars burn 6% less fuel, but engine upgrades are worth 10% less.', mod: { burn: 0.94, eng: 0.9 }, w: 1 },
    { id: 'engines', name: 'Fewer engines allowed', text: 'Engines are pushed harder: more failures this year.', mod: { fail: 1.25 }, w: 1 },
    { id: 'battery', name: 'Bigger batteries', text: 'The battery boost is 25% stronger this year.', mod: { ers: 1.25 }, w: 1 },
    { id: 'scrules', name: 'Stricter safety-car rules', text: 'Race control calls the safety car more often.', mod: { sc: 1.3 }, w: 1 }
  ];
  const pickTweak = () => { let r = Math.random() * TWEAKS.reduce((t, x) => t + x.w, 0); for (const t of TWEAKS) { r -= t.w; if (r <= 0) return t.id; } return 'none'; };
  const tweakOf = (s0) => TWEAKS.find((t) => t.id === ((s0 || season || {}).tweak || 'none')) || TWEAKS[0];
  function regNow() { const e = eraOf(season.num), t = tweakOf(); if (!t.mod) return e; const r = { ...e }; Object.keys(t.mod).forEach((k) => { r[k] = (r[k] == null ? 1 : r[k]) * t.mod[k]; }); return r; }
  const THEMES = [{ id: 'normal', name: '', favors: [], w: 5 }, { id: 'wet', name: 'Wet season', favors: ['tyres', 'chassis'], rain: 1.5, w: 2 }, { id: 'chaos', name: 'Chaotic season', favors: ['chassis', 'crew'], sc: 1.6, fail: 1.7, w: 2 }, { id: 'quiet', name: 'Quiet season', favors: ['engine', 'aero'], sc: 0.5, fail: 0.6, w: 1 }];
  function eraOf(num) {          // the rules change every three seasons, to a random new era (never the same one twice running)
    const b = Math.floor(((num || 1) - 1) / 3); if (!season) return ERAS[b % ERAS_OLD];
    const q = season.eraSeq || (season.eraSeq = {}), cb = Math.floor(((season.num || 1) - 1) / 3);
    for (let k = 0; k <= b; k++) if (q[k] == null) { if (k <= cb) q[k] = k % ERAS_OLD; else { const opts = ERAS.map((e, i) => i).filter((i) => i !== q[k - 1]); q[k] = opts[Math.floor(Math.random() * opts.length)]; } }
    return ERAS[q[b]] || ERAS[0];
  }
  const pickTheme = () => { let r = Math.random() * THEMES.reduce((t, x) => t + x.w, 0); for (const t of THEMES) { r -= t.w; if (r <= 0) return t.id; } return 'normal'; };
  let REG = ERAS[0], THEME = THEMES[0];
  function applyReg() { if (seasonOn && season) { REG = regNow(); THEME = THEMES.find((t) => t.id === season.theme) || THEMES[0]; } else { REG = ERAS[0]; THEME = THEMES[0]; } }
  const DIFFS = { relaxed: -0.02, normal: 0, hard: 0.02 }, AGGR = { calm: 0.8, normal: 1, fierce: 1.25 }, CASH = { generous: 1.25, normal: 1, tough: 0.8 };
  const yearlyOf = (c) => Math.round(YEARLY_BUDGET * (CASH[(c && c.cash) || 'normal'] || 1));
  const aggrMul = () => (seasonOn && season ? AGGR[season.aggr || 'normal'] || 1 : 1), cashK = (x) => Math.round(x * (CASH[(season && season.cash) || 'normal'] || 1));      // difficulty: how hard the rivals race, and how generous the money is
  const gaussN = () => { let u = 0; for (let i = 0; i < 6; i++) u += Math.random(); return (u - 3) / 0.7071; };
  const formMul = (sd) => window.__det ? 1 : 1 + clamp(sd * gaussN(), -2.5 * sd, 2.5 * sd);      // race-day form: every driver has good and bad weekends
  const rivalMul = () => 1 + (DIFFS[season && season.diff] || 0) + 0.012 * ((season && season.rivalBoost) || 0);
  let HIST = { seasons: [], records: {}, titles: 0 };
  try { const h = JSON.parse(localStorage.getItem('pitstopgp.history') || 'null'); if (h && h.seasons) HIST = h; } catch (e) {}
  const saveHist = () => { try { localStorage.setItem('pitstopgp.history', JSON.stringify(HIST)); } catch (e) {} };
  // ---------- The championship's past: 99 seasons made up fresh for every career, then carried on by your own ----------
  const LORE_SURN = ['Abbott', 'Aldana', 'Arkwright', 'Baptiste', 'Bellucci', 'Brannigan', 'Castell', 'Chaudry', 'Dahl', 'Delacroix', 'Duvall', 'Eklund', 'Ferro', 'Fontaine', 'Galvez', 'Grieve', 'Halvorsen', 'Ibarra', 'Jansen', 'Kaminski', 'Keller', 'Laine', 'Lombardi', 'Madsen', 'Marchetti', 'Mendes', 'Nakamura', 'Nyberg', 'Oduya', 'Orsini', 'Pacheco', 'Quaid', 'Ravel', 'Rinaldi', 'Sandoval', 'Schuler', 'Sorensen', 'Tavares', 'Thorne', 'Ueda', 'Valli', 'Vance', 'Wexler', 'Whitlock', 'Yilmaz', 'Zanetti', 'Achterberg', 'Beaumont', 'Corrigan', 'Donnelly', 'Esposito', 'Fairbanks', 'Gallardo', 'Hartmann', 'Iversen', 'Jovanovic', 'Kowal', 'Lindgren', 'Moreno', 'Novotny'];
  const LORE_OLD = ['Aurora', 'Monarch', 'Falcon', 'Vortex', 'Cobalt', 'Sterling', 'Titan', 'Halcyon'];
  const LORE_Y0 = 1927, LORE_N = 99, LORE_CAREER = LORE_Y0 + LORE_N;      // your first season is 2026
  function genLore() {
    const R = Math.random, g = gaussN, teams = {}, drivers = {}, tracks = {}, seasons = [], used = new Set(), Y1 = LORE_Y0 + LORE_N - 1;
    const pool = ROSTER0.map((r) => r.name).concat(LORE_OLD).sort(() => R() - 0.5), present = pool.slice(0, RIVALS_N);      // every career has its own grid: some famous names are gone, some old ones are still here
    pool.forEach((n, i) => { if (i < present.length) teams[n] = { from: i < 4 ? LORE_Y0 : LORE_Y0 + Math.floor(R() ** 1.4 * 88), to: 9999 }; else { const a = LORE_Y0 + Math.floor(R() * 62); teams[n] = { from: a, to: Math.min(a + 8 + Math.floor(R() * 34), Y1 - 2 - Math.floor(R() * 6)) }; } });
    Object.values(teams).forEach((t) => { t.s = g() * 0.5; t.titles = 0; t.ct = 0; t.wins = 0; t.pod = 0; t.drv = null; });
    const newDrv = (y) => { let n; do { n = 'ABCDEFGHIJKLMNOPRSTVW'[Math.floor(R() * 21)] + '. ' + pick(LORE_SURN); } while (used.has(n)); used.add(n); return (drivers[n] = { n, skill: g() * 0.45, from: y, to: y + 4 + Math.floor(R() * 13), teams: [], titles: 0, wins: 0, pod: 0 }); };
    const ti = BASE_I().sort(() => R() - 0.5);
    ti.forEach((i, k) => { tracks[TRACKS[i].name] = { first: k < 4 ? LORE_Y0 : LORE_Y0 + Math.floor(R() * 84), held: 0, rec: null, dw: {}, tw: {}, last: [] }; });
    const era = (y) => 1 + 0.28 * Math.exp(-(y - LORE_Y0) / 28);      // the cars get quicker over the decades
    for (let y = LORE_Y0; y <= Y1; y++) {
      const act = Object.entries(teams).filter(([, t]) => t.from <= y && t.to > y);
      if ((y - LORE_Y0) % 9 === 0 && y > LORE_Y0) act.forEach(([, t]) => { t.s += g() * 0.5; });      // new rules shake the order up
      act.forEach(([n, t]) => { t.s = 0.82 * t.s + g() * 0.3; if (!t.drv || drivers[t.drv].to <= y || R() < 0.1) { const free = Object.values(drivers).filter((d) => d.to > y && !act.some(([, o]) => o.drv === d.n)); const d = free.length && R() < 0.5 ? pick(free) : newDrv(y); t.drv = d.n; if (!d.teams.includes(n)) d.teams.push(n); } });
      const pts = {}, tpts = {}, avail = Object.keys(tracks).filter((k) => tracks[k].first <= y).sort(() => R() - 0.5).slice(0, 10);
      avail.forEach((tn) => {
        const tr = tracks[tn], ord = act.map(([n, t]) => ({ n, d: t.drv, p: t.s + 0.45 * drivers[t.drv].skill + g() * 0.55 })).sort((a, b) => b.p - a.p);
        ord.forEach((o, i) => { const pt = POINTS[i] || 0; pts[o.d] = (pts[o.d] || 0) + pt; tpts[o.n] = (tpts[o.n] || 0) + pt; if (i < 3) { drivers[o.d].pod++; teams[o.n].pod++; } });
        const w = ord[0]; drivers[w.d].wins++; teams[w.n].wins++; tr.held++; tr.dw[w.d] = (tr.dw[w.d] || 0) + 1; tr.tw[w.n] = (tr.tw[w.n] || 0) + 1; tr.last.push([y, w.d, w.n]); if (tr.last.length > 5) tr.last.shift();
        const fl = ord.slice(0, 4)[Math.floor(R() * R() * 4)], raw = era(y) * (1 + 0.006 * g()) * (1 - 0.004 * fl.p);
        if (!tr.rec || raw < tr.rec.raw) tr.rec = { raw, d: fl.d, tm: fl.n, y };
      });
      const champ = Object.entries(pts).sort((a, b) => b[1] - a[1])[0], ctc = Object.entries(tpts).sort((a, b) => b[1] - a[1])[0];
      if (champ) { drivers[champ[0]].titles++; const ct = act.find(([, t]) => t.drv === champ[0]); if (ct) teams[ct[0]].titles++; }
      if (ctc) teams[ctc[0]].ct++;
      seasons.push([y, champ ? champ[0] : '', champ ? (act.find(([, t]) => t.drv === champ[0]) || [''])[0] : '', ctc ? ctc[0] : '', avail.length]);
    }
    Object.entries(tracks).forEach(([tn, tr]) => { const d = TRACKS.find((t) => t.name === tn); if (!tr.rec || !d) return; const target = (d.lapT || 60) * (0.94 + 0.015 * R()), k = target / tr.rec.raw; tr.rec = { t: +(tr.rec.raw * k).toFixed(3), d: tr.rec.d, tm: tr.rec.tm, y: tr.rec.y }; });      // the record is quick, but a well-developed car on softs can beat it
    const top = Object.values(drivers).sort((a, b) => b.titles - a.titles || b.wins - a.wins).slice(0, 40).map((d) => ({ n: d.n, from: d.from, to: Math.min(d.to, Y1), teams: d.teams, titles: d.titles, wins: d.wins, pod: d.pod }));
    const cur = {}, grid0 = present.map((n) => { const d = drivers[teams[n].drv], d2 = newDrv(Y1 - Math.floor(R() * 9)); cur[n] = d.n; return { name: n, d: d.n, sk: d.skill, age: 20 + (Y1 - d.from) + Math.floor(R() * 4), titles: d.titles, wins: d.wins, d2: d2.n, sk2: d2.skill - 0.1, age2: 20 + (Y1 - d2.from) + Math.floor(R() * 4) }; });
    Object.values(teams).forEach((t) => { delete t.s; delete t.drv; });
    return { y0: LORE_Y0, career: LORE_CAREER, seasons, teams, drivers: top, tracks, cur, grid0, cnt: seasons.reduce((a, x) => a + x[4], 0) };
  }
  const lore = () => HIST.lore || (HIST.lore = genLore(), saveHist(), HIST.lore);
  const loreYear = () => LORE_CAREER + ((season && season.num) || 1) - 1;
  const myTeamName = () => (season && season.team && season.team.name) || 'Your team';
  function prestigeOf(name) {                           // how big a name a team is: titles and wins, the recent ones counting most
    const L = lore(), t = L.teams[name]; if (!t || t.to < 9999) return 0; const recent = L.seasons.slice(-10), rt = recent.filter((x) => x[3] === name).length + recent.filter((x) => x[2] === name).length * 0.5;
    const raw = t.titles * 0.6 + t.ct * 0.4 + t.wins * 0.04 + rt * 1.5, mx = Math.max(1, ...Object.keys(L.teams).map((n) => { const o = L.teams[n]; const rr = recent.filter((x) => x[3] === n).length + recent.filter((x) => x[2] === n).length * 0.5; return o.titles * 0.6 + o.ct * 0.4 + o.wins * 0.04 + rr * 1.5; }));
    return clamp(raw / mx, 0, 1);
  }
  const sponsorMul = () => 1 + 0.3 * prestigeOf(myTeamName());      // sponsors pay more to a team that wins

  // ---------- The grid: rival teams and their drivers, who age, move, retire, and teams that come and go ----------
  const rdLv = (d) => (d.pace + d.cons + d.care) / 3, rdR = (x) => Math.round(clamp(x, 1, 9.5) * 10) / 10;
  const rdName = () => { const L = HIST.lore, taken = new Set(((season && season.grid) || []).map((t) => t.drv && t.drv.n)); let n, k = 0; do { n = 'ABCDEFGHIJKLMNOPRSTVW'[Math.floor(Math.random() * 21)] + '. ' + pick(LORE_SURN); } while ((taken.has(n) || (L && L.drivers.some((d) => d.n === n))) && k++ < 50); return n; };
  function rdMake(n, lvl, age) { const st = () => rdR(lvl + (Math.random() - 0.5) * 2.6); return { n: n || rdName(), a: Math.floor(Math.random() * ARCH.length), age, pace: st(), cons: st(), care: st(), w: 0, t: 0 }; }
  function rdSpec(t, d, k) {                             // a race car from a team and one of its drivers: the style is the driver's, the skill sets the numbers the AI drives by
    d = d || t.drv; const A = ARCH[d.a] || ARCH[0];
    return { ...A, name: k === 2 ? t.name + ' 2' : t.name, team: t.name, carK: k || 1, color: t.color, slot: t.slot, corner: 1 + 0.01 * (d.pace - 5), lineSkill: clamp(0.6 + 0.045 * (d.cons - 1), 0.6, 0.96), mistakes: d.cons <= 2, wk: A.wk * (1 + 0.03 * (5 - d.care)), drvName: d.n, rd: d };
  }
  const SEATS = ['drv', 'drv2'], drvsOf = (t) => SEATS.map((k) => t[k]).filter(Boolean);
  function defaultGrid() {                                // older careers: the first seven of the old fixed teams, with drivers that drive as before
    const L = HIST.lore;
    return ROSTER0.slice(0, RIVALS_N).map((r, i) => ({ name: r.name, color: r.color, slot: r.slot, bud: RIVAL_BUDGET0[r.name] || 200, from: 1, drv: { n: (L && L.cur && L.cur[r.name]) || rdName(), a: i, age: 22 + Math.floor(Math.random() * 12), pace: rdR(5 + (r.corner - 1) * 100), cons: rdR(((r.lineSkill || 0.85) - 0.6) / 0.045 + 1), care: 5, w: 0, t: 0 }, drv2: rdMake(null, 4.5 + Math.random() * 1.5, 22 + Math.floor(Math.random() * 10)) }));
  }
  function migrateGrid(sz) {                             // a career from before every team ran two cars: the field is cut to eight teams
    if (!sz.grid) return; let changed = false;
    if (sz.grid.length > RIVALS_N) { const p = sz.pts || {}, sc = (t) => (p[t.name] || 0) + 0.2 * (t.bud || 200); const keep = sz.grid.slice().sort((a, b) => sc(b) - sc(a)).slice(0, RIVALS_N), slots = ROSTER0.slice(0, RIVALS_N).map((r) => r.slot);
      sz.grid.filter((t) => !keep.includes(t)).forEach((t) => { delete p[t.name]; if (sz.ai) delete sz.ai[t.name]; }); sz.grid = keep; keep.forEach((t, i) => { t.slot = slots[i]; }); changed = true; }
    sz.grid.forEach((t) => { if (!t.drv2) { t.drv2 = rdMake(null, 4.4 + Math.random() * 1.6, 22 + Math.floor(Math.random() * 10)); changed = true; } });
    if (changed) { sz.lastOrder = null; (sz.paddock = sz.paddock || []).push('The championship is now eight teams of two cars. Every team, yours included, runs a second car.'); }
  }
  function gridFromLore(L) {                              // a new career: the teams still racing at the end of the history, the biggest names with the biggest budgets
    const slots = ROSTER0.slice(0, RIVALS_N).map((r) => r.slot), buds = [290, 250, 230, 215, 200, 190, 175];
    const g = L.grid0.slice(0, RIVALS_N).map((x, i) => ({ name: x.name, color: (ROSTER0.find((r) => r.name === x.name) || {}).color || TEAM_COLS[x.name] || '#ccc', slot: slots[i], bud: 200, from: 1, drv: { ...rdMake(x.d, 5 + x.sk * 4.4, clamp(x.age, 20, 39)), w: x.wins || 0, t: x.titles || 0 }, drv2: rdMake(x.d2 || null, 5 + (x.sk2 || -0.1) * 4.4, clamp(x.age2 || 25, 20, 37)) }));
    g.map((t) => [t, prestigeOf(t.name) + 0.35 * gaussN()]).sort((a, b) => b[1] - a[1]).forEach(([t], i) => { t.bud = buds[i]; });
    return g;
  }
  let rosterKey = '';
  const RTEAMS = [];                                      // the rival teams (ROSTER holds their cars, two each)
  function syncRoster(force) {                            // point the race at this career's grid, or the default one for quick races
    const on = season && season.grid && (force || gameMode === 'season'), key = on ? season.grid.map((t) => t.name + t.slot + drvsOf(t).map((d) => d.n + d.a + rdLv(d)).join('/')).join() : 'base';
    if (key === rosterKey) return; rosterKey = key; ROSTER.length = 0; RTEAMS.length = 0;
    if (on) season.grid.forEach((t) => { RTEAMS.push({ name: t.name, color: t.color, slot: t.slot }); ROSTER.push(rdSpec(t, t.drv, 1)); ROSTER.push(rdSpec(t, t.drv2 || t.drv, 2)); RIVAL_BUDGET[t.name] = t.bud; });
    else ROSTER0.slice(0, RIVALS_N).forEach((r, i) => { RTEAMS.push({ name: r.name, color: r.color, slot: r.slot }); ROSTER.push({ ...r, team: r.name, carK: 1 }); const o = ROSTER0[(i + RIVALS_N) % ROSTER0.length]; ROSTER.push({ ...o, name: r.name + ' 2', team: r.name, carK: 2, color: r.color, slot: r.slot }); RIVAL_BUDGET[r.name] = RIVAL_BUDGET0[r.name] || 200; });
  }
  function carLabel(n) {                                 // a car in the standings: driver and team
    if (n === 'You') return ((season && season.driver && season.driver.name) || 'Reserve driver') + ' <span class="dim">' + myTeamName() + '</span>';
    if (n === MATE) return ((season && season.driver2 && season.driver2.name) || 'Reserve driver') + ' <span class="dim">' + myTeamName() + '</span>';
    const r = ROSTER.find((x) => x.name === n); return r ? (r.drvName || n) + ' <span class="dim">' + r.team + '</span>' : disp(n);
  }
  const teamOfCar = (n) => n === 'You' || n === MATE ? 'You' : ((ROSTER.find((r) => r.name === n) || {}).team || n.replace(/ 2$/, ''));
  const tPts = (team) => { const p = (season && season.pts) || {}; return team === 'You' ? (p.You || 0) + (p[MATE] || 0) : (p[team] || 0) + (p[team + ' 2'] || 0); };
  const teamStandings = () => ['You'].concat(RTEAMS.map((t) => t.name)).map((n) => [n, tPts(n)]).sort((a, b) => b[1] - a[1]);
  function paddock(carry) {                               // the off-season: drivers age, improve or fade, retire and move; a struggling team may leave and a new one joins
    const R = Math.random, news = [], y = LORE_CAREER + (carry.num || 1) - 1, L = lore(), free = [], st = ['pace', 'cons', 'care'];
    const grid = (carry.grid || defaultGrid()).map((t) => ({ ...t, drv: t.drv && { ...t.drv }, drv2: t.drv2 && { ...t.drv2 } }));
    const p = carry.pts || {}, tp = (t) => (p[t.name] || 0) + (p[t.name + ' 2'] || 0), rank = grid.slice().sort((a, b) => tp(b) - tp(a)), last = grid.length - 1;
    const seats = () => [].concat(...grid.map((t) => SEATS.filter((k) => t[k]).map((k) => ({ t, k, d: t[k] }))));
    seats().forEach(({ d }) => { d.age++; const dl = () => d.age <= 23 ? 0.15 + R() * 0.5 : d.age <= 27 ? R() * 0.4 - 0.05 : d.age <= 31 ? (R() - 0.55) * 0.4 : -(0.15 + R() * 0.5); st.forEach((k) => { d[k] = rdR(d[k] + dl()); }); });
    rank.forEach((t, i) => { const b = t.bud || 200; t.bud = clamp(Math.round(b + (i < 2 ? 10 : i > last - 2 ? -10 : 0) + 0.15 * (215 - b) + (R() - 0.5) * 24), 150, 330); });      // sponsors follow results
    let leaving = null;                                   // one of the bottom two may pull out; a new team gets three seasons to find its feet
    rank.slice(-2).filter((t) => !(t.from > (carry.num || 1) - 3 && t.from > 1)).sort(() => R() - 0.5).some((t) => { if (R() < 0.2 - 0.12 * prestigeOf(t.name)) { leaving = t; return true; } return false; });
    seats().forEach(({ t, k, d }) => { if ((d.age >= 34 && R() < 0.12 + 0.13 * (d.age - 34)) || d.age >= 41) { news.push(d.n + ' retires at ' + d.age + (d.t ? ', a ' + d.t + '-time champion with ' + d.w + ' wins.' : d.w ? ', with ' + d.w + ' win' + (d.w > 1 ? 's' : '') + '.' : ', without a win.')); t[k] = null; } else if (t !== leaving && rdLv(d) < 3.6 && rank.indexOf(t) >= last - 2 && R() < 0.45) { news.push(t.name + ' drops ' + d.n + '.'); free.push(d); t[k] = null; } });
    if (leaving) {
      const me = myTeamName().toLowerCase(), tla = ((carry.team && carry.team.tla) || '').toUpperCase(), ok = (n) => !grid.some((t) => t.name === n) && n.toLowerCase() !== me && n.slice(0, 3).toUpperCase() !== tla && !grid.some((t) => t !== leaving && t.name.slice(0, 3) === n.slice(0, 3));
      const old = Object.keys(L.teams).filter((n) => L.teams[n].to < 9999 && ok(n)), fresh = NEW_TEAMS.filter((n) => !L.teams[n] && ok(n)), back = old.length && (R() < 0.4 || !fresh.length), nm = back ? pick(old) : pick(fresh);
      if (nm) {
        drvsOf(leaving).forEach((d) => free.push(d));
        const lt = L.teams[leaving.name]; if (lt) lt.to = y; const all = ['You'].concat(grid.map((t) => t.name)).map((n) => [n, n === 'You' ? (p.You || 0) + (p[MATE] || 0) : (p[n] || 0) + (p[n + ' 2'] || 0)]).sort((a, b) => b[1] - a[1]);
        news.push(leaving.name + ' leaves the championship after finishing ' + ordN(all.findIndex((x) => x[0] === leaving.name) + 1) + ' of ' + all.length + (lt && lt.titles ? ', with ' + lt.titles + ' title' + (lt.titles > 1 ? 's' : '') + ' to its name' : '') + '.');
        const used = new Set(grid.map((t) => t.color)), col = TEAM_COLS[nm] && !used.has(TEAM_COLS[nm]) ? TEAM_COLS[nm] : Object.values(TEAM_COLS).find((c) => !used.has(c)) || leaving.color;
        const bud = 170 + Math.floor(R() * 13) * 10, T = L.teams[nm];
        if (T) { const was = T.to; T.to = 9999; news.push(nm + ' is back: a name last seen in ' + was + ' returns with a budget of ' + usd(bud) + '.'); } else { L.teams[nm] = { from: y + 1, to: 9999, titles: 0, ct: 0, wins: 0, pod: 0 }; news.push(nm + ' joins the championship as a new team, with a budget of ' + usd(bud) + '.'); }
        Object.assign(leaving, { name: nm, color: col, bud, from: (carry.num || 1) + 1, drv: null, drv2: null });
      } else leaving = null;
    }
    const weak = (t) => SEATS.filter((k) => t[k]).sort((a, b) => rdLv(t[a]) - rdLv(t[b]))[0], best = (t) => SEATS.filter((k) => t[k]).sort((a, b) => rdLv(t[b]) - rdLv(t[a]))[0];
    const top = rank.slice(1, 4).filter((t) => t !== leaving && weak(t)), low = rank.slice(4).filter((t) => t !== leaving && best(t));      // a top team signs the best driver from a smaller team
    if (top.length && low.length && R() < 0.65) { const buyer = top.reduce((a, b) => rdLv(a[weak(a)]) < rdLv(b[weak(b)]) ? a : b), star = low.reduce((a, b) => rdLv(a[best(a)]) > rdLv(b[best(b)]) ? a : b), bk = weak(buyer), sk = best(star);
      if (rdLv(star[sk]) > rdLv(buyer[bk]) + 0.3) { news.push(star[sk].n + ' moves from ' + star.name + ' to ' + buyer.name + '. ' + buyer[bk].n + ' goes the other way.'); const d = buyer[bk]; buyer[bk] = star[sk]; star[sk] = d; } }
    if (R() < 0.3) { const ss = seats(), a = pick(ss), b = pick(ss.filter((x) => x.t !== a.t)); if (a && b) { news.push(a.d.n + ' and ' + b.d.n + ' swap seats: ' + a.d.n + ' to ' + b.t.name + ', ' + b.d.n + ' to ' + a.t.name + '.'); a.t[a.k] = b.d; b.t[b.k] = a.d; } }
    grid.forEach((t) => SEATS.forEach((k) => { if (t[k]) return; const vet = free.filter((d) => rdLv(d) >= 4).sort((a, b) => rdLv(b) - rdLv(a))[0];
      if (vet && R() < 0.5) { free.splice(free.indexOf(vet), 1); t[k] = vet; news.push(t.name + ' signs ' + vet.n + '.'); }
      else { const rk = R() < 0.65, d = rdMake(null, rk ? 3.4 + R() * 2.2 : 4.5 + R() * 1.6, rk ? 19 + Math.floor(R() * 4) : 25 + Math.floor(R() * 7)); t[k] = d; news.push(t.name + (rk ? ' gives a debut to rookie ' : ' signs ') + d.n + ' (' + d.age + ', rated ' + Math.round(rdLv(d)) + ').'); }
    }));
    grid.forEach((t) => { L.cur[t.name] = t.drv.n; }); saveHist();
    return { grid, news };
  }
  const ordN = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  function rdToMine(t, d) {                              // a rival's driver as one you could hire: everything about them is public, so no scouting needed
    const A = ARCH[d.a] || ARCH[0], r = { id: 'rv_' + d.n.replace(/\W/g, ''), kind: 'driver', name: d.n, age: d.age, pace: clamp(Math.round(d.pace), 1, 10), cons: clamp(Math.round(d.cons), 1, 10), care: clamp(Math.round(d.care), 1, 10), trait: TRAITS[A.trait] ? A.trait : 'racer', extra: [], fussy: d.fussy != null ? d.fussy : (d.fussy = Math.round(Math.random() * 100) / 100), pot: d.age < 24 ? 4 : d.age < 29 ? 3 : 2, scouted: true, sl: 2, tag: null };
    normPot(r); if (t) { r.rival = t.name; r.fee = Math.round(10 + 2.2 * (r.pace + r.cons + r.care) + 40 * prestigeOf(t.name)); } return r;
  }
  function mineToRd(r) { const ai = ARCH.findIndex((a) => a.trait === r.trait); return { n: r.name, a: ai >= 0 ? ai : Math.floor(Math.random() * ARCH.length), age: r.age, pace: rdR(r.pace), cons: rdR(r.cons), care: rdR(r.care), fussy: r.fussy, w: 0, t: 0 }; }
  const rivalMarket = () => !season || !season.grid ? [] : [].concat(...season.grid.map((t) => drvsOf(t).map((d) => rdToMine(t, d)))).sort((a, b) => (b.pace + b.cons + b.care) - (a.pace + a.cons + a.care)).slice(0, 4);
  function takeRivalDriver(teamName, replacement, who) {      // a rival loses a driver: it signs your old one, or someone new
    const t = season.grid.find((x) => x.name === teamName); if (!t) return ''; const k = SEATS.find((q) => t[q] && t[q].n === who) || 'drv';
    const d = replacement || rdMake(null, 4.4 + Math.random() * 1.6, 24 + Math.floor(Math.random() * 7)); t[k] = d; rosterKey = ''; syncRoster(); return t.name + ' sign ' + d.n + ' to replace them.';
  }
  function teamStory() {                                // between races a rival team makes news, and it changes something
    if (!season || !season.grid || season.done || Math.random() > 0.5) return ''; const R = Math.random, rk = season.grid.slice().sort((a, b) => tPts(b.name) - tPts(a.name)), nx = TRACKS[SCH()[season.round + 1]] || null, at = nx ? ' at ' + nx.name : '';
    const part = () => pick(PARTS.filter((p) => p.id !== 'crew')), bump = (n, id, d) => { const u = season.ai[n] || (season.ai[n] = zeroUp()); u[id] = clamp((u[id] || 0) + d, 0, 6); };
    const k = R(), rb = season.rb || (season.rb = {}); let out = '';
    if (k < 0.3) { const t = rk.slice().sort((a, b) => rivalBudget(b.name) - rivalBudget(a.name))[Math.floor(R() * 4)], p = part(); bump(t.name, p.id, 1); out = t.name + ' bring a big ' + p.name.toLowerCase() + ' upgrade' + at + '.'; }
    else if (k < 0.48 && season.round >= 3) { const t = pick(rk.slice(-3)); rb[t.name] = Math.round(rivalBudget(t.name) * 0.88); out = t.name + ' cut costs after a poor start: their development slows.'; }
    else if (k < 0.62) { const t = pick(rk.slice(3)); rb[t.name] = Math.round(rivalBudget(t.name) * 1.12); out = t.name + ' announce a new investor: more money for development.'; }
    else if (k < 0.78 && season.round >= 2) { const lead = rk[0], t = pick(rk.slice(2)), p = part(); if ((season.ai[lead.name] || {})[p.id] > (season.ai[t.name] || {})[p.id]) { bump(t.name, p.id, 1); out = t.name + ' copy the ' + lead.name + ' ' + p.name.toLowerCase() + ' design.'; } }
    else if (k < 0.9) { const t = pick(rk.slice(0, 4)), p = part(); bump(t.name, p.id, -1); out = t.name + '\'s new ' + p.name.toLowerCase() + ' does not work: they go back to the old one.'; }
    else { const t = pick(season.grid), d = pick(drvsOf(t)); d.cons = rdR(d.cons + 0.4); rosterKey = ''; out = t.name + ' say ' + d.n + ' has been working with a new coach: fewer mistakes expected.'; }
    if (out) { season.stories = (season.stories || []).concat(out).slice(-4); } return out;
  }
  function teamValue(name) {                              // what a team is worth, in $ millions: its name, its money, this season's results, and your facilities
    const mx = Math.max(1, ...teamStandings().map((x) => x[1])), me = name === 'You', nm = me ? myTeamName() : name, pr = prestigeOf(nm);
    let v = 30 + 120 * pr + 40 * tPts(name) / mx + 0.2 * (me ? yearlyOf(season) + 60 : rivalBudget(name));
    if (me) v += 4 * BUILDINGS.reduce((a, bd) => a + bLv(bd.id), 0) + 1.5 * PARTS.reduce((a, p) => a + ((season.up && season.up[p.id]) || 0), 0);
    else v += 1.5 * PARTS.reduce((a, p) => a + ((season.ai[name] && season.ai[name][p.id]) || 0), 0);
    return Math.round(v);
  }
  function valueHtml() {
    if (!season || !season.grid) return ''; const all = ['You'].concat(season.grid.map((t) => t.name)).map((n) => [n, teamValue(n)]).sort((a, b) => b[1] - a[1]), i = all.findIndex((x) => x[0] === 'You');
    return '<div class="lab" style="margin-top:8px">Team value</div><div class="wx"><b>$' + all[i][1] + 'm</b> · ' + ordN(i + 1) + ' of ' + all.length + (i > 0 ? ' · ' + (all[0][0]) + ' lead at $' + all[0][1] + 'm' : ' · the most valuable team on the grid') + '<div class="dim" style="font-size:12.5px;margin-top:3px">Built from your history and prestige, results this season, budget, buildings and car. Win to grow it.</div>' +
      (season.stories && season.stories.length && season.round > 0 ? '<div class="lab" style="margin-top:6px">Paddock</div><ul class="rep">' + season.stories.slice().reverse().map((x) => '<li>' + x + '</li>').join('') + '</ul>' : '') + '</div>';
  }
  function gridHtml() {                                   // who races for whom this season
    if (!season || !season.grid) return ''; const sty = (d) => (ARCH[d.a] || ARCH[0]).type;
    return '<div class="lab" style="margin-top:8px">The grid this season</div><div class="tblwrap lt"><table class="tbl"><thead><tr><td>Team</td><td>Driver</td><td>Age</td><td>Pace</td><td>Cons.</td><td>Tyres</td><td>Style</td><td>Value</td></tr></thead><tbody>' +
      season.grid.map((t) => drvsOf(t).map((d, i) => '<tr><td>' + (i ? '' : '<span style="color:' + t.color + '">■</span> ' + t.name + (t.from === season.num && season.num > 1 ? ' <span class="dim">new</span>' : '')) + '</td><td>' + d.n + '</td><td>' + d.age + '</td><td>' + Math.round(d.pace) + '</td><td>' + Math.round(d.cons) + '</td><td>' + Math.round(d.care) + '</td><td>' + sty(d) + '</td><td>' + (i ? '' : '$' + teamValue(t.name) + 'm') + '</td></tr>').join('')).join('') + '</tbody></table></div>';
  }
  function loreRace(ranked, aw) {                       // your career writes the next chapters: winners, lap records, champions
    const L = lore(), y = loreYear(), tn = TR.def.name, tr = L.tracks[tn] || (L.tracks[tn] = { first: y, held: 0, rec: null, dw: {}, tw: {}, last: [] }), w = ranked[0], out = [];
    if (!w) return out; const team = (c) => c.player || c.name === MATE ? myTeamName() : (c.T && c.T.team) || c.name, drv = (c) => c.name === MATE ? ((season && season.driver2 && season.driver2.name) || 'Second driver') : c.player ? ((season && season.driver && season.driver.name) || 'Reserve driver') : ((c.T && c.T.drvName) || L.cur[c.name] || c.name);
    const gw = !w.player && w.name !== MATE && season && season.grid && season.grid.find((t) => t.name === (w.T && w.T.team)); if (gw) { const dd = drvsOf(gw).find((d) => d.n === w.T.drvName); if (dd) dd.w = (dd.w || 0) + 1; }
    const tw = team(w), dw = drv(w), prevT = [...tr.last].reverse().find((x) => x[2] === tw), firstHere = !tr.tw[tw]; tr.held++; tr.dw[dw] = (tr.dw[dw] || 0) + 1; tr.tw[tw] = (tr.tw[tw] || 0) + 1; tr.last.push([y, dw, tw]); if (tr.last.length > 5) tr.last.shift();
    const T = L.teams[tw] || (L.teams[tw] = { from: y, to: 9999, titles: 0, ct: 0, wins: 0, pod: 0 }); T.wins++; out.push((w.player || w.name === MATE ? 'History: ' + tw + ' win number ' + T.wins : 'History: ' + dw + ' wins for ' + tw + ', their win number ' + T.wins) + (firstHere ? ', and their first ever at ' + tn + '.' : prevT ? '.' : ' and first at ' + tn + ' in a while.')); ranked.slice(0, 3).forEach((c) => { const t2 = L.teams[team(c)] || (L.teams[team(c)] = { from: y, to: 9999, titles: 0, ct: 0, wins: 0, pod: 0 }); t2.pod++; });
    const fl = aw && aw.laps && aw.laps[0]; if (fl && fl.t && (!tr.rec || fl.t < tr.rec.t)) { const c = cars.find((x) => x.name === fl.name); const old = tr.rec; tr.rec = { t: +fl.t.toFixed(3), d: c ? drv(c) : fl.name, tm: c ? team(c) : fl.name, y }; out.push('New lap record at ' + tn + ': ' + fmt(fl.t) + ' by ' + tr.rec.d + ' (' + tr.rec.tm + ')' + (old ? ', beating ' + old.d + ' from ' + old.y : '') + '.'); }
    saveHist(); return out;
  }
  function loreSeasonEnd() {                            // the champions of the season you just finished join the roll of honour
    const L = lore(), y = loreYear(); if (L.seasons.some((x) => x[0] === y)) return; const ord = standings(); if (!ord.length) return;
    const cn = ord[0][0], tm = teamOfCar(cn), tn = tm === 'You' ? myTeamName() : tm, spec = ROSTER.find((r) => r.name === cn);
    const dn = cn === MATE ? ((season.driver2 && season.driver2.name) || 'Reserve driver') : cn === 'You' ? ((season.driver && season.driver.name) || 'Reserve driver') : (spec && spec.drvName) || L.cur[tm] || cn;
    const ct0 = teamStandings()[0][0], ctn = ct0 === 'You' ? myTeamName() : ct0;
    L.seasons.push([y, dn, tn, ctn, SCHEDULE.length]); const T = L.teams[tn] || (L.teams[tn] = { from: y, to: 9999, titles: 0, ct: 0, wins: 0, pod: 0 }); T.titles++; const C = L.teams[ctn] || (L.teams[ctn] = { from: y, to: 9999, titles: 0, ct: 0, wins: 0, pod: 0 }); C.ct++;
    const gc = spec && (season.grid || []).find((t) => t.name === spec.team); if (gc) { const dd = drvsOf(gc).find((d) => d.n === spec.drvName); if (dd) dd.t = (dd.t || 0) + 1; } saveHist();
  }
  const ord3 = (o) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]);
  function loreOverviewHtml() {
    const L = lore(), last = L.seasons[L.seasons.length - 1], Y1 = L.career - 1, tms = Object.entries(L.teams).sort((a, b) => b[1].titles - a[1].titles || b[1].wins - a[1].wins);
    const gone = tms.filter(([, t]) => t.to < 9999), streak = (() => { let best = { n: '', k: 0 }, cur = { n: '', k: 0 }; L.seasons.forEach((x) => { cur = x[2] === cur.n ? { n: cur.n, k: cur.k + 1 } : { n: x[2], k: 1 }; if (cur.k > best.k) best = { ...cur }; }); return best; })();
    const tdl = L.drivers.slice(0, 5).map((d) => '<li><b>' + d.n + '</b> · ' + d.titles + ' title' + (d.titles === 1 ? '' : 's') + ', ' + d.wins + ' wins (' + d.from + '–' + d.to + ', ' + d.teams.join(', ') + ')</li>').join('');
    return '<div class="wx" style="margin:4px 0 10px"><b style="font-size:16px">The story so far · ' + L.y0 + '–' + Y1 + '</b><div class="dim" style="margin:4px 0 8px">' + (Y1 - L.y0 + 1) + ' seasons and ' + L.cnt + ' races before your team arrives. The reigning champion is <b>' + (last ? last[1] + '</b> with <b>' + last[2] : '') + '</b>. Your first season is ' + L.career + '.</div>' +
      '<div class="lab">Most successful teams</div><ul class="rep">' + tms.slice(0, 5).map(([n, t]) => '<li><b>' + n + '</b> · ' + t.titles + ' drivers\' title' + (t.titles === 1 ? '' : 's') + ', ' + t.wins + ' wins' + (t.to < 9999 ? ' <span class="dim">(' + t.from + '–' + t.to + ', no longer racing)</span>' : ' <span class="dim">(since ' + t.from + ')</span>') + '</li>').join('') + '</ul>' +
      '<div class="lab">Greatest drivers</div><ul class="rep">' + tdl + '</ul>' +
      (season && season.grid ? '<div class="lab">Your rivals</div><div style="font-size:13px;line-height:1.6">' + season.grid.map((t) => '<span style="white-space:nowrap"><span style="color:' + t.color + '">■</span> <b>' + t.name + '</b> ' + drvsOf(t).map((d) => d.n).join(' & ') + '</span>').join(' · ') + '</div>' : '') +
      '<div class="lab">Recent champions</div><ul class="rep">' + L.seasons.slice(-5).reverse().map((x) => '<li>' + x[0] + ': <b>' + x[1] + '</b> (' + x[2] + ')</li>').join('') + '</ul>' +
      '<div class="dim" style="font-size:12.5px">' + (streak.k >= 3 ? 'Longest run of titles: ' + streak.n + ', ' + streak.k + ' in a row. ' : '') + (gone.length ? 'Lost names: ' + gone.slice(0, 4).map(([n, t]) => n + ' (' + t.titles + ' titles)').join(', ') + '.' : '') + ' More in the garage, under History.</div></div>';
  }
  function trackMapSvg() {        // the circuit from above: the racing surface, the DRS zones in green and the start line
    const N = 160, pts = []; for (let i = 0; i <= N; i++) pts.push(posAt(TOTAL * i / N, 0));
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; pts.forEach((p) => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); });
    const pad = 60, d = (a) => a.map((p, i) => (i ? 'L' : 'M') + Math.round(p.x) + ' ' + Math.round(p.y)).join('');
    const drsP = (TR.drsZones || []).map((z) => { const a = []; for (let k = 0; k <= 20; k++) a.push(posAt(z.s0 + z.len * k / 20, 0)); return '<path d="' + d(a) + '" fill="none" stroke="#3ddc97" stroke-width="34" stroke-linecap="round"/>'; }).join('');
    const f = posAt(TR.finishS, 0), fa = headAt(TR.finishS), nx = -Math.sin(fa), ny = Math.cos(fa);
    return '<svg class="ovMap" viewBox="' + Math.round(x0 - pad) + ' ' + Math.round(y0 - pad) + ' ' + Math.round(x1 - x0 + 2 * pad) + ' ' + Math.round(y1 - y0 + 2 * pad) + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Circuit map">' +
      '<path d="' + d(pts) + 'Z" fill="none" stroke="#3a4250" stroke-width="44" stroke-linejoin="round"/>' + drsP + '<path d="' + d(pts) + 'Z" fill="none" stroke="#c9d1db" stroke-width="12" stroke-linejoin="round"/>' +
      '<line x1="' + Math.round(f.x - nx * 44) + '" y1="' + Math.round(f.y - ny * 44) + '" x2="' + Math.round(f.x + nx * 44) + '" y2="' + Math.round(f.y + ny * 44) + '" stroke="#ffb703" stroke-width="16"/></svg>';
  }
  function raceOverviewHtml(wx) {        // everything about this race at a glance, before you set anything up
    if (!TR || !TR.def) return '';
    const D0 = TR.def, life = D0.life || { S: 4, M: 6, H: 11 }, tank = TR.avgBurn ? 100 / TR.avgBurn : (D0.lpt || 6);
    const fuelStops = Math.max(0, Math.ceil(LAPS / tank - 0.001) - 1);
    let tyreStops = 1; while (tyreStops < 6 && life.H * tyreStops + life.M < LAPS) tyreStops++;      // the two-compound rule means at least one stop
    const stops = Math.max(fuelStops, tyreStops), ot = D0.ot, grade = (pc) => pc >= 67 ? 'Easy' : pc >= 34 ? 'Average' : 'Hard';
    let rec = '', last = '';
    try { const tr = lore().tracks[D0.name]; if (tr) { if (tr.rec) rec = '<b>' + fmt(tr.rec.t) + '</b><br><span class="dim">' + tr.rec.d + ', ' + tr.rec.y + '</span>'; const lw = tr.last[tr.last.length - 1]; if (lw) last = '<b>' + lw[1] + '</b><br><span class="dim">' + lw[2] + ', ' + lw[0] + '</span>'; } } catch (e) {}
    const tile = (k, v) => '<div class="wx"><span class="k">' + k + '</span>' + v + '</div>', amb = D0.ambient == null ? 0.45 : D0.ambient;
    const tempK = amb >= 0.48 ? 'Hot' : amb <= 0.38 ? 'Cool' : 'Mild', wk = D0.wearK || 1;
    return '<div class="lab">Race overview</div>' + trackMapSvg() +
      '<p class="dim" style="margin:0 0 6px;font-size:12px"><span style="color:#ffb703">━</span> start line · <span style="color:#3ddc97">━</span> DRS zones</p>' +
      '<div class="ovGrid">' +
      tile('Race', '<b>' + LAPS + ' laps</b> · ' + Math.round(pctNow() / 2) + ' km<br><span class="dim">about ' + Math.round(LAPS * D0.lapT / 60) + ' min, ' + D0.turns + ' turns</span>') +
      tile('Weather', wx ? '<b>' + WX_NAME[wx.type][0].toUpperCase() + WX_NAME[wx.type].slice(1) + '</b><br><span class="dim">safety car ' + Math.round(wx.sc * 100) + '%</span>' : '<b>Dry</b>') +
      (() => { let fast = null; try { const r = stratSim(); fast = r && r.plans[0] ? r.plans[0].n : null; } catch (e) {} const sn = fast != null ? fast : stops; return tile('Fastest strategy', '<b>' + sn + ' stop' + (sn === 1 ? '' : 's') + '</b><br><span class="dim">' + (fast != null && fast !== stops ? 'quicker than the minimum ' + stops : 'fuel needs ' + fuelStops + ', tyres ' + tyreStops) + '</span>'); })() +
      tile('Tyre life to the cliff', '<b style="color:' + COMP.S.col + '">S</b> ' + life.S.toFixed(1) + ' · <b style="color:' + COMP.M.col + '">M</b> ' + life.M.toFixed(1) + ' · <b>H</b> ' + life.H.toFixed(1) + '<br><span class="dim">laps</span>') +
      tile('Full tank', '<b>' + tank.toFixed(1) + ' laps</b><br><span class="dim">' + Math.round(100 / tank) + '% a lap</span>') +
      tile('Overtaking', ot ? '<b>' + (D0.hard ? 'Hard' : grade(ot.pct)) + '</b><br><span class="dim">about ' + Math.round(ot.avg * (pctNow() / 2) / 35) + ' passes</span>' : '<b>–</b>') +
      tile('Pit stop', '<b>' + (D0.pit != null ? D0.pit.toFixed(1) : '7.5') + ' s</b> in the lane<br><span class="dim">plus 3 s or more stopped</span>') +
      tile('Track', '<b>' + tempK + '</b><br><span class="dim">' + (wk > 1.15 ? 'high tyre wear' : wk < 0.9 ? 'easy on tyres' : 'normal tyre wear') + '</span>') +
      (rec ? tile('Lap record', rec) : '') + (last ? tile('Last winner', last) : '') + (raceOddsHtml() ? tile('Favourites to win', raceOddsHtml()) : '') +
      '</div>';
  }
  function trackLoreHtml(tn) {
    const L = lore(), tr = L.tracks[tn]; if (!tr) return ''; const dw = ord3(tr.dw)[0], tw = ord3(tr.tw)[0], lw = tr.last[tr.last.length - 1];
    return '<div class="lab" style="margin-top:8px">Circuit history</div><div class="wx">' + (tr.rec ? 'Lap record <b>' + fmt(tr.rec.t) + '</b> · ' + tr.rec.d + ', ' + tr.rec.tm + ', ' + tr.rec.y : 'No lap record yet') + '<div class="dim" style="margin-top:4px">First race ' + tr.first + ' · ' + tr.held + ' held' + (dw ? ' · most wins: ' + dw[0] + ' (' + dw[1] + '), ' + tw[0] + ' (' + tw[1] + ' as a team)' : '') + (lw ? ' · last winner: ' + lw[1] + ', ' + lw[2] + ' (' + lw[0] + ')' : '') + '</div></div>';
  }
  function loreFullHtml() {
    const L = lore(), tms = Object.entries(L.teams).sort((a, b) => b[1].titles - a[1].titles || b[1].wins - a[1].wins);
    const t0 = gridHtml(), t1 = '<div class="lab" style="margin-top:8px">Teams</div><div class="tblwrap lt"><table class="tbl"><thead><tr><td>Team</td><td>Titles</td><td>Wins</td><td>Podiums</td><td>Prestige</td></tr></thead><tbody>' + tms.map(([n, t]) => { const pr = prestigeOf(n); return '<tr' + (n === myTeamName() ? ' style="color:var(--amber)"' : '') + '><td>' + n + (t.to < 9999 ? ' <span class="dim">(' + t.from + '–' + t.to + ')</span>' : '') + '</td><td>' + t.titles + '</td><td>' + t.wins + '</td><td>' + t.pod + '</td><td>' + (t.to < 9999 ? '—' : '★'.repeat(1 + Math.round(pr * 4))) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    const t2 = '<div class="lab" style="margin-top:8px">Drivers</div><div class="tblwrap lt"><table class="tbl"><thead><tr><td>Driver</td><td>Years</td><td>Titles</td><td>Wins</td><td>Teams</td></tr></thead><tbody>' + L.drivers.slice(0, 20).map((d) => '<tr><td>' + d.n + '</td><td>' + d.from + '–' + d.to + '</td><td>' + d.titles + '</td><td>' + d.wins + '</td><td>' + d.teams.join(', ') + '</td></tr>').join('') + '</tbody></table></div>';
    const t3 = '<div class="lab" style="margin-top:8px">Circuits</div><div class="tblwrap lt"><table class="tbl"><thead><tr><td>Circuit</td><td>Since</td><td>Lap record</td><td>Most wins</td><td>Last winner</td></tr></thead><tbody>' + Object.entries(L.tracks).sort((a, b) => a[1].first - b[1].first).map(([n, tr]) => { const dw = ord3(tr.dw)[0], lw = tr.last[tr.last.length - 1]; return '<tr><td>' + n + '</td><td>' + tr.first + '</td><td>' + (tr.rec ? fmt(tr.rec.t) + ' <span class="dim">' + tr.rec.d + ' ' + tr.rec.y + '</span>' : '–') + '</td><td>' + (dw ? dw[0] + ' (' + dw[1] + ')' : '–') + '</td><td>' + (lw ? lw[1] + ' ' + lw[0] : '–') + '</td></tr>'; }).join('') + '</tbody></table></div>';
    const t4 = '<details style="margin-top:8px"><summary class="lab" style="cursor:pointer">Every champion</summary><div class="tblwrap lt"><table class="tbl"><tbody>' + L.seasons.slice().reverse().map((x) => '<tr><td>' + x[0] + '</td><td>' + x[1] + '</td><td>' + x[2] + '</td></tr>').join('') + '</tbody></table></div></details>';
    return loreOverviewHtml() + t0 + t1 + t2 + t3 + t4;
  }
  const saveSeason = () => { try { localStorage.setItem(SKEY, JSON.stringify(season)); } catch (e) { /* storage unavailable */ } };
  // ---- recruits: drivers and engineers, with multi-season contracts that develop over time
  const DRIVER_NAMES = ['R. Okafor', 'T. Lindqvist', 'S. Moreau', 'J. Ferreira', 'K. Tanaka', 'A. Novak', 'L. Haddad', 'P. Ivanova', 'D. Reyes', 'E. Larsen', 'C. Bianchi', 'N. Osei', 'M. Kovacs', 'H. Brandt', 'I. Duarte', 'V. Sato'];
  const ENG_NAMES = ['Dr. Hollis', 'Dr. Varga', 'Dr. Mbeki', 'Dr. Rossi', 'Dr. Chen', 'Dr. Lund', 'Dr. Petrov', 'Dr. Alvarez', 'Dr. Kim', 'Dr. Nolan', 'Dr. Okoye', 'Dr. Berg'];
  const STATN = { pace: 'pace', cons: 'consistency', care: 'tyre care' };
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  let rid = 1, lastGridPos = null;
  const TRAITS = {
    wet: { name: 'Wet master', text: 'grips harder in the rain and keeps pace on wet tyres' },
    quali: { name: 'Qualifier', text: 'finds extra time on a flying lap, so a better grid slot' },
    start: { name: 'Quick starter', text: 'reacts fastest to the lights' },
    tyres: { name: 'Tyre whisperer', text: 'tyres last about 10% longer' },
    fuel: { name: 'Fuel saver', text: 'burns about 5% less fuel' },
    racer: { name: 'Racer', text: 'attacks from further back and passes more often' },
    hs: { name: 'High-speed specialist', text: 'carries extra speed through fast sweepers and flat-out corners, a little less sure in the slow ones' },
    slow: { name: 'Hairpin specialist', text: 'quick through slow corners and chicanes, a little less sure in the fast ones' },
    brave: { name: 'Late braker', text: 'brakes later than anyone and dives down the inside, but wears the tyres and risks contact' },
    smooth: { name: 'Smooth operator', text: 'gentle on the tyres (about 6% longer life), but never quite on the limit' },
    defender: { name: 'Wall', text: 'hard to pass: holds the line and defends well when attacked' },
    cool: { name: 'Cool head', text: 'half as many mistakes, even in traffic and in the wet' },
    late: { name: 'Late charger', text: 'finds extra pace in the last quarter of the race' },
    aero: { name: 'Downforce lover', text: 'gets more out of every aero upgrade, so better in cornering as the car develops' },
    drs: { name: 'Slipstream hunter', text: 'gets a bigger boost from DRS and the tow' },
    engine: { name: 'Engine whisperer', text: 'looks after the power unit: about 30% fewer breakdowns' },
    setup: { name: 'Feedback king', text: 'tells the engineers exactly what the car needs: a poor set-up costs about 30% less' },
    hothead: { name: 'Hot-headed', text: 'quicker through the corners, but makes about 40% more mistakes and uses the tyres harder' },
    // weaknesses: some drivers come with one, and the driver development centre can coach it out of them
    nervous: { bad: true, name: 'Nervous starter', text: 'slow away from the lights' },
    tyrekiller: { bad: true, name: 'Tyre killer', text: 'tyres wear about 12% faster' },
    thirsty: { bad: true, name: 'Heavy right foot', text: 'burns about 6% more fuel' },
    wetfear: { bad: true, name: 'Hates the rain', text: 'less grip and more mistakes in the wet' },
    poorquali: { bad: true, name: 'Poor qualifier', text: 'cannot find the last tenth on a flying lap' },
    erratic: { bad: true, name: 'Error-prone', text: 'about 60% more mistakes and more track-limits strikes' },
    timid: { bad: true, name: 'Timid in traffic', text: 'slow to attack and easy to pass' },
    lazy: { bad: true, name: 'Poor feedback', text: 'cannot tell the engineers what the car needs: a poor set-up costs about 30% more' }
  };
  const GOOD_TRAITS = Object.keys(TRAITS).filter((k) => !TRAITS[k].bad), BAD_TRAITS = Object.keys(TRAITS).filter((k) => TRAITS[k].bad);
  const drvAll = (d) => d ? [d.trait].concat(d.extra || []).filter(Boolean) : [];
  const drvHas = (id) => drvAll(gameMode === 'season' && season && season.driver ? season.driver : BASE_DRV).includes(id);
  const trOf = (c) => c.player ? (c.drv && c.drv.trait) : (c.T && c.T.trait), trIs = (c, id) => trOf(c) === id || !!(c.player && c.drv && c.drv.extra && c.drv.extra.includes(id));
  function makeDriver(kind) {
    const age = kind === 'prospect' ? rnd(18, 21) : kind === 'star' ? rnd(27, 31) : kind === 'pay' ? rnd(19, 24) : rnd(19, 38), base = (kind === 'prospect' ? 1.5 : kind === 'star' ? 5.5 : kind === 'pay' ? 1 : 2 + rnd(0, 2) * 1.5) + (kind ? 0 : age < 22 ? -1.2 : age < 25 ? -0.6 : age < 32 ? 0.4 : 0), st = () => clamp(Math.round(base + rnd(0, 3)), 1, 9);
    return normPot({ id: 'd' + Date.now() + '_' + rid++, kind: 'driver', scouted: false, fz: { pace: rnd(-1, 1), cons: rnd(-1, 1), care: rnd(-1, 1), pot: Math.round((Math.random() * 2 - 1) * 15) / 10 }, name: pick(DRIVER_NAMES), trait: Math.random() < (kind === 'star' ? 0.12 : 0.3) ? pick(BAD_TRAITS) : pick(GOOD_TRAITS), extra: [], age, pace: st(), cons: st(), care: st(), fussy: Math.round(Math.random() * 100) / 100, pot: kind === 'prospect' ? rnd(4, 5) : age < 24 ? rnd(3, 5) : age < 31 ? rnd(2, 4) : rnd(1, 2), tag: kind || null });
  }
  const lvlOf = (r) => r.kind === 'driver' ? Math.max(r.pace, r.cons, r.care) : r.level;
  const normPot = (r) => { if (!r) return r; r.pot = r.kind === 'driver' ? clamp(Math.max(r.pot, Math.ceil((lvlOf(r) - 4) / 1.2)), 1, 5) : clamp(Math.max(r.pot, r.level), 1, 5); return r; };      // potential is the ceiling: nobody is already better than their potential
  function makeHead() { return normPot({ scouted: false, fz: { level: rnd(-1, 1), pot: Math.round((Math.random() * 2 - 1) * 15) / 10 }, id: 'h' + Date.now() + '_' + rid++, kind: 'head', spec: pick(['aero', 'power', 'mech']), name: pick(ENG_NAMES), age: rnd(35, 62), level: Math.min(5, rnd(1, 4) + (Math.random() < 0.12 ? 1 : 0)), pot: rnd(1, 4) }); }
  function makeEngineer() { return normPot({ scouted: false, fz: { level: rnd(-1, 1), pot: Math.round((Math.random() * 2 - 1) * 15) / 10 }, id: 'e' + Date.now() + '_' + rid++, kind: 'engineer', name: pick(ENG_NAMES), age: rnd(28, 60), part: pick(PARTS).id, level: Math.min(5, rnd(1, 4) + (Math.random() < 0.1 ? 1 : 0)), pot: rnd(2, 5) }); }
  const SCOUT_COST = { driver: 3, engineer: 4, head: 5 }, FULL_SCOUT = 2, SPONSOR_NAMES = ['Apex Oil', 'Nitro Cola', 'Vela Bank', 'Torque Tools', 'Halo Energy', 'Meridian Air', 'Kestrel Watches', 'Bolt Mobile'];
  const sl = (r) => r.sl != null ? r.sl : (r.scouted === false ? 0 : 2);           // scouting level: 0 none, 1 basic (exact stats, potential within half a star), 2 full (everything exact)
  const potNoise = (r) => { if (!r.fz) return 0; if (r.fz.pot == null) r.fz.pot = Math.round((Math.random() * 2 - 1) * 15) / 10; return r.fz.pot; };
  const potFloor = (r) => r.kind === 'driver' ? clamp(Math.ceil(((unknown(r) ? Math.max(eff(r, 'pace'), eff(r, 'cons'), eff(r, 'care')) : lvlOf(r)) - 4) / 1.2), 1, 5) : clamp(unknown(r) ? eff(r, 'level') : r.level, 1, 5);
  const potEst = (r) => Math.max(potFloor(r), clamp(r.pot + (sl(r) === 0 ? potNoise(r) : sl(r) === 1 ? potNoise(r) * 0.35 : 0), 1, 5));
  const peakOf = (r) => clamp(Math.round(4 + 1.2 * r.pot), 5, 10);                // the highest rating a driver can reach
  const growthK = () => 1 + 0.25 * bLv('devc') + 0.08 * bLv('sim');              // a driver development centre makes drivers improve faster
  function potTxt(r) {
    const x = potEst(r), n = Math.round(x), sv = sl(r), pm = sv === 2 ? 0 : sv === 1 ? 0.5 : 1.5;
    const lo = Math.max(potFloor(r), x - pm), hi = Math.min(5, x + pm), pk = (v) => clamp(Math.round(4 + 1.2 * v), 5, 10);
    const rng = sv === 2 ? '' : ' · could be ' + lo.toFixed(1) + ' to ' + hi.toFixed(1);
    const peak = r.kind !== 'driver' ? ' · can reach level ' + (sv === 2 ? Math.round(r.pot) : Math.round(lo) === Math.round(hi) ? Math.round(lo) : Math.round(lo) + ' to ' + Math.round(hi)) + '/5' : ' · can reach about ' + (sv === 2 ? peakOf(r) : pk(lo) === pk(hi) ? pk(lo) : pk(lo) + ' to ' + pk(hi)) + '/10';
    return ' Potential <b>' + '★'.repeat(n) + '☆'.repeat(5 - n) + '</b> ' + (sv === 2 ? x.toFixed(1) + ' of 5' : '≈ ' + x.toFixed(1) + ' of 5' + rng) + peak;
  }
  const unknown = (r) => sl(r) === 0 && !!r.fz;                           // an unscouted recruit shows an estimate, off by up to one
  const eff = (r, k) => unknown(r) ? clamp(r[k] + (r.fz[k] || 0), 1, r.kind === 'driver' ? 10 : 5) : r[k];
  const PAY_DRV = 8;      // a pay driver brings this much sponsorship a season ($k)
  const salary = (r) => r.kind === 'driver' && r.tag === 'pay' ? 0 : r.kind === 'driver' ? (() => { const sm = eff(r, 'pace') + eff(r, 'cons') + eff(r, 'care'), bad = !unknown(r) && TRAITS[r.trait] && TRAITS[r.trait].bad; return Math.round((6 + 0.8 * sm + 0.05 * sm * sm) * (bad ? 0.85 : 1.05) * (1 + 0.08 * ((r.extra || []).length))); })() : r.kind === 'head' ? Math.round(10 + 8 * eff(r, 'level')) : Math.round(5 + 5 * eff(r, 'level'));
  const contractCost = (r, yrs) => r.tag === 'pay' ? -PAY_DRV * yrs : Math.round(salary(r) * yrs * (1 - 0.1 * (yrs - 1)));
  const withPay = (m) => { if (m && m.drivers && !m.drivers.some((d) => d.tag === 'pay')) { const taken = new Set(m.drivers.map((d) => d.name).concat(season ? [season.driver, season.driver2].filter(Boolean).map((d) => d.name) : [])); let d = makeDriver('pay'), k = 0; while (taken.has(d.name) && k++ < 30) d = makeDriver('pay'); m.drivers.push(d); } return m; };      // there is always someone you can afford      // longer deals are cheaper per season
  const newMarket = () => withPay({ drivers: (() => { const l = []; while (l.length < 8) { const d = makeDriver(l.length === 6 || l.length === 7 ? 'prospect' : l.length === 5 ? 'star' : null); if (!l.some((x) => x.name === d.name)) l.push(d); } return l; })(), engineers: [], heads: Array.from({ length: 3 }, makeHead) });
  function refreshMarket() { const m = season.market; { const idx = m.drivers.map((d, i) => d.tag === 'pay' ? -1 : i).filter((i) => i >= 0), taken = new Set(m.drivers.map((d) => d.name).concat([season.driver, season.driver2].filter(Boolean).map((d) => d.name))); let d = makeDriver(), k = 0; while (taken.has(d.name) && k++ < 30) d = makeDriver(); if (idx.length) m.drivers[pick(idx)] = d; } withPay(m); m.engineers = []; if (!m.heads) m.heads = Array.from({ length: 3 }, makeHead); else if (Math.random() < 0.4) m.heads[rnd(0, m.heads.length - 1)] = makeHead(); }
  const BUILDINGS = [
    { id: 'office', name: 'Design office', parts: [], staff: 4, fx: (n) => '+' + 2 * n + ' development focus each race, ' + 4 * n + ' designers who help every part a little' },
    { id: 'engshop', name: 'Engine shop', parts: ['engine', 'fuel'], staff: 6, fx: (n) => 6 * n + ' engineers: +' + (1.6 * n).toFixed(1).replace('.0', '') + ' to the odds of gains on engine and fuel system' },
    { id: 'tunnel', name: 'Wind tunnel', parts: ['aero', 'chassis'], staff: 6, fx: (n) => 6 * n + ' aerodynamicists: +' + (1.6 * n).toFixed(1).replace('.0', '') + ' to the odds of gains on aerodynamics and chassis' },
    { id: 'sim', name: 'Driver simulator', parts: [], fx: (n) => '+' + (0.4 * n).toFixed(1) + ' driver pace and consistency for your driver' },
    { id: 'devc', name: 'Driver development centre', parts: [], fx: (n) => 'drivers improve about ' + 25 * n + '% faster, and a ' + (2.5 * n).toFixed(1).replace('.0', '') + '% chance each race that your driver learns a new trait or has a weakness coached out' },
    { id: 'academy', name: 'Pit academy', parts: ['crew', 'tyres'], staff: 6, fx: (n) => 6 * n + ' mechanics: +' + (1.6 * n).toFixed(1).replace('.0', '') + ' to the odds of gains on pit crew and suspension' }
  ], BUILD_COST = [20, 35, 55, 80, 110], BMAX = 5;
  const bLv = (id) => (season.build && season.build[id]) || 0;
  const maxEng = () => 0;      // part engineers are no longer hired one by one: they come with the buildings
  // the people come with the buildings: each level of a workshop brings its own staff. You hire two people: the driver and the head engineer, who leads them all
  const HEAD_SPEC = { aero: { name: 'Aerodynamics', parts: ['aero', 'chassis'] }, power: { name: 'Power unit', parts: ['engine', 'fuel'] }, mech: { name: 'Mechanical', parts: ['tyres', 'crew'] } };
  const headSpec = (h) => h && (h.spec || (h.spec = ['aero', 'power', 'mech'][[...String(h.id || h.name)].reduce((t, ch) => t + ch.charCodeAt(0), 0) % 3]));
  const staffOf = (part) => BUILDINGS.reduce((t, b) => t + (b.parts.includes(part) ? 1.6 * bLv(b.id) : 0), 0) + 0.25 * bLv('office');
  const engBoost = (part) => { const h = season.head, lv = h ? h.level : 0; return Math.min(6, staffOf(part) * (1 + 0.08 * lv) + 0.6 * lv + (h && HEAD_SPEC[headSpec(h)].parts.includes(part) ? 1 : 0)); };
  const staffCount = () => BUILDINGS.reduce((t, b) => t + (b.staff || 0) * bLv(b.id), 0);
  const upkeepOf = (bl) => BUILDINGS.reduce((t, b) => t + ((bl && bl[b.id]) || 0) * (b.staff ? 6 : 3), 0);      // staffed workshops cost more to run: their people are paid from the upkeep
  const preSeason = () => true;      // drivers and the head engineer can be hired and fired at any time
  const ebTxt = (x) => (Math.round(x * 10) / 10).toString();
  function developRecruits(lines) {                    // your hires keep learning after every race
    { const d = season.driver, lv = bLv('devc');      // the development centre can teach your driver a new trait, or coach a weakness out of them
      if (d && lv > 0 && Math.random() < 0.025 * lv) {
        const have = drvAll(d), learn = GOOD_TRAITS.filter((k) => !have.includes(k));
        if (TRAITS[d.trait] && TRAITS[d.trait].bad) { const was = TRAITS[d.trait].name; d.trait = pick(learn); lines.push('Driver development centre: ' + d.name + ' has worked on the weakness (' + was.toLowerCase() + ') and is now a ' + TRAITS[d.trait].name.toLowerCase() + '.'); }
        else if ((d.extra || []).length < 2 && learn.length) { const k = pick(learn); (d.extra = d.extra || []).push(k); lines.push('Driver development centre: ' + d.name + ' has learned a new trait: ' + TRAITS[k].name.toLowerCase() + ' (' + TRAITS[k].text + ').'); }
      }
    }
    const d = season.driver;
    if (d && Math.random() < (0.12 + 0.05 * d.pot + (d.age < 25 ? 0.08 : 0)) * growthK()) {
      const ks = ['pace', 'cons', 'care'].filter((k) => d[k] < peakOf(d));
      if (ks.length) { const k = pick(ks); d[k]++; lines.push('Driver ' + d.name + ' improved ' + STATN[k] + ' to ' + d[k] + '.'); }
    }
    const hd = season.head; if (hd && hd.level < Math.round(hd.pot) && Math.random() < 0.03 + 0.03 * hd.pot) { hd.level++; lines.push('Head engineer ' + hd.name + ' stepped up to level ' + hd.level + '.'); }
    season.engineers.forEach((e) => { if (e.level < Math.round(e.pot) && Math.random() < 0.04 + 0.03 * e.pot) { e.level++; lines.push('Engineer ' + e.name + ' stepped up to level ' + e.level + '.'); } });
  }
  function ageDriver(d) {                              // a season of growth or decline: youngsters improve, veterans fade, and the oldest retire
    const young = d.age < 26, old = d.age >= 32; const ch = [];
    ['pace', 'cons', 'care'].forEach((k) => { if (young && Math.random() < (0.28 + 0.07 * d.pot) * Math.min(2.2, growthK()) && d[k] < peakOf(d)) { d[k]++; ch.push(STATN[k] + ' up'); } else if (old && Math.random() < 0.09 * (d.age - 30) && d[k] > 1) { d[k]--; ch.push(STATN[k] + ' down'); } else if (!young && !old && Math.random() < 0.1 * growthK() && d[k] < peakOf(d)) { d[k]++; ch.push(STATN[k] + ' up'); } });
    return { retire: d.age >= 35 && Math.random() < (d.age - 34) * 0.22, ch };
  }
  function rollover(prev) {                            // between seasons: contracts run down, people age
    const gone = [], keep = (r) => { r.age++; r.years--; return r.years > 0; };
    prev.news = [];
    if (prev.driver) { const d = prev.driver, a = ageDriver(d); if (a.ch.length) prev.news.push(d.name + ' (' + d.age + '): ' + a.ch.join(', ')); if (a.retire) { prev.news.push(d.name + ' has retired from racing.'); prev.driver = null; } else if (!keep(d)) { gone.push(d); prev.driver = null; prev.news.push(d.name + "'s contract ran out."); } }
    if (prev.driver2) { const d = prev.driver2, a = ageDriver(d); if (a.ch.length) prev.news.push(d.name + ' (' + d.age + '): ' + a.ch.join(', ')); if (a.retire) { prev.news.push(d.name + ' has retired from racing.'); prev.driver2 = null; } else if (!keep(d)) { gone.push(d); prev.driver2 = null; prev.news.push(d.name + "'s contract ran out. Your second car is parked until you sign another driver."); } }
    if (!prev.driver && prev.driver2) { prev.driver = prev.driver2; prev.driver2 = null; }      // the second driver steps up
    if (prev.head && !keep(prev.head)) { gone.push(prev.head); prev.head = null; }
    prev.engineers = prev.engineers.filter((e) => { if (e.age >= 62 && Math.random() < 0.3) { prev.news.push(e.name + ' has retired.'); return false; } if (keep(e)) return true; gone.push(e); return false; });
    return gone;
  }
  function genGoals() {
    const rival = () => pick(RTEAMS).name;
    const easy = [{ t: 'champ', n: 5, pay: 40 }, { t: 'pts', n: 35, pay: 36 }, { t: 'podium', n: 1, pay: 33 }];
    const mid = [{ t: 'champ', n: 3, pay: 80 }, { t: 'wins', n: 1, pay: 66 }, { t: 'beat', rival: rival(), pay: 60 }, { t: 'podium', n: 3, pay: 73 }];
    const hard = [{ t: 'champ', n: 1, pay: 170 }, { t: 'wins', n: 3, pay: 145 }, { t: 'podium', n: 6, pay: 130 }, { t: 'pts', n: 100, pay: 140 }];
    const out = [];
    for (const g of [pick(easy), pick(mid), pick(hard)]) if (!out.some((o) => o.t === g.t)) out.push(g);
    return out;
  }
  const myPos = () => teamStandings().findIndex(([n]) => n === 'You') + 1;      // your team's place in the teams' championship
  const teamPts = () => (season.pts.You || 0) + (season.pts[MATE] || 0);
  const goalText = (g) => ({ champ: g.n === 1 ? 'Win the teams\' championship' : 'Finish in the top ' + g.n + ' teams', pts: 'Score ' + g.n + ' championship points', podium: 'Finish on the podium ' + (g.n === 1 ? 'once' : g.n + ' times'), wins: 'Win ' + (g.n === 1 ? 'a race' : g.n + ' races'), beat: 'Finish the season ahead of ' + g.rival }[g.t]);
  const goalNow = (g) => ({ champ: 'now P' + myPos(), pts: teamPts() + ' so far', podium: (season.podiums || 0) + ' so far', wins: (season.wins || 0) + ' so far', beat: teamPts() > tPts(g.rival) ? 'ahead now' : 'behind now' }[g.t]);
  const goalMet = (g) => ({ champ: myPos() <= g.n, pts: teamPts() >= g.n, podium: (season.podiums || 0) >= g.n, wins: (season.wins || 0) >= g.n, beat: teamPts() > tPts(g.rival) }[g.t]);
  // a development direction for the season: the design team pushes one concept, so research on its parts goes faster and the rest a little slower
  const DIRS = { downforce: { name: 'High downforce', parts: ['aero', 'chassis'], text: 'aerodynamics and chassis' }, power: { name: 'Power', parts: ['engine', 'fuel'], text: 'engine and fuel system' }, mech: { name: 'Mechanical grip', parts: ['tyres', 'crew'], text: 'suspension and pit crew' } };
  const dirMul = (part) => !season || !season.dir || !DIRS[season.dir] ? 1 : DIRS[season.dir].parts.includes(part) ? 1.3 : 0.88;
  const dirLocked = () => season.round >= 2;
  function dirHtml() {
    const left = SCH().slice(season.round).map((i) => TRACKS[i]), fits = (d) => left.filter((t) => (t.hint || []).some((h) => DIRS[d].parts.includes(h))).length;
    return '<div class="lab" style="margin-top:8px">Development direction this season' + (season.dir ? ': ' + DIRS[season.dir].name : '') + '</div><div class="opts">' + Object.entries(DIRS).map(([k, d]) => '<button class="opt" data-act="dir" data-v="' + k + '" aria-pressed="' + (season.dir === k) + '"' + (dirLocked() && season.dir && season.dir !== k ? ' disabled' : '') + '>' + d.name + '<span class="dim" style="display:block;font-size:11.5px">suits ' + fits(k) + ' of the ' + left.length + ' circuits left</span></button>').join('') + '</div>' +
      '<p class="dim" style="margin:0">' + (season.dir ? 'Research on ' + DIRS[season.dir].text + ' runs 30% faster, everything else 12% slower.' : 'Pick the concept your design team pushes: research on its two parts runs 30% faster, the rest 12% slower.') + (dirLocked() ? (season.dir ? ' Locked for the rest of the season.' : ' Once picked, it stays for the rest of the season.') : ' You can change it until round 3.') + '</p>';
  }
  function partsVsHtml() {                             // where your car is strong and weak: each area against the rival average and the best rival
    const rows = PARTS.map((pt) => { const me = season.up[pt.id] || 0, rv = RTEAMS.map((r) => (season.ai[r.name] && season.ai[r.name][pt.id]) || 0), avg = rv.reduce((t, x) => t + x, 0) / Math.max(1, rv.length), best = Math.max(...rv); return { pt, me, avg, best }; });
    const W = (v) => Math.round(100 * v / MAXUP), worst = rows.slice().sort((a, b) => (a.me - a.avg) - (b.me - b.avg))[0];
    return '<div style="margin-top:8px;display:grid;grid-template-columns:auto 1fr auto;gap:4px 8px;align-items:center;font-size:12.5px">' + rows.map((r) => {
      const d = r.me - r.avg, col = d >= 0.5 ? '#3ddc97' : d <= -0.5 ? '#ef476f' : '#ffb703';
      return '<span>' + r.pt.name + '</span><span style="position:relative;height:12px;background:rgba(255,255,255,.06);border-radius:3px" title="You ' + r.me + ' · rival average ' + r.avg.toFixed(1) + ' · best rival ' + r.best + '">' +
        '<i style="position:absolute;left:0;top:2px;bottom:2px;width:' + W(r.me) + '%;background:' + col + ';border-radius:2px"></i>' +
        '<i style="position:absolute;top:0;bottom:0;left:' + W(r.avg) + '%;width:2px;background:#e9edf2"></i><i style="position:absolute;top:0;bottom:0;left:' + W(r.best) + '%;width:2px;background:#8b95a3"></i></span>' +
        '<span style="font-variant-numeric:tabular-nums">' + r.me + ' <span class="dim">vs ' + r.avg.toFixed(1) + '</span></span>';
    }).join('') + '</div><div class="dim" style="font-size:11.5px;margin-top:3px">Bar: your level. White mark: rival average. Grey mark: the best rival. ' + (worst.me - worst.avg < -0.4 ? 'Your weakest area against the field: <b>' + worst.pt.name.toLowerCase() + '</b>.' : 'No area far behind the field.') + '</div>';
  }
  function carRating() {                              // how your development compares with the other seven teams
    const sum = (u) => PARTS.reduce((t, pt) => t + ((u && u[pt.id]) || 0), 0), mine = sum(season.up), rv = RTEAMS.map((r) => sum(season.ai[r.name])), avg = rv.reduce((t, x) => t + x, 0) / Math.max(1, rv.length);
    const rank = 1 + rv.filter((x) => x > mine).length, t = curDef().lapT, gain = (mine - avg) * 0.0025 * t;
    return { mine, avg, rank, gain, html: '<div class="lab" style="margin-top:8px">Car rating</div><div class="wx">You <b>' + mine + '</b> · rivals average <b>' + avg.toFixed(1) + '</b> · you rank <b>' + rank + '</b> of ' + (ROSTER.length + 1) + ' on development<div class="dim" style="margin-top:4px">' + (Math.abs(gain) < 0.05 ? 'About level with the field.' : 'Worth about ' + Math.abs(gain).toFixed(1) + ' s a lap ' + (gain > 0 ? 'faster' : 'slower') + ' than the average rival at ' + curDef().name + ', before staff and buildings.') + '</div>' + partsVsHtml() + '</div>' };
  }
  const nextFavors = () => { const e = eraOf(season.num + 1), t = THEMES.find((x) => x.id === season.nextTheme) || THEMES[0]; return Array.from(new Set((e.favors || []).concat(t.favors || []))); };
  function trimNext() { let tot = Object.values(season.nextFocus || {}).reduce((a, b) => a + b, 0); const np = nextPool(); while (tot > np) { let big = null; PARTS.forEach((pt) => { if ((season.nextFocus[pt.id] || 0) > (big ? season.nextFocus[big] : 0)) big = pt.id; }); if (!big) break; season.nextFocus[big]--; tot--; } }
  function autoNext() { season.nextFocus = {}; const fav = nextFavors(), order = fav.concat(PARTS.map((x) => x.id).filter((id) => !fav.includes(id))); for (let k = 0; k < nextPool(); k++) { const id = order[k % (fav.length || PARTS.length)]; season.nextFocus[id] = Math.min(FOCUS_MAX, (season.nextFocus[id] || 0) + 1); } }
  // ---- odds: a bookmaker's view of every driver, from the car's development (weighted by what the rules favour) and the driver ----
  function oddsField(season_) {
    const pw = { engine: REG.eng, aero: REG.aero, tyres: REG.tyre * 0.8, fuel: REG.fuel * 0.4, crew: REG.crew * 0.3, chassis: REG.chassis * 0.5 };
    const car = (u) => PARTS.reduce((t, pt) => t + ((u && u[pt.id]) || 0) * (pw[pt.id] || 0.5), 0) * 0.25;
    const dv = (d, mine) => { if (!d) return -1.2; const g = (k) => mine && typeof eff === 'function' && d.kind ? eff(d, k) : (d[k] || 5); return (g('pace') - 5) * 0.35 + (g('cons') - 5) * 0.12; };
    const out = [], fut = (n) => season_ ? (rivalBudget(n) - 200) / 100 * 0.4 : 0;
    const mc = car(season.up); out.push({ n: (season.driver && season.driver.name) || 'Reserve driver', t: myTeamName(), me: true, v: mc + dv(season.driver, true) }, { n: (season.driver2 && season.driver2.name) || 'Reserve driver', t: myTeamName(), me: true, v: mc + dv(season.driver2, true) });
    (season.grid || []).forEach((g) => { const c = car(season.ai[g.name]) + fut(g.name); [g.drv, g.drv2].forEach((d) => { if (d) out.push({ n: d.n, t: g.name, v: c + dv(d, false) }); }); });
    return out;
  }
  function withOdds(list, T) { const m = Math.max(...list.map((x) => x.v)), e = list.map((x) => Math.exp((x.v - m) / T)), s0 = e.reduce((a, b) => a + b, 0); list.forEach((x, i) => { x.p = e[i] / s0; }); return list.sort((a, b) => b.p - a.p); }
  function fracOdds(p) {
    const x = (1 - p) / Math.max(1e-4, p); if (x < 0.95) { const ON = [[1, 5], [1, 4], [1, 3], [2, 5], [1, 2], [4, 7], [4, 6], [8, 11], [4, 5], [10, 11]]; let b = ON[0]; ON.forEach((o) => { if (Math.abs(o[0] / o[1] - x) < Math.abs(b[0] / b[1] - x)) b = o; }); return b[0] + '/' + b[1]; }
    if (x < 1.1) return 'evens';
    const L = [[6, 5], [11, 8], [6, 4], [13, 8], [7, 4], [2, 1], [9, 4], [5, 2], [11, 4], [3, 1], [7, 2], [4, 1], [9, 2], [5, 1], [6, 1], [7, 1], [8, 1], [10, 1], [12, 1], [14, 1], [16, 1], [20, 1], [25, 1], [33, 1], [40, 1], [50, 1], [66, 1], [80, 1], [100, 1], [150, 1], [250, 1], [500, 1]];
    let b = L[0]; L.forEach((o) => { if (Math.abs(Math.log(o[0] / o[1]) - Math.log(x)) < Math.abs(Math.log(b[0] / b[1]) - Math.log(x))) b = o; }); return b[0] + '/' + b[1];
  }
  function seasonPreviewHtml() {        // before the first race: the rules, the calendar, the title favourites and the odds
    const drivers = withOdds(oddsField(true), 0.75), teams = {}; drivers.forEach((d) => { teams[d.t] = (teams[d.t] || 0) + d.p; });
    const tl = Object.entries(teams).sort((a, b) => b[1] - a[1]), meT = myTeamName();
    if (season.round === 0 && season.predPos == null) { const i = tl.findIndex((x) => x[0] === meT); if (i >= 0) { season.predPos = i + 1; season.up0 = { ...season.up }; season.ai0 = JSON.parse(JSON.stringify(season.ai || {})); season.money0 = season.money; } }      // the bookmakers' view before a wheel turns: what the season is judged against
    const row = (a, b, c, me) => '<tr' + (me ? ' class="me"' : '') + '><td>' + a + '</td><td>' + b + '</td><td style="text-align:right;font-variant-numeric:tabular-nums">' + c + '</td></tr>';
    const top = drivers.slice(0, 6), mine = drivers.filter((d) => d.me && !top.includes(d));
    const cal = SCH().map((ti, i) => { const t = TRACKS[ti], w = season.weather && season.weather[i]; return '<li>' + (i + 1) + '. ' + t.name + (t.hard ? ' <span class="dim">(hard to pass)</span>' : '') + (w && w.type !== 'dry' ? ' <span style="color:#4895ef">· ' + WX_NAME[w.type] + ' forecast</span>' : '') + '</li>'; }).join('');
    return '<details class="mk" open style="margin-top:8px"><summary><span>Season ' + season.num + ' preview</span><span class="dim">favourites, odds, calendar</span></summary>' +
      '<div class="lab">Drivers\' title odds</div><table class="tbl"><tbody>' + top.concat(mine).map((d) => row(d.n, '<span class="dim">' + d.t + '</span>', fracOdds(d.p), d.me)).join('') + '</tbody></table>' +
      '<div class="lab" style="margin-top:8px">Teams\' title odds</div><table class="tbl"><tbody>' + tl.slice(0, 4).concat(tl.slice(4).filter((x) => x[0] === meT)).map(([n, p]) => row(n, '', fracOdds(Math.min(0.95, p)), n === meT)).join('') + '</tbody></table>' +
      '<div class="dim" style="font-size:12px;margin-top:4px">From each car\'s development (weighted by what this year\'s rules favour), the drivers, and each team\'s budget for the season ahead. Wind tunnel time: you get <b>' + Math.round(tunnelK('You') * 100) + '%</b>.</div>' +
      '<div class="lab" style="margin-top:8px">Calendar</div><ol class="rep" style="list-style:none;padding-left:0;margin:0">' + cal + '</ol></details>';
  }
  function raceOddsHtml() {             // race-day favourites for the overview
    if (!(gameMode === 'season' && season && !season.done && season.grid)) return '';
    const d = withOdds(oddsField(false), 0.9), top = d.slice(0, 3), me = d.find((x) => x.me);
    return top.map((x) => (x.me ? '<b style="color:var(--amber)">' : '<b>') + x.n + '</b> ' + fracOdds(x.p)).join('<br>') + (me && !top.includes(me) ? '<br><span class="dim">' + me.n + ' ' + fracOdds(me.p) + '</span>' : '');
  }
  function eraHtml() {
    const e = eraOf(season.num), th = THEMES.find((t) => t.id === season.theme) || THEMES[0];
    const nu = PARTS.map((pt) => [pt, season.nextUp && season.nextUp[pt.id] || 0]).filter((x) => x[1] > 0), bank = nu.reduce((t, x) => t + x[1], 0);
    return '<div class="wx" style="margin-top:6px"><b>' + e.name + '</b>' + (th.name ? ' · <b>' + th.name + '</b>' : '') + '<div class="dim" style="margin-top:3px">' + e.text + (th.id === 'wet' ? ' Rain is much more likely this year.' : th.id === 'chaos' ? ' More safety cars and breakdowns this year.' : th.id === 'quiet' ? ' Fewer safety cars and breakdowns this year.' : '') + '</div>' + (tweakOf().name ? '<div style="margin-top:3px">Rule change this year: <b>' + tweakOf().name + '</b> <span class="dim">' + tweakOf().text + '</span></div>' : '') +
      '<div class="dim" style="margin-top:3px">Next season: <b>' + eraOf(season.num + 1).name + '</b>' + ((THEMES.find((x) => x.id === season.nextTheme) || {}).name ? ' · <b>' + THEMES.find((x) => x.id === season.nextTheme).name + '</b>' : '') + '. Favoured parts: ' + (nextFavors().length ? nextFavors().map((id) => PARTS.find((x) => x.id === id).name.toLowerCase()).join(', ') : 'none in particular') + '.</div>' +
      (season.nextShare ? '<div class="dim" style="margin-top:3px">Next year\'s car: <b>' + bank + '</b> level' + (bank === 1 ? '' : 's') + ' banked' + (bank ? ' (' + nu.map((x) => x[0].name.toLowerCase() + ' +' + x[1]).join(', ') + ')' : '') + '.</div>' : '') +
      revealHtml() + (season.round === 0 && season.news && season.news.length ? '<div class="lab" style="margin-top:6px">Off-season news</div><ul class="rep">' + season.news.map((n) => '<li>' + n + '</li>').join('') + '</ul>' : '') + (season.round === 0 && season.paddock && season.paddock.length ? '<div class="lab" style="margin-top:6px">Paddock news</div><ul class="rep">' + season.paddock.map((n) => '<li>' + n + '</li>').join('') + '</ul>' : '') + '</div>';
  }
  function reportCardHtml() {       // the end-of-season report card: the result against expectations, development, race days and money
    const G = (x) => x >= 0.9 ? 'A+' : x >= 0.78 ? 'A' : x >= 0.65 ? 'B' : x >= 0.5 ? 'C' : x >= 0.35 ? 'D' : 'E', col = (g) => g[0] === 'A' ? '#3ddc97' : g === 'B' ? '#8bd450' : g === 'C' ? 'var(--amber)' : '#ef476f';
    const fin = myPos(), nT = RTEAMS.length + 1, pred = season.predPos || Math.ceil(nT / 2), rows = [];
    const res = clamp(0.55 + 0.12 * (pred - fin) + (fin === 1 ? 0.2 : 0), 0, 1); rows.push(['Result', G(res), 'P' + fin + ' in the teams\' championship, tipped for P' + pred + ' before the season']);
    const gl = season.goals || [], met = gl.filter(goalMet).length; if (gl.length) rows.push(['Objectives', G(met / gl.length), met + ' of ' + gl.length + ' met']);
    if (season.up0) { const sum = (u) => PARTS.reduce((t, p) => t + ((u && u[p.id]) || 0), 0), mine = sum(season.up) - sum(season.up0), rv = RTEAMS.map((r) => sum(season.ai[r.name]) - sum((season.ai0 || {})[r.name])), avg = rv.reduce((a, b) => a + b, 0) / Math.max(1, rv.length), bank = sum(season.nextUp);
      rows.push(['Development', G(clamp(0.55 + 0.04 * (mine - avg) + 0.02 * bank, 0, 1)), '+' + mine + ' levels this year (rivals +' + avg.toFixed(1) + ')' + (bank ? ', ' + bank + ' banked for next year' : '')]); }
    const rc = season.rc; if (rc && rc.races) rows.push(['Race days', G(clamp(0.55 + 0.12 * rc.gain / rc.races, 0, 1)), (rc.gain >= 0 ? '+' : '') + rc.gain + ' places from the grid over ' + rc.races + ' races' + (rc.best < 99 ? ', best P' + rc.best : '')]);
    { const cu = capUsed(), d = season.money - (season.money0 != null ? season.money0 : season.money); rows.push(['Money', G(clamp(0.5 + d / 200 + (season.money > 60 ? 0.1 : -0.15), 0, 1)), (d >= 0 ? '+' : '−') + usd(Math.abs(d)) + ' over the season, ' + usd(season.money) + ' in the bank, ' + usd(cu) + ' of the ' + usd(DEV_CAP) + ' cap used']); }
    const sc = rows.reduce((t, r) => t + ({ 'A+': 1, A: 0.85, B: 0.7, C: 0.55, D: 0.4, E: 0.25 }[r[1]]), 0) / rows.length, all = G(sc);
    return '<div class="lab" style="margin:10px 0 4px">Season report card</div><div class="wx"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><b>Overall</b><b style="font-size:22px;color:' + col(all) + '">' + all + '</b></div>' +
      rows.map(([k, g, t]) => '<div style="display:grid;grid-template-columns:86px 1fr 28px;gap:6px;align-items:baseline;margin:3px 0;font-size:13px"><span class="dim">' + k + '</span><span>' + t + '</span><b style="text-align:right;color:' + col(g) + '">' + g + '</b></div>').join('') + '</div>';
  }
  function revealHtml() {           // pre-season testing: how the new car compares, and what the work on it last year brought
    const R = season.reveal; if (!R || season.round > 0) return '';
    const rows = [['You', R.mine]].concat(R.rv).sort((a, b) => b[1] - a[1]), top = Math.max(1, rows[0][1]), rk = rows.findIndex((x) => x[0] === 'You') + 1, pn = (id) => PARTS.find((x) => x.id === id).name.toLowerCase();
    return '<div class="lab" style="margin-top:8px">Pre-season testing · the new cars</div>' +
      '<div style="margin:2px 0 4px">Your car is <b>' + (rk === 1 ? 'the quickest on paper' : rk <= 3 ? 'P' + rk + ' on paper' : 'P' + rk + ' of ' + rows.length + ' on paper') + '</b>: ' + R.mine + ' levels (' + R.banked + ' built last year for this car' + (R.kept ? ', ' + R.kept + ' kept from the old one' : ', nothing kept: new rules') + (R.br.length ? ', +' + R.br.length + ' breakthrough' + (R.br.length > 1 ? 's' : '') : '') + ').</div>' +
      rows.map(([n, v]) => '<div style="display:grid;grid-template-columns:64px 1fr 26px;gap:6px;align-items:center;font-size:12.5px;margin:2px 0"><span' + (n === 'You' ? ' style="color:var(--amber);font-weight:700"' : '') + '>' + (n === 'You' ? (team().tla || 'YOU') : n) + '</span><span style="height:7px;border-radius:4px;background:rgba(255,255,255,.08);overflow:hidden"><i style="display:block;height:100%;width:' + Math.round(100 * v / top) + '%;background:' + (n === 'You' ? 'var(--amber)' : 'rgba(233,237,242,.45)') + '"></i></span><b style="text-align:right">' + v + '</b></div>').join('') +
      (R.br.length ? '<div style="margin-top:4px;color:#3ddc97">Breakthrough in the wind tunnel: ' + R.br.map(pn).join(', ') + ' +1, from the work you put into this car last season.</div>' : R.banked ? '' : '<div class="dim" style="margin-top:4px">Nothing was built for this car last season. Putting a share of development on next year\'s car (Garage, Future) gives a head start and a chance of breakthroughs.</div>') +
      (R.rb.length ? '<div class="dim" style="margin-top:3px">' + R.rb.map(([n, id]) => n + ' found extra ' + pn(id) + ' pace over the winter').join(' · ') + '.</div>' : '');
  }
  function histHtml() {
    if (!HIST.seasons.length && !Object.keys(HIST.records).length) return '';
    const rows = HIST.seasons.slice(-8).reverse().map((x) => '<tr><td>S' + x.num + '</td><td>P' + x.pos + (x.pos === 1 ? ' 🏆' : '') + '</td><td>' + x.pts + ' pts</td><td>' + x.wins + 'W ' + x.podiums + 'P</td><td>' + x.goals + ' goals</td></tr>').join('');
    const rec = Object.entries(HIST.records).filter(([, r]) => r.bestLap != null).sort((a, b) => a[0].localeCompare(b[0])).map(([n, r]) => '<tr><td>' + n + '</td><td>' + (r.wins ? r.wins + ' win' + (r.wins > 1 ? 's' : '') : 'best P' + r.bestPos) + '</td><td>' + fmt(r.bestLap) + '</td></tr>').join('');
    return '<details style="margin-top:8px"><summary class="lab" style="cursor:pointer">History · ' + HIST.titles + ' title' + (HIST.titles === 1 ? '' : 's') + '</summary>' + (rows ? '<table class="tbl"><tbody>' + rows + '</tbody></table>' : '') + (rec ? '<div class="lab" style="margin-top:8px">Your records by circuit (best result, best lap)</div><table class="tbl"><tbody>' + rec + '</tbody></table>' : '') + '</details>';
  }
  function raceReviewHtml() {                          // this season's races, one row each, with a short summary on top
    const log = (season && season.raceLog) || []; if (!log.length) return '';
    const nm = (n) => n === 'You' || n === MATE ? '<b>' + disp(n) + '</b>' : n;
    const fins = log.filter((x) => !x.ret), avg = fins.length ? (fins.reduce((a, x) => a + x.pos, 0) / fins.length).toFixed(1) : '–';
    const pts = log.reduce((a, x) => a + x.pts, 0), wins = log.filter((x) => x.pos === 1).length, pods = log.filter((x) => x.pos <= 3).length;
    const gain = log.filter((x) => x.grid).reduce((a, x) => a + (x.grid - x.pos), 0), best = Math.min(...log.map((x) => x.pos));
    const sum = '<div class="wx" style="display:flex;flex-wrap:wrap;gap:6px 16px;margin:4px 0 6px"><span><b>' + pts + '</b> pts</span><span><b>' + wins + '</b> win' + (wins === 1 ? '' : 's') + '</span><span><b>' + pods + '</b> podium' + (pods === 1 ? '' : 's') + '</span><span>best <b>P' + best + '</b></span><span>average finish <b>' + avg + '</b></span><span>places gained <b>' + (gain > 0 ? '+' : '') + gain + '</b></span></div>';
    const rows = log.map((x) => '<tr' + (x.pos <= 3 ? ' class="me"' : '') + '><td>R' + x.r + '</td><td>' + x.tr + (x.wx && x.wx !== 'dry' ? ' <span class="dim">· ' + x.wx + '</span>' : '') + '</td><td>' + (x.grid ? 'P' + x.grid + ' → ' : '') + (x.ret ? 'DNF' : 'P' + x.pos) + (x.pos === 1 ? ' 🏆' : '') + (x.mate ? ' <span class="dim">· #2 P' + x.mate + '</span>' : '') + '</td><td>' + x.pts + '</td><td>' + x.pits + '</td><td>' + nm(x.win) + '</td><td>' + (x.fl ? nm(x.fl) : '–') + (x.best != null ? ' <span class="dim">· you ' + fmt(x.best) + '</span>' : '') + '</td></tr>').join('');
    const chart = log.length && log.every((x) => x.cum != null) ? ptsChart(log) : '';
    return '<details class="mk" id="raceReview" open><summary><span>Race review · season ' + season.num + '</span><span class="dim">' + log.length + ' of ' + SCHEDULE.length + ' races</span></summary>' + sum + chart +
      '<div class="tblwrap"><table class="rrev"><thead><tr><td>Rd</td><td>Circuit</td><td>Grid → finish</td><td>Pts</td><td>Stops</td><td>Winner</td><td>Fastest lap</td></tr></thead><tbody>' + rows + '</tbody></table></div></details>';
  }
  function ptsChart(log) {                             // your points race by race against the best of the rest
    const W = 420, H = 150, L = 30, R = 14, T = 10, B = 22, n = SCHEDULE.length, mx = Math.max(10, ...log.map((x) => Math.max(x.cum, x.lead)));
    const X = (i) => L + (W - L - R) * (i / Math.max(1, n)), Y = (v) => T + (H - T - B) * (1 - v / mx);
    const pts = (k) => [[0, 0]].concat(log.map((x, i) => [i + 1, x[k]])), path = (k) => pts(k).map(([i, v], j) => (j ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join(' ');
    const dots = (k, c) => log.map((x, i) => '<circle cx="' + X(i + 1).toFixed(1) + '" cy="' + Y(x[k]).toFixed(1) + '" r="3.5" fill="' + c + '"><title>R' + x.r + ': ' + x[k] + ' pts</title></circle>').join('');
    const grid = [0, 0.5, 1].map((f) => { const v = Math.round(mx * f); return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#2a313c"/><text x="' + (L - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + v + '</text>'; }).join('');
    const xl = Array.from({ length: n + 1 }, (_, i) => '<text x="' + X(i) + '" y="' + (H - 6) + '" text-anchor="middle">' + (i ? 'R' + i : '') + '</text>').join('');
    return '<div class="ptsch"><div class="lg"><span style="--c:var(--amber)">You</span><span style="--c:#8b95a3">Best rival</span></div><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Points after each race: you against the best rival">' + grid + xl +
      '<path d="' + path('lead') + '" fill="none" stroke="#8b95a3" stroke-width="2" stroke-dasharray="5 4"/>' + dots('lead', '#8b95a3') + '<path d="' + path('cum') + '" fill="none" stroke="var(--amber)" stroke-width="2.5"/>' + dots('cum', 'var(--amber)') + '</svg></div>';
  }
  function goalsHtml() {
    if (!season.goals || !season.goals.length) return '';
    return '<div class="lab" style="margin-top:10px">Season objectives <span style="text-transform:none;letter-spacing:0;font-weight:500">(paid at the end of the season)</span></div><div class="opts" style="flex-direction:column;align-items:stretch">' + season.goals.map((g) => '<div class="opt" style="text-align:left;cursor:default;flex:none"><b>' + goalText(g) + '</b> <span style="float:right;color:var(--amber)">' + usd(g.pay) + '</span>' + (season.round > 0 ? '<div class="dim" style="margin-top:2px">' + goalNow(g) + '</div>' : '') + '</div>').join('') + '</div>';
  }
  function carryUp(carry, num) {                       // the new car: what you banked, plus a third of this year's work if the rules stay the same
    const frac = eraOf(num) === eraOf(num - 1) ? 0.3 : 0, u = zeroUp(); PARTS.forEach((pt) => { u[pt.id] = clamp(Math.round((carry.up[pt.id] || 0) * frac) + ((carry.nextUp && carry.nextUp[pt.id]) || 0), 0, MAXUP); }); return u;
  }
  function carryAi(carry, num) {        // rivals keep their car the same way you do: a third of this year's work on the same rules, plus their own work on next year's car (more for a richer team)
    const out = {}, same = eraOf(num) === eraOf(num - 1), fav = (eraOf(num).favors || []).filter((id) => PARTS.some((p) => p.id === id));
    Object.entries(carry.ai || {}).forEach(([n, u]) => {
      const v = zeroUp(), tot = PARTS.reduce((t, p) => t + (u[p.id] || 0), 0); PARTS.forEach((p) => { v[p.id] = same ? Math.round((u[p.id] || 0) * 0.3) : 0; });
      let bank = Math.max(0, Math.round(tot * 0.05 * clamp(rivalBudget(n) / 220, 0.6, 1.4) + Math.random() - 0.5));
      for (let k = 0; k < bank; k++) { const id = fav.length && Math.random() < 0.7 ? fav[k % fav.length] : PARTS[Math.floor(Math.random() * PARTS.length)].id; v[id] = Math.min(MAXUP, v[id] + 1); }
      out[n] = v;
    });
    return out;
  }
  function newSeason(carry) {                          // carry: the finished season, so money, staff, buildings and next year's car continue
    if (!carry) { HIST.lore = genLore(); saveHist(); }      // a new career gets its own 99 years of history
    const gone = carry ? rollover(carry) : [], num = carry ? (carry.num || 1) + 1 : 1, same = !!carry && eraOf(num) === eraOf(num - 1);
    const bl = carry && carry.build ? carry.build : {}, upkeep = carry ? upkeepOf(bl) : 0;
    const eraSeq = carry && carry.eraSeq ? { ...carry.eraSeq } : null, prevStand = carry ? teamStandings().map((x) => x[0]) : null;
    season = { num, round: 0, tweak: carry ? pickTweak() : 'none', prevStand, ...(eraSeq ? { eraSeq } : {}), money: Math.max(0, (carry ? Math.max(0, carry.money) + yearlyOf(carry) : START_MONEY) - upkeep), build: bl, head: carry ? carry.head : null, focus: defaultFocus(), bonus: 0,
      up: carry ? carryUp(carry, num) : zeroUp(), nextUp: zeroUp(), nextShare: carry && carry.nextShare ? carry.nextShare : 0,
      pts: { You: 0 }, ai: carry ? carryAi(carry, num) : {}, report: [], done: false, laps: null, lastOrder: null,
      driver: carry ? carry.driver : null, driver2: carry ? carry.driver2 || null : null, engineers: carry ? carry.engineers : [], market: null, tab: 'dev', weather: null, offers: null, pick: 1, schedule: shuffled(), wins: 0, podiums: 0, goals: null,
      prog: same && carry.prog ? { ...carry.prog } : {}, mods: (() => { const m = zeroMods(); if (same && carry.mods) Object.keys(m).forEach((k) => { m[k] = (carry.mods[k] || 0) * 0.3; }); return m; })(), nextProg: {}, pkg: null, gamble: null, pkgMsg: '',
      distPct: carry && carry.distPct ? carry.distPct : distPct, theme: carry && carry.nextTheme ? carry.nextTheme : pickTheme(), nextTheme: pickTheme(), nextFocus: {}, diff: carry && carry.diff ? carry.diff : 'normal', aggr: carry && carry.aggr ? carry.aggr : 'normal', cash: carry && carry.cash ? carry.cash : 'normal', rivalBoost: carry ? (carry.rivalBoost || 0) * 0.5 : 0, news: [], deal: 1, sponsorLeft: 0,
      team: carry && carry.team ? { ...carry.team } : { name: '', tla: '', c1: DEFAULT_TEAM.c1, c2: DEFAULT_TEAM.c2 }, setupDone: !!carry, sponsorDone: false, sponsorPaid: 0, setup0: null, budgetSeen: false, staffSeen: false };
    season.ustyle = carry && carry.ustyle ? { ...carry.ustyle } : Object.fromEntries(PARTS.map((p) => [p.id, 'big'])); if (carry && carry.utrade) season.utrade = { ...carry.utrade };      // your development settings carry over; a new team starts on big upgrades
    if (carry && carry.focus) season.focus = { ...carry.focus };
    if (carry) { const pk = paddock(carry); season.grid = pk.grid; season.paddock = pk.news; } else season.grid = gridFromLore(lore());
    syncRoster(true);
    if (carry) {      // pre-season testing: the new cars are revealed. Work banked on this car last year can bring a breakthrough in the wind tunnel
      const sh = carry.nextShare || 0, br = [], rb = [], sum = (u) => PARTS.reduce((t, p) => t + ((u && u[p.id]) || 0), 0);
      PARTS.forEach((pt) => { const nb = (carry.nextUp && carry.nextUp[pt.id]) || 0; if (nb >= 2 && season.up[pt.id] < MAXUP && Math.random() < 0.15 + 0.5 * sh) { season.up[pt.id]++; br.push(pt.id); } });
      RTEAMS.forEach((r) => { const u = season.ai[r.name]; if (u && Math.random() < 0.2 * clamp(rivalBudget(r.name) / 220, 0.6, 1.4)) { const p = PARTS[Math.floor(Math.random() * PARTS.length)]; if ((u[p.id] || 0) < MAXUP) { u[p.id] = (u[p.id] || 0) + 1; rb.push([r.name, p.id]); } } });
      const same = eraOf(num) === eraOf(num - 1);
      season.reveal = { mine: sum(season.up), banked: sum(carry.nextUp), kept: same ? PARTS.reduce((t, p) => t + Math.round((carry.up[p.id] || 0) * 0.3), 0) : 0, br, rb, rv: RTEAMS.map((r) => [r.name, sum(season.ai[r.name])]) };
    }
    if (carry) { season.news = (carry.news || []).slice(); season.news.push('Yearly budget: +' + usd(yearlyOf(carry))); if (upkeep) season.news.push('Facilities upkeep: -' + usd(upkeep)); ledger('yearly', yearlyOf(carry)); if (upkeep) ledger('upkeep', -upkeep); } else ledger('start', START_MONEY, 'Facilities and staff budget');
    THEME = THEMES.find((t) => t.id === season.theme) || THEMES[0]; REG = regNow();
    if (carry && carry.sponsorLeft > 0 && carry.offers && carry.offers[carry.pick]) {       // a multi-season sponsor stays
      season.offers = [carry.offers[carry.pick]]; season.pick = 0; season.deal = carry.deal; season.sponsorLeft = carry.sponsorLeft - 1; season.carriedDeal = true; season.news.push(season.offers[0].who + ' stays on as your sponsor.');
    } else season.offers = genOffers();
    season.goals = genGoals(); season.pkg = genPackages();
    season.weather = genWeather(season.schedule, !carry);
    season.spMet = 0; season.spTried = 0;
    season.market = newMarket(); trimFocus();
    gone.slice().forEach((r) => { if (r.kind !== 'driver' || r.pace + r.cons + r.care < 16 || Math.random() > 0.5 || !season.grid) return; const cp = (carry && carry.pts) || {}, champ = season.grid.slice().sort((a, b) => ((cp[b.name] || 0) + (cp[b.name + ' 2'] || 0)) - ((cp[a.name] || 0) + (cp[a.name + ' 2'] || 0)))[0], t = pick(season.grid.slice().sort((a, b) => b.bud - a.bud).slice(0, 5).filter((x) => x !== champ && rdLv(x[weakSeat(x)]) * 3 < r.pace + r.cons + r.care)); if (!t) return;      // a big team, not the champions, picks up a good driver whose deal ran out
      const wk = weakSeat(t), old = t[wk]; t[wk] = mineToRd(r); gone.splice(gone.indexOf(r), 1); gone.push(rdToMine(null, old)); season.paddock = (season.paddock || []).concat(r.name + ' leaves your team at the end of the contract and joins ' + t.name + '. ' + old.n + ', dropped by ' + t.name + ', is looking for a seat.'); });
    syncRoster(true);
    gone.forEach((r) => { delete r.years; r.scouted = true; (r.kind === 'driver' ? season.market.drivers : r.kind === 'head' ? season.market.heads : season.market.engineers).unshift(r); });
    const prep = num > 1 ? Math.round(rnd(1, 3) + 0.6 * (num - 1)) : 0;                               // rivals arrive with a new car too, and get better over the years
    season.rb = {}; RTEAMS.forEach((r) => { season.rb[r.name] = Math.round((RIVAL_BUDGET[r.name] || 200) * (0.85 + Math.random() * 0.3) * (0.93 + 0.14 * prestigeOf(r.name))); });      // budgets move from season to season: sponsors come and go
    ROSTER.forEach((r) => { season.pts[r.name] = 0; }); season.pts[MATE] = 0;
    RTEAMS.forEach((r) => { season.ai[r.name] = season.ai[r.name] || zeroUp(); const nt = (season.grid.find((t) => t.name === r.name) || {}).from === num && num > 1 ? 2 : 0; for (let k = 0; k < Math.min(14, Math.round(0.5 * (Math.max(0, prep - nt) + Math.max(0, Math.round((rivalBudget(r.name) - 200) / 100))))); k++) { const id = pick(PARTS).id; if (season.ai[r.name][id] < 6) season.ai[r.name][id]++; } });
    if (num > 1 && eraOf(num) !== eraOf(num - 1)) {      // new rules shake the order up: two teams nail them, one of the big teams gets them wrong
      const sh = RTEAMS.map((r) => r.name).sort(() => Math.random() - 0.5), up2 = (n, d) => { for (let k = 0; k < 2; k++) { const id = pick(PARTS).id; season.ai[n][id] = clamp(season.ai[n][id] + d, 0, 6); } };
      sh.slice(0, 2).forEach((n) => up2(n, 2)); const big = RTEAMS.map((r) => r.name).filter((n) => !sh.slice(0, 2).includes(n)).sort((a, b) => rivalBudget(b) - rivalBudget(a))[Math.floor(Math.random() * 3)]; up2(big, -1);
      season.shake = { up: sh.slice(0, 2), down: big };
    }
    if (num > 1 && carry) { const e0 = eraOf(num - 1), e1 = eraOf(num); if (e1 !== e0) { season.news.push('New regulations this season: ' + e1.name + '. ' + e1.text); if (season.shake) season.news.push(season.shake.up.join(' and ') + ' have read the new rules best and start ahead. ' + season.shake.down + ' got them wrong.'); } }
    saveSeason();
  }
  function loadSeason() {
    try {
      const t = localStorage.getItem(SKEY);
      if (t) {
        const x = JSON.parse(t);
        if (x && x.up && x.ai && x.pts && typeof x.round === 'number') {
          season = x; if (!season.focus) season.focus = defaultFocus(); if (!season.grid) season.grid = defaultGrid(); migrateGrid(season); syncRoster(true);
          if (!season.d35) { season.d35 = true; season.distPct = 70; }      // the circuits grew by 30% and races became 35 km: an older season moves over once
          season.bonus = 0; season.build = season.build || {}; season.head = season.head || null; season.engineers = season.engineers || []; if (season.engineers.length) { const pay = season.engineers.reduce((t, e) => t + salary(e), 0); season.money += pay; (season.news = season.news || []).push('The team was reorganised: engineers now come with the buildings. ' + season.engineers.length + ' engineer contract' + (season.engineers.length > 1 ? 's' : '') + ' paid off, ' + usd(pay) + ' back in the budget.'); season.engineers = []; } if (season.market) season.market.engineers = []; season.driver = season.driver || null;
          if (season.money == null) season.money = START_MONEY; if (season.money < 0) { season.money = 0; } season.ai = season.ai || {}; season.pts = season.pts || { You: 0 }; RTEAMS.forEach((r) => { if (!season.ai[r.name]) season.ai[r.name] = zeroUp(); }); ROSTER.forEach((r) => { if (season.pts[r.name] == null) season.pts[r.name] = 0; }); if (season.pts[MATE] == null) season.pts[MATE] = 0;      // a career saved before the grid grew to twelve cars if (season.setupDone === false && !season.staffFix) { season.staffFix = true; season.money += STAFF_RESERVE; if (season.setup0) season.setup0.money += STAFF_RESERVE; } season.num = season.num || 1; season.tab = season.tab || 'dev';
          if (!season.market) season.market = newMarket(); withPay(season.market);
          if (!season.goals) season.goals = genGoals();
          season.nextUp = season.nextUp || zeroUp(); season.nextFocus = season.nextFocus || {}; season.nextTheme = season.nextTheme || pickTheme(); season.nextShare = season.nextShare || 0; season.theme = season.theme || 'normal'; season.diff = season.diff || 'normal'; season.rivalBoost = season.rivalBoost || 0; season.news = season.news || []; season.deal = season.deal || 1; season.sponsorLeft = season.sponsorLeft || 0;
          if (!season.market.heads) season.market.heads = Array.from({ length: 3 }, makeHead);
          [season.driver, season.head].concat(season.engineers, season.market.drivers || [], season.market.heads || [], season.market.engineers || []).forEach(normPot);      // saves from before potential was a ceiling
          if (!season.schedule) { season.schedule = shuffled(); season.weather = null; }
          if (!season.weather) season.weather = genWeather(season.schedule);
          if (!season.offers || !season.offers[0] || season.offers[0].tier === undefined) { season.offers = genOffers(); season.pick = 1; season.sponsorDone = false; season.sponsorPaid = 0; }
          if (!season.team) { if (season.round === 0 && !season.done && !(season.pts && season.pts.You)) { season.team = { name: '', tla: '', c1: DEFAULT_TEAM.c1, c2: DEFAULT_TEAM.c2 }; season.setupDone = false; season.sponsorDone = false; season.sponsorPaid = 0; season.setup0 = null; season.money = START_MONEY; season.build = {}; season.driver = null; season.head = null; season.engineers = []; season.staffFix = true; } else { season.team = { ...DEFAULT_TEAM }; season.setupDone = true; season.money = Math.min(season.money, 400); } }      // an older career: money is now counted in $k if (season.setupDone === undefined) season.setupDone = true; if (season.sponsorDone === undefined) season.sponsorDone = season.round > 0; season.sponsorPaid = season.sponsorPaid || 0;
          season.prog = season.prog || {}; season.mods = Object.assign(zeroMods(), season.mods || {}); season.nextProg = season.nextProg || {}; if (!season.pkg) season.pkg = genPackages(); if (season.gamble === undefined) season.gamble = null; season.pkgMsg = season.pkgMsg || '';
        }
      }
    } catch (e) { /* ignore */ }
  }
  // ---- sponsors: before each round pick one of three objectives, paid on top of the prize if met
  function genOffers() {
    const q = qualiOn, rival = () => pick(RTEAMS).name;
    const easy = [{ t: 'top', n: 6, pay: 8 }, { t: 'clean', pay: 10 }, { t: 'stops', n: 2, pay: 8 }];
    const mid = [{ t: 'top', n: 4, pay: 18 }, { t: 'beat', rival: rival(), pay: 16 }].concat(q ? [{ t: 'grid', n: 4, pay: 16 }] : []);
    const hard = [{ t: 'top', n: 2, pay: 36 }, { t: 'win', pay: 55 }, { t: 'fl', pay: 30 }].concat(q ? [{ t: 'climb', n: 3, pay: 28 }] : []);
    const names = SPONSOR_NAMES.slice().sort(() => Math.random() - 0.5), prof = [{ tier: 'Safe', bonus: 60, retain: 3 }, { tier: 'Balanced', bonus: 45, retain: 2 }, { tier: 'Ambitious', bonus: 30, retain: 0 }];      // every sponsor pays something up front when you sign
    const m = sponsorMul(); return [pick(easy), pick(mid), pick(hard)].map((o, i) => Object.assign({ who: names[i] }, prof[i], o)).map((o) => Object.assign(o, { pay: Math.round(o.pay * m), bonus: Math.round(o.bonus * m), retain: Math.round(o.retain * m * 10) / 10, prestige: m > 1.02 }));
  }
  const sponsorText = (o) => ({ top: 'Finish in the top ' + o.n, clean: 'Finish with no penalties and the car above 75% health', stops: 'Finish with at most ' + o.n + ' pit stops', grid: 'Qualify in the top ' + o.n, beat: 'Finish ahead of ' + o.rival, win: 'Win the race', fl: 'Set the fastest lap', climb: 'Gain ' + o.n + ' places on the grid' })[o.t];
  function sponsorMet(o, c, pos, ranked) {
    const fin = c.finished;
    switch (o.t) {
      case 'top': return fin && pos <= o.n;
      case 'win': return fin && pos === 1;
      case 'clean': return fin && c.pen === 0 && c.dmg < 0.25;
      case 'stops': return fin && c.pitStops <= o.n;
      case 'grid': return lastGridPos != null && lastGridPos <= o.n;
      case 'climb': return fin && lastGridPos != null && lastGridPos - pos >= o.n;
      case 'beat': return fin && ranked.findIndex((x) => x.name === o.rival) > pos - 1;
      case 'fl': { const b = Math.min(...ranked.filter((x) => x.best != null).map((x) => x.best)); return c.best != null && c.best <= b + 1e-9; }
    }
    return false;
  }
  const standings = () => Object.entries(season.pts).sort((a, b) => b[1] - a[1]);
  const focusTotal = () => FOCUS_BASE + 2 * bLv('office');        // a base pool, grown by the design office
  const nextPool = () => Math.round(focusTotal() * (season.nextShare || 0));       // the part of it spent on next year's car
  const focusPool = () => focusTotal() - nextPool();
  const focusUsed = () => PARTS.reduce((t, pt) => t + (season.focus[pt.id] || 0), 0) + (season.proj ? season.projFocus || 0 : 0);
  function trimFocus() { while (focusUsed() > focusPool()) { if (season.proj && (season.projFocus || 0) > 0 && (season.projFocus || 0) >= Math.max(0, ...PARTS.map((pt) => season.focus[pt.id] || 0))) { season.projFocus--; continue; } let big = PARTS[0].id; PARTS.forEach((pt) => { if ((season.focus[pt.id] || 0) > (season.focus[big] || 0)) big = pt.id; }); season.focus[big]--; } }
  function oddsFor(f, lvl, eng) {
    const o = ODDS[f], d = 1 - 0.04 * lvl, e = f ? (eng || 0) : 0;
    const g1 = o[1] * d + 0.035 * e, g2 = o[2] * d + 0.03 * e, g3 = o[3] * d + 0.012 * e, fail = f ? Math.max(0.02, 0.06 + 0.01 * lvl - 0.008 * e) : 0;
    return { g1, g2, g3, fail, none: Math.max(0, 1 - g1 - g2 - g3 - fail) };
  }
  const progOf = (id) => (season.prog && season.prog[id]) || 0;
  const readyOf = (id) => season.up[id] < MAXUP && progOf(id) >= lvlCost(season.up[id]);
  const readyCount = () => PARTS.filter((pt) => readyOf(pt.id)).length;
  // a budget cap, as in F1: what you spend developing the car (fitting upgrades, projects, regulation gambles) is limited each season, however rich you are
  const DEV_CAP = 240, CAP_CATS = ['dev', 'proj', 'gamble'];
  const capUsed = () => { const c = (season.ledger && season.ledger.cat) || {}; return Math.max(0, -CAP_CATS.reduce((t, k) => t + (c[k] || 0), 0)); };
  const capLeft = () => DEV_CAP - capUsed();
  const canSpend = (x) => season.money >= x && capLeft() >= x;
  function capHtml() {
    const u = capUsed(), pc = Math.min(100, Math.round(100 * u / DEV_CAP));
    return '<div class="lab" style="margin-top:8px"><span>Budget cap: development spending this season</span><span>' + usd(u) + ' of ' + usd(DEV_CAP) + '</span></div><div class="rbar' + (pc >= 90 ? ' rdy' : '') + '"><i style="width:' + pc + '%"></i></div><div class="dim" style="font-size:11.5px">Fitting upgrades (a fee each time, so big two-level upgrades go further), projects and regulation gambles count against the cap. Buildings, salaries and research do not. When the cap is reached, research keeps banking (up to three levels a part, fitted next season) and the rest goes on next year\'s car. It resets every season.</div>';
  }
  // correlation: now and then a new part works in the factory but not on the track, and only gives part of its gain until the team understands why
  const playerUp = () => { const u = { ...season.up }, k = season.corr; if (k && u[k.part] != null) u[k.part] = Math.max(0, u[k.part] - (k.revert ? 1 : k.lost)); return u; };      // the old spec gives up the whole new level
  function corrRisk(id) { const bd = BUILDINGS.find((b) => b.parts.includes(id)), h = season.head ? season.head.level : 0; return clamp(0.16 - 0.018 * (bd ? bLv(bd.id) : 0) - 0.012 * h, 0.03, 0.16); }
  function corrHtml() {                                // a correlation problem only shows once a practice test or a race finds it; then you can run the old spec until it is fixed
    const k = season.corr, np = (season.newParts || []).filter((id) => !(k && k.known && k.part === id));
    const hint = np.length && !season.done ? '<div class="dim" style="margin-top:8px">New since the last race: ' + np.map((id) => PARTS.find((x) => x.id === id).name.toLowerCase()).join(', ') + '. Test new parts in practice to check they work on track.</div>' : '';
    if (!k || !k.known) return hint; const nm = PARTS.find((x) => x.id === k.part).name;
    return '<div class="wx" style="margin-top:8px;border-color:var(--amber)"><b style="color:var(--amber)">Correlation problem · ' + nm + '</b><div class="dim" style="margin-top:3px">The new part works in the factory but not on the track: ' + (k.lost >= 1 ? 'it is <b>slower than the old one</b>' : 'it gives only about ' + Math.round((1 - k.lost) * 100) + '% of its gain') + ' for about ' + k.races + ' more race' + (k.races > 1 ? 's' : '') + ', until the team sorts it out. Focus on that part speeds the fix up.</div>' +
      '<button class="tier" style="width:100%;margin-top:6px;flex:none;padding:8px 10px" data-act="corrRevert">' + (k.revert ? 'Running the old spec · switch back to the new part' : 'Run the old spec until it is fixed') + '<small>' + (k.lost >= 1 ? 'the old part is quicker right now' : 'the new part is still a little quicker') + '</small></button></div>' + hint;
  }
  function measureGain(label, upBefore, modsBefore) {      // run the car round the next circuit on the simulator, with and without the change, and show what it is really worth
    if (!season || season.done || window.__noMeasure) return; const g = { label, dt: null, track: '' }; (season.gains = season.gains || []).unshift(g); season.gains.length = Math.min(6, season.gains.length);
    setTimeout(() => {
      const ti = SCH()[Math.min(season.round, SCHEDULE.length - 1)], det = window.__det, so = seasonOn, upNow = season.up, modsNow = season.mods, corrNow = season.corr;
      try {
        applyTrack(ti); window.__det = 1; seasonOn = true;
        const lapLight = () => { const r0 = lapData(PLAYER_T, 60, 'M', 0.1); return lapData(PLAYER_T, Math.min(100, Math.max(5, r0.fuel * 2.3)), 'M', 0.1).lap; };      // fuel for the same distance, so a thirstier or a more frugal car is compared fairly
        season.corr = null; const after = lapLight(); season.up = upBefore; season.mods = modsBefore; season.corr = null; const before = lapLight();
        g.dt = +(after - before).toFixed(2); g.track = TRACKS[ti].name;
      } catch (e) { g.dt = 0; } finally { season.up = upNow; season.mods = modsNow; season.corr = corrNow; window.__det = det; seasonOn = so; }
      saveSeason(); if (!$('garage').hidden && season.tab === 'dev') renderGarage();
    }, 60);
  }
  function gainsHtml() {
    const L = season.gains || []; if (!L.length) return '';
    return '<div class="lab" style="margin-top:8px">Measured on the simulator</div><ul class="rep">' + L.map((g) => '<li>' + g.label + ': ' + (g.dt == null ? '<span class="dim">measuring…</span>' : Math.abs(g.dt) < 0.01 ? 'no measurable change in lap time' + (g.track ? ' at ' + g.track : '') : '<b style="color:' + (g.dt < 0 ? '#3ddc97' : '#ef476f') + '">' + (g.dt < 0 ? '−' : '+') + Math.abs(g.dt).toFixed(2) + ' s</b> a lap at ' + g.track) + '</li>').join('') + '</ul><div class="dim" style="font-size:11.5px">One flying lap on medium tyres, half a tank, alone on track. Upgrades that help tyre wear, fuel or pit stops pay off over a stint, not in one lap.</div>';
  }
  const stackCap = (id) => { let t = 0; for (let l = season.up[id]; l < Math.min(MAXUP, season.up[id] + 3); l++) t += lvlCost(l); return Math.max(t, 1); };      // research can bank up to three levels ahead
  const uStyle = (id) => (season.ustyle && season.ustyle[id]) || 'small', uTrade = (id) => season.utrade && season.utrade[id] != null ? season.utrade[id] : -1;
  const levelsBanked = (id) => { let p = progOf(id), n = 0; for (let l = season.up[id]; l < MAXUP && p >= lvlCost(l); l++) { p -= lvlCost(l); n++; } return n; };
  function autoFit(lines) {                               // after each race each department fits what its research has paid for: one level at a time, or two at once for a big upgrade
    PARTS.forEach((pt) => { const id = pt.id, big = uStyle(id) === 'big';
      for (let guard = 0; guard < 4; guard++) {
        const n = levelsBanked(id); if (!n || (big && n < 2 && season.up[id] + 1 < MAXUP)) break;
        const lv0 = season.up[id], steps = big ? Math.min(2, n) : 1, cost = fitCostN(lv0, steps);
        if (!canSpend(cost)) { if (lines) lines.push(pt.name + ': an upgrade is ready but ' + (capLeft() < cost ? 'the budget cap is reached (' + usd(capUsed()) + ' of ' + usd(DEV_CAP) + ' spent this season), so it waits until next season' : 'there is not enough money to fit it') + '.'); break; }
        for (let i = 0; i < steps; i++) fitUpgrade(id, uTrade(id), true, i > 0);
        if (big && steps === 2) { const back = Math.round(0.15 * (lvlCost(lv0) + lvlCost(lv0 + 1))); season.prog[id] = progOf(id) + back; }
        if (lines) lines.push(pt.name + ': ' + (steps === 2 ? 'big upgrade fitted, two levels at once' : 'upgrade fitted') + ', now level ' + season.up[id] + '.');
      } });
  }
  function fitUpgrade(id, k, auto, noFee) {
    const l = season.up[id], t = k >= 0 ? TRADES[id] && TRADES[id][k] : { name: 'Balanced', mods: {} }, fc = noFee ? fitLv(l) : fitCost(l); if (!t || !readyOf(id) || !canSpend(fc)) return;
    const upB = { ...season.up }, modsB = { ...season.mods };
    season.money -= fc; ledger('dev', -fc, PARTS.find((x) => x.id === id).name); season.prog[id] -= lvlCost(l); season.up[id]++;
    Object.entries(t.mods).forEach(([m, v]) => { season.mods[m] = (season.mods[m] || 0) + v; });
    if (!season.corr && !window.__det && Math.random() < corrRisk(id) * (uStyle(id) === 'big' ? 1.3 : 1)) season.corr = { part: id, lost: +(0.4 + Math.random()).toFixed(2), races: 2, fresh: true, known: false };      // the simulator cannot see it: a practice test, or the race, shows it up
    (season.newParts = season.newParts || []).includes(id) || season.newParts.push(id);
    measureGain(PARTS.find((x) => x.id === id).name + ' to level ' + season.up[id] + ' (' + t.name.toLowerCase() + ')' , upB, modsB); if (season.corr) season.corr.fresh = false;
  }
  const pkgParts = (p) => p.parts || Object.keys(p.gain || {});
  const pkgEb = (p) => { const ps = pkgParts(p); return ps.length ? ps.reduce((t, id) => t + engBoost(id), 0) / ps.length : 0; };       // how well your staff and buildings cover the parts a project touches
  const pkgNeed = (p) => Math.round(0.85 * (Object.entries(p.gain || {}).reduce((t, [id, n]) => { let x = 0; for (let k = 0; k < n; k++) x += lvlCost(Math.min(MAXUP - 1, season.up[id] + k)); return t + x; }, 0) || 55));
  const pkgOdds = (p, eb) => { const fail = clamp(p.risk - 0.03 * eb, 0.02, 0.6), poor = clamp(0.2 - 0.025 * eb, 0.03, 0.2), great = clamp(0.08 + 0.05 * eb, 0.05, 0.45); return { fail, poor, great, ok: Math.max(0, 1 - fail - poor - great) }; };
  const pkgAvail = () => !season.done && season.round >= 3;           // the design team needs the first races of the season for data
  function takeFocus() {                                  // a project draws its focus from the same pool: free points first, then from the biggest part
    if (focusUsed() < focusPool()) return true;
    let big = null; PARTS.forEach((pt) => { if ((season.focus[pt.id] || 0) > 0 && (!big || season.focus[pt.id] > season.focus[big])) big = pt.id; });
    if (!big) return false; season.focus[big]--; (season.projTook || (season.projTook = [])).push(big); return true;
  }
  function giveFocusBack(n) {                             // points a project borrowed go back to the parts they came from, so the plan you set stays as it was
    const took = season.projTook || [];
    for (let k = 0; k < n && took.length; k++) { const id = took.pop(); if (season.up[id] < MAXUP && (season.focus[id] || 0) < FOCUS_MAX) season.focus[id] = (season.focus[id] || 0) + 1; }
  }
  function startPackage(i) {
    const p = season.pkg && season.pkg.list[i]; if (!p || p.done || season.proj || !pkgAvail() || !canSpend(p.cost)) return;
    season.money -= p.cost; ledger('proj', -p.cost, p.name); p.done = true;
    season.proj = { name: p.name, gain: p.gain, mods: p.mods, bad: p.bad, badText: p.badText, risk: p.risk, parts: p.parts, need: pkgNeed(p), prog: 0, cost: p.cost };
    season.projFocus = 0; season.projTook = []; for (let k = 0; k < 2; k++) if (takeFocus()) season.projFocus++; season.pkgMsg = p.name + ' started. Put development focus on it to make progress.';
  }
  function applyProject(pr, lines) {                       // the project is done: staff decide how well it turned out
    const eb = pkgEb(pr), o = pkgOdds(pr, eb), r = Math.random(), gain = pr.gain || {}, mods = pr.mods || {};
    const give = (gm, mm) => { Object.entries(gain).forEach(([id, n]) => { season.up[id] = Math.min(MAXUP, season.up[id] + gm(n, id)); }); Object.entries(mods).forEach(([m, v]) => { season.mods[m] = (season.mods[m] || 0) + v * mm; }); };
    let msg;
    if (r < o.fail) { msg = pr.name + ' failed. ' + pr.badText; if (pr.bad && pr.bad.up) Object.entries(pr.bad.up).forEach(([id, n]) => { season.up[id] = clamp(season.up[id] + n, 0, MAXUP); }); if (pr.bad && pr.bad.mods) Object.entries(pr.bad.mods).forEach(([m, v]) => { season.mods[m] = (season.mods[m] || 0) + v; }); }
    else if (r < o.fail + o.poor) { give((n) => Math.floor(n / 2), 0.5); msg = pr.name + ' only half worked: the team was stretched and cut corners. ' + (Object.keys(gain).length || Object.keys(mods).length ? 'You got about half of it.' : ''); }
    else if (r < o.fail + o.poor + o.great) { let first = true; give((n) => { const g = n + (first ? 1 : 0); first = false; return g; }, 1.5); msg = pr.name + ' went better than planned: ' + pkgText(pr) + ', and a bit extra.'; }
    else { give((n) => n, 1); msg = pr.name + ' worked: ' + pkgText(pr) + '.'; }
    season.pkgMsg = msg; lines.push(msg); season.proj = null; giveFocusBack(season.projFocus || 0); season.projFocus = 0; season.projTook = [];
  }
  function projectProgress(lines) {                        // after each race the project gets its share of the development time
    const pr = season.proj; if (!pr) return;
    const f = season.projFocus || 0, eb = pkgEb(pr);
    if (f <= 0) { lines.push(pr.name + ': stalled, no development focus on it'); return; }
    const add = Math.round(f * RPP * (1 + 0.16 * eb)); pr.prog += add;
    if (pr.prog >= pr.need) applyProject(pr, lines); else lines.push(pr.name + ' (focus ' + f + ', staff +' + ebTxt(eb) + '): +' + add + ' research, ' + (pr.need - pr.prog) + ' to go');
  }
  function placeGamble(k) {
    const g = GAMBLES[k]; if (!g || !gambleAvail() || !canSpend(g.cost)) return;
    season.money -= g.cost; ledger('gamble', -g.cost, g.name); const win = Math.random() < g.p, fav = nextFavors(), ids = fav.length ? fav : PARTS.map((x) => x.id);
    if (win) { for (let i = 0; i < g.levels; i++) { const id = ids[i % ids.length]; season.nextUp[id] = Math.min(MAXUP, (season.nextUp[id] || 0) + 1); } season.gamble = { k, win: true, text: g.name + ' paid off: you read the new rules right and next year\'s car starts with ' + g.levels + ' extra levels on ' + ids.map((id) => PARTS.find((x) => x.id === id).name.toLowerCase()).join(' and ') + '.' }; }
    else { if (g.rivals) season.rivalBoost = (season.rivalBoost || 0) + g.rivals; season.gamble = { k, win: false, text: g.name + ' missed: your concept did not suit the new rules' + (g.rivals ? ' and the rivals found the loophole first, so they start a little quicker' : '') + '.' }; }
  }
  const expectedGain = (f, lvl, eng) => { const o = oddsFor(f, lvl, eng); return o.g1 + 2 * o.g2 + 3 * o.g3 - o.fail; };
  // one random development roll for a part; returns the change and a sentence for the report
  function rollFocus(up, part, f, eng) {
    const o = oddsFor(f, up[part], eng), r = Math.random();
    let g = r < o.g3 ? 3 : r < o.g3 + o.g2 ? 2 : r < o.g3 + o.g2 + o.g1 ? 1 : r < 1 - o.fail ? 0 : -1;
    g = clamp(up[part] + g, 0, MAXUP) - up[part]; up[part] += g;
    const text = g === 3 ? 'breakthrough! +3' : g === 2 ? 'a good gain, +2' : g === 1 ? 'a small gain, +1' : g < 0 ? 'a part failed testing, -1' : up[part] >= MAXUP ? 'fully developed' : 'found nothing this time';
    return { g, text };
  }
  function awardsData() {
    return {
      speed: cars.map((c) => ({ name: c.name, v: Math.round(c.trap) })).sort((a, b) => b.v - a.v),
      laps: cars.filter((c) => c.best != null).map((c) => ({ name: c.name, t: c.best })).sort((a, b) => a.t - b.t)
    };
  }
  function awardsHtml(aw) {
    const row = (n, v, i) => '<tr class="' + (n === 'You' || n === MATE ? 'me' : '') + '"><td>' + (i + 1) + '. ' + disp(n) + (seasonOn && i === 0 && n === 'You' ? ' <b>+' + usd(BONUS) + '</b>' : '') + '</td><td>' + v + '</td></tr>';
    return '<div class="awards"><div><div class="lab" style="margin-bottom:4px">Speed trap' + (seasonOn ? ' · ' + usd(BONUS) + ' bonus' : '') + '</div><table class="tbl"><tbody>' +
      aw.speed.map((x, i) => row(x.name, x.v ? x.v + ' km/h' : '–', i)).join('') + '</tbody></table></div>' +
      '<div><div class="lab" style="margin-bottom:4px">Fastest lap' + (seasonOn ? ' · ' + usd(BONUS) + ' bonus' : '') + '</div><table class="tbl"><tbody>' +
      aw.laps.map((x, i) => row(x.name, fmt(x.t), i)).join('') + '</tbody></table></div></div>';
  }
  function settleSeason(ranked, pos, aw) {
    { const gs = {}; for (const [k, v] of GRUDGE) if (v * 0.6 > 0.05) gs[k] = +(v * 0.6).toFixed(3); season.grudge = gs;      // grudges fade between races but do not vanish
      const R = season.rivals || (season.rivals = {}); ranked.forEach((o, i) => { if (o.player || o.name === MATE) return; const r = R[o.name] || (R[o.name] = { inc: 0, ahead: 0, behind: 0, last: '' }); if (i < pos - 1) r.ahead++; else r.behind++; }); }
    ranked.forEach((c, i) => { season.pts[c.name] = (season.pts[c.name] || 0) + (POINTS[i] || 0); });
    { const mi = ranked.findIndex((c) => c.name === MATE), bp = mi >= 0 ? Math.min(pos, mi + 1) : pos; if (bp === 1) season.wins = (season.wins || 0) + 1; if (bp <= 3) season.podiums = (season.podiums || 0) + 1; }      // your team's best car counts
    const pts = POINTS[pos - 1] || 0, lines = [], news = [], prize = (PRIZE[pos - 1] || 6) + 4;
    season.newParts = [];
    try { const mi = ranked.findIndex((c) => c.name === MATE), wx = season.weather && season.weather[season.round]; (season.raceLog = season.raceLog || []).push({ r: season.round + 1, tr: TR && TR.def ? TR.def.name : '', grid: P && P.gridPos ? P.gridPos : null, pos, pts: POINTS[pos - 1] || 0, mate: mi >= 0 ? mi + 1 : null, win: ranked[0] ? ranked[0].name : '', fl: aw && aw.laps && aw.laps[0] ? aw.laps[0].name : '', best: P && P.best != null ? P.best : null, pits: P ? P.pitStops || 0 : 0, ret: !!(P && P.retired), wx: wx ? wx.type : '', cum: season.pts.You || 0, lead: Math.max(0, ...Object.entries(season.pts).filter(([n]) => n !== 'You').map(([, v]) => v || 0)) }); } catch (e) { /* the review is a bonus: never let it break a race */ }
    { const rc = season.rc || (season.rc = { races: 0, gain: 0, best: 99 }); rc.races++; rc.gain += (P && P.gridPos ? P.gridPos - pos : 0); rc.best = Math.min(rc.best, pos); }
    if (season.corr && !season.corr.known) { season.corr.known = true; lines.push('The drivers report the new ' + PARTS.find((x) => x.id === season.corr.part).name.toLowerCase() + ' is not working as the simulator said: a correlation problem. A practice test would have found it a race sooner.'); }
    if (season.corr) { season.corr.races -= (season.focus[season.corr.part] || 0) >= 3 ? 2 : 1; if (season.corr.races <= 0) { lines.push('Correlation problem solved: the ' + PARTS.find((x) => x.id === season.corr.part).name.toLowerCase() + ' upgrade now gives its full gain.'); season.corr = null; } }
    const flB = aw.laps[0] && aw.laps[0].name === 'You' ? BONUS : 0, stB = aw.speed[0] && aw.speed[0].v > 0 && aw.speed[0].name === 'You' ? BONUS : 0;
    { const pz = cashK(prize + flB + stB); season.money += pz; ledger('prize', pz, 'Round ' + (season.round + 1)); } { const so = season.offers && season.offers[season.pick]; if (so && so.retain) { const rt = cashK(so.retain); season.money += rt; ledger('sponsor', rt, so.who + ' retainer'); } }
    { const inc = tmpSum('income'); if (inc) { season.money += inc; ledger('sponsor', inc, 'Fan day'); } }
    { const mi = ranked.findIndex((c) => c.name === MATE); if (mi >= 0) { const pz = cashK(Math.round(((PRIZE[mi] || 6) + 4) * 0.5)); season.money += pz - CAR2_COST; ledger('prize', pz, 'Car 2, round ' + (season.round + 1)); ledger('car2', -CAR2_COST, 'Round ' + (season.round + 1)); lines.push('Car 2 (' + ((season.driver2 && season.driver2.name) || 'reserve driver') + '): P' + (mi + 1) + ', +' + (POINTS[mi] || 0) + ' points, ' + usd(pz) + ' prize money.'); } }
    const sp = season.offers && season.offers[season.pick], spOk = sp ? sponsorMet(sp, P, pos, ranked) : false;
    season.spTried = (season.spTried || 0) + 1; if (spOk) { const spAmt = cashK(Math.round(sp.pay * (season.deal === 3 ? 1.25 : 1))); season.money += spAmt; ledger('sponsor', spAmt, sp.who + ' objective'); season.spMet = (season.spMet || 0) + 1; }
    PARTS.forEach((pt) => {                           // your focus turns into research, which fills each part's bar
      const f = season.focus[pt.id] || 0, eb = engBoost(pt.id);
      if (f > 0 && season.up[pt.id] < MAXUP) {
        const add = Math.round(f * RPP * (1 + 0.16 * eb) * dirMul(pt.id) * Math.max(0.2, 1 - tmpSum('dev')) * tunnelK('You')), need = lvlCost(season.up[pt.id]), was = readyOf(pt.id);
        const tot = progOf(pt.id) + add, over = Math.max(0, tot - stackCap(pt.id)); season.prog[pt.id] = tot - over;
        if (over > 0) { season.nextProg = season.nextProg || {}; season.nextProg[pt.id] = (season.nextProg[pt.id] || 0) + Math.round(0.6 * over); while (season.nextUp[pt.id] < MAXUP && season.nextProg[pt.id] >= lvlCost(season.nextUp[pt.id])) { season.nextProg[pt.id] -= lvlCost(season.nextUp[pt.id]); season.nextUp[pt.id]++; } lines.push(pt.name + ': three upgrades already banked, so the extra research (' + over + ') goes on next year\'s car'); }
        lines.push(pt.name + ' (focus ' + f + (eb ? ', staff +' + ebTxt(eb) : '') + '): +' + add + ' research' + (readyOf(pt.id) ? (was ? ', an upgrade is waiting to be fitted' : ', the upgrade is ready to fit') : ', ' + Math.max(0, need - progOf(pt.id)) + ' to go'));
      }
    });
    autoFit(lines);
    projectProgress(lines);
    developRecruits(lines);
    const best = {}; PARTS.forEach((pt) => { best[pt.id] = Math.max(season.up[pt.id] || 0, ...RTEAMS.map((t) => ((season.ai[t.name] || {})[pt.id] || 0))); });
    const myP = tPts('You'), lastS = HIST && HIST.seasons && HIST.seasons.length ? HIST.seasons[HIST.seasons.length - 1] : null, lastB = lastS && lastS.num === season.num - 1 ? (lastS.pos === 1 ? 0.15 : lastS.pos <= 3 ? 0.08 : 0) : 0;
    RTEAMS.forEach((rv) => {                          // rivals put their focus where their car is weakest against the best on the grid
      const alloc = {}, mine = season.ai[rv.name] || (season.ai[rv.name] = zeroUp());
      const w = PARTS.map((pt) => mine[pt.id] >= MAXUP ? 0 : 1 + 1.5 * Math.max(0, best[pt.id] - mine[pt.id])), wt = w.reduce((a, b) => a + b, 0) || 1;
      const theirs = tPts(rv.name), react = season.round >= 2 && myP > theirs ? clamp(0.05 + 0.10 * (myP - theirs) / Math.max(40, myP), 0.05, 0.15) : 0, push = Math.max(react, lastB * 0.7);      // beaten by you: they push harder, more the further you lead
      const nF = Math.round(AI_FOCUS * (1 + push) * tunnelK(rv.name) + Math.random() - 0.5);
      for (let k = 0; k < nF; k++) { let r = Math.random() * wt, i = 0; while (i < w.length - 1 && r >= w[i]) { r -= w[i]; i++; } const id = PARTS[i].id; if ((alloc[id] || 0) < FOCUS_MAX) alloc[id] = (alloc[id] || 0) + 1; }
      if (push >= 0.12 && !(season.pushNews || {})[rv.name]) { (season.pushNews = season.pushNews || {})[rv.name] = 1; news.push(rv.name + ' are throwing extra resources at development to catch you.'); }
      Object.keys(alloc).forEach((id) => {
        const r = rollFocus(mine, id, alloc[id], Math.max(0.5, 0.9 + (rivalBudget(rv.name) - 150) / 200));      // a richer team develops faster, but money is not everything
        if (r.g >= 2) news.push(rv.name + ': ' + PARTS.find((x) => x.id === id).name.toLowerCase() + ' ' + (r.g === 3 ? 'breakthrough' : 'gain') + ' (+' + r.g + ')');
      });
    });
    if (nextPool() > 0) {                              // the share of development that goes on next year's car, placed part by part
      trimNext(); const al = { ...(season.nextFocus || {}) }, placed = Object.values(al).reduce((x, y) => x + y, 0);
      for (let k = placed; k < nextPool(); k++) { const fav = nextFavors(), id = (fav.length ? fav : PARTS.map((x) => x.id))[k % (fav.length || PARTS.length)]; al[id] = (al[id] || 0) + 1; }
      Object.keys(al).forEach((id) => {
        if (!(al[id] > 0)) return;
        season.nextProg[id] = (season.nextProg[id] || 0) + Math.round(0.6 * Math.min(FOCUS_MAX, al[id]) * RPP * (1 + 0.16 * engBoost(id)));      // work on next year's car is speculative: it only counts for about 60%
        while (season.nextUp[id] < MAXUP && season.nextProg[id] >= lvlCost(season.nextUp[id])) { season.nextProg[id] -= lvlCost(season.nextUp[id]); season.nextUp[id]++; lines.push('Next year\'s car, ' + PARTS.find((x) => x.id === id).name.toLowerCase() + ': +1 banked'); }
      });
    }
    season.rivalBoost = clamp((season.rivalBoost || 0) + (pos === 1 ? 0.5 : pos <= 3 ? 0.2 : pos >= 7 ? -0.35 : pos >= 5 ? -0.12 : 0), -1.5, 3);       // the field adapts to how well you are doing
    try { const hr = HIST.records[TR.def.name] || (HIST.records[TR.def.name] = { wins: 0, races: 0, bestPos: 99, bestLap: null }); hr.races++; if (pos === 1) hr.wins++; hr.bestPos = Math.min(hr.bestPos, pos); if (P.best != null && (hr.bestLap == null || P.best < hr.bestLap)) hr.bestLap = P.best; saveHist(); } catch (e) {}
    season.bonus = 0; trimFocus(); refreshMarket();
    season.report = lines.concat(news.slice(0, 3).map((n) => 'Rival news, ' + n));
    season.tmp = (season.tmp || []).map((t) => ({ ...t, left: t.left - 1 })).filter((t) => t.left > 0);      // short-lived effects wear off
    try { loreRace(ranked, aw).forEach((l) => lines.unshift(l)); } catch (e) { /* the history is a bonus: never let it break a race */ }
    try { const st = teamStory(); if (st) lines.push('Paddock: ' + st); } catch (e) { /* a story is a bonus too */ }
    season.round++; if (season.round >= SCHEDULE.length) { season.done = true; try { loreSeasonEnd(); } catch (e) {} } else if (season.round % 3 === 0) { season.pkg = genPackages(); season.pkgMsg = ''; }
    season.event = season.done ? null : genEvent();
    if (!season.done && readyCount() > 0) lines.push(readyCount() + ' upgrade' + (readyCount() > 1 ? 's are' : ' is') + ' ready to fit in the garage.');
    saveSeason();
    let html = '<div class="lab" style="margin-bottom:4px">Development results</div><ul class="rep">' + (lines.length ? lines.map((l) => '<li>' + l + '</li>').join('') : '<li>No focus was set, so nothing was developed.</li>') + '</ul>';
    if (news.length) html += '<div class="lab" style="margin:8px 0 4px">Rival news</div><ul class="rep">' + news.slice(0, 3).map((n) => '<li>' + n + '</li>').join('') + '</ul>';
    if (season.done) {                                // the season record, a sponsor deal check and the history book
      const fin = myPos(), met = (season.goals || []).filter(goalMet).length;
      if (season.sponsorLeft > 0 || season.deal === 3) { const half = (season.spMet || 0) >= 0.5 * Math.max(1, season.spTried || 1); if (!half) { const m0 = season.money; season.money = Math.max(0, season.money - 20); ledger('penalty', season.money - m0, 'Sponsor deal ended'); season.sponsorLeft = 0; html += '<div class="lab" style="margin:8px 0 4px">Sponsor</div><ul class="rep"><li>You missed the sponsor objective in too many races: -$20k and the deal ends.</li></ul>'; } }
      HIST.seasons.push({ num: season.num, era: eraOf(season.num).name, theme: THEMES.find((t) => t.id === season.theme).name, pos: fin, pts: teamPts(), wins: season.wins || 0, podiums: season.podiums || 0, goals: met + '/' + (season.goals || []).length, money: season.money }); if (fin === 1) HIST.titles++; saveHist();
    }
    if (season.done && season.goals) {
      const met = season.goals.filter(goalMet), pay = cashK(met.reduce((t, g) => t + g.pay, 0)); season.money += pay; ledger('goals', pay, 'Season objectives');
      html += '<div class="lab" style="margin:8px 0 4px">Season objectives</div><ul class="rep">' + season.goals.map((g) => '<li>' + (goalMet(g) ? '✓ ' : '✗ ') + goalText(g) + (goalMet(g) ? ' · +$' + g.pay : '') + '</li>').join('') + '</ul>';
    }
    if (!season.done) {                                // what to do before the next race
      const nx = TRACKS[SCH()[season.round]], wn = season.weather && season.weather[season.round], items = [];
      items.push('Next: <b>round ' + (season.round + 1) + ' of ' + SCHEDULE.length + ', ' + nx.name + '</b>' + (wn ? ' · forecast ' + WX_NAME[wn.type] + ', safety car chance ' + Math.round(wn.sc * 100) + '%' : ''));
      if (readyCount() > 0) items.push('<b>' + readyCount() + ' upgrade' + (readyCount() > 1 ? 's are' : ' is') + ' ready to fit</b> in the Garage');
      if (season.proj) items.push('Project <b>' + season.proj.name + '</b>: ' + Math.min(100, Math.round(100 * season.proj.prog / season.proj.need)) + '% done' + ((season.projFocus || 0) > 0 ? '' : ' · <b>stalled: no development focus on it</b>'));
      else if (pkgAvail() && season.pkg && season.pkg.list.some((x) => !x.done)) items.push('Development projects are on offer in the Garage');
      const ending = [season.driver, season.head].concat(season.engineers).filter(Boolean).filter((r) => r.years <= 1);
      if (ending.length && season.round >= SCHEDULE.length - 3) items.push('Contracts ending this season: ' + ending.map((r) => r.name).join(', '));
      if (!season.driver) items.push('No driver hired: the reserve driver is racing for you');
      items.push('Cash <b>' + usd(season.money) + '</b>');
      html = '<div class="lab" style="margin-bottom:4px">What\'s next</div><ul class="rep">' + items.map((l) => '<li>' + l + '</li>').join('') + '</ul>' + html;
    }
    if (season.done) try { html += reportCardHtml(); } catch (e) {}
    if (season.done) { const top = standings()[0], tt = teamStandings()[0]; html += '<p style="margin-top:8px"><b>Season complete.</b> Drivers\' champion: ' + carLabel(top[0]) + ' with ' + top[1] + ' points. Teams\' champion: ' + (tt[0] === 'You' ? myTeamName() : tt[0]) + ' with ' + tt[1] + '. Your money and contracts carry over to next season.</p>'; }
    return { stats: '<dt>Championship points</dt><dd>+' + pts + '</dd><dt>Prize money</dt><dd>' + usd(prize) + '</dd>' + (season.offers && season.offers[season.pick] && season.offers[season.pick].retain ? '<dt>Sponsor retainer</dt><dd>' + usd(season.offers[season.pick].retain) + '</dd>' : '') + (flB ? '<dt>Fastest lap bonus</dt><dd>' + usd(flB) + '</dd>' : '') + (stB ? '<dt>Speed trap bonus</dt><dd>' + usd(stB) + '</dd>' : '') + (sp ? '<dt>Sponsor ' + sp.who + ': ' + sponsorText(sp).toLowerCase() + '</dt><dd>' + (spOk ? '+$' + sp.pay : 'missed') + '</dd>' : ''), html };
  }
  let menuStep = 'mode', quickWx = null, raceView = 'ov';      // the race step has two pages: the overview of the race, then your setup for it
  const rivalBudget = (n) => (season && season.rb && season.rb[n]) || RIVAL_BUDGET[n] || 200;
  const RIVAL_BUDGET = { Vega: 300, Orion: 200, Kestrel: 220, Nova: 170, Rook: 210, Blaze: 280, Sable: 240, Tempest: 230, Ember: 200, Quill: 180, Flint: 190 }, RIVAL_BUDGET0 = { ...RIVAL_BUDGET };      // each rival team's yearly budget in $k: richer teams start with a better car and develop it faster
  const RIVAL_NUM = { Vega: 11, Orion: 22, Kestrel: 33, Nova: 44, Rook: 55, Blaze: 66, Sable: 77, Tempest: 8, Ember: 5, Quill: 99, Flint: 13 };
  let carNo = 7;
  try { const sv = JSON.parse(localStorage.getItem('pitstopgp.settings') || '{}'); if (sv.carNo >= 1 && sv.carNo <= 99 && !Object.values(RIVAL_NUM).includes(sv.carNo)) carNo = sv.carNo; } catch (e) {}
  const numOf = (c) => c.player ? carNo : c.T && c.T.mate ? (carNo % 99) + 1 : RIVAL_NUM[c.name] || '';
  function renderCarNo() { $('carNoBox').innerHTML = '<div class="lab" style="margin-top:6px;font-weight:500">Car number</div><div class="opts" style="align-items:center"><input type="number" id="carNoIn" min="1" max="99" value="' + carNo + '" style="width:90px;font:700 20px var(--display);padding:8px 10px;background:var(--panel-2);color:var(--fg);border:1px solid var(--line);border-radius:6px" aria-label="Car number"><span class="dim" id="carNoMsg" style="margin:0">Shown next to your name in the race order. 1 to 99.</span></div>'; }
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'carNoIn') return; const v = Math.round(+e.target.value);
    if (!(v >= 1 && v <= 99)) { $('carNoMsg').textContent = 'Pick a number from 1 to 99.'; e.target.value = carNo; return; }
    if (Object.values(RIVAL_NUM).includes(v)) { $('carNoMsg').textContent = '#' + v + ' belongs to a rival. Pick another.'; e.target.value = carNo; return; }
    carNo = v; $('carNoMsg').textContent = 'Car #' + v + ' saved.'; saveSettings(); if (typeof paintTeamPrev === 'function') paintTeamPrev();
  });
  const QTYPES = { rounds: 'Three rounds: Q1, Q2, Q3', lap: 'One flying lap sets the grid', reverse: 'Reverse of the last result', random: 'Random grid' };
  const pctNow = () => gameMode === 'season' && season ? (season.distPct || 70) : distPct;
  const distLocked = () => gameMode === 'season' && season && (season.round > 0 || season.done);
  function distSummary(pct) {                          // laps and pit stops across all ten circuits at this race distance
    const dist = pct / 2, L = [], S = [];
    TRACKS.slice(0, NBASE).forEach((t) => { const laps = clamp(Math.round(dist / t.km), 2, 60); L.push(laps); S.push(Math.max(1, Math.ceil(laps / t.tank - 0.001) - 1, Math.ceil(laps / t.life.M - 0.001) - 1)); });
    const f = (a) => ({ avg: a.reduce((t, x) => t + x, 0) / a.length, lo: Math.min(...a), hi: Math.max(...a) });
    return { laps: f(L), stops: f(S) };
  }
  const sumTxt = (pct) => { const d = distSummary(pct); return 'Across all ' + NBASE + ' circuits (a season uses ten of them): laps average <b>' + d.laps.avg.toFixed(1) + '</b> (fewest ' + d.laps.lo + ', most ' + d.laps.hi + '), pit stops average <b>' + d.stops.avg.toFixed(1) + '</b> (fewest ' + d.stops.lo + ', most ' + d.stops.hi + ').'; };
  function settingsHtml(title, forSeason) {
    const km = (pctNow() / 2).toFixed(pctNow() % 2 ? 1 : 0), setDist = !forSeason ? '' : '<div class="lab" style="margin-top:6px;font-weight:500"><span>Race distance for the whole season</span><span id="seasonDistVal" style="text-transform:none;letter-spacing:0">' + km + ' km a race</span></div><p class="dim" id="seasonDistSum" style="margin:0">' + sumTxt(pctNow()) + '</p>' + (distLocked() ? '<p class="dim" style="margin:0">Fixed for this season. Pick it when you start a new season.</p>' : '<input type="range" id="seasonDist" min="10" max="100" step="5" value="' + pctNow() + '" style="width:100%" aria-label="Race distance for the season"><p class="dim" style="margin-top:2px">Halfway is a 25 km race. The lap count changes with each circuit so the distance stays the same.</p>');
    const grp = (key, opts, cur) => '<div class="opts">' + opts.map(([v, t]) => '<button class="opt" data-set="' + key + '" data-v="' + v + '" aria-pressed="' + (String(v) === String(cur)) + '">' + t + '</button>').join('') + '</div>';
    const extra = !forSeason || !season ? '' : '<div class="lab" style="margin-top:8px;font-weight:500">Rival strength</div>' + grp('diff', [['relaxed', 'Relaxed'], ['normal', 'Normal'], ['hard', 'Hard']], season.diff || 'normal') + '<p class="dim" style="margin:0">Rivals also adapt a little to how well you are doing.</p>' + '<div class="lab" style="margin-top:8px;font-weight:500">Rival aggression</div>' + grp('aggr', [['calm', 'Calm'], ['normal', 'Normal'], ['fierce', 'Fierce']], season.aggr || 'normal') + '<p class="dim" style="margin:0">How hard rivals defend and dive for gaps: more contact and more overtakes when fierce.</p>' + '<div class="lab" style="margin-top:8px;font-weight:500">Money</div>' + grp('cash', [['generous', 'Generous'], ['normal', 'Normal'], ['tough', 'Tough']], season.cash || 'normal') + '<p class="dim" style="margin:0">Prize money, sponsor payments and the yearly budget are scaled by 125%, 100% or 80%.</p>' +
      '';
    return (forSeason ? '' : '<div class="lab">' + title + '</div>') + setDist + extra + '<div class="lab" style="margin-top:6px;font-weight:500">Qualifying</div>' + grp('quali', Object.entries(QTYPES), qualiType);
  }
  const curDef = () => gameMode === 'season' && season ? TRACKS[SCH()[Math.min(season.round, SCHEDULE.length - 1)]] : TRACKS[trackIdx];
  function syncLaps() { raceLaps = clamp(Math.round(pctNow() / 2 / curDef().km), 2, 60); LAPS = raceLaps; if (seasonOn && season) season.laps = raceLaps; }
  const distLabel = () => '<b>' + (pctNow() / 2).toFixed(pctNow() % 2 ? 1 : 0) + ' km</b> · about <b>' + raceLaps + ' laps</b> at ' + curDef().name;
  function renderDist() {
    if (gameMode === 'season') { $('distBox').innerHTML = '<div class="lab"><span>Race distance</span><span style="text-transform:none;letter-spacing:0;font-weight:500">' + distLabel() + '</span></div><p class="dim" style="margin:0">Set for the whole season in career settings.</p>'; return; }
    $('distBox').innerHTML = '<div class="lab"><span>Race distance</span><span id="distVal" style="text-transform:none;letter-spacing:0;font-weight:500">' + distLabel() + '</span></div><input type="range" id="distSlider" data-set="dist" min="10" max="100" step="5" value="' + distPct + '" style="width:100%" aria-label="Race distance"><p class="dim" id="distSum" style="margin:2px 0 0">' + sumTxt(distPct) + '</p><p class="dim" style="margin-top:2px">Halfway (50%) is a 25 km race. A longer race means more stops and more strategy. The tyre, fuel and overtaking figures below use this lap count.</p>'; }
  function renderSettings() {
    syncLaps(); renderDist(); if (!$('stepCareer').hidden || !$('carNoBox').innerHTML) renderCarNo(); $('setSeason').innerHTML = settingsHtml('Career settings', true); $('setQuick').innerHTML = settingsHtml('Race settings', false); $('setQuick').hidden = true; $('setSeason').hidden = false; updateFuelLaps(); }
  document.addEventListener('input', (e) => {
    if (e.target.id === 'seasonDist' && season && !distLocked()) { season.distPct = +e.target.value; saveSeason(); syncLaps(); $('seasonDistVal').textContent = (pctNow() / 2).toFixed(pctNow() % 2 ? 1 : 0) + ' km a race'; $('seasonDistSum').innerHTML = sumTxt(pctNow()); updateFuelLaps(); applyStep(true); return; }
    if (e.target.id !== 'distSlider') return; distPct = +e.target.value; syncLaps(); $('distVal').innerHTML = distLabel(); $('distSum').innerHTML = sumTxt(distPct); saveSettings(); updateFuelLaps(); applyStep(true); });
  const saveSettings = () => { try { localStorage.setItem('pitstopgp.settings', JSON.stringify({ dist: distPct, quali: qualiType, carNo, d35: true, q1: true })); } catch (er) {} };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-set]'); if (!b) return;
    if (b.dataset.set === 'diff' && season) { season.diff = b.dataset.v; saveSeason(); renderSettings(); return; }
    if ((b.dataset.set === 'aggr' || b.dataset.set === 'cash') && season) { season[b.dataset.set] = b.dataset.v; saveSeason(); renderSettings(); return; }
    if (b.dataset.set === 'deal' && season && season.round === 0) { season.deal = +b.dataset.v; season.sponsorLeft = season.deal === 3 ? 2 : 0; saveSeason(); renderSettings(); return; }
    if (b.dataset.set !== 'quali') return;
    qualiType = b.dataset.v; qualiOn = isFly(); saveSettings();
    renderSettings(); renderRaceHead(); if (menuStep === 'quali') applyStep(true);
  });
  const minQFuel = () => { const burn = TR && TR.avgBurn ? TR.avgBurn : 100 / (TR && TR.def.lpt || 6); return Math.min(100, Math.ceil(2.1 * burn / 5) * 5); };      // enough for the qualifying lap and the first lap of the race
  function raceForecast(carry) {                          // the plan, lap by lap: tyre wear, fuel, the stops it needs, and what the weather may do
    if (!TR || !TR.def) return ''; const L = LAPS, life = TR.def.life || { S: 4, M: 6, H: 11 }, burn = TR && TR.avgBurn ? TR.avgBurn : 100 / (TR.def.lpt || 6);
    const q = qualiOn && qualiType !== 'random' && !carry;
    let tyre = carry ? carry.tyre : startTyre, wear = carry ? carry.wear : q ? 0.36 / (life[tyre] || 6) : 0, fuel = carry ? carry.fuel : q ? Math.max(0, startFuel - burn) : startFuel;
    if (!'SMH'.includes(tyre)) tyre = 'M';
    const usePlan = planOk(tyre), planEnds = usePlan ? chosenPlan.lens.reduce((a, x) => a.concat([(a.length ? a[a.length - 1] : 0) + x]), []) : [];
    const used = new Set([tyre]), rows = [], wx = gameMode === 'season' && season && season.weather ? season.weather[season.round] : null, wt = wx ? wx.type : 'dry';
    const rainFrom = wt === 'shower' || wt === 'storm' ? Math.max(2, Math.round(L * 0.3)) : null, rainTo = rainFrom ? Math.round(L * (wt === 'storm' ? 0.85 : 0.65)) : null, dampTo = wt === 'damp' ? Math.max(1, Math.round(L * 0.25)) : 0;
    const pickNext = (left) => { const ok = ['S', 'M', 'H'].filter((k) => used.size > 1 || !used.has(k) || left < 1.2); const fits = ok.filter((k) => 0.6 * life[k] * 0.9 >= left); return fits.length ? fits[0] : ok[ok.length - 1] || 'H'; };
    for (let lap = 1; lap <= L; lap++) {
      const wpl = 0.6 / (life[tyre] || 6); fuel -= burn; wear += wpl; let note = '';
      if (lap <= dampTo) note = 'damp track: intermediates are quicker';
      else if (rainFrom && lap >= rainFrom && lap <= rainTo) note = (wt === 'storm' ? 'storm' : 'shower') + ' likely: be ready for intermediates';
      if (fuel < 0) note = 'out of fuel!';
      const left = L - lap, needFuel = fuel < burn * 1.25, needTyre = wear + wpl > 0.58, needRule = used.size < 2 && left > 0 && left <= 1;
      let pit = null;
      if (usePlan) { const ix = planEnds.indexOf(lap); if (ix >= 0 && left > 0) { const nt = chosenPlan.seq[ix + 1]; pit = { tyre: nt, fuel: Math.max(Math.round(fuel), Math.min(100, Math.ceil((chosenPlan.lens[ix + 1] * burn + 3) / 5) * 5)) }; } }
      else if (left > 0 && (needFuel || needTyre || needRule)) { const nt = pickNext(left); const add = Math.min(100, Math.ceil((left * burn + burn * 0.4) / 5) * 5); pit = { tyre: nt, fuel: Math.max(add, Math.round(fuel)) }; }
      rows.push([lap, tyre, Math.max(0, Math.round((1 - wear) * 100)), Math.max(0, Math.round(fuel)), pit, note]); if (window.__fcRows) window.__fcRows.push({ lap, tyre, wear: +wear.toFixed(3), fuel: +fuel.toFixed(1) });
      if (pit) { tyre = pit.tyre; used.add(tyre); wear = 0; fuel = pit.fuel; }
    }
    const stops = rows.filter((r) => r[4]).length;
    return '<table class="tbl" style="font-size:13px"><thead><tr><td>Lap</td><td>Tyre</td><td>Tyres</td><td>Fuel</td><td>Plan</td></tr></thead><tbody>' + rows.map(([lap, ty, tl, fu, pit, note]) => '<tr' + (pit ? ' style="background:rgba(255,183,3,.10)"' : '') + '><td>' + lap + '</td><td><b style="color:' + COMP[ty].col + '">' + COMP[ty].name + '</b></td><td style="color:' + (tl <= 40 ? 'var(--red)' : tl <= 50 ? 'var(--amber)' : '') + '">' + tl + '%</td><td style="color:' + (fu < burn ? 'var(--red)' : '') + '">' + fu + '%</td><td style="text-align:left">' + (pit ? '<b>Box</b> · ' + COMP[pit.tyre].name.toLowerCase() + ', fuel to ' + pit.fuel + '%' : lap === L ? 'Finish' : '') + (note ? ' <span class="dim">' + note + '</span>' : '') + '</td></tr>').join('') + '</tbody></table>' +
      '<div class="dim" style="font-size:12.5px;margin-top:4px">' + stops + ' stop' + (stops === 1 ? '' : 's') + ' planned' + (usePlan ? ' (the strategy simulator plan you picked)' : '') + '. Tyres and fuel are what is left at the end of each lap, on the same scale as the race screen; tyres fall off the cliff at about 40%. ' + (wx ? 'Safety car chance about ' + Math.round(wx.sc * 100) + '%. ' : '') + 'A safety car is a cheap time to stop; rain changes everything, so watch the radar.</div>';
  }
  function updateFuelLaps() {                          // how far the starting fuel goes in this race
    const el = $('fuelLaps'); if (!el) return;
    const burn = TR && TR.avgBurn ? TR.avgBurn : 100 / (TR && TR.def.lpt || 6), minF = minQFuel(), sl = $('fuelSlider');
    if (sl && +sl.min !== minF) { sl.min = minF; } if (startFuel < minF) { startFuel = minF; if (sl) sl.value = minF; setT($('qFuelVal'), startFuel + '%'); }
    const q = qualiOn && qualiType !== 'random', left = q ? Math.max(0, startFuel - burn) : startFuel, laps = left / burn, stops = Math.max(0, Math.ceil((LAPS - laps) / (100 / burn) - 0.001));      // after the starting fuel runs out, each stop can fill a whole tank
    { const fb = $('forecastBox'); if (fb) { const fh = raceForecast(); if (fb._fh !== fh) { fb._fh = fh; fb.innerHTML = fh; } } }
    el.innerHTML = '<b>' + startFuel + '%</b> lasts about <b>' + (startFuel / burn).toFixed(1) + ' laps</b>' + (q ? '. Qualifying burns about one lap, so you start the race with about <b>' + Math.round(left) + '%</b>, ' + laps.toFixed(1) + ' laps,' : '') + ' of the ' + LAPS + ' lap race' + (stops ? ' · at least ' + stops + ' fuel stop' + (stops > 1 ? 's' : '') : ' · enough to finish without refuelling') + '. Minimum ' + minF + '% (2.1 laps).';
  }
  function renderRaceHead() { selectTrackData(); }
  function renderCompare() {
    const dist = distPct / 2, cur = curDef(), mmss = (t) => Math.floor(t / 60) + ':' + String(Math.round(t % 60)).padStart(2, '0');
    $('cmpBody').innerHTML = '<table class="cmp"><thead><tr><th>Circuit</th><th>Turns</th><th>Avg speed</th><th>Lap</th><th>Laps</th><th>Full tank</th><th>Tyre life (M)</th><th>Pit stops</th><th>Time lost per stop</th><th>Race time</th><th>Overtakes</th><th>Passing per lap</th></tr></thead><tbody>' + TRACKS.map((t) => {
      const laps = clamp(Math.round(dist / t.km), 2, 60), stops = Math.max(1, Math.ceil(laps / t.tank - 0.001) - 1, Math.ceil(laps / t.life.M - 0.001) - 1);
      return '<tr class="' + (t === cur ? 'cur' : '') + '"><td>' + t.name + '</td><td>' + t.turns + '</td><td>' + Math.round(t.km / (t.lapT / 3600)) + ' km/h</td><td>' + t.lapT + ' s</td><td>' + laps + '</td><td>' + t.tank.toFixed(1) + ' laps</td><td>' + t.life.M.toFixed(1) + ' laps</td><td>' + stops + '</td><td>' + (t.pit != null ? t.pit.toFixed(1) + ' s' : '–') + '</td><td>' + mmss(laps * t.lapT + stops * ((t.pit || 7.5) + 3.5)) + '</td><td>' + Math.round(t.ot.avg * laps / 10) + ' <span class="dim" style="font-size:12px">(' + (t.ot.avg / 10).toFixed(1) + ' a lap)</span></td><td>' + (t.ot.pct >= 67 ? 'Easy' : t.ot.pct >= 34 ? 'Average' : 'Hard') + '</td></tr>';
    }).join('') + '</tbody></table><p class="dim">For a ' + dist.toFixed(dist % 1 ? 1 : 0) + ' km race with the starting tyres on medium. Pit stops is the least you need: one is always required for the two-compound rule, then fuel and tyre wear can add more. The tank is the same size everywhere, so it lasts a similar distance (about 14 km) on every circuit. Averages come from simulated runs, and traffic and rain change them.</p>';
  }
  const tyreCache = {};
  let chosenPlan = null;      // the strategy simulator plan you picked: the forecast follows it and the pit wall reminds you at each stop
  const planOk = (tyre) => !!(chosenPlan && TR && chosenPlan.track === TR.def.name && chosenPlan.laps === LAPS && chosenPlan.seq[0] === tyre);
  // The strategy simulator: every one-, two- and three-stop plan (tyre order and stint lengths), timed from this circuit's lap times,
  // fuel weight (about 0.3 s per 10%), tyre wear (with the cliff) and the pit stop (lane plus time stationary). Dry race, clean air.
  function stratSim() {
    if (!TR || !TR.def) return null; const d = curDef(), life = d.life || { S: 4, M: 6, H: 11 }, L = LAPS;
    let base = tyreCache[d.name]; if (!base) { renderTyreInfo(); base = tyreCache[d.name]; } if (!base || base.M == null) return null;
    const burn = TR.avgBurn ? TR.avgBurn : 100 / (d.lpt || 6), tankL = Math.floor(100 / burn), lane = d.pit != null ? d.pit : 7.5, wg0 = wearGrip(0.05);
    const stint = (k, laps, f0) => { let t = 0, f = f0, w = 0; const wpl = 0.6 / (life[k] || 6); for (let i = 0; i < laps; i++) { w += wpl; f -= burn; const g = wearGrip(w); t += base[k] + OVT.sF * (f + burn / 2 - 60) + base[k] * Math.max(0, wg0 - g) / g * OVT.sW; } return t; };
    if (window.__stCheck) window.__stCheck.fn = stint;
    const qLap = qualiOn && qualiType !== 'random' ? burn : 0;      // the qualifying lap burns a lap of the starting fuel
    const best = {}, K = ['S', 'M', 'H'];
    const tryPlan = (seq, lens) => {
      let t = 0; for (let i = 0; i < seq.length; i++) { const need = lens[i] * burn + 3, load = need + (i === 0 ? qLap : 0); if (load > 100.5) return; t += stint(seq[i], lens[i], need); if (i > 0) t += lane + Math.max(need / REFUEL_RATE, TYRE_TIME); }
      const n = seq.length - 1; if (!best[n] || t < best[n].t) best[n] = { t, seq: seq.slice(), lens: lens.slice() };
    };
    const splits = (n, left, acc, fn) => { if (n === 1) { if (left >= 1 && left <= tankL) fn(acc.concat([left])); return; } for (let x = 1; x <= Math.min(tankL, left - n + 1); x++) splits(n - 1, left - x, acc.concat([x]), fn); };
    for (let n = 1; n <= 3; n++) {
      const seqs = []; const gen = (a) => { if (a.length === n + 1) { if (new Set(a).size > 1) seqs.push(a); return; } K.forEach((k) => gen(a.concat([k]))); }; gen([]);
      splits(n + 1, L, [], (lens) => { seqs.forEach((sq) => { if (lens.every((x, i) => x <= Math.ceil(life[sq[i]] * 1.35))) tryPlan(sq, lens); }); });
    }
    const all = Object.entries(best).map(([n, b]) => ({ n: +n, ...b })).sort((a, b) => a.t - b.t);
    return all.length ? { plans: all, burn, qLap } : null;
  }
  function stratSimHtml(withUse) {
    const r = stratSim(); if (!r) return '';
    const t0 = r.plans[0].t, fmtT = (x) => Math.floor(x / 60) + ':' + (x % 60).toFixed(1).padStart(4, '0');
    const rows = r.plans.slice().sort((a, b) => a.n - b.n).map((p, i) => { let lap = 0; const stops = p.lens.slice(0, -1).map((x) => (lap += x)); const fuel0 = Math.min(100, Math.ceil((p.lens[0] * r.burn + 3 + r.qLap) / 5) * 5);
      return '<tr' + (p.t === t0 ? ' class="me"' : '') + '><td><b>' + p.n + ' stop' + (p.n > 1 ? 's' : '') + '</b></td><td>' + p.seq.map((k, j) => '<b style="color:' + COMP[k].col + '">' + k + '</b>' + p.lens[j]).join(' → ') + '<br><span class="dim" style="font-size:12px">box lap ' + stops.join(', ') + ' · start with ' + fuel0 + '% fuel' + (r.qLap ? ', with the qualifying lap' : '') + '</span></td><td style="text-align:right">' + (p.t === t0 ? '<b>fastest</b><br><span class="dim">' + fmtT(p.t) + '</span>' : '+' + (p.t - t0).toFixed(1) + ' s') + (withUse ? '<br><button class="opt" data-act="useplan" data-tyre="' + p.seq[0] + '" data-fuel="' + fuel0 + '" data-seq="' + p.seq.join('') + '" data-lens="' + p.lens.join(',') + '" style="flex:none;padding:2px 8px;margin-top:3px;font-size:12px">Use</button>' : '') + '</td></tr>'; }).join('');
    return '<details class="mk" open style="margin-top:8px"><summary><span>Strategy simulator</span><span class="dim">best one, two and three-stop plans</span></summary><table class="tbl" style="font-size:13px"><tbody>' + rows + '</tbody></table>' +
      '<div class="dim" style="font-size:12px;margin-top:4px">Each plan is timed lap by lap from this circuit\'s lap times on each tyre, the weight of the fuel, tyre wear and the cliff, and the time lost in each stop. Letters are tyres (S soft, M medium, H hard), numbers the laps on them. A dry race in clean air: traffic, rain and safety cars will change it.' + (withUse ? ' <b>Use</b> sets your starting tyre and fuel.' : '') + '</div></details>';
  }
  function renderTyreInfo() {                          // how long each tyre lasts at this circuit, and what that means for the race
    const box = $('tyreInfo'); if (!box || !TR) return;
    const d = curDef(), key = d.name; let L = tyreCache[key];
    if (!L) { L = {}; for (const k of ['S', 'M', 'H']) { try { L[k] = lapData(Object.assign({}, PLAYER_T, { setupLoss: 0 }), 60, k, 0.05).lap; } catch (e) { L[k] = null; } } tyreCache[key] = L; }
    const laps = LAPS, ref = L.M, rows = ['S', 'M', 'H'].map((k) => {
      const life = d.life[k], first = Math.min(life, laps), stops = Math.max(1, Math.ceil(laps / life - 0.001) - 1), dl = L[k] != null && ref != null ? L[k] - ref : null;
      return '<tr class="' + (k === startTyre ? 'me' : '') + '"><td><b style="color:' + COMP[k].col + '">' + COMP[k].name + '</b></td><td>' + (dl == null ? '–' : dl === 0 ? 'baseline' : (dl > 0 ? '+' : '−') + Math.abs(dl).toFixed(1) + ' s') + '</td><td><b>' + life.toFixed(1) + '</b> laps</td><td>' + Math.round(100 * life / laps) + '%</td><td>' + (life >= laps ? 'no stop' : stops + ' stop' + (stops > 1 ? 's' : '') + ' alone') + '</td></tr>';
    }).join('');
    const sl = startTyre === 'W' || startTyre === 'I' ? null : d.life[startTyre];
    box.innerHTML = '<div class="lab" style="margin-top:8px">How long each tyre lasts here</div><table class="tbl"><thead><tr><td></td><td>Lap time</td><td>Lasts</td><td>Of the race</td><td>Stops on one compound</td></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="dim" style="margin:6px 0 0">' + (sl ? 'Starting on <b>' + COMP[startTyre].name + '</b>, the tyres last about <b>' + sl.toFixed(1) + ' laps</b> before they fall off a cliff (about 60% worn) in a ' + laps + ' lap race, ' + (sl < laps ? 'so the first stop is due around <b>lap ' + Math.max(1, Math.floor(sl)) + '</b>' : 'so they would last the <b>whole race</b>') + '. You still need two different compounds.' : 'Wet tyres are only for rain: they wear about 60% faster than medium slicks on a dry track.') + ' Lap times are for a dry lap on 60% fuel; each extra 10% of fuel adds about 0.3 s. Wear is faster with a full tank, and in traffic.</p>';
  }
  // ---------- Career setup: team, sponsor, the budget, staff, preview ----------
  const SETUP_STEPS = [['team', 'Team'], ['sponsor', 'Sponsor'], ['budget', 'Buildings'], ['staff', 'Staff'], ['preview', 'Start']], SETUP_IDS = SETUP_STEPS.map((x) => x[0]);
  const TEAM_COL = ['#ffb703', '#e9edf2', '#ffd60a', '#c77dff', '#06d6a0', '#ff9e00', '#00b4d8', '#90be6d', '#e63946', '#7209b7', '#1d3557', '#a8dadc', '#f4a261', '#8d99ae', '#3a86ff', '#ff006e'], TEAM_COL2 = ['#ffffff', '#111111'].concat(TEAM_COL);
  const PRESETS = [
    { id: 'balanced', name: 'Balanced', text: 'a bit of everything', b: [['office', 2], ['tunnel', 1], ['engshop', 1], ['sim', 1]] },
    { id: 'aero', name: 'Aero house', text: 'wind tunnel first', b: [['tunnel', 3], ['office', 1], ['sim', 1]] },
    { id: 'engine', name: 'Engine house', text: 'engine shop first', b: [['engshop', 3], ['office', 1], ['academy', 1]] },
    { id: 'youth', name: 'Young talent', text: 'develop drivers', b: [['devc', 3], ['sim', 2], ['office', 1]] }
  ];
  function setupBar(active) {
    const t = season.team || {}, done = { team: !!t.name, sponsor: !!season.sponsorDone, budget: !!season.budgetSeen, staff: !!season.staffSeen, preview: false };
    return '<div class="wkbar">' + SETUP_STEPS.map(([id, n], i) => (i ? '<i></i>' : '') + '<button class="wk' + (id === active ? ' on' : done[id] ? ' done' : '') + '" data-setup="' + id + '" title="' + n + '">' + (i + 1) + '<span class="wkn"> · ' + n + '</span>' + (done[id] && id !== active ? ' ✓' : '') + '</button>').join('') + '</div>';
  }
  function paintTeamPrev() {                           // the car and the timing-tower row in the team's colours
    const cv = $('teamPrev'); if (!cv) return; const g = cv.getContext('2d'), t = team(); g.clearRect(0, 0, 340, 130);
    g.fillStyle = '#3a3f48'; g.fillRect(0, 0, 340, 130); g.fillStyle = '#d9dee6'; g.fillRect(0, 0, 340, 6); g.fillRect(0, 124, 340, 6);
    g.save(); g.translate(86, 64); g.scale(3.2, 3.2);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(-13, -6, 28, 14);
    for (const [wx, wy] of [[8, -7.2], [8, 3.2], [-10, -7.5], [-10, 3.5]]) { g.fillStyle = '#0c0d10'; g.fillRect(wx - 3.5, wy, 7, 4); g.fillStyle = '#ffb703'; g.fillRect(wx - 1.5, wy + 1.2, 3, 1.6); }
    g.fillStyle = t.c1; g.beginPath(); g.roundRect(-13, -4.5, 26, 9, 3); g.fill();
    g.fillStyle = t.c2; g.fillRect(-2, -1, 8, 2); g.fillRect(13, -7, 3, 14); g.fillRect(-16, -6, 3, 12);
    g.fillStyle = '#f1f3f5'; g.beginPath(); g.arc(-1, 0, 2.6, 0, TAU); g.fill(); g.restore();
    g.fillStyle = 'rgba(10,13,18,.9)'; g.beginPath(); g.roundRect(150, 38, 176, 52, 6); g.fill();
    g.fillStyle = t.c1; g.fillRect(158, 48, 6, 32); g.fillStyle = t.c2; g.fillRect(164, 48, 3, 32);
    g.fillStyle = '#9aa3b2'; g.font = '600 20px "Barlow Condensed", Arial Narrow, sans-serif'; g.fillText('#' + carNo, 176, 72); g.fillStyle = '#e9edf2'; g.font = '700 26px "Barlow Condensed", Arial Narrow, sans-serif'; g.fillText((t.tla || '---').toUpperCase(), 218, 73); g.fillStyle = '#9aa3b2'; g.font = '600 13px "Barlow Condensed", Arial Narrow, sans-serif'; g.fillText((t.name || 'Your team').slice(0, 22), 176, 86);
  }
  function renderTeam() {
    const t = season.team; $('wkTeam').innerHTML = season.setupDone ? '' : setupBar('team'); try { $('loreBox').innerHTML = season.setupDone ? '' : '<details class="mk" id="loreMore"><summary><span>The story so far</span><span class="dim">99 seasons of history · tap to read</span></summary>' + loreOverviewHtml() + '</details>'; } catch (e) { $('loreBox').innerHTML = ''; } $('toSponsor').textContent = season.setupDone ? 'Save team' : 'Next: sponsor'; 
    const sw = (key, list) => '<div class="swatches">' + list.map((c) => '<button class="sw' + (c === t[key] ? ' on' : '') + '" data-' + key + '="' + c + '" style="background:' + c + '" aria-label="' + key + ' ' + c + '"></button>').join('') + '</div>';
    $('teamBox').innerHTML = '<div class="lab">Team name</div><input class="tin" id="teamName" maxlength="22" value="' + (t.name || '').replace(/"/g, '&quot;') + '" placeholder="e.g. Apex Racing" aria-label="Team name"><button class="opt" id="teamRand" style="flex:none;margin-top:6px">&#127922; Random name</button>' +
      '<div class="lab" style="margin-top:8px">Short name <span style="text-transform:none;letter-spacing:0;font-weight:500">· 2 to 3 letters, shown in the timing tower</span></div><input class="tin" id="teamTla" maxlength="3" style="max-width:120px;text-transform:uppercase" value="' + (t.tla || '') + '" aria-label="Short name">' +
      '<div class="lab" style="margin-top:8px">Primary colour</div>' + sw('c1', TEAM_COL) + '<div class="lab">Secondary colour</div>' + sw('c2', TEAM_COL2) + '<canvas id="teamPrev" width="340" height="130" style="width:100%;max-width:340px;border-radius:8px;margin-top:4px" aria-label="Car and timing tower preview"></canvas>';
    renderCarNo(); paintTeamPrev();
  }
  function teamCheck() {                               // true when the name, short name and number are fine
    const t = season.team, n = (t.name || '').trim(), tla = (t.tla || '').trim().toUpperCase(), taken = RTEAMS.some((r) => r.name.toLowerCase() === n.toLowerCase() || r.name.slice(0, 3).toUpperCase() === tla);
    const msg = n.length < 2 ? 'Give your team a name (at least 2 letters).' : tla.length < 2 ? 'Pick a short name of 2 or 3 letters.' : taken ? 'That name or short name is used by a rival. Pick another.' : '';
    $('teamMsg').textContent = msg; return !msg;
  }
  function signSponsor(i) {                            // the signing bonus goes into the budget; changing your mind takes it back
    const o = season.offers[i]; if (!o) return; const prev = season.sponsorPaid || 0, add = o.bonus || 0;
    if (season.money + add - prev < 0) { toast('You have already spent the signing bonus. Pick a different deal or reset the budget.', '#ef476f'); return; }
    season.money += add - prev; ledger('sponsor', add - prev, o.who + ' signing bonus'); if (season.setup0) season.setup0.money += add - prev; season.sponsorPaid = add; season.pick = i; season.sponsorDone = true; saveSeason();
  }
  const sponsorValue = (o) => Math.round((o.bonus || 0) + SCHEDULE.length * ((o.retain || 0) + 0.6 * o.pay));
  function renderSponsor() {
    $('wkSponsor').innerHTML = season.setupDone ? '' : setupBar('sponsor');
    $('sponsorBox').innerHTML = '<p class="dim" style="margin:0">Your sponsor pays a signing bonus now, a retainer after every race, and an extra payment each time you meet its objective. The safe deal pays most up front, the ambitious one pays most if you perform.' + (sponsorMul() > 1.02 ? ' <b style="color:var(--amber)">Your team\'s record lifts every offer by ' + Math.round((sponsorMul() - 1) * 100) + '%.</b>' : ' Win races and titles and sponsors will pay more.') + ' Worth about ' + usd(sponsorValue(season.offers[season.pick] || season.offers[1])) + ' over the season.</p><div class="parts">' + season.offers.map((o, i) => '<div class="part"><div class="lab"><span>' + o.who + '</span><span>' + o.tier + '</span></div>' +
      '<div class="dim" style="font-size:13px">Paid up front <b>' + usd(o.bonus) + '</b><br>Retainer <b>' + usd(o.retain) + '</b> a race<br>Objective: <b>' + sponsorText(o) + '</b><br>Extra <b>' + usd(o.pay) + '</b> each time you meet it</div><div class="dim" style="font-size:12px">About ' + usd(sponsorValue(o)) + ' over the season if it goes reasonably.</div>' +
      '<button class="tier" style="width:100%;flex:none;padding:8px 10px" data-sponsor="' + i + '"' + (season.sponsorDone && season.pick === i ? ' aria-pressed="true"' : '') + '>' + (season.sponsorDone && season.pick === i ? 'Signed ✓' : 'Sign with ' + o.who) + '<small>' + (o.bonus ? '+' + usd(o.bonus) + ' now' : 'no signing bonus') + '</small></button></div>').join('') + '</div>';
    $('toBudget').textContent = season.setupDone ? 'Next: season options' : 'Next: set up the team'; $('toBudget').disabled = !season.sponsorDone;
  }
  const buildFree = () => season.setupDone ? season.money : season.money - STAFF_RESERVE;          // while the team is being set up, the staff budget stays untouched
  function budgetCard(bd) {
    const n = bLv(bd.id), cost = BUILD_COST[n];
    return '<div class="part"><div class="lab"><span>' + bd.name + '</span><span>' + n + '/' + BMAX + '</span></div>' + bar(n, BMAX) + '<div class="dim" style="font-size:13px">' + (n ? bd.fx(n) : 'Not built') + (n < BMAX ? ' · next: ' + bd.fx(n + 1) : '') + '</div>' +
      (n < BMAX ? '<button class="tier" style="width:100%;margin-top:6px;flex:none;padding:8px 10px" data-act="build" data-id="' + bd.id + '"' + (buildFree() < cost ? ' disabled' : '') + '>' + (n ? 'Upgrade' : 'Build') + '<small>' + usd(cost) + ' · upkeep +' + usd(3) + '</small></button>' : '<div class="dim">Fully built</div>') + '</div>';
  }
  function renderBudget() {
    if (!season.setup0) season.setup0 = { money: season.money, build: { ...season.build } };
    season.budgetSeen = true; const base = season.setup0.money - STAFF_RESERVE, left = Math.max(0, season.money - STAFF_RESERVE), spent = base - left, pct = clamp(100 * left / Math.max(1, base), 0, 100);
    $('wkBudget').innerHTML = setupBar('budget');
    $('budgetBox').innerHTML = undoBtn() + '<div class="wx"><b>Facilities budget ' + usd(left) + ' left</b> of ' + usd(base) + '<div class="rbar" style="margin-top:6px"><i style="width:' + pct + '%"></i></div><div class="dim" style="margin-top:6px">Build what your team is built around. Leftover money carries over to staff.</div><details class="more"><summary>How the budget works</summary><div class="dim">A separate ' + usd(STAFF_RESERVE) + ' staff budget is set aside for your driver and engineers, so you cannot spend it here. Decide what the team is built around. Each building level costs ' + usd(3) + ' a season to run. You also get a yearly budget of ' + usd(yearlyOf(season)) + ' at the start of every season, and race income on top, so you can keep growing. Anything you do not spend here carries over to staff.</div></details></div>' +
      '<div class="lab" style="margin-top:8px">Quick starts</div><div class="opts">' + PRESETS.map((x) => '<button class="opt" data-act="preset" data-id="' + x.id + '" style="flex:1 1 140px"><b>' + x.name + '</b><span class="dim" style="display:block;font-size:12px">' + x.text + '</span></button>').join('') + '<button class="opt" data-act="budgetReset" style="flex:none">Start again</button></div>' +
      '<div class="parts" style="margin-top:8px">' + BUILDINGS.map(budgetCard).join('') + '</div>';
  }
  function applyPreset(id) {
    const pr = PRESETS.find((x) => x.id === id); if (!pr || !season.setup0) return; budgetReset();
    pr.b.forEach(([bid, lv]) => { for (let k = bLv(bid); k < lv; k++) { const c = BUILD_COST[bLv(bid)]; if (buildFree() >= c) { season.money -= c; ledger('build', -c, BUILDINGS.find((x) => x.id === bid).name); season.build[bid] = bLv(bid) + 1; } } });
  }
  function budgetReset() { if (!season.setup0) return; if (season.ledger) { season.ledger.cat.build = 0; season.ledger.log = season.ledger.log.filter((x) => x.c !== 'build'); } season.money = season.setup0.money + (season.ledger ? (season.ledger.cat.staff || 0) + (season.ledger.cat.scout || 0) : 0); season.build = { ...season.setup0.build }; }      // staff already hired stay paid for
  function renderStaff() {
    { const o = seatsOpen(), b = $('toPreview'); if (b) { b.disabled = o.length > 0; b.textContent = o.length ? 'Sign two drivers to continue (' + o.join(' and ') + ' empty)' : 'Next: season preview'; } }
    season.staffSeen = true; $('wkStaff').innerHTML = setupBar('staff'); const d = season.driver;
    $('staffBox').innerHTML = undoBtn() + '<div class="wx"><b>Staff budget ' + usd(season.money) + ' left</b><div class="dim" style="margin-top:4px">Sign two drivers and a head engineer. Contracts are paid up front.</div><details class="more"><summary>How hiring works</summary><div class="dim">This is your staff budget plus anything you did not spend on buildings. Young drivers are worse today but have more potential, and improve faster with a driver development centre. The star rating is their potential: scouting makes it more accurate. Salaries are paid by signing a contract. Every team runs two cars, so sign two drivers. A pay driver costs nothing: they are weak, but bring sponsorship.</div></details></div>' +
      '<div class="lab" style="margin-top:8px">Your team</div><div class="parts">' + (d ? recruitCard(d, true) : '<div class="part"><div class="lab"><span>Car 1 · no driver</span><span style="color:var(--red)">sign one</span></div></div>') + (season.driver2 ? recruitCard(season.driver2, true) : '<div class="part"><div class="lab"><span>Car 2 · no driver</span><span style="color:var(--red)">sign one</span></div></div>') + (season.head ? recruitCard(season.head, true) : '<div class="part"><div class="lab"><span>No head engineer</span><span></span></div><div class="dim" style="font-size:13px">A head engineer leads your building staff: better odds of gains on every part.</div></div>') + '</div>' +
      marketHtml();
  }
  function seasonCosts() { const staff = [season.driver, season.driver2, season.head].concat(season.engineers).filter(Boolean).reduce((t, r) => t + salary(r), 0), up = upkeepOf(season.build); return { staff, up }; }
  function renderPreview() {
    $('wkPreview').innerHTML = setupBar('preview'); const t = team(), c = seasonCosts(), o = season.offers[season.pick], d = season.driver;
    const warn = [seatsOpen().length ? 'Sign two drivers before the first race.' : '', !season.head ? 'No head engineer: development gains will be slower.' : '', season.money < 0 ? 'You are over budget.' : ''].filter(Boolean);
    $('previewBox').innerHTML = '<div class="wx" style="display:flex;gap:12px;align-items:center"><span class="sw on" style="background:' + t.c1 + ';flex:none"></span><span class="sw" style="background:' + t.c2 + ';flex:none"></span><div><b>' + (t.name || 'Your team') + '</b> · ' + (t.tla || '') + ' · #' + carNo + '<div class="dim">Season ' + season.num + ' of your career</div></div></div>' +
      '<div class="parts" style="margin-top:8px"><div class="part"><div class="lab"><span>Money</span><span>' + usd(season.money) + '</span></div><div class="dim" style="font-size:13px">Staff salaries about ' + usd(c.staff) + ' a season<br>Building upkeep ' + usd(c.up) + ' a season<br>Yearly budget ' + usd(yearlyOf(season)) + ' added each season</div></div>' +
      '<div class="part"><div class="lab"><span>Buildings</span><span></span></div><div class="dim" style="font-size:13px">' + (BUILDINGS.filter((bd) => bLv(bd.id)).map((bd) => bd.name + ' ' + bLv(bd.id)).join('<br>') || 'None yet') + '</div></div>' +
      '<div class="part"><div class="lab"><span>People</span><span></span></div><div class="dim" style="font-size:13px">Driver: ' + (d ? d.name + ' (' + d.age + ')' : 'reserve') + '<br>Head engineer: ' + (season.head ? season.head.name : 'none') + '<br>Staff in your buildings: ' + staffCount() + '</div></div>' +
      '<div class="part"><div class="lab"><span>Rivals</span><span></span></div><div class="dim" style="font-size:13px">Rival budgets run from ' + usd(Math.min(...Object.values(RIVAL_BUDGET))) + ' to ' + usd(Math.max(...Object.values(RIVAL_BUDGET))) + ' a year. Richer teams start with a better car and develop it faster.</div></div>' +
      '<div class="part"><div class="lab"><span>Sponsor</span><span>' + o.tier + '</span></div><div class="dim" style="font-size:13px">' + o.who + '<br>' + sponsorText(o) + '<br>Retainer ' + usd(o.retain) + ' a race, ' + usd(o.pay) + ' extra for the objective</div></div></div>' + goalsHtml() +
      (warn.length ? '<ul class="rep" style="margin-top:8px">' + warn.map((w) => '<li>' + w + '</li>').join('') + '</ul>' : '');
  }
  function renderSetupStep(st) {
    if (st === 'team') renderTeam(); else if (st === 'sponsor') renderSponsor(); else if (st === 'budget') renderBudget(); else if (st === 'staff') renderStaff(); else if (st === 'preview') renderPreview();
  }
  function sponsorBlock() {
    if (season.done || !season.offers) return ''; const o = season.offers[season.pick]; if (!o) return '';
    return '<div class="lab" style="margin-top:10px">Your sponsor this season</div><div class="opt" style="text-align:left;cursor:default"><b>' + o.who + '</b> · ' + sponsorText(o) + ' <span style="float:right;color:var(--amber)">' + usd(o.retain || 0) + ' + ' + usd(o.pay) + ' a race</span><div class="dim" style="margin-top:4px">Objective met in ' + (season.spMet || 0) + ' of ' + (season.spTried || 0) + ' races so far.' + (season.round === 0 ? ' <button class="opt" data-setup="sponsor" style="padding:2px 10px;margin-left:6px">Change</button>' : '') + '</div></div>';
  }
  const setupNext = () => !season.setupDone ? 'team' : (!season.sponsorDone && season.round === 0 && !season.done ? 'sponsor' : 'options');
  function goSetup(st) {
    if (st !== 'team' && !season.setupDone && season.team && !teamCheck2()) st = 'team';
    menuStep = st; syncMenu();
  }
  const teamCheck2 = () => { const t = season.team, n = (t.name || '').trim(), tla = (t.tla || '').trim(); return n.length >= 2 && tla.length >= 2; };
  const WK_STEPS = [['practice', 'Practice'], ['quali', 'Qualifying'], ['grid', 'Race']];
  let wkPlanned = false, qualiWk = false;
  function wkBar(active) {                             // the weekend: practice, then qualifying, then the race
    const done = { practice: getWk().used > 0 || getWk().used2 > 0, quali: !!gridOverride || !!qualiRes, grid: false };
    return '<div class="wkbar">' + WK_STEPS.map(([id, t], i) => (i ? '<i></i>' : '') + '<button class="wk' + (id === active ? ' on' : done[id] ? ' done' : '') + '" data-wk="' + id + '">' + (i + 1) + ' · ' + t + (done[id] && id !== active ? ' ✓' : '') + '</button>').join('') + '</div>';
  }
  const gridOrder = () => { syncRoster(); const F = fieldNames(), ok = (l) => l && l.length === F.length && l.every((n) => F.includes(n)), last = gameMode === 'season' && season ? season.lastOrder : quickLast;
    if (ok(gridOverride)) return gridOverride; if (ok(last)) return last.slice().reverse();
    const g = ROSTER.filter((r) => r.carK !== 2).map((r) => r.name).concat(ROSTER.filter((r) => r.carK === 2).map((r) => r.name)); g.splice(Math.min(5, g.length), 0, 'You'); if (F.includes(MATE)) g.splice(Math.min(12, g.length), 0, MATE); F.forEach((n) => { if (!g.includes(n)) g.push(n); }); return g.filter((n) => F.includes(n)); };
  function setupGrid() { gridOverride = null; qualiRes = null; lastGridPos = null; if (qualiType === 'random') { gridOverride = fieldNames().sort(() => Math.random() - 0.5); lastGridPos = gridOverride.indexOf('You') + 1; } }
  function applyStep(skipSettings) {
    const sm = gameMode === 'season', st = (menuStep === 'options' || menuStep === 'career') && !sm ? 'race' : menuStep;
    if (st !== 'race' && st !== 'practice' && menuStep === 'practice') { /* keep */ }
    if ($('stepRace')) $('stepRace').dataset.view = raceView; $('stepQuali').hidden = st !== 'quali'; $('stepGrid').hidden = st !== 'grid'; SETUP_IDS.forEach((id) => { $('step' + id[0].toUpperCase() + id.slice(1)).hidden = st !== id; }); $('stepPractice').hidden = st !== 'practice'; $('stepMode').hidden = st !== 'mode'; $('stepCareer').hidden = !(st === 'career' && sm); $('stepOpts').hidden = st !== 'options'; $('stepRace').hidden = st !== 'race';
    const inProg = season && season.round > 0 && !season.done, fin0 = season && season.done;
    $('seasonLbl').textContent = inProg ? 'Continue season ' + season.num + ' · round ' + (season.round + 1) + ' of ' + SCHEDULE.length : fin0 ? 'Start season ' + (season.num + 1) + ' · keep my team' : season && season.setupDone ? 'Continue career · season ' + season.num + ' · round 1 of ' + SCHEDULE.length : 'Season · 10 races';
    $('newSeasonOpt').hidden = !inProg;
    $('newSeasonLbl').textContent = 'New season'; $('newSeasonTxt').textContent = 'Start a fresh season now and keep your team, money and buildings.';
    $('newCareerOpt').hidden = !(season && (inProg || fin0 || season.setupDone || (season.team && (season.team.name || '').trim()))); $('newCareerLbl').textContent = 'New career'; delete $('newCareerOpt').dataset.sure;
    if (!skipSettings) renderSettings(); else syncLaps();
    document.querySelectorAll('#trackOpts .opt').forEach((b) => { const t = TRACKS[+b.dataset.i], sm2 = b.querySelector('.trkLaps'); if (sm2 && t) sm2.textContent = (t.rnd ? t.name + ' · ' : '') + clamp(Math.round(pctNow() / 2 / t.km), 2, 60) + ' laps'; });
    $('menu').firstElementChild.classList.toggle('compact', SETUP_IDS.includes(st) || st === 'options' || st === 'career'); $('menu').firstElementChild.classList.toggle('wide', st === 'race' || st === 'options' || st === 'practice' || st === 'quali' || st === 'grid' || SETUP_IDS.includes(st));
    if (SETUP_IDS.includes(st) && season) renderSetupStep(st); if (st === 'practice') { $('wkPrac').innerHTML = wkBar('practice'); renderPractice(); }
    if (st === 'quali') {
      $('wkQuali').innerHTML = wkBar('quali');
      $('qualiPick').innerHTML = '<div class="dim" style="margin:2px 0 8px">Format: <b>' + QTYPES[qualiType] + '</b> · change it in Settings</div>';
      renderTyreInfo(); { const sb = $('simBox'); if (sb) sb.innerHTML = stratSimHtml(true); } $('runQuali').textContent = qualiType === 'rounds' ? 'Run qualifying · Q1, Q2, Q3' : qualiType === 'lap' ? 'Run qualifying · one flying lap' : qualiType === 'random' ? 'Draw the grid' : 'Set the grid · reverse of the last result'; updateFuelLaps();
    }
    if (st === 'grid') {
      $('wkGrid').innerHTML = wkBar('grid');
      const ord = gridOrder(), why = gridOverride && isFly() ? 'Set by qualifying' : gridOverride ? 'Drawn at random' : isFly() ? 'No qualifying lap was run, so this is the default grid' : 'Reverse of the last result';
      $('gridBox').innerHTML = '<details class="mk" open><summary><span>Race forecast · lap by lap</span><span class="dim">from your qualifying tyres and fuel</span></summary>' + raceForecast(qualiCarry || null) + '</details>' + (qualiCarry ? '<p style="margin:0 0 6px">You start on the <b>' + COMP[qualiCarry.tyre].name.toLowerCase() + '</b> tyres you qualified on (' + Math.round(qualiCarry.wear * 100) + '% worn) with <b>' + Math.round(qualiCarry.fuel) + '%</b> fuel.</p>' : '') + '<div class="lab">Starting grid · ' + why + '</div><table class="tbl"><tbody>' + ord.map((n, i) => '<tr class="' + (n === 'You' ? 'me' : '') + '"><td>P' + (i + 1) + '</td><td>' + disp(n) + '</td></tr>').join('') + '</tbody></table>' + (qualiCarry ? '' : '<p class="dim" style="margin:6px 0 0">You start on <b>' + COMP[startTyre].name + '</b> tyres with <b>' + startFuel + '%</b> fuel.</p>');
      const sm2 = gameMode === 'season', wx2 = sm2 && season && season.weather ? season.weather[Math.min(season.round, SCHEDULE.length - 1)] : quickWx;
      $('gridWx').innerHTML = wx2 ? '<div class="lab">Forecast</div><div class="wx"><b>' + WX_NAME[wx2.type] + '</b> · safety car chance ' + Math.round(wx2.sc * 100) + '%</div>' : '';
    }
    if (st === 'race') {
      if (sm && season && !season.done && TR.def !== TRACKS[SCH()[season.round]]) { applyTrack(SCH()[season.round]); resetRace(); }
      let wx = null;
      if (sm && season && !season.done && season.weather) wx = season.weather[season.round];
      else if (!sm) { const nm = TRACKS[trackIdx].name; if (!quickWx || quickWx.track !== nm) { const qt = rollWeather(nm); quickWx = { track: nm, type: qt, sc: clamp(((SC_BASE[nm] || 0.3) + (Math.random() - 0.5) * 0.2) * scMul(qt), 0.1, 0.8) }; } wx = quickWx; }
      const tip = { dry: 'Dry. Slick tyres all the way.', shower: 'A shower is likely during the race. Start on slicks and be ready to pit for intermediates when the radar shows rain.', damp: 'Damp at the start, then drying out. Intermediates suit the start, then slicks as it dries.', storm: 'A heavy storm is likely, in waves. Intermediates cope with the edges of it, but wets will matter at the peak.' };
      const call = { dry: ['M', 'Start on slicks. Roughly 1 forecast in 5 is wrong, so keep an eye on the radar.'], shower: ['M', 'Start on slicks. When the rain arrives the track goes damp first: intermediates are the right tyre, wets only if it turns heavy.'], damp: ['I', 'The track starts damp. Intermediates are the safe call; wets only if it is really heavy.'], storm: ['M', 'The storm should reach the circuit during the race, not at the start. Start on slicks, then intermediates or wets depending on how hard it comes.'] };
      { const w = getWk(), sk = engSkill();
        if (w.used === 0) $('setupBox').innerHTML = '<div class="lab">Car setup</div><div class="wx"><b>Not practised</b><div class="dim" style="margin-top:4px">Skipping practice leaves you on the baseline set-up, which typically costs about 0.5–1.5% pace and some extra tyre wear (rivals lose about 1%). A practice session can fix most of that.</div></div>';
        else { const est = (a) => clamp(1 - (Math.abs(w.ideal[a] - w.setup[a]) + (w.noise[a] || 0)) / 0.6, 0, 1), avg = SETUP_AREAS.reduce((t, [a]) => t + est(a), 0) / 4; $('setupBox').innerHTML = '<div class="lab">Car setup</div><div class="wx"><b>Setup rating about ' + Math.round(avg * 100) + '%</b> <span class="dim">(±' + Math.round(0.16 / sk / 0.6 * 100) + ')</span><div class="dim" style="margin-top:4px">' + w.used + ' of ' + PRAC_TIME + ' practice units used. ' + (() => { const ee = SETUP_AREAS.reduce((t, [a2]) => t + Math.abs(Math.abs(w.ideal[a2] - w.setup[a2]) + (w.noise[a2] || 0)), 0) / SETUP_AREAS.length, sec = lossOf(ee) * 0.5 * TR.def.lapT; return sec < 0.15 ? 'The car is close to its best set-up.' : 'Estimated cost of the current set-up: about ' + sec.toFixed(1) + ' s a lap.'; })() + '</div></div>'; }
        $('setupBox').innerHTML += '<div style="margin-top:8px">' + wingBoxHtml() + '</div>';
      }
      renderCompare(); const D0 = TR.def, ot = TR.def.ot, grade = (pc) => pc >= 67 ? 'Easy' : pc >= 34 ? 'Average' : 'Hard';
      $('lenBox').innerHTML = '<div class="lab">Circuit</div><div class="wx"><b>' + LAPS + ' laps</b> · ' + D0.turns + ' turns · ' + D0.lapT + ' s a lap · race takes about ' + Math.round(LAPS * D0.lapT / 60) + ' min</div>';
      $('otBox').innerHTML = ot ? '<div class="lab">Overtaking</div><div class="wx"><b>' + (D0.hard ? 'Hard' : grade(ot.pct)) + '</b> to pass' + (D0.hard ? ' · <b>one of the three tightest circuits</b>, where track position is everything' : '') + ' · about <b>' + Math.round(ot.avg * (pctNow() / 2) / 35) + '</b> overtakes in a ' + LAPS + ' lap race<div class="dim" style="margin-top:4px">Easier than ' + ot.pct + '% of the circuits. Average of ' + ot.runs + ' simulated races.</div></div>' + (D0.pit != null ? '<div class="lab" style="margin-top:8px">Pit lane</div><div class="wx"><b>' + D0.pit.toFixed(1) + ' s</b> lost per stop, on top of the time stationary in the box<div class="dim" style="margin-top:4px">Slowing for the limit, the lane, and getting back up to speed, measured from the braking zone before the entry to racing speed after the exit. The stop itself adds about 2 to 4 s of tyres and fuel.</div></div>' : '') + trackTempHtml(D0) : trackTempHtml(D0);
      if (gameMode === 'season') $('otBox').innerHTML += trackLoreHtml(D0.name);
      $('ovTop').innerHTML = raceOverviewHtml(wx);
      $('wxBox').innerHTML = wx ? '<div class="lab">Forecast</div><div class="wx"><b>' + WX_NAME[wx.type] + '</b> · safety car chance ' + Math.round(wx.sc * 100) + '%<div class="dim" style="margin-top:4px">' + tip[wx.type] + ' Forecasts are right about 4 times in 5.</div></div>' : '';
      { const sb = $('simSetBox'); if (sb) sb.innerHTML = stratSimHtml(false); }
      $('callBox').innerHTML = wx ? (wx ? '<div class="lab">Weather call</div><div class="wx"><b>Suggested start: ' + COMP[call[wx.type][0]].name + '</b>' + (startTyre === call[wx.type][0] ? ' <span class="dim">(selected)</span>' : '') + '<div class="dim" style="margin-top:4px">' + call[wx.type][1] + ' Wet-weather grip by track wetness: slicks are best on a dry track, intermediates when it is damp or lightly raining, wets only when it is properly wet.</div>' + (startTyre === call[wx.type][0] ? '' : '<button class="opt" id="wxCall" data-tyre="' + call[wx.type][0] + '" style="margin-top:6px;flex:none">Use the suggestion</button>') + '</div>' : '') : '';
    }
    if (st === 'race') {
      $('toSetup').textContent = postRace && sm && season && !season.done ? 'Next: garage' : 'Next: race setup';
      if (sm && season && !season.done) { const t = TRACKS[SCH()[season.round]]; $('raceHead').innerHTML = '<div class="lab">Round ' + (season.round + 1) + ' of ' + SCHEDULE.length + ' · ' + t.name + '</div><p class="dim" style="margin-top:0">' + t.blurb + '</p>' + elevSvg(SCH()[season.round]); }
      else $('raceHead').innerHTML = '';
    }
  }
  function syncMenu() {
    syncRoster();
    { const og = $('openGarage'); if (og && season) setT(og, 'Garage · ' + usd(season.money)); }
    { const tr = $('toRace'), o = gameMode === 'season' && season && !season.done && season.setupDone ? seatsOpen() : []; if (tr) setT(tr, o.length ? 'Sign a driver for ' + o.join(' and ') + ' first · Garage, Team' : 'Next: race overview'); }
    applyStep();
    selectTrackData();
    const sm = gameMode === 'season';
    $('seasonBox').hidden = !sm; $('trackOpts').parentElement.hidden = sm;
    $('toOpts').textContent = sm && season && season.setupDone ? 'Next: team name, colours and number' : 'Next: name your team';
    $('startBtn').textContent = !sm ? 'Start engines' : season.done ? 'Start season ' + (season.num + 1) : 'Start round ' + (season.round + 1);
    const locked = sm && season.laps != null;     // after the first race the intro and race length are not needed
    $('intro').hidden = locked;
    LAPS = raceLaps;
    if (!sm) { $('eventBox').hidden = true; return; }
    if ((menuStep === 'options' || (menuStep === 'race' && postRace)) && season && season.event && !season.done) showEvent(); else $('eventBox').hidden = true;      // straight after a race, the team-principal event shows over the next race's overview
    const top5 = (arr, me) => arr.map((x, i) => [x, i]).filter(([x, i]) => i < 5 || me(x[0])), gapRow = '<tr><td colspan="3" class="dim" style="font-size:12px;padding:0 8px">…</td></tr>';
    const short = (arr, me, row) => top5(arr, me).map(([x, i], k, a) => (k && a[k - 1][1] !== i - 1 ? gapRow : '') + row(x, i)).join('');
    const tRow = ([n, v], i) => '<tr class="' + (n === 'You' ? 'me' : '') + '"><td>' + (i + 1) + '</td><td>' + (n === 'You' ? myTeamName() : n) + '</td><td>' + v + '</td></tr>';
    const dRow = ([n, v], i) => '<tr class="' + (n === 'You' || n === MATE ? 'me' : '') + '"><td>' + (i + 1) + '</td><td>' + carLabel(n) + '</td><td>' + v + '</td></tr>';
    const tS = teamStandings(), dS = standings();
    const shortRows = '<tr><td colspan="3" class="lab" style="padding-top:2px">Teams</td></tr>' + short(tS, (n) => n === 'You', tRow) + '<tr><td colspan="3" class="lab" style="padding-top:10px">Drivers</td></tr>' + short(dS, (n) => n === 'You' || n === MATE, dRow);
    const trow = teamStandings().map(([n, v], i) => '<tr class="' + (n === 'You' ? 'me' : '') + '"><td>' + (i + 1) + '</td><td>' + (n === 'You' ? myTeamName() : n) + '</td><td>' + v + '</td></tr>').join('');
    const rows = '<tr><td colspan="3" class="lab" style="padding-top:2px">Teams</td></tr>' + trow + '<tr><td colspan="3" class="lab" style="padding-top:10px">Drivers</td></tr>' + standings().map(([n, v], i) => '<tr class="' + (n === 'You' || n === MATE ? 'me' : '') + '"><td>' + (i + 1) + '</td><td>' + carLabel(n) + '</td><td>' + v + '</td></tr>').join('');
    const hd = '<div class="lab">Season ' + season.num + ' · ' + (season.done ? 'final standings' : 'round ' + (season.round + 1) + ' of ' + SCHEDULE.length + ' · ' + TRACKS[SCH()[season.round]].name) + '</div>', tb = '<table class="tbl sm"><tbody>' + shortRows + '</tbody></table>' + (tS.length > 5 || dS.length > 5 ? '<details class="more"><summary>Full standings</summary><table class="tbl sm"><tbody>' + rows + '</tbody></table></details>' : ''), fcs = (season.done || !season.weather ? '' : '<p class="dim" style="margin-top:8px">Forecast for this round: <b>' + WX_NAME[season.weather[season.round].type] + '</b>, safety car chance ' + Math.round(season.weather[season.round].sc * 100) + '%. Forecasts are right about 4 times in 5.</p>'), sps = sponsorBlock(), bts = '<div class="opts" style="margin-top:8px"><button class="opt" id="resetSeason">New career</button></div>', intr = (locked ? '' : '<p class="dim">Everyone starts each season with the same car. Qualifying sets the grid. Your team is set up: use the Garage to change buildings, staff and development, and the yearly budget arrives at the start of every season.</p>');
    const tbl = season.round === 0 && !season.done ? '<details style="margin-top:8px"><summary class="lab" style="cursor:pointer">Standings</summary>' + tb + '</details>' : tb;
    $('seasonBox').innerHTML = season.round === 0 && !season.done ? hd + eraHtml() + (season.grid ? seasonPreviewHtml() : '') + goalsHtml() + carRating().html + valueHtml() + bts + sps + fcs + tbl + histHtml() : hd + raceReviewHtml() + tbl + valueHtml() + eraHtml() + fcs + sps + tmpHtml() + goalsHtml() + carRating().html + bts + histHtml();
  }
  const bar = (n, max) => '<div class="lvl">' + Array.from({ length: max }, (_, i) => '<i class="' + (i < n ? 'on' : '') + '"></i>').join('') + '</div>';
  const ratingOf = (r) => r.kind === 'driver' ? eff(r, 'pace') + eff(r, 'cons') + eff(r, 'care') : eff(r, 'level');
  let BESTV = {};
  const sd = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
  function cmpLine(r) {                                // how a candidate compares with the person you already have in that job
    const cur = r.kind === 'driver' ? season.driver : r.kind === 'head' ? season.head : season.engineers.find((e) => e.part === r.part);
    const dim = (t) => '<div class="dim" style="font-size:12px;margin-top:4px">' + t + '</div>';
    if (!cur) return dim('You have no ' + (r.kind === 'engineer' ? 'engineer on ' + PARTS.find((x) => x.id === r.part).name.toLowerCase() : r.kind === 'head' ? 'head engineer' : 'hired driver (the reserve is 3 / 3 / 3)') + '.');
    const ds = salary(r) - salary(cur);
    return dim('vs <b>' + cur.name + '</b>: ' + (r.kind === 'driver' ? 'pace ' + sd(eff(r, 'pace') - cur.pace) + ', consistency ' + sd(eff(r, 'cons') - cur.cons) + ', tyre care ' + sd(eff(r, 'care') - cur.care) : 'level ' + sd(eff(r, 'level') - cur.level)) + ' · ' + sd(ds) + 'k a season');
  }
  function marketList(kind) {
    const all = kind === 'driver' ? season.market.drivers : kind === 'head' ? season.market.heads : season.market.engineers, c1 = (r) => contractCost(r, 1);
    const best = all.slice().sort((a, b) => ratingOf(b) / c1(b) - ratingOf(a) / c1(a))[0]; if (best) BESTV[best.id] = 1;
    let l = all.slice(); if (season.rfilt === 'afford') l = l.filter((r) => c1(r) <= season.money);
    const key = season.rsort || 'rating'; l.sort((a, b) => key === 'cost' ? c1(a) - c1(b) : key === 'potential' ? potEst(b) - potEst(a) : key === 'age' ? a.age - b.age : ratingOf(b) - ratingOf(a));
    return capList(l, kind) || '<div class="dim">Nobody fits that filter.</div>';
  }
  const MK_ALL = {}, MK_CAP = 4;                         // long candidate lists show the best few; "show all" opens the rest
  function capList(l, k) {
    const sh = MK_ALL[k] ? l : l.slice(0, MK_CAP), more = l.length - sh.length;
    return sh.map((r) => recruitCard(r, false)).join('') + (more > 0 ? '<button class="opt mkall" data-act="mkall" data-k="' + k + '">Show all ' + l.length + ' (' + more + ' more)</button>' : MK_ALL[k] && l.length > MK_CAP ? '<button class="opt mkall" data-act="mkall" data-k="' + k + '">Show fewer</button>' : '');
  }
  function marketControls() {
    BESTV = {};
    return '<div class="lab" style="margin-top:8px">Sort the market</div><div class="opts" style="margin:4px 0">' + [['rating', 'Best rating'], ['cost', 'Cheapest'], ['potential', 'Potential'], ['age', 'Youngest']].map(([v, t]) => '<button class="opt" data-act="rsort" data-v="' + v + '" aria-pressed="' + ((season.rsort || 'rating') === v) + '">' + t + '</button>').join('') + '<button class="opt" data-act="rfilt" aria-pressed="' + (season.rfilt === 'afford') + '">Affordable only</button></div><p class="dim" style="margin:0">★ marks the best value in each list: the most rating for the money over one season.</p>';
  }
  function racecraft(r) {                              // the same numbers the race uses, on a 1-10 scale: attack, defence, late braking, track-limits discipline
    const t = unknown(r) ? null : r.trait, p = eff(r, 'pace'), cs = eff(r, 'cons'), sc = (x) => clamp(Math.round(x), 1, 10);      // an unscouted trait stays hidden
    const atk = ({ racer: 1.3, brave: 1.25, hothead: 1.15, late: 1.1, smooth: 0.85, cool: 0.95, timid: 0.8 }[t] || 1) * (1 + 0.06 * (p - 3));
    const def = { defender: 1.35, cool: 1.1, hothead: 0.9, timid: 0.85 }[t] || 1;
    const lb = ({ brave: 1.06, racer: 1.03, hothead: 1.02, smooth: 0.98, cool: 0.99 }[t] || 1) * (1 + 0.012 * (p - 3));
    const tl = ({ hothead: 1.6, brave: 1.3, racer: 1.2, cool: 0.5, smooth: 0.6, tyres: 0.8, erratic: 1.5 }[t] || 1) * clamp(1 + 0.15 * (3 - cs), 0.6, 1.4);
    return { atk: sc(5 + (atk - 1) * 12), def: sc(5 + (def - 1) * 14), lb: sc(5 + (lb - 1) * 60), tl: sc(10 - 5 * tl) };
  }
  function racecraftHtml(r) {
    const k = racecraft(r), cell = (n, v, tip) => '<span title="' + tip + '" style="flex:1 1 0;min-width:0"><span class="dim" style="font-size:11px;display:block">' + n + '</span><b>' + (unknown(r) ? '≈' : '') + v + '</b><span class="dim">/10</span></span>';
    return '<div class="lab" style="margin-top:6px"><span>Racecraft</span></div><div style="display:flex;gap:8px;font-size:13px">' +
      cell('Attack', k.atk, 'How readily they try a pass and make it stick') + cell('Defence', k.def, 'How hard they are to pass') + cell('Late braking', k.lb, 'How deep they brake into a corner: quicker dives, but more lock-ups') + cell('Track limits', k.tl, 'Higher is cleaner: fewer track-limits strikes') + '</div>';
  }
  const MK_OPEN = {};
  document.addEventListener('toggle', (e) => { const d = e.target; if (d && d.dataset && d.dataset.mk) MK_OPEN[d.dataset.mk] = d.open; }, true);
  function marketHtml() {                                 // two folding sections: drivers (folded once both seats are filled) and head engineers (folded once you have one)
    const open = (k, def) => (MK_OPEN[k] != null ? MK_OPEN[k] : def) ? ' open' : '', nd = season.market.drivers.length + rivalMarket().length, nh = (season.market.heads || []).length, so = seatsOpen();
    return '<details class="mk" data-mk="drivers"' + open('drivers', so.length > 0) + '><summary><span>Drivers · ' + (so.length ? so.join(' and ') + ' empty' : 'both seats filled') + '</span><span class="dim">' + nd + ' available</span></summary>' + marketControls() +
      '<div class="parts">' + marketList('driver') + '</div>' + (rivalMarket().length ? '<details class="mk" data-mk="rivals"' + open('rivals', false) + '><summary><span>Drivers at rival teams</span><span class="dim">' + rivalMarket().length + ' · transfer fee on top</span></summary><div class="parts">' + capList(rivalMarket(), 'rival') + '</div></details>' : '') + '</details>' +
      '<details class="mk" data-mk="heads"' + open('heads', !season.head) + '><summary><span>Head engineer · ' + (season.head ? season.head.name + ', level ' + season.head.level : 'none') + '</span><span class="dim">' + nh + ' available</span></summary><div class="parts">' + marketList('head') + '</div></details>';
  }
  function driverInterest(r) {                            // good drivers choose their team: success, prestige and good facilities win them over; weak drivers and pay drivers take any seat
    if (!season || r.kind !== 'driver' || r.tag === 'pay') return 1;
    const rating = eff(r, 'pace') + eff(r, 'cons') + eff(r, 'care'), facilities = BUILDINGS.reduce((t, b) => t + bLv(b.id), 0);
    const attract = clamp(0.2 + 0.7 * prestigeOf(myTeamName()) + (season.round > 0 ? 0.06 * (8 - myPos()) : 0) + 0.015 * facilities, 0, 1);
    return 1 - clamp((rating - 14) / 12, 0, 1) * (1 - attract);
  }
  const driverRoll = (r) => { if (r.roll == null) { let hsh = 0; for (const ch of (r.name + (season ? season.num : 0))) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0; r.roll = (hsh % 1000) / 1000; } return r.roll; };
  const willSign = (r) => driverInterest(r) > driverRoll(r);
  function recruitCard(r, owned) {
    const part = r.part ? PARTS.find((x) => x.id === r.part).name : r.kind === 'head' ? 'Head engineer' : r.tag === 'pay' ? 'Pay driver: brings ' + usd(PAY_DRV) + ' a season' : r.tag === 'prospect' ? 'Prospect' : r.tag === 'star' ? 'Star' : '';
    const head = '<div class="lab"><span>' + r.name + ' · ' + r.age + (r.rival ? ' · drives for ' + r.rival : '') + (part ? ' · ' + part : '') + (!owned && BESTV[r.id] ? ' · <b style="color:var(--amber)">★ best value</b>' : '') + '</span><span>' + (owned ? r.years + ' season' + (r.years > 1 ? 's' : '') + ' left' : '' + usd(salary(r)) + '/season') + '</span></div>';
    const body = r.kind === 'driver'
      ? ['pace', 'cons', 'care'].map((k) => '<div class="lab"><span>' + STATN[k] + '</span><span>' + (unknown(r) ? '≈' : '') + eff(r, k) + '/10</span></div>' + bar(eff(r, k), 10)).join('') + racecraftHtml(r) + '<div class="dim" style="font-size:12px">Pace speeds your car in auto-drive, consistency means fewer mistakes, tyre care cuts wear. ' + potTxt(r) + '</div><div class="dim" style="font-size:12px">Setup: ' + (r.fussy > 0.66 ? '<b>demanding</b>, needs a near-perfect car' : r.fussy < 0.34 ? '<b>easy-going</b>, copes with a poor setup' : 'normal') + '</div>' + (unknown(r) ? '<div style="font-size:12px;margin-top:4px" class="dim">Trait unknown until scouted</div>' : drvAll(r).filter((k) => TRAITS[k]).map((k) => '<div style="font-size:12px;margin-top:4px"><b style="color:' + (TRAITS[k].bad ? 'var(--red)' : 'var(--amber)') + '">' + (TRAITS[k].bad ? 'Weakness: ' : '') + TRAITS[k].name + '</b> <span class="dim">' + TRAITS[k].text + '</span></div>').join(''))
      : '<div class="lab"><span>Level</span><span>' + (unknown(r) ? '≈' : '') + eff(r, 'level') + '/5</span></div>' + bar(eff(r, 'level'), 5) + '<div class="dim" style="font-size:12px">' + (r.kind === 'head' ? 'Leads your building staff: better odds of gains on every part. Speciality: <b>' + (unknown(r) ? 'unknown until scouted' : HEAD_SPEC[headSpec(r)].name + '</b> (an extra +1 on ' + HEAD_SPEC[headSpec(r)].parts.map((id) => PARTS.find((x) => x.id === id).name.toLowerCase()).join(' and ') + ')') + (unknown(r) ? '</b>' : '') + '. ' : 'Better odds of gains on ' + part.toLowerCase() + '.') + potTxt(r) + '</div>';
    const renew = owned && r.years <= 1 ? '<div class="dim" style="font-size:12px">Contract ends this season. Re-sign:</div><div class="tiers">' + [1, 2, 3].map((y) => '<button class="tier" data-act="renew" data-id="' + r.id + '" data-yrs="' + y + '"' + (season.money < contractCost(r, y) ? ' disabled' : '') + '>+' + y + ' season' + (y > 1 ? 's' : '') + '<small>' + usd(contractCost(r, y)) + '</small></button>').join('') + '</div>' : '';
    if (owned) return '<div class="part">' + head + body + renew + '<button class="tier" data-act="release" data-kind="' + r.kind + '" data-id="' + r.id + '"' + (r.kind === 'head' && !preSeason() ? ' disabled' : '') + '>Release<small>' + (r.kind === 'head' && !preSeason() ? 'Locked until next season' : 'No refund') + '</small></button></div>';
    const notKeen = r.kind === 'driver' && !willSign(r);
    const slot = notKeen || (r.kind === 'driver' ? !!(season.driver && season.driver2) : r.kind === 'head' ? !!season.head : season.engineers.length >= maxEng()), lockd = r.kind === 'head' && !preSeason(), full = slot || lockd;
    const scout = sl(r) === 1 ? '<button class="tier" style="width:100%;margin:6px 0;flex:none;padding:8px 10px" data-act="scout" data-kind="' + r.kind + '" data-id="' + r.id + '"' + (season.money < SCOUT_COST[r.kind] * FULL_SCOUT ? ' disabled' : '') + '>Full scout<small>' + usd(SCOUT_COST[r.kind] * FULL_SCOUT) + ' · exact potential</small></button>' : unknown(r) ? '<button class="tier" style="width:100%;margin:6px 0;flex:none;padding:8px 10px" data-act="scout" data-kind="' + r.kind + '" data-id="' + r.id + '"' + (season.money < SCOUT_COST[r.kind] ? ' disabled' : '') + '>Scout<small>' + usd(SCOUT_COST[r.kind]) + ' · exact stats' + (r.kind === 'driver' ? ' and trait' : '') + ', potential within half a star</small></button>' : '';
    const keen = r.kind === 'driver' && r.tag !== 'pay' && eff(r, 'pace') + eff(r, 'cons') + eff(r, 'care') >= 15 ? (notKeen ? '<div style="font-size:12.5px;margin-top:4px;color:var(--red)">Not interested: wants a team with more success. Win races, build prestige and facilities.</div>' : '<div style="font-size:12.5px;margin-top:4px;color:#3ddc97">Interested in joining you</div>') : '';
    return '<div class="part">' + head + body + keen + cmpLine(r) + scout + (lockd ? '<div class="dim" style="font-size:12px">The head engineer can only be signed before round 1 of a season.</div>' : '') + '<div class="tiers">' + [1, 2, 3].map((y) => {
      const cost = contractCost(r, y) + (r.fee || 0);
      return '<button class="tier" data-act="sign" data-kind="' + (r.rival ? 'rival' : r.kind) + '" data-id="' + r.id + '" data-yrs="' + y + '"' + (full || season.money < cost ? ' disabled' : '') + '>' + y + ' season' + (y > 1 ? 's' : '') + '<small>' + (cost < 0 ? '+' + usd(-cost) : usd(cost)) + (r.fee ? ' incl. ' + usd(r.fee) + ' fee' : y > 1 && cost > 0 ? ' · ' + 10 * (y - 1) + '% off' : '') + '</small></button>';
    }).join('') + '</div></div>';
  }
  function modsHtml() {
    const m = season.mods || {}, act = Object.entries(m).filter(([, v]) => Math.abs(v) > 1e-9);
    return act.length ? '<div class="lab" style="margin-top:8px">What your upgrade choices have done to the car</div><div class="wx">' + modText(Object.fromEntries(act)) + '</div>' : '';
  }
  function pkgHtml() {
    if (season.done) return '';
    const lab = '<div class="lab" style="margin-top:8px">Development projects <span style="text-transform:none;letter-spacing:0;font-weight:500">· one at a time, each takes development focus and touches several parts</span></div>';
    if (!pkgAvail()) return lab + '<p class="dim" style="margin:0">Projects open after round 3 of the season: the design team needs race data first.</p>';
    const oddsTxt = (p, eb) => { const o = pkgOdds(p, eb), pc = (x) => Math.round(x * 100) + '%'; return 'With your staff and buildings (+' + ebTxt(eb) + '): ' + pc(o.great) + ' better than planned, ' + pc(o.ok) + ' as planned, ' + pc(o.poor) + ' half worked, ' + pc(o.fail) + ' fails. Better engineers and buildings on ' + pkgParts(p).map((id) => PARTS.find((x) => x.id === id).name.toLowerCase()).join(', ') + ' shift these odds.'; };
    const pr = season.proj, left = 3 - (season.round % 3);
    let h = lab + (season.pkgMsg ? '<p class="dim" style="margin:0"><b>' + season.pkgMsg + '</b></p>' : '');
    if (pr) {
      const f = season.projFocus || 0, eb = pkgEb(pr), rate = Math.round(f * RPP * (1 + 0.16 * eb)), races = rate > 0 ? Math.ceil((pr.need - pr.prog) / rate) : null;
      h += '<div class="part" style="margin-top:6px"><div class="lab"><span>In progress: ' + pr.name + '</span><span>' + Math.min(100, Math.round(100 * pr.prog / pr.need)) + '%</span></div><div class="rbar"><i style="width:' + Math.min(100, 100 * pr.prog / pr.need) + '%"></i></div><div class="dim" style="font-size:13px;margin-top:4px">' + pkgText(pr) + '</div>' +
        '<div class="lab" style="margin-top:6px"><span>Development focus on it</span><span>' + f + ' · +' + rate + ' research a race' + (races ? ' · about ' + races + ' race' + (races > 1 ? 's' : '') : ' · stalled') + '</span></div>' +
        '<div class="opts" style="margin:4px 0 0"><button class="opt" data-act="pfocus" data-d="-1" style="flex:none">−</button><button class="opt" data-act="pfocus" data-d="1" style="flex:none"' + (f >= FOCUS_MAX || (focusUsed() >= focusPool() && !PARTS.some((pt) => (season.focus[pt.id] || 0) > 0)) ? ' disabled' : '') + '>+</button><span class="dim" style="align-self:center;font-size:12px">Focus used ' + focusUsed() + ' of ' + focusPool() + ': it comes out of the same pool as the parts above, so every point here is a point not spent on a part.</span></div>' +
        '<div class="dim" style="font-size:12px;margin-top:6px">' + oddsTxt(pr, eb) + '</div></div>';
    }
    h += '<div class="lab" style="margin-top:8px">Offers <span style="text-transform:none;letter-spacing:0;font-weight:500">· new offers in ' + left + ' race' + (left === 1 ? '' : 's') + '</span></div><div class="parts">' + (season.pkg ? season.pkg.list : []).map((p, i) => {
      const eb = pkgEb(p), need = pkgNeed(p);
      return '<div class="part"><div class="lab"><span>' + p.name + '</span><span>' + usd(p.cost) + ' + ' + need + ' research</span></div><div class="dim" style="font-size:13px">' + pkgText(p) + '</div><div class="dim" style="font-size:12px">' + oddsTxt(p, eb) + '</div><div class="dim" style="font-size:12px">If it fails: ' + p.badText + '</div>' +
        (p.done ? '<div class="dim">Started</div>' : '<button class="tier" style="width:100%;flex:none;padding:8px 10px" data-act="pkg" data-i="' + i + '"' + (!canSpend(p.cost) || pr ? ' disabled' : '') + '>' + (pr ? 'One project at a time' : capLeft() < p.cost ? 'Over the budget cap' : 'Start project') + '<small>' + usd(p.cost) + ' now, then development focus</small></button>') + '</div>';
    }).join('') + '</div>';
    return h;
  }
  function gambleHtml() {
    if (season.done) return '';
    if (season.gamble) return '<div class="lab" style="margin-top:8px">Regulation gamble</div><div class="wx">' + season.gamble.text + '</div>';
    if (!gambleAvail()) return '';
    const fav = nextFavors();
    return '<div class="lab" style="margin-top:8px">Regulation gamble <span style="text-transform:none;letter-spacing:0;font-weight:500">· once, before the rules change</span></div><p class="dim" style="margin:0">The rules change next season (<b>' + eraOf(season.num + 1).name + '</b>) and none of this year\'s upgrades carry over. Spend now on a concept for the new car' + (fav.length ? ' (favoured parts: ' + fav.map((id) => PARTS.find((x) => x.id === id).name.toLowerCase()).join(', ') + ')' : '') + ' and hope you read the rules right.</p><div class="opts">' +
      GAMBLES.map((g, k) => '<button class="tier" data-act="gamble" data-v="' + k + '"' + (!canSpend(g.cost) ? ' disabled' : '') + '>' + g.name + ' · ' + usd(g.cost) + '<small>' + Math.round(g.p * 100) + '% chance of +' + g.levels + ' levels on next year\'s car' + (g.rivals ? ', and if it fails the rivals get a head start' : '') + '</small></button>').join('') + '</div>';
  }
  function financeHtml() {
    const L = season.ledger || { cat: {}, log: [] }, rows = Object.entries(LEDGER_CATS), inc = rows.filter(([k, v]) => v[1] && L.cat[k]), out = rows.filter(([k, v]) => !v[1] && L.cat[k]);
    const tin = inc.reduce((t, [k]) => t + L.cat[k], 0), tout = out.reduce((t, [k]) => t + L.cat[k], 0), line = (k, v) => '<tr><td>' + v[0] + '</td><td style="text-align:right">' + (L.cat[k] > 0 ? '+' : '−') + usd(Math.abs(L.cat[k])) + '</td></tr>';
    const c = seasonCosts(), perRace = (season.offers && season.offers[season.pick] ? season.offers[season.pick].retain : 0), left = Math.max(0, SCHEDULE.length - season.round);
    const warn = season.money < c.up + 20 ? '<div class="wx"><b>Cash is low.</b> Next season starts with ' + usd(yearlyOf(season)) + ' but building upkeep alone is ' + usd(c.up) + ' and contracts run out as they end. Avoid big spending until race income arrives.</div>' : '';
    let h = '<p class="dim" style="margin:0">Where the money has gone and come from this season. Cash now <b>' + usd(season.money) + '</b>.</p>' + warn;
    h += '<div class="lab" style="margin-top:8px">Income this season</div><table class="tbl"><tbody>' + (inc.map(([k, v]) => line(k, v)).join('') || '<tr><td colspan="2" class="dim">Nothing yet</td></tr>') + '<tr><td><b>Total in</b></td><td style="text-align:right"><b>+' + usd(tin) + '</b></td></tr></tbody></table>';
    h += '<div class="lab" style="margin-top:8px">Spending this season</div><table class="tbl"><tbody>' + (out.map(([k, v]) => line(k, v)).join('') || '<tr><td colspan="2" class="dim">Nothing yet</td></tr>') + '<tr><td><b>Total out</b></td><td style="text-align:right"><b>−' + usd(Math.abs(tout)) + '</b></td></tr></tbody></table>';
    h += '<div class="lab" style="margin-top:8px">Running costs</div><div class="wx"><div class="dim">Staff on contract (a season of salaries is about ' + usd(c.staff) + '), building upkeep ' + usd(c.up) + ' a season, taken at the start of each season. Races left: ' + left + '. Sponsor retainer ' + usd(perRace) + ' a race, plus prize money (' + usd(PRIZE[0]) + ' for a win down to ' + usd(PRIZE[PRIZE.length - 1]) + ' for last) and the sponsor objective bonus.</div></div>';
    h += '<div class="lab" style="margin-top:8px">Latest transactions</div><table class="tbl"><tbody>' + (L.log.slice(0, 12).map((x) => '<tr><td>R' + (x.r + 1) + ' · ' + LEDGER_CATS[x.c][0] + (x.n ? ' <span class="dim">· ' + x.n + '</span>' : '') + '</td><td style="text-align:right">' + (x.a > 0 ? '+' : '−') + usd(Math.abs(x.a)) + '</td></tr>').join('') || '<tr><td class="dim">None yet</td></tr>') + '</tbody></table>';
    return h;
  }

  // ---------- Team-principal events: a choice between races ----------
  const tmpSum = (k) => ((season && season.tmp) || []).reduce((t, x) => t + (x[k] || 0), 0);
  const tmpFx = () => { const m = Object.assign({}, season.mods); ((season && season.tmp) || []).forEach((t) => { Object.entries(t.mods || {}).forEach(([k, v]) => { m[k] = (m[k] || 0) + v; }); }); return m; };
  const staffList = () => [season.head].concat(season.engineers).filter(Boolean);
  const EVENTS = [
    { id: 'poach', ok: () => staffList().length > 0 && season.round >= 1, make: () => { const r = pick(staffList()), c = contractCost(r, 1); return { p: { id: r.id, name: r.name, cost: c }, title: r.name + ' has an offer from a rival', text: 'A rival team has offered ' + r.name + ' (' + (r.kind === 'head' ? 'head engineer' : 'engineer') + ') a bigger contract. How do you respond?', ch: [{ t: 'Counter-offer', d: 'Add a year to the contract for ' + usd(c), cost: c }, { t: 'Let them go', d: 'They leave. You get a transfer fee of about ' + usd(Math.round(c / 2)), cost: 0 }, { t: 'Call their bluff', d: 'Half the time they stay, half the time they go and you get nothing', cost: 0 }] }; } },
    { id: 'dpoach', ok: () => !!season.driver && season.round >= 2 && season.round <= 8 && !!poachTeam(), make: () => { const d = season.driver, t = poachTeam(), fee = Math.round(contractCost(d, 1) * 1.3 + 20 + 40 * prestigeOf(t.name)), keep = Math.round(contractCost(d, 1) * 1.15); return { p: { team: t.name, fee, keep }, title: t.name + ' want ' + d.name, text: t.name + ' have made an offer for your driver and will pay ' + usd(fee) + ' to take ' + d.name + ' now. Their driver, ' + t[weakSeat(t)].n + ', would be free to join you.', ch: [{ t: 'Offer a new deal', d: usd(keep) + ': an extra season on the contract and they stay', cost: keep }, { t: 'Sell', d: '+' + usd(fee) + '. Your reserve races until you sign someone. ' + t[weakSeat(t)].n + ' joins the market', cost: 0 }, { t: 'Refuse', d: 'Free, but an unsettled driver: a poorer set-up for 3 races', cost: 0 }] }; } },
    { id: 'sponsor', ok: () => season.sponsorDone && season.round >= 2 && season.round <= 7, make: () => { const who = pick(SPONSOR_NAMES), bonus = rnd(18, 36); return { p: { who, bonus }, title: who + ' wants a place on the car', text: who + ' offers ' + usd(bonus) + ' now for extra branding on the car. The big logos cost a little speed for the next three races.', ch: [{ t: 'Accept', d: '+' + usd(bonus) + ' now, about 0.5% slower for 3 races', cost: 0 }, { t: 'Decline', d: 'Keep the car as it is', cost: 0 }] }; } },
    { id: 'setup', ok: () => !!season.driver && season.round >= 1, make: () => ({ p: { name: season.driver.name }, title: season.driver.name + ' is unhappy with the balance', text: 'The car feels nervous and ' + season.driver.name + ' is asking for changes before the next race.', ch: [{ t: 'Rework the set-up', d: 'Engineers spend a day on it: ' + usd(12), cost: 12 }, { t: 'Hire a driver coach', d: usd(25) + '. A chance the driver improves for good', cost: 25 }, { t: 'Tell them to adapt', d: 'Free, but a poorer set-up for 2 races', cost: 0 }] }) },
    { id: 'supplier', ok: () => season.round >= 1, make: () => ({ p: {}, title: 'A supplier is late with parts', text: 'A key supplier has missed a delivery. The factory can wait or you can pay to fly the parts in.', ch: [{ t: 'Pay for air freight', d: usd(22) + ', no delay', cost: 22 }, { t: 'Wait for the parts', d: 'Free, but development runs about 30% slower for 2 races', cost: 0 }] }) },
    { id: 'tunnel', ok: () => bLv('tunnel') >= 1 && season.round >= 1, make: () => ({ p: { r: Math.round(0.7 * lvlCost(season.up.aero)) }, title: 'A wind-tunnel breakthrough', text: 'The aero team has found something in the tunnel. You can use it on this year\'s car or save it for next year.', ch: [{ t: 'Use it now', d: 'Research on aerodynamics and chassis this season', cost: 0 }, { t: 'Bank it for next year', d: 'A head start on next year\'s car', cost: 0 }] }) },
    { id: 'design', ok: () => season.round >= 2 && season.round <= 8, make: () => ({ p: { cash: rnd(35, 60) }, title: 'A rival wants to buy your design', text: 'A rival team would like to buy the plans for one of your parts. It would help them, and fund you.', ch: [{ t: 'Sell the design', d: 'A fee now, but the field gets a little quicker', cost: 0 }, { t: 'Refuse', d: 'Keep your edge', cost: 0 }] }) },
    { id: 'fanday', ok: () => season.round >= 1 && season.round <= 7, make: () => ({ p: {}, title: 'A fan day at the factory', text: 'The sponsor suggests an open day. It costs money to run but the crowds bring in extra support.', ch: [{ t: 'Host it', d: usd(15) + ' now, +' + usd(8) + ' a race for 4 races', cost: 15 }, { t: 'Skip it', d: 'Nothing changes', cost: 0 }] }) },
    { id: 'scout', ok: () => season.round >= 1, make: () => ({ p: {}, title: 'A scouting trip is on offer', text: 'Your talent scout has a lead on this year\'s market and can tell you exactly what everyone is worth.', ch: [{ t: 'Send the scouts', d: usd(10) + ': every candidate is fully scouted', cost: 10 }, { t: 'No thanks', d: 'Save the money', cost: 0 }] }) },
    { id: 'tyretest', ok: () => season.round >= 1, make: () => ({ p: {}, title: 'The tyre supplier offers a test', text: 'A day of testing would show the tyre engineers how your car treats its rubber.', ch: [{ t: 'Book the test', d: usd(12) + ': tyres last about 4% longer for 3 races', cost: 12 }, { t: 'Decline', d: 'Nothing changes', cost: 0 }] }) },
    { id: 'audit', ok: () => season.round >= 2, make: () => ({ p: { fine: 18 }, title: 'A safety audit finds a problem', text: 'Inspectors have flagged a worn part on the car. You can fix it properly or race on and hope.', ch: [{ t: 'Fix it properly', d: usd(18), cost: 18 }, { t: 'Race on and hope', d: 'Free. A one in three chance of more breakdowns for 2 races', cost: 0 }] }) }
  ];
  function poachTeam() {                                // a team near the front with a driver weaker than yours
    if (!season.grid || !season.driver) return null; const d = season.driver, mine = d.pace + d.cons + d.care; if (mine < 16) return null;
    const top = season.grid.slice().sort((a, b) => tPts(b.name) - tPts(a.name)).slice(0, 4).filter((t) => Math.min(...drvsOf(t).map(rdLv)) * 3 < mine - 1.5);
    return top.length ? top.sort((a, b) => b.bud - a.bud)[0] : null;
  }
  const weakSeat = (t) => SEATS.filter((k) => t[k]).sort((a, b) => rdLv(t[a]) - rdLv(t[b]))[0];
  function genEvent() {
    if (!season || season.done || Math.random() > 0.55) return null;
    const pool = EVENTS.filter((e) => { try { return e.ok(); } catch (er) { return false; } }).sort(() => Math.random() - 0.5), e = pool[0]; if (!e) return null;
    return Object.assign({ id: e.id, round: season.round }, e.make());
  }
  function resolveEvent(k) {
    const ev = season && season.event; if (!ev || !ev.ch[k]) return '';
    const c = ev.ch[k]; if (c.cost && season.money < c.cost) return 'Not enough cash for that.';
    const pay = (a, note) => { season.money -= a; ledger('staff', -a, note); }, gain = (a, note) => { season.money += a; ledger('sponsor', a, note); }, tmp = (o) => { (season.tmp = season.tmp || []).push(o); };
    let out = '';
    if (ev.id === 'poach') { const r = staffList().find((x) => x.id === ev.p.id); if (!r) out = 'They had already moved on.'; else if (k === 0) { pay(ev.p.cost, r.name + ' retained'); r.years += 1; out = r.name + ' stays for another year.'; } else { const goes = k === 1 || Math.random() < 0.5; if (goes) { if (r.kind === 'head') season.head = null; else season.engineers = season.engineers.filter((x) => x.id !== r.id); const fee = k === 1 ? Math.round(ev.p.cost / 2) : 0; if (fee) gain(fee, 'Transfer fee, ' + r.name); out = r.name + ' leaves' + (fee ? ' and you receive ' + usd(fee) : '') + '. The recruitment market is open.'; } else out = r.name + ' stays: they were bluffing.'; } }
    else if (ev.id === 'dpoach') { const d = season.driver, t = season.grid && season.grid.find((x) => x.name === ev.p.team);
      if (!d || !t) out = 'The offer has lapsed.'; else if (k === 0) { pay(ev.p.keep, d.name + ' new deal'); d.years += 1; out = d.name + ' signs a new deal and stays.'; }
      else if (k === 1) { gain(ev.p.fee, 'Transfer fee, ' + d.name); const old = t[weakSeat(t)]; season.market.drivers.unshift(rdToMine(null, old)); takeRivalDriver(t.name, mineToRd(d), old.n); season.driver = null; out = d.name + ' joins ' + t.name + ' for ' + usd(ev.p.fee) + '. ' + old.n + ' is on the market.'; (season.paddock = season.paddock || []).push(out); }
      else { tmp({ id: 'unsettled', left: 3, setup: 0.012 }); out = d.name + ' stays, but is not happy about it.'; } }
    else if (ev.id === 'sponsor') { if (k === 0) { gain(ev.p.bonus, ev.p.who + ' branding'); tmp({ id: 'logos', left: 3, mods: { vmax: -0.005 } }); out = 'Signed. ' + usd(ev.p.bonus) + ' in the bank.'; } else out = 'You turned them down.'; }
    else if (ev.id === 'setup') { if (k === 0) { pay(12, 'Set-up rework'); out = 'The balance is fixed.'; } else if (k === 1) { pay(25, 'Driver coach'); const d = season.driver; if (d && Math.random() < 0.6) { const kk = pick(['pace', 'cons', 'care']).valueOf(); if (d[kk] < peakOf(d)) { d[kk]++; out = d.name + ' improved their ' + STATN[kk] + '.'; } else out = 'The coaching helped, but they are at their limit.'; } else out = 'The coaching did not make a difference.'; } else { tmp({ id: 'adapt', left: 2, setup: 0.01 }); out = 'The driver will have to cope.'; } }
    else if (ev.id === 'supplier') { if (k === 0) { pay(22, 'Air freight'); out = 'The parts arrive on time.'; } else { tmp({ id: 'delay', left: 2, dev: 0.3 }); out = 'Development slows for two races.'; } }
    else if (ev.id === 'tunnel') { const ids = ['aero', 'chassis']; if (k === 0) { ids.forEach((id) => { season.prog[id] = Math.min(stackCap(id), progOf(id) + Math.round(ev.p.r / 2)); }); out = 'Research added to aerodynamics and chassis.'; } else { ids.forEach((id) => { season.nextProg[id] = (season.nextProg[id] || 0) + Math.round(ev.p.r / 2); }); out = 'Banked for next year\'s car.'; } }
    else if (ev.id === 'design') { if (k === 0) { gain(ev.p.cash, 'Design sale'); season.rivalBoost = (season.rivalBoost || 0) + 0.5; out = 'Sold for ' + usd(ev.p.cash) + '.'; } else out = 'You kept the design.'; }
    else if (ev.id === 'fanday') { if (k === 0) { pay(15, 'Fan day'); tmp({ id: 'fans', left: 4, income: 8 }); out = 'The fans turned out in numbers.'; } else out = 'No fan day.'; }
    else if (ev.id === 'scout') { if (k === 0) { pay(10, 'Scouting trip'); [].concat(season.market.drivers, season.market.heads, season.market.engineers).forEach((r) => { r.scouted = true; r.sl = 2; }); out = 'Every candidate is now fully scouted.'; } else out = 'No scouting trip.'; }
    else if (ev.id === 'tyretest') { if (k === 0) { pay(12, 'Tyre test'); tmp({ id: 'tyres', left: 3, mods: { wear: -0.04 } }); out = 'The tyre engineers have useful data.'; } else out = 'No test.'; }
    else if (ev.id === 'audit') { if (k === 0) { pay(18, 'Safety fix'); out = 'The part is replaced.'; } else if (Math.random() < 0.34) { tmp({ id: 'worn', left: 2, mods: { fail: 0.5 } }); out = 'The worn part may cost you: breakdowns are more likely for two races.'; } else out = 'Nothing came of it.'; }
    season.event = null; season.news = (season.news || []).concat(ev.title + ': ' + out).slice(-6); season.lastEventText = out; saveSeason(); return out || ' ';
  }
  const tmpHtml = () => { const t = (season && season.tmp) || []; if (!t.length) return ''; const nm = { logos: 'Extra branding: slightly slower', adapt: 'Poor balance: set-up loss', delay: 'Late parts: slower development', fans: 'Fan day: extra income', tyres: 'Tyre test data: longer tyre life', worn: 'Worn part: more breakdowns' }; return '<div class="lab" style="margin-top:8px">Active effects</div><ul class="rep">' + t.map((x) => '<li>' + (nm[x.id] || x.id) + ' · ' + x.left + ' race' + (x.left > 1 ? 's' : '') + ' left</li>').join('') + '</ul>'; };
  function showEvent() {                               // a pending event card appears when you reach the season screen
    const ev = season && season.event, box = $('eventBox'); if (!ev) { box.hidden = true; return; }
    $('evTitle').textContent = ev.title;
    $('evBody').innerHTML = '<p>' + ev.text + '</p><div class="tiers" style="margin-top:10px;flex-direction:column;align-items:stretch">' + ev.ch.map((c, i) => '<button class="tier" data-ev="' + i + '" style="flex:none;text-align:left;padding:10px 12px"' + (c.cost && season.money < c.cost ? ' disabled' : '') + '><b>' + c.t + '</b><small style="display:block;margin-top:2px">' + c.d + '</small></button>').join('') + '</div><p class="dim" id="evMsg" style="margin:8px 0 0">Cash ' + usd(season.money) + '</p>';
    box.hidden = false;
  }
  $('eventBox').addEventListener('click', (e) => { const b = e.target.closest('button[data-ev]'); if (!b) return; const msg = resolveEvent(+b.dataset.ev); if (season.event) { $('evMsg').textContent = msg; return; } $('eventBox').hidden = true; toast(msg.trim() || 'Done', '#3ddc97'); syncMenu(); });
  const DOPEN = new Set();      // garage sections the player has opened stay open when the screen is redrawn
  const dOpen = (k, title, body, cls) => '<details class="' + (cls || 'mk') + '" data-k="' + k + '"' + (DOPEN.has(k) ? ' open' : '') + '><summary>' + title + '</summary>' + body + '</details>';
  function renderGarage() {
    syncRoster();
    trimFocus();
    const tab = season.tab || 'dev';
    const TABN = { dev: 'Develop', team: 'Team', build: 'Buildings', fin: 'Finance', hist: 'History' };
    let h = '<h2>Garage · ' + TABN[tab] + '</h2>';
    const gnav = '<div class="navbar gnav"><div class="tabs">' + Object.entries(TABN).map(([k, n]) => '<button class="opt" data-tab="' + k + '" aria-pressed="' + (tab === k) + '">' + n + '</button>').join('') + '</div><button class="go" id="garageBack">' + (garageNext ? 'Next: race setup' : 'Back') + '</button></div>';
    h += undoBtn() + '<p class="dim" style="margin:0">Cash <b>' + usd(season.money) + '</b> · season ' + season.num + (season.done ? ' (complete)' : ', round ' + (season.round + 1) + ' of ' + SCHEDULE.length) + '</p>';
    if (tab === 'dev') {
      const pool = focusPool(), used = focusUsed(), next = TRACKS[SCH()[Math.min(season.round, SCHEDULE.length - 1)]], hints = next.hint || [];
      const sub = season.done ? 'now' : season.devSub || 'now';
      if (!season.done) h += '<div class="comp devsub" style="margin:6px 0">' + [['now', 'This year\'s car'], ['next', 'Next year\'s car' + (nextPool() ? ' · ' + nextPool() + ' pts' : '')]].map(([v, n]) => '<button data-act="devsub" data-v="' + v + '" aria-pressed="' + (sub === v) + '">' + n + '</button>').join('') + '</div>';
      h += '<div class="devstat"><span>Focus <b>' + used + ' / ' + pool + '</b></span><span>Wind tunnel <b>' + Math.round(tunnelK('You') * 100) + '%</b></span>' + (season.done ? '' : '<span>Next: <b>' + next.name + '</b>' + (hints.length ? ' · ★ ' + hints.map((id) => PARTS.find((x) => x.id === id).name).join(', ') : '') + '</span>') + '</div>';
      h += dOpen('howdev', 'How development works', '<p class="dim" style="margin:0">After each race your focus points become research, and each part has a bar that fills. Research stacks up, and each department fits its own upgrades after every race for a small fitting cost: small upgrades fit every level as it comes, big ones fit two levels at once and give some research back. Staff and buildings fill the bars faster; +2 focus per design office level (' + FOCUS_BASE + ' to start).</p><p class="dim" style="margin:4px 0 0">Wind tunnel time: as in F1, teams higher up get less: 85% for the leader, 110% for last (you are P' + tunnelPos('You') + (season.round >= 4 ? ' in the teams\' championship' : season.prevStand ? ' last season' : ', a new team') + ').</p><p class="dim" style="margin:4px 0 0">Next year\'s car: points placed there do nothing this season. Next season starts with what you banked' + (eraOf(season.num + 1) !== eraOf(season.num) ? ' (new regulations are coming, so this year\'s upgrades do not carry over).' : ', plus a third of this year\'s upgrades.') + '</p>');
      if (sub === 'next') {
        h += '<div class="lab" style="margin-top:8px">How much goes on next year\'s car</div><div class="comp" style="margin:4px 0">' + [[0, 'All now'], [25, '75/25'], [50, '50/50'], [75, '25/75']].map(([v, t]) => '<button class="opt" data-act="split" data-v="' + v + '" aria-pressed="' + (Math.round((season.nextShare || 0) * 100) === v) + '">' + t + '</button>').join('') + '</div><p class="dim" style="margin:0">' + (nextPool() ? '<b>' + nextPool() + '</b> of your ' + focusTotal() + ' focus points go on next year\'s car. ' : '') + (eraOf(season.num + 1) !== eraOf(season.num) ? 'New regulations next year: this year\'s upgrades will not carry over.' : 'A third of this year\'s upgrades carry over.') + '</p>';
        if (nextPool() > 0) {
          const fav = nextFavors(), used = Object.values(season.nextFocus || {}).reduce((a, b) => a + b, 0), np = nextPool();
          h += '<div class="lab" style="margin-top:8px">Next year\'s car · ' + used + ' / ' + np + ' points placed</div><p class="dim" style="margin:0">Next season: <b>' + eraOf(season.num + 1).name + '</b>' + ((THEMES.find((x) => x.id === season.nextTheme) || {}).name ? ', <b>' + THEMES.find((x) => x.id === season.nextTheme).name + '</b>' : '') + '. Parts marked with a star will matter most.</p><div class="plist">' + PARTS.map((pt) => {
            const n = (season.nextFocus && season.nextFocus[pt.id]) || 0, bank = (season.nextUp && season.nextUp[pt.id]) || 0;
            return '<div class="prow"><div class="pr1"><span class="pn">' + pt.name + (fav.includes(pt.id) ? ' <i class="st">★</i>' : '') + '</span><span class="plv">banked <b>+' + bank + '</b></span><span class="pstep"><button class="fbtn" data-act="nf" data-part="' + pt.id + '" data-d="-1"' + (n <= 0 ? ' disabled' : '') + '>&minus;</button><b>' + n + '</b><button class="fbtn" data-act="nf" data-part="' + pt.id + '" data-d="1"' + (used >= np || n >= FOCUS_MAX ? ' disabled' : '') + '>+</button></span></div></div>';
          }).join('') + '</div><div class="opts"><button class="opt" data-act="nfauto">Favoured parts</button><button class="opt" data-act="nfclear">Clear</button></div>';
        } else h += '<p class="dim">Everything is going on this year\'s car. Pick a split above to start on next year\'s.</p>';
      } else {
        h += corrHtml() + dOpen('rating', 'Car rating and measured gains', carRating().html + gainsHtml());
        if (!season.done) h += dOpen('dircap', 'Direction' + (season.dir ? ': ' + DIRS[season.dir].name : ' (not set)') + ' · budget cap', dirHtml() + capHtml());
        if (season.report && season.report.length) h += '<div class="lab">Last race</div><ul class="rep">' + season.report.map((l) => '<li>' + l + '</li>').join('') + '</ul>';
        h += '<div class="chips"><span class="dim">Focus:</span><button class="opt" id="spreadFocus">Spread</button><button class="opt" id="focusNext">Next race</button><button class="opt" id="clearFocus">Clear</button></div>';
        h += '<div class="plist">' + PARTS.map((pt) => {
          const lvl = season.up[pt.id], f = season.focus[pt.id] || 0, eb = engBoost(pt.id), need = lvl < MAXUP ? lvlCost(lvl) : 0, pr = progOf(pt.id), rate = Math.round(f * RPP * (1 + 0.16 * eb) * dirMul(pt.id)), ready = readyOf(pt.id), races = rate > 0 && !ready ? Math.ceil((need - pr) / rate) : 0;
          const pct = need ? Math.min(100, Math.round(100 * pr / need)) : 100, star = hints.includes(pt.id) && !season.done;
          return '<div class="prow' + (ready ? ' rdy' : '') + '"><div class="pr1"><span class="pn">' + pt.name + (star ? ' <i class="st">★</i>' : '') + '</span><span class="plv">Lv <b>' + lvl + '</b>/' + MAXUP + '</span>' +
            (lvl < MAXUP ? '<span class="pstep"><button class="fbtn" data-part="' + pt.id + '" data-d="-1"' + (f <= 0 ? ' disabled' : '') + ' aria-label="Less focus">&minus;</button><b>' + f + '</b><button class="fbtn" data-part="' + pt.id + '" data-d="1"' + (used >= pool || f >= FOCUS_MAX ? ' disabled' : '') + ' aria-label="More focus">+</button></span>' : '') + '</div>' +
            (lvl < MAXUP ? '<div class="pbar' + (ready ? ' rdy' : '') + '"><i style="width:' + pct + '%"></i><span>' + (ready ? (capLeft() < fitCost(lvl) ? 'Ready · budget cap reached, waits for next season' : season.money < fitCost(lvl) ? 'Ready · not enough money to fit it' : 'Upgrade ready · fitted after the race' + (levelsBanked(pt.id) > 1 ? ' (' + levelsBanked(pt.id) + ' levels)' : '')) : pr + ' / ' + need + (f ? ' · +' + rate + ' a race' + (races ? ' · ready in ' + races + ' race' + (races > 1 ? 's' : '') : '') : ' · no focus')) + '</span></div>' : '<div class="pdone">Fully developed · ' + pt.fx(lvl) + '</div>') +
            (lvl < MAXUP ? dOpen('up' + pt.id, '<span>Upgrades: <b>' + (uStyle(pt.id) === 'big' ? 'big' : 'small') + '</b> · <b>' + (uTrade(pt.id) >= 0 ? TRADES[pt.id][uTrade(pt.id)].name : 'Balanced') + '</b>' + (eb ? ' · staff +' + ebTxt(eb) : '') + '</span>', '<div class="dim" style="font-size:12px;margin:0 0 4px">Now: ' + (lvl ? pt.fx(lvl) : 'stock') + '. Next level: ' + pt.fx(lvl + 1) + '. Upgrades are fitted after each race.</div>' + '<div class="comp" style="margin:2px 0 4px">' + [['small', 'Small · each level'], ['big', 'Big · two at once']].map(([v, n]) => '<button data-act="ustyle" data-part="' + pt.id + '" data-v="' + v + '" aria-pressed="' + (uStyle(pt.id) === v) + '" title="' + (v === 'big' ? 'Waits for two levels of research, fits both together for one fitting fee and gives 15% of the research back. Goes further under the budget cap. A slightly higher chance of a correlation problem' : 'Fits each level as soon as it is ready') + '">' + n + '</button>').join('') + '</div><div class="comp" style="margin:0 0 4px">' + [[-1, 'Balanced']].concat(TRADES[pt.id].map((t, k) => [k, t.name])).map(([k, n]) => '<button data-act="utrade" data-part="' + pt.id + '" data-v="' + k + '" aria-pressed="' + (uTrade(pt.id) === k) + '" title="' + (k >= 0 ? modText(TRADES[pt.id][k].mods) : 'No trade-off') + '">' + n + '</button>').join('') + '</div>', 'upd') : '') + '</div>';
        }).join('') + '</div>' + pkgHtml() + gambleHtml() + modsHtml();
      }
    } else if (tab === 'hist') {
      h += loreFullHtml();
    } else if (tab === 'fin') {
      h += financeHtml();
    } else if (tab === 'build') {
      const tot = BUILDINGS.reduce((t, bd) => t + bLv(bd.id), 0), upk = upkeepOf(season.build);
      h += '<div class="wx" style="display:flex;gap:14px;flex-wrap:wrap"><span>Levels <b>' + tot + ' / ' + BUILDINGS.length * BMAX + '</b></span><span>Staff <b>' + staffCount() + '</b></span><span>Upkeep <b>' + usd(upk) + '</b> a season</span><span>Cash <b>' + usd(season.money) + '</b></span></div><p class="dim" style="margin:0">Buildings are permanent and carry over between seasons. Each level adds running costs, paid at the start of every season.</p><div class="parts">' + BUILDINGS.map((bd) => {
        const n = bLv(bd.id), cost = BUILD_COST[n], upAdd = bd.staff ? 6 : 3;
        return '<div class="part"><div class="lab"><span>' + bd.name + '</span><span>level ' + n + ' / ' + BMAX + '</span></div>' + bar(n, BMAX) +
          '<div style="font-size:13px;margin-top:4px"><span class="dim">Now:</span> ' + (n ? bd.fx(n) : 'not built') + '</div>' + (n < BMAX ? '<div style="font-size:13px"><span class="dim">Next:</span> ' + bd.fx(n + 1) + '</div>' : '') +
          (n < BMAX ? '<button class="tier" style="width:100%;margin-top:6px;flex:none;padding:8px 10px" data-act="build" data-id="' + bd.id + '"' + (season.money < cost ? ' disabled' : '') + '>' + (n ? 'Upgrade to level ' + (n + 1) : 'Build') + '<small>' + usd(cost) + ' now · +' + usd(upAdd) + ' a season to run</small></button>' : '<div class="dim" style="margin-top:4px">Fully built</div>') + '</div>';
      }).join('') + '</div>';
    } else {
      const d = season.driver;
      if (season.teamMsg) { h += '<p style="margin:0 0 6px"><b>' + season.teamMsg + '</b></p>'; season.teamMsg = ''; }
      h += '<p class="dim" style="margin:0">You hire two people: your driver, who races the car, and your head engineer, who leads the ' + staffCount() + ' staff your buildings bring (build or upgrade a workshop to add more). A head engineer makes everyone better, and their speciality gives an extra edge on two parts. You can hire and fire them at any time. Recruits keep developing, and contracts can run for several seasons. Longer deals cost less per season.</p>';
      h += '<div class="lab">Your team</div><div class="parts">' +
        (d ? recruitCard(d, true) : '<div class="part"><div class="lab"><span>Car 1 · no driver</span><span style="color:var(--red)">sign one</span></div><div class="dim" style="font-size:13px">Sign a driver before the next race. A pay driver costs nothing.</div></div>') +
        (season.driver2 ? '<div class="lab" style="margin-top:4px"><span>Second car</span></div>' + recruitCard(season.driver2, true).replace('</div></div>' , '</div></div>') + '<button class="tier" style="width:100%;margin:4px 0 8px;flex:none;padding:8px 10px" data-act="swapdrv">Swap your drivers<small>' + season.driver2.name + ' takes car 1, the one you run</small></button>' : '<div class="part"><div class="lab"><span>Car 2 · no driver</span><span style="color:var(--red)">sign one</span></div><div class="dim" style="font-size:13px">Every team runs two cars: sign a second driver before the next race (a pay driver costs nothing). Car 2 has all your upgrades, shares your pit box, scores points for the team, earns half prize money, and takes team orders during the race.</div></div>') +
        (season.head ? recruitCard(season.head, true) : '<div class="part"><div class="lab"><span>No head engineer</span><span></span></div><div class="dim" style="font-size:13px">A head engineer leads your building staff: better odds of gains on every part.</div></div>') +
        '</div>';
      h += marketHtml();
    }
    h += gnav;
    $('garageCard').innerHTML = h;
    if (!renderGarage.tg) { renderGarage.tg = 1; $('garageCard').addEventListener('toggle', (e) => { const d = e.target; if (d && d.dataset && d.dataset.k) { if (d.open) DOPEN.add(d.dataset.k); else DOPEN.delete(d.dataset.k); } }, true); }
  }

  const MATE = 'You2', CAR2_COST = 0, RESERVE2 = { name: 'Reserve driver', pace: 3, cons: 3, care: 3, trait: null };                  // your second car: its id in the results, and what it costs to run each race ($k)
  const mateOn = () => gameMode === 'season' && !!season;      // every team runs two cars
  const seatsOpen = () => !season ? [] : [!season.driver ? 'car 1' : '', !season.driver2 ? 'car 2' : ''].filter(Boolean);
  function toRace0() { state = 'menu'; $('menu').hidden = false; menuStep = 'options'; syncMenu(); toTeamTab(); }
  function toTeamTab() { season.tab = 'team'; renderGarage(); $('garage').hidden = false; }
  function mateSpec() {                                  // the second car: your car and upgrades, raced by your second driver with the AI's driving
    const d = season.driver2 || RESERVE2, ai = ARCH.findIndex((a) => a.trait === d.trait), A = ARCH[ai >= 0 ? ai : 1];
    return { ...A, name: MATE, type: 'Car 2', color: team().c1, color2: team().c2, slot: MY, mate: true, corner: 1 + 0.01 * (d.pace - 5), lineSkill: clamp(0.6 + 0.045 * (d.cons - 1), 0.6, 0.96), mistakes: d.cons <= 2, wk: A.wk * (1 + 0.03 * (5 - d.care)), drvName: d.name };
  }
  const fieldNames = () => ['You'].concat(ROSTER.map((r) => r.name), mateOn() ? [MATE] : []);
  const specOf = (n) => n === 'You' ? PLAYER_T : n === MATE ? mateSpec() : ROSTER.find((x) => x.name === n);
  let teamOrd = 'race';
  const PLAYER_T = { name: 'You', type: 'Driver', color: '#ffb703', pace: 300, corner: 1, ov: 55, yield: true, pitFuel: 0, pitWear: 2, wk: 1, fuelUse: 1, slot: MY, fuel: 100, v: .01, player: true };
  const GRID = [5, 0, 6, 4, 1, -1, 3, 2, 7, 8, 9, 10];             // -1 is the player: starts sixth
  $('rivals').textContent = RTEAMS.map((t) => t.name + ' (' + ROSTER.filter((r) => r.team === t.name).map((r) => r.drvName || r.type.toLowerCase()).join(' & ') + ')').join(', ') + '.';

  let cars = [], P = null, state = 'menu', cd = 0, raceT = 0, LAPS = RACE_LAPS, over = false, finishedCount = 0, toastMsg = null;
  let qualiOn = true, qualiRun = false, gridOverride = null, qualiRes = null, qualiType = 'lap', raceLaps = RACE_LAPS, distPct = 70;      // 35 km races by default
  const isFly = () => qualiType === 'lap' || qualiType === 'rounds';      // the two formats where the player flies a lap
  try { const sv = JSON.parse(localStorage.getItem('pitstopgp.settings') || '{}'); if (sv.dist >= 10 && sv.dist <= 100 && sv.d35) distPct = sv.dist; if (['rounds', 'lap', 'reverse', 'random'].includes(sv.quali) && sv.q1) qualiType = sv.quali; } catch (e) {}
  qualiOn = isFly(); LAPS = raceLaps;
  let startFuel = 100, startTyre = 'M', autoMode = true, modeSel = true, trackIdx = 0, simSpeed = 1;
  const parts = [];
  // ---------- Race events: safety car and rain ----------
  const ev = { sc: null, cells: [], rain: 0, incidentT: 0, etaWarned: false };
  let radarOpen = false;
  let eventsOn = true;
  const SC_BASE = { 'Anatolia Park': 0.3, 'Gulf Marina': 0.27, 'Magdalena Park': 0.3, 'Strip Circuit': 0.45, 'Montmelo': 0.25, 'Old Marina': 0.3, 'Paulista Park': 0.35, 'Old Marina': 0.3, 'Lakeside GP': 0.28, 'Alpine Ring': 0.3, 'Silver Sweep': 0.3, 'Hungary Park': 0.35, 'Ridgeline': 0.33, 'Desert Arena': 0.25, 'Autodromo Veloce': 0.3, 'Castle Run': 0.45, 'Arrowhead': 0.3, 'Redstone Ramp': 0.26, 'The Chimney': 0.4, 'Cobalt Hill': 0.28, 'Sprint Park': 0.27, 'Ridgeway': 0.3, 'Old Quarter': 0.42, 'Sunrise Sweep': 0.26, 'Ardennes': 0.3, 'Rocket Mile': 0.25, 'Coast Road': 0.28, 'Midnight Esses': 0.30, 'Lakeshore': 0.28, 'Serpent': 0.33, 'Harbour Street': 0.44, 'Bowl Ring': 0.28, 'Hairpin Bay': 0.28, 'Switchback Pass': 0.30, 'Grand Finale': 0.33 };
  const WX_NAME = { dry: 'dry', shower: 'a rain shower', damp: 'damp at the start, then drying', storm: 'a heavy storm' };
  function rollWeather(name) { const p = Math.min(0.7, (RAIN_CHANCE[name] || 0.3) * 0.95 * (THEME.rain || 1)), r = Math.random(); return r < 1 - p ? 'dry' : r < 1 - p * 0.6 ? 'shower' : r < 1 - p * 0.35 ? 'damp' : 'storm'; }      // when it rains, a third of the time it is a proper storm
  const scMul = (t) => t === 'storm' ? 1.6 : t === 'shower' ? 1.15 : 1;      // rain brings out the safety car more often
  function genWeather(sch, firstDry) {      // at most 3 storms and 5 wet races a season, so dry tyre strategy still matters; a new career opens dry
    const L = sch || SCHEDULE, types = L.map((ti) => rollWeather(TRACKS[ti].name)); if (firstDry) types[0] = 'dry';
    const ix = types.map((t, i) => i).sort(() => Math.random() - 0.5); let st = 0, wet = 0;
    ix.forEach((i) => { if (types[i] === 'storm' && ++st > 3) types[i] = 'shower'; if (types[i] !== 'dry' && ++wet > 5) types[i] = 'dry'; });
    return L.map((ti, i) => { const type = types[i]; return { type, sc: clamp(((SC_BASE[TRACKS[ti].name] || 0.3) + (Math.random() - 0.5) * 0.2) * (THEME.sc || 1) * REG.sc * scMul(type), 0.05, 0.85) }; }); }
  const RAIN_CHANCE = { 'Anatolia Park': 0.3, 'Gulf Marina': 0.04, 'Magdalena Park': 0.2, 'Strip Circuit': 0.04, 'Montmelo': 0.25, 'Old Marina': 0.35, 'Paulista Park': 0.5, 'Old Marina': 0.35, 'Lakeside GP': 0.45, 'Alpine Ring': 0.4, 'Silver Sweep': 0.4, 'Hungary Park': 0.35, 'Ridgeline': 0.55, 'Desert Arena': 0.08, 'Autodromo Veloce': 0.25, 'Castle Run': 0.3, 'Arrowhead': 0.4, 'Redstone Ramp': 0.25, 'The Chimney': 0.35, 'Cobalt Hill': 0.35, 'Sprint Park': 0.3, 'Ridgeway': 0.35, 'Old Quarter': 0.4, 'Sunrise Sweep': 0.2, 'Ardennes': 0.45, 'Rocket Mile': 0.15, 'Coast Road': 0.3, 'Midnight Esses': 0.5, 'Lakeshore': 0.5, 'Serpent': 0.3, 'Harbour Street': 0.4, 'Bowl Ring': 0.35, 'Hairpin Bay': 0.35, 'Switchback Pass': 0.45, 'Grand Finale': 0.35 };
  const rainGrip = (c) => { const rn = c.wet || 0; return c.tyre === 'W' ? 0.84 + 0.14 * rn : c.tyre === 'I' ? 0.92 + 0.3 * rn - 0.45 * rn * rn : 1 - 0.4 * rn; };      // intermediates are best in a damp track, wets in heavy rain      // slicks lose a lot of grip in the wet, wets are poor in the dry
  const rainV = (c) => c.tyre === 'W' ? 1 : c.tyre === 'I' ? 1 - 0.04 * (c.wet || 0) : 1 - 0.1 * (c.wet || 0);
  const rainWear = (c) => { const rn = c.wet || 0; return c.tyre === 'W' ? 1 + 0.9 * (1 - rn) : c.tyre === 'I' ? 1 + 1.1 * (1 - clamp(rn / 0.4, 0, 1)) : 1 - 0.3 * rn; };
  const hasWet = (u) => u.has('W') || u.has('I');                       // a wet-weather tyre counts for the two-compound rule
  const wetClass = (c) => { const w = c.wet || 0, t = c.tyre; if (t === 'W') return w < 0.15 ? 'slick' : w < 0.5 ? 'I' : 'W'; if (t === 'I') return w > 0.7 ? 'W' : w < 0.1 ? 'slick' : 'I'; return w > 0.68 ? 'W' : w > 0.26 ? 'I' : 'slick'; };      // what the track now calls for, with some give so nobody flip-flops
  let yellows = [], resultAt = null, firstFinishAt = null, playerStyle = 0, gameMode = 'season', seasonOn = false, quickLast = null;

  function rateLaunch(c) {                              // how well each driver gets away: reaction to the lights, then how the tyres hold the power
    const tri = () => Math.random() + Math.random() - 1, T = c.T || {};
    let L = 0.5 + 0.2 * tri();
    if (c.player) { L += 0.03 * ((c.drv.cons || 3) - 3); if (trIs(c, 'start')) L += 0.3; else if (trIs(c, 'cool')) L += 0.05; else if (trIs(c, 'hothead')) L -= 0.04; if (trIs(c, 'nervous')) L -= 0.3; }
    else { L += 0.25 * ((T.lineSkill || 0.85) - 0.8) + 0.004 * ((T.ov || 62) - 62) + 0.05 * (c.style || 0) - (T.mistakes ? 0.1 : 0); }
    L += { S: 0.08, M: 0, H: -0.06, I: -0.04, W: -0.06 }[c.tyre] || 0; L += (c.gridPos % 2 ? 0.04 : 0);       // soft tyres bite harder, the pole side of the grid is cleaner
    c.launch = clamp(L, 0, 1); c.react = clamp(0.4 - 0.34 * c.launch, 0.06, 0.4); c.bogT = c.launch < 0.28 ? 0.6 + 2.2 * (0.28 - c.launch) / 0.28 : 0;
    c.stallT = 0; c.jump = false;
    if (!window.__det) {                                // now and then a start goes wrong: a stall on the grid, or moving before the lights go out
      const hot = trIs(c, 'hothead') ? 1.6 : trIs(c, 'nervous') ? 1.8 : trIs(c, 'cool') || trIs(c, 'start') ? 0.5 : (T.mistakes ? 1.4 : 1);
      if (Math.random() < (window.__stallP != null ? window.__stallP : 0.009 * hot)) { c.stallT = 2.5 + 3 * Math.random(); c.react += c.stallT; c.bogT = 0; c.launch = 0; }
      else if (Math.random() < (window.__jumpP != null ? window.__jumpP : 0.004 * hot)) { c.jump = true; c.react = 0.02; c.launch = Math.max(c.launch, 0.85); c.bogT = 0; }
    }
    return c;
  }
  const launchWord = (L) => L >= 0.8 ? 'Rocket' : L >= 0.6 ? 'Good' : L >= 0.4 ? 'Average' : L >= 0.2 ? 'Slow' : 'Bogged down';
  function makeCar(spec, gi) { const c = rateLaunch(makeCar0(spec, gi)); c.cliffOff = cliffRoll(); c.cliffWarned = false; return c; }
  function makeCar0(spec, gi) {
    const s0 = TR.finishS - 16 - 32 * gi, off = gi % 2 ? 14 : -14, p = posAt(s0, off);
    const pl = spec.player || window.__det ? null : aiPlanPick(spec), form = formMul(spec.player ? 0.004 : 0.006), tpf = 1 + teamPerf(spec);
    return {
      plan: pl, pitWearX: pl ? pl.pitWear : null, wingLv: spec.wingLv != null ? spec.wingLv : spec.player || spec.mate ? myWing() : aiWing(spec),
      setupLoss: spec.mate ? (spec.setupLoss != null ? spec.setupLoss : wkLoss2()) : spec.player ? (spec.setupLoss != null ? spec.setupLoss : wkLoss()) * (drvHas('setup') ? 0.7 : drvHas('lazy') ? 1.3 : 1) + tmpSum('setup') : Math.random() * 0.02, gridPos: gi + 1, id: spec.name, player: !!spec.player, T: spec, name: spec.name, color: spec.player || spec.mate ? team().c1 : spec.color, color2: spec.player || spec.mate ? team().c2 : spec.color2, x: p.x, y: p.y, a: headAt(s0), vx: 0, vy: 0, steerS: 0, w: 0, axS: 0, react: ((spec.mistakes ? 0.18 : 0.09) + Math.random() * (spec.mistakes ? 0.3 : 0.17)) * (spec.player ? 1 - 0.2 * wkStarts(1) : spec.mate ? 1 - 0.2 * wkStarts(2) : 1),
      fuel: spec.player ? startFuel : pl ? pl.fuel : spec.fuel, wear: 0, s: s0, D: s0 - TR.finishS, lat: off, base: off, dyn: off, lapsDone: -1, lapStart: 0, last: null, best: null,
      ph: (spec.style || 0) * 7 + (Math.random() - 0.5) * 8, apex: (Math.random() * 2 - 1) * 0.5, seed: Math.random() * 1000, bold: 0.95 + Math.random() * 0.1 + 0.02 * (spec.style || 0), brkBold: 0.93 + Math.random() * 0.17, dirty: 0, defT: 0, defCool: 0, dive: false, uc: Math.random(),
      finished: false, finishT: 0, place: 0, gripK: (tpf * form) ** 2, pace: spec.pace * tpf * (seasonOn && !spec.player && !spec.mate ? rivalMul() : 1) * form * (window.__spread && !spec.player ? 1 + window.__spread * gaussN() : 1), paceMul: 1, err: 0, errSide: 1, draft: 0, dr: 0,
      pitting: false, pitT: 0, pitStops: 0, pitTotal: 0, pitCool: 0, tyre: spec.player ? startTyre : pl ? pl.tyre : spec.tyre, nextTyre: spec.player ? startTyre : pl ? pl.tyre : spec.tyre,
      fx: spec.player && seasonOn && season && season.mods ? tmpFx() : FX0, used: new Set([spec.player ? startTyre : pl ? pl.tyre : spec.tyre]), wet: 0, trap: 0, temp: 0.4, pen: 0, penCool: 0, yCool: 0, strikes: 0, offT: 0, limFlag: false, style: spec.player ? playerStyle : (spec.style || 0), up: window.__upOv && spec.player ? { ...zeroUp(), ...window.__upOv } : seasonOn && season ? (spec.player || spec.mate ? playerUp() : { ...(season.ai[spec.team || spec.name] || (season.ai[spec.team || spec.name] = zeroUp())) }) : zeroUp(), drv: window.__drvOv && spec.player ? { ...BASE_DRV, ...window.__drvOv } : spec.player && seasonOn && season ? { pace: Math.min(10, (season.driver || BASE_DRV).pace + 0.4 * bLv('sim')), cons: Math.min(10, (season.driver || BASE_DRV).cons + 0.4 * bLv('sim')), care: (season.driver || BASE_DRV).care, trait: (season.driver || BASE_DRV).trait, extra: (season.driver || BASE_DRV).extra || [], fussy: (season.driver || BASE_DRV).fussy == null ? 0.5 : (season.driver || BASE_DRV).fussy } : { ...BASE_DRV }, fuelTarget: 100, callPit: false, dmg: 0, pull: Math.random() < .5 ? 1 : -1, mode: 'track', phase: 0, modeT: 0, slot: spec.slot, auto: false
    };
  }
  function resetRace(keepEv) {
    syncRoster();
    if (typeof SW !== 'undefined' && SW) swapReset();
    if (typeof REC !== 'undefined' && REC) { REC.f.length = 0; CLIPS.list.length = 0; CLIPS.pend.length = 0; CLIPS.mine = null; TV.id = null; TV.cap = ''; if (RPL) endReplay(true); $('replayBtn').hidden = true; }
    GRUDGE.clear(); GR_SAID.clear(); frame.recBest = null; if (typeof FEED !== 'undefined') { FEED.length = 0; try { feedDraw(); } catch (e) {} } if (seasonOn && season && season.grudge) for (const [k, v] of Object.entries(season.grudge)) if (v > 0.05) GRUDGE.set(k, v);
    if (DEC) { if (decideOn) closeDecide(); DEC.seen = {}; DEC.stuckT = 0; DEC.stuckOn = null; DEC.rainAuto = false; DEC.rainN = 0; }
    lastPitCall = null;
    const last = gameMode === 'season' && season ? season.lastOrder : quickLast;
    const order = applyGridPen(gridOrder().slice());
    cars = order.map((n, gi) => makeCar(specOf(n), gi)).filter((c) => c && c.T); teamOrd = 'race'; syncTeamOrders();
    P = cars.find((c) => c.player);
    rubDirty = true; ghosts.clear(); parts.length = 0; resultAt = null; firstFinishAt = null; cd = 0; raceT = 0; over = false; finishedCount = 0; toastMsg = null;
    sg.setTransform(RS / 2, 0, 0, RS / 2, 0, 0); sg.clearRect(0, 0, WW, WH); paintRubber.t = 0; paintRubber.full0 = false; camSnap = true; if (!keepEv) planEvents();
  }

  // ---------- Input ----------
  const keys = {}, touch = {};
  addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && state !== 'menu') e.preventDefault();
    keys[e.code] = true;
    if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
    if ((e.code === 'Space' || e.code === 'KeyB') && !e.repeat) toggleCall();
    if (e.code === 'KeyF' && !e.repeat) cycleSpeed();
    if (e.code === 'KeyV' && !e.repeat && state !== 'menu') toggleTv();
    if (e.code === 'KeyY' && !e.repeat && state !== 'menu') playClip(CLIPS.mine);
    if (e.code === 'KeyZ' && !e.repeat) setOrder(P && P.order === 'attack' ? null : 'attack');
    if (e.code === 'KeyC' && !e.repeat) setOrder(P && P.order === 'defend' ? null : 'defend');
    if (e.code === 'KeyX' && !e.repeat) radarOpen = !radarOpen;
    if (e.code === 'KeyQ' && !e.repeat) setStyle((P ? P.style : 0) - 1);
    if (e.code === 'KeyE' && !e.repeat) setStyle((P ? P.style : 0) + 1);
    if (['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].includes(e.code) && P) P.nextTyre = 'SMHWI'[+e.code.slice(-1) - 1];
    if (e.code === 'KeyR' && state !== 'menu' && !seasonOn) startRace();
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (state === 'race') togglePause(true); });
  document.querySelectorAll('.touch button').forEach((b) => {
    const k = b.dataset.k;
    const on = (e) => { e.preventDefault(); touch[k] = true; b.classList.add('on'); };
    const off = (e) => { e.preventDefault(); touch[k] = false; b.classList.remove('on'); };
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off);
    b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
  });
  let BOT = null;
  const playerInput = () => BOT ? BOT() : ({
    steer: ((keys.ArrowRight || keys.KeyD || touch.r) ? 1 : 0) - ((keys.ArrowLeft || keys.KeyA || touch.l) ? 1 : 0),
    thr: (keys.ArrowUp || keys.KeyW || touch.g) ? 1 : 0,
    brk: (keys.ArrowDown || keys.KeyS || touch.b) ? 1 : 0
  });

  // ---------- shared vehicle constants ----------
  let GRIP_G = 120, GRIP_X = 119;                                  // cornering and braking grip (px/s^2, 1 px = 0.25 m) at grip 1.0 and low speed; downforce adds more as the car goes faster
  let DFK = 3.0, DFCAP = 1.21, ACC0 = 100; const PWR = 12500, DRAGK = 3.0e-4, ROLLK = 0.03, BRKF = 210;     // downforce gain (grip grows with speed squared), launch acceleration (more than the rear tyres can take out of slow corners), engine power, air drag, rolling drag, brake system force
  const MASS0 = 720, FUEL_KG = 160, MASS_REF = 800;                          // kg: the car without fuel, a full tank of fuel, and the mass the balance was tuned at
  const RBINS = 400; let RUB = new Float32Array(RBINS), RUBON = true, rubDirty = true;      // rubber laid down along the racing line, by position on the lap (0 = green track, 1 = fully rubbered in)
  function rubF(c) {                                   // grip from the track surface: a green track is slippery and a rubbered-in line grips, but only on the line
    if (!RUBON || !TR) return 1;
    const b = Math.floor((((c.s % TOTAL) + TOTAL) % TOTAL) / TOTAL * RBINS) % RBINS, r = (RUB[b] + RUB[(b + 1) % RBINS]) * 0.5, prox = clamp(1.15 - Math.abs(c.lat - lineOff(c.s)) / 26, 0.25, 1);
    return 0.975 + 0.05 * r * prox;
  }
  const DEFAULT_TEAM = { name: 'Your Team', tla: 'YOU', c1: '#ffb703', c2: '#ffffff' };
  const team = () => (typeof season !== 'undefined' && season && season.team) || DEFAULT_TEAM;
  const disp = (n) => n === 'You' ? (team().tla || 'YOU') + (mateOn() ? '1' : '') : n === MATE ? (team().tla || 'YOU') + '2' : n.toUpperCase();         // the player's car is shown under the team's short name
  const GEARS = [0, 60, 100, 140, 180, 220, 260, 300], LTK = 0.07, EBK = 20;      // gear change speeds (px/s), load-transfer grip loss at the limit, engine braking
  let WGD = 1, WGR = 1, WTEST = null; const WINGS = [{ d: 0.92, r: 0.85 }, { d: 1, r: 1 }, { d: 1.08, r: 1.15 }], WING_N = ['low', 'medium', 'high'];
  const WING_D = [[0.41,-0.17],[0.61,-0.77],[-0.33,0.19],[0.43,-0.9],[-0.5,0.6],[0.11,0.08],[0.65,-0.47],[0.3,-0.04],[-0.22,0.38],[0.15,0.22],[-0.06,0.39],[-0.22,0.2],[0.2,-0.34],[-0.55,0.55],[0.13,-0.6],[-0.12,-0.12],[0.72,-0.48],[0,0],[-0.15,0.24],[0.07,-0.07]];      // seconds a lap on low and high wing against medium, measured per circuit (the order of TRACKS)      // wing level: low, medium, high. More wing, more downforce but more drag
  const setWing = (c) => { const w = WTEST || WINGS[c.wingLv == null ? 1 : c.wingLv] || WINGS[1]; WGD = w.d; WGR = w.r; };
  const dfk = (v) => 1 + DFK * WGD * Math.min(DFCAP, (v / 300) * (v / 300));       // downforce: more grip the faster the car goes
  const massKg = (c) => MASS0 * (1 - 0.01 * c.up.chassis) + c.fx.mass + FUEL_KG * clamp(c.fuel / TANK, 0, 1.3);
  const massRatio = (c) => massKg(c) / MASS_REF;
  // engine: full traction-limited push from a standstill, then constant power (the pull falls away as speed rises), fading to nothing at top speed
  const engA = (v, maxV) => { v = Math.max(0, v); const a0 = window.__acc || ACC0; return Math.min(a0, PWR / Math.max(v, 1)) * (1 - Math.pow(Math.min(1, v / maxV), 8)); };      // traction-limited from a standstill, then constant power
  const LB = 24, AXL = 12, YAWK = 100;               // wheelbase, half wheelbase, yaw inertia
  // ---- four tyres: front-left, front-right, rear-left, rear-right ----
  // Each tyre wears from its own load: the outside tyres in a corner, the fronts under braking, the rears under traction.
  // c.wear stays the one number the rest of the game reads: the average, pulled halfway to the worst tyre, so the car goes off the cliff when its worst tyre does.
  const TYRE_POS = ['front-left', 'front-right', 'rear-left', 'rear-right'], TYS = ['FL', 'FR', 'RL', 'RR'], TW_K = 0.5;
  const tyAgg = (t) => { const a = (t[0] + t[1] + t[2] + t[3]) / 4; return a + TW_K * (Math.max(t[0], t[1], t[2], t[3]) - a); };
  function tySync(c) {        // the stop, a blow-out, qualifying wear and kerbs set c.wear directly: bring the four tyres in line
    if (!c.tw) c.tw = [c.wear, c.wear, c.wear, c.wear];
    if (Math.abs(c.wear - (c.twAgg == null ? -1 : c.twAgg)) > 1e-9) {
      const g = tyAgg(c.tw);
      if (c.wear <= 0) { c.tw = [0, 0, 0, 0]; c.flat = 0; c.tg = [0, 0, 0, 0]; c.tb = [0, 0, 0, 0]; }
      else if (g <= 1e-6) c.tw = [c.wear, c.wear, c.wear, c.wear];
      else { const k = c.wear / g; c.tw = c.tw.map((x) => Math.min(1, x * k)); }
      c.twAgg = c.wear = tyAgg(c.tw);
    }
  }
  function tyreWear(c, inc, inp, grip, vf, sp, dt) {
    tySync(c);
    const latN = clamp((c.ayS || 0) / (GRIP_G * Math.max(0.2, grip) * dfk(Math.abs(vf))), -1.3, 1.3), f = 0.5 * Math.abs(latN);
    const L = latN > 0 ? 1 + f : 1 - f, R = 2 - L;                        // turning right loads the left-hand tyres, and the other way round
    const gb = 0.45 * (inp && inp.brk || 0), gt = 0.45 * (inp && inp.thr || 0) * clamp(1 - sp / 210, 0, 1);
    const F = 1.04 + gb - gt, B = 2 - F;                                    // braking works the fronts, traction out of slow corners the rears
    const w = [L * F, R * F, L * B, R * B], m = (w[0] + w[1] + w[2] + w[3]) / 4;
    if (!c.twL) c.twL = [1, 1, 1, 1]; const ka = Math.min(1, (dt || 0.016) * 0.4);
    for (let k = 0; k < 4; k++) { c.twL[k] += (w[k] / m - c.twL[k]) * ka; c.tw[k] = Math.min(1, c.tw[k] + inc * TW_CAL * w[k] / m * (1 + 2.5 * ((c.tb && c.tb[k]) || 0))); }      // the load each tyre has been carrying lately sets its temperature; a blistered tyre wears much faster
    c.twAgg = c.wear = tyAgg(c.tw);
  }
  const TW_CAL = 0.955;       // re-scales wear so the average tyre life is what it was before the four-tyre model
  const twFront = (c) => c.tw ? (c.tw[0] + c.tw[1]) / 2 : c.wear, twRear = (c) => c.tw ? (c.tw[2] + c.tw[3]) / 2 : c.wear;
  const twWorst = (c) => { if (!c.tw) return -1; let k = 0; for (let i = 1; i < 4; i++) if (c.tw[i] > c.tw[k]) k = i; return k; };
  const gripOf = (c) => (c.gripK || 1) * COMP[c.tyre].grip * wearGrip(c.wear + (c.cliffOff || 0)) * (1 - 0.06 * (c.grain || 0)) * (1 - 0.25 * c.dmg) * (1 - 0.012 * (c.flat || 0)) * (1 - 0.07 * (c.wing || 0)) * (1 - 0.03 * (c.tb ? Math.max(c.tb[0], c.tb[1], c.tb[2], c.tb[3]) : 0)) / 1.09 * Math.pow(massRatio(c), -0.75) * tempGrip(c) * (1 + 0.028 * REG.aero * c.up.aero) * (1 + 0.006 * REG.tyre * (c.up.tyres || 0)) * rainGrip(c) * REG.grip * (1 - (c.setupLoss || 0)) * (1 - 0.06 * (c.dirty || 0) * (REG.dirty || 1) * (1 + 0.05 * (c.up.aero || 0)) * clamp(0.35 + 0.65 * (Math.hypot(c.vx, c.vy) - 120) / 160, 0.35, 1))      // dirty air bites in fast corners, much less in slow ones * (1 + c.fx.grip) * rubF(c);
  const steerMax = (av) => 0.12 + 0.75 / (1 + Math.pow(av / 110, 1.6));       // front wheel angle at full lock, smaller at speed

  // ---------- AI ----------
  function aiPlan(c, dt) {
    const T = c.T;
    let off = lineOff(c.s + LINEP.lead + c.apex * 45) * (T.lineSkill ? 0.8 + 0.2 * T.lineSkill : 1), off0 = off, spd = 1, ahead = null, ag = 1e9, behind = null, bg = 1e9;
    off += Math.sin(c.s / 260 + c.seed) * 7 * (1 - clamp(curvAhead(c.s, 120) / 0.004, 0, 1));      // each driver wanders a little on the straights
    for (const o of cars) {
      if (o === c || o.pitting || o.mode === 'stop') continue;
      const g = trkGap(o, c);
      if (Math.abs(o.lat - c.lat) > 24) continue;
      if (g > 0 && g < ag) { ag = g; ahead = o; } else if (g < 0 && -g < bg) { bg = -g; behind = o; }
    }
    c.dirty += ((ahead && ag < 75 && Math.abs(ahead.lat - c.lat) < 22 && !c.pitting ? clamp(1 - ag / 75, 0, 1) : 0) - c.dirty) * Math.min(1, dt * 6);
    c.spray = (c.spray || 0) + ((ahead && ag < 120 && Math.abs(ahead.lat - c.lat) < 26 && !c.pitting && (ahead.wet || 0) > 0.25 && Math.hypot(ahead.vx, ahead.vy) > 70 ? clamp(1 - ag / 120, 0, 1) * clamp(((ahead.wet || 0) - 0.2) / 0.5, 0, 1) : 0) - (c.spray || 0)) * Math.min(1, dt * 4);      // rain spray from the car ahead: the driver can hardly see, so lifts a little and waits before trying a move      // dirty air: less grip right behind another car
    c.defCool = Math.max(0, c.defCool - dt); c.passCool = Math.max(0, (c.passCool || 0) - dt);
    if (c.exitBoostT > 0) c.exitBoostT -= dt; if (c.surpT > 0) c.surpT -= dt; if (c.atkMode && c.D > c.atkModeD) c.atkMode = null;
    const turnSign = (s0) => { const a = TR.pts[Math.floor((((s0 % TOTAL) + TOTAL) % TOTAL) / TR.ds) % TR.N], b = TR.pts[Math.floor((((s0 + 220) % TOTAL + TOTAL) % TOTAL) / TR.ds) % TR.N]; return a.tx * b.ty - a.ty * b.tx > 0 ? 1 : -1; };
    // an overtake that has started is committed to until the car is passed, so cars no longer dither behind each other
    let pass = false, cap = 0, capA = 0;
    if (c.passId) {
      const o = cars.find((x) => x.name === c.passId);
      if (o && !c.dive && o.D - c.D < 95 && ((o.lockT || 0) > 0 || (o.err || 0) > 0.25 || (o.snapT || 0) > 0)) { c.dive = true; c.passWhy = 'pounce'; c.passT = 0; const ins = turnDir(c.s + 60) * (TW - 11); c.passOff = clamp(Math.abs(o.lat - ins) > 18 ? ins : -ins, -(TW - 11), TW - 11); }      // the car ahead has just made a mistake: go for the gap it leaves
      if (o && !c.dive && !c.swUsed && c.bzC && o.D - c.D > 12 && (o.defT || 0) > 0) { c.swUsed = true; c.switchback = true; c.passT = 0; c.passSide = -(o.defSide || 1); c.passWhy = 'switchback'; }      // the switchback: the defender has covered the inside, so take the normal line in, and get the better exit
      if (!o || o.D < c.D - 16 || c.passT > (Math.abs(o.D - c.D) < 22 && Math.abs(o.lat - c.lat) > 8 ? 14 : Math.hypot(c.vx, c.vy) > Math.hypot(o.vx, o.vy) + 3 ? 7 : Math.abs(o.D - c.D) < 24 ? 6.5 : 3.5) || o.pitting || o.mode === 'stop' || (!c.dive && !c.switchback && c.bzC && o.D - c.D > (Math.abs(o.lat - c.lat) > 8 ? 30 : 12) && raceT > 8)) { if (window.__ps) { window.__ps.push((c.passWhy || '?') + ':' + (!o ? 'gone' : o.D < c.D - 16 ? 'done' : c.passT > 3.4 && !(c.bz) ? 'timeout' : o.pitting || o.mode === 'stop' ? 'pit' : 'abort')); if (o && window.__pd) window.__pd.push([Math.round(o.D - c.D), Math.round(Math.abs(o.lat - c.lat)), Math.round(Math.hypot(c.vx, c.vy) - Math.hypot(o.vx, o.vy)), +c.passT.toFixed(1), c.drs ? 1 : 0, c.dive ? 1 : 0, o.defT > 0 ? 1 : 0, Math.round(c._pmin), Math.round(c._plat), Math.round(c._pg0), c.bz ? 1 : 0, Math.round(c.passOff), Math.round(c.lat), Math.round(o.lat), c.passWhy, o.drs ? 1 : 0, Math.round(Math.hypot(o.vx, o.vy)), c.pulled ? 1 : 0, Math.round((((c.s - ((TR.drsZones || [])[0] || { s0: 0 }).s0) % TOTAL) + TOTAL) % TOTAL)]); c._pmin = c._plat = c._pg0 = null; } if (o && o.D < c.D - 16) { c.holdT = curvAhead(c.s, 260) > 0.0035 ? 1.6 : 0.8; c.holdOff = c.lat; c.failN = 0; if (c.atkTgt === o.name) c.atkMode = null; } else if (o && !o.pitting && o.mode !== 'stop' && raceT > 12) noteFail(c, o); c.passId = null; c.dive = false; c.passCool = o && o.D < c.D - 16 ? 0 : 1.2; }      // just completed a pass: hold the line through the next corner rather than chopping across the car just passed      // not alongside by the braking zone: give it up and tuck in behind, as a real driver would
      else {
        c.passT += dt; off = c.passOff; pass = true; c.diveClear = Math.abs(o.lat - c.lat) >= 14;
        const ovl = Math.abs(o.D - c.D) < 22 && Math.abs(o.lat - c.lat) > 8;      // side by side
        if (ovl && c.passT > 1.2) { const lim = twAt(c.s) - 11, sd = c.lat >= o.lat ? 1 : -1; c.passOff = clamp(o.lat + sd * 21, -lim, lim); if (c.bzC && !c._twIn) { c._twIn = true; c.twN = (c.twN || 0) + 1; } else if (!c.bzC) c._twIn = false; }      // still alongside after the first corner: hold your side of the other car into the next one, inside one corner, outside the next if (window.__pd) { c._pmin = Math.min(c._pmin == null ? 1e9 : c._pmin, o.D - c.D); c._plat = Math.max(c._plat || 0, Math.abs(o.lat - c.lat)); c._pg0 = c._pg0 == null ? o.D - c.D : c._pg0; }
        if (ovl && c.passT > 1.2) off = c.passOff;
        else if (c.switchback && (c.bz || curvAhead(c.s, 60) > 0.0035)) off = off0;      // through the corner on the racing line, behind and to the outside of the defender
        else if (!c.dive) {      // a straight-line move holds a side relative to the car being passed, not a fixed spot on the track: the car ahead drifts across as it follows the racing line
          const lim = twAt(c.s) - 11; let t = clamp(o.lat + c.passSide * 24, -lim, lim);
          if (Math.abs(t - o.lat) < 18 && o.D - c.D > 14 && !c.switched) { c.switched = true; c.passSide = -c.passSide; t = clamp(o.lat + c.passSide * 24, -lim, lim); }      // squeezed against the edge, or the door shut: switch to the other side, once
          c.passOff = t; off = t;
          if (!c.pulled && o.D - c.D > 62 && (c.dr || 0) > 0.15 && Math.abs(o.lat - c.lat) < 15 && curvAhead(c.s, 150 + 0.9 * Math.hypot(c.vx, c.vy)) < 0.003 && c.passT < 3) off = o.lat;      // the slingshot: stay in the slipstream to close right up, then pull out
          else c.pulled = true;
        }
        if (!c.dive && c.bzC && o.D - c.D <= (Math.abs(o.lat - c.lat) > 8 ? 30 : 12) && Math.abs(o.lat - c.lat) > 8) { c.dive = true; const ins = turnSign(c.s); if ((c.lat - o.lat) * ins < 0) c.passT = Math.max(c.passT, 2.6); }      // alongside at the braking point: brake late and fight for it; from the outside the move gets only a moment longer to stick
      }
    }
    if (c.exitLine) {      // the better-exit line: wide on the way in, a touch off the car ahead, then on the power early
      const o = cars.find((x) => x.name === c.exitLine.tgt);
      if (pass || !o || o.D - c.D > 140 || o.D < c.D - 10 || o.pitting) c.exitLine = null;
      else if (c.D >= c.exitLine.endD) { c.exitBoostT = 2.2; c.exitTgt = o.name; c.exitLine = null; if (window.__exc) window.__exc.boost++; }
      else { off = clamp(off0 - c.exitLine.side * 10, -(twAt(c.s) - 11), twAt(c.s) - 11); spd = Math.min(spd, 0.985); }
    }
    if (!pass && ahead) {
      c.followT = ag < 70 ? (c.followT || 0) + dt : 0;
      if (c.coolT > 0) c.coolT -= dt;
      else if (c.followT > 3 && c.temp > TEMP[c.tyre].hi + 0.02 && !c.passId && raceT > 20) { c.coolT = 3.5 + 2 * Math.random(); c.passCool = Math.max(c.passCool || 0, c.coolT); if (c.player) radio('Tyres are cooked in the dirty air. Dropping back to cool them, then we go again', '#ffb703'); }      // tyres overheating in the wake: drop back for a few seconds, cool them, then attack again
      if (T.follow && ag > 62 && ag < 240) off = ahead.lat;                      // sit in the tow
      else if (!T.follow && raceT > 15 && ag > 36 && ag < 130 && curvAhead(c.s, 150) < 0.003 && Math.abs(ahead.lat - off) < 14) off += (ahead.lat >= 0 ? -1 : 1) * 11 * (c.style >= 0 ? 1 : 0.5);       // stagger out of the leader's wake on the straights
      const reach = (TR.def.hard ? 0.8 : 1) * (1 + 0.3 * grudge(c, ahead)) * (T.follow ? 62 : Math.max(55, T.ov * (1 + 0.35 * c.style) * (trIs(c, 'racer') ? 1.25 : trIs(c, 'brave') ? 1.15 : 1))) * (c.order === 'attack' ? 1.4 : 1) * (c.player ? 1 : aggrMul()) * (1 + 6 * clamp(paceAdv(c, ahead), 0, 0.05));      // a quicker car (more grip, fresher tyres, more power) looks for a way past from further back
      const pounce = ag < 95 && ((ahead.err || 0) > 0.25 || (ahead.lockT || 0) > 0 || (ahead.snapT || 0) > 0) && raceT > 12 && !(ev.sc && ev.sc.active);      // the car ahead has just got it wrong: pounce
      const grA = grudge(c, ahead), A = atkSkill(c) * (1 + 0.3 * grA), adv = paceAdv(c, ahead), braking = curvAhead(c.s, 120 + 0.9 * Math.hypot(c.vx, c.vy)) > 0.0035;      // decide about a second before the corner, so there is time to get to the inside first
      let dive = pounce, bcGo = false; const tgtM = c.atkMode && c.atkTgt === ahead.name ? c.atkMode : null, nb = tgtM ? nearBest(c) : false, hold = tgtM === 'wait' && !nb && !pounce; c.waitGo = tgtM === 'wait' && nb; let surp = false;
      { const vC = Math.hypot(c.vx, c.vy), vA0 = Math.hypot(ahead.vx, ahead.vy), clos = vC - vA0;
        if (!pounce && !hold && !c.exitLine && raceT > 12 && ag > 6 && ag < 50 + 2 * (OVT.bc - 0.4) * 25 && clos > OVT.bcc && ((ahead.axS || 0) < -70 || clos > OVT.bcc + 12) && c.D > (c.bcChkD || -1e9) && !(ev.sc && ev.sc.active) && !lapsApart(ahead, c) && !(T.mate && ahead.player && teamOrd !== 'race')) {      // the car in front brakes early or checks up: you are closing fast, so pull out and go round instead of braking behind it
          c.bcChkD = c.D + 150; bcGo = Math.random() < clamp(OVT.bc + 0.5 * (A - 1) + 6 * Math.max(0, adv) + (c.drs ? 0.2 : 0) + ((c.dr || 0) > 0.3 ? 0.1 : 0) + (c.order === 'attack' ? 0.2 : 0) + 0.12 * c.style, 0.2, 0.92); } }
      if (!dive && !hold && tgtM === 'surprise' && !nb && braking && c.D > (c.diveChkD || -1e9) && ag < 34 + 22 * A && raceT > 12 && !(ev.sc && ev.sc.active)) { c.diveChkD = c.D + 320; dive = surp = true; c.surpT = 3; }      // the surprise: a late lunge at a corner where nobody normally passes
      if (!dive && !hold && !c.exitLine && braking && c.D > (c.diveChkD || -1e9) && ag < 22 + 22 * A && c.followT > 0.25 && !(c.passCool > 0)) {      // one decision per braking zone: a late move up the inside, more likely for a bold driver, a quicker car, or one stuck behind for a while
        c.diveChkD = c.D + 320;
        dive = Math.random() < (c.waitGo ? 1.8 : 1) * (TR.def.hard ? 0.45 : 1) * (1 - clamp(1.5 * c.dmg + 1.2 * (c.wing || 0), 0, 0.7)) * clamp(OVT.dive * (0.08 + 0.3 * (A - 0.8) + 7 * OVT.adv * Math.max(0, adv) + (c.followT > 2 ? 0.12 : 0)) / Math.max(0.6, defSkill(ahead) * (1 + 0.2 * grA)), 0, 0.9);
      }
      if (!dive && !bcGo && !hold && !c.exitLine && braking && ag < 55 && c.followT > 0.5 && raceT > 12 && c.D > (c.exChkD || -1e9) && !lapsApart(ahead, c) && !(T.mate && ahead.player && teamOrd !== 'race') && !(ev.sc && ev.sc.active)) {      // the better exit: give up a little on the way in, take a wider line, and get on the power earlier for the straight
        c.exChkD = c.D + 320; const ex = straightAfter(c.s), tA = tracK(c) - tracK(ahead) + 0.5 * ((ahead.wear || 0) - (c.wear || 0)) + 0.3 * Math.max(-0.1, Math.min(0.1, adv));
        if (ex && ex.st > 550 && tA > 0.012 && Math.random() < clamp(0.35 + 5 * tA + 0.1 * (A - 1), 0.2, 0.75)) { c.exitLine = { endD: c.D + ex.s1 + 25, tgt: ahead.name, side: turnSign(c.s) }; if (window.__exc) window.__exc.line++; }
      }
      const exitGo = c.exitBoostT > 0 && c.exitTgt === ahead.name;
      if (!hold && !(c.exitLine && !pounce) && (bcGo || (!lapsApart(ahead, c) && (pounce ? ag < 95 : true) && ag < Math.max(reach, pounce ? 95 : 0, 56 + 0.14 * Math.hypot(ahead.vx, ahead.vy), c.drs || (c.dr || 0) > 0.3 ? 125 : 0) && raceT > 12 && (pounce || !(c.passCool > 0)) && !(ev.sc && ev.sc.active) && !(T.mate && ahead.player && teamOrd !== 'race') && (dive || exitGo || c.drs || c.dr > 0.3 || (c.followT > 0.8 && adv > 0.008)) && (dive || exitGo || curvAhead(c.s, 150 + (c.drs ? 0.9 : 2.2) * Math.hypot(c.vx, c.vy)) < 0.003 || (c.followT > 0.8 && adv > 0.008 && curvAhead(c.s, 130) < 0.003))))) {      // a quicker car commits sooner: after under a second stuck behind, with under 1% in hand      // a straight-line move only with straight enough ahead to finish it      // straight, or stuck behind it for a while: go for it, even in a corner
        c.passId = ahead.name; c.passT = 0; c.dive = dive; c.switched = false; c.swUsed = false; c.switchback = false; c.pulled = false; c.passSide = ahead.lat > 0 ? -1 : 1; c.passWhy = bcGo ? 'brake' : pounce ? 'pounce' : surp ? 'surprise' : dive ? 'dive' : exitGo ? 'exit' : c.drs ? 'drs' : (c.dr || 0) > 0.3 ? 'tow' : 'stuck'; if (c.waitGo) c.patient = true; if (window.__exc && exitGo) window.__exc.start++; if (window.__ps) window.__ps.push(dive ? 'startDive' : 'start');
        if (dive) { const ins = (pounce && (ahead.err || 0) > 0 ? -(ahead.errSide || turnSign(c.s)) : turnSign(c.s)) * (twAt(c.s + 150) - 11); c.passOff = clamp(Math.abs(ahead.lat - ins) > 18 ? ins : -ins, -(twAt(c.s + 150) - 11), twAt(c.s + 150) - 11); if (Math.random() < 0.12) { c.err = 0.9; c.errSide = Math.random() < 0.5 ? 1 : -1; } }
        else c.passOff = clamp(ahead.lat + (ahead.lat > 0 ? -1 : 1) * 24, -(twAt(c.s) - 11), twAt(c.s) - 11);
        if (bcGo) { c.passT = Math.max(c.passT, 0); c.bcMove = raceT; const ins = turnSign(c.s + 120); c.bcOut = (c.passOff - ahead.lat) * ins < 0; }      // round the outside if the car in front sits on the inside
        off = c.passOff; pass = true;
      } else {
        if (raceT < 5 && ag < 70) cap = Math.hypot(ahead.vx, ahead.vy) * 0.98 + 25;      // the start: no one dives for a gap before the field has spread out
        if (raceT < 15) { /* the run to turn one: everyone is flat out in the slipstream, nobody hangs back */ }
        else if (ag < 38 && Math.hypot(c.vx, c.vy) > Math.hypot(ahead.vx, ahead.vy) - 3) spd = paceAdv(c, ahead) > 0.008 || c.drs ? 0.9 : 0.8;      // only when closing on it: a car that has just been passed is pulling away, nothing to back off from
        else if (ag < 60 && (c.style < 0 || (c.style === 0 && T.yield))) spd = 0.92;
        { const vA = Math.hypot(ahead.vx, ahead.vy), lb = Math.max(clamp(-(ahead.axS || 0) / 150, 0, 1), curvAhead(c.s, 220) > 0.0035 ? 0.6 : 0), k1 = clamp((raceT - 15 * WXK) / (10 * WXK), 0, 1), gS = OVT.t1g + (26 - OVT.t1g) * k1 + 0.1 * vA + lb * (OVT.t1b + (OVT.lbk - OVT.t1b) * k1) * vA * vA / 280;      // the run to turn one: nose to tail, easing to normal gaps (not all at once)      // the run to turn one: the field arrives nose to tail, as close as later in the race      // both cars brake at much the same rate, and the follower brakes with the car in front, so only a small extra margin is needed for a corner ahead       // the gap grows when the car in front is braking or a corner is coming: it has to shed its speed in the same room
          const L0 = raceT < 7;       // the standing start: the rows launch one after another, but the back of the grid must not wait for the cars in front to be well clear
          const gg = L0 ? 16 + 0.14 * vA : gS * (paceAdv(c, ahead) > 0.01 ? 0.8 : 1) * (c.coolT > 0 ? 2.2 : 1), up = L0 ? 1.04 * vA + 34 : 1.04 * vA + 8;
          if (ag < gg + 90) { cap = clamp(vA + 1.8 * (ag - gg), (ag < 0.7 * gg ? 0.5 : 0.85) * vA, up); if (vA > Math.hypot(c.vx, c.vy) + 4 && raceT > 8) cap = Math.max(cap, Math.min(vA, Math.hypot(c.vx, c.vy) - 2)); capA = Math.max(0, -(ahead.axS || 0)); } }      // a faster car pulling away (one that has just passed us): no need to brake, the gap opens by itself      // capA: how hard the car in front is braking, so the follower can brake with it instead of reacting late           // keep a gap to the car in front: match its speed, and slow down a little if it closes up while it brakes
      }
    } else if (!ahead) c.followT = 0;
    if (pass) {      // even mid-pass, a car still directly in our path must not be driven into: until the move gets out of its wake, match its speed
      let la = null, lg = 1e9; for (const o of cars) { if (o === c || o.pitting || o.mode === 'stop') continue; const g = trkGap(o, c); if (g > 0 && g < lg && Math.abs(o.lat - c.lat) < 15) { lg = g; la = o; } }
      if (la && lg < 160) { const vA = Math.hypot(la.vx, la.vy), lb = Math.max(clamp(-(la.axS || 0) / 150, 0, 1), curvAhead(c.s, 150 + 0.9 * Math.hypot(c.vx, c.vy)) > 0.0035 ? 0.6 : 0), gg = c.dive ? 30 + 0.05 * vA : (lb > 0.05 ? 24 + 0.1 * vA : 18 + 0.035 * vA) + lb * 0.08 * vA * vA / 280; if (lg < gg + 90) { cap = clamp(vA + 1.8 * (lg - gg), 0.5 * vA, 1.04 * vA + 10); capA = Math.max(0, -(la.axS || 0)); } }
    }
    c.side = 0;
    if (raceT > 12 && !window.__det && c.bzC && c.D > (c.wideChkD || -1e9) && !(ev.sc && ev.sc.active) && state === 'race' && !qualiRun) {      // side by side into a corner: someone may run wide
      const o = cars.find((x) => x !== c && (x.passId === c.name || c.passId === x.name) && !x.pitting && x.mode === 'track' && Math.abs(trkGap(x, c)) < 22 && Math.abs(x.lat - c.lat) > 7 && Math.abs(x.lat - c.lat) < 34);      // only in a real fight: one of them is attacking the other
      if (o) { c.wideChkD = c.D + 260; const ins = turnSign(c.s + 80), outside = (c.lat - o.lat) * ins < 0;
        const p = OVT.wide * (outside ? 1.6 : 0.7) * (1 + 0.5 * c.style) * (c.dive && c.passId === o.name ? 1.4 : 1) * (1 + 1.2 * Math.max(0, c.wear - 0.35)) * (trIs(c, 'hothead') ? 1.5 : trIs(c, 'brave') ? 1.25 : trIs(c, 'cool') ? 0.6 : trIs(c, 'smooth') ? 0.7 : 1) * (c.player ? clamp(1 + 0.12 * (3 - (c.drv.cons || 3)), 0.6, 1.4) : 1.25 - 0.4 * ((T.lineSkill || 0.85) - 0.6));
        if (Math.random() < p) { c.err = 0.55 + Math.random() * 0.35; c.errSide = -ins; c.errK = 0.88; c.fightWide = raceT; c.fwN = (c.fwN || 0) + 1; tevent('mistake', (outside ? 'ran wide round the outside of ' : 'ran wide fighting ') + o.name, c); } } }
    if (raceT > 8) for (const o of cars) {            // racing room: once two cars overlap, each leaves the other a car's width, so they go round side by side instead of turning into each other
      if (o === c || o.pitting || o.mode === 'stop' || o.finished) continue;
      const g = trkGap(o, c), dl = o.lat - c.lat;
      if (Math.abs(g) < (OVT.room || 30) && Math.abs(dl) > 7 && Math.abs(dl) < 36) { off = dl > 0 ? Math.min(off, o.lat - 19) : Math.max(off, o.lat + 19); c.side = dl > 0 ? 1 : -1; }      // from the moment a front wing reaches the other car's rear wheels, not just once the cars are fully side by side
      else if (Math.abs(g) < 30 && Math.abs(dl) <= 7) { off = c.lat + (dl > 0 ? -1 : 1) * 16; }
    }
    // defending by the rules: one move to cover the inside before the braking zone, never a move under braking, never squeezing a car that is already alongside, then back to the racing line after the corner.
    // Covering the inside costs the defender its own line through the corner, so a faster car can switch back and pass on the exit.
    if (c.defT > 0) c.defT -= dt;
    if (!pass && behind && raceT > 10 && !(ev.sc && ev.sc.active) && c.defT <= 0 && c.defCool <= 0 && !c.bz && !(c.D < (c.defUntilD || -1e9))) {
      const defender = T.block || trIs(c, 'defender') || c.order === 'defend', vC = Math.hypot(c.vx, c.vy), vB = Math.hypot(behind.vx, behind.vy), gapT = bg / Math.max(120, vB);
      const threat = !lapsApart(behind, c) && gapT < (defender ? 0.8 : 0.5) && (behind.drs || behind.passId === c.name || vB > vC + 3 || (behind.dr || 0) > 0.3);
      const look = Math.max(0, 0.9 * vC - 200), cornerNext = curvAhead(c.s + look, 220) > 0.0035;
      if (threat && cornerNext && vC > 150 && !(behind.surpT > 0 && Math.random() < 0.6) && curvAhead(c.s, 90) < 0.002 && Math.random() < 1 - clamp(1.6 * c.dmg + 1.4 * (c.wing || 0), 0, 0.7) && (defender || Math.random() < clamp(0.3 * defSkill(c) * (1 + 0.5 * grudge(c, behind)) + 0.2 * c.style + (T.yield ? -0.1 : 0.1), 0.05, 0.9))) {
        const side = turnSign(c.s + look), want = side * (twAt(c.s + look) - 18), along = behind.D > c.D - 22 && (behind.lat - c.lat) * (want - c.lat) > 0;
        if (!along) { c.defT = 1.2 + Math.min(1.2, look / Math.max(vC, 100)); c.defSide = side; c.defCool = defender ? 5 : 8; c.defUntilD = c.D + look + 220 + 0.8 * vC; if (window.__ps) window.__ps.push('defend'); }      // one move only: no second move before this corner is done
        else c.defCool = 1.5;      // the attacker already has a wheel alongside on that side: leave it a car's width
      } else if (threat) c.defCool = 0.5;
    }
    let lapper = null, lg = 1e9;
    if (!c.finished && raceT > 10 && !(ev.sc && ev.sc.active)) for (const o of cars) { if (o === c || o.pitting || o.mode !== 'track' || o.finished || o.D < c.D + TOTAL * 0.5) continue; const g = -trkGap(o, c); if (g > 0 && g < lg) { lg = g; lapper = o; } }      // a car a lap (or more) up, closing in from behind
    if (lapper && lg < 1.3 * Math.max(120, Math.hypot(lapper.vx, lapper.vy))) { if (!(c.blueT > 0)) c.blueN = (c.blueN || 0) + 1; c.blueT = 2.5; c.blueSide = lapper.lat >= c.lat ? -1 : 1; c.blueBy = lapper.name; c.defT = 0; if (c.passId === lapper.name) c.passId = null; if (c.player && raceT - (c.blueSaid || -99) > 25) { c.blueSaid = raceT; radio('Blue flags: ' + lapper.name + ' is lapping us. Let them through', '#4895ef'); } }
    else if (T.mate && teamOrd === 'swap' && behind && behind.player && bg < Math.max(120, Math.hypot(behind.vx, behind.vy)) && !c.finished) { c.blueT = 2.5; c.blueSide = behind.lat >= 0 ? -1 : 1; }      // team orders: let your number one through      // blue flags: a car a lap ahead is coming through
    if (c.giveBack) {      // giving back a place gained off the track: lift and let the car by
      const v = cars.find((x) => x.name === c.giveBack);
      if (!v || v.pitting || v.finished || v.mode !== 'track' || v.D > c.D + 8) { if (v && v.D > c.D + 8) tevent('track limits', 'gave the place back to ' + v.name, c); c.giveBack = null; }
      else if (raceT - c.giveBackT > 8) { penalize(c, 5, 'kept a place gained off the track'); c.giveBack = null; }
      else { spd = Math.min(spd, 0.86); c.passCool = Math.max(c.passCool || 0, 1.5); c.passId = null; pass = false; }
    }
    if (c.holdT > 0) { c.holdT -= dt; if (!pass) off = c.holdOff; }
    if (c.rejoinT > 0) { c.rejoinT -= dt; off = -(twAt(c.s) - 12); pass = false; c.passId = null; }      // just out of the pits: stay on the pit-exit line until up to speed, as the white line requires
    if (c.blueT > 0) { c.blueT -= dt; if (!pass || c.passId === c.blueBy) { pass = false; off = c.blueSide * (twAt(c.s) - 13); spd = Math.min(spd, curvAhead(c.s, 120) > 0.003 ? 0.9 : 0.94); } c.defT = 0; }      // move off the line and lift, more in the corners where the faster car needs the line      // move aside and lift a little to let it by
    if (c.defT > 0 && !pass) off = c.defSide * (twAt(c.s + 60) - 18);           // hold the covering line: no second move
    c._ag = ahead ? ag : 1e9;
    { const vC = Math.hypot(c.vx, c.vy); c.press = behind && !behind.pitting && !lapsApart(behind, c) && raceT > 10 ? clamp(1 - bg / Math.max(60, 0.5 * Math.max(120, vC)), 0, 1) : 0; c.pressAcc = c.press > 0.25 ? Math.min(25, (c.pressAcc || 0) + dt * c.press) : (c.pressAcc || 0) * Math.max(0, 1 - 0.5 * dt); }      // pressure: a car within half a second behind, and how long it has been there
    const mrate = (1 + 1.5 * (c.press || 0)) * (T.mistakes ? 0.07 : c.player ? 0.006 * (10 - c.drv.cons) : 0.004 * (1 + 0.5 * c.style) * (1.15 - (T.lineSkill || 0.85))) * (trIs(c, 'cool') ? 0.5 : trIs(c, 'hothead') ? 1.4 : 1) * (1 + 1.4 * Math.max(0, (c.wet || 0) - 0.5) * (c.tyre === 'W' ? 0.6 : c.tyre === 'I' ? 0.8 : 1) * (trIs(c, 'wet') ? 0.6 : trIs(c, 'wetfear') ? 1.6 : 1));      // heavy rain catches drivers out       // a more consistent driver makes fewer mistakes
    if (c.err > 0) { c.err -= dt; off += c.errSide * 26; spd *= c.errK || 0.86; if (c.err <= 0) c.errK = 0; }      // a mistake: off the line and down on speed for a moment
    else if (mrate > 0 && !window.__det && Math.random() < mrate * dt) { c.err = 0.9; c.errSide = Math.random() < .5 ? 1 : -1; c.errK = 0.86; }
    { const dn = debrisNear(c, 260); if (dn && state === 'race') { spd = Math.min(spd, 0.94); if (Math.abs(dn.d.lat - c.lat) < 22) off = dn.d.lat + (dn.d.lat > 0 ? -1 : 1) * 24; if (dn.g < 200) { c.passCool = Math.max(c.passCool || 0, 1.2); if (c.passId) { c.passId = null; pass = false; } } } }      // debris: yellow flags, so steer round it, lift and hold position
    for (const y of yellows) {          // slow car on the track: lift and steer around it
      const g = y.D - c.D;
      if (y !== c && g > 0 && g < 260) { spd = Math.min(spd, 0.55); if (Math.abs(y.lat - c.lat) < 24) off = y.lat + (y.lat > 0 ? -1 : 1) * 28; }
    }
    if (c.callPit && !c.finished && entryDist(c) < 300) off = -(TW - 11);       // pit side of the track
    if (raceT < 8 + 10 * WXK && !c.callPit) { const k = clamp((raceT - 8) / (10 * WXK), 0, 1); off = c.base * (1 - k) + off * k; }      // the start: hold the grid file, then spread onto the line gradually
    if (!c.callPit) { const r0 = ((c.s - (TR.entryS - 80)) % TOTAL + TOTAL) % TOTAL, r1 = ((c.s - (TR.exitS - TR.rl * 1.1 - 60)) % TOTAL + TOTAL) % TOTAL; if (TR.early ? r0 < 150 || r1 < TR.rl * 1.1 + 140 : r0 < TR.rl * 1.05 + 80 || (r0 > TR.rl + 520 && r0 < 2 * TR.rl * 1.05 + 600)) off = Math.max(off, -(TW - 28)); }      // keep clear of the pit entry and exit mouths unless coming in (the lane itself is behind the white line)      // keep clear of the pit road mouths unless coming in
    // Racing room has the last word: whatever line the driver wanted (a covering move, a held line, a blue flag, a mistake), it may not take a car's width away
    // from a car that is already alongside. A driver weighs the damage risk too: with a damaged car or a broken wing they back out of a side-by-side fight.
    let roomLo = -1e9, roomHi = 1e9;
    if (raceT > 5 && state === 'race' && !qualiRun && !c.callPit) for (const o of cars) {
      if (o === c || o.pitting || o.mode !== 'track' || o.finished) continue;
      const g = trkGap(o, c), dl = o.lat - c.lat, rv = Math.hypot(c.vx, c.vy) - Math.hypot(o.vx, o.vy);
      const near = Math.abs(g) < 22 || (g > 0 && g < 22 + clamp(0.35 * rv, 0, 16)) || (g < 0 && -g < 22 + clamp(-0.35 * rv, 0, 16));      // alongside, or about to be: a car closing fast is given room before it arrives
      if (near && Math.abs(dl) > 6 && Math.abs(dl) < 34) {
        if (dl > 0) roomHi = Math.min(roomHi, o.lat - 20); else roomLo = Math.max(roomLo, o.lat + 20);
        if (c.defT > 0 && (o.lat - c.lat) * c.defSide > 0) { c.defT = 0; c.defCool = Math.max(c.defCool || 0, 1.5); }      // the attacker got alongside on the side being covered: abandon the move
        off = dl > 0 ? Math.min(off, o.lat - 20) : Math.max(off, o.lat + 20);
        const risk = clamp(1.5 * c.dmg + 1.2 * (c.wing || 0) + 0.6 * Math.max(0, c.wear - 0.5) + (trIs(c, 'cool') || trIs(c, 'smooth') ? 0.15 : 0) - (trIs(c, 'hothead') || trIs(c, 'brave') ? 0.15 : 0) + (c.order === 'defend' ? -0.1 : 0), 0, 1);
        if (g > -4 && g < 14 && risk > 0.25 && c.passId !== o.name && Math.random() < risk * 3 * dt) { c.backOffT = 1.2; c.backOff = o.name; if (c.player) radio('Backing out of that one: the car is damaged, not worth the risk', '#ffb703'); }      // the other car is level or ahead: concede rather than risk more damage
      }
    }
    if ((c.spray || 0) > 0.25 && !pass) { spd = Math.min(spd, 1 - 0.045 * c.spray); if (c.spray > 0.5) c.passCool = Math.max(c.passCool || 0, 0.4); }
    if ((c.bT || 0) > 0.8 && ahead && ag < 70 && !pass && !c.player) { spd = Math.min(spd, 0.96); c.passCool = Math.max(c.passCool || 0, 1); }      // brakes too hot: drop out of the dirty air for a moment
    if (c.backOffT > 0) { c.backOffT -= dt; spd = Math.min(spd, 0.93); if (c.passId === c.backOff) { c.passId = null; pass = false; } }
    const lim = twAt(c.s) - Math.min(11, LINEP.wm);
    return { off: clamp(off, -lim, lim), base: off0, spd, cap, capA, fast: pass ? 1.03 : 1, roomLo, roomHi };
  }
  // how likely a driver is to get a braking zone or a corner exit wrong: pressure from behind, a late dive, cold or worn tyres, rain, an aggressive style or temperament
  // racecraft: how readily a driver attacks, how well they defend, and how much quicker a car is than the one ahead right now (tyres, wear, temperature, raw pace)
  const OVT = Object.assign({ drs: 1.5, err: 1.8, dive: 2.6, adv: 3, def: 2, bc: 0.65, bcc: 9, wide: 0.1, t1g: 20, t1b: 0.04, lbk: 0.1, sF: 0.05, sW: 0.12, bh: 1.4, blis: 0.5, ers: 1, ersD: 0.3, ersH: 0.004, ersB: 0.03, vsc: 0.4 }, window.__ovt || {});      // bc: how readily a closing car goes round one that brakes early; bcc: how much quicker it must be closing (px/s)      // overtaking tuning: DRS strength, mistake rate, appetite for dives, weight of a pace advantage, cost of defending
  const trkGap = (o, c) => { let g = o.D - c.D; g -= TOTAL * Math.round(g / TOTAL); return g; };      // the gap on the track itself, whatever lap each car is on
  const lapsApart = (o, c) => Math.abs(o.D - c.D) > TOTAL * 0.5;
  // The battery (ERS), as in real F1: a car harvests energy under braking (and a little all the time) and can deploy a boost on the straights.
  // Attackers use it when they are within a second; a defender spends it to hold a car off, which leaves it flat and exposed on the next straight.
  function ersStep(c, dt, inp) {
    if (c.ers == null) c.ers = 1;
    if (qualiRun || state !== 'race' || c.mode !== 'track' || c.finished) { c.boost = false; if (qualiRun) c.ers = 1; return; }
    if (ev.sc && ev.sc.active) { c.boost = false; c.ers = Math.min(1, c.ers + 0.05 * dt); return; }
    const brk = inp && inp.brk > 0.2, thr = inp ? inp.thr : 0;
    if (c.boost) { c.ers -= OVT.ersD * dt; if (c.ers <= 0) { c.ers = 0; c.boost = false; c.ersFlatT = raceT; c.flatN = (c.flatN || 0) + 1; if (c.player && c.D > TOTAL && raceT - (c.ersRadioT || -99) > 90) { c.ersRadioT = raceT; radio(raceT - (c.ersDefT || -99) < 3 ? 'Battery is flat from defending. It charges under braking, so expect an attack on the next straight' : 'Battery is flat. It charges under braking', '#3ddc97'); } } c.boostT = (c.boostT || 0) + dt; }
    else c.ers = Math.min(1, c.ers + (OVT.ersH + (brk ? OVT.ersB : 0)) * dt);
    c.ersChk = (c.ersChk || 0) - dt; if (c.ersChk > 0 && !(c.boost && (brk || thr < 0.6))) return;
    c.ersChk = 0.2;
    const sp = Math.hypot(c.vx, c.vy);
    if (brk || thr < 0.8 || sp < 120 || raceT < 6 || c.dmg > 0.6) { c.boost = false; return; }
    let ah = null, bh = null;
    let ag = 1e9, bg = 1e9;
    for (const o of cars) { if (o === c || o.finished || o.mode !== 'track') continue; const d = trkGap(o, c); if (d > 0 && d < 330 && d < ag) { ag = d; ah = o; } if (d < 0 && d > -200 && -d < bg && !lapsApart(o, c)) { bg = -d; bh = o; } }      // the car ahead on the track, a backmarker too (the boost helps get past it); a car a lap up behind is let through, not defended against
    const sec = (o) => (o === ah ? ag : o === bh ? bg : Math.abs(trkGap(o, c))) / Math.max(150, sp), mine = (x) => !!(x && (x.player || (x.T && x.T.mate))), mate = (o) => mine(c) && mine(o);
    let want = false;
    if (ah && c.ers > (c.boost ? 0.02 : 0.25)) {      // once flat, it waits for a useful charge before it boosts again
      const lap1 = c.D < TOTAL, reach = lap1 ? (c.passId === ah.name ? 0.3 : 0) : (c.order === 'attack' || c.waitGo ? 0.3 : 0) + (c.passId === ah.name || c.drs ? 1.0 : c.ers > 0.5 ? 0.7 : 0.45);      // save it for a real attack: from far back only with energy to spare; on the opening lap the whole field is close, so only in a real fight
      const holdMate = mate(ah) && teamOrd !== 'race';
      const lapping = lapsApart(ah, c) && ah.D < c.D;
      if ((sec(ah) < reach || (lapping && sec(ah) < 0.7 && c.ers > 0.3)) && !holdMate && !(c.atkMode === 'wait' && !c.waitGo) && !(c.order === 'defend' && c.ers < 0.5) && !(c.blueT > 0)) want = true;
    }
    if (!want && bh && c.ers > (c.boost ? 0.02 : 0.15) && sec(bh) < (c.D < TOTAL ? 0.3 : 0.55) && (bh.boost || bh.drs || bh.passId === c.name) && !(mate(bh) && teamOrd !== 'race')) { want = true; c.ersDefT = raceT; }
    if (want && !c.boost) c.boostN = (c.boostN || 0) + 1;
    c.boost = want;
  }
  // Brake temperature (0..1, about 300-1100 C) and wear: heavy braking heats them, airflow cools them, less so behind another car.
  // Too hot and they fade and lock up more; worn and hot, they can fail.
  const brakeFade = (c) => clamp(1 - 2 * Math.max(0, (c.bT || 0) - 0.8), 0.72, 1);
  const brakeC = (c) => Math.round(300 + 800 * (c.bT == null ? 0.3 : c.bT));
  function brakeStep(c, dt, brk, sp) {
    if (c.bT == null) { c.bT = 0.3; c.bW = 0; }
    const heat = brk * (sp / 300) * (sp / 300) * OVT.bh * (TR.def.brakeK || 1), cool = ((c.bT - 0.25) * (0.05 + 0.22 * sp / 300)) * (1 - 0.75 * (c.dirty || 0)) * (1 + 0.06 * REG.chassis * (c.up.chassis || 0));
    c.bT = clamp(c.bT + (heat - cool) * dt, 0.2, 1.05);
    if (brk > 0.2) c.bW = Math.min(1, (c.bW || 0) + brk * dt * 0.0009 * (1 + 4 * Math.max(0, c.bT - 0.8)));
    if (c.bT > 0.9 && c.bW > 0.9 && !c.retired && state === 'race' && !qualiRun && Math.random() < 0.02 * dt) retireCar(c, 'brake failure');
    if (c.player && c.bT > 0.82 && raceT - (c.brkRadioT || -99) > 60 && state === 'race' && !qualiRun) { c.brkRadioT = raceT; radio('Brakes are overheating, ' + brakeC(c) + ' C. Get out of the dirty air for a bit', '#ef476f'); }
  }
  const brakeK = (c) => 1 + 0.025 * REG.chassis * (c.up.chassis || 0);      // better brakes from the chassis & brakes upgrade
  function bestPassS() {      // the best place on the lap to pass: the braking zone at the end of the longest DRS zone (or the longest straight)
    if (TR.bestS != null) return TR.bestS;
    const z = (TR.drsZones || []).slice().sort((a, b) => b.len - a.len)[0];
    if (z) return (TR.bestS = (z.s0 + z.len) % TOTAL);
    let run = 0, best = 0, bs = 0; for (let i = 0; i < 2 * TR.N; i++) { run = TR.pts[i % TR.N].lk < 0.0015 ? run + 1 : 0; if (run > best) { best = run; bs = TR.pts[i % TR.N].s; } }
    return (TR.bestS = bs);
  }
  const nearBest = (c) => { const rel = (((bestPassS() - c.s) % TOTAL) + TOTAL) % TOTAL, v = Math.hypot(c.vx, c.vy); return rel < 0.9 * v + 260 || rel > TOTAL - 160; };
  function straightAfter(s0) {      // the corner just ahead, and how long the straight is after it (in px)
    let d = 0; while (d < 520 && curvAhead(s0 + d, 40) < 0.0035) d += 10; if (d >= 520) return null;
    while (d < 1100 && curvAhead(s0 + d, 40) >= 0.0025) d += 10; const d1 = d;
    while (d < d1 + 1600 && curvAhead(s0 + d, 40) < 0.0025) d += 20;
    return { s1: d1, st: d - d1 };
  }
  function noteFail(c, o) {      // a move that did not stick: after two on the same lap, either bide your time for the best spot, or try something they will not expect
    const lap = Math.floor(c.D / TOTAL); if (c.failLap !== lap) { c.failLap = lap; c.failN = 0; } c.failN++;
    if (c.failN < 2 || c.atkMode) return;
    const pat = trIs(c, 'smooth') || trIs(c, 'cool') || trIs(c, 'tyres') ? 0.7 : trIs(c, 'brave') || trIs(c, 'hothead') || trIs(c, 'racer') ? 0.25 : 0.5;
    c.atkMode = Math.random() < pat ? 'wait' : 'surprise'; c.atkTgt = o.name; c.atkModeD = c.D + 1.15 * TOTAL; c.failN = 0;
    if (state === 'race' && !qualiRun && (c.player || o.player || (c.T && c.T.mate) || (o.T && o.T.mate))) feedAdd((c.player ? 'Your driver' : c.name) + (c.atkMode === 'wait' ? ' backs off ' + (o.player ? 'you' : o.name) + ' and waits for the best place to pass' : ' is lining up a surprise move on ' + (o.player ? 'you' : o.name)), 'ps', c.player || o.player);
  }
  const lateBrake = (c) => (c.surpT > 0 ? 1.05 : 1) * (trIs(c, 'brave') ? 1.06 : trIs(c, 'racer') ? 1.03 : trIs(c, 'hothead') ? 1.02 : trIs(c, 'smooth') ? 0.98 : trIs(c, 'cool') ? 0.99 : 1) * (c.player ? 1 + 0.012 * ((c.drv.pace || 3) - 3) : 1);      // how late a driver dares to brake
  const balS = (c) => Math.max(-0.06, Math.min(0.06, 0.012 * (((c.up && c.up.aero) || 0) - ((c.up && c.up.tyres) || 0))));      // balance: an aero-heavy car is stronger in fast corners, a mechanical-grip car in slow ones
  const balAt = (sb, v) => 1 + sb * ((v / 300) * (v / 300) - 0.32);
  const tracK = (c) => 1 + 0.03 * REG.tyre * (c.up.tyres || 0) + (trIs(c, 'smooth') ? 0.03 : trIs(c, 'tyres') ? 0.02 : trIs(c, 'hothead') ? -0.03 : 0) + (c.player ? 0.015 * ((c.drv.care || 3) - 3) : 0);      // traction out of slow corners: suspension upgrade and a smooth right foot
  const atkSkill = (c) => (trIs(c, 'timid') ? 0.8 : 1) * (trIs(c, 'racer') ? 1.3 : trIs(c, 'brave') ? 1.25 : trIs(c, 'hothead') ? 1.15 : trIs(c, 'late') ? 1.1 : trIs(c, 'smooth') ? 0.85 : trIs(c, 'cool') ? 0.95 : 1) * (c.T.yield ? 0.85 : 1) * (1 + 0.15 * c.style) * (c.order === 'attack' ? 1.3 : 1) * (c.player ? 1 + 0.06 * ((c.drv.pace || 3) - 3) : aggrMul());
  const defSkill = (c) => (trIs(c, 'timid') ? 0.85 : 1) * (trIs(c, 'defender') ? 1.35 : c.T.block ? 1.25 : trIs(c, 'cool') ? 1.1 : trIs(c, 'hothead') ? 0.9 : 1) * (c.T.mistakes ? 0.85 : 1) * (c.order === 'defend' ? 1.3 : 1);
  const paceAdv = (c, o) => gripOf(c) / Math.max(0.1, gripOf(o)) * (c.pace * c.paceMul) / (o.pace * o.paceMul) - 1;
  const turnDir = (s0) => { const a = TR.pts[Math.floor((((s0 % TOTAL) + TOTAL) % TOTAL) / TR.ds) % TR.N], b = TR.pts[Math.floor((((s0 + 220) % TOTAL + TOTAL) % TOTAL) / TR.ds) % TR.N]; return a.tx * b.ty - a.ty * b.tx > 0 ? 1 : -1; };
  // a track-limits strike at track position s0: three warnings, then 5 s each time. From two strikes on, the driver backs off a little at the corners where they were caught
  function tlStrike(c, s0) {
    if (raceT - (c.fightWide || -99) < 3) return;      // pushed wide in a fight: no strike
    c.tlN = (c.tlN || 0) + 1; (c.tlZones = c.tlZones || []).push(((s0 % TOTAL) + TOTAL) % TOTAL);
    if (c.tlN <= 3) { tevent('track limits', 'track limits warning ' + c.tlN + ' of 3', c); if (c.player) radio(c.tlN === 1 ? 'Track limits, that is warning one. Keep it inside the white lines' : c.tlN === 2 ? 'Second track limits warning. Backing off a touch at that corner' : 'Last warning for track limits. One more and it is a penalty', '#ffb703'); }
    else { penalize(c, 5, 'track limits'); if (c.player) toast('TRACK LIMITS  ·  +5 s penalty', '#ef476f'); }
  }
  const tlCaution = (c, s0) => { if ((c.tlN || 0) < 2 || !c.tlZones) return false; const s = ((s0 % TOTAL) + TOTAL) % TOTAL; for (const z of c.tlZones) { let d = s - z; d -= TOTAL * Math.round(d / TOTAL); if (d > -260 && d < 80) return true; } return false; };      // near a corner where this driver has been caught
  // how often a driver runs over the white line on a corner exit: aggressive driving and attack orders push it up, a cool head or a smooth style bring it down
  // ---------- Rivalries: drivers remember contact and wheel-to-wheel fights, and race each other harder ----------
  const GRUDGE = new Map(), GR_SAID = new Set();
  const grKey = (a, b) => a.name < b.name ? a.name + '|' + b.name : b.name + '|' + a.name;
  const grudge = (a, b) => (a && b && GRUDGE.get(grKey(a, b))) || 0;
  function addGrudge(a, b, x, why) {
    if (!a || !b || a === b || qualiRun || state !== 'race' || cars.length < 2 || !cars.includes(a) || !cars.includes(b)) return;
    const k = grKey(a, b), g0 = GRUDGE.get(k) || 0, g = Math.min(1, g0 + x); GRUDGE.set(k, g);
    if (seasonOn && season && (a.player || b.player) && !(a.T && a.T.mate) && !(b.T && b.T.mate)) { const o = a.player ? b : a, R = season.rivals || (season.rivals = {}), r = R[o.name] || (R[o.name] = { inc: 0, ahead: 0, behind: 0, last: '' }); if (why === 'contact' || why === 'giveback') { r.inc++; r.last = TR.def.name; } }
    if (g0 < 0.5 && g >= 0.5 && !GR_SAID.has(k)) { GR_SAID.add(k); const mine = a.player || b.player; feedAdd((a.player ? 'You' : a.name) + ' and ' + b.name + ': this is getting personal', 'err', mine); if (mine) { RAD.last = 0; radio((a.player ? b : a).name + ' will not give you an inch now. Expect a hard fight', '#ef476f'); } }
  }
  const HARDDRS = () => (TR && TR.def.hard ? 0.5 : 1);      // the three tight circuits: a weaker DRS effect, fewer dives, a shorter reach to attack
  const tlRisk = (c) => (c.style > 0 ? 2 : c.style < 0 ? 0.45 : 1) * (c.order === 'attack' ? 1.4 : 1) * (trIs(c, 'erratic') ? 1.5 : 1) * (trIs(c, 'hothead') ? 1.6 : trIs(c, 'brave') ? 1.3 : trIs(c, 'racer') ? 1.2 : trIs(c, 'cool') ? 0.5 : trIs(c, 'smooth') ? 0.6 : trIs(c, 'tyres') ? 0.8 : 1) * (c.T.mistakes ? 1.3 : 1) * (c.player ? clamp(1 + 0.15 * (3 - (c.drv.cons || 3)), 0.6, 1.4) : 1) * (1 + 0.5 * (c.press || 0)) * ((c.tlN || 0) >= 2 ? 0.35 : 1);
  function errChance(c, base) {
    if (window.__forceErrCar) return c.name === window.__forceErrCar && base > 0.005 && base < 0.0065 ? 0 : c.name === window.__forceErrCar && base > 0.0065 ? 1 : 0;
    if (window.__forceErr) return window.__forceErr === (base > 0.005 ? 'lock' : 'snap') ? 1 : 0;      // debug: force a lock-up or an exit snap everywhere
    if (window.__det || raceT < 3 || (ev.sc && ev.sc.active) || c.finished || cars.length < 2) return 0;      // no mistakes in the solo laps the game simulates behind the scenes
    const tk = TEMP[c.tyre] || TEMP.M; let p = base * OVT.err * (1 + 1.6 * (c.press || 0)) * (1 + 0.22 * (c.pressAcc || 0)) * (1 + 0.35 * c.style) * (c.order === 'attack' ? 1.3 : 1);
    p *= trIs(c, 'erratic') ? 1.6 : 1;
    p *= trIs(c, 'hothead') ? 1.5 : trIs(c, 'brave') ? 1.25 : trIs(c, 'cool') ? 0.6 : trIs(c, 'smooth') ? 0.7 : 1;
    if (c.temp < tk.lo) p *= 1.8; p *= 1 + 1.5 * Math.max(0, c.wear - 0.3) + 0.6 * (c.grain || 0);
    p *= 1 + 1.5 * (c.wet || 0) * (c.tyre === 'W' || c.tyre === 'I' ? 0.6 : 1);
    p *= c.player ? clamp(1 + 0.25 * (3 - (c.drv.cons || 3)), 0.5, 1.6) : (c.T.mistakes ? 1.8 : 1.25 - 0.4 * ((c.T.lineSkill || 0.85) - 0.6));
    return p;
  }
  function aiInput(c, dt) { setWing(c);                          // a poor launch spins the wheels: the throttle is held back for a moment after the lights
    const r = aiInput0(c, dt); if (c.bogT && r && raceT < c.react + c.bogT && r.thr > 0.5) r.thr = 0.5;
    if (window.__cnt && r && c.mode === 'track' && raceT > 15 && !(ev.sc && ev.sc.active)) { const st = r.brk > 0.05 ? 2 : r.thr > 0.6 ? 1 : 0; if (c._st != null && st !== c._st) c._sw = (c._sw || 0) + 1; if (st === 2 && c._st !== 2) { c._bon = raceT; c._nb = (c._nb || 0) + 1; } if (c._st === 2 && st !== 2 && raceT - c._bon < 0.4) c._blip = (c._blip || 0) + 1; c._st = st; c._tt = (c._tt || 0) + dt; c._jerk = (c._jerk || 0) + Math.abs(r.brk - (c._pb || 0)); c._pb = r.brk; if ((c.grain || 0) > 0.2) c._gr = (c._gr || 0) + dt; if (c.temp > TEMP[c.tyre].hi) c._hot = (c._hot || 0) + dt; c._gmax = Math.max(c._gmax || 0, c.grain || 0); { const v = Math.max(60, Math.hypot(c.vx, c.vy)); if ((c._ag || 1e9) < v) c._n1 = (c._n1 || 0) + dt; if ((c._ag || 1e9) < 0.5 * v) c._n05 = (c._n05 || 0) + dt; } }
    if (window.__tel && c === window.__telCar && r) window.__tel.push([+raceT.toFixed(3), Math.round(c.s), Math.round(Math.hypot(c.vx, c.vy)), Math.round(c._vt || 0), +r.thr.toFixed(2), +r.brk.toFixed(2), Math.round(c.lat), Math.round(c._lo || 0), c._cap ? 1 : 0, c.dive ? 1 : 0, c.passId ? 1 : 0, c.drs ? 1 : 0, +(c.dirty || 0).toFixed(2), c.lapsDone, +(c.fuel || 0).toFixed(0), c.bz ? 1 : 0]);
    return r;
  }
  function aiInput0(c, dt) {
    dt = dt || 1 / 120;
    c._pa = (c._pa || 0) + dt;      // the race-craft decisions (follow, pass, defend) are refreshed 60 times a second, the driving itself 120: half the work, the same racing
    let plan = c._plan; if (!plan || c._pa >= 1 / 80 || Math.abs(raceT - (c._planAt || 0)) > 0.05 || window.__fullAi) { plan = c._plan = aiPlan(c, Math.min(c._pa, 0.05)); c._pa = 0; c._planAt = raceT; }
    const T = c.T, fx = Math.cos(c.a), fy = Math.sin(c.a);
    const vf = c.vx * fx + c.vy * fy, w = c.w || 0, road = Math.abs(c.lat) <= twAt(c.s) + 6;
    c.dyn += (plan.off - c.dyn) * 0.08;
    if (plan.roomLo < plan.roomHi) c.dyn = clamp(c.dyn, plan.roomLo, plan.roomHi);      // the steering aim itself stays out of the space a car alongside is using
    if (window.__pt && c.passId && window.__pt.length < 40000) { const o = cars.find((x) => x.name === c.passId); if (o) window.__pt.push([+raceT.toFixed(2), c.name, Math.round(c.passOff), Math.round(plan.off), Math.round(plan.base), Math.round(c.devS || 0), Math.round(c.lat), Math.round(o.lat), Math.round(o.D - c.D), c.drs ? 1 : 0, Math.round(c.s), Math.round(Math.hypot(c.vx, c.vy)), Math.round(Math.hypot(o.vx, o.vy)), +(c.dr || 0).toFixed(2), Math.round(plan.cap || 0), +c.spdS.toFixed(2), +(plan.spd * plan.fast).toFixed(2)]); }
    { const sw = plan.spd * plan.fast; c.spdS = c.spdS == null ? sw : c.spdS + clamp(sw - c.spdS, -1.5 * dt, 0.5 * dt); }      // backing off behind a car, or pushing to pass, is a gradual change of pace, not a jolt
    const mu = gripOf(c) * (road ? 1 : 0.55), mr = massRatio(c);
    const use = (0.9 + 0.1 * clamp((c.D / TOTAL - 0.25) / 0.75, 0, 1)) * LINEP.use * T.corner * (1 + 0.02 * c.style) * (1 + 0.012 * (c.player ? c.drv.pace - 3 : 0)) * (c.err > 0 ? 0.9 : 1) * (trIs(c, 'wet') ? 1 + 0.06 * (c.wet || 0) : trIs(c, 'wetfear') ? 1 - 0.05 * (c.wet || 0) : 1) * (c.player && qualiRun && trIs(c, 'quali') ? 1.03 : c.player && qualiRun && trIs(c, 'poorquali') ? 0.985 : 1) * (trIs(c, 'hothead') ? 1.03 : trIs(c, 'smooth') ? 0.99 : 1) * (trIs(c, 'aero') ? 1 + 0.006 * (c.up.aero || 0) : 1);     // how much of the grip limit this driver dares to use
    const wc = (c.wet || 0) * (c.tyre === 'W' ? 0.6 : c.tyre === 'I' ? 0.8 : 1);
    const aLat = GRIP_G * mu * use * (1 - 0.12 * wc) * (1 - LTK * use * use) * c.bold * (1 + 0.04 * Math.sin(c.s / 310 + c.seed * 1.7)) * (1 - 0.1 * clamp((Math.abs(c.devS || 0) - 6) / 16, 0, 1)) * (c.defT > 0 ? 1 - 0.03 * OVT.def : 1), pf = (raceT < 40 ? 0.85 : 1) * 0.8 * Math.min(1.05, 0.9 + 0.1 * T.corner) * c.brkBold * lateBrake(c) * (c.dive && c.diveClear ? 1.12 : 1) * (trIs(c, 'brave') && c.passId ? 1.08 : 1) * (1 - 0.3 * wc);
    let vtop = c.pace * c.paceMul * (COMP[c.tyre].vmax / 300) * (1 - 0.25 * c.dmg) * (1 + 0.06 * c.dr) * (1 + 0.01 * REG.eng * c.up.engine + 0.007 * REG.aero * c.up.aero) * (1 + c.fx.vmax) * (1 + 0.02 * c.style) * (1 - 0.04 * c.fuel / TANK) * c.spdS * rainV(c) * (c.drs ? 1 + 0.05 * OVT.drs * REG.drs * HARDDRS() : 1) * (c.order === 'attack' ? 1.012 : 1) * (c.power || 1) * (trIs(c, 'hothead') ? 1.015 : 1) * (trIs(c, 'late') && LAPS - c.D / TOTAL < 0.28 * LAPS ? 1.015 : 1) * (trIs(c, 'drs') ? 1 + 0.02 * c.dr + (c.drs ? 0.012 : 0) : 1);
    if (c.player) vtop *= 1 + 0.012 * (c.drv.pace - 3);       // your driver's pace, in auto-drive
    vtop *= Math.pow(WGR, -0.3);      // less wing, less drag: a higher top speed
    if (T.follow) vtop *= 1 + 0.04 * c.dr;
    if (T.kick && LAPS - c.D / TOTAL < 2.2) vtop *= 1.03;
    // speed profile: the fastest speed from which the car can still brake for every corner ahead, from the grip it has right now
    let vt = vtop;
    // backward pass from the farthest corner we need to consider: the car can only carry as much speed as it can still shed (with the brakes the car really has: system force over mass, tyre grip with downforce, plus drag)
    // the profile is worked out on the track's own grid points, not on points that move with the car, so the target speed does not flicker from one frame to the next; the car's own spot is interpolated between the two nearest
    const sPos = (((c.s + c.ph) % TOTAL) + TOTAL) % TOTAL, gm = Math.max(1, Math.round(10 / TR.ds)), gs = gm * TR.ds, i0 = Math.floor(sPos / gs) * gm, gfr = (sPos - i0 * TR.ds) / gs;
    const bk = brakeK(c), aB0 = pf * Math.min(BRKF * bk / mr, GRIP_X * mu), reach = Math.min(720, 80 + Math.max(0, vf) * Math.max(0, vf) / (2 * aB0)), kd = aLat * DFK * WGD / 90000, K = Math.ceil(reach / gs) + 1;
    let vn = vtop, v1 = vtop, v3 = vtop, need = 0; const nWin = 0.45 * Math.max(0, vf) + 30; const sbl = balS(c), cls = trIs(c, 'hs') ? [1.035, 0.98] : trIs(c, 'slow') ? [0.98, 1.035] : null;      // a corner-type specialist: faster through one kind of corner, a touch slower through the other
    for (let k = K; k >= 0; k--) {
      const ii = i0 + k * gm, q = TR.pts[ii % TR.N], lkS = 0.5 * q.lk + 0.25 * (TR.pts[(ii + TR.N - gm) % TR.N].lk + TR.pts[(ii + gm) % TR.N].lk), den = lkS - kd; let vc = den > 1e-6 ? Math.sqrt(aLat / den) : 1e4; if (cls) vc *= vc > 190 ? cls[0] : vc < 145 ? cls[1] : 1; if (sbl) vc *= Math.sqrt(balAt(sbl, Math.min(vc, 330))); if (TR.hz) vc *= Math.sqrt(elevGrip(ii % TR.N, Math.min(vc, 330)));      // the curvature is averaged over a car length: a car's path smooths out tiny kinks in the line
      const uu = Math.min(0.97, vn * vn * lkS / (GRIP_G * Math.max(0.2, mu) * dfk(vn))), aB = pf * (Math.min(BRKF * bk / mr, GRIP_X * mu * dfk(vn)) * Math.sqrt(1 - uu * uu) + DRAGK * WGR * vn * vn + ROLLK * vn) + (TR.sl ? GPX * TR.sl[ii % TR.N] : 0);      // trail braking: the brakes share the tyre with the cornering
      if (c.tlN >= 2 && tlCaution(c, q.s)) vc *= 0.97;      // two strikes: a little more margin at the corners where this driver was caught
      vn = Math.min(vc, k === K ? vtop : Math.sqrt(vn * vn + 2 * aB * gs));
      if (k === 1) v1 = vn; if (k === 3) v3 = vn;
      { const dk = (k - gfr) * gs; if (dk > 4 && dk < nWin) need = Math.max(need, (vf * vf - vn * vn) / (2 * dk)); }      // the steadiest single deceleration that gets the car down to every corner just ahead
    }
    const vP = Math.sqrt(Math.max(0, vn * vn + (v1 * v1 - vn * vn) * gfr)), aProf = Math.max(0, (vn * vn - v3 * v3) / (6 * gs));      // the target speed here, and the deceleration the profile asks for (positive in a braking zone, falling away to nothing at the apex)
    vt = Math.min(vt, vP);
    const ed = entryDist(c);
    vt = Math.min(vt, plan.cap || 1e9, c.callPit && !c.finished && ed < 300 ? 100 + ed * 0.35 : 1e9, ev.sc && ev.sc.active ? scLimit(c) : 1e9);
    c._vt = vt; c._cap = plan.cap && plan.cap <= vt + 0.5;
    const beta = Math.atan2(c.vx * -fy + c.vy * fx, Math.max(Math.abs(vf), 40));
    if (raceT < c.react) return { steer: 0, thr: 0, brk: 0 };     // reaction time off the line
    if (Math.abs(beta) > 0.3) vt = Math.min(vt, Math.abs(vf) * 0.9);                      // sliding: get off the power
    // steering: follow the line with feed-forward from its curvature (a little ahead, to allow for the lag in the steering and the tyres), and feedback on the heading and the distance off the line (Stanley-style); the yaw-rate term catches understeer and a tail slide
    let st;
    if (LINEP.ctrl) {
      const lsk = T.lineSkill ? 0.8 + 0.2 * T.lineSkill : 1, aSh = 0;
      { const goal = plan.off - plan.base, cur = c.devS || 0, rate = LINEP.dvr * Math.max(Math.abs(vf), 60) * dt; c.devS = cur + clamp((goal - cur) * Math.min(1, dt * LINEP.dvk), -rate, rate); }           // passing, defending and avoiding offsets: eased in, and never faster than the car can sensibly move sideways
      const tOff = (d) => { const lim = twAt(c.s + d) - 9; return clamp(lineOff(c.s + d + aSh + c.ph) * lsk + c.devS + c.apex * 5, -lim, lim); };      // each driver sits a few px either side of the ideal line
      const pv = 14 + Math.max(0, vf) * LINEP.prev, p0 = posAt(c.s + pv - 22, tOff(pv - 22)), p1 = posAt(c.s + pv, tOff(pv)), p2 = posAt(c.s + pv + 22, tOff(pv + 22));
      const ax = p1.x - p0.x, ay = p1.y - p0.y, bx = p2.x - p1.x, by = p2.y - p1.y, kff = 2 * (ax * by - ay * bx) / ((Math.hypot(ax, ay) * Math.hypot(bx, by) * Math.hypot(p2.x - p0.x, p2.y - p0.y)) || 1e9);
      const pa = posAt(c.s - 8, tOff(-8)), pb = posAt(c.s + 12, tOff(12)), th = Math.atan2(pb.y - pa.y, pb.x - pa.x), spd = Math.hypot(c.vx, c.vy), chi = spd > 30 ? Math.atan2(c.vy, c.vx) : c.a;
      const psi = wrapPi(chi - th), e = c.lat - tOff(0), wdes = vf * kff; c._lo = tOff(0);
      st = (Math.atan(LB * kff) - LINEP.kpsi * psi - clamp(Math.atan(LINEP.ke * e / (Math.abs(vf) + LINEP.ks)), -LINEP.emax, LINEP.emax) + 0.45 * LB * (wdes - w) / Math.max(Math.abs(vf), 60)) / steerMax(Math.abs(vf));
    } else {
      const look = LINEP.look0 + Math.max(0, vf) * LINEP.lookK, tg = posAt(c.s + look, c.dyn), dx = tg.x - c.x, dy = tg.y - c.y, dist = Math.hypot(dx, dy) || 1;
      const kap = 2 * Math.sin(wrapPi(Math.atan2(dy, dx) - c.a)) / dist, wdes = vf * kap;
      st = (Math.atan(LB * kap) + 0.45 * LB * (wdes - w) / Math.max(Math.abs(vf), 60)) / steerMax(Math.abs(vf));
    }
    // friction circle: the grip used for cornering is not available for braking or traction
    const frac = Math.min(1, Math.abs(vf * w) / (GRIP_G * Math.max(0.2, mu) * dfk(Math.abs(vf)))), ell = Math.sqrt(Math.max(0.04, 1 - frac * frac));
    // pedals, the way a racing driver uses them: one firm stab of the brake at the braking point, eased off as the car turns in (trail braking), a balanced throttle through the apex, then full power as the wheel straightens. Hysteresis keeps the car from flicking between the two pedals.
    const bA = BRKF * bk / mr, err = vf - vt, onProf = vt >= vP - 0.5, drag = DRAGK * WGR * vf * vf + ROLLK * vf;
    if (c.bz) { if (err < -6 || (onProf && aProf < 2 && need < 4 && err < 0)) c.bz = false; }
    else if (err > 2 || (onProf && aProf > 8 && err > -1.5)) c.bz = true;
    let brk = 0, thr = 0; c.bzC = c.bz && onProf && aProf + need > 15;      // braking for a corner (not just easing off behind another car)
    if (c.bzC && aProf + need > 60 && vf > 140 && c.D > (c.lockChkD || -1e9)) {      // a heavy braking zone: once per zone, a chance of locking a wheel
      c.lockChkD = c.D + 300;
      if (Math.random() < errChance(c, 0.007) * (c.dive ? 2.5 : 1) * (1 + 4 * (lateBrake(c) - 1)) * (1 + 1.2 * Math.max(0, twFront(c) - c.wear) + 0.6 * (c.flat || 0) + 5 * Math.max(0, (c.bT || 0) - 0.76))) { c.lockT = 0.45 + 0.35 * Math.random(); c.err = 1.1 + 0.4 * Math.random(); c.errSide = -turnDir(c.s + 0.5 * vf); c.errK = 0.8; tySync(c); { const fk = c.errSide > 0 ? 1 : 0; c.tw[fk] = Math.min(1, c.tw[fk] + 0.05); c.twAgg = c.wear = tyAgg(c.tw); c.flat = Math.min(1, (c.flat || 0) + 0.5); } c.nLock = (c.nLock || 0) + 1; tevent('lockup', 'locked up' + (c.dive ? ' diving down the inside' : c.press > 0.3 ? ' under pressure' : '') + ' and ran wide', c); if (c.player) radio('Locked up and ran wide. Flat-spotted the front', '#ef476f'); }
    }
    if (c.bzC && (c.press || 0) > 0.25 && c.D > (c.wideChkD || -1e9) && !(c.lockT > 0)) {      // under pressure: outbraked by your own nerves, run wide and lose the line
      c.wideChkD = c.D + 300;
      if (Math.random() < errChance(c, 0.006) * c.press) { c.err = 1.0 + 0.3 * Math.random(); c.errSide = -turnDir(c.s + 0.5 * vf); c.errK = 0.85; c.nWide = (c.nWide || 0) + 1; tevent('mistake', 'ran wide under pressure', c); if (c.player) radio('Ran wide under pressure. Keep it tidy', '#ffb703'); }
    }
    if (c.bz) c.exitArm = true;
    else if (c.exitArm && c.thrS > 0.5 && frac > 0.45) {      // the exit: on worn rear tyres, too much throttle too early snaps the car sideways
      c.exitArm = false;
      if (!window.__det && qualiRun && c.player && !c.qDeleted && Math.random() < 0.0045 * tlRisk(c)) { c.qDeleted = true; c.err = 0.35; c.errSide = -turnDir(c.s - 40); c.errK = 0.99; toast('TRACK LIMITS  ·  lap time deleted, the backup lap will count', '#ef476f'); }      // qualifying: over the white line and the lap is gone
      if (!window.__det && cars.length > 1 && state === 'race' && !qualiRun && raceT > 8 && !(ev.sc && ev.sc.active) && !c.finished && Math.random() < 0.0075 * tlRisk(c) * (tlCaution(c, c.s) ? 0.3 : 1)) { c.err = 0.35; c.errSide = -turnDir(c.s - 40); c.errK = 0.99; tlStrike(c, c.s); }      // ran out wide over the white line on the exit
      if (Math.random() < errChance(c, 0.0025) * (0.4 + 3 * Math.max(0, twRear(c) + 0.5 * (c.wear - twRear(c)) - 0.25))) { c.snapT = 0.8; c.err = 0.7; c.errSide = -turnDir(c.s - 40); c.errK = 0.88; c.w = (c.w || 0) + Math.sign(c.w || st || 1) * (0.45 + 0.3 * Math.random()); c.nSnap = (c.nSnap || 0) + 1; if (Math.random() < (window.__spinP != null ? window.__spinP : 0.055 * (1 + 2 * Math.max(0, twRear(c) - 0.5)) * (trIs(c, 'hothead') ? 1.4 : trIs(c, 'cool') ? 0.6 : 1)) && startSpin(c, false)) {} else { tevent('mistake', 'snapped sideways on the exit', c); if (c.player) radio('Big snap on the exit. The rears are going', '#ffb703'); } }
      { const wt = c.wet || 0, mis = 'SMH'.includes(c.tyre) ? wt - 0.4 : c.tyre === 'I' ? wt - 0.8 : 0;      // the wrong tyres for the water: slicks in the rain, inters in a downpour
        if (mis > 0 && Math.random() < errChance(c, 0.0007) / (1 + 1.5 * wt) * mis / 0.6) startSpin(c, true); }
    }
    if (c.bz) {
      const aCmd = (onProf ? Math.max(aProf, need) : plan.capA || 0) + (onProf ? 7 * err : 11 * Math.max(0, err)) - drag - 0.8 * EBK, room = GRIP_X * Math.max(0.2, mu) * dfk(Math.abs(vf)) * ell * 1.02;      // what the profile asks for, plus a correction if the car is too fast; never more than the tyres can give with the cornering they are doing
      brk = clamp(Math.min(aCmd, room) / bA, 0, 1);
      if (aCmd < -8) thr = clamp(-aCmd / Math.max(20, engA(vf, vtop)), 0, 0.6);      // the corner itself is slowing the car more than planned: a balancing touch of throttle, not a coast
    } else {
      const hold = clamp((drag + 6) / Math.max(20, engA(vf, vtop)), 0, 1);      // just enough throttle to hold the speed at the apex, instead of coasting
      thr = clamp(hold + Math.max(0, -err) / 8, 0, 1) * (frac > 0.8 ? ell : 1) * (1 - 0.5 * Math.abs(clamp(st, -1, 1)) * clamp(1 - vf / 260, 0, 1));      // traction control: less throttle with lock on and the car still slow
    }
    const bR = brk > (c.brkS || 0) ? 9 : 5; c.brkS = (c.brkS || 0) + clamp(brk - (c.brkS || 0), -bR * dt, bR * dt);      // the brake goes on hard in about a tenth of a second and comes off progressively
    if (c.snapT > 0) { c.snapT -= dt; thr = Math.min(thr, 0.15); }      // catching the slide: off the power for a moment
    c.thrS = thr > (c.thrS || 0) ? Math.min(thr, (c.thrS || 0) + 4 * dt) : Math.max(thr, (c.thrS || 0) - 12 * dt);      // the throttle is squeezed on, and lifted quickly
    if (c.bz && brk > 0.02) c.thrS = 0;
    return { steer: clamp(st, -1, 1), thr: c.thrS, brk: c.brkS };
  }
  function goTo(c, tx, ty, vt) {
    const sp = Math.hypot(c.vx, c.vy), d = wrapPi(Math.atan2(ty - c.y, tx - c.x) - c.a);
    const kd = clamp((2.4 * d - 0.35 * (c.w || 0)) * LB / Math.max(sp, 60), -0.7, 0.7);            // turn the nose toward the target with a ~0.3 s time constant
    return { steer: clamp(kd / steerMax(sp), -1, 1), thr: clamp((vt - sp) / 18, 0, 1), brk: clamp((sp - vt - 8) / 40, 0, 1) };
  }
  const stratSkill = (c) => ({ Strategist: 1, Veteran: 0.85, Technician: 0.8, Smooth: 0.65, Gambler: 0.6, Defender: 0.6, Drafter: 0.55, Opportunist: 0.55, Aggressive: 0.5, Sprinter: 0.45, Rookie: 0.25 }[c.T.type] ?? 0.5);      // how sharp the team's pit wall is
  var PLANGEN = 0, PLANC = {}, GPEN = null;          // a fresh weekend (or quick race) rolls new plans; within a weekend each team keeps its plan from qualifying to the race
  // A: the cars are not all equal. Each team has its own underlying pace (about +-0.8% of lap time), on top of race-day form; in a season the upgrades add their own differences, so this is halved
  const TEAM_PERF = { Blaze: 0.008, Vega: 0.006, Sable: 0.004, Ember: 0.003, Kestrel: 0.002, Orion: 0.001, Rook: 0, Tempest: -0.001, Quill: -0.003, Flint: -0.004, Nova: -0.007 };
  const teamPerf = (spec) => spec.player || seasonOn || window.__noTP ? 0 : TEAM_PERF[spec.name] || 0;      // in a season the budgets and development decide who is quick instead
  function aiPlanPick(spec) {
    if (PLANC.gen === PLANGEN && PLANC[spec.name]) return PLANC[spec.name];
    if (PLANC.gen !== PLANGEN) PLANC = { gen: PLANGEN };
    return (PLANC[spec.name] = aiPlanRoll(spec));
  }
  function rollGridPen() {                             // C: now and then a rival takes a grid penalty for a new gearbox or power unit, and starts out of place
    GPEN = null; if (window.__det || window.__noGpen) return;
    if (Math.random() < 0.3) { const r = ROSTER[Math.floor(Math.random() * ROSTER.length)], back = Math.random() < 0.4; GPEN = { name: r.name, places: back ? 99 : 5, why: back ? 'a new power unit' : 'a gearbox change', said: false }; }
  }
  function applyGridPen(order) {
    if (!GPEN) return order; const i = order.indexOf(GPEN.name); if (i < 0) return order;
    order.splice(i, 1); order.splice(Math.min(order.length, i + GPEN.places), 0, GPEN.name); return order;
  }
  function simQualiGrid() {                            // every car's qualifying lap, fastest first (used by the overtaking tests)
    const rows = cars.map((c) => ({ name: c.name, t: simLap(c.player ? PLAYER_T : c.T, c.fuel, 'S') * (1 + (Math.random() - 0.5) * 0.008) }));
    return rows.sort((a, b) => a.t - b.t).map((r) => r.name);
  }
  function aiPlanRoll(spec) {                          // each race every rival team picks its own plan: a different starting tyre, a light or heavy fuel load, short or long stints
    let tyre = spec.tyre; const r = Math.random();
    if (r < 0.4) tyre = spec.tyre === 'S' ? 'M' : spec.tyre === 'H' ? 'M' : r < 0.2 ? 'S' : 'H';
    const fuel = clamp(Math.round(spec.fuel + (Math.random() - 0.5) * 40), Math.max(40, Math.ceil(2.1 * 100 / ((TR && TR.def.lpt) || 6) * (spec.fuelUse || 1))), 100), pitWear = clamp(spec.pitWear + (Math.random() - 0.5) * 0.14, 0.45, 0.6);      // never into the cliff: grip falls away past 60% worn
    return { tyre, fuel, pitWear, name: (fuel < spec.fuel - 8 ? 'light fuel' : fuel > spec.fuel + 8 ? 'heavy fuel' : 'normal fuel') + ', ' + ({ S: 'softs', M: 'mediums', H: 'hards' }[tyre]) + (pitWear > spec.pitWear + 0.04 ? ', long stints' : pitWear < spec.pitWear - 0.04 ? ', short stints' : '') };
  }
  function aiWall(c) {          // the pit wall re-plans at the start of every lap: the quickest 0, 1 or 2-stop race from here (the same sums as your Plan tab), read more or less sharply by each team
    c.wall = null; if (c.player || (c.plan && c.plan.ends) || c.finished || c.mode !== 'track' || !'SMH'.includes(c.tyre) || (ev.sc && ev.sc.active) || (c.wet || 0) > 0.08 || (eventsOn && ev.cells.length && wxOutlook().start != null && wxOutlook().start < 2.5 * (TR.def.lapT || 50))) return;
    const r = stratFrom(c); if (!r) return; const mate = !!(c.T && c.T.mate), sk = mate ? 1 : stratSkill(c);
    if (!c.wallR) c.wallR = { pick: Math.random(), shift: Math.random() - 0.5 };      // this team's own reading of the numbers, fixed for the race so it does not change its mind every lap
    const ok = r.plans.filter((p) => p.t <= r.plans[0].t + 1 + 8 * (1 - sk)); let p = ok[0];
    if (!mate && ok.length > 1 && c.wallR.pick < 0.6 * (1 - sk)) p = ok[1];
    if (c.wallR.tot == null) c.wallR.tot = (c.pitStops || 0) + p.n;      // the number of stops is decided once; after that the wall only moves the timing, so a weaker team does not keep adding stops
    else { const want = Math.max(0, c.wallR.tot - (c.pitStops || 0)), keep = ok.find((q) => q.n === want); p = keep || ok[0]; if (!keep) c.wallR.tot = (c.pitStops || 0) + p.n; }
    const lapNow = c.D / TOTAL, sh = mate ? 0 : Math.round(c.wallR.shift * 4 * (1 - sk)), stop = p.n ? clamp(p.ends[0] + sh, Math.floor(lapNow) + 1, LAPS - 1) : null;
    c.wall = { n: p.n, stop, tyre: p.n ? p.seq[1] : null, fuel: p.n ? p.lens[1] * r.burn + 3 : null, burn: r.burn, t: p.t };
  }
  function aiStyle(c) {         // push, hold or save, lap by lap: attack the car ahead, defend the one behind, save tyres and fuel when the stint has to run long, flat out when nothing needs saving
    const base = c.T.style || 0, v = TOTAL / (TR.def.lapT || 50); let s = base, ga = 1e9, gb = 1e9;
    for (const o of cars) { if (o === c || o.finished || o.retired || o.mode !== 'track') continue; const d = o.D - c.D; if (d > 0 && d < ga) ga = d; else if (d < 0 && -d < gb) gb = -d; }
    if (ga < 1.0 * v) s = 1; else if (gb < 0.8 * v) s = Math.max(0, base + 1);
    const w = c.wall, cs = c.style || 0, rate0 = (c.wearRate || 0.6 / (((curDef().life || {})[c.tyre]) || 6)) / (1 + 0.25 * cs), burn0 = fuelPerLap(c) / (1 + 0.2 * cs);
    if (w && c.lapsDone >= 1) {      // on the plan: the fastest mode the tyres and fuel allow until the next stop. A sharp pit wall pushes whenever it can; a cautious team keeps a margin
      const to = Math.max(0.3, (w.stop || LAPS) - c.D / TOTAL), sk = stratSkill(c), top = sk >= 0.6 ? 1 : Math.min(1, base + 1), lim = 0.66 + 0.06 * sk;
      const fits = (m) => c.wear + to * rate0 * (1 + 0.25 * m) <= lim && c.fuel >= to * burn0 * (1 + 0.2 * m) * 1.04 + 1;
      const fuelOk = (m) => c.fuel >= to * burn0 * (1 + 0.2 * m) * 1.04 + 1;
      let m = fits(top) ? top : fuelOk(0) ? 0 : -1; if (s > m && fits(s)) m = s;      // still attack or defend when it fits; save only when the fuel will not last
      s = m;
    }
    c.style = clamp(s, -1, 1);
  }
  function aiNeedsPit(c) {
    if (c.plan && c.plan.ends && !c.player && !c.forcePit && 'SMH'.includes(c.tyre) && wetClass(c) === 'slick') {      // car 2 on the plan you gave it: only an emergency brings it in early
      const emerg = c.wear > 0.8 || c.dmg > 0.5 || (c.wing || 0) > 0.5 || (c.tw && Math.max(...c.tw) > 0.95) || c.fuel < fuelPerLap(c) * 0.9;
      if (!emerg) return false;
    }
    const rem = LAPS - c.D / TOTAL, perLap = 100 / (TR.def.lpt || 6) * (1 + 0.2 * c.style) * (c.T.fuelUse || 1);
    if (c.finished || rem < 0.45 || (rem < 1.3 && c.fuel > (rem + 0.15) * perLap)) return false;      // too late to stop, unless the fuel will not last
    if (c.used.size < 2 && !hasWet(c.used) && LAPS - c.D / TOTAL < 4) return true;       // the two-compound rule still needs a stop
    const wt = c.wet || 0, curC = c.tyre === 'W' ? 'W' : c.tyre === 'I' ? 'I' : 'slick', want = wetClass(c), stint = (c.D - (c.lastPitD == null ? -1e9 : c.lastPitD)) / TOTAL;
    const wxOk = stint > 1.8 || (curC !== 'slick' && wt < 0.25 && c.wear > 0.3) || (curC === 'slick' && wt > 0.45) || (curC === 'I' && wt > 0.7);       // no flip-flopping between tyres: a stint lasts at least two laps, unless the track has changed completely
    if (eventsOn && (ev.cells.length || c.sawRain || curC !== 'slick') && LAPS - c.D / TOTAL > 1.2) {      // the weather call: change only when the time gained over the next laps beats the cost of the stop
      const wb = wxBest(c), cost = (TR.def.pit != null ? TR.def.pit : 7.5) + 3, sk = stratSkill(c);
      if (wb.best !== wb.cur && wb.gain > cost * (1.15 - 0.3 * sk) && (stint > 0.8 || wb.gain > 2.5 * cost)) {
        if (c.wxSince == null || c.wxWant !== wb.best) { c.wxSince = raceT; c.wxWant = wb.best; c.wxDelay = rnd(0, 4) * (1.3 - 0.8 * sk); }
        if (raceT - c.wxSince > c.wxDelay) { c.wxTarget = wb.best; if (window.__stl) window.__stl.push('wx ' + c.name + ' ' + wb.cur + '>' + wb.best + ' gain ' + wb.gain.toFixed(1)); return true; }
      } else c.wxSince = null;
      if (wt > 0.4) c.sawRain = true;
    }
    else if (false && want !== curC && (want !== 'slick' || c.sawRain) && LAPS - c.D / TOTAL > 1.4) { if (c.wxSince == null || c.wxWant !== want) { c.wxSince = raceT; c.wxWant = want; c.wxDelay = (want === 'slick' ? rnd(3, 22) : rnd(3, 28)) * (1.3 - 0.8 * stratSkill(c)); } if (raceT - c.wxSince > c.wxDelay && wxOk) return true; } else c.wxSince = null;       // each driver reacts when the weather changes, at a different moment
    if (wt > 0.4) c.sawRain = true;
    if (false && curC === 'slick' && eventsOn && stint > 1 && LAPS - c.D / TOTAL > 2.5 && stratSkill(c) > 0.6 && entryDist(c) < 900) {      // a sharp pit wall reads the radar and boxes just before the rain arrives
      const ri = radarInfo(); if (ri.eta != null && ri.eta < 10 + 12 * stratSkill(c) && !ri.raining && (c.rainCall == null || c.rainCall !== ev.cells.length + ':' + Math.round(ri.eta / 60))) { c.rainCall = ev.cells.length + ':' + Math.round(ri.eta / 60); if (Math.random() < 0.5 + 0.4 * stratSkill(c)) { c.preRain = true; if (window.__stl) window.__stl.push('prerain ' + c.name + ' eta ' + Math.round(ri.eta)); return true; } }
    }
    if (ev.sc && ev.sc.active && c.scPit && (c.wear > 0.3 || c.fuel < 62) && LAPS - c.D / TOTAL > 1.5) return true;       // a cheap stop under the safety car
    const tmK = (o) => o._tm || (o._tm = teamOfCar(o.name)), tmOf = tmK(c), isMate = (o) => tmK(o) === tmOf, mate = cars.find((o) => o !== c && isMate(o));
    if (mate && !(ev.sc && ev.sc.active) && (mate.pitting || mate.callPit || mate.forcePit || (mate.mode !== 'track' && !mate.retired && !mate.finished && inPit(mate.x, mate.y))) && c.wear < 0.8 && c.dmg < 0.5 && (c.wing || 0) < 0.6 && c.fuel > fuelPerLap(c) * 1.3 && (c.wet || 0) < 0.45) return false;      // never stack behind your teammate in the box, unless the car cannot wait a lap
    if (c.wall && 'SMH'.includes(c.tyre) && !(ev.sc && ev.sc.active) && (c.wet || 0) < 0.1) {      // on the pit wall's plan: box on the planned lap; undercut or cover only when that lap is close anyway
      const w = c.wall, lp = c.D / TOTAL, burn = w.burn || fuelPerLap(c);
      if (c.wear > 0.86 || c.dmg > 0.5 || ((c.wing || 0) > 0.4 && rem > 1.5) || c.fuel < burn * 1.15) return true;
      if (!w.stop) return false;
      if (lp >= w.stop - 0.75) return true;
      if (lp < w.stop - 1.9 || rem < 3) return false;
      const sk = stratSkill(c);
      const b = cars.find((o) => o !== c && !isMate(o) && o.pitting && o.mode !== 'track' && c.D - o.D > 0 && c.D - o.D < 420 && o.pitStops >= c.pitStops);
      if (b && c.coverOf !== b.name + b.pitStops) { c.coverOf = b.name + b.pitStops; if (Math.random() < 0.3 + 0.6 * sk) { if (window.__stl) window.__stl.push('cover ' + c.name + ' lap ' + Math.ceil(lp)); return true; } }
      const a = cars.find((o) => o !== c && !isMate(o) && !o.finished && !o.pitting && o.mode === 'track' && o.D > c.D && o.D - c.D < 300 && o.pitStops <= c.pitStops);
      if (a && a.wear < c.wear + 0.2 && c.ucTry !== a.name + c.pitStops) { c.ucTry = a.name + c.pitStops; if (Math.random() < 0.2 + 0.6 * sk) return true; }
      return false;
    }
    if (rem > 3 && c.wear > 0.28 && !(ev.sc && ev.sc.active) && c.coverChk !== raceT) {      // cover the undercut: the car right behind has just pitted, so stop next time by
      const b = cars.find((o) => o !== c && !isMate(o) && o.pitting && o.mode !== 'track' && c.D - o.D > 0 && c.D - o.D < 420 && o.pitStops >= c.pitStops);
      if (b && c.coverOf !== b.name + b.pitStops) { c.coverOf = b.name + b.pitStops; if (Math.random() < 0.25 + 0.6 * stratSkill(c)) { c.coverNow = true; } }
      if (c.coverNow) { c.coverNow = false; if (window.__stl) window.__stl.push('cover ' + c.name + ' lap ' + Math.ceil(c.D / TOTAL)); return true; }
    }
    if (rem > 3 && c.wear > 0.36 && c.uc < 0.5 + 0.25 * c.style + 0.2 * stratSkill(c) && !(ev.sc && ev.sc.active)) {         // the undercut: stop first, on the lap before the car in front, and use the fresh tyres to jump it
      const a = cars.find((o) => o !== c && !isMate(o) && !o.finished && !o.pitting && o.mode === 'track' && o.D > c.D && o.D - c.D < 300 && o.pitStops <= c.pitStops);
      if (a && a.wear < c.wear + 0.25) return true;
    }
    return c.fuel < Math.max((c.T.pitLaps || 1.3) * 100 / (TR.def.lpt || 6), (c.fuelRate || 0) * 1.7 + 4) || c.wear > Math.min(0.6, c.pitWearX || c.T.pitWear) || c.dmg > 0.5 || ((c.wing || 0) > 0.4 && LAPS - c.D / TOTAL > 1.5);
  }
  function pickTyre(c) {
    const left = LAPS - c.D / TOTAL;
    if (c.preRain) { c.preRain = false; return 'I'; }      // boxed early for the rain the radar showed
    if (c.wxTarget) { const k = c.wxTarget; c.wxTarget = null; if (k === 'W' || k === 'I') return k; }
    if (eventsOn && (ev.cells.length || c.sawRain)) { const k = wxBest(c).best; if (k === 'W' || k === 'I') return k; } else { const wcl = wetClass(c); if (wcl === 'W' || wcl === 'I') return wcl; }
    if (c.wall && c.wall.tyre && (c.wet || 0) < 0.1 && (c.used.size > 1 || hasWet(c.used) || c.wall.tyre !== c.tyre)) return c.wall.tyre;
    const lS = (TR.def.life && TR.def.life.S) || 4.5, lM = (TR.def.life && TR.def.life.M) || 6; let t = left < Math.max(3.5, 0.85 * lS) ? 'S' : (c.T.pref || (left < Math.max(6.5, 0.9 * lM) ? 'M' : 'H'));
    if (c.used.size < 2 && !hasWet(c.used) && t === c.tyre) t = t === 'M' ? 'H' : t === 'S' ? 'M' : 'M';      // meet the two-compound rule
    return t;
  }
  const aiFuelTarget = (c) => c.wall && c.wall.fuel && (c.wet || 0) < 0.1 ? clamp(Math.ceil(c.wall.fuel + c.wall.burn * (Math.max(0, c.wall.stop - c.D / TOTAL) + 0.4)), 10, 100) : aiFuelTarget0(c);
  const aiFuelTarget0 = (c) => clamp(Math.round((LAPS - c.D / TOTAL) * Math.max(100 / (TR.def.lpt || 6) * (1 + 0.2 * c.style) * (c.T.fuelUse || 1), (c.fuelRate || 0) * 1.1) * (1.25 + 0.3 * (c.wet || 0)) + 10), 35, 100);   // just what is needed for the rest of the race
  const inEntryWindow = (c) => ((c.s - (TR.entryS - 45)) % TOTAL + TOTAL) % TOTAL < 43;
  const entryDist = (c) => ((TR.entryS - c.s) % TOTAL + TOTAL) % TOTAL;                  // track distance to the pit entry
  const pitEta = (c) => Math.max(1, Math.round(entryDist(c) / Math.max(160, Math.hypot(c.vx, c.vy))));

  // returns the car's input, or null when it is parked in its box
  function aiDrive(c, h) {
    c.pitCool = Math.max(0, c.pitCool - h);
    if (c.retired) { c.vx = c.vy = 0; return null; }
    if (c.mode === 'track' && !c.finished && raceT > 12) {        // a car that has stopped dead (no fuel, no grip) is recovered to its pit box instead of blocking the circuit
      c.deadT = Math.hypot(c.vx, c.vy) < 15 ? (c.deadT || 0) + h : Math.max(0, (c.deadT || 0) - 3 * h);
      if (c.deadT > 7) {
        c.deadT = 0; c.x = slotCx(c.slot); c.y = slotCy(); c.a = 0; c.vx = c.vy = 0; c.w = 0; c.mode = 'stop'; c.pitting = true; c.pitT = 0; c.callPit = false;
        c.tyre = (c.player || c.userTyre) ? c.nextTyre : pickTyre(c); c.cliffOff = cliffRoll(); c.cliffWarned = false; c.wear0L = 0; c.temp = tyreBlanket(c.tyre); c.grain = 0; c.used.add(c.tyre); c.wearEMA = null; c.fuel = Math.max(c.fuel, 4); c.fuelTarget = c.player ? Math.max(c.fuelTarget || 0, 60) : aiFuelTarget(c);
        penalize(c, 12, 'broke down and was recovered'); if (c.player) toast('Recovered to the pits  ·  +12 s', '#ef476f');
      }
    }
    if (!c.player && !(c.T && c.T.mate) && state === 'race' && !qualiRun && c.mode === 'track' && raceT - (c.styT || -9) > 1) { c.styT = raceT; aiStyle(c); }
    if (!c.player) c.callPit = c.mode === 'track' && aiNeedsPit(c);
    if (c.mode === 'stop') {
      c.vx = c.vy = 0; c.pitT += h;
      crewWork(c, h, c.fuelTarget);
      if (c.pitT > 0.9 && ((c.fuel >= (c.fuelTarget) - 0.01 && c.wear <= 0 && c.dmg <= 0 && !((c.wing || 0) > 0)) || (c.player && !autoMode && playerInput().thr))) {
        c.pitFlag = { stat: c.pitT, tyre: c.tyre }; (c.stopLog = c.stopLog || []).push({ lap: Math.max(1, c.lapsDone + 1), stat: c.pitT, tyre: c.tyre, player: c.player, wait: +(c.stackT || 0).toFixed(1), sc: !!(ev.sc && ev.sc.active), slow: +(c.stopDelay || 0).toFixed(1) });
        if (c.stackT > 0.3 && state === 'race' && !qualiRun) feedAdd((c.player ? 'You' : 'Car 2') + ' queued ' + c.stackT.toFixed(1) + ' s behind ' + (c.player ? 'car 2' : 'you') + ' in the box', 'err', true); c.stackT = 0; c.stacked = false;
        c.mode = 'out'; c.phase = 0; c.modeT = 0; c.pitting = false; c.pitStops++; c.userTyre = c.userFuel = false; c.pitTotal += c.pitT; c.pitCool = 3; c.lastPitD = c.D; c.power = 1; if (c.player) lastPitCall = { tyre: c.tyre, fuel: c.fuelTarget };
        if (c.player) toast('Out in ' + c.pitT.toFixed(1) + 's  ·  fuel ' + Math.round(c.fuel) + '%', '#3ddc97');
      }
      return null;
    }
    if (c.mode === 'in' || c.mode === 'out') {
      c.modeT += h;
      // safety nets: a car that stops moving in the pit routine is moved on instead of waiting for the timeout
      c.pStuck = Math.hypot(c.vx, c.vy) < 20 ? (c.pStuck || 0) + h : 0;
      if (c.pStuck > 2.5) {
        c.pStuck = 0; c.pStuckN = (c.pStuckN || 0) + 1;
        if (c.mode === 'in' && c.phase === 1) { c.x = slotCx(c.slot); c.y = slotCy(); c.a = 0; c.vx = c.vy = 0; c.mode = 'stop'; c.pitting = true; c.pitT = 0; c.tyre = (c.player || c.userTyre) ? c.nextTyre : pickTyre(c); c.cliffOff = cliffRoll(); c.cliffWarned = false; c.wear0L = 0; c.temp = tyreBlanket(c.tyre); c.grain = 0; c.used.add(c.tyre); c.wearEMA = null; return null; }
        if (c.mode === 'out') { c.x = PIT.x1 - 15; c.y = LANE_Y; c.a = 0; c.vx = 40; c.vy = 0; c.phase = 2; }
        else { c.mode = 'track'; c.pitCool = 3; c.callPit = c.player; }
      }
      if (c.modeT > 10) {
        c.pTimeN = (c.pTimeN || 0) + 1;
        if (inPit(c.x, c.y)) { c.mode = 'out'; c.phase = 1; c.modeT = 0; return goTo(c, PIT.x1 - 10, LANE_Y, 90); }
        c.mode = 'track'; c.pitting = false; c.pitCool = 5; if (c.player) c.callPit = true; return aiInput(c, h);
      }
      const bx = slotCx(c.slot);
      if (c.mode === 'in') {
        if (c.phase === 0) {      // follow the curved entry road
          const rd = PIT.inRoad, ti = Math.min(rd.length - 1, nearestIdx(rd, c.x, c.y) + 8), tp = rd[ti];
          if ((ti >= rd.length - 1 && Math.hypot(c.x - tp.x, c.y - tp.y) < 26) || c.x > PIT.x0 - 6) c.phase = 1;
          return goTo(c, tp.x, tp.y, TR.early && ti < rd.length * 0.75 ? TR.def.pitRoadV || 120 : 120);      // an early pit road is taken at speed until the limiter line near the lane
        }
        const twin = cars.find((o) => o !== c && o.slot === c.slot && !o.retired && (o.mode === 'stop' || (o.mode === 'in' && o.phase === 1 && o.x > c.x)));      // your two cars share one box: the second waits its turn
        if (twin && c.x > bx - 140) { c.pStuck = 0; c.modeT = Math.min(c.modeT, 4); c.stacked = true; if (c.x > bx - 70) c.stackT = (c.stackT || 0) + h; if (c.x > bx - 64) { c.vx = c.vy = 0; c.y = LANE_Y; return null; } return goTo(c, bx - 60, LANE_Y, 40); }
        const dist = Math.hypot(c.x - bx, c.y - slotCy());
        if ((dist < 20 && Math.hypot(c.vx, c.vy) < 70) || (c.modeT > 5 && dist < 45) || (c.x > bx + 6 && c.x < bx + 200 && Math.hypot(c.vx, c.vy) < 90)) {
          c.x = bx; c.y = slotCy(); c.a = 0; c.vx = c.vy = 0; c.mode = 'stop'; c.pitting = true; c.pitT = 0;
          c.tyre = (c.player || c.userTyre) ? c.nextTyre : pickTyre(c); c.cliffOff = cliffRoll(); c.cliffWarned = false; c.wear0L = 0; c.temp = tyreBlanket(c.tyre); c.grain = 0; c.used.add(c.tyre); c.wearEMA = null;
          return null;
        }
        if (bx - c.x > 60) return goTo(c, Math.min(bx - 45, c.x + 90), LANE_Y, c.x < PIT.x0 + 70 ? 220 : PIT_LIMIT);     // stay in the lane until level with the box, then turn in
        return goTo(c, bx, slotCy(), Math.max(30, Math.min(c.x < PIT.x0 + 70 ? 220 : PIT_LIMIT, Math.sqrt(2 * 110 * Math.max(0, dist - 20)) + 25)));
      }
      const ex = Math.max(bx + 30, Math.min(bx + 75, PIT.x1 - 40));
      if (c.phase === 0) { if (Math.hypot(c.x - ex, c.y - LANE_Y) < 24) c.phase = 1; return goTo(c, ex, LANE_Y, 90); }
      if (c.phase === 1) { if (c.x > PIT.x1 - 16 && Math.abs(c.y - LANE_Y) < 14) c.phase = 2; return goTo(c, Math.min(PIT.x1 - 10, c.x + 90), LANE_Y, 90); }
      {                                // phase 2: follow the curved exit road back to the track
        const rd = PIT.outRoad, ni = nearestIdx(rd, c.x, c.y);
        if (c.x > PIT.xb - 4 || (c.x > PIT.x1 + 20 && !roadAt(c.x, c.y))) { c.mode = 'track'; c.pitCool = 4; c.rejoinT = 2.5; return aiInput(c, h); }
        const ti = Math.min(rd.length - 1, ni + 8);
        return goTo(c, rd[ti].x, rd[ti].y, ni > rd.length * 0.5 ? 130 : 90);
      }
    }
    if (c.mode === 'track' && c.pitCool === 0 && !c.finished && c.x >= PIT.x0 + 10 && c.x <= PIT.x1 - 10 && c.y >= PIT.y0 && c.y <= PIT.y1) { c.mode = 'out'; c.phase = 1; c.modeT = 0; }   // somehow ended up in the pit lane: drive on through to the exit
    const tw = !c.player && !c.forcePit && !(ev.sc && ev.sc.active) && c.wear < 0.55 && c.fuel > 12 && c.mode === 'track' ? cars.find((o) => o !== c && o.slot === c.slot && !o.retired && !o.finished) : null;
    const noStack = !!tw && (tw.mode === 'in' || tw.mode === 'stop' || (tw.callPit || tw.forcePit) && tw.mode === 'track' && entryDist(tw) < entryDist(c));      // a car stays out a lap rather than queue behind its team-mate, unless the safety car is out or it must stop      // car 2 stays out a lap rather than queue behind you, unless the safety car is out or it must stop
    if (!c.finished && c.pitCool === 0 && inEntryWindow(c) && !noStack && (c.player ? c.callPit : (c.forcePit || aiNeedsPit(c)))) { c.callPit = false; c.forcePit = false; c.mode = 'in'; c.phase = 0; c.modeT = 0; if (!c.player && !c.userFuel) c.fuelTarget = aiFuelTarget(c); }
    // safety net: a car that has been crawling for a few seconds is put back on the racing line
    if (state === 'race' && !c.finished && c.fuel > 0 && Math.hypot(c.vx, c.vy) < 30) c.stuckT = (c.stuckT || 0) + h; else c.stuckT = 0;
    if (c.stuckT > 3) { const q = posAt(c.s + 18, lineOff(c.s + 18)), a = headAt(c.s + 18); c.x = q.x; c.y = q.y; c.a = a; c.vx = Math.cos(a) * 60; c.vy = Math.sin(a) * 60; c.stuckT = 0; }
    return aiInput(c, h);
  }

  // ---------- Events ----------
  function rainAt(x, y) {                                  // rain intensity at a point of the map
    let m = 0;
    for (const c of ev.cells) { const d = Math.hypot(x - c.x, y - c.y) / c.r; if (d < 1) { const t = Math.min(1, (1 - d) / 0.4), v = c.peak * t * t * (3 - 2 * t); if (v > m) m = v; } }
    return m;
  }
  // The pit wall's view of the weather: how wet the whole lap is now (from every car's wetness) and, from the radar, over the next laps.
  // The track dries slowly once the rain has gone, so the forecast keeps some of today's water.
  const WXP = { t: -99, now: 0, ahead: [0, 0, 0, 0] };
  function rainAtT(x, y, ta) { let m = 0; for (const c of ev.cells) { const r = c.r + (c.grow || 0) * ta, d = Math.hypot(x - (c.x + c.vx * ta), y - (c.y + c.vy * ta)) / r; if (d < 1) { const t = Math.min(1, (1 - d) / 0.4), v = c.peak * t * t * (3 - 2 * t); if (v > m) m = v; } } return m; }
  function wetPlan() {
    if (Math.abs(raceT - WXP.t) < 1) return WXP; WXP.t = raceT;
    const on = cars.filter((o) => o.mode === 'track' && !o.finished); WXP.now = on.length ? on.reduce((t, o) => t + (o.wet || 0), 0) / on.length : 0;
    const lapT = TR.def.lapT || 50, N = 24, pts = []; for (let i = 0; i < N; i++) pts.push(TR.pts[Math.floor(i * TR.N / N)]);
    WXP.ahead = [0, 0.5, 1, 1.5].map((k) => { const ta = k * lapT; if (!ev.cells.length) return WXP.now * Math.exp(-ta / 14); const rn = pts.reduce((t, q) => t + rainAtT(q.x, q.y, ta), 0) / N; return Math.max(rn, WXP.now * Math.exp(-ta / 14)); });
    WXP.ahead[0] = Math.max(WXP.ahead[0], WXP.now);
    return WXP;
  }
  // The weather outlook from the radar: when the rain reaches the circuit, how heavy, how long it stays, and where the cell is heading and how fast
  const WXO = { t: -99, v: null };
  function wxOutlook() {
    if (WXO.v && Math.abs(raceT - WXO.t) < 1) return WXO.v; WXO.t = raceT;
    if (!eventsOn || !TR || !ev.cells.length) return (WXO.v = { text: 'Nothing on the radar', short: '' });
    const N = 24, pts = []; for (let i = 0; i < N; i++) pts.push(TR.pts[Math.floor(i * TR.N / N)]);
    const avgAt = (ta) => pts.reduce((t, q) => t + rainAtT(q.x, q.y, ta), 0) / N, lapT = TR.def.lapT || 50;
    let start = null, end = null, peak = 0;
    for (let ta = 0; ta <= 480; ta += 5) { const a = avgAt(ta); if (start == null && a > 0.06) start = ta; if (start != null) { peak = Math.max(peak, a); if (a < 0.04) { end = ta; break; } } }
    const mx = pts.reduce((t, q) => t + q.x, 0) / N, my = pts.reduce((t, q) => t + q.y, 0) / N;
    let cl = null, cd = 1e12; for (const c of ev.cells) { const d = Math.hypot(c.x - mx, c.y - my) - c.r; if (d < cd) { cd = d; cl = c; } }
    const kmh = Math.round(Math.hypot(cl.vx, cl.vy) * 0.9), ang = Math.atan2(-cl.vy, cl.vx), DIR = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'];
    const dir = DIR[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8], lp = (sec) => (sec / lapT).toFixed(1), sev = peak > 0.45 ? 'Heavy rain' : peak > 0.2 ? 'Rain' : 'Light rain';
    const move = 'moving ' + dir + ' at ' + kmh + ' km/h';
    let text, short;
    if (start == null) { text = 'Rain nearby, set to miss the circuit · ' + move; short = 'rain missing us'; }
    else if (start === 0) { text = sev + ' now · ' + (end != null ? 'clears in ~' + lp(end) + ' laps (the track takes a little longer to dry)' : 'set in for more than ' + lp(480) + ' laps') + ' · ' + move; short = sev.toLowerCase() + (end != null ? ' for ~' + lp(end) + ' laps' : ''); }
    else { text = sev + ' in ~' + Math.round(start) + ' s (~' + lp(start) + ' laps) · lasts ~' + (end != null ? lp(end - start) + ' laps' : 'the rest of the race') + ' · ' + move; short = sev.toLowerCase() + ' in ~' + lp(start) + ' laps'; }
    return (WXO.v = { text, short, start, end, peak, kmh, dir });
  }
  const gripFor = (k, r) => k === 'W' ? 0.84 + 0.14 * r : k === 'I' ? 0.92 + 0.3 * r - 0.45 * r * r : 1 - 0.4 * r;      // the same curves as rainGrip
  const tyrePerf = (k, r) => { const kk = k === 'S' ? 'M' : k, cp = COMP[kk] || COMP.M, v = (cp.vmax || 346) / 346 * (k === 'W' ? 1 : k === 'I' ? 1 - 0.04 * r : 1 - 0.1 * r);      // how quick a tyre really is on a track this wet: its own grip and top speed, not just the rain curve (a slick here means a medium)
    return Math.pow(cp.grip * gripFor(k, r), 0.65) * Math.pow(v, 0.35); };
  function wxBest(c) {          // the tyre class that is quickest over the next laps, as this team reads the radar, and how many seconds it gains over the current one
    const P0 = wetPlan(), sk = stratSkill(c), wts = sk > 0.75 ? [0.25, 0.3, 0.25, 0.2] : sk > 0.5 ? [0.4, 0.3, 0.2, 0.1] : [0.6, 0.25, 0.15, 0];      // a sharper pit wall looks further ahead
    const lapT = TR.def.lapT || 50, H = 2.5, G = (k) => P0.ahead.reduce((t, r, i) => t + wts[i] * tyrePerf(k, r), 0);
    const cur = c.tyre === 'W' ? 'W' : c.tyre === 'I' ? 'I' : 'S'; let best = cur, gb = G(cur);
    for (const k of ['S', 'I', 'W']) { const g = G(k); if (g > gb + 1e-6) { gb = g; best = k; } }
    return { best, gain: (gb - G(cur)) / G(cur) * lapT * H, cur };
  }
  function planEvents() {
    const wx = gameMode === 'season' && season && !season.done && season.weather ? season.weather[season.round] : gameMode === 'quick' && quickWx && quickWx.track === TR.def.name ? quickWx : null;
    let type = wx ? wx.type : rollWeather(TR.def.name);
    if (wx && Math.random() < 0.2) type = rollWeather(TR.def.name);              // forecasts are not always right
    const scChance = wx ? wx.sc : Math.min(0.85, 0.3 * scMul(type));
    const at = clamp(LAPS * (0.28 + Math.random() * 0.37), 1.5, Math.max(1.6, LAPS - 2));
    ev.sc = { planned: eventsOn && Math.random() < scChance, at, active: false, done: false, until: 0, aheadIds: null };
    ev.cells = []; ev.rain = 0; ev.incidentT = 0; ev.etaWarned = false; ev.type = eventsOn ? type : 'dry'; ev.dryLine = 0; ev.debris = [];
    if (!eventsOn) return;
    const fr = (a, b) => a + Math.random() * (b - a);
    const sats = (m, n, pkMax) => { const sp = Math.hypot(m.vx, m.vy), a0 = Math.atan2(m.vy, m.vx), px = -Math.sin(a0), py = Math.cos(a0);      // smaller clouds around the main one: some clip the circuit, some miss it
      for (let i = 0; i < n; i++) { const side = Math.random() < 0.5 ? -1 : 1, off = side * m.r * fr(0.7, 2.4), al = m.r * fr(-1.6, 1.6), a = a0 + fr(-0.12, 0.12), v = sp * fr(0.9, 1.1);
        ev.cells.push({ x: m.x + Math.cos(a0) * al + px * off, y: m.y + Math.sin(a0) * al + py * off, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: m.r * fr(0.35, 0.65), peak: fr(0.3, pkMax), grow: (m.grow || 0) * 0.5, sat: true }); } };
    if (type === 'dry') {       // clouds that pass by and miss the circuit: something to watch on the radar
      if (Math.random() < 0.55) { let cx = 0, cy = 0; TR.pts.forEach((q) => { cx += q.x; cy += q.y; }); cx /= TR.pts.length; cy /= TR.pts.length; const Rt = Math.max(...TR.pts.map((q) => Math.hypot(q.x - cx, q.y - cy)));
        const a0 = Math.random() * TAU, sp = fr(15, 30) * WXK, ux = Math.cos(a0), uy = Math.sin(a0), side = Math.random() < 0.5 ? -1 : 1, t0 = (TOTAL / 215) * LAPS * fr(0.1, 0.8), n = rnd(2, 4);
        for (let i = 0; i < n; i++) { const r = fr(800, 1600) * WXK, off = side * (Rt + r + fr(400, 3000) * WXK), al = sp * t0 + fr(-2500, 2500) * WXK, a = a0 + fr(-0.08, 0.08);
          ev.cells.push({ x: cx - ux * al - uy * off, y: cy - uy * al + ux * off, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r, peak: fr(0.3, 0.6), grow: 0, sat: i > 0, miss: true }); } }
      return;
    }
    const T = TR.pts[rnd(0, TR.pts.length - 1)], ang = Math.random() * TAU, spd = (type === 'shower' ? rnd(24, 34) : rnd(15, 21)) * WXK, cs = Math.cos(ang), sn = Math.sin(ang);
    const arr = (TOTAL / 215) * clamp(LAPS * (0.3 + Math.random() * 0.35), 1.2, Math.max(1.3, LAPS - 2));     // when the cell should be over the circuit
    const mk = (t, r0, peak, g0) => { const r = r0 * WXK, grow = g0 * WXK; return { x: T.x - cs * (spd * t + r * 0.55), y: T.y - sn * (spd * t + r * 0.55), vx: cs * spd, vy: sn * spd, r, peak, grow }; };      // rain cells scale with the circuits
    if (type === 'shower') { const m = mk(arr, 1700, 0.95, 5); ev.cells.push(m); sats(m, rnd(2, 4), 0.7); }
    if (type === 'storm') { [mk(arr, 2500, 1, 10), mk(arr + rnd(110, 160), 2000, 0.95, 8), mk(arr + rnd(240, 330), 1700, 0.85, 8)].forEach((m) => { ev.cells.push(m); sats(m, rnd(1, 3), 0.85); }); }      // a heavy storm comes in waves
    if (type === 'damp') {                                                          // already raining over the circuit at the start, then moving away
      const m = { x: T.x, y: T.y, vx: cs * 16 * WXK, vy: sn * 16 * WXK, r: 3000 * WXK, peak: 0.6, grow: 0 }; ev.cells.push(m); sats(m, 2, 0.45);
      cars.forEach((c) => { const r = Math.random(); if (!c.player && r < 0.75) { const t = r < 0.5 ? 'I' : 'W'; c.tyre = c.nextTyre = t; c.used = new Set([t]); } });
    }
  }
  const RINF = { t: -9, v: null, n: -1 };
  function radarInfo() {                                                            // what the radar shows: is rain on the circuit, and when will it arrive
    if (!eventsOn) return { text: 'events are off', eta: null, raining: false };
    if (!ev.cells.length) return { text: 'dry, nothing on the radar', eta: null, raining: false };
    if (RINF.v && Math.abs(raceT - RINF.t) < 1 && RINF.n === ev.cells.length) return RINF.v; RINF.t = raceT; RINF.n = ev.cells.length;
    const pts = TR.pts; let best = null, raining = false;
    const dAt = (c, ta) => { const x = c.x + c.vx * ta, y = c.y + c.vy * ta; let dmin = 1e9; for (let i = 0; i < pts.length; i += 20) { const d = Math.hypot(pts[i].x - x, pts[i].y - y); if (d < dmin) dmin = d; } return dmin; };
    for (const c of ev.cells) {
      if (c.peak <= 0.2) continue;
      if (dAt(c, 0) < c.r * 0.85) { raining = true; continue; }
      for (let ta = 5; ta <= 600; ta += 5) { if (dAt(c, ta) < (c.r + (c.grow || 0) * ta) * 0.85) { if (best == null || ta < best) best = ta; break; } }
    }
    RINF.v = { raining, eta: best, text: raining ? 'raining on part of the circuit' : best != null ? 'rain reaching the circuit in ~' + Math.round(best) + ' s' : 'rain nearby, missing the circuit' };
    return RINF.v;
  }
  const drsOn = () => { if (REG.drs === 0) return false; const ll = leaderLap(); return ll >= 2 && !(ev.sc && ev.sc.endLap != null && ll < ev.sc.endLap + 2); };      // as in F1: DRS opens from lap 3, and two laps after a safety-car restart
  const leaderLap = () => Math.max(0, ...cars.filter((c) => !c.finished).map((c) => c.D)) / TOTAL;
  const scLimit = (c) => ev.sc && ev.sc.vsc ? VSC_V : c.scLead ? 120 : c.scGap > 110 ? 190 : 120;
  const VSC_V = 172;       // Virtual Safety Car: every car keeps under the same delta speed on the straights, so the gaps stay about the same (no bunching)       // behind the safety car: close up to the car in front, then hold
  function computeScGaps() {
    let top = -1e12; cars.forEach((c) => { if (!c.finished && c.D > top) top = c.D; });
    cars.forEach((c) => { c.scLead = c.D >= top - 1; let g = 1e9; cars.forEach((o) => { if (o !== c && !o.finished && o.D > c.D && o.D - c.D < g) g = o.D - c.D; }); c.scGap = g; });
  }
  function updateEvents(dt) {
    if (state === 'race' && !qualiRun) { const on = drsOn(); if (on && !ev.drsWas && leaderLap() > 1) { toast('DRS ENABLED', '#3ddc97'); feedAdd('DRS enabled', 'ps', false); } ev.drsWas = on; }
    if (!ev.sc) return;
    const ll = leaderLap(), sc = ev.sc;
    ev.incidentT = yellows.some((o) => !o.spin) ? ev.incidentT + dt : 0;      // a quick spin only brings local yellows
    if (eventsOn && sc.active && sc.vsc && ev.incidentT > 9) {           // the VSC was not enough: it becomes a full safety car
      sc.vsc = false; sc.until = raceT + rnd(30, 46); toast('SAFETY CAR  ·  the virtual safety car becomes a full one', '#ffb703'); tevent('safety car', 'out (after the VSC)'); feedAdd('The VSC becomes a full safety car', 'err', true);
    }
    if (eventsOn && !sc.active && !sc.done && !sc.vscDone && ll < LAPS - 1.5 && ll > 0.8 && ev.incidentT > 3.5 && ev.incidentT <= 9 && Math.random() < 0.5 * dt) startSC(sc, true);      // a car stopped somewhere safe-ish: a VSC first
    if (eventsOn && !sc.active && !sc.done && ll < LAPS - 1.5 && ll > 0.8 && ((sc.planned && ll >= sc.at) || ev.incidentT > 9)) startSC(sc, sc.planned && ll >= sc.at && !sc.vscDone && (sc.forceV != null ? sc.forceV : Math.random() < OVT.vsc));
    if (sc.active) {
      cars.forEach((o) => { o.lapSlow = true; });      // a lap behind the safety car or under the VSC says nothing about green-flag fuel use
      if (raceT >= sc.until) { sc.active = false; if (sc.vsc) { sc.vsc = false; sc.vscDone = true; if (sc.planned && ll >= sc.at) sc.planned = false; sc.endLap = leaderLap() - 1; sc.endT = raceT; toast('VSC ENDING  ·  racing again', '#3ddc97'); tevent('safety car', 'VSC in'); } else { sc.done = true; sc.endLap = leaderLap(); sc.endT = raceT; toast('GREEN FLAG  ·  racing again', '#3ddc97'); tevent('safety car', 'in'); if (sc.red) cars.forEach((o) => { if (!o.retired && !o.finished) { o.wear = 0; o.temp = Math.max(o.temp, 0.4); } }); } }
      else if (P && !P.finished && P.mode === 'track') {                    // passing a car that is still running is not allowed
        const ids = cars.filter((o) => o !== P && !o.finished && o.D > P.D).map((o) => o.name);
        if (sc.aheadIds && sc.aheadIds.some((n) => !ids.includes(n) && cars.find((o) => o.name === n).mode === 'track')) penalize(P, 5, 'overtaking under the ' + (sc.vsc ? 'virtual ' : '') + 'safety car');
        sc.aheadIds = ids;
      }
    }
    for (const c of ev.cells) { c.x += c.vx * dt; c.y += c.vy * dt; c.r += (c.grow || 0) * dt; }
    if (state === 'race' && !qualiRun) { const avg = wetPlan().now; if (avg > 0.05 || (ev.dryLine || 0) > 0) { const rr = ev.cells.length ? rainAt(TR.pts[0].x, TR.pts[0].y) : 0; ev.dryLine = clamp((ev.dryLine || 0) + (avg > 0.55 || rr > 0.6 ? -dt / 8 : dt / 45), 0, 1); if (avg < 0.03) ev.dryLine = Math.max(0, ev.dryLine - dt / 20); }
      if (ev.dryLine > 0.5 && !ev.dlSaid && avg > 0.12) { ev.dlSaid = true; feedAdd('A dry line is forming on the racing line', 'ps', true); } if (avg < 0.05) ev.dlSaid = false; }
    debrisTick();
    ev.cells = ev.cells.filter((c) => Math.hypot(c.x - WW / 2, c.y - WH / 2) < 3600 * WXK + c.r || (c.x - WW / 2) * c.vx + (c.y - WH / 2) * c.vy < 0);
    ev.rain = P ? P.wet : 0;
    const ri = radarInfo();
    if (ri.eta != null && ri.eta < 50 && !ev.etaWarned) { ev.etaWarned = true; { const o = wxOutlook(); toast('RADAR  ·  ' + (o.peak > 0.45 ? 'heavy rain' : 'rain') + ' in ~' + Math.round(ri.eta) + ' s' + (o.end != null && o.start != null ? ', for ~' + ((o.end - o.start) / (TR.def.lapT || 50)).toFixed(1) + ' laps' : ''), '#4895ef'); feedAdd('Radar: ' + o.text, 'ps', true); } }
    if (ri.eta == null) ev.etaWarned = false;
  }
  function startSC(sc, vsc) {
    {
      sc.active = true; sc.vsc = !!vsc; sc.until = raceT + (vsc ? rnd(16, 26) : rnd(30, 46)); sc.aheadIds = null;
      cars.forEach((c) => { c.passId = null; if (c.player) return; const sk = stratSkill(c), left = LAPS - c.D / TOTAL;      // stop or stay out: worn tyres, low fuel and the gamblers say stop; fresh tyres and the leaders guard track position
        const p = 0.15 + 0.9 * c.wear + (c.fuel < 45 ? 0.35 : 0) + (c.T.type === 'Gambler' ? 0.2 : 0) - (c.pitStops === 0 && left < 3 ? -0.4 : 0) - (order().indexOf(c) === 0 && c.wear < 0.3 ? 0.3 : 0);
        c.scPit = Math.random() < clamp(p * (0.7 + 0.3 * sk) * (vsc ? 0.75 : 1), 0.05, 0.95); if (window.__stl) window.__stl.push('sc ' + c.name + ' ' + (c.scPit ? 'pit' : 'stay') + ' wear ' + c.wear.toFixed(2)); });
      if (vsc) { toast('VIRTUAL SAFETY CAR  ·  hold the delta, no overtaking', '#ffb703'); tevent('safety car', 'VSC out'); feedAdd('Virtual safety car: everyone slows to the delta, gaps stay the same', 'err', true); }
      else { toast('SAFETY CAR  ·  keep your place, speed limited', '#ffb703'); tevent('safety car', 'out'); }
    }
  }
  function crewWork(c, h, fuelTo) {                    // one tick of the pit crew's work: refuel, new tyres, repairs. Every stop varies a little, and now and then a wheel nut sticks
    if (c.pitT <= h * 1.5) {
      c.crewMul = 1 + (Math.random() - 0.5) * 0.16; c.tyreJob = c.wear > 0 ? 1 : 0; const pf = clamp(0.09 - 0.008 * REG.crew * c.up.crew, 0.02, 0.12);
      c.stopDelay = Math.random() < pf ? 1.2 + Math.random() * 2.2 : 0;
      if (c.stopDelay > 0) { tevent('pit', 'slow stop: a wheel nut stuck (+' + c.stopDelay.toFixed(1) + 's)', c); if (c.player) toast('SLOW STOP  ·  a wheel nut stuck, +' + c.stopDelay.toFixed(1) + 's', '#ef476f'); }
    }
    const m = (c.crewMul || 1) * (c.player || (c.T && c.T.mate) ? 1 + 0.05 * wkDrill() : 1);
    c.fuel = Math.min(fuelTo, c.fuel + REFUEL_RATE * (1 + 0.25 * REG.crew * c.up.crew) * (1 + c.fx.fuelT) * m * h);
    if (c.stopDelay > 0) c.stopDelay -= h; else { c.tyreJob = Math.max(0, (c.tyreJob == null ? 1 : c.tyreJob) - h * (1 + 0.18 * REG.crew * c.up.crew) * (1 + c.fx.tyreT) * m / TYRE_TIME); if (c.tyreJob <= 0) c.wear = 0; }      // four wheels take the same time however worn the old ones were
    c.dmg = Math.max(0, c.dmg - REPAIR_RATE * (1 + 0.18 * REG.crew * c.up.crew) * h);
    if ((c.wing || 0) > 0) { c.noseJob = (c.noseJob == null ? NOSE_T : c.noseJob) - h * (1 + 0.18 * REG.crew * c.up.crew) * m; if (c.noseJob <= 0) { c.wing = 0; c.noseJob = null; } }      // a new nose and front wing
  }
  const NOSE_T = 6;
  function pitPreview() {                                  // what a stop would cost right now and where you would come out
    const me = P; if (!me) return null;
    const cr = me.up.crew, lapRef = Math.max(20, me.best || me.last || TR.def.lapT * 1.1), v = TOTAL / lapRef;
    const stop = Math.max(Math.max(0, me.fuelTarget - me.fuel) / (REFUEL_RATE * (1 + 0.12 * cr)), TYRE_TIME / (1 + 0.1 * cr), me.dmg / (REPAIR_RATE * (1 + 0.1 * cr)), (me.wing || 0) > 0 ? NOSE_T / (1 + 0.18 * REG.crew * me.up.crew) : 0);
    const sc = !!(ev.sc && ev.sc.active), lane = (TR.def.pit != null ? TR.def.pit : 7.5) * (sc ? (ev.sc.vsc ? 0.65 : 0.5) : 1), loss = lane + stop;       // the lane loss is measured for each circuit; under the safety car everyone is slow, so a stop is cheap
    let pos = 1, near = null, nearGap = 99; const ahead = [];
    cars.forEach((o) => {
      if (o === me || o.finished) return;
      const gap = (o.D - me.D) / v;                                  // seconds ahead (+) or behind (-) now
      if (gap > -loss) { pos++; if (gap > 0) ahead.push(o); }
      const rej = gap + loss;                                         // where that car will be relative to you when you rejoin: negative means you come out ahead of it
      if (Math.abs(rej) < Math.abs(nearGap)) { nearGap = rej; near = o; }
    });
    return { loss, pos, lane, stop, sc, near: near && Math.abs(nearGap) < 2.5 ? near : null, nearGap, v };
  }
  // ---------- Physics ----------
  let NEWP = true, ASSIST = 1;   // stability assist is fixed at low;   // vehicle model: new bicycle/tyre model or the old arcade one; stability assist 0 off, 1 low, 2 high
  function step(c, dt, inp) { setWing(c);
    const rn = ev.cells.length ? rainAt(c.x, c.y) : 0;
    if (window.__wetFix != null) c.wet = window.__wetFix; else
    { const onL = clamp(1 - Math.abs((c.lat || 0) - lineOff(c.s)) / 14, 0, 1), dl = (ev.dryLine || 0) * onL, tgt = rn * (1 - 0.65 * dl);      // a dry line forms where the cars run: less water on the racing line once the rain eases
      c.wet += (tgt - c.wet) * Math.min(1, dt / (tgt > c.wet ? 2.5 : 14 * (1 - 0.5 * dl)));         // the track gets wet quickly and dries slowly, faster on the dry line
    }
    let l = locate(c.x, c.y);
    const pit = inPit(c.x, c.y), tw = twAt(l.s), road = Math.abs(l.d) <= tw + 6 || pit;
    c.lat = l.d;
    if (c.mode === 'track' && !c.finished && !pit && state === 'race' && !qualiRun && cars.length > 1 && raceT > 8 && !(ev.sc && ev.sc.active)) {      // track limits: all four wheels beyond the rumble strip
      if (Math.abs(l.d) > tw + 11 && Math.hypot(c.vx, c.vy) > 50) { c.tlT = (c.tlT || 0) + dt; c.lastOffT = raceT; }
      else if ((c.tlT || 0) > 0.15) {
        c.tlT = 0;
        if (raceT - (c.lastHitT || -99) > 1.5) {      // forced off by another car does not count
          tlStrike(c, l.s);
        }
      } else c.tlT = 0;
    }
    if (RUBON && c.mode === 'track' && !pit && state === 'race') {                      // cars lay rubber down along the line (more under braking); rain washes it away
      const sp0 = Math.hypot(c.vx, c.vy);
      if (sp0 > 60) {
        const b = Math.floor((((l.s % TOTAL) + TOTAL) % TOTAL) / TOTAL * RBINS) % RBINS;
        if (Math.abs(l.d - lineOff(l.s)) < 22) { RUB[b] = Math.min(1, RUB[b] + 0.008 * (1 + 0.8 * (c.brkL || 0)) * sp0 * dt / (TOTAL / RBINS)); rubDirty = true; }
        if (c.wet > 0.3) { RUB[b] *= 1 - 0.03 * dt * c.wet; rubDirty = true; }
      }
    }
    const offTrack = !road && Math.hypot(c.vx, c.vy) > 120 && state === 'race';
    c.offT = offTrack ? c.offT + dt : 0;
    c.steerS += (inp.steer - c.steerS) * Math.min(1, (NEWP && c.player && !c.auto && !autoMode ? 9 / (1 + Math.hypot(c.vx, c.vy) / 220) : 9) * dt);      // keys turn the wheel more gently at speed
    let fx = Math.cos(c.a), fy = Math.sin(c.a);
    let vf = c.vx * fx + c.vy * fy;
    if (!NEWP) {
      c.a += c.steerS * 3.0 * clamp(vf / 80, -1, 1) / (1 + Math.abs(vf) / 500) * dt;
      if (vf > 50) c.a += c.pull * c.dmg * 0.3 * dt;
    }
    fx = Math.cos(c.a); fy = Math.sin(c.a);
    let rx = -fy, ry = fx;
    vf = c.vx * fx + c.vy * fy;
    let vl = c.vx * rx + c.vy * ry;

    const fw = c.fuel / TANK, mr = massRatio(c), heavy = Math.pow(mr, 1.4) * 1.15;   // the car's mass: the car, plus fuel (up to 160 kg); more weight wears the tyres faster
    const cp = COMP[c.tyre], grip = gripOf(c);
    let maxV = c.fuel > 0 ? cp.vmax * (1 - 0.3 * c.dmg) * (1 + 0.07 * c.dr) * (1 - 0.05 * fw) * (1 - 0.05 * c.wear * c.wear) * (1 + 0.02 * c.style) * (1 + 0.01 * REG.eng * c.up.engine - 0.002 * c.up.aero) * (1 + c.fx.vmax) * (c.drs ? 1 + 0.05 * OVT.drs * REG.drs * HARDDRS() : 1) * (c.power || 1) * (c.boost ? 1 + 0.022 * OVT.ers * (REG.ers || 1) : 1) * (1 - 0.4 * (c.setupLoss || 0)) : 42;
    if (!road) maxV = Math.min(maxV, 115);
    const inLane = pit && c.x > PIT.x0 + 8 && c.x < PIT.x1 - 8;
    if (inLane) maxV = Math.min(maxV, PIT_LIMIT * (1 - 0.15 * clamp(c.wet || 0, 0, 1)));      // a wet pit lane is taken slower
    if (ev.sc && ev.sc.active) maxV = Math.min(maxV, scLimit(c));
    if (!inLane) maxV *= rainV(c);   // the limiter applies in the lane, not on the entry road, so you can come in fast
    const thr = c.fuel > 0 ? inp.thr : 0; c.brkL = inp.brk || 0;
    if (!NEWP) {
    if (thr && vf < maxV) vf += 330 * thr / heavy * (1 + 0.05 * c.style) * (1 + 0.03 * c.up.engine) * (1 + 0.35 * c.dr + (c.drs ? 0.3 : 0)) * (c.boost ? 1 + 0.1 * OVT.ers * (REG.ers || 1) : 1) * (1 - Math.max(0, vf) / maxV) * dt;
    if (inp.brk) { if (vf > 5) vf -= 380 / heavy * inp.brk * dt; else vf = Math.max(-70, vf - 140 * dt); }
    vf -= vf * (road ? 0.25 : 1.8) * dt;
    if (vf > maxV) vf += (maxV - vf) * Math.min(1, 5 * dt);
    vl *= Math.exp(-(road ? 6.5 : 4) * grip * dt);

    } else {
      // bicycle model: per-axle saturating tyre force, friction ellipse, weight transfer, yaw inertia
      const G = GRIP_G, GX = GRIP_X, AX = AXL, KK = YAWK, ei = pit || !TR.hz ? -1 : ((l.i % TR.N) + TR.N) % TR.N, eSl = ei < 0 ? 0 : TR.sl[ei], eG = ei < 0 ? 1 : elevGrip(ei, Math.abs(vf));
      const al = Math.abs(c.lat), onKerb = !pit && al > tw - 1 && al <= tw + 7;       // the kerb: less grip and a rough ride
      const ltf = 1 - LTK * Math.min(1.2, Math.abs(c.ayS || 0) / (G * Math.max(0.2, grip) * dfk(Math.abs(vf)))) ** 2;       // load moves to the outside tyres in a corner, so the total grip drops a little near the limit
      const mu = grip * (road ? 1 : 0.55) * (onKerb ? 0.9 : 1) * ltf * eG;
      if (onKerb && Math.abs(vf) > 60) { vl += (Math.random() - 0.5) * dt * 520 * Math.min(1, Math.abs(vf) / 250); c.wear = Math.min(1, c.wear + 0.00004 * dt * Math.abs(vf)); }
      { let g = c.gear || 1; while (g < GEARS.length && vf >= GEARS[g]) g++; while (g > 1 && vf < GEARS[g - 1] - 8) g--;       // a little hysteresis, so the car does not keep changing up and down at a gear change speed
        if (g > (c.gear || 1) && thr > 0.5 && vf > 20) c.shiftT = 0.04; c.gear = g; c.shiftT = Math.max(0, (c.shiftT || 0) - dt);
        const glo = GEARS[g - 1], ghi = GEARS[g] || 330; c.rpm = clamp(0.45 + 0.55 * (vf - glo) / (ghi - glo), 0.4, 1); }
      const ebr = thr < 0.06 && vf > 15 ? EBK * c.rpm : 0;                       // engine braking off the throttle
      const clipK = (c.clipD || 0) > 900 ? Math.max(0.92, 1 - ((c.clipD || 0) - 900) / 4500) : 1;      // the hybrid's deploy runs out near the end of a long straight: power tails off ('clipping')
      const eng = thr && vf < maxV ? clipK * (c.exitBoostT > 0 ? 1.09 : 1) * engA(vf, maxV) * (1 + (tracK(c) - 1) * clamp(1 - vf / 200, 0, 1)) * (c.shiftT > 0 ? 0.3 : 1) * (0.94 + 0.06 * c.rpm) * thr / mr * (1 + 0.05 * c.style) * (1 + 0.03 * c.up.engine) * (1 + 0.35 * c.dr + (c.drs ? 0.08 * REG.drs : 0)) * (c.power || 1) * (c.boost ? 1 + 0.1 * OVT.ers * (REG.ers || 1) : 1) : 0;
      if (c.lockT > 0) c.lockT -= dt; const lockK = c.lockT > 0 ? 1 : 0;
      const brkA = inp.brk && vf > 5 ? BRKF * brakeK(c) / mr * inp.brk * (lockK ? 0.62 : 1) * brakeFade(c) : 0;      // hot brakes fade      // a locked wheel slides: less braking, and a front that will not turn
      const rev = inp.brk && vf <= 5 ? 140 : 0;
      const sbal = balS(c), spinK = (trIs(c, 'hothead') ? 1.5 : trIs(c, 'smooth') ? 0.45 : trIs(c, 'tyres') ? 0.7 : 1) * (c.player ? 1.2 - 0.1 * ((c.drv && c.drv.care) || 3) + 0.2 : 1) * (1 - 0.15 * Math.min(1, c.up.tyres / 10 || 0));
      const CF = [1.5, 1.4, 1.3][ASSIST], FLOOR = [0.2, 0.35, 0.5][ASSIST], KA = [0, 14, 30][ASSIST];
      const N = Math.min(12, Math.ceil(dt * 180)), hh = dt / N;
      let w = c.w || 0, axS = c.axS || 0, a = c.a, spinX = 0;
      const sat = (x) => (x < 0 ? -1 : 1) * Math.sin(CF * Math.atan(Math.abs(x)));
      for (let k = 0; k < N; k++) {
        const av = Math.abs(vf), del = c.steerS * steerMax(av) * (vf < 0 ? -1 : 1) * (lockK ? 0.4 : 1);
        const wf = clamp(0.5 - 0.12 * axS / 400, 0.32, 0.68), wr = 1 - wf;
        const muv = mu * dfk(av) * balAt(sbal, av), capXf = muv * GX * wf, capXr = muv * GX * wr;
        const xs = eng / capXr - 0.95, dr = xs <= 0 ? eng : capXr * (0.95 - 0.1 * Math.min(1, xs * 1.6 * spinK)); if (xs > 0) { c.tlT = (c.tlT || 0) + hh; spinX = Math.max(spinX, Math.min(1, xs * spinK)); }     // too much throttle spins the rears: the drive drops below what the tyres could hold
        const bf = Math.min(0.6 * brkA, capXf * 1.05), br = Math.min(0.4 * brkA, capXr * 1.05);
        const uf = bf / capXf, ur = Math.max(dr, br) / capXr;
        const lf = Math.max(FLOOR, Math.sqrt(Math.max(0, 1 - uf * uf))), lr = Math.max(FLOOR, Math.sqrt(Math.max(0, 1 - ur * ur)));
        const den = Math.max(av, 40) * (vf < 0 ? -1 : 1);
        const af = Math.atan2(vl + AX * w, Math.abs(den)) - del, ar = Math.atan2(vl - AX * w, Math.abs(den));
        const fyf = -muv * G * wf * lf * sat(af / 0.11), fyr = -muv * G * wr * lr * sat(ar / 0.12);
        const beta = Math.atan2(vl, Math.max(av, 40));
        let dvf = dr - bf - br - rev - ebr - GPX * eSl - LINEP.scrub * (Math.abs(fyf * af) + Math.abs(fyr * ar)) - (road ? (DRAGK * WGR * (c.drs ? 1 - Math.min(0.6, 0.22 * OVT.drs * REG.drs * HARDDRS()) : 1) * av + ROLLK) * vf : 1.8 * vf) - vl * w - fyf * Math.sin(del);
        let dvl = fyf * Math.cos(del) + fyr - vf * w;
        let dw = (AX * fyf * Math.cos(del) - AX * fyr) / KK + KA * clamp(beta, -0.8, 0.8) * Math.min(1, av / 120) - (0.4 + ASSIST) * w * Math.min(1, av / 100);
        vf += dvf * hh; vl += dvl * hh; w += dw * hh;
        if (vf > 50) a += c.pull * c.dmg * 0.3 * hh;
        const kb = clamp(1 - av / 45, 0, 1);                           // crawling: blend toward plain kinematic steering so the pit lane stays precise
        if (kb > 0) { w += (vf * Math.tan(del) / LB - w) * kb * Math.min(1, 12 * hh); vl *= 1 - kb * Math.min(1, 10 * hh); }
        if (vf > maxV) vf += (maxV - vf) * Math.min(1, 5 * hh);
        if (vf < -70) vf = -70;
        a += w * hh;
        axS += (dvf - axS) * Math.min(1, 6 * hh);
      }
      c.clipD = thr > 0.9 && vf > 150 && !pit ? (c.clipD || 0) + vf * dt : Math.max(0, (c.clipD || 0) - (inp.brk ? 6 : 1.5) * Math.abs(vf) * dt); c.clipK = clipK;
      c.w = w; c.axS = axS; c.a = a; c.ayS = (c.ayS || 0) + (vf * w - (c.ayS || 0)) * Math.min(1, 10 * dt);
      { const ut = Math.abs(c.ayS) / (G * Math.max(0.2, mu) * dfk(Math.abs(vf))), want = (w < 0 ? -1 : 1) * Math.max(0, ut - 0.72) * (0.6 + 0.7 * c.wear) + (spinX > 0.05 && vf > 20 ? (w < 0 ? -1 : 1) * 0.05 * spinX : 0);      // looks only: near the limit the rear steps out a little, more on worn tyres or with wheelspin
        c.slideV = (c.slideV || 0) + (Math.max(-0.14, Math.min(0.14, want)) - (c.slideV || 0)) * Math.min(1, 8 * dt); c.wspin = spinX; }
      fx = Math.cos(a); fy = Math.sin(a); rx = -fy; ry = fx;
    }
    c.vx = vf * fx + vl * rx; c.vy = vf * fy + vl * ry;
    const ox = c.x, oy = c.y;
    c.x += c.vx * dt; c.y += c.vy * dt;
    if (inPit(ox, oy) !== inPit(c.x, c.y)) {
      const entering = inPit(c.x, c.y), r = entering ? roadAt(c.x, c.y) : roadAt(ox, oy);
      const ok = r ? (c.mode !== 'track' || true || (entering ? r.kind === 0 && r.t < 0.6 : (r.kind === 0 && r.t < 0.6) || (r.kind === 1 && r.t > 0.4)))   // the first and last stretch of each road still overlaps the track edge: that is the open mouth
        : !(((oy > PIT.y1) !== (c.y > PIT.y1)) && c.x > PIT.x0 && c.x < PIT.x1);       // the white line along the lane
      if (!ok) { (c.fhLog || (c.fhLog = [])).push([c.mode, c.phase, Math.round(ox), Math.round(oy), Math.round(Math.hypot(c.vx, c.vy))]); if (!r) { c.y = oy; if ((c.y > PIT.y1 - 4) === (c.vy > 0)) c.vy *= 0.1; c.vx *= 0.97; c.w = (c.w || 0) * 0.5; }      // the white line is a wall: only the speed into it is lost, the car keeps sliding along it
        else { c.x = ox; c.y = oy; c.vx *= 0.4; c.vy *= 0.4; } }
    }

    // walls on both sides, open along the pit complex
    l = locate(c.x, c.y);
    if (c.mode !== 'track' && c.x > PIT.xa - 10 && c.x < PIT.xb + 10 && !(TR.early && c.mode === 'in' && c.phase === 0)) c.y = Math.max(c.y, PIT.y0 + 8);     // cars in the pit routine stay inside the complex
    if (Math.abs(l.d) > twAt(l.s) + 20 && !nearPit(c.x, c.y)) {
      const p = TR.pts[l.i], sg = l.d > 0 ? 1 : -1, sl = l.s - p.s, wl = twAt(l.s) + 20;
      c.x = p.x + p.tx * sl + p.nx * sg * (wl - 1); c.y = p.y + p.ty * sl + p.ny * sg * (wl - 1);
      const vn = (c.vx * p.nx + c.vy * p.ny) * sg;
      if (c.M && c.M.wallCool <= 0 && vn > 20) { c.M.wall++; c.M.wallCool = 0.6; }
      if (vn > 130) hurt(c, (vn - 130) / 1100);
      if (vn > 0) { c.vx -= vn * sg * p.nx * 1.25; c.vy -= vn * sg * p.ny * 1.25; c.vx *= .85; c.vy *= .85; }
    }

    const sp = Math.hypot(c.vx, c.vy);
    {                                                   // driving metrics, used by the test harness
      const M = c.M || (c.M = { sum: 0, n: 0, max: 0, slide: 0, spins: 0, wall: 0, contact: 0, spinFlag: false, wallCool: 0, startContacts: 0 });
      const beta = Math.abs(Math.atan2(vl, Math.max(Math.abs(vf), 20)));
      if (sp > 40) { M.sum += beta; M.n++; if (beta > M.max) M.max = beta; if (beta > 0.3) M.slide += dt; }
      if (raceT > 8 && c.mode === 'track') { M.vmin = Math.min(M.vmin == null ? 1e9 : M.vmin, sp); M.vmax = Math.max(M.vmax || 0, sp); M.v1 = (M.v1 || 0) + sp; M.v2 = (M.v2 || 0) + sp * sp; M.vn = (M.vn || 0) + 1; }
      if (beta > 1.0 && sp > 30 && !M.spinFlag) { M.spins++; M.spinFlag = true; } else if (beta < 0.5) M.spinFlag = false;
      M.wallCool = Math.max(0, M.wallCool - dt);
    }
    if (c.fuel > 0) c.fuel = Math.max(0, c.fuel - (0.25 * clamp(sp / 210, 0.25, 1.3) + 1.25 * thr * (1 - 0.25 * c.dr)) * dt * FUEL_BASE * c.T.fuelUse * (1 + 0.2 * c.style) * Math.max(0.35, 1 - 0.07 * REG.fuel * c.up.fuel) * (TR.def.burn || 1) * REG.burn * (trIs(c, 'fuel') ? 0.95 : trIs(c, 'thirsty') ? 1.06 : 1) * (1 + c.fx.burn));
    const w0 = c.wear;
    tyreWear(c, (0.0075 * (sp / 300) + 0.00015 * Math.min(90, Math.abs(vl))) * dt * WEAR_BASE * cp.wk * c.T.wk * heavy * (1 + (c.style < 0 ? 0.35 : 0.25) * c.style) * (c.order === 'attack' ? 1.08 : 1) * Math.max(0.3, 1 - 0.08 * REG.tyre * c.up.tyres) * (c.player ? Math.max(0.5, 1 - 0.03 * (c.drv.care - 3)) * (trIs(c, 'tyres') ? 0.9 : 1) * (trIs(c, 'tyrekiller') ? 1.12 : 1) : 1) * (trIs(c, 'smooth') ? 0.94 : trIs(c, 'hothead') ? 1.06 : trIs(c, 'brave') ? 1.04 : !c.player && trIs(c, 'tyres') ? 0.9 : 1) * (TR.def.wearK || 1) * REG.wear * (1 + c.fx.wear) * (1 + 3 * (c.setupLoss || 0)) * rainWear(c) * (1 + Math.max(0, c.temp - TEMP[c.tyre].hi) * 6) * (1 + 0.3 * (c.grain || 0)), inp, grip, vf, sp, dt);
    c.wearEMA = c.wearEMA == null ? 0.1 * cp.wk * (TR.def.wearK || 1) / (TOTAL / 215) : c.wearEMA + ((c.wear - w0) / dt - c.wearEMA) * Math.min(1, dt / 35);      // current wear per second, for the forecast
    const tk = TEMP[c.tyre];
    c.temp += (0.5 * tk.hk * (c.tyre === 'W' ? 1.4 + 1.0 * (c.wet || 0) : c.tyre === 'I' ? 1.2 + 1.3 * Math.max(0, 0.4 - (c.wet || 0)) : 1) * (c.temp < tk.lo ? 1.5 : 1) * (0.02 + 0.025 * Math.abs(vf) / 300 + 0.03 * Math.min(1.3, Math.abs(c.ayS || 0) / (GRIP_G * Math.max(0.2, grip) * dfk(Math.abs(vf)))) + 0.06 * Math.min(1, Math.abs(vl) / 80) + 0.04 * (inp.brk ? 1 : 0) + 0.07 * (c.dirty || 0) + 0.012 * c.style + (tk.b || 0)) - tk.kc * (c.temp - (TR.def.ambient - (c.tyre === 'W' ? 0.06 : 0.18) * (c.wet || 0)))) * dt;

    if (c.tyre !== 'W' && c.tyre !== 'I') {      // graining: a cold tyre pushed while it slides tears little rolls of rubber off its surface, and loses grip until they wear away again
      const cold = clamp((tk.lo + 0.04 - c.temp) / 0.2, 0, 1), slip = Math.min(1, Math.abs(vl) / 25) * Math.min(1, sp / 140);
      if (!c.tg) { c.tg = [0, 0, 0, 0]; c.tb = [0, 0, 0, 0]; }
      for (let k = 0; k < 4; k++) {      // each tyre runs at its own temperature: the hard-worked ones hotter, the lazy ones colder
        const tt = c.temp + 0.3 * (((c.twL && c.twL[k]) || 1) - 1), ck = clamp((tk.lo + 0.04 - tt) / 0.2, 0, 1);
        c.tg[k] = clamp(c.tg[k] + (2.2 * ck * slip * (1 + 0.4 * c.style) - (tt >= tk.lo ? 0.022 : 0.006)) * dt, 0, 1);      // graining: cold and sliding
        c.tb[k] = clamp(c.tb[k] + Math.max(0, tt - tk.hi - 0.03) * OVT.blis * dt, 0, 1);      // blistering: too hot for too long, and it does not heal
      }
      c.grain = (c.tg[0] + c.tg[1] + c.tg[2] + c.tg[3]) / 4;
    }
    if (c.lockT > 0 && sp > 40) { paintRubber.dirty = true; for (const g of [sg, tg]) { g.fillStyle = 'rgba(0,0,0,.22)'; for (const sgn of [-1, 1]) g.fillRect(c.x + fx * 8 + rx * 5 * sgn - 1, c.y + fy * 8 + ry * 5 * sgn - 1, 2.6, 2.6); } if (Math.random() < 0.5) parts.push({ x: c.x + fx * 8, y: c.y + fy * 8, l: 0, w: 1 }); }
    if (Math.abs(vl) > 55 && sp > 80) {
      paintRubber.dirty = true; for (const g of [sg, tg]) { g.fillStyle = 'rgba(0,0,0,.16)'; for (const sgn of [-1, 1]) g.fillRect(c.x - fx * 9 + rx * 5 * sgn - 1, c.y - fy * 9 + ry * 5 * sgn - 1, 2.4, 2.4); }
    }

    // progress
    const s = ((l.s % TOTAL) + TOTAL) % TOTAL;
    let ds = s - c.s; if (ds > TOTAL / 2) ds -= TOTAL; if (ds < -TOTAL / 2) ds += TOTAL;
    if (ds > 0 && c.s < TR.trapS && s >= TR.trapS) c.trap = Math.max(c.trap, Math.hypot(c.vx, c.vy) * 0.9);
    c.D += ds; c.s = s;
    { let z = null, rel = 0;                           // DRS opens by itself on a DRS straight when you are within one second of the car in front
      for (const zz of TR.drsZones || []) { const rr = (((c.s - zz.s0) % TOTAL) + TOTAL) % TOTAL; if (rr < zz.len) { z = zz; rel = rr; break; } }
      if (true) {
        if (!z || (inp && inp.brk > 0.5) || c.mode !== 'track') { c.drs = false; if (!z) c.drsChk = false; }
        else if (!c.drsChk && raceT > 8 && drsOn()) {         // not on the standing start, but from the first lap and in the rain
          c.drsChk = true;
          if (!qualiRun && c.mode === 'track' && !(ev.sc && ev.sc.active) && c.dmg < 0.6) {
            const sp = Math.hypot(c.vx, c.vy);
            for (const o of cars) { if (o === c || o.finished || o.mode !== 'track') continue; const tg = trkGap(o, c); if (tg > 0 && tg / Math.max(150, sp) < 1.0) { c.drs = true; break; } }      // any car within a second on the track, a backmarker too
          }
        }
      } }
    ersStep(c, dt, inp); brakeStep(c, dt, inp ? inp.brk || 0 : 0, Math.hypot(c.vx, c.vy));
    if (qualiRun && c.player && c.D >= TOTAL) { finishQuali(raceT - (c.D - TOTAL) / Math.max(60, Math.hypot(c.vx, c.vy))); return; }
    const lapNow = Math.floor(c.D / TOTAL);
    if (lapNow > c.lapsDone && c.D >= 0) {
      if (c.lapsDone >= 0) {
        c.last = raceT - c.lapStart; if (c.best == null || c.last < c.best) c.best = c.last;
        if (state === 'race' && !qualiRun && gameMode === 'season' && HIST.lore && cars.length > 1) { const tr = HIST.lore.tracks[TR.def.name]; if (tr && tr.rec && c.last < tr.rec.t && (frame.recBest == null || c.last < frame.recBest)) { frame.recBest = c.last; feedAdd((c.player ? 'You' : c.T.drvName || c.name) + ' beat the lap record: ' + fmt(c.last), 'ps', c.player); } }
        (c.lapTimes || (c.lapTimes = [])).push(c.last);
        { const ew = (c.wear + (c.wear0L ?? c.wear)) / 2 + (c.cliffOff || 0), K = c.km || (c.km = { cl: 0, clT: 0, slow: [] }); c.wear0L = c.wear;
          if ('SMH'.includes(c.tyre) && ew >= 0.6 && c.last) { K.cl++; K.clT += c.last * Math.max(0, 1 / Math.sqrt(wearGrip(ew)) - 1 / Math.sqrt(wearGrip(0.58))); } }
        (c.lapLog || (c.lapLog = [])).push({ lap: c.lapsDone, t: c.last, pos: order().indexOf(c) + 1, tyre: c.tyre, wear: c.wear, pit: c.pitFlag || null, fuel: c.fuel }), c.pitFlag = null;
        if (c.player) toast('Lap ' + c.lapsDone + '  ' + fmt(c.last), '#e9edf2');
        c.paceMul = 1 + (Math.random() - .5) * 2 * c.T.v * (OVT.lapv || 1);
      }
      if (c.stopMark === c.pitStops && c.wearMark != null && !c.lapSlow) {
        const dw = c.wear - c.wearMark, df = c.fuelMark - c.fuel;
        if (dw > 0) { c.wearRate = c.wearRate ? 0.5 * c.wearRate + 0.5 * dw : dw; const lf = (curDef().life || {})[c.tyre]; if (lf) { const k = dw / (0.6 / lf); c.wearRatio = c.wearRatio ? 0.5 * c.wearRatio + 0.5 * k : k; } }      // how fast this car wears its tyres compared with the circuit's norm (works across compounds)
        if (df > 0) c.fuelRate = c.fuelRate ? 0.5 * c.fuelRate + 0.5 * df : df;
      }
      c.wearMark = c.wear; c.fuelMark = c.fuel; c.stopMark = c.pitStops; c.lapSlow = !!(ev.sc && ev.sc.active);
      c.lapsDone = lapNow; c.lapStart = raceT; if (!c.player && state === 'race' && !qualiRun) aiWall(c);
    }
    if (!c.finished && c.D >= (c.endD || LAPS * TOTAL)) {
      c.finished = true; c.finishT = raceT; c.place = ++finishedCount; c.finLaps = Math.round((c.endD || LAPS * TOTAL) / TOTAL);
      if (finishedCount === 1) { firstFinishAt = raceT; cars.forEach((o) => { if (o !== c && !o.finished && !o.retired) o.endD = Math.min(LAPS * TOTAL, Math.max(o.D + 1, Math.ceil(o.D / TOTAL) * TOTAL)); });
        cars.filter((o) => o !== c && !o.finished && !o.retired && c.D - o.D > TOTAL).sort((a, b) => b.D - a.D).forEach((o) => { o.finished = true; o.finishT = raceT; o.place = ++finishedCount; o.finLaps = Math.floor(o.D / TOTAL); if (o.used.size < 2 && !hasWet(o.used)) penalize(o, 10, 'two different compounds are required'); if (o.player) { o.auto = true; finishRace(); } }); }      // lapped cars are flagged with the winner: no extra lap       // everyone else finishes the lap they are on
      if (c.used.size < 2 && !hasWet(c.used)) penalize(c, 10, 'two different compounds are required');
      if (c.player) { c.auto = true; finishRace(); }
    }
  }
  function penalize(c, sec, why) { c.pen += sec; (c.penLog = c.penLog || []).push({ sec, why, lap: Math.max(1, Math.floor(c.D / TOTAL) + 1) }); tevent('penalty', '+' + sec + ' s ' + why, c); (window.__pen = window.__pen || []).push([c.name, sec, why, Math.round(c.x / 3.2), Math.round(c.y / 3.2)]); if (c.player) toast('+' + sec + 's penalty: ' + why, '#ef476f'); }
  // Side by side, a car that moves across onto the one alongside breaks its own front wing on the other car's wheel (and can puncture that tyre).
  // The stewards call it causing a collision. Returns true when it was such a contact.
  function sideContact(a, b, nx, ny, rel) {
    if (state !== 'race' || qualiRun || raceT < 6 || a.mode !== 'track' || b.mode !== 'track' || a.pitting || b.pitting || (ev.sc && ev.sc.active)) return false;
    const ca = Math.cos(a.a), sa = Math.sin(a.a), lat = Math.abs(nx * -sa + ny * ca), dl = (b.x - a.x) * ca + (b.y - a.y) * sa;
    if (lat < 0.6 || Math.abs(dl) > 17) return false;                   // a touch side to side, with the cars overlapping
    const rx = -sa, ry = ca, sd = (b.x - a.x) * rx + (b.y - a.y) * ry > 0 ? 1 : -1;
    const va = (a.vx * rx + a.vy * ry) * sd, vb = -(b.vx * rx + b.vy * ry) * sd;      // how fast each car is moving sideways toward the other (not its speed along the track)
    const o = va > vb ? a : b, v = o === a ? b : a, vo = Math.max(va, vb), vv = Math.min(va, vb);
    if (vo < 8 || vo < vv + 5) return false;                            // both squeezing: a racing incident, no blame
    if (Math.random() > clamp((-rel - 10) / 45, 0.12, 1)) return false;      // a light brush of wheels usually does no harm
    if (window.__scl) window.__scl.push({ t: +raceT.toFixed(1), o: o.name, v: v.name, vo: Math.round(vo), vv: Math.round(vv), rel: Math.round(rel), dl: Math.round(dl), g: Math.round(trkGap(v, o)), dlat: Math.round(v.lat - o.lat), oPass: o.passId === v.name ? 1 : 0, vPass: v.passId === o.name ? 1 : 0, oDef: o.defT > 0 ? 1 : 0, oErr: o.err > 0 ? 1 : 0, oLock: o.lockT > 0 ? 1 : 0, oSnap: (o.snapT || 0) > 0 ? 1 : 0, oBlue: o.blueT > 0 ? 1 : 0, oCurv: +(curvAhead(o.s, 60) * 1000).toFixed(1), oSp: Math.round(Math.hypot(o.vx, o.vy)), vSp: Math.round(Math.hypot(v.vx, v.vy)), oPit: o.callPit ? 1 : 0, oW: o.w ? +o.w.toFixed(2) : 0 });
    const hit = clamp(-rel / 70, 0.3, 1.2);
    o.wing = Math.min(1, (o.wing || 0) + (0.25 + 0.35 * Math.random()) * hit); o.wingBy = v.name; o.nWing = (o.nWing || 0) + 1;
    const ov = Math.cos(v.a), sv = Math.sin(v.a), side = ((o.x - v.x) * -sv + (o.y - v.y) * ov) > 0 ? 1 : 0, front = ((o.x - v.x) * ov + (o.y - v.y) * sv) > 0 ? 0 : 2;      // the wheel of the other car that was hit
    let punct = false;
    if (Math.random() < 0.22 * hit) { tySync(v); v.tw[front + side] = 1; v.twAgg = v.wear = tyAgg(v.tw); punct = true; v.puncT = raceT; }
    hurt(o, 0.03 * hit); hurt(v, 0.015 * hit); if (o.wing > 0.3 || hit > 0.8) dropDebris(o, o.wing > 0.6 ? 3 : 2);
    const txt = 'moved across on ' + v.name + ' side by side and broke the front wing' + (punct ? ', and gave ' + v.name + ' a puncture (' + TYRE_POS[front + side] + ')' : '');
    tevent('contact', txt, o); feedAdd(o.name + ' ' + txt, 'err', o === P || v === P);
    if (raceT > 25 && o.penCool <= 0) { o.penCool = 8; penalize(o, 5, 'causing a collision: moved across on a car alongside'); }
    if (o === P) { toast('FRONT WING DAMAGED', '#ef476f'); radio(o.wing > 0.4 ? 'We broke the front wing on ' + v.name + '. Box for a new nose' : 'Front wing damage, the car will understeer. We can change the nose at the stop', '#ef476f'); }
    if (v === P && punct) { toast('PUNCTURE  ·  ' + TYRE_POS[front + side], '#ef476f'); radio(o.name + ' turned in on us. Puncture, ' + TYRE_POS[front + side] + '. Box now', '#ef476f'); }
    return true;
  }
  // Debris: carbon fibre left on the track after contact. Cars that run over it can get a puncture; the sector is under yellow flags
  // (no overtaking, lift a little) until the marshals clear it. A big mess brings out the virtual safety car.
  function dropDebris(c, n) {
    if (!ev.debris || state !== 'race' || qualiRun) return;
    ev.debris.push({ s: c.s, lat: c.lat, n: n || 2, t: raceT, life: rnd(22, 40), hit: {}, seed: Math.random() * 1000 });
    feedAdd('Debris on the track after ' + c.name + '\'s contact: yellow flags', 'err', c === P);
    if ((n || 2) >= 3 && eventsOn && ev.sc && !ev.sc.active && !ev.sc.done && !ev.sc.vscDone && Math.random() < 0.35 && leaderLap() < LAPS - 1.5) startSC(ev.sc, true);
  }
  function debrisTick() {
    if (!ev.debris || !ev.debris.length) return;
    for (const d of ev.debris) for (const c of cars) {
      if (c.mode !== 'track' || c.finished || d.hit[c.name]) continue; let g = c.s - d.s; g -= TOTAL * Math.round(g / TOTAL);
      if (Math.abs(g) < 8 && Math.abs(c.lat - d.lat) < 9) { d.hit[c.name] = 1; if (Math.random() < 0.045 * d.n) { tySync(c); const k = (c.lat > d.lat ? 0 : 1) + (Math.random() < 0.5 ? 0 : 2); c.tw[k] = 1; c.twAgg = c.wear = tyAgg(c.tw); c.puncT = raceT; tevent('failure', 'puncture from debris, ' + TYRE_POS[k], c); feedAdd(c.name + ': puncture from the debris', 'err', c === P); if (c.player) { toast('PUNCTURE  ·  ' + TYRE_POS[k] + ' from debris', '#ef476f'); radio('Puncture from the debris, ' + TYRE_POS[k] + '. Box now', '#ef476f'); } } }
    }
    const before = ev.debris.length; ev.debris = ev.debris.filter((d) => raceT - d.t < d.life); if (ev.debris.length < before) feedAdd('Debris cleared: green flag', 'ps', false);
  }
  const debrisNear = (c, ahead) => { if (!ev.debris || !ev.debris.length) return null; for (const d of ev.debris) { let g = d.s - c.s; g -= TOTAL * Math.round(g / TOTAL); if (g > -20 && g < ahead) return { d, g }; } return null; };
  function hurt(c, amt) {
    if (amt <= 0) return;
    if (c.dmg < 0.02) c.pull = Math.random() < 0.5 ? 1 : -1;
    c.dmg = Math.min(1, c.dmg + amt * (1 + c.fx.dmg) * Math.max(0.3, 1 - 0.08 * REG.chassis * c.up.chassis));
    if (c.player && amt > 0.04) toast('Impact!  car health ' + Math.round((1 - c.dmg) * 100) + '%', '#ef476f');
  }
  function pitLogic(c, dt) {
    c.pitCool = Math.max(0, c.pitCool - dt);
    const inBox = c.x > BOX.x0 + 3 && c.x < BOX.x1 - 3 && c.y > BOX.y0 + 4 && c.y < BOX.y1 - 4;
    if (!c.pitting) {
      if (inBox && Math.hypot(c.vx, c.vy) < 16 && c.pitCool === 0 && !c.finished) { c.pitting = true; c.pitT = 0; c.vx = c.vy = 0; }
      return false;
    }
    c.vx = c.vy = 0; c.pitT += dt;
    crewWork(c, dt, TANK); c.tyre = c.nextTyre; c.temp = tyreBlanket(c.tyre); c.grain = 0; c.used.add(c.tyre); c.wearEMA = null;
    if (c.pitT > 0.9 && playerInput().thr) {
      c.pitting = false; c.pitCool = 2.5; c.pitStops++; c.userTyre = c.userFuel = false; c.pitTotal += c.pitT; c.lastPitD = c.D; c.power = 1; if (c.player) lastPitCall = { tyre: c.tyre, fuel: c.fuelTarget };
      toast('Out in ' + c.pitT.toFixed(1) + 's  ·  fuel ' + Math.round(c.fuel) + '%', '#3ddc97');
    }
    return true;
  }
  function computeDraft() {
    for (const c of cars) {
      let best = 0;
      if (!c.pitting && c.mode !== 'stop') {
        const fx = Math.cos(c.a), fy = Math.sin(c.a);
        for (const o of cars) {
          if (o === c || o.mode === 'stop') continue;
          const dx = o.x - c.x, dy = o.y - c.y, f = dx * fx + dy * fy;
          if (f < 10 || f > 150) continue;
          if (Math.abs(-dx * fy + dy * fx) > 18) continue;
          best = Math.max(best, 1 - f / 150);
        }
      }
      c.draft = best; c.dr += (best - c.dr) * 0.1;
    }
  }
  const ghosts = new Map();      // car pairs that have been overlapping too long pass through each other
  // contacts: each car is three overlapping discs along its body, so side-swipes and rear hits push the right end and spin the car
  const DISC = [-6, 0, 6], DR = 5.6;
  function collide(h) {
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      if (a.spin || b.spin || a.parked || b.parked) continue;
      const ddx = b.x - a.x, ddy = b.y - a.y, dc = Math.hypot(ddx, ddy);
      const key = i * 10 + j; let gs = ghosts.get(key); if (!gs) { gs = { t: 0, g: false }; ghosts.set(key, gs); }
      if (dc > 40) { gs.touch = false; gs.t = 0; gs.g = false; continue; }
      if (gs.g) { if (dc > 34) gs.g = false; else continue; }
      if (a.finished || b.finished) continue;      // a car on its cool-down lap is out of the race: it can neither collect nor cause a collision
      if ((inPit(a.x, a.y) && inPit(b.x, b.y)) || ((a.mode !== 'track' || b.mode !== 'track') && (inPit(a.x, a.y) || inPit(b.x, b.y)))) continue;   // no jams in the pit lane
      const ca = Math.cos(a.a), sa = Math.sin(a.a), cb = Math.cos(b.a), sb = Math.sin(b.a);
      let best = 0, nx = 0, ny = 0, px = 0, py = 0;
      for (const da of DISC) for (const db of DISC) {
        const ax = a.x + ca * da, ay = a.y + sa * da, bx = b.x + cb * db, by = b.y + sb * db;
        const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy), pen = 2 * DR - d;
        if (pen > best && d > 0.01) { best = pen; nx = dx / d; ny = dy / d; px = (ax + bx) / 2; py = (ay + by) / 2; }
      }
      if (best <= 0) { gs.t = Math.max(0, gs.t - 2 * h); if (dc > 30) gs.touch = false; continue; }
      if (Math.hypot(b.vx - a.vx, b.vy - a.vy) < 40) gs.t += h; else gs.t = Math.max(0, gs.t - h);
      if (gs.t > 2.5) { gs.g = true; gs.t = 0; continue; }          // last resort for two cars wedged together
      const ia = a.pitting ? 0 : 1, ib = b.pitting ? 0 : 1, sm = ia + ib || 1;
      a.x -= nx * best * ia / sm; a.y -= ny * best * ia / sm; b.x += nx * best * ib / sm; b.y += ny * best * ib / sm;
      const rax = px - a.x, ray = py - a.y, rbx = px - b.x, rby = py - b.y, wa = a.w || 0, wb = b.w || 0;
      const vax = a.vx - wa * ray, vay = a.vy + wa * rax, vbx = b.vx - wb * rby, vby = b.vy + wb * rbx;      // velocity of each body at the contact point
      const rvx = vbx - vax, rvy = vby - vay, rel = rvx * nx + rvy * ny;
      if (!gs.touch && rel < -12) { gs.touch = true; a.lastHitT = b.lastHitT = raceT; if (rel < -45 && raceT > 8 && !a.pitting && !b.pitting) addGrudge(a, b, rel < -90 ? 0.45 : 0.25, 'contact'); for (const q of [a, b]) if (q.M) { q.M.contact++; if (raceT < 12) q.M.startContacts++; } if (window.__cts) { const rv = Math.hypot(b.vx - a.vx, b.vy - a.vy), dh = Math.abs(wrapPi(a.a - b.a)), lo = Math.abs((b.x - a.x) * Math.cos(a.a) + (b.y - a.y) * Math.sin(a.a)), la = Math.abs(-(b.x - a.x) * Math.sin(a.a) + (b.y - a.y) * Math.cos(a.a)); window.__cts.push([+raceT.toFixed(0), Math.round(rv), +dh.toFixed(2), Math.round(lo), Math.round(la), Math.round(Math.hypot(a.vx, a.vy)), ev.sc && ev.sc.active ? 1 : 0, Math.floor(((((a.s % TOTAL) + TOTAL) % TOTAL) / TOTAL) * 40), ...[a, b].sort((x, y) => x.D - y.D).map((q) => (q.passId ? 'P' : '') + (q.dive ? 'D' : '') + ((q.brkS || 0) > 0.3 ? 'B' : '') + (q.drs ? 'R' : '') + '|' + Math.round(Math.hypot(q.vx, q.vy)))]); } }
      if (rel < -12 && raceT - (gs.sideT || -99) > 3) { if (sideContact(a, b, nx, ny, rel)) gs.sideT = raceT; }
      if (rel < -70 && !a.pitting && !b.pitting && !(ev.sc && ev.sc.active)) { const hit = Math.abs(wrapPi(a.a - b.a)) > 0.25 ? (Math.random() < 0.5 ? a : b) : (a.D > b.D ? a : b), lap1 = raceT < 40 && hit.D < TOTAL;
        if (Math.random() < (window.__hitSpinP != null ? window.__hitSpinP : (lap1 ? 0.3 : 0.12) * clamp((-rel - 70) / 80, 0.3, 1)) && startSpin(hit, (hit.wet || 0) > 0.3)) tevent('contact', 'was tipped into a spin' + (lap1 ? ' on lap 1' : ''), hit); }
      if (rel < -110) { hurt(a, (-rel - 110) / 1500); hurt(b, (-rel - 110) / 1500); if (rel < -150 && raceT - (ev.lastDebT || -99) > 8) { ev.lastDebT = raceT; dropDebris(a.D < b.D ? a : b, rel < -220 ? 3 : 2); } }
      if (rel < -90 && !a.pitting && !b.pitting) { const f = a.D < b.D ? a : b, fr = f === a ? b : a; if (f.penCool <= 0 && Math.hypot(f.vx, f.vy) > 80 && Math.hypot(f.vx, f.vy) > Math.hypot(fr.vx, fr.vy) + 28) { f.penCool = 6; penalize(f, 2, 'caused a collision'); } }
      if (rel < 0) {
        const cra = rax * ny - ray * nx, crb = rbx * ny - rby * nx;
        const jn = -(1 + 0.15) * rel / (ia + ib + ia * cra * cra / YAWK + ib * crb * crb / YAWK);
        a.vx -= nx * jn * ia; a.vy -= ny * jn * ia; b.vx += nx * jn * ib; b.vy += ny * jn * ib;
        if (NEWP) { a.w = wa - ia * cra * jn / YAWK * 0.8; b.w = wb + ib * crb * jn / YAWK * 0.8; }
        const tx = -ny, ty = nx, rt = rvx * tx + rvy * ty;           // scraping friction along the contact
        const jt = clamp(-rt * 0.5 / (ia + ib + 1e-6), -0.25 * jn, 0.25 * jn);
        a.vx -= tx * jt * ia; a.vy -= ty * jt * ia; b.vx += tx * jt * ib; b.vy += ty * jt * ib;
      }
    }
  }

  // ---------- Flow ----------
  function order() {
    return cars.slice().sort((a, b) => {
      if (a.finished && b.finished) return ((b.finLaps || LAPS) - (a.finLaps || LAPS)) || (a.place - b.place);
      if (a.finished) return -1; if (b.finished) return 1;
      return b.D - a.D;
    });
  }
  function toast(text, color) { toastMsg = { text, color, until: performance.now() + 2600 }; }
  function fmt(t) { if (t == null) return '–'; const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2); }
  function finishRace() { over = true; resultAt = raceT; toast('Chequered flag!  Waiting for the field...', '#3ddc97'); }
  function analysisHtml(c) {                           // lap by lap: where the race was won and lost
    const L = (c.lapLog || []).filter((l) => l.lap >= 1); if (L.length < 2) return '';
    const W = 320, H = 96, n = L.length, X = (i) => 14 + (W - 28) * (n === 1 ? 0 : i / (n - 1)), Y = (p) => 10 + (H - 24) * ((p - 1) / 7);
    const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; }, base = med(L.filter((l) => !l.pit).map((l) => l.t));
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block" role="img" aria-label="Position by lap">';
    for (let p = 1; p <= 8; p += 1) svg += '<line x1="14" x2="' + (W - 14) + '" y1="' + Y(p) + '" y2="' + Y(p) + '" stroke="rgba(255,255,255,.07)"/>' + (p % 2 ? '<text x="2" y="' + (Y(p) + 3) + '" font-size="8" fill="#8b95a3">' + p + '</text>' : '');
    svg += '<polyline fill="none" stroke="#ffb703" stroke-width="2" points="' + L.map((l, i) => X(i) + ',' + Y(l.pos)).join(' ') + '"/>';
    L.forEach((l, i) => { svg += '<circle cx="' + X(i) + '" cy="' + Y(l.pos) + '" r="' + (l.pit ? 4 : 2) + '" fill="' + (l.pit ? '#ef476f' : '#ffb703') + '"/>'; if (i % Math.ceil(n / 8) === 0 || i === n - 1) svg += '<text x="' + X(i) + '" y="' + (H - 2) + '" font-size="8" text-anchor="middle" fill="#8b95a3">' + l.lap + '</text>'; });
    svg += '</svg>';
    const stops = L.map((l, i) => l.pit ? { i, l } : null).filter(Boolean).map(({ i, l }) => { const prev = i ? L[i - 1].pos : l.pos, loss = Math.max(0, l.t - base); return '<li>Lap ' + l.lap + ' stop: <b>' + l.pit.stat.toFixed(1) + ' s</b> in the box, about <b>' + loss.toFixed(0) + ' s</b> lost · P' + prev + ' → P' + l.pos + ' · now on ' + COMP[l.tyre].name + '</li>'; }).join('');
    const pens = (c.penLog || []).map((p) => '<li>+' + p.sec + ' s · ' + p.why + ' (lap ' + p.lap + ')</li>').join('');
    const gained = L[0].pos - L[n - 1].pos, best = Math.min(...L.map((l) => l.t)), cons = Math.sqrt(med(L.filter((l) => !l.pit).map((l) => (l.t - base) ** 2)));
    return '<summary class="lab" style="cursor:pointer">Race analysis</summary>' + svg + '<p class="dim" style="margin:4px 0 6px">Position by lap, red dots are pit stops. Lap ' + L[0].lap + ' to ' + L[n - 1].lap + ': ' + (gained > 0 ? gained + ' places gained' : gained < 0 ? -gained + ' places lost' : 'same place') + '. Typical lap ' + fmt(base) + ', best ' + fmt(best) + ', spread about ±' + cons.toFixed(1) + ' s.</p>' +
      (stops ? '<div class="lab">Pit stops</div><ul class="rep">' + stops + '</ul>' : '') + (pens ? '<div class="lab" style="margin-top:6px">Penalties</div><ul class="rep">' + pens + '</ul>' : '');
  }
  function rivalOf() {                                 // your rival this season: the driver you keep tangling with, and fighting for the same places
    if (!seasonOn || !season || !season.rivals || !P) return null; let best = null, bs = 0;
    for (const [n, r] of Object.entries(season.rivals)) { const o = cars.find((x) => x.name === n), g = o ? grudge(P, o) : 0, sc = r.inc * 3 + g * 5 + Math.max(0, 3 - Math.abs((season.pts[n] || 0) - (season.pts.You || 0)) / 4); if ((r.inc >= 1 || g >= 0.4) && sc > bs) { bs = sc; best = { name: n, ...r, g }; } }
    return best;
  }
  function rivalHtml() {
    const r = rivalOf(); if (!r) return '';
    const you = r.behind, them = r.ahead, h2h = you > them ? you + '–' + them + ' to you' : them > you ? them + '–' + you + ' to ' + r.name : 'level at ' + you + '–' + them;
    return '<p class="dim" style="margin:2px 0 6px"><b style="color:#ef476f">Rivalry · ' + r.name + '</b>: ' + r.inc + ' incident' + (r.inc === 1 ? '' : 's') + ' this season' + (r.last ? ' (the last at ' + r.last + ')' : '') + ' · head to head ' + h2h + (r.g >= 0.5 ? ' · they will race you hard next time' : '') + '</p>';
  }
  function cycHtml() {                                 // pit cycles against nearby rivals: the undercuts and overcuts that worked, and the ones that did not
    const L = (SW && SW.out) || []; if (!L.length) return '';
    const won = L.filter((x) => x.won), lost = L.filter((x) => !x.won), how = (x) => x.first === 'you' ? (x.won ? 'undercut' : 'stopped first') : (x.won ? 'overcut' : 'their undercut');
    return '<li class="dim">Pit cycles: ' + [won.length ? 'came out ahead of ' + won.map((x) => '<b>' + x.name + '</b> (' + how(x) + ')').join(', ') : '', lost.length ? 'came out behind ' + lost.map((x) => '<b>' + x.name + '</b> (' + how(x) + ')').join(', ') : ''].filter(Boolean).join(' · ') + '</li>';
  }
  function whyHtml(c, ranked, pos) {                   // where the places came from: start, overtakes, stops, retirements, penalties
    if (c.retired || !c.gridPos) return '';
    const ps = TEL ? TEL.events.filter((e) => e.type === 'pass' && e.t > 12) : [], made = ps.filter((e) => e.car === c.name).length, lost = ps.filter((e) => e.victim === c.name).length;
    const lp = c.launchPos || c.gridPos, start = c.gridPos - lp, ret = cars.filter((x) => x.retired && x.retAhead).length;
    const mine = c.finishT + c.pen, pens = c.finished && c.pen ? ranked.filter((x) => x !== c && x.finished && (x.finLaps || LAPS) === (c.finLaps || LAPS) && x.finishT + x.pen < mine && x.finishT + x.pen > c.finishT).length : 0;
    const total = c.gridPos - pos, rec = (c.penLog || []).filter((p) => /recovered/.test(p.why)).length, K = (SW && SW.cnt) || { track: made - lost, mine: 0, theirs: 0, sc: 0, ret };
    const other = total - start - K.track - K.mine - K.theirs - K.sc - K.ret + pens;      // whatever is left: lapped cars, the finishing order, swaps too quick to classify
    const sg = (n) => '<b style="color:' + (n > 0 ? '#3ddc97' : n < 0 ? '#ef476f' : '#8b95a3') + '">' + (n > 0 ? '+' + n : n < 0 ? '−' + -n : '±0') + '</b>';
    const rows = [[start, 'the start: P' + c.gridPos + ' to P' + lp + ' by the first corner'], [K.track, 'racing on track: ' + (K.up ?? made) + ' place' + ((K.up ?? made) === 1 ? '' : 's') + ' taken, ' + (K.down ?? lost) + ' lost'],
      [K.mine, 'your pit stops: places lost in the pit lane on your ' + c.pitStops + ' stop' + (c.pitStops === 1 ? '' : 's') + (rec ? ' (and ' + (rec > 1 ? rec + ' recoveries' : 'a recovery') + ' after stopping on track)' : '')],
      [K.theirs, 'rivals\' pit stops: places you picked up while others stopped'], [K.sc, 'the safety car: stops made under it, yours and theirs'], [K.ret, 'retirements of cars ahead']];
    if (pens) rows.push([-pens, 'penalties (+' + c.pen + ' s)']);
    if (other) rows.push([other, 'other: lapped cars and the finishing order']);
    const shown = rows.filter((r, i) => i < 2 || r[0]);
    const big = rows.filter((r) => r[0]).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]))[0];
    const bests = cars.filter((x) => x.best && isFinite(x.best)).map((x) => x.best).sort((a, b) => a - b), pr = c.best && isFinite(c.best) ? bests.indexOf(c.best) + 1 : 0;
    const errs = TEL ? TEL.events.filter((e) => e.car === c.name && (e.type === 'lockup' || e.type === 'mistake')).length : 0;
    const extra = [pr ? 'fastest lap ranking: <b>' + pr + ' of ' + bests.length + '</b>' : '', errs ? errs + ' driver mistake' + (errs > 1 ? 's' : '') : 'no driver mistakes', c.tlN ? 'track limits ' + c.tlN + (c.tlN > 3 ? ' (' + (c.tlN - 3) + ' penalised)' : '') : ''].filter(Boolean).join(' · ');
    const calls = (c.decisions || []).map((d) => 'lap ' + d.lap + ': ' + d.pick.toLowerCase()).join(' · ');
    return '<div class="lab" style="margin-top:8px">Why P' + pos + (total ? ' (' + (total > 0 ? total + ' place' + (total > 1 ? 's' : '') + ' gained' : -total + ' place' + (total < -1 ? 's' : '') + ' lost') + ' from P' + c.gridPos + ')' : ' (same as on the grid)') + '</div>' +
      '<ul class="rep">' + shown.map((r) => '<li>' + sg(r[0]) + ' ' + r[1] + '</li>').join('') + cycHtml() + '<li class="dim">' + extra + '</li>' + (calls ? '<li class="dim">Your calls: ' + calls + '</li>' : '') + '</ul>' +
      (big ? '<p class="dim" style="margin:2px 0 6px">The biggest factor was <b>' + big[1].split(':')[0] + '</b>.</p>' : '') + rivalHtml();
  }
  function keyHtml(c) {                 // the race's key moments for this car: tyres past the cliff, slow stops, safety-car stops, pit cycles, mistakes
    if (!c || !c.gridPos) return '';
    const K = c.km || { cl: 0, clT: 0 }, st = c.stopLog || [], it = [], bad = (t) => '<b style="color:#ef476f">' + t + '</b>', good = (t) => '<b style="color:#3ddc97">' + t + '</b>';
    if (K.cl) it.push(bad('−' + K.clT.toFixed(1) + ' s') + ' ' + K.cl + ' lap' + (K.cl > 1 ? 's' : '') + ' on tyres past the cliff');
    st.forEach((x) => { const lost = (x.slow || 0) + (x.wait || 0); if (lost >= 1) it.push(bad('−' + lost.toFixed(1) + ' s') + ' slow stop on lap ' + x.lap + (x.slow ? ': a wheel nut stuck' : ': queued behind your other car')); });
    st.filter((x) => x.sc).forEach((x) => it.push(good('✓') + ' stopped under the safety car on lap ' + x.lap + ': a cheap stop'));
    if (c === P) {      // pit cycles against cars close by: the two closest calls, and a count of the rest
      const L = ((SW && SW.out) || []).filter((x) => x.gap == null || x.gap < 20).sort((a, b) => (a.gap ?? 9) - (b.gap ?? 9));
      L.slice(0, 2).forEach((x) => { const t = x.first === 'you' ? (x.won ? 'undercut ' + x.name : 'stopped before ' + x.name + ' and came out behind') : (x.won ? 'overcut ' + x.name : x.name + ' undercut you'); it.push((x.won ? good('✓') : bad('✗')) + ' ' + t + ' on lap ' + (x.lap || '?') + (x.gap != null ? ': ' + x.gap.toFixed(1) + ' s ' + (x.won ? 'ahead' : 'behind') + ' after the stops' : '')); });
      if (L.length > 2) { const w = L.slice(2).filter((x) => x.won).length; it.push('<span class="dim">' + (L.length - 2) + ' more pit cycle' + (L.length > 3 ? 's' : '') + ': ' + w + ' won, ' + (L.length - 2 - w) + ' lost</span>'); }
    }
    const errs = TEL ? TEL.events.filter((e) => e.car === c.name && (e.type === 'lockup' || e.type === 'mistake')) : [];
    if (errs.length) it.push(bad(errs.length + ' mistake' + (errs.length > 1 ? 's' : '')) + ' (lap ' + [...new Set(errs.map((e) => e.lap))].join(', ') + ')');
    return '<div class="lab" style="margin-top:8px">Key moments</div><ul class="rep">' + (it.length ? it.map((x) => '<li>' + x + '</li>').join('') : '<li class="dim">A clean race: no laps past the cliff, no slow stops, no mistakes.</li>') + '</ul>';
  }
  function showResults() {
    resultAt = null; const wkDone = WK; WK = null; window.__lastWk = wkDone;
    const c = P, ranked = cars.slice().sort((a, b) => (a.finished && b.finished) ? ((b.finLaps || LAPS) - (a.finLaps || LAPS)) || ((a.finishT + a.pen) - (b.finishT + b.pen)) : a.finished ? -1 : b.finished ? 1 : b.D - a.D);
    const pos = ranked.indexOf(c) + 1, suffix = ['th', 'st', 'nd', 'rd'][pos > 3 ? 0 : pos];
    const names = ranked.map((x) => x.name); if (seasonOn) season.lastOrder = names; else quickLast = names;
    $('rTitle').textContent = c.retired ? 'Retired · ' + c.retired : pos === 1 ? 'Victory' : pos + suffix + ' place';
    const aw = awardsData(), rep = seasonOn ? settleSeason(ranked, pos, aw) : null;
    $('rAwards').innerHTML = awardsHtml(aw);
    $('rReport').innerHTML = rep ? rep.html : ''; const fin = seasonOn && season.done;
    $('againBtn').textContent = fin ? 'New season · keep my team' : seasonOn ? 'Next race' : 'Race again'; $('menuBtn').hidden = seasonOn; $('rGarage').hidden = true; $('contBtn').hidden = seasonOn; $('contBtn').textContent = 'Continue season'; $('newBtn').hidden = seasonOn && !fin; $('newBtn').textContent = fin ? 'New career' : 'New season'; delete $('newBtn').dataset.sure;
    $('rStats').innerHTML =
      (rep ? rep.stats : '') + '<dt>Circuit</dt><dd>' + TR.def.name + '</dd>' +
      '<dt>Race time' + (c.pen ? ' (with +' + c.pen + 's penalties)' : '') + '</dt><dd>' + (c.finished ? (c.finLaps && c.finLaps < LAPS ? '+' + (LAPS - c.finLaps) + ' lap' + (LAPS - c.finLaps > 1 ? 's' : '') : fmt(c.finishT + c.pen)) : c.retired ? 'Retired' : '+' + Math.max(1, LAPS - Math.floor(c.D / TOTAL)) + ' lap' + (LAPS - Math.floor(c.D / TOTAL) > 1 ? 's' : '')) + '</dd>' +
      '<dt>Launch</dt><dd>' + launchWord(c.launch || 0.5) + ' (' + (c.react || 0).toFixed(2) + ' s)' + (c.launchPos ? ' · P' + c.gridPos + ' to P' + c.launchPos + ' by the first corner' : '') + '</dd>' +
      '<dt>Best lap</dt><dd>' + fmt(c.best) + '</dd>' +
      '<dt>Pit stops</dt><dd>' + c.pitStops + '</dd>' +
      '<dt>Time stationary in the box</dt><dd>' + c.pitTotal.toFixed(1) + 's</dd>';
    $('rAnalysis').innerHTML = analysisHtml(c);
    try { $('rWhy').innerHTML = whyHtml(c, ranked, pos); } catch (er) { $('rWhy').innerHTML = ''; }
    try { $('rKey').innerHTML = keyHtml(c); } catch (er) { $('rKey').innerHTML = ''; }
    try { $('rClips').innerHTML = clipsHtml(); } catch (er) { $('rClips').innerHTML = ''; }
    { const ps = TEL ? TEL.events.filter((e) => e.type === 'pass') : [], cnt = {}; ps.forEach((e) => { cnt[e.how || 'racing'] = (cnt[e.how || 'racing'] || 0) + 1; });      // every overtake: who, whom, how and when
      const HW = { DRS: 'DRS', dive: 'Down the inside', mistake: 'After a mistake', switchback: 'Switchback', tyres: 'Fresher tyres', slipstream: 'Slipstream', racing: 'Wheel to wheel', exit: 'Better exit', surprise: 'Surprise lunge', patient: 'Bided their time' };
      $('rPasses').innerHTML = '<summary><b>Overtakes · ' + ps.length + '</b>' + (ps.length ? ' <span class="dim">(' + Object.entries(cnt).sort((x, y) => y[1] - x[1]).map(([k, v]) => v + ' ' + (HW[k] || k).toLowerCase()).join(', ') + ')</span>' : '') + '</summary>' +
        (ps.length ? '<table class="tbl"><thead><tr><td>Lap</td><td>Car</td><td>Passed</td><td>How</td></tr></thead><tbody>' + ps.map((e) => '<tr' + (e.car === c.name || e.victim === c.name ? ' style="color:var(--amber)"' : '') + '><td>' + e.lap + '</td><td>' + e.car + '</td><td>' + (e.victim || '') + '</td><td>' + (HW[e.how] || '') + '</td></tr>').join('') + '</tbody></table>' : '<p class="dim">No overtakes on track.</p>'); }
    try { if (TEL) showReportBox(buildReport(ranked)); } catch (er) { $('rReportBox').innerHTML = ''; }
    setTimeout(() => { $('result').hidden = false; }, 900);
  }
  // ---------- Qualifying ----------
  const tyreWarm = (ty) => { const k = TEMP[ty] || TEMP.M; return k.lo + 0.65 * (k.hi - k.lo); };
  function simLap(spec, fuel, tyre) {            // one standing-start lap, alone on the track, through the same physics as the race
    const sv = { cars, P, raceT, state, LAPS, sc: ev.sc, yellows }, c = makeCar(spec, 0);
    c.fuel = fuel; c.tyre = c.nextTyre = tyre; c.used = new Set([tyre]); c.pitCool = 9999; c.react = 0.1 + Math.random() * 0.1; c.temp = tyreWarm(tyre);      // qualifying is on warmed-up tyres, whatever the compound
    cars = [c]; P = sv.P; yellows = []; ev.sc = null; sv.cells = ev.cells; ev.cells = []; sv.rub = RUBON; RUBON = false; LAPS = 99; state = 'race'; raceT = 0;      // dry, whatever the weather plan says
    let t = 0; const h = 1 / 90;
    while (c.D < TOTAL && t < 120) { t += h; raceT = t; const inp = aiDrive(c, h); if (!inp) break; step(c, h, inp); }
    cars = sv.cars; P = sv.P; raceT = sv.raceT; state = sv.state; LAPS = sv.LAPS; ev.sc = sv.sc; yellows = sv.yellows; if (sv.cells) ev.cells = sv.cells; if (sv.rub !== undefined) RUBON = sv.rub;
    return c.D >= TOTAL ? t - (c.D - TOTAL) / Math.max(60, Math.hypot(c.vx, c.vy)) : 999;
  }
  function zoneTest(drs, v0) {                       // flat out through the DRS zone from a given speed, with or without DRS (debug)
    const sv = { cars, P, raceT, state, LAPS, sc: ev.sc, yellows }, c = makeCar(PLAYER_T, 0), z = TR.drs; if (!z) return null;
    const q = posAt(z.s0, lineOff(z.s0)); c.x = q.x; c.y = q.y; c.a = headAt(z.s0); c.vx = Math.cos(c.a) * v0; c.vy = Math.sin(c.a) * v0; c.fuel = 55; c.tyre = 'M'; c.pitCool = 9999; c.react = 0; c.mode = 'track'; c.dr = 0;
    cars = [c]; yellows = []; ev.sc = null; LAPS = 99; state = 'race'; raceT = 20; const h = 1 / 120; let t = 0; const ro = RUBON; RUBON = false;
    while (t < 20) { const rel = (((c.s - z.s0) % TOTAL) + TOTAL) % TOTAL; if (t > 0.2 && rel >= z.len) break; const l = locate(c.x, c.y), tg = posAt(l.s + 120, lineOff(l.s + 120)); c.drs = !!drs; step(c, h, { steer: goTo(c, tg.x, tg.y, 0).steer, thr: 1, brk: 0 }); t += h; if (window.__zlog && Math.abs(t * 2 - Math.round(t * 2)) < h) window.__zlog.push([+t.toFixed(1), Math.round(Math.hypot(c.vx, c.vy) * 0.9), +c.lat.toFixed(0), c.gear, +c.rpm.toFixed(2), +rel.toFixed(0)]); }
    const out = { t: +t.toFixed(2), v: Math.round(Math.hypot(c.vx, c.vy) * 0.9), len: Math.round(z.len * 0.25) };
    RUBON = ro; cars = sv.cars; P = sv.P; raceT = sv.raceT; state = sv.state; LAPS = sv.LAPS; ev.sc = sv.sc; yellows = sv.yellows; return out;
  }
  function lapData(spec, fuel, tyre, wear0) {      // two laps alone on the track: the second is a rolling lap, with its wear and fuel use
    const sv = { cars, P, raceT, state, LAPS, sc: ev.sc, yellows }, c = makeCar(spec, 0);
    c.fuel = fuel; c.tyre = c.nextTyre = tyre; c.used = new Set([tyre]); c.pitCool = 9999; c.react = 0.1; c.wear = wear0 || 0;
    if (window.__det) { c.apex = 0; c.seed = 0; c.bold = 1; c.brkBold = 1; }
    if (window.__telSolo) { window.__telCar = c; window.__tel = []; }
    cars = [c]; P = sv.P; yellows = []; ev.sc = null; sv.cells = ev.cells; ev.cells = []; sv.rub = RUBON; RUBON = false; LAPS = 99; state = 'race'; raceT = 0;      // dry, whatever the weather plan says
    let zv = 0, zt0 = 0, zt1 = 0, t = 0, t1 = 0, w1 = 0, f1 = 0, off = 0, offMax = 0, sl = 0, plen = 0, lerr = 0, ln = 0, lx = c.x, ly = c.y; const h = 1 / 60;
    let debt = 0, debt1 = 0;      // the test car never runs dry (a long circuit on a part tank): the fuel it would have needed is added back and still counted
    while (c.D < 2 * TOTAL && t < 420) { t += h; raceT = t; const inp = aiDrive(c, h); if (!inp) break; lx = c.x; ly = c.y; if (c.fuel < 1) { debt += 1 - c.fuel; c.fuel = 1; } if (TR.drs) { const rel = (((c.s - TR.drs.s0) % TOTAL) + TOTAL) % TOTAL; if (window.__forceDrs) c.drs = rel < TR.drs.len; if (t1 && rel < TR.drs.len) { zv = Math.max(zv, Math.hypot(c.vx, c.vy)); if (!zt0) zt0 = t; zt1 = t; } } step(c, h, inp); if (t1) { if (window.__trace && Math.round(t / h) % 3 === 0) window.__trace.push([+c.x.toFixed(1), +c.y.toFixed(1), +Math.hypot(c.vx, c.vy).toFixed(1), +c.steerS.toFixed(2), +c.lat.toFixed(1), +inp.thr.toFixed(2), +inp.brk.toFixed(2), +(c.w || 0).toFixed(3), +c.a.toFixed(3), +gripOf(c).toFixed(3), +c.temp.toFixed(2), +(c.dr||0).toFixed(3), +c.pace.toFixed(0), +(c.paceMul||1).toFixed(3), +twAt(c.s).toFixed(1)]); plen += Math.hypot(c.x - lx, c.y - ly); { const l0 = locate(c.x, c.y), e = Math.abs(c.lat - lineOff(l0.s)); lerr += e; ln++; } const al = Math.abs(c.lat), twl = twAt(c.s); if (al > twl) { off += h; offMax = Math.max(offMax, al - twl); } if (Math.abs(Math.atan2(c.vx * -Math.sin(c.a) + c.vy * Math.cos(c.a), Math.max(40, Math.hypot(c.vx, c.vy)))) > 0.25) sl += h; } if (!t1 && c.D >= TOTAL) { t1 = t; w1 = c.wear; f1 = c.fuel; debt1 = debt; } }
    let ideal = 0; for (let i = 0; i < TR.N; i++) { const a = TR.pts[i], b = TR.pts[(i + 1) % TR.N]; ideal += Math.hypot(b.x + b.nx * b.lo - a.x - a.nx * a.lo, b.y + b.ny * b.lo - a.y - a.ny * a.lo); }
    const r = { zv, zt: zt1 - zt0, zlen: TR.drs ? TR.drs.len : 0, lap: t - t1, wear: c.wear - w1, fuel: f1 - c.fuel + debt - debt1, off, offMax, slide: sl, plen, ideal, center: TR.total, lerr: ln ? lerr / ln : 0 };
    cars = sv.cars; P = sv.P; raceT = sv.raceT; state = sv.state; LAPS = sv.LAPS; ev.sc = sv.sc; yellows = sv.yellows; if (sv.cells) ev.cells = sv.cells; if (sv.rub !== undefined) RUBON = sv.rub;
    return r;
  }
  const MC = { key: null };
  function modeCost() {      // what each driving mode really costs on this circuit: one rolling lap alone in each mode, through the race physics
    const key = TR.def.name; if (MC.key === key) return MC.v; MC.key = key;
    const det = window.__det, rnd = Math.random; window.__det = 1; let sd = 12345; Math.random = () => ((sd = (sd * 16807) % 2147483647) - 1) / 2147483646;      // the same seed for every mode, so only the mode differs
    try {
      const one = (st, seed) => { sd = seed; return lapData(Object.assign({}, PLAYER_T, { player: false, style: st, setupLoss: 0 }), 60, 'M', 0.1); }, run = (st) => { const a = one(st, 12345), b = one(st, 777); return { lap: (a.lap + b.lap) / 2, wear: (a.wear + b.wear) / 2, fuel: (a.fuel + b.fuel) / 2 }; }, r = { '-1': run(-1), 0: run(0), 1: run(1) };      // two laps each, on two seeds: a single lap varies by a few tenths
      const b = r[0]; MC.v = {}; [-1, 0, 1].forEach((k) => { const x = r[k]; MC.v[k] = { dt: x.lap - b.lap, wear: b.wear > 0 ? x.wear / b.wear - 1 : 0.25 * k, fuel: b.fuel > 0 ? x.fuel / b.fuel - 1 : 0.2 * k, err: 0.35 * k }; });
    } catch (e) { MC.v = null; } finally { window.__det = det; Math.random = rnd; }
    return MC.v;
  }
  const pct = (x) => (x > 0 ? '+' : '−') + Math.round(Math.abs(x) * 100) + '%';
  function modeCostUi() {      // a short line under each driving-mode and race-order button, and the full numbers in its tooltip
    const v = modeCost(); if (!v || MC.drawn === MC.key) return; MC.drawn = MC.key;
    const nm = { '-1': 'Conservative (Q)', 0: 'Balanced', 1: 'Aggressive (E)' };
    document.querySelectorAll('.styleBtns button').forEach((b) => {
      const k = b.dataset.s, x = v[k]; if (!x) return;
      const sec = Math.abs(x.dt) < 0.05 ? '' : Math.abs(x.dt).toFixed(1) + ' s a lap ' + (x.dt < 0 ? 'faster' : 'slower');
      const line = k === '0' ? 'the baseline' : (Math.abs(x.dt) < 0.05 ? '' : Math.abs(x.dt).toFixed(1) + ' s ' + (x.dt < 0 ? 'faster' : 'slower') + ' · ') + 'tyres ' + pct(x.wear);
      b.innerHTML = b.dataset.l + '<small class="mc">' + line + '</small>';
      b.title = nm[k] + (k === '0' ? ': the normal pace, tyre wear and fuel use' : ': ' + [sec, 'tyres wear ' + Math.round(Math.abs(x.wear) * 100) + '% ' + (x.wear > 0 ? 'faster' : 'slower'), 'fuel use ' + pct(x.fuel), 'mistakes ' + Math.round(Math.abs(x.err) * 100) + '% ' + (x.err > 0 ? 'more' : 'less') + ' likely', k === '1' ? 'fights for position' : 'gives way rather than fight'].filter(Boolean).join(' · ')) + ' (measured on ' + TR.def.name + ')';
    });
  }
  function stintTime(spec, fuel, tyre, laps) {      // total time for a run of laps on one set of tyres, alone on the track (a balance check)
    const sv = { cars, P, raceT, state, LAPS, sc: ev.sc, yellows }, c = makeCar(spec, 0);
    c.fuel = fuel; c.tyre = c.nextTyre = tyre; c.used = new Set([tyre]); c.pitCool = 9999; c.react = 0.1;
    if (window.__det) { c.apex = 0; c.seed = 0; c.bold = 1; c.brkBold = 1; c.ph = 0; }
    cars = [c]; P = sv.P; yellows = []; ev.sc = null; sv.cells = ev.cells; ev.cells = []; sv.rub = RUBON; RUBON = false; LAPS = 99; state = 'race'; raceT = 0;      // dry, whatever the weather plan says
    let t = 0; const h = 1 / 60, lt = [], wl = []; let prev = 0;
    while (c.D < laps * TOTAL && t < 160 * laps + 60) { if (c.fuel < 1) c.fuel = 1; t += h; raceT = t; const inp = aiDrive(c, h); if (!inp) break; step(c, h, inp); if (c.D >= (lt.length + 1) * TOTAL) { lt.push(+(t - prev).toFixed(1)); prev = t; wl.push(+c.wear.toFixed(2)); } }
    cars = sv.cars; P = sv.P; raceT = sv.raceT; state = sv.state; LAPS = sv.LAPS; ev.sc = sv.sc; yellows = sv.yellows; if (sv.cells) ev.cells = sv.cells; if (sv.rub !== undefined) RUBON = sv.rub;
    return { lt, wl, total: +t.toFixed(1), fuel: +c.fuel.toFixed(0) };
  }
  function pitLossSim(wantPit) {                      // solo, dry: the time it takes to cover the pit-lane detour, with the stationary time taken out
    const sv = { cars, P, raceT, state, LAPS, sc: ev.sc, yellows }, c = makeCar(Object.assign({}, PLAYER_T, { setupLoss: 0 }), 0);
    c.fuel = 100; c.tyre = c.nextTyre = 'M'; c.used = new Set(['M', 'H']); c.react = 0.1; c.pitCool = wantPit ? 0 : 9999;
    cars = [c]; P = sv.P; yellows = []; ev.sc = null; sv.cells = ev.cells; ev.cells = []; sv.rub = RUBON; RUBON = false; LAPS = 99; state = 'race'; raceT = 0;
    let t = 0; const h = 1 / 60, log = []; let tIn = null, dIn = 0, tOut = null, dOut = 0, stat = 0, prevMode = 'track';
    while (t < 400 && c.D < 4.2 * TOTAL) {
      t += h; raceT = t; if (wantPit && c.D > 1.05 * TOTAL && c.mode === 'track' && !c.callPit && tIn == null) { c.callPit = true; c.fuelTarget = 100; }
      const inp = aiDrive(c, h); if (!inp) { stat += h; } else step(c, h, inp);
      if (c.mode === 'in' && prevMode === 'track' && tIn == null) { tIn = t; dIn = c.D; }
      if (c.mode === 'track' && prevMode === 'out' && tOut == null) { tOut = t; dOut = c.D; }
      prevMode = c.mode; log.push([c.D, t]);
      if (wantPit && tOut != null && c.D > dOut + 450) break;
    }
    cars = sv.cars; P = sv.P; raceT = sv.raceT; state = sv.state; LAPS = sv.LAPS; ev.sc = sv.sc; yellows = sv.yellows; if (sv.cells) ev.cells = sv.cells; if (sv.rub !== undefined) RUBON = sv.rub;
    return { tIn, dIn, tOut, dOut, stat, log, tEnd: t };
  }
  function measureTrack() {                           // one car alone on the current circuit: flying lap time, fuel and medium-tyre wear per lap (used to rate a generated circuit)
    const sv = { cars, P, raceT, state, LAPS, sc: ev.sc, yellows }, c = makeCar(PLAYER_T, 0); c.fuel = 60; c.tyre = c.nextTyre = 'M'; c.used = new Set(['M']); c.pitCool = 9999; c.react = 0.1; c.wear = 0; c.cliffOff = 0;
    cars = [c]; yellows = []; ev.sc = null; const cl = ev.cells; ev.cells = []; LAPS = 99; state = 'race'; raceT = 0; let t = 0, t1 = null, f1 = null, w1 = null; const h = 1 / 60;
    while (c.D < 2 * TOTAL && t < 400) { t += h; raceT = t; const inp = aiDrive(c, h); if (!inp) break; step(c, h, inp); if (t1 == null && c.D >= TOTAL) { t1 = t; f1 = c.fuel; w1 = c.wear; } }
    const r = t1 != null && c.D >= 2 * TOTAL ? { lap: t - t1, burn: f1 - c.fuel, wear: c.wear - w1 } : null;
    cars = sv.cars; P = sv.P; raceT = sv.raceT; state = sv.state; LAPS = sv.LAPS; ev.sc = sv.sc; yellows = sv.yellows; ev.cells = cl; return r;
  }
  function pitLossAt(trackIdx) {
    const a = pitLossSim(true); if (a.tIn == null || a.tOut == null) return null;
    const b = pitLossSim(false), at = (L, D) => { for (let i = 1; i < L.length; i++) if (L[i][0] >= D) { const [d0, t0] = L[i - 1], [d1, t1] = L[i]; return t0 + (t1 - t0) * (D - d0) / Math.max(1e-6, d1 - d0); } return null; };
    const D0 = a.dIn - 300, D1 = a.dOut + 400, tp = at(a.log, D1) - at(a.log, D0), tb = at(b.log, D1) - at(b.log, D0);      // from the braking zone before the entry to the car back at racing speed after the exit
    return { loss: +(tp - a.stat - tb).toFixed(1), lane: +(a.tOut - a.tIn).toFixed(1), stat: +a.stat.toFixed(1), withPit: +tp.toFixed(1), without: +tb.toFixed(1) };
  }
  const dataCache = {}; let dataTok = 0;
  function simRuns(n) {                                // the same ten-run measurement, done in one go (used to bake the circuit table)
    const R = { S: [], M: [], H: [] };
    for (let i = 0; i < n; i++) for (const k of ['S', 'M', 'H']) { const r = stintTime(Object.assign({}, PLAYER_T, { wk: 1 + (Math.random() - 0.5) * 0.24, fuelUse: 1 + (Math.random() - 0.5) * 0.12, corner: 1 + (Math.random() - 0.5) * 0.05 }), 100, k, 3), L = r.lt.length || 1; R[k].push({ wpl: Math.max(0.004, r.wl[L - 1] / L), lap: r.lt.slice(1).reduce((t, x) => t + x, 0) / Math.max(1, r.lt.length - 1) || r.lt[0], burn: Math.max(1, (100 - r.fuel) / L) }); }
    const avg = (a) => a.reduce((t, x) => t + x, 0) / a.length, all = [].concat(R.S, R.M, R.H);
    return { tank: 100 / avg(all.map((r) => r.burn)), life: { S: avg(R.S.map((r) => 0.6 / r.wpl)), M: avg(R.M.map((r) => 0.6 / r.wpl)), H: avg(R.H.map((r) => 0.6 / r.wpl)) }, lap: { S: avg(R.S.map((r) => r.lap)), M: avg(R.M.map((r) => r.lap)), H: avg(R.H.map((r) => r.lap)) } };
  }
  function renderData() {                              // ten simulated runs on this circuit: how long tyres and a full tank last
    const box = $('dataBody'); if (!box) return;
    const key = TR.def.name + '|' + JSON.stringify(season ? season.up : 0) + '|' + (season && season.head ? season.head.level : 0), tok = ++dataTok, f = (x, d) => x.toFixed(d == null ? 1 : d);
    const show = (R) => {
      const st = (a) => { const m = a.reduce((t, x) => t + x, 0) / a.length; return { m, lo: Math.min(...a), hi: Math.max(...a) }; };
      const rows = ['S', 'M', 'H'].map((k) => { const w = st(R[k].map((r) => r.wpl)), life = st(R[k].map((r) => 0.6 / r.wpl)), lt = st(R[k].map((r) => r.lap));
        return '<tr><td><b style="color:' + COMP[k].col + '">' + COMP[k].name + '</b></td><td>' + f(w.m * 100) + '%</td><td><b>' + f(life.m) + '</b> <span class="dim">(' + f(life.lo) + '–' + f(life.hi) + ')</span></td><td>' + f(lt.m) + 's</td></tr>'; }).join('');
      const tank = st([].concat(R.S, R.M, R.H).map((r) => 100 / r.burn)), burn = st([].concat(R.S, R.M, R.H).map((r) => r.burn));
      TR.avgBurn = burn.m; updateFuelLaps();
      box.innerHTML = '<table class="tbl"><thead><tr><td></td><td>Wear / lap</td><td>Laps to cliff</td><td>Lap time</td></tr></thead><tbody>' + rows + '</tbody></table>' +
        '<p class="dim" style="margin-top:8px">A full tank lasts <b>' + f(tank.m) + ' laps</b> <span class="dim">(' + f(tank.lo) + '–' + f(tank.hi) + ')</span>, burning ' + f(burn.m) + '% a lap. Averages of 10 dry runs alone on the circuit. Traffic, rain and driving mode change them. "Cliff" is where grip drops away, at about 60% worn.</p>';
    };
    if (dataCache[key]) { show(dataCache[key]); return; }
    const R = { S: [], M: [], H: [] }; let n = 0; box.textContent = 'Running 10 simulations…';
    const tick = () => {
      if (tok !== dataTok || state !== 'menu') return;
      if (n >= 10) { dataCache[key] = R; show(R); return; }
      for (const k of ['S', 'M', 'H']) { const r = stintTime(Object.assign({}, PLAYER_T, { wk: 1 + (Math.random() - 0.5) * 0.24, fuelUse: 1 + (Math.random() - 0.5) * 0.12, corner: 1 + (Math.random() - 0.5) * 0.05 }), 100, k, 3), L = r.lt.length || 1; R[k].push({ wpl: Math.max(0.004, r.wl[L - 1] / L), lap: r.lt.slice(1).reduce((t, x) => t + x, 0) / Math.max(1, r.lt.length - 1) || r.lt[0], burn: Math.max(1, (100 - r.fuel) / L) }); }
      n++; box.textContent = 'Running 10 simulations… ' + n + '/10'; setTimeout(tick, 15);
    };
    setTimeout(tick, 40);
  }
  let qualiState = null;                                // three-round qualifying: where we are, who is still in, who went out
  const qCut = (n) => Math.max(1, Math.round(n / 4)), Q_CUT = [3, 3];      // a quarter of the field is knocked out in Q1 and again in Q2                                  // cars knocked out after Q1 and after Q2; Q3 sets the front of the grid
  const aiQuali = (names, ai) => ai.filter((a) => names.includes(a.name)).map((a) => { const c0 = cars.find((x) => x.name === a.name) || { style: a.T.style || 0, T: a.T, order: null, player: false, press: 0, tlN: 0, drv: null }, del = !window.__det && Math.random() < 0.06 * tlRisk(c0), spin = !del && !window.__det && Math.random() < 0.04 * (c0.T.mistakes ? 2 : 1); return { name: a.name, fuel: a.fuel, del, spin, t: simLap(a.T, a.fuel, a.tyre && 'SMH'.includes(a.tyre) ? a.tyre : 'S') * (1 + (Math.random() - 0.5) * 0.008) * (del ? 1.006 : 1) * (spin ? 1.012 : 1) }; });      // a spin or a big lock-up on the lap: a slow time stands      // a lap deleted for track limits means the slower backup lap counts      // everyone qualifies on warmed soft tyres
  function startQuali() {
    const rounds = qualiType === 'rounds';
    if (rounds && qualiState && qualiState.next) {      // Q2 or Q3: the same cars, minus those knocked out
      const st = qualiState; st.round++; st.next = false; qualiRes = { rows: aiQuali(st.field.filter((n) => n !== 'You'), st.ai), tyres: st.tyres };
    } else {
      const ai = cars.filter((x) => !x.player).map((c) => ({ name: c.name, T: c.T, fuel: c.fuel, tyre: c.tyre })), tyres = new Map(cars.map((c) => [c.name, [c.tyre, c.nextTyre, c.used]]));
      qualiState = rounds ? { round: 1, field: ['You'].concat(ai.map((a) => a.name)), n0: ai.length + 1, ai, tyres, out: {}, next: false } : null;
      qualiRes = { rows: aiQuali(ai.map((a) => a.name), ai), tyres };
    }
    const me = makeCar(PLAYER_T, 0); me.pitCool = 9999; me.tyre = me.nextTyre = startTyre; me.used = new Set([startTyre]); me.temp = tyreWarm(startTyre); qualiCarry = null;
    cars = [me]; P = me; qualiRun = true; sg.clearRect(0, 0, WW, WH); rubDirty = true; paintRubber.t = 0; paintRubber.full0 = false; camSnap = true; ghosts.clear();
    toast((rounds ? 'Q' + qualiState.round + ' of 3' : 'QUALIFYING') + '  ·  one lap on ' + COMP[startTyre].name.toLowerCase() + ' tyres, ' + Math.round(startFuel) + '% fuel: you start the race on them', '#ffb703');
  }
  const qRows = (rows, from, cutAt) => rows.map((r, i) => '<dt>' + (r.name === 'You' ? '<b>' : '') + 'P' + (from + i) + '  ' + disp(r.name) + ' <span class="dim">· fuel ' + Math.round(r.fuel) + '%' + (r.del ? ' · <span style="color:var(--red)">lap deleted</span>' : r.spin ? ' · <span style="color:var(--red)">spun on the lap</span>' : '') + (cutAt != null && i >= cutAt ? ' · out' : '') + '</span>' + (r.name === 'You' ? '</b>' : '') + '</dt><dd>' + fmt(r.t) + (i || from > 1 ? '  <span class="dim">+' + (r.t - rows[0].t).toFixed(2) + '</span>' : '') + '</dd>').join('');
  function finishQuali(t) {
    qualiRun = false; state = 'qualified';
    const del = P && P.qDeleted; if (del) t *= 1.006;      // the backup lap, a touch more careful
    qualiRes.rows.push({ name: 'You', fuel: startFuel, t, del }); if (P) qualiCarry = { tyre: P.tyre, fuel: Math.max(1, P.fuel), wear: +(P.wear * 0.6).toFixed(3) };      // a fresh set for the flying lap; the out-lap and in-lap are gentle      // the tyres and fuel you qualified on are the ones you start the race with
    qualiRes.rows.sort((a, b) => a.t - b.t);
    const st = qualiState;
    if (st) {                                          // three-round qualifying
      const rows = qualiRes.rows, cut = st.round < 3 ? qCut(st.n0 || rows.length) : 0, keep = rows.length - cut, pl = rows.findIndex((r) => r.name === 'You'), through = !cut || pl < keep;
      st.out[st.round] = cut ? rows.slice(keep) : rows;
      if (through && st.round < 3) {                   // a summary of this round, then on to the next
        st.field = rows.slice(0, keep).map((r) => r.name); st.next = true;
        $('qTitle').textContent = 'Q' + st.round + ' complete · you are P' + (pl + 1);
        $('qStats').innerHTML = qRows(rows, 1, keep) + '<dt class="dim" style="grid-column:1/-1">The slowest ' + cut + ' are out. ' + st.field.length + ' cars go through to Q' + (st.round + 1) + '.</dt>';
        $('qGo').textContent = 'Next: Q' + (st.round + 1) + ' · ' + st.field.length + ' cars'; $('qualiBox').hidden = false; return;
      }
      let field = through ? [] : rows.slice(0, keep).map((r) => r.name), round = st.round;       // the player is out, or this was Q3: finish the session for the rest
      while (round < 3 && !through) { round++; const r = aiQuali(field.filter((n) => n !== 'You'), st.ai).sort((a, b) => a.t - b.t), c = round < 3 ? qCut(st.n0 || field.length) : 0; st.out[round] = c ? r.slice(r.length - c) : r; field = r.slice(0, r.length - c).map((x) => x.name); }
      const grid = [].concat(st.out[3] || [], st.out[2] || [], st.out[1] || []);
      qualiRes.rows = grid; gridOverride = grid.map((r) => r.name); lastGridPos = gridOverride.indexOf('You') + 1;
      const pos = lastGridPos, where = st.out[3] && st.out[3].some((r) => r.name === 'You') ? 'Q3' : st.out[2] && st.out[2].some((r) => r.name === 'You') ? 'Q2' : 'Q1';
      $('qTitle').textContent = pos === 1 ? 'Pole position' : 'Qualified ' + pos + ['th', 'st', 'nd', 'rd'][pos > 3 || (pos > 10 && pos < 14) ? 0 : pos] + (where !== 'Q3' ? ' · out in ' + where : '');
      $('qStats').innerHTML = qRows(grid, 1, null) + '<dt class="dim" style="grid-column:1/-1">P1 to P' + (st.out[3] || []).length + ' from Q3, then Q2 and Q1 knock-outs.</dt>';
      $('qGo').textContent = qualiWk ? 'Continue to the race' : 'Start the race'; $('qualiBox').hidden = false; qualiState = null; return;
    }
    gridOverride = qualiRes.rows.map((r) => r.name); lastGridPos = gridOverride.indexOf('You') + 1;
    const pos = gridOverride.indexOf('You') + 1, pole = qualiRes.rows[0];
    $('qTitle').textContent = pos === 1 ? 'Pole position' : 'Qualified ' + pos + ['th', 'st', 'nd', 'rd'][pos > 3 ? 0 : pos];
    $('qStats').innerHTML = qRows(qualiRes.rows, 1, null);
    $('qGo').textContent = qualiWk ? 'Continue to the race' : 'Start the race'; $('qualiBox').hidden = false;
  }
  function wkContinue() {                              // back to the weekend menu with the grid set
    $('qualiBox').hidden = true; state = 'menu'; $('menu').hidden = false; resetRace(true); qualiWk = false; menuStep = 'grid'; syncMenu();
  }
  let qualiCarry = null;
  function applyQualiCarry(ty) {                         // parc fermé: everyone starts on the tyres they qualified on, with the fuel the qualifying lap left
    if (!ty) return; const lifeOf = (c, k) => ((TR.def.life || {})[k] || 6) / ((c.T && c.T.wk) || 1);
    for (const c of cars) {
      if (c.player) { if (qualiCarry) { c.tyre = c.nextTyre = qualiCarry.tyre; c.used = new Set([qualiCarry.tyre]); c.fuel = qualiCarry.fuel; c.wear = qualiCarry.wear; c.temp = tyreBlanket(c.tyre); } continue; }
      const perLap = 100 / (TR.def.lpt || 6) * (c.T.fuelUse || 1); c.fuel = Math.max(4, c.fuel - perLap); if ('SMH'.includes(c.tyre)) c.wear = Math.min(0.2, 0.36 / lifeOf(c, c.tyre));
    }
    qualiCarry = null;
  }
  function beginRaceFromGrid() {
    $('qualiBox').hidden = true;
    const ty = qualiRes && qualiRes.tyres;
    resetRace(true);
    if (ty) for (const c of cars) { const t = ty.get(c.name); if (t && !c.player) { c.tyre = t[0]; c.nextTyre = t[1]; c.used = new Set(t[2]); } }
    applyQualiCarry(ty); state = 'countdown'; qualiRes = null;
  }
  let helpSeen = false, helpThen = null;
  try { helpSeen = localStorage.getItem('pitstopgp.help') === '1'; } catch (e) {}
  function showHelp(then, full) { helpThen = then || null; $('helpFull').open = !!full; $('help').hidden = false; }
  function startRace(sess) { if (!helpSeen) { showHelp(() => startRaceNow(sess)); return; } startRaceNow(sess); }
  $('helpGo').addEventListener('click', () => { $('help').hidden = true; helpSeen = true; try { localStorage.setItem('pitstopgp.help', '1'); } catch (e) {} const f = helpThen; helpThen = null; if (state.startsWith('paused:')) togglePause(); if (f) f(); });
  function startRaceNow(sess) {                         // sess: 'quali' or 'race' for the weekend sessions; nothing runs qualifying (if on) and then the race, as for a restart or a simulation
    if (gameMode === 'season' && season && !season.done && season.setupDone && seatsOpen().length) { toRace0(); return; }
    getWk();
    seasonOn = gameMode === 'season'; applyReg();
    TEL = newTel();
    Object.assign(RAD, { wear: false, fuel: false, autoFuel: false, rule: false, rival: {}, drs: false, behind: 0, last: 0 });
    RUB.fill(0); rubDirty = true; paintRubber.full0 = false;
    if (sess !== 'quali') setTimeout(() => { quickWx = null; }, 0);
    autoMode = modeSel; document.body.classList.toggle('auto', autoMode); $('strat').hidden = false; $('manBar').hidden = true; placeBox();
    $('stratHint').textContent = autoMode ? 'Your car drives itself. Call the stop, pick fuel and tyres, and it pits when it next reaches the pit entry.' : 'You drive. Turn into the pit lane (or press B) and the car takes over: it stops in your box, then drives to the pit exit and hands control back. Press UP in the box to leave early.';
    if (gameMode === 'season' && (!season || season.done)) newSeason(season && season.done ? season : null);
    seasonOn = gameMode === 'season';
    syncLaps(); if (seasonOn) { season.laps = raceLaps; saveSeason(); }
    applyTrack(seasonOn ? SCH()[season.round] : trackIdx);
    if (sess === 'race') {                                      // the race itself, after practice and qualifying
      qualiRun = false; if (qualiType === 'random' && !gridOverride) setupGrid();
      const ty = qualiRes && qualiRes.tyres;
      resetRace(wkPlanned);
      if (ty) for (const c of cars) { const t = ty.get(c.name); if (t && !c.player) { c.tyre = t[0]; c.nextTyre = t[1]; c.used = new Set(t[2]); } }
      applyQualiCarry(ty);
      state = 'countdown'; qualiRes = null; wkPlanned = false; qualiWk = false;
    } else {
      PLANGEN++; rollGridPen();
      gridOverride = null; qualiRes = null; qualiRun = false; lastGridPos = null; qualiCarry = null;
      if (window.__qgrid) { resetRace(); gridOverride = simQualiGrid(); lastGridPos = gridOverride.indexOf('You') + 1; }      // test: the grid a real qualifying session would give
      else if (qualiType === 'random') { gridOverride = fieldNames().sort(() => Math.random() - 0.5); lastGridPos = gridOverride.indexOf('You') + 1; }
      resetRace(); state = 'countdown';
      if (qualiOn || sess === 'quali') { startQuali(); if (sess === 'quali') { qualiWk = true; wkPlanned = true; } }
    }
    $('trackName').textContent = seasonOn ? 'Round ' + (season.round + 1) + ' of ' + SCHEDULE.length + ' · ' + TR.def.name : TR.def.name;
    $('menu').hidden = true; $('result').hidden = true;
  }
  function toMenu() { gridOverride = null; qualiWk = false; wkPlanned = false; qualiRun = false; $('qualiBox').hidden = true; state = 'menu'; $('result').hidden = true; $('menu').hidden = false; resetRace(); }
  document.addEventListener('visibilitychange', () => { if (document.hidden && SET.autoPause && (state === 'race' || state === 'countdown')) { togglePause(); toast('Paused: you switched away  ·  press P to resume', '#ffb703'); } });
  function togglePause(force) {
    if (state === 'race' || state === 'countdown') state = 'paused:' + state;
    else if (state.startsWith('paused:') && !force) { state = state.slice(7); last = performance.now(); }
  }
  function stackWarn() { const m = cars.find((c) => c.T && c.T.mate); if (P && m && !m.retired && (m.mode === 'in' || m.mode === 'stop' || m.forcePit || (m.callPit && entryDist(m) < entryDist(P)))) feedAdd('Car 2 is pitting too: you will queue behind it in the box', 'err', true); }
  function syncTeamOrders() { const m = cars.find((c) => c.T && c.T.mate), row = $('tmRow'); if (row) row.hidden = !m; document.querySelectorAll('.tmBtns button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === teamOrd || (b.dataset.t === 'pit' && !!(m && (m.forcePit || m.mode === 'in')))))); }
  document.querySelectorAll('.tmBtns button').forEach((b) => b.addEventListener('click', () => { const m = cars.find((c) => c.T && c.T.mate); if (!m) return; if (b.dataset.t === 'pit') { if (m.mode === 'track' && !m.finished) { m.forcePit = true; feedAdd('Car 2: box this lap', 'ps', true); } } else { teamOrd = b.dataset.t; feedAdd('Team orders: ' + ({ race: 'race each other', hold: 'car 2 holds position', swap: 'car 2 lets you through' })[teamOrd], 'ps', true); } syncTeamOrders(); }));
  // The pit-wall screen: pick which of your two cars the camera follows and the controls act on.
  let selIdx = 0;
  const mateCar = () => cars.find((c) => c.T && c.T.mate && !c.retired);
  const selCar = () => (selIdx === 1 && mateCar()) || P;
  const otherCar = () => (selCar() === P ? mateCar() : P);
  function setOrder(o) { const t = selCar(); if (t) t.order = o; document.querySelectorAll('.ordBtns button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.o === (o || 'hold')))); }
  document.querySelectorAll('.ordBtns button').forEach((b) => b.addEventListener('click', () => setOrder(b.dataset.o === 'hold' ? null : b.dataset.o)));
  function setStyle(v) { const t = selCar(); if (t && t !== P) { t.style = clamp(v, -1, 1); return; } playerStyle = clamp(v, -1, 1); if (P) P.style = playerStyle; }
  document.querySelectorAll('.styleBtns button').forEach((b) => b.addEventListener('click', () => setStyle(+b.dataset.s)));
  function toggleCall() { { const t = selCar(); if (t && t !== P) { if (!qualiRun && state === 'race' && t.mode === 'track' && !t.finished) { t.forcePit = !t.forcePit; t.callPit = t.forcePit; feedAdd(t.forcePit ? 'Car 2: box this lap' : 'Car 2: stay out', 'ps', true); } return; } }
    if (!qualiRun && (state === 'race' || state === 'countdown') && P && (P.mode === 'track' || P.mode === 'out') && !P.finished) { P.callPit = !P.callPit; if (P.callPit) stackWarn(); } }
  let autoSpd = false, spdHold = 0, spdWhy = '';      // Auto speed: runs at 4x while nothing is happening around your car, and drops to 1x for battles, stops, rain and safety cars
  function cycleSpeed() {
    if (autoSpd) { autoSpd = false; simSpeed = 1; } else if (simSpeed === 4) { autoSpd = true; spdHold = 0; simSpeed = 1; } else simSpeed = simSpeed === 1 ? 2 : 4;
    syncSpeedBtn();
  }
  function syncSpeedBtn() {
    for (const id of ['speedBtn', 'speedBtn2']) { const b = $(id); b.innerHTML = autoSpd ? 'Auto ' + simSpeed + '&times;' : 'Speed ' + simSpeed + '&times;'; b.dataset.x = autoSpd ? 'a' : simSpeed; b.title = autoSpd ? 'Auto speed: fast while nothing is happening near your car, normal speed for ' + (spdWhy || 'the action') + ' (key F)' : 'Change simulation speed: 1x, 2x, 4x, Auto (key F)'; }
  }
  function watchWhy() {                                // is there something near your car worth watching at normal speed?
    const me = P; if (state === 'countdown') return 'the start'; if (state !== 'race' || !me || qualiRun) return '';
    if (me.finished) return ''; if (decideOn) return 'a decision';
    if (raceT < 18) return 'the start'; if (ev.sc && ev.sc.active) return 'the safety car';
    if (me.mode !== 'track' || me.pitting) return 'your stop';
    const ord = order(), i = ord.indexOf(me), ah = ord[i - 1], bh = ord[i + 1], sp = Math.max(150, Math.hypot(me.vx, me.vy));
    const ga = ah && ah.mode === 'track' ? (ah.D - me.D) / sp : 99, gb = bh && bh.mode === 'track' ? (me.D - bh.D) / sp : 99;
    if (ga < 0.35 || gb < 0.35 || me.passId || (bh && bh.passId === me.name)) return 'a battle';
    if (LAPS - me.D / TOTAL < 1) return 'the last lap';
    const ri = radarInfo(); if (eventsOn && (ri.raining || (ri.eta != null && ri.eta < 40))) return 'the rain';
    const rate = me.fuelRate || 100 / (TR.def.lpt || 6); if (me.wear > 0.6 || me.fuel < rate * 1.2) return 'the pit window';
    if (ga < 1 || gb < 1 || me.callPit) return '~close';           // a car close by: 2x, not 4x
    return '';
  }
  function smartSpeed(realDt) {
    if (!autoSpd || simFixed) return;
    const why = watchWhy(); if (why && why[0] !== '~') { spdHold = 3; spdWhy = why; } else spdHold -= realDt;
    const want = spdHold > 0 || state !== 'race' ? 1 : why ? 2 : 4; if (want !== simSpeed) { simSpeed = want; syncSpeedBtn(); }
  }
  $('speedBtn').addEventListener('click', cycleSpeed); $('speedBtn2').addEventListener('click', cycleSpeed);
  $('boxBtn').addEventListener('click', () => { toggleCall(); $('boxBtn').blur(); });
  // the BOX BOX label, your pit box and the garage above it are clickable on the canvas too
  const overBox = (e) => {
    const r = cvs.getBoundingClientRect(), k = Math.min(r.width / VW, r.height / VH);
    const x = (e.clientX - r.left - (r.width - VW * k) / 2) / k / ZOOM + cam.x, y = (e.clientY - r.top - (r.height - VH * k) / 2) / k / ZOOM + cam.y, bx = (BOX.x0 + BOX.x1) / 2;
    return x > bx - 130 && x < bx + 130 && y > PIT.y0 - 56 && y < PIT.y0 + 40;
  };
  const viewXY = (e) => { const r = cvs.getBoundingClientRect(), k = Math.min(r.width / VW, r.height / VH); return [(e.clientX - r.left - (r.width - VW * k) / 2) / k, (e.clientY - r.top - (r.height - VH * k) / 2) / k]; };
  const overRadar = (e) => { const [x, y] = viewXY(e); return radarOpen ? x > VW - 396 && x < VW - 8 && y > 10 && y < 254 : x > VW - 208 && x < VW - 8 && y > 10 && y < 135; };
  cvs.addEventListener('click', (e) => { if (overRadar(e)) { radarOpen = !radarOpen; return; } if (overBox(e)) toggleCall(); });
  cvs.addEventListener('mousemove', (e) => { cvs.style.cursor = overBox(e) || overRadar(e) ? 'pointer' : ''; });
  $('startBtn').addEventListener('click', () => startRace('race'));
  $('runQuali').addEventListener('click', () => { if (isFly()) startRace('quali'); else { setupGrid(); menuStep = 'grid'; syncMenu(); } });
  $('toQuali').addEventListener('click', () => { menuStep = 'quali'; syncMenu(); });
  $('skipPrac').addEventListener('click', () => { menuStep = 'quali'; syncMenu(); });
  $('backQuali').addEventListener('click', () => { menuStep = 'practice'; syncMenu(); });
  $('backGrid').addEventListener('click', () => { menuStep = 'quali'; syncMenu(); });
  document.addEventListener('click', (e) => { const w = e.target.closest('[data-wk]'); if (w && state === 'menu') { menuStep = w.dataset.wk; syncMenu(); } });
  $('againBtn').addEventListener('click', () => { if (seasonOn) { toMenu(); const nw = season.done; if (nw) { newSeason(season); menuStep = 'career'; syncMenu(); return; } gameMode = 'season'; postRace = true; menuStep = 'race'; raceView = 'ov'; syncMenu(); const m = $('menu'); if (m) m.scrollTop = 0; if (seatsOpen().length) toTeamTab(); } else { toMenu(); menuStep = 'race'; syncMenu(); } });      // after the last race, continuing starts the next season with your money, buildings and staff
  $('rGarage').addEventListener('click', () => { $('result').hidden = true; toMenu(); gameMode = 'season'; menuStep = 'options'; syncMenu(); renderGarage(); $('garage').hidden = false; });
  $('contBtn').addEventListener('click', () => { gameMode = 'season'; toMenu(); const nw = season.done; if (nw) newSeason(season); menuStep = nw ? 'career' : 'options'; document.querySelectorAll('#gameOpts .opt').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.g === 'season'))); syncMenu(); });
  $('newBtn').addEventListener('click', () => {
    const b = $('newBtn'), wipe = !!(seasonOn && season.done); if (wipe && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to erase your career'; return; }
    gameMode = 'season'; toMenu(); newSeason(wipe ? null : season); menuStep = 'career'; document.querySelectorAll('#gameOpts .opt').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.g === 'season'))); syncMenu();
  });
  $('menuBtn').addEventListener('click', () => { toMenu(); menuStep = 'mode'; syncMenu(); });
  const group = (sel, fn) => document.querySelectorAll(sel + ' .opt').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll(sel + ' .opt').forEach((x) => x.setAttribute('aria-pressed', 'false'));
    b.setAttribute('aria-pressed', 'true'); fn(b);
  }));
  group('#tyreOpts', (b) => { startTyre = b.dataset.tyre; chosenPlan = null; P.tyre = P.nextTyre = startTyre; P.used = new Set([startTyre]); if (menuStep === 'quali') renderTyreInfo(); });
  $('fuelSlider').addEventListener('input', (e) => { startFuel = +e.target.value; setT($('qFuelVal'), startFuel + '%'); updateFuelLaps(); if (P) P.fuel = startFuel; });
  $('qGo').addEventListener('click', () => {
    if (qualiState && qualiState.next) { $('qualiBox').hidden = true; resetRace(); state = 'countdown'; startQuali(); return; }      // on to the next qualifying round
    if (qualiWk) wkContinue(); else beginRaceFromGrid();
  });
  group('#gameOpts', (b) => {
    if (b.dataset.g === 'newcareer') { if (!b.dataset.sure) { b.dataset.sure = '1'; $('newCareerLbl').textContent = 'Tap again to erase your career'; document.querySelectorAll('#gameOpts .opt').forEach((x) => x.setAttribute('aria-pressed', 'false')); return; } delete b.dataset.sure; gameMode = 'season'; newSeason(null); menuStep = 'career'; document.querySelectorAll('#gameOpts .opt').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.g === 'season'))); syncMenu(); return; }
    if (b.dataset.g === 'newseason') { const wipe = season && season.done; if (wipe && !b.dataset.sure) { b.dataset.sure = '1'; $('newSeasonLbl').textContent = 'Tap again to erase your career'; document.querySelectorAll('#gameOpts .opt').forEach((x) => x.setAttribute('aria-pressed', 'false')); return; } delete b.dataset.sure; gameMode = 'season'; newSeason(wipe ? null : season); menuStep = 'career'; document.querySelectorAll('#gameOpts .opt').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.g === 'season'))); syncMenu(); return; }
    gameMode = b.dataset.g; menuStep = gameMode === 'season' ? (season && season.round === 0 && !season.done && !season.setupDone ? 'career' : 'options') : 'race'; syncMenu(); });
  $('toRace').addEventListener('click', () => { postRace = false; garageNext = false; if (gameMode === 'season' && season && !season.done && seatsOpen().length) { toTeamTab(); return; } menuStep = 'race'; raceView = 'ov'; syncMenu(); });
  $('toSetup').addEventListener('click', () => { if (postRace && gameMode === 'season' && season && !season.done) { season.tab = 'dev'; garageNext = true; renderGarage(); $('garage').hidden = false; return; } raceView = 'set'; syncMenu(); const m = $('menu'); if (m) m.scrollTop = 0; });
  $('toCareer').addEventListener('click', () => { menuStep = 'career'; syncMenu(); });
  $('toOpts').addEventListener('click', () => { if (season.setupDone) { menuStep = 'team'; syncMenu(); } else goSetup(setupNext()); });
  $('backTeam').addEventListener('click', () => { menuStep = 'career'; syncMenu(); });
  $('toSponsor').addEventListener('click', () => { if (!teamCheck()) return; saveSeason(); if (season.setupDone) { menuStep = 'options'; syncMenu(); } else goSetup('sponsor'); });
  $('backSponsor').addEventListener('click', () => { menuStep = season.setupDone ? 'career' : 'team'; syncMenu(); });
  $('toBudget').addEventListener('click', () => { if (!season.sponsorDone) return; goSetup(season.setupDone ? 'options' : 'budget'); });
  $('backBudget').addEventListener('click', () => goSetup('sponsor'));
  $('toStaff').addEventListener('click', () => { saveSeason(); goSetup('staff'); });
  $('backStaff').addEventListener('click', () => goSetup('budget'));
  $('toPreview').addEventListener('click', () => { saveSeason(); goSetup('preview'); });
  $('backPreview').addEventListener('click', () => goSetup('staff'));
  $('startSeason').addEventListener('click', () => { season.setupDone = true; saveSeason(); menuStep = 'options'; syncMenu(); });
  document.addEventListener('click', (e) => {
    const sp = e.target.closest('[data-setup]'); if (sp && state === 'menu' && gameMode === 'season') { if (!season.setupDone || sp.dataset.setup === 'sponsor') goSetup(sp.dataset.setup); return; }
    const b = e.target.closest('button'); if (!b || state !== 'menu') return;
    if (b.dataset.act === 'useplan') {      // the strategy simulator's plan: starting tyre and fuel
      startTyre = b.dataset.tyre; startFuel = Math.max(minQFuel(), +b.dataset.fuel); chosenPlan = { seq: b.dataset.seq.split(''), lens: b.dataset.lens.split(',').map(Number), track: TR.def.name, laps: LAPS }; if (P) { P.tyre = P.nextTyre = startTyre; P.used = new Set([startTyre]); P.fuel = startFuel; }
      document.querySelectorAll('#tyreOpts .opt').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.tyre === startTyre)));
      const sl = $('fuelSlider'); if (sl) sl.value = startFuel; setT($('qFuelVal'), startFuel + '%'); renderTyreInfo(); updateFuelLaps(); b.textContent = 'Set ✓'; return;
    }
    if (b.id === 'wxCall') { startTyre = b.dataset.tyre; if (P) { P.tyre = P.nextTyre = startTyre; P.used = new Set([startTyre]); } document.querySelectorAll('#tyreOpts .opt').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.tyre === startTyre))); syncMenu(); return; }
    if (b.id === 'teamRand') {
      const A = ['Apex', 'Silver', 'Crimson', 'Iron', 'Nova', 'Rapid', 'Black', 'Golden', 'Arctic', 'Thunder', 'Velocity', 'Phantom', 'Cobalt', 'Emerald', 'Scarlet', 'Midnight', 'Solar', 'Titan', 'Falcon', 'Vortex', 'Summit', 'Blue Moon', 'Red Line', 'Ghost'], N = ['Racing', 'Motorsport', 'Speedworks', 'Engineering', 'Autosport', 'Dynamics', 'GP', 'Performance'];
      for (let k = 0; k < 60; k++) { const a = pick(A), n = pick(N), tla = a.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(), nm = a + ' ' + n; if (RTEAMS.some((r) => r.name.toLowerCase() === nm.toLowerCase() || r.name.slice(0, 3).toUpperCase() === tla) || nm === season.team.name) continue; season.team.name = nm; season.team.tla = tla; season.team.tlaEdited = false; break; }
      saveSeason(); renderTeam(); teamCheck(); return;
    }
    if (b.dataset.c1 || b.dataset.c2) { if (b.dataset.c1) season.team.c1 = b.dataset.c1; if (b.dataset.c2) season.team.c2 = b.dataset.c2; saveSeason(); renderTeam(); return; }
    if (b.dataset.sponsor != null) { signSponsor(+b.dataset.sponsor); renderSponsor(); return; }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'teamName') { season.team.name = e.target.value; if (!season.team.tlaEdited) { season.team.tla = e.target.value.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(); const f = $('teamTla'); if (f) f.value = season.team.tla; } paintTeamPrev(); }
    else if (e.target.id === 'teamTla') { season.team.tla = e.target.value.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(); season.team.tlaEdited = true; e.target.value = season.team.tla; paintTeamPrev(); }
  });
  ['stepBudget', 'stepStaff'].forEach((id) => $(id).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'preset') { applyPreset(b.dataset.id); saveSeason(); applyStep(true); return; }
    if (b.dataset.act === 'budgetReset') { budgetReset(); saveSeason(); applyStep(true); return; }
    if (garageAct(b)) applyStep(true);
  }));
  $('backMode2').addEventListener('click', () => { menuStep = 'mode'; syncMenu(); });
  $('backMode').addEventListener('click', () => { menuStep = 'mode'; syncMenu(); });
  $('backOpt').addEventListener('click', () => { if (raceView === 'set') { raceView = 'ov'; syncMenu(); return; } menuStep = gameMode === 'season' ? 'options' : 'mode'; syncMenu(); });
  $('openGarage').addEventListener('click', () => { if (!season) return; renderGarage(); $('garage').hidden = false; });
  $('seasonBox').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sp != null) { if (season.round > 0) return; season.pick = +b.dataset.sp; saveSeason(); syncMenu(); return; }
    if (b.id === 'openGarage') { renderGarage(); $('garage').hidden = false; }      // (the Garage button now lives in the bottom bar; see below)
    if (b.id === 'resetSeason') { if (b.dataset.sure) { newSeason(null); syncMenu(); } else { b.dataset.sure = '1'; b.textContent = 'Tap again to erase everything'; } }
  });
  const CONFIRM_AT = 50, UNDO_ACTS = ['build', 'sign', 'renew', 'pkg', 'gamble', 'fit', 'scout', 'release'], SNAP_KEYS = ['money', 'build', 'up', 'prog', 'mods', 'driver', 'head', 'engineers', 'market', 'pkg', 'proj', 'projFocus', 'projTook', 'pkgMsg', 'ledger', 'focus', 'gamble', 'nextUp', 'nextProg', 'nextFocus', 'nextShare', 'setup0'];
  let undoSnap = null;
  const undoOk = () => undoSnap && season && undoSnap.key === season.num + ':' + season.round;
  const undoBtn = () => undoOk() ? '<button class="opt" data-act="undo" style="flex:none;margin:6px 0">↶ Undo last purchase (' + usd(undoSnap.spent) + ')</button>' : '';
  function actCost(b) {                                  // what a button press would spend, for the two-tap confirm
    const act = b.dataset.act, own = [season.driver, season.driver2, season.head].concat(season.engineers).filter(Boolean);
    if (act === 'build') { const n = bLv(b.dataset.id); return n < BMAX ? BUILD_COST[n] : 0; }
    if (act === 'sign') { const r = (b.dataset.kind === 'rival' ? rivalMarket() : b.dataset.kind === 'driver' ? season.market.drivers : b.dataset.kind === 'head' ? season.market.heads : season.market.engineers).find((x) => x.id === b.dataset.id); return r ? contractCost(r, +b.dataset.yrs) + (r.fee || 0) : 0; }
    if (act === 'renew') { const r = own.find((x) => x.id === b.dataset.id); return r ? contractCost(r, +b.dataset.yrs) : 0; }
    if (act === 'pkg') { const p = season.pkg && season.pkg.list[+b.dataset.i]; return p ? p.cost : 0; }
    if (act === 'gamble') return GAMBLES[+b.dataset.v] ? GAMBLES[+b.dataset.v].cost : 0;
    return 0;
  }
  function garageAct(b) {                              // a garage press with a two-tap confirm on big spends and a one-step undo
    const act = b.dataset.act;
    if (act === 'undo') { if (!undoOk()) return false; Object.assign(season, JSON.parse(undoSnap.data)); undoSnap = null; saveSeason(); return true; }
    const cost = actCost(b);
    if (cost >= CONFIRM_AT && !b.dataset.sure && season.money >= cost && !b.disabled) {
      b.dataset.sure = '1'; const sm = b.querySelector('small'), old = sm ? sm.textContent : null; if (sm) sm.textContent = 'Tap again to spend ' + usd(cost); else b.textContent = 'Tap again to spend ' + usd(cost);
      setTimeout(() => { if (b.isConnected && b.dataset.sure) { delete b.dataset.sure; if (sm && old != null) sm.textContent = old; } }, 3500); return false;
    }
    const before = UNDO_ACTS.includes(act) ? { key: season.num + ':' + season.round, data: JSON.stringify(Object.fromEntries(SNAP_KEYS.map((k) => [k, season[k]]))), money: season.money } : null;
    const did = garageActRaw(b);
    if (did && before && season.money !== before.money) undoSnap = { key: before.key, data: before.data, spent: Math.abs(before.money - season.money) };
    else if (did && before) undoSnap = { key: before.key, data: before.data, spent: 0 };
    return did;
  }
  function garageActRaw(b) {                           // one button press in the garage or a setup screen; true when it did something
    const act = b.dataset.act;
    const lst = (k) => k === 'rival' ? rivalMarket() : k === 'driver' ? season.market.drivers : k === 'head' ? season.market.heads : season.market.engineers;
    if (act === 'devsub') { season.devSub = b.dataset.v; }
    else if (act === 'dir') { if (!dirLocked() || !season.dir) season.dir = b.dataset.v; }
    else if (act === 'split') { season.nextShare = (+b.dataset.v) / 100; trimNext(); if (nextPool() > 0 && !Object.values(season.nextFocus || {}).some((x) => x > 0)) autoNext(); }
    else if (act === 'nf') { const id = b.dataset.part, d = +b.dataset.d, used = Object.values(season.nextFocus || {}).reduce((a, c) => a + c, 0); if (d > 0 && (used >= nextPool() || (season.nextFocus[id] || 0) >= FOCUS_MAX)) return; season.nextFocus[id] = clamp((season.nextFocus[id] || 0) + d, 0, FOCUS_MAX); }
    else if (act === 'fit') fitUpgrade(b.dataset.part, +b.dataset.opt);
    else if (act === 'ustyle') { (season.ustyle = season.ustyle || {})[b.dataset.part] = b.dataset.v; }
    else if (act === 'utrade') { (season.utrade = season.utrade || {})[b.dataset.part] = +b.dataset.v; }
    else if (act === 'rsort') season.rsort = b.dataset.v;
    else if (act === 'mkall') MK_ALL[b.dataset.k] = !MK_ALL[b.dataset.k];
    else if (act === 'rfilt') season.rfilt = season.rfilt === 'afford' ? 'all' : 'afford';
    else if (act === 'pkg') startPackage(+b.dataset.i);
    else if (act === 'pfocus') { const d = +b.dataset.d; if (!season.proj) return; if (d > 0) { if ((season.projFocus || 0) >= FOCUS_MAX || !takeFocus()) return; season.projFocus = (season.projFocus || 0) + 1; } else if ((season.projFocus || 0) > 0) { season.projFocus--; giveFocusBack(1); } }
    else if (act === 'gamble') placeGamble(+b.dataset.v);
    else if (act === 'nfauto') autoNext();
    else if (act === 'nfclear') season.nextFocus = {};
    else if (act === 'corrRevert') { if (season.corr) season.corr.revert = !season.corr.revert; }
    else if (act === 'swapdrv') { const a = season.driver; season.driver = season.driver2; season.driver2 = a; }
    else if (act === 'renew') { const list = [season.driver, season.driver2, season.head].concat(season.engineers).filter(Boolean), r = list.find((x) => x.id === b.dataset.id), yrs = +b.dataset.yrs; if (r) { const cost = contractCost(r, yrs); if (season.money >= cost) { season.money -= cost; ledger('staff', -cost, r.name + ' renewed'); r.years += yrs; } } }
    else if (act === 'build') { const id = b.dataset.id, n = bLv(id), cost = BUILD_COST[n]; if (n < BMAX && (season.setupDone ? season.money : buildFree()) >= cost) { season.money -= cost; ledger('build', -cost, BUILDINGS.find((x) => x.id === id).name); season.build[id] = n + 1; } }
    else if (act === 'sign') {
      const list = lst(b.dataset.kind), i = list.findIndex((r) => r.id === b.dataset.id), yrs = +b.dataset.yrs;
      if (i < 0) return;
      const r = list[i], cost = contractCost(r, yrs) + (r.fee || 0);
      if (season.money < cost || (r.kind === 'driver' && !willSign(r)) || (r.kind === 'head' && !preSeason()) || (r.kind === 'driver' ? season.driver && season.driver2 : r.kind === 'head' ? season.head : season.engineers.length >= maxEng())) return;
      season.money -= cost; ledger('staff', -cost, r.name + ' signed' + (r.rival ? ' from ' + r.rival : '')); list.splice(i, 1); r.years = yrs; r.scouted = true; r.sl = 2;
      delete MK_OPEN.drivers;
      if (r.rival) { const msg = r.name + ' leaves ' + r.rival + ' for your team. ' + takeRivalDriver(r.rival, null, r.name); (season.paddock = season.paddock || []).push(msg); season.teamMsg = msg; delete r.rival; delete r.fee; }
      if (r.kind === 'driver') { if (!season.driver) season.driver = r; else { season.driver2 = r; season.teamMsg = (season.teamMsg ? season.teamMsg + ' ' : '') + r.name + ' will race your second car.'; } } else if (r.kind === 'head') season.head = r; else season.engineers.push(r);
    }
    else if (act === 'scout') {
      const list = lst(b.dataset.kind), r = list.find((x) => x.id === b.dataset.id);
      if (r && sl(r) === 0 && season.money >= SCOUT_COST[r.kind]) { season.money -= SCOUT_COST[r.kind]; ledger('scout', -SCOUT_COST[r.kind], r.name); r.scouted = true; r.sl = 1; }
      else if (r && sl(r) === 1 && season.money >= SCOUT_COST[r.kind] * FULL_SCOUT) { season.money -= SCOUT_COST[r.kind] * FULL_SCOUT; ledger('scout', -SCOUT_COST[r.kind] * FULL_SCOUT, r.name + ' full scout'); r.sl = 2; }
    }
    else if (act === 'release') { if (b.dataset.kind === 'head' && !preSeason()) return; if (b.dataset.kind === 'driver') { if (season.driver2 && season.driver2.id === b.dataset.id) season.driver2 = null; else { season.driver = season.driver2 || null; season.driver2 = null; } } else if (b.dataset.kind === 'head') season.head = null; else season.engineers = season.engineers.filter((r) => r.id !== b.dataset.id); }
    else if (b.dataset.part && b.dataset.d) {
      const id = b.dataset.part, d = +b.dataset.d;
      if (d > 0 && (focusUsed() >= focusPool() || season.up[id] >= MAXUP || (season.focus[id] || 0) >= FOCUS_MAX)) return;
      season.focus[id] = clamp((season.focus[id] || 0) + d, 0, FOCUS_MAX);
    }
    else if (b.id === 'spreadFocus' || b.id === 'focusNext' || b.id === 'clearFocus') {
      season.focus = { engine: 0, aero: 0, tyres: 0, fuel: 0, crew: 0, chassis: 0 };
      if (b.id === 'focusNext') {      // put the pool on the parts that matter for the next circuit, the rest get one point each
        const hint = TRACKS[SCH()[Math.min(season.round, SCHEDULE.length - 1)]].hint || [];
        season.focus = { engine: 0, aero: 0, tyres: 0, fuel: 0, crew: 0, chassis: 0 };
        let left = focusPool(); hint.forEach((id) => { const n = Math.min(FOCUS_MAX - 1, left); season.focus[id] = n; left -= n; });
        PARTS.forEach((pt) => { if (left > 0 && !season.focus[pt.id]) { season.focus[pt.id] = 1; left--; } });
      } else if (b.id === 'spreadFocus') { for (let k = 0, left = focusPool(); left > 0 && k < 60; k++) { const id = PARTS[k % PARTS.length].id; if (season.focus[id] < FOCUS_MAX && season.up[id] < MAXUP) { season.focus[id]++; left--; } } }
    }
    else return false;
    trimFocus(); saveSeason(); return true;
  }
  $('garage').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'garageBack') { $('garage').hidden = true; const nx = garageNext; if (nx) { garageNext = false; postRace = false; raceView = 'set'; menuStep = 'race'; } syncMenu(); const m = $('menu'); if (nx && m) m.scrollTop = 0; return; }
    if (b.dataset.tab) { season.tab = b.dataset.tab; saveSeason(); renderGarage(); return; }
    if (garageAct(b)) renderGarage();
  });
  TRACKS.forEach((t, i) => {
    if (i >= NBASE) return;
    const b = document.createElement('button'); b.className = 'opt'; b.innerHTML = t.name + '<small class="trkLaps" style="display:block;color:var(--dim);font-weight:500;font-size:11px"></small>'; b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false'); b.dataset.i = i;
    $('trackOpts').appendChild(b);
  });
  { const b = document.createElement('button'); b.className = 'opt rndTrk'; b.id = 'rndTrk'; b.dataset.i = RND_I; b.setAttribute('aria-pressed', 'false'); b.innerHTML = '🎲 Random circuit<small class="trkLaps" style="display:block;color:var(--dim);font-weight:500;font-size:11px">a new layout each pick</small>'; $('trackOpts').appendChild(b); }
  group('#trackOpts', (b) => selectTrack(+b.dataset.i));
  function selectTrackData() { if ($('stepRace').hidden || state !== 'menu') return; clearTimeout(selectTrackData.t); selectTrackData.t = setTimeout(renderData, 60); }
  function selectTrack(i) {
    if (i === RND_I) {      // the random circuit: a fresh layout on every pick
      const rb = $('rndTrk'); if (rb) rb.querySelector('small').textContent = 'building…';
      const prev = trackIdx; let seed = (Math.random() * 4294967296) >>> 0;
      if (!TRACKS[RND_I] && prev !== RND_I) { try { const sv = +localStorage.getItem('pitstopgp.rnd'); if (sv) seed = sv; } catch (e) {} }      // the first pick brings back the last layout
      const def = makeRandomTrack(seed);
      if (!def) { if (rb) rb.querySelector('small').textContent = 'could not build one: try again'; i = prev === RND_I ? 0 : prev; }
      else { if (rb) rb.querySelector('small').innerHTML = def.name + ' · ' + clamp(Math.round(pctNow() / 2 / def.km), 2, 60) + ' laps'; }
    }
    trackIdx = i; applyTrack(i); resetRace(); $('trackBlurb').textContent = TRACKS[i].blurb + ' '; if ($('trackElev')) $('trackElev').innerHTML = elevSvg(i); selectTrackData(); applyStep();
  }

  // ---------- Drawing ----------
  const RUBP = new Float32Array(RBINS);                 // rubber level already painted into trackC, per bin
  let RBOX = null;                                     // each bin's stroke bounds, for repainting just the patch around rubber that changed
  function rubSeg(b) { const P2 = TR.pts, n = P2.length, at = (i) => { const q = P2[((i % n) + n) % n]; return [q.x + q.nx * q.lo, q.y + q.ny * q.lo]; }; return [at(Math.floor(b * n / RBINS)), at(Math.floor((b + 1) * n / RBINS) + 1)]; }
  function rubStroke(b, r) {
    if (r < 0.02) return; const [a, z] = rubSeg(b);
    for (const [w, k] of [[24, 0.10], [10, 0.12]]) { tg.strokeStyle = 'rgba(0,0,0,' + (k * r).toFixed(3) + ')'; tg.lineWidth = w; tg.beginPath(); tg.moveTo(a[0], a[1]); tg.lineTo(z[0], z[1]); tg.stroke(); }
  }
  function paintRubber() {                             // the rubbered-in line, darker where more rubber has gone down
    paintRubber.t = performance.now(); rubDirty = false; if (!TR) return;
    if (LITE) { if (!paintRubber.full0) { paintRubber.full0 = true; if (paintRubber.dirty) { paintRubber.dirty = false; paintTrack(); paintRubber.full0 = true; } } return; }      // phones: no drawn rubber line (its grip still counts); a new race repaints away the old skid marks
    if (!RBOX || RBOX.tr !== TR) { RBOX = []; RBOX.tr = TR; for (let b = 0; b < RBINS; b++) { const [a, z] = rubSeg(b); RBOX.push([Math.min(a[0], z[0]) - 14, Math.min(a[1], z[1]) - 14, Math.max(a[0], z[0]) + 14, Math.max(a[1], z[1]) + 14]); } }
    tg.save(); tg.lineCap = 'round'; tg.lineJoin = 'round';
    if (!paintRubber.full0) {                          // the whole circuit: bare track, rubber, then the skid marks
      paintRubber.full0 = true; tg.setTransform(1, 0, 0, 1, 0, 0); tg.drawImage(baseC, 0, 0); tg.setTransform(RS, 0, 0, RS, 0, 0);
      for (let b = 0; b < RBINS; b++) { RUBP[b] = RUB[b]; rubStroke(b, RUB[b]); }
      tg.setTransform(1, 0, 0, 1, 0, 0); tg.drawImage(skidC, 0, 0, trackC.width, trackC.height); tg.restore(); return;
    }
    // only the stretches whose rubber has moved on: restore that patch of bare track and draw it again exactly (many faint strokes on top would round darker and darker)
    const runs = []; for (let b = 0; b < RBINS; b++) if (Math.abs(RUB[b] - RUBP[b]) >= 0.05) { const r = runs[runs.length - 1]; if (r && r[1] === b - 1 && b - r[0] < 8) r[1] = b; else runs.push([b, b]); }
    for (const [b0, b1] of runs.slice(0, 80)) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let b = b0; b <= b1; b++) { const q = RBOX[b]; x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[2]); y1 = Math.max(y1, q[3]); }
      const px0 = Math.max(0, Math.floor(x0 * RS)), py0 = Math.max(0, Math.floor(y0 * RS)), px1 = Math.min(trackC.width, Math.ceil(x1 * RS)), py1 = Math.min(trackC.height, Math.ceil(y1 * RS)), pw = px1 - px0, ph = py1 - py0; if (pw <= 0 || ph <= 0) continue;
      tg.save(); tg.setTransform(1, 0, 0, 1, 0, 0); tg.beginPath(); tg.rect(px0, py0, pw, ph); tg.clip(); tg.drawImage(baseC, px0, py0, pw, ph, px0, py0, pw, ph);
      tg.setTransform(RS, 0, 0, RS, 0, 0); tg.lineCap = 'round';
      const wx0 = px0 / RS, wy0 = py0 / RS, wx1 = px1 / RS, wy1 = py1 / RS;
      for (let b = 0; b < RBINS; b++) { const q = RBOX[b]; if (q[2] < wx0 || q[0] > wx1 || q[3] < wy0 || q[1] > wy1) continue; rubStroke(b, b >= b0 && b <= b1 ? RUB[b] : RUBP[b]); }
      tg.setTransform(1, 0, 0, 1, 0, 0); tg.drawImage(skidC, px0 / 2, py0 / 2, pw / 2, ph / 2, px0, py0, pw, ph); tg.restore();
      for (let b = b0; b <= b1; b++) RUBP[b] = RUB[b];
    }
    tg.restore();
  }
  const CAR_P = (() => {                               // a top-down open-wheel race car, built once: body, wings, cockpit, halo
    const mir = (pts) => pts.concat(pts.slice().reverse().map(([x, y]) => [x, -y])), poly = (pts) => { const p = new Path2D(); pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); return p; };
    const body = poly(mir([[16.6, -1.1], [12, -1.9], [6, -2.6], [4.2, -3.6], [2.4, -5.9], [-5.5, -6.3], [-8.5, -5], [-11, -3], [-13.6, -2.2], [-15, -1.6]]));
    const fwing = poly(mir([[18, -8.8], [15.2, -8.8], [14.4, -6.5], [14.2, -1.4]])), rwing = new Path2D(); rwing.rect(-18.2, -6.9, 3.4, 13.8);
    const cock = new Path2D(); cock.ellipse(0.2, 0, 3.9, 2.25, 0, 0, TAU); const pods = poly(mir([[1.8, -5.6], [-4.5, -5.8], [-6.5, -4.6], [-4.5, -3.4], [1, -3.6]]));
    const halo = new Path2D(); halo.moveTo(3.6, 0); halo.lineTo(1.2, -2.1); halo.moveTo(3.6, 0); halo.lineTo(1.2, 2.1); halo.moveTo(1.2, -2.1); halo.lineTo(-1.8, -2.1); halo.moveTo(1.2, 2.1); halo.lineTo(-1.8, 2.1);
    return { body, fwing, rwing, cock, pods, halo };
  })();
  function drawCar(c) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.a + (c.slideV || 0) + (c.spinYaw || 0)); ctx.scale(0.86, 0.86);
    const wc = c._wc || (c._wc = c.color2 || (/^#[0-9a-f]{6}$/i.test(c.color) ? shade(c.color, 0.5) : '#222'));
    ctx.fillStyle = 'rgba(0,0,0,.32)'; ctx.fillRect(-17, -8, 35, 18);      // shadow
    const sa = (c.steerS || 0) * steerMax(Math.hypot(c.vx, c.vy)), tc = COMP[c.tyre].col;        // the front wheels turn with the steering
    for (const [wx, wy, fr, ww, wh] of [[9.6, -7.7, 1, 6.6, 3.8], [9.6, 7.7, 1, 6.6, 3.8], [-10.6, -7.6, 0, 7.8, 4.6], [-10.6, 7.6, 0, 7.8, 4.6]]) {
      ctx.save(); ctx.translate(wx, wy); if (fr) ctx.rotate(sa);
      ctx.fillStyle = '#0c0d10'; ctx.fillRect(-ww / 2, -wh / 2, ww, wh);
      ctx.fillStyle = tc; ctx.fillRect(-ww / 2 + 1, -0.6, ww - 2, 1.2);
      ctx.restore();
    }
    ctx.fillStyle = '#16181d'; ctx.fillRect(8.6, -6.2, 2, 12.4); ctx.fillRect(-11.6, -5.8, 2, 11.6);      // the axles under the bodywork
    ctx.fillStyle = c.color; ctx.fill(CAR_P.body);
    ctx.fillStyle = wc; ctx.fill(CAR_P.pods); if ((c.wing || 0) > 0.7) {} else if ((c.wing || 0) > 0.05) { ctx.save(); ctx.fillStyle = '#555'; ctx.globalAlpha = 0.5 + 0.5 * (1 - c.wing); ctx.fill(CAR_P.fwing); ctx.restore(); } else ctx.fill(CAR_P.fwing);      // a broken nose: the wing is gone
    ctx.fillStyle = c.drs ? '#3ddc97' : wc; ctx.fill(CAR_P.rwing);
    ctx.fillStyle = '#0b0c0f'; ctx.fill(CAR_P.cock);
    ctx.fillStyle = c.player ? '#ffd166' : '#f1f3f5'; ctx.beginPath(); ctx.arc(-0.8, 0, 1.8, 0, TAU); ctx.fill();      // the driver's helmet
    ctx.strokeStyle = '#2a2d34'; ctx.lineWidth = 0.9; ctx.stroke(CAR_P.halo);
    if ((c.brkL || 0) > 0.15) { ctx.fillStyle = 'rgba(255,40,40,' + Math.min(1, 0.45 + c.brkL).toFixed(2) + ')'; ctx.fillRect(-19.6, -1.2, 1.6, 2.4); ctx.fillStyle = 'rgba(255,60,60,.22)'; ctx.beginPath(); ctx.arc(-19.5, 0, 6, 0, TAU); ctx.fill(); }      // brake light
    if (c.drs) { ctx.strokeStyle = 'rgba(61,220,151,.55)'; ctx.lineWidth = 1.5; for (const y of [-5, 0, 5]) { ctx.beginPath(); ctx.moveTo(-19, y); ctx.lineTo(-31 - 6 * Math.random(), y); ctx.stroke(); } }
    if (c.player) { ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(-20, -10, 39.5, 20, 5); ctx.stroke(); }
    ctx.restore();
  }
  function drawTow(c) {
    if (c.dr < 0.12) return;
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.a);
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.15 + 0.5 * c.dr).toFixed(2) + ')'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
    for (const [y, a, b] of [[-7, 24, 44], [0, 28, 54], [7, 24, 40]]) { ctx.beginPath(); ctx.moveTo(a + 8 * c.dr, y); ctx.lineTo(b + 18 * c.dr, y); ctx.stroke(); }
    ctx.restore();
  }
  function txt(s, x, y, size, color, align, weight) {
    ctx.font = (weight || 700) + ' ' + size + 'px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.textAlign = align || 'center'; ctx.fillStyle = color;
    const w = ctx.measureText(s).width, room = VW - 16; if (w > room && (align || 'center') === 'center') { ctx.font = (weight || 700) + ' ' + Math.max(11, Math.floor(size * room / w)) + 'px "Barlow Condensed", "Arial Narrow", sans-serif'; }
    ctx.fillText(s, x, y);
  }
  function panel(x, y, w, h) { ctx.fillStyle = 'rgba(10,13,18,.85)'; ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.fill(); }

  function drawEvents(now) {
    const rn = ev.rain || 0;
    if (rn > 0.02) {
      ctx.fillStyle = 'rgba(8,20,44,' + (0.3 * rn).toFixed(3) + ')'; ctx.fillRect(0, 0, VW, VH);
      ctx.strokeStyle = 'rgba(190,215,255,' + (0.4 * rn).toFixed(3) + ')'; ctx.lineWidth = 1; ctx.beginPath();
      const n = Math.round(120 * rn), t = now / 1000;
      for (let i = 0; i < n; i++) { const x = ((i * 97.3 + t * 140) % (VW + 60)) - 30, y = ((i * 53.1 + t * 520) % (VH + 40)) - 20; ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 14); }
      ctx.stroke();
    }
    if (ev.sc && ev.sc.active) {
      ctx.strokeStyle = 'rgba(255,183,3,' + (0.35 + 0.35 * (0.5 + 0.5 * Math.sin(now / 200))).toFixed(2) + ')'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, VW - 6, VH - 6);
      txt((ev.sc.vsc ? 'VIRTUAL SAFETY CAR' : 'SAFETY CAR') + '  ·  no overtaking  ·  ' + Math.max(0, Math.ceil(ev.sc.until - raceT)) + 's', VW / 2, 100, 26, '#ffb703');
    }
  }
  function drawCells(px, py, k) {
    for (const c of ev.cells) {
      const x = px(c.x), y = py(c.y), r = c.r * k; if (r < 2) continue;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(72,149,239,' + (0.7 * c.peak).toFixed(2) + ')'); g.addColorStop(0.6, 'rgba(72,149,239,' + (0.34 * c.peak).toFixed(2) + ')'); g.addColorStop(1, 'rgba(72,149,239,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      if (c.sat) continue;
      const sp = Math.hypot(c.vx, c.vy) || 1, len = Math.min(28, r * 0.75), ax = x + c.vx / sp * len, ay = y + c.vy / sp * len;
      ctx.strokeStyle = 'rgba(215,232,255,.85)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ax, ay); ctx.stroke();
      const a = Math.atan2(c.vy, c.vx); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax - Math.cos(a - 0.5) * 6, ay - Math.sin(a - 0.5) * 6); ctx.moveTo(ax, ay); ctx.lineTo(ax - Math.cos(a + 0.5) * 6, ay - Math.sin(a + 0.5) * 6); ctx.stroke();
    }
  }
  function drawRadar() {
    const R = TR.radar; if (!R) return;
    const x0 = VW - 396, y0 = 10, px = (x) => x0 + R.ox + x * R.k, py = (y) => y0 + R.oy + y * R.k;
    ctx.drawImage(R.c, x0, y0, 388, 244);
    ctx.save(); ctx.beginPath(); ctx.roundRect(x0, y0 + 24, 388, 220, 8); ctx.clip(); drawCells(px, py, R.k); ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 1; ctx.strokeRect(px(cam.x), py(cam.y), camW() * R.k, camH() * R.k);
    for (const c of cars) { if (c.player) continue; ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(px(c.x), py(c.y), 3, 0, TAU); ctx.fill(); }
    if (P) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(px(P.x), py(P.y), 5, 0, TAU); ctx.fill(); ctx.fillStyle = P.color; ctx.beginPath(); ctx.arc(px(P.x), py(P.y), 3.4, 0, TAU); ctx.fill(); }
    ctx.save(); ctx.beginPath(); ctx.roundRect(x0, y0 + 24, 388, 220, 8); ctx.clip(); ctx.strokeStyle = 'rgba(159,196,245,.9)'; ctx.fillStyle = 'rgba(159,196,245,.9)'; ctx.lineWidth = 2;
    for (const c of ev.cells) { if (c.sat) continue; const sp = Math.hypot(c.vx, c.vy) || 1, ux = c.vx / sp, uy = c.vy / sp, L = 14 + sp * 0.9, ax = px(c.x), ay = py(c.y), bx = ax + ux * L, by = ay + uy * L;      // which way each rain cell is heading, longer when faster
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - ux * 7 - uy * 5, by - uy * 7 + ux * 5); ctx.lineTo(bx - ux * 7 + uy * 5, by - uy * 7 - ux * 5); ctx.closePath(); ctx.fill(); }
    ctx.restore();
    const ri = radarInfo();
    txt(ri.text, x0 + 194, y0 + 17, 14, ri.raining ? '#4895ef' : ri.eta != null ? '#9fc4f5' : '#aeb6c2', 'center', 600);
    if (ev.cells.length) { const o = wxOutlook(); ctx.fillStyle = 'rgba(11,14,18,.75)'; ctx.fillRect(x0 + 4, y0 + 222, 380, 20); txt(o.text.replace(/ \(the track[^)]*\)/, ''), x0 + 194, y0 + 237, 12, '#cfe0f7', 'center', 600); }
  }
  function drawMini() {
    if (radarOpen) { drawRadar(); return; }
    const m = TR.mini; if (!m) return;
    const x0 = VW - 208, y0 = 10;
    ctx.drawImage(m.c, x0, y0, 200, 125);
    const px = (x) => x0 + m.ox + (x - m.bx0) * m.k, py = (y) => y0 + m.oy + (y - m.by0) * m.k;
    if (ev.cells.length) { ctx.save(); ctx.beginPath(); ctx.roundRect(x0, y0, 200, 125, 8); ctx.clip(); drawCells(px, py, m.k); ctx.restore(); }       // rain arriving, over the circuit
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.font = '700 10px "Barlow Condensed", Arial Narrow, sans-serif'; ctx.textAlign = 'left'; ctx.fillText('RADAR  (X)', x0 + 8, y0 + 13);
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1; ctx.strokeRect(px(cam.x), py(cam.y), camW() * m.k, camH() * m.k);
    ctx.fillStyle = '#ffb703'; ctx.fillRect(px(PIT.x0), py(PIT.y1) - 2, Math.max(4, (PIT.x1 - PIT.x0) * m.k), 3);        // pit lane
    for (const c of cars) { if (c.player) continue; ctx.fillStyle = c.color; ctx.beginPath(); ctx.arc(px(c.x), py(c.y), 3, 0, TAU); ctx.fill(); }
    if (P) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(px(P.x), py(P.y), 5, 0, TAU); ctx.fill(); ctx.fillStyle = P.color; ctx.beginPath(); ctx.arc(px(P.x), py(P.y), 3.4, 0, TAU); ctx.fill(); }
  }
  function draw(now) {
    { const on = !qualiRun && (state === 'race' || state === 'countdown' || String(state).startsWith('paused')) && !!P && !P.finished; if (on !== draw._on) { draw._on = on; document.body.classList.toggle('racing', on); } }      // the Box bar only while your race is on
    if (window.__dpf) window.__dpf.m = [['start', performance.now()]];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const me = P, bx = (BOX.x0 + BOX.x1) / 2;
    const cf = camFocus() || selCar() || me;
    if (cf) { const k = camSnap ? 1 : 0.12; cam.x += (cf.x + cf.vx * 0.35 - camW() / 2 - cam.x) * k; cam.y += (cf.y + cf.vy * 0.35 - camH() / 2 - cam.y) * k; camSnap = false; }
    cam.x = clamp(cam.x, 0, WW - camW()); cam.y = clamp(cam.y, 0, WH - camH());
    const cx0 = Math.round(cam.x), cy0 = Math.round(cam.y);
    if (rubDirty && (!paintRubber.t || performance.now() - paintRubber.t > 1000)) paintRubber();
    ctx.drawImage(trackC, cx0 * RS, cy0 * RS, camW() * RS, camH() * RS, 0, 0, VW, VH);
    ctx.save(); ctx.scale(ZOOM, ZOOM); ctx.translate(-cx0, -cy0);
    if (window.__dpf) window.__dpf.m.push(['blit', performance.now()]);
    if (me) {
      const need = me.fuel < 20 * (TR.def.burn || 1) + 6 || me.wear > 0.75 || me.dmg > 0.5, pulse = 0.5 + 0.5 * Math.sin(now / (need ? 140 : 380));
      ctx.strokeStyle = 'rgba(255,183,3,' + (need ? 0.35 + 0.65 * pulse : 0.15 + 0.25 * pulse) + ')';
      ctx.lineWidth = 3; ctx.strokeRect(BOX.x0 - 3, BOX.y0 - 3, SLOT_W + 6, SLOT_H + 6);
      if ((need || me.callPit) && !me.pitting && (me.mode === 'track' || me.mode === 'out')) {   // clickable label
        panel(bx - 125, PIT.y0 - 52, 250, 28);
        txt(me.callPit ? 'PIT CALLED  ·  in ~' + pitEta(me) + 's  ·  tap to cancel' : 'BOX BOX  ·  tap to pit', bx, PIT.y0 - 33, 16, me.callPit ? '#3ddc97' : '#ffb703');
      }
    }
    for (const p of parts) { ctx.fillStyle = (p.w ? 'rgba(232,234,240,' : 'rgba(70,70,76,') + (0.45 * (1 - p.l)).toFixed(2) + ')'; ctx.beginPath(); ctx.arc(p.x + Math.sin(p.l * 9) * 4, p.y - p.l * 14, 3 + p.l * 6, 0, TAU); ctx.fill(); }
    for (const c of cars) drawTow(c);
    if (window.__dpf) window.__dpf.m.push(['parts', performance.now()]);
    for (const c of cars) if (c.pitting && c.mode === 'stop') {                  // AI crews and hoses
      const cx0 = slotCx(c.slot);
      ctx.strokeStyle = '#ef476f'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx0, SLOT_Y0 - 2); ctx.lineTo(c.x + 2, c.y - 2); ctx.stroke();
    }
    if (me && me.pitting) {
      ctx.strokeStyle = '#ef476f'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(bx, BOX.y0 - 2); ctx.quadraticCurveTo(bx + 8, BOX.y0 + 10, me.x + 4, me.y - 2); ctx.stroke();
      for (let k = 0; k < 4; k++) {
        const ang = k * Math.PI / 2 + Math.PI / 4, j = Math.sin(now / 90 + k * 2) * 1.5;
        const cx0 = me.x + Math.cos(ang) * (18 + j), cy0 = me.y + Math.sin(ang) * (14 + j);
        ctx.fillStyle = '#f1f3f5'; ctx.beginPath(); ctx.arc(cx0, cy0, 3.6, 0, TAU); ctx.fill();
        ctx.fillStyle = k < 2 ? '#3ddc97' : '#ffb703'; ctx.beginPath(); ctx.arc(cx0, cy0 + 1.4, 2.7, 0, Math.PI); ctx.fill();
      }
    }
    if ((ev.dryLine || 0) > 0.12 && (ev.rain || 0) > 0.04) {      // the dry line: a darker stripe along the racing line
      if (!TR.linePath) { const pth = new Path2D(); for (let s0 = 0; s0 <= TOTAL; s0 += 18) { const q = posAt(s0, lineOff(s0)); if (s0) pth.lineTo(q.x, q.y); else pth.moveTo(q.x, q.y); } TR.linePath = pth; }
      ctx.save(); ctx.strokeStyle = 'rgba(28,30,34,' + (0.45 * ev.dryLine).toFixed(2) + ')'; ctx.lineWidth = 11; ctx.lineJoin = 'round'; ctx.stroke(TR.linePath); ctx.restore();
    }
    if (ev.debris && ev.debris.length) for (const d of ev.debris) {      // carbon fibre on the track and a waved yellow flag beside it
      const q = posAt(d.s, d.lat), a = headAt(d.s); ctx.fillStyle = '#2b2f36';
      for (let k = 0; k < 3 + 2 * d.n; k++) { const r1 = Math.sin(d.seed + k * 12.9898) * 43758.5453, r2 = Math.sin(d.seed + k * 78.233) * 12345.678; const ox = ((r1 - Math.floor(r1)) - 0.5) * 16, oy = ((r2 - Math.floor(r2)) - 0.5) * 12; ctx.fillRect(q.x + ox * Math.cos(a) - oy * Math.sin(a), q.y + ox * Math.sin(a) + oy * Math.cos(a), 3, 2); }
      const e = posAt(d.s, (d.lat >= 0 ? 1 : -1) * (twAt(d.s) + 14)); ctx.fillStyle = Math.floor(now / 250) % 2 ? '#ffd60a' : '#ffb703'; ctx.fillRect(e.x - 4, e.y - 7, 8, 6); ctx.fillStyle = '#ddd'; ctx.fillRect(e.x - 4, e.y - 7, 1.2, 12);
    }
    for (const c of cars) if (!c.player) drawCar(c);
    if ((ev.rain || 0) > 0.15 || (ev.cells && ev.cells.length)) {
      ctx.save(); ctx.fillStyle = '#dfe6ee';
      for (const c of cars) { const w = c.wet || 0, sp = Math.hypot(c.vx, c.vy); if (w < 0.25 || sp < 70 || c.mode !== 'track' || c.finished) continue;
        const k = clamp((w - 0.2) / 0.6, 0, 1) * clamp((sp - 70) / 150, 0, 1), ca = Math.cos(c.a), sa = Math.sin(c.a), jt = Math.sin(now / 90 + c.x) * 2;
        for (let j = 0; j < 3; j++) { const d = 20 + j * 15, r = 6 + j * 5, sp2 = 7 + j * 4; ctx.globalAlpha = k * (0.24 - j * 0.06); ctx.beginPath();      // a plume off each rear wheel that spreads and fades
          for (const sd of [-1, 1]) { const x = c.x - ca * d - sa * sp2 * sd, y = c.y - sa * d + ca * sp2 * sd + jt * 0.3 * sd; ctx.moveTo(x + r * 1.4, y); ctx.ellipse(x, y, r * 1.4, r, c.a, 0, 6.2832); }
          ctx.fill(); } }
      ctx.restore();
    }
    if (window.__dpf) window.__dpf.m.push(['tows+crews', performance.now()]);
    if (me) drawCar(me);

    if (window.__dpf) window.__dpf.m.push(['cars', performance.now()]);
    if (me && me.pitting) {
      const done = me.fuel >= (autoMode || me.mode === 'stop' ? me.fuelTarget : TANK) - 0.01 && me.wear <= 0 && me.dmg <= 0;
      panel(bx - 82, PIT.y0 - 80, 164, 50);
      txt('PIT STOP  ' + me.pitT.toFixed(1) + 's', bx, PIT.y0 - 58, 20, '#ffb703');
      txt(autoMode || me.pitT < 0.9 ? 'Crew working...' : done ? 'READY  ·  press UP' : 'UP to leave early', bx, PIT.y0 - 38, 14, done ? '#3ddc97' : '#c3cad4', 'center', 600);
    }
    for (const y of yellows) {
      ctx.fillStyle = '#ffd60a'; ctx.beginPath(); ctx.moveTo(y.x, y.y - 30); ctx.lineTo(y.x + 11, y.y - 12); ctx.lineTo(y.x - 11, y.y - 12); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,214,10,' + (0.3 + 0.3 * Math.sin(now / 150)) + ')'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(y.x, y.y, 24, 0, TAU); ctx.stroke();
    }
    ctx.restore();
    drawEvents(now);
    if (window.__dpf) window.__dpf.m.push(['restore', performance.now()]);
    drawMini();
    if (window.__dpf) window.__dpf.m.push(['events', performance.now()]);
    if (me && state === 'race' && !over) {
      if (me.fuel <= 0) txt('OUT OF FUEL  ·  limp to the pits', VW / 2, 34, 30, '#ef476f');
      else if (me.fuel < 16 * (TR.def.burn || 1) + 6 && !me.pitting && Math.floor(now / 350) % 2) txt('LOW FUEL  ·  PIT NOW  (press B)', VW / 2, 34, 30, '#ffb703');
    }
    if (me && state === 'race' && !over && yellows.some((y) => y !== me && y.D - me.D > 0 && y.D - me.D < 450)) txt('YELLOW FLAG  ·  slow car ahead  ·  lift off', VW / 2, 64, 24, '#ffd60a');
    if (toastMsg && performance.now() < toastMsg.until) txt(toastMsg.text, VW / 2, VH - 16, 24, toastMsg.color);
    if (window.__dpf) window.__dpf.m.push(['mini', performance.now()]);
    if (RPL) { panel(VW / 2 - 190, 8, 380, 30); txt('REPLAY  ·  ' + RPL.clip.title, VW / 2, 29, 16, '#ffb703'); if (Math.floor(now / 500) % 2) { ctx.fillStyle = '#ef476f'; ctx.beginPath(); ctx.arc(VW / 2 - 175, 23, 5, 0, TAU); ctx.fill(); } }
    else if (TV.on && TV.cap && state === 'race') { panel(VW / 2 - 190, 8, 380, 30); txt('TV  ·  ' + TV.cap, VW / 2, 29, 16, '#4cc9f0'); }
    if (state === 'countdown' || (state === 'race' && raceT < 1)) {
      const lit = state === 'countdown' ? Math.min(3, Math.floor(cd / 0.8)) : 0;
      ctx.fillStyle = 'rgba(10,13,18,.85)'; ctx.beginPath(); ctx.roundRect(VW / 2 - 92, 56, 184, 54, 8); ctx.fill();
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = state === 'race' ? '#3ddc97' : i < lit ? '#ef476f' : '#2a2f38';
        ctx.beginPath(); ctx.arc(VW / 2 - 50 + i * 50, 83, 16, 0, TAU); ctx.fill();
      }
    }
    if (state.startsWith('paused')) { ctx.fillStyle = 'rgba(8,10,14,.6)'; ctx.fillRect(0, 0, VW, VH); txt('PAUSED  ·  press P', VW / 2, VH / 2, 44, '#e9edf2'); }
  }

  // ---------- HUD ----------
  const CMP = () => (document.body.classList.contains('phone') && !SET.classic) || SET.hud !== 'full';      // the tidy phone race screen: shorter labels that fit
  const el = { lap: $('hLap'), pos: $('hPos'), spd: $('hSpd'), last: $('hLast'), best: $('hBest'), fuel: $('hFuel'), tyre: $('hTyre'), mF: $('mFuel'), mT: $('mTyre'), cF: $('cFuel'), cT: $('cTyre'), dmg: $('hDmg'), mD: $('mDmg'), cD: $('cDmg'), comp: $('hComp'), tow: $('hTow'), ev: $('hEv') };
  const chips = [...document.querySelectorAll('#compBtns button')], fchips = [...document.querySelectorAll('#fuelBtns button')], boxBtn = $('boxBtn');
  chips.forEach((b) => b.addEventListener('click', () => { const t = selCar(); if (!t) return; t.nextTyre = b.dataset.c; if (t !== P) t.userTyre = true; }));
  const fuelPerLap = (me) => me.fuelRate || 100 / (TR.def.lpt || 6) * (1 + 0.2 * me.style);      // % of a tank per lap: measured once a lap has been run, estimated before
  function fuelPlanHtml(me, tg, per, need) {           // in plain words: how far this fill goes, and how many more stops it means
    const left = Math.max(0, LAPS - me.D / TOTAL), lastsL = tg / per, nStops = (fill) => Math.max(0, Math.ceil((left * per * 1.06 + 3) / Math.max(1, fill) - 1e-6) - 1);
    let h = 'Lasts <b>~' + lastsL.toFixed(1) + ' laps</b> of ' + left.toFixed(1) + ' to go · ';
    const n = nStops(tg);
    if (n === 0) h += '<b class="good">enough to finish</b>' + (tg > need + 12 ? ' · <b>' + Math.round((tg - need) * FUEL_KG / TANK) + ' kg</b> more than needed (slower)' : '');
    else {
      const even = clamp(Math.ceil((left * per * 1.06 + 3) / (n + 1)) + 2, 10, 100);      // the lightest fill that still makes it in the same number of stops
      h += '<span class="bad">' + n + ' more stop' + (n > 1 ? 's' : '') + '</span> after this one' + (n === 1 && nStops(100) === 0 ? ' · fill to <b>' + need + '%</b> to go to the end' : '') + (even < tg - 4 ? ' · <b>' + even + '%</b> does the same number of stops, lighter' : '');
    }
    return h;
  }
  const fuelNeedRaw = (me) => Math.ceil(Math.max(0, LAPS - me.D / TOTAL) * fuelPerLap(me) * 1.06 + 3), fuelToFinish = (me) => clamp(fuelNeedRaw(me), 10, 100);      // what the rest of the race needs, plus a small margin, if you stop now
  const fuelTyre1 = (t) => { const k = t.nextTyre, life = (TR.def.life && TR.def.life[k]) || (k === 'I' || k === 'W' ? 5 : 6); return clamp(Math.ceil((life + 1) * fuelPerLap(t) + 3), 10, Math.min(100, fuelToFinish(t))); };      // fuel for the new tyres' life to the cliff, plus a lap
  fchips.forEach((b) => b.addEventListener('click', () => { const t = selCar(); if (!t) return; t.fuelTarget = b.dataset.f === 'end' ? fuelToFinish(t) : b.dataset.f === 'tyre1' ? fuelTyre1(t) : +b.dataset.f; if (t !== P) t.userFuel = true; }));
  $('fuelRange').addEventListener('input', (e) => { const t = selCar(); if (t) { t.fuelTarget = +e.target.value; if (t !== P) t.userFuel = true; } });
  document.querySelectorAll('#pitPresets button').forEach((b) => b.addEventListener('click', () => {
    const me = P; if (!me || state !== 'race' || me.finished || me.mode !== 'track') return;
    if (b.dataset.p === 'repeat') { if (!lastPitCall) { toast('No stop yet to repeat', '#ffb703'); return; } me.nextTyre = lastPitCall.tyre; me.fuelTarget = lastPitCall.fuel; }
    else { const wc = wetClass(me); me.nextTyre = wc !== 'slick' ? wc : pickTyre(me); me.fuelTarget = aiFuelTarget(me); }
    me.callPit = true; stackWarn(); toast('Pit called: ' + COMP[me.nextTyre].name + ', fuel to ' + me.fuelTarget + '%', '#3ddc97');
  }));
  const level = (node, v) => { node.className = v < 0.2 ? 'low' : v < 0.45 ? 'mid' : ''; };
  const setH = (e, h) => { if (e && e._h !== h) { e._h = h; e.innerHTML = h; } }, setT = (e, t) => { if (e && e._t !== t) { e._t = t; e.textContent = t; } };      // touch the page only when the text changes: every write makes the browser lay out again
  const RVT = { t: 0 };
  function cliffLaps(c) {        // laps until the worst tyre reaches the cliff (40% left), at this car's measured wear rate
    const tw = c.tw || [c.wear], worst = Math.max(...tw); if (worst + (c.cliffOff || 0) >= 0.6) return 0;
    const lf = (curDef().life || {})[c.tyre]; let r;
    if (lf) r = 0.6 / lf * clamp(c.wearRatio || 1, 0.7, 1.5); else if (c.wearRate) r = c.wearRate; else return null;
    const k = worst > 0.05 ? clamp(worst / Math.max(0.02, c.wear || 0), 1, 1.6) : 1;
    c._wpl = r * k; return (0.6 - worst) / (r * k);
  }
  function cliffTxt(cl, wpl, caps) {        // nobody knows exactly where a set goes off: show a range of laps around the 60%-worn estimate
    let t;
    if (cl == null) t = 'cliff at ~40% left'; else if (cl <= 0) t = 'past the cliff';
    else { const d = wpl > 0 ? CLIFF_SPAN / wpl : 1, lo = Math.max(0, Math.floor(cl - d)), hi = Math.max(lo + 1, Math.ceil(cl + d)); t = lo === 0 ? 'cliff within ~' + hi + ' lap' + (hi === 1 ? '' : 's') : 'cliff in ~' + lo + '–' + hi + ' laps'; }
    return caps ? t.toUpperCase() : t;
  }
  function rvQuad(c) { const col = (w) => (1 - w > 0.55 ? '#3ddc97' : 1 - w > 0.4 ? '#ffb703' : '#ef476f'); return '<div class="rvQ">' + (c.tw || [c.wear, c.wear, c.wear, c.wear]).map((w) => '<i style="background:' + col(w) + '">' + Math.round((1 - w) * 100) + '</i>').join('') + '</div>'; }
  // In the race: the strategy simulator again, from where the selected car is now (its tyres, their wear, its fuel), and a lap-by-lap forecast to the flag.
  const STOP_EXTRA = 5;      // what a stop costs beyond the pit lane: a cold out-lap and rejoining in traffic
  function stratFrom(c) {
    if (!TR || !TR.def || !c || !'SMH'.includes(c.tyre)) return null; const d = curDef(), life = d.life || { S: 4, M: 6, H: 11 };
    let base = tyreCache[d.name]; if (!base) { renderTyreInfo(); base = tyreCache[d.name]; } if (!base || base.M == null) return null;
    const lapNow = Math.floor(Math.max(0, c.D) / TOTAL), rem = LAPS - lapNow; if (rem < 1) return null;
    const burn = fuelPerLap(c), tankL = Math.floor(100 / burn), lane = d.pit != null ? d.pit : 7.5, wg0 = wearGrip(0.05), wS = c.wearRate && life[c.tyre] && c.lapsDone >= 2 ? clamp(c.wearRate / (0.6 / life[c.tyre]), 0.8, 1.3) : 1;
    const stint = (k, laps, f0, w0) => { let t = 0, f = f0, w = w0; const wpl = 0.6 / (life[k] || 6) * wS; for (let i = 0; i < laps; i++) { w += wpl; f -= burn; const g = wearGrip(w); t += base[k] + OVT.sF * (f + burn / 2 - 60) + base[k] * Math.max(0, wg0 - g) / g * OVT.sW; } return t; };
    const best = {}, K = ['S', 'M', 'H'], has2 = (extra) => hasWet(c.used) || new Set([...c.used, ...extra]).size > 1;
    for (let n = 0; n <= 2; n++) {
      const seqs = []; const gen = (a) => { if (a.length === n) { if (has2(a)) seqs.push(a); return; } K.forEach((k) => gen(a.concat([k]))); }; gen([]);
      const frac = Math.max(0, c.D) / TOTAL - lapNow, go = (lens) => { if ((lens[0] - frac) * burn > c.fuel - Math.max(2, 0.4 * burn) || (lens[0] > 1 && c.wear + (lens[0] - frac) * 0.6 / (life[c.tyre] || 6) * wS > Math.max(0.82, c.wear + 0.05))) return;      // never plan to run a set much past the cliff
        seqs.forEach((sq) => { if (lens.slice(1).some((x, i) => x > Math.ceil(life[sq[i]] * 1.35))) return;
          let t = stint(c.tyre, lens[0], c.fuel, c.wear); for (let i = 0; i < sq.length; i++) { const need = lens[i + 1] * burn + 3; if (need > 100.5) return; t += lane + STOP_EXTRA + Math.max(need / REFUEL_RATE, TYRE_TIME) + stint(sq[i], lens[i + 1], need, 0); }
          if (!best[n] || t < best[n].t) { let e = lapNow; best[n] = { n, t, seq: [c.tyre].concat(sq), lens: lens.slice(), ends: lens.map((x) => (e += x)) }; } }); };
      const split = (k, left, acc) => { if (k === 1) { if (left >= 1 && (acc.length === 0 || left <= tankL)) go(acc.concat([left])); return; } for (let x = 1; x <= left - k + 1; x++) { if (acc.length && x > tankL) break; split(k - 1, left - x, acc.concat([x])); } };
      split(n + 1, rem, []);
    }
    const all = Object.values(best).sort((a, b) => a.t - b.t); return all.length ? { plans: all, burn } : null;
  }
  function planTabHtml(c) {
    const r = stratFrom(c), lbl = c === P ? 'Car 1' : 'Car 2', cur = c.plan && c.plan.ends ? c.plan : null;
    let h = '<div class="lab" style="margin-top:6px">' + lbl + ' · strategy from here</div>';
    if (!cur && c !== P && c.wall) { const w = c.wall; h += '<div class="wx" style="margin:4px 0 6px">Auto: ' + (w.n ? 'box lap <b>' + w.stop + '</b> for <b style="color:' + COMP[w.tyre].col + '">' + COMP[w.tyre].name.toLowerCase() + 's</b>' + (w.n > 1 ? ', then one more stop' : '') : '<b>to the flag</b>') + '<span class="dim"> · re-planned every lap</span></div>'; }
    else if (!cur && c !== P) h += '<div class="wx" style="margin:4px 0 6px">Auto: the pit wall plans car 2\'s stops<span class="dim"> · weather and safety cars are called as they come</span></div>';
    if (cur && c !== P) h += '<div style="margin:0 0 6px"><button class="opt" data-lp="auto" style="flex:none;padding:3px 10px;font-size:12px">Back to auto</button></div>';
    if (cur) { const dn = cur.stops0 != null ? c.pitStops - cur.stops0 : cur.next, left = cur.ends.slice(dn, -1); h += '<div class="wx" style="margin:4px 0 6px">Current plan: ' + (left.length ? left.map((l, i) => 'box lap <b>' + l + '</b> for <b style="color:' + COMP[cur.seq[dn + i + 1]].col + '">' + COMP[cur.seq[dn + i + 1]].name.toLowerCase() + 's</b>').join(', ') : '<b>to the flag</b>') + '</div>'; }
    if (!r) return h + '<p class="dim">' + (!'SMH'.includes(c.tyre) ? 'In the wet the plan depends on the weather: see the Forecast tab.' : LAPS - Math.floor(Math.max(0, c.D) / TOTAL) < 1 ? 'Last lap.' : 'No plan fits the fuel left: box now.') + '</p>';
    RVT.plans = r.plans; const t0 = r.plans[0].t, wo = wxOutlook();
    if (wo.start != null && (wo.start < (LAPS - Math.floor(Math.max(0, c.D) / TOTAL)) * (TR.def.lapT || 50))) h += '<div class="wx" style="margin:4px 0 6px;border-color:#4895ef">🌧 Rain ' + (wo.start < 8 ? 'is on track now' : 'due in ~' + Math.max(1, Math.round(wo.start / (TR.def.lapT || 50))) + ' lap' + (Math.round(wo.start / (TR.def.lapT || 50)) > 1 ? 's' : '')) + '. These plans assume it stays dry: see the Forecast tab before you box for slicks.</div>';
    h += '<table class="tbl" style="font-size:13px"><tbody>' + r.plans.slice().sort((a, b) => a.n - b.n).map((p) => { const ix = r.plans.indexOf(p);
      return '<tr' + (p.t === t0 ? ' class="me"' : '') + '><td><b>' + (p.n ? p.n + ' more stop' + (p.n > 1 ? 's' : '') : 'Stay out') + '</b></td><td>' + p.seq.map((k, j) => '<b style="color:' + COMP[k].col + '">' + k + '</b>' + p.lens[j]).join(' → ') + (p.n ? '<br><span class="dim" style="font-size:12px">box lap ' + p.ends.slice(0, -1).join(', ') + '</span>' : '') + '</td><td style="text-align:right">' + (p.t === t0 ? '<b>fastest</b>' : '+' + (p.t - t0).toFixed(1) + ' s') + '<br><button class="opt" data-lp="' + ix + '" style="flex:none;padding:2px 8px;margin-top:3px;font-size:12px">Use</button></td></tr>'; }).join('') + '</tbody></table>';
    return h + '<div class="dim" style="font-size:12px;margin-top:4px">From ' + lbl.toLowerCase() + '\'s tyres as they are now (and how fast it is wearing them), its fuel and the laps left. ' + (c === P ? 'The pit wall tells you when to box.' : cur ? 'Car 2 boxes on the planned laps with the planned tyres and fuel.' : 'Pick a plan to fix car 2\'s stops, or leave it on auto.') + ' Traffic, rain and safety cars will change it.</div>';
  }
  function fcTabHtml(c) {
    if (!TR || !TR.def) return ''; const d = curDef(), life = d.life || { S: 4, M: 6, H: 11 }, burn = fuelPerLap(c), lapNow = Math.floor(Math.max(0, c.D) / TOTAL);
    const wS = c.wearRate && life[c.tyre] && c.lapsDone >= 2 ? clamp(c.wearRate / (0.6 / (life[c.tyre] || 6)), 0.8, 1.3) : 1, used = new Set(c.used); let tyre = c.tyre, wear = c.wear, fuel = c.fuel; const rows = [];
    const plan = c.plan && c.plan.ends ? c.plan : null;
    for (let lap = lapNow + 1; lap <= LAPS; lap++) {
      const part = lap === lapNow + 1 ? 1 - (Math.max(0, c.D) / TOTAL - lapNow) : 1, wpl = 'SMH'.includes(tyre) ? 0.6 / (life[tyre] || 6) * wS : 0.08; wear += wpl * part; fuel -= burn * part; const left = LAPS - lap; let pit = null;      // the lap in progress is partly done
      if (plan) { const ix = plan.ends.indexOf(lap), done = plan.stops0 != null ? c.pitStops - plan.stops0 : plan.next; if (ix >= 0 && ix >= done && left > 0 && plan.seq[ix + 1]) pit = { tyre: plan.seq[ix + 1], fuel: Math.min(100, Math.ceil((plan.lens[ix + 1] * burn + 3) / 5) * 5) }; }
      else if (left > 0 && (fuel < burn * 1.25 || wear + wpl > 0.58 || (used.size < 2 && !hasWet(used) && left <= 1))) { const ok = ['S', 'M', 'H'].filter((k) => used.size > 1 || !used.has(k)), fits = ok.filter((k) => 0.6 * life[k] * 0.9 >= left); pit = { tyre: fits[0] || ok[ok.length - 1] || 'H', fuel: Math.min(100, Math.ceil((left * burn + burn * 0.4) / 5) * 5) }; }
      rows.push([lap, tyre, Math.max(0, Math.round((1 - wear) * 100)), Math.max(0, Math.round(fuel)), pit]);
      if (pit) { tyre = pit.tyre; used.add(tyre); wear = 0; fuel = Math.max(fuel, pit.fuel); }
    }
    if (!rows.length) return '<p class="dim">Last lap.</p>';
    return '<div class="lab" style="margin-top:6px">' + (c === P ? 'Car 1' : 'Car 2') + ' · lap by lap to the flag' + (plan ? ' · following the plan' : '') + '</div><table class="tbl" style="font-size:13px"><thead><tr><td>Lap</td><td>Tyre</td><td>Tyres</td><td>Fuel</td><td>Plan</td></tr></thead><tbody>' +
      rows.map(([lap, ty, tl, fu, pit]) => '<tr' + (pit ? ' style="background:rgba(255,183,3,.10)"' : '') + '><td>' + lap + '</td><td><b style="color:' + COMP[ty].col + '">' + COMP[ty].name + '</b></td><td style="color:' + (tl <= 40 ? 'var(--red)' : tl <= 50 ? 'var(--amber)' : '') + '">' + tl + '%</td><td style="color:' + (fu < burn ? 'var(--red)' : '') + '">' + fu + '%</td><td>' + (pit ? '<b>Box</b> · ' + COMP[pit.tyre].name.toLowerCase() + ', fuel to ' + pit.fuel + '%' : lap === LAPS ? 'Finish' : '') + '</td></tr>').join('') + '</tbody></table>' +
      '<div class="dim" style="font-size:12px;margin-top:4px">Tyres and fuel left at the end of each lap, from how this car is using them now. Dry running: rain and safety cars change it.</div>';
  }
  const RAD_RAMP = [[40, 150, 80], [60, 190, 90], [150, 210, 60], [245, 205, 40], [245, 130, 40], [225, 50, 50]];      // light rain to downpour
  function radarDraw() {        // a regional weather radar: the circuit is a dot, the rain cells play forward over the next 5 laps
    const cv = $('rvRad'); if (!cv || !TR || !TR.pts) return; const W = cv.clientWidth; if (!W) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), H = Math.round(W * 0.75);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + 'px'; }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!TR.radC) { let x = 0, y = 0; TR.pts.forEach((q) => { x += q.x; y += q.y; }); TR.radC = { x: x / TR.pts.length, y: y / TR.pts.length }; }
    const C = TR.radC, lapT = TR.def.lapT || 50, hz = 5 * lapT, cyc = 7, ph = (performance.now() / 1000) % cyc, k = ph < 1 ? 0 : ph > 6 ? 1 : (ph - 1) / 5, ta = k * hz;
    let rng = 5000 * WXK; ev.cells.forEach((c) => { [0, hz].forEach((t) => { const d = Math.hypot(c.x + c.vx * t - C.x, c.y + c.vy * t - C.y) - (c.r + (c.grow || 0) * t) * 0.3; if (d < 16000 * WXK) rng = Math.max(rng, d); }); });
    RVT.rng = RVT.rng ? RVT.rng + (Math.min(16000 * WXK, rng) - RVT.rng) * 0.05 : Math.min(16000 * WXK, rng);
    const sc = Math.min(W, H) / 2 * 0.94 / RVT.rng, ox = W / 2, oy = H / 2, X = (x) => ox + (x - C.x) * sc, Y = (y) => oy + (y - C.y) * sc;
    g.fillStyle = '#0d1826'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(160,190,230,.12)'; g.lineWidth = 1; [1 / 3, 2 / 3, 1].forEach((f) => { g.beginPath(); g.arc(ox, oy, Math.min(W, H) / 2 * 0.94 * f, 0, TAU); g.stroke(); });
    g.beginPath(); g.moveTo(ox, 0); g.lineTo(ox, H); g.moveTo(0, oy); g.lineTo(W, oy); g.stroke();
    if (!RVT.off) { RVT.off = document.createElement('canvas'); RVT.off.width = 120; RVT.off.height = 90; RVT.offG = RVT.off.getContext('2d'); RVT.img = RVT.offG.createImageData(120, 90); }
    const GW = 120, GH = 90, D = RVT.img.data, cl = ev.cells.map((c, n) => ({ x: c.x + c.vx * ta, y: c.y + c.vy * ta, r: c.r + (c.grow || 0) * ta, p: c.peak, s: c.seed || (c.seed = 1 + Math.random() * 50) }));      // the rain at each spot, coloured like a real radar
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const wx = C.x + ((i + 0.5) * W / GW - ox) / sc, wy = C.y + ((j + 0.5) * H / GH - oy) / sc; let m = 0;
      for (const c of cl) { const dx = (wx - c.x) / c.r, dy = (wy - c.y) / c.r, d = Math.hypot(dx, dy); if (d < 1) { const t = Math.min(1, (1 - d) / 0.75), tex = 0.78 + 0.12 * Math.sin(dx * 5.1 + c.s) * Math.sin(dy * 4.3 + c.s * 1.7) + 0.1 * Math.sin((dx + dy) * 9.7 + c.s * 2.3), v = c.p * Math.pow(t, 1.1) * tex * 1.12; if (v > m) m = v; } }      // rain bands inside each cloud (they move with it)
      const o = (j * GW + i) * 4; if (m < 0.01) { D[o + 3] = 0; continue; }
      const R = RAD_RAMP, x = Math.min(0.999, m) * (R.length - 1), k0 = Math.floor(x), f = x - k0, A = R[k0], B = R[k0 + 1];
      D[o] = A[0] + (B[0] - A[0]) * f; D[o + 1] = A[1] + (B[1] - A[1]) * f; D[o + 2] = A[2] + (B[2] - A[2]) * f; D[o + 3] = Math.round(255 * Math.min(0.85, m < 0.12 ? m * 2.9 : 0.25 + m));
    }
    RVT.offG.putImageData(RVT.img, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(RVT.off, 0, 0, W, H);
    ev.cells.forEach((c) => { if (c.sat) return; const x = X(c.x + c.vx * ta), y = Y(c.y + c.vy * ta), sp = Math.hypot(c.vx, c.vy) || 1, ux = c.vx / sp, uy = c.vy / sp, L = 16;      // which way it is heading
      g.strokeStyle = 'rgba(230,240,255,.8)'; g.fillStyle = g.strokeStyle; g.lineWidth = 2; g.beginPath(); g.moveTo(x - ux * L / 2, y - uy * L / 2); g.lineTo(x + ux * L / 2, y + uy * L / 2); g.stroke();
      g.beginPath(); g.moveTo(x + ux * (L / 2 + 6), y + uy * (L / 2 + 6)); g.lineTo(x + ux * L / 2 - uy * 5, y + uy * L / 2 + ux * 5); g.lineTo(x + ux * L / 2 + uy * 5, y + uy * L / 2 - ux * 5); g.fill(); });
    let wetNow = false; for (let i = 0; i < 12 && !wetNow; i++) { const q = TR.pts[Math.floor(i * TR.N / 12)]; if (rainAtT(q.x, q.y, ta) > 0.08) wetNow = true; }
    g.fillStyle = '#fff'; g.strokeStyle = '#0d1826'; g.lineWidth = 2; g.beginPath(); g.arc(ox, oy, 6, 0, TAU); g.fill(); g.stroke();
    if (wetNow) { g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1.5; g.beginPath(); g.arc(ox, oy, 10 + 3 * Math.sin(performance.now() / 150), 0, TAU); g.stroke(); }
    g.font = '600 12px system-ui, sans-serif'; g.fillStyle = 'rgba(255,255,255,.85)'; g.textAlign = 'left'; g.fillText(TR.def.name, ox + 10, oy - 9);
    g.font = '700 14px system-ui, sans-serif'; g.fillStyle = '#fff'; g.fillText(k === 0 ? 'Now' : '+' + (ta / lapT).toFixed(1) + ' laps', 10, 20);
    g.font = '11px system-ui, sans-serif'; g.fillStyle = 'rgba(200,215,235,.8)'; g.textAlign = 'right'; g.fillText(ev.cells.length ? (wetNow ? 'Rain over the circuit' : 'Dry at the circuit') : 'Nothing on the radar', W - 10, 20);
    g.fillStyle = 'rgba(255,255,255,.15)'; g.fillRect(10, H - 10, W - 20, 3); g.fillStyle = '#ffc61a'; g.fillRect(10, H - 10, (W - 20) * k, 3);
  }
  function weatherTabHtml(c) {        // the weather forecast: the radar outlook, the track now, and lap by lap the rain and the quickest tyre
    if (!TR || !TR.def) return ''; const P0 = wetPlan(), lapT = TR.def.lapT || 50, lapNow = Math.floor(Math.max(0, c.D) / TOTAL), frac = Math.max(0, c.D) / TOTAL - lapNow;
    const amb = TR.def.ambient == null ? 0.45 : TR.def.ambient, temp = amb >= 0.48 ? 'hot' : amb <= 0.38 ? 'cool' : 'mild', o = ev.cells.length ? wxOutlook() : null;
    const N = 24, pts = []; for (let i = 0; i < N; i++) pts.push(TR.pts[Math.floor(i * TR.N / N)]);
    const wetAt = (ta) => { const rn = ev.cells.length ? pts.reduce((t, q) => t + rainAtT(q.x, q.y, ta), 0) / N : 0; return { rn, w: Math.max(rn, P0.now * Math.exp(-ta / 14)) }; };
    const word = (r) => r < 0.06 ? 'dry' : r < 0.25 ? 'light rain' : r < 0.5 ? 'rain' : 'heavy rain', best = (w) => ['S', 'I', 'W'].reduce((b, k) => tyrePerf(k, w) > tyrePerf(b, w) ? k : b, 'S');
    const rows = []; for (let l = lapNow + 1; l <= Math.min(LAPS, lapNow + 10); l++) { const ta = Math.max(0, (l - lapNow - 1 + 0.5 - frac)) * lapT, x = wetAt(ta); rows.push([l, x.rn, x.w, best(x.w)]); }
    const tyreName = (k) => k === 'S' ? 'Slicks' : COMP[k].name;
    let h = '';
    h += '<div class="lab" style="margin-top:6px">Weather forecast</div><div class="wx" style="margin:4px 0 6px">' + (o ? '<b style="color:#9fc4f5">' + o.text + '</b>' : '<b>Dry</b> · nothing on the radar') + '</div>';
    h += '<div class="dim" style="font-size:12.5px;margin-bottom:6px">Track now: <b>' + (P0.now < 0.05 ? 'dry' : P0.now < 0.25 ? 'damp' : P0.now < 0.55 ? 'wet' : 'soaked') + '</b> (' + Math.round(P0.now * 100) + '% water) · ' + temp + ' track' + ((ev.dryLine || 0) > 0.3 && P0.now > 0.05 ? ' · <b>a dry line is forming</b>' : '') + ' · quickest tyre now: <b style="color:' + COMP[best(P0.now)].col + '">' + tyreName(best(P0.now)) + '</b></div>';
    h += '<table class="tbl" style="font-size:13px"><thead><tr><td>Lap</td><td>Rain</td><td>Track</td><td>Quickest tyre</td></tr></thead><tbody>' + rows.map(([l, rn, w, k]) => '<tr' + (k !== 'S' ? ' style="background:rgba(72,149,239,.10)"' : '') + '><td>' + l + '</td><td style="color:' + (rn >= 0.06 ? '#9fc4f5' : '') + '">' + word(rn) + '</td><td>' + (w < 0.05 ? 'dry' : Math.round(w * 100) + '% wet') + '</td><td><b style="color:' + COMP[k].col + '">' + tyreName(k) + '</b></td></tr>').join('') + '</tbody></table>';
    const sc = gameMode === 'season' && season && season.weather && season.weather[season.round] ? season.weather[season.round].sc : null;
    return h + '<div class="dim" style="font-size:12px;margin-top:4px">From the radar: where each rain cell is heading, how fast, and how long the track takes to dry.' + (sc != null ? ' Safety car chance for this race about ' + Math.round(sc * 100) + '%.' : '') + ' Forecasts can be wrong.</div>';
  }
  function rvSync(me) {
    if (!document.body.classList.contains('rv')) return; const now = performance.now();
    if ((document.body.classList.contains('tab-plan') || document.body.classList.contains('tab-fc')) && now - (RVT.pf || 0) > 2500 && state === 'race' && !qualiRun) { RVT.pf = now; try { if (document.body.classList.contains('tab-plan')) setH($('rvPlanP'), planTabHtml(me) + fcTabHtml(me)); else setH($('rvFcT'), weatherTabHtml(me)); } catch (e) { reportErr('plantab', e); } }
    if (now - RVT.t < 250) return; RVT.t = now;
    const ord = order(), pos = ord.indexOf(me) + 1, oth = otherCar(), mt = mateCar(), lap = Math.min(LAPS, Math.floor(Math.max(0, me.D) / TOTAL) + 1);
    setH($('rvP'), 'P' + pos + '<small>/' + ord.length + '</small>'); setH($('rvLap'), 'LAP ' + lap + '<span>/' + LAPS + '</span>');
    setT($('rvSub'), TR.def.name + (oth ? ' · ' + (oth === P ? 'car 1' : 'car 2') + ' P' + (ord.indexOf(oth) + 1) : ''));
    const sel = $('rvSel'); sel.hidden = !mt; sel.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.i === (selCar() === P ? 0 : 1))));
    const per = fuelPerLap(me), tw = me.tw || [me.wear], worst = Math.max(...tw), warn = [];
    if (worst > 0.95) warn.push('PUNCTURE ' + TYS[tw.indexOf(worst)]); if ((me.wing || 0) > 0.05) warn.push('FRONT WING'); if ((me.bT || 0) > 0.8) warn.push('BRAKES HOT'); if (me.tb && Math.max(...me.tb) > 0.15) warn.push('BLISTERING'); if ((me.flat || 0) > 0.2) warn.push('FLAT SPOT'); if (me.dmg > 0.05) warn.push('CAR ' + Math.round((1 - me.dmg) * 100) + '%');
    const f = me.fuel / TANK, e = me.ers == null ? 1 : me.ers, cl = cliffLaps(me), tf = clamp((0.6 - worst) / 0.6, 0, 1);
    setH($('rvCar'), rvQuad(me) + '<div class="rvB"><div>' + COMP[me.tyre].name.toUpperCase() + ' · ' + (cl === 0 ? '<span style="color:var(--red)">PAST THE CLIFF</span>' : cliffTxt(cl, me._wpl, true)) + '</div><div class="m"><i style="width:' + Math.round(tf * 100) + '%;background:' + (tf < 0.25 ? 'var(--red)' : tf < 0.5 ? 'var(--amber)' : 'var(--green)') + '"></i></div><div>FUEL ' + Math.round(f * 100) + '% · ' + (me.fuel / per).toFixed(1) + ' LAPS</div><div class="m"><i style="width:' + Math.round(f * 100) + '%;background:' + (f < 0.2 ? 'var(--red)' : 'var(--green)') + '"></i></div><div>BATTERY ' + Math.round(e * 100) + '%' + (me.boost ? ' <span class="ok">BOOST</span>' : '') + '</div><div class="m"><i style="width:' + Math.round(e * 100) + '%;background:#3ddc97"></i></div>' + (warn.length ? '<div class="w">' + warn.join(' · ') + '</div>' : '') + '</div>');
    const i = ord.indexOf(me), v = Math.max(80, Math.hypot(me.vx, me.vy)), a = ord[i - 1], b = ord[i + 1], nm = (c) => (c.player ? 'Car 1' : c.T && c.T.mate ? 'Car 2' : c.name);
    setH($('rvGaps'), (a ? '▲ ' + nm(a) + ' <b>' + ((a.D - me.D) / v).toFixed(1) + 's</b>' : '<b style="color:var(--amber)">LEADING</b>') + (b ? '<br>▼ ' + nm(b) + ' <b>' + ((me.D - b.D) / v).toFixed(1) + 's</b>' : ''));
    setH($('rvWx'), ev.sc && ev.sc.active ? '<b style="color:#ffb703">' + (ev.sc.vsc ? 'VIRTUAL SAFETY CAR' : 'SAFETY CAR') + '</b>' : ev.cells.length ? '<b>' + wxOutlook().short + '</b>' : '');
    if (oth) { const op = fuelPerLap(oth), ow = oth.tw ? Math.max(...oth.tw) : oth.wear, st = oth.finished ? 'finished' : oth.mode === 'stop' ? 'in the pits' : oth.mode !== 'track' ? 'pit lane' : (oth.callPit || oth.forcePit) ? 'boxing' : '';
      setH($('rvOther'), rvQuad(oth) + '<div style="flex:1;min-width:0;line-height:1.35"><b>' + (oth === P ? 'CAR 1' : 'CAR 2') + ' · P' + (ord.indexOf(oth) + 1) + '</b> <span style="color:' + COMP[oth.tyre].col + '">' + COMP[oth.tyre].name + '</span> ' + Math.round((1 - ow) * 100) + '%' + (() => { const x = cliffLaps(oth); return x === 0 ? ' <b style="color:var(--red)">past cliff</b>' : x != null ? ' (' + x.toFixed(1) + ' laps to cliff)' : ''; })() + (st ? ' · <b style="color:var(--amber)">' + st + '</b>' : '') + '<br><span class="dim">Fuel ' + Math.round(oth.fuel / TANK * 100) + '% (' + (oth.fuel / op).toFixed(1) + ' laps) · battery ' + Math.round((oth.ers == null ? 1 : oth.ers) * 100) + '%</span></div><span class="dim" style="font-size:11px">tap to view</span>'); }
    else setH($('rvOther'), '');
  }
  function syncHud() {
    const me = selCar(); if (!me) return; rvSync(me);
    const lap = clamp(Math.floor(me.D / TOTAL) + 1, 1, LAPS), pos = order().indexOf(me) + 1;
    setH(el.lap, lap + '<small>/' + LAPS + '</small>');
    setH(el.pos, pos + '<small>/' + cars.length + '</small>');
    { const ord = order(), a = ord[pos - 2], b = ord[pos], v = Math.max(80, Math.hypot(me.vx, me.vy)), ga = a ? (a.D - me.D) / v : null, gb = b ? (me.D - b.D) / v : null, now = performance.now();      // live gaps to the cars either side, and whether they are closing or opening
      const H = me._gh || (me._gh = []); if (!H.length || now - H[H.length - 1].t > 500) { H.push({ t: now, a: a && a.name, ga, b: b && b.name, gb }); while (H.length > 6) H.shift(); }
      const old = H[0], tr = (g, og) => og == null || g == null ? '' : g < og - 0.05 ? ' <span class="cl">▼</span>' : g > og + 0.05 ? ' <span class="op">▲</span>' : '';
      const nm = (c) => document.body.classList.contains('phone') && !SET.classic ? '' : c.name + ' ';
      const fa = ga == null ? '' : ga > 60 ? '' : '▲ ' + nm(a) + ga.toFixed(1) + 's' + tr(ga, old.a === (a && a.name) ? old.ga : null), fb = gb == null || gb > 60 ? '' : '▼ ' + nm(b) + gb.toFixed(1) + 's' + tr(gb, old.b === (b && b.name) ? old.gb : null);
      if (now - (me._ghT || 0) > 250) { me._ghT = now; setH($('hGap'), [fa, fb, me.tlN ? '<span class="' + (me.tlN >= 3 ? 'op' : '') + '" title="Track limits strikes: three warnings, then 5 s each time. From two, your driver backs off at those corners">TL ' + Math.min(me.tlN, 3) + '/3' + (me.tlN > 3 ? ' +' + 5 * (me.tlN - 3) + 's' : '') + '</span>' : ''].filter(Boolean).join(' · ')); feedDraw(); } }
    setH(el.spd, Math.round(Math.hypot(me.vx, me.vy) * 0.9) + (CMP() ? '<small> km/h</small>' : '<small> km/h · gear ' + (me.gear || 1) + '</small>'));
    setT(el.tow, me.drs ? (CMP() ? 'DRS' : 'DRS OPEN') : (CMP() ? 'TOW' : 'SLIPSTREAM')); el.tow.style.color = me.drs ? 'var(--green)' : ''; el.tow.classList.toggle('on', me.dr > 0.15 || !!me.drs);
    setT(el.last, fmt(me.last)); setT(el.best, fmt(me.best));
    setT($('hPen'), me.pen ? '+' + me.pen + 's PENALTY' : '');
    const f = me.fuel / TANK, t = 1 - me.wear, hp = 1 - me.dmg, racing = state === 'race' && !over;
    setT(el.fuel, CMP() ? Math.round(f * 100) + '% · ~' + (me.fuel / fuelPerLap(me)).toFixed(1) + ' laps' : Math.round(f * 100) + '%  ·  ' + Math.round(me.fuel * FUEL_KG / TANK) + ' kg fuel  ·  car ' + Math.round(massKg(me)) + ' kg  ·  ~' + (me.fuel / fuelPerLap(me)).toFixed(1) + ' laps'); setT(el.tyre, Math.round(t * 100) + '%'); setT(el.dmg, Math.round(hp * 100) + '%');
    el.mF.style.width = f * 100 + '%'; el.mT.style.width = t * 100 + '%'; el.mD.style.width = hp * 100 + '%'; document.body.classList.toggle('hurt', hp < 0.97 || (me.wing || 0) > 0.05 || (me.bT || 0) > 0.72 || (me.flat || 0) > 0.3);
    setT($('hWing'), (me.wing || 0) > 0.05 ? 'FRONT WING ' + Math.round(me.wing * 100) + '% DAMAGED' : (me.bT || 0) > 0.72 ? 'BRAKES ' + brakeC(me) + ' C' + ((me.bT || 0) > 0.8 ? ' HOT' : '') : '');
    { const e = me.ers == null ? 1 : me.ers; setT($('hErs'), Math.round(e * 100) + '%'); $('mErs').style.width = e * 100 + '%'; setT($('hBoost'), me.boost ? (raceT - (me.ersDefT || -99) < 1 ? 'DEFENDING' : 'BOOST') : ''); }
    level(el.mF, f); level(el.mT, t); level(el.mD, hp);
    if (me.tw && performance.now() - (me._tyT || 0) > 300) { me._tyT = performance.now(); const wk = twWorst(me), col = (x) => x > 0.55 ? 'var(--green)' : x > 0.4 ? 'var(--amber)' : 'var(--red)';
      setH($('tyQ'), me.tw.map((w, k) => (k === 2 ? '<span class="sep"></span>' : '') + '<span class="' + (k === wk && me.tw[wk] > 0.15 ? 'wo' : '') + '" style="color:' + col(1 - w) + '">' + TYS[k] + ' ' + Math.round((1 - w) * 100) + (me.tb && me.tb[k] > 0.15 ? '<sup style="color:var(--red)" title="blistered">B</sup>' : me.tg && me.tg[k] > 0.2 ? '<sup style="color:#4895ef" title="graining">G</sup>' : '') + '</span>').join('') + ((me.flat || 0) > 0.2 ? ' <em>flat spot</em>' : '')); }
    el.cF.classList.toggle('warn', f < 0.2 && racing); el.cT.classList.toggle('warn', t < 0.2 && racing); el.cD.classList.toggle('warn', hp < 0.35 && racing);
    const tk = TEMP[me.tyre], st = me.temp < tk.lo ? 'COLD' : me.temp > tk.hi ? 'HOT' : 'IN WINDOW';
    setT($('hRule'), me.used.size < 2 && !hasWet(me.used) ? (CMP() ? '· 2nd compound due' : '· needs a 2nd compound') : '');
    const evt = ev.sc && ev.sc.active ? (ev.sc.vsc ? 'VSC' : 'SAFETY CAR') : (ev.rain || 0) > 0.05 ? 'RAIN ' + Math.round(ev.rain * 100) + '%' : '';
    setT(el.ev, evt); el.ev.classList.toggle('on', !!evt); el.ev.style.color = ev.sc && ev.sc.active ? '' : '#4895ef';
    const lw = me.wearEMA != null ? me.wearEMA * (me.last || TOTAL / 215) : 0.1 * COMP[me.tyre].wk * (TR.def.wearK || 1), cl = Math.max(0, (0.6 - me.wear) / lw), clT = me.wear + (me.cliffOff || 0) >= 0.6 ? 'past the cliff' : cliffTxt(cl, lw);
    const gr = (me.grain || 0) > 0.2, loss = (me.last || TR.def.lapT || 45) * 0.3 * Math.max(0, 1 - wearGrip(me.wear) * (1 - 0.06 * (me.grain || 0)) * tempGrip(me) / 1.012);      // pace lost to wear, graining and temperature, against a new tyre in its window
    setT(el.comp, CMP() ? COMP[me.tyre].name + (gr ? ' · graining' : st !== 'IN WINDOW' ? ' · ' + st.toLowerCase() : '') + ' · ' + clT : COMP[me.tyre].name + ' · ' + (gr ? 'GRAINING' : st) + ' · ' + (loss >= 0.05 ? '−' + loss.toFixed(1) + ' s/lap · ' : '') + clT); el.comp.style.color = gr ? '#c77dff' : st === 'IN WINDOW' ? COMP[me.tyre].col : st === 'HOT' ? '#ef476f' : '#4cc9f0';
    $('tBar').style.background = 'linear-gradient(90deg,#4cc9f0 ' + tk.lo * 100 + '%,#3ddc97 ' + tk.lo * 100 + '% ' + tk.hi * 100 + '%,#ef476f ' + tk.hi * 100 + '%)';
    $('tPos').style.left = 'calc(' + clamp(me.temp, 0, 1) * 100 + '% - 1px)';
    chips.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.c === me.nextTyre)));
    document.querySelectorAll('.styleBtns button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.s === me.style))); modeCostUi();
    { const m = cars.find((c) => c.T && c.T.mate); if (m) { const ord = order(), mp = ord.indexOf(m) + 1, gap = (m.D - me.D) / Math.max(150, Math.hypot(me.vx, me.vy)); const ti = $('tmInfo'); if (ti) setT(ti, '· car 2: P' + mp + (m.mode === 'track' ? ', ' + (gap > 0 ? gap.toFixed(1) + 's ahead' : (-gap).toFixed(1) + 's behind') : m.retired ? ', out' : ', in the pits') + ' · ' + COMP[m.tyre].name.toLowerCase()); syncTeamOrders(); } }
    document.querySelectorAll('.ordBtns button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.o === (me.order || 'hold'))));
    {
      fchips.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === 'end' ? me.fuelTarget === fuelToFinish(me) : b.dataset.f === 'tyre1' ? me.fuelTarget === fuelTyre1(me) : +b.dataset.f === me.fuelTarget)));
      { const tg = clamp(Math.round(me.fuelTarget || 0), 10, 100), fr = $('fuelRange'); if (document.activeElement !== fr && +fr.value !== tg) fr.value = tg; setT($('fuelVal'), tg + '%  ·  ' + Math.round(tg * FUEL_KG / TANK) + ' kg');
        const per = fuelPerLap(me), need = fuelToFinish(me), add = Math.max(0, tg - me.fuel), rate = REFUEL_RATE * (1 + 0.25 * REG.crew * me.up.crew) * (1 + me.fx.fuelT), still = Math.max(add / rate, TYRE_TIME / ((1 + 0.18 * REG.crew * me.up.crew) * (1 + me.fx.tyreT)));
        setH($('fuelInfo'), fuelPlanHtml(me, tg, per, need) + '<br>' + (add < 0.5 ? 'No fuel added (the tank is already above this)' : 'Adds ~' + Math.round(add) + '%') + ' · stationary <b>~' + still.toFixed(1) + ' s</b>' + (add / rate > TYRE_TIME + 0.2 ? ' (fuel takes longer than the tyres)' : '')); }
      setT(boxBtn, me.mode === 'stop' ? 'In the pits' : me.mode !== 'track' ? 'Pit lane' : (me.callPit || me.forcePit) ? (document.body.classList.contains('rv') ? 'Cancel' : 'Pit called · in ' + pitEta(me) + 's · cancel') : (document.body.classList.contains('rv') ? 'Box' : 'Box this lap'));
      boxBtn.classList.toggle('called', !!(me.callPit || me.forcePit));
    }
  }
  let towerT = 0;
  function syncTower() {                                // one row per car, kept between updates: only the parts that change are written
    const ord = order(), lead = ord[0], ol = $('tower');
    while (ol.children.length > ord.length) ol.lastChild.remove();
    while (ol.children.length < ord.length) { const li = document.createElement('li'); li.innerHTML = '<span></span><span class="sw"></span><span class="nm"></span><span class="ps"></span><span class="gp"><b></b><i></i></span>'; ol.appendChild(li); }
    ord.forEach((c, i) => {
      let gap = i === 0 ? 'LEADER' : (lead.D - c.D) > TOTAL * 0.98 ? '+' + Math.floor((lead.D - c.D) / TOTAL) + ' LAP' : '+' + ((lead.D - c.D) / 270).toFixed(1);
      if (c.retired) gap = 'OUT'; else if (c.finished) gap = 'FIN'; else if (c.mode === 'stop' || c.mode === 'in' || c.mode === 'out') gap = 'PIT';
      const li = ol.children[i], sp = li.children, cls = c.player ? 'me' : '';
      if (li._c !== cls) { li._c = cls; li.className = cls; }
      setT(sp[0], String(i + 1));
      if (sp[1]._bg !== c.color) { sp[1]._bg = c.color; sp[1].style.background = c.color; }
      setH(sp[2], (numOf(c) ? '<b style="color:var(--dim);font-weight:500">#' + numOf(c) + '</b> ' : '') + disp(c.name) + '<small>' + c.T.type + (c.pen ? ' · +' + c.pen + 's' : '') + '</small>');
      { const lp = c.lastPitD == null ? 0 : Math.floor(c.lastPitD / TOTAL) + 1, fr = !!(c.pitStops && c.D - c.lastPitD < TOTAL * 0.5); setH(sp[3], c.pitStops ? '<b>' + c.pitStops + '</b> · L' + Math.min(LAPS, lp) : '–'); if (sp[3]._f !== fr) { sp[3]._f = fr; sp[3].classList.toggle('fresh', fr); } }
      setT(sp[4].firstChild, gap); const tc = COMP[c.tyre].col; if (sp[4].lastChild._bc !== tc) { sp[4].lastChild._bc = tc; sp[4].lastChild.style.borderColor = tc; }
    });
    syncStrat();
  }
  function syncStrat() {
    const me = P, box = $('stratCard'); if (!me || !box) return;
    if (state === 'menu') { setH(box, ''); return; }
    const lapSec = me.last || TOTAL / 215, wr = me.wearEMA != null ? me.wearEMA * lapSec : 0.1 * COMP[me.tyre].wk * (TR.def.wearK || 1), fr = me.fuelRate || 100 / (TR.def.lpt || 6);
    const cliff = Math.max(0, (0.6 - me.wear) / wr), fuelLaps = me.fuel / fr, left = Math.max(0, LAPS - me.D / TOTAL);
    const pp = pitPreview(), ord = order(), i = ord.indexOf(me), a = ord[i - 1], b = ord[i + 1], v = 235;
    const rule = me.used.size < 2 && !hasWet(me.used);
    const fc = ev.cells.length ? wxOutlook().text : radarInfo().text;
    const rivals = cars.filter((c) => !c.player), avgStops = rivals.reduce((t, c) => t + c.pitStops, 0) / Math.max(1, rivals.length);
    box.innerHTML =
      '<div><span class="k">Tyres</span><b>' + COMP[me.tyre].name + '</b> · ' + Math.round((1 - me.wear) * 100) + '% left · ' + (me.wear + (me.cliffOff || 0) >= 0.6 || cliff < 0.15 ? gl('cliff') + ' <b class="bad">now</b>' : cliffTxt(cliff, wr).replace('cliff', gl('cliff'))) + (me.tw && me.wear > 0.08 ? ' · worst: ' + TYRE_POS[twWorst(me)] + ' ' + Math.round((1 - me.tw[twWorst(me)]) * 100) + '%' : '') + ((me.flat || 0) > 0.2 ? ' · <b class="bad">flat spot</b>' : '') + (rule ? '<br><b class="bad">Needs a second compound</b>' : '') + '</div>' +
      '<div><span class="k">Fuel</span><b>~' + fuelLaps.toFixed(1) + ' laps</b> · ' + left.toFixed(1) + ' to go' + (fuelLaps < left ? ' · <b class="bad">stop needed</b>' : ' · enough to finish') + '</div>' +
      '<div><span class="k">Tyre pace</span>worn tyres cost <b>' + (lapSec * (1 / Math.sqrt(wearGrip(me.wear)) - 1)).toFixed(1) + ' s</b> a lap' + (pp && a && me.wear > 0.3 && lapSec * (1 / Math.sqrt(wearGrip(me.wear)) - 1) * 3 > pp.loss * 0.5 ? ' · <b>' + gl('undercut') + ' ' + a.name + ' possible</b>' : '') + '</div>' +
      '<div><span class="k">Track</span>' + (() => { const r = RUB.reduce((t, x) => t + x, 0) / RBINS; return r < 0.15 ? '<b>green</b>, slippery: grip builds as cars lay rubber' : r < 0.6 ? 'rubbering in, <b>' + Math.round(r * 100) + '%</b>' : 'well rubbered in, <b>' + Math.round(r * 100) + '%</b>'; })() + '</div>' +
      (pp ? '<div><span class="k">Pit now</span>' + gl('rejoin') + ' <b>P' + pp.pos + '</b> (now P' + (i + 1) + ') · lose ~' + pp.loss.toFixed(0) + ' s (' + gl('lane', 'lane loss') + ' ' + pp.lane.toFixed(1) + ' + stop ' + pp.stop.toFixed(1) + ')' + (pp.sc ? ' · <b>cheap: safety car</b>' : '') + (pp.near ? '<br>' + (pp.nearGap < 0 ? 'out just ahead of ' : 'out just behind ') + pp.near.name + ' <b>' + Math.abs(pp.nearGap).toFixed(1) + ' s</b>' + (Math.abs(pp.nearGap) < 1.2 ? ' · <b class="bad">in traffic</b>' : '') : '<br>clear air on rejoining') + '</div>' : '') +
      '<div><span class="k">Gaps</span>' + (a ? 'ahead ' + a.name + ' <b>' + ((a.D - me.D) / v).toFixed(1) + ' s</b>' : 'leading') + (b ? ' · behind ' + b.name + ' <b>' + ((me.D - b.D) / v).toFixed(1) + ' s</b>' : '') + '</div>' +
      (eventsOn ? '<div><span class="k">Radar (X)</span>' + fc + (ev.sc && ev.sc.active ? ' · <b>' + (ev.sc.vsc ? 'virtual safety car' : 'safety car out') + '</b>' : '') + '</div>' : '');
  }

  // ---------- Sound (made with the Web Audio API, no files) ----------
  const AU = { ctx: null, muted: false, ok: false };
  try { AU.muted = localStorage.getItem('pitstopgp.mute') === '1'; } catch (e) {}
  function audioInit() {
    if (AU.ctx || !(window.AudioContext || window.webkitAudioContext)) return;
    try {
      const C = new (window.AudioContext || window.webkitAudioContext)(); AU.ctx = C;
      const master = C.createGain(); master.gain.value = AU.muted ? 0 : 0.5; master.connect(C.destination); AU.master = master;
      const noiseBuf = C.createBuffer(1, C.sampleRate * 2, C.sampleRate), d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      AU.noise = noiseBuf;
      const loopNoise = (type, freq, q) => { const src = C.createBufferSource(); src.buffer = noiseBuf; src.loop = true; const f = C.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q || 1; const g = C.createGain(); g.gain.value = 0; src.connect(f); f.connect(g); g.connect(master); src.start(); return { g, f }; };
      // engine: two detuned saws and a square an octave down, through a low-pass that opens with the revs
      const eg = C.createGain(); eg.gain.value = 0; const ef = C.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 600; ef.Q.value = 3;
      const o1 = C.createOscillator(), o2 = C.createOscillator(), o3 = C.createOscillator(); o1.type = 'sawtooth'; o2.type = 'sawtooth'; o3.type = 'square';
      [o1, o2, o3].forEach((o) => { o.connect(ef); o.start(); }); ef.connect(eg); eg.connect(master); AU.eng = { o1, o2, o3, g: eg, f: ef };
      AU.squeal = loopNoise('bandpass', 1900, 6); AU.rain = loopNoise('lowpass', 1400, 0.5); AU.wind = loopNoise('lowpass', 300, 0.7);
      AU.ok = true;
    } catch (e) { AU.ok = false; }
  }
  const sfxBlip = (freq, dur, type, vol, when) => { if (!AU.ok) return; const C = AU.ctx, t = C.currentTime + (when || 0), o = C.createOscillator(), g = C.createGain(); o.type = type || 'square'; o.frequency.value = freq; g.gain.setValueAtTime(vol || 0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g); g.connect(AU.master); o.start(t); o.stop(t + dur + 0.02); };
  const sfxBurst = (freq, dur, vol, type) => { if (!AU.ok) return; const C = AU.ctx, t = C.currentTime, src = C.createBufferSource(), f = C.createBiquadFilter(), g = C.createGain(); src.buffer = AU.noise; f.type = type || 'bandpass'; f.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); src.connect(f); f.connect(g); g.connect(AU.master); src.start(t, Math.random()); src.stop(t + dur + 0.02); };
  const AUS = { cd: -1, state: '', call: false, sc: false, contact: 0, dmg: 0, pit: 0, fin: false };
  function audioTick() {
    if (!AU.ok) return;
    if (simFixed) { AU.master.gain.value = 0; return; }
    if (AU.master && !AU.muted && AU.master.gain.value === 0) AU.master.gain.value = 0.5;
    const C = AU.ctx, t = C.currentTime, me = P, racing = (state === 'race' || state === 'countdown') && me && !me.finished;
    if (C.state === 'suspended' && !AU.muted) C.resume();
    const sp = me ? Math.hypot(me.vx, me.vy) : 0, thr = me ? clamp((me.dr || 0) * 0 + (me.lastThr == null ? 0.6 : me.lastThr), 0, 1) : 0;
    const gear = me && me.gear ? me.gear : Math.min(7, 1 + Math.floor(sp / 48)), rev = me && me.rpm ? (me.rpm - 0.4) / 0.6 : (sp % 48) / 48, pitch = 70 + 60 * rev + 24 * gear;       // revs climb through eight "gears" so speed is audible
    const on = racing && state === 'race' ? 1 : state === 'countdown' ? 0.5 : 0, E = AU.eng;
    const base = state === 'countdown' ? 60 + 25 * Math.sin(t * 5) : pitch;
    E.o1.frequency.setTargetAtTime(base, t, 0.05); E.o2.frequency.setTargetAtTime(base * 1.01, t, 0.05); E.o3.frequency.setTargetAtTime(base / 2, t, 0.05);
    E.f.frequency.setTargetAtTime(350 + sp * 5, t, 0.08); E.g.gain.setTargetAtTime(on * (0.07 + 0.06 * Math.min(1, sp / 250)), t, 0.1);
    let sq = 0; if (me && racing && me.mode === 'track') { const mu = Math.max(0.2, gripOf(me)), f = Math.abs((me.vx * -Math.sin(me.a) + me.vy * Math.cos(me.a)) * (me.w || 0)) / (GRIP_G * mu); sq = clamp((f - 0.78) * 3, 0, 1) * clamp(sp / 140, 0, 1); }
    AU.squeal.g.gain.setTargetAtTime(sq * 0.16, t, 0.05); AU.squeal.f.frequency.setTargetAtTime(1500 + 700 * sq, t, 0.1);
    const wet = me && state === 'race' ? clamp(me.wet || 0, 0, 1) : 0; AU.rain.g.gain.setTargetAtTime(wet * 0.07, t, 0.4);
    AU.wind.g.gain.setTargetAtTime(on * clamp(sp / 300, 0, 1) * 0.05, t, 0.2);
    if (state === 'countdown') { const k = Math.floor(cd); if (k !== AUS.cd && k < 3) { AUS.cd = k; sfxBlip(660, 0.18, 'square', 0.18); } }
    if (state === 'race' && AUS.state === 'countdown') sfxBlip(1320, 0.5, 'square', 0.22);
    AUS.state = state; if (state !== 'countdown') AUS.cd = -1;
    if (me) {
      if (!!me.drs !== AUS.drs) { AUS.drs = !!me.drs; if (me.drs) sfxBlip(1500, 0.1, 'square', 0.12); }
      if (me.callPit !== AUS.call) { AUS.call = me.callPit; sfxBlip(me.callPit ? 880 : 520, 0.12, 'square', 0.16); if (me.callPit) sfxBlip(1100, 0.12, 'square', 0.16, 0.14); }
      if (me.pitting && me.mode === 'stop') { if (t - AUS.pit > 0.28) { AUS.pit = t; sfxBurst(2400, 0.07, 0.35); } } 
      const ct = (me.M && me.M.contact) || 0; if (ct > AUS.contact) sfxBurst(180, 0.25, 0.7, 'lowpass'); AUS.contact = ct;
      if (me.dmg > AUS.dmg + 0.04) { sfxBurst(300, 0.35, 0.8, 'lowpass'); AUS.dmg = me.dmg; } else if (me.dmg < AUS.dmg) AUS.dmg = me.dmg;
      if (me.finished && !AUS.fin) { AUS.fin = true; [523, 659, 784, 1046].forEach((f, i) => sfxBlip(f, 0.3, 'triangle', 0.22, i * 0.14)); } else if (!me.finished) AUS.fin = false;
    }
    const scn = !!(ev.sc && ev.sc.active); if (scn !== AUS.sc) { AUS.sc = scn; if (scn) { sfxBlip(740, 0.25, 'sawtooth', 0.16); sfxBlip(520, 0.25, 'sawtooth', 0.16, 0.3); } }
  }
  function setMute(m) { AU.muted = m; try { localStorage.setItem('pitstopgp.mute', m ? '1' : '0'); } catch (e) {} if (AU.master) AU.master.gain.setTargetAtTime(m ? 0 : 0.5, AU.ctx.currentTime, 0.05); $('muteBtn').textContent = m ? 'Sound off' : 'Sound on'; }
  $('muteBtn').textContent = AU.muted ? 'Sound off' : 'Sound on';
  $('muteBtn').addEventListener('click', () => { audioInit(); setMute(!AU.muted); $('muteBtn').blur(); });
  // ---------- Settings, save slots, glossary ----------
  const GLOSS = {
    'undercut': 'Pitting a lap before the car ahead so your fresh tyres let you jump it when it stops.',
    'overcut': 'Staying out longer than a rival so you pass them while they are warming up new tyres.',
    'cliff': 'About 60% worn, where tyre grip falls away sharply instead of gradually.',
    'graining': 'Cold tyres pushed while sliding tear little rolls of rubber off the surface: grip drops until they wear off, usually within a lap.',
    'overheating': 'Tyres pushed too hard, or following closely in dirty air, run above their window: less grip and much faster wear.',
    'DRS': 'A rear-wing flap that opens within 1 second of the car ahead on the longest straight, for extra speed.',
    'flat spot': 'A patch worn flat on a tyre by locking a wheel: it vibrates and costs a little grip until the tyres are changed.',
    'front wing': 'Broken by moving across onto a car alongside: the car loses front grip until a new nose is fitted at a stop.',
    'battery': 'The energy store (ERS): it charges under braking and gives a boost on the straights to attack or defend. Flat after a long fight, so the car is exposed.',
    'VSC': 'Virtual safety car: no overtaking and everyone slows to the same delta speed, so the gaps stay the same. A stop costs about a third less.',
    'tow': 'The slipstream: following close behind another car on a straight gives you extra speed.',
    'stint': 'The laps between two pit stops.',
    'compound': 'The type of tyre: soft, medium, hard, intermediate or wet.',
    'intermediate': 'A tyre for a damp or lightly wet track: better than slicks when it is wet, better than wets when it is nearly dry.',
    'box': 'The radio call to come into the pits.',
    'rejoin': 'Where you would come out on the track after a pit stop, once the stop time and pit lane are paid.',
    'lane loss': 'The time lost driving through the pit lane at its speed limit, not counting the stationary stop.',
    'retainer': 'Money a sponsor pays you after every race.',
    'upkeep': 'The yearly running cost of each building level you own.',
    'scouting': 'Paying to learn a recruit\'s exact stats, trait and a more accurate potential.',
    'potential': 'The ceiling a driver or engineer can grow to. Stars from 1 to 5; nobody is better than their potential.',
    'set-up': 'How well the car is tuned to the circuit. Practice improves it; a poor set-up costs lap time and tyre wear.',
    'safety car': 'A slow pace car sent out after an incident: no overtaking, the field bunches up and pit stops are cheap. DRS stays off for two laps after the restart.',
    'track limits': 'Leaving the circuit with all four wheels. Three warnings, then +5 s for every strike; in qualifying the lap is deleted.',
    'lock-up': 'Braking so hard a wheel stops turning: the car slides wide past the apex and the car behind gets a chance.',
    'dive': 'A late-braking move down the inside into a corner.',
    'switchback': 'Cutting back under a car that has just passed you, to retake the place on the exit.',
    'better exit': 'A car with more traction or fresher rear tyres gives up a little on the way into a corner, takes a wider line, gets on the power earlier and passes on the straight after it.',
    'surprise lunge': 'After two failed moves on a lap, a bold driver may try a late-braking move at a corner where nobody normally passes. The defender is often caught out, but lock-ups are more likely.',
    'biding their time': 'After two failed moves on a lap, a patient driver may stop attacking and save the battery for the best place on the lap: the braking zone at the end of the longest straight.',
    'dirty air': 'Turbulent air behind another car: less downforce in corners and hotter tyres, which makes following close hard.',
    'racecraft': 'A driver\'s skill in wheel-to-wheel racing: attack, defence, late braking and track-limits discipline.',
    'blue flag': 'Shown to a car about to be lapped: it moves off the line and lifts to let the faster car through, and does not fight it.',
    'tyre blankets': 'Electric covers that keep fresh tyres warm until they are fitted, so a car leaves the pits with grip instead of on cold rubber.',
    'prestige': 'How famous a team is, from titles and wins, recent ones counting most. It lifts sponsor money and rival budgets.',
    'team value': 'What a team is worth, in $ millions: prestige, this season\'s results, budget, and (for you) buildings and car upgrades.',
    'transfer fee': 'What you pay a rival team to take its driver, on top of the driver\'s own contract.',
    'wing level': 'Low, medium or high wing, set for both cars before qualifying. Less wing is faster on the straights, more wing is faster in fast corners and in the wet. The simulator suggests one; practice runs tell you if it is right.',
    'correlation problem': 'A new part that works in the factory but not on track. Find it with a parts test in practice, and run the old spec until it is fixed.',
    'pay driver': 'A driver who brings sponsorship instead of costing a salary. Usually young and weak, but always affordable.',
    'parc fermé': 'After qualifying the car is locked: you start the race on the tyres you qualified on, with the fuel the qualifying lap left.',
    'double stack': 'Both your cars pitting on the same lap: they share one box, so the second waits for the first to leave.',
    'team orders': 'Instructions to your second car: race freely, hold position behind you, or let you through.',
    'weakness': 'A bad driver trait, such as a tyre killer or a nervous starter. Drivers with one are cheaper; the driver development centre can coach it out of them.'
  };
  const gl = (t, k) => '<span class="gl" data-gl="' + (k || t) + '">' + t + '</span>';
  $('glossBox').innerHTML = Object.entries(GLOSS).map(([k, v]) => '<p><b>' + k + '.</b> ' + v + '</p>').join('');
  document.addEventListener('click', (e) => {
    const g = e.target.closest && e.target.closest('.gl'), pop = $('glPop');
    if (g && GLOSS[g.dataset.gl]) { pop.innerHTML = '<b>' + g.dataset.gl + '</b>: ' + GLOSS[g.dataset.gl]; pop.hidden = false; const r = g.getBoundingClientRect(); pop.style.left = clamp(r.left, 8, innerWidth - 296) + 'px'; pop.style.top = Math.min(innerHeight - 90, r.bottom + 6) + 'px'; return; }
    pop.hidden = true;
  }, true);
  const COMP_COL0 = Object.fromEntries(Object.entries(COMP).map(([k, v]) => [k, v.col])), COMP_CB = { S: '#ff6bd6', M: '#ffe14d', H: '#ffffff', I: '#00d4ff', W: '#3a6dff' };
  { const st = document.getElementById('strat');      // the pit-wall screen's tabs: mark which controls belong to which tab
    st.querySelector('.fuelDial').classList.add('rvPit'); ['speedBtn2', 'tvBtn', 'replayBtn'].forEach((id) => document.getElementById(id).classList.add('rvPit'));
    [...st.children].forEach((d) => { if (d.querySelector && (d.querySelector('.styleBtns') || d.querySelector('.ordBtns') || d.id === 'tmRow')) d.classList.add('rvOrd'); });
    let tab = 'pit'; try { tab = localStorage.getItem('pitstopgp.rvtab') || 'pit'; } catch (e) {}
    const setTab = (t) => { RVT.pf = 0; ['pit', 'plan', 'fc', 'orders', 'timing', 'info'].forEach((x) => document.body.classList.toggle('tab-' + x, x === t)); document.querySelectorAll('#rvTabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === t))); try { localStorage.setItem('pitstopgp.rvtab', t); } catch (e) {} };
    setTab(tab); document.querySelectorAll('#rvTabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.t)));
    document.querySelectorAll('#rvSel button').forEach((b) => b.addEventListener('click', () => { selIdx = +b.dataset.i; camSnap = true; RVT.t = 0; RVT.pf = 0; }));
    document.getElementById('rvOther').addEventListener('click', () => { if (!mateCar()) return; selIdx = selCar() === P ? 1 : 0; camSnap = true; RVT.t = 0; RVT.pf = 0; });
    document.getElementById('rvPlanP').addEventListener('click', (e) => { const b = e.target.closest('[data-lp]'); if (!b) return; const c = selCar(); if (c && b.dataset.lp === 'auto') { c.plan = null; c.userTyre = c.userFuel = false; aiWall(c); feedAdd('Car 2 on auto strategy: the pit wall re-plans every lap', 'ps', true); RVT.pf = 0; return; } const pl = RVT.plans && RVT.plans[+b.dataset.lp]; if (!c || !pl) return;
      c.plan = { seq: pl.seq.slice(), lens: pl.lens.slice(), ends: pl.ends.slice(), next: 0, stops0: c.pitStops };
      feedAdd((c === P ? 'Car 1' : 'Car 2') + ' plan: ' + (pl.n ? pl.ends.slice(0, -1).map((l, i) => 'box lap ' + l + ' for ' + COMP[pl.seq[i + 1]].name.toLowerCase() + 's').join(', ') : 'stay out to the flag'), 'ps', true); RVT.pf = 0; });
    document.getElementById('rvSet').addEventListener('click', () => document.getElementById('setBtn').click());
  }
  function applyPrefs() {
    ZOOM = clamp(+SET.zoom || 1.25, 1, 1.6); document.documentElement.style.setProperty('--ui', String(SET.text || 1)); document.body.classList.toggle('cb', !!SET.cb); document.body.classList.toggle('classic', !!SET.classic); document.body.classList.toggle('simple', SET.hud !== 'full');
    Object.keys(COMP).forEach((k) => { COMP[k].col = SET.cb ? COMP_CB[k] : COMP_COL0[k]; });
    document.querySelectorAll('#compBtns button').forEach((b) => { if (COMP[b.dataset.c]) b.style.color = COMP[b.dataset.c].col; });
    camSnap = true;
  }
  const slotKey = (n) => 'pitstopgp.slot.' + n;
  const readSlot = (n) => { try { return JSON.parse(localStorage.getItem(slotKey(n)) || 'null'); } catch (e) { return null; } };
  const careerLabel = (raw) => { try { const x = JSON.parse(raw); const t = x.team && x.team.name ? x.team.name : 'Your team'; return t + ' · season ' + x.num + ' · round ' + Math.min((x.round || 0) + 1, 10) + ' · ' + usd(Math.round(x.money || 0)); } catch (e) { return 'a career'; } };
  function careerExport() { try { return JSON.stringify({ v: 1, season: JSON.parse(localStorage.getItem(SKEY) || 'null'), hist: JSON.parse(localStorage.getItem('pitstopgp.history') || 'null') }); } catch (e) { return ''; } }
  function careerImport(txt) {
    let d; try { d = JSON.parse(txt); } catch (e) { return 'That is not valid career text.'; }
    const x = d && d.season; if (!x || !x.up || !x.ai || typeof x.round !== 'number') return 'That text does not look like a saved career.';
    try { localStorage.setItem(SKEY, JSON.stringify(x)); if (d.hist) localStorage.setItem('pitstopgp.history', JSON.stringify(d.hist)); } catch (e) { return 'Could not save: storage is not available.'; }
    location.reload(); return '';
  }
  function renderPrefs(msg) {
    const row = (t, d, ctl) => '<div class="setrow"><div><b>' + t + '</b>' + (d ? '<div class="dim" style="font-size:12px;margin:2px 0 0">' + d + '</div>' : '') + '</div>' + ctl + '</div>', tgl = (k, on) => '<button class="opt" data-set="' + k + '" aria-pressed="' + on + '" style="flex:none">' + (on ? 'On' : 'Off') + '</button>';
    const slots = [1, 2, 3].map((n) => { const d = readSlot(n); return '<div class="slot"><b>Slot ' + n + '</b><span class="sl dim">' + (d ? d.label : 'empty') + '</span><button class="opt" data-set="slotsave" data-n="' + n + '">Save here</button>' + (d ? '<button class="opt" data-set="slotload" data-n="' + n + '">Load</button><button class="opt" data-set="slotdel" data-n="' + n + '">Delete</button>' : '') + '</div>'; }).join('');
    $('setBody').innerHTML = row('Sound', '', tgl('sound', !AU.muted)) + row('Pause when you switch away', 'The race pauses itself if you leave the tab or the app.', tgl('autopause', !!SET.autoPause)) +
      row('Circuit zoom', 'How large the cars and track are drawn.', '<input type="range" id="setZoom" min="1" max="1.6" step="0.05" value="' + SET.zoom + '" style="flex:1 1 160px;max-width:240px" aria-label="Circuit zoom"><span class="dim" id="setZoomV">' + (+SET.zoom).toFixed(2) + '×</span>') +
      row('Text size', 'Menus, cards and controls.', '<div class="opts">' + [[0.9, 'Small'], [1, 'Normal'], [1.15, 'Large'], [1.3, 'Largest']].map(([v, t]) => '<button class="opt" data-set="text" data-v="' + v + '" aria-pressed="' + (+SET.text === v) + '" style="flex:none">' + t + '</button>').join('') + '</div>') +
      row('Decision moments', 'The race pauses for the big calls: rain on the way, a safety car, being stuck behind a slower car. Only when the car drives itself.', tgl('decide', !!SET.decide)) +
      row('How to play', 'The rules, the controls and the glossary.', '<button class="opt" data-set="help" style="flex:none">Open</button>') +
      row('Race screen', 'Simple shows what you need to make calls: position and gaps, lap, fuel in laps, tyres with the cliff range, and car health once it is damaged. Full adds speed, lap times, fuel weight, the battery and each tyre\'s wear.', '<div class="opts">' + [['simple', 'Simple'], ['full', 'Full']].map(([v, t]) => '<button class="opt" data-set="hud" data-v="' + v + '" aria-pressed="' + ((SET.hud === 'full') === (v === 'full')) + '" style="flex:none">' + t + '</button>').join('') + '</div>') +
      row('Pit-wall race screen', 'On phones held upright: the track with your car\'s tyres, fuel and gaps on it, the other car always shown, and the controls in tabs. Pick Car 1 or Car 2 at the top: the camera follows that car and the pit and order controls act on it.', tgl('rv', SET.rv !== false)) +
      row('Classic race screen', 'On phones, the race screen before it was tidied: longer labels, two-line timing tower, labels above the buttons.', tgl('classic', !!SET.classic)) +
      row('Colour-blind friendly colours', 'Swaps red and green for blue and orange, and gives the tyres distinct colours.', tgl('cb', !!SET.cb)) +
      row('Low-power mode', 'Draws at a lower resolution to save battery and keep older phones smooth. Reload the page to apply it fully.', tgl('low', !!SET.low)) +
      '<div class="lab" style="margin-top:12px">Save slots</div><p class="dim" style="margin:0 0 4px">Your career saves automatically on this device. Slots keep extra copies you can go back to.</p>' + slots +
      '<div class="lab" style="margin-top:12px">Back up or move your career</div><p class="dim" style="margin:0 0 4px">Export gives you text to copy and keep. Paste it back here, on any device, to import it.</p><textarea id="setTxt" rows="4" style="width:100%;background:var(--panel-2);color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px;font:12px monospace" placeholder="Career text appears here after Export, or paste a career here and press Import" aria-label="Career text"></textarea>' +
      '<div class="opts" style="margin-top:6px"><button class="opt" data-set="export" style="flex:none">Export</button><button class="opt" data-set="copy" style="flex:none">Copy</button><button class="opt" data-set="import" style="flex:none">Import</button></div>' + (msg ? '<p class="dim" style="margin:6px 0 0"><b>' + msg + '</b></p>' : '');
  }
  function openPrefs() { if (state === 'race' || state === 'countdown') togglePause(); renderPrefs(); $('settings').hidden = false; }
  $('setBtn').addEventListener('click', () => { $('setBtn').blur(); openPrefs(); });
  $('setBtn2').addEventListener('click', openPrefs);
  $('setGo').addEventListener('click', () => { $('settings').hidden = true; });
  $('settings').addEventListener('input', (e) => { if (e.target.id === 'setZoom') { SET.zoom = +e.target.value; $('setZoomV').textContent = SET.zoom.toFixed(2) + '×'; savePrefs(); applyPrefs(); } });
  $('settings').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-set]'); if (!b) return; const k = b.dataset.set, n = +b.dataset.n; let msg = '';
    if (k === 'sound') { audioInit(); setMute(!AU.muted); }
    else if (k === 'autopause') { SET.autoPause = !SET.autoPause; savePrefs(); }
    else if (k === 'help') { $('settings').hidden = true; showHelp(null, true); return; }
    else if (k === 'coach') { SET.coach = !SET.coach; savePrefs(); }
    else if (k === 'decide') { SET.decide = !SET.decide; savePrefs(); if (!SET.decide && decideOn) closeDecide(decideOn.opts.length - 1); }
    else if (k === 'coachreset') { coachSeen = {}; coachSave(); SET.coach = true; savePrefs(); msg = 'Tips will appear again.'; }
    else if (k === 'text') { SET.text = +b.dataset.v; savePrefs(); applyPrefs(); }
    else if (k === 'hud') { SET.hud = b.dataset.v; savePrefs(); applyPrefs(); }
    else if (k === 'cb') { SET.cb = !SET.cb; savePrefs(); applyPrefs(); }
    else if (k === 'classic') { SET.classic = !SET.classic; savePrefs(); applyPrefs(); }
    else if (k === 'rv') { SET.rv = !(SET.rv !== false); savePrefs(); placeBox(); }
    else if (k === 'low') { SET.low = !SET.low; savePrefs(); dpr = SET.low ? 1 : Math.min(window.devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.5 : 2); cvs.width = VW * dpr; cvs.height = VH * dpr; msg = SET.low ? 'Low-power mode on. Reload the page to apply it fully.' : 'Low-power mode off. Reload the page to apply it fully.'; }
    else if (k === 'slotsave') { if (!season) msg = 'Start a career first: there is nothing to save yet.'; else { saveSeason(); try { const raw = localStorage.getItem(SKEY); localStorage.setItem(slotKey(n), JSON.stringify({ at: Date.now(), label: careerLabel(raw), season: raw, hist: localStorage.getItem('pitstopgp.history') })); msg = 'Saved to slot ' + n + '.'; } catch (er) { msg = 'Could not save: storage is full or blocked.'; } } }
    else if (k === 'slotload') { const d = readSlot(n); if (!d) msg = 'That slot is empty.'; else if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to replace your current career'; return; } else { try { localStorage.setItem(SKEY, d.season); if (d.hist) localStorage.setItem('pitstopgp.history', d.hist); } catch (er) { msg = 'Could not load.'; } if (!msg) { location.reload(); return; } } }
    else if (k === 'slotdel') { try { localStorage.removeItem(slotKey(n)); } catch (er) {} msg = 'Slot ' + n + ' cleared.'; }
    else if (k === 'export') { if (season) saveSeason(); const t = careerExport(); renderPrefs(t ? 'Career text is below: copy it somewhere safe.' : 'Nothing to export yet.'); $('setTxt').value = t; return; }
    else if (k === 'copy') { const ta = $('setTxt'); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (er) {} if (!ok && navigator.clipboard) { navigator.clipboard.writeText(ta.value).catch(() => {}); } return; }
    else if (k === 'import') { const t = $('setTxt').value.trim(); if (!t) msg = 'Paste career text into the box first.'; else if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to replace your current career'; return; } else msg = careerImport(t); }
    const keep = k === 'export' ? '' : ($('setTxt') ? $('setTxt').value : ''); renderPrefs(msg); if (keep) $('setTxt').value = keep;
  });
  applyPrefs();
  for (const ev0 of ['pointerdown', 'keydown']) addEventListener(ev0, () => audioInit(), { once: false, passive: true });

  // ---------- Failures: reliability decides who finishes ----------
  function retireCar(c, why) {
    c.retAhead = !!(P && c !== P && !P.finished && c.D > P.D); c.retired = why; c.retireT = raceT; c.callPit = false; c.pitting = true; c.mode = 'stop'; c.x = slotCx(c.slot); c.y = slotCy() - (cars.some((o) => o !== c && o.slot === c.slot) ? SLOT_H : 0); c.a = 0; c.vx = c.vy = 0; c.w = 0;
    tevent('retired', why, c); if (c.player) toast('RETIRED  ·  ' + why, '#ef476f');
    const sc = ev.sc; if (sc && !sc.active && !sc.done && leaderLap() > 0.8 && leaderLap() < LAPS - 1.5 && Math.random() < 0.35) { sc.active = true; sc.red = true; sc.until = raceT + rnd(38, 52); sc.aheadIds = null; cars.forEach((o) => { o.passId = null; }); toast('RED FLAG  ·  free tyre change for everyone', '#ef476f'); tevent('safety car', 'red flag'); }
  }
  // ---------- Spins and crashes: the car snaps round, slides off and stops. Most rejoin when the road behind is clear; some hit the barrier or stall and are out on the spot ----------
  function startSpin(c, wet) {
    if (window.__noSpin || c.spin || c.retired || c.finished || c.mode !== 'track' || state !== 'race' || qualiRun || window.__det || cars.length < 2 || (ev.sc && ev.sc.active)) return false;
    const sp = Math.hypot(c.vx, c.vy), side = -turnDir(c.s - 40);
    const crash = window.__spinCrash != null ? window.__spinCrash : Math.random() < clamp(0.08 + 0.25 * clamp((sp - 110) / 170, 0, 1) + (wet ? 0.06 : 0), 0.06, 0.35);
    const stall = !crash && Math.random() < 0.1;
    c.spin = { t: 0, ph: 'slide', side, crash, stall, wet: !!wet, yawV: (Math.random() < 0.5 ? -1 : 1) * (6.5 + 4 * Math.random()), wait: 1.4 + 1.6 * Math.random() };
    c.spinYaw = 0; c.err = 0; c.snapT = 0; c.passId = null; c.dive = false; c.nSpin = (c.nSpin || 0) + 1; SPINS.n++;
    tevent('mistake', wet ? 'spun on the wet track' : 'lost the rear and spun', c);
    if (c.player) radio(wet ? 'Spun! Aquaplaned on the slicks' : 'Spun! Lost the rear on the exit', '#ef476f');
    return true;
  }
  const SPINS = { n: 0, crash: 0, stall: 0 };
  function spinTick(c, h) {
    const S = c.spin; S.t += h; const l = locate(c.x, c.y), p = TR.pts[l.i], tw = twAt(l.s), out = l.d * S.side; S.tw0 = tw;      // out: how far toward the outside of the corner
    { const s1 = ((l.s % TOTAL) + TOTAL) % TOTAL; let ds = s1 - c.s; if (ds > TOTAL / 2) ds -= TOTAL; if (ds < -TOTAL / 2) ds += TOTAL; c.D += ds; c.s = s1; c.lat = l.d; }
    if (S.ph === 'slide') {
      const sp = Math.hypot(c.vx, c.vy), ns = Math.max(0, sp - (S.crash ? 50 : S.wet ? 75 : 95) * h);      // a spinning car scrubs speed fast, a little slower on a wet track
      if (sp > 1) { let ux = c.vx / sp, uy = c.vy / sp; const k = Math.min(1, (S.crash ? 4.5 : 3) * h); ux += p.nx * S.side * k; uy += p.ny * S.side * k; const m = Math.hypot(ux, uy); c.vx = ux / m * ns; c.vy = uy / m * ns; }
      c.x += c.vx * h; c.y += c.vy * h; S.yawV *= Math.exp(-1.5 * h); c.spinYaw += S.yawV * h;
      if (Math.random() < 0.5) parts.push({ x: c.x, y: c.y, l: 0.4 });
      const wall = tw + 44;
      if (out > wall) {      // the barrier
        if (S.crash) { for (let i = 0; i < 8; i++) parts.push({ x: c.x + rnd(-8, 8), y: c.y + rnd(-8, 8), l: 0 }); c.vx = c.vy = 0;
          if (Math.random() < (window.__noseP != null ? window.__noseP : 0.4)) {      // nose first into the barrier: the front wing is gone, but the car still runs
            S.crash = false; S.nose = true; c.wing = Math.min(1, (c.wing || 0) + 0.75 + 0.25 * Math.random()); c.wingBy = 'the barrier'; c.nWing = (c.nWing || 0) + 1; hurt(c, 0.1); dropDebris(c, 3);
            tevent('mistake', 'hit the barrier and broke the front wing', c); if (c.player) radio('Hit the barrier. The nose is broken, box for a new one', '#ef476f');
            S.ph = 'wait'; S.t = 0; S.wait += 1.5; return; }
          hurt(c, 0.6); return spinOut(c, 'crashed into the barrier'); }
        c.x -= p.nx * S.side * (out - wall); c.y -= p.ny * S.side * (out - wall); c.vx *= 0.5; c.vy *= 0.5;      // a glancing brush along the wall
        if (!S.brushed) { S.brushed = true; c.wing = Math.min(1, (c.wing || 0) + 0.2 + 0.3 * Math.random()); c.wingBy = 'the barrier'; hurt(c, 0.04); if (c.player) radio('Brushed the wall. Front wing damage', '#ffb703'); }
      }
      if (ns < 8) { c.vx = c.vy = 0; if (S.crash && out < wall) { S.crash = false; S.stall = true; } if (S.stall) return spinOut(c, 'spun and stalled'); S.ph = 'wait'; S.t = 0; }
      return;
    }
    if (S.ph === 'wait') {      // facing the wrong way: wait for a gap in the traffic
      c.vx = c.vy = 0;
      const busy = cars.some((o) => o !== c && !o.finished && !o.retired && o.mode === 'track' && !o.spin && c.D - o.D > 0 && c.D - o.D < 240);
      if (S.t > S.wait && (!busy || S.t > S.wait + 6)) { S.ph = 'turn'; S.t = 0; const na = headAt(l.s); c.spinYaw += c.a - na; c.a = na; S.y0 = c.spinYaw; S.y1 = Math.round(c.spinYaw / TAU) * TAU; }
      return;
    }
    if (S.ph === 'turn') {      // pointing the car the right way again
      const k = Math.min(1, S.t / 1.1); c.spinYaw = S.y0 + (S.y1 - S.y0) * (k * k * (3 - 2 * k)); c.vx = c.vy = 0;
      if (k >= 1) { S.ph = 'roll'; S.t = 0; c.spinYaw = 0; }
      return;
    }
    // rolling back across the run-off to the edge of the track, then away
    const v = Math.min(60, 20 + 30 * S.t); let ux = Math.cos(c.a), uy = Math.sin(c.a); const back = out > tw - 6 ? 0.6 : 0; ux -= p.nx * S.side * back; uy -= p.ny * S.side * back; { const m = Math.hypot(ux, uy); ux /= m; uy /= m; }
    c.spinYaw = wrapPi(Math.atan2(uy, ux) - c.a); c.vx = ux * v; c.vy = uy * v; c.x += c.vx * h; c.y += c.vy * h;
    if (out <= tw - 6 || S.t > 6) { c.spin = null; c.a += c.spinYaw; c.spinYaw = 0; c.w = 0; c.err = 0; c.deadT = 0; c.lastHitT = raceT + 3; c.passCool = Math.max(c.passCool || 0, 4); tySync(c); c.flat = Math.min(1, (c.flat || 0) + 0.3); c.temp = Math.max(0.2, (c.temp || 0.5) - 0.15); const nose = (c.wing || 0) > 0.4; feedAdd((c.player ? 'You: ' : c.name + ' ') + (nose ? 'rejoined with a broken nose, heading for the pits' : 'rejoined after the spin'), nose ? 'err' : 'ps', c === P); if (c.player) radio(nose ? 'Rejoined. Box this lap for a new nose' : 'Rejoined. Flat spots on the tyres', '#ffb703'); }
  }
  function spinOut(c, why) {      // out of the race where the car stopped: marshals clear it later
    const S = c.spin; c.spin = null; c.parked = true; c.parkUntil = raceT + (Math.abs(locate(c.x, c.y).d) > twAt(c.s) + 20 ? rnd(8, 14) : rnd(30, 45));
    if (why[0] === 'c') SPINS.crash++; else SPINS.stall++;
    c.retAhead = !!(P && c !== P && !P.finished && c.D > P.D); c.retired = why; c.retireT = raceT; c.callPit = false; c.mode = 'parked'; c.vx = c.vy = 0; c.w = 0;
    tevent('retired', why, c); feedAdd((c.player ? 'You: ' : c.name + ' ') + why + ': out of the race', 'err', c === P);
    if (c.player) toast('OUT  ·  ' + why, '#ef476f');
  }
  function reliabilityTick(dt) {
    for (const c of cars) if (c.parked && raceT > c.parkUntil) { c.parked = false; c.mode = 'stop'; c.pitting = true; c.spinYaw = 0; c.x = slotCx(c.slot); c.y = slotCy() - (cars.some((o) => o !== c && o.slot === c.slot) ? SLOT_H : 0); c.a = 0; feedAdd(c.name + '\'s car cleared: green flag', 'ps', false); }      // marshals clear the stranded car
    if (state !== 'race' || raceT < 25 || qualiRun) return;
    for (const c of cars) {
      if (c.finished || c.retired || c.mode !== 'track') continue;
      const rel = Math.max(0.3, 1 - 0.06 * c.up.chassis - (c.player ? 0.04 * bLv('engshop') : 0)), rate = 1.4e-4 * (trIs(c, 'engine') ? 0.7 : 1) * Math.max(0.3, 1 + c.fx.fail) * REG.fail * (THEME.fail || 1) * rel * (window.__failBoost || 1);
      if (Math.random() >= rate * dt) continue;
      const r = Math.random();
      if (r < 0.4) retireCar(c, 'engine failure');
      else if (r < 0.7) { c.power = 0.8; tevent('failure', 'hydraulics problem: power cut until the next stop', c); if (c.player) toast('HYDRAULICS  ·  power is down, box to fix it', '#ef476f'); }
      else { tySync(c); const k = Math.random() < 0.6 ? twWorst(c) : Math.floor(Math.random() * 4); c.tw[k] = 1; c.twAgg = c.wear = tyAgg(c.tw); c.puncT = raceT; c.dmg = Math.min(1, c.dmg + 0.15); tevent('failure', 'tyre blow-out, ' + TYRE_POS[k], c); if (c.player) toast('PUNCTURE  ·  ' + TYRE_POS[k] + ', box now', '#ef476f'); }
    }
  }
  // ---------- Race report: an ID plus telemetry for the circuit and every car, to send back as feedback ----------
  const BUILD = 144;
  let TEL = null, lastReport = null;
  const newTel = () => ({ seg: Array.from({ length: 40 }, () => ({ v: 0, t: 0, vmin: 1e9, off: 0, n: 0, inc: 0, pass: 0 })), events: [], trace: [], passes: {}, prevOrd: null, passT: 0, traceT: 0, drsLaps: {} });
  const FEED = [];      // the live battle feed: the last few passes and mistakes, fading after a few seconds
  function feedAdd(msg, kind, mine) { FEED.push({ msg, kind, mine, t: performance.now() }); const ph = document.body.classList.contains('phone') && !SET.classic, mx = ph ? (state === 'race' && raceT < 45 ? 1 : 2) : 4; while (FEED.length > mx) FEED.shift(); feedDraw(); }
  function feedDraw() { const el = document.getElementById('feed'); if (!el) return; const now = performance.now(); const life = document.body.classList.contains('phone') && !SET.classic ? 5000 : 7000; while (FEED.length && now - FEED[0].t > life) FEED.shift(); el.innerHTML = FEED.map((f) => '<div class="' + (f.mine ? 'me ' : '') + (f.kind || '') + '" style="opacity:' + (now - f.t > 5500 ? 0.25 : 1) + '">' + f.msg + '</div>').join(''); }
  function tevent(type, text, c) { if (c && (type === 'lockup' || type === 'mistake' || (type === 'track limits' && /warning/.test(text))) && (state === 'race') && !qualiRun && cars.length > 1 && cars.includes(c)) { c.lastErrT = raceT; feedAdd((c.player ? 'You: ' : c.name + ' ') + text, 'err', c === P); } if (!TEL || (state !== 'race' && state !== 'countdown')) return; TEL.events.push({ t: +raceT.toFixed(1), lap: c ? Math.max(0, Math.floor(c.D / TOTAL) + 1) : null, car: c ? c.name : null, type, text, seg: c ? Math.floor(((c.s % TOTAL) + TOTAL) % TOTAL / TOTAL * 40) : null }); }
  function telemetryTick(dt) {
    if (!TEL || state !== 'race') return;
    for (const c of cars) {
      if (c.finished || c.mode !== 'track') continue;
      const sp = Math.hypot(c.vx, c.vy), g = Math.floor(((c.s % TOTAL) + TOTAL) % TOTAL / TOTAL * 40), S = TEL.seg[g];
      if (raceT > 8) { S.v += sp * dt; S.t += dt; S.vmin = Math.min(S.vmin, sp); S.n++; if (Math.abs(c.lat) > twAt(c.s) + 3) S.off += dt; }
      const M = c.M; if (M) {
        const t0 = c._tm || (c._tm = { spins: 0, wall: 0, contact: 0 });
        if (M.spins > t0.spins) { tevent('spin', 'spun', c); S.inc++; } if (M.contact > t0.contact) { tevent('contact', 'contact with another car', c); S.inc++; }
        if (M.wall > t0.wall && M.wall - t0.wall > 8) { tevent('wall', 'hit the wall', c); S.inc++; } t0.spins = M.spins; t0.contact = M.contact; if (M.wall - t0.wall > 8 || M.wall < t0.wall) t0.wall = M.wall;
      }
      if (c.drs) TEL.drsLaps[c.name] = (TEL.drsLaps[c.name] || 0) + dt;
    }
    TEL.passT += dt; TEL.traceT += dt;
    if (TEL.passT > 0.25) {                            // genuine on-track overtakes: both cars racing on the same lap, no safety car, and a pass that is swapped straight back does not count
      TEL.passT = 0; const cur = {}; cars.forEach((c) => { cur[c.name] = { D: c.D, m: c.mode === 'track' && !c.finished && c.D > 250 }; });
      const pr = TEL.prevOrd; TEL.swaps = TEL.swaps || {};
      if (pr && raceT > 8 && !(ev.sc && ev.sc.active)) for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i], b = cars[j], A = a.name, B = b.name; if (!(pr[A] && pr[B] && pr[A].m && pr[B].m && cur[A].m && cur[B].m)) continue;
        if (Math.abs(cur[A].D - cur[B].D) > 0.5 * TOTAL) continue;
        const s0 = Math.sign(pr[A].D - pr[B].D), s1 = Math.sign(cur[A].D - cur[B].D);
        if (s0 && s1 && s0 !== s1) {
          const w = s1 > 0 ? a : b, l = w === a ? b : a, key = A + '|' + B, last = TEL.swaps[key];
          if (last && raceT - last.t < 4) { TEL.passes[last.w] = Math.max(0, (TEL.passes[last.w] || 0) - 1); delete TEL.swaps[key]; continue; }
          addGrudge(w, l, TEL.swaps[key] && raceT - TEL.swaps[key].t < 90 ? 0.15 : 0.06, 'pass'); TEL.swaps[key] = { t: raceT, w: w.name }; TEL.passes[w.name] = (TEL.passes[w.name] || 0) + 1; const g = Math.floor(((w.s % TOTAL) + TOTAL) % TOTAL / TOTAL * 40); TEL.seg[g].pass++; if (window.__pk) window.__pk.push([curvAhead(((w.s - 60) % TOTAL + TOTAL) % TOTAL, 120) > 0.0035 ? 'corner' : 'straight', w.drs ? 'drs' : (w.passWhy || '-'), (l.lockT || 0) > 0 || (l.errT || 0) > 0 || (l.err || 0) > 0 ? 'mistake' : '']); const how = raceT - (l.lastErrT || -99) < 3.5 ? 'mistake' : w.drs ? 'DRS' : w.boost && !l.boost && raceT - (l.ersFlatT || -99) < 20 ? 'battery' : w.boost && !l.boost ? 'boost' : w.passWhy === 'switchback' ? 'switchback' : w.passWhy === 'pounce' ? 'mistake' : w.passWhy === 'surprise' ? 'surprise' : w.passWhy === 'exit' ? 'exit' : w.patient && w.atkTgt === l.name ? 'patient' : w.passWhy === 'dive' ? 'dive' : w.passWhy === 'brake' ? (w.bcOut ? 'round the outside' : 'out-braked') : l.wear - w.wear > 0.22 ? 'tyres' : (w.dr || 0) > 0.25 ? 'slipstream' : 'racing';
          const htxt = { mistake: ' after a mistake', DRS: ' with DRS', switchback: ' on the switchback', dive: ' down the inside', tyres: ' on fresher tyres', slipstream: ' in the slipstream', racing: '', battery: ' when their battery ran flat', boost: ' on the battery boost', 'round the outside': ' round the outside when they braked early', 'out-braked': ' when they braked early', exit: ' with a better exit', surprise: ' with a surprise late lunge', patient: ' after biding their time' }[how] || '';
          TEL.events.push({ t: +raceT.toFixed(1), lap: Math.max(1, Math.floor(w.D / TOTAL) + 1), car: w.name, type: 'pass', text: 'passed ' + l.name + htxt, how, victim: l.name, seg: g }); clipMark(w, l, how);
          if (state === 'race' && !qualiRun) feedAdd((w.player ? 'You pass ' : w.name + ' passes ') + (l.player ? 'you' : l.name) + htxt, 'ps', w === P || l === P);
          if (raceT - (w.lastOffT || -99) < 1.5 && !w.giveBack) { addGrudge(w, l, 0.3, 'giveback'); w.giveBack = l.name; w.giveBackT = raceT; tevent('track limits', 'gained a place off the track: must give it back to ' + l.name, w); feedAdd(w.name + ' must give the place back to ' + l.name, 'err', w === P || l === P); if (w === P) radio('We gained that place off the track. Give it back to ' + l.name, '#ffb703'); }
        }
      }
      TEL.prevOrd = cur;
    }
    if (P && TEL.traceT > 2) { TEL.traceT = 0; TEL.trace.push([+raceT.toFixed(0), Math.round(Math.hypot(P.vx, P.vy) * 0.9), Math.round(P.lat), Math.floor(P.D / TOTAL) + 1, order().indexOf(P) + 1]); }
  }
  const r2 = (x) => x == null ? null : Math.round(x * 100) / 100;
  function buildReport(ranked) {
    const id = 'PSG-' + Date.now().toString(36).slice(-4).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase(), D = TR.def, wx = TEL.events.filter((e) => e.type === 'safety car');
    const rep = {
      id, build: BUILD, when: new Date().toISOString(), mode: seasonOn ? 'season' : 'quick', season: seasonOn ? { num: season.num, era: eraOf(season.num).name, theme: season.theme, rivals: season.diff, rivalBoost: season.rivalBoost, nextYearShare: season.nextShare, round: season.round, of: SCHEDULE.length, money: season.money, pts: season.pts, objectives: season.goals, sponsor: season.offers && season.offers[season.pick] } : null,
      settings: { setup: window.__lastWk ? { errors: SETUP_AREAS.map(([a]) => +Math.abs(window.__lastWk.ideal[a] - window.__lastWk.setup[a]).toFixed(2)), lossPct: +(100 * P.setupLoss).toFixed(2), practiceUnits: window.__lastWk.used, engineerSkill: +engSkill().toFixed(1), driverFussy: drvFussy() } : null, distanceKm: pctNow() / 2, laps: LAPS, qualifying: qualiType, startFuel, startTyre, orders: P.order || 'hold', style: P.style, device: innerWidth + 'x' + innerHeight },
      circuit: { name: D.name, km: D.km, corners: D.corners, typicalLap: D.lapT, tankLaps: D.tank, tyreLifeLaps: D.life, drsZoneLen: TR.drs && Math.round(TR.drs.len), overtakingRank: D.ot },
      weather: { type: ev.type, safetyCar: wx.map((e) => e.t + 's ' + e.text), safetyCarPlanned: ev.sc && ev.sc.planned, rainMaxOnPlayer: +(Math.max(0, ...TEL.trace.map(() => 0), P.wet || 0)).toFixed(2) },
      result: ranked.map((c, i) => ({ pos: i + 1, name: c.name, type: c.T.type, finished: c.finished, time: r2(c.finished ? c.finishT : null), pen: c.pen, best: r2(c.best), laps: c.lapsDone, stops: c.pitStops, grid: c.gridPos })),
      cars: {}, circuitSegments: TEL.seg.map((x, i) => ({ seg: i, avgKmh: x.t ? Math.round(x.v / x.t * 0.9) : null, minKmh: x.vmin < 1e8 ? Math.round(x.vmin * 0.9) : null, offTrackS: +x.off.toFixed(1), incidents: x.inc, passes: x.pass })),
      events: TEL.events.slice(0, 260), playerTrace: TEL.trace.slice(0, 400)
    };
    cars.forEach((c) => { const M = c.M || {}; rep.cars[c.name] = { launch: +(c.launch || 0).toFixed(2), react: +(c.react || 0).toFixed(2), laps: (c.lapLog || []).filter((l) => l.lap >= 1).map((l) => [l.lap, r2(l.t), l.pos, l.tyre, +l.wear.toFixed(2), Math.round(l.fuel), l.pit ? Math.round(l.pit.stat * 10) / 10 : 0]), stops: (c.stopLog || []).map((x) => [x.lap, r2(x.stat), x.tyre]), penalties: (c.penLog || []).map((x) => [x.lap, x.sec, x.why]), passes: TEL.passes[c.name] || 0, drsSeconds: Math.round(TEL.drsLaps[c.name] || 0), spins: M.spins || 0, wallFrames: M.wall || 0, contacts: M.contact || 0, startContacts: M.startContacts || 0, endFuel: Math.round(c.fuel), endWear: +c.wear.toFixed(2), damage: +c.dmg.toFixed(2) }; });
    return rep;
  }
  function showReportBox(rep) {
    lastReport = JSON.stringify(rep); try { const all = JSON.parse(localStorage.getItem('pitstopgp.reports') || '[]'); all.unshift({ id: rep.id, circuit: rep.circuit.name, pos: rep.result.findIndex((r) => r.name === 'You') + 1, json: lastReport }); localStorage.setItem('pitstopgp.reports', JSON.stringify(all.slice(0, 5))); } catch (e) {}
    $('rReportBox').innerHTML = '<div class="lab">Race ID</div><div class="wx"><b style="font-size:18px;letter-spacing:.06em">' + rep.id + '</b><div class="dim" style="margin-top:4px">Tap Copy, or select the text below, and paste it to me with your feedback. It has the circuit, weather, results and lap-by-lap telemetry for all eight cars.</div><div class="opts" style="margin-top:8px"><button class="opt" id="copyRep">Copy race report</button></div><textarea id="repText" readonly rows="3" style="width:100%;margin-top:8px;background:#0b0e12;color:#8b95a3;border:1px solid var(--line);border-radius:6px;font-size:11px" aria-label="Race report"></textarea></div>';
    $('repText').value = lastReport;
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('#copyRep'); if (!b || !lastReport) return;
    const done = () => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy race report'; }, 1800); };
    const t = $('repText'); const fallback = () => { t.select(); try { document.execCommand('copy'); done(); } catch (er) { b.textContent = 'Select the text below'; } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(lastReport).then(done, fallback); else fallback();
  });
  // ---------- Practice: finding the car's setup before the race ----------
  const SETUP_AREAS = [['aero', 'Aero balance', 'wings and downforce'], ['susp', 'Suspension', 'ride height and springs'], ['gear', 'Gearing', 'final drive and shift points'], ['brake', 'Brakes', 'bias and cooling']];
  const RUN_LEN = { short: [1, 2, 'Short · 2 laps'], medium: [2, 4, 'Medium · 4 laps'], long: [3, 6, 'Long · 6 laps'] }, PRAC_TIME = 6;
  const PROGS = {      // what a car can do with its track time in practice
    setup: { n: 'Setup work', u: 2, t: 'Engineers change one area and the driver feels it: a better balance for the race' },
    quali: { n: 'Qualifying simulation', u: 1, t: 'Low fuel on softs: your one-lap pace and where it would put you on the grid' },
    race: { n: 'Race simulation', u: 3, t: 'A long run on one compound: real wear, fuel use and race pace against the field' },
    pits: { n: 'Pit-stop practice', u: 1, t: 'The crew drills stops: about 5% quicker stops this weekend for both cars (twice at most)' },
    starts: { n: 'Start practice', u: 1, t: 'Launch practice: this driver reacts quicker to the lights (twice at most)' },
    parts: { n: 'Test new parts', u: 1, t: 'Checks that the parts fitted since the last race work on track as the simulator promised' }
  };
  let WK = null;
  const wkKey = () => gameMode === 'season' && season ? 's' + season.num + 'r' + season.round : 'q' + trackIdx + (TRACKS[trackIdx] && TRACKS[trackIdx].rnd ? '-' + TRACKS[trackIdx].seed : '');
  function engSkill() {                                // how good the engineering team is: head engineer, engineers and the wind tunnel
    if (gameMode !== 'season' || !season) return 1.5;
    return Math.min(8, 1 + 0.6 * (season.head ? season.head.level : 0) + 0.12 * (bLv('engshop') + bLv('academy')) + 0.35 * bLv('tunnel') + 0.15 * bLv('office'));
  }
  const drvTrait = () => { const d = gameMode === 'season' && season && season.driver ? season.driver : BASE_DRV; return d.trait; };
  const drvOfCar = (car) => gameMode === 'season' && season ? (car === 2 ? season.driver2 : season.driver) || BASE_DRV : BASE_DRV;
  const drvFussy = (car) => { const d = drvOfCar(car || 1); return d.fussy == null ? 0.5 : d.fussy; };
  function getWk() {
    const k = wkKey(); if (!WK || WK.key !== k) { const r = () => 0.12 + Math.random() * 0.76, o = {}, c = {}, c2 = {}; SETUP_AREAS.forEach(([id]) => { o[id] = r(); c[id] = clamp(o[id] + (Math.random() - 0.5) * 0.5, 0, 1); c2[id] = clamp(o[id] + (Math.random() - 0.5) * 0.5, 0, 1); }); WK = { key: k, ideal: o, setup: c, setup2: c2, used: 0, used2: 0, runs: [], plan: [], tyre: {}, base: null, noise: {}, noise2: {}, busy: false, drill: 0, starts: { 1: 0, 2: 0 }, tested: {} }; }
    if (!WK.setup2) { WK.setup2 = { ...WK.setup }; WK.used2 = 0; WK.noise2 = {}; WK.drill = 0; WK.starts = { 1: 0, 2: 0 }; WK.tested = {}; }
    return WK;
  }
  const wingTi = () => { try { return Math.max(0, TRACKS.indexOf(TR.def)); } catch (e) { return 0; } };
  function wingWet() { try { const wx = gameMode === 'season' && season && season.weather ? season.weather[Math.min(season.round, SCHEDULE.length - 1)] : quickWx; return wx && (wx.type === 'storm' || wx.type === 'damp') ? 1 : 0; } catch (e) { return 0; } }
  const wingLoss = (k, ti, wet) => { const d = WING_D[ti] || [0, 0]; return (k === 1 ? 0 : d[k ? 1 : 0]) + wet * [0.3, 0, -0.3][k]; };      // in the wet, downforce matters more than top speed
  function wingBest(ti, wet) { let b = 1; [0, 2].forEach((k) => { if (wingLoss(k, ti, wet) < wingLoss(b, ti, wet) - 0.02) b = k; }); return b; }
  const wingOther = (b) => b === 1 ? (Math.random() < 0.5 ? 0 : 2) : 1;
  function wkWing(w) {      // the weekend's wing level for both your cars: the simulator's suggestion until you change it
    const tn = TR && TR.def ? TR.def.name : ''; if (w.wingTr !== tn) { w.wingTr = tn; w.wing = null; w.aiW = {}; w.wingFb = null; w.wingSaid = {}; }      // worked out for the circuit that is loaded
    if (w.wing == null) { const b = wingBest(wingTi(), wingWet()); w.simW = window.__det || Math.random() < 0.7 ? b : wingOther(b); w.wing = w.simW; }
    return w;
  }
  const wkNow = () => WK && WK.key === wkKey() ? WK : null;      // only a weekend that already exists: never create one just to read the wing
  function myWing() { try { const w = wkNow(); return w ? wkWing(w).wing : wingBest(wingTi(), wingWet()); } catch (e) { return 1; } }
  function aiWing(spec) { try { const w0 = wkNow(); if (!w0) return wingBest(wingTi(), wingWet()); const w = wkWing(w0), k = spec.team || spec.name; w.aiW = w.aiW || {}; if (w.aiW[k] == null) { const b = wingBest(wingTi(), wingWet()); w.aiW[k] = window.__det || Math.random() < 0.75 ? b : wingOther(b); } return w.aiW[k]; } catch (e) { return 1; } }
  function wingFeedback(w, car) {      // what the driver says about the wing after a run
    wkWing(w); const ti = wingTi(), wet = wingWet(), k = w.wing, b = wingBest(ti, wet), sk = engSkill(), gain = Math.max(0, wingLoss(k, ti, wet) - wingLoss(b, ti, wet) + gauss() * 0.06 / sk);
    w.wingFb = { k, b, gain };
    return k === b || gain < 0.05 ? 'Wing: ' + WING_N[k] + ' wing feels right.' : b < k ? 'Wing: slow on the straights. ' + (b === 0 ? 'Low' : 'Less') + ' wing should be about ' + gain.toFixed(1) + ' s a lap quicker.' : 'Wing: sliding in the fast corners. ' + (b === 2 ? 'High' : 'More') + ' wing should be about ' + gain.toFixed(1) + ' s a lap quicker.';
  }
  function wingBoxHtml() {      // the wing choice, on the race setup and practice screens (it is locked from qualifying on)
    const w = wkWing(getWk()), fb = w.wingFb, why = ['long straights, so top speed pays', 'a mix of straights and fast corners', 'fast corners, so downforce pays'];
    return '<div class="lab">Wing level · both cars</div><div class="opts" style="gap:6px">' + [0, 1, 2].map((k) => '<button class="opt" data-wing="' + k + '" aria-pressed="' + (w.wing === k) + '" style="flex:1 1 0">' + WING_N[k][0].toUpperCase() + WING_N[k].slice(1) + '</button>').join('') + '</div>' +
      '<div class="dim" style="font-size:12px;margin-top:4px">Less wing: faster on the straights. More: faster in fast corners. Simulator says <b>' + WING_N[w.simW] + '</b> (' + why[w.simW] + '), right about 3 times in 4.' +
      (fb ? ' Practice on ' + WING_N[fb.k] + ' wing: ' + (fb.k === fb.b || fb.gain < 0.05 ? 'it felt right.' : (fb.b < fb.k ? 'less' : 'more') + ' wing worth about ' + fb.gain.toFixed(1) + ' s a lap.') : '') + ' Locked from qualifying.</div>';
  }
  const setupErr = (w, car) => SETUP_AREAS.reduce((t, [id]) => t + Math.abs(w.ideal[id] - (car === 2 ? w.setup2 : w.setup)[id]), 0) / SETUP_AREAS.length;
  const lossOf = (err, car) => err * (0.045 + 0.06 * drvFussy(car));
  const wkLoss = () => WK ? lossOf(setupErr(WK, 1), 1) : 0.022;
  const wkLoss2 = () => WK && WK.setup2 ? lossOf(setupErr(WK, 2), 2) : 0.022;
  const wkDrill = () => (WK && WK.drill) || 0, wkStarts = (car) => (WK && WK.starts && WK.starts[car]) || 0;
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.75;
  const usedOf = (w, car) => car === 2 ? w.used2 || 0 : w.used;
  const carSpec = (car, loss) => Object.assign({}, car === 2 && gameMode === 'season' && season ? mateSpec() : PLAYER_T, { setupLoss: loss });
  const carName = (car) => (car === 2 ? 'Car 2' : 'Car 1') + (gameMode === 'season' && season && drvOfCar(car) !== BASE_DRV ? ' · ' + drvOfCar(car).name : '');
  function pracRun(w, run) { const so = seasonOn; seasonOn = gameMode === 'season' && !!season; try { const o = pracRun0(w, run); if (o && ['setup', 'quali', 'race'].includes(o.prog)) { const t = wingFeedback(w, o.car), key = o.car + ':' + w.wing; w.wingSaid = w.wingSaid || {}; if (!w.wingSaid[key]) { w.wingSaid[key] = 1; o.note = (o.note || '') + ' ' + t; } } return o; } finally { seasonOn = so; } }      // the sims use this season's cars, yours and the rivals'
  function pracRun0(w, run) {                          // one programme on one car
    const car = run.car || 1, P0 = PROGS[run.prog] || PROGS.setup, sk = engSkill(), out = { car, prog: run.prog, u: P0.u };
    if (car === 2) w.used2 = (w.used2 || 0) + P0.u; else w.used += P0.u;
    if (run.prog === 'setup') {
      const st = car === 2 ? w.setup2 : w.setup, id = run.area || 'aero', e0 = Math.abs(w.ideal[id] - st[id]);
      const g = clamp(0.24 + 0.06 * sk, 0.1, 0.85) * (0.65 + Math.random() * 0.7), wrong = Math.random() < clamp(0.32 - 0.045 * sk, 0.06, 0.38);
      st[id] = clamp(st[id] + (wrong ? -0.5 : 1) * (w.ideal[id] - st[id]) * g, 0, 1);
      const d = e0 - Math.abs(w.ideal[id] - st[id]); const r = stintTime(carSpec(car, lossOf(setupErr(w, car), car)), 60, run.tyre || 'M', 3);
      const nz = car === 2 ? (w.noise2 = {}) : (w.noise = {}); SETUP_AREAS.forEach(([a]) => { nz[a] = gauss() * 0.16 / sk; });
      return Object.assign(out, { area: id, best: +Math.min(...r.lt).toFixed(2), note: SETUP_AREAS.find((a) => a[0] === id)[1] + ': ' + (d > 0.1 ? 'much better balance.' : d > 0.03 ? 'slightly better.' : d > -0.03 ? 'no real change.' : d > -0.1 ? 'a bit worse, wrong direction.' : 'worse, the change was a mistake.') });
    }
    if (run.prog === 'quali') {
      const qf = Math.ceil(1.3 * 100 / ((TR && TR.def.lpt) || 6)), me = simLap(carSpec(car, lossOf(setupErr(w, car), car)), qf, 'S'), field = ROSTER.map((r) => simLap(r, qf * (1 + Math.random() * 0.15), 'S') * (1 + (Math.random() - 0.5) * 0.006));      // everyone on just over a lap of fuel
      const pos = field.filter((t) => t < me).length + 1; w.qsim = w.qsim || {}; w.qsim[car] = { t: me, pos };
      return Object.assign(out, { best: +me.toFixed(2), note: 'One-lap pace on softs with light fuel: about P' + pos + ' of ' + (ROSTER.length + 2) + ' on this form. Rivals\' fuel loads are a guess.' });
    }
    if (run.prog === 'race') {
      const ty = run.tyre || 'M', r = stintTime(carSpec(car, lossOf(setupErr(w, car), car)), 70, ty, 5), L = r.lt.length || 1, avg = r.lt.slice(1).reduce((t, x) => t + x, 0) / Math.max(1, L - 1) || r.lt[0];
      if (!w.rivalRace) { const qs = ROSTER.map((x) => stintTime(Object.assign({}, x), 70, 'M', 5)); w.rivalRace = qs.map((q) => q.lt.slice(1).reduce((t, v) => t + v, 0) / Math.max(1, q.lt.length - 1) || q.lt[0]); const ix = w.rivalRace.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]); w.rivalLt = { best: qs[ix[0][1]].lt.slice(1), mid: qs[ix[Math.floor(ix.length / 2)][1]].lt.slice(1) };
        const rw = qs.map((q) => (q.wl[q.wl.length - 1] || 0) / Math.max(1, q.wl.length)).sort((a, b) => a - b)[Math.floor(qs.length / 2)], lifeM = TR && TR.def.life && TR.def.life.M;
        w.wearCal = lifeM && rw > 0.005 ? clamp(0.6 / lifeM / rw, 0.7, 6) : 1; }      // a lone car on an empty track wears its tyres more gently than in the race: scale to the race-measured tyre life      // the rivals' long-run pace, measured the same way
      const wpl = r.wl[L - 1] / L * (w.wearCal || 1), fpl = (70 - r.fuel) / L, t = w.tyre[ty] || (w.tyre[ty] = { n: 0, wpl: 0, best: 1e9 }); t.wpl = (t.wpl * t.n + wpl) / (t.n + 1); t.n++; t.best = Math.min(t.best, Math.min(...r.lt)); t.fpl = fpl; t.avg = avg; t.lt = r.lt.slice(1).map((x) => +x.toFixed(2)); t.car = car;
      const pos = w.rivalRace.filter((x) => x < avg).length + 1;
      return Object.assign(out, { tyre: ty, best: +Math.min(...r.lt).toFixed(2), note: COMP[ty].name + ' long run: ' + L + ' laps averaging ' + avg.toFixed(2) + ' s, ' + (wpl * 100).toFixed(0) + '% wear and ' + fpl.toFixed(0) + '% fuel a lap, the cliff after about ' + (0.6 / Math.max(0.01, wpl)).toFixed(1) + ' laps. Race pace about P' + pos + '.' });
    }
    if (run.prog === 'pits') { w.drill = Math.min(2, (w.drill || 0) + 1); return Object.assign(out, { note: 'Pit-stop drills: stops about ' + 5 * w.drill + '% quicker this weekend.' }); }
    if (run.prog === 'starts') { w.starts[car] = Math.min(2, (w.starts[car] || 0) + 1); return Object.assign(out, { note: 'Start practice: ' + (drvOfCar(car).name || 'the driver') + ' reacts about ' + 20 * w.starts[car] + '% quicker to the lights.' }); }
    if (run.prog === 'parts') {
      const np = (season && season.newParts) || [], k = season && season.corr; if (!np.length) return Object.assign(out, { note: 'Nothing new on the car to test.' });
      const lines = np.map((id) => { w.tested[id] = true; const nm = PARTS.find((x) => x.id === id).name.toLowerCase();
        if (k && k.part === id) { const first = !k.known; k.known = true; if (first) k.races = Math.max(1, k.races - 1); return 'The new ' + nm + ' does not match the simulator: ' + (k.lost >= 1 ? 'it is slower than the old one. Run the old spec until it is fixed (Garage, Development).' : 'it gives only about ' + Math.round((1 - k.lost) * 100) + '% of its gain.') + (first ? ' Finding it now speeds up the fix.' : ''); }
        return 'The new ' + nm + ' works as the simulator said.'; });
      saveSeason(); return Object.assign(out, { note: lines.join(' ') });
    }
    return out;
  }
  function pracBaseline(w) { if (w.base == null) { const base = stintTime(carSpec(1, lossOf(setupErr(w, 1), 1)), 60, 'M', 3); w.base = Math.min(...base.lt); } }
  function recommendPlan(w, car) {                     // what the engineers would run on each car: car 1 sorts the balance and tries a qualifying run, car 2 does the long run
    const left = PRAC_TIME - usedOf(w, car), st = car === 2 ? w.setup2 : w.setup, nz = (car === 2 ? w.noise2 : w.noise) || {}; if (left <= 0) return [];
    const est = (a) => clamp(1 - (Math.abs(w.ideal[a] - st[a]) + (nz[a] || 0)) / 0.6, 0, 1), map = { aero: 'aero', tyres: 'susp', engine: 'gear', fuel: 'gear', crew: 'brake', chassis: 'susp' };
    const pri = ((TR && TR.def.hint) || []).map((h) => map[h]).filter(Boolean), order = Array.from(new Set(pri.concat(['aero', 'susp', 'gear', 'brake']))).sort((x, y) => est(x) - est(y));
    const t0 = startTyre === 'W' || startTyre === 'I' ? 'M' : startTyre, other = t0 === 'H' ? 'M' : 'H', plan = [], room = () => PRAC_TIME - usedOf(w, car) - plan.reduce((t, r) => t + PROGS[r.prog].u, 0);
    const newParts = gameMode === 'season' && season && (season.newParts || []).some((id) => !w.tested[id]);
    if (car === 1 && gameMode !== 'season') { if (room() >= 2) plan.push({ car, prog: 'setup', area: order[0], tyre: t0 }); if (room() >= 3) plan.push({ car, prog: 'race', tyre: t0 }); if (room() >= 1) plan.push({ car, prog: 'quali' }); }      // one car: it does the long run too
    else if (car === 1) { if (newParts && room() >= 1) plan.push({ car, prog: 'parts' }); if (room() >= 2) plan.push({ car, prog: 'setup', area: order[0], tyre: t0 }); if (room() >= 2) plan.push({ car, prog: 'setup', area: order[1], tyre: t0 }); if (room() >= 1) plan.push({ car, prog: 'quali' }); if (room() >= 1) plan.push({ car, prog: 'starts' }); }
    else { if (room() >= 3) plan.push({ car, prog: 'race', tyre: w.tyre[t0] ? other : t0 }); if (room() >= 2) plan.push({ car, prog: 'setup', area: order[0], tyre: t0 }); if (room() >= 1 && (w.drill || 0) < 2) plan.push({ car, prog: 'pits' }); }
    return plan;
  }
  function autoPractice() { const w = getWk(); if (w.used > 0 || w.used2 > 0) return; pracBaseline(w); [1, 2].forEach((car) => recommendPlan(w, car).forEach((r) => { if (usedOf(w, car) + PROGS[r.prog].u <= PRAC_TIME) w.runs.push(pracRun(w, r)); })); }
  function longRunHtml(w) {       // the long-run chart: lap times on each compound as the tyres wear, against the rivals, then where each set falls off
    const td = Object.entries(w.tyre).filter(([, v]) => v.lt && v.lt.length); if (!td.length) return '';
    const sW = OVT.sW, wg0 = wearGrip(0.05), series = td.map(([k, v]) => { const base = Math.min(...v.lt), burn = v.fpl || 13, nMax = Math.max(v.lt.length + 1, Math.ceil(0.6 / Math.max(0.01, v.wpl) * 1.35));
      const proj = []; for (let n = v.lt.length + 1; n <= nMax; n++) { const wr = v.wpl * (n + 1), g = wearGrip(wr); proj.push(base - OVT.sF * burn * (n - v.lt.length) * 0.5 + base * Math.max(0, wg0 - g) / g * sW + Math.max(0, v.lt[v.lt.length - 1] - base)); }
      return { k, lt: v.lt, proj, cliff: 0.6 / Math.max(0.01, v.wpl) }; });
    const riv = w.rivalLt || null, all = series.flatMap((x) => x.lt.concat(x.proj)).concat(riv ? riv.best.concat(riv.mid) : []), lo = Math.min(...all) - 0.2, hi = Math.min(Math.max(...all), lo + 6) + 0.2, nMax = Math.max(...series.map((x) => x.lt.length + x.proj.length), riv ? riv.mid.length : 0);
    const W = 320, H = 150, L = 34, B = 18, X = (n) => L + (n - 1) / Math.max(1, nMax - 1) * (W - L - 8), Y = (t) => 6 + (Math.min(t, hi) - lo) / (hi - lo) * (H - B - 6), path = (pts) => pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(' ');
    let g = '';
    for (let t = Math.ceil(lo); t <= hi; t++) g += '<line x1="' + L + '" x2="' + (W - 8) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '" stroke="rgba(255,255,255,.07)"/><text x="' + (L - 4) + '" y="' + (Y(t) + 3.5).toFixed(1) + '" fill="var(--dim)" font-size="9.5" text-anchor="end">' + t + '</text>';
    for (let n = 1; n <= nMax; n++) if (n === 1 || n % 2 === 0) g += '<text x="' + X(n).toFixed(1) + '" y="' + (H - 4) + '" fill="var(--dim)" font-size="9.5" text-anchor="' + (n === 1 ? 'start' : 'middle') + '">' + (n === 1 ? 'lap 1' : n) + '</text>';
    if (riv) { g += '<path d="' + path(riv.mid.map((t, i) => [i + 1, t])) + '" fill="none" stroke="rgba(233,237,242,.35)" stroke-width="1.5" stroke-dasharray="2 3"/>'; g += '<path d="' + path(riv.best.map((t, i) => [i + 1, t])) + '" fill="none" stroke="rgba(233,237,242,.6)" stroke-width="1.5"/>'; }
    series.forEach((s) => { const c = COMP[s.k].col, m = s.lt.map((t, i) => [i + 1, t]); g += '<path d="' + path(m) + '" fill="none" stroke="' + c + '" stroke-width="2.2"/>' + m.map((p) => '<circle cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="2.4" fill="' + c + '"/>').join('');
      if (s.proj.length) g += '<path d="' + path([m[m.length - 1]].concat(s.proj.map((t, i) => [s.lt.length + 1 + i, t]))) + '" fill="none" stroke="' + c + '" stroke-width="1.6" stroke-dasharray="4 3" opacity=".8"/>';
      if (s.cliff + 1 <= nMax) g += '<line x1="' + X(s.cliff).toFixed(1) + '" x2="' + X(s.cliff).toFixed(1) + '" y1="6" y2="' + (H - B) + '" stroke="' + c + '" stroke-opacity=".35" stroke-dasharray="1 3"/>'; });
    const key = series.map((s) => '<span style="white-space:nowrap"><b style="color:' + COMP[s.k].col + '">━</b> ' + COMP[s.k].name + ' (cliff ~' + s.cliff.toFixed(1) + ' laps)</span>').join(' ') + (riv ? ' <span style="white-space:nowrap"><b style="color:rgba(233,237,242,.6)">━</b> quickest rival</span> <span style="white-space:nowrap"><b style="color:rgba(233,237,242,.4)">┅</b> midfield</span>' : '');
    return '<div class="lab" style="margin-top:8px">Long runs · lap time as the tyres wear</div><svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block" role="img" aria-label="Long-run lap times">' + g + '</svg><div style="font-size:11.5px;display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:2px">' + key + '</div><div class="dim" style="font-size:11.5px;margin-top:2px">Solid: measured laps. Dashed: where each set goes from here, falling away past the cliff. Rivals on mediums.</div>' + pracPlanHtml(w);
  }
  function pracPlanHtml(w) {       // a race plan from what practice measured: the pit wall's sums with your car's real tyre wear
    const t0 = 'SMH'.includes(startTyre) ? startTyre : 'M', d = w.tyre[t0]; if (!d || !TR) return '';
    const mock = { tyre: t0, D: 0, fuel: 100, wear: 0, used: new Set([t0]), style: 0, lapsDone: 2, wearRate: d.wpl, fuelRate: d.fpl, pitStops: 0 };
    let r = null; try { r = stratFrom(mock); } catch (e) {} if (!r || !r.plans.length) return '';
    const p = r.plans[0], alt = r.plans[1];
    return '<div class="wx" style="margin-top:6px"><b>Suggested race plan</b> from your ' + COMP[t0].name.toLowerCase() + ' long run: ' + p.seq.map((k, j) => '<b style="color:' + COMP[k].col + '">' + COMP[k].name + '</b> ' + p.lens[j]).join(' → ') + (p.n ? ' · box lap ' + p.ends.slice(0, -1).join(', ') : '') + (alt ? '<div class="dim" style="margin-top:2px">Next best: ' + (alt.n ? alt.n + ' stop' + (alt.n > 1 ? 's' : '') : 'no stop') + ', +' + (alt.t - p.t).toFixed(1) + ' s. Change the starting tyre in race setup to see its plan.</div>' : '') + '</div>';
  }
  function renderPractice() {
    const w = getWk(), sk = engSkill(), ran = w.runs.length > 0, cars2 = gameMode === 'season' ? [1, 2] : [1];
    if (!w.busy && !w.plan.length && !w.userCleared) cars2.forEach((car) => { w.plan.push(...recommendPlan(w, car)); });        // the recommended session is filled in for you
    const sel = (i, k, opts, cur) => '<select data-prac="' + k + '" data-i="' + i + '" style="background:var(--panel-2);color:var(--fg);border:1px solid var(--line);border-radius:6px;padding:7px;font:inherit;flex:1 1 110px;min-width:0">' + opts.map(([v, t]) => '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>';
    const staff = gameMode === 'season' && season ? 'head engineer ' + (season.head ? 'level ' + season.head.level : 'none') + ', wind tunnel ' + bLv('tunnel') : 'no team: quick race';
    let h = '<div class="lab" style="font-size:13px">Practice · ' + TR.def.name + '</div><p class="dim" style="margin:0">Each car has ' + PRAC_TIME + ' units of track time. Give each one a programme: setup work, a qualifying or race simulation, pit-stop or start practice, or a test of new parts. Both cars run at the same time.</p>' +
      '<div class="wx"><b>Engineering skill ' + sk.toFixed(1) + '</b> <span class="dim">(' + staff + '). Better engineers make setup changes more likely to help.</span></div>' + '<div style="margin-top:8px">' + wingBoxHtml() + '</div>';
    cars2.forEach((car) => {
      const pl = w.plan.map((r, i) => [r, i]).filter(([r]) => (r.car || 1) === car), planU = pl.reduce((t, [r]) => t + PROGS[r.prog].u, 0), used = usedOf(w, car), fz = drvFussy(car);
      const progs = Object.entries(PROGS).filter(([k]) => k !== 'parts' || (gameMode === 'season' && season && (season.newParts || []).length)).map(([k, v]) => [k, v.n + ' (' + v.u + ')']);
      h += '<div class="part" style="margin-top:8px"><div class="lab"><span>' + carName(car) + '</span><span>' + (used + planU) + ' of ' + PRAC_TIME + ' units</span></div><div class="dim" style="font-size:12px">Setup feel: ' + (fz > 0.66 ? 'demanding driver, needs a near-perfect car' : fz < 0.34 ? 'easy-going driver' : 'average') + '.</div>';
      h += pl.map(([r, i]) => '<div class="opts" style="gap:6px;align-items:center;margin:4px 0">' + sel(i, 'prog', progs, r.prog) + (r.prog === 'setup' ? sel(i, 'area', SETUP_AREAS.map(([a, n]) => [a, n]), r.area || 'aero') : r.prog === 'race' ? sel(i, 'tyre', [['S', 'Soft'], ['M', 'Medium'], ['H', 'Hard']], r.tyre || 'M') : '') + '<button class="opt" data-prac-del="' + i + '" style="flex:none;padding:6px 10px"' + (w.busy ? ' disabled' : '') + '>✕</button></div>').join('');
      h += '<div class="opts" style="margin:4px 0 0"><button class="opt" data-prac-add="' + car + '" style="flex:none"' + (used + planU + 1 > PRAC_TIME || w.busy ? ' disabled' : '') + '>+ Add</button><button class="opt" data-prac-rec="' + car + '" style="flex:none"' + (w.busy ? ' disabled' : '') + '>Recommended</button></div>';
      if (pl.length) h += '<div class="dim" style="font-size:12px;margin-top:4px">' + pl.map(([r]) => PROGS[r.prog].t).filter((x, i, a) => a.indexOf(x) === i).join(' · ') + '</div>';
      h += '</div>';
    });
    const anyPlan = w.plan.length > 0;
    h += '<div class="opts"><button class="go" id="pracGo" style="font-size:18px;padding:10px 16px"' + (!anyPlan || w.busy ? ' disabled' : '') + '>' + (w.busy ? 'Running…' : 'Run the session') + '</button></div>';
    if (ran) {
      h += '<div class="lab">Results</div><ul class="rep">' + w.runs.map((r) => '<li><b>' + (r.car === 2 ? 'Car 2' : 'Car 1') + ' · ' + PROGS[r.prog].n + '</b>' + (r.best ? ' · best ' + r.best.toFixed(2) + ' s' : '') + '<br><span class="dim">' + (r.note || '') + '</span></li>').join('') + '</ul>';
      cars2.forEach((car) => { const st = car === 2 ? w.setup2 : w.setup, nz = (car === 2 ? w.noise2 : w.noise) || {}, est = (a) => clamp(1 - (Math.abs(w.ideal[a] - st[a]) + (nz[a] || 0)) / 0.6, 0, 1), avg = SETUP_AREAS.reduce((t, [a]) => t + est(a), 0) / 4;
        h += '<div class="lab">' + (car === 2 ? 'Car 2' : 'Car 1') + ' setup <span style="text-transform:none;letter-spacing:0;font-weight:500">about ' + Math.round(avg * 100) + '% (±' + Math.round(0.16 / sk / 0.6 * 100) + ')</span></div>' + SETUP_AREAS.map(([a, n]) => '<div class="lab"><span>' + n + '</span><span>' + Math.round(est(a) * 100) + '%</span></div>' + bar(Math.round(est(a) * 10), 10)).join(''); });
      const td = Object.entries(w.tyre); if (td.length) h += '<div class="lab">Tyre data from long runs</div><table class="tbl"><thead><tr><td></td><td>Wear / lap</td><td>Laps to cliff</td><td>Fuel / lap</td><td>Avg lap</td></tr></thead><tbody>' + td.map(([k, v]) => '<tr><td><b style="color:' + COMP[k].col + '">' + COMP[k].name + '</b></td><td>' + (v.wpl * 100).toFixed(1) + '%</td><td>' + (0.6 / Math.max(0.005, v.wpl)).toFixed(1) + '</td><td>' + (v.fpl != null ? v.fpl.toFixed(0) + '%' : '-') + '</td><td>' + (v.avg ? v.avg.toFixed(2) + 's' : '-') + '</td></tr>').join('') + '</tbody></table>';
      try { h += longRunHtml(w); } catch (e) {}
      if (w.drill || w.starts[1] || w.starts[2]) h += '<div class="dim" style="margin-top:6px">This weekend: pit stops ' + 5 * (w.drill || 0) + '% quicker · start reactions car 1 ' + 20 * (w.starts[1] || 0) + '%, car 2 ' + 20 * (w.starts[2] || 0) + '% quicker.</div>';
    }
    const left1 = PRAC_TIME - w.used, left2 = PRAC_TIME - (w.used2 || 0);
    $('pracBox').innerHTML = h + '<p class="dim" style="margin:0">Track time left: car 1 ' + left1 + ', car 2 ' + left2 + ' unit' + (left2 === 1 ? '' : 's') + '.</p>';
  }
  $('pracBox').addEventListener('change', (e) => { const t = e.target; if (!t.dataset.prac) return; const w = getWk(), r = w.plan[+t.dataset.i]; if (r) { r[t.dataset.prac] = t.value; if (t.dataset.prac === 'prog') { const car = r.car || 1, others = w.plan.filter((x) => x !== r && (x.car || 1) === car).reduce((s, x) => s + PROGS[x.prog].u, 0); if (usedOf(w, car) + others + PROGS[r.prog].u > PRAC_TIME) { r.prog = 'quali'; } if (r.prog === 'setup' && !r.area) r.area = 'aero'; if (r.prog === 'race' && !r.tyre) r.tyre = 'M'; } renderPractice(); } });
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-wing]'); if (!b || state !== 'menu') return; const w = wkWing(getWk()); w.wing = +b.dataset.wing; syncMenu(); });      // the wing level, on race setup or practice
  $('pracBox').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const w = getWk();
    if (b.dataset.pracAdd) { const car = +b.dataset.pracAdd; w.plan.push({ car, prog: 'quali' }); renderPractice(); }
    else if (b.dataset.pracRec) { const car = +b.dataset.pracRec; w.plan = w.plan.filter((r) => (r.car || 1) !== car).concat(recommendPlan(w, car)); w.userCleared = false; renderPractice(); }
    else if (b.dataset.pracDel != null) { w.plan.splice(+b.dataset.pracDel, 1); if (!w.plan.length) w.userCleared = true; renderPractice(); }
    else if (b.id === 'pracGo') {
      w.busy = true; w.userCleared = false; renderPractice(); const todo = w.plan.slice(); w.plan = [];
      const step = () => { if (!todo.length) { w.busy = false; w.userCleared = true; renderPractice(); return; } const r = todo.shift(), car = r.car || 1; if (usedOf(w, car) + PROGS[r.prog].u <= PRAC_TIME) { pracBaseline(w); w.runs.push(pracRun(w, r)); } renderPractice(); setTimeout(step, 30); };
      setTimeout(step, 40);
    }
  });
  $('toPractice').addEventListener('click', () => { menuStep = 'practice'; syncMenu(); });
  $('backPrac').addEventListener('click', () => { menuStep = 'race'; raceView = 'set'; syncMenu(); });
  // ---------- Simulate a race: the same race, run at full speed with an automatic pit wall ----------
  let simIv = null;
  function simPilot() {                                // the strategy used while skipping: pit for tyres, fuel, rain and the two-compound rule
    const me = P; if (!me || state !== 'race' || me.finished || me.retired || me.callPit || me.pitting || me.mode !== 'track') return;
    const rem = LAPS - me.D / TOTAL, wet = me.wet || 0, used = me.used;
    const stint = (me.D - (me.lastPitD == null ? -1e9 : me.lastPitD)) / TOTAL;
    if (wetClass(me) !== (me.tyre === 'W' ? 'W' : me.tyre === 'I' ? 'I' : 'slick') && wetClass(me) !== 'slick' && (stint > 1.8 || (me.tyre !== 'I' && me.tyre !== 'W' && wet > 0.45)) && rem > 1.6) { me.nextTyre = wetClass(me); me.fuelTarget = clamp(Math.round(rem * (me.fuelRate || 13) * 1.2 + 8), 40, 100); me.callPit = true; return; }
    if ((me.tyre === 'W' || me.tyre === 'I') && wetClass(me) === 'slick' && me.wear > 0.1 && (stint > 1.8 || me.wear > 0.4)) { me.nextTyre = 'M'; me.fuelTarget = clamp(Math.round(rem * (me.fuelRate || 13) * 1.2 + 8), 40, 100); me.callPit = true; return; }
    if (window.__pilot === 'smart' && 'SMH'.includes(me.tyre) && rem > 1) {      // test only: a sharp strategist, to check good calls beat the autopilot. It follows the quickest plan and takes a cheap stop under the safety car
      const r = stratFrom(me); let pl = r && r.plans && r.plans[0];
      if (pl) { if (me._sTot == null) me._sTot = me.pitStops + pl.n; const want = Math.max(0, me._sTot - me.pitStops), k = r.plans.find((q) => q.n === want); if (k) pl = k; }      // the number of stops is decided once, like the rival pit walls; after that only the timing moves
      if (pl) {
        if (pl.n && ((ev.sc && ev.sc.active && me.wear > 0.3 && rem > 1.5) || me.D / TOTAL >= pl.ends[0] - 0.75)) { me.nextTyre = pl.seq[1]; me.fuelTarget = clamp(Math.ceil((pl.n === 1 ? rem - (pl.ends[0] - me.D / TOTAL) : pl.lens[1]) * r.burn * 1.12 + 6), 10, 100); me.callPit = true; return; }
        if (me.wear < 0.58 && me.fuel > (me.fuelRate || 12) * 1.2 + 2) return;
      }
    }
    if (rem > 0.8 && (me.wear > 0.52 || me.fuel < (me.fuelRate || 12) * 1.5 + 4 || (used.size < 2 && !hasWet(used) && rem < 4.5) || me.dmg > 0.5)) {
      me.nextTyre = me.tyre === 'H' ? 'M' : me.tyre === 'M' ? (used.has('H') ? 'S' : 'H') : 'M'; me.fuelTarget = clamp(Math.round(rem * (me.fuelRate || 13) * 1.2 + 8), 40, 100); me.callPit = true;
    }
  }
  function endSkip() { simFixed = 0; simSpeed = 1; syncSpeedBtn(); $('simOv').hidden = true; }
  function startSim() {
    if (!helpSeen) { helpSeen = true; try { localStorage.setItem('pitstopgp.help', '1'); } catch (e) {} }
    autoPractice(); startRaceNow(); simFixed = 1 / 60; simSpeed = 40; $('simOv').hidden = false; $('simTxt').textContent = 'Getting ready…'; $('simBar').style.width = '0';
    clearInterval(simIv);
    simIv = setInterval(() => {
      const qb = $('qualiBox'); if (qb && !qb.hidden) $('qGo').click();
      if (simFixed) simPilot();
      const lap = P ? clamp(Math.floor(P.D / TOTAL) + 1, 1, LAPS) : 1;
      if (simFixed) { $('simTxt').textContent = state === 'race' ? 'Lap ' + lap + ' of ' + LAPS : 'Qualifying…'; $('simBar').style.width = (state === 'race' && P ? clamp(P.D / TOTAL / LAPS * 100, 0, 100) : 0) + '%'; }
      if (!$('result').hidden) { endSkip(); clearInterval(simIv); }
    }, 120);
  }
  $('simBtn').addEventListener('click', startSim);
  $('simWatch').addEventListener('click', endSkip);
  // ---------- Team radio: the pit wall tells you what it sees ----------
  const RAD = { last: 0, wear: false, fuel: false, autoFuel: false, rule: false, rival: {}, behind: 0, drs: false }; let lastPitCall = null;
  function radio(msg, color) { if (performance.now() - RAD.last < 7000) return false; RAD.last = performance.now(); if (window.__rl) window.__rl.push(msg); toast('RADIO  ·  ' + msg, color || '#4cc9f0'); return true; }

  // ---------- Coaching tips for the first races ----------
  let coachSeen = {}, coachNow = null, coachAt = 0; try { coachSeen = JSON.parse(localStorage.getItem('pitstopgp.coach') || '{}') || {}; } catch (e) {}
  const coachSave = () => { try { localStorage.setItem('pitstopgp.coach', JSON.stringify(coachSeen)); } catch (e) {} };
  const COACH = [
    { id: 'start', t: 'Your car drives itself. You are the team principal: your job is the pit wall. The strategy card shows tyres, fuel, gaps, and where you would rejoin if you pitted.', when: () => raceT > 6 },
    { id: 'radar', t: 'Press X to open the weather radar. Rain changes everything: intermediates for a damp track, wets when it is properly wet.', when: () => eventsOn && ev.cells.length > 0 && raceT > 25 },
    { id: 'tyres', t: 'Your tyres are wearing. When the cliff is close, tap "Box this lap" (or press B). Choose tyres and fuel first.', when: (me) => me.wear > 0.28 && me.mode === 'track' },
    { id: 'rule', t: 'The rule: use two different tyre compounds in a race or take a 10 second penalty. Wet-weather tyres count too.', when: (me) => me.used.size < 2 && !hasWet(me.used) && me.D / TOTAL > 1.5 },
    { id: 'drs', t: 'DRS is open: within a second of the car ahead on the long straight you get extra speed to pass.', when: (me) => me.drs },
    { id: 'sc', t: 'Safety car: no overtaking and the field bunches up. A pit stop now costs far less time.', when: () => ev.sc && ev.sc.active && !ev.sc.vsc },
    { id: 'vsc', t: 'Virtual safety car: everyone slows to the same delta speed, so the gaps stay about the same and there is no overtaking. A stop costs about a third less than usual.', when: () => ev.sc && ev.sc.active && ev.sc.vsc },
    { id: 'stop', t: 'Back out on track. Fresh tyres are quickest after a lap of warming up. Check the strategy card for the next stop.', when: (me) => me.pitStops >= 1 && me.mode === 'track' }
  ];
  function coachTick(me) {
    const box = $('coach'); if (!box) return;
    if (true) { box.hidden = true; coachNow = null; return; }      // tips removed
    if (coachNow) { if (performance.now() - coachAt > 22000) coachDone(); return; }
    const t = COACH.find((x) => !coachSeen[x.id] && x.when(me)); if (!t) return;
    coachNow = t.id; coachAt = performance.now(); $('coachTxt').textContent = t.t; box.hidden = false;
  }
  function coachDone() { if (coachNow) { coachSeen[coachNow] = 1; coachSave(); } coachNow = null; $('coach').hidden = true; }
  $('coachOk').addEventListener('click', coachDone);
  $('coachOff').addEventListener('click', () => { coachDone(); SET.coach = false; savePrefs(); });
  function radioTick() {
    if (decideOn && (state === 'menu' || !P || qualiRun || state === 'done')) closeDecide();
    const me = P; if (!me || state !== 'race' || me.finished || qualiRun) { if ($('coach') && !$('coach').hidden && state !== 'race' && !String(state).startsWith('paused')) $('coach').hidden = true; return; }
    coachTick(me); decideTick(me);
    if (!me.planInit) { me.planInit = true; if (planOk(me.tyre)) me.plan = { seq: chosenPlan.seq.slice(), lens: chosenPlan.lens.slice(), next: 0 }; }
    for (const pc of [me, mateCar()]) {      // the plan you picked: preselect the next stint and tell the driver when it is time (car 2 just boxes)
      if (!pc || !pc.plan || !pc.plan.seq || pc.mode !== 'track' || pc.callPit || pc.forcePit || pc.finished) continue;
      const p = pc.plan; if (p.stops0 != null) while (p.next < p.seq.length - 1 && pc.pitStops - p.stops0 > p.next) p.next++;      // a stop made anyway counts
      const i = p.next, ends = p.ends || p.lens.reduce((a, x) => a.concat([(a.length ? a[a.length - 1] : 0) + x]), []);
      if (i < p.seq.length - 1 && pc.D / TOTAL >= ends[i] - 0.75) { const nt = p.seq[i + 1], rate = fuelPerLap(pc), fu = clamp(Math.ceil((p.lens[i + 1] * rate + 3) / 5) * 5, 10, 100); pc.nextTyre = nt; pc.fuelTarget = fu; p.next++;
        if (pc === me) radio('Plan: box this lap for ' + COMP[nt].name.toLowerCase() + 's, fuel to ' + fu + '%. Tap Box to stick to it', '#3ddc97');
        else { pc.userTyre = pc.userFuel = true; pc.forcePit = true; feedAdd('Car 2 boxes as planned: ' + COMP[nt].name.toLowerCase() + 's, fuel to ' + fu + '%', 'ps', true); } }
    }
    if (raceT < 12) for (const c of cars) {             // start incidents: a stalled car on the grid, a jump start
      if (c.stallT && !c.stallSaid && raceT > 0.5) { c.stallSaid = true; tevent('mistake', 'stalled on the grid', c); if (c === me) { radio('We stalled! Wait for the restart, the field is going past', '#ef476f'); toast('STALLED ON THE GRID', '#ef476f'); } }
      if (c.jump && !c.jumpSaid && raceT > 3) { c.jumpSaid = true; penalize(c, 5, 'jump start'); if (c === me) { radio('Jump start: the stewards gave us 5 seconds', '#ef476f'); toast('JUMP START  ·  +5 s penalty', '#ef476f'); } }
    }
    if (GPEN && !GPEN.said && raceT > 1) { GPEN.said = true; feedAdd('Grid penalty: ' + GPEN.name + ' starts ' + (GPEN.places >= 99 ? 'from the back' : GPEN.places + ' places down') + ' after ' + GPEN.why, 'err', false); }
    if (raceT > 4 && raceT < 30 && !DEC.seen.story) { DEC.seen.story = 1; const r = rivalOf(); if (r && r.g >= 0.3) feedAdd('Grudge match: ' + r.name + ' has not forgotten ' + (r.last || 'the last race') + (r.inc > 1 ? ' (' + r.inc + ' clashes this season)' : ''), 'err', true); }
    if (me.wear > 0.45 && !RAD.wear && me.mode === 'track') { RAD.wear = true; radio('tyres are starting to go, the box window is open', '#ffb703'); }
    if (me.wear < 0.1) RAD.wear = false;
    const rate = me.fuelRate || 100 / (TR.def.lpt || 6), left = LAPS - me.D / TOTAL;
    if (!RAD.fuel && me.fuel < rate * 2 && left > 2.2 && me.mode === 'track') { RAD.fuel = true; radio('fuel for about ' + (me.fuel / rate).toFixed(1) + ' laps, you will have to stop', '#ffb703'); }
    if (me.fuel > rate * 3) RAD.fuel = false;
    if (!RAD.autoFuel && me.mode === 'track' && !me.callPit && !me.pitting && me.fuel < rate * 0.9 && left > me.fuel / rate + 0.1 && left > 0.6) {      // about to run dry: the pit wall calls the car in rather than let it stop on track
      RAD.autoFuel = true; me.callPit = true; me.fuelTarget = clamp(Math.ceil((left * rate + 3) / 5) * 5, 10, 100);
      if (me.used.size < 2 && !hasWet(me.used) && me.nextTyre === me.tyre) me.nextTyre = me.tyre === 'M' ? 'H' : 'M';
      radio('Fuel critical: we are boxing you this lap so we do not run dry. Tap Box to cancel', '#ef476f'); toast('FUEL CRITICAL  ·  BOXING THIS LAP', '#ef476f');
    }
    if (me.fuel > rate * 3) RAD.autoFuel = false;
    if (!RAD.rule && me.used.size < 2 && !hasWet(me.used) && left < 3.2 && left > 1.2 && me.mode === 'track' && !me.callPit) { RAD.rule = true; radio('We still need to use a second tyre compound. Box in the next ' + Math.floor(left - 0.2) + ' laps or take a 10 s penalty', '#ef476f'); }
    if ('SMH'.includes(me.tyre) && !me.cliffWarned && me.mode === 'track' && me.wear > 0.3) {      // a lap's warning before this set really goes off: the driver feels it before the numbers show it
      const lw = me.wearEMA != null ? me.wearEMA * (me.last || TOTAL / 215) : 0.6 / (((TR.def.life || {})[me.tyre]) || 6), ew = me.wear + (me.cliffOff || 0);
      if (ew > 0.6 - 1.1 * lw && radio(ew >= 0.6 ? 'The rears have gone. We are losing a lot of time: box when you can' : 'Rears are starting to go off. About a lap left in these', '#ef476f')) me.cliffWarned = true;
    }
    const ord = order(), i = ord.indexOf(me), ahead = ord[i - 1], behind = ord[i + 1];
    if ((me.grain || 0) > 0.35 && !RAD.grain && me.mode === 'track') { if (radio('Your tyres are graining. Ease off for a lap and they will clean up', '#c77dff')) RAD.grain = true; } else if ((me.grain || 0) < 0.05) RAD.grain = false;
    if (me.temp > TEMP[me.tyre].hi + 0.04 && me.mode === 'track' && performance.now() - (RAD.hot || 0) > 45000) { if (radio((me.dirty || 0) > 0.3 ? 'Tyres overheating in the dirty air. Drop back a little or make the move' : 'Tyres are overheating. Manage them', '#ef476f')) RAD.hot = performance.now(); }
    if (behind && (me.D - behind.D) / 220 < 0.5 && me.mode === 'track' && performance.now() - RAD.behind > 30000) { RAD.behind = performance.now(); radio(behind.name + ' is right behind you' + (me.order === 'defend' ? '' : ', consider Defend (C)'), '#ef476f'); }
    if ((me.tyre === 'W' || me.tyre === 'I') && wetClass(me) === 'slick' && me.wear > 0.25 && me.mode === 'track' && !RAD.dry2) { RAD.dry2 = true; radio('Track is drying and the wet-weather tyres are wearing fast. Consider slicks.', '#4895ef'); } else if (me.tyre !== 'W') RAD.dry2 = false;
    {                                                 // weather calls: rain on its way, and the track changing under you
      const ri = radarInfo(), cur = me.tyre === 'W' ? 'W' : me.tyre === 'I' ? 'I' : 'slick', want = wetClass(me);
      if (eventsOn && ri.eta != null && ri.eta < 45 && !ri.raining && cur === 'slick' && me.mode === 'track' && !RAD.rain) { if (radio('rain reaching the circuit in about ' + Math.round(ri.eta) + ' s. Intermediates for the first damp, wets if it turns heavy', '#4895ef')) RAD.rain = true; }
      if (!ev.cells.length || (ri.eta == null && !ri.raining)) RAD.rain = false;
      if (want !== cur && want !== 'slick' && me.mode === 'track') { if (!RAD['wc_' + want]) { if (radio(want === 'I' ? 'the track is damp: intermediates are the call (key 5, then box)' : 'it is properly wet now: wets are the call (key 4, then box)', '#4895ef')) RAD['wc_' + want] = true; } } else { RAD.wc_I = false; RAD.wc_W = false; }
    }
    if (me.drs && !RAD.drs) { RAD.drs = true; radio('DRS open, go get ' + (ahead ? ahead.name : 'them'), '#3ddc97'); } else if (!me.drs) RAD.drs = false;
  }
  // ---------- Decision moments: the race pauses and asks you for the big calls ----------
  var decideOn = null, DEC = { seen: {}, stuckT: 0, stuckOn: null, rainAuto: false, rainN: 0 };      // var: resetRace can run before this line
  function openDecide(id, title, text, opts) {        // opts: [label, hint, action]; the last one is the "do nothing" choice
    if (decideOn || !SET.decide || !autoMode || simFixed || (navigator.webdriver && !window.__decide)) return false;     // automated test runs never stop for a decision unless they ask to
    DEC.seen[id] = 1; decideOn = { id, opts, at: raceT }; $('dTitle').textContent = title; $('dTxt').textContent = text;
    $('dOpts').innerHTML = opts.map((o, i) => '<button class="opt' + (i === 0 ? ' first' : '') + '" data-di="' + i + '"><b>' + o[0] + '</b><span>' + o[1] + '</span></button>').join('');
    $('decide').hidden = false; if (window.__dl) window.__dl.push(id); return true;
  }
  function closeDecide(i) {
    const d = decideOn; decideOn = null; $('decide').hidden = true; last = performance.now();
    if (d && i != null && d.opts[i]) { try { d.opts[i][2](); } catch (e) { reportErr('decision', e); } if (P && P.decisions) P.decisions.push({ id: d.id, pick: d.opts[i][0], lap: Math.floor(P.D / TOTAL) + 1 }); }
  }
  $('dOpts').addEventListener('click', (e) => { const b = e.target.closest('button[data-di]'); if (b) closeDecide(+b.dataset.di); });
  addEventListener('keydown', (e) => { if (decideOn && e.code === 'Escape') { e.preventDefault(); closeDecide(decideOn.opts.length - 1); } }, true);
  const stratCall = (me) => { const wc = wetClass(me); me.nextTyre = wc !== 'slick' ? wc : pickTyre(me); me.fuelTarget = aiFuelTarget(me); me.callPit = true; };
  const TYN = { S: 'softs', M: 'mediums', H: 'hards', I: 'intermediates', W: 'wets' };
  function decideTick(me) {
    if (!me.decisions) me.decisions = [];
    const left = LAPS - me.D / TOTAL, onTrack = me.mode === 'track' && !me.pitting;
    // you chose "box when the rain arrives": the wall calls it the moment the track needs it
    if (DEC.rainAuto && onTrack && !me.callPit) { const w = wetClass(me); if (w !== 'slick' && w !== (me.tyre === 'W' || me.tyre === 'I' ? me.tyre : 'slick')) { DEC.rainAuto = false; me.nextTyre = w; me.fuelTarget = aiFuelTarget(me); me.callPit = true; RAD.last = 0; radio('Rain is here. Box, box: ' + TYN[w] + ' are ready', '#4895ef'); } }
    if (decideOn || !onTrack || me.callPit || left < 1.3 || raceT < 20) return;
    const ord = order(), i = ord.indexOf(me), ah = ord[i - 1], bh = ord[i + 1], sp = Math.max(150, Math.hypot(me.vx, me.vy));
    // 1. Safety car: a cheap stop, or keep track position
    if (ev.sc && ev.sc.active && left > 2 && !DEC.seen['sc' + (ev.sc.vsc ? 'v' : '') + ev.sc.at]) {
      const fresh = me.wear < 0.15, need2 = me.used.size < 2 && !hasWet(me.used), vs = ev.sc.vsc;
      openDecide('sc' + (vs ? 'v' : '') + ev.sc.at, vs ? 'Virtual safety car' : 'Safety car', (vs ? 'Everyone is slowed to the same delta, so a stop now costs about a third less time than under green, and the gaps stay the same. ' : 'The field is bunched up behind the safety car, so a stop now costs far less time than under green. ') + (fresh ? 'Your tyres are still fresh, though' : 'Your tyres are ' + Math.round(me.wear * 100) + '% worn') + (need2 ? ', and you still have to use a second compound.' : '.'), [
        ['Box this lap', 'The strategist picks tyres and fuel. You lose fewer places than in a normal stop', () => { stratCall(me); radio('Box this lap under the ' + (ev.sc && ev.sc.vsc ? 'VSC' : 'safety car'), '#3ddc97'); }],
        ['Stay out', 'Keep track position. Cars that stop will be on fresher tyres at the restart', () => {}]]);
      return;
    }
    // 2. Rain on the way while you are on slicks
    const ri = radarInfo(), cur = me.tyre === 'W' || me.tyre === 'I' ? me.tyre : 'slick';
    if (!ev.cells.length && DEC.seen['rain' + DEC.rainN]) DEC.rainN++;      // the shower has gone: the next one gets its own call
    if (eventsOn && cur === 'slick' && ri.eta != null && ri.eta < 32 && !ri.raining && left > 1.6 && !DEC.seen['rain' + (DEC.rainN || 0)]) {
      openDecide('rain' + DEC.rainN, 'Rain is coming', 'The radar shows rain reaching the circuit in about ' + Math.round(ri.eta) + ' s. Slicks lose a lot of grip on a damp track; intermediates are slow while it is still dry.', [
        ['Box when it arrives', 'The wall calls you in for the right tyres as soon as the track needs them', () => { DEC.rainAuto = true; }],
        ['Box now for intermediates', 'In early: you lose time until the rain hits, then gain while others pit', () => { me.nextTyre = 'I'; me.fuelTarget = aiFuelTarget(me); me.callPit = true; }],
        ['Stay out on slicks', 'Gamble that the shower is light or misses most of the lap', () => {}]]);
      return;
    }
    // 4. Stuck behind someone: try the undercut
    if (ah && ah.mode === 'track' && (ah.D - me.D) / sp < 1.3) { if (DEC.stuckOn !== ah) { DEC.stuckOn = ah; DEC.stuckT = 0; } DEC.stuckT += 1 / 60; } else { DEC.stuckOn = null; DEC.stuckT = 0; }
    const ukey = 'uc' + (ah && ah.name) + me.pitStops;
    if (ah && DEC.stuckT > 30 && me.wear > 0.32 && left > 3 && !DEC.seen[ukey] && (ah.wear || 0) > 0.2) {
      openDecide(ukey, 'Stuck behind ' + ah.name, 'You have been within about a second of ' + ah.name + ' for a while without getting past. Pit first and the fresh tyres could put you ahead when they stop.', [
        ['Try the undercut', 'Box this lap. The strategist picks tyres and fuel', () => stratCall(me)],
        ['Attack', 'Race orders: Attack. Pass sooner and dive for gaps, harder on the tyres', () => setOrder('attack')],
        ['Stay patient', 'Keep following and wait', () => {}]]);
    }
  }

  // ---------- Where your places went: every swap with your car, and what caused it ----------
  var SW = { prev: null, t: 0, cnt: null, cyc: null, out: null };
  function swapReset() { SW.prev = null; SW.t = 0; SW.cnt = { track: 0, mine: 0, theirs: 0, sc: 0, ret: 0, up: 0, down: 0 }; SW.cyc = {}; SW.out = []; SW.lp = {}; }
  function swapTick() {
    const me = P; if (state !== 'race' || qualiRun || !me || me.finished || raceT < 12 || raceT - SW.t < 0.25 || cars.length < 2) return; SW.t = raceT;
    if (!SW.cnt) swapReset();
    for (const c of cars) if (c.pitting || c.mode !== 'track') SW.lp[c.name] = raceT;
    const recent = (c) => raceT - (SW.lp[c.name] ?? -99) < 3, scOn = ev.sc && (ev.sc.active || (ev.sc.done && raceT - (ev.sc.endT || 0) < 20));
    const ahead = {}; for (const o of cars) if (o !== me) ahead[o.name] = o.finished || (!o.retired && o.D > me.D);
    if (SW.prev) for (const o of cars) {
      if (o === me) continue; const was = SW.prev[o.name], now = ahead[o.name]; if (was === undefined || was === now) continue;
      const d = was && !now ? 1 : -1, myPit = recent(me), thPit = recent(o);
      const k = o.retired ? 'ret' : (myPit || thPit) && scOn ? 'sc' : myPit ? 'mine' : thPit ? 'theirs' : 'track';
      SW.cnt[k] += d; if (k === 'track') SW.cnt[d > 0 ? 'up' : 'down']++;
    }
    SW.prev = ahead;
    // pit cycles against the cars around you: who came out ahead once both had stopped
    for (const o of cars) {
      if (o === me || o.retired) continue; let cy = SW.cyc[o.name];
      const near = Math.abs(o.D - me.D) < 1500, startPit = (me.pitting || o.pitting);
      if (!cy && near && startPit) SW.cyc[o.name] = cy = { before: ahead[o.name], m0: me.pitStops - (me.pitting ? 1 : 0), o0: o.pitStops - (o.pitting ? 1 : 0), t0: raceT, by: me.pitting ? 'you' : o.name };
      if (!cy) continue;
      if (raceT - cy.t0 > 1.6 * (TR.def.lapT || 60)) { delete SW.cyc[o.name]; continue; }      // only one of you stopped: not a pit cycle
      if (me.pitStops > cy.m0 && o.pitStops > cy.o0 && !recent(me) && !recent(o)) { const after = ahead[o.name]; if (after !== cy.before) SW.out.push({ name: o.name, won: !after, first: cy.by, lap: Math.max(1, me.lapsDone), gap: Math.abs(o.D - me.D) / (TOTAL / ((me.last && isFinite(me.last)) ? me.last : (TR.def.lapT || 60))) }); delete SW.cyc[o.name]; }
    }
  }

  // ---------- TV director camera and overtake replays ----------
  var REC = { f: [], lastT: -1 }, CLIPS = { list: [], pend: [], mine: null }, TV = { on: false, id: null, since: 0, cap: '', chk: 0 }, RPL = null;
  const camFocus = () => RPL ? cars[RPL.clip.wi] : TV.on && TV.id && state === 'race' ? cars.find((c) => c.name === TV.id) : null;
  function toggleTv() { TV.on = !TV.on; TV.id = null; TV.cap = ''; camSnap = true; $('tvBtn').setAttribute('aria-pressed', String(TV.on)); $('tvBtn').textContent = TV.on ? 'TV camera: on' : 'TV camera'; toast(TV.on ? 'TV camera: following the best battle  ·  V to go back to your car' : 'Camera back on your car', '#4cc9f0'); }
  $('tvBtn').addEventListener('click', () => { toggleTv(); $('tvBtn').blur(); });
  $('replayBtn').addEventListener('click', () => { playClip(CLIPS.mine); $('replayBtn').blur(); });
  function recTick() {                                  // a rolling 10 s recording of every car, about 15 frames a second of race time
    if (state !== 'race' || qualiRun || simFixed || cars.length < 2) return;
    if (raceT - REC.lastT >= 1 / 15) { REC.lastT = raceT; REC.f.push({ t: raceT, p: cars.map((c) => [c.x, c.y, c.a, c.vx, c.vy]) }); while (REC.f.length && raceT - REC.f[0].t > 10) REC.f.shift(); }
    for (let i = CLIPS.pend.length - 1; i >= 0; i--) { const cl = CLIPS.pend[i]; if (raceT >= cl.end) { CLIPS.pend.splice(i, 1); cl.frames = REC.f.filter((f) => f.t >= cl.start && f.t <= cl.end); if (cl.frames.length > 20) keepClip(cl); } }
  }
  function clipMark(w, l, how) {                       // a pass worth a replay: yours, at the front, or a proper move
    if (state !== 'race' || qualiRun || simFixed || raceT < 3) return;
    const ord = order(), pos = ord.indexOf(w) + 1, mine = w.player || l.player;
    const score = (mine ? 3 : 0) + (pos <= 3 ? 2 : pos <= 6 ? 1 : 0) + (how === 'dive' || how === 'switchback' || how === 'mistake' || how === 'surprise' || how === 'exit' ? 1.5 : how === 'racing' ? 1 : 0) + grudge(w, l) * 2;
    if (!mine && score < 2) return;
    const lap = Math.max(1, Math.floor(w.D / TOTAL) + 1), HW = { DRS: 'with DRS', dive: 'down the inside', mistake: 'after a mistake', switchback: 'on the switchback', tyres: 'on fresher tyres', slipstream: 'in the tow', racing: 'wheel to wheel', exit: 'with a better exit', surprise: 'with a surprise lunge', patient: 'after biding their time' };
    CLIPS.pend.push({ start: raceT - 6, end: raceT + 2.5, at: raceT, wi: cars.indexOf(w), title: (w.player ? 'You pass ' : w.name + ' passes ') + (l.player ? 'you' : l.name) + ' ' + (HW[how] || '') + ' · lap ' + lap, score, mine });
  }
  function keepClip(cl) {
    if (CLIPS.list.some((o) => o.title === cl.title && Math.abs(o.at - cl.at) < 15)) return;      // the same move logged twice (a swap and swap back)
    CLIPS.list.push(cl); CLIPS.list.sort((a, b) => b.score - a.score || a.at - b.at); if (CLIPS.list.length > 6) CLIPS.list.length = 6;
    if (cl.mine) { CLIPS.mine = cl; $('replayBtn').hidden = false; }
  }
  function playClip(cl) {
    if (!cl || !cl.frames || RPL || decideOn || (state !== 'race' && !String(state).startsWith('paused'))) return;
    const save = cars.map((c) => [c.x, c.y, c.a, c.vx, c.vy]);
    RPL = { clip: cl, t: cl.frames[0].t, save, last: performance.now(), res: !$('result').hidden }; $('result').hidden = true; camSnap = true;
  }
  function replayTick(dt) {
    const cl = RPL.clip, F = cl.frames, slow = Math.abs(RPL.t - cl.at) < 1.2 ? 0.45 : 1;      // slow motion around the moment of the pass
    RPL.t += dt * slow; if (RPL.t >= F[F.length - 1].t) { endReplay(); return; }
    let i = 0; while (i < F.length - 2 && F[i + 1].t < RPL.t) i++;
    const a = F[i], b = F[i + 1], u = clamp((RPL.t - a.t) / Math.max(1e-6, b.t - a.t), 0, 1);
    cars.forEach((c, k) => { const p = a.p[k], q = b.p[k]; if (!p || !q) return; c.x = p[0] + (q[0] - p[0]) * u; c.y = p[1] + (q[1] - p[1]) * u; c.a = p[2] + wrapPi(q[2] - p[2]) * u; c.vx = p[3]; c.vy = p[4]; });
  }
  function endReplay(silent) {
    const r = RPL; if (!r) return; RPL = null;
    cars.forEach((c, k) => { const s0 = r.save[k]; if (s0) { c.x = s0[0]; c.y = s0[1]; c.a = s0[2]; c.vx = s0[3]; c.vy = s0[4]; } });
    camSnap = true; last = performance.now(); if (r.res && !silent) $('result').hidden = false;
  }
  addEventListener('keydown', (e) => { if (RPL && (e.code === 'Escape' || e.code === 'Space')) { e.preventDefault(); e.stopPropagation(); endReplay(); } }, true);
  function tvTick() {                                   // the director: the closest fight near the front, held for a few seconds before cutting away
    if (!TV.on || state !== 'race' || raceT - TV.chk < 1) return; TV.chk = raceT;
    const ord = order().filter((c) => !c.finished && !c.retired && c.mode === 'track'); let best = null, bs = 0;
    for (let i = 1; i < ord.length; i++) {
      const a = ord[i - 1], b = ord[i], gap = (a.D - b.D) / Math.max(150, Math.hypot(b.vx, b.vy)); if (gap > 1.2) continue;
      const sc = (1 / (gap + 0.25)) * (1.6 - i / ord.length) + (b.passId === a.name ? 3 : 0) + grudge(a, b) * 2 + (a.player || b.player ? 0.5 : 0);
      if (sc > bs) { bs = sc; best = { a, b, i, gap, sc }; }
    }
    const cur = TV.id && cars.find((c) => c.name === TV.id);
    if (!best) { const lead = ord[0]; if (lead && (!cur || raceT - TV.since > 8)) { if (TV.id !== lead.name) camSnap = true; TV.id = lead.name; TV.since = raceT; TV.cap = 'Leader: ' + lead.name; } return; }
    if (!cur || raceT - TV.since > 6 || best.sc > 2 * (TV.sc || 0)) {
      if (TV.id !== best.b.name) { TV.id = best.b.name; TV.since = raceT; camSnap = true; }
      TV.sc = best.sc;
    }
    const tb = cars.find((c) => c.name === TV.id), i = ord.indexOf(tb), a = ord[i - 1];
    TV.cap = a ? 'Battle for P' + i + ': ' + (a.player ? 'You' : a.name) + ' vs ' + (tb.player ? 'You' : tb.name) + ' · ' + ((a.D - tb.D) / Math.max(150, Math.hypot(tb.vx, tb.vy))).toFixed(1) + ' s' : 'Leader: ' + tb.name;
  }
  function clipsHtml() {
    if (!CLIPS.list.length) return '';
    return '<div class="lab" style="margin-top:8px">Best overtakes · replays</div><div class="opts" style="flex-direction:column;align-items:stretch;margin:4px 0 6px">' + CLIPS.list.map((c, i) => '<button class="opt" data-clip="' + i + '" style="text-align:left">&#9654; ' + c.title + '</button>').join('') + '</div>';
  }
  $('rClips').addEventListener('click', (e) => { const b = e.target.closest('button[data-clip]'); if (b) playClip(CLIPS.list[+b.dataset.clip]); });

  // ---------- Loop ----------
  let last = performance.now(), simFixed = 0, lastErr = '';
  function reportErr(where, e) {                       // one failing step must never freeze the lights or the picture: report it and carry on
    const m = where + ': ' + ((e && e.message) || e); (window.__errs || (window.__errs = [])).push(m);
    if (m !== lastErr) { lastErr = m; try { console.error(m, e); toast('Internal error (' + m.slice(0, 60) + ')  ·  press R to restart', '#ef476f'); } catch (e2) { /* nothing more to do */ } }
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = simFixed || window.__fixedDt || Math.min(0.05, (now - last) / 1000); last = now; if (window.__dtS) { const q = window.__dtS; q.n++; q.sum += dt; q.max = Math.max(q.max, dt); }
    const PF = window.__pf, T0 = PF ? performance.now() : 0;
    try { smartSpeed(Math.min(0.1, dt)); } catch (e) { reportErr('speed', e); }
    try { if (RPL) replayTick(Math.min(0.1, (now - (RPL.last || now)) / 1000)), RPL && (RPL.last = now); } catch (e) { reportErr('replay', e); RPL = null; }
    for (let rep = 0; rep < (decideOn || RPL ? 0 : simSpeed); rep++) {
      if (state === 'countdown') {
        cd += dt; if (cd >= 3.4) { state = 'race'; raceT = 0; if (P && P.launch != null && !qualiRun) { const w = launchWord(P.launch); toast('LAUNCH  ·  ' + w + '  ·  reaction ' + P.react.toFixed(2) + ' s' + (P.drv && P.drv.trait === 'start' ? '  ·  quick starter' : ''), P.launch >= 0.6 ? '#3ddc97' : P.launch >= 0.4 ? '#ffb703' : '#ef476f'); P.launchPos = null; } }
      }
      if (state === 'race') {
        raceT += dt; if (P && !qualiRun && P.launchPos == null && raceT > 12) P.launchPos = order().indexOf(P) + 1;
        for (const c of cars) { c.penCool = Math.max(0, c.penCool - dt); c.yCool = Math.max(0, c.yCool - dt); }
        yellows = state === 'race' && (raceT > 6 || cars.some((o) => o.stallT && raceT < o.react)) ? cars.filter((o) => !o.finished && ((o.stallT && raceT < o.react + 2) || o.parked || raceT > 6 && (o.mode === 'track' && !inPit(o.x, o.y) && Math.hypot(o.vx, o.vy) < 45))) : [];
        if (P && state === 'race' && !over && P.yCool <= 0) {
          for (const y of yellows) if (!autoMode && y !== P && Math.hypot(y.x - P.x, y.y - P.y) < 130 && Math.hypot(P.vx, P.vy) > 190) { P.yCool = 6; penalize(P, 2, 'speeding under yellow'); break; }
        }
        try { updateEvents(dt); } catch (e) { reportErr('events', e); } try { telemetryTick(dt); } catch (e) { reportErr('telemetry', e); } try { reliabilityTick(dt); } catch (e) { reportErr('reliability', e); }
        if (!over && firstFinishAt !== null && (cars.every((x) => x.finished || x.retired) || raceT - firstFinishAt > Math.max(120, 2.4 * (TR.def.lapT || 50)))) { over = true; showResults(); }      // long enough for a car on a slow wet last lap, with a stop, to take the flag   // unfinished cars are classified as DNF
        if (over && resultAt !== null && (cars.every((x) => x.finished || x.retired) || raceT - resultAt > 60)) showResults();
        for (const c of cars) if (c.dmg > 0.35 && Math.random() < c.dmg * 0.5 * dt * 60 / 2) parts.push({ x: c.x, y: c.y, l: 0 });
        for (let s = 0; s < 2; s++) {
          const h = dt / 2;
          try { if (ev.sc && ev.sc.active) computeScGaps(); computeDraft(); } catch (e) { reportErr('gaps', e); }
          for (const c of cars) {
           try {
            if (c.spin) { spinTick(c, h); continue; }
            if (c.player && !autoMode && c.mode === 'track' && !c.finished && c.pitCool === 0 && inPit(c.x, c.y)) {      // entered the pit entry road: the car takes over until the exit
              const rr = roadAt(c.x, c.y); c.phase = rr && rr.kind === 0 && rr.t < 0.9 ? 0 : 1; c.mode = 'in'; c.modeT = 0; c.callPit = false;
            }
            const useAi = !c.player || autoMode || c.mode !== 'track' || (c.callPit && !c.finished && entryDist(c) < 300);
            if (!useAi && pitLogic(c, h)) continue;
            let inp;
            if (!useAi) inp = c.auto ? aiInput(c, h) : playerInput();
            else { inp = aiDrive(c, h); if (!inp) continue; }
            step(c, h, inp);
           } catch (e) { reportErr('car ' + c.name, e); }
          }
          try { collide(h); } catch (e) { reportErr('contact', e); }
        }
      } else break;
    }
    const T1 = PF ? performance.now() : 0;
    for (let i = parts.length - 1; i >= 0; i--) { parts[i].l += dt; if (parts[i].l > 1) parts.splice(i, 1); }
    try { if (now - (frame.hudT || 0) > 90 || state !== 'race') { frame.hudT = now; syncHud(); } } catch (e) { reportErr('hud', e); }
    try { if (state === 'race' && document.body.classList.contains('tab-fc') && document.body.classList.contains('rv') && now - (frame.radT || 0) > 50) { frame.radT = now; radarDraw(); } } catch (e) { reportErr('radar', e); }      // the numbers 11 times a second: rewriting them every frame made the page lay itself out 60 times a second
    try { if (!RPL) { recTick(); tvTick(); swapTick(); } } catch (e) { reportErr('tv', e); }
    const T2 = PF ? performance.now() : 0;
    try { if (now - towerT > 200) { towerT = now; syncTower(); } } catch (e) { reportErr('tower', e); }
    const T3 = PF ? performance.now() : 0;
    try { draw(now); } catch (e) { reportErr('draw', e); }
    if (window.__dpf && window.__dpf.m) { const m = window.__dpf.m; m.push(['end', performance.now()]); for (let i = 1; i < m.length; i++) window.__dpf.acc[m[i][0]] = (window.__dpf.acc[m[i][0]] || 0) + m[i][1] - m[i - 1][1]; window.__dpf.n++; }
    const T4 = PF ? performance.now() : 0;
    if (PF) { const T5 = performance.now(); PF.push([now, T1 - T0, T2 - T1, T3 - T2, T4 - T3, T5 - T4]); }
    {      // a watchdog: if the race keeps running slowly at normal speed, switch to low-power graphics once and say so
      const W = frame.wd || (frame.wd = { ema: 16.7, t: 0, last: now });
      const gap = now - W.last; W.last = now;
      if (state === 'race' && simSpeed === 1 && !simFixed && !SET.low && !SET.autoLow && !document.hidden && gap < 250 && !window.__noWatchdog) {
        W.ema += (gap - W.ema) * 0.03; W.t += gap;
        if (W.t > 8000 && W.ema > 24) { SET.low = true; SET.autoLow = true; savePrefs(); dpr = 1; cvs.width = VW * dpr; cvs.height = VH * dpr; camSnap = true; toast('Graphics switched to low-power to keep the race smooth  ·  change it in Settings', '#ffb703'); }
      } else if (state !== 'race') { W.t = 0; W.ema = 16.7; }
    }
    try { audioTick(); } catch (e) { reportErr('audio', e); } try { radioTick(); } catch (e) { reportErr('radio', e); }
  }

  loadSeason(); if (!season) newSeason();
  selectTrack(0); syncMenu();
  syncTower();
  requestAnimationFrame(frame);
  setView(); addEventListener('resize', () => { setView(); setTimeout(setView, 250); }); addEventListener('orientationchange', () => setTimeout(setView, 300)); setTimeout(setView, 100);
  window.__g = { spinCar: (n, crash) => { const c = cars.find((o) => o.name === n) || cars[n]; window.__spinCrash = crash; const r = startSpin(c, false); window.__spinCrash = null; return r && c.name; }, spins: () => Object.assign({ cars: cars.filter((c) => c.nSpin || c.parked || /barrier|stalled/.test(c.retired || '')).map((c) => [c.name, c.nSpin || 0, c.retired || '']) }, SPINS), setQuali: (v) => { qualiType = v; qualiOn = isFly(); saveSettings(); if (typeof renderRaceHead === 'function') renderRaceHead(); if (menuStep === 'quali') applyStep(true); return qualiType; }, pitRetire: () => { const M = cars.find((c) => c.T && c.T.mate); if (M) retireCar(M, 'test'); return !!M; }, pitPlace: (m) => { const M = cars.find((c) => c.T && c.T.mate); if (!M || !P) return 'no car 2'; const s0 = P.s - m; M.s = s0; M.D = P.D - m; const q = posAt(s0, P.lat); M.x = q.x; M.y = q.y; M.a = headAt(s0); M.vx = P.vx; M.vy = P.vy; M.mode = 'track'; M.lapsDone = P.lapsDone; M.lat = M.base = M.dyn = P.lat; M.lapStart = P.lapStart; M.pitCool = 0; M.callPit = false; M.forcePit = false; return 'ok'; },
    fuelProbe: () => { const sv = { cars, P, raceT, state, LAPS, sc: ev.sc, yellows }, c = makeCar(PLAYER_T, 0); c.fuel = 100; c.tyre = c.nextTyre = 'M'; c.used = new Set(['M']); c.pitCool = 9999; c.react = 0.1; c.wear = 0;
      cars = [c]; yellows = []; ev.sc = null; const cl = ev.cells; ev.cells = []; LAPS = 99; state = 'race'; raceT = 0; let t = 0, f1 = null; const h = 1 / 60;
      while (c.D < 3 * TOTAL && t < 900 && c.fuel > 0) { t += h; raceT = t; const inp = aiDrive(c, h); if (!inp) break; step(c, h, inp); if (f1 == null && c.D >= TOTAL) f1 = c.fuel; }
      const r = { name: TR.def.name, lpt: +TR.def.lpt.toFixed(2), burnLap: f1 != null ? +((f1 - c.fuel) / ((c.D - TOTAL) / TOTAL)).toFixed(2) : null };
      r.realLaps = r.burnLap ? +(100 / r.burnLap).toFixed(2) : null;
      cars = sv.cars; P = sv.P; raceT = sv.raceT; state = sv.state; LAPS = sv.LAPS; ev.sc = sv.sc; yellows = sv.yellows; ev.cells = cl; return r; },
    tyreProbe: (laps) => { const sv = { cars, P, raceT, state, LAPS, sc: ev.sc, yellows }, c = makeCar(PLAYER_T, 0); c.fuel = 60; c.tyre = c.nextTyre = 'M'; c.used = new Set(['M']); c.pitCool = 9999; c.react = 0.1; c.wear = 0;
      cars = [c]; yellows = []; ev.sc = null; const cl = ev.cells; ev.cells = []; LAPS = 99; state = 'race'; raceT = 0; let t = 0; const h = 1 / 60;
      while (c.D < (laps || 3) * TOTAL && t < 600) { t += h; raceT = t; const inp = aiDrive(c, h); if (!inp) break; step(c, h, inp); c.fuel = 60; }
      const r = { name: TR.def.name, tw: (c.tw || []).map((x) => +x.toFixed(3)), wear: +c.wear.toFixed(3), avg: c.tw ? +((c.tw[0] + c.tw[1] + c.tw[2] + c.tw[3]) / 4).toFixed(3) : null, laps: +(c.D / TOTAL).toFixed(2) };
      cars = sv.cars; P = sv.P; raceT = sv.raceT; state = sv.state; LAPS = sv.LAPS; ev.sc = sv.sc; yellows = sv.yellows; ev.cells = cl; return r; },
    stratSim: () => stratSim(), stratFrom: (c) => stratFrom(c || P), stintPhys: (k, laps, f0) => stintTime(Object.assign({}, PLAYER_T, { setupLoss: 0 }), f0, k, laps),
    fcRows: (carry) => { const r = []; window.__fcRows = r; raceForecast(carry || null); window.__fcRows = null; return r; },
    pitSC: (v) => { ev.sc.planned = true; ev.sc.at = leaderLap() + 0.01; ev.sc.done = false; ev.sc.active = false; ev.sc.vscDone = false; ev.sc.forceV = !!v; return ev.sc; }, entryDist: (n) => entryDist(cars.find((c) => c.name === n)), laneY: () => LANE_Y, boxX: () => slotCx(MY), paddockSim: (n) => { let c = { ...season, grid: season.grid.map((t) => ({ ...t, drv: { ...t.drv }, drv2: t.drv2 && { ...t.drv2 } })) }; const out = []; for (let i = 0; i < n; i++) { c.pts = {}; c.grid.forEach((t) => { c.pts[t.name] = Math.round(Math.random() * 200 + (t.bud - 170) + rdLv(t.drv) * 15); }); const pk = paddock(c); out.push({ avg: +(pk.grid.reduce((a, t) => a + rdLv(t.drv), 0) / pk.grid.length).toFixed(2), ages: +(pk.grid.reduce((a, t) => a + t.drv.age, 0) / pk.grid.length).toFixed(1), news: pk.news, grid: pk.grid.map((t) => t.name + ':' + t.drv.n + '(' + t.drv.age + ',' + rdLv(t.drv).toFixed(1) + ')') }); c = { ...c, grid: pk.grid, num: (c.num || 1) + 1 }; } return out; }, rosterNow: () => ROSTER.map((r) => [r.name, r.drvName, r.type, r.corner.toFixed(3), (r.lineSkill || 0).toFixed(2), r.wk.toFixed(2), !!r.mistakes, RIVAL_BUDGET[r.name]]), setTelCar: (name) => { window.__telCar = cars.find((c) => c.name === name) || P; window.__tel = []; }, evIds: () => EVENTS.map((e) => e.id), forceEvent: (id) => { const e = EVENTS.find((x) => x.id === id); season.event = Object.assign({ id, round: season.round }, e.make()); return season.event; }, resolveEvent: (k) => resolveEvent(k), pitPreview: () => pitPreview(), order: () => order().map((c) => c.name), wetLap: (i, ty, w) => { applyTrack(i); resetRace(); window.__wetFix = w; try { const base = ROSTER.find((r) => r.name === 'Sable'), r = stintTime(Object.assign({}, base, { v: 0.01 }), 100, ty, 3); return r.lt; } finally { window.__wetFix = null; } }, traitLap: (i, trait) => { applyTrack(i); resetRace(); const base = ROSTER.find((r) => r.name === "Sable"), r = stintTime(Object.assign({}, base, { trait, v: 0.01 }), 100, "M", 3); return r.lt; }, projectProgress: (l) => projectProgress(l), pkgOdds: (p, eb) => pkgOdds(p, eb), pitLossAt: (i) => { applyTrack(i); resetRace(); return pitLossAt(i); }, season: () => season, simLap: (...a) => simLap(...a), ROSTERS: () => ROSTER, stintTotal: (i, ty, laps, fuel) => { applyTrack(i); resetRace(); const r = stintTime(Object.assign({}, PLAYER_T, { setupLoss: 0 }), fuel || 70, ty, laps); return { total: r.total, lt: r.lt }; }, lapLoss: (i, loss, ty) => { applyTrack(i); resetRace(); return lapData(Object.assign({}, PLAYER_T, { setupLoss: loss }), 60, ty || 'M', 0.05).lap; }, zoneTest: (i, drs, v0) => { applyTrack(i); resetRace(); return zoneTest(drs, v0 || 150); }, get RUB() { return RUB; }, optLine: (i, eff) => { applyTrack(i); resetRace(); const r = optimizeLine(TR, null, eff); return r; }, traceData: (i, ty) => { window.__trace = []; applyTrack(i); resetRace(); lapData(PLAYER_T, 60, ty || 'M', 0); const tr = window.__trace; window.__trace = null; return { tr, pts: TR.pts.map((q) => [q.x, q.y, q.nx, q.ny, q.lo]), TW }; }, LINEP, useLine: (o) => { setLineFrom(TR.pts, TR.N, TR.ds, Float64Array.from(o)); }, duel: (i, gap0, back, zi, sideRule) => { applyTrack(i); resetRace(); const z = (TR.drsZones || [])[zi || 0]; if (!z) return null; const sv = { cars, P, raceT, state, LAPS, sc: ev.sc, yellows };
      const mk = (k, s0) => { const c = makeCar(ROSTER[k], 0); c.apex = 0; c.seed = 0; c.bold = 1; c.brkBold = 1; c.style = 0; c.fuel = 50; c.tyre = 'M'; c.wear = 0.1; c.temp = 0.6; c.pitCool = 9999; c.react = 0; c.mode = 'track'; c.dr = 0; c.T = Object.assign({}, c.T, { block: k === 5 && !!window.__duelBlock, yield: false, mistakes: false, follow: false }); const q = posAt(s0, lineOff(s0)); c.x = q.x; c.y = q.y; c.a = headAt(s0); const v0 = window.__duelV0 || 92; c.vx = Math.cos(c.a) * v0; c.vy = Math.sin(c.a) * v0; c.s = s0; c.D = TOTAL + s0; c.lapsDone = 1; c.lapStart = 0; c.lat = lineOff(s0); return c; };
      const s0 = ((z.s0 - (back || 200)) % TOTAL + TOTAL) % TOTAL, A = mk(3, s0), L = mk(5, s0 + gap0); A.name = 'ATT'; L.name = 'LEAD'; cars = [L, A]; P = null; yellows = []; ev.sc = null; LAPS = 99; state = 'race'; raceT = 30; const h = 1 / 120, log = []; let t = 0;
      while (t < 14) { computeDraft(); for (const c of cars) { const inp = aiDrive(c, h); if (inp) step(c, h, inp); } collide(h); t += h; raceT += h; if (Math.round(t / h) % 6 === 0) log.push([+t.toFixed(2), Math.round(L.D - A.D), Math.round(Math.hypot(A.vx, A.vy)), Math.round(Math.hypot(L.vx, L.vy)), Math.round(A.lat), Math.round(L.lat), A.passId ? (A.dive ? 'D' : 'P') : '-', A.drs ? 1 : 0, +(A.dr || 0).toFixed(2), Math.round(A._vt || 0), L.defT > 0 ? 1 : 0, A.bz ? 1 : 0, Math.round(((A.s - z.s0) % TOTAL + TOTAL) % TOTAL), Math.round(A._lo || 0), Math.round(A.devS || 0), Math.round(lineOff(A.s)), +(A.dirty || 0).toFixed(2), Math.round(A.w * 100) / 100, (L.lockT || 0) > 0 ? 'LOCK' : (L.err || 0) > 0 ? 'err' : '', A.passWhy || '', Math.round(A._ag || 0)]); }
      cars = sv.cars; P = sv.P; raceT = sv.raceT; state = sv.state; LAPS = sv.LAPS; ev.sc = sv.sc; yellows = sv.yellows; return { log, zlen: z.len }; }, auditRace: (i, o) => { applyTrack(i); resetRace(); o = o || {}; window.__upOv = o.up || null; window.__drvOv = o.drv || null; const det = window.__det, ps = playerStyle; window.__det = 1; if (o.style != null) playerStyle = o.style;      // test: an estimated race time from a five-lap stint
      try {
        const spec = Object.assign({}, PLAYER_T, { setupLoss: 0 }, o.spec || {}), n = o.n || 5, r0 = stintTime(spec, 100, o.tyre || 'M', n);      // first a full-tank run to learn fuel use and wear, then a run on the fuel a stint really needs
        const fpl = (100 - r0.fuel) / n, wpl = r0.wl[r0.wl.length - 1] / n, laps = Math.max(3, Math.round(35 / (TR.def.km || 3)));
        if (o.lapOnly) return { name: TR.def.name, lap: +(r0.lt.slice(1).reduce((a, b) => a + b, 0) / Math.max(1, r0.lt.length - 1)).toFixed(3), wpl: +wpl.toFixed(4), fpl: +fpl.toFixed(2) };
        const stint = Math.min(100 / Math.max(0.1, fpl * 1.05), 0.6 / Math.max(0.001, wpl)), stops = Math.max(1, Math.ceil(laps / stint) - 1), fill = clamp(laps / (stops + 1) * fpl * 1.05 + 3, 20, 100);
        const r = stintTime(spec, fill, o.tyre || 'M', Math.min(n, Math.max(2, Math.floor(laps / (stops + 1)))));
        const lap = r.lt.slice(1).reduce((a, b) => a + b, 0) / Math.max(1, r.lt.length - 1);
        const crew = (o.up && o.up.crew) || 0, rate = REFUEL_RATE * (1 + 0.25 * REG.crew * crew), tyreT = TYRE_TIME / (1 + 0.18 * REG.crew * crew), stat = Math.max(fill / rate, tyreT);
        return { name: TR.def.name, lap: +lap.toFixed(3), fpl: +fpl.toFixed(2), wpl: +wpl.toFixed(4), laps, stops, stat: +stat.toFixed(2), total: +(lap * laps + stops * ((TR.def.pit || 7.5) + stat)).toFixed(2), lt: r.lt };
      } finally { window.__upOv = null; window.__drvOv = null; window.__det = det; playerStyle = ps; } },
      trackList: () => TRACKS.map((t, i) => ({ i, name: t.name, km: t.km, lapT: t.lapT, hard: !!t.hard, highWear: !!t.highWear, life: t.life, tank: t.tank, ot: t.ot && t.ot.avg, pit: t.pit, hint: t.hint, burn: t.burn, wearK: t.wearK })),
      devSim: (n, old, num) => {      // test: rivals' development only, many seasons, who ends up with the best car (old = the rules before this balance pass)
        const top = {}, avgRank = {}; ROSTER.forEach((r) => { top[r.name] = 0; avgRank[r.name] = 0; });
        for (let k = 0; k < n; k++) {
          const rb = {}; ROSTER.forEach((r) => { rb[r.name] = old ? RIVAL_BUDGET[r.name] : Math.round(RIVAL_BUDGET[r.name] * ((num || 2) > 1 ? 0.85 + Math.random() * 0.3 : 1)); });
          const ai = {}, prep = (num || 2) > 1 ? Math.round(rnd(1, 3) + 0.6 * ((num || 2) - 1)) : 0;
          ROSTER.forEach((r) => { ai[r.name] = zeroUp(); const extra = old ? Math.max(0, Math.round((rb[r.name] - 200) / 50)) : Math.max(0, Math.round((rb[r.name] - 200) / 100)); for (let j = 0; j < Math.min(14, prep + extra); j++) { const id = pick(PARTS).id; if (ai[r.name][id] < 6) ai[r.name][id]++; } });
          for (let rd = 0; rd < 10; rd++) ROSTER.forEach((rv) => { const alloc = {}; for (let j = 0; j < AI_FOCUS; j++) { const id = PARTS[Math.floor(Math.random() * PARTS.length)].id; if ((alloc[id] || 0) < FOCUS_MAX) alloc[id] = (alloc[id] || 0) + 1; }
            Object.keys(alloc).forEach((id) => rollFocus(ai[rv.name], id, alloc[id], old ? Math.max(0, (rb[rv.name] - 150) / 60) : Math.max(0.5, 0.9 + (rb[rv.name] - 150) / 200))); });
          const perf = (r) => PARTS.reduce((t, pt) => t + ai[r.name][pt.id], 0) * 0.0025 + (old ? (TEAM_PERF[r.name] || 0) * 0.5 : 0);
          const ord = ROSTER.slice().sort((a, b) => perf(b) - perf(a)); top[ord[0].name]++; ord.forEach((r, i) => { avgRank[r.name] += (i + 1) / n; });
        }
        return { top, avgRank };
      },
      driverMarketTest: (n) => Array.from({ length: n || 40 }, (_, i) => { const d = makeDriver(i % 8 === 5 ? 'star' : i % 8 >= 6 ? 'prospect' : null); d.scouted = true; d.sl = 2; return { sum: d.pace + d.cons + d.care, trait: d.trait, bad: !!TRAITS[d.trait].bad, salary: salary(d) }; }),
      devcTest: (races, lv) => { const d = makeDriver(null); d.trait = 'tyrekiller'; d.extra = []; const keep = { driver: season.driver, build: season.build }; season.driver = d; season.build = { ...(season.build || {}), devc: lv }; const lines = []; for (let k = 0; k < races; k++) developRecruits(lines); season.driver = keep.driver; season.build = keep.build; return { lines: lines.filter((l) => /development centre/.test(l)), trait: d.trait, extra: d.extra }; },
      locCheck: (i, n) => { applyTrack(i); let bad = 0; for (let k = 0; k < (n || 5000); k++) { const q = TR.pts[Math.floor(Math.random() * TR.N)], x = q.x + (Math.random() - 0.5) * 300, y = q.y + (Math.random() - 0.5) * 300; const r = locate(x, y).i; let bi = 0, bd = 1e12; for (let j = 0; j < TR.N; j++) { const dx = x - TR.pts[j].x, dy = y - TR.pts[j].y, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; bi = j; } } if (bi !== r) bad++; } return bad; }, follow: (i, adv, maxT, ka, kl) => { applyTrack(i); resetRace(); const sv = { cars, P, raceT, state, LAPS, sc: ev.sc, yellows };      // test: a faster car starts right behind a slower one; how long until it gets past?
      const mk = (k, s0, pm) => { const c = makeCar(ROSTER[k], 0); c.pace *= pm; c.gripK = pm * pm; c.fuel = 100; c.tyre = 'M'; c.wear = 0.1; c.temp = 0.6; c.pitCool = 9999; c.react = 0; c.mode = 'track'; c.dr = 0; const q = posAt(s0, lineOff(s0)); c.x = q.x; c.y = q.y; c.a = headAt(s0); c.vx = Math.cos(c.a) * 150; c.vy = Math.sin(c.a) * 150; c.s = s0; c.D = 2 * TOTAL + s0; c.lapsDone = 2; c.lapStart = 0; c.lat = lineOff(s0); return c; };
      const s0 = (TR.finishS + 300) % TOTAL, A = mk(ka == null ? 3 : ka, s0, 1 + adv), L = mk(kl == null ? 6 : kl, s0 + 60, 1); A.name = 'ATT'; L.name = 'LEAD'; cars = [L, A]; P = null; yellows = []; ev.sc = null; LAPS = 99; state = 'race'; raceT = 30; const h = 1 / 120; let t = 0, passT = null, ahead = 0, minGap = 1e9;
      while (t < (maxT || 400)) { computeDraft(); for (const c of cars) { const inp = aiDrive(c, h); if (inp) step(c, h, inp); } collide(h); t += h; raceT += h; const g = L.D - A.D; minGap = Math.min(minGap, g); if (window.__flog && Math.round(t / h) % 30 === 0) window.__flog.push([+t.toFixed(1), Math.round(g), Math.round(Math.hypot(A.vx, A.vy)), Math.round(Math.hypot(L.vx, L.vy)), Math.round(A.lat), Math.round(L.lat), A.passId ? (A.dive ? 'D' : 'P') : '-', A.drs ? 'DRS' : '', +(A.dr || 0).toFixed(2), +(A.dirty || 0).toFixed(2), A.passWhy || '', A.bz ? 'bz' : '', +curvAhead(A.s, 60).toFixed(4), L.defT > 0 ? 'def' : '', +(A.passCool || 0).toFixed(1), Math.round(A._cap || 0)]); if (g < -15) { ahead += h; if (ahead > 2 && passT == null) { passT = t; break; } } else ahead = 0; }
      const out = { passT: passT && +passT.toFixed(1), laps: passT && +(passT / (TR.def.lapT || 60)).toFixed(2), gapEnd: Math.round(L.D - A.D), lapT: TR.def.lapT };
      cars = sv.cars; P = sv.P; raceT = sv.raceT; state = sv.state; LAPS = sv.LAPS; ev.sc = sv.sc; yellows = sv.yellows; return out; },
      schedTest: () => shuffled().filter((i) => TRACKS[i].hard).length, setPhys2: (o) => { if (o.W !== undefined) WTEST = o.W; if (o.G != null) GRIP_G = o.G; if (o.X != null) GRIP_X = o.X; if (o.D != null) DFK = o.D; if (o.cap != null) DFCAP = o.cap; if (o.A != null) ACC0 = o.A; return [GRIP_G, GRIP_X, DFK, DFCAP]; }, lapAt: (i, ty, w, fuel) => { applyTrack(i); resetRace(); const r = lapData(PLAYER_T, fuel == null ? 50 : fuel, ty, w); return { lap: r.lap, wear: r.wear }; }, lapNow: () => { resetRace(); return lapData(PLAYER_T, 100, 'M', 0); }, lineInfo: () => ({ ds: TR.ds, N: TR.N, LB, smin: steerMax(60), smax: steerMax(200) }), setLine: (o, i) => { Object.assign(LINEP, o || {}); if (i != null) { applyTrack(i); resetRace(); } racingLine(TR.pts, TR.N, TR.ds, TW - 16, TR.def); }, get TEL() { return TEL; }, get raceT() { return raceT; }, forceWx(type) { quickWx = { track: curDef().name, type, sc: 0.5 }; }, get LAPS() { return LAPS; }, get gridPos() { return lastGridPos; }, simRuns: (i, n) => { applyTrack(i); resetRace(); return simRuns(n || 10); }, corners: () => TR.corners, stint: (i, tyre, laps, fuel) => { applyTrack(i); resetRace(); return stintTime(PLAYER_T, fuel || 100, tyre, laps); }, get trackC() { return trackC; }, sp: (a) => splinePath(a.c, a.xs, a.xe, 490), measure: (i) => { applyTrack(i); resetRace(); return lapData(PLAYER_T, 100, "M", 0); }, rp: (v) => roundPoly(v), WS, RK, aiDriveDbg: (c) => aiDrive(c, 1 / 120), setBot(on) { BOT = on ? () => { const i = aiInput(P, 1 / 120), q = (v, t) => (v > t ? 1 : v < -t ? -1 : 0); return { steer: q(i.steer, 0.25), thr: i.thr > 0.5 ? 1 : 0, brk: i.brk > 0.5 ? 1 : 0 }; } : null; }, setPhys(n, a, g) { NEWP = !!n; if (a != null) ASSIST = a; if (g) GRIP_G = g; }, metrics() { return cars.map((c) => { const M = c.M || {}, L = (c.lapTimes || []).slice(1), mean = L.length ? L.reduce((t, x) => t + x, 0) / L.length : 0, sd = L.length > 1 ? Math.sqrt(L.reduce((t, x) => t + (x - mean) ** 2, 0) / L.length) : 0; return { n: c.name, beta: M.n ? +(M.sum / M.n).toFixed(3) : 0, bmax: +(M.max || 0).toFixed(2), slideS: +(M.slide || 0).toFixed(1), spins: M.spins || 0, wall: M.wall || 0, contact: M.contact || 0, start: M.startContacts || 0, lapMean: +mean.toFixed(2), lapSd: +sd.toFixed(2), laps: L.length, vmin: Math.round(M.vmin || 0), vmax: Math.round(M.vmax || 0), vsd: M.vn ? Math.round(Math.sqrt(M.v2 / M.vn - (M.v1 / M.vn) ** 2)) : 0, vavg: M.vn ? Math.round(M.v1 / M.vn) : 0 }; }); }, get ev() { return ev; }, get PIT() { return PIT; }, get LANE_Y() { return LANE_Y; }, get TR() { return TR; }, get cars() { return cars; }, get TOTAL() { return TOTAL; }, get P() { return P; }, get state() { return state; }, start: startRace, tracks: TRACKS, selectTrack, check: () => TRACKS.map((t) => { applyTrack(TRACKS.indexOf(t)); return checkTrack(TR); }), setSpeed: (v) => { simSpeed = v; }, clips: () => ({ rec: REC.f.length, pend: CLIPS.pend.length, list: CLIPS.list.map((c) => c.title + ' ' + (c.frames || []).length), tv: TV.cap }), grudges: () => [...GRUDGE].map(([k, v]) => [k, +v.toFixed(2)]).sort((a, b) => b[1] - a[1]), scNow: () => { if (ev.sc) { ev.sc.planned = true; ev.sc.at = 0; } }, spd: () => { const me = P, ord = order(), i = ord.indexOf(me), ah = ord[i - 1], bh = ord[i + 1], sp = me ? Math.max(150, Math.hypot(me.vx, me.vy)) : 1; return { auto: autoSpd, x: simSpeed, why: spdWhy, dec: decideOn && decideOn.id, ga: ah && me ? +((ah.D - me.D) / sp).toFixed(2) : null, gb: bh && me ? +((me.D - bh.D) / sp).toFixed(2) : null, pid: me && me.passId, bpid: bh && bh.passId }; } };
})();
