param(
  [string]$LanIp = '192.168.100.53',
  [string]$HostName = 'inventario.clinicadignidad.test'
)

$ErrorActionPreference = 'Stop'

$domain = $HostName
$projectRoot = Split-Path -Parent $PSScriptRoot
$certDir = Join-Path $projectRoot 'certs'
$keyFile = Join-Path $certDir 'inventario-key.pem'
$certFile = Join-Path $certDir 'inventario.pem'
$rootCertFile = Join-Path $certDir 'rootCA.crt'

if (-not (Get-Command mkcert -ErrorAction SilentlyContinue)) {
  Write-Host 'No se encontró mkcert. Instálalo primero con:' -ForegroundColor Yellow
  Write-Host 'winget install -e --id FiloSottile.mkcert'
  exit 1
}

New-Item -ItemType Directory -Force -Path $certDir | Out-Null

Write-Host 'Instalando la autoridad certificadora local en Windows...' -ForegroundColor Cyan
& mkcert -install
if ($LASTEXITCODE -ne 0) { throw 'mkcert -install falló. Intenta abrir PowerShell como Administrador.' }

Write-Host "Generando certificado HTTPS para $domain ..." -ForegroundColor Cyan
& mkcert -key-file $keyFile -cert-file $certFile $domain $LanIp localhost 127.0.0.1
if ($LASTEXITCODE -ne 0) { throw 'No se pudo generar el certificado HTTPS.' }

$caRoot = (& mkcert -CAROOT | Select-Object -Last 1).Trim()
$sourceRootCert = Join-Path $caRoot 'rootCA.pem'
if (-not (Test-Path $sourceRootCert)) { throw "No se encontró rootCA.pem en $caRoot" }
Copy-Item -Path $sourceRootCert -Destination $rootCertFile -Force

Write-Host ''
Write-Host 'Certificados generados correctamente:' -ForegroundColor Green
Write-Host "  Certificado: $certFile"
Write-Host "  Clave privada: $keyFile"
Write-Host "  CA pública para instalar en móviles: $rootCertFile"
Write-Host ''
Write-Host 'IMPORTANTE: comparte únicamente rootCA.pem con los teléfonos.' -ForegroundColor Yellow
Write-Host 'NUNCA compartas rootCA-key.pem ni inventario-key.pem.' -ForegroundColor Yellow
