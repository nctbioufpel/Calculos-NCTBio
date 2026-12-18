/* =========================================================
   Cálculo do tamanho amostral (a priori)
   - ANOVA de uma via (efeitos fixos, k grupos) — efeito f de Cohen
   - Dois grupos independentes (teste t bicaudal) — efeito d de Cohen (f = d/2)
   - poder pela distribuição F não central (λ = f² · N), como no G*Power
   - efeito informado direto, por médias esperadas + DP, por η² ou por estudo piloto (leitura salva)
   - texto pronto para a seção de métodos
   ========================================================= */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const wrap = $("#sampWrap");
  if (!wrap) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const num = (t) => { const n = parseFloat(String(t ?? "").replace(",", ".")); return isFinite(n) ? n : null; };
  const nf = (n, d = 2) => (n === null || n === undefined || !isFinite(n) ? "—" : n.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const fmtDate = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
  const L = () => window.StatLib;

  const DEF = () => ({
    test: "anova", mode: "f", f: "0,25", d: "0,5", eta: "0,06", k: "4", means: ["", "", "", ""], sd: "", m1: "", m2: "",
    alpha: "0,05", power: "0,80", loss: "0", pilot: "", g1: "0", g2: "1",
  });
  const st = {
    test: "anova", mode: "f", f: "0,25", d: "0,5", eta: "0,06", k: "4", means: ["", "", "", ""], sd: "", m1: "", m2: "",
    alpha: "0,05", power: "0,80", loss: "0", pilot: "", g1: "0", g2: "1",
  };

  /* ---------- efeito ---------- */
  const classF = (f0) => { const f = Math.round(f0 * 100) / 100; return f >= 0.4 ? "grande" : f >= 0.25 ? "médio" : f >= 0.1 ? "pequeno" : "muito pequeno"; };
  const classD = (d0) => { const d = Math.round(d0 * 100) / 100; return d >= 0.8 ? "grande" : d >= 0.5 ? "médio" : d >= 0.2 ? "pequeno" : "muito pequeno"; };
  function pilots() {
    const H = window.HistAPI; if (!H || !window.AbsPilot) return [];
    const all = H.list();
    const out = [];
    all.filter((r) => r.type === "abs" && r.abs && Array.isArray(r.abs.an)).sort((a, b) => (b.data + b.ts).localeCompare(a.data + a.ts)).forEach((r) => {
      const plate = all.find((x) => x.id === r.abs.ref);
      window.AbsPilot(r.abs, plate).forEach((p, i) => out.push({ key: r.id + "|" + i, label: `${fmtDate(r.data)} · ${r.lin || "—"}${r.obs ? " · " + r.obs.slice(0, 30) : ""} · ${p.name}`, ...p }));
    });
    return out;
  }
  function effect() {
    const k2 = st.test === "t";
    if (st.mode === "pilot") {
      const p = pilots().find((x) => x.key === st.pilot);
      if (!p) return { err: "Escolha uma leitura salva para usar como piloto." };
      if (k2) {
        const a = p.groups[+st.g1], b = p.groups[+st.g2];
        if (!a || !b || a === b) return { err: "Escolha dois grupos diferentes." };
        if (!(a.n > 1 && b.n > 1)) return { err: "Os grupos precisam ter pelo menos 2 poços." };
        const sp = Math.sqrt(((a.n - 1) * a.sd ** 2 + (b.n - 1) * b.sd ** 2) / (a.n + b.n - 2));
        if (!(sp > 0)) return { err: "Desvio padrão zero nos grupos escolhidos." };
        const d = Math.abs(a.mean - b.mean) / sp;
        return { k: 2, d, f: d / 2, src: `estudo piloto (${p.label}: ${a.label} × ${b.label}; médias ${nf(a.mean, 3)} e ${nf(b.mean, 3)}, DP combinado ${nf(sp, 3)})` };
      }
      if (!p.stats) return { err: "Esta análise não tem estatística (são necessários 2 ou mais grupos com 2 ou mais poços)." };
      return { k: p.stats.k, f: p.stats.f, src: `estudo piloto (${p.label}; η² = ${nf(p.stats.eta2, 2)})` };
    }
    if (k2) {
      if (st.mode === "means") {
        const m1 = num(st.m1), m2 = num(st.m2), sd = num(st.sd);
        if (m1 === null || m2 === null || !(sd > 0)) return { err: "Informe as duas médias esperadas e o desvio padrão." };
        const d = Math.abs(m1 - m2) / sd;
        return { k: 2, d, f: d / 2, src: `médias esperadas de ${nf(m1, 2)} e ${nf(m2, 2)} com desvio padrão de ${nf(sd, 2)}` };
      }
      const d = num(st.d); if (!(d > 0)) return { err: "Informe o d de Cohen (maior que zero)." };
      return { k: 2, d, f: d / 2, src: "" };
    }
    const k = Math.round(num(st.k) || 0);
    if (st.mode === "means") {
      const ms = st.means.map(num).filter((x) => x !== null), sd = num(st.sd);
      if (ms.length < 2 || !(sd > 0)) return { err: "Informe pelo menos 2 médias esperadas e o desvio padrão comum." };
      const mu = ms.reduce((a, b) => a + b, 0) / ms.length;
      const sm = Math.sqrt(ms.reduce((a, b) => a + (b - mu) ** 2, 0) / ms.length);
      if (!(sm > 0)) return { err: "As médias esperadas são iguais: não há efeito a detectar." };
      return { k: ms.length, f: sm / sd, src: `médias esperadas de ${ms.map((m) => nf(m, 2)).join("; ")} com desvio padrão comum de ${nf(sd, 2)}` };
    }
    if (!(k >= 2)) return { err: "Informe o número de grupos (2 ou mais)." };
    if (st.mode === "eta") {
      const e = num(st.eta); if (!(e > 0 && e < 1)) return { err: "η² deve ficar entre 0 e 1." };
      return { k, f: Math.sqrt(e / (1 - e)), src: `η² = ${nf(e, 2)}` };
    }
    const f = num(st.f); if (!(f > 0)) return { err: "Informe o f de Cohen (maior que zero)." };
    return { k, f, src: "" };
  }

  /* ---------- tamanho amostral ---------- */
  const powerAt = (f2, k, n, a) => { const N = n * k; return L().anovaPower(f2, N, k - 1, N - k, a); };
  function solve(f, k, alpha, target) {
    const f2 = f * f;
    if (powerAt(f2, k, 2, alpha) >= target) return 2;
    let lo = 2, hi = 4;
    while (powerAt(f2, k, hi, alpha) < target) { lo = hi; hi *= 2; if (hi > 100000) return Infinity; }
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (powerAt(f2, k, m, alpha) >= target) hi = m; else lo = m; }
    return hi;
  }

  /* ---------- interface ---------- */
  const seg = (name, opts, cur) => `<div class="seg samp-seg">${opts.map(([v, t]) => `<button type="button" class="${v === cur ? "on" : ""}" data-sv="${name}" data-val="${v}">${t}</button>`).join("")}</div>`;
  const inp = (key, ph, w, val) => `<input class="samp-in" data-sk="${key}" value="${esc(val ?? st[key])}" placeholder="${esc(ph || "")}" inputmode="decimal" style="${w ? `width:${w}px` : ""}" />`;
  function effectInputs() {
    const t = st.test === "t";
    if (st.mode === "pilot") {
      const ps = pilots();
      if (!ps.length) return `<p class="samp-note">Nenhuma leitura de absorbância com análise salva no histórico ainda.</p>`;
      if (!ps.some((p) => p.key === st.pilot)) st.pilot = "";
      const p = ps.find((x) => x.key === st.pilot);
      return `<label class="lf-field samp-wide"><span>Leitura salva usada como estudo piloto</span><select data-sk="pilot"><option value="">Selecione uma leitura…</option>${ps.map((x) => `<option value="${esc(x.key)}"${x.key === st.pilot ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select></label>
        ${t && p ? `<div class="samp-row"><label class="lf-field"><span>Grupo 1</span><select data-sk="g1">${p.groups.map((g, i) => `<option value="${i}"${String(i) === st.g1 ? " selected" : ""}>${esc(g.label)}</option>`).join("")}</select></label>
          <label class="lf-field"><span>Grupo 2</span><select data-sk="g2">${p.groups.map((g, i) => `<option value="${i}"${String(i) === st.g2 ? " selected" : ""}>${esc(g.label)}</option>`).join("")}</select></label></div>` : ""}
        <p class="samp-note">O efeito é calculado a partir das absorbâncias (sem o blank) e da variação entre os poços dessa leitura. Um piloto pequeno pode superestimar o efeito; se possível, prefira um valor um pouco menor (mais conservador).</p>`;
    }
    if (st.mode === "means") {
      if (t) return `<div class="samp-row"><label class="lf-field"><span>Média esperada · grupo 1</span>${inp("m1", "ex.: 100")}</label><label class="lf-field"><span>Média esperada · grupo 2</span>${inp("m2", "ex.: 70")}</label><label class="lf-field"><span>Desvio padrão esperado</span>${inp("sd", "ex.: 20")}</label></div>
        <p class="samp-note">Use a mesma unidade nos três campos (ex.: viabilidade em %, ou absorbância). Exemplo: detectar queda de 100 % para 70 % (limite da ISO 10993-5) com DP de 20 %.</p>`;
      return `<div class="samp-means">${st.means.map((m, i) => `<label class="lf-field"><span>Média esperada · grupo ${i + 1}</span><input class="samp-in" data-mi="${i}" value="${esc(m)}" inputmode="decimal" placeholder="—" /></label>`).join("")}</div>
        <div class="samp-row"><button type="button" class="link-btn" data-madd>+ grupo</button>${st.means.length > 2 ? '<button type="button" class="link-btn" data-mdel>− grupo</button>' : ""}
        <label class="lf-field"><span>Desvio padrão comum esperado</span>${inp("sd", "ex.: 20")}</label></div>
        <p class="samp-note">f = desvio padrão das médias esperadas ÷ desvio padrão dentro dos grupos. Use a mesma unidade em todos os campos (ex.: viabilidade em %).</p>`;
    }
    if (st.mode === "eta") return `<div class="samp-row"><label class="lf-field"><span>η² esperado</span>${inp("eta", "ex.: 0,14")}</label><label class="lf-field"><span>Número de grupos (k)</span>${inp("k", "4", 70)}</label></div>
      <p class="samp-note">Referência (Cohen, 1988): η² ≈ 0,01 pequeno · 0,06 médio · 0,14 grande.</p>`;
    const key = t ? "d" : "f", pre = t ? [["0,2", "pequeno"], ["0,5", "médio"], ["0,8", "grande"]] : [["0,10", "pequeno"], ["0,25", "médio"], ["0,40", "grande"]];
    return `<div class="samp-row"><label class="lf-field"><span>${t ? "d de Cohen" : "f de Cohen"}</span>${inp(key, t ? "0,5" : "0,25")}</label>
      ${t ? "" : `<label class="lf-field"><span>Número de grupos (k)</span>${inp("k", "4", 70)}</label>`}
      <div class="samp-pre"><span>Referência (Cohen, 1988):</span>${pre.map(([v, l]) => `<button type="button" data-pre-eff="${v}">${l} · ${v}</button>`).join("")}</div></div>`;
  }
  function render() {
    const t = st.test === "t";
    if (t && st.mode === "eta") st.mode = "f";
    wrap.innerHTML = `
      <div class="step"><span class="step-n mono">01</span><div class="step-body">
        <span class="step-title">Desenho do estudo</span>
        ${seg("test", [["anova", "Vários grupos · ANOVA de uma via"], ["t", "Dois grupos · teste t (ex.: material × controle)"]], st.test)}
      </div></div>
      <div class="step"><span class="step-n mono">02</span><div class="step-body">
        <span class="step-title">Tamanho do efeito esperado</span>
        ${seg("mode", [["f", t ? "Valor de d" : "Valor de f"], ["means", "Médias esperadas + DP"], ...(t ? [] : [["eta", "η²"]]), ["pilot", "Leitura anterior (piloto)"]], st.mode)}
        <div class="samp-eff">${effectInputs()}</div>
      </div></div>
      <div class="step"><span class="step-n mono">03</span><div class="step-body">
        <span class="step-title">Critérios</span>
        <div class="samp-row">
          <label class="lf-field"><span>Nível de significância (α)</span><select data-sk="alpha">${["0,01", "0,05", "0,10"].map((v) => `<option${v === st.alpha ? " selected" : ""}>${v}</option>`).join("")}</select></label>
          <label class="lf-field"><span>Poder desejado (1 − β)</span><select data-sk="power">${["0,80", "0,85", "0,90", "0,95"].map((v) => `<option${v === st.power ? " selected" : ""}>${v}</option>`).join("")}</select></label>
          <label class="lf-field"><span>Perdas/exclusões previstas (%)</span>${inp("loss", "0", 90)}</label>
        </div>
        <p class="samp-note">${t ? "Teste bicaudal." : "ANOVA de uma via, efeitos fixos, grupos do mesmo tamanho."} Perdas: acrescenta réplicas para compensar poços ou experimentos que precisem ser excluídos.</p>
      </div></div>
      <div class="samp-res" id="sampRes"></div>
      <div class="actions"><button type="button" class="btn-clear" data-clear="samp">
        <svg viewBox="0 0 24 24" fill="none"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        Limpar campos</button></div>`;
    results();
  }
  function results() {
    const box = $("#sampRes", wrap); if (!box) return;
    if (!L()) { box.innerHTML = ""; return; }
    const e = effect();
    if (e.err) { box.innerHTML = `<div class="samp-card"><p class="samp-err">${esc(e.err)}</p></div>`; return; }
    const t = st.test === "t", alpha = num(st.alpha), target = num(st.power), loss = Math.min(90, Math.max(0, num(st.loss) || 0));
    const n = solve(e.f, e.k, alpha, target);
    if (!isFinite(n)) { box.innerHTML = `<div class="samp-card"><p class="samp-err">O efeito informado é pequeno demais: seriam necessárias mais de 100.000 réplicas por grupo.</p></div>`; return; }
    const N = n * e.k, f2 = e.f * e.f, pw = powerAt(f2, e.k, n, alpha), lam = f2 * N, d1 = e.k - 1, d2 = N - e.k, Fc = L().fCrit(d1, d2, alpha);
    const nAdj = loss ? Math.ceil(n / (1 - loss / 100)) : n, NAdj = nAdj * e.k;
    const effName = t ? `d de Cohen = ${nf(e.d, 2)} (${classD(e.d)})` : `f de Cohen = ${nf(e.f, 2)} (${classF(e.f)})`;
    // curva de poder
    const nMax = Math.max(10, Math.min(200, n * 2 + 2));
    const step = Math.max(1, Math.round(nMax / 40));
    const curve = []; for (let x = 2; x <= nMax; x += step) curve.push([x, powerAt(f2, e.k, x, alpha)]);
    if (!curve.some((c) => c[0] === n)) { curve.push([n, pw]); curve.sort((a, b) => a[0] - b[0]); }
    const tbl = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30].filter((x) => x <= Math.max(30, n)).concat([n]).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
    const pct = (x) => nf(x * 100, 0) + " %";
    const methods = t
      ? `O tamanho amostral foi estimado a priori para a comparação entre dois grupos independentes (teste t bicaudal), considerando tamanho de efeito d de Cohen = ${nf(e.d, 2)} (efeito ${classD(e.d)}, segundo Cohen, 1988)${e.src ? `, estimado a partir de ${e.src}` : ""}, nível de significância α = ${st.alpha} e poder de ${pct(target)}. O cálculo, baseado na distribuição não central (equivalente ao G*Power; Faul et al., 2007), indicou ${n} réplicas por grupo (N total = ${N}; poder atingido = ${nf(pw, 3)}).`
      : `O tamanho amostral foi estimado a priori para ANOVA de uma via com efeitos fixos, com ${e.k} grupos, considerando tamanho de efeito f de Cohen = ${nf(e.f, 2)} (efeito ${classF(e.f)}, segundo Cohen, 1988)${e.src ? `, estimado a partir de ${e.src}` : ""}, nível de significância α = ${st.alpha} e poder de ${pct(target)}. O cálculo, baseado na distribuição F não central (λ = f² · N; equivalente ao G*Power; Faul et al., 2007), indicou ${n} réplicas por grupo (N total = ${N}; poder atingido = ${nf(pw, 3)}).`;
    const methods2 = loss ? ` Considerando ${nf(loss, 0)} % de possíveis perdas ou exclusões, foram planejadas ${nAdj} réplicas por grupo (N total = ${NAdj}).` : "";
    box.innerHTML = `
      <div class="samp-card">
        <div class="samp-big">
          <div><span>Réplicas por grupo</span><b>${loss ? nAdj : n}</b>${loss ? `<small>${n} + perdas de ${nf(loss, 0)} %</small>` : ""}</div>
          <div><span>Total (N)</span><b>${loss ? NAdj : N}</b><small>${e.k} grupos</small></div>
          <div><span>Poder atingido</span><b>${nf(pw, 3)}</b><small>alvo ${st.power}</small></div>
        </div>
        <div class="samp-src">Efeito usado: <b>${effName}</b> — ${e.src ? esc(e.src) : "valor informado"} <span class="samp-src-tab">(aba “${{ f: t ? "Valor de d" : "Valor de f", means: "Médias esperadas + DP", eta: "η²", pilot: "Leitura anterior (piloto)" }[st.mode]}”)</span></div>
        <div class="samp-par">${effName} · α = ${st.alpha} · ${t ? `t crítico = ${nf(Math.sqrt(Fc), 3)} · δ = ${nf(Math.sqrt(lam), 3)} · gl = ${d2}` : `F crítico = ${nf(Fc, 3)} · λ = ${nf(lam, 2)} · gl = ${d1}, ${d2}`}</div>
        <div class="samp-curve"><canvas width="760" height="300"></canvas></div>
        <div class="ac-tw"><table class="ac-t samp-t"><thead><tr><th>Réplicas por grupo</th>${tbl.map((x) => `<th class="${x === n ? "hl" : ""}">${x}</th>`).join("")}</tr></thead>
          <tbody><tr><td>Poder</td>${tbl.map((x) => { const p = powerAt(f2, e.k, x, alpha); return `<td class="${x === n ? "hl" : ""}${p >= target ? " ok" : ""}">${nf(p, 2)}</td>`; }).join("")}</tr></tbody></table></div>
        <div class="ac-text samp-text"><p class="ac-text-cap">Texto para a seção de métodos</p><p class="samp-meth">${esc(methods + methods2)}</p>
          <p class="ac-text-cap samp-ref">Referências: Cohen J. Statistical power analysis for the behavioral sciences. 2nd ed. Hillsdale (NJ): Lawrence Erlbaum; 1988. · Faul F, Erdfelder E, Lang AG, Buchner A. G*Power 3: a flexible statistical power analysis program for the social, behavioral, and biomedical sciences. Behav Res Methods. 2007;39(2):175-91.</p></div>
        <div class="samp-warn"><b>Unidade de réplica:</b> para publicação, o "n" costuma ser o de <b>experimentos independentes</b> (placas em dias ou passagens diferentes), não o de poços da mesma placa. Poços da mesma placa são réplicas técnicas; tratá-los como n independente é considerado pseudorreplicação.</div>
      </div>`;
    drawCurve($(".samp-curve canvas", box), curve, n, pw, target);
  }
  function drawCurve(cv, pts, n, pw, target) {
    const W = 760, H = 300, sc = 2, g = cv.getContext("2d");
    cv.width = W * sc; cv.height = H * sc; g.setTransform(sc, 0, 0, sc, 0, 0);
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    const l = 56, r = 20, t = 18, b = 44, pw2 = W - l - r, ph = H - t - b;
    const xMax = pts[pts.length - 1][0], X = (x) => l + ((x - 2) / Math.max(1, xMax - 2)) * pw2, Y = (y) => t + (1 - y) * ph;
    const F = "Arial, Helvetica, sans-serif";
    g.strokeStyle = "#e3e6e1"; g.lineWidth = 1; g.font = `11px ${F}`; g.fillStyle = "#555"; g.textAlign = "right"; g.textBaseline = "middle";
    for (let y = 0; y <= 1.0001; y += 0.2) { g.beginPath(); g.moveTo(l, Y(y)); g.lineTo(W - r, Y(y)); g.stroke(); g.fillText(nf(y, 1), l - 6, Y(y)); }
    g.textAlign = "center"; g.textBaseline = "top";
    const xs = Math.max(1, Math.ceil((xMax - 2) / 10));
    for (let x = 2; x <= xMax; x += xs) g.fillText(String(x), X(x), H - b + 6);
    g.fillText("Réplicas por grupo", l + pw2 / 2, H - 16);
    g.save(); g.translate(14, t + ph / 2); g.rotate(-Math.PI / 2); g.fillText("Poder (1 − β)", 0, 0); g.restore();
    g.strokeStyle = "#c58a1e"; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(l, Y(target)); g.lineTo(W - r, Y(target)); g.stroke(); g.setLineDash([]);
    g.strokeStyle = "#2e6b5e"; g.lineWidth = 2.2; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.stroke();
    g.fillStyle = "#1e3f38"; g.beginPath(); g.arc(X(n), Y(pw), 5, 0, 2 * Math.PI); g.fill();
    g.font = `bold 12px ${F}`; g.textAlign = X(n) > W - 140 ? "right" : "left"; g.textBaseline = "bottom";
    g.fillText(`n = ${n} · poder ${nf(pw, 2)}`, X(n) + (g.textAlign === "left" ? 8 : -8), Y(pw) - 6);
  }

  /* ---------- eventos ---------- */
  wrap.addEventListener("click", (e) => {
    if (e.target.closest('[data-clear="samp"]')) { Object.assign(st, DEF()); render(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    const b = e.target.closest("[data-sv]");
    if (b) { st[b.dataset.sv] = b.dataset.val; render(); return; }
    const p = e.target.closest("[data-pre-eff]");
    if (p) { st[st.test === "t" ? "d" : "f"] = p.dataset.preEff; render(); return; }
    if (e.target.closest("[data-madd]")) { if (st.means.length < 12) st.means.push(""); render(); return; }
    if (e.target.closest("[data-mdel]")) { st.means.pop(); render(); return; }
  });
  wrap.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.mi !== undefined) { st.means[+t.dataset.mi] = t.value; results(); return; }
    if (t.dataset.sk && t.tagName === "INPUT") { st[t.dataset.sk] = t.value; results(); }
  });
  wrap.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.sk && t.tagName === "SELECT") { st[t.dataset.sk] = t.value; if (t.dataset.sk === "pilot") { st.g1 = "0"; st.g2 = "1"; render(); } else results(); }
  });
  document.addEventListener("viewchange", (e) => { if (e.detail === "samp") render(); });
  // atalho a partir de uma análise: abre a calculadora com o efeito observado
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-samp-f]"); if (!b) return;
    Object.assign(st, { test: "anova", mode: "f", f: String(b.dataset.sampF).replace(".", ","), k: b.dataset.sampK || st.k });
    location.hash = "#samp";
    setTimeout(render, 0);
  });
  window.SampleCalc = { render };
})();
