// Monta as imagens das teclas: fundo + ícone do aparelho + rótulo, em 196x196.
// As "peças" (pasta arte/) são geradas por ferramentas/gerar_arte.py; aqui só
// juntamos e codificamos o PNG, sem nenhuma biblioteca externa.
// Para usar o seu próprio fundo, coloque um arte/fundo.png (196x196, RGB ou RGBA).
import fs from "fs";
import zlib from "zlib";

export const S = 196;

// ---------- PNG ----------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function png(rgba) {
  const stride = S * 4 + 1;
  const raw = Buffer.alloc(stride * S);
  for (let y = 0; y < S; y++) rgba.copy(raw, y * stride + 1, y * S * 4, (y + 1) * S * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(S, 0);
  ihdr.writeUInt32BE(S, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Lê um PNG simples (8 bits, RGB/RGBA, sem entrelaçamento) e devolve RGBA cru */
export function lerPng(buf) {
  let p = 8, w, h, tipo, prof, entrelacado;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const t = buf.toString("ascii", p + 4, p + 8);
    const d = buf.subarray(p + 8, p + 8 + len);
    if (t === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); prof = d[8]; tipo = d[9]; entrelacado = d[12]; }
    else if (t === "IDAT") idat.push(d);
    else if (t === "IEND") break;
    p += 12 + len;
  }
  const bpp = { 2: 3, 6: 4 }[tipo];
  if (prof !== 8 || !bpp || entrelacado) throw new Error("PNG precisa ser 8 bits RGB/RGBA sem entrelaçamento");
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const linha = w * bpp, px = Buffer.alloc(linha * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (linha + 1)], src = raw.subarray(y * (linha + 1) + 1, (y + 1) * (linha + 1));
    for (let x = 0; x < linha; x++) {
      const a = x >= bpp ? px[y * linha + x - bpp] : 0, b = y ? px[(y - 1) * linha + x] : 0;
      const c = x >= bpp && y ? px[(y - 1) * linha + x - bpp] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      px[y * linha + x] = (src[x] + pred) & 255;
    }
  }
  const out = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    px.copy(out, i * 4, i * bpp, i * bpp + 3);
    out[i * 4 + 3] = bpp === 4 ? px[i * 4 + 3] : 255;
  }
  return { w, h, rgba: out };
}

// redimensiona (vizinho mais próximo) para S x S, se o fundo vier em outro tamanho
function ajustar({ w, h, rgba }) {
  if (w === S && h === S) return rgba;
  const out = Buffer.alloc(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++)
    rgba.copy(out, (y * S + x) * 4, (Math.floor((y * h) / S) * w + Math.floor((x * w) / S)) * 4, (Math.floor((y * h) / S) * w + Math.floor((x * w) / S)) * 4 + 4);
  return out;
}

// ---------- Peças ----------
export function carregarArte(pastaUrl) {
  const ler = (n) => fs.readFileSync(new URL(n, pastaUrl));
  let fundo = ler("fundo.rgba");
  if (fs.existsSync(new URL("fundo.png", pastaUrl))) {
    try { fundo = ajustar(lerPng(ler("fundo.png"))); } catch (e) { console.error("arte/fundo.png ignorado:", e.message); }
  }
  const cache = {};
  const glifo = (nome) => (cache[nome] ??= ler(`glifo-${nome}.rgba`));
  const fonte = (arq) => {
    const f = JSON.parse(ler(arq));
    for (const g of Object.values(f.glifos)) g.mask = Buffer.from(g.a, "base64");
    return f;
  };
  return { fundo, glifo, rotulo: fonte("fonte-rotulo.json"), numero: fonte("fonte-numero.json") };
}

// sobrepõe uma camada RGBA (alfa "reto") sobre a imagem
function sobrepor(dst, src) {
  for (let i = 0; i < dst.length; i += 4) {
    const a = src[i + 3] / 255;
    if (!a) continue;
    dst[i] = src[i] * a + dst[i] * (1 - a);
    dst[i + 1] = src[i + 1] * a + dst[i + 1] * (1 - a);
    dst[i + 2] = src[i + 2] * a + dst[i + 2] * (1 - a);
  }
}

export function semAcento(txt) {
  return String(txt).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
}

function larguraTexto(fonte, txt) {
  let w = 0;
  for (const ch of txt) w += (fonte.glifos[ch]?.w ?? fonte.glifos[" "]?.w ?? 6) - 2;
  return w;
}

// escreve texto centralizado em cx, com o topo em y
function texto(dst, fonte, txt, cx, y, [r, g, b], alfa = 1) {
  let x = Math.round(cx - larguraTexto(fonte, txt) / 2);
  for (const ch of txt) {
    const gl = fonte.glifos[ch] || fonte.glifos[" "];
    if (!gl) continue;
    for (let gy = 0; gy < fonte.altura; gy++) {
      const py = y + gy;
      if (py < 0 || py >= S) continue;
      for (let gx = 0; gx < gl.w; gx++) {
        const px = x + gx;
        if (px < 0 || px >= S) continue;
        const a = (gl.mask[gy * gl.w + gx] / 255) * alfa;
        if (!a) continue;
        const i = (py * S + px) * 4;
        dst[i] = r * a + dst[i] * (1 - a);
        dst[i + 1] = g * a + dst[i + 1] * (1 - a);
        dst[i + 2] = b * a + dst[i + 2] * (1 - a);
      }
    }
    x += gl.w - 2;
  }
}

// Rótulo cabe numa largura máxima: corta com "." se precisar
function caber(fonte, txt, max) {
  if (larguraTexto(fonte, txt) <= max) return txt;
  while (txt.length > 1 && larguraTexto(fonte, txt + ".") > max) txt = txt.slice(0, -1);
  return txt.trimEnd() + ".";
}

const COR_ROTULO = { on: [235, 245, 247], off: [170, 192, 198], offline: [120, 135, 140] };

/** Tecla de aparelho: tipo = lampada | led | ventilador | tomada ; estado = on | off | offline */
export function teclaAparelho(arte, { tipo, estado, rotulo }) {
  const img = Buffer.from(arte.fundo);
  sobrepor(img, arte.glifo(`${tipo}-${estado}`));
  if (rotulo) {
    const t = caber(arte.rotulo, semAcento(rotulo), 118);
    texto(img, arte.rotulo, t, S / 2, 136, COR_ROTULO[estado], 1);
  }
  return png(img);
}

/** Tecla de temperatura: termômetro + número colorido */
export function teclaTemperatura(arte, { temp, cor }) {
  const img = Buffer.from(arte.fundo);
  sobrepor(img, arte.glifo("termometro"));
  const txt = temp == null ? "--°" : `${Math.round(temp)}°`;
  texto(img, arte.numero, txt, S / 2 + 6, 86, cor, 1);
  return png(img);
}
