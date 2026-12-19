// ============================================================
// DISK DOURADO — admin.js (painel do dono)
// ============================================================
import { db, COL_PRODUTOS, COL_CATEGORIAS, COL_PEDIDOS } from "./firebase-config.js";
import {
  collection, doc, addDoc, updateDoc, deleteDoc, setDoc, getDoc,
  onSnapshot, query, orderBy, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { esc } from "./entrega.js";
import { exigirAcesso, sair } from "./acesso.js?v=3";
import { iniciarUsuarios } from "./admin-usuarios.js";
import { iniciarVitrine } from "./admin-vitrine.js";
import { ligarRelatorios, desenharHoje, desenharRelatorio, desenharClientes } from "./admin-relatorios.js";

import { BEBIDAS_PADRAO, ENERGETICOS_PADRAO } from "./copao.js";

document.getElementById("copao-bebidas").defaultValue = BEBIDAS_PADRAO;
document.getElementById("copao-energeticos").defaultValue = ENERGETICOS_PADRAO;

// ---------------- Estado ----------------
let categorias = [];
let produtos = [];
let pedidos = [];
let edicaoProdutoId = null;
let fotoBase64Selecionada = null; // string Base64 já comprimida, pronta pra gravar no Firestore
let primeiraCargaPedidos = true;

// ============================================================
// COMPRESSÃO DE IMAGEM (Canvas) — sem Firebase Storage
// ============================================================
// Redimensiona para no máximo 400x400 (mantendo proporção) e recomprime
// como JPEG qualidade 0.75, retornando uma string Base64 (data URL) leve
// o suficiente para caber direto num campo do Firestore.
function comprimirImagem(file, maxLado = 400, qualidade = 0.75, limiteChars = Infinity){
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = (evento) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > height){
          if (width > maxLado){ height = Math.round(height * (maxLado / width)); width = maxLado; }
        } else {
          if (height > maxLado){ width = Math.round(width * (maxLado / height)); height = maxLado; }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        ctx.imageSmoothingQuality = "high";
        let q = qualidade, url = canvas.toDataURL("image/jpeg", q);
        // o Firestore aceita ~1 MB por produto: baixa a qualidade só o necessário
        while (url.length > limiteChars && q > 0.5){ q -= 0.05; url = canvas.toDataURL("image/jpeg", q); }
        resolve(url);
      };
      img.onerror = () => reject(new Error("Não foi possível ler essa imagem."));
      img.src = evento.target.result;
    };
    leitor.onerror = () => reject(new Error("Falha ao carregar o arquivo."));
    leitor.readAsDataURL(file);
  });
}

// ---------------- Elementos ----------------
const elToast = document.getElementById("toast");
function mostrarToast(msg, erro = false){
  elToast.textContent = msg;
  elToast.classList.toggle("erro", erro);
  elToast.classList.add("mostrar");
  clearTimeout(mostrarToast._t);
  mostrarToast._t = setTimeout(() => elToast.classList.remove("mostrar"), 3200);
}
function formatarReal(v){
  return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// ============================================================
// LOGIN
// ============================================================
exigirAcesso(["admin"], () => {
  document.getElementById("app-admin").style.display = "block";
  iniciarListeners();
  iniciarUsuarios((t, erro) => mostrarToast(t, erro));
  iniciarVitrine((t, erro) => mostrarToast(t, erro));
});
document.getElementById("btn-sair").addEventListener("click", sair);

// ============================================================
// ABAS
// ============================================================
document.querySelectorAll(".admin-tab").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".admin-tab").forEach(b => b.classList.remove("ativa"));
    document.querySelectorAll(".admin-aba").forEach(a => a.classList.remove("ativa"));
    btn.classList.add("ativa");
    document.getElementById(`aba-${btn.dataset.aba}`).classList.add("ativa");
    document.getElementById("titulo-aba").textContent = btn.dataset.titulo;
    window.scrollTo(0, 0);
  });
});

// ============================================================
// INICIALIZA LISTENERS (só depois do login, pra economizar leituras)
// ============================================================
function iniciarListeners(){
  ligarRelatorios(() => pedidos, formatarReal);
  listenCategorias();
  listenProdutos();
  listenPedidos();
  listenConfigLoja();
}

// ============================================================
// CATEGORIAS
// ============================================================
function listenCategorias(){
  onSnapshot(query(collection(db, COL_CATEGORIAS), orderBy("ordem")), (snap) => {
    categorias = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderSelectCategorias();
    renderChipsCategorias();
    renderTabelaProdutos();
  }, (err) => console.error("Erro categorias:", err));
}

function renderSelectCategorias(){
  const sel = document.getElementById("produto-categoria");
  const atual = sel.value;
  sel.innerHTML = categorias.map(c => `<option value="${c.id}">${c.nome}</option>`).join("")
    || `<option value="">Cadastre uma categoria primeiro</option>`;
  if (categorias.some(c => c.id === atual)) sel.value = atual;
}

function renderChipsCategorias(){
  const box = document.getElementById("lista-categorias-chips");
  if (categorias.length === 0){
    box.innerHTML = `<span style="color:var(--text-faint); font-size:0.85rem">Nenhuma categoria cadastrada ainda.</span>`;
    return;
  }
  const ordenadas = [...categorias].sort((a,b) => (a.ordem||0) - (b.ordem||0));
  box.innerHTML = ordenadas.map(c => `
    <div class="linha-categoria-config arrastavel-item" data-id="${c.id}">
      <span class="arrastar-handle" title="Arrastar categoria">⠿</span>
      <span class="linha-categoria-nome">${c.nome}</span>
      <button data-del-cat="${c.id}" class="btn btn-sm btn-danger">Remover</button>
    </div>
  `).join("");

  box.querySelectorAll("[data-del-cat]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const emUso = produtos.some(p => p.categoriaId === btn.dataset.delCat);
      const aviso = emUso
        ? "Existem produtos nessa categoria. Excluir mesmo assim? Os produtos continuarão existindo, mas ficarão sem categoria visível."
        : "Remover esta categoria?";
      if (!confirm(aviso)) return;
      await deleteDoc(doc(db, COL_CATEGORIAS, btn.dataset.delCat));
      mostrarToast("Categoria removida.");
    });
  });

  ativarArrastar(box, (itensDom) => persistirOrdemCategorias(itensDom));
}

