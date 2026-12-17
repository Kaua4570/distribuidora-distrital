// Tela da cozinha: o que preparar. Sem telefone, endereço ou valores.
import { esc } from "./entrega.js";
import { iniciar, atualizar, el, hora } from "./equipe.js";

const emPreparo = lista => lista.filter(p => p.status === "Em Preparo" && !p.prontoEm);

iniciar("cozinha", pedidos => {
  el("lista").innerHTML = emPreparo(pedidos).map(p => `
    <article class="cartao">
      <div class="topo"><strong>#${esc(p.numeroPedido)} · ${esc(p.cliente)}</strong><span>${hora(p)}</span></div>
      <span class="selo">${p.tipoEntrega === "Entrega" ? "🛵 Entrega" : "🏠 Retirada"}</span>
      <ul>${(p.itens || []).map(i => `<li><b>${esc(i.qtd)}×</b> ${esc(i.nome)}</li>`).join("")}</ul>
      ${p.observacoes ? `<p class="obs">Obs: ${esc(p.observacoes)}</p>` : ""}
      <button type="button" class="principal" data-pronto="${esc(p.id)}">✅ Pronto</button>
    </article>`).join("") || `<p class="vazio">Nenhum pedido em preparo.</p>`;
}, pedidos => emPreparo(pedidos).map(p => p.id));

el("lista").addEventListener("click", e => {
  const id = e.target.closest("[data-pronto]")?.dataset.pronto;
  if (id) atualizar(id, { prontoEm: new Date().toISOString() });
});
