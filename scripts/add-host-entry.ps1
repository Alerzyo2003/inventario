param(
  [string]$ServerIp = '192.168.100.53',
  [string]$HostName = 'inventario.clinicadignidad.test'
)

$ErrorActionPreference = 'Stop'
$hostsFile = Join-Path $env:windir 'System32\drivers\etc\hosts'
$entry = "$ServerIp`t$HostName"

$current = Get-Content -Path $hostsFile -ErrorAction Stop
if ($current | Where-Object { $_ -match "\s$([regex]::Escape($HostName))($|\s)" }) {
  Write-Host "Ya existe una entrada para $HostName en el archivo hosts." -ForegroundColor Yellow
} else {
  Add-Content -Path $hostsFile -Value "`r`n$entry" -Encoding ascii
  Write-Host "Entrada agregada: $entry" -ForegroundColor Green
}

ipconfig /flushdns | Out-Null
Write-Host 'Caché DNS de Windows actualizada.' -ForegroundColor Green