document.getElementById("form-categoria").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("nova-categoria");
  const nome = input.value.trim();
  if (!nome) return;
  try{
    await addDoc(collection(db, COL_CATEGORIAS), { nome, ordem: categorias.length });
    input.value = "";
    mostrarToast("Categoria adicionada.");
  } catch(err){
    console.error(err);
    mostrarToast("Erro ao adicionar categoria.", true);
  }
});

// ============================================================
// PRODUTOS
// ============================================================
function listenProdutos(){
  onSnapshot(collection(db, COL_PRODUTOS), (snap) => {
    produtos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderTabelaProdutos();
  }, (err) => console.error("Erro produtos:", err));
}

// ao escolher a foto: comprime no Canvas (máx. 400x400, JPEG 0.75) e já
// deixa pronta em Base64 pra gravar direto no Firestore (sem Storage)
document.getElementById("produto-foto").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  const preview = document.getElementById("preview-foto");
  const texto = document.getElementById("texto-upload");

  if (!file){
    fotoBase64Selecionada = null;
    preview.style.display = "none";
    texto.textContent = "Toque para escolher uma imagem";
    return;
  }

  texto.textContent = "Otimizando imagem...";
  try{
    // o cartaz do copão é lido de perto: mantém bem mais qualidade
    const copao = document.getElementById("produto-popup").value === "copao";
    fotoBase64Selecionada = copao ? await comprimirImagem(file, 1400, 0.9, 800000) : await comprimirImagem(file);
    preview.src = fotoBase64Selecionada;
    preview.style.display = "block";
    texto.textContent = `${file.name} (otimizada)`;
  } catch(err){
    console.error(err);
    fotoBase64Selecionada = null;
    mostrarToast("Não foi possível processar essa imagem.", true);
    texto.textContent = "Toque para escolher uma imagem";
  }
});

document.getElementById("form-produto").addEventListener("submit", async (e) => {
  e.preventDefault();

  const nome = document.getElementById("produto-nome").value.trim();
  const categoriaId = document.getElementById("produto-categoria").value;
  const preco = parseFloat(document.getElementById("produto-preco").value);
  const volume = document.getElementById("produto-volume").value.trim();
  const disponivel = document.getElementById("produto-disponivel").value === "true";
  const temPopup = document.getElementById("produto-popup").value === "true";
  const opcoesPreco = document.getElementById("produto-opcoes").value
    .split(";").map(v => parseFloat(v.trim().replace(",", "."))).filter(v => v > 0);
  if (temPopup && !opcoesPreco.length) return mostrarToast("Informe os valores do pop-up.", true);

  if (!nome || !categoriaId || isNaN(preco)){
    return mostrarToast("Preencha nome, categoria e preço.", true);
  }
  const lerNum = (id) => parseFloat(document.getElementById(id).value.replace(",", ".")) || 0;
  const precoAntigo = lerNum("produto-preco-antigo");
  const qtdLevar = Math.round(lerNum("produto-qtd-levar"));
  const precoLevar = lerNum("produto-preco-levar");
  if (precoAntigo && precoAntigo <= preco) return mostrarToast("O preço antigo precisa ser maior que o preço atual.", true);
  if (qtdLevar && (qtdLevar < 2 || !(precoLevar > 0) || precoLevar >= preco)) return mostrarToast("Em 'levando', informe a quantidade (2 ou mais) e um preço cada menor que o atual.", true);

  const btnSalvar = document.getElementById("btn-salvar-produto");
  btnSalvar.disabled = true;
  btnSalvar.innerHTML = `<span class="spinner" style="width:15px;height:15px"></span> Salvando...`;

  try{
    let imagemUrl = "";
    if (edicaoProdutoId){
      const atual = produtos.find(p => p.id === edicaoProdutoId);
      imagemUrl = atual?.imagemUrl || "";
    }

    // se uma foto nova foi escolhida, ela já está comprimida em Base64
    // (feito no listener do input de arquivo) — grava direto, sem Storage
    if (fotoBase64Selecionada){
      imagemUrl = fotoBase64Selecionada;
    }

    const dadosProduto = {
      nome, categoriaId, preco, volume, disponivel, temPopup, opcoesPreco,
      precoAntigo, qtdLevar, precoLevar: qtdLevar ? precoLevar : 0,
      temCopao: document.getElementById("produto-popup").value === "copao",
      copaoGelos: document.getElementById("copao-gelos").value.trim(),
      copaoBebidas: document.getElementById("copao-bebidas").value.trim(),
      copaoEnergeticos: document.getElementById("copao-energeticos").value.trim(),
      imagemUrl: imagemUrl || ""
    };

    if (edicaoProdutoId){
      await updateDoc(doc(db, COL_PRODUTOS, edicaoProdutoId), dadosProduto);
      mostrarToast("Produto atualizado!");
    } else {
      await addDoc(collection(db, COL_PRODUTOS), { ...dadosProduto, ordem: produtos.length });
      mostrarToast("Produto cadastrado!");
    }

    resetFormProduto();
  } catch(err){
    console.error(err);
    mostrarToast("Erro ao salvar produto. Verifique a configuração do Firebase.", true);
  }

  btnSalvar.disabled = false;
  btnSalvar.textContent = "Salvar produto";
});

const caixaForm = document.getElementById("caixa-form-produto");
document.getElementById("btn-novo-item").addEventListener("click", () => {
  resetFormProduto();
  caixaForm.hidden = false;
  caixaForm.scrollIntoView({ behavior: "smooth" });
});

function resetFormProduto(){
  caixaForm.hidden = true;
  edicaoProdutoId = null;
  fotoBase64Selecionada = null;
  document.getElementById("form-produto").reset();
  document.getElementById("produto-id").value = "";
  document.getElementById("preview-foto").style.display = "none";
  document.getElementById("texto-upload").textContent = "Toque para escolher uma imagem";
  document.getElementById("titulo-form-produto").textContent = "Novo produto";
  document.getElementById("btn-cancelar-edicao").style.display = "inline-flex";
}

document.getElementById("btn-cancelar-edicao").addEventListener("click", resetFormProduto);

