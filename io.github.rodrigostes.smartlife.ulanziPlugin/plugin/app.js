// Plugin Ulanzi "Casa (Smart Life)": um botão para cada luz/tomada/ventilador
// Wi-Fi da casa (Smart Life / Tuya), controlado direto pela rede local.
// - Só conecta nos aparelhos que estão em alguma tecla.
// - A cada 30 min consulta a nuvem: aparelhos novos ganham botão sozinhos.
import fs from "fs";
import TuyAPI from "tuyapi";
import UlanziApi from "../libs/node/ulanziApi.js";
import { PLUGIN_UUID, lerCatalogo, lerJson } from "./catalogo.js";
import { sincronizar } from "./sincronizar.js";
import { localizar } from "./descoberta.js";

const ICONE = { off: 0, on: 1, offline: 2 }; // ordem dos States no manifest
const SINCRONIZAR_A_CADA = 30 * 60_000;
const MANTER_VIVA_A_CADA = 20_000;
const SOLTAR_SEM_TECLA_APOS = 2 * 60_000;

// ---------- Log ----------
const LOG = new URL("../debug.log", import.meta.url);
try { if (fs.statSync(LOG).size > 300_000) fs.writeFileSync(LOG, ""); } catch {}
function log(...p) {
  try { fs.appendFileSync(LOG, new Date().toLocaleString("pt-BR") + "  " + p.join(" ") + "\n"); } catch {}
}
const comTempo = (p, ms, r) => {
  let t;
  return Promise.race([p.finally(() => clearTimeout(t)), new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${r}: sem resposta em ${ms} ms`)), ms); })]);
};

const configurado = () => !!lerJson(new URL("../segredo.json", import.meta.url), null)?.clientId;

// ---------- Catálogo ----------
let catalogo = lerCatalogo();
let porAcao = {}; // "uuid da ação" -> { aparelho, canal }
function indexar() {
  porAcao = {};
  for (const ap of catalogo.aparelhos) for (const c of ap.canais) porAcao[`${PLUGIN_UUID}.${c.acao}`] = { aparelho: ap, canal: c };
}
indexar();

// ---------- Teclas ----------
const teclas = {}; // context -> { uuid, active, ultimo }

function desenhar(context) {
  const t = teclas[context];
  if (!t?.active) return;
  const alvo = porAcao[t.uuid];
  let estado = "offline";
  if (alvo) {
    const cx = conexoes.get(alvo.aparelho.id);
    const v = cx?.dps[alvo.canal.dp];
    if (cx?.online && typeof v === "boolean") estado = v ? "on" : "off";
  }
  if (t.ultimo === estado) return;
  t.ultimo = estado;
  $UD.setStateIcon(context, ICONE[estado]);
}
const desenharDoAparelho = (id) => {
  for (const [ctx, t] of Object.entries(teclas)) if (porAcao[t.uuid]?.aparelho.id === id) desenhar(ctx);
};
const teclasDoAparelho = (id) => Object.values(teclas).filter((t) => porAcao[t.uuid]?.aparelho.id === id).length;

// ---------- Conexão com um aparelho ----------
class Conexao {
  constructor(ap) {
    this.ap = ap;
    this.dps = {};
    this.online = false;
    this.device = null;
    this.emAndamento = null;
    this.timer = null;
    this.falhas = 0;
    this.parado = false;
    this.semTeclaDesde = null;
  }

  receber(data) {
    const novos = data?.dps;
    if (!novos) return;
    for (const [dp, v] of Object.entries(novos)) if (typeof v === "boolean") this.dps[dp] = v;
    desenharDoAparelho(this.ap.id);
  }

  descartar() {
    if (!this.device) return;
    const d = this.device;
    this.device = null;
    d.removeAllListeners();
    d.on("error", () => {});
    try { d.disconnect(); } catch {}
  }

  conectar() {
    if (this.emAndamento) return this.emAndamento;
    this.emAndamento = (async () => {
      if (this.parado) return;
      if (!this.ap.ip) {
        await this.procurar();
        if (!this.ap.ip) throw new Error("IP desconhecido");
      }
      this.descartar();
      const d = new TuyAPI({ id: this.ap.id, key: this.ap.key, ip: this.ap.ip, version: String(this.ap.versao || "3.3") });
      this.device = d;
      d.on("data", (x) => this.receber(x));
      d.on("dp-refresh", (x) => this.receber(x));
      d.on("error", (e) => log(`[${this.ap.nome}] erro:`, e?.message || e));
      d.on("disconnected", () => {
        if (this.device !== d) return;
        this.online = false;
        desenharDoAparelho(this.ap.id);
        this.agendar();
      });
      try {
        await comTempo(d.connect(), 8000, "conectar");
        const r = await comTempo(d.get({ schema: true }), 5000, "ler estado");
        this.online = true;
        this.falhas = 0;
        log(`[${this.ap.nome}] conectado em ${this.ap.ip} (v${this.ap.versao})`);
        this.receber({ dps: r?.dps || r });
      } catch (e) {
        this.online = false;
        this.falhas++;
        log(`[${this.ap.nome}] falha ao conectar em ${this.ap.ip}:`, e.message);
        desenharDoAparelho(this.ap.id);
        if (this.falhas % 3 === 0) await this.procurar();
        this.agendar();
        throw e;
      }
    })().finally(() => { this.emAndamento = null; });
    return this.emAndamento;
  }

  // IP mudou (ou nunca soubemos): procura o aparelho na rede
  async procurar() {
    const ocupados = catalogo.aparelhos.filter((a) => a.id !== this.ap.id).map((a) => a.ip).filter(Boolean);
    const r = (await localizar([{ id: this.ap.id, key: this.ap.key, versao: this.ap.versao }], { ocupados, log })).get(this.ap.id);
    if (!r) return;
    log(`[${this.ap.nome}] encontrado em ${r.ip} (v${r.versao})`);
    this.ap.ip = r.ip;
    this.ap.versao = r.versao;
    salvarIp(this.ap);
  }

  agendar() {
    if (this.timer || this.parado) return;
    const espera = Math.min(5000 * 2 ** Math.min(this.falhas, 4), 60_000); // 5 s ... 60 s
    this.timer = setTimeout(() => { this.timer = null; this.conectar().catch(() => {}); }, espera);
  }

  async manterViva() {
    if (!this.online || !this.device || this.emAndamento) return;
    try {
      const r = await comTempo(this.device.get({ schema: true }), 5000, "manter conexão");
      this.receber({ dps: r?.dps || r });
    } catch (e) {
      log(`[${this.ap.nome}] conexão parada, reconectando:`, e.message);
      this.online = false;
      this.conectar().catch(() => {});
    }
  }

  async alternar(dp) {
    const novo = !this.dps[dp];
    for (let tentativa = 1; tentativa <= 2; tentativa++) {
      try {
        if (!this.online) await this.conectar();
        await comTempo(this.device.set({ dps: Number(dp), set: novo }), 3000, "comando");
        this.dps[dp] = novo;
        desenharDoAparelho(this.ap.id);
        return true;
      } catch (e) {
        log(`[${this.ap.nome}] falha no canal ${dp} (tentativa ${tentativa}):`, e.message);
        if (tentativa === 1) await this.conectar().catch(() => {});
      }
    }
    return false;
  }

  parar() {
    this.parado = true;
    clearTimeout(this.timer);
    this.descartar();
    this.online = false;
  }
}

const conexoes = new Map(); // id do aparelho -> Conexao

function garantirConexao(ap) {
  let cx = conexoes.get(ap.id);
  if (!cx) {
    cx = new Conexao(ap);
    conexoes.set(ap.id, cx);
    cx.conectar().catch(() => {});
  }
  cx.semTeclaDesde = null;
  return cx;
}

function salvarIp(ap) {
  const c = lerCatalogo();
  const a = c.aparelhos.find((x) => x.id === ap.id);
  if (!a) return;
  a.ip = ap.ip;
  a.versao = ap.versao;
  fs.writeFileSync(new URL("../dispositivos.json", import.meta.url), JSON.stringify(c, null, 2));
}

// a cada 20 s: mantém conexões vivas e solta aparelhos sem tecla
setInterval(() => {
  for (const [id, cx] of conexoes) {
    if (teclasDoAparelho(id) === 0) {
      cx.semTeclaDesde ??= Date.now();
      if (Date.now() - cx.semTeclaDesde > SOLTAR_SEM_TECLA_APOS) { cx.parar(); conexoes.delete(id); log(`[${cx.ap.nome}] sem teclas, conexão liberada`); }
      continue;
    }
    cx.manterViva();
  }
}, MANTER_VIVA_A_CADA);

// ---------- Sincronização com a nuvem ----------
let sincronizando = false;
async function sincronizarAgora() {
  if (sincronizando) return;
  sincronizando = true;
  try {
    const { catalogo: novo, novos, nuvemOk } = await sincronizar({ log });
    // aparelhos que mudaram de key/IP: reinicia a conexão
    for (const ap of novo.aparelhos) {
      const cx = conexoes.get(ap.id);
      if (cx && (cx.ap.key !== ap.key || cx.ap.ip !== ap.ip)) { cx.parar(); conexoes.delete(ap.id); }
    }
    catalogo = novo;
    indexar();
    for (const t of Object.values(teclas)) { const a = porAcao[t.uuid]; if (a) garantirConexao(a.aparelho); t.ultimo = undefined; }
    Object.keys(teclas).forEach(desenhar);
    log(`sincronizado (nuvem ${nuvemOk ? "ok" : "indisponível"}): ${novo.aparelhos.length} aparelhos, ${novos.length} botão(ões) novo(s)`);
    if (novos.length) {
      const lista = novos.slice(0, 3).join(", ") + (novos.length > 3 ? ` e mais ${novos.length - 3}` : "");
      $UD.toast(`Novo na casa: ${lista}. Reinicie o Ulanzi Studio para aparecer na lista.`);
    }
  } catch (e) {
    log("falha ao sincronizar:", e.message);
  } finally {
    sincronizando = false;
  }
}
setTimeout(sincronizarAgora, 15_000);
setInterval(sincronizarAgora, SINCRONIZAR_A_CADA);

// ---------- Ulanzi ----------
const $UD = new UlanziApi();
$UD.connect(PLUGIN_UUID);

function registrar(jsn, ativa) {
  if (!jsn.context || !jsn.uuid) return;
  const t = teclas[jsn.context] || (teclas[jsn.context] = { active: true });
  t.uuid = jsn.uuid;
  if (ativa !== undefined) t.active = ativa;
  t.ultimo = undefined;
  const alvo = porAcao[jsn.uuid];
  if (alvo) garantirConexao(alvo.aparelho);
  desenhar(jsn.context);
}

$UD.onConnected(() => log("conectado ao Ulanzi Studio"));
$UD.onAdd((jsn) => registrar(jsn));
$UD.onParamFromApp((jsn) => registrar(jsn));
$UD.onSetActive((jsn) => registrar(jsn, jsn.active === true || String(jsn.active) === "true"));
$UD.onRun(async (jsn) => {
  registrar(jsn);
  const alvo = porAcao[jsn.uuid];
  if (!alvo) return $UD.toast(configurado() ? "Este botão não existe mais na casa" : "Plugin não configurado: rode o instalar.ps1");
  const ok = await garantirConexao(alvo.aparelho).alternar(alvo.canal.dp);
  if (!ok) $UD.toast(`Não consegui falar com: ${alvo.canal.titulo}`);
});
$UD.onClear(({ param = [] }) => {
  for (const { context } of param) delete teclas[context];
});

function encerrar() {
  for (const cx of conexoes.values()) cx.parar();
  process.exit(0);
}
$UD.onClose(() => setTimeout(encerrar, 1000));
process.on("SIGTERM", encerrar);
process.on("SIGINT", encerrar);

log(`plugin iniciado: ${catalogo.aparelhos.length} aparelhos no catálogo`);
