/* App de árabe palestino do Israel. Uma tela de "Hoje" com três passos: revisar, ouvir e repetir, conversar.
   A aula e os áudios vêm de arquivos guardados no aparelho (funciona sem internet). O progresso fica no aparelho
   e é copiado para o banco (funções public.arabe_*) para ser o mesmo no PC e no celular. */
import { hebraico, latim, fonemas, confereEsqueleto, palavrasAr } from "./fonetica.js";
import { gravarVoz } from "./captura.js";
import { criarProfessor, instrucoesDoProfessor } from "./professor.js";

const CFG = window.ARABE_CONFIG;
const sb = CFG && window.supabase ? window.supabase.createClient(CFG.url, CFG.chave,
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "arabe-login" } }) : null;

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const d2 = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${d2(d.getMonth() + 1)}-${d2(d.getDate())}`;
const hoje = () => iso(new Date());
const maisDias = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const TEM_ARABE = /[\u0621-\u064A]/;
const TEM_LATIM = /[A-Za-zÀ-ÿ]{3}/;
/* a fala do professor: só árabe vai grande, da direita para a esquerda; explicação em português vai como texto comum */
const falaProf = t => TEM_ARABE.test(t) && !TEM_LATIM.test(t) ? `<div class="ar" lang="ar">${esc(t)}</div>` : `<div class="mista" dir="auto">${esc(t)}</div>`;
const REVISAO_POR_VEZ = 15;

/* ------------------------------------------------------------------ dados da aula */
let INDICE = null;
const DIAS = {};
async function carregarAulas() {
  INDICE = await (await fetch("dados/indice.json")).json();
  for (const n of INDICE.dias) DIAS[n] = await (await fetch(`dados/dia${d2(n)}.json`)).json();
}
const itensDoDia = n => [...DIAS[n].palavras, ...DIAS[n].frases];
function catalogo() {                                       // tudo o que pode cair na revisão, por id
  const mapa = {};
  for (const n of INDICE.dias) for (const x of itensDoDia(n)) mapa[x.id] = x;
  for (const x of INDICE.socorro) mapa[x.id] = x;
  for (const [id, x] of Object.entries(estado.extras || {})) if (!x.fora) mapa[id] = { id, tipo: "correcao", ...x, ...(x.fon ? apoiosDeFon(x.fon) : {}) };
  return mapa;
}
const apoiosDeFon = fon => { try { return { latim: latim(fon), heb: hebraico(fon) }; } catch { return {}; } };

/* ------------------------------------------------------------------ progresso (aparelho + banco) */
const CHAVE = "arabe-estado";
let estado = { itens: {}, dias: {}, conversas: {}, extras: {}, prefs: {} };
let pendente = false, sessaoOk = false;
function lerLocal() { try { estado = { ...estado, ...JSON.parse(localStorage.getItem(CHAVE) || "{}") }; } catch {} }
function juntar(a, b) {                                     // chave por chave, vale a anotação mais nova
  const r = { ...a };
  for (const [secao, obj] of Object.entries(b || {})) {
    if (!obj || typeof obj !== "object") continue;
    r[secao] = { ...(r[secao] || {}) };
    for (const [k, v] of Object.entries(obj)) if (!r[secao][k] || (v?.t || 0) >= (r[secao][k]?.t || 0)) r[secao][k] = v;
  }
  return r;
}
function anotar(secao, chave, valor) {
  estado[secao] = estado[secao] || {};
  estado[secao][chave] = { ...(estado[secao][chave] || {}), ...valor, t: Date.now() };
  localStorage.setItem(CHAVE, JSON.stringify(estado));
  pendente = true; clearTimeout(anotar.relogio); anotar.relogio = setTimeout(sincronizar, 1500);
}
async function sincronizar() {
  if (!sb || !sessaoOk) { mostrarAviso(); return; }
  if (!navigator.onLine) { clearTimeout(sincronizar.denovo); sincronizar.denovo = setTimeout(sincronizar, 15000); mostrarAviso(); return; }
  try {
    const { data, error } = await sb.rpc("arabe_gravar", { p: estado });
    if (error) throw error;
    estado = juntar(estado, data); pendente = false;
    localStorage.setItem(CHAVE, JSON.stringify(estado));
  } catch { /* fica guardado no aparelho e sobe na próxima */ }
  clearTimeout(sincronizar.denovo);
  if (pendente) sincronizar.denovo = setTimeout(sincronizar, 15000);     // não subiu: tenta de novo sozinho
  mostrarAviso();
}
function mostrarAviso(texto) {
  const el = $("#aviso");
  const msg = texto || (!navigator.onLine ? "Sem internet: a aula, os áudios e a revisão funcionam; o progresso fica guardado aqui e sobe quando a internet voltar." : "");
  el.hidden = !msg; el.textContent = msg;
}

/* ------------------------------------------------------------------ repetição espaçada */
function vencidos() {
  const cat = catalogo(), h = hoje();
  return Object.entries(estado.itens || {}).filter(([id, x]) => cat[id] && x.v && x.v <= h)
    .sort((a, b) => (a[1].v < b[1].v ? -1 : a[1].v > b[1].v ? 1 : (a[1].t || 0) - (b[1].t || 0))).map(([id]) => id);
}
function agendar(id, nota) {
  const x = estado.itens[id] || { i: 0, n: 0, err: 0 };
  let i = x.i || 0;
  if (nota === "errei") i = 0;
  else if (nota === "dificil") i = Math.max(1, Math.round((i || 1) * 1.3));
  else i = i < 1 ? 1 : i === 1 ? 3 : Math.round(i * 2.4);
  anotar("itens", id, { i, v: maisDias(i), n: (x.n || 0) + 1, err: (x.err || 0) + (nota === "errei" ? 1 : 0) });
}

/* ------------------------------------------------------------------ em que dia estou */
const diaFeito = n => !!estado.dias?.[n]?.feito;
function diaAtual() {
  const produzidos = INDICE.dias;
  const proximo = produzidos.find(n => !diaFeito(n));
  return proximo ?? produzidos[produzidos.length - 1];
}
const tudoFeito = () => INDICE.dias.every(diaFeito);

/* ------------------------------------------------------------------ som */
const som = new Audio();
som.preload = "auto";
function tocar(arquivo, lento = false) {
  return new Promise(resolve => {
    som.pause(); som.src = arquivo; som.preservesPitch = true; som.playbackRate = lento ? 0.7 : 1;
    som.onended = () => resolve(true); som.onerror = () => resolve(false);
    som.play().catch(() => resolve(false));
  });
}
let gravando = null, minhaVoz = null;
window.arabeTeste = { som, estado: () => estado };            // só para o teste automático olhar o som e o progresso

/* ------------------------------------------------------------------ a frase na tela */
const apoio = k => estado.prefs?.apoios?.[k] !== false;
function linhasDeApoio(x) {
  return (apoio("lat") && x.latim ? `<div class="lat">${esc(x.latim)}</div>` : "") +
         (apoio("heb") && x.heb ? `<div class="heb" lang="he">${esc(x.heb)}</div>` : "") +
         (apoio("pt") && x.pt ? `<div class="pt">${esc(x.pt)}</div>` : "");
}
function cartao(x, { pequena = false, observacoes = true } = {}) {
  let h = `<div class="frase${pequena ? " pequena" : ""}"><div class="ar" lang="ar">${esc(x.ar)}</div>${linhasDeApoio(x)}`;
  if (x.fem) h += `<div class="fem"><div class="rot">${esc(x.fem_rotulo || "mulher")}</div><div class="ar" lang="ar">${esc(x.fem.ar)}</div>${linhasDeApoio({ ...x.fem, pt: x.fem.pt !== x.pt ? x.fem.pt : "" })}
      <div class="botoes"><button data-acao="ouvir" data-arq="${esc(x.fem.audio)}">▶ Ouvir</button><button data-acao="ouvir" data-lento="1" data-arq="${esc(x.fem.audio)}">▶ Lento</button></div></div>`;
  if (observacoes) {
    if (x.erro) h += `<div class="obs duv"><b>O que corrigir:</b> ${esc(x.erro)}</div>`;
    if (x.heb_parecido) h += `<div class="obs"><b>Parece com o hebraico:</b> ${esc(x.heb_parecido)}</div>`;
    if (x.dialetos) h += `<div class="obs dial"><b>Libanês e sírio:</b> ${esc(x.dialetos)}</div>`;
    if (x.duvida) h += `<div class="obs duv"><b>Em dúvida:</b> ${esc(x.duvida)}</div>`;
    if (/Q/.test(x.fon || "") && apoio("heb")) h += `<div class="obs dial">No hebraico, o ק desta palavra se fala como א (é assim na cidade).</div>`;
  }
  return h + `</div>`;
}
function botoesDeSom(x) {
  if (!x.audio) return `<p class="nota">Esta frase veio de uma correção do professor e não tem áudio gravado.</p>`;
  return `<div class="botoes">
    <button class="primario" data-acao="ouvir" data-arq="${esc(x.audio)}">▶ Ouvir</button>
    <button data-acao="ouvir" data-lento="1" data-arq="${esc(x.audio)}">▶ Lento</button>
    <button data-acao="gravar" id="b-gravar">● Gravar a minha voz</button>
    <button data-acao="minha" id="b-minha" hidden>▶ A minha</button>
    <button data-acao="comparar" data-arq="${esc(x.audio)}" id="b-comparar" hidden>▶ Comparar as duas</button>
  </div><p class="erro" id="erro-som"></p>`;
}

/* ------------------------------------------------------------------ telas */
const tela = () => $("#tela");
function mostrarApoios(sim) { $("#apoios").hidden = !sim; }

function telaHoje() {
  mostrarApoios(false);
  const n = diaAtual(), d = DIAS[n], st = estado.dias?.[n] || {}, rev = vencidos();
  const itens = itensDoDia(n).length, pos = st.pos || 0;
  const repetindo = tudoFeito();
  let h = `<h2>Hoje</h2><p class="sub">Dia ${n} · ${esc(d.titulo)}</p>`;
  if (repetindo) h += `<div class="caixa ambar">O Dia ${n} está feito. O Dia ${n + 1} ainda não foi produzido: fica para depois de você aprovar a voz, o dialeto e o professor. Enquanto isso dá para revisar, repetir a aula e conversar de novo.</div>`;
  h += `<div class="passo${rev.length ? "" : " feito"}"><div class="n">1</div><div class="meio"><b>Revisar</b><span>${rev.length ? `${Math.min(rev.length, REVISAO_POR_VEZ)} frase${Math.min(rev.length, REVISAO_POR_VEZ) > 1 ? "s" : ""} que você errou ou achou difícil · uns 5 min` : "Nada para revisar agora."}</span></div>
      ${rev.length ? `<button class="primario" data-ir="#revisar">Revisar</button>` : ""}</div>`;
  h += `<div class="passo${st.ouvir ? " feito" : ""}"><div class="n">2</div><div class="meio"><b>Ouvir e repetir as frases novas</b><span>${d.palavras.length} palavras, ${d.frases.length} frases e um diálogo · uns 8 min</span></div>
      <button class="${st.ouvir ? "" : "primario"}" data-ir="#aula">${st.ouvir ? "Repetir" : pos ? "Continuar" : "Começar"}</button></div>`;
  h += `<div class="passo${st.conversa ? " feito" : ""}"><div class="n">3</div><div class="meio"><b>Conversar com o professor</b><span>Cena: ${esc(d.dialogo_titulo)} · até 10 min, por voz</span></div>
      <button class="${st.ouvir && !st.conversa ? "primario" : ""}" data-ir="#conversa">Conversar</button></div>`;
  if (st.ouvir && !st.conversa && !diaFeito(n)) h += `<p class="nota"><a href="#" data-acao="fechar-dia">Fechar o Dia ${n} sem conversar</a></p>`;
  if (diaFeito(n) && !repetindo) h += `<p class="nota">Dia ${n} feito.</p>`;
  tela().innerHTML = h;
}

/* --- passo 1: revisar --- */
let fila = [], revelado = false;
function telaRevisar() {
  mostrarApoios(true);
  if (!fila.length) fila = vencidos().slice(0, REVISAO_POR_VEZ).map(id => ({ id, voltas: 0 }));
  desenharRevisao();
}
function desenharRevisao() {
  const cat = catalogo();
  while (fila.length && !cat[fila[0].id]) fila.shift();
  if (!fila.length) { tela().innerHTML = `<a class="voltar" href="#hoje">‹ Hoje</a><h2>Revisão feita</h2><p class="sub">Não sobrou nada para agora.</p><div class="botoes"><button class="primario" data-ir="#hoje">Voltar para Hoje</button></div>`; return; }
  const x = cat[fila[0].id];
  let h = `<a class="voltar" href="#hoje">‹ Hoje</a><p class="conta">Faltam ${fila.length}</p>`;
  if (!revelado) {
    h += `<div class="frase"><div class="pt" style="font-size:22px;color:var(--texto);margin:0">${esc(x.pt)}</div>${x.erro ? `<div class="obs duv"><b>Você errou aqui:</b> ${esc(x.erro)}</div>` : ""}</div>
      <p class="nota">Diga em voz alta, em árabe. Depois confira.</p><div class="botoes"><button class="primario" data-acao="revelar">Mostrar e ouvir</button></div>`;
  } else {
    h += cartao(x) + botoesDeSom(x) + `<div class="botoes fim"><button data-acao="nota" data-nota="errei">Errei</button><button data-acao="nota" data-nota="dificil">Difícil</button><button class="primario" data-acao="nota" data-nota="sabia">Sabia</button></div>`;
  }
  tela().innerHTML = h;
}

/* --- passo 2: ouvir e repetir --- */
let dificeis = new Set(), papel = null;
function telaAula() {
  mostrarApoios(true);
  const n = diaAtual(), d = DIAS[n], lista = itensDoDia(n);
  let pos = Math.min(estado.dias?.[n]?.pos || 0, lista.length);
  if (estado.dias?.[n]?.ouvir && pos >= lista.length && !telaAula.repetindo) { pos = 0; telaAula.repetindo = true; anotar("dias", n, { pos: 0 }); }
  if (pos < lista.length) {
    const x = lista[pos];
    tela().innerHTML = `<a class="voltar" href="#hoje">‹ Hoje</a><p class="conta">${x.tipo === "palavra" ? "Palavra" : "Frase"} · ${pos + 1} de ${lista.length}</p>
      ${cartao(x)}${botoesDeSom(x)}
      <p class="nota">Ouça, repita em voz alta, grave e compare.</p>
      <div class="botoes fim"><button data-acao="aula-volta" ${pos ? "" : "disabled"}>‹ Anterior</button>
        <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="dificil" ${dificeis.has(x.id) ? "checked" : ""}> Achei difícil</label>
        <button class="primario" data-acao="aula-segue">Próxima ›</button></div>`;
    tocar(x.audio);
    return;
  }
  /* o diálogo */
  let h = `<a class="voltar" href="#hoje">‹ Hoje</a><h2>Diálogo: ${esc(d.dialogo_titulo)}</h2><p class="sub">${esc(d.cena)}</p>
    <div class="botoes"><button class="primario" data-acao="dialogo-tudo">▶ Ouvir tudo</button><button data-acao="dialogo-papel">Fazer o meu papel</button></div><div id="falas">`;
  d.falas.forEach((f, i) => {
    h += `<div class="fala${f.quem === d.eu ? " eu" : ""}" data-fala="${i}"><div class="quem">${f.quem === d.eu ? "Você" : esc(apoiosDeNome(f.quem))}</div>
      <div class="ar" lang="ar">${esc(f.ar)}</div>${linhasDeApoio(f)}
      <div class="botoes"><button data-acao="ouvir" data-arq="${esc(f.audio)}">▶</button><button data-acao="ouvir" data-lento="1" data-arq="${esc(f.audio)}">▶ Lento</button></div></div>`;
  });
  h += `</div><div id="papel"></div><div class="botoes fim"><button data-acao="aula-volta">‹ Frases</button><button class="primario" data-acao="aula-fim">Terminar a aula</button></div>`;
  tela().innerHTML = h;
}
const apoiosDeNome = ar => ({ "سامي": "Sāmi" }[ar] || ar);
async function ouvirTudo() {
  const d = DIAS[diaAtual()]; const minha = ++ouvirTudo.vez;
  for (let i = 0; i < d.falas.length; i++) {
    if (minha !== ouvirTudo.vez || location.hash !== "#aula") return;
    marcarFala(i); await tocar(d.falas[i].audio); await new Promise(r => setTimeout(r, 350));
  }
  marcarFala(-1);
}
ouvirTudo.vez = 0;
function marcarFala(i) { $$("#falas .fala").forEach((el, k) => { el.classList.toggle("agora", k === i); if (k === i) el.scrollIntoView({ block: "nearest", behavior: "smooth" }); }); }
async function passoDoPapel() {                             // o app faz o outro; nas suas falas ele espera você
  const d = DIAS[diaAtual()];
  while (papel !== null && papel < d.falas.length && d.falas[papel].quem !== d.eu) {
    marcarFala(papel); const i = papel; await tocar(d.falas[i].audio);
    if (papel !== i) return; papel++;
  }
  if (papel === null) return;
  if (papel >= d.falas.length) { papel = null; marcarFala(-1); $$("#falas .fala").forEach(el => el.classList.remove("escondida")); $("#papel").innerHTML = `<p class="nota">Fim do diálogo.</p>`; return; }
  marcarFala(papel);
  $("#papel").innerHTML = `<div class="caixa"><b>Sua vez.</b> Diga a sua fala em voz alta (${esc(d.falas[papel].pt)}).
    <div class="botoes"><button data-acao="papel-mostrar">Mostrar a fala</button><button data-acao="papel-ouvir">▶ Ouvir</button><button class="primario" data-acao="papel-segue">Continuar ›</button></div></div>`;
}

/* --- passo 3: conversar --- */
let prof = null, conversa = null;
const ESTADOS = { ligando: "Ligando para o professor…", professor: "<b>O professor está falando.</b>", sua_vez: "<b>Sua vez.</b> Toque no botão, fale e toque de novo quando terminar.",
  ouvindo: "<b>Ouvindo você…</b>", pensando: "O professor está pensando…", fim: "Conversa encerrada." };
function telaConversa() {
  mostrarApoios(true);
  const n = diaAtual(), d = DIAS[n];
  if (conversa?.viva) return;
  const livres = estado.prefs?.conversa?.livres === true;
  tela().innerHTML = `<a class="voltar" href="#hoje">‹ Hoje</a><h2>Conversar</h2><p class="sub">${esc(d.cena)}</p>
    <div class="linha-modo"><label><input type="radio" name="modo" value="toque" ${livres ? "" : "checked"}> Toque para falar (ele espera você terminar)</label>
      <label><input type="radio" name="modo" value="livres" ${livres ? "checked" : ""}> Mãos livres</label></div>
    <div class="botoes"><button class="primario" data-acao="conversa-comeca" id="b-comeca">Começar a conversa</button><button data-acao="conversa-fim" id="b-fim" hidden>Encerrar</button></div>
    <button id="falar" data-acao="falar" hidden>Falar</button>
    <p class="estado" id="estado"></p>
    <div class="chips" id="socorro" hidden>${INDICE.socorro.map(x => `<button data-acao="ouvir" data-arq="${esc(x.audio)}" title="${esc(x.latim)}">${esc(x.pt)} · <span lang="ar">${esc(x.ar)}</span></button>`).join("")}</div>
    <div id="conversa-texto"></div><div id="conversa-resumo"></div>
    <p class="nota">A conversa precisa de internet e usa o limite grátis do Gemini. O texto do que foi dito aparece aqui.</p>`;
}
function bolha(quem, id) {
  let el = $(`#conversa-texto [data-b="${id}"]`);
  if (!el) { el = document.createElement("div"); el.className = "fala " + quem; el.dataset.b = id; $("#conversa-texto").append(el); }
  return el;
}
async function comecarConversa() {
  const n = diaAtual(), d = DIAS[n];
  const livres = $('input[name="modo"]:checked')?.value === "livres";
  anotar("prefs", "conversa", { livres });
  conversa = { viva: true, inicio: Date.now(), erros: [], tokens: 0, turno: 0, livres, falando: false, modelo: "" };
  $("#b-comeca").hidden = true; $("#b-fim").hidden = false; $("#conversa-resumo").innerHTML = ""; $("#conversa-texto").innerHTML = "";
  $$('input[name="modo"]').forEach(el => el.disabled = true);
  const conhecidas = INDICE.dias.filter(k => k <= n).flatMap(itensDoDia);
  prof = criarProfessor({
    pedirToken: async modelo => { const { data, error } = await sb.rpc("arabe_token", { p_modelo: modelo }); if (error) throw error; return data; },
    aoEvento: eventoDoProfessor,
  });
  const ok = await prof.iniciar({ instrucoes: instrucoesDoProfessor({ dia: d, conhecidas, socorro: INDICE.socorro }), maosLivres: livres });
  if (!ok) { conversa.viva = false; fimDaConversa(false); return; }
  $("#socorro").hidden = false;
  if (!livres) { $("#falar").hidden = false; $("#falar").disabled = true; }
}
function eventoDoProfessor(e) {
  if (!conversa) return;
  const est = $("#estado"); if (!est) return;
  if (e.tipo === "estado") {
    if (e.estado === "fim") { if (conversa.viva) { conversa.viva = false; fimDaConversa(true); } return; }
    est.innerHTML = e.estado === "ouvindo" && conversa.livres ? "<b>Pode falar.</b> Ele espera você terminar." : ESTADOS[e.estado] || "";
    const b = $("#falar");
    if (b && !conversa.livres) { b.disabled = e.estado === "ligando" || e.estado === "pensando"; b.classList.toggle("ligado", e.estado === "ouvindo"); b.textContent = e.estado === "ouvindo" ? "Terminei de falar" : e.estado === "professor" ? "Falar (interrompe o professor)" : "Falar"; conversa.falando = e.estado === "ouvindo"; }
  } else if (e.tipo === "professor") {
    const el = bolha("prof", "p" + conversa.turno);
    el.dataset.texto = e.texto;
    el.innerHTML = `<div class="quem">Professor</div>${falaProf(e.texto)}`;
    if (e.completo) { const id = "p" + conversa.turno; conversa.turno++; porApoios(e.texto, el, id); }
    el.scrollIntoView({ block: "nearest" });
  } else if (e.tipo === "aluno") {
    const el = bolha("aluno", "a" + conversa.turno);
    el.innerHTML = `<div class="quem">Você (o que o sistema ouviu)</div><div dir="auto">${esc(e.texto)}</div>`;
  } else if (e.tipo === "erro_anotado") { if (e.erro?.frase_certa) conversa.erros.push(e.erro); }
  else if (e.tipo === "uso") conversa.tokens = e.tokens;
  else if (e.tipo === "modelo") conversa.modelo = e.modelo;
  else if (e.tipo === "aviso") est.innerHTML = esc(e.mensagem);
  else if (e.tipo === "caiu") { $("#conversa-resumo").innerHTML = `<div class="caixa ambar">A ligação com o professor caiu${e.motivo ? " (" + esc(e.motivo.slice(0, 140)) + ")" : ""}. Dá para começar outra conversa.</div>`; }
  else if (e.tipo === "falha") {
    const msg = e.codigo === "limite"
      ? "O limite grátis de hoje para a conversa por voz acabou. Ele volta de madrugada (por volta das 5h de Brasília). Nada foi cobrado. A revisão e a aula continuam funcionando normalmente."
      : e.mensagem;
    $("#conversa-resumo").innerHTML = `<div class="caixa ${e.codigo === "limite" ? "ambar" : "vermelha"}">${esc(msg)}</div>`;
  }
}
async function fimDaConversa(houve) {
  $("#b-comeca").hidden = false; $("#b-comeca").textContent = "Começar outra conversa"; $("#b-fim").hidden = true; $("#falar").hidden = true; $("#socorro").hidden = true;
  $$('input[name="modo"]').forEach(el => el.disabled = false);
  if (!houve || !conversa) { $("#estado").textContent = ""; return; }
  const n = diaAtual(), minutos = (Date.now() - conversa.inicio) / 60000;
  if (conversa.turno < 2 && minutos < 0.5) return;            // não chegou a ser uma conversa
  const idc = "c" + Date.now();
  const erros = [], semApoio = [], vistos = new Set();
  for (const e of conversa.erros.slice(0, 12)) {
    const chave = palavrasAr(e.frase_certa).join(" ");
    if (!chave || vistos.has(chave)) continue;
    vistos.add(chave);
    const daAula = Object.values(catalogo()).find(x => x.audio && palavrasAr(x.ar).join(" ") === chave);
    if (daAula) { anotar("itens", daAula.id, { i: 0, v: hoje() }); erros.push({ ...daAula, erro: e.o_que_errou || "" }); continue; }
    const ap = apoiosLocais(e.frase_certa) || {};
    const id = "x-" + chave.replace(/ /g, "_").slice(0, 60);
    const item = { ar: e.frase_certa, pt: e.significado || ap.pt || "", fon: ap.fon || "", erro: e.o_que_errou || "", origem: idc };
    anotar("extras", id, item); anotar("itens", id, { i: 0, v: hoje(), n: 0 });
    erros.push({ id, ...item });
    if (!item.fon) semApoio.push(id);
  }
  anotar("conversas", idc, { dia: n, quando: new Date().toISOString(), minutos: +minutos.toFixed(1), tokens: conversa.tokens, modelo: conversa.modelo, erros: erros.length });
  anotar("dias", n, { conversa: true, ...(estado.dias?.[n]?.ouvir ? { feito: true } : {}) });
  const resumo = document.createElement("div");
  $("#conversa-resumo").append(resumo);
  const tokens = conversa.tokens;
  const desenhar = () => {
    let h = `<h2 style="margin-top:22px">O que você errou</h2>`;
    h += erros.length ? `<p class="sub">Já está na revisão de hoje.</p>` + erros.map(x => cartao({ ...x, ...(x.fon && !x.latim ? apoiosDeFon(x.fon) : {}) }, { pequena: true })).join("")
                      : `<p class="sub">O professor não anotou nenhuma correção nesta conversa.</p>`;
    h += `<p class="nota">Durou ${minutos.toFixed(1).replace(".", ",")} min${tokens ? ` e gastou ${tokens.toLocaleString("pt-BR")} tokens do limite grátis` : ""}.</p>
      <div class="botoes"><button class="primario" data-ir="#hoje">Voltar para Hoje</button></div>`;
    resumo.innerHTML = h;
  };
  desenhar();
  $("#estado").textContent = "Conversa encerrada.";
  sincronizar();
  for (const id of semApoio) {                                  // a pronúncia do que não é da aula chega depois, se chegar
    const x = erros.find(e => e.id === id), ap = await apoiosDaFrase(x.ar);
    if (ap.fon) { x.fon = ap.fon; anotar("extras", id, { fon: ap.fon }); if (resumo.isConnected) desenhar(); }
  }
}

