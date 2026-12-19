// ============================================================
// DISK DOURADO — app.js (interface do cliente)
// ============================================================
import { db, WHATSAPP_LOJA_PADRAO, COL_PRODUTOS, COL_CATEGORIAS, COL_PEDIDOS } from "./firebase-config.js";
import {
  collection, doc, onSnapshot, query, orderBy, addDoc, getDoc, serverTimestamp, runTransaction
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { calcularDistanciaKm, calcularTaxa, esc } from "./entrega.js";

import { montarCopao, lerBebidas } from "./copao.js";

import { acompanharPedido } from "./acompanhar.js?v=3";

// ---------------- Estado ----------------
let configLoja = {};
let localizacaoCliente = null; // {lat, lng}
let categorias = [];   // [{id, nome, ordem}]
let produtos   = [];   // [{id, nome, categoriaId, preco, volume, imagemUrl, disponivel, ordem}]
let carrinho   = {};   // { chave: { produto, qtd, preco, nome } }
let termoBusca = "";
let catBusca = null;   // categoria escolhida na tela Buscar
let whatsappLoja = WHATSAPP_LOJA_PADRAO;
let cupomAplicado = null;  // cupom digitado ou tocado no cartão da tela inicial
let obsEditando = null;   // chave da linha da sacola cuja observação está sendo escrita
let ofertaFiltro = null;   // null = todas as ofertas, "levar" = só "leve mais"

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

// ---------------- Ofertas ----------------
const descPct  = (p) => Number(p.precoAntigo) > Number(p.preco) ? Math.round((1 - p.preco / p.precoAntigo) * 100) : 0;
const levarPct = (p) => p.qtdLevar >= 2 && p.precoLevar > 0 && p.precoLevar < p.preco ? Math.round((1 - p.precoLevar / p.preco) * 100) : 0;
const maxPct   = (p) => Math.max(descPct(p), levarPct(p));
const emOferta = (p) => maxPct(p) > 0 && p.visivel !== false && p.disponivel !== false && !p.temCopao && !p.temPopup;
// preço de cada unidade: cai para o preço "levando X" quando a quantidade é atingida
const precoUnit = (p, qtd) => levarPct(p) && qtd >= p.qtdLevar ? Number(p.precoLevar) : Number(p.preco);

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
  if (cupomAplicado) cupomAplicado = cupomPorCodigo(cupomAplicado.codigo) || null; // cupom pausado ou apagado sai da sacola
  renderResumoLoja();
  renderVitrine();
  renderProdutos();
  atualizarUICarrinho();
  atualizarStatus();
}, (err) => console.error("Erro ao carregar status da loja:", err));

// ---------------- Horário / status ----------------
function lojaAbertaAgora(){
  if (configLoja.aberta === false) return false;
  if (configLoja.horarioAuto && configLoja.horaAbre && configLoja.horaFecha){
    const min = (h) => { const [a, b] = h.split(":").map(Number); return a * 60 + b; };
    const agora = new Date(); const n = agora.getHours() * 60 + agora.getMinutes();
    const abre = min(configLoja.horaAbre), fecha = min(configLoja.horaFecha);
    return abre <= fecha ? n >= abre && n < fecha : n >= abre || n < fecha;
  }
  return true;
}
function atualizarStatus(){
  const aberta = lojaAbertaAgora();
  elStatusLoja.classList.toggle("aberta", aberta);
  elStatusLoja.classList.toggle("fechada", !aberta);
  elStatusLoja.innerHTML = `<span class="status-dot"></span> ${aberta ? "Aberto agora" : "Fechado agora"}`;
  const aviso = document.getElementById("aviso-fechada");
  aviso.hidden = aberta;
  const abre = configLoja.horarioAuto && configLoja.aberta !== false && configLoja.horaAbre;
  aviso.innerHTML = aberta ? "" : `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>A loja está fechada agora.${abre ? ` Abre às ${esc(configLoja.horaAbre)}.` : ""} Você pode ver o cardápio à vontade.</span>`;
}
setInterval(atualizarStatus, 60000);

