/* Som do aparelho: microfone em pedaços (para o professor), tocador do que o professor fala, e gravador da
   própria voz (para comparar com o áudio da aula). Nada aqui sabe de Gemini. */

const PROCESSADOR = `
class Pedacos extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.n = 0; }
  process(entradas) {
    const canal = entradas[0] && entradas[0][0];
    if (canal) { this.buf.push(new Float32Array(canal)); this.n += canal.length;
      if (this.n >= sampleRate / 10) { const tudo = new Float32Array(this.n); let o = 0; for (const b of this.buf) { tudo.set(b, o); o += b.length; }
        this.port.postMessage(tudo, [tudo.buffer]); this.buf = []; this.n = 0; } }
    return true;
  }
}
registerProcessor("pedacos", Pedacos);`;

function base64DeInt16(pcm) {
  const bytes = new Uint8Array(pcm.buffer);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/* Microfone → pedaços de 0,1 s em PCM 16 bits, 16 kHz, base64. aoPedaco só é chamado enquanto ligado(true). */
export async function abrirMicrofone(aoPedaco) {
  const fluxo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([PROCESSADOR], { type: "application/javascript" })));
  const fonte = ctx.createMediaStreamSource(fluxo);
  const no = new AudioWorkletNode(ctx, "pedacos");
  let ligado = false, nivel = 0;
  const passo = ctx.sampleRate / 16000;
  no.port.onmessage = ev => {
    const f = ev.data;
    let pico = 0;
    const n = Math.floor(f.length / passo), pcm = new Int16Array(n);
    for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, f[Math.floor(i * passo)])); pcm[i] = v * 32767; if (Math.abs(v) > pico) pico = Math.abs(v); }
    nivel = pico;
    if (ligado) aoPedaco(base64DeInt16(pcm));
  };
  fonte.connect(no);
  if (ctx.state === "suspended") await ctx.resume();
  return {
    ligar(sim) { ligado = sim; },
    nivel: () => nivel,
    fechar() { ligado = false; try { no.disconnect(); fonte.disconnect(); } catch {} fluxo.getTracks().forEach(t => t.stop()); ctx.close().catch(() => {}); },
  };
}

/* Toca, em fila, o PCM 16 bits 24 kHz que chega em base64. */
export function criarTocador(aoMudar = () => {}) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
  let fim = 0, vivos = new Set(), tocando = false;
  const avisar = () => { const agora = vivos.size > 0; if (agora !== tocando) { tocando = agora; aoMudar(tocando); } };
  return {
    async acordar() { if (ctx.state === "suspended") await ctx.resume(); },
    tocar(b64) {
      const bin = atob(b64), n = bin.length >> 1, buf = ctx.createBuffer(1, n, 24000), canal = buf.getChannelData(0);
      for (let i = 0; i < n; i++) { let v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8); if (v >= 32768) v -= 65536; canal[i] = v / 32768; }
      const src = ctx.createBufferSource();
      src.buffer = buf; src.connect(ctx.destination);
      fim = Math.max(fim, ctx.currentTime + 0.03);
      src.start(fim); fim += buf.duration;
      vivos.add(src); avisar();
      src.onended = () => { vivos.delete(src); avisar(); };
    },
    parar() { for (const s of vivos) { try { s.stop(); } catch {} } vivos.clear(); fim = 0; avisar(); },
    tocando: () => tocando,
    fechar() { this.parar(); ctx.close().catch(() => {}); },
  };
}

/* Grava a voz do aluno e devolve um endereço para tocar. */
export async function gravarVoz() {
  const fluxo = await navigator.mediaDevices.getUserMedia({ audio: true });
  const tipo = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
  const gravador = new MediaRecorder(fluxo, tipo ? { mimeType: tipo } : undefined);
  const partes = [];
  gravador.ondataavailable = e => { if (e.data.size) partes.push(e.data); };
  gravador.start();
  return {
    parar: () => new Promise(resolve => {
      gravador.onstop = () => { fluxo.getTracks().forEach(t => t.stop()); resolve(URL.createObjectURL(new Blob(partes, { type: gravador.mimeType }))); };
      gravador.stop();
    }),
  };
}
