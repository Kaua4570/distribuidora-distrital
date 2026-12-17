// Resumo do dia, relatório por período e clientes, calculados a partir dos pedidos.
import { esc } from "./entrega.js";

const el = id => document.getElementById(id);
const dataPedido = p => p.criadoEm?.toDate ? p.criadoEm.toDate() : new Date();
const cancelado = p => p.status === "Cancelado" && !p.entregueEm;
const soma = (lista, f) => lista.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const diaISO = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const diasAtras = n => { const d = new Date(); d.setDate(d.getDate() - n); return diaISO(d); };
const cartoes = lista => lista.map(([rotulo, valor]) => `<div class="metrica"><span>${rotulo}</span><strong>${valor}</strong></div>`).join("");

let ordem = "ultimo";

export function ligarRelatorios(pedidos, real){
  el("rel-de").value = el("rel-ate").value = diaISO(new Date());
  el("periodos").addEventListener("click", (e) => {
    const b = e.target.closest("[data-periodo]");
    if (!b) return;
    const n = Number(b.dataset.periodo);
    el("rel-de").value = diasAtras(n === 0 ? 0 : n === 1 ? 1 : n - 1);
    el("rel-ate").value = diasAtras(n === 1 ? 1 : 0);
    el("periodos").querySelectorAll("button").forEach(x => x.classList.toggle("ativa", x === b));
    desenharRelatorio(pedidos(), real);
  });
  ["rel-de","rel-ate"].forEach(id => el(id).addEventListener("change", () => {
    el("periodos").querySelectorAll("button").forEach(x => x.classList.remove("ativa"));
    desenharRelatorio(pedidos(), real);
  }));
  el("busca-cliente").addEventListener("input", () => desenharClientes(pedidos(), real));
  el("ordem-clientes").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ordem]");
    if (!b) return;
    ordem = b.dataset.ordem;
    el("ordem-clientes").querySelectorAll("button").forEach(x => x.classList.toggle("ativa", x === b));
    desenharClientes(pedidos(), real);
  });
}

export function desenharHoje(pedidos, real){
  const hoje = pedidos.filter(p => diaISO(dataPedido(p)) === diaISO(new Date()) && !cancelado(p));
  const total = soma(hoje, p => p.total);
  const ticket = hoje.length ? total / hoje.length : 0;
  const entregas = hoje.filter(p => p.tipoEntrega === "Entrega").length;
  el("metricas-hoje").innerHTML = cartoes([["Pedidos hoje", hoje.length], ["Faturado hoje", real(total)], ["Ticket médio", real(ticket)], ["Entregas hoje", entregas]]);
  el("resumo-zap").href = "https://wa.me/?text=" + encodeURIComponent(
    `*Resumo do dia ${new Date().toLocaleDateString("pt-BR")}*\nPedidos: ${hoje.length}\nFaturado: ${real(total)}\nTicket médio: ${real(ticket)}\nEntregas: ${entregas}`);
}

