// Catálogo da casa: transforma a lista de aparelhos da nuvem em "botões"
// (um por canal liga/desliga), gera os ícones e o manifest.json do plugin.
import fs from "fs";
import { carregarArte, teclaAparelho } from "./arte.js";

export const PLUGIN_UUID = "io.github.rodrigostes.smartlife";
const RAIZ = new URL("../", import.meta.url);
const ARQ_CATALOGO = new URL("dispositivos.json", RAIZ);
const ARQ_PERSONALIZAR = new URL("personalizar.json", RAIZ);
const ARQ_MANIFEST = new URL("manifest.json", RAIZ);
const PASTA_ICONES = new URL("assets/acoes/", RAIZ);

export const lerJson = (url, padrao) => {
  try { return JSON.parse(fs.readFileSync(url, "utf8")); } catch { return padrao; }
};
const gravarSeMudou = (url, conteudo) => {
  const atual = fs.existsSync(url) ? fs.readFileSync(url) : null;
  const novo = Buffer.isBuffer(conteudo) ? conteudo : Buffer.from(conteudo);
  if (atual && atual.equals(novo)) return false;
  fs.writeFileSync(url, novo);
  return true;
};

export const lerCatalogo = () => lerJson(ARQ_CATALOGO, { aparelhos: [] });
export const gravarCatalogo = (c) => gravarSeMudou(ARQ_CATALOGO, JSON.stringify(c, null, 2));
export const lerPersonalizacao = () => lerJson(ARQ_PERSONALIZAR, {});

// Categorias Tuya que não são controláveis localmente por liga/desliga
const IGNORAR = /^(wnykq|infrared_.*|wg2|wfcon)$/;
const NOME_GENERICO = /^(switch|interruptor|canal|gang|backlight.*|luz de fundo)\s*\d*$/i;

// Escolhe o ícone pelo nome (português ou inglês) e pela categoria Tuya
const LED = /\bled\b|fita|strip/i;
function tipoDo(codigo, categoria, nome, nomeAparelho) {
  if (LED.test(nome) || (/^(dj|dd|xdd|fwd)$/.test(categoria) && LED.test(nomeAparelho))) return "led";
  if (/tomada|plug|socket|outlet/i.test(nome) || /^(cz|pc)$/.test(categoria)) return "tomada";
  if ((/^fs/.test(categoria) && codigo === "switch") || /ventilador|\bfan\b/i.test(nome)) return "ventilador";
  return "lampada";
}

function nomeCurto(nome) {
  return nome.replace(/^(interruptor|fita de led|fita led|smart switch|switch|led strip)\s*[-–]?\s*/i, "").trim() || nome;
}

/** Quais códigos de cada aparelho viram botão */
function canaisDe(ap, spec, nomes) {
  const funcs = (spec?.functions || []).filter((f) => f.type === "Boolean");
  const porCodigo = Object.fromEntries(funcs.map((f) => [f.code, f.dp_id]));
  let codigos = Object.keys(porCodigo).filter((c) => /^switch(_\d+)?$|^switch_led$|^led_switch$/.test(c));
  if (/^fs/.test(ap.category) && porCodigo.light) codigos.push("light");
  codigos.sort((a, b) => (porCodigo[a] ?? 0) - (porCodigo[b] ?? 0));

  return codigos.map((codigo, i) => {
    const dp = String(porCodigo[codigo]);
    let nome = nomes[codigo];
    if (!nome || NOME_GENERICO.test(nome)) {
      if (codigo === "light") nome = "Luz";
      else if (codigos.length === 1) nome = nomeCurto(ap.name);
      else nome = `Luz ${i + 1}`;
    }
    let rotulo;
    if (/^fs/.test(ap.category)) {
      const lugar = ap.name.replace(/ventilador|\bfan\b/i, "").trim(); // "Ventilador Sala" -> "Sala"
      if (codigo === "switch") { nome = "Ventilador"; rotulo = "Ventilador"; }
      if (codigo === "light") { nome = "Luz"; rotulo = lugar ? `Luz ${lugar}` : "Luz"; }
    }
    return { dp, codigo, nome, rotulo };
  });
}

/**
 * Monta o catálogo novo a partir da nuvem, preservando o que só sabemos
 * localmente (IP, versão do protocolo).
 */
