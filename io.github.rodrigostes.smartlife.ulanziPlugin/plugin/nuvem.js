// Cliente mínimo da Tuya Cloud (OpenAPI). Usado só para descobrir aparelhos,
// nomes, canais e as "local keys". O controle das luzes é 100% local.
import crypto from "crypto";

const HOSTS = {
  us: "https://openapi.tuyaus.com", // Western America (inclui contas do Brasil)
  "us-east": "https://openapi-ueaz.tuyaus.com",
  eu: "https://openapi.tuyaeu.com",
  "eu-west": "https://openapi-weaz.tuyaeu.com",
  cn: "https://openapi.tuyacn.com",
  in: "https://openapi.tuyain.com",
};

const sha256 = (s) => crypto.createHash("sha256").update(s || "").digest("hex");

export class Nuvem {
  constructor({ regiao = "us", clientId, clientSecret }) {
    this.host = HOSTS[regiao] || HOSTS.us;
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.token = null;
    this.expira = 0;
  }

  async #req(path, { comToken = true } = {}) {
    if (comToken) await this.#garantirToken();
    const token = comToken ? this.token : "";
    const t = Date.now().toString();
    const assinatura = ["GET", sha256(""), "", path].join("\n");
    const sign = crypto
      .createHmac("sha256", this.clientSecret)
      .update(this.clientId + token + t + assinatura)
      .digest("hex")
      .toUpperCase();
    const headers = { client_id: this.clientId, sign, t, sign_method: "HMAC-SHA256" };
    if (token) headers.access_token = token;
    const r = await fetch(this.host + path, { headers, signal: AbortSignal.timeout(15000) });
    const j = await r.json();
    if (!j.success) throw new Error(`Tuya ${path}: ${j.msg || j.code}`);
    return j.result;
  }

  async #garantirToken() {
    if (this.token && Date.now() < this.expira) return;
    this.token = null;
    const r = await this.#req("/v1.0/token?grant_type=1", { comToken: false });
    this.token = r.access_token;
    this.expira = Date.now() + (r.expire_time - 120) * 1000;
  }

  /** Todos os aparelhos da conta Smart Life vinculada (com local_key) */
  async listarAparelhos() {
    const todos = [];
    let ultimo;
    for (let pagina = 0; pagina < 10; pagina++) {
      const q = `size=100${ultimo ? `&last_row_key=${encodeURIComponent(ultimo)}` : ""}`;
      const r = await this.#req(`/v1.0/iot-01/associated-users/devices?${q}`);
      todos.push(...(r?.devices || []));
      if (!r?.has_more || !r?.devices?.length) break;
      ultimo = r.last_row_key;
    }
    return todos;
  }

  /** Funções (controláveis) e status, com o número do DP de cada código */
  especificacao(id) {
    return this.#req(`/v1.1/devices/${id}/specifications`);
  }

  /** Nomes dados aos canais no app (ex.: "Cozinha 1", "Lavanderia") */
  async nomesCanais(id) {
    try {
      const r = await this.#req(`/v1.0/devices/${id}/multiple-names`);
      return Object.fromEntries((r || []).map((x) => [x.identifier, x.name]));
    } catch {
      return {};
    }
  }
}
