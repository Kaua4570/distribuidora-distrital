// Acesso da equipe por PIN de 6 números. O PIN define a área (administrador, cozinha, entrega).
// Cada usuário é uma conta do Firebase Authentication cujo e-mail é derivado do PIN e
// cuja função fica em usuarios/{uid}; quem confere tudo é o Firebase, não este código.
import { auth, db } from "./firebase-config.js";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged, setPersistence, browserLocalPersistence }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const FUNCOES = {
  admin:   { nome: "Administrador", pagina: "admin.html" },
  cozinha: { nome: "Cozinha",       pagina: "cozinha.html" },
  entrega: { nome: "Entrega",       pagina: "entrega.html" }
};
export const emailDoPin = pin => `p${pin}@diskdourado.app`;
// conta do administrador, criada na instalação com o PIN dele como senha
const FIXAS = { "admin@diskdourado.app": "admin" }; // só o administrador é fixo; o resto é criado no painel
const PIN_ERRADO = ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-login-credentials"];
const ERROS = {
  "auth/too-many-requests": "Muitas tentativas. Espere alguns minutos.",
  "auth/network-request-failed": "Sem internet."
};

async function funcaoDe(user){
  if (!user) return null;
  if (FIXAS[user.email]) return FIXAS[user.email];
  try{
    const f = (await getDoc(doc(db, "usuarios", user.uid))).data()?.funcao;
    return FUNCOES[f] ? f : null;
  } catch(e){ console.error(e); return null; }
}

async function entrarComPin(pin){
  await setPersistence(auth, browserLocalPersistence); // o aparelho continua logado até tocar em Sair
  let falha;
  for (const email of [emailDoPin(pin), ...Object.keys(FIXAS)]){
    try{ await signInWithEmailAndPassword(auth, email, pin); return; }
    catch(e){ falha = e; if (!PIN_ERRADO.includes(e.code)) break; }
  }
  throw falha;
}

// permitidas: funções que podem usar esta página. aoEntrar(funcao, user) é chamado uma vez.
export function exigirAcesso(permitidas, aoEntrar){
  const tela = document.getElementById("tela-login");
  let pin = "", entrou = false, ocupado = false;

  tela.innerHTML = `
    <img src="logo.png" alt="Disk Dourado" class="pin-logo">
    <h1>Digite seu PIN</h1>
    <div class="pin-pontos" role="img">${"<i></i>".repeat(6)}</div>
    <div class="pin-erro" role="alert"></div>
    <div class="pin-teclado">${["1","2","3","4","5","6","7","8","9","limpar","0","apagar"].map(t =>
      `<button type="button" data-tecla="${t}" aria-label="${t}">${t === "apagar" ? "⌫" : t === "limpar" ? "C" : t}</button>`).join("")}</div>`;

  const erro = t => tela.querySelector(".pin-erro").textContent = t;
  function desenhar(){
    tela.querySelectorAll(".pin-pontos i").forEach((p, i) => p.classList.toggle("cheio", i < pin.length));
    tela.querySelector(".pin-pontos").setAttribute("aria-label", `${pin.length} de 6 números`);
  }
  async function entrar(){
    ocupado = true; erro("Entrando...");
    try{ await entrarComPin(pin); erro(""); }
    catch(e){
      console.error(e);
      erro(PIN_ERRADO.includes(e.code) ? "PIN incorreto." : ERROS[e.code] || "Não foi possível entrar. Confira o login no Firebase.");
    }
    pin = ""; ocupado = false; desenhar();
  }
  function tecla(t){
    if (ocupado) return;
    erro("");
    if (t === "limpar") pin = "";
    else if (t === "apagar") pin = pin.slice(0, -1);
    else if (pin.length < 6) pin += t;
    desenhar();
    if (pin.length === 6) entrar();
  }
  tela.addEventListener("click", e => {
    const t = e.target.closest("[data-tecla]")?.dataset.tecla;
    if (t) tecla(t);
  });
  document.addEventListener("keydown", e => {
    if (entrou) return;
    if (/^\d$/.test(e.key)) tecla(e.key);
    if (e.key === "Backspace") tecla("apagar");
  });
  desenhar();

  onAuthStateChanged(auth, async user => {
    if (!user){ if (entrou){ if (!saindo) location.reload(); } else tela.hidden = false; return; }
    const funcao = await funcaoDe(user);
    if (!funcao || !permitidas.includes(funcao)){
      if (funcao) location.replace(FUNCOES[funcao].pagina);
      else { await signOut(auth); erro("Este PIN não tem acesso. Peça ao administrador."); }
      return;
    }
    if (entrou) return;
    entrou = true;
    tela.hidden = true;
    aoEntrar(funcao, user);
  });
}

let saindo = false;
// Sair volta para a entrada única da equipe (painel.html): lá o PIN leva cada pessoa à sua área
export const sair = async () => {
  saindo = true;
  try{ await signOut(auth); } catch(e){ console.error(e); }
  location.replace("painel.html");
};
