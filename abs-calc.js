/* =========================================================
   Viabilidade celular a partir das leituras de absorbância
   - análises = partes da placa escolhidas pelo usuário (duplicatas → gráficos separados)
   - (absorbância − média dos blanks) → média e DP por grupo
   - viabilidade % = média do grupo ÷ média do Controle Celular × 100 ; DP % = DP ÷ média CC × 100
   - ANOVA de uma via + Tukey (p < 0,05) → letras (editáveis)
   - gráfico de barras com +DP, baixável em PNG; tabela em CSV
   ========================================================= */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const list = $("#acList");
  if (!list) return;
  const ROWS = "ABCDEFGH";
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const S = () => (window.AbsState ? window.AbsState() : { rec: null });
  const nf = (n, d = 2) => (n === null || n === undefined || !isFinite(n) ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const num = (t) => { const n = parseFloat(String(t ?? "").replace(",", ".")); return isFinite(n) ? n : null; };
  const BAR = {
    azul: ["#4472c4", "#4472c4"], cinza: ["#8c8c8c", "#8c8c8c"], preto: ["#262626", "#262626"],
    verde: ["#2e6b5e", "#2e6b5e"], contorno: ["#ffffff", "#262626"],
  };

  /* ================= estatística ================= */
  // Φ(x) — distribuição normal padrão (erfc com erro < 1,2e-7)
  function erfc(x) {
    const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  }
  const pnorm = (x) => 0.5 * erfc(-x / Math.SQRT2);
  function lgamma(x) {
    const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let y = x, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp);
    let ser = 1.000000000190015; for (let j = 0; j < 6; j++) ser += g[j] / ++y;
    return -tmp + Math.log((2.5066282746310005 * ser) / x);
  }
  // beta incompleta regularizada (para a distribuição F)
  function betacf(a, b, x) {
    const MAXIT = 300, EPS = 3e-12, FPMIN = 1e-300;
    let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - (qab * x) / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN; d = 1 / d; let h = d;
    for (let m = 1; m <= MAXIT; m++) {
      const m2 = 2 * m;
      let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN; d = 1 / d; h *= d * c;
      aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN; c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN; d = 1 / d;
      const del = d * c; h *= del; if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }
  function ibeta(x, a, b) {
    if (x <= 0) return 0; if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
  }
  // F crítico (quantil 1 − α) por bisseção
  function fCrit(d1, d2, alpha) {
    let lo = 0, hi = 1;
    while (pF(hi, d1, d2) > alpha && hi < 1e6) hi *= 2;
    for (let k = 0; k < 100; k++) { const m = (lo + hi) / 2; if (pF(m, d1, d2) > alpha) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }
  // poder da ANOVA: P(F' > F crítico), F' com distribuição F não central (λ = f² · N, como no G*Power)
  function anovaPower(f2, N, d1, d2, alpha) {
    const lam = f2 * N, Fc = fCrit(d1, d2, alpha);
    const y = (d1 * Fc) / (d1 * Fc + d2), h = lam / 2;
    // CDF = Σ Poisson(j; λ/2) · I_y(d1/2 + j, d2/2)
    let cdf = 0;
    const jmax = Math.ceil(h + 12 * Math.sqrt(h + 1) + 30);
    for (let j = 0; j <= jmax; j++) {
      const lw = -h + (j ? j * Math.log(h) : 0) - lgamma(j + 1);
      if (h === 0 && j > 0) break;
      cdf += Math.exp(lw) * ibeta(y, d1 / 2 + j, d2 / 2);
    }
    return Math.min(1, Math.max(0, 1 - cdf));
  }
  // menor nº de poços por grupo (grupos do mesmo tamanho) para atingir o poder desejado com o efeito f²
  function nForPower(f2, k, target, alpha) {
    if (!(f2 > 0)) return null;
    for (let n = 2; n <= 200; n++) { const N = n * k; if (anovaPower(f2, N, k - 1, N - k, alpha) >= target) return n; }
    return Infinity;
  }
  const pF = (F, d1, d2) => (F <= 0 ? 1 : 1 - ibeta((d1 * F) / (d1 * F + d2), d1 / 2, d2 / 2)); // p (cauda superior)

  // distribuição da amplitude studentizada (porte do algoritmo ptukey do R — Copenhaver & Holland 1988)
  function wprob(w, rr, cc) {
    const nleg = 12, ihalf = 6, C1 = -30, C3 = 60, bb = 8, wlar = 3, wincr1 = 2, wincr2 = 3;
    const xleg = [0.981560634246719250690549090149, 0.904117256370474856678465866119, 0.769902674194304687036893833213, 0.587317954286617447296702418941, 0.367831498998180193752691536644, 0.125233408511468915472441369464];
    const aleg = [0.047175336386511827194615961485, 0.106939325995318430960254718194, 0.160078328543346226334652529543, 0.203167426723065921749064455810, 0.233492536538354808760849898925, 0.249147045813402785000562436043];
    const qsqz = w * 0.5;
    if (qsqz >= bb) return 1;
    let pr_w = 2 * pnorm(qsqz) - 1;
    pr_w = pr_w >= Math.exp(C1 / cc) ? Math.pow(pr_w, cc) : 0;
    const wincr = w > wlar ? wincr1 : wincr2;
    let blb = qsqz; const binc = (bb - qsqz) / wincr; let bub = blb + binc, einsum = 0; const cc1 = cc - 1;
    for (let wi = 1; wi <= wincr; wi++) {
      let elsum = 0; const a = 0.5 * (bub + blb), b = 0.5 * (bub - blb);
      for (let jj = 1; jj <= nleg; jj++) {
        let j, xx;
        if (ihalf < jj) { j = nleg - jj + 1; xx = xleg[j - 1]; } else { j = jj; xx = -xleg[j - 1]; }
        const ac = a + b * xx, qexpo = ac * ac;
        if (qexpo > C3) break;
        const pplus = 2 * pnorm(ac), pminus = 2 * pnorm(ac - w);
        let rinsum = pplus * 0.5 - pminus * 0.5;
        if (rinsum >= Math.exp(C1 / cc1)) { rinsum = aleg[j - 1] * Math.exp(-(0.5 * qexpo)) * Math.pow(rinsum, cc1); elsum += rinsum; }
      }
      elsum *= (2 * b * cc) / Math.sqrt(2 * Math.PI);
      einsum += elsum; blb = bub; bub += binc;
    }
    pr_w += einsum;
    if (pr_w <= Math.exp(C1 / rr)) return 0;
    pr_w = Math.pow(pr_w, rr);
    return pr_w >= 1 ? 1 : pr_w;
  }
  function ptukey(q, cc, df) {
    const nlegq = 16, ihalfq = 8, eps1 = -30, eps2 = 1e-14, dhaf = 100, dquar = 800, deigh = 5000, dlarg = 25000;
    const xlegq = [0.989400934991649932596154173450, 0.944575023073232576077988415535, 0.865631202387831743880467897712, 0.755404408355003033895101194847, 0.617876244402643748446671764049, 0.458016777657227386342419442984, 0.281603550779258913230460501460, 0.950125098376374401853193354250e-1];
    const alegq = [0.271524594117540948517805724560e-1, 0.622535239386478928628438369944e-1, 0.951585116824927848099251076022e-1, 0.124628971255533872052476282192, 0.149595988816576732081501730547, 0.169156519395002538189312079030, 0.182603415044923588866763667969, 0.189450610455068496285396723208];
    if (q <= 0) return 0;
    if (df < 2 || cc < 2) return NaN;
    if (df > dlarg) return wprob(q, 1, cc);
    const f2 = df * 0.5;
    let f2lf = f2 * Math.log(df) - df * Math.LN2 - lgamma(f2);
    const f21 = f2 - 1, ff4 = df * 0.25;
    const ulen = df <= dhaf ? 1 : df <= dquar ? 0.5 : df <= deigh ? 0.25 : 0.125;
    f2lf += Math.log(ulen);
    let ans = 0, otsum = 0;
    for (let i = 1; i <= 50; i++) {
      otsum = 0;
      const twa1 = (2 * i - 1) * ulen;
      for (let jj = 1; jj <= nlegq; jj++) {
        let j, t1;
        if (ihalfq < jj) { j = jj - ihalfq - 1; t1 = f2lf + f21 * Math.log(twa1 + xlegq[j] * ulen) - (xlegq[j] * ulen + twa1) * ff4; }
        else { j = jj - 1; t1 = f2lf + f21 * Math.log(twa1 - xlegq[j] * ulen) + (xlegq[j] * ulen - twa1) * ff4; }
        if (t1 >= eps1) {
          const qsqz = ihalfq < jj ? q * Math.sqrt((xlegq[j] * ulen + twa1) * 0.5) : q * Math.sqrt((-(xlegq[j] * ulen) + twa1) * 0.5);
          otsum += wprob(qsqz, 1, cc) * alegq[j] * Math.exp(t1);
        }
      }
      if (i * ulen >= 1 && otsum <= eps2) break;
      ans += otsum;
    }
    return Math.min(1, ans);
  }
  // letras (compact letter display, algoritmo insert-absorb); idx em ordem de média decrescente
  function letters(k, sig) {
    let cols = [new Set([...Array(k).keys()])];
    for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
      if (!sig[i][j]) continue;
      const nx = [];
      cols.forEach((c) => { if (c.has(i) && c.has(j)) { const a = new Set(c); a.delete(i); const b = new Set(c); b.delete(j); nx.push(a, b); } else nx.push(c); });
      cols = nx.filter((c, x) => c.size && !nx.some((d, y) => y !== x && d.size >= c.size && [...c].every((v) => d.has(v)) && (d.size > c.size || y < x)));
    }
    cols.sort((a, b) => { const A = [...a].sort((x, y) => x - y), B = [...b].sort((x, y) => x - y); for (let t = 0; t < Math.min(A.length, B.length); t++) if (A[t] !== B[t]) return A[t] - B[t]; return A.length - B.length; });
    const L = Array(k).fill("");
    cols.forEach((c, n) => { const ch = n < 26 ? String.fromCharCode(65 + n) : String.fromCharCode(65 + Math.floor(n / 26) - 1) + String.fromCharCode(65 + (n % 26)); [...c].forEach((i) => (L[i] += ch)); });
    return L;
  }

  /* ================= estado ================= */
  let an = [];
  const allWells = () => { const s = S(); return s.rec ? s.rec.map.wells.map((w, i) => (["cell", "ctl", "blank"].includes(w.t) ? i : -1)).filter((i) => i >= 0) : []; };
  function newAn(sel) { return { id: uid(), name: "Análise " + (an.length + 1), sel: sel || allWells(), blank: "", names: {}, letters: {}, excl: [], cvmax: 50, ymax: 170, title: "", color: "azul", xlab: "Grupos" }; }

  // detecta duplicatas pela posição dos controles (CC): blocos de colunas ou de linhas
  function blocks() {
    const { rec } = S(); if (!rec) return null;
    const m = rec.map, all = allWells();
    const ctl = m.wells.map((w, i) => (w.t === "ctl" ? i : -1)).filter((i) => i >= 0);
    const clusters = (arr) => { const out = []; [...new Set(arr)].sort((x, y) => x - y).forEach((v) => { const l = out[out.length - 1]; if (l && v - l[l.length - 1] === 1) l.push(v); else out.push([v]); }); return out; };
    const tryAxis = (axis) => {
      const pos = (i) => (axis === "c" ? i % m.C : Math.floor(i / m.C)), n = axis === "c" ? m.C : m.R;
      const cl = clusters(ctl.map(pos));
      if (cl.length < 2) return null;
      const ctlPos = new Set(ctl.map(pos));
      const blankPos = new Set(m.wells.map((w, i) => (w.t === "blank" ? pos(i) : -1)).filter((x) => x >= 0));
      const ranges = []; let start = 0;
      cl.forEach((c, k) => {
        let end = c[c.length - 1];
        while (end + 1 < n && blankPos.has(end + 1) && !ctlPos.has(end + 1)) end++;   // blank logo depois do controle
        if (k === cl.length - 1) end = n - 1;
        ranges.push([start, end]); start = end + 1;
      });
      const name = (v) => (axis === "c" ? String(v + 1) : ROWS[v]);
      return ranges.map(([a0, b0]) => all.filter((i) => pos(i) >= a0 && pos(i) <= b0)).filter((sel) => sel.length).map((sel, k) => {
        const ps = sel.map(pos);
        return { label: `duplicata ${k + 1} (${axis === "c" ? "col." : "linhas"} ${name(Math.min(...ps))}–${name(Math.max(...ps))})`, sel };
      });
    };
    return tryAxis("c") || tryAxis("r");
  }

  /* ================= cálculo ================= */
  function compute(a, ctx) {
    const { rec, vals } = ctx || S();
    if (!rec) return null;
    const wells = rec.map.wells, C = rec.map.C;
    const dens = new Set(wells.filter((w) => (w.t === "cell" || w.t === "ctl") && w.g).map((w) => w.g));
    const multiD = dens.size > 1;
    const ex = new Set(a.excl || []);
    const sel = a.sel.filter((i) => wells[i] && wells[i].t !== "pbs").sort((x, y) => (x % C) - (y % C) || x - y);
    const groups = new Map();
    const blanksSel = [], blankItemsSel = [];
    sel.forEach((i) => {
      const w = wells[i], v = vals[i];
      if (w.t === "blank") { if (v !== null) { blankItemsSel.push({ i, v, ex: ex.has(i) }); if (!ex.has(i)) blanksSel.push(v); } return; }
      if (w.t !== "cell" && w.t !== "ctl") return;
      const cc = w.t === "ctl";
      const key = cc ? "CC" + (multiD ? "|" + w.g : "") : "S:" + (w.s || "col" + w.c) + (multiD ? "|" + w.g : "");
      const label = (cc ? "Controle celular" : w.s || `Amostra (col. ${w.c})`) + (multiD && w.g ? ` · ${w.g}` : "");
      if (!groups.has(key)) groups.set(key, { key, def: label, cc, g: w.g || "", raw: [], items: [] });
      if (v !== null) { groups.get(key).items.push({ i, v, ex: ex.has(i) }); if (!ex.has(i)) groups.get(key).raw.push(v); }
    });
    let blankWells = blanksSel, blankFrom = "sel", blankItems = blankItemsSel;
    if (!blankItemsSel.length) {
      blankItems = wells.map((w, i) => (w.t === "blank" && vals[i] !== null ? { i, v: vals[i], ex: ex.has(i) } : null)).filter(Boolean);
      blankWells = blankItems.filter((x) => !x.ex).map((x) => x.v);
      blankFrom = blankItems.length ? "all" : "none";
    }
    const blankAuto = blankWells.length ? blankWells.reduce((s, v) => s + v, 0) / blankWells.length : 0;
    const blankSd = blankWells.length > 1 ? Math.sqrt(blankWells.reduce((s, v) => s + (v - blankAuto) ** 2, 0) / (blankWells.length - 1)) : null;
    const blankCv = blankSd !== null && blankAuto > 0 ? blankSd / blankAuto : null;
    const cvmaxB = num(a.cvmax) !== null ? num(a.cvmax) : 50;
    const blankWarn = num(a.blank) === null && blankCv !== null && blankCv * 100 > cvmaxB;
    let blankSus = null;
    if (blankWarn && blankWells.length >= 3) {
      const live = blankItems.filter((x) => !x.ex), med = live.map((x) => x.v).sort((p, q) => p - q)[live.length >> 1];
      blankSus = live.reduce((b, x) => (Math.abs(x.v - med) > Math.abs(b.v - med) ? x : b)).i;
    }
    const blankMan = num(a.blank);
    const blank = blankMan !== null ? blankMan : blankAuto;
    const cvmax = num(a.cvmax) !== null ? num(a.cvmax) : 50;
    const G = [...groups.values()].sort((x, y) => x.cc - y.cc);
    G.forEach((g) => {
      g.label = (a.names[g.key] || "").trim() || g.def;
      g.v = g.raw.map((x) => x - blank);
      g.n = g.v.length;
      g.mean = g.n ? g.v.reduce((s, x) => s + x, 0) / g.n : null;
      g.sd = g.n > 1 ? Math.sqrt(g.v.reduce((s, x) => s + (x - g.mean) ** 2, 0) / (g.n - 1)) : null;
      g.cv = g.sd !== null && g.mean > 0 ? g.sd / g.mean : g.sd !== null ? Infinity : null;
      g.warn = g.cv !== null && g.cv * 100 > cvmax;   // CV (DP ÷ média do grupo) acima do limite escolhido
      // poço mais afastado da mediana (sugestão de discrepante)
      g.sus = null;
      if (g.warn && g.n >= 3) {
        const live = g.items.filter((x) => !x.ex), med = live.map((x) => x.v).sort((p, q) => p - q)[live.length >> 1];
        g.sus = live.reduce((b, x) => (Math.abs(x.v - med) > Math.abs(b.v - med) ? x : b)).i;
      }
    });
    const ccs = G.filter((g) => g.cc && g.n);
    const ccAll = ccs.length ? ccs.flatMap((g) => g.v) : [];
    const ccMeanAll = ccAll.length ? ccAll.reduce((s, x) => s + x, 0) / ccAll.length : null;
    G.forEach((g) => {
      const ref = multiD ? ccs.find((c) => c.g === g.g) : null;
      const m = ref ? ref.mean : ccMeanAll;
      g.pct = m && g.mean !== null ? (g.mean * 100) / m : null;
      g.sdp = m && g.sd !== null ? (g.sd * 100) / m : null;
    });
    // ANOVA + Tukey
    const T = G.filter((g) => g.n >= 2);
    let stats = null;
    if (T.length >= 2) {
      const N = T.reduce((s, g) => s + g.n, 0), k = T.length;
      const grand = T.reduce((s, g) => s + g.mean * g.n, 0) / N;
      const ssb = T.reduce((s, g) => s + g.n * (g.mean - grand) ** 2, 0);
      const ssw = T.reduce((s, g) => s + g.v.reduce((t, x) => t + (x - g.mean) ** 2, 0), 0);
      const d1 = k - 1, d2 = N - k;
      if (d2 >= 2 && ssw > 0) {
        const msw = ssw / d2, F = ssb / d1 / msw, p = pF(F, d1, d2);
        const ord = T.slice().sort((x, y) => y.mean - x.mean);
        const sig = ord.map(() => Array(k).fill(false)), pairs = [];
        for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
          const q = Math.abs(ord[i].mean - ord[j].mean) / Math.sqrt((msw / 2) * (1 / ord[i].n + 1 / ord[j].n));
          const pij = 1 - ptukey(q, k, d2);
          sig[i][j] = sig[j][i] = pij < 0.05;
          pairs.push([ord[i].label, ord[j].label, pij]);
        }
        const L = letters(k, sig);
        ord.forEach((g, i) => (g.auto = L[i]));
        const eta2 = ssb / (ssb + ssw), f2 = eta2 / (1 - eta2);
        const power = anovaPower(f2, N, d1, d2, 0.05);
        const nNeed = power < 0.8 ? nForPower(f2, k, 0.8, 0.05) : null;
        const nNow = Math.round(N / k);
        stats = { F, p, d1, d2, pairs, eta2, f: Math.sqrt(f2), power, k, nNow, nNeed };
      }
    }
    G.forEach((g) => (g.letter = a.letters[g.key] !== undefined ? a.letters[g.key] : g.auto || ""));
    return { cvmax, warnN: G.filter((g) => g.warn).length + (blankWarn ? 1 : 0), exN: ex.size, G, blank, blankAuto, blankN: blankWells.length, blankItems, blankSd, blankCv, blankWarn, blankSus, blankFrom, blankMan, stats, hasCC: ccs.length > 0, multiD };
  }

  /* ================= gráfico ================= */
  function wrap(g, text, maxW) {
    const words = String(text).split(/\s+/), lines = [];
    let cur = "";
    words.forEach((w) => { const t = cur ? cur + " " + w : w; if (g.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; } });
    if (cur) lines.push(cur);
    return lines;
  }
  function draw(cv, a, res, scale) {
    const W = 900, H = 560, g = cv.getContext("2d");
    cv.width = W * scale; cv.height = H * scale;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    const F = "Arial, Helvetica, sans-serif";
    const G = res ? res.G.filter((x) => x.pct !== null) : [];
    if (!G.length) {
      g.fillStyle = "#8a948e"; g.font = `15px ${F}`; g.textAlign = "center";
      g.fillText(res && !res.hasCC ? "Marque os poços de Controle Celular nesta análise para calcular a viabilidade." : "Sem dados para o gráfico nesta parte da placa.", W / 2, H / 2);
      return;
    }
    const top = a.title ? 70 : 34, left = 92, right = 28;
    const slot = (W - left - right) / G.length;
    g.font = `14px ${F}`;
    const labs = G.map((x) => wrap(g, x.label, slot - 8).slice(0, 4));
    const nl = Math.max(...labs.map((l) => l.length));
    const bottom = 24 + nl * 17 + 40;
    const ph = H - top - bottom, y0 = H - bottom;
    const peak = Math.max(...G.map((x) => x.pct + (x.sdp || 0)));
    let ymax = Math.max(10, +a.ymax || 170);
    if (peak + 12 > ymax) ymax = Math.ceil((peak + 15) / 20) * 20;
    const step = ymax <= 60 ? 10 : ymax <= 250 ? 20 : 50;
    const Y = (v) => y0 - (v / ymax) * ph;
    // título
    if (a.title) { g.fillStyle = "#111"; g.font = `bold 19px ${F}`; g.textAlign = "center"; g.fillText(a.title, left + (W - left - right) / 2, 36); }
    // eixos
    g.strokeStyle = "#111"; g.lineWidth = 1.3; g.fillStyle = "#111";
    g.beginPath(); g.moveTo(left, top - 6); g.lineTo(left, y0); g.lineTo(W - right, y0); g.stroke();
    g.font = `13px ${F}`; g.textAlign = "right"; g.textBaseline = "middle";
    for (let v = 0; v <= ymax + 1e-9; v += step) { const y = Y(v); g.beginPath(); g.moveTo(left - 6, y); g.lineTo(left, y); g.stroke(); g.fillText(String(v), left - 10, y); }
    g.save(); g.translate(26, top + ph / 2); g.rotate(-Math.PI / 2); g.textAlign = "center"; g.font = `15px ${F}`; g.fillText("Viabilidade celular (%)", 0, 0); g.restore();
    // barras
    const [fill, stroke] = BAR[a.color] || BAR.azul;
    const bw = Math.min(70, slot * 0.58);
    G.forEach((x, i) => {
      const cx = left + slot * (i + 0.5), yt = Y(x.pct);
      g.fillStyle = fill; g.fillRect(cx - bw / 2, yt, bw, y0 - yt);
      if (a.color === "contorno") { g.strokeStyle = stroke; g.lineWidth = 1.5; g.strokeRect(cx - bw / 2, yt, bw, y0 - yt); }
      let ytop = yt;
      if (x.sdp) {
        const ye = Y(x.pct + x.sdp), cap = bw * 0.36;
        g.strokeStyle = "#111"; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(cx, yt); g.lineTo(cx, ye); g.moveTo(cx - cap / 2, ye); g.lineTo(cx + cap / 2, ye); g.stroke();
        ytop = ye;
      }
      if (x.letter) { g.fillStyle = "#111"; g.font = `bold 15px ${F}`; g.textAlign = "center"; g.textBaseline = "bottom"; g.fillText(x.letter, cx, ytop - 5); }
      // marca do eixo e nome
      g.strokeStyle = "#111"; g.lineWidth = 1.3; g.beginPath(); g.moveTo(cx, y0); g.lineTo(cx, y0 + 5); g.stroke();
      g.fillStyle = "#111"; g.font = `14px ${F}`; g.textAlign = "center"; g.textBaseline = "top";
      labs[i].forEach((l, k) => g.fillText(l, cx, y0 + 10 + k * 17));
    });
    if (a.xlab) { g.font = `15px ${F}`; g.textAlign = "center"; g.textBaseline = "bottom"; g.fillStyle = "#111"; g.fillText(a.xlab, left + (W - left - right) / 2, H - 10); }
  }

  /* ================= interface ================= */
  function selGrid(a) {
    const { rec } = S(); const m = rec.map, set = new Set(a.sel);
    let h = `<div class="acg" style="--cols:${m.C}"><span></span>${Array.from({ length: m.C }, (_, c) => `<span class="ag-lab">${c + 1}</span>`).join("")}`;
    for (let r = 0; r < m.R; r++) {
      h += `<span class="ag-lab">${ROWS[r]}</span>`;
      for (let c = 0; c < m.C; c++) {
        const i = r * m.C + c, w = m.wells[i];
        if (!["cell", "ctl", "blank"].includes(w.t)) { h += `<span class="acw off"></span>`; continue; }
        const lab = w.t === "ctl" ? "CC" : w.t === "blank" ? "B" : (String(w.s || "").match(/(\d+)$/) || [, String(w.s || "").slice(0, 3)])[1] || "";
        h += `<span class="acw t-${w.t}${set.has(i) ? " on" : ""}${(a.excl || []).includes(i) ? " ex" : ""}" data-w="${i}" title="${w.id}">${esc(lab)}</span>`;
      }
    }
    return h + "</div>";
  }
  // linha do blank na tabela (mesmo formato das amostras, com fundo próprio; não entra no gráfico nem na estatística)
  // tabela própria do blank, acima da tabela dos grupos (a média aqui é a leitura direta, que é descontada dos grupos)
  function blankTable(a, res, editable) {
    if (!res.blankItems || !res.blankItems.length) return "";
    const { rec } = editable ? S() : { rec: null };
    const wid = (i) => (rec ? rec.map.wells[i].id : "");
    const n = res.blankN, tot = res.blankItems.length;
    const note = res.blankMan !== null ? ' <small class="bl-note">(não usado: foi digitado outro valor)</small>' : res.blankFrom === "all" ? ' <small class="bl-note">(da placa toda)</small>' : "";
    const w = res.blankWarn, cvTxt = res.blankCv === null ? "—" : nf(res.blankCv * 100, 1);
    const alert = w ? `<span class="ac-alert" title="CV acima do limite de ${nf(res.cvmax, 0)} %">⚠</span>` : "";
    const nTxt = `${n}${tot > n ? `<small class="ac-exn">/${tot}</small>` : ""}`;
    const head = `<thead><tr><th>Blank</th><th>n</th><th>Abs. média</th><th>DP</th><th title="Coeficiente de variação = DP ÷ média">CV %</th>${editable ? "<th></th>" : ""}</tr></thead>`;
    if (!editable) return `<div class="ac-tw"><table class="ac-t ac-bt">${head}<tbody><tr class="bl${w ? " warn" : ""}"><td>${alert}Blank${note}</td><td>${nTxt}</td><td>${nf(res.blankAuto, 3)}</td><td>${nf(res.blankSd, 3)}</td><td class="${w ? "cvw" : ""}">${cvTxt}</td></tr></tbody></table></div>`;
    const open = w || openRows.has(a.id + "__blank");
    const chips = res.blankItems.map((x) => `<button type="button" class="ac-chip${x.ex ? " ex" : ""}${x.i === res.blankSus ? " sus" : ""}" data-ex="${x.i}" title="${x.ex ? "Incluir de volta" : "Excluir este poço"}">${wid(x.i)} <b>${nf(x.v, 3)}</b></button>`).join("");
    return `<div class="ac-tw"><table class="ac-t ac-bt">${head}<tbody>
      <tr class="bl${w ? " warn" : ""}"><td>${alert}<span class="bl-name">Blank</span>${note}</td><td>${nTxt}</td><td>${nf(res.blankAuto, 3)}</td><td>${nf(res.blankSd, 3)}</td><td class="${w ? "cvw" : ""}">${cvTxt}</td>
        <td><button type="button" class="link-btn" data-rowopen="__blank">${open ? "fechar" : "poços"}</button></td></tr>
      ${open ? `<tr class="ac-wrow bl${w ? " warn" : ""}"><td colspan="6">${w ? `<span class="ac-wmsg">⚠ CV do blank de ${cvTxt} %, acima do limite de ${nf(res.cvmax, 0)} %. Confira e exclua os poços discrepantes${res.blankSus !== null ? " — o mais afastado está destacado" : ""}:</span>` : '<span class="ac-wmsg ok">Clique num poço para excluí-lo da média do blank (clique de novo para incluir):</span>'}<div class="ac-chips">${chips}</div></td></tr>` : ""}
      </tbody></table></div>`;
  }
  // ordem nas tabelas e no texto: controle celular primeiro, depois as amostras
  const tableOrder = (G) => [...G.filter((g) => g.cc), ...G.filter((g) => !g.cc)];
  // linhas prontas para o texto do artigo: "Grupo: 140,7 % ± 29,2 % (A)"
  function textBlock(res) {
    const G = tableOrder(res.G).filter((g) => g.pct !== null);
    if (!G.length) return "";
    const ns = [...new Set(G.map((g) => g.n))];
    const lines = G.map((g) => `${g.label}: ${nf(g.pct, 1)} % ± ${nf(g.sdp, 1)} %${g.letter ? ` (${g.letter})` : ""}${ns.length > 1 ? ` · n = ${g.n}` : ""}`);
    const cap = `Viabilidade celular em relação ao controle (média ± DP${ns.length === 1 ? `, n = ${ns[0]} poços por grupo` : ""})${res.stats && G.some((g) => g.letter) ? ". Letras iguais indicam ausência de diferença estatística (ANOVA de uma via + Tukey, p < 0,05)" : ""}.`;
    return `<div class="ac-text">
      <p class="ac-text-cap">${esc(cap)}</p><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
      ${res.stats ? `<p class="ac-text-cap ac-text-st">${esc(anovaTxt(res.stats))}.</p>` : ""}</div>`;
  }
  // efeito e poder: "η² = 0,83; f de Cohen = 2,21; poder = 1,00"
  const pTxt = (p) => (p < 0.001 ? "p < 0,001" : "p = " + nf(p, 3));
  const powTxt = (x) => (x > 0.999 ? "> 0,99" : "= " + nf(x, 2));
  const effTxt = (st) => `η² = ${nf(st.eta2, 2)}; f de Cohen = ${nf(st.f, 2)}; poder (1 − β) ${powTxt(st.power)}`;
  const anovaTxt = (st) => `ANOVA de uma via: F(${st.d1}, ${st.d2}) = ${nf(st.F, 2)}; ${pTxt(st.p)}; ${effTxt(st)}`;
  // sugestão de tamanho amostral quando o poder fica abaixo de 0,80
  const nNeedHtml = (st) => (st.nNeed == null ? "" : `<div class="st-nneed">⚠ Poder abaixo de 0,80. Para atingir <b>poder de 0,80</b> com o efeito observado (f = ${nf(st.f, 2)}, ${st.k} grupos, α = 0,05), seriam necessários <b>${isFinite(st.nNeed) ? st.nNeed + " poços por grupo" : "mais de 200 poços por grupo"}</b>${isFinite(st.nNeed) ? ` (hoje: ${st.nNow})` : " — o efeito é pequeno demais para ser detectado com um número viável de réplicas"}. <small>Estimativa baseada no efeito desta leitura; para planejar o próximo experimento, use de preferência o efeito que se espera encontrar. <button type="button" class="link-btn" data-samp-f="${st.f.toFixed(3)}" data-samp-k="${st.k}">abrir na calculadora de tamanho amostral</button></small></div>`);
  const effLevel = (st) => (st.eta2 >= 0.14 ? "grande" : st.eta2 >= 0.06 ? "médio" : st.eta2 >= 0.01 ? "pequeno" : "muito pequeno");
  const helpHtml = (st) => `<details class="st-help"><summary>Como interpretar η², f de Cohen e poder</summary>
    <table class="st-help-t"><thead><tr><th>Índice</th><th>O que mede</th><th>Referência (Cohen, 1988)</th></tr></thead><tbody>
    <tr><td>η² (eta ao quadrado)</td><td>parte da variação das leituras explicada pelos grupos (0 a 1)</td><td>~0,01 pequeno · ~0,06 médio · ≥ 0,14 grande</td></tr>
    <tr><td>f de Cohen</td><td>o mesmo efeito, na escala usada para poder e tamanho de amostra (G*Power)</td><td>~0,10 pequeno · ~0,25 médio · ≥ 0,40 grande</td></tr>
    <tr><td>Poder (1 − β)</td><td>chance de o teste detectar a diferença, com α = 0,05</td><td>≥ 0,80 adequado · 0,50–0,80 limitado · &lt; 0,50 baixo</td></tr></tbody></table>
    <p>Nesta análise o efeito é <b>${effLevel(st)}</b>${st.p >= 0.05 ? (st.power < 0.8 ? ". Como o resultado não foi significativo e o poder ficou abaixo de 0,80, não dá para concluir que os grupos são iguais: o experimento pode não ter tido sensibilidade (poucas réplicas ou CV alto)." : ". O resultado não foi significativo com poder adequado, o que reforça a ausência de diferença relevante.") : ". Com p &lt; 0,05 o poder observado tende a sair alto, pois é calculado a partir do mesmo resultado; para o artigo, o tamanho do efeito (η² ou f) é a informação mais útil."}</p>
    <p class="st-help-ref">Poder calculado pela distribuição F não central (λ = f² · N), como no G*Power. η² de uma ANOVA de uma via (igual ao η² parcial).</p></details>`;
  const pairsHtml = (st) => st.pairs.map(([x, y, p]) => `<span${p < 0.05 ? ' class="sg"' : ""}>${esc(x)} × ${esc(y)}: p ${p < 0.001 ? "< 0,001" : "= " + nf(p, 3)}${p < 0.05 ? " *" : ""}</span>`).join("");
  function resHtml(a, res) {
    if (!res) return "";
    const b = res.blankMan !== null ? `Blank descontado dos grupos: <b>${nf(res.blank, 3)}</b> (valor digitado)` :
      res.blankFrom === "none" ? "Sem poços de blank com leitura — nada é descontado" :
      `Blank descontado dos grupos: <b>${nf(res.blankAuto, 3)}</b> (média de ${res.blankN} poços ${res.blankFrom === "all" ? "da placa toda, pois não há blank nesta parte" : "desta parte"})`;
    const { rec } = S();
    const rows = tableOrder(res.G).map((g) => {
      const open = g.warn || openRows.has(a.id + g.key);
      const chips = g.items.map((x) => `<button type="button" class="ac-chip${x.ex ? " ex" : ""}${x.i === g.sus ? " sus" : ""}" data-ex="${x.i}" title="${x.ex ? "Incluir de volta" : "Excluir este poço"}">${rec.map.wells[x.i].id} <b>${nf(x.v, 3)}</b></button>`).join("");
      return `<tr class="${g.cc ? "cc" : ""}${g.warn ? " warn" : ""}">
        <td>${g.warn ? '<span class="ac-alert" title="CV acima do limite">⚠</span>' : ""}<input class="ac-name" data-name="${esc(g.key)}" value="${esc(g.label)}" placeholder="${esc(g.def)}" /></td>
        <td>${g.n}${g.items.length > g.n ? `<small class="ac-exn">/${g.items.length}</small>` : ""}</td><td>${nf(g.mean, 3)}</td><td>${nf(g.sd, 3)}</td><td><b>${nf(g.pct, 1)}</b></td><td>${nf(g.sdp, 1)}</td><td class="${g.warn ? "cvw" : ""}">${g.cv === null || !isFinite(g.cv) ? "—" : nf(g.cv * 100, 1)}</td>
        <td><input class="ac-let" data-let="${esc(g.key)}" value="${esc(g.letter)}" maxlength="6" /></td>
        <td><button type="button" class="link-btn" data-rowopen="${esc(g.key)}">${open ? "fechar" : "poços"}</button></td></tr>
        ${open ? `<tr class="ac-wrow${g.warn ? " warn" : ""}"><td colspan="9">
          ${g.warn && !(g.mean > 0) ? `<span class="ac-wmsg">⚠ A média deste grupo, depois de descontar o blank, ficou zero ou negativa: o CV não pode ser calculado. Confira os poços do grupo e os do blank:</span>` : g.warn ? `<span class="ac-wmsg">⚠ CV de ${nf(g.cv * 100, 1)} %, acima do limite de ${nf(res.cvmax, 0)} %. Confira e exclua os poços discrepantes${g.sus !== null ? " — o mais afastado está destacado" : ""}:</span>` : '<span class="ac-wmsg ok">Clique num poço para excluí-lo do cálculo (clique de novo para incluir):</span>'}
          <div class="ac-chips">${chips}</div></td></tr>` : ""}`;
    }).join("");
    const st = res.stats;
    return `
      <div class="ac-blank"><span>${b}</span>
        <label>usar outro valor <input class="ac-bman" data-f="blank" value="${esc(a.blank)}" placeholder="auto" inputmode="decimal" /></label>
        <label title="CV = desvio padrão ÷ média do grupo (já sem o blank)">alertar quando CV &gt; <input class="ac-bman ac-cvmax" data-f="cvmax" value="${esc(a.cvmax ?? 50)}" inputmode="decimal" /> %</label></div>
      ${res.warnN ? `<p class="ac-warn big">⚠ ${res.warnN === 1 ? "1 grupo tem" : res.warnN + " grupos têm"} CV acima de ${nf(res.cvmax, 0)} %. Veja os poços do grupo destacado e exclua as leituras discrepantes.</p>` : ""}
      ${res.exN ? `<p class="ac-exinfo">${res.exN} ${res.exN === 1 ? "poço excluído" : "poços excluídos"} desta análise. <button type="button" class="link-btn" data-exall>incluir todos de volta</button></p>` : ""}
      ${res.hasCC ? "" : '<p class="ac-warn">Esta parte da placa não tem poços de Controle Celular (CC); a viabilidade não pode ser calculada.</p>'}
      ${blankTable(a, res, true)}
      <div class="ac-tw"><table class="ac-t">
        <thead><tr><th>Grupo (nome no gráfico)</th><th>n</th><th>Abs. média<small>− blank</small></th><th>DP</th><th>Viabilidade %</th><th>DP %</th><th title="Coeficiente de variação = DP ÷ média do grupo">CV %</th><th>Letra</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div class="ac-stat">${st ? `ANOVA de uma via: F(${st.d1}, ${st.d2}) = ${nf(st.F, 2)}, <b>${pTxt(st.p)}</b>${st.p < 0.05 ? " — há diferença entre os grupos." : " — sem diferença significativa entre os grupos."}
        <br>Tamanho do efeito: <b>η² = ${nf(st.eta2, 2)}</b> (${effLevel(st)}) · <b>f de Cohen = ${nf(st.f, 2)}</b> · <b>poder (1 − β) ${powTxt(st.power)}</b>${nNeedHtml(st)}<br>
        Letras pelo teste de Tukey (p &lt; 0,05): grupos com a mesma letra não diferem entre si.
        <button type="button" class="link-btn" data-relet>recalcular letras</button>
        <button type="button" class="link-btn" data-pairs>ver comparações</button>
        <div class="ac-pairs" hidden>${pairsHtml(st)}</div>${helpHtml(st)}`
        : "Estatística: são necessários pelo menos 2 grupos com 2 ou mais poços."}</div>
      ${textBlock(res)}`;
  }
  function cardHtml(a, k) {
    return `<div class="ac-card" data-an="${a.id}">
      <div class="ac-head">
        <input class="ac-title" data-f="name" value="${esc(a.name)}" aria-label="Nome da análise" />
        ${an.length > 1 ? '<button type="button" class="link-btn" data-rm>remover análise</button>' : ""}
      </div>
      <div class="ac-selwrap">
        <div>
          <span class="ac-lab">Parte da placa nesta análise <em>(clique ou arraste para marcar/desmarcar)</em></span>
          <div class="ac-pre">
            <button type="button" data-pre="all">toda a placa</button><button type="button" data-pre="top">linhas A–D</button><button type="button" data-pre="bottom">linhas E–H</button>
            <button type="button" data-pre="left">colunas 1–6</button><button type="button" data-pre="right">colunas 7–12</button><button type="button" data-pre="none">nenhum</button>
            ${(blocks() || []).map((b, k) => `<button type="button" class="dup" data-blk="${k}">${b.label}</button>`).join("")}
          </div>
          <div class="ac-sel">${selGrid(a)}</div>
        </div>
      </div>
      <div class="ac-res"></div>
      <div class="ac-chart">
        <div class="ac-opts">
          <label>Título <input data-f="title" value="${esc(a.title)}" placeholder="(opcional)" /></label>
          <label>Eixo X <input data-f="xlab" value="${esc(a.xlab)}" /></label>
          <label>Y máx. (%) <input data-f="ymax" value="${esc(a.ymax)}" inputmode="numeric" class="sm" /></label>
          <label>Barras <select data-f="color">${Object.keys(BAR).map((c) => `<option value="${c}"${c === a.color ? " selected" : ""}>${{ azul: "azul", cinza: "cinza", preto: "preto", verde: "verde", contorno: "brancas c/ contorno" }[c]}</option>`).join("")}</select></label>
        </div>
        <canvas class="ac-cv" width="900" height="560"></canvas>
        <div class="ac-dl">
          <button type="button" class="btn-primary sm" data-png>Baixar gráfico (PNG)</button>
          <button type="button" class="btn-clear sm" data-csv>Baixar tabela (CSV)</button>
        </div>
      </div>
    </div>`;
  }
  const cache = new Map();
  const openRows = new Set();
  function refreshCard(a) {
    const el = list.querySelector(`[data-an="${a.id}"]`); if (!el) return;
    const res = compute(a); cache.set(a.id, res);
    el.querySelector(".ac-sel").innerHTML = selGrid(a);
    el.querySelector(".ac-res").innerHTML = resHtml(a, res);
    redraw(a);
  }
  function redraw(a) {
    const el = list.querySelector(`[data-an="${a.id}"]`); if (!el) return;
    draw(el.querySelector(".ac-cv"), a, cache.get(a.id), 2);
  }
  function render() {
    if (!S().rec) { list.innerHTML = ""; return; }
    if (!an.length) an = [newAn()];
    list.innerHTML = an.map(cardHtml).join("");
    an.forEach(refreshCard);
  }
  const anOf = (el) => an.find((x) => x.id === el.closest("[data-an]").dataset.an);

  $("#acAdd").addEventListener("click", () => {
    const { rec } = S(); if (!rec) return;
    const m = rec.map, sel = allWells();
    // se só há uma análise com a placa toda: divide pelas duplicatas detectadas (posição dos controles) ou em metades
    if (an.length === 1 && an[0].sel.length === sel.length) {
      const bl = blocks();
      const base = { color: an[0].color, ymax: an[0].ymax, xlab: an[0].xlab };
      if (bl && bl.length >= 2) {
        const first = an[0];
        an = bl.map((b, k) => Object.assign(k === 0 ? first : newAn(), base, { sel: b.sel.slice(), name: "Análise " + (k + 1) + " · " + b.label, excl: k === 0 ? (first.excl || []).filter((i) => b.sel.includes(i)) : [] }));
        H().toast(`Encontrei ${bl.length} conjuntos com controle próprio (${bl.map((b) => b.label.replace(/^duplicata \d+ \((.*)\)$/, "$1")).join(" e ")}). Cada um virou uma análise; ajuste os poços se precisar.`);
      } else {
        const half = Math.ceil(m.R / 2);
        an[0].sel = sel.filter((i) => Math.floor(i / m.C) < half);
        an.push(Object.assign(newAn(sel.filter((i) => Math.floor(i / m.C) >= half)), base));
        if (/^Análise 1$/.test(an[0].name)) an[0].name = "Análise 1 (linhas A–" + ROWS[half - 1] + ")";
        an[1].name = "Análise 2 (linhas " + ROWS[half] + "–" + ROWS[m.R - 1] + ")";
        H().toast("A placa foi dividida em metade de cima e de baixo. Se as duplicatas estiverem em colunas, use os botões de colunas ou marque os poços.");
      }
    } else an.push(newAn());
    render();
  });
  const H = () => window.HistAPI;

  list.addEventListener("input", (e) => {
    const t = e.target, a = t.closest("[data-an]") && anOf(t); if (!a) return;
    if (t.dataset.f) {
      a[t.dataset.f] = t.value;
      if (t.dataset.f === "blank" || t.dataset.f === "cvmax") { const f = t.dataset.f; refreshCard(a); const n = list.querySelector(`[data-an="${a.id}"] [data-f="${f}"]`); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
      else redraw(a);
      return;
    }
    if (t.dataset.name !== undefined) { a.names[t.dataset.name] = t.value; const g = cache.get(a.id).G.find((x) => x.key === t.dataset.name); if (g) g.label = t.value.trim() || g.def; redraw(a); }
    if (t.dataset.let !== undefined) { a.letters[t.dataset.let] = t.value.trim(); const g = cache.get(a.id).G.find((x) => x.key === t.dataset.let); if (g) g.letter = t.value.trim(); redraw(a); }
  });
  list.addEventListener("change", (e) => { const t = e.target; if (t.matches("select[data-f]")) { anOf(t)[t.dataset.f] = t.value; redraw(anOf(t)); } });
  list.addEventListener("click", async (e) => {
    const t = e.target, card = t.closest("[data-an]"); if (!card) return;
    const a = anOf(t), { rec } = S(), m = rec.map, all = allWells();
    if (t.closest("[data-rm]")) { if ((await window.ask(`Remover "${a.name}"?`))) { an = an.filter((x) => x !== a); render(); } return; }
    const pre = t.closest("[data-pre]");
    if (pre) {
      const half = Math.ceil(m.R / 2), hc = Math.ceil(m.C / 2), r = (i) => Math.floor(i / m.C), c = (i) => i % m.C;
      a.sel = { all, none: [], top: all.filter((i) => r(i) < half), bottom: all.filter((i) => r(i) >= half), left: all.filter((i) => c(i) < hc), right: all.filter((i) => c(i) >= hc) }[pre.dataset.pre];
      card.querySelector(".ac-sel").innerHTML = selGrid(a); refreshCard(a); return;
    }
    if (t.closest("[data-relet]")) { a.letters = {}; refreshCard(a); return; }
    const blk = t.closest("[data-blk]");
    if (blk) { const b = (blocks() || [])[+blk.dataset.blk]; if (b) { a.sel = b.sel.slice(); refreshCard(a); } return; }
    const exb = t.closest("[data-ex]");
    if (exb) { const i = +exb.dataset.ex; a.excl = a.excl || []; a.excl = a.excl.includes(i) ? a.excl.filter((x) => x !== i) : [...a.excl, i]; refreshCard(a); return; }
    if (t.closest("[data-exall]")) { a.excl = []; refreshCard(a); return; }
    const ro = t.closest("[data-rowopen]");
    if (ro) { const k = a.id + ro.dataset.rowopen; openRows.has(k) ? openRows.delete(k) : openRows.add(k); refreshCard(a); return; }
    if (t.closest("[data-pairs]")) { const p = card.querySelector(".ac-pairs"); p.hidden = !p.hidden; return; }
    if (t.closest("[data-png]")) { downloadPng(a); return; }
    if (t.closest("[data-csv]")) { downloadCsv(a); return; }
  });
  // marcar poços arrastando (mouse e toque)
  let paint = null;
  list.addEventListener("pointerdown", (e) => {
    const w = e.target.closest(".acw[data-w]"); if (!w) return;
    e.preventDefault();
    const a = anOf(w); paint = { a, on: !w.classList.contains("on"), card: w.closest("[data-an]"), changed: false };
    apply(w);
  });
  function apply(w) {
    if (!paint || !w || !paint.card.contains(w)) return;
    const i = +w.dataset.w, has = paint.a.sel.includes(i);
    if (paint.on && !has) paint.a.sel.push(i); else if (!paint.on && has) paint.a.sel = paint.a.sel.filter((x) => x !== i); else return;
    w.classList.toggle("on", paint.on); paint.changed = true;
  }
  document.addEventListener("pointermove", (e) => { if (!paint) return; const el = document.elementFromPoint(e.clientX, e.clientY); apply(el && el.closest(".acw[data-w]")); });
  document.addEventListener("pointerup", () => { if (!paint) return; const p = paint; paint = null; if (p.changed) refreshCard(p.a); });

  /* ================= downloads ================= */
  const fileBase = (a) => {
    const { rec } = S();
    return ["viabilidade", rec && rec.lin, a.name].filter(Boolean).join("_").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w-]+/g, "_").replace(/_+/g, "_").slice(0, 80);
  };
  function downloadPng(a) {
    const cv = document.createElement("canvas");
    draw(cv, a, cache.get(a.id) || compute(a), 3);
    cv.toBlob((b) => { const u = URL.createObjectURL(b); const l = document.createElement("a"); l.href = u; l.download = fileBase(a) + ".png"; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); }, "image/png");
  }
  function downloadCsv(a) {
    const res = cache.get(a.id) || compute(a); if (!res) return;
    const n3 = (v) => (v === null || !isFinite(v) ? "" : v.toFixed(3).replace(".", ",")), n1 = (v) => (v === null || !isFinite(v) ? "" : v.toFixed(2).replace(".", ","));
    const q = (t) => `"${String(t).replace(/"/g, '""')}"`;
    const L = [[q(a.name)], [q("Blank usado"), n3(res.blank)], [q("Limite de CV para alerta (%)"), n1(res.cvmax)], [], ["Grupo", "n", "Abs. média (− blank)", "DP", "Viabilidade %", "DP %", "CV %", "Letra", "Valores (− blank)", "Poços excluídos"].map(q)];
    if (res.blankItems && res.blankItems.length) L.push([q("Blank (leitura)"), res.blankN, n3(res.blankAuto), n3(res.blankSd), "", "", res.blankCv === null ? "" : n1(res.blankCv * 100), "", q(res.blankItems.filter((x) => !x.ex).map((x) => x.v.toFixed(3).replace(".", ",")).join(" ; ")), q(res.blankItems.filter((x) => x.ex).map((x) => S().rec.map.wells[x.i].id).join(", "))]);
    tableOrder(res.G).forEach((g) => L.push([q(g.label), g.n, n3(g.mean), n3(g.sd), n1(g.pct), n1(g.sdp), g.cv === null || !isFinite(g.cv) ? "" : n1(g.cv * 100), q(g.letter), q(g.v.map((x) => x.toFixed(3).replace(".", ",")).join(" ; ")), q(g.items.filter((x) => x.ex).map((x) => S().rec.map.wells[x.i].id).join(", "))]));
    if (res.stats) {
      L.push([], [q("ANOVA de uma via"), q(`F(${res.stats.d1}, ${res.stats.d2})`), n3(res.stats.F), q("p"), res.stats.p.toFixed(4).replace(".", ",")], [q("Eta ao quadrado (η²)"), res.stats.eta2.toFixed(3).replace(".", ",")], [q("f de Cohen"), res.stats.f.toFixed(3).replace(".", ",")], [q("Poder (1 − β), α = 0,05"), res.stats.power.toFixed(3).replace(".", ",")], ...(res.stats.nNeed != null ? [[q("Poços por grupo para poder 0,80 (efeito observado)"), isFinite(res.stats.nNeed) ? res.stats.nNeed : q("> 200")]] : []), [q("Tukey"), q("Grupo 1"), q("Grupo 2"), q("p")]);
      res.stats.pairs.forEach(([x, y, p]) => L.push(["", q(x), q(y), p.toFixed(4).replace(".", ",")]));
    }
    const blob = new Blob(["﻿" + L.map((r) => r.join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const u = URL.createObjectURL(blob); const l = document.createElement("a"); l.href = u; l.download = fileBase(a) + ".csv"; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000);
  }

  /* ================= integração ================= */
  document.addEventListener("absdata", () => { if (!S().rec) return; if (!list.children.length) render(); else an.forEach(refreshCard); });
  window.StatLib = { anovaPower, fCrit, pF, lgamma };   // usado pela calculadora de tamanho amostral
  // resumo estatístico de cada análise de uma leitura salva (para usar como estudo piloto)
  window.AbsPilot = (abs, plate) => {
    if (!abs || !Array.isArray(abs.an) || !plate || !plate.map) return [];
    const ctx = { rec: plate, vals: abs.values.map((v) => (v === null || v === undefined ? null : +v)) };
    const DEF = { blank: "", names: {}, letters: {}, excl: [], cvmax: 50, ymax: 170, title: "", color: "azul", xlab: "Grupos" };
    return abs.an.map((a0) => { const a = { ...DEF, ...a0 }, res = compute(a, ctx); return res ? { name: a.name, stats: res.stats, groups: res.G.filter((g) => g.n).map((g) => ({ label: g.label, n: g.n, mean: g.mean, sd: g.sd, pct: g.pct, sdp: g.sdp, cc: g.cc })) } : null; }).filter(Boolean);
  };
  window.AbsCalc = {
    set(saved) { an = Array.isArray(saved) ? saved.map((x) => ({ ...newAn(), ...x, names: { ...(x.names || {}) }, letters: { ...(x.letters || {}) }, excl: [...(x.excl || [])] })) : []; list.innerHTML = ""; if (S().rec) render(); },
    get() {
      if (!S().rec) return null;
      const details = [], viab = [];
      an.forEach((a) => {
        const res = compute(a); if (!res) return;
        details.push([`Viabilidade · ${a.name}`, null], ["Blank subtraído", nf(res.blank, 3)]);
        res.G.forEach((g) => { if (g.pct !== null) { details.push([g.label, `${nf(g.pct, 1)} % ± ${nf(g.sdp, 1)}${g.letter ? "  (" + g.letter + ")" : ""}  · n = ${g.n}${g.cv !== null && isFinite(g.cv) ? " · CV " + nf(g.cv * 100, 1) + " %" : ""}${g.warn ? "  ⚠ acima do limite de " + nf(res.cvmax, 0) + " %" : ""}`]); } });
        if ((a.excl || []).length) details.push(["Poços excluídos", a.excl.map((i) => S().rec.map.wells[i].id).join(", ")]);
        if (res.stats) details.push(["ANOVA", `F(${res.stats.d1}, ${res.stats.d2}) = ${nf(res.stats.F, 2)} · ${pTxt(res.stats.p)} · η² = ${nf(res.stats.eta2, 2)} · f = ${nf(res.stats.f, 2)} · poder ${powTxt(res.stats.power)}`]);
        viab.push(a);
      });
      return { an: an.map((a) => ({ ...a })), details, summary: an.length ? [["Análises de viabilidade", String(an.length)]] : [] };
    },
    // resultados só para visualização (histórico): tabela + gráfico, sem downloads
    resultsHtml(abs, plate) {
      if (!abs || !Array.isArray(abs.an) || !abs.an.length || !plate || !plate.map) return "";
      const ctx = { rec: plate, vals: abs.values.map((v) => (v === null || v === undefined ? null : +v)) };
      const DEF = { blank: "", names: {}, letters: {}, excl: [], cvmax: 50, ymax: 170, title: "", color: "azul", xlab: "Grupos" };
      return `<div class="hres">` + abs.an.map((a0) => {
        const a = { ...DEF, ...a0 }, res = compute(a, ctx);
        if (!res) return "";
        const cv = document.createElement("canvas"); draw(cv, a, res, 2);
        const img = cv.toDataURL("image/png");
        const ex = (a.excl || []).map((i) => plate.map.wells[i] && plate.map.wells[i].id).filter(Boolean);
        const st = res.stats;
        return `<div class="hres-an">
          <div class="hmap-title mono">${esc(a.name.toUpperCase())}</div>
          <div class="hres-img"><img src="${img}" alt="Gráfico de viabilidade — ${esc(a.name)}" draggable="false" oncontextmenu="return false" /></div>
          ${blankTable(a, res, false)}
          <div class="ac-tw"><table class="ac-t hres-t"><thead><tr><th>Grupo</th><th>n</th><th>Abs. média<small>− blank</small></th><th>DP</th><th>Viabilidade %</th><th>DP %</th><th>CV %</th><th>Letra</th></tr></thead><tbody>
          ${tableOrder(res.G).map((g) => `<tr class="${g.cc ? "cc" : ""}${g.warn ? " warn" : ""}"><td>${g.warn ? `<span class="ac-alert" title="CV acima do limite de ${nf(res.cvmax, 0)} %">⚠</span>` : ""}${esc(g.label)}</td><td>${g.n}</td><td>${nf(g.mean, 3)}</td><td>${nf(g.sd, 3)}</td><td><b>${nf(g.pct, 1)}</b></td><td>${nf(g.sdp, 1)}</td><td class="${g.warn ? "cvw" : ""}">${g.cv === null || !isFinite(g.cv) ? "—" : nf(g.cv * 100, 1)}</td><td><b>${esc(g.letter)}</b></td></tr>`).join("")}
          </tbody></table></div>
          <p class="hres-note">Blank subtraído: ${nf(res.blank, 3)}${ex.length ? ` · poços excluídos: ${esc(ex.join(", "))}` : ""}${st ? `<br>ANOVA de uma via: F(${st.d1}, ${st.d2}) = ${nf(st.F, 2)}, ${pTxt(st.p)}${st.p < 0.05 ? " — há diferença entre os grupos" : " — sem diferença significativa entre os grupos"} · letras pelo teste de Tukey (p &lt; 0,05)<br>Tamanho do efeito: η² = ${nf(st.eta2, 2)} (${effLevel(st)}) · f de Cohen = ${nf(st.f, 2)} · poder (1 − β) ${powTxt(st.power)}` : ""}</p>
          ${st ? nNeedHtml(st) + helpHtml(st) : ""}
          ${textBlock(res)}
          ${st ? `<details class="hres-pairs"><summary>Comparações entre os grupos (Tukey)</summary><p class="hres-note">Cada par de grupos e o valor de p. Em negrito e com * os pares com diferença significativa (p &lt; 0,05).</p><div class="ac-pairs">${pairsHtml(st)}</div></details>` : ""}
          </div>`;
      }).join("") + `</div>`;
    },
    _test: { ptukey, pF, anovaPower, fCrit, nForPower, letters, compute: (a) => compute(a), state: () => an },
  };
})();