// capa, frase, entrega grátis, cupom em destaque e cartão fidelidade
function renderVitrine(){
  const hero = document.querySelector(".hero");
  hero.classList.toggle("com-capa", Boolean(configLoja.capaUrl));
  hero.style.setProperty("--capa", configLoja.capaUrl ? `url("${configLoja.capaUrl}")` : "none");
  if (configLoja.frase) document.getElementById("frase-loja").textContent = configLoja.frase;

  const gratis = Number(configLoja.entregaGratisAcima) || 0;
  const aviso = document.getElementById("aviso-gratis");
  aviso.hidden = !gratis;
  aviso.innerHTML = gratis ? `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M9 17h6l-3-8h4M6 14l-2-5h3"/></svg>Entrega grátis em pedidos acima de ${formatarReal(gratis)}` : "";

  const c = (configLoja.cupons || []).find(x => x.ativo !== false);
  const caixa = document.getElementById("cupom-destaque");
  caixa.hidden = !c;
  if (c){
    const desc = c.tipo === "reais" ? formatarReal(c.valor) : `${Number(c.valor)}%`;
    caixa.dataset.codigo = c.codigo;
    caixa.innerHTML = `<span class="cupom-icone">${c.tipo === "reais" ? "R$" : "%"}</span>
      <span class="cupom-texto"><strong>${esc(desc)} de desconto</strong><small>${c.minimo > 0 ? `Em pedidos a partir de ${formatarReal(c.minimo)}` : "Em todos os pedidos"}</small></span>
      <span class="cupom-codigo">${esc(c.codigo)}</span>`;
  }
  renderFidelidade();
}

