// Tela "Pedidos": o cliente acompanha o andamento em tempo real.
// Some 2 h depois do pedido, ou 30 min depois de finalizado (o que vier primeiro).
import { db, COL_PEDIDOS } from "./firebase-config.js";
import { esc } from "./entrega.js";
import { ANIMACOES, etapaDoPedido } from "./pedido-anim.js";
import { doc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const CHAVE = "diskdourado_pedido";
const DUAS_HORAS = 2 * 60 * 60 * 1000;
const TRINTA_MIN = 30 * 60 * 1000;

let pedido = null; // { id, numero, tipo, criado, status, finalizado }
let parar = null;

let detalhes = null; // documento do pedido no banco

const tela = document.getElementById("tela-pedido");
const barra = document.getElementById("trackbar");
const aba = document.getElementById("nav-pedidos");
const vazio = tela.innerHTML;
const reais = v => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function guardar(){
  try{ pedido ? localStorage.setItem(CHAVE, JSON.stringify(pedido)) : localStorage.removeItem(CHAVE); }
  catch(e){ /* sem armazenamento: o acompanhamento vale só enquanto a página estiver aberta */ }
}
const venceu = () => Date.now() >= Math.min(pedido.criado + DUAS_HORAS, pedido.finalizado ? pedido.finalizado + TRINTA_MIN : Infinity);

function encerrar(){
  parar?.();
  parar = pedido = detalhes = null;
  guardar();
  tela.innerHTML = vazio;
  aba.classList.remove("tem-pedido");
  desenharBarra();
}

// barra fixa "Pedido em andamento" nas telas Início e Buscar; tocar leva para a tela Pedidos
function desenharBarra(){
  const ativo = pedido && pedido.status !== "Finalizado" && !venceu();
  barra.hidden = !ativo;
  document.body.classList.toggle("com-pedido", Boolean(ativo));
  if (!ativo) return;
  const cancelado = pedido.status === "Cancelado";
  const chave = etapaDoPedido(pedido.status, detalhes?.prontoEm);
  const titulo = cancelado ? "Pedido cancelado" : { recebido: "A loja recebeu", preparando: "Preparando seu pedido", pronto: "Seu pedido está pronto", saiu: "Saiu para entrega" }[chave];
  barra.className = "trackbar" + (cancelado ? " cancelado" : "");
  barra.innerHTML = `<button type="button" aria-label="Ver o andamento do pedido">
    <span class="tb-anim">${cancelado ? "" : ANIMACOES[chave]}</span>
    <span class="tb-texto"><small><i class="tb-ponto"></i>Pedido #${Number(pedido.numero)} em andamento</small><strong>${esc(titulo)}</strong></span>
    <span class="tb-seta">›</span></button>`;
}

function desenhar(){
  if (!pedido) return;
  if (venceu()) return encerrar();
  const entrega = pedido.tipo === "Entrega";
  const passos = entrega
    ? [["Pendente","A loja recebeu"], ["Em Preparo","A loja está preparando"], ["Saiu para Entrega","Saiu para entrega"], ["Finalizado","Entregue"]]
    : [["Pendente","A loja recebeu"], ["Em Preparo","A loja está preparando"], ["Finalizado","Retirado"]];
  const atual = Math.max(0, passos.findIndex(([s]) => s === pedido.status));
  const cancelado = pedido.status === "Cancelado";
  const d = detalhes;

  aba.classList.toggle("tem-pedido", !cancelado && pedido.status !== "Finalizado");
  const chave = etapaDoPedido(pedido.status, d?.prontoEm);
  tela.innerHTML = `
    <div class="pedido-destaque ${cancelado ? "cancelado" : ""}">
      <div class="pd-texto">
        <small>Pedido #${Number(pedido.numero)}</small>
        <strong>${cancelado ? "Pedido cancelado" : pedido.status === "Em Preparo" && d?.prontoEm ? "Seu pedido está pronto" : passos[atual][1]}</strong>
      </div>
      ${cancelado ? "" : `<div class="pd-anim" data-etapa="${chave}">${ANIMACOES[chave]}</div>`}
      ${cancelado ? `<p>${d?.motivoRecusa ? "Motivo: " + esc(d.motivoRecusa) + ". " : ""}Fale com a loja.</p>` : `<div class="progresso"><i style="width:${(atual + 1) / passos.length * 100}%"></i></div>`}
    </div>
    ${cancelado ? "" : `<div class="cartao"><ol class="linha-tempo">${passos.map(([, texto], i) =>
      `<li class="${i <= atual ? "feito" : ""}">${texto}</li>`).join("")}</ol></div>`}
    ${d ? `<div class="cartao">
      <h3>${entrega ? "Entrega" : "Retirada"}</h3>
      <p>📍 ${esc(d.endereco)}</p><p>💳 ${esc(d.pagamento)}</p>
    </div>
    <div class="cartao">
      ${(d.itens || []).map(it => `<div class="linha-valor"><span>${Number(it.qtd)}× ${esc(it.nome)}${it.obs ? `<small class="obs-linha">📝 ${esc(it.obs)}</small>` : ""}</span><span>${reais(it.preco * it.qtd)}</span></div>`).join("")}
      ${d.taxaEntrega ? `<div class="linha-valor"><span>Entrega</span><span>${reais(d.taxaEntrega)}</span></div>` : ""}
      <div class="linha-valor total"><span>Total</span><span>${reais(d.total)}</span></div>
    </div>` : ""}`;
  desenharBarra();
}

// cada pedido concluído vale um ponto do cartão fidelidade (guardado neste celular)
function contarFidelidade(id){
  try{
    const lista = JSON.parse(localStorage.getItem("diskdourado_fidelidade")) || [];
    if (lista.includes(id)) return;
    localStorage.setItem("diskdourado_fidelidade", JSON.stringify([...lista, id].slice(-200)));
    window.dispatchEvent(new Event("fidelidade"));
  } catch(e){ /* sem armazenamento */ }
}

function escutar(){
  parar?.();
  parar = onSnapshot(doc(db, COL_PEDIDOS, pedido.id), (snap) => {
    if (!pedido) return;
    if (!snap.exists()) return encerrar();
    const d = snap.data();
    detalhes = d;
    pedido.status = d.entregueEm ? "Finalizado" : d.status;
    if (pedido.status === "Finalizado" || pedido.status === "Cancelado"){
      pedido.finalizado = Date.parse(d.entregueEm || d.finalizadoEm) || pedido.finalizado || Date.now();
    } else delete pedido.finalizado;
    if (pedido.status === "Finalizado") contarFidelidade(pedido.id);
    guardar();
    desenhar();
  }, (err) => console.error("Erro ao acompanhar o pedido:", err));
}

export function acompanharPedido(id, numero, tipo){
  pedido = { id, numero, tipo, criado: Date.now(), status: "Pendente" };
  detalhes = null;
  guardar();
  desenhar();
  escutar();
}

setInterval(desenhar, 30000);
document.addEventListener("visibilitychange", desenhar);

try{ pedido = JSON.parse(localStorage.getItem(CHAVE)); } catch(e){ pedido = null; }
if (pedido){
  if (venceu()) encerrar();
  else { desenhar(); escutar(); }
}

barra.addEventListener("click", () => document.querySelector('[data-ir="pedidos"]')?.click());
