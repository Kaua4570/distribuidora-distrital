// Funções de entrega usadas pelo cardápio (app.js) e pelo painel (admin.js)
export function calcularDistanciaKm(lat1, lon1, lat2, lon2){
  const toRad = v => v * Math.PI / 180;
  const a = Math.sin(toRad(lat2 - lat1)/2)**2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lon2 - lon1)/2)**2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}
export function calcularTaxa(km, cfg){
  if (cfg.taxaZeroAtiva) return 0;
  const faixas = (cfg.faixasEntrega || []).slice().sort((a,b) => a.ateKm - b.ateKm);
  const faixa = faixas.find(f => km <= f.ateKm) || faixas[faixas.length - 1];
  return Math.max(faixa ? faixa.preco : 0, cfg.taxaMinima || 0);
}
// impede que texto digitado pelo cliente vire HTML na tela
export function esc(t){
  return String(t ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