/* --- os apoios de uma fala que não está na aula (o que o professor disse) --- */
let dicionario = null;
function montarDicionario() {
  const frases = new Map(), palavras = new Map();
  const limpo = s => s.replace(/[?!.,;:…]/g, "");
  for (const x of Object.values(catalogo()).flatMap(x => [x, x.fem].filter(Boolean)).concat(INDICE.dias.flatMap(n => DIAS[n].falas))) {
    if (!x.fon) continue;
    const chave = palavrasAr(x.ar).join(" ");
    if (!frases.has(chave)) frases.set(chave, x);              // sem as vogais, homem e mulher se escrevem igual: vale a de homem
    const a = palavrasAr(x.ar), f = limpo(x.fon).split(/\s+/).filter(Boolean);
    if (a.length === f.length) a.forEach((p, i) => { if (!palavras.has(p)) palavras.set(p, f[i]); });
  }
  dicionario = { frases, palavras };
}
function apoiosLocais(ar) {
  if (!dicionario) montarDicionario();
  const toda = dicionario.frases.get(palavrasAr(ar).join(" "));
  if (toda) return { fon: toda.fon, pt: toda.pt };
  const partes = ar.split(/(?<=[.!?؟،,])\s*/).filter(p => TEM_ARABE.test(p));
  const fons = [], pts = [];
  for (const p of partes) {
    const chave = palavrasAr(p).join(" "), inteira = dicionario.frases.get(chave);
    const pontuacao = (p.match(/[.!?؟،,]\s*$/) || [""])[0].trim().replace("؟", "?").replace("،", ",");
    if (inteira) { fons.push(inteira.fon.replace(/[?!.,]+$/, "") + pontuacao); pts.push(inteira.pt); continue; }
    const ws = palavrasAr(p).map(w => dicionario.palavras.get(w));
    if (ws.some(w => !w)) return null;
    fons.push(ws.join(" ") + pontuacao); pts.push(null);
  }
  return fons.length ? { fon: fons.join(" "), pt: pts.every(Boolean) ? pts.join(" ") : "" } : null;
}
const ESQUEMA = `Transcreva árabe PALESTINO URBANO falado (Jerusalém) neste esquema fonêmico, como se fala, não como no árabe formal:
consoantes ʔ b t j ḥ x d r z s š ṣ ḍ ṭ ẓ ʕ ġ f k l m n h w y; use Q (maiúsculo) para o ق falado como hamza e q só quando se fala q;
vogais curtas a i u e o, longas ā ī ū ē ō; a vogal final do ة é E maiúsculo (ou A depois de ḥ ʕ x ġ r e enfáticas);
artigo "il-" com hífen, assimilado antes de letra solar (is-salāmE); "w-" e "b-" com hífen; pontuação só ? ! . ,
Exemplos: كيف حالَك؟ = kīf ḥālak? | أنا منيح، الحمد لله. = ʔana mnīḥ, il-ḥamdilla. | مع السلامة = maʕ is-salāmE | شو اسمَك؟ = šu ʔismak? | قهوة = QahwE
Responda só JSON: uma lista, na mesma ordem, de {"fon": "...", "pt": "tradução curta em português"}.`;
async function apoiosDaFrase(ar) {
  if (!TEM_ARABE.test(ar)) return {};
  const local = apoiosLocais(ar);
  if (local?.fon && local.pt) return local;
  if (!navigator.onLine || !sessaoOk) return local || {};
  const limite = ms => new Promise(r => setTimeout(() => r({ data: null }), ms));
  for (const modelo of ["gemini-3.8-flash", "gemini-3.5-flash-lite"]) {
    try {
      const { data } = await Promise.race([limite(12000), sb.rpc("arabe_texto", { p_modelo: modelo, p_corpo: { contents: [{ parts: [{ text: ESQUEMA + "\n\nFrases:\n1. " + ar }] }], generationConfig: { responseMimeType: "application/json", temperature: 0 } } })]);
      if (!data?.texto) continue;
      const r = JSON.parse(data.texto)[0];
      const fon = local?.fon || r.fon;
      fonemas(fon.replace(/[?!.,\s-]/g, ""));                    // só aceita o que está no esquema…
      if (!local?.fon && confereEsqueleto(ar, fon)) return { pt: r.pt };     // …e que bate com o árabe escrito
      return { fon, pt: r.pt };
    } catch { /* tenta o próximo; sem apoio é melhor que apoio inventado */ }
  }
  return local || {};
}
async function porApoios(texto, el, id) {
  if (!TEM_ARABE.test(texto)) return;
  const por = ap => {
    if (!el.isConnected) return;
    const x = { ...(ap.fon ? apoiosDeFon(ap.fon) : {}), pt: ap.pt };
    el.dataset.apoios = JSON.stringify(x);
    el.innerHTML = `<div class="quem">Professor</div>${falaProf(texto)}${linhasDeApoio(x)}`;
  };
  const local = apoiosLocais(texto);                       // o que já está na aula aparece na hora
  if (local) por(local);
  if (!local?.fon || !local.pt) por(await apoiosDaFrase(texto));   // o resto vem depois, se o Gemini de texto responder
}

