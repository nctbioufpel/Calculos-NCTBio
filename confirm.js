/* =========================================================
   Confirmação "Sim / Cancelar" do site
   - window.AskYesNo(título, texto) → Promise<boolean>
   - todo botão "Limpar campos" (data-clear, data-clear-sub) e os
     marcados com data-confirm pedem confirmação antes de agir
   ========================================================= */
(function () {
  "use strict";
  function AskYesNo(title, text, yes) {
    return new Promise((res) => {
      const box = document.createElement("div");
      box.className = "hs-modal yn-modal";
      box.innerHTML = `<div class="hs-card yn-card" role="dialog" aria-modal="true">
        <div class="obs-head"><b>${title}</b></div>${text ? `<p class="yn-txt">${text}</p>` : ""}
        <div class="lf-actions"><button type="button" class="btn-primary" data-yn="1">${yes || "Sim"}</button><button type="button" class="btn-clear" data-yn="0">Cancelar</button></div></div>`;
      const done = (v) => { box.remove(); document.removeEventListener("keydown", key, true); res(v); };
      const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } };
      box.addEventListener("click", (e) => { const b = e.target.closest("[data-yn]"); if (b) done(b.dataset.yn === "1"); else if (e.target === box) done(false); });
      document.addEventListener("keydown", key, true);
      document.body.appendChild(box);
      box.querySelector('[data-yn="0"]').focus();
    });
  }
  window.AskYesNo = AskYesNo;

  /* ---------- notação científica ao lado dos campos de quantidade de células ---------- */
  const sciH = (n) => { const e = Math.floor(Math.log10(n)); return `${(n / Math.pow(10, e)).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} × 10<sup>${e}</sup>`; };
  const isCellInput = (inp) => { const u = inp.nextElementSibling; return u && u.matches("em.u") && /^c[ée]lulas$/i.test(u.textContent.trim()); };
  function hint(inp) {
    if (!inp.matches || !inp.matches("input") || !isCellInput(inp)) return;
    const u = inp.nextElementSibling;
    let h = u.nextElementSibling;
    if (!h || !h.classList.contains("sci-hint")) { h = document.createElement("small"); h.className = "sci-hint"; u.insertAdjacentElement("afterend", h); }
    const d = inp.value.replace(/\D/g, ""), n = d ? Number(d) : 0;
    h.innerHTML = n >= 10 ? sciH(n) : "";
  }
  const scan = (root) => { (root.querySelectorAll ? root.querySelectorAll("input.num") : []).forEach(hint); };
  document.addEventListener("input", (e) => hint(e.target));
  const startScan = () => {
    scan(document);
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) { if (n.matches("input.num")) hint(n); scan(n); } }))).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startScan); else startScan();
  // versão simples: a frase até o primeiro "?" vira o título, o resto vira o texto
  const escH = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  window.ask = (msg, yes) => {
    const s = String(msg), i = s.indexOf("?");
    const title = i >= 0 && i < 180 ? s.slice(0, i + 1) : s, text = i >= 0 && i < 180 ? s.slice(i + 1).trim() : "";
    return AskYesNo(escH(title), escH(text).replace(/\n/g, "<br>"), yes);
  };

  const TXT = {
    count: "Os quadrantes, o volume do falcon, a linhagem e o pesquisador desta tela serão apagados.",
    viab: "As contagens de viabilidade e o volume desta tela serão apagados.",
    plate: "Os campos do plaqueamento, o volume da solução-mãe, a configuração da placa e a divisão das sobras serão apagados.",
    sub: "A contagem, as garrafas e os criotubos desta tela serão apagados.",
    samp: "Todos os campos da calculadora voltam ao padrão (efeito, médias, leitura piloto e critérios).",
  };
  // intercepta só cliques reais do usuário (cliques feitos pelo próprio site passam direto)
  let pass = null;
  document.addEventListener("click", (e) => {
    if (!e.isTrusted) return;
    const b = e.target.closest("[data-clear], [data-clear-sub], [data-confirm]");
    if (!b || b === pass) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const scope = b.hasAttribute("data-clear-sub") ? "sub" : b.dataset.clear;
    const title = b.dataset.confirmTitle || "Limpar campos?";
    const text = b.dataset.confirmText || TXT[scope] || "Os dados preenchidos serão apagados.";
    AskYesNo(title, text + "<br><br>Essa ação não pode ser desfeita.", b.dataset.confirmYes || "Sim").then((ok) => {
      if (!ok) return;
      pass = b; b.click(); pass = null;
    });
  }, true);
})();