// ============================================================
// ARRASTAR E SOLTAR (Pointer Events — funciona com toque e mouse)
// ============================================================
// container: elemento pai; os filhos diretos com classe "arrastavel-item" são
// os itens que podem ser arrastados, cada um contendo um ".arrastar-handle".
// aoSoltar(itensEmOrdemDom) é chamado ao final do arraste, com os elementos
// já na nova ordem visual — quem chama decide o que persistir.
//
// O item "gruda" no dedo/mouse (translateY) e só troca de lugar com o
// vizinho imediatamente acima/abaixo quando o centro dele ultrapassa o
// centro do vizinho — nunca compara com a lista toda de uma vez, que era
// o que fazia o item pular direto pro topo/fim ao mínimo movimento.
function ativarArrastar(container, aoSoltar){
  let item = null;
  let startY = 0;

  function ehItem(el){
    return el && el.classList && el.classList.contains("arrastavel-item");
  }

  function aoMover(e){
    if (!item) return;
    e.preventDefault();

    const delta = e.clientY - startY;
    item.style.transform = `translateY(${delta}px)`;

    const rectItem = item.getBoundingClientRect();
    const centroItem = rectItem.top + rectItem.height / 2;

    const proximo = item.nextElementSibling;
    if (ehItem(proximo)){
      const rectProx = proximo.getBoundingClientRect();
      if (centroItem > rectProx.top + rectProx.height / 2){
        container.insertBefore(proximo, item);
        startY = e.clientY;
        item.style.transform = "translateY(0px)";
        return;
      }
    }

    const anterior = item.previousElementSibling;
    if (ehItem(anterior)){
      const rectAnt = anterior.getBoundingClientRect();
      if (centroItem < rectAnt.top + rectAnt.height / 2){
        container.insertBefore(item, anterior);
        startY = e.clientY;
        item.style.transform = "translateY(0px)";
      }
    }
  }

  function aoFinalizar(){
    if (!item) return;
    item.style.transform = "";
    item.style.zIndex = "";
    item.classList.remove("arrastando");
    const itemFinal = item;
    item = null;
    document.removeEventListener("pointermove", aoMover);
    document.removeEventListener("pointerup", aoFinalizar);
    document.removeEventListener("pointercancel", aoFinalizar);
    aoSoltar(Array.from(container.querySelectorAll(':scope > .arrastavel-item')), itemFinal);
  }

  container.querySelectorAll(':scope > .arrastavel-item .arrastar-handle').forEach(handle => {
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      item = handle.closest(".arrastavel-item");
      startY = e.clientY;
      item.classList.add("arrastando");
      item.style.zIndex = "50";
      try{ handle.setPointerCapture(e.pointerId); } catch(err){ /* ignora se não suportado */ }
      document.addEventListener("pointermove", aoMover, { passive: false });
      document.addEventListener("pointerup", aoFinalizar);
      document.addEventListener("pointercancel", aoFinalizar);
    });
  });
}

async function persistirOrdemProdutos(itensDom){
  try{
    await Promise.all(itensDom.map((el, i) => updateDoc(doc(db, COL_PRODUTOS, el.dataset.id), { ordem: i })));
  } catch(err){
    console.error(err);
    mostrarToast("Erro ao salvar a nova ordem dos produtos.", true);
  }
}

async function persistirOrdemCategorias(itensDom){
  try{
    await Promise.all(itensDom.map((el, i) => updateDoc(doc(db, COL_CATEGORIAS, el.dataset.id), { ordem: i })));
    mostrarToast("Ordem atualizada!");
  } catch(err){
    console.error(err);
    mostrarToast("Erro ao salvar a nova ordem das categorias.", true);
  }
}

function linhaProdutoHTML(p, comArraste){
  const cat = categorias.find(c => c.id === p.categoriaId);
  const disponivel = p.disponivel !== false;
  const visivel = p.visivel !== false;
  return `
    <div class="linha-produto-admin arrastavel-item" data-id="${p.id}">
      <div class="linha-produto-topo">
        ${comArraste ? `<span class="arrastar-handle" title="Arrastar produto">⠿</span>` : `<span class="arrastar-handle-vazio"></span>`}
        <img class="thumb" src="${p.imagemUrl || ""}" onerror="this.style.opacity=0.2" alt="">
        <div class="linha-produto-info">
          <div class="linha-produto-nome">${p.nome}</div>
          <div class="linha-produto-preco">${formatarReal(p.preco)}</div>
          <div class="linha-produto-badges">
            <span class="badge badge-categoria">${cat ? cat.nome : "sem categoria"}</span>
            ${!disponivel ? `<span class="badge badge-esgotado">Esgotada</span>` : ""}
            ${!visivel ? `<span class="badge badge-oculto">Oculta no cardápio</span>` : ""}
          </div>
        </div>
      </div>
      <div class="linha-produto-acoes">
        <button class="icone-acao" data-toggle-visivel="${p.id}" title="${visivel ? "Ocultar do cardápio" : "Mostrar no cardápio"}">${visivel ? "👁️" : "🙈"}</button>
        <button class="icone-acao" data-editar="${p.id}" title="Editar produto">✏️</button>
        <button class="icone-acao icone-perigo" data-excluir="${p.id}" title="Excluir produto">🗑️</button>
        <button class="pilula-esgotado ${disponivel ? "" : "ativa"}" data-toggle="${p.id}">${disponivel ? "Marcar esgotada" : "Esgotada"}</button>
      </div>
    </div>`;
}

function ligarEventosLinhasProduto(container){
  container.querySelectorAll("[data-editar]").forEach(b => b.addEventListener("click", () => editarProduto(b.dataset.editar)));
  container.querySelectorAll("[data-toggle]").forEach(b => b.addEventListener("click", () => alternarDisponibilidade(b.dataset.toggle)));
  container.querySelectorAll("[data-excluir]").forEach(b => b.addEventListener("click", () => excluirProduto(b.dataset.excluir)));
  container.querySelectorAll("[data-toggle-visivel]").forEach(b => b.addEventListener("click", () => alternarVisibilidade(b.dataset.toggleVisivel)));
}

async function alternarVisibilidade(id){
  const p = produtos.find(x => x.id === id);
  if (!p) return;
  try{
    await updateDoc(doc(db, COL_PRODUTOS, id), { visivel: !(p.visivel !== false) });
  } catch(err){
    console.error(err);
    mostrarToast("Erro ao atualizar a visibilidade do produto.", true);
  }
}

