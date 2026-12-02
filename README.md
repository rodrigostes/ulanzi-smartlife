# Casa (Smart Life) para Ulanzi Studio

Plugin para o **Ulanzi Studio** (Ulanzi D200 e similares) que transforma **cada luz, tomada, fita de LED e ventilador Wi-Fi do Smart Life / Tuya** em um botão. Cada tecla mostra o estado real do aparelho e liga/desliga com um toque.

![Exemplo de teclas](docs/previa.png)

- **Tudo automático:** o plugin lê a sua conta Smart Life e cria um botão para cada canal liga/desliga. Interruptor de 3 teclas vira 3 botões, com os nomes que você deu no app.
- **Aparelhos novos entram sozinhos:** a cada 30 minutos ele confere a conta. Quando aparece algo novo, cria o botão e avisa na tela.
- **Controle local:** o comando vai direto do PC para o aparelho pela rede de casa, sem passar pela nuvem nem pela Alexa. É rápido e funciona mesmo se a internet cair.
- **Estado real:** ligou pelo app ou pela parede? A tecla acompanha. Aparelho fora do ar aparece riscado.
- Funciona com os protocolos Tuya 3.1, 3.3, 3.4 e 3.5. Os aparelhos 3.5, que não se anunciam na rede, também são encontrados.

> Testado no Windows 11 com Ulanzi Studio 3.4.16 e Ulanzi D200.

## Requisitos

