// Acesso da equipe por PIN. Cada função é um usuário do Firebase Authentication
// e o PIN é a senha dele: quem confere é o Firebase, não este código.
import { auth } from "./firebase-config.js";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged, updatePassword,
         reauthenticateWithCredential, EmailAuthProvider, setPersistence,
         browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

export const FUNCOES = {
  admin:   { nome: "Administrador", icone: "🔑", pagina: "admin.html" },
  cozinha: { nome: "Cozinha",       icone: "🍳", pagina: "cozinha.html" },
  entrega: { nome: "Entrega",       icone: "🛵", pagina: "entrega.html" }
};
// os mesmos e-mails precisam estar no Firebase Authentication e no firestore.rules
const email = funcao => `${funcao}@diskdourado.app`;
const CHAVE_ULTIMA = "diskdourado_funcao";
const PIN_ERRADO = ["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-login-credentials"];
const funcaoDe = user => Object.keys(FUNCOES).find(f => email(f) === user?.email);
const ERROS = {
  "auth/too-many-requests": "Muitas tentativas. Espere alguns minutos.",
  "auth/network-request-failed": "Sem internet."
};

// Descobre a função pelo PIN: tenta entrar em cada conta até uma aceitar.
// A última usada neste aparelho vai primeiro, para errar menos vezes no Firebase.
async function entrarComPin(pin){
  let ultima = null;
  try{ ultima = localStorage.getItem(CHAVE_ULTIMA); } catch(e){ /* sem armazenamento */ }
  const ordem = Object.keys(FUNCOES).sort((a, b) => (b === ultima) - (a === ultima));
  await setPersistence(auth, browserLocalPersistence); // o aparelho continua logado até tocar em Sair
  let falha;
  for (const funcao of ordem){
    try{
      await signInWithEmailAndPassword(auth, email(funcao), pin);
      try{ localStorage.setItem(CHAVE_ULTIMA, funcao); } catch(e){ /* sem armazenamento */ }
      return;
    } catch(e){
      falha = e;
      if (!PIN_ERRADO.includes(e.code)) break; // sem internet, bloqueio etc.: não adianta insistir
    }
  }
  throw falha;
}

// permitidas: funções que podem usar esta página. aoEntrar é chamado uma vez.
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
    try{
      await entrarComPin(pin);
      erro("");
    } catch(e){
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
    if (pin.length === 6) entrar(); // entra sozinho no sexto número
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

  onAuthStateChanged(auth, user => {
    const funcao = funcaoDe(user);
    if (!user){ if (entrou) location.reload(); else tela.hidden = false; return; }
    if (!funcao || !permitidas.includes(funcao)){
      if (funcao) location.replace(FUNCOES[funcao].pagina);
      else signOut(auth);
      return;
    }
    if (entrou) return;
    entrou = true;
    tela.hidden = true;
    aoEntrar(funcao);
  });
}

export const sair = () => signOut(auth);

export async function trocarPin(){
  const user = auth.currentUser;
  const atual = prompt("PIN atual:");
  if (!atual) return;
  const novo = prompt("Novo PIN (6 números, diferente dos PINs das outras áreas):");
  if (!novo) return;
  if (!/^\d{6}$/.test(novo)) return alert("O PIN precisa ter 6 números.");
  try{
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, atual));
    await updatePassword(user, novo);
    alert("PIN trocado.");
  } catch(e){
    console.error(e);
    alert(ERROS[e.code] || "Não foi possível trocar. Confira o PIN atual.");
  }
}