/* --- as outras duas telas --- */
function telaTemas() {
  mostrarApoios(false);
  const atual = diaAtual();
  tela().innerHTML = `<a class="voltar" href="#hoje">‹ Hoje</a><h2>Os 30 dias</h2><p class="sub">Só o Dia 1 está produzido. Os outros ficam para depois de você aprovar a voz, o dialeto e o professor.</p>
    <ol class="lista-temas">${INDICE.temas.map((t, i) => `<li class="${diaFeito(i + 1) ? "feito" : i + 1 === atual ? "agora" : ""}"><b>${i + 1}</b><span>${esc(t)} ${INDICE.dias.includes(i + 1) ? "" : "<small>· a produzir</small>"}</span></li>`).join("")}</ol>`;
}
function telaLer() {
  mostrarApoios(false);
  const linhas = [["ḥ", "ח", "h forte, soprado da garganta. O ח de quem fala hebraico com sotaque árabe."], ["kh", "ח׳", "o ch de \"Bach\"; o כ sem dagesh do hebraico."],
    ["ʿ", "ע", "o ע de verdade, apertado na garganta."], ["gh", "ע׳", "o r de \"carro\" no Rio; o ר do hebraico israelense."], ["’", "א / ק", "paradinha na garganta (como em \"uh-oh\"). Na cidade o ק também vira isso."],
    ["ch", "שׁ", "como em \"chá\"."], ["j", "ג׳", "como em \"já\"."], ["r", "ר", "sempre o r de \"caro\", com a ponta da língua."], ["h", "ה", "aspirado, como em inglês \"house\". Nunca é mudo."],
    ["s / ss", "ס", "sempre s de \"sapo\" (por isso \"ss\" entre vogais)."], ["ṣ ṭ ḍ ẓ", "צ ט צ׳ ט׳", "s, t, d, z \"cheios\", com a boca mais fechada e a vogal ao lado mais escura."],
    ["aa ii uu ee oo", "ַא ִי וּ ֵי וֹ", "vogal longa: segure o dobro do tempo."], ["e", "ֵ", "sempre ê fechado."], ["MAIÚSCULAS", "", "a sílaba forte da palavra."]];
  tela().innerHTML = `<a class="voltar" href="#hoje">‹ Hoje</a><h2>Como ler</h2>
    <p class="sub">As letras latinas e o hebraico saem sempre da mesma regra. O hebraico segue a convenção usada em Israel para ensinar árabe falado (a da Madrasa): nikud em tudo, בּ e כּ sempre com dagesh, vogal longa com א י ו, letra dobrada com dagesh, artigo colado na palavra.</p>
    <table class="ler">${linhas.map(l => `<tr><td>${esc(l[0])}</td><td class="h" lang="he">${esc(l[1])}</td><td>${esc(l[2])}</td></tr>`).join("")}</table>
    <p class="nota">Dialeto: palestino da cidade (Jerusalém). Quando a palavra muda muito no libanês ou no sírio, a frase traz uma nota.</p>`;
}

