/* =========================================================
   Histórico de registros (contagem, plaqueamento, viabilidade,
   subcultura). Salvo só quando o usuário clica em
   "Salvar no histórico". Modo de teste: fica neste navegador.
   ========================================================= */
(function () {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const KEY = "nctbio.historico.v1";
  const TYPES = { count: "Contagem", plate: "Contagem + plaqueamento", viab: "Viabilidade", sub: "Subcultura", abs: "Leitura de absorbância" };
  const GROUP = (type) => (type === "plate" ? "count" : type); // contagem e plaqueamento ficam juntos
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const fmtDate = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
  const fmtTime = (ts) => { const d = new Date(ts); return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
  // texto visível, com expoentes (<sup>) convertidos em ⁰¹²… (ex.: 7,50 × 10⁶)
  const SUP = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
  function txt(el) {
    if (!el) return "";
    const c = el.cloneNode(true);
    c.querySelectorAll("sup").forEach((s) => (s.textContent = s.textContent.split("").map((ch) => SUP[ch] || ch).join("")));
    const holder = document.createElement("div");
    holder.style.cssText = "position:absolute;left:-9999px;top:0";
    holder.appendChild(c); document.body.appendChild(holder);
    const out = c.innerText.replace(/\s+/g, " ").trim();
    holder.remove();
    return out;
  }
  const t = (sel) => txt($(sel));
  // notação científica em texto simples (ex.: 4,22 × 10⁶) para o histórico
  const SUPC2 = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
  function sciTxt(n) {
    if (!isFinite(n) || n <= 0) return "";
    const e = Math.floor(Math.log10(n));
    return `${(n / Math.pow(10, e)).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} × 10${String(e).split("").map((c) => SUPC2[c]).join("")}`;
  }

  const v = (sel) => { const el = $(sel); return el ? el.value.trim() : ""; };
  const has = (x) => x && x !== "—" && !/^— /.test(x);
  const canEdit = () => !window.Auth || window.Auth.canEdit();

  /* ---------- armazenamento ---------- */
  // Online (Planilha Google): usa o banco sincronizado. Sem planilha: fica neste navegador.
  let mem = [];
  const loadLocal = () => { try { const r = localStorage.getItem(KEY); return r ? JSON.parse(r) : mem; } catch (e) { return mem; } };
  const storeLocal = (list) => { mem = list; try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* ignora */ } };
  const ONLINE = () => !!(window.Bank && window.Bank.online && window.Bank.online());
  const H = () => window.Bank.hist;
  const load = () => (ONLINE() ? H().list() : loadLocal());
  function addRec(rec) {
    if (!ONLINE()) { storeLocal([rec, ...loadLocal()]); return true; }
    if (!H().ready()) { toast("Aguarde: carregando os dados da planilha online.", true); return false; }
    if (!H().supported()) { toast("A planilha ainda não tem a aba Histórico. Atualize o código (Code.gs) e faça uma nova versão da implantação.", true); return false; }
    return H().add(rec);
  }
  function updRec(id, patch) {
    if (!ONLINE()) { const l = loadLocal(); const r = l.find((x) => x.id === id); if (r) Object.assign(r, patch); storeLocal(l); return true; }
    return H().update(id, patch);
  }
  function delRec(id) {
    if (!ONLINE()) { storeLocal(loadLocal().filter((x) => x.id !== id)); return true; }
    return H().del(id);
  }

  /* ---------- coleta dos dados de cada tela ---------- */
  function countPart(D) {
    const q = $$("[data-c]").map((i) => i.value || "—");
    D.push(["Contagem", null], ["Quadrantes", q.join(" · ")], ["Total contado na câmara", t("#cTotal")], ["Média", t("#cMean")],
      ["Volume no falcon", v("#cVol") ? v("#cVol") + " mL" : "—"], ["Células por mL", t("#cPerMl")], ["Total de células no falcon", t("#cTotFal")]);
  }
  let plateMap = null;
  const lastPlate = () => !window.Plates || !window.Plates.isLast || window.Plates.isLast();   // sobras só no registro da última placa
  const COLLECT = {
    count() {
      if (!has(t("#cTotFal"))) return { err: "Complete a contagem (quadrantes e volume do falcon) antes de salvar." };
      const D = []; countPart(D);
      return { D, S: [["Total no falcon", t("#cTotFal")], ["Células/mL", t("#cPerMl")]] };
    },
    plate() {
      const multi = $(".view-plate").dataset.pmode === "multi";
      const D = []; countPart(D);
      let S;
      if (!multi) {
        if (!has(t("#rWork"))) return { err: "Complete os dados do plaqueamento antes de salvar." };
        D.push(["Plaqueamento · uma densidade", null], ["Células por poço", v("#pCells")], ["Nº de poços", v("#pWells")], ["Fator de correção", t("#pFactor").replace(/^Fator de correção \(\+15%\):\s*/, "")],
          ["Volume por poço", v("#pWellVol") + " mL"], ["Volume da solução-mãe", v("#pResusp") + " mL"],
          ["Células necessárias", t("#rNeed")], ["Solução de trabalho", t("#rWork")], ["Alíquota da solução-mãe", t("#rAliq")], ["Meio a adicionar", t("#rMedium")]);
        if ($("#pCtrlOn") && $("#pCtrlOn").checked) D.push(["Poços controle", v("#pCtrl")]);
        if (!$("#pLeft").hidden && lastPlate()) D.push(["Células que sobram", t("#pLeftVal")]);
        S = [["Células/poço", v("#pCells")], ["Poços", v("#pWells")], ["Solução de trabalho", t("#rWork")]];
      } else {
        if (!has(t("#mNeed"))) return { err: "Preencha as densidades antes de salvar." };
        const gs = (window.PlateGroups ? window.PlateGroups() : []).filter((g) => g.wells);
        D.push(["Plaqueamento · várias densidades", null], ["Volume da solução-mãe", v("#pResusp") + " mL"], ["Células necessárias", t("#mNeed")]);
        gs.forEach((g) => D.push([`Densidade ${g.L}`, `${(g.cells || 0).toLocaleString("pt-BR")} células · ${String(g.vol || "").replace(".", ",")} mL/poço · ${g.wells} poços${g.ctrl ? ` (${g.ctrl} controle)` : ""}`]));
        $$("#dgSteps .ds").forEach((ds) => {
          D.push([txt(ds.querySelector(".ds-head b")), null]);
          $$(".plan-row", ds).forEach((r) => D.push([txt(r.querySelector("span")), txt(r.querySelector("b"))]));
        });
        if (!$("#mLeft").hidden && lastPlate()) D.push(["Células que sobram", t("#mLeftVal")]);
        S = [["Densidades", gs.map((g) => g.L + ": " + (g.cells || 0).toLocaleString("pt-BR")).join(" · ")], ["Células necessárias", t("#mNeed")]];
      }
      D.push(["Placa", null], ["Formato", t("#plateLabel")], ["Detalhes", t("#plateLegend") || "—"]);
      const lu = window.PlateLeftUse && lastPlate() ? window.PlateLeftUse() : [];
      if (lu.length) D.push(["Divisão das células que sobram", null], ...lu);
      plateMap = window.PlateMapData ? window.PlateMapData() : null;
      return { D, S };
    },
    viab() {
      if (!has(t("#vPct"))) return { err: "Complete a contagem de viabilidade antes de salvar." };
      const tq = $$("[data-t]").map((i) => i.value || "—"), sq = $$("[data-s]").map((i) => i.value || "—");
      const D = [["Contagem", null], ["Total por quadrante", tq.join(" · ")], ["Coradas por quadrante", sq.join(" · ")], ["Total de células", t("#tSum")], ["Soma de coradas", t("#sSum")],
        ["Viabilidade", null], ["Não-coradas", t("#vUnst")], ["Viabilidade celular", `${t("#vPct")} ${t("#vClass")}`.trim()], ["Volume no criotubo", v("#vVol") ? v("#vVol") + " mL" : "—"],
        ["Células viáveis/mL", t("#vPerMl")], ["Total de células viáveis", t("#vTotal")]];
      return { D, S: [["Viabilidade", t("#vPct")], ["Classificação", t("#vClass") || "—"], ["Viáveis/mL", t("#vPerMl")]] };
    },
    sub() {
      if (!has(t("#sTotFal"))) return { err: "Complete a contagem (quadrantes e volume do falcon) antes de salvar." };
      const q = $$("[data-sc]").map((i) => i.value || "—");
      const D = [["Contagem", null], ["Quadrantes", q.join(" · ")], ["Média", t("#sMean")], ["Volume no falcon", v("#sVol") + " mL"], ["Células por mL", t("#sPerMl")], ["Total de células no falcon", t("#sTotFal")],
        ["Distribuição", null], ["Volume da ressuspensão", v("#sRes") ? v("#sRes") + " mL" : "—"], ["Concentração", t("#sConc").replace(/^Concentração da ressuspensão:\s*/, "")]];
      let nFl = 0;
      $$("#flaskList .flask").forEach((f, i) => {
        const cells = $("[data-fcells]", f).value;
        if (!cells) return;
        nFl++;
        const size = ($(".seg .on", f) || {}).innerText || "";
        D.push([`Garrafa ${i + 1} · ${size}`, `${cells} células (${sciTxt(Number(cells.replace(/\D/g, "")))}) · meio em stand-by ${txt($(`#flStby${i}`))} · ressuspensão ${txt($(`#flAliq${i}`))}`]);
      });
      let nCr = 0;
      if ($("#cryoOn").checked) {
        D.push(["Criotubos", null], ["Preparo", t("#cryoStep")]);
        $$("#cryoList .cr-row:not(.cr-head)").forEach((r) => {
          const c = r.children; nCr++;
          const vol = c[1].querySelector("input") ? c[1].querySelector("input").value + " mL" : txt(c[1]);
          D.push([`Criotubo ${c[0].innerText}`, `${vol.replace(/\s+/g, " ")} · ${txt(c[2])} células`]);
        });
      }
      D.push(["Resumo", null], ["Células nas garrafas", t("#sumFl")], ["Células nos criotubos", t("#sumCr")], ["Ressuspensão que sobra", t("#sumLeft")]);
      return { D, S: [["Total", t("#sTotFal")], ["Garrafas", String(nFl)], ["Criotubos", String(nCr)]] };
    },
  };

  /* ---------- linhagem e pesquisador nas telas de origem ---------- */
  function fillWho() {
    const B = window.Bank;
    if (!B) return;
    const lines = B.lines().map((l) => l.nome), people = B.people().filter((p) => p.tipo !== "FORNECEDOR").map((p) => p.nome);
    $$(".who-row").forEach((row) => {
      [[".who-line", lines], [".who-person", people]].forEach(([sel, opts]) => {
        const el = $(sel, row), cur = el.value;
        el.innerHTML = `<option value="">Selecione…</option>` + opts.map((o) => `<option>${esc(o)}</option>`).join("");
        if (opts.includes(cur)) el.value = cur;
      });
    });
  }
  const who = (type) => { const row = $(`.who-row[data-who="${type === "plate" ? "count" : type}"]`); return row ? { lin: $(".who-line", row).value, pes: $(".who-person", row).value } : { lin: "", pes: "" }; };

  /* ---------- estado das telas (para reabrir o registro na tela original) ---------- */
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  function captureForm(type) {
    if (type === "viab") return { v: 1, viab: { t: $$("[data-t]").map((i) => i.value), s: $$("[data-s]").map((i) => i.value), vol: v("#vVol") } };
    if (type === "sub") return window.SubState ? { v: 1, sub: window.SubState.get() } : null;
    if (type !== "count" && type !== "plate") return null;
    const f = { v: 1, count: { q: $$("[data-c]").map((i) => i.value), vol: v("#cVol") } };
    if (type === "plate") {
      f.plate = { cells: v("#pCells"), wells: v("#pWells"), wvol: v("#pWellVol"), resusp: v("#pResusp"), ctrlOn: !!($("#pCtrlOn") && $("#pCtrlOn").checked), ctrl: v("#pCtrl") };
      if (window.PlateDgState) f.dg = window.PlateDgState.get();
      if (window.PlateMap && window.PlateMap.getState) f.pm = window.PlateMap.getState();
      if (window.PlateLeftState && lastPlate()) f.lu = window.PlateLeftState.get();
      if (window.Plates) { const o = window.Plates.otherNeed(); if (o) f.otherNeed = o; }
      if (batch) f.grp = batch.grp;
    }
    return f;
  }
  // registros antigos (sem estado salvo): recupera os valores a partir dos detalhes
  function formFromDetails(r) {
    const det = r.details || [];
    const d = (k) => { const x = det.find(([a, b]) => a === k && b !== null); return x ? String(x[1]) : ""; };
    const mlOff = (x) => (x || "").replace(/\s*mL$/, "").trim();
    const quad = (x) => x.split("·").map((y) => y.trim()).map((y) => (y === "—" ? "" : y));
    if (r.type === "viab") return { v: 0, viab: { t: quad(d("Total por quadrante")), s: quad(d("Coradas por quadrante")), vol: d("Volume no criotubo") === "—" ? "" : mlOff(d("Volume no criotubo")) } };
    if (r.type === "sub") {
      const SZ = { Pequena: "P", Média: "M", Grande: "G" };
      const flasks = det.filter(([k, b]) => b !== null && /^Garrafa \d+/.test(k)).map(([k, b]) => ({ size: SZ[(k.split("·")[1] || "").trim().split(/\s/)[0]] || "M", cells: (/^([\d.]+) células/.exec(b) || [])[1] || "" }));
      const tubes = det.filter(([k, b]) => b !== null && /^Criotubo \d+/.test(k)).map(([, b]) => (/^([\d,]+) mL/.exec(b) || [])[1] || "");
      const eq = tubes.length && tubes.every((x) => x === tubes[0]);
      return { v: 0, sub: { q: quad(d("Quadrantes")), vol: mlOff(d("Volume no falcon")), res: d("Volume da ressuspensão") === "—" ? "" : mlOff(d("Volume da ressuspensão")),
        flasks, cryoOn: tubes.length > 0, cryoN: tubes.length ? String(tubes.length) : "", cryoMode: eq || !tubes.length ? "equal" : "custom", cryoVol: eq ? tubes[0] : "1,5", cryoVols: eq ? [] : tubes } };
    }
    const f = { v: 0, count: { q: d("Quadrantes").split("·").map((x) => x.trim()).map((x) => (x === "—" ? "" : x)), vol: d("Volume no falcon") === "—" ? "" : mlOff(d("Volume no falcon")) } };
    if (r.type === "plate") {
      const multi = det.some(([k, b]) => b === null && /várias densidades/.test(k));
      f.plate = { cells: d("Células por poço"), wells: d("Nº de poços"), wvol: mlOff(d("Volume por poço")), resusp: mlOff(d("Volume da solução-mãe")), ctrlOn: !!d("Poços controle"), ctrl: d("Poços controle") };
      if (multi) {
        const groups = det.filter(([k, b]) => b !== null && /^Densidade [A-Z]$/.test(k)).map(([, b]) => {
          const m = /^([\d.]+) células · ([\d,]+) mL\/poço · (\d+) poços(?: \((\d+) controle\))?/.exec(b) || [];
          return { cells: m[1] || "", vol: m[2] || "", wells: m[3] || "", ctrl: m[4] || "" };
        });
        f.dg = { mode: "multi", groups };
      } else f.dg = { mode: "single" };
    }
    return f;
  }
  const VIEW_OF = { count: "count", plate: "plate", viab: "viab", sub: "sub" };
  const EDIT_VIEWS = { count: [".view-count", ".view-plate"], plate: [".view-count", ".view-plate"], viab: [".view-viab"], sub: [".view-sub"] };
  function clearForms(type) {
    if (type === "viab") return $$('[data-clear="viab"]').forEach((b) => b.click());
    if (type === "sub") return window.SubClear && window.SubClear();
    $$('[data-clear="count"], [data-clear="plate"]').forEach((b) => b.click());
  }
  function setWho(k, r) {
    fillWho();
    const row = $(`.who-row[data-who="${k}"]`);
    if (row) { const sl = $(".who-line", row), sp = $(".who-person", row); if (r.lin) sl.value = r.lin; if (r.pes) sp.value = r.pes; }
  }
  async function applyForm(f, r) {
    const setv = (el, val, ev = "input") => { if (!el) return; el.value = val ?? ""; el.dispatchEvent(new Event(ev, { bubbles: true })); };
    if (r.type === "viab" || r.type === "sub") {
      clearForms(r.type);
      await wait(40);
      if (r.type === "viab" && f.viab) {
        $$("[data-t]").forEach((i, k) => setv(i, (f.viab.t || [])[k] || ""));
        $$("[data-s]").forEach((i, k) => setv(i, (f.viab.s || [])[k] || ""));
        setv($("#vVol"), f.viab.vol);
      }
      if (r.type === "sub" && f.sub && window.SubState) window.SubState.set(f.sub);
      await wait(40);
      setWho(r.type, r);
      document.activeElement && document.activeElement.blur && document.activeElement.blur();
      return;
    }
    clearForms();
    await wait(40);
    $$("[data-c]").forEach((i, k) => setv(i, (f.count.q || [])[k] || ""));
    setv($("#cVol"), f.count.vol);
    if (r.type === "plate" && f.plate) {
      setv($("#pResusp"), f.plate.resusp); setv($("#pCells"), f.plate.cells); setv($("#pWells"), f.plate.wells); setv($("#pWellVol"), f.plate.wvol);
      if ($("#pCtrlOn")) { $("#pCtrlOn").checked = !!f.plate.ctrlOn; $("#pCtrlOn").dispatchEvent(new Event("change", { bubbles: true })); setv($("#pCtrl"), f.plate.ctrl); }
      if (f.dg && window.PlateDgState) window.PlateDgState.set(f.dg);
      await wait(40);
      if (f.pm && window.PlateMap.setState) window.PlateMap.setState(f.pm);
      else if (r.map && window.PlateMap.fromMap) window.PlateMap.fromMap(r.map);
      await wait(60);
      if (window.Plates) window.Plates.setExtra(f.otherNeed || 0);   // outras placas da mesma contagem (para as sobras)
      await wait(40);
      if (f.lu && window.PlateLeftState) window.PlateLeftState.set(f.lu);
      await wait(60);
    }
    fillWho();
    const row = $('.who-row[data-who="count"]');
    if (row) { const sl = $(".who-line", row), sp = $(".who-person", row); if (r.lin) sl.value = r.lin; if (r.pes) sp.value = r.pes; }
    document.activeElement && document.activeElement.blur && document.activeElement.blur();
  }
  const mapSig = () => JSON.stringify(window.PlateMapData ? window.PlateMapData() : null);
  let recEdit = null, pendingRecEdit = null;
  async function startRecEdit(id) {
    if (!canEdit()) { pendingRecEdit = id; if (window.Auth) window.Auth.ask(); return; }
    const r = load().find((x) => x.id === id);
    if (!r) return;
    if (recEdit && recEdit.id !== id && !(await window.ask("Outro registro está em edição. Descartar as alterações dele?"))) return;
    recEdit = { id, type: r.type, rec: r, sig: null };
    location.hash = "#" + (VIEW_OF[r.type] || "count");
    await wait(30);
    await applyForm(r.form || formFromDetails(r), r);
    await wait(80);
    recEdit.sig = mapSig();
    showEditBars();
    window.scrollTo(0, 0);
    if (!r.form) toast("Registro antigo: os campos foram recuperados dos dados salvos. Confira antes de salvar.", true);
  }
  function endRecEdit(go) {
    const tp = recEdit ? recEdit.type : null;
    recEdit = null; showEditBars(); clearForms(tp);
    if (go) location.hash = "#hist";
  }
  function showEditBars() {
    const app = document.querySelector(".app");
    app.classList.toggle("rec-editing", !!recEdit);
    app.dataset.recEdit = recEdit ? (recEdit.type === "count" || recEdit.type === "plate" ? "cp" : recEdit.type) : "";
    if (window.Plates) window.Plates.render();
    $$(".view-count, .view-plate, .view-viab, .view-sub").forEach((view) => {
      let bar = $(".rec-edit-bar", view);
      if (!bar) {
        bar = document.createElement("div"); bar.className = "rec-edit-bar";
        const back = $(".back", view), title = $(".page-title", view);
        if (title) title.insertAdjacentElement("beforebegin", bar);
        else if (back) (back.parentElement !== view ? back.parentElement : back).insertAdjacentElement("afterend", bar);
        else view.prepend(bar);
      }
      bar.hidden = !recEdit || !EDIT_VIEWS[recEdit.type].some((sel) => view.matches(sel));
      if (bar.hidden) return;
      const r = recEdit.rec;
      const hint = recEdit.type === "plate" ? (view.classList.contains("view-count") ? "Altere a contagem aqui; o plaqueamento continua na tela seguinte." : "A contagem deste registro está na tela de Contagem.") : "";
      bar.innerHTML = `<div class="reb-txt"><b>Editando registro</b><span>${esc(TYPES[r.type])} · ${fmtDate(r.data)}${r.lin ? " · " + esc(r.lin) : ""}${r.pass ? " P" + esc(r.pass) : ""}</span>${hint ? `<small>${hint}</small>` : ""}</div>
        <div class="reb-act"><button type="button" class="btn-save" data-rec-save>Salvar alterações</button><button type="button" class="btn-clear" data-rec-cancel>Voltar sem salvar</button></div>`;
    });
  }
  document.addEventListener("click", async (e) => {
    if (e.target.closest("[data-rec-save]") && recEdit) openSave(recEdit.type, true);
    if (e.target.closest("[data-rec-cancel]") && recEdit) { if ((await window.ask("Sair sem salvar? As alterações feitas neste registro serão descartadas."))) endRecEdit(true); }
  });
  if (window.Auth) window.Auth.onChange((m) => {
    if (m === "edit" && pendingRecEdit) { const id = pendingRecEdit; pendingRecEdit = null; setTimeout(() => startRecEdit(id), 50); }
    else if (m !== "edit") pendingRecEdit = null;
  });

  /* ---------- diálogo de salvar ---------- */
  const modal = $("#hsModal");
  let pending = null;
  function fillSel(sel, opts, ph) {
    sel.innerHTML = `<option value="">${ph}</option>` + opts.map((o) => `<option>${esc(o)}</option>`).join("");
  }
  let pendingType = null;
  let batch = null;   // salvando várias placas da mesma contagem: {n, i, grp, prev}
  if (window.Auth) window.Auth.onChange((m) => {
    if (m === "edit" && pendingType) { const tp = pendingType; pendingType = null; setTimeout(() => startSave(tp), 50); }
    else pendingType = null;
  });
  function openSave(type, isEdit) {
    if (!canEdit()) {                       // pede a senha; após entrar, abre o salvamento sozinho
      pendingType = isEdit ? null : type;
      if (window.Auth) window.Auth.ask();
      return;
    }
    plateMap = null;
    const r = COLLECT[type]();
    r.map = plateMap;
    if (r.err) { toast(r.err, true); return; }
    pending = { type, ...r, form: captureForm(type), editId: isEdit && recEdit ? recEdit.id : null };
    $("#hsTitle").textContent = pending.editId ? "Salvar alterações do registro" : `Salvar ${TYPES[type].toLowerCase()} no histórico${batch ? ` · placa ${batch.i + 1} de ${batch.n}` : ""}`;
    $("#hsSum").innerHTML = r.S.map(([k, val]) => `<span><em>${esc(k)}</em>${esc(val)}</span>`).join("");
    const B = window.Bank;
    fillSel($("#hrLine"), B ? B.lines().map((l) => l.nome) : [], "— não informar —");
    fillSel($("#hrPerson"), B ? B.people().filter((p) => p.tipo !== "FORNECEDOR").map((p) => p.nome) : [], "— não informar —");
    const w = who(type);
    $("#hrLine").value = w.lin; $("#hrPerson").value = w.pes;
    $("#hrDate").value = today(); $("#hrPass").value = ""; $("#hrObs").value = ""; $("#hsMsg").textContent = "";
    if (batch && batch.prev) {   // próximas placas: repete linhagem, pesquisador, data e passagem
      $("#hrLine").value = batch.prev.lin; $("#hrPerson").value = batch.prev.pes; $("#hrDate").value = batch.prev.data; $("#hrPass").value = batch.prev.pass;
    }
    if (pending.editId) {
      const er = recEdit.rec;
      const ensure = (sel, val) => { if (val && ![...sel.options].some((o) => o.value === val)) sel.insertAdjacentHTML("beforeend", `<option>${esc(val)}</option>`); sel.value = val || ""; };
      ensure($("#hrLine"), w.lin || er.lin); ensure($("#hrPerson"), w.pes || er.pes);
      $("#hrDate").value = er.data || today(); $("#hrPass").value = er.pass || ""; $("#hrObs").value = er.obs || "";
    }
    modal.hidden = false;
  }
  const closeSave = () => { modal.hidden = true; pending = null; };
  const cancelSave = () => { if (batch && batch.i > 0) toast(`${batch.i} de ${batch.n} placas foram salvas; as demais não.`, true); batch = null; closeSave(); };
  const askYesNo = (t, x) => window.AskYesNo(t, x);
  async function startSave(type) {
    if (type === "plate" && window.Plates && window.Plates.count() > 1 && canEdit()) {
      const n = window.Plates.count();
      const ok = await askYesNo("Salvar todas as placas?", `Há ${n} placas nesta contagem. A janela de salvar vai abrir uma vez para cada placa, começando pela Placa 1, e cada uma vira um registro no histórico.<br><br>Se ainda quiser ajustar alguma placa, clique em <b>Cancelar</b>.`);
      if (!ok) return;
      batch = { n, i: 0, grp: uid(), prev: null };
      await window.Plates.select(0);
    } else batch = null;
    openSave(type);
    if (modal.hidden) batch = null;   // não abriu (erro de validação)
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-hsave]");
    if (b) startSave(b.dataset.hsave);
    if (!modal.hidden && (e.target === modal || e.target.closest("[data-hs-close]"))) cancelSave();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !modal.hidden) cancelSave(); });
  $("#hrPass").addEventListener("input", (e) => (e.target.value = e.target.value.replace(/\D/g, "").slice(0, 3)));
  $("#hsForm").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!pending) return;
    const rec = {
      id: uid(), type: pending.type, ts: new Date().toISOString(), data: $("#hrDate").value || today(),
      lin: $("#hrLine").value, pes: $("#hrPerson").value, pass: $("#hrPass").value, obs: $("#hrObs").value.trim(),
      summary: pending.S, details: pending.D,
    };
    if (pending.map) rec.map = pending.map;
    if (pending.form) rec.form = pending.form;
    if (pending.editId) {
      const { id, ts, type, ...patch } = rec;
      // mapa: se a configuração da placa não mudou, mantém o mapa salvo (preserva ajustes feitos nele)
      if (recEdit.rec.map && mapSig() === recEdit.sig) patch.map = recEdit.rec.map;
      patch.editadoEm = new Date().toISOString();
      if (!updRec(pending.editId, patch)) return;
      closeSave(); endRecEdit(true); render();
      toast(`${TYPES[type]}: alterações salvas no histórico.`);
      return;
    }
    if (!addRec(rec)) return;
    closeSave();
    render();
    if (batch && batch.i < batch.n - 1) {   // próxima placa
      batch.prev = { lin: rec.lin, pes: rec.pes, data: rec.data, pass: rec.pass };
      batch.i++;
      toast(`Placa ${batch.i} de ${batch.n} salva. Agora a placa ${batch.i + 1}.`);
      window.Plates.select(batch.i).then(() => { openSave("plate"); if (modal.hidden) batch = null; });
      return;
    }
    // salvou: a tela volta limpa (ajustes depois são feitos por "Editar registro" no histórico)
    const clickClear = (k) => $$(`[data-clear="${k}"]`).forEach((b) => b.click());
    if (rec.type === "sub" && window.SubClear) window.SubClear();
    if (rec.type === "count") clickClear("count");
    if (rec.type === "viab") clickClear("viab");
    if (rec.type === "plate") { clickClear("plate"); clickClear("count"); }
    const nb = batch ? batch.n : 0; batch = null;
    toast(nb ? `${nb} placas salvas no histórico, cada uma em um registro. <a href="#hist">Ver histórico</a>` : `${TYPES[rec.type]}: registro salvo no histórico. <a href="#hist">Ver histórico</a>`);
  });

  /* ---------- aviso rápido ---------- */
  let toastT;
  function toast(html, warn) {
    const el = $("#toast");
    el.innerHTML = html; el.className = "toast" + (warn ? " warn" : ""); el.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => (el.hidden = true), warn ? 4000 : 5000);
  }

  /* ---------- tela do histórico ---------- */
  let tab = "";
  let onlyNoRead = false;
  const open = new Set();
  // mini-mapa da placa salvo no registro
  function mapHtml(m) {
    const COL = { A: "#cfe6c8", B: "#9cc3ec", C: "#f0c987", D: "#d5b3f0", E: "#8fd9d2", F: "#f2a7bd", G: "#d8e08a", H: "#e3e3e3" };
    const lab = { ctl: "Controle", pbs: "PBS", blank: "Blank", empty: "Vazio" };
    const cells = m.wells.map((w) => {
      const tip = w.t === "cell" ? `${w.id} · ${w.s || "Amostra"}${w.g ? " · densidade " + w.g : ""}` : `${w.id} · ${lab[w.t]}`;
      const sn = (n) => { n = String(n || "").trim(); const m = n.match(/^(amostra|amost\.?|am)\s*(\d+)$/i); return m ? m[2] : n.replace(/\s+/g, "").slice(0, 4); };
      const ab = w.t === "cell" ? sn(w.s) : w.t === "ctl" ? "CC" : w.t === "blank" ? "B" : "";
      return `<span class="mw t-${w.t}${ab.length >= 4 ? " l4" : ab.length === 3 ? " l3" : ""}" title="${esc(tip)}"${w.t === "cell" || w.t === "ctl" ? ` style="--c:${COL[w.g] || "#cfe6c8"}"` : ""}>${esc(ab)}</span>`;
    }).join("");
    // legenda por coluna
    const cols = [];
    for (let c = 1; c <= m.C; c++) {
      const ws = m.wells.filter((w) => +w.id.slice(1) === c);
      const cnt = {}; ws.forEach((w) => (cnt[w.t] = (cnt[w.t] || 0) + 1));
      const main = Object.keys(cnt).filter((k) => k !== "pbs" && k !== "empty").sort((a, b) => cnt[b] - cnt[a])[0];
      if (!main) continue;
      const w0 = ws.find((w) => w.t === main);
      const name = main === "cell" ? (w0.s || "Amostra") : lab[main];
      cols.push(`<span><b>${c}</b> ${esc(name)}${w0.g ? ` <em>(${esc(w0.g)})</em>` : ""} · ${cnt[main]} poços</span>`);
    }
    return `<div class="hmap"><div class="hmap-title mono">MAPA DA PLACA · ${m.f} POÇOS</div>
      <div class="hmap-grid" style="--cols:${m.C}"><span></span>${Array.from({ length: m.C }, (_, i) => `<span class="ml">${i + 1}</span>`).join("")}
      ${Array.from({ length: m.R }, (_, r) => `<span class="ml">${"ABCDEFGH"[r]}</span>` + cells.split("</span>").slice(r * m.C, r * m.C + m.C).map((x) => x + "</span>").join("")).join("")}</div>
      <div class="hmap-leg">${cols.join("")}</div></div>`;
  }
  /* ---------- edição de registro ---------- */
  let editing = null, pendingEdit = null;
  /* ---------- editor do mapa da placa (dentro de "Editar registro") ---------- */
  const FMT = { 6: [2, 3], 12: [3, 4], 24: [4, 6], 48: [6, 8], 96: [8, 12] };
  const ECOL = { A: "#cfe6c8", B: "#9cc3ec", C: "#f0c987", D: "#d5b3f0", E: "#8fd9d2", F: "#f2a7bd", G: "#d8e08a", H: "#e3e3e3" };
  let emap = null, emapId = null, etool = "cell", ename = "", eg = "", epaint = false;
  const blankMap = (f) => { const [R, C] = FMT[f]; const wells = []; for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) wells.push({ id: "ABCDEFGH"[r] + (c + 1), t: "empty" }); return { f, R, C, wells }; };
  function wellLabel(w) {
    if (w.t === "ctl") return "CC";
    if (w.t === "blank") return "B";
    if (w.t !== "cell") return "";
    const n = String(w.s || "").trim(); const m = n.match(/^(amostra|amost\.?|am)\s*(\d+)$/i);
    return m ? m[2] : n.replace(/\s+/g, "").slice(0, 4);
  }
  function wellHtml(w, i) {
    const lb = wellLabel(w);
    const st = w.t === "cell" || w.t === "ctl" ? ` style="--c:${ECOL[w.g] || "#cfe6c8"}"` : "";
    return `<button type="button" class="mw ew t-${w.t}${lb.length >= 4 ? " l4" : lb.length === 3 ? " l3" : ""}" data-ew="${i}"${st} title="${w.id}${w.t === "cell" ? " · " + esc(w.s || "Amostra") : ""}">${esc(lb)}</button>`;
  }
  function mapEditor() {
    if (!emap) {
      return `<p class="he-nomap">Este registro não tem mapa da placa. Escolha o formato para criar um:</p>
        <div class="seg sm">${[6, 12, 24, 48, 96].map((f) => `<button type="button" data-emnew="${f}">${f} poços</button>`).join("")}</div>`;
    }
    const gs = [...new Set(emap.wells.filter((w) => w.g).map((w) => w.g))].sort();
    const cnt = (t) => emap.wells.filter((w) => w.t === t).length;
    return `
      <div class="em-tools">
        <span class="pm-label">Marcar poços como:</span>
        <div class="seg sm" id="emTools">
          ${[["cell", "Amostra"], ["ctl", "Controle"], ["blank", "Blank"], ["pbs", "PBS"], ["empty", "Vazio"]].map(([k, l]) => `<button type="button" class="${etool === k ? "on" : ""}" data-etool="${k}"><i class="sw sw-${k}"></i>${l}</button>`).join("")}
        </div>
      </div>
      <div class="em-opts">
        <label class="lf-field"><span>Nome da amostra (para os poços marcados como Amostra)</span><input id="emName" value="${esc(ename)}" placeholder="Ex.: 3M3M" /></label>
        <label class="lf-field"><span>Densidade</span><select id="emG"><option value="">—</option>${[...new Set([...gs, "A", "B", "C", "D"])].map((g) => `<option${g === eg ? " selected" : ""}>${g}</option>`).join("")}</select></label>
      </div>
      <div class="hmap-grid em-grid" style="--cols:${emap.C}"><span></span>${Array.from({ length: emap.C }, (_, i) => `<span class="ml">${i + 1}</span>`).join("")}
        ${Array.from({ length: emap.R }, (_, r) => `<span class="ml">${"ABCDEFGH"[r]}</span>` + emap.wells.slice(r * emap.C, r * emap.C + emap.C).map((w, k) => wellHtml(w, r * emap.C + k)).join("")).join("")}
      </div>
      <small class="em-sum">Clique ou arraste sobre os poços. ${cnt("cell")} amostra · ${cnt("ctl")} controle · ${cnt("blank")} blank · ${cnt("pbs")} PBS · ${cnt("empty")} vazios ·
        <button type="button" class="link-btn" data-emfmt>trocar formato</button></small>`;
  }
  function paintWell(i) {
    const w = emap.wells[i];
    const c = +w.id.slice(1);
    if (etool === "cell") Object.assign(w, { t: "cell", c, s: ename.trim(), g: eg });
    else if (etool === "ctl") { w.t = "ctl"; w.g = eg || w.g || ""; delete w.s; delete w.c; }
    else { w.t = etool; delete w.s; delete w.c; delete w.g; }
    const el = document.querySelector(`[data-ew="${i}"]`);
    if (el) el.outerHTML = wellHtml(w, i);
  }
  const refreshEditor = () => { const box = $("#heMap"); if (box) box.innerHTML = mapEditor(); };

  function editForm(r) {
    const B = window.Bank;
    const lines = B ? B.lines().map((l) => l.nome) : [], people = B ? B.people().filter((p) => p.tipo !== "FORNECEDOR").map((p) => p.nome) : [];
    const opts = (list, cur) => `<option value="">— não informar —</option>` + [...new Set([...list, ...(cur ? [cur] : [])])].map((o) => `<option${o === cur ? " selected" : ""}>${esc(o)}</option>`).join("");
    if (!emap || emapId !== r.id) { emapId = r.id; emap = r.map ? JSON.parse(JSON.stringify(r.map)) : null; }
    const isPlate = r.type === "plate";
    const names = isPlate ? `<div class="he-names"><span class="pm-label">Mapa da placa</span><div id="heMap">${mapEditor()}</div></div>` : "";
    return `<form class="he-form" data-heform="${r.id}" autocomplete="off">
      <div class="ef-title">Editar registro</div>
      <div class="lf-grid hs-grid">
        <label class="lf-field"><span>Linhagem</span><select name="lin">${opts(lines, r.lin)}</select></label>
        <label class="lf-field"><span>Pesquisador solicitante</span><select name="pes">${opts(people, r.pes)}</select></label>
        <label class="lf-field"><span>Data</span><input name="data" type="date" value="${esc(r.data)}" /></label>
        <label class="lf-field"><span>Passagem</span><input name="pass" inputmode="numeric" value="${esc(r.pass)}" /></label>
        <label class="lf-field hs-wide"><span>Observação</span><input name="obs" value="${esc(r.obs)}" /></label>
      </div>
      ${names}
      <div class="he-names"><span class="pm-label">Resumo (cartão do registro)</span>
        <div class="he-grid">${(r.summary || []).map(([k, v], i) => `<label class="he-row"><span>${esc(k)}</span><input data-hesum="${i}" value="${esc(v)}" /></label>`).join("")}</div></div>
      <div class="he-names"><span class="pm-label">Dados do registro</span>
        <div class="he-grid">${(r.details || []).map(([k, v], i) => (v === null
          ? `<div class="he-sec mono">${esc(k)}</div>`
          : `<label class="he-row"><span>${esc(k)}</span><input data-hedet="${i}" value="${esc(v)}" /></label>`)).join("")}</div></div>
      <div class="lf-actions"><button type="submit" class="btn-primary">Salvar alterações</button><button type="button" class="btn-clear" data-hecancel>Cancelar</button></div>
    </form>`;
  }
  if (window.Auth) window.Auth.onChange((m) => {
    if (m === "edit" && pendingEdit) { editing = pendingEdit; open.add(pendingEdit); pendingEdit = null; render(); }
    else if (m !== "edit") { pendingEdit = null; if (editing) { editing = null; render(); } }
  });
  function renderNote() {
    const note = $("#hNote");
    if (!note) return;
    if (!ONLINE()) { note.innerHTML = "Modo local: o histórico fica salvo <strong>neste navegador</strong>."; return; }
    if (!H().supported()) { note.innerHTML = '<b class="warn">A planilha ainda não tem a aba Histórico.</b> Atualize o código do Apps Script (Code.gs) e faça uma nova versão da implantação para sincronizar o histórico.'; return; }
    const local = loadLocal().filter((r) => !H().list().some((x) => x.id === r.id));
    note.innerHTML = "Registros salvos na <strong>Planilha Google</strong> do laboratório: todos os aparelhos veem o mesmo histórico." +
      (local.length && H().ready() ? `<br><button type="button" class="link-btn" id="hMigrate">Enviar ${local.length} ${local.length === 1 ? "registro salvo" : "registros salvos"} neste aparelho (modo de teste) para a planilha</button>` : "");
    const b = $("#hMigrate");
    if (b) b.addEventListener("click", async () => {
      if (!canEdit()) { if (window.Auth) window.Auth.ask(); return; }
      if (!(await window.ask(`Enviar ${local.length} registros do modo de teste para o histórico oficial?`))) return;
      if (H().addMany(local)) { storeLocal([]); render(); toast("Registros enviados para a planilha."); }
    });
  }
  function render() {
    renderNote();
    const all = load();
    $$("[data-hc]").forEach((el) => { const k = el.dataset.hc; el.textContent = all.filter((r) => !k || GROUP(r.type) === k).length; });
    const hc = $("#histHomeCount"); if (hc) hc.textContent = all.length ? `· ${all.length} ${all.length === 1 ? "registro" : "registros"}` : "";
    const q = ($("#hSearch").value || "").toLowerCase();
    // leituras de absorbância ligadas a cada plaqueamento
    const reads = {};
    all.forEach((r) => { if (r.type === "abs" && r.abs && r.abs.ref) (reads[r.abs.ref] = reads[r.abs.ref] || []).push(r); });
    const needsRead = (r) => r.type === "plate" && r.map && !reads[r.id];
    const pending = all.filter(needsRead).length;
    let fb = $("#hNoRead");
    if (!fb) { fb = document.createElement("div"); fb.id = "hNoRead"; fb.className = "hnr"; $("#hList").insertAdjacentElement("beforebegin", fb); }
    const showF = (!tab || tab === "count") && (pending || onlyNoRead);
    fb.hidden = !showF;
    if (!showF) onlyNoRead = false;
    fb.innerHTML = showF ? `<button type="button" class="hnr-btn${onlyNoRead ? " on" : ""}" data-noread><span class="rd-dot"></span>${onlyNoRead ? "Mostrando só plaqueamentos sem leitura" : "Ver só plaqueamentos sem leitura"} <b>${pending}</b></button>${onlyNoRead ? '<button type="button" class="link-btn" data-noread>mostrar todos</button>' : ""}` : "";
    const items = all.filter((r) => !tab || GROUP(r.type) === tab)
      .filter((r) => !onlyNoRead || needsRead(r))
      .filter((r) => !q || [r.lin, r.pes, r.obs, TYPES[r.type], fmtDate(r.data)].join(" ").toLowerCase().includes(q))
      .sort((a, b) => (b.data + b.ts).localeCompare(a.data + a.ts));
    $("#hList").innerHTML = items.length ? items.map((r) => {
      const isOpen = open.has(r.id);
      return `
      <article class="hrec${isOpen ? " open" : ""}${r.type === "plate" && r.map ? (reads[r.id] ? " rd-ok" : " rd-no") : ""}">
        <div class="hrec-head" data-hopen="${r.id}" role="button" tabindex="0">
          <div class="hrec-date"><b>${fmtDate(r.data)}</b><span>${fmtTime(r.ts)}</span></div>
          <div class="hrec-main">
            <div class="hrec-title"><span class="tag ht-${GROUP(r.type)}">${TYPES[r.type].toUpperCase()}</span><b>${esc(r.lin || "Linhagem não informada")}</b>${r.pass ? `<span class="hrec-pass">P${esc(r.pass)}</span>` : ""}${r.type === "plate" && r.map ? (reads[r.id] ? `<span class="rd-badge ok" title="Leitura de absorbância registrada">✓ ${reads[r.id].length > 1 ? reads[r.id].length + " leituras" : "Leitura registrada"}</span>` : `<span class="rd-badge no" title="Ainda não há leitura de absorbância para esta placa"><span class="rd-dot"></span>Sem leitura</span>`) : ""}</div>
            <div class="hrec-sum">${r.summary.map(([k, val]) => `<span><em>${esc(k)}</em> ${esc(val)}</span>`).join("")}</div>
            ${r.pes || r.obs ? `<div class="hrec-meta">${r.pes ? esc(r.pes) : ""}${r.pes && r.obs ? " · " : ""}${r.obs ? `<i>${esc(r.obs)}</i>` : ""}</div>` : ""}
          </div>
          <i class="chev${isOpen ? " up" : ""}">▾</i>
        </div>
        ${isOpen ? `
        <div class="hrec-body">
          ${r.map ? mapHtml(r.map) : ""}
          ${r.type === "plate" && reads[r.id] ? `<p class="rd-list"><b>Leituras desta placa:</b> ${reads[r.id].map((a) => `${fmtDate(a.data)}${a.abs.wl ? " · " + esc(a.abs.wl) + " nm" : ""}${a.abs.cond ? " · " + esc(a.abs.cond) : ""}`).join(" | ")} <small>(aba Leituras)</small></p>` : ""}
          <dl>${(r.abs && r.abs.an && r.abs.an.length ? r.details.filter(((on) => ([k, val]) => { if (val === null) on = !/^Viabilidade · /.test(k); return on; })(true)) : r.details).map(([k, val]) => (val === null ? `<dt class="sec">${esc(k)}</dt>` : `<dt>${esc(k)}</dt><dd>${esc(val || "—")}</dd>`)).join("")}</dl>
          ${editing === r.id ? editForm(r) : ""}
          ${r.abs ? ((pl) => (pl && pl.map ? mapHtml(pl.map) : ""))(load().find((x) => x.id === r.abs.ref)) : ""}
          ${r.abs && window.AbsView ? window.AbsView.photosHtml(r.abs) : ""}
          ${r.abs && window.AbsView ? window.AbsView.gridHtml(r.abs, load().find((x) => x.id === r.abs.ref)) : ""}
          ${r.abs && window.AbsCalc ? window.AbsCalc.resultsHtml(r.abs, load().find((x) => x.id === r.abs.ref)) : ""}
          <div class="hrec-actions">
            ${r.type === "plate" && r.map ? `<button type="button" class="btn-save sm" data-goabs="${r.id}"><span class="lock-ic" aria-hidden="true">🔒</span>Registrar leitura de absorbância</button>` : ""}
            <button type="button" class="btn-clear sm" data-hedit="${r.id}"><span class="lock-ic" aria-hidden="true">🔒</span>${editing === r.id ? "Fechar edição" : "Editar registro"}</button>
            <button type="button" class="btn-danger sm" data-hdel="${r.id}"><span class="lock-ic" aria-hidden="true">🔒</span>Excluir registro</button>
          </div>
        </div>` : ""}
      </article>`;
    }).join("") : `<p class="empty">${all.length ? "Nenhum registro encontrado." : "Nenhum registro salvo ainda. Use “Salvar no histórico” nas telas de cálculo."}</p>`;
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-noread]")) { onlyNoRead = !onlyNoRead; render(); } });
  $("#hTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-htab]"); if (!b) return;
    tab = b.dataset.htab;
    $$("#hTabs [data-htab]").forEach((x) => x.classList.toggle("on", x === b));
    render();
  });
  $("#hSearch").addEventListener("input", render);
  $("#hList").addEventListener("click", async (e) => {
    const ed = e.target.closest("[data-hedit]");
    if (ed) {
      const id = ed.dataset.hedit;
      const er = load().find((x) => x.id === id);
      if (er && er.type === "abs" && er.abs && window.AbsView) { window.AbsView.load(id); return; }   // leitura: edita na própria tela de citotoxicidade
      if (er && ["count", "plate", "viab", "sub"].includes(er.type)) { startRecEdit(id); return; }       // reabre a tela original do registro
      if (!canEdit()) { pendingEdit = id; if (window.Auth) window.Auth.ask(); return; }
      editing = editing === id ? null : id; emap = null; emapId = null; render(); return;
    }
    if (e.target.closest("[data-hecancel]")) { editing = null; emap = null; emapId = null; render(); return; }
    const ga = e.target.closest("[data-goabs]");
    if (ga) { if (window.AbsView) window.AbsView.open(ga.dataset.goabs); return; }
    const la = e.target.closest("[data-loadabs]");
    if (la) { if (window.AbsView) window.AbsView.load(la.dataset.loadabs); return; }
    const tl = e.target.closest("[data-etool]"); if (tl) { etool = tl.dataset.etool; refreshEditor(); return; }
    const nw = e.target.closest("[data-emnew]"); if (nw) { emap = blankMap(+nw.dataset.emnew); refreshEditor(); return; }
    if (e.target.closest("[data-emfmt]")) {
      const f = prompt("Novo formato da placa (6, 12, 24, 48 ou 96 poços). As marcações atuais serão apagadas.", emap ? emap.f : 96);
      if (f && FMT[+f]) { emap = blankMap(+f); refreshEditor(); }
      return;
    }
    const d = e.target.closest("[data-hdel]");
    if (d) {
      if (!canEdit()) { if (window.Auth) window.Auth.ask(); return; }
      const r = load().find((x) => x.id === d.dataset.hdel);
      if (r && (await window.ask(`Excluir o registro de ${TYPES[r.type].toLowerCase()} de ${fmtDate(r.data)}${r.lin ? " (" + r.lin + ")" : ""}? Essa ação não pode ser desfeita.`))) {
        if (delRec(r.id)) { open.delete(r.id); render(); }
      }
      return;
    }
    const h = e.target.closest("[data-hopen]");
    if (h) { const id = h.dataset.hopen; open.has(id) ? open.delete(id) : open.add(id); render(); }
  });
  $("#hList").addEventListener("pointerdown", (e) => {
    const tl = e.target.closest("[data-etool]");
    if (tl) { e.preventDefault(); etool = tl.dataset.etool; refreshEditor(); return; }
    const w = e.target.closest("[data-ew]"); if (!w || !emap) return;
    e.preventDefault(); epaint = true; paintWell(+w.dataset.ew);
  });
  $("#hList").addEventListener("pointerover", (e) => {
    if (!epaint) return; const w = e.target.closest("[data-ew]"); if (w) paintWell(+w.dataset.ew);
  });
  document.addEventListener("pointerup", () => { if (epaint) { epaint = false; setTimeout(refreshEditor, 0); } });
  $("#hList").addEventListener("input", (e) => {
    if (e.target.id === "emName") ename = e.target.value;
  });
  $("#hList").addEventListener("change", (e) => { if (e.target.id === "emG") eg = e.target.value; });
  $("#hList").addEventListener("submit", (e) => {
    const f = e.target.closest("[data-heform]");
    if (!f) return;
    e.preventDefault();
    if (!canEdit()) { if (window.Auth) window.Auth.ask(); return; }
    const id = f.dataset.heform;
    const r = load().find((x) => x.id === id);
    if (!r) return;
    const el = f.elements;
    const patch = { lin: el.lin.value, pes: el.pes.value, data: el.data.value || r.data, pass: el.pass.value.replace(/\D/g, "").slice(0, 3), obs: el.obs.value.trim(), editadoEm: new Date().toISOString() };
    const dets = $$("[data-hedet]", f), sums = $$("[data-hesum]", f);
    if (dets.length) { patch.details = r.details.map((d) => d.slice()); dets.forEach((i) => (patch.details[+i.dataset.hedet][1] = i.value.trim())); }
    if (sums.length) { patch.summary = r.summary.map((d) => d.slice()); sums.forEach((i) => (patch.summary[+i.dataset.hesum][1] = i.value.trim())); }
    if (emap && emapId === id) patch.map = emap;
    if (updRec(id, patch)) { editing = null; emap = null; emapId = null; render(); toast("Registro atualizado."); }
  });
  $("#hList").addEventListener("keydown", (e) => {
    const h = e.target.closest("[data-hopen]");
    if (h && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); h.click(); }
  });
  $("#hExport").addEventListener("click", () => {
    const cell = (x) => `"${String(x ?? "").replace(/"/g, '""')}"`;
    const rows = [["TIPO", "DATA", "LINHAGEM", "PASSAGEM", "PESQUISADOR", "OBSERVAÇÃO", "DETALHES"]].concat(load().map((r) => [
      TYPES[r.type], fmtDate(r.data), r.lin, r.pass, r.pes, r.obs,
      r.details.map(([k, val]) => (val === null ? `[${k}]` : `${k}: ${val}`)).join(" | "),
    ]));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    a.download = `historico-${today()}.csv`; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  });
  document.addEventListener("viewchange", (e) => {
    if (e.detail === "hist" || e.detail === "home") render();
    if (["count", "viab", "sub"].includes(e.detail)) fillWho();
  });
  // "Limpar campos" também limpa linhagem e pesquisador da tela
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-clear], [data-clear-sub]");
    if (!b) return;
    const k = b.hasAttribute("data-clear-sub") ? "sub" : b.dataset.clear;
    const row = $(`.who-row[data-who="${k}"]`);
    if (row) $$("select", row).forEach((s) => (s.value = ""));
  });
  window.HistAPI = {
    list: () => load(), mapHtml: (m) => mapHtml(m), types: TYPES,
    add: (rec) => { const ok = addRec(rec); if (ok) render(); return ok; },
    update: (id, patch) => { const ok = updRec(id, patch); if (ok) render(); return ok; },
    toast: (h, w) => toast(h, w),
  };
  document.addEventListener("bankdata", () => setTimeout(render, 0));
  render();
  fillWho();
})();
