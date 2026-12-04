/* =========================================================
   Vários plaqueamentos a partir da mesma contagem (mesma solução-mãe)
   - abas "Placa 1, Placa 2…" na tela de Plaqueamento
   - cada placa tem sua configuração (densidades, formato, PBS, blank, nomes)
   - as células que sobram (e a divisão em garrafas/criotubos) descontam todas as placas
   ========================================================= */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const view = $(".view-plate");
  if (!view) return;
  const fmtInt = (n) => Math.round(n).toLocaleString("pt-BR");
  const fmtDec = (n, d = 3) => n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: d });
  const decOf = (v) => { const n = parseFloat(String(v || "").replace(",", ".")); return isFinite(n) && n > 0 ? n : null; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const sci = (n) => { if (!isFinite(n) || n <= 0) return ""; const e = Math.floor(Math.log10(n)); return ` (${(n / Math.pow(10, e)).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} × 10<sup>${e}</sup>)`; };

  const DEF_PM = { format: "auto", pbsMode: "edge", layoutMode: "seq", pbsCols: [1, 12], pbsRows: [], blankCols: [], ctrlCols: [], colNames: {} };
  const blank = () => ({
    single: { cells: "", wells: "", wvol: "", ctrlOn: false, ctrl: "" },
    dg: { mode: "single", groups: [{ cells: "", wells: "", vol: "", ctrl: "" }, { cells: "", wells: "", vol: "", ctrl: "" }] },
    pm: JSON.parse(JSON.stringify(DEF_PM)), need: 0,
  });
  let plates = [blank()], cur = 0, extra = 0, busy = false;

  const val = (id) => { const el = document.getElementById(id); return el ? el.value : ""; };
  const currentNeed = () => (view.dataset.pmode === "multi" ? window.PlateNeedMulti : window.PlateNeedSingle) || 0;
  function capture() {
    return {
      single: { cells: val("pCells"), wells: val("pWells"), wvol: val("pWellVol"), ctrlOn: !!($("#pCtrlOn") && $("#pCtrlOn").checked), ctrl: val("pCtrl") },
      dg: window.PlateDgState ? window.PlateDgState.get() : null,
      pm: window.PlateMap && window.PlateMap.getState ? window.PlateMap.getState() : null,
      need: currentNeed(),
    };
  }
  async function apply(s) {
    const setv = (id, v) => { const el = document.getElementById(id); if (!el) return; el.value = v ?? ""; el.dispatchEvent(new Event("input", { bubbles: true })); };
    setv("pCells", s.single.cells); setv("pWells", s.single.wells); setv("pWellVol", s.single.wvol);
    const cb = $("#pCtrlOn");
    if (cb) { cb.checked = !!s.single.ctrlOn; cb.dispatchEvent(new Event("change", { bubbles: true })); setv("pCtrl", s.single.ctrl); }
    if (s.dg && window.PlateDgState) window.PlateDgState.set(s.dg);
    await wait(30);
    if (s.pm && window.PlateMap && window.PlateMap.setState) window.PlateMap.setState(s.pm);
    await wait(30);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }
  const otherNeed = () => plates.reduce((t, p, i) => t + (i === cur ? 0 : p.need || 0), 0) + extra;
  window.PlatesOther = otherNeed;
  const changed = () => document.dispatchEvent(new Event("platesother"));

  async function select(i) {
    if (busy || i === cur || !plates[i]) return;
    busy = true;
    plates[cur] = capture();
    cur = i;
    changed();                 // atualiza "outras placas" antes de carregar
    await apply(plates[cur]);
    plates[cur].need = currentNeed();
    changed();
    render();
    busy = false;
  }
  async function add(copy) {
    if (busy) return;
    plates[cur] = capture();
    const nw = copy ? JSON.parse(JSON.stringify(plates[cur])) : blank();
    nw.need = 0;
    plates.push(nw);
    busy = true;
    cur = plates.length - 1;
    changed();
    await apply(nw);
    plates[cur].need = currentNeed();
    changed(); render(); busy = false;
    window.scrollTo({ top: view.querySelector(".plates-bar").offsetTop - 10, behavior: "smooth" });
  }
  async function remove(i) {
    if (plates.length < 2) return;
    if (!(await window.ask(`Remover a Placa ${i + 1}? A configuração dela será descartada.`))) return;
    plates[cur] = capture();
    plates.splice(i, 1);
    const target = Math.min(i === cur ? Math.max(0, i - 1) : cur > i ? cur - 1 : cur, plates.length - 1);
    busy = true;
    cur = target;
    changed();
    await apply(plates[cur]);
    plates[cur].need = currentNeed();
    changed(); render(); busy = false;
  }

  /* ---------- barra de abas ---------- */
  const bar = document.createElement("div");
  bar.className = "plates-bar";
  const anchor = $(".count-col", view) || $(".page-sub", view);
  anchor.insertAdjacentElement(anchor.classList.contains("count-col") ? "afterbegin" : "afterend", bar);
  function summary() {
    if (plates.length < 2 && !extra) return "";
    const stock = window.PlateStock ? window.PlateStock() : null, rv = decOf(val("pResusp"));
    const needs = plates.map((p, i) => (i === cur ? currentNeed() : p.need || 0));
    const tot = needs.reduce((a, b) => a + b, 0) + extra;
    const aliq = stock && rv ? (tot * rv) / stock : null;
    const parts = needs.map((n, i) => `Placa ${i + 1}: ${n ? fmtInt(n) : "—"}`).join(" · ") + (extra ? ` · outras placas desta contagem: ${fmtInt(extra)}` : "");
    const left = stock ? stock - tot : null;
    return `<div class="pb-sum"><span>${parts}</span>
      <b>Total: ${fmtInt(tot)} células${sci(tot)}${aliq !== null ? ` · ${fmtDec(aliq)} mL da solução-mãe` : ""}${left !== null ? ` · ${left >= 0 ? `sobram ${fmtInt(left)} células${sci(left)}` : `<em class="bad-t">faltam ${fmtInt(-left)} células</em>`}` : ""}</b></div>`;
  }
  // solução-mãe: só a Placa 1 define o volume; sobras e divisão só aparecem na última placa
  const rv = $("#pResusp");
  const rvNote = document.createElement("small"); rvNote.className = "pb-rvnote"; rvNote.hidden = true;
  if (rv) rv.closest(".field").appendChild(rvNote);
  const lastNote = document.createElement("div"); lastNote.className = "pb-lastnote"; lastNote.hidden = true;
  const lu = $("#leftUse"); if (lu) lu.insertAdjacentElement("beforebegin", lastNote);
  function syncLocks() {
    const first = cur === 0, last = cur === plates.length - 1;
    if (rv) { rv.readOnly = !first; rv.tabIndex = first ? 0 : -1; rv.closest(".field").classList.toggle("pb-locked", !first); }
    rvNote.hidden = first;
    rvNote.innerHTML = first ? "" : `A solução-mãe é uma só: o volume vem da Placa 1. <button type="button" class="link-btn" data-ptab="0">alterar na Placa 1</button>`;
    view.classList.toggle("not-last-plate", !last);
    lastNote.hidden = last;
    lastNote.innerHTML = last ? "" : `As células que sobram e a divisão em garrafas e criotubos aparecem na última placa, já descontando todas. <button type="button" class="link-btn" data-ptab="${plates.length - 1}">ir para a Placa ${plates.length}</button>`;
  }
  [rvNote, lastNote].forEach((el) => el.addEventListener("click", (e) => { const b = e.target.closest("[data-ptab]"); if (b) select(+b.dataset.ptab); }));
  // botões de limpar: com mais de uma placa, "Limpar esta placa" + "Limpar todas as placas"
  const clearAll = $("[data-clear='plate']", view);
  const clearAllHtml = clearAll ? clearAll.innerHTML : "";
  const clearOne = document.createElement("button");
  clearOne.type = "button"; clearOne.className = "btn-clear"; clearOne.hidden = true;
  clearOne.setAttribute("data-confirm", "");
  clearOne.dataset.confirmTitle = "Limpar esta placa?";
  if (clearAll) { clearOne.innerHTML = clearAllHtml.replace("Limpar campos", "Limpar esta placa"); clearAll.insertAdjacentElement("beforebegin", clearOne); }
  clearOne.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    const b = blank();
    await apply(b);
    plates[cur] = capture();
    changed(); render(); busy = false;
  });
  function syncClear() {
    if (!clearAll) return;
    const many = plates.length > 1, editing = document.querySelector(".app").classList.contains("rec-editing");
    clearOne.hidden = !many || editing;
    clearOne.dataset.confirmText = `Só os campos da Placa ${cur + 1} serão apagados (células, poços, volumes, densidades, formato, PBS, blank e nomes). As outras placas e o volume da solução-mãe continuam.`;
    clearAll.innerHTML = many ? clearAllHtml.replace("Limpar campos", "Limpar todas as placas") : clearAllHtml;
    if (many) { clearAll.dataset.confirmTitle = "Limpar todas as placas?"; clearAll.dataset.confirmText = `As ${plates.length} placas, o volume da solução-mãe e a divisão das sobras serão apagados, e a tela volta para uma placa só.`; }
    else { delete clearAll.dataset.confirmTitle; delete clearAll.dataset.confirmText; }
  }
  function render() {
    syncLocks();
    syncClear();
    const editing = document.querySelector(".app").classList.contains("rec-editing");
    bar.innerHTML = `
      <div class="pb-row">
        <span class="pb-lab">Placas desta contagem</span>
        <div class="pb-tabs" role="tablist">
          ${plates.map((p, i) => `<button type="button" class="pb-tab${i === cur ? " on" : ""}" data-ptab="${i}" role="tab" aria-selected="${i === cur}">Placa ${i + 1}${plates.length > 1 && !editing ? `<span class="pb-x" data-pdel="${i}" title="Remover placa ${i + 1}">×</span>` : ""}</button>`).join("")}
        </div>
        ${editing ? "" : `<button type="button" class="pb-add" data-padd>+ nova placa</button><button type="button" class="pb-add" data-pdup>duplicar esta placa</button>`}
      </div>
      <div class="pb-sumwrap">${summary()}</div>
      ${plates.length > 1 ? `<small class="pb-hint">Todas as placas usam a mesma solução-mãe. As células que sobram (e a divisão em garrafas e criotubos) já descontam todas as placas. Ao salvar, cada placa vira um registro no histórico.</small>` : ""}`;
  }
  bar.addEventListener("click", (e) => {
    const del = e.target.closest("[data-pdel]");
    if (del) { e.stopPropagation(); remove(+del.dataset.pdel); return; }
    const tb = e.target.closest("[data-ptab]"); if (tb) { select(+tb.dataset.ptab); return; }
    if (e.target.closest("[data-padd]")) add(false);
    if (e.target.closest("[data-pdup]")) add(true);
  });
  // resumo atualizado enquanto digita
  let rt;
  const refreshSum = () => { clearTimeout(rt); rt = setTimeout(() => { const w = $(".pb-sumwrap", bar); if (w) w.innerHTML = summary(); }, 60); };
  view.addEventListener("input", refreshSum);
  view.addEventListener("click", (e) => { if (e.target.closest("[data-pmode], #btnAddDg, [data-dgdel]")) refreshSum(); });
  document.addEventListener("stockchange", refreshSum);
  document.addEventListener("leftoverchange", refreshSum);
  document.addEventListener("viewchange", (e) => { if (e.detail === "plate") render(); });

  // "Limpar campos" volta para uma placa só
  $$("[data-clear='plate']").forEach((b) => b.addEventListener("click", () => { plates = [blank()]; cur = 0; extra = 0; changed(); render(); }));

  window.Plates = {
    count: () => plates.length,
    current: () => cur,
    select: async (i) => { await select(i); await wait(60); },
    otherNeed: () => otherNeed(),
    isLast: () => cur === plates.length - 1,
    setExtra: (n) => { extra = +n || 0; changed(); render(); },
    render,
  };
  render();
})();
