// Tela do entregador: o "+" puxa o pedido pelo número; a rota fica só com os pedidos dele.
import { esc } from "./entrega.js";
import { iniciar, atualizar, el, hora, avisar } from "./equipe.js?v=3";

const real = v => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const entregas = lista => lista.filter(p => p.tipoEntrega === "Entrega");
const minha = p => p.entregadorId === window.meuId;
let atuais = [];

function cartao(p){
  let tel = String(p.telefone || "").replace(/\D/g, "");
  if (tel.length <= 11) tel = "55" + tel;
  const loc = p.localizacao;
  const destino = loc ? `${Number(loc.lat)},${Number(loc.lng)}` : encodeURIComponent(p.endereco || "");
  const texto = encodeURIComponent("Sou entregador do Disk Dourado, estou indo no seu endereço 🛵");
  return `
    <div class="oc" data-id="${esc(p.id)}">
      <div class="h"><span>#${esc(p.numeroPedido)} · ${esc(p.cliente)}</span><span class="tag ${p.prontoEm ? "" : "warn"}">${p.prontoEm ? "Pronto" : "Em preparo"}</span></div>
      <div class="m">📍 ${esc(p.endereco)}${p.distanciaKm ? ` · ${Number(p.distanciaKm).toFixed(1)} km` : ""}</div>
      ${(p.itens || []).map(i => `<div class="it2">${esc(i.qtd)}x ${esc(i.nome)}</div>${i.obs ? `<div class="obs-it">📝 ${esc(i.obs)}</div>` : ""}`).join("")}
      ${p.pagamento === "Dinheiro" ? `<div class="m aten">💰 ${p.troco ? "Troco para " + esc(p.troco) : "Não precisa de troco"}</div>` : `<div class="m">${esc(p.pagamento)}</div>`}
      <div class="tot">${real(p.total)}</div>
      <div class="acts">
        <a href="https://www.google.com/maps/dir/?api=1&destination=${destino}" target="_blank" rel="noopener">🗺️ Google Maps</a>
        ${tel.length > 2 ? `<a href="https://wa.me/${tel}?text=${texto}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ""}
        <button type="button" class="go" data-a="entregue">✅ Entregue</button>
      </div>
    </div>`;
}

iniciar("entrega", pedidos => {
  atuais = pedidos;
  const hoje = new Date().toDateString();
  const feitas = entregas(pedidos).filter(p => minha(p) && p.entregueEm && new Date(p.entregueEm).toDateString() === hoje);
  el("ganho").textContent = real(feitas.reduce((s, p) => s + (Number(p.taxaEntrega) || 0), 0));
  const rota = entregas(pedidos).filter(p => minha(p) && p.status === "Saiu para Entrega");
  el("rota").innerHTML = rota.map(cartao).join("") ||
    `<div class="pcard">Nenhum pedido na rota. Toque no + e digite o número do pedido.</div>`;
}, () => []);

el("mais").addEventListener("click", () => {
  const f = el("form-add");
  f.hidden = !f.hidden;
  el("mais").textContent = f.hidden ? "+" : "×";
  if (!f.hidden) el("num").focus();
});

el("form-add").addEventListener("submit", e => {
  e.preventDefault();
  const n = el("num").value.trim().replace(/^#/, "");
  const p = entregas(atuais).reverse().find(x => String(x.numeroPedido) === n); // o mais recente com esse número
  if (!p) return avisar(`Pedido #${n} não encontrado ou não é entrega.`);
  if (p.status === "Saiu para Entrega" && p.entregadorId && !minha(p)) return avisar("Esse pedido já está com outro entregador.");
  if (p.status === "Saiu para Entrega" && minha(p)) return avisar("Esse pedido já está na sua rota.");
  if (p.status !== "Em Preparo" && p.status !== "Saiu para Entrega") return avisar("Esse pedido não está disponível para entrega.");
  const dados = p.status === "Em Preparo" ? { status: "Saiu para Entrega", emRota: true, entregadorId: window.meuId } : { entregadorId: window.meuId };
  atualizar(p.id, dados);
  el("num").value = ""; el("form-add").hidden = true; el("mais").textContent = "+";
  avisar(`Pedido #${n} na sua rota ✅`);
});

el("rota").addEventListener("click", e => {
  if (e.target.closest("[data-a=entregue]") && confirm("Confirmar entrega?")){
    const agora = new Date().toISOString();
    atualizar(e.target.closest("[data-id]").dataset.id, { status: "Finalizado", entregueEm: agora, finalizadoEm: agora });
    avisar("Entregue ✅");
  }
});
