// Descobre o IP (e a versão do protocolo) dos aparelhos Tuya na rede local.
// 1) Escuta os "anúncios" UDP que a maioria dos aparelhos faz a cada ~5 s.
// 2) Para quem não anuncia (ex.: protocolo 3.5), procura quem tem a porta 6668
//    aberta e testa a senha do aparelho: só o aparelho certo responde.
import dgram from "dgram";
import net from "net";
import os from "os";
import TuyAPI from "tuyapi";
import parserPkg from "tuyapi/lib/message-parser.js";
import configPkg from "tuyapi/lib/config.js";

const { MessageParser } = parserPkg;
const { UDP_KEY } = configPkg;

/** Escuta anúncios por alguns segundos. Retorna Map(id -> { ip, versao }) */
export function ouvirAnuncios(segundos = 12) {
  return new Promise((resolve) => {
    const achados = new Map();
    const sockets = [];
    const tratar = (msg) => {
      for (const versao of ["3.3", "3.1"]) {
        try {
          const p = new MessageParser({ key: UDP_KEY, version: versao }).parse(msg)[0];
          const pl = p?.payload;
          if (pl && typeof pl === "object" && pl.gwId && pl.ip) {
            achados.set(pl.gwId, { ip: pl.ip, versao: String(pl.version || versao) });
            return;
          }
        } catch {}
      }
    };
    for (const porta of [6666, 6667]) {
      const s = dgram.createSocket({ type: "udp4", reuseAddr: true });
      s.on("message", tratar);
      s.on("error", () => {});
      try { s.bind(porta); sockets.push(s); } catch {}
    }
    setTimeout(() => {
      for (const s of sockets) try { s.close(); } catch {}
      resolve(achados);
    }, segundos * 1000);
  });
}

/** Prefixo da rede local (ex.: "192.168.1") */
export function redeLocal() {
  for (const lista of Object.values(os.networkInterfaces()))
    for (const i of lista || [])
      if (i.family === "IPv4" && !i.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(i.address))
        return i.address.split(".").slice(0, 3).join(".");
  return "192.168.1";
}

function portaAberta(ip, porta = 6668, ms = 600) {
  return new Promise((ok) => {
    const s = net.connect({ host: ip, port: porta, timeout: ms });
    s.on("connect", () => { s.destroy(); ok(true); });
    s.on("timeout", () => { s.destroy(); ok(false); });
    s.on("error", () => ok(false));
  });
}

/** IPs da rede com a porta Tuya (6668) aberta */
export async function hostsTuya(base = redeLocal()) {
  const ips = Array.from({ length: 254 }, (_, i) => `${base}.${i + 1}`);
  const abertos = [];
  for (let i = 0; i < ips.length; i += 48) {
    const lote = ips.slice(i, i + 48);
    const r = await Promise.all(lote.map((ip) => portaAberta(ip)));
    lote.forEach((ip, k) => r[k] && abertos.push(ip));
  }
  return abertos;
}

const comTempo = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error("timeout")), ms))]);

/** Testa se o aparelho (id+key) responde naquele IP. Retorna a versão que funcionou ou null. */
export async function testar({ id, key, ip, versoes = ["3.5", "3.4", "3.3"] }) {
  for (const versao of versoes) {
    const d = new TuyAPI({ id, key, ip, version: versao });
    d.on("error", () => {});
    try {
      await comTempo(d.connect(), 4000);
      await comTempo(d.get({ schema: true }), 4000);
      return versao;
    } catch {
    } finally {
      try { d.disconnect(); } catch {}
    }
  }
  return null;
}

/**
 * Localiza vários aparelhos. pendentes: [{ id, key, versao? }]
 * ocupados: IPs que já pertencem a outros aparelhos (não precisa testar).
 * Retorna Map(id -> { ip, versao })
 */
export async function localizar(pendentes, { ocupados = [], log = () => {} } = {}) {
  const res = new Map();
  if (!pendentes.length) return res;
  const anuncios = await ouvirAnuncios(12);
  for (const p of pendentes) {
    const a = anuncios.get(p.id);
    if (a) res.set(p.id, a);
  }
  const faltam = pendentes.filter((p) => !res.has(p.id));
  if (!faltam.length) return res;
  log(`procurando ${faltam.length} aparelho(s) que não anunciam...`);
  const livres = (await hostsTuya()).filter((ip) => !ocupados.includes(ip) && ![...res.values()].some((r) => r.ip === ip));
  for (const p of faltam) {
    for (const ip of livres) {
      if ([...res.values()].some((r) => r.ip === ip)) continue;
      const versao = await testar({ id: p.id, key: p.key, ip, versoes: p.versao ? [p.versao, "3.5", "3.4", "3.3"] : undefined });
      if (versao) { res.set(p.id, { ip, versao }); break; }
    }
  }
  return res;
}
