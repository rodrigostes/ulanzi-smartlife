// Sincroniza a casa: lista da nuvem -> catálogo -> IPs na rede -> ícones + manifest.
// Usado pelo plugin (a cada 30 min) e também pode ser rodado à mão:
//   node plugin/sincronizar.js
import { Nuvem } from "./nuvem.js";
import { localizar, testar } from "./descoberta.js";
import { lerCatalogo, gravarCatalogo, montarCatalogo, gerarManifestEIcones, lerJson } from "./catalogo.js";

const ARQ_SEGREDO = new URL("../segredo.json", import.meta.url);

export async function sincronizar({ log = console.log } = {}) {
  const anterior = lerCatalogo();
  let catalogo = anterior;
  let nuvemOk = false;

  const segredo = lerJson(ARQ_SEGREDO, null);
  if (!segredo?.clientId) log("segredo.json não encontrado: rode o instalar.ps1 para informar as credenciais da Tuya");
  else {
    try {
      catalogo = await montarCatalogo(new Nuvem(segredo), anterior);
      nuvemOk = true;
    } catch (e) {
      log("nuvem Tuya indisponível (seguindo com a lista salva):", e.message);
    }
  }

  // IP de quem ainda não tem
  const pendentes = catalogo.aparelhos.filter((a) => !a.ip && a.key).map((a) => ({ id: a.id, key: a.key, versao: a.versao }));
  if (pendentes.length) {
    const ocupados = catalogo.aparelhos.map((a) => a.ip).filter(Boolean);
    const achados = await localizar(pendentes, { ocupados, log });
    for (const a of catalogo.aparelhos) {
      const r = achados.get(a.id);
      if (r) { a.ip = r.ip; a.versao = r.versao; log(`encontrado: ${a.nome} em ${r.ip} (v${r.versao})`); }
    }
  }
  // versão do protocolo de quem tem IP mas não tem versão confirmada
  for (const a of catalogo.aparelhos.filter((x) => x.ip && !x.versao)) {
    a.versao = await testar({ id: a.id, key: a.key, ip: a.ip });
  }

  gravarCatalogo(catalogo);
  const novos = gerarManifestEIcones(catalogo);
  return { catalogo, novos, nuvemOk };
}

// Execução direta pela linha de comando
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, "/")}`) {
  const { catalogo, novos, nuvemOk } = await sincronizar();
  console.log(`\nnuvem: ${nuvemOk ? "ok" : "indisponível"} | aparelhos: ${catalogo.aparelhos.length} | botões novos: ${novos.length}`);
  for (const a of catalogo.aparelhos)
    console.log(`  ${a.nome.padEnd(32)} ${String(a.ip).padEnd(14)} v${String(a.versao).padEnd(4)} ${a.canais.map((c) => `[${c.dp}] ${c.rotulo} (${c.tipo})`).join("  ")}`);
  process.exit(0);
}