function renderTabelaProdutos(){
  const container = document.getElementById("lista-organizar-produtos");
  const filtro = document.getElementById("filtro-produtos-admin").value.trim().toLowerCase();
  document.getElementById("produtos-vazio").style.display = produtos.length === 0 ? "block" : "none";

  // com busca ativa: lista simples e sem arrastar, pra não bagunçar a ordem real
  if (filtro){
    const lista = produtos
      .filter(p => p.nome.toLowerCase().includes(filtro))
      .sort((a,b) => (a.ordem||0) - (b.ordem||0));

    container.innerHTML = `
      <div class="aviso-busca-ativa">Buscando "${filtro}" — limpe a busca pra poder reordenar.</div>
      ${lista.map(p => linhaProdutoHTML(p, false)).join("") || `<div class="lista-vazia">Nenhum produto encontrado.</div>`}
    `;
    ligarEventosLinhasProduto(container);
    return;
  }

  // sem busca: agrupado por categoria, com arraste habilitado
  const categoriasOrdenadas = [...categorias].sort((a,b) => (a.ordem||0) - (b.ordem||0));
  const idsComCategoria = new Set(categorias.map(c => c.id));
  const semCategoria = produtos.filter(p => !idsComCategoria.has(p.categoriaId)).sort((a,b) => (a.ordem||0) - (b.ordem||0));

  let html = categoriasOrdenadas.map(cat => {
    const itensCategoria = produtos
      .filter(p => p.categoriaId === cat.id)
      .sort((a,b) => (a.ordem||0) - (b.ordem||0));
    return `
      <div class="bloco-categoria-admin arrastavel-item" data-id="${cat.id}">
        <div class="bloco-categoria-topo">
          <span class="arrastar-handle" title="Arrastar categoria">⠿</span>
          <strong>${cat.nome}</strong>
          <span class="bloco-categoria-contagem">${itensCategoria.length} produto(s)</span>
        </div>
        <div class="lista-produtos-categoria" data-categoria-id="${cat.id}">
          ${itensCategoria.map(p => linhaProdutoHTML(p, true)).join("") || `<div class="lista-vazia" style="padding:12px">Nenhum produto nesta categoria ainda.</div>`}
        </div>
      </div>`;
  }).join("");

  if (semCategoria.length){
    html += `
      <div class="bloco-categoria-admin">
        <div class="bloco-categoria-topo"><span class="arrastar-handle-vazio"></span><strong>Sem categoria</strong></div>
        <div class="lista-produtos-categoria" data-categoria-id="">
          ${semCategoria.map(p => linhaProdutoHTML(p, true)).join("")}
        </div>
      </div>`;
  }

  container.innerHTML = html || `<div class="lista-vazia">Cadastre uma categoria e um produto pra começar.</div>`;

  ligarEventosLinhasProduto(container);

  // arrastar categorias inteiras (ordem das seções do cardápio)
  ativarArrastar(container, (itensDom) => persistirOrdemCategorias(itensDom));

  // arrastar produtos dentro de cada categoria
  container.querySelectorAll(".lista-produtos-categoria").forEach(lista => {
    ativarArrastar(lista, (itensDom) => persistirOrdemProdutos(itensDom));
  });
}

document.getElementById("filtro-produtos-admin").addEventListener("input", renderTabelaProdutos);

function editarProduto(id){
  const p = produtos.find(x => x.id === id);
  if (!p) return;
  edicaoProdutoId = id;
  caixaForm.hidden = false;
  fotoBase64Selecionada = null; // só troca a imagem se o dono escolher uma nova
  document.getElementById("produto-id").value = id;
  document.getElementById("produto-nome").value = p.nome || "";
  document.getElementById("produto-categoria").value = p.categoriaId || "";
  document.getElementById("produto-preco").value = p.preco || "";
  document.getElementById("produto-volume").value = p.volume || "";
  document.getElementById("produto-preco-antigo").value = p.precoAntigo || "";
  document.getElementById("produto-qtd-levar").value = p.qtdLevar || "";
  document.getElementById("produto-preco-levar").value = p.precoLevar || "";
  document.getElementById("produto-disponivel").value = p.disponivel !== false ? "true" : "false";
  document.getElementById("produto-popup").value = p.temCopao ? "copao" : String(p.temPopup === true);
  document.getElementById("copao-gelos").value = p.copaoGelos || "";
  document.getElementById("copao-bebidas").value = p.copaoBebidas ?? BEBIDAS_PADRAO;
  document.getElementById("copao-energeticos").value = p.copaoEnergeticos ?? ENERGETICOS_PADRAO;
  document.getElementById("produto-opcoes").value = p.opcoesPreco?.length ? p.opcoesPreco.join("; ") : "10; 15; 20; 25";

  const preview = document.getElementById("preview-foto");
  if (p.imagemUrl){
    preview.src = p.imagemUrl;
    preview.style.display = "block";
    document.getElementById("texto-upload").textContent = "Toque para trocar a imagem";
  }

  document.getElementById("titulo-form-produto").textContent = `Editando: ${p.nome}`;
  document.getElementById("btn-cancelar-edicao").style.display = "inline-flex";
  document.querySelector(".admin-tab[data-aba='produtos']").click();
  document.getElementById("form-produto").scrollIntoView({ behavior: "smooth" });
}

async function alternarDisponibilidade(id){
  const p = produtos.find(x => x.id === id);
  if (!p) return;
  try{
    await updateDoc(doc(db, COL_PRODUTOS, id), { disponivel: !(p.disponivel !== false) });
  } catch(err){
    console.error(err);
    mostrarToast("Erro ao atualizar disponibilidade.", true);
  }
}

async function excluirProduto(id){
  if (!confirm("Excluir este produto definitivamente?")) return;
  try{
    await deleteDoc(doc(db, COL_PRODUTOS, id));
    mostrarToast("Produto excluído.");
  } catch(err){
    console.error(err);
    mostrarToast("Erro ao excluir produto.", true);
  }
}

// ============================================================
// COMANDAS (PEDIDOS EM TEMPO REAL)
// ============================================================
function tocarBeep(){
  try{
    // um único contexto de áudio: o navegador limita quantos podem ser criados
    const ctx = tocarBeep.ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + 0.5);
  } catch(e){ /* navegador pode bloquear áudio sem interação prévia */ }
}

const ORDEM_STATUS = ["Pendente", "Em Preparo", "Saiu para Entrega", "Finalizado", "Cancelado"];

function listenPedidos(){
  onSnapshot(query(collection(db, COL_PEDIDOS), orderBy("criadoEm", "desc")), (snap) => {
    if (!primeiraCargaPedidos){
      snap.docChanges().forEach(change => {
        if (change.type === "added" && !change.doc.metadata.hasPendingWrites){
          tocarBeep();
        }
      });
    }
    pedidos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderPedidos();
    renderRota();
    primeiraCargaPedidos = false;
  }, (err) => console.error("Erro pedidos:", err));
}

