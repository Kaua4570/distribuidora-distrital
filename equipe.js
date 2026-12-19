// Comum às telas da cozinha e da entrega.
import { db, COL_PEDIDOS } from "./firebase-config.js";
import { collection, query, orderBy, limit, onSnapshot, updateDoc, doc }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { exigirAcesso, sair } from "./acesso.js?v=3";
import { auth } from "./firebase-config.js";

export const el = id => document.getElementById(id);

export function avisar(texto){
  el("aviso").textContent = texto;
  el("aviso").classList.add("mostrar");
  clearTimeout(avisar.t);
  avisar.t = setTimeout(() => el("aviso").classList.remove("mostrar"), 3200);
}

let audio;
function bip(){
  try{
    audio ||= new AudioContext(); audio.resume();
    const o = audio.createOscillator(), g = audio.createGain();
    o.connect(g); g.connect(audio.destination);
    o.frequency.value = 880; g.gain.value = .2;
    o.start(); o.stop(audio.currentTime + .4);
  } catch(e){ /* sem áudio */ }
}
// o navegador só libera som depois de um toque na tela
document.addEventListener("pointerdown", () => { audio ||= new AudioContext(); audio.resume(); }, { once: true });

export async function atualizar(id, dados){
  try{ await updateDoc(doc(db, COL_PEDIDOS, id), dados); }
  catch(e){ console.error(e); avisar("Não foi possível salvar. O pedido pode ter mudado."); }
}

export const hora = p => (p.criadoEm?.toDate?.() || new Date()).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

// desenhar recebe os pedidos (mais antigos primeiro); novos devolve os ids que devem tocar o alerta
export function iniciar(funcao, desenhar, novos){
  el("btn-sair").addEventListener("click", sair);
  // o administrador só vê esta tela se abrir pelo botão do painel (?ver=1); com o PIN dele a entrada leva ao painel
  exigirAcesso(location.search.includes("ver=1") ? [funcao, "admin"] : [funcao], (quem) => {
    if (quem === "admin"){
      const voltar = document.createElement("a");
      voltar.href = "admin.html"; voltar.className = "voltar"; voltar.textContent = "← Painel";
      el("btn-sair").before(voltar);
    }
    window.meuId = auth.currentUser?.uid;
    el("app").hidden = false;
    let conhecidos = null;
    onSnapshot(query(collection(db, COL_PEDIDOS), orderBy("criadoEm", "desc"), limit(150)), snap => {
      const pedidos = snap.docs.map(d => ({ id: d.id, ...d.data() })).reverse();
      const ids = novos(pedidos);
      if (conhecidos && ids.some(i => !conhecidos.has(i))) bip();
      conhecidos = new Set(ids);
      desenhar(pedidos);
    }, e => { console.error(e); avisar("Sem acesso aos pedidos. Confira as regras do Firebase."); });
  });
}
