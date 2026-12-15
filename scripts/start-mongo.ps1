# Starts this project's own MongoDB on port 27117 (so it never clashes with other databases on this PC).
# Data lives in the "data\db" folder inside this project.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$port = 27117

function Test-Port($p) {
    $c = New-Object System.Net.Sockets.TcpClient
    try { $c.ConnectAsync('127.0.0.1', $p).Wait(500) -and $c.Connected } catch { $false } finally { $c.Close() }
}

if (Test-Port $port) { Write-Host "MongoDB is already running on port $port."; return }

$mongod = (Get-Command mongod -ErrorAction SilentlyContinue).Source
if (-not $mongod) {
    $mongod = Get-ChildItem "C:\Program Files\MongoDB\Server\*\bin\mongod.exe" -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $mongod) { throw "mongod.exe not found. Install MongoDB Community Server first." }

$db = Join-Path $root 'data\db'
New-Item -ItemType Directory -Force -Path $db | Out-Null
$p = Start-Process -FilePath $mongod -ArgumentList "--port $port --bind_ip 127.0.0.1 --dbpath `"$db`"" -WindowStyle Minimized -PassThru
Set-Content -Path (Join-Path $root 'data\mongod.pid') -Value $p.Id

foreach ($i in 1..30) { if (Test-Port $port) { Write-Host "MongoDB started on port $port."; return }; Start-Sleep 1 }
throw "MongoDB did not start within 30 seconds."