- Windows 10 ou 11, com o **Ulanzi Studio** instalado.
- **Node.js** 18 ou mais novo ([nodejs.org](https://nodejs.org) ou `winget install OpenJS.NodeJS.LTS`).
- Aparelhos Wi-Fi no app **Smart Life** ou **Tuya Smart**, na mesma rede do PC.
- Uma conta gratuita de desenvolvedor na Tuya, para o plugin conseguir ler a lista de aparelhos e as chaves de cada um. Veja o passo 1.

## Passo 1 — Criar o projeto na Tuya (uma vez só, ~10 min)

1. Crie uma conta em **[platform.tuya.com](https://platform.tuya.com)** (é grátis) e entre.
2. Vá em **Cloud → Development → Create Cloud Project** e preencha:
   - **Project Name:** qualquer nome, por exemplo `Ulanzi`
   - **Industry:** Smart Home
   - **Development Method:** Smart Home
   - **Data Center:** o mesmo da sua conta do app. **Contas do Brasil e das Américas usam Western America.** Se escolher outro, a lista de aparelhos vem vazia.
3. Na tela de serviços de API, aceite os que vierem marcados (precisa ter o **IoT Core**).
4. Dentro do projeto, abra **Devices → Link App Account → Add App Account**. Vai aparecer um QR code.
5. No celular, abra o **Smart Life**, toque em **Eu** e no ícone de **escanear** (canto superior direito) e leia o QR code. Confirme o vínculo.
6. Volte em **Overview** e copie o **Access ID / Client ID** e o **Access Secret / Client Secret**.

> O plano gratuito da Tuya (Trial do IoT Core) vence de tempos em tempos e pode ser renovado de graça em **Cloud → Cloud Services**. Se vencer, os botões que já existem continuam funcionando (o controle é local). Só param de aparecer botões novos.

## Passo 2 — Instalar

Baixe este repositório (**Code → Download ZIP**, ou `git clone`), abra a pasta no PowerShell e rode:

```powershell
powershell -ExecutionPolicy Bypass -File .\instalar.ps1
```

O instalador:

1. copia o plugin para a pasta do Ulanzi;
2. instala as dependências;
3. pede o Access ID, o Access Secret e o data center (Western America = opção 1);
4. lista os aparelhos que encontrou;
5. reinicia o Ulanzi Studio.

## Passo 3 — Usar

No Ulanzi Studio, procure a categoria **Casa** na lista de ações e arraste os botões para as teclas. Pronto.

| Ícone | Quando |
|---|---|
| Colorido com brilho | ligado |
| Cinza | desligado |
| Riscado em vermelho | sem conexão com o aparelho |

**Apareceu um aparelho novo?** O plugin avisa *"Novo na casa: …"*. Reinicie o Ulanzi Studio para o botão aparecer na lista (o Ulanzi só lê a lista de botões ao abrir).

## Personalizar

**Nome, rótulo ou ícone de um botão:** copie `personalizar.exemplo.json` para `personalizar.json`, na pasta do plugin instalado. O ID do aparelho e o número do canal (`dp`) estão no `dispositivos.json` dessa mesma pasta.

```json
{
  "ID_DO_APARELHO": {
    "1": { "nome": "Luz de teto", "rotulo": "Teto", "tipo": "lampada" }
  }
}
```

- `nome`: aparece na lista de ações do Ulanzi.
- `rotulo`: o texto que vai na tecla.
- `tipo`: o ícone. Pode ser `lampada`, `led`, `ventilador` ou `tomada`.

Depois rode `npm run sincronizar` na pasta do plugin e reinicie o Ulanzi Studio.

**Fundo das teclas:** coloque um `fundo.png` (196×196) na pasta `arte/` do plugin instalado e rode `npm run sincronizar`. Assim dá para deixar as teclas no mesmo estilo dos seus outros ícones.

**Mudar os ícones:** edite `ferramentas/gerar_arte.py` (precisa de Python e `pip install pillow`) e rode:

```powershell
python ferramentas\gerar_arte.py io.github.rodrigostes.smartlife.ulanziPlugin\arte
```

## Como funciona

```text
Tuya Cloud (só leitura, a cada 30 min) ─► lista de aparelhos, nomes e chaves locais
                                              │
                                              ▼
                             dispositivos.json + ícones + manifest.json
                                              │
Tecla do Ulanzi ─► plugin (Node) ─► rede local (TCP 6668) ─► aparelho
```

- A nuvem é usada só para descobrir aparelhos, nomes e as *local keys*. Ligar e desligar é sempre local, via [tuyapi](https://github.com/codetheweb/tuyapi).
- O IP de cada aparelho vem dos anúncios UDP na rede. Os aparelhos 3.5, que não anunciam, são achados testando quem tem a porta 6668 aberta. Se o IP mudar, o plugin procura de novo sozinho.
- O plugin só mantém conexão com os aparelhos que estão em alguma tecla.
- Um registro do que acontece fica em `debug.log`, na pasta do plugin.

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| Nenhum aparelho encontrado | Confira se o data center do projeto é o mesmo da conta do app e se o app foi vinculado (passo 1.4). |
| Tecla riscada (sem conexão) | O aparelho está fora da tomada ou do Wi-Fi, ou em outra rede/VLAN. Ele volta sozinho quando reaparecer. |
| Botão novo não aparece | Reinicie o Ulanzi Studio. |
| Trocou o Access Secret | Rode `.\instalar.ps1 -TrocarCredenciais`. |
| Controle remoto IR, ar-condicionado, TV | Não suportado (esses aparelhos não têm controle local). |

## Atualizar e desinstalar

- **Atualizar:** baixe a versão nova e rode o `instalar.ps1` de novo. Credenciais e personalizações são mantidas.
- **Desinstalar:** feche o Ulanzi Studio e apague a pasta `%APPDATA%\Ulanzi\UlanziDeck\Plugins\io.github.rodrigostes.smartlife.ulanziPlugin`.

## Segurança

- O `segredo.json` (credenciais da Tuya) e o `dispositivos.json` (chaves dos seus aparelhos) ficam **só na pasta do plugin no seu PC**. O instalador restringe o acesso do `segredo.json` ao seu usuário.
- Esses arquivos estão no `.gitignore`. **Nunca publique esses arquivos.**
- Com a chave local, qualquer pessoa na sua rede consegue controlar o aparelho.

## Licença

MIT. Componentes de terceiros e suas licenças em [THIRD_PARTY.md](THIRD_PARTY.md).
Projeto independente, sem afiliação com a Ulanzi ou a Tuya.

---

### English

Ulanzi Studio plugin that turns every Wi-Fi light, plug, LED strip and fan from your **Smart Life / Tuya** account into a key.

- Keys show the real device state.
- Control goes over the local network.
- New devices are picked up automatically every 30 minutes.

**Setup:**

1. Create a free Tuya cloud project at platform.tuya.com and link your Smart Life app (step 1 above).
2. Run `powershell -ExecutionPolicy Bypass -File .\instalar.ps1` and enter your Access ID, Access Secret and data center.
3. Drag the keys from the **Casa** category.

The UI text is in Portuguese; device names come from your app.