export async function montarCatalogo(nuvem, anterior) {
  const antes = Object.fromEntries((anterior?.aparelhos || []).map((a) => [a.id, a]));
  const pers = lerPersonalizacao();
  const lista = await nuvem.listarAparelhos();
  const aparelhos = [];
  for (const ap of lista) {
    if (ap.sub || IGNORAR.test(ap.category || "")) continue;
    ap.name = String(ap.name || ap.id).replace(/\s+/g, " ").trim();
    const spec = await nuvem.especificacao(ap.id).catch(() => null);
    const nomes = await nuvem.nomesCanais(ap.id);
    const canais = canaisDe(ap, spec, nomes);
    if (!canais.length) continue;
    const old = antes[ap.id] || {};
    const multi = canais.length > 1;
    aparelhos.push({
      id: ap.id,
      nome: ap.name,
      categoria: ap.category,
      produto: ap.product_name,
      key: ap.local_key || old.key,
      ip: old.ip ?? null, // se o IP mudar, a conexão falha e o plugin procura de novo
      versao: old.versao ?? null,
      canais: canais.map((c) => {
        const p = pers[ap.id]?.[c.dp] || {};
        const nome = p.nome || c.nome;
        return {
          ...c,
          nome,
          acao: p.acao || `${ap.id.toLowerCase()}-${c.dp}`,
          tipo: p.tipo || tipoDo(c.codigo, ap.category, nome, ap.name),
          rotulo: p.rotulo || c.rotulo || (multi ? nome : nomeCurto(ap.name)),
          titulo: multi ? `${ap.name} · ${nome}` : ap.name,
        };
      }),
    });
  }
  aparelhos.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  return { atualizado: new Date().toISOString(), aparelhos };
}

/** Gera os ícones (3 estados por botão) e o manifest. Retorna as ações novas. */
export function gerarManifestEIcones(catalogo) {
  const arte = carregarArte(new URL("arte/", RAIZ));
  fs.mkdirSync(PASTA_ICONES, { recursive: true });
  fs.mkdirSync(new URL("assets/icons/", RAIZ), { recursive: true });
  const acoes = [];
  for (const ap of catalogo.aparelhos) {
    for (const c of ap.canais) {
      const estados = ["off", "on", "offline"].map((estado) => {
        const arq = `assets/acoes/${c.acao}-${estado}.png`;
        gravarSeMudou(new URL(arq, RAIZ), teclaAparelho(arte, { tipo: c.tipo, estado, rotulo: c.rotulo }));
        return { Name: { off: "apagado", on: "ligado", offline: "sem conexão" }[estado], Image: arq };
      });
      acoes.push({
        UUID: `${PLUGIN_UUID}.${c.acao}`,
        Name: c.titulo,
        Icon: estados[1].Image,
        Tooltip: `Liga/desliga: ${c.titulo}`,
        state: 0,
        States: estados,
        SupportedInMultiActions: false,
      });
    }
  }
  // remove ícones de botões que não existem mais
  const usados = new Set(acoes.flatMap((a) => a.States.map((s) => s.Image.split("/").pop())));
  for (const arq of fs.readdirSync(PASTA_ICONES)) if (!usados.has(arq)) fs.rmSync(new URL(arq, PASTA_ICONES));

  // ícone do plugin/categoria
  gravarSeMudou(new URL("assets/icons/casa.png", RAIZ), teclaAparelho(arte, { tipo: "lampada", estado: "on", rotulo: "" }));

  const anterior = lerJson(ARQ_MANIFEST, { Actions: [] });
  const uuidsAntes = new Set((anterior.Actions || []).map((a) => a.UUID));
  const manifest = {
    UUID: PLUGIN_UUID,
    Name: "Casa (Smart Life)",
    Description: "Liga e desliga os aparelhos Wi-Fi do Smart Life / Tuya direto pela rede local, mostrando o estado real. Aparelhos novos entram sozinhos.",
    Author: "rodrigostes",
    URL: "https://github.com/rodrigostes/ulanzi-smartlife",
    Version: "1.0.0",
    Icon: "assets/icons/casa.png",
    Category: "Casa",
    CategoryIcon: "assets/icons/casa.png",
    CodePath: "plugin/app.js",
    Type: "JavaScript",
    PrivateAPI: true,
    SupportedInMultiActions: false,
    Actions: acoes,
    OS: [{ Platform: "windows", MinimumVersion: "10" }],
    Software: { MinimumVersion: "6.1" },
  };
  gravarSeMudou(ARQ_MANIFEST, JSON.stringify(manifest, null, 2));
  return acoes.filter((a) => !uuidsAntes.has(a.UUID)).map((a) => a.Name);
}
