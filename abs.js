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

  const wellType = (i) => (rec && rec.map ? rec.map.wells[i] : null);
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
        h += `<input class="ag-in t-${t}${flag[i] ? " f-" + flag[i] : ""}" data-ai="${i}" value="${esc(vals[i])}" inputmode="decimal" style="${cellStyle(i)}" title="${esc(tip)}" />`;
      }
    }
    g.innerHTML = h + "</div>";
    $("#absLegend").innerHTML = `<span><i class="lg t-cell"></i>Amostra</span><span><i class="lg t-ctl"></i>Controle</span><span><i class="lg t-blank"></i>Blank</span><span><i class="lg t-pbs"></i>PBS</span>
      <span><i class="lg f-ocr"></i>lido da foto</span><span><i class="lg f-low"></i>leitura duvidosa — confira</span><span><i class="lg f-bad"></i>valor inválido</span>`;
    status();
  }
  function status() {
    if (!rec) return;
    const need = rec.map.wells.map((w, i) => (["cell", "ctl", "blank"].includes(w.t) ? i : -1)).filter((i) => i >= 0);
    const filled = need.filter((i) => parseVal(vals[i]) !== null).length;
    const bad = vals.filter((v) => v !== "" && parseVal(v) === null).length;
    const low = flag.filter((f) => f === "low").length;
    $$("#absGrid .ag-in").forEach((el) => el.classList.toggle("f-bad", el.value !== "" && parseVal(el.value) === null));
    $("#absStatus").innerHTML = `${filled} de ${need.length} poços de amostra, controle e blank preenchidos` +
      (low ? ` · <b class="warn-t">${low} leituras duvidosas</b>` : "") + (bad ? ` · <b class="bad-t">${bad} valores inválidos</b>` : "");
  }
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
    const n = $(`[data-ai="${j}"]`); if (n) { n.focus(); n.select(); }
  });
  $("#absClear").addEventListener("click", () => { if (!confirm("Limpar todos os valores da tabela?")) return; vals = Array(R * C).fill(""); flag = Array(R * C).fill(""); renderGrid(); });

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
      nums.slice(0, C).forEach((v, c) => { vals[r * C + c] = v.replace(".", ","); flag[r * C + c] = ""; });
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
            <button type="button" class="btn-clear sm" data-imrot title="Girar 90°">⟳ girar</button>
            <button type="button" class="link-btn" data-imdel>remover</button>
          </div>
          <small class="ai-st" data-imst>${im.status || ""}</small>
        </div>
      </div>`;
    }).join("");
  }
  $("#absFiles").addEventListener("change", (e) => {
    const files = [...e.target.files]; e.target.value = "";
    files.forEach((f) => {
      const n = imgs.length;
      const part = files.length === 2 ? (n % 2 === 0 ? "top" : "bottom") : "full";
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
  $("#absImgs").addEventListener("click", (e) => {
    const card = e.target.closest("[data-im]"); if (!card) return;
    const im = imOf(e.target);
    if (e.target.closest("[data-imrot]")) { im.rot = (im.rot + 90) % 360; renderImgs(); }
    if (e.target.closest("[data-imdel]")) { URL.revokeObjectURL(im.url); imgs = imgs.filter((x) => x !== im); renderImgs(); }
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
    await worker.setParameters({ tessedit_char_whitelist: "0123456789.,", tessedit_pageseg_mode: "11" });
    return worker;
  }
  // prepara a imagem: gira, amplia, tons de cinza, contraste (e inverte se o fundo for escuro)
  function prepare(im) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const rot = im.rot % 180 !== 0;
        let w = rot ? img.height : img.width, h = rot ? img.width : img.height;
        const k = Math.min(3, Math.max(1, 2200 / Math.max(w, h)));
        const cv = document.createElement("canvas"); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
        const g = cv.getContext("2d");
        g.translate(cv.width / 2, cv.height / 2); g.rotate((im.rot * Math.PI) / 180);
        g.drawImage(img, (-img.width * k) / 2, (-img.height * k) / 2, img.width * k, img.height * k);
        const d = g.getImageData(0, 0, cv.width, cv.height), p = d.data;
        let lo = 255, hi = 0, sum = 0;
        const gray = new Uint8ClampedArray(p.length / 4);
        for (let i = 0, j = 0; i < p.length; i += 4, j++) { const v = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; gray[j] = v; sum += v; }
        const hist = new Uint32Array(256); gray.forEach((v) => hist[v]++);
        let acc = 0; const N = gray.length;
        for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > N * 0.02) { lo = v; break; } }
        acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > N * 0.02) { hi = v; break; } }
        const inv = sum / N < 110;
        for (let i = 0, j = 0; i < p.length; i += 4, j++) {
          let v = ((gray[j] - lo) * 255) / Math.max(1, hi - lo); v = Math.max(0, Math.min(255, v)); if (inv) v = 255 - v;
          p[i] = p[i + 1] = p[i + 2] = v;
        }
        g.setTransform(1, 0, 0, 1, 0, 0); g.putImageData(d, 0, 0);
        res(cv);
      };
      img.onerror = () => rej(new Error("Imagem inválida."));
      img.src = im.url;
    });
  }
  // agrupa valores em linhas/colunas pela posição na foto
  function cluster(values, gapFactor) {
    const s = values.slice().sort((a, b) => a - b);
    if (!s.length) return [];
    const diffs = s.slice(1).map((v, i) => v - s[i]).sort((a, b) => a - b);
    const med = diffs.length ? diffs[Math.floor(diffs.length / 2)] : 0;
    const groups = [[s[0]]];
    const thr = gapFactor;
    for (let i = 1; i < s.length; i++) { if (s[i] - s[i - 1] > thr) groups.push([]); groups[groups.length - 1].push(s[i]); }
    return groups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
  }
  function normToken(t) {
    t = String(t).trim().replace(/[Oo]/g, "0").replace(/[lI|]/g, "1").replace(/,/g, ".");
    if (/^\.\d{2,4}$/.test(t)) t = "0" + t;
    if (/^\d{4}$/.test(t)) t = t[0] + "." + t.slice(1);          // "0123" → "0.123" (ponto não lido)
    return /^\d{1,2}\.\d{2,4}$/.test(t) ? t : null;
  }
  async function readImage(im) {
    if (!canEdit()) { if (window.Auth) window.Auth.ask(); return; }
    const st = (txt) => { im.status = txt; const el = $(`[data-im="${im.id}"] [data-imst]`); if (el) el.innerHTML = txt; };
    try {
      st("Preparando o leitor (na primeira vez pode levar alguns segundos)…");
      const w = await getWorker((m) => { if (m.status === "recognizing text") st(`Lendo a foto… ${Math.round(m.progress * 100)}%`); });
      const cv = await prepare(im);
      st("Lendo a foto…");
      const { data } = await w.recognize(cv);
      const toks = [];
      (data.words || []).forEach((wd) => {
        const v = normToken(wd.text);
        if (!v) return;
        const b = wd.bbox;
        toks.push({ v, conf: wd.confidence, x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, h: b.y1 - b.y0, w: b.x1 - b.x0 });
      });
      const [r0, c0, nr, nc] = region(im);
      if (!toks.length) { st('<b class="bad-t">Nenhum número encontrado.</b> Tente outra foto (mais de perto, sem reflexo) ou cole/digite os valores.'); return; }
      const hMed = toks.map((t) => t.h).sort((a, b) => a - b)[Math.floor(toks.length / 2)];
      const wMed = toks.map((t) => t.w).sort((a, b) => a - b)[Math.floor(toks.length / 2)];
      const rowsY = cluster(toks.map((t) => t.y), hMed * 0.7);
      const colsX = cluster(toks.map((t) => t.x), wMed * 0.6);
      let placed = 0;
      const put = (rr, cc, t) => {
        if (rr < 0 || cc < 0 || rr >= nr || cc >= nc) return;
        const i = (r0 + rr) * C + (c0 + cc);
        vals[i] = t.v.replace(".", ","); flag[i] = t.conf < 75 ? "low" : "ocr"; placed++;
      };
      if (rowsY.length === nr && colsX.length === nc) {
        toks.forEach((t) => {
          const rr = rowsY.reduce((b, y, k) => (Math.abs(y - t.y) < Math.abs(rowsY[b] - t.y) ? k : b), 0);
          const cc = colsX.reduce((b, x, k) => (Math.abs(x - t.x) < Math.abs(colsX[b] - t.x) ? k : b), 0);
          put(rr, cc, t);
        });
      } else {
        // linhas pela altura; dentro da linha, da esquerda para a direita
        const rowsOf = rowsY.map(() => []);
        toks.forEach((t) => { const k = rowsY.reduce((b, y, j) => (Math.abs(y - t.y) < Math.abs(rowsY[b] - t.y) ? j : b), 0); rowsOf[k].push(t); });
        rowsOf.filter((r) => r.length).slice(0, nr).forEach((row, rr) => row.sort((a, b) => a.x - b.x).slice(0, nc).forEach((t, cc) => put(rr, cc, t)));
      }
      const expected = nr * nc;
      st(`${placed} de ${expected} valores lidos em ${ROWS[r0]}${c0 + 1}–${ROWS[r0 + nr - 1]}${c0 + nc}.` +
        (placed < expected ? ' <b class="warn-t">Faltaram valores: confira a tabela.</b>' : " Confira os destacados na tabela."));
      renderGrid();
    } catch (err) {
      st(`<b class="bad-t">${esc(err.message || "Erro na leitura")}</b>`);
    }
  }

  /* ---------- salvar ---------- */
  $("#absSave").addEventListener("click", () => {
    if (!canEdit()) { if (window.Auth) window.Auth.ask(); return; }
    if (!rec) return H().toast("Escolha o plaqueamento.", true);
    const bad = vals.filter((v) => v !== "" && parseVal(v) === null).length;
    if (bad) return H().toast(`Há ${bad} valores inválidos na tabela. Corrija antes de salvar.`, true);
    const filled = vals.filter((v) => parseVal(v) !== null).length;
    if (!filled) return H().toast("A tabela está vazia.", true);
    const low = flag.filter((f) => f === "low").length;
    if (low && !confirm(`Ainda há ${low} leituras marcadas como duvidosas. Salvar mesmo assim?`)) return;
    const wl = $("#absWl").value.trim(), date = $("#absDate").value || today(), cond = $("#absCond").value.trim();
    const values = vals.map((v) => parseVal(v));
    const abs = { ref: rec.id, f: rec.map.f, R, C, wl, cond, values };
    const cnt = (t) => rec.map.wells.filter((w, i) => w.t === t && values[i] !== null).length;
    const r = {
      id: uid(), type: "abs", ts: new Date().toISOString(), data: date, lin: rec.lin, pes: rec.pes, pass: rec.pass,
      obs: [cond, rec.obs].filter(Boolean).join(" · "),
      summary: [["Comprimento de onda", wl ? wl + " nm" : "—"], ["Poços lidos", String(filled)], ["Plaqueamento de", fmtDate(rec.data)]],
      details: [["Leitura", null], ["Plaqueamento de origem", `${fmtDate(rec.data)} · ${rec.lin || "—"} · placa de ${rec.map.f} poços`], ["Comprimento de onda", wl ? wl + " nm" : "—"],
        ["Tempo / condição", cond || "—"], ["Amostras lidas", String(cnt("cell"))], ["Controles lidos", String(cnt("ctl"))], ["Blanks lidos", String(cnt("blank"))]],
      abs,
    };
    if (H().add(r)) {
      H().toast('Leitura salva no histórico. <a href="#hist">Ver histórico</a>');
    }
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
        h += `<span class="ag-in t-${t}" style="${w && (t === "cell" || t === "ctl") ? `--c:${COL[w.g] || "#cfe6c8"}` : ""}">${v === null || v === undefined ? "" : String(v).replace(".", ",")}</span>`;
      }
    }
    return h + "</div></div>";
  }

  /* ---------- abrir / acesso ---------- */
  function refresh(selId) {
    fillRecSelect(selId !== undefined ? selId : rec ? rec.id : "");
    if (!$("#absDate").value) $("#absDate").value = today();
    if (selId !== undefined) setRec(selId);
  }
  $("#absRec").addEventListener("change", (e) => {
    if (rec && vals.some((v) => v !== "") && !confirm("Trocar de plaqueamento apaga os valores da tabela. Continuar?")) { e.target.value = rec.id; return; }
    setRec(e.target.value);
  });
  let pendingOpen = null;
  window.AbsView = {
    gridHtml,
    open(id) {
      if (!canEdit()) { pendingOpen = id; if (window.Auth) window.Auth.ask(); return; }
      location.hash = "#abs";
      setTimeout(() => refresh(id), 0);
    },
  };
  if (window.Auth) window.Auth.onChange((m) => { if (m === "edit" && pendingOpen) { const id = pendingOpen; pendingOpen = null; window.AbsView.open(id); } else if (m !== "edit") pendingOpen = null; });
  document.addEventListener("viewchange", (e) => { if (e.detail === "abs") refresh(); });
  document.addEventListener("bankdata", () => { if (view.offsetParent) fillRecSelect(rec ? rec.id : ""); });
})();
