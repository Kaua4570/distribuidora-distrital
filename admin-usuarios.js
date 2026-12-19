// Aba Ajustes → Usuários e PINs: o administrador cria e remove acessos sem entrar no Firebase.
import { db, firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, setDoc, deleteDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { FUNCOES, emailDoPin } from "./acesso.js?v=3";
import { esc } from "./entrega.js";

const el = id => document.getElementById(id);
const LIMITES = { entrega: 2, cozinha: 2 };
let usuarios = [];
let secundario; // segundo app: criar a conta não derruba o login do administrador

export function iniciarUsuarios(avisar){
  onSnapshot(collection(db, "usuarios"), snap => {
    usuarios = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
    el("lista-usuarios").innerHTML = usuarios.map(u => `
      <div class="cliente-linha"><div><strong>${esc(u.nome)}</strong><span>${esc(FUNCOES[u.funcao]?.nome || u.funcao)}</span></div>
        <button type="button" class="btn btn-danger btn-sm" data-remover="${esc(u.id)}">Remover</button></div>`).join("")
      || `<p class="lista-vazia">Nenhum usuário criado ainda.</p>`;
  }, e => console.error(e));

  el("lista-usuarios").addEventListener("click", async e => {
    const id = e.target.closest("[data-remover]")?.dataset.remover;
    const u = usuarios.find(x => x.id === id);
    if (!u || !confirm(`Remover o acesso de ${u.nome}?`)) return;
    try{ await deleteDoc(doc(db, "usuarios", id)); avisar("Acesso removido."); }
    catch(err){ console.error(err); avisar("Não foi possível remover.", true); }
  });

  el("btn-criar-usuario").addEventListener("click", async () => {
    const nome = el("usr-nome").value.trim(), funcao = el("usr-funcao").value, pin = el("usr-pin").value.trim();
    if (!nome) return avisar("Digite o nome.", true);
    if (!LIMITES[funcao]) return avisar("Área inválida.", true);
    if (usuarios.filter(u => u.funcao === funcao).length >= LIMITES[funcao])
      return avisar(`Já existem ${LIMITES[funcao]} PINs de ${FUNCOES[funcao].nome}. Remova um para criar outro.`, true);
    if (!/^\d{6}$/.test(pin)) return avisar("O PIN precisa ter 6 números.", true);
    const email = emailDoPin(pin);
    if (usuarios.some(u => u.email === email)) return avisar("Esse PIN já está em uso. Escolha outro.", true);
    try{
      secundario ||= initializeApp(firebaseConfig, "criador");
      const aux = getAuth(secundario);
      let cred;
      try{ cred = await createUserWithEmailAndPassword(aux, email, pin); }
      catch(err){
        if (err.code !== "auth/email-already-in-use") throw err;
        cred = await signInWithEmailAndPassword(aux, email, pin); // conta antiga de um acesso removido
      }
      await setDoc(doc(db, "usuarios", cred.user.uid), { nome, funcao, email, criadoEm: new Date().toISOString() });
      await signOut(aux);
      el("usr-nome").value = el("usr-pin").value = "";
      avisar(`Acesso criado para ${nome}.`);
    } catch(err){
      console.error(err);
      avisar(err.code === "auth/operation-not-allowed" || err.code === "auth/admin-restricted-operation"
        ? "Ative a criação de contas no Firebase (veja o INSTALAR.md)." : "Não foi possível criar o acesso.", true);
    }
  });
}
