/* UMA fonte para a pronúncia. Cada frase é escrita uma vez em transcrição fonêmica ("fon") e daqui saem, por regra,
   a pronúncia em letras latinas para brasileiro e a pronúncia em hebraico com nikud completo. Ninguém escreve as
   duas à mão: é isso que garante a mesma convenção em tudo. O app (navegador) e as ferramentas (node) usam ESTE arquivo.

   "fon": consoantes ʔ b t j ḥ x d r z s š ṣ ḍ ṭ ẓ ʕ ġ f q k l m n h w y (p v g em palavra estrangeira);
   vogais curtas a i u e o, longas ā ī ū ē ō; A / E no fim da palavra = a vogal do ة (tā marbūṭa);
   hífen liga artigo e partícula (il-, w-, b-). Convenção do hebraico: CONVENCAO.md. */

const CONSOANTES = "ʔQbtjḥxdrzsšṣḍṭẓʕġfqklmnhwypvg";   // Q = ق falado como hamza (cidade)
const LONGAS = { "ā": "a", "ī": "i", "ū": "u", "ē": "e", "ō": "o" };
const CURTAS = "aiueo";

export function fonemas(palavra) {
  const saida = [];
  for (const ch of Array.from(palavra.normalize("NFC"))) {
    if (CONSOANTES.includes(ch)) saida.push({ c: ch });
    else if (LONGAS[ch]) saida.push({ v: LONGAS[ch], longa: true });
    else if (CURTAS.includes(ch)) saida.push({ v: ch });
    else if (ch === "A" || ch === "E") saida.push({ v: ch.toLowerCase(), ta: true });
    else throw new Error(`fon: sinal desconhecido "${ch}" em "${palavra}"`);
  }
  return saida;
}

const PONTUACAO = /([?!.,;:…،؟]+)/;
/* quebra a frase em pedaços: palavras (com hífen dentro), espaços e pontuação */
function pedacos(fon) {
  return fon.normalize("NFC").split(/(\s+)/).flatMap(p => p.split(PONTUACAO)).filter(p => p !== "");
}
const ehPalavra = p => !/^\s+$/.test(p) && !PONTUACAO.test(p);

/* ------------------------------------------------------------------ hebraico com nikud */
const HEB = {
  "ʔ": "א", Q: "ק", b: "בּ", t: "ת", j: "ג׳", "ḥ": "ח", x: "ח׳", d: "ד", r: "ר", z: "ז", s: "ס", "š": "שׁ", "ṣ": "צ", "ḍ": "צ׳",
  "ṭ": "ט", "ẓ": "ט׳", "ʕ": "ע", "ġ": "ע׳", f: "פ", q: "ק", k: "כּ", l: "ל", m: "מ", n: "נ", h: "ה", w: "ו", y: "י",
  p: "פּ", v: "ו׳", g: "ג",
};
const FINAIS = { "מ": "ם", "נ": "ן", "צ": "ץ", "פ": "ף" };
const SEM_DAGESH = "אהחער";
const N = { a: "\u05B7", i: "\u05B4", u: "\u05BB", tsere: "\u05B5", o: "\u05B9", shva: "\u05B0", dagesh: "\u05BC" };

function letraHeb(c, { marca = "", dobrada = false, final = false }) {
  let [base, ...resto] = Array.from(HEB[c]);
  let pontos = resto.filter(x => x !== "׳").join("");
  const geresh = resto.includes("׳") ? "׳" : "";
  if (dobrada && !SEM_DAGESH.includes(base) && !pontos.includes(N.dagesh)) pontos += N.dagesh;
  if (final && !pontos && !geresh && FINAIS[base]) base = FINAIS[base];
  return base + pontos + marca + geresh;
}

