/* =========================================================
   Leitura de absorbância (citotoxicidade) — etapa 1
   - escolhe um plaqueamento do histórico (com mapa da placa)
   - envia 1 ou mais fotos da leitora; cada foto cobre uma parte
   - lê os números da foto (OCR, Tesseract.js) e preenche a tabela
   - tabela editável para conferência; salva no histórico
   ========================================================= */
(function () {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const view = $(".view-abs");
  if (!view) return;
  const ROWS = "ABCDEFGH";
  const COL = { A: "#cfe6c8", B: "#9cc3ec", C: "#f0c987", D: "#d5b3f0", E: "#8fd9d2", F: "#f2a7bd", G: "#d8e08a", H: "#e3e3e3" };
  const OCR = Object.assign({
    script: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
    workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
    corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1",
    langPath: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int",
  }, window.NCTBIO_OCR || {});

  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const fmtDate = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const canEdit = () => !window.Auth || window.Auth.canEdit();
  const H = () => window.HistAPI;

  /* ---------- estado ---------- */
  let rec = null;            // registro de plaqueamento escolhido
  let R = 8, C = 12;
  let vals = [];             // texto de cada poço (R*C)
  let flag = [];             // "" | "ocr" | "low"
  let imgs = [];             // {id, url, rot, part, r0, c0, nr, nc, status}
  let editId = null;         // leitura já salva que está sendo revista

  const wellType = (i) => (rec && rec.map ? rec.map.wells[i] : null);
  // leitura sempre com pelo menos 3 casas decimais (0,55 → 0,550); mais casas são mantidas
  const fmtAbs = (x) => {
    const raw = String(x ?? "").trim().replace(".", ",");
    const n = parseFloat(raw.replace(",", "."));
    if (raw === "" || !isFinite(n)) return raw;
    const dec = (raw.split(",")[1] || "").length;
    return n.toFixed(Math.max(3, dec)).replace(".", ",");
  };
  const parseVal = (t) => { const n = parseFloat(String(t || "").replace(",", ".")); return isFinite(n) ? n : null; };

  /* ---------- plaqueamento ---------- */
  function plateRecs() { return (H() ? H().list() : []).filter((r) => r.type === "plate" && r.map).sort((a, b) => (b.data + b.ts).localeCompare(a.data + a.ts)); }
  function fillRecSelect(selId) {
    const sel = $("#absRec");
    const list = plateRecs();
    sel.innerHTML = `<option value="">${list.length ? "Escolha o plaqueamento…" : "Nenhum plaqueamento com mapa da placa no histórico"}</option>` +
      list.map((r) => `<option value="${r.id}">${fmtDate(r.data)} · ${esc(r.lin || "Linhagem não informada")}${r.pass ? " P" + esc(r.pass) : ""}${r.obs ? " · " + esc(r.obs.slice(0, 40)) : ""} · ${r.map.f} poços</option>`).join("");
    if (selId !== undefined) sel.value = selId;
  }
  function setRec(id) {
    rec = plateRecs().find((r) => r.id === id) || null;
    view.classList.toggle("has-rec", !!rec);
    if (!rec) { $("#absRecInfo").innerHTML = ""; return; }
    R = rec.map.R; C = rec.map.C;
    vals = Array(R * C).fill(""); flag = Array(R * C).fill("");
    imgs.forEach((im) => URL.revokeObjectURL(im.url)); imgs = [];
    setEdit(null);
    if (window.AbsCalc) window.AbsCalc.set(null);
    $("#absRecInfo").innerHTML = `<div class="abs-rec">${H().mapHtml(rec.map)}</div>`;
    renderImgs(); renderGrid();
  }

  /* ---------- tabela ---------- */
  function cellStyle(i) {
    const w = wellType(i);
    if (!w) return "";
    if (w.t === "cell") return `--c:${COL[w.g] || "#cfe6c8"}`;
    if (w.t === "ctl") return `--c:${COL[w.g] || "#cfe6c8"}`;
    return "";
  }
  function renderGrid() {
    const g = $("#absGrid");
    let h = `<div class="ag" style="--cols:${C}"><span></span>${Array.from({ length: C }, (_, c) => `<span class="ag-lab">${c + 1}</span>`).join("")}`;
    for (let r = 0; r < R; r++) {
      h += `<span class="ag-lab">${ROWS[r]}</span>`;
      for (let c = 0; c < C; c++) {
        const i = r * C + c, w = wellType(i);
        const t = w ? w.t : "empty";
        const tip = w ? `${w.id} · ${t === "cell" ? (w.s || "Amostra") : { ctl: "Controle", blank: "Blank", pbs: "PBS", empty: "Vazio" }[t]}` : "";
        if (t === "pbs") { vals[i] = ""; flag[i] = ""; h += `<span class="ag-in ag-off" title="${esc(w.id)} · PBS (não lido)"></span>`; continue; }
        h += `<input class="ag-in t-${t}${flag[i] ? " f-" + flag[i] : ""}" data-ai="${i}" value="${esc(vals[i])}" inputmode="decimal" style="${cellStyle(i)}" title="${esc(tip)}" />`;
      }
    }
    g.innerHTML = h + "</div>";
    $("#absLegend").innerHTML = `<span><i class="lg t-cell"></i>Amostra</span><span><i class="lg t-ctl"></i>Controle</span><span><i class="lg t-blank"></i>Blank</span><span><i class="lg ag-off"></i>PBS (não lido)</span>
      <span><i class="lg f-ocr"></i>lido da foto</span><span><i class="lg f-low"></i>leitura duvidosa — confira</span><span><i class="lg f-bad"></i>valor inválido</span>`;
    status();
  }
  // limpa a tela toda (ao entrar e depois de salvar)
  function resetAll() {
    imgs.forEach((im) => URL.revokeObjectURL(im.url)); imgs = [];
    rec = null; vals = []; flag = [];
    view.classList.remove("has-rec");
    setEdit(null);
    $("#absRecInfo").innerHTML = ""; $("#absGrid").innerHTML = ""; $("#absStatus").innerHTML = ""; $("#absLegend").innerHTML = "";
    $("#absWl").value = ""; $("#absDate").value = ""; $("#absCond").value = "";   // dados da leitura sempre em branco numa leitura nova
    $("#absPaste").hidden = true; $("#absPasteTxt").value = "";
    renderImgs();
    fillRecSelect("");
    if (window.AbsCalc) window.AbsCalc.set(null);
  }
  let skipReset = false;
  const goAbs = () => { if (document.querySelector(".app").dataset.view !== "abs") skipReset = true; location.hash = "#abs"; };
  function setEdit(id) {
    editId = id;
    $("#absTitle").textContent = id ? "Editar leitura de absorbância" : "Leitura de absorbância";
    $("#absCancel").hidden = !id;
    $("#absRec").disabled = !!id;
    $("#absSave").lastChild.textContent = id ? " Salvar alterações da leitura" : " Salvar leitura no histórico";
  }
  const emit = () => document.dispatchEvent(new Event("absdata"));
  function status() {
    if (!rec) return;
    emit();
    const need = rec.map.wells.map((w, i) => (["cell", "ctl", "blank"].includes(w.t) ? i : -1)).filter((i) => i >= 0);
    const filled = need.filter((i) => parseVal(vals[i]) !== null).length;
    const bad = vals.filter((v) => v !== "" && parseVal(v) === null).length;
    const low = flag.filter((f) => f === "low").length;
    $$("#absGrid input.ag-in").forEach((el) => el.classList.toggle("f-bad", el.value !== "" && parseVal(el.value) === null));
    $("#absStatus").innerHTML = `${filled} de ${need.length} poços de amostra, controle e blank preenchidos` +
      (low ? ` · <b class="warn-t">${low} leituras duvidosas</b>` : "") + (bad ? ` · <b class="bad-t">${bad} valores inválidos</b>` : "");
  }
  $("#absGrid").addEventListener("change", (e) => {
    const el = e.target.closest("[data-ai]"); if (!el || el.value === "" || parseVal(el.value) === null) return;
    el.value = fmtAbs(el.value); vals[+el.dataset.ai] = el.value;
  });
  $("#absGrid").addEventListener("input", (e) => {
    const el = e.target.closest("[data-ai]"); if (!el) return;
    const i = +el.dataset.ai;
    el.value = el.value.replace(/[^\d.,-]/g, "");
    vals[i] = el.value; flag[i] = ""; el.classList.remove("f-ocr", "f-low");
    status();
  });
  // Enter / setas para navegar
  $("#absGrid").addEventListener("keydown", (e) => {
    const el = e.target.closest("[data-ai]"); if (!el) return;
    const i = +el.dataset.ai, r = Math.floor(i / C), c = i % C;
    let j = null;
    if (e.key === "Enter" || e.key === "ArrowRight") j = c < C - 1 ? i + 1 : (r < R - 1 ? i + 1 : null);
    if (e.key === "ArrowLeft") j = i > 0 ? i - 1 : null;
    if (e.key === "ArrowDown") j = r < R - 1 ? i + C : null;
    if (e.key === "ArrowUp") j = r > 0 ? i - C : null;
    if (j === null) return;
    if (e.key.startsWith("Arrow") && (e.key === "ArrowLeft" || e.key === "ArrowRight") && el.selectionStart !== el.selectionEnd) return;
    e.preventDefault();
    const step = j - i;
    let n = null;
    for (let k = j; k >= 0 && k < R * C; k += step) { n = $(`input[data-ai="${k}"]`); if (n) break; }
    if (n) { n.focus(); n.select(); }
  });
  $("#absClear").addEventListener("click", () => { vals = Array(R * C).fill(""); flag = Array(R * C).fill(""); renderGrid(); });

  /* ---------- colar ---------- */
  $("#absPasteBtn").addEventListener("click", () => { $("#absPaste").hidden = false; $("#absPasteTxt").focus(); });
  $("#absPasteCancel").addEventListener("click", () => ($("#absPaste").hidden = true));
  $("#absPasteGo").addEventListener("click", () => {
    const lines = $("#absPasteTxt").value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let r = 0;
    lines.forEach((l) => {
      let cells = l.split(/\t|;|\s{1,}/).filter((x) => x !== "");
      if (cells[0] && /^[A-Ha-h]$/.test(cells[0])) { r = ROWS.indexOf(cells[0].toUpperCase()); cells = cells.slice(1); }
      const nums = cells.filter((x) => /^-?\d+([.,]\d+)?$/.test(x));
      if (!nums.length || r >= R) return;
      nums.slice(0, C).forEach((v, c) => { const i = r * C + c, wt = wellType(i); if (wt && wt.t === "pbs") return; vals[i] = fmtAbs(v); flag[i] = ""; });
      r++;
    });
    $("#absPaste").hidden = true; $("#absPasteTxt").value = "";
    renderGrid();
  });

  /* ---------- fotos ---------- */
  const PARTS = [
    ["full", "Placa inteira (A1 – H12)"], ["top", "Metade superior (linhas A–D)"], ["bottom", "Metade inferior (linhas E–H)"],
    ["left", "Metade esquerda (colunas 1–6)"], ["right", "Metade direita (colunas 7–12)"], ["custom", "Personalizado…"],
  ];
  function region(im) {
    const hR = Math.ceil(R / 2), hC = Math.ceil(C / 2);
    switch (im.part) {
      case "top": return [0, 0, hR, C];
      case "bottom": return [hR, 0, R - hR, C];
      case "left": return [0, 0, R, hC];
      case "right": return [0, hC, R, C - hC];
      case "custom": return [im.r0, im.c0, Math.min(im.nr, R - im.r0), Math.min(im.nc, C - im.c0)];
      default: return [0, 0, R, C];
    }
  }
  function renderImgs() {
    $("#absImgs").innerHTML = imgs.map((im, k) => {
      const [r0, c0, nr, nc] = region(im);
      return `
      <div class="ai-card" data-im="${im.id}">
        <div class="ai-thumb"><img src="${im.url}" alt="Foto ${k + 1}" style="transform:rotate(${im.rot}deg)" /></div>
        <div class="ai-ctrl">
          <b>Foto ${k + 1}</b>
          <label class="lf-field"><span>Parte da placa nesta foto</span>
            <select data-impart>${PARTS.map(([v, t]) => `<option value="${v}"${v === im.part ? " selected" : ""}>${t}</option>`).join("")}</select></label>
          ${im.part === "custom" ? `<div class="ai-custom">
            <label>1ª linha <select data-imr0>${Array.from({ length: R }, (_, i) => `<option value="${i}"${i === im.r0 ? " selected" : ""}>${ROWS[i]}</option>`).join("")}</select></label>
            <label>1ª coluna <select data-imc0>${Array.from({ length: C }, (_, i) => `<option value="${i}"${i === im.c0 ? " selected" : ""}>${i + 1}</option>`).join("")}</select></label>
            <label>linhas <input data-imnr type="number" min="1" max="${R}" value="${im.nr}" /></label>
            <label>colunas <input data-imnc type="number" min="1" max="${C}" value="${im.nc}" /></label></div>` : ""}
          <small class="ai-reg">Preenche ${ROWS[r0]}${c0 + 1} a ${ROWS[r0 + nr - 1]}${c0 + nc} (${nr} × ${nc} poços)</small>
          <div class="ai-btns">
            <button type="button" class="btn-primary sm" data-imread>Ler valores</button>
            ${im.saved ? "" : '<button type="button" class="btn-clear sm" data-imrot title="Girar 90°">⟳ girar</button>'}
            ${im.saved ? `<a class="link-btn" href="${im.url}" target="_blank" rel="noopener">ampliar</a>` : ""}
            <button type="button" class="link-btn" data-imdel>remover</button>
          </div>
          <small class="ai-st" data-imst>${im.status || (im.saved ? "Foto salva com a leitura." : "")}</small>
        </div>
      </div>`;
    }).join("");
  }
  $("#absFiles").addEventListener("change", (e) => {
    const files = [...e.target.files]; e.target.value = "";
    files.forEach((f) => {
      const n = imgs.length;
      const part = files.length === 2 ? (n % 2 === 0 ? "left" : "right") : "full";
      imgs.push({ id: uid(), file: f, url: URL.createObjectURL(f), rot: 0, part, r0: 0, c0: 0, nr: R, nc: C, status: "" });
    });
    renderImgs();
  });
  const imOf = (el) => imgs.find((x) => x.id === el.closest("[data-im]").dataset.im);
  $("#absImgs").addEventListener("change", (e) => {
    const im = e.target.closest("[data-im]") && imOf(e.target); if (!im) return;
    if (e.target.matches("[data-impart]")) im.part = e.target.value;
    if (e.target.matches("[data-imr0]")) im.r0 = +e.target.value;
    if (e.target.matches("[data-imc0]")) im.c0 = +e.target.value;
    if (e.target.matches("[data-imnr]")) im.nr = Math.max(1, +e.target.value || 1);
    if (e.target.matches("[data-imnc]")) im.nc = Math.max(1, +e.target.value || 1);
    renderImgs();
  });
  $("#absImgs").addEventListener("click", async (e) => {
    const card = e.target.closest("[data-im]"); if (!card) return;
    const im = imOf(e.target);
    if (e.target.closest("[data-imrot]")) { im.rot = (im.rot + 90) % 360; renderImgs(); }
    if (e.target.closest("[data-imdel]")) {
      if (!(await window.ask(`Remover a Foto ${imgs.indexOf(im) + 1}? ${im.saved ? "Ela sai da leitura quando você salvar as alterações." : "Os valores já lidos dela continuam na tabela."}`))) return;
      URL.revokeObjectURL(im.url); imgs = imgs.filter((x) => x !== im); renderImgs();
    }
    if (e.target.closest("[data-imread]")) readImage(im);
  });

  /* ---------- OCR ---------- */
  let tessP = null, worker = null;
  function loadTess() {
    if (window.Tesseract) return Promise.resolve();
    if (!tessP) tessP = new Promise((res, rej) => { const s = document.createElement("script"); s.src = OCR.script; s.onload = res; s.onerror = () => rej(new Error("Não foi possível carregar o leitor de imagens (verifique a internet).")); document.head.appendChild(s); });
    return tessP;
  }
  async function getWorker(onProg) {
    await loadTess();
    if (worker) return worker;
    worker = await window.Tesseract.createWorker("eng", 1, {
      workerPath: OCR.workerPath, corePath: OCR.corePath, langPath: OCR.langPath,
      logger: (m) => onProg && onProg(m),
    });
    return worker;
  }
  // prepara a imagem: gira, amplia, tons de cinza, contraste (inverte se o fundo for escuro).
  // mode "bin": binariza com limiar local (bom para fotos de tela com brilho desigual)
  let srcImg = new Map();
  function loadImg(url) {
    if (srcImg.has(url)) return srcImg.get(url);
    const p = new Promise((res, rej) => { const i = new Image(); if (/^https?:/.test(url)) i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => rej(new Error("Imagem inválida.")); i.src = url; });
    srcImg.set(url, p); return p;
  }
  async function prepare(im, mode) {
    const img = await loadImg(im.url);
    const rot = im.rot % 180 !== 0;
    const w = rot ? img.height : img.width, h = rot ? img.width : img.height;
    const k = Math.min(3, Math.max(0.5, 2400 / Math.max(w, h)));
    const cv = document.createElement("canvas"); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    const g = cv.getContext("2d", { willReadFrequently: true });
    g.translate(cv.width / 2, cv.height / 2); g.rotate((im.rot * Math.PI) / 180);
    g.drawImage(img, (-img.width * k) / 2, (-img.height * k) / 2, img.width * k, img.height * k);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const W = cv.width, Hh = cv.height, d = g.getImageData(0, 0, W, Hh), p = d.data, N = W * Hh;
    const gray = new Float32Array(N); let sum = 0;
    for (let i = 0, j = 0; j < N; i += 4, j++) { const v = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; gray[j] = v; sum += v; }
    const inv = sum / N < 110;
    if (inv) for (let j = 0; j < N; j++) gray[j] = 255 - gray[j];
    if (mode === "bin") {
      // limiar adaptativo (média local por imagem integral)
      const S = new Float64Array((W + 1) * (Hh + 1));
      for (let y = 0; y < Hh; y++) { let row = 0; for (let x = 0; x < W; x++) { row += gray[y * W + x]; S[(y + 1) * (W + 1) + x + 1] = S[y * (W + 1) + x + 1] + row; } }
      const r = Math.max(8, Math.round(Math.min(W, Hh) / 30));
      for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(Hh, y + r + 1);
        const m = (S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
        const v = gray[y * W + x] < m - 12 ? 0 : 255, i = (y * W + x) * 4; p[i] = p[i + 1] = p[i + 2] = v;
      }
    } else {
      const hist = new Uint32Array(256); for (let j = 0; j < N; j++) hist[gray[j] | 0]++;
      let lo = 0, hi = 255, acc = 0;
      for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > N * 0.02) { lo = v; break; } }
      acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > N * 0.02) { hi = v; break; } }
      for (let j = 0, i = 0; j < N; j++, i += 4) { const v = Math.max(0, Math.min(255, ((gray[j] - lo) * 255) / Math.max(1, hi - lo))); p[i] = p[i + 1] = p[i + 2] = v; }
    }
    g.putImageData(d, 0, 0);
    return cv;
  }
  // agrupa coordenadas próximas (1D)
  function cluster(values, thr) {
    const s = values.slice().sort((a, b) => a - b);
    if (!s.length) return [];
    const groups = [[s[0]]];
    for (let i = 1; i < s.length; i++) { if (s[i] - s[i - 1] > thr) groups.push([]); groups[groups.length - 1].push(s[i]); }
    return groups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
  }
  // converte centros de grupos em índices de linha/coluna pelo espaçamento (tolera grupos faltando)
  function toIndex(centers, n) {
    if (centers.length <= 1) return (v) => 0;
    const diffs = centers.slice(1).map((c, i) => c - centers[i]);
    const mn = Math.min(...diffs);
    const base = diffs.filter((d) => d < mn * 1.5);
    let pitch = base.reduce((a, b) => a + b, 0) / base.length;
    let span = Math.round((centers[centers.length - 1] - centers[0]) / pitch) + 1;
    if (span > n) { pitch = (centers[centers.length - 1] - centers[0]) / (n - 1); span = n; }
    const c0 = centers[0];
    return (v) => Math.round((v - c0) / pitch);
  }
  function normToken(t) {
    t = String(t).trim().replace(/[Oo]/g, "0").replace(/[lI|]/g, "1").replace(/,/g, ".").replace(/\.+$/, "").replace(/^\.{2,}/, ".");
    if (/^\.\d{2,4}$/.test(t)) t = "0" + t;
    if (/^\d{4}$/.test(t) && +t[0] <= 3) t = t[0] + "." + t.slice(1);   // "0123" → "0.123" (ponto não lido)
    return /^\d\.\d{2,4}$/.test(t) ? t : null;
  }
  async function ocrPass(w, cv, psm) {
    await w.setParameters({ tessedit_char_whitelist: "0123456789.,", tessedit_pageseg_mode: psm });
    const { data } = await w.recognize(cv);
    const out = [];
    (data.words || []).forEach((wd) => {
      const v = normToken(wd.text); if (!v) return;
      const b = wd.bbox; out.push({ v, conf: wd.confidence, x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, h: b.y1 - b.y0, w: b.x1 - b.x0 });
    });
    return out;
  }
  // junta leituras de várias passadas: mesmo lugar → fica a de maior confiança (ou a que mais passadas concordam)
  function merge(lists) {
    const all = lists.flat(); if (!all.length) return [];
    const hMed = all.map((t) => t.h).sort((a, b) => a - b)[all.length >> 1];
    const out = [];
    all.forEach((t) => {
      const o = out.find((u) => Math.abs(u.x - t.x) < hMed * 1.2 && Math.abs(u.y - t.y) < hMed * 0.6);
      if (!o) { out.push({ ...t, votes: { [t.v]: t.conf } }); return; }
      o.votes[t.v] = (o.votes[t.v] || 0) + t.conf;
      const best = Object.entries(o.votes).sort((a, b) => b[1] - a[1])[0];
      o.v = best[0]; o.conf = Math.max(o.conf, t.conf);
      if (Object.keys(o.votes).length > 1) o.conf = Math.min(o.conf, 60);   // passadas discordaram → conferir
    });
    return out;
  }
  // corrige inclinação: mede o ângulo entre cada número e o vizinho à direita na mesma linha
  function deskew(toks, hMed) {
    const ang = [];
    toks.forEach((t) => {
      let best = null;
      toks.forEach((u) => {
        const dx = u.x - t.x, dy = u.y - t.y;
        if (dx <= hMed || Math.abs(dy) > dx * 0.15) return;
        if (!best || dx < best.dx) best = { dx, dy };
      });
      if (best) ang.push(Math.atan2(best.dy, best.dx));
    });
    if (ang.length < 3) return;
    ang.sort((a, b) => a - b);
    const a = ang[ang.length >> 1], cs = Math.cos(a), sn = Math.sin(a);
    toks.forEach((t) => { const x = t.x * cs + t.y * sn, y = -t.x * sn + t.y * cs; t.x = x; t.y = y; });
  }
  async function readImage(im) {
    if (!canEdit()) { if (window.Auth) window.Auth.ask(); return; }
    const st = (txt) => { im.status = txt; const el = $(`[data-im="${im.id}"] [data-imst]`); if (el) el.innerHTML = txt; };
    try {
      st("Preparando o leitor (na primeira vez pode levar alguns segundos)…");
      let pass = 0; const passes = 4;
      const w = await getWorker((m) => { if (m.status === "recognizing text") st(`Lendo a foto… ${Math.round(((pass + m.progress) / passes) * 100)}%`); });
      const [r0, c0, nr, nc] = region(im);
      const cvA = await prepare(im, "contrast");
      const l1 = await ocrPass(w, cvA, "11"); pass++;
      const l2 = await ocrPass(w, cvA, "6"); pass++;
      const cvB = await prepare(im, "bin");
      const l3 = await ocrPass(w, cvB, "11"); pass++;
      const l4 = await ocrPass(w, cvB, "6"); pass++;
      let toks = merge([l1, l2, l3, l4]);
      // casas decimais diferentes da maioria → provável erro de leitura
      const dec = {}; toks.forEach((t) => { const n = t.v.split(".")[1].length; dec[n] = (dec[n] || 0) + 1; });
      const decMain = +Object.entries(dec).sort((a, b) => b[1] - a[1])[0][0];
      toks.forEach((t) => { if (t.v.split(".")[1].length !== decMain) t.conf = Math.min(t.conf, 50); });
      if (!toks.length) { st('<b class="bad-t">Nenhum número encontrado.</b> Tente outra foto (mais de perto, reta e sem reflexo) ou cole/digite os valores.'); return; }
      const hMed = toks.map((t) => t.h).sort((a, b) => a - b)[toks.length >> 1];
      deskew(toks, hMed);
      const rowsY = cluster(toks.map((t) => t.y), hMed * 0.6);
      const colsX = cluster(toks.map((t) => t.x), hMed * 1.2);
      const ri = toIndex(rowsY, nr), ci = toIndex(colsX, nc);
      const seen = new Set();
      let placed = 0, skipped = 0;
      toks.forEach((t) => {
        const rr = ri(t.y), cc = ci(t.x);
        if (rr < 0 || cc < 0 || rr >= nr || cc >= nc) return;
        const i = (r0 + rr) * C + (c0 + cc);
        if (seen.has(i)) return; seen.add(i);
        const wt = wellType(i);
        if (wt && wt.t === "pbs") { skipped++; return; }
        vals[i] = fmtAbs(t.v); flag[i] = t.conf < 75 ? "low" : "ocr"; placed++;
      });
      let expected = 0;
      for (let r = r0; r < r0 + nr; r++) for (let c = c0; c < c0 + nc; c++) { const wt = wellType(r * C + c); if (!wt || wt.t !== "pbs") expected++; }
      st(`${placed} de ${expected} poços lidos em ${ROWS[r0]}${c0 + 1}–${ROWS[r0 + nr - 1]}${c0 + nc} (PBS ignorado).` +
        (placed < expected ? ' <b class="warn-t">Faltaram valores: complete na tabela.</b>' : " Confira os destacados na tabela."));
      renderGrid();
    } catch (err) {
      st(`<b class="bad-t">${esc(err.message || "Erro na leitura")}</b>`);
    }
  }

  /* ---------- salvar ---------- */
  // prepara a foto para guardar: aplica a rotação e reduz o tamanho (JPEG)
  async function photoData(im, max) {
    const img = await loadImg(im.url);
    const rot = im.rot % 180 !== 0, w = rot ? img.height : img.width, h = rot ? img.width : img.height;
    const k = Math.min(1, max / Math.max(w, h));
    const cv = document.createElement("canvas"); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    const g = cv.getContext("2d");
    g.translate(cv.width / 2, cv.height / 2); g.rotate((im.rot * Math.PI) / 180);
    g.drawImage(img, (-img.width * k) / 2, (-img.height * k) / 2, img.width * k, img.height * k);
    return cv.toDataURL("image/jpeg", 0.82);
  }
  let saving = false;
  $("#absSave").addEventListener("click", async () => {
    if (saving) return;
    if (!canEdit()) { if (window.Auth) window.Auth.ask(); return; }
    if (!rec) return H().toast("Escolha o plaqueamento.", true);
    const bad = vals.filter((v) => v !== "" && parseVal(v) === null).length;
    if (bad) return H().toast(`Há ${bad} valores inválidos na tabela. Corrija antes de salvar.`, true);
    const filled = vals.filter((v) => parseVal(v) !== null).length;
    if (!filled) return H().toast("A tabela está vazia.", true);
    const low = flag.filter((f) => f === "low").length;
    if (low && !(await window.ask(`Ainda há ${low} leituras marcadas como duvidosas. Salvar mesmo assim?`))) return;
    const wl = $("#absWl").value.trim(), date = $("#absDate").value || today(), cond = $("#absCond").value.trim();
    const values = vals.map((v) => parseVal(v));
    const abs = { ref: rec.id, f: rec.map.f, R, C, wl, cond, values };
    const calc = window.AbsCalc ? window.AbsCalc.get() : null;
    if (calc && calc.an.length) abs.an = calc.an;
    const cnt = (t) => rec.map.wells.filter((w, i) => w.t === t && values[i] !== null).length;
    const r = {
      id: uid(), type: "abs", ts: new Date().toISOString(), data: date, lin: rec.lin, pes: rec.pes, pass: rec.pass,
      obs: [cond, rec.obs].filter(Boolean).join(" · "),
      summary: [["Comprimento de onda", wl ? wl + " nm" : "—"], ["Poços lidos", String(filled)], ["Plaqueamento de", fmtDate(rec.data)]],
      details: [["Leitura", null], ["Plaqueamento de origem", `${fmtDate(rec.data)} · ${rec.lin || "—"} · placa de ${rec.map.f} poços`], ["Comprimento de onda", wl ? wl + " nm" : "—"],
        ["Tempo / condição", cond || "—"], ["Amostras lidas", String(cnt("cell"))], ["Controles lidos", String(cnt("ctl"))], ["Blanks lidos", String(cnt("blank"))],
        ...(calc ? calc.details : [])],
      abs,
    };
    if (calc && calc.summary) r.summary.push(...calc.summary);
    // fotos: as novas são enviadas para o Drive (online) ou guardadas reduzidas (modo local)
    const btn = $("#absSave"), btnTxt = btn.lastChild.textContent;
    const online = window.Bank && window.Bank.online && window.Bank.online();
    try {
      saving = true;
      const out = [];
      for (let k = 0; k < imgs.length; k++) {
        const im = imgs[k];
        let url = im.saved ? im.url : null;
        if (!url) {
          btn.lastChild.textContent = ` Enviando foto ${k + 1} de ${imgs.length}…`;
          const data = await photoData(im, online ? 1600 : 700);
          url = online ? await window.Bank.uploadImage(data, `Leitura ${rec.lin || ""} ${date}`.trim()) : data;
        }
        out.push({ url, part: im.part, r0: im.r0, c0: im.c0, nr: im.nr, nc: im.nc });
      }
      if (out.length) abs.imgs = out;
    } catch (err) {
      btn.lastChild.textContent = btnTxt; saving = false;
      return H().toast("Não foi possível enviar as fotos: " + esc(err.message || err) + ". Tente de novo ou remova as fotos.", true);
    }
    btn.lastChild.textContent = btnTxt; saving = false;
    const wasEdit = !!editId;
    let ok;
    if (editId) {
      const { id, ts, ...patch } = r;
      ok = H().update(editId, patch);
      if (ok) H().toast('Alterações salvas no histórico. <a href="#hist">Ver histórico</a>');
    } else {
      ok = H().add(r);
      if (ok) H().toast('Leitura salva no histórico. <a href="#hist">Ver histórico</a>');
    }
    if (ok) { resetAll(); if (wasEdit) location.hash = "#hist"; else window.scrollTo({ top: 0, behavior: "smooth" }); }
  });

  $("#absCancel").addEventListener("click", async () => {
    if (!(await window.ask("Sair sem salvar? As alterações feitas nesta leitura serão descartadas."))) return;
    resetAll(); location.hash = "#hist";
  });

  /* ---------- grade de valores no histórico ---------- */
  function gridHtml(a, plate) {
    const map = plate && plate.map;
    let h = `<div class="hmap"><div class="hmap-title mono">LEITURAS${a.wl ? " · " + esc(a.wl) + " NM" : ""}</div><div class="ag ag-ro" style="--cols:${a.C}"><span></span>${Array.from({ length: a.C }, (_, c) => `<span class="ag-lab">${c + 1}</span>`).join("")}`;
    for (let r = 0; r < a.R; r++) {
      h += `<span class="ag-lab">${ROWS[r]}</span>`;
      for (let c = 0; c < a.C; c++) {
        const i = r * a.C + c, w = map ? map.wells[i] : null, v = a.values[i];
        const t = w ? w.t : "empty";
        if (t === "pbs") { h += `<span class="ag-in ag-off"></span>`; continue; }
        h += `<span class="ag-in t-${t}" style="${w && (t === "cell" || t === "ctl") ? `--c:${COL[w.g] || "#cfe6c8"}` : ""}">${v === null || v === undefined ? "" : fmtAbs(v)}</span>`;
      }
    }
    return h + "</div></div>";
  }

  /* ---------- abrir / acesso ---------- */
  function refresh(selId) {
    fillRecSelect(selId !== undefined ? selId : rec ? rec.id : "");
    if (selId !== undefined) setRec(selId);
  }
  $("#absRec").addEventListener("change", async (e) => {
    if (rec && vals.some((v) => v !== "") && !(await window.ask("Trocar de plaqueamento apaga os valores da tabela. Continuar?"))) { e.target.value = rec.id; return; }
    setRec(e.target.value);
  });
  let pendingOpen = null;
  function loadAbs(id) {
    const a = H().list().find((x) => x.id === id && x.type === "abs");
    if (!a || !a.abs) return H().toast("Leitura não encontrada.", true);
    if (!plateRecs().find((x) => x.id === a.abs.ref)) return H().toast("O plaqueamento de origem desta leitura não está mais no histórico.", true);
    refresh(a.abs.ref);
    vals = a.abs.values.map((v) => (v === null || v === undefined ? "" : fmtAbs(v)));
    flag = Array(R * C).fill("");
    $("#absWl").value = a.abs.wl || ""; $("#absCond").value = a.abs.cond || ""; $("#absDate").value = a.data || today();
    imgs = (a.abs.imgs || []).map((x) => ({ id: uid(), url: x.url, saved: true, rot: 0, part: x.part || "full", r0: x.r0 || 0, c0: x.c0 || 0, nr: x.nr || R, nc: x.nc || C, status: "" }));
    renderImgs();
    setEdit(id);
    if (window.AbsCalc) window.AbsCalc.set(a.abs.an || null);
    renderGrid();
  }
  const photosHtml = (a) => (a && a.imgs && a.imgs.length ? `<div class="hphotos"><div class="hmap-title mono">FOTOS DA LEITURA</div><div class="hphotos-row">${a.imgs.map((x, k) => `<a href="${esc(x.url)}" target="_blank" rel="noopener" title="Foto ${k + 1}"><img src="${esc(x.url)}" alt="Foto ${k + 1} da leitura" loading="lazy" /></a>`).join("")}</div></div>` : "");
  window.AbsState = () => ({ rec, R, C, vals: vals.map(parseVal), editId });
  window.AbsView = {
    gridHtml,
    photosHtml,
    load(id) {
      if (!canEdit()) { pendingOpen = "load:" + id; if (window.Auth) window.Auth.ask(); return; }
      goAbs();
      setTimeout(() => { loadAbs(id); setTimeout(() => { const s = $("#acList"); if (s) s.scrollIntoView({ behavior: "smooth", block: "start" }); }, 100); }, 0);
    },
    async open(id) {
      if (!canEdit()) { pendingOpen = id; if (window.Auth) window.Auth.ask(); return; }
      // leitura nova a partir do histórico: começa do zero (só com o plaqueamento escolhido)
      if (!editId && hasDraft() && (!rec || rec.id !== id) && !(await window.ask("Há uma leitura não salva em andamento em outro plaqueamento. Descartar e começar a nova?"))) { goAbs(); return; }
      if (editId || !rec || rec.id !== id || !hasDraft()) resetAll();
      goAbs();
      setTimeout(() => refresh(id), 0);
    },
  };
  if (window.Auth) window.Auth.onChange((m) => { if (m === "edit" && pendingOpen) { const id = pendingOpen; pendingOpen = null; if (id.startsWith("load:")) window.AbsView.load(id.slice(5)); else window.AbsView.open(id); } else if (m !== "edit") pendingOpen = null; });
  // valores, fotos ou análises já começados nesta tela (ainda não salvos)
  function hasDraft() { return vals.some((v) => v !== "") || imgs.length > 0; }
  document.addEventListener("viewchange", (e) => {
    if (e.detail !== "abs") return;
    if (skipReset) { skipReset = false; refresh(); return; }   // aberto pelos botões do histórico
    // entrando pelo menu: mantém só uma leitura nova em andamento (com valores ou fotos);
    // plaqueamento apenas escolhido, ou edição abandonada de uma leitura salva, recomeçam do zero
    if (editId || !hasDraft()) resetAll(); else refresh();
  });
  document.addEventListener("bankdata", () => { if (view.offsetParent) fillRecSelect(rec ? rec.id : ""); });
})();