/* ------------------------------------------------------------------ navegação e cliques */
const ROTAS = { "#hoje": telaHoje, "#revisar": telaRevisar, "#aula": telaAula, "#conversa": telaConversa, "#temas": telaTemas, "#ler": telaLer };
function navegar() {
  som.pause(); ouvirTudo.vez++; papel = null;
  if (location.hash !== "#conversa" && conversa?.viva) { prof?.encerrar(); }
  if (location.hash !== "#revisar") { fila = []; revelado = false; }
  if (location.hash !== "#aula") telaAula.repetindo = false;
  (ROTAS[location.hash] || telaHoje)();
  window.scrollTo(0, 0);
}
function redesenharApoios() {
  if (location.hash === "#conversa") { $$("#conversa-texto .fala.prof").forEach(el => { if (el.dataset.apoios) el.innerHTML = `<div class="quem">Professor</div>${falaProf(el.dataset.texto || "")}${linhasDeApoio(JSON.parse(el.dataset.apoios))}`; }); return; }
  if (location.hash === "#revisar") desenharRevisao(); else if (location.hash === "#aula") { const s = som.src; telaAula(); som.pause(); som.src = s; }
}

document.addEventListener("change", e => {
  if (e.target.dataset.apoio) { anotar("prefs", "apoios", { [e.target.dataset.apoio]: e.target.checked }); redesenharApoios(); }
  if (e.target.id === "dificil") { const x = itensDoDia(diaAtual())[estado.dias?.[diaAtual()]?.pos || 0]; e.target.checked ? dificeis.add(x.id) : dificeis.delete(x.id); }
});
document.addEventListener("click", async e => {
  const ir = e.target.closest("[data-ir]"); if (ir) { location.hash = ir.dataset.ir; return; }
  const b = e.target.closest("[data-acao]"); if (!b) return;
  const a = b.dataset.acao, n = diaAtual();
  if (a === "ouvir") { ouvirTudo.vez++; tocar(b.dataset.arq, !!b.dataset.lento); }
  else if (a === "gravar") {
    const erro = $("#erro-som");
    if (!gravando) {
      try { som.pause(); gravando = await gravarVoz(); b.textContent = "■ Parar"; b.classList.add("ligado"); if (erro) erro.textContent = ""; }
      catch { if (erro) erro.textContent = "O navegador não liberou o microfone. Libere o microfone para este app."; }
    } else {
      minhaVoz = await gravando.parar(); gravando = null; b.textContent = "● Gravar de novo"; b.classList.remove("ligado");
      $("#b-minha").hidden = false; $("#b-comparar").hidden = false; tocar(minhaVoz);
    }
  }
  else if (a === "minha") tocar(minhaVoz);
  else if (a === "comparar") { await tocar(b.dataset.arq); await new Promise(r => setTimeout(r, 250)); tocar(minhaVoz); }
  else if (a === "revelar") { revelado = true; desenharRevisao(); const x = catalogo()[fila[0].id]; if (x.audio) tocar(x.audio); }
  else if (a === "nota") {
    const atual = fila.shift(); agendar(atual.id, b.dataset.nota);
    if (b.dataset.nota === "errei" && atual.voltas < 2) fila.push({ id: atual.id, voltas: atual.voltas + 1 });
    revelado = false; minhaVoz = null; desenharRevisao();
  }
  else if (a === "aula-segue" || a === "aula-volta") {
    const pos = estado.dias?.[n]?.pos || 0;
    anotar("dias", n, { pos: Math.max(0, pos + (a === "aula-segue" ? 1 : -1)) }); minhaVoz = null; telaAula(); window.scrollTo(0, 0);
  }
  else if (a === "dialogo-tudo") { papel = null; $("#papel").innerHTML = ""; $$("#falas .fala").forEach(el => el.classList.remove("escondida")); ouvirTudo(); }
  else if (a === "dialogo-papel") { ouvirTudo.vez++; papel = 0; $$("#falas .fala.eu").forEach(el => el.classList.add("escondida")); passoDoPapel(); }
  else if (a === "papel-mostrar") $(`#falas [data-fala="${papel}"]`)?.classList.remove("escondida");
  else if (a === "papel-ouvir") tocar(DIAS[n].falas[papel].audio);
  else if (a === "papel-segue") { $(`#falas [data-fala="${papel}"]`)?.classList.remove("escondida"); papel++; $("#papel").innerHTML = ""; passoDoPapel(); }
  else if (a === "aula-fim") {
    for (const x of itensDoDia(n)) { const tem = estado.itens[x.id]; if (dificeis.has(x.id)) anotar("itens", x.id, { i: 0, v: hoje(), n: tem?.n || 0 }); else if (!tem) anotar("itens", x.id, { i: 1, v: maisDias(1), n: 0 }); }
    dificeis.clear();
    anotar("dias", n, { ouvir: true, ...(estado.dias?.[n]?.conversa ? { feito: true } : {}) });
    location.hash = "#hoje";
  }
  else if (a === "fechar-dia") { e.preventDefault(); anotar("dias", n, { feito: true }); telaHoje(); }
  else if (a === "conversa-comeca") comecarConversa();
  else if (a === "conversa-fim") prof?.encerrar();
  else if (a === "falar") { conversa.falando ? prof.terminarFala() : prof.comecarFala(); }
});
window.addEventListener("hashchange", navegar);
window.addEventListener("online", sincronizar);
window.addEventListener("offline", () => mostrarAviso());
document.addEventListener("visibilitychange", () => { if (!document.hidden) puxar(); });