function segmentoHeb(seg, ultimo, dobraInicial = false) {
  const f = fonemas(seg);
  let s = "";
  let i = 0;
  let primeira = dobraInicial;
  if (f.length && f[0].v) s += "א";                      // palavra que começa em vogal: álef mudo carrega a vogal
  while (i < f.length) {
    let c = null, dobrada = false;
    if (f[i].c) {
      c = f[i].c; i++;
      if (i < f.length && f[i].c === c) { dobrada = true; i++; }
      if (primeira) dobrada = true;
      primeira = false;
    }
    const v = i < f.length && f[i].v ? f[i] : null;
    if (v) i++;
    const fimDaPalavra = ultimo && i >= f.length;
    const por = (marca, mae = "") => { s += (c ? letraHeb(c, { marca, dobrada }) : marca) + mae; };
    if (!v) {                                             // hamza no fim (laʔ) leva shva: לַאְ não é "la"
      const muda = fimDaPalavra && c !== "ʔ";
      s += letraHeb(c, { marca: muda ? "" : N.shva, dobrada, final: fimDaPalavra }); continue;
    }
    if (v.v === "a") por(N.a, v.longa ? "א" : fimDaPalavra ? (v.ta ? "ה" : "א") : "");
    else if (v.v === "i") por(N.i, v.longa || fimDaPalavra ? "י" : "");
    else if (v.v === "e") por(N.tsere, v.longa ? "י" : fimDaPalavra ? "ה" : "");
    else if (v.v === "u") (v.longa || fimDaPalavra) ? por("", "וּ") : por(N.u);
    else if (v.v === "o") (v.longa || fimDaPalavra) ? por("", "וֹ") : por(N.o);
  }
  return s;
}

export function hebraico(fon) {
  return pedacos(fon).map(p => {
    if (!ehPalavra(p)) return p;
    const segs = p.split("-");                              // artigo e partícula colam na palavra, como na Madrasa
    let solar = false;
    return segs.map((sg, k) => {
      const prox = segs[k + 1], dobra = solar;
      solar = false;
      const m = sg.match(/^i([^aiueol])$/);                  // artigo assimilado (is-salāme): אִ(ל)סַּ
      if (m && prox && prox.startsWith(m[1])) { solar = true; return "אִ(ל)"; }
      return segmentoHeb(sg, k === segs.length - 1, dobra);
    }).join("");
  }).join("").normalize("NFC");
}

/* toda letra hebraica tem ponto, ou é mãe de leitura (א ה ו י), ou fecha a palavra */
export function nikudCompleto(heb) {
  const faltas = [];
  for (const palavra of heb.normalize("NFD").replace(/\(ל\)/g, "").split(/[\s־]+/)) {
    const letras = [...palavra.matchAll(/([\u05D0-\u05EA])([\u05B0-\u05BC\u05C1\u05C2]*)(׳?)/g)];
    letras.forEach((m, k) => {
      const temVogal = /[\u05B0-\u05BB]/.test(m[2]);
      const mae = "אהוי".includes(m[1]);
      const prox = letras[k + 1];
      const antesDeVav = prox && prox[1] === "ו" && /[\u05BC\u05B9]/.test(prox[2]);   // שׁוּ, יוֹ: a vogal está no vav
      if (!temVogal && !mae && !antesDeVav && k !== letras.length - 1) faltas.push(`${palavra}: letra ${m[1]} sem nikud`);
    });
  }
  return faltas;
}

/* ------------------------------------------------------------------ letras latinas para brasileiro */
const LAT = { "ʔ": "’", Q: "’", "ḥ": "ḥ", x: "kh", "š": "ch", "ʕ": "ʿ", "ġ": "gh", j: "j", "ṣ": "ṣ", "ḍ": "ḍ", "ṭ": "ṭ", "ẓ": "ẓ" };

