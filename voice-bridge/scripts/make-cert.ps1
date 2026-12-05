# Tworzy certyfikat HTTPS (self-signed) dla dostepu z telefonu / Meta Quest w sieci lokalnej
# i wlacza tryb "phone" w config.json.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$certDir = Join-Path $root 'certs'
New-Item -ItemType Directory -Force -Path $certDir | Out-Null
$ips = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { $_.IPAddress })
$san = (@('DNS=localhost', "DNS=$env:COMPUTERNAME") + ($ips | ForEach-Object { "IPAddress=$_" })) -join '&'
$cert = New-SelfSignedCertificate -Subject 'CN=Voice Bridge' -TextExtension @("2.5.29.17={text}$san") `
  -CertStoreLocation 'Cert:\CurrentUser\My' -NotAfter (Get-Date).AddYears(2) -KeyExportPolicy Exportable -KeyAlgorithm RSA -KeyLength 2048
$pass = ConvertTo-SecureString -String 'voicebridge' -Force -AsPlainText
$pfx = Join-Path $certDir 'bridge.pfx'
Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $pass | Out-Null
Remove-Item "Cert:\CurrentUser\My\$($cert.Thumbprint)" -Force
$cfgPath = Join-Path $root 'config.json'
if (Test-Path $cfgPath) {
  $cfg = Get-Content $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
  if (-not $cfg.phone) { $cfg | Add-Member -NotePropertyName phone -NotePropertyValue ([pscustomobject]@{}) }
  $cfg.phone | Add-Member -NotePropertyName enabled -NotePropertyValue $true -Force
  $cfg.phone | Add-Member -NotePropertyName httpsPort -NotePropertyValue 8766 -Force
  $cfg.phone | Add-Member -NotePropertyName pfxPath -NotePropertyValue 'certs/bridge.pfx' -Force
  $cfg.phone | Add-Member -NotePropertyName pfxPassphrase -NotePropertyValue 'voicebridge' -Force
  [IO.File]::WriteAllText($cfgPath, ($cfg | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))
}
Write-Host "Certyfikat zapisany: $pfx"
Write-Host "Adresy IP: $($ips -join ', ')"
Write-Host 'Uruchom ponownie start.bat - w oknie pojawi sie adres https:// dla telefonu / Questa.'
Write-Host 'Przy pierwszym uruchomieniu Windows zapyta o zapore - zezwol na siec prywatna.'
