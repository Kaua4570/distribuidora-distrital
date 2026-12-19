// Desenhos animados de cada etapa do pedido (SVG + CSS, sem imagens).
// recebido: pedido chegando na loja · preparando: garrafas com cristais de gelo
// pronto: sacola esperando · saiu: motoqueiro na estrada · entregue: pessoa recebendo a sacola
const S = (cls, corpo) => `<svg viewBox="0 0 120 80" class="anim ${cls}" aria-hidden="true">${corpo}</svg>`;
const cristal = (x, y, c) => `<g transform="translate(${x} ${y})"><path class="cr ${c}" d="M0-5L4 0 0 5-4 0z"/></g>`;
const garrafa = (x, c) => `<g transform="translate(${x} 0)"><g class="gar ${c}"><path d="M0 72V46l4-8V26h8v12l4 8v26z"/><path d="M0 56h16"/></g></g>`;

export const ANIMACOES = {
  recebido: S("a-recebido", `
    <g class="loja"><path d="M68 38h42v32H68z"/><path d="M64 38l6-13h36l6 13z"/><path d="M83 70V54h12v16"/></g>
    <g class="ticket"><rect x="8" y="26" width="26" height="34" rx="3"/><path d="M14 35h14M14 42h14M14 49h9"/></g>
    <g class="ok"><circle cx="98" cy="14" r="9"/><path d="M93 14l4 4 7-8"/></g>`),
  preparando: S("a-preparando", `
    <path d="M6 74h108"/>
    ${garrafa(18, "g1")}${garrafa(52, "g2")}${garrafa(86, "g3")}
    ${cristal(14, 24, "c1")}${cristal(48, 14, "c2")}${cristal(78, 22, "c3")}${cristal(108, 14, "c4")}${cristal(34, 8, "c3")}`),
  pronto: S("a-pronto", `
    <path d="M10 70h100"/>
    <g class="sac"><path d="M42 36h36l3 34H39z"/><path d="M50 36v-6a10 10 0 0120 0v6"/></g>
    ${cristal(28, 28, "c1")}${cristal(94, 24, "c2")}${cristal(100, 52, "c3")}`),
  saiu: S("a-saiu", `
    <path class="rua" d="M0 70H120"/>
    <g class="moto"><g class="quica">
      <rect x="0" y="34" width="14" height="13" rx="2"/>
      <path d="M16 58L28 44H42L52 58"/><path d="M42 44l4-11h7"/><path d="M22 44h12"/>
      <circle cx="31" cy="24" r="6"/><path d="M31 30L27 43"/><path d="M31 34l15 1"/>
      <g class="roda"><circle cx="15" cy="59" r="8"/><path d="M15 51v16M7 59h16"/></g>
      <g class="roda"><circle cx="52" cy="59" r="8"/><path d="M52 51v16M44 59h16"/></g>
    </g></g>`),
  entregue: S("a-entregue", `
    <path d="M6 74h108"/>
    <g class="pessoa"><circle cx="34" cy="22" r="8"/><path d="M34 30v26M34 56l-8 18M34 56l8 18M34 38l18 8"/></g>
    <g class="sacola"><path d="M58 42h24l3 28H55z"/><path d="M65 42v-5a5 5 0 0110 0v5"/></g>
    <g class="ok"><circle cx="98" cy="18" r="9"/><path d="M93 18l4 4 7-8"/></g>
    ${cristal(60, 14, "c1")}${cristal(108, 48, "c2")}`)
};

export function etapaDoPedido(status, prontoEm){
  if (status === "Finalizado") return "entregue";
  if (status === "Saiu para Entrega") return "saiu";
  if (status === "Em Preparo") return prontoEm ? "pronto" : "preparando";
  return "recebido";
}
