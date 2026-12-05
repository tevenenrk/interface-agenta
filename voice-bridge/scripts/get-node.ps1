# Pobiera przenosny Node.js (LTS, win-x64) do wskazanego folderu.
param([Parameter(Mandatory = $true)][string]$Dest)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
try {
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'win-arm64' } else { 'win-x64' }
  $index = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -UseBasicParsing
  $rel = $index | Where-Object { $_.lts -and ($_.files -contains "$arch-zip") } | Select-Object -First 1
  if (-not $rel) { throw 'Nie znaleziono wersji LTS Node.js' }
  $ver = $rel.version
  $name = "node-$ver-$arch"
  $url = "https://nodejs.org/dist/$ver/$name.zip"
  $tmp = Join-Path $env:TEMP "$name.zip"
  Write-Host "Pobieram $url"
  Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing
  $ext = Join-Path $env:TEMP "vb-node-extract"
  if (Test-Path $ext) { Remove-Item $ext -Recurse -Force }
  Expand-Archive -Path $tmp -DestinationPath $ext -Force
  New-Item -ItemType Directory -Force -Path $Dest | Out-Null
  Copy-Item (Join-Path $ext "$name\node.exe") (Join-Path $Dest 'node.exe') -Force
  Remove-Item $tmp -Force
  Remove-Item $ext -Recurse -Force
  Write-Host "Node.js $ver gotowy: $Dest\node.exe"
  exit 0
} catch {
  Write-Host "Blad: $_" -ForegroundColor Red
  exit 1
}