// ---------------- Cupom ----------------
function cupomPorCodigo(texto){
  const cod = String(texto || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (configLoja.cupons || []).find(c => c.ativo !== false && c.codigo === cod);
}
function descontoCupom(){
  if (!cupomAplicado) return 0;
  const sub = totalCarrinho();
  if (sub < (Number(cupomAplicado.minimo) || 0)) return 0;
  const d = cupomAplicado.tipo === "reais" ? Number(cupomAplicado.valor) : sub * Number(cupomAplicado.valor) / 100;
  return Math.round(Math.min(d, sub) * 100) / 100;
}
const subtotalLiquido = () => totalCarrinho() - descontoCupom();
const entregaGratis = () => (Number(configLoja.entregaGratisAcima) || 0) > 0 && subtotalLiquido() >= Number(configLoja.entregaGratisAcima);

function aplicarCupom(c){
  cupomAplicado = c;
  atualizarUICarrinho();
}
document.getElementById("cupom-destaque").addEventListener("click", (e) => {
  const c = cupomPorCodigo(e.currentTarget.dataset.codigo);
  if (!c) return;
  document.getElementById("cupom-input").value = c.codigo;
  aplicarCupom(c);
  mostrarToast(`Cupom ${c.codigo} aplicado! O desconto aparece na sacola.`);
});
document.getElementById("cupom-aplicar").addEventListener("click", () => {
  if (cupomAplicado){ cupomAplicado = null; document.getElementById("cupom-input").value = ""; return atualizarUICarrinho(); }
  const c = cupomPorCodigo(document.getElementById("cupom-input").value);
  if (!c) return mostrarCupomMsg("Cupom inválido ou expirado.", true);
  aplicarCupom(c);
});
function mostrarCupomMsg(texto, erro){
  const el = document.getElementById("cupom-msg");
  el.textContent = texto; el.classList.toggle("erro", Boolean(erro));
}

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
  const ofertas = produtos.filter(emOferta).sort((a, b) => maxPct(b) - maxPct(a));
  const levar = ofertas.filter(p => levarPct(p) > 0);
  const especial = (lista, id, nome, pct, classe) => lista.length
    ? `<button type="button" class="${classe}" data-oferta="${id}"><i>${lista.find(p => p.imagemUrl) ? `<img src="${esc(lista.find(p => p.imagemUrl).imagemUrl)}" alt="">` : "🏷️"}<b>-${pct}%</b></i><span>${nome}</span></button>` : "";
  caixa.innerHTML = especial(ofertas, "todas", "Ofertas", maxPct(ofertas[0] || {}), "circ-oferta")
    + especial(levar, "levar", "Leve mais", Math.max(0, ...levar.map(levarPct)), "circ-levar")
    + itens.map(({cat, p}) =>
    `<button type="button" data-cat="${esc(cat.id)}"><i>${p ? `<img src="${esc(p.imagemUrl)}" alt="">` : "🍾"}</i><span>${esc(cat.nome)}</span></button>`
  ).join("");
  caixa.querySelectorAll("[data-cat]").forEach(b => b.addEventListener("click", () =>
    document.getElementById(`cat-${b.dataset.cat}`)?.scrollIntoView({ behavior: "smooth", block: "start" })));
  caixa.querySelectorAll("[data-oferta]").forEach(b => b.addEventListener("click", () => {
    ofertaFiltro = b.dataset.oferta === "levar" ? "levar" : null;
    renderProdutos();
    document.getElementById("ofertas")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
}

// taxa e pedido mínimo, só o que o painel já tiver configurado
function renderResumoLoja(){
  const precos = (configLoja.faixasEntrega || []).map(f => Number(f.preco));
  const taxa = configLoja.taxaZeroAtiva ? 0 : precos.length ? Math.max(Math.min(...precos), Number(configLoja.taxaMinima) || 0) : null;
  const itens = [];
  if (configLoja.tempoEntrega) itens.push([esc(configLoja.tempoEntrega), "min de entrega"]);
  if (taxa !== null) itens.push([taxa ? formatarReal(taxa) : "Grátis", taxa ? "taxa a partir de" : "entrega"]);
  if (Number(configLoja.pedidoMinimo) > 0) itens.push([formatarReal(configLoja.pedidoMinimo), "pedido mínimo"]);
  const caixa = document.getElementById("resumo-loja");
  caixa.hidden = !itens.length;
  caixa.innerHTML = itens.map(([v, t]) => `<div><strong>${v}</strong>${t}</div>`).join("");
  document.getElementById("perfil-whatsapp").href = `https://wa.me/${whatsappLoja}`;
  const n = String(whatsappLoja).replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  document.getElementById("perfil-numero").textContent = n.length >= 10 ? `(${n.slice(0, 2)}) ${n.slice(2, n.length - 4)}-${n.slice(-4)}` : n;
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

  if (!naBusca && !busca) htmlFinal = ofertasHTML() + htmlFinal;
  elCategoriasBox.innerHTML = totalVisiveis > 0
    ? htmlFinal
    : `<p class="sem-resultados">Nenhum produto encontrado para "${esc(termoBusca)}".</p>`;

  // religa observers e eventos
  document.querySelectorAll(".categoria-secao").forEach(sec => observadorSecoes.observe(sec));
  ligarEventosCards();
}

const reaisPartes = (v) => { const [i, c] = Number(v).toFixed(2).split("."); return `<span class="rs">R$</span><b>${i}</b><span class="cent">,${c}</span>`; };
function acaoOferta(p){
  const q = carrinho[p.id]?.qtd || 0;
  return q > 0
    ? `<div class="qtd-seletor oferta-qtd"><button data-acao="menos">−</button><span>${q}</span><button data-acao="mais">+</button></div>`
    : `<button class="btn-add-card" data-acao="adicionar" aria-label="Adicionar ${esc(p.nome)}">+</button>`;
}
function ofertaInfo(p){
  const d = descPct(p), l = levarPct(p);
  const selo = l && d ? `até -${maxPct(p)}%` : `-${maxPct(p)}%`;
  const preco = l
    ? `<div class="of-un">${d ? `de <s>${formatarReal(p.precoAntigo)}</s> por ` : ""}${formatarReal(p.preco)} a unidade</div><div class="of-preco">${reaisPartes(p.precoLevar)}</div><div class="of-econ">cada, levando ${p.qtdLevar} ou mais</div>`
    : `<div class="of-un">de <s>${formatarReal(p.precoAntigo)}</s></div><div class="of-preco">${reaisPartes(p.preco)}</div><div class="of-econ">Economize ${formatarReal(p.precoAntigo - p.preco)}</div>`;
  return { selo, preco };
}
function ofertasHTML(){
  let lista = produtos.filter(emOferta);
  if (ofertaFiltro === "levar") lista = lista.filter(p => levarPct(p) > 0);
  lista.sort((a, b) => maxPct(b) - maxPct(a));
  if (!lista.length) return "";
  const [topo, ...resto] = lista;
  const t = ofertaInfo(topo);
  const foto = (p) => `<img class="of-foto" src="${esc(p.imagemUrl || "")}" alt="${esc(p.nome)}" loading="lazy">`;
  return `<section class="ofertas" id="ofertas">
    <h2 class="ofertas-titulo">${ofertaFiltro === "levar" ? "Leve mais" : "Em oferta"}</h2>
    <p class="ofertas-sub">${lista.length} oferta${lista.length > 1 ? "s" : ""} · maior desconto primeiro</p>
    <div class="card-produto oferta-destaque" data-id="${esc(topo.id)}">
      ${foto(topo)}
      <div class="of-corpo">
        <span class="selo-desc">${t.selo}</span>
        <small class="of-top">Maior desconto de hoje</small>
        <div class="of-nome">${esc(topo.nome)}</div>
        ${t.preco}
        <div class="of-acao">${acaoOferta(topo)}</div>
      </div>
    </div>
    ${resto.length ? `<div class="ofertas-grid">${resto.map(p => { const o = ofertaInfo(p); return `
      <div class="card-produto oferta-card" data-id="${esc(p.id)}">
        <div class="of-foto-caixa">${foto(p)}<div class="of-acao">${acaoOferta(p)}</div></div>
        <span class="selo-desc">${o.selo}</span>
        <div class="of-nome">${esc(p.nome)}</div>
        ${o.preco}
      </div>`; }).join("")}</div>` : ""}
  </section>`;
}

function precoHTML(p){
  if (precosPopup(p).length) return "A partir de " + formatarReal(Math.min(...precosPopup(p)));
  const d = descPct(p), l = levarPct(p);
  return (d ? `<s class="preco-antigo">${formatarReal(p.precoAntigo)}</s> ` : "") + formatarReal(p.preco)
    + (d ? ` <em class="tag-desc">-${d}%</em>` : "")
    + (l ? `<small class="levar-nota">${formatarReal(p.precoLevar)} cada levando ${p.qtdLevar}+</small>` : "");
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
        ${copao ? "" : `<div class="card-produto-preco">${precoHTML(p)}</div>`}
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
      carrinho[chave] = { ...carrinho[chave], produto, preco, qtd: (carrinho[chave]?.qtd || 0) + 1, nome: `${produto.nome} (${detalhes})` };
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
  else carrinho[produto.id] = { ...carrinho[produto.id], produto, qtd: nova, preco: precoUnit(produto, nova), nome: produto.nome };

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
    ...carrinho[chave], produto, preco,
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
  if (item.qtd > 0 && chave === item.produto.id) item.preco = precoUnit(item.produto, item.qtd);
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
  const liquido = subtotalLiquido(), desconto = descontoCupom();
  elCarrinhoTotalBadge.textContent = formatarReal(liquido);
  elDrawerTotal.textContent = formatarReal(liquido);
  document.getElementById("linha-desconto").hidden = !desconto;
  document.getElementById("drawer-desconto").textContent = "−" + formatarReal(desconto);
  document.getElementById("desconto-codigo").textContent = cupomAplicado ? `(${cupomAplicado.codigo})` : "";
  const botaoCupom = document.getElementById("cupom-aplicar");
  botaoCupom.textContent = cupomAplicado ? "Remover" : "Aplicar";
  document.getElementById("cupom-input").disabled = Boolean(cupomAplicado);
  if (!cupomAplicado) mostrarCupomMsg("");
  else if (!desconto) mostrarCupomMsg(`O cupom ${cupomAplicado.codigo} vale em pedidos a partir de ${formatarReal(cupomAplicado.minimo)}.`, true);
  else mostrarCupomMsg(`✅ Cupom ${cupomAplicado.codigo} aplicado: −${formatarReal(desconto)}`);
  document.body.classList.toggle("com-sacola", qtd > 0);
  const gratisAcima = Number(configLoja.entregaGratisAcima) || 0;
  document.getElementById("aviso-minimo").textContent = faltaPedidoMinimo()
    ? `Faltam ${formatarReal(configLoja.pedidoMinimo - total)} para entrega`
    : gratisAcima > 0 ? (liquido >= gratisAcima ? "Entrega grátis garantida 🎉" : `Faltam ${formatarReal(gratisAcima - liquido)} para entrega grátis`) : "";
  elCarrinhoQtd.classList.remove("pulo"); void elCarrinhoQtd.offsetWidth; elCarrinhoQtd.classList.add("pulo");
  renderSugestoes();
  atualizarCheckout();

  if (qtd === 0){
    elListaItensCarrinho.innerHTML = `<div class="carrinho-vazio">Sua sacola está vazia.<br>Adicione produtos para continuar 🍻</div>`;
    return;
  }

  elListaItensCarrinho.innerHTML = Object.entries(carrinho).map(([chave, {produto, qtd, preco, nome, obs}], i) => `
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
      <div class="item-obs">${chave === obsEditando
        ? `<div class="obs-edit"><input type="text" maxlength="120" value="${esc(obs || "")}" placeholder="Ex: sem gelo, bem gelada, troca o sabor"><button type="button" data-acao="obs-ok">OK</button></div>`
        : obs ? `<span class="obs-texto">📝 ${esc(obs)}</span><button type="button" class="obs-btn" data-acao="obs">Editar observação</button>`
              : `<button type="button" class="obs-btn" data-acao="obs">＋ Observação</button>`}</div>
    </div>
  `).join("");

  const chaves = Object.keys(carrinho);
  elListaItensCarrinho.querySelectorAll(".item-carrinho").forEach(el => {
    const chave = chaves[el.dataset.i];
    el.querySelector('[data-acao="mais"]').addEventListener("click", () => mudarItem(chave, 1));
    el.querySelector('[data-acao="menos"]').addEventListener("click", () => mudarItem(chave, -1));
    el.querySelector('[data-acao="remover"]').addEventListener("click", () => mudarItem(chave, -carrinho[chave].qtd));
    el.querySelector('[data-acao="obs"]')?.addEventListener("click", () => { obsEditando = chave; atualizarUICarrinho(); });
    const campoObs = el.querySelector(".obs-edit input");
    if (campoObs){
      const fechar = () => { if (obsEditando !== chave) return; obsEditando = null; atualizarUICarrinho(); };
      campoObs.addEventListener("input", () => { carrinho[chave].obs = campoObs.value.replace(/[<>]/g, "").slice(0, 120); });
      campoObs.addEventListener("keydown", (e) => { if (e.key === "Enter"){ e.preventDefault(); fechar(); } });
      el.querySelector('[data-acao="obs-ok"]').addEventListener("click", fechar);
      campoObs.focus(); campoObs.setSelectionRange(campoObs.value.length, campoObs.value.length);
    }
  });
}

elCarrinhoFlut.addEventListener("click", () => abrirDrawer("drawer-carrinho"));
document.getElementById("btn-ir-checkout").addEventListener("click", () => {
  if (qtdTotalCarrinho() === 0) return mostrarToast("Sua sacola está vazia.", true);
  if (!lojaAbertaAgora()) return mostrarToast("A loja está fechada agora. Você pode montar a sacola e pedir quando abrirmos.", true);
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
  return { km, taxa: entregaGratis() ? 0 : calcularTaxa(km, configLoja) };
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
    dados ? `Distância: ${dados.km.toFixed(1)} km · Taxa de entrega: ${dados.taxa ? formatarReal(dados.taxa) : "grátis 🎉"}` :
    "Toque em “Usar minha localização” para calcular a taxa.";

  const pagamento = marcado("pagamento");
  campo("campo-pix").style.display = pagamento === "PIX" && configLoja.chavePix ? "" : "none";
  campo("pix-chave").textContent = configLoja.chavePix || "";
  campo("campo-troco").style.display = pagamento === "Dinheiro" ? "" : "none";
  elCheckoutTotal.textContent = formatarReal(subtotalLiquido() + (foraDaArea(dados) ? 0 : dados?.taxa || 0));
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

// ---------------- Cartão fidelidade (conta os pedidos concluídos neste celular) ----------------
function renderFidelidade(){
  const premio = String(configLoja.fidelidadePremio || "").trim();
  const caixa = document.getElementById("cartao-fidelidade");
  caixa.hidden = !premio;
  if (!premio) return;
  const meta = Math.min(20, Math.max(2, Number(configLoja.fidelidadeMeta) || 5));
  let feitos = 0;
  try{ feitos = (JSON.parse(localStorage.getItem("diskdourado_fidelidade")) || []).length; } catch(e){ /* sem armazenamento */ }
  const marcados = feitos === 0 ? 0 : ((feitos - 1) % meta) + 1;
  document.getElementById("fid-texto").innerHTML = `A cada <b>${meta}</b> pedidos concluídos você ganha: <b>${esc(premio)}</b>`;
  document.getElementById("fid-bolas").innerHTML = Array.from({ length: meta }, (_, i) => `<i class="${i < marcados ? "cheia" : ""}">${i < marcados ? "✓" : i + 1}</i>`).join("");
  document.getElementById("fid-nota").textContent = marcados === meta
    ? "🎁 Cartão completo! Avise a loja no próximo pedido para receber o prêmio."
    : `${marcados} de ${meta} pedidos. Faltam ${meta - marcados}.`;
}
window.addEventListener("fidelidade", renderFidelidade);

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
  if (!lojaAbertaAgora()) return mostrarToast("A loja está fechada agora.", true);
  if (tipo === "Entrega" && !dados) return mostrarToast("Marque sua localização para calcular a entrega.", true);

  if (tipo === "Entrega" && foraDaArea(dados)) return mostrarToast(MSG_FORA_DA_AREA, true);

  if (tipo === "Entrega" && faltaPedidoMinimo()){
    mostrarEtapa("tipo");
    return mostrarToast(faltaPedidoMinimo(), true);
  }

  const itens = Object.values(carrinho).map(({produto, qtd, preco, nome, obs}) =>
    ({ produtoId: produto.id, nome, preco, qtd, ...(obs?.trim() ? { obs: obs.trim() } : {}) }));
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
    total: subtotalLiquido() + taxa,
    desconto: descontoCupom(),
    cupom: descontoCupom() ? cupomAplicado.codigo : "",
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
  obsEditando = null;
  cupomAplicado = null;
  document.getElementById("cupom-input").value = "";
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
    ...p.itens.map(it => `- ${it.qtd}x ${it.nome} (${formatarReal(it.preco * it.qtd)})${it.obs ? `\n   ↳ obs: ${it.obs}` : ""}`),
    p.cupom ? `*Cupom ${p.cupom}:* -${formatarReal(p.desconto)}` : "",
    p.tipoEntrega === "Entrega" ? `*Taxa de entrega:* ${p.taxaEntrega ? formatarReal(p.taxaEntrega) : "grátis"}` : "",
    `*TOTAL: ${formatarReal(p.total)}*`,
    p.observacoes ? `*Obs:* ${p.observacoes}` : ""
  ];
  return `https://wa.me/${whatsappLoja}?text=${encodeURIComponent(linhas.filter(Boolean).join("\n"))}`;
}

// estado inicial da UI do carrinho
atualizarUICarrinho();
