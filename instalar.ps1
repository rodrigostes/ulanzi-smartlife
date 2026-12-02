<#
.SYNOPSIS
  Instala (ou atualiza) o plugin "Casa (Smart Life)" no Ulanzi Studio.

.DESCRIPTION
  1. Copia o plugin para a pasta de plugins do Ulanzi Studio.
  2. Instala as dependências (npm).
  3. Pede as credenciais do projeto Tuya (só na primeira vez).
  4. Busca os aparelhos da sua conta Smart Life e gera os botões.
  5. Reinicia o Ulanzi Studio para os botões aparecerem.

  Rodando de novo, ele só atualiza o código: credenciais, nomes personalizados
  e o seu fundo (arte\fundo.png) são preservados.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\instalar.ps1

.EXAMPLE
  .\instalar.ps1 -AccessId xxx -AccessSecret yyy -Regiao us -NaoReiniciar
#>
param(
  [string]$AccessId,
  [string]$AccessSecret,
  [ValidateSet('us', 'us-east', 'eu', 'eu-west', 'cn', 'in')]
  [string]$Regiao,
  [string]$PastaPlugins = (Join-Path $env:APPDATA 'Ulanzi\UlanziDeck\Plugins'),
  [switch]$TrocarCredenciais,
  [switch]$NaoReiniciar
)

$ErrorActionPreference = 'Stop'
$NOME = 'io.github.rodrigostes.smartlife.ulanziPlugin'
$origem = Join-Path $PSScriptRoot $NOME
$destino = Join-Path $PastaPlugins $NOME
$segredo = Join-Path $destino 'segredo.json'

function Passo($txt) { Write-Host "`n==> $txt" -ForegroundColor Cyan }
function Falhar($txt) { Write-Host "`n$txt" -ForegroundColor Red; exit 1 }

# ---------- pré-requisitos ----------
if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Falhar "Node.js não encontrado. Instale a versão LTS (por exemplo: winget install OpenJS.NodeJS.LTS), feche e abra o terminal e rode de novo."
}
if (-not (Test-Path $origem)) { Falhar "Pasta $NOME não encontrada ao lado deste script." }
if (-not (Test-Path $PastaPlugins)) {
  if ($PSBoundParameters.ContainsKey('PastaPlugins')) { New-Item -ItemType Directory -Force $PastaPlugins | Out-Null }
  else { Falhar "Pasta de plugins do Ulanzi Studio não encontrada ($PastaPlugins). Instale e abra o Ulanzi Studio uma vez." }
}

# ---------- copiar ----------
Passo "Copiando o plugin para $destino"
$null = robocopy $origem $destino /E /NFL /NDL /NJH /NJS /NP `
  /XF segredo.json dispositivos.json personalizar.json debug.log manifest.json fundo.png _previa.png `
  /XD node_modules assets
if ($LASTEXITCODE -ge 8) { Falhar "Falha ao copiar os arquivos (robocopy $LASTEXITCODE)." }

Passo "Instalando dependências (npm)"
Push-Location $destino
try {
  npm install --omit=dev --no-audit --no-fund --loglevel=error
  if ($LASTEXITCODE -ne 0) { Falhar "npm install falhou." }
} finally { Pop-Location }

# ---------- credenciais ----------
if ($TrocarCredenciais -or $AccessId -or -not (Test-Path $segredo)) {
  Passo "Credenciais do projeto Tuya (veja o README, passo 1)"
  if (-not $AccessId) { $AccessId = (Read-Host "Access ID / Client ID").Trim() }
  if (-not $AccessSecret) {
    $seguro = Read-Host "Access Secret / Client Secret" -AsSecureString
    $AccessSecret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)).Trim()
  }
  if (-not $Regiao) {
    Write-Host "Data center do projeto:"
    Write-Host "  1) us       Western America (Brasil e Américas)"
    Write-Host "  2) us-east  Eastern America"
    Write-Host "  3) eu       Central Europe"
    Write-Host "  4) eu-west  Western Europe"
    Write-Host "  5) cn       China"
    Write-Host "  6) in       India"
    $op = Read-Host "Escolha [1]"
    $Regiao = @{ '' = 'us'; '1' = 'us'; '2' = 'us-east'; '3' = 'eu'; '4' = 'eu-west'; '5' = 'cn'; '6' = 'in' }[$op]
    if (-not $Regiao) { Falhar "Opção inválida." }
  }
  if (-not $AccessId -or -not $AccessSecret) { Falhar "Access ID e Access Secret são obrigatórios." }
  $json = [ordered]@{ regiao = $Regiao; clientId = $AccessId; clientSecret = $AccessSecret } | ConvertTo-Json
  [IO.File]::WriteAllText($segredo, $json, (New-Object Text.UTF8Encoding $false))
  # só o seu usuário pode ler o arquivo com o segredo
  icacls $segredo /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
}

# ---------- aparelhos ----------
Passo "Buscando aparelhos na sua conta e na rede (leva ~30 s)"
Push-Location $destino
try {
  node plugin/sincronizar.js
  if ($LASTEXITCODE -ne 0) { Falhar "A sincronização falhou (veja a mensagem acima)." }
} finally { Pop-Location }

# ---------- reiniciar o Ulanzi ----------
if (-not $NaoReiniciar) {
  $proc = Get-Process UlanziDeck -ErrorAction SilentlyContinue | Select-Object -First 1
  $exe = if ($proc -and $proc.Path) { $proc.Path } else { Join-Path ${env:ProgramFiles(x86)} 'Ulanzi Studio\UlanziDeck.exe' }
  if (Test-Path $exe) {
    Passo "Reiniciando o Ulanzi Studio"
    Get-Process UlanziDeck -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Seconds 3
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
      Where-Object { $_.CommandLine -like "*$NOME*" } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Process $exe
  } else {
    Write-Host "Abra o Ulanzi Studio para carregar o plugin." -ForegroundColor Yellow
  }
}

Write-Host "`nPronto! No Ulanzi Studio, procure a categoria 'Casa' e arraste os botões para as teclas." -ForegroundColor Green