export function desenharRelatorio(pedidos, real){
  const de = el("rel-de").value, ate = el("rel-ate").value;
  const periodo = pedidos.filter(p => { const d = diaISO(dataPedido(p)); return d >= de && d <= ate; });
  const validos = periodo.filter(p => !cancelado(p));
  const total = soma(validos, p => p.total);

  const horas = Array(24).fill(0), produtos = {}, bairros = {}, pagamentos = {};
  validos.forEach(p => {
    horas[dataPedido(p).getHours()] += Number(p.total) || 0;
    (p.itens || []).forEach(it => {
      const x = produtos[it.nome] ||= { qtd: 0, total: 0 };
      x.qtd += Number(it.qtd) || 0; x.total += (Number(it.preco) || 0) * (Number(it.qtd) || 0);
    });
    if (p.tipoEntrega === "Entrega"){
      const b = p.bairro || String(p.endereco || "").split(", ")[1] || "Não informado";
      bairros[b] = (bairros[b] || 0) + 1;
    }
    pagamentos[p.pagamento || "-"] = (pagamentos[p.pagamento || "-"] || 0) + (Number(p.total) || 0);
  });
  const maior = Math.max(...horas, 1);
  const entregas = soma(Object.values(bairros), x => x);
  const linhas = (obj, parte, texto) => Object.entries(obj).sort((a,b) => b[1] - a[1]).map(([nome, v]) =>
    `<div class="barra-linha"><span>${esc(nome)}</span><i><b style="width:${parte ? v / parte * 100 : 0}%"></b></i><em>${texto(v)}</em></div>`).join("")
    || `<p class="lista-vazia">Sem dados no período.</p>`;

  el("relatorio-corpo").innerHTML = `
    <div class="metricas">${cartoes([["Faturamento", real(total)], ["Pedidos", validos.length], ["Cancelados", periodo.length - validos.length],
      ["Ticket médio", real(validos.length ? total / validos.length : 0)], ["Taxas de entrega", real(soma(validos, p => p.taxaEntrega))]])}</div>
    <div class="painel"><h2>Vendas por hora</h2>
      <div class="horas">${horas.map((v, h) => `<i title="${h}h: ${real(v)}" style="height:${v / maior * 100}%"></i>`).join("")}</div>
      <div class="horas-eixo"><span>00h</span><span>06h</span><span>12h</span><span>18h</span><span>23h</span></div>
      ${total ? `<p class="nota">Melhor hora: ${horas.indexOf(maior)}h, com ${real(maior)}</p>` : ""}
    </div>
    <div class="painel"><h2>Produtos vendidos</h2>
      ${Object.entries(produtos).sort((a,b) => b[1].qtd - a[1].qtd).map(([nome, x]) =>
        `<div class="tabela-linha"><span>${esc(nome)}</span><span>${x.qtd}</span><span>${real(x.total)}</span></div>`).join("") || `<p class="lista-vazia">Sem vendas no período.</p>`}
    </div>
    <div class="painel"><h2>Entregas por bairro</h2>${linhas(bairros, entregas, v => v)}</div>
    <div class="painel"><h2>Formas de pagamento</h2>${linhas(pagamentos, total, real)}</div>`;
}

export function desenharClientes(pedidos, real){
  const mapa = new Map();
  pedidos.filter(p => !cancelado(p)).forEach(p => {
    const tel = String(p.telefone || "").replace(/\D/g, "");
    if (!tel) return;
    const c = mapa.get(tel) || { tel, telefone: p.telefone, nome: p.cliente, qtd: 0, gasto: 0, ultimo: 0 };
    const quando = dataPedido(p).getTime();
    c.qtd++; c.gasto += Number(p.total) || 0;
    if (quando > c.ultimo){ c.ultimo = quando; c.nome = p.cliente; }
    mapa.set(tel, c);
  });
  const todos = [...mapa.values()];
  const mes = Date.now() - 30 * 86400000;
  el("metricas-clientes").innerHTML = cartoes([["Clientes", todos.length], ["Compraram nos últimos 30 dias", todos.filter(c => c.ultimo >= mes).length],
    ["Só 1 pedido", todos.filter(c => c.qtd === 1).length], ["Voltaram a comprar", todos.filter(c => c.qtd > 1).length]]);

  const busca = el("busca-cliente").value.trim().toLowerCase();
  const digitos = busca.replace(/\D/g, "");
  const lista = todos.filter(c => !busca || String(c.nome).toLowerCase().includes(busca) || (digitos && c.tel.includes(digitos)))
    .sort((a,b) => b[ordem] - a[ordem]).slice(0, 100);
  el("lista-clientes").innerHTML = lista.map(c => `
    <div class="cliente-linha">
      <div><strong>${esc(c.nome)}</strong><span>${esc(c.telefone)}</span><span>Último pedido ${new Date(c.ultimo).toLocaleDateString("pt-BR")}</span></div>
      <div class="direita"><strong>${real(c.gasto)}</strong><span>${c.qtd} ${c.qtd === 1 ? "pedido" : "pedidos"}</span></div>
      <a href="https://wa.me/${c.tel.length <= 11 ? "55" + c.tel : c.tel}" target="_blank" rel="noopener" aria-label="WhatsApp">💬</a>
    </div>`).join("") || `<p class="lista-vazia">Nenhum cliente encontrado.</p>`;
}