function silabas(f) {
  const nucleos = f.map((x, i) => (x.v ? i : -1)).filter(i => i >= 0);
  if (!nucleos.length) return [f];
  const cortes = [0];
  for (let k = 1; k < nucleos.length; k++) {
    const entre = nucleos[k] - nucleos[k - 1] - 1;            // consoantes entre duas vogais
    cortes.push(entre <= 1 ? nucleos[k] - entre : nucleos[k - 1] + 2);
  }
  return cortes.map((c, k) => f.slice(c, cortes[k + 1] ?? f.length));
}
function peso(sil) {
  const iv = sil.findIndex(x => x.v);
  const coda = sil.length - iv - 1;
  return (sil[iv]?.longa ? 2 : 1) + coda;                     // 1 leve, 2 pesada, 3 superpesada
}
function tonica(sils) {
  const n = sils.length;
  if (n === 1) return -1;
  if (peso(sils[n - 1]) >= 3) return n - 1;
  if (peso(sils[n - 2]) >= 2 || n === 2) return n - 2;
  return n - 3;
}
function silabaLat(sil, antes, depois, inicioDaPalavra) {
  let s = "";
  sil.forEach((x, i) => {
    if (x.v) { s += x.longa ? x.v + x.v : x.v; return; }
    if ((x.c === "ʔ" || x.c === "Q") && inicioDaPalavra && i === 0) return;       // "ana", não "’ana"
    if (x.c === "s") {
      const viz1 = i > 0 ? sil[i - 1] : antes, viz2 = i < sil.length - 1 ? sil[i + 1] : depois;
      s += viz1?.v && viz2?.v ? "ss" : "s";                      // "s" entre vogais o brasileiro lê "z"
      return;
    }
    s += LAT[x.c] ?? x.c;
  });
  return s;
}

export function latim(fon) {
  return pedacos(fon).map(p => {
    if (!ehPalavra(p)) return p;
    const f = fonemas(p.replace(/-ʔ/g, "-").replace(/-/g, ""));   // w-ʔinta soa "winta"
    const sils = silabas(f);
    const t = tonica(sils);
    return sils.map((sil, k) => {
      const antes = k > 0 ? sils[k - 1].at(-1) : null, depois = k < sils.length - 1 ? sils[k + 1][0] : null;
      const txt = silabaLat(sil, antes, depois, k === 0);
      return k === t ? txt.toUpperCase() : txt;
    }).join("-");
  }).join("");
}

/* ------------------------------------------------------------------ o árabe escrito bate com a pronúncia? */
const AR = {
  "ب": "b", "ت": "t", "ث": "ts", "ج": "j", "ح": "ḥ", "خ": "x", "د": "d", "ذ": "dz", "ر": "r", "ز": "z", "س": "s", "ش": "š",
  "ص": "ṣ", "ض": "ḍ", "ط": "ṭ", "ظ": "ẓz", "ع": "ʕ", "غ": "ġ", "ف": "f", "ق": "Qq", "ك": "k", "ل": "l", "م": "m", "ن": "n",
  "پ": "p", "ڤ": "v", "چ": "j",
};
const FRACAS = "ʔhwy";       // podem ser vogal, mudas ou cair na fala: ficam fora da comparação
export const semMarcas = ar => ar.normalize("NFC").replace(/[\u064B-\u0652\u0670\u0640]/g, "");

/* devolve "" se bate, ou o motivo */
export function confereEsqueleto(ar, fon) {
  let a = [];
  for (const palavra of semMarcas(ar.normalize("NFC").replace(/\u064B/g, "ن")).split(/[\s؟،.!?,]+/).filter(Boolean)) {
    let p = palavra.replace(/ان$/, m => m);
    if (/^(و|ب|ل|ع)?ال/.test(p)) {                                  // artigo: o ل some antes de letra solar
      const m = p.match(/^(و|ب|ل|ع)?ال(.)/);
      if ("تثدذرزسشصضطظنل".includes(m[2])) p = (m[1] || "") + p.slice((m[1] || "").length + 2);
    }
    for (const ch of Array.from(p)) if (AR[ch]) a.push(AR[ch]);
  }
  let f = [];
  for (const p of pedacos(fon).filter(ehPalavra)) for (const x of fonemas(p.replace(/-/g, ""))) if (x.c && !FRACAS.includes(x.c)) f.push(x.c);
  const juntar = lista => lista.filter((x, i) => i === 0 || x !== lista[i - 1]);   // dobrada conta uma vez
  a = juntar(a); f = juntar(f);
  const bate = (L, F) => L.length === F.length && L.every((x, i) => x.includes(F[i]));
  if (bate(a, f)) return "";
  return `árabe [${a.join(" ")}] × pronúncia [${f.join(" ")}]`;
}

/* palavras soltas do árabe, sem marcas, para comparar frases (o que já foi estudado, o que o professor disse) */
export function palavrasAr(ar) {
  return semMarcas(ar).replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").split(/[^\u0621-\u064A]+/).filter(Boolean);
}
