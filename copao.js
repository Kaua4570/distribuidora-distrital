// Montagem do copão ao lado do card: valor → bebida → gelo → energético
import { esc } from "./entrega.js";

export const BEBIDAS_PADRAO = `10: Gin Intencion; Gin Rock's; Busca Brisa
15: Mansão Maromba (sem energético); Ballantine's
20: Red Label; Cavalo Branco
25: Old Parr 12 anos; Jack Daniel's; Chivas Regal 12 anos`;
export const ENERGETICOS_PADRAO = `Red Bull = 8
Monster = 8`;

const CORES = ["#ff3d9a", "#29c5ff", "#ff9d1e", "#a65bff"];
const real = v => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const linhas = t => String(t || "").split("\n").map(l => l.trim()).filter(Boolean);
const numero = t => parseFloat(String(t).replace("R$", "").replace(",", ".").trim());

export function lerBebidas(texto){
  return linhas(texto).map(l => {
    const [preco, nomes = ""] = l.split(":");
    return { preco: numero(preco), bebidas: nomes.split(";").map(n => n.trim()).filter(Boolean) };
  }).filter(f => f.preco > 0 && f.bebidas.length);
}
function lerEnergeticos(texto){
  return linhas(texto).map(l => { const [nome, v] = l.split("="); return { nome: nome.trim(), extra: numero(v) || 0 }; });
}

const estados = {}; // escolhas em andamento de cada produto (sobrevive a atualizações do cardápio)

export function montarCopao(caixa, produto, aoAdicionar){
  const faixas = lerBebidas(produto.copaoBebidas);
  const gelos = linhas(produto.copaoGelos);
  const e = estados[produto.id] ||= { etapa: 0 };

  function desenhar(){
    const faixa = faixas[e.faixa];
    if (e.etapa > 0 && !faixa) e.etapa = 0; // o dono mudou as opções no meio da escolha
    const semEnergetico = /\(sem energ[ée]tico\)/i.test(e.bebida || "");
    const total = semEnergetico || e.etapa === 0 ? 3 : 4;
    const nomeLimpo = n => n.replace(/\s*\(sem energ[ée]tico\)/i, "");
    const opcao = (acao, valor, titulo, cor, sub = "", marcada = false) =>
      `<button type="button" class="copao-op ${marcada ? "marcada" : ""}" style="--c:${cor}" data-acao="${acao}" data-valor="${esc(valor)}"><i></i><span>${esc(titulo)}${sub ? `<small>${esc(sub)}</small>` : ""}</span></button>`;
    const cor = CORES[(e.faixa || 0) % CORES.length];
    const energeticos = [{ nome: "Da casa", extra: 0 }, ...lerEnergeticos(produto.copaoEnergeticos)];

    let titulo, corpo;
    if (e.etapa === 0){
      titulo = "Qual copão?";
      corpo = faixas.map((f, i) => opcao("faixa", i, real(f.preco), CORES[i % CORES.length], `${f.bebidas.length} ${f.bebidas.length === 1 ? "opção" : "opções"}`)).join("");
    } else if (e.etapa === 1){
      titulo = "Qual bebida?";
      corpo = faixa.bebidas.map(b => opcao("bebida", b, nomeLimpo(b), cor)).join("");
    } else if (e.etapa === 2){
      titulo = "Qual gelo? 🧊";
      corpo = gelos.length
        ? gelos.map(g => opcao("gelo", g, g, "#7fe0ff")).join("")
        : `<input type="text" class="copao-texto" maxlength="40" placeholder="Escreva o sabor" aria-label="Sabor do gelo">
           <button type="button" class="copao-adicionar" data-acao="gelo-texto">Continuar</button>`;
    } else {
      titulo = semEnergetico ? "Tudo certo?" : "Energético? ⚡";
      const escolhido = energeticos[e.energetico || 0] || energeticos[0];
      const preco = faixa.preco + (semEnergetico ? 0 : escolhido.extra);
      corpo = (semEnergetico ? `<p class="copao-resumo">${esc(nomeLimpo(e.bebida))}<br>Gelo: ${esc(e.gelo)}</p>`
        : energeticos.map((en, i) => opcao("energetico", i, en.nome, CORES[i % CORES.length], en.extra ? "+ " + real(en.extra) : "incluso", i === (e.energetico || 0))).join(""))
        + `<button type="button" class="copao-adicionar" data-acao="adicionar">Adicionar<br>${real(preco)}</button>`;
    }

    caixa.innerHTML = `<div class="copao-rolagem">
      <em class="copao-etapa">Etapa ${e.etapa + 1} de ${total}</em>
      <h3>${titulo}</h3>${corpo}
      ${e.etapa ? `<button type="button" class="copao-voltar" data-acao="voltar">← Voltar</button>` : ""}
    </div>`;
  }

  caixa.onclick = (ev) => {
    const alvo = ev.target.closest("[data-acao]");
    if (!alvo) return;
    const { acao, valor } = alvo.dataset;
    if (acao === "faixa"){ e.faixa = Number(valor); e.etapa = 1; }
    if (acao === "bebida"){ e.bebida = valor; e.etapa = 2; }
    if (acao === "gelo"){ e.gelo = valor; e.etapa = 3; e.energetico = 0; }
    if (acao === "gelo-texto"){
      const texto = caixa.querySelector(".copao-texto").value.replace(/[<>]/g, "").trim();
      if (!texto) return caixa.querySelector(".copao-texto").focus();
      e.gelo = texto; e.etapa = 3; e.energetico = 0;
    }
    if (acao === "energetico") e.energetico = Number(valor);
    if (acao === "voltar") e.etapa--;
    if (acao === "adicionar"){
      const sem = /\(sem energ[ée]tico\)/i.test(e.bebida);
      const en = sem ? null : lerEnergeticos(produto.copaoEnergeticos)[(e.energetico || 0) - 1];
      const preco = faixas[e.faixa].preco + (en?.extra || 0);
      const detalhes = [e.bebida.replace(/\s*\(sem energ[ée]tico\)/i, ""), `gelo ${e.gelo}`, sem ? "" : (en ? en.nome : "energético da casa")].filter(Boolean).join(", ");
      e.etapa = 0;
      desenhar();
      return aoAdicionar(preco, detalhes);
    }
    desenhar();
  };
  desenhar();
}