/* ------------------------------------------------------------------ entrada */
async function puxar() {
  if (!sb || !sessaoOk || !navigator.onLine) return;
  try {
    const { data, error } = await sb.rpc("arabe_ler");
    if (error) throw error;
    const antes = JSON.stringify(estado);
    estado = juntar(data, estado); localStorage.setItem(CHAVE, JSON.stringify(estado));
    if (pendente) sincronizar();
    if (JSON.stringify(estado) !== antes && ["", "#hoje", "#temas"].includes(location.hash)) navegar();
  } catch {}
}
function abrirApp() {
  $("#login").hidden = true; $("#app").hidden = false;
  $$("#apoios input").forEach(el => el.checked = apoio(el.dataset.apoio));
  navegar(); mostrarAviso();
}
async function entrar() {
  lerLocal();
  await carregarAulas();
  let sessao = null;
  try { sessao = (await sb.auth.getSession()).data.session; } catch {}
  if (sessao && navigator.onLine) {
    const { data, error } = await sb.rpc("arabe_acesso").then(r => r, () => ({ error: true }));
    if (!error && data === false) { await sb.auth.signOut(); localStorage.removeItem("arabe-dono"); sessao = null; mostrarLogin("Esta conta não tem acesso a este app."); return; }
  }
  sessaoOk = !!sessao;
  if (sessao) localStorage.setItem("arabe-dono", "1");
  if (!sessao && !(localStorage.getItem("arabe-dono") && !navigator.onLine)) { mostrarLogin(); return; }
  abrirApp();
  await puxar();
}
function mostrarLogin(msg) {
  $("#app").hidden = true; $("#login").hidden = false;
  $("#login-erro").textContent = msg || (sb ? "" : "O app não achou a configuração do banco (config.js).");
}
$("#login").addEventListener("submit", async e => {
  e.preventDefault();
  $("#login-erro").textContent = "";
  const { error } = await sb.auth.signInWithPassword({ email: $("#login-email").value.trim(), password: $("#login-senha").value });
  if (error) { $("#login-erro").textContent = "Não entrou: e-mail ou senha não conferem."; return; }
  $("#login-senha").value = "";
  entrar();
});
$("#conta").addEventListener("click", async () => {
  if (!confirm("Sair deste aparelho? O progresso continua guardado no banco.")) return;
  await sincronizar(); await sb.auth.signOut(); localStorage.removeItem("arabe-dono"); localStorage.removeItem(CHAVE); location.reload();
});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
entrar().catch(err => { mostrarLogin("O app não abriu: " + (err?.message || err)); });
