// ============================================================
// DISK DOURADO — app.js (interface do cliente)
// ============================================================
import { db, WHATSAPP_LOJA_PADRAO, COL_PRODUTOS, COL_CATEGORIAS, COL_PEDIDOS } from "./firebase-config.js";
import {
  collection, doc, onSnapshot, query, orderBy, addDoc, getDoc, serverTimestamp, runTransaction
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { calcularDistanciaKm, calcularTaxa, esc } from "./entrega.js";

import { montarCopao, lerBebidas } from "./copao.js";

import { acompanharPedido } from "./acompanhar.js";

// ---------------- Estado ----------------
let configLoja = {};
let localizacaoCliente = null; // {lat, lng}
let categorias = [];   // [{id, nome, ordem}]
let produtos   = [];   // [{id, nome, categoriaId, preco, volume, imagemUrl, disponivel, ordem}]
let carrinho   = {};   // { chave: { produto, qtd, preco, nome } }
let termoBusca = "";
let catBusca = null;   // categoria escolhida na tela Buscar
let whatsappLoja = WHATSAPP_LOJA_PADRAO;

// ---------------- Elementos ----------------
const elCatNav       = document.getElementById("cat-nav");
const elCategoriasBox = document.getElementById("categorias-container");
const elBusca        = document.getElementById("busca-input");
const elCarrinhoFlut = document.getElementById("carrinho-flutuante");
const elCarrinhoQtd  = document.getElementById("carrinho-qtd-badge");
const elCarrinhoTotalBadge = document.getElementById("carrinho-total-badge");
const elListaItensCarrinho = document.getElementById("lista-itens-carrinho");
const elDrawerTotal  = document.getElementById("drawer-total");
const elCheckoutTotal = document.getElementById("checkout-total");
const elOverlay      = document.getElementById("overlay");
const elStatusLoja   = document.getElementById("status-loja");
const elToast        = document.getElementById("toast");

// ---------------- Utilitários ----------------
function formatarReal(v){
  return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function normalizar(txt){
  return (txt || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
function mostrarToast(msg, erro = false){
  elToast.textContent = msg;
  elToast.classList.toggle("erro", erro);
  elToast.classList.add("mostrar");
  clearTimeout(mostrarToast._t);
  mostrarToast._t = setTimeout(() => elToast.classList.remove("mostrar"), 3200);
}
function abrirDrawer(id){
  document.getElementById(id).classList.add("aberto");
  elOverlay.classList.add("aberto");
  document.body.style.overflow = "hidden";
}
function irPara(tela){
  document.body.dataset.tela = tela;
  document.querySelectorAll("[data-ir]").forEach(b => b.classList.toggle("ativa", b.dataset.ir === tela));
  if (tela !== "buscar"){ termoBusca = elBusca.value = ""; catBusca = null; }
  renderProdutos();
  if (tela === "buscar") elBusca.focus();
  window.scrollTo(0, 0);
}
document.querySelectorAll("[data-ir]").forEach(b => b.addEventListener("click", () => irPara(b.dataset.ir)));

function fecharTodosDrawers(){
  document.querySelectorAll(".drawer").forEach(d => d.classList.remove("aberto"));
  elOverlay.classList.remove("aberto");
  document.body.style.overflow = "";
}
elOverlay.addEventListener("click", fecharTodosDrawers);
document.querySelectorAll("[data-fechar-drawer]").forEach(btn=>{
  btn.addEventListener("click", fecharTodosDrawers);
});

// ============================================================
// FIRESTORE — escuta em tempo real
// ============================================================
onSnapshot(query(collection(db, COL_CATEGORIAS), orderBy("ordem")), (snap) => {
  categorias = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderCatNav();
  renderProdutos();
}, (err) => {
  console.error("Erro ao carregar categorias:", err);
  elCategoriasBox.innerHTML = `<p class="sem-resultados">Não foi possível carregar o cardápio agora.<br>Verifique a conexão ou tente novamente em instantes.</p>`;
});

onSnapshot(collection(db, COL_PRODUTOS), (snap) => {
  produtos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  renderProdutos();
}, (err) => console.error("Erro ao carregar produtos:", err));

onSnapshot(doc(db, "config", "loja"), (snap) => {
  if (!snap.exists()) return;
  const cfg = snap.data();
  configLoja = cfg;
  atualizarCheckout();
  whatsappLoja = cfg.whatsapp || WHATSAPP_LOJA_PADRAO;
  renderResumoLoja();
  atualizarUICarrinho();
  const aberta = cfg.aberta !== false;
  elStatusLoja.classList.toggle("aberta", aberta);
  elStatusLoja.classList.toggle("fechada", !aberta);
  elStatusLoja.innerHTML = `<span class="status-dot"></span> ${aberta ? "Loja aberta" : "Loja fechada no momento"}`;
}, (err) => console.error("Erro ao carregar status da loja:", err));

// ============================================================
// RENDER — navegação de categorias
// ============================================================
function renderCatNav(){
  elCatNav.innerHTML = categorias.map(cat =>
    `<button class="cat-pill" data-cat="${cat.id}">${cat.nome}</button>`
  ).join("");

  elCatNav.querySelectorAll(".cat-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      const alvo = document.getElementById(`cat-${btn.dataset.cat}`);
      if (alvo) alvo.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
}

// atalhos redondos, com a foto do primeiro produto de cada categoria
function renderCirculos(){
  const itens = categorias.map(cat => ({ cat, p: produtos
      .filter(p => p.categoriaId === cat.id && p.visivel !== false)
      .sort((a,b) => (a.ordem||0) - (b.ordem||0))
      .find(p => p.imagemUrl) })).filter(x => produtos.some(p => p.categoriaId === x.cat.id && p.visivel !== false));
  const caixa = document.getElementById("cat-circulos");
  caixa.innerHTML = itens.map(({cat, p}) =>
    `<button type="button" data-cat="${esc(cat.id)}"><i>${p ? `<img src="${esc(p.imagemUrl)}" alt="">` : "🍾"}</i><span>${esc(cat.nome)}</span></button>`
  ).join("");
  caixa.querySelectorAll("button").forEach(b => b.addEventListener("click", () =>
    document.getElementById(`cat-${b.dataset.cat}`)?.scrollIntoView({ behavior: "smooth", block: "start" })));
}

// taxa e pedido mínimo, só o que o painel já tiver configurado
function renderResumoLoja(){
  const precos = (configLoja.faixasEntrega || []).map(f => Number(f.preco));
  const taxa = configLoja.taxaZeroAtiva ? 0 : precos.length ? Math.max(Math.min(...precos), Number(configLoja.taxaMinima) || 0) : null;
  const itens = [];
  if (taxa !== null) itens.push([taxa ? formatarReal(taxa) : "Grátis", taxa ? "taxa a partir de" : "entrega"]);
  if (Number(configLoja.pedidoMinimo) > 0) itens.push([formatarReal(configLoja.pedidoMinimo), "pedido mínimo"]);
  const caixa = document.getElementById("resumo-loja");
  caixa.hidden = !itens.length;
  caixa.innerHTML = itens.map(([v, t]) => `<div><strong>${v}</strong>${t}</div>`).join("");
  document.getElementById("perfil-whatsapp").href = `https://wa.me/${whatsappLoja}`;
}
renderResumoLoja();

// destaca a categoria visível ao rolar, e arrasta a barra pra deixar
// o pill ativo encostado na esquerda (sobe ou desce, sempre acompanha)
const observadorSecoes = new IntersectionObserver((entradas) => {
  entradas.forEach(ent => {
    if (ent.isIntersecting){
      const id = ent.target.id.replace("cat-", "");
      let pillAtiva = null;
      elCatNav.querySelectorAll(".cat-pill").forEach(p => {
        const ativa = p.dataset.cat === id;
        p.classList.toggle("ativa", ativa);
        if (ativa) pillAtiva = p;
      });
      if (pillAtiva){
        pillAtiva.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
      }
    }
  });
}, { rootMargin: "-120px 0px -70% 0px" });

// ============================================================
// RENDER — produtos agrupados por categoria
// ============================================================
function renderProdutos(){
  renderCirculos();
  if (categorias.length === 0){
    elCategoriasBox.innerHTML = `<div class="loading-full"><div class="spinner"></div><span>Carregando cardápio...</span></div>`;
    return;
  }

  const busca = normalizar(termoBusca);
  // na tela Buscar a lista só aparece depois de digitar ou escolher uma categoria
  const naBusca = document.body.dataset.tela === "buscar";
  const aguardando = naBusca && !busca && !catBusca;
  document.getElementById("busca-dica").hidden = !aguardando;
  document.getElementById("busca-cats").innerHTML = categorias
    .filter(c => produtos.some(p => p.categoriaId === c.id && p.visivel !== false))
    .map(c => `<button type="button" data-busca-cat="${esc(c.id)}" class="${c.id === catBusca ? "ativa" : ""}">${esc(c.nome)}</button>`).join("");
  if (aguardando){ elCategoriasBox.innerHTML = ""; return; }
  let htmlFinal = "";
  let totalVisiveis = 0;

  categorias.forEach(cat => {
    const itensCategoria = produtos
      .filter(p => p.categoriaId === cat.id)
      .filter(p => p.visivel !== false)
      .filter(p => !busca || normalizar(p.nome).includes(busca))
      .filter(p => !naBusca || !catBusca || p.categoriaId === catBusca)
      .sort((a,b) => (a.ordem||0) - (b.ordem||0));

    if (itensCategoria.length === 0) return;
    totalVisiveis += itensCategoria.length;

    htmlFinal += `
      <section class="categoria-secao" id="cat-${cat.id}">
        <h2 class="categoria-titulo">${cat.nome}</h2>
        <div class="grid-produtos">
          ${itensCategoria.map(p => cardProdutoHTML(p)).join("")}
        </div>
      </section>`;
  });

  elCategoriasBox.innerHTML = totalVisiveis > 0
    ? htmlFinal
    : `<p class="sem-resultados">Nenhum produto encontrado para "${esc(termoBusca)}".</p>`;

  // religa observers e eventos
  document.querySelectorAll(".categoria-secao").forEach(sec => observadorSecoes.observe(sec));
  ligarEventosCards();
}

function cardProdutoHTML(p){
  const disponivel = p.disponivel !== false;
  // produtos com pop-up sempre mostram o "+", pois cada copo pode ser diferente
  const qtdAtual = precosPopup(p).length ? 0 : (carrinho[p.id]?.qtd || 0);
  const copao = disponivel && p.temCopao && lerBebidas(p.copaoBebidas).length > 0;
  const html = `
    <div class="card-produto ${disponivel ? "" : "esgotado"}" data-id="${p.id}">
      <img class="card-produto-foto" src="${p.imagemUrl || ""}" alt="${p.nome}" loading="lazy"
           onerror="this.src='';this.style.opacity='0.4'">
      <div class="card-produto-info">
        <div class="card-produto-nome">${p.nome}</div>
        ${p.volume && !copao ? `<div class="card-produto-vol">${p.volume}</div>` : ""}
        ${copao ? "" : `<div class="card-produto-preco">${precosPopup(p).length ? "A partir de " + formatarReal(Math.min(...precosPopup(p))) : formatarReal(p.preco)}</div>`}
        ${!disponivel ? `<div class="card-produto-esgotado-tag">ESGOTADO</div>` : copao ? "" : `
        <div class="card-produto-acao">
          ${qtdAtual > 0 ? `
            <div class="qtd-seletor" data-qtd-id="${p.id}">
              <button data-acao="menos">−</button>
              <span>${qtdAtual}</span>
              <button data-acao="mais">+</button>
            </div>` : `<span></span>`}
          ${qtdAtual === 0 ? `<button class="btn-add-card" data-acao="adicionar">+</button>` : ""}
        </div>`}
      </div>
    </div>`;
  // o copão ocupa a linha inteira: card à esquerda, escolhas à direita
  return copao ? `<div class="copao-linha">${html}<div class="copao-painel" data-copao="${p.id}"></div></div>` : html;
}

function ligarEventosCards(){
  document.querySelectorAll("[data-copao]").forEach(caixa => {
    const produto = produtos.find(p => p.id === caixa.dataset.copao);
    montarCopao(caixa, produto, (preco, detalhes) => {
      const chave = JSON.stringify([produto.id, preco, detalhes]);
      carrinho[chave] = { produto, preco, qtd: (carrinho[chave]?.qtd || 0) + 1, nome: `${produto.nome} (${detalhes})` };
      atualizarUICarrinho();
      mostrarToast("Copão adicionado à sacola!");
    });
  });
  document.querySelectorAll(".card-produto").forEach(card => {
    const id = card.dataset.id;
    const produto = produtos.find(p => p.id === id);
    if (!produto) return;

    card.querySelectorAll('[data-acao="adicionar"]').forEach(b =>
      b.addEventListener("click", () => precosPopup(produto).length ? abrirOpcoes(produto) : alterarQtd(produto, 1)));
    card.querySelectorAll('[data-acao="mais"]').forEach(b =>
      b.addEventListener("click", () => alterarQtd(produto, 1)));
    card.querySelectorAll('[data-acao="menos"]').forEach(b =>
      b.addEventListener("click", () => alterarQtd(produto, -1)));
  });
}

// ============================================================
// CARRINHO
// ============================================================
function alterarQtd(produto, delta){
  const atual = carrinho[produto.id]?.qtd || 0;
  const nova = Math.max(0, atual + delta);
  if (nova === 0) delete carrinho[produto.id];
  else carrinho[produto.id] = { produto, qtd: nova, preco: Number(produto.preco), nome: produto.nome };

  renderProdutos();
  atualizarUICarrinho();
}

// ---------------- Pop-up de opções ----------------
function precosPopup(p){
  return p.temPopup ? (p.opcoesPreco || []).map(Number).filter(v => v > 0) : [];
}

let opcoes = { produto: null, qtd: 1 };
const elOpcoesObs = document.getElementById("opcoes-obs");

function abrirOpcoes(produto){
  opcoes = { produto, qtd: 1 };
  document.getElementById("opcoes-nome").textContent = produto.nome;
  const foto = document.getElementById("opcoes-foto");
  foto.src = produto.imagemUrl || "";
  foto.style.display = produto.imagemUrl ? "" : "none";
  document.getElementById("opcoes-precos").innerHTML = precosPopup(produto).map(v =>
    `<label class="radio-opcao"><input type="radio" name="opcao-preco" value="${v}">${formatarReal(v)}</label>`
  ).join("");
  elOpcoesObs.value = "";
  document.getElementById("opcoes-qtd").textContent = 1;
  abrirDrawer("drawer-opcoes");
}

document.getElementById("opcoes-precos").addEventListener("change", (e) => {
  e.currentTarget.querySelectorAll(".radio-opcao").forEach(op =>
    op.classList.toggle("selecionada", op.contains(e.target)));
});
function mudarQtdOpcoes(delta){
  opcoes.qtd = Math.max(1, opcoes.qtd + delta);
  document.getElementById("opcoes-qtd").textContent = opcoes.qtd;
}
document.getElementById("opcoes-menos").addEventListener("click", () => mudarQtdOpcoes(-1));
document.getElementById("opcoes-mais").addEventListener("click", () => mudarQtdOpcoes(1));

document.getElementById("opcoes-adicionar").addEventListener("click", () => {
  const marcado = document.querySelector('input[name="opcao-preco"]:checked');
  if (!marcado) return mostrarToast("Escolha o valor do copo.", true);
  // tira < e > para o texto do cliente nunca virar HTML no carrinho ou no painel
  const obs = elOpcoesObs.value.replace(/[<>]/g, "").trim();
  if (!obs) return mostrarToast("Escreva qual copo e o gelo que você quer.", true);

  const { produto, qtd } = opcoes;
  const preco = Number(marcado.value);
  const chave = JSON.stringify([produto.id, preco, obs]);
  carrinho[chave] = {
    produto, preco,
    qtd: (carrinho[chave]?.qtd || 0) + qtd,
    nome: `${produto.nome} ${formatarReal(preco)} (${obs})`
  };
  fecharTodosDrawers();
  atualizarUICarrinho();
  mostrarToast("Adicionado à sacola!");
});

function mudarItem(chave, delta){
  const item = carrinho[chave];
  item.qtd += delta;
  if (item.qtd <= 0) delete carrinho[chave];
  renderProdutos();
  atualizarUICarrinho();
}

function totalCarrinho(){
  return Object.values(carrinho).reduce((soma, it) => soma + it.qtd * it.preco, 0);
}
function qtdTotalCarrinho(){
  return Object.values(carrinho).reduce((soma, it) => soma + it.qtd, 0);
}

function renderSugestoes(){
  const naSacola = new Set(Object.values(carrinho).map(it => it.produto.id));
  const lista = produtos.filter(p => !naSacola.has(p.id) && p.visivel !== false && p.disponivel !== false
    && !precosPopup(p).length && !p.temCopao).slice(0, 3);
  const caixa = document.getElementById("sugestoes");
  caixa.hidden = !lista.length || !naSacola.size;
  caixa.innerHTML = `<h3>Que tal levar também?</h3>` + lista.map(p =>
    `<button type="button" data-id="${esc(p.id)}">＋ ${esc(p.nome)} · ${formatarReal(p.preco)}</button>`).join("");
  caixa.querySelectorAll("button").forEach(b => b.addEventListener("click", () =>
    alterarQtd(lista.find(p => p.id === b.dataset.id), 1)));
}

function atualizarUICarrinho(){
  const qtd = qtdTotalCarrinho();
  const total = totalCarrinho();

  elCarrinhoFlut.classList.toggle("visivel", qtd > 0);
  elCarrinhoQtd.textContent = qtd;
  elCarrinhoTotalBadge.textContent = formatarReal(total);
  elDrawerTotal.textContent = formatarReal(total);
  document.body.classList.toggle("com-sacola", qtd > 0);
  document.getElementById("aviso-minimo").textContent = faltaPedidoMinimo()
    ? `Faltam ${formatarReal(configLoja.pedidoMinimo - total)} para entrega` : "";
  renderSugestoes();
  atualizarCheckout();

  if (qtd === 0){
    elListaItensCarrinho.innerHTML = `<div class="carrinho-vazio">Sua sacola está vazia.<br>Adicione produtos para continuar 🍻</div>`;
    return;
  }

  elListaItensCarrinho.innerHTML = Object.entries(carrinho).map(([chave, {produto, qtd, preco, nome}], i) => `
    <div class="item-carrinho" data-i="${i}">
      <img class="item-carrinho-foto" src="${produto.imagemUrl || ""}" alt="" onerror="this.style.opacity='0.3'">
      <div class="item-carrinho-info">
        <div class="item-carrinho-nome">${esc(nome)}</div>
        <div class="item-carrinho-preco">${formatarReal(preco)} un.</div>
      </div>
      <div class="item-carrinho-qtd">
        <button data-acao="menos">−</button>
        <span>${qtd}</span>
        <button data-acao="mais">+</button>
      </div>
      <button class="item-carrinho-remover" data-acao="remover">remover</button>
    </div>
  `).join("");

  const chaves = Object.keys(carrinho);
  elListaItensCarrinho.querySelectorAll(".item-carrinho").forEach(el => {
    const chave = chaves[el.dataset.i];
    el.querySelector('[data-acao="mais"]').addEventListener("click", () => mudarItem(chave, 1));
    el.querySelector('[data-acao="menos"]').addEventListener("click", () => mudarItem(chave, -1));
    el.querySelector('[data-acao="remover"]').addEventListener("click", () => mudarItem(chave, -carrinho[chave].qtd));
  });
}

elCarrinhoFlut.addEventListener("click", () => abrirDrawer("drawer-carrinho"));
document.getElementById("btn-ir-checkout").addEventListener("click", () => {
  if (qtdTotalCarrinho() === 0) return mostrarToast("Sua sacola está vazia.", true);
  fecharTodosDrawers();
  mostrarEtapa("tipo");
  setTimeout(() => abrirDrawer("drawer-checkout"), 180);
});

// ============================================================
// BUSCA
// ============================================================
document.getElementById("busca-cats").addEventListener("click", (e) => {
  const id = e.target.closest("[data-busca-cat]")?.dataset.buscaCat;
  if (!id) return;
  catBusca = catBusca === id ? null : id;
  renderProdutos();
});

elBusca.addEventListener("input", (e) => {
  termoBusca = e.target.value;
  renderProdutos();
});

// ============================================================
// CHECKOUT — retirada ou entrega
// ============================================================
const campo = (id) => document.getElementById(id);
const marcado = (nome) => document.querySelector(`input[name="${nome}"]:checked`)?.value;

// [valor salvo no pedido, texto do botão]
const PAGAMENTOS = {
  Retirada: [["PIX","📱 Pix"], ["Pagar no balcão","🏪 Pagar no balcão"]],
  Entrega:  [["PIX","📱 Pix"], ["Dinheiro","💵 Dinheiro"], ["Cartão","💳 Cartão"]]
};

const MSG_FORA_DA_AREA = "A distribuidora não está atuando com entrega para essa sua região.";
const foraDaArea = (dados) => Boolean(dados) && configLoja.distanciaMaxima > 0 && dados.km > configLoja.distanciaMaxima;

// o mínimo vale só para entrega e conta os produtos, sem a taxa
function faltaPedidoMinimo(){
  const minimo = Number(configLoja.pedidoMinimo) || 0;
  const falta = Math.round((minimo - totalCarrinho()) * 100) / 100;
  return falta > 0 ? `Pedido mínimo para entrega: ${formatarReal(minimo)}. Faltam ${formatarReal(falta)}.` : "";
}

function dadosEntrega(){
  const loja = configLoja.lojaLocalizacao;
  if (marcado("tipo") !== "Entrega" || !loja || !localizacaoCliente) return null;
  const km = calcularDistanciaKm(loja.lat, loja.lng, localizacaoCliente.lat, localizacaoCliente.lng);
  return { km, taxa: calcularTaxa(km, configLoja) };
}

function montarPagamentos(){
  const lista = PAGAMENTOS[marcado("tipo") || "Retirada"];
  const atual = lista.some(([v]) => v === marcado("pagamento")) ? marcado("pagamento") : "PIX";
  campo("grupo-pagamento").innerHTML = lista.map(([v, texto]) =>
    `<label class="radio-opcao ${v === atual ? "selecionada" : ""}"><input type="radio" name="pagamento" value="${v}" ${v === atual ? "checked" : ""}>${texto}</label>`
  ).join("");
}

function atualizarCheckout(){
  const entrega = marcado("tipo") === "Entrega";

  const dados = dadosEntrega();
  campo("info-entrega").textContent = !entrega ? "" :
    !configLoja.lojaLocalizacao ? "⚠️ A entrega está indisponível no momento. Fale com a loja ou escolha retirada." :
    foraDaArea(dados) ? `⚠️ ${MSG_FORA_DA_AREA}` :
    dados ? `Distância: ${dados.km.toFixed(1)} km · Taxa de entrega: ${formatarReal(dados.taxa)}` :
    "Toque em “Usar minha localização” para calcular a taxa.";

  const pagamento = marcado("pagamento");
  campo("campo-pix").style.display = pagamento === "PIX" && configLoja.chavePix ? "" : "none";
  campo("pix-chave").textContent = configLoja.chavePix || "";
  campo("campo-troco").style.display = pagamento === "Dinheiro" ? "" : "none";
  elCheckoutTotal.textContent = formatarReal(totalCarrinho() + (foraDaArea(dados) ? 0 : dados?.taxa || 0));
}

function marcarSelecionadas(){
  document.querySelectorAll("#form-checkout .radio-opcao").forEach(op =>
    op.classList.toggle("selecionada", op.querySelector("input").checked));
}
// ---------------- Etapas ----------------
let etapaAtual = "tipo";
const etapas = () => marcado("tipo") === "Entrega"
  ? ["tipo","endereco","dados","pagamento"]
  : ["tipo","dados","pagamento"];

function mostrarEtapa(nome){
  etapaAtual = nome;
  document.querySelectorAll(".etapa").forEach(el => el.hidden = el.dataset.etapa !== nome);
  const i = etapas().indexOf(nome);
  campo("etapa-voltar").style.visibility = i > 0 ? "visible" : "hidden";
  campo("etapa-contador").textContent = i > 0 ? `Etapa ${i + 1} de ${etapas().length}` : "";
  document.querySelector("#drawer-checkout .drawer-corpo").scrollTop = 0;
}

// devolve a mensagem do que falta na etapa (ou "" se está tudo certo)
function faltaNaEtapa(nome){
  const vazio = id => !campo(id).value.trim();
  if (nome === "tipo" && !marcado("tipo")) return "Escolha retirada ou entrega.";
  if (nome === "tipo" && marcado("tipo") === "Entrega") return faltaPedidoMinimo();
  if (nome === "endereco"){
    if (!dadosEntrega()) return "Marque sua localização para calcular a entrega.";
    if (foraDaArea(dadosEntrega())) return MSG_FORA_DA_AREA;
    if (["cli-bairro","cli-rua","cli-complemento"].some(vazio)) return "Preencha bairro, rua e número da casa.";
  }
  if (nome === "dados"){
    if (vazio("cli-nome")) return "Por favor, informe seu nome.";
    if (campo("cli-telefone").value.replace(/\D/g, "").length < 10) return "Informe o telefone com DDD.";
  }
  return "";
}

function avancar(){
  const falta = faltaNaEtapa(etapaAtual);
  if (falta) return mostrarToast(falta, true);
  mostrarEtapa(etapas()[etapas().indexOf(etapaAtual) + 1]);
}

// tocar em Retirada ou Entrega já pula para a próxima etapa
document.querySelectorAll('input[name="tipo"]').forEach(r => r.addEventListener("click", () => {
  montarPagamentos();
  marcarSelecionadas();
  atualizarCheckout();
  avancar();
}));
document.querySelectorAll("[data-continuar]").forEach(b => b.addEventListener("click", avancar));
campo("etapa-voltar").addEventListener("click", () => mostrarEtapa(etapas()[etapas().indexOf(etapaAtual) - 1]));
mostrarEtapa("tipo");
campo("grupo-pagamento").addEventListener("change", () => { marcarSelecionadas(); atualizarCheckout(); });
montarPagamentos();

document.querySelectorAll("[data-copiar-pix]").forEach(btn => btn.addEventListener("click", () => {
  navigator.clipboard.writeText(configLoja.chavePix || "")
    .then(() => mostrarToast("Chave Pix copiada!"))
    .catch(() => mostrarToast("Não deu para copiar. Selecione a chave e copie.", true));
}));

campo("btn-localizacao").addEventListener("click", (e) => {
  const btn = e.currentTarget;
  if (!navigator.geolocation) return mostrarToast("Seu navegador não suporta localização.", true);
  btn.textContent = "Localizando...";
  navigator.geolocation.getCurrentPosition(async (pos) => {
    localizacaoCliente = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    btn.textContent = "✅ Localização capturada";
    atualizarCheckout();
    if (foraDaArea(dadosEntrega())) mostrarToast(MSG_FORA_DA_AREA, true);
    // tenta preencher rua e bairro (OpenStreetMap); se falhar, o cliente digita
    try{
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${localizacaoCliente.lat}&lon=${localizacaoCliente.lng}&zoom=18&addressdetails=1`);
      const end = (await r.json()).address || {};
      campo("cli-rua").value = end.road || end.pedestrian || campo("cli-rua").value;
      campo("cli-bairro").value = end.suburb || end.neighbourhood || end.village || end.city_district || campo("cli-bairro").value;
    } catch(err){ console.warn("Endereço automático indisponível", err); }
  }, () => {
    btn.textContent = "📍 Usar minha localização";
    mostrarToast("Não foi possível obter sua localização.", true);
  }, { timeout: 8000 });
});

// ============================================================
// PERFIL — dados do cliente guardados só neste aparelho
// ============================================================
const CHAVE_PERFIL = "diskdourado_perfil";
let perfil = {};
try{ perfil = JSON.parse(localStorage.getItem(CHAVE_PERFIL)) || {}; } catch(e){ /* sem armazenamento */ }
function preencherComPerfil(){
  document.querySelectorAll("[data-perfil]").forEach(el => {
    el.value = campo(el.dataset.perfil).value = perfil[el.dataset.perfil] || "";
  });
}
function guardarPerfil(id, valor){
  perfil[id] = valor;
  try{ localStorage.setItem(CHAVE_PERFIL, JSON.stringify(perfil)); } catch(e){ /* vale só nesta visita */ }
}
campo("form-perfil").addEventListener("input", (e) => {
  guardarPerfil(e.target.dataset.perfil, e.target.value);
  campo(e.target.dataset.perfil).value = e.target.value;
});
campo("form-perfil").addEventListener("submit", (e) => e.preventDefault());
preencherComPerfil();

// ============================================================
// ENVIO DO PEDIDO
// ============================================================
// número de 3 dígitos, sem repetir entre os últimos 200 pedidos
async function proximoNumero(){
  const ref = doc(db, "config", "loja");
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const usados = (snap.exists() && snap.data().numerosUsados) || [];
    let n;
    do { n = Math.floor(Math.random() * 900) + 100; } while (usados.includes(n));
    tx.set(ref, { numerosUsados: [...usados.slice(-199), n] }, { merge: true });
    return n;
  });
}

campo("form-checkout").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  if (etapaAtual !== "pagamento") return avancar(); // tecla Enter nas etapas anteriores

  const nome = campo("cli-nome").value.trim();
  const telefone = campo("cli-telefone").value.trim();
  const tipo = marcado("tipo");
  const pagamento = marcado("pagamento");
  const dados = dadosEntrega();
  const endereco = ["cli-rua","cli-bairro","cli-complemento"].map(id => campo(id).value.trim()).filter(Boolean).join(", ");

  if (!nome) return mostrarToast("Por favor, informe seu nome.", true);
  if (telefone.replace(/\D/g, "").length < 10) return mostrarToast("Informe o telefone com DDD.", true);
  if (qtdTotalCarrinho() === 0) return mostrarToast("Sua sacola está vazia.", true);
  if (tipo === "Entrega" && !dados) return mostrarToast("Marque sua localização para calcular a entrega.", true);

  if (tipo === "Entrega" && foraDaArea(dados)) return mostrarToast(MSG_FORA_DA_AREA, true);

  if (tipo === "Entrega" && faltaPedidoMinimo()){
    mostrarEtapa("tipo");
    return mostrarToast(faltaPedidoMinimo(), true);
  }

  const itens = Object.values(carrinho).map(({produto, qtd, preco, nome}) => ({ produtoId: produto.id, nome, preco, qtd }));
  const taxa = dados?.taxa || 0;

  const btn = campo("btn-enviar-pedido");
  const btnTexto = campo("btn-enviar-texto");
  btn.disabled = true;
  btnTexto.textContent = "Enviando...";

  const pedido = {
    cliente: nome,
    telefone,
    tipoEntrega: tipo,
    endereco: tipo === "Entrega" ? endereco : "Retirada no balcão",
    localizacao: tipo === "Entrega" ? localizacaoCliente : null,
    bairro: tipo === "Entrega" ? campo("cli-bairro").value.trim() : "",
    distanciaKm: dados?.km ?? null,
    taxaEntrega: taxa,
    pagamento,
    troco: pagamento === "Dinheiro" ? campo("cli-troco").value.trim() : "",
    observacoes: campo("cli-obs").value.trim(),
    itens,
    total: totalCarrinho() + taxa,
    status: "Pendente",
    criadoEm: serverTimestamp()
  };

  try{
    pedido.numeroPedido = await proximoNumero();
    const ref = await addDoc(collection(db, COL_PEDIDOS), pedido);
    acompanharPedido(ref.id, pedido.numeroPedido, tipo);
  } catch(err){
    console.error("Erro ao salvar pedido no Firebase:", err);
    btn.disabled = false;
    btnTexto.textContent = "Finalizar pedido";
    return mostrarToast("Não foi possível enviar o pedido. Tente novamente.", true);
  }

  campo("pronto-numero").textContent = "#" + pedido.numeroPedido;
  campo("pronto-texto").textContent = `Obrigado, ${nome}! Total: ${formatarReal(pedido.total)} (${pagamento}). Toque abaixo para mandar o pedido para a loja.`;
  campo("pronto-pix").style.display = pagamento === "PIX" && configLoja.chavePix ? "" : "none";
  campo("pronto-pix-chave").textContent = configLoja.chavePix || "";
  campo("pronto-whatsapp").href = linkWhatsApp(pedido);

  ["cli-nome","cli-telefone","cli-bairro","cli-rua","cli-complemento"].forEach(id => {
    if (campo(id).value.trim()) guardarPerfil(id, campo(id).value.trim()); // retirada não apaga o endereço salvo
  });
  carrinho = {};
  localizacaoCliente = null;
  form.reset();
  preencherComPerfil();
  mostrarEtapa("tipo");
  campo("btn-localizacao").textContent = "📍 Usar minha localização";
  montarPagamentos();
  marcarSelecionadas();
  renderProdutos();
  atualizarUICarrinho();
  fecharTodosDrawers();
  irPara("pedidos");
  abrirDrawer("drawer-pronto");

  btn.disabled = false;
  btnTexto.textContent = "Finalizar pedido";
});

function linkWhatsApp(p){
  const linhas = [
    `🍻 *PEDIDO #${p.numeroPedido} - DISK DOURADO* 🍻`,
    `*Cliente:* ${p.cliente}`,
    `*Telefone:* ${p.telefone}`,
    `*${p.tipoEntrega}:* ${p.endereco}`,
    p.localizacao ? `*Mapa:* https://www.google.com/maps/dir/?api=1&destination=${p.localizacao.lat},${p.localizacao.lng}` : "",
    `*Pagamento:* ${p.pagamento}${p.troco ? ` (troco para ${p.troco})` : ""}`,
    `*ITENS:*`,
    ...p.itens.map(it => `- ${it.qtd}x ${it.nome} (${formatarReal(it.preco * it.qtd)})`),
    p.tipoEntrega === "Entrega" ? `*Taxa de entrega:* ${formatarReal(p.taxaEntrega)}` : "",
    `*TOTAL: ${formatarReal(p.total)}*`,
    p.observacoes ? `*Obs:* ${p.observacoes}` : ""
  ];
  return `https://wa.me/${whatsappLoja}?text=${encodeURIComponent(linhas.filter(Boolean).join("\n"))}`;
}

// estado inicial da UI do carrinho
atualizarUICarrinho();
