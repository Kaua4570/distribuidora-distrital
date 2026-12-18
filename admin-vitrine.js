// Vitrine da loja (capa, frase, horário, entrega grátis, fidelidade) e cupons.
// Tudo fica em config/loja; o site do cliente só lê.
import { db } from "./firebase-config.js";
import { doc, setDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { esc } from "./entrega.js";

const $ = (id) => document.getElementById(id);
const REF = () => doc(db, "config", "loja");
let capa = null;          // data URL da capa nova (ainda não salva)
let removerCapa = false;
let cupons = [];
let ultima = "";

function comprimirCapa(file){
  return new Promise((ok, erro) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxLado = 1100, esc2 = Math.min(1, maxLado / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * esc2); c.height = Math.round(img.height * esc2);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        let q = 0.8, url = c.toDataURL("image/jpeg", q);
        while (url.length > 330000 && q > 0.4){ q -= 0.05; url = c.toDataURL("image/jpeg", q); }
        ok(url);
      };
      img.onerror = () => erro(new Error("imagem inválida"));
      img.src = r.result;
    };
    r.onerror = () => erro(new Error("falha ao ler"));
    r.readAsDataURL(file);
  });
}

const num = (t) => { const n = parseFloat(String(t).trim().replace(",", ".")); return Number.isFinite(n) ? n : 0; };

function desenharCupons(){
  $("lista-cupons").innerHTML = cupons.map((c, i) => `
    <div class="cupom-linha ${c.ativo === false ? "off" : ""}">
      <div><strong>${esc(c.codigo)}</strong>
        <span>${c.tipo === "reais" ? "R$ " + Number(c.valor).toFixed(2).replace(".", ",") : Number(c.valor) + "%"} de desconto${c.minimo > 0 ? " · a partir de R$ " + Number(c.minimo).toFixed(2).replace(".", ",") : ""}</span></div>
      <button type="button" class="btn btn-ghost btn-sm" data-cupom-alt="${i}">${c.ativo === false ? "Ativar" : "Pausar"}</button>
      <button type="button" class="btn btn-danger btn-sm" data-cupom-del="${i}">Excluir</button>
    </div>`).join("") || `<p class="nota">Nenhum cupom criado ainda.</p>`;
}

async function gravarCupons(avisar){
  try{ await setDoc(REF(), { cupons }, { merge: true }); }
  catch(err){ console.error(err); avisar("Erro ao salvar o cupom.", true); }
}

export function iniciarVitrine(avisar){
  $("vit-capa").addEventListener("change", async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try{
      capa = await comprimirCapa(f); removerCapa = false;
      $("vit-capa-prev").src = capa; $("vit-capa-prev").style.display = "block";
      $("vit-capa-texto").textContent = "Capa escolhida. Toque em Salvar.";
    } catch(err){ avisar("Não foi possível processar essa imagem.", true); }
  });
  $("vit-capa-tirar").addEventListener("click", () => {
    capa = null; removerCapa = true;
    $("vit-capa-prev").style.display = "none";
    $("vit-capa-texto").textContent = "Sem capa (fundo preto e dourado). Toque em Salvar.";
  });

  $("btn-salvar-vitrine").addEventListener("click", async () => {
    const meta = Math.round(num($("vit-fid-meta").value)) || 5;
    const dados = {
      frase: $("vit-frase").value.trim().slice(0, 90),
      tempoEntrega: $("vit-tempo").value.trim().slice(0, 12),
      horaAbre: $("vit-abre").value, horaFecha: $("vit-fecha").value,
      horarioAuto: $("vit-auto").value === "true",
      entregaGratisAcima: num($("vit-gratis").value),
      fidelidadeMeta: Math.min(20, Math.max(2, meta)),
      fidelidadePremio: $("vit-fid-premio").value.trim().slice(0, 80)
    };
    if (dados.horarioAuto && (!dados.horaAbre || !dados.horaFecha)) return avisar("Informe a hora de abrir e a de fechar.", true);
    if (capa) dados.capaUrl = capa; else if (removerCapa) dados.capaUrl = "";
    try{
      await setDoc(REF(), dados, { merge: true });
      capa = null; removerCapa = false;
      avisar("Vitrine salva!");
    } catch(err){ console.error(err); avisar("Erro ao salvar. Se a capa for muito grande, escolha outra foto.", true); }
  });

  $("btn-add-cupom").addEventListener("click", async () => {
    const codigo = $("cupom-codigo").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
    const tipo = $("cupom-tipo").value, valor = num($("cupom-valor").value), minimo = num($("cupom-minimo").value);
    if (!codigo) return avisar("Escreva o código do cupom (letras e números).", true);
    if (!(valor > 0) || (tipo === "percentual" && valor > 90)) return avisar("Valor do desconto inválido.", true);
    if (cupons.some(c => c.codigo === codigo)) return avisar("Já existe um cupom com esse código.", true);
    cupons = [...cupons, { codigo, tipo, valor, minimo, ativo: true }];
    desenharCupons();
    await gravarCupons(avisar);
    ["cupom-codigo", "cupom-valor", "cupom-minimo"].forEach(id => $(id).value = "");
    avisar("Cupom criado!");
  });
  $("lista-cupons").addEventListener("click", async (e) => {
    const alt = e.target.closest("[data-cupom-alt]"), del = e.target.closest("[data-cupom-del]");
    if (alt){ const c = cupons[+alt.dataset.cupomAlt]; c.ativo = c.ativo === false; }
    else if (del){ if (!confirm("Excluir este cupom?")) return; cupons = cupons.filter((_, i) => i !== +del.dataset.cupomDel); }
    else return;
    desenharCupons();
    await gravarCupons(avisar);
  });

  onSnapshot(REF(), (snap) => {
    if (!snap.exists()) return;
    const c = snap.data();
    cupons = Array.isArray(c.cupons) ? c.cupons : [];
    desenharCupons();
    // a config muda a cada pedido (numeração): não apaga o que está sendo digitado
    const v = { frase: c.frase || "", tempo: c.tempoEntrega || "", abre: c.horaAbre || "", fecha: c.horaFecha || "",
      auto: String(c.horarioAuto === true), gratis: c.entregaGratisAcima || "", meta: c.fidelidadeMeta || 5,
      premio: c.fidelidadePremio || "", capa: c.capaUrl ? "1" : "" };
    const ass = JSON.stringify(v);
    if (ass === ultima) return;
    ultima = ass;
    $("vit-frase").value = v.frase; $("vit-tempo").value = v.tempo; $("vit-abre").value = v.abre; $("vit-fecha").value = v.fecha;
    $("vit-auto").value = v.auto; $("vit-gratis").value = v.gratis; $("vit-fid-meta").value = v.meta; $("vit-fid-premio").value = v.premio;
    if (!capa){
      $("vit-capa-prev").style.display = c.capaUrl ? "block" : "none";
      if (c.capaUrl) $("vit-capa-prev").src = c.capaUrl;
      $("vit-capa-texto").textContent = c.capaUrl ? "Toque para trocar a capa" : "Toque para escolher a foto de capa";
    }
  });
}