const FILTROS = [["novos","Novos",["Pendente"]], ["preparo","Em preparo",["Em Preparo"]],
  ["saindo","Em entrega",["Saiu para Entrega"]], ["concluidos","Concluídos",["Finalizado","Cancelado"]]];
const MOTIVOS = ["Loja muito cheia agora", "Item em falta", "Endereço fora da área de entrega", "A loja está fechando", "Pedido duplicado"];
let filtroAtual = "novos";
const adiados = new Set();     // pedidos que o dono deixou para ver depois
let modal = null;              // { id, recusando }

const situacao = p => p.entregueEm ? "Finalizado" : (p.status || "Pendente");
const dataPedido = p => p.criadoEm?.toDate ? p.criadoEm.toDate() : new Date();
const minutos = p => Math.max(0, Math.round((Date.now() - dataPedido(p)) / 60000));
const haQuanto = p => minutos(p) < 60 ? `${minutos(p)} min` : dataPedido(p).toLocaleString("pt-BR", { day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit" });

async function mudarStatus(id, status, extra = {}){
  try{
    await updateDoc(doc(db, COL_PEDIDOS, id), {
      status,
      finalizadoEm: ["Finalizado","Cancelado"].includes(status) ? new Date().toISOString() : null,
      ...(status === "Finalizado" ? {} : { entregueEm: null }),
      ...extra
    });
    return true;
  } catch(err){
    console.error(err);
    mostrarToast("Erro ao atualizar status do pedido.", true);
    return false;
  }
}

function itensHTML(p){
  return (p.itens || []).map(it =>
    `<div class="comanda-item-linha"><span><b>${esc(it.qtd)}×</b> ${esc(it.nome)}${it.obs ? `<small class="obs-adm">📝 ${esc(it.obs)}</small>` : ""}</span><span>${formatarReal(it.preco * it.qtd)}</span></div>`
  ).join("") + (p.taxaEntrega ? `<div class="comanda-item-linha"><span>Entrega</span><span>${formatarReal(p.taxaEntrega)}</span></div>` : "");
}
function detalhesHTML(p){
  const loc = p.localizacao;
  return `
    <div class="comanda-info-linha">📍 ${esc(p.endereco || "-")}${p.distanciaKm ? ` · ${Number(p.distanciaKm).toFixed(1)} km` : ""}
      ${loc ? ` · <a href="https://www.google.com/maps/dir/?api=1&destination=${Number(loc.lat)},${Number(loc.lng)}" target="_blank" rel="noopener">mapa</a>` : ""}</div>
    ${p.telefone ? `<div class="comanda-info-linha">📞 ${esc(p.telefone)}</div>` : ""}
    <div class="comanda-info-linha">💳 ${esc(p.pagamento || "-")}${p.troco ? ` (troco p/ ${esc(p.troco)})` : ""}</div>
    <div class="comanda-itens">${itensHTML(p)}</div>
    <div class="comanda-total"><span>Total</span><span>${formatarReal(p.total)}</span></div>
    ${p.observacoes ? `<div class="comanda-obs">Obs: ${esc(p.observacoes)}</div>` : ""}
    ${p.motivoRecusa && p.status === "Cancelado" ? `<div class="comanda-obs">Motivo: ${esc(p.motivoRecusa)}</div>` : ""}`;
}

function botoesHTML(p){
  const st = situacao(p), b = (acao, texto, classe) => `<button type="button" class="btn btn-sm ${classe}" data-acao="${acao}">${texto}</button>`;
  if (st === "Pendente") return b("aceitar","Aceitar","btn-gold") + b("recusar","Recusar","btn-ghost");
  if (st === "Em Preparo") return (p.tipoEntrega === "Entrega" ? b("sair","Saiu para entrega","btn-escuro") : b("concluir","Cliente retirou","btn-escuro")) + b("recusar","Cancelar","btn-ghost");
  if (st === "Saiu para Entrega") return b("concluir","Entregue","btn-escuro") + b("recusar","Cancelar","btn-ghost");
  return "";
}

function renderPedidos(){
  desenharHoje(pedidos, formatarReal);
  desenharRelatorio(pedidos, formatarReal);
  desenharClientes(pedidos, formatarReal);

  const pendentes = pedidos.filter(p => situacao(p) === "Pendente").length;
  document.getElementById("badge-pendentes").textContent = pendentes || "";

  const filtros = document.getElementById("filtros-pedidos");
  filtros.innerHTML = FILTROS.map(([id, nome, lista]) =>
    `<button type="button" data-filtro="${id}" class="${id === filtroAtual ? "ativa" : ""}">${nome} (${pedidos.filter(p => lista.includes(situacao(p))).length})</button>`).join("");

  const aceitos = FILTROS.find(f => f[0] === filtroAtual)[2];
  let lista = pedidos.filter(p => aceitos.includes(situacao(p)));
  if (filtroAtual === "concluidos") lista = lista.slice(0, 40);
  document.getElementById("pedidos-vazio").style.display = lista.length ? "none" : "block";

  const grid = document.getElementById("pedidos-grid");
  const abertos = new Set([...grid.querySelectorAll("details[open]")].map(d => d.closest("[data-id]").dataset.id));
  grid.innerHTML = lista.map(p => `
    <div class="comanda" data-id="${p.id}">
      <div class="comanda-topo">
        <div class="comanda-cliente">${p.numeroPedido ? "#" + esc(p.numeroPedido) + " · " : ""}${esc(p.cliente || "Cliente")}</div>
        <div class="comanda-hora">${haQuanto(p)}</div>
      </div>
      <div class="selos"><span>${p.tipoEntrega === "Entrega" ? "🛵 Entrega" : "🏠 Retirada"}</span><span>${esc(p.pagamento || "-")}</span>
        ${p.status === "Cancelado" ? `<span class="selo-perigo">Cancelado</span>` : ""}${p.prontoEm && situacao(p) === "Em Preparo" ? `<span class="selo-ok">✅ Pronto</span>` : ""}</div>
      <details ${abertos.has(p.id) ? "open" : ""}>
        <summary>${(p.itens || []).map(it => `${esc(it.qtd)}× ${esc(it.nome)}${it.obs ? ` (${esc(it.obs)})` : ""}`).join(", ")}<b>${formatarReal(p.total)}</b></summary>
        ${detalhesHTML(p)}
        <label class="corrigir">Corrigir situação
          <select>${ORDEM_STATUS.map(s => `<option ${situacao(p) === s ? "selected" : ""}>${s}</option>`).join("")}</select></label>
      </details>
      <div class="comanda-acoes">${botoesHTML(p)}</div>
    </div>`).join("");

  atualizarModal();
}

async function acaoPedido(id, acao){
  const p = pedidos.find(x => x.id === id);
  if (!p) return;
  if (acao === "aceitar") await mudarStatus(id, "Em Preparo");
  if (acao === "sair") await mudarStatus(id, "Saiu para Entrega", { emRota: true });
  if (acao === "concluir") await mudarStatus(id, "Finalizado", p.tipoEntrega === "Entrega" ? { entregueEm: new Date().toISOString() } : {});
  if (acao === "recusar"){ adiados.delete(id); modal = { id, recusando: true }; desenharModal(); }
}

document.getElementById("filtros-pedidos").addEventListener("click", (e) => {
  const b = e.target.closest("[data-filtro]");
  if (b){ filtroAtual = b.dataset.filtro; renderPedidos(); }
});
document.getElementById("pedidos-grid").addEventListener("click", (e) => {
  const b = e.target.closest("[data-acao]");
  if (b) acaoPedido(b.closest("[data-id]").dataset.id, b.dataset.acao);
});
document.getElementById("pedidos-grid").addEventListener("change", (e) => {
  if (e.target.tagName === "SELECT") mudarStatus(e.target.closest("[data-id]").dataset.id, e.target.value);
});
setInterval(() => { if (pedidos.length && !document.activeElement?.closest("#pedidos-grid")) renderPedidos(); }, 60000);

// ---------------- Aviso de pedido novo ----------------
const elModal = document.getElementById("modal-pedido");
let alarme = null;

// mostra o pedido pendente mais antigo; fecha sozinho se ele for resolvido em outro aparelho
function atualizarModal(){
  const atual = modal && pedidos.find(p => p.id === modal.id);
  if (atual && (modal.recusando ? !["Finalizado","Cancelado"].includes(situacao(atual)) : situacao(atual) === "Pendente")){
    if (!modal.recusando) desenharModal(); // não redesenha enquanto o dono escreve o motivo
    return;
  }
  const proximo = [...pedidos].reverse().find(p => situacao(p) === "Pendente" && !adiados.has(p.id) && minutos(p) < 720); // pedidos velhos não abrem aviso
  modal = proximo ? { id: proximo.id, recusando: false } : null;
  desenharModal();
}

function desenharModal(){
  const p = modal && pedidos.find(x => x.id === modal.id);
  elModal.hidden = !p;
  clearInterval(alarme);
  if (!p) return;
  const pendente = situacao(p) === "Pendente";
  if (pendente && !modal.recusando) alarme = setInterval(tocarBeep, 6000);
  const esperando = pedidos.filter(x => situacao(x) === "Pendente").length;
  elModal.firstElementChild.innerHTML = `
    <div class="modal-topo">
      <h2>${modal.recusando ? (pendente ? "Recusar" : "Cancelar") : "Pedido novo"} #${esc(p.numeroPedido ?? "")}</h2>
      <p>${esperando > 1 ? `${esperando} pedidos esperando · ` : ""}chegou há ${haQuanto(p)}</p>
    </div>
    <div class="modal-corpo">${modal.recusando ? `
      <p><b>Por quê?</b> O cliente vai ver o motivo.</p>
      ${MOTIVOS.map((m, i) => `<label class="motivo"><input type="radio" name="motivo" value="${esc(m)}" ${i ? "" : "checked"}>${esc(m)}</label>`).join("")}
      <label class="motivo"><input type="radio" name="motivo" value="">Outro motivo</label>
      <input type="text" id="motivo-outro" maxlength="120" placeholder="Escreva o motivo (se escolheu “Outro”)">
      <div class="modal-botoes">
        <button type="button" class="btn btn-ghost" data-modal="voltar">Voltar</button>
        <button type="button" class="btn btn-danger" data-modal="confirmar">${pendente ? "Recusar pedido" : "Cancelar pedido"}</button>
      </div>` : `
      <div class="selos"><span>${p.tipoEntrega === "Entrega" ? "🛵 Entrega" : "🏠 Retirada"}</span></div>
      <div class="comanda-cliente">${esc(p.cliente || "Cliente")}</div>
      ${detalhesHTML(p)}
      <div class="modal-botoes">
        <button type="button" class="btn btn-ghost" data-modal="recusar">Recusar</button>
        <button type="button" class="btn btn-gold" data-modal="aceitar">✓ Aceitar pedido</button>
      </div>
      <button type="button" class="link-depois" data-modal="depois">Ver depois</button>`}
    </div>`;
}

elModal.addEventListener("click", async (e) => {
  const acao = e.target.closest("[data-modal]")?.dataset.modal;
  if (!acao || !modal) return;
  const { id } = modal;
  const p = pedidos.find(x => x.id === id);
  if (acao === "depois"){ adiados.add(id); modal = null; atualizarModal(); }
  if (acao === "recusar"){ modal.recusando = true; desenharModal(); }
  if (acao === "voltar"){ modal = null; if (p && situacao(p) !== "Pendente") desenharModal(); else atualizarModal(); }
  if (acao === "aceitar"){ if (await mudarStatus(id, "Em Preparo")){ modal = null; atualizarModal(); } }
  if (acao === "confirmar"){
    const escolhido = elModal.querySelector('input[name="motivo"]:checked')?.value;
    const motivo = escolhido || document.getElementById("motivo-outro").value.trim();
    if (!motivo) return mostrarToast("Escreva o motivo.", true);
    if (await mudarStatus(id, "Cancelado", { motivoRecusa: motivo })){ modal = null; atualizarModal(); }
  }
});

// ============================================================
// CONFIGURAÇÕES DA LOJA
// ============================================================
function listenConfigLoja(){
  onSnapshot(doc(db, "config", "loja"), (snap) => {
    if (!snap.exists()) return;
    const cfg = snap.data();
    mostrarStatusLoja(cfg.aberta !== false);
    document.getElementById("toggle-loja-aberta").checked = cfg.aberta !== false;
    document.getElementById("config-whatsapp").value = cfg.whatsapp || "";
    preencherEntrega(cfg);
  }, (err) => console.error("Erro config loja:", err));
}

let lojaAberta = true;
const btnLoja = document.getElementById("btn-loja");
function mostrarStatusLoja(aberta){
  lojaAberta = aberta;
  btnLoja.textContent = aberta ? "⏻ Loja aberta · fechar" : "⏻ Loja fechada · abrir";
  btnLoja.classList.toggle("fechada", !aberta);
}
mostrarStatusLoja(true);
btnLoja.addEventListener("click", async () => {
  if (lojaAberta && !confirm("Fechar a loja agora?")) return;
  try{ await setDoc(doc(db, "config", "loja"), { aberta: !lojaAberta }, { merge: true }); }
  catch(err){ console.error(err); mostrarToast("Erro ao mudar o status da loja.", true); }
});
document.getElementById("btn-salvar-pix").addEventListener("click", async () => {
  try{
    await setDoc(doc(db, "config", "loja"), { chavePix: document.getElementById("config-pix").value.trim() }, { merge: true });
    mostrarToast("Chave Pix salva!");
  } catch(err){ console.error(err); mostrarToast("Erro ao salvar.", true); }
});

document.getElementById("btn-salvar-config").addEventListener("click", async () => {
  const aberta = document.getElementById("toggle-loja-aberta").checked;
  const whatsapp = document.getElementById("config-whatsapp").value.trim();
  try{
    await setDoc(doc(db, "config", "loja"), { aberta, whatsapp }, { merge: true });
    mostrarToast("Configurações salvas!");
  } catch(err){
    console.error(err);
    mostrarToast("Erro ao salvar configurações.", true);
  }
});

// ============================================================
// ENTREGA E PIX
// ============================================================
let ultimaEntregaSalva = "";
function preencherEntrega(cfg){
  const loc = cfg.lojaLocalizacao;
  const valores = {
    "config-pix": cfg.chavePix || "",
    "config-loja-loc": loc ? `${loc.lat}, ${loc.lng}` : "",
    "config-faixas": (cfg.faixasEntrega || []).map(f => `${String(f.ateKm).replace(".", ",")} = ${f.preco.toFixed(2).replace(".", ",")}`).join("\n"),
    "config-minima": cfg.taxaMinima || "",
    "config-pedido-minimo": cfg.pedidoMinimo || "",
    "config-maxkm": cfg.distanciaMaxima || "",
    "config-taxa-zero": String(cfg.taxaZeroAtiva === true)
  };
  // a config também muda a cada pedido (numeração); não apaga o que está sendo digitado
  const assinatura = JSON.stringify(valores);
  if (assinatura === ultimaEntregaSalva) return;
  ultimaEntregaSalva = assinatura;
  Object.entries(valores).forEach(([id, v]) => document.getElementById(id).value = v);
}

document.getElementById("btn-loja-gps").addEventListener("click", () => {
  if (!navigator.geolocation) return mostrarToast("Seu navegador não suporta localização.", true);
  navigator.geolocation.getCurrentPosition(pos => {
    document.getElementById("config-loja-loc").value = `${pos.coords.latitude}, ${pos.coords.longitude}`;
    mostrarToast("Localização capturada. Agora toque em Salvar.");
  }, () => mostrarToast("Não foi possível obter sua localização.", true), { timeout: 8000 });
});

document.getElementById("btn-salvar-entrega").addEventListener("click", async () => {
  const valor = id => document.getElementById(id).value.trim();
  const numero = t => parseFloat(t.trim().replace(",", "."));

  let lojaLocalizacao = null;
  if (valor("config-loja-loc")){
    const [lat, lng] = valor("config-loja-loc").split(/\s*[,;]\s*/).map(numero);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return mostrarToast("Localização inválida. Use: latitude, longitude", true);
    lojaLocalizacao = { lat, lng };
  }
  const faixasEntrega = [];
  for (const linha of valor("config-faixas").split("\n").filter(l => l.trim())){
    const [ateKm, preco] = linha.split("=").map(t => numero(t || ""));
    if (!(ateKm > 0) || !(preco >= 0)) return mostrarToast(`Faixa inválida: ${linha}`, true);
    faixasEntrega.push({ ateKm, preco });
  }
  try{
    await setDoc(doc(db, "config", "loja"), {
      lojaLocalizacao, faixasEntrega,
      taxaMinima: numero(valor("config-minima")) || 0,
      pedidoMinimo: numero(valor("config-pedido-minimo")) || 0,
      distanciaMaxima: numero(valor("config-maxkm")) || 0,
      taxaZeroAtiva: valor("config-taxa-zero") === "true"
    }, { merge: true });
    mostrarToast("Entrega salva!");
  } catch(err){
    console.error(err);
    mostrarToast("Erro ao salvar.", true);
  }
});

// ============================================================
// MOTOBOY — rota de entregas
// ============================================================
function linkCliente(telefone){
  let n = String(telefone).replace(/\D/g, "");
  if (n.length <= 11) n = "55" + n;
  return `https://wa.me/${n}?text=${encodeURIComponent("Sou entregador do Disk Dourado, estou indo no seu endereço 🛵")}`;
}

function renderRota(){
  const rota = pedidos.filter(p => p.emRota && !p.entregueEm && p.status !== "Cancelado");
  const hoje = new Date().toDateString();
  const entregues = pedidos.filter(p => p.entregueEm && new Date(p.entregueEm).toDateString() === hoje);
  const taxas = entregues.reduce((s, p) => s + (Number(p.taxaEntrega) || 0), 0);
  document.getElementById("rota-taxas").textContent = `💰 Taxas de hoje: ${formatarReal(taxas)} (${entregues.length} entrega(s))`;

  const lista = document.getElementById("rota-lista");
  lista.innerHTML = rota.map(p => {
    const loc = p.localizacao;
    const mapa = loc ? `https://www.google.com/maps/dir/?api=1&destination=${Number(loc.lat)},${Number(loc.lng)}` : "";
    return `
      <div class="comanda">
        <div class="comanda-cliente">#${esc(p.numeroPedido)} · ${esc(p.cliente)}</div>
        <div class="comanda-info-linha">📞 ${esc(p.telefone || "-")}</div>
        <div class="comanda-info-linha">📍 ${esc(p.endereco)}${p.distanciaKm ? ` · ${Number(p.distanciaKm).toFixed(1)} km` : ""}</div>
        <div class="comanda-itens">${(p.itens || []).map(it => `<div>${esc(it.qtd)}x ${esc(it.nome)}${it.obs ? `<br><small class="obs-adm">📝 ${esc(it.obs)}</small>` : ""}</div>`).join("")}</div>
        ${p.observacoes ? `<div class="comanda-obs">Obs: ${esc(p.observacoes)}</div>` : ""}
        <div class="comanda-info-linha">💳 ${esc(p.pagamento)}${p.pagamento === "Dinheiro" ? ` · ${p.troco ? "troco para " + esc(p.troco) : "sem troco"}` : ""}</div>
        <div class="comanda-total"><span>Total</span><span>${formatarReal(p.total)}</span></div>
        <div class="rota-acoes">
          ${mapa ? `<a class="btn btn-outline btn-sm" href="${mapa}" target="_blank" rel="noopener">🗺️ Google Maps</a>` : ""}
          ${p.telefone ? `<a class="btn btn-outline btn-sm" href="${linkCliente(p.telefone)}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ""}
          <button class="btn btn-gold btn-sm" data-entregue="${p.id}">✅ Entregue</button>
        </div>
      </div>`;
  }).join("") || `<div class="lista-vazia">Nenhum pedido na rota. Toque no + e digite o número do pedido.</div>`;

  lista.querySelectorAll("[data-entregue]").forEach(b => b.addEventListener("click", async () => {
    try{
      await updateDoc(doc(db, COL_PEDIDOS, b.dataset.entregue), { status: "Finalizado", entregueEm: new Date().toISOString() });
      mostrarToast("Pedido marcado como entregue!");
    } catch(err){ console.error(err); mostrarToast("Erro ao atualizar o pedido.", true); }
  }));
}

document.getElementById("rota-mais").addEventListener("click", () => {
  const f = document.getElementById("form-rota");
  f.style.display = f.style.display === "none" ? "" : "none";
});

document.getElementById("form-rota").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("rota-numero");
  const numero = parseInt(input.value.replace("#", ""), 10);
  const p = pedidos.find(x => x.numeroPedido === numero); // lista já vem do mais novo pro mais antigo
  if (!p) return mostrarToast("Pedido não encontrado.", true);
  if (p.tipoEntrega !== "Entrega") return mostrarToast(`Pedido #${numero} não é uma entrega.`, true);
  if (p.entregueEm || p.status === "Finalizado" || p.status === "Cancelado") return mostrarToast(`Pedido #${numero} já foi encerrado.`, true);
  try{
    await updateDoc(doc(db, COL_PEDIDOS, p.id), { emRota: true, status: "Saiu para Entrega" });
    input.value = "";
    document.getElementById("form-rota").style.display = "none";
    mostrarToast(`Pedido #${numero} adicionado à rota!`);
  } catch(err){ console.error(err); mostrarToast("Erro ao adicionar à rota.", true); }
});

// ============================================================
// IMPORTAÇÃO DE BACKUP (sistema antigo)
// ============================================================
// Espera um .json com o formato: { produtos: {...}, config: { categorias: [...], telefoneLoja } }
// Reaproveita categorias já existentes (por nome) e usa o "code"/nome do produto
// como ID do documento no Firestore, para que importar de novo atualize em vez de duplicar.

document.getElementById("btn-importar-backup").addEventListener("click", importarBackup);

async function importarBackup(){
  const input = document.getElementById("arquivo-backup");
  const file = input.files[0];
  if (!file) return mostrarToast("Selecione um arquivo .json primeiro.", true);

  const progresso = document.getElementById("progresso-importacao");
  const barra = document.getElementById("barra-importacao");
  const texto = document.getElementById("texto-importacao");
  progresso.style.display = "block";
  barra.style.width = "0%";
  texto.textContent = "Lendo arquivo...";

  let dados;
  try{
    const conteudo = await file.text();
    dados = JSON.parse(conteudo);
  } catch(err){
    progresso.style.display = "none";
    return mostrarToast("Arquivo inválido. Confira se é o .json de backup correto.", true);
  }

  const produtosBackup = dados.produtos || {};
  const categoriasBackup = dados.config?.categorias?.length
    ? dados.config.categorias
    : [...new Set(Object.values(produtosBackup).map(p => p.categoria).filter(Boolean))];

  // 1) Categorias: reaproveita as existentes (por nome) e cria as que faltarem
  texto.textContent = "Importando categorias...";
  const mapaCategoria = {};
  categorias.forEach(c => { mapaCategoria[c.nome] = c.id; });

  for (let i = 0; i < categoriasBackup.length; i++){
    const nome = categoriasBackup[i];
    if (!nome || mapaCategoria[nome]) continue;
    try{
      const refCat = await addDoc(collection(db, COL_CATEGORIAS), { nome, ordem: categorias.length + i });
      mapaCategoria[nome] = refCat.id;
    } catch(err){
      console.error("Erro ao importar categoria", nome, err);
    }
  }

  // 2) Produtos: grava o Base64 já existente direto no Firestore (sem Storage)
  const listaProdutos = Object.values(produtosBackup);
  const total = listaProdutos.length || 1;
  let feitos = 0;
  let comErro = 0;

  for (const p of listaProdutos){
    const nomeProduto = p.name || "Produto sem nome";
    texto.textContent = `Importando ${feitos + 1} de ${total}: ${nomeProduto}`;
    try{
      // o backup antigo já traz a foto em Base64 (data:image/...) — usamos direto
      const imagemUrl = (p.image && typeof p.image === "string" && p.image.startsWith("data:image"))
        ? p.image
        : "";
      const docId = String(p.code || nomeProduto).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
      await setDoc(doc(db, COL_PRODUTOS, docId), {
        nome: nomeProduto,
        categoriaId: mapaCategoria[p.categoria] || "",
        preco: Number(p.price) || 0,
        volume: "",
        disponivel: p.stock === undefined ? true : Number(p.stock) > 0,
        imagemUrl,
        ordem: Number(p.ordem) || 0
      }, { merge: true });
    } catch(err){
      comErro++;
      console.error("Erro ao importar produto", nomeProduto, err);
    }
    feitos++;
    barra.style.width = Math.round((feitos / total) * 100) + "%";
  }

  // 3) WhatsApp da loja, se presente no backup
  if (dados.config?.telefoneLoja){
    let numero = String(dados.config.telefoneLoja).replace(/\D/g, "");
    if (!numero.startsWith("55")) numero = "55" + numero;
    try{
      await setDoc(doc(db, "config", "loja"), { whatsapp: numero }, { merge: true });
    } catch(err){
      console.error("Erro ao importar WhatsApp da loja", err);
    }
  }

  texto.textContent = comErro > 0
    ? `Concluído: ${feitos} produtos processados, ${comErro} com erro (veja o console).`
    : `Importação concluída! ${feitos} produtos importados.`;
  mostrarToast(comErro > 0 ? "Importação concluída com alguns erros." : "Backup importado com sucesso!", comErro > 0);
}
