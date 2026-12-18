/* O professor feito com a voz ao vivo do Gemini (plano grátis). Só este arquivo sabe que é Gemini.
   A chave NUNCA chega aqui: pedirToken() devolve um token temporário de uso único, feito no servidor. */
import { abrirMicrofone, criarTocador } from "./captura.js";
import { FERRAMENTAS_DO_PROFESSOR } from "./professor.js";

export const MODELOS = ["gemini-live-1", "gemini-4-live"];     // o segundo entra se o primeiro estiver sem limite
const VOZ = "Orus";
const TETO_MINUTOS = 14;                                        // a sessão só de áudio do Gemini dura 15 min

const ehLimite = txt => /quota|exhaust|rate.?limit|429|exceeded/i.test(String(txt || ""));

export function ligar({ pedirToken, aoEvento }) {
  let sessao = null, mic = null, tocador = null, relogio = null, encerrado = false, maosLivres = false;
  let falaProf = "", falaAluno = "", tokens = 0, alunoFalando = false;
  const estado = e => aoEvento({ tipo: "estado", estado: e });
  const falha = (codigo, mensagem) => aoEvento({ tipo: "falha", codigo, mensagem });

  function aoReceber(m) {
    const sc = m.serverContent;
    if (m.usageMetadata?.totalTokenCount) { tokens += m.usageMetadata.totalTokenCount; aoEvento({ tipo: "uso", tokens }); }
    if (m.toolCall?.functionCalls) {
      for (const f of m.toolCall.functionCalls) if (f.name === "anotar_erro") aoEvento({ tipo: "erro_anotado", erro: f.args || {} });
      try { sessao.sendToolResponse({ functionResponses: m.toolCall.functionCalls.map(f => ({ id: f.id, name: f.name, response: { ok: true } })) }); } catch {}
    }
    if (m.goAway) { aoEvento({ tipo: "aviso", mensagem: "O tempo desta conversa está acabando." }); }
    if (!sc) return;
    if (sc.inputTranscription?.text) { falaAluno += sc.inputTranscription.text; aoEvento({ tipo: "aluno", texto: falaAluno, completo: false }); }
    if (sc.outputTranscription?.text) {
      if (falaAluno) { aoEvento({ tipo: "aluno", texto: falaAluno, completo: true }); falaAluno = ""; }
      falaProf += sc.outputTranscription.text; aoEvento({ tipo: "professor", texto: falaProf, completo: false });
    }
    if (sc.modelTurn?.parts) for (const p of sc.modelTurn.parts) if (p.inlineData?.data) { tocador.tocar(p.inlineData.data); if (!alunoFalando) estado("professor"); }
    if (sc.interrupted) tocador.parar();
    if (sc.turnComplete || sc.interrupted) {
      if (falaProf) aoEvento({ tipo: "professor", texto: falaProf, completo: true });
      falaProf = "";
    }
  }

  async function iniciar({ instrucoes, maosLivres: livres = false }) {
    maosLivres = livres; encerrado = false; tokens = 0;
    estado("ligando");
    tocador = criarTocador(tocando => { if (!encerrado && !tocando && !alunoFalando) estado(maosLivres ? "ouvindo" : "sua_vez"); });
    await tocador.acordar();
    try { mic = await abrirMicrofone(b64 => { try { sessao?.sendRealtimeInput({ audio: { data: b64, mimeType: "audio/pcm;rate=16000" } }); } catch {} }); }
    catch { falha("microfone", "O navegador não liberou o microfone. Libere o microfone para este app e tente de novo."); encerrar(); return false; }

    let GoogleGenAI;
    try { ({ GoogleGenAI } = await import("./vendor/genai.mjs")); }
    catch (e) {
      falha("rede", navigator.onLine ? "A parte do professor não carregou (" + String(e?.message || e).slice(0, 100) + "). Tente de novo."
                                     : "Sem internet: a conversa com o professor precisa de internet. A revisão e a aula funcionam sem.");
      encerrar(); return false;
    }

    const config = {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOZ } } },
      systemInstruction: instrucoes,
      inputAudioTranscription: {}, outputAudioTranscription: {},
      realtimeInputConfig: maosLivres
        ? { automaticActivityDetection: { endOfSpeechSensitivity: "END_SENSITIVITY_LOW", silenceDurationMs: 1600 } }
        : { automaticActivityDetection: { disabled: true } },
      tools: [{ functionDeclarations: FERRAMENTAS_DO_PROFESSOR.map(f => ({ name: f.nome, description: f.descricao,
        parameters: { type: "OBJECT", properties: Object.fromEntries(Object.entries(f.campos).map(([k, d]) => [k, { type: "STRING", description: d }])), required: ["frase_certa"] } })) }],
    };

    let ultimoErro = "";
    for (const modelo of MODELOS) {
      let t;
      try { t = await pedirToken(modelo); } catch (e) { ultimoErro = "rede"; continue; }
      if (t?.erro === "sem_chave") { falha("sem_chave", "A chave do Gemini não está guardada no servidor."); encerrar(); return false; }
      if (t?.erro) { ultimoErro = t.erro === "limite" ? "limite" : (t.motivo || t.erro); continue; }
      try {
        const ai = new GoogleGenAI({ apiKey: t.token, httpOptions: { apiVersion: "v1beta" } });
        let aberto = false, motivo = "";
        sessao = await ai.live.connect({ model: modelo, config, callbacks: {
          onopen: () => { aberto = true; },
          onmessage: aoReceber,
          onerror: e => { motivo = e?.message || String(e); },
          onclose: e => {
            const porque = (e?.reason || "") + " " + motivo;
            if (encerrado) return;
            if (ehLimite(porque)) falha("limite", "");
            else if (aberto) aoEvento({ tipo: "caiu", motivo: porque.trim() });
            encerrar(true);
          },
        } });
        aoEvento({ tipo: "modelo", modelo, sessoesHoje: t.sessoes_hoje });
        break;
      } catch (e) { sessao = null; ultimoErro = ehLimite(e?.message) ? "limite" : (e?.message || "rede"); }
    }
    if (!sessao) {
      if (ultimoErro === "limite") falha("limite", "");
      else falha("rede", "Não consegui ligar para o professor agora" + (ultimoErro && ultimoErro !== "rede" ? ` (${String(ultimoErro).slice(0, 120)})` : "") + ". Tente de novo em instantes.");
      encerrar(); return false;
    }
    if (maosLivres) mic.ligar(true);
    sessao.sendClientContent({ turns: [{ role: "user", parts: [{ text: "(O aluno chegou e está pronto. Comece a cena com a sua primeira fala, curta, em árabe palestino.)" }] }], turnComplete: true });
    relogio = setTimeout(() => { aoEvento({ tipo: "aviso", mensagem: `Chegou em ${TETO_MINUTOS} minutos, o máximo de uma conversa.` }); encerrar(true); }, TETO_MINUTOS * 60e3);
    estado("pensando");
    return true;
  }

  function comecarFala() {
    if (!sessao || maosLivres || alunoFalando) return;
    tocador.parar(); alunoFalando = true; falaAluno = "";
    try { sessao.sendRealtimeInput({ activityStart: {} }); } catch {}
    mic.ligar(true); estado("ouvindo");
  }
  function terminarFala() {
    if (!sessao || maosLivres || !alunoFalando) return;
    mic.ligar(false); alunoFalando = false;
    try { sessao.sendRealtimeInput({ activityEnd: {} }); } catch {}
    estado("pensando");
  }
  function encerrar(avisar = false) {
    const jaEstava = encerrado;
    encerrado = true; clearTimeout(relogio);
    try { sessao?.close(); } catch {}
    sessao = null;
    mic?.fechar(); mic = null;
    tocador?.fechar(); tocador = null;
    if (!jaEstava || avisar) estado("fim");
  }
  return { iniciar, comecarFala, terminarFala, encerrar, nivelDoMicrofone: () => mic?.nivel() ?? 0 };
}
