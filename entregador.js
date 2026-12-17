// Tela do entregador: pegar pedidos, seguir a rota e confirmar a entrega.
import { esc } from "./entrega.js";
import { iniciar, atualizar, el, hora, avisar } from "./equipe.js";

const real = v => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const entregas = lista => lista.filter(p => p.tipoEntrega === "Entrega");
const paraPegar = lista => entregas(lista).filter(p => p.status === "Em Preparo");

function cartao(p, naRota){
  let tel = String(p.telefone || "").replace(/\D/g, "");
  if (tel.length <= 11) tel = "55" + tel;
  const loc = p.localizacao;
  const destino = loc ? `${Number(loc.lat)},${Number(loc.lng)}` : encodeURIComponent(p.endereco);
  const texto = encodeURIComponent("Sou entregador do Disk Dourado, estou indo no seu endereço 🛵");
  return `
    <article class="cartao">
      <div class="topo"><strong>#${esc(p.numeroPedido)} · ${esc(p.cliente)}</strong><span>${hora(p)}</span></div>
      ${naRota ? "" : `<span class="selo ${p.prontoEm ? "ok" : ""}">${p.prontoEm ? "✅ Pronto" : "Em preparo"}</span>`}
      <p>📍 ${esc(p.endereco)}${p.distanciaKm ? ` · ${Number(p.distanciaKm).toFixed(1)} km` : ""}</p>
      <p>${(p.itens || []).map(i => `${esc(i.qtd)}× ${esc(i.nome)}`).join(", ")}</p>
      ${p.observacoes ? `<p class="obs">Obs: ${esc(p.observacoes)}</p>` : ""}
      <p class="receber">${real(p.total)} · ${esc(p.pagamento)}${p.troco ? ` (troco p/ ${esc(p.troco)})` : ""}</p>
      ${naRota ? `
        <div class="botoes">
          <a href="https://www.google.com/maps/dir/?api=1&destination=${destino}" target="_blank" rel="noopener">🗺️ Mapa</a>
          <a href="https://wa.me/${tel}?text=${texto}" target="_blank" rel="noopener">💬 WhatsApp</a>
        </div>
        <button type="button" class="principal" data-entregue="${esc(p.id)}">Entregue</button>`
      : `<button type="button" class="principal" data-pegar="${esc(p.id)}">Pegar entrega</button>`}
    </article>`;
}

let atuais = [];
iniciar("entrega", pedidos => {
  atuais = pedidos;
  const rota = entregas(pedidos).filter(p => p.status === "Saiu para Entrega");
  const hoje = new Date().toDateString();
  const feitas = entregas(pedidos).filter(p => p.entregueEm && new Date(p.entregueEm).toDateString() === hoje);
  el("resumo").textContent = `Hoje: ${feitas.length} entrega(s) · ${real(feitas.reduce((s, p) => s + (Number(p.taxaEntrega) || 0), 0))} em taxas`;
  el("rota").innerHTML = rota.map(p => cartao(p, true)).join("") || `<p class="vazio">Nenhuma entrega na rota.</p>`;
  el("lista").innerHTML = paraPegar(pedidos).map(p => cartao(p, false)).join("") || `<p class="vazio">Nada para pegar agora.</p>`;
}, pedidos => paraPegar(pedidos).filter(p => p.prontoEm).map(p => p.id));

document.querySelector("main").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (b?.dataset.pegar){
    const p = atuais.find(x => x.id === b.dataset.pegar);
    if (!p.prontoEm && !confirm("A cozinha ainda não marcou como pronto. Pegar mesmo assim?")) return;
    atualizar(p.id, { status: "Saiu para Entrega", emRota: true });
  }
  if (b?.dataset.entregue && confirm("Confirmar entrega?")){
    const agora = new Date().toISOString();
    atualizar(b.dataset.entregue, { status: "Finalizado", entregueEm: agora, finalizadoEm: agora });
    avisar("Entrega confirmada.");
  }
});
