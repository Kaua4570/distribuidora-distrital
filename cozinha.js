// Tela da cozinha: o que preparar. Sem telefone, endereço ou valores.
import { esc } from "./entrega.js";
import { iniciar, atualizar, el, hora } from "./equipe.js?v=3";

const emPreparo = lista => lista.filter(p => p.status === "Em Preparo" && !p.prontoEm).reverse();
let atuais = [];

function imprimir(p){
  const j = window.open("", "_blank", "width=380,height=600");
  if (!j) return;
  j.document.write(`<pre style="font:16px monospace">VIA DA COZINHA\n#${esc(p.numeroPedido)} ${esc(p.cliente)}\n${hora(p)} · ${p.tipoEntrega === "Entrega" ? "ENTREGA" : "RETIRADA"}\n--------------------\n${
    (p.itens || []).map(i => `${esc(i.qtd)}x ${esc(i.nome)}${i.obs ? `\n   >> ${esc(i.obs)}` : ""}`).join("\n")}${p.observacoes ? `\n--------------------\nObs: ${esc(p.observacoes)}` : ""}</pre>`);
  j.document.close(); j.print();
}

iniciar("cozinha", pedidos => {
  const lista = emPreparo(pedidos);
  atuais = lista;
  el("resumo").textContent = `${lista.length} em preparo · o som toca quando chega pedido novo`;
  el("lista").innerHTML = lista.map(p => `
    <div class="oc" data-id="${esc(p.id)}">
      <div class="h"><span class="grande">#${esc(p.numeroPedido)} · ${esc(p.cliente)}</span><span class="m">${hora(p)}</span></div>
      <div><span class="tag">${p.tipoEntrega === "Entrega" ? "Entrega" : "Retirada"}</span></div>
      ${(p.itens || []).map(i => `<div class="it2">${esc(i.qtd)}x ${esc(i.nome)}</div>${i.obs ? `<div class="obs-it">📝 ${esc(i.obs)}</div>` : ""}`).join("")}
      ${p.observacoes ? `<div class="m aten">“${esc(p.observacoes)}”</div>` : ""}
      <div class="acts"><button type="button" class="go" data-a="pronto">✅ Pronto</button><button type="button" data-a="print">🖨️ Imprimir</button></div>
    </div>`).join("") || `<div class="pcard">Nenhum pedido em preparo no momento.</div>`;
}, pedidos => emPreparo(pedidos).map(p => p.id));

el("lista").addEventListener("click", e => {
  const a = e.target.closest("[data-a]")?.dataset.a;
  const id = e.target.closest("[data-id]")?.dataset.id;
  if (a === "pronto") atualizar(id, { prontoEm: new Date().toISOString() });
  if (a === "print") imprimir(atuais.find(p => p.id === id));
});
