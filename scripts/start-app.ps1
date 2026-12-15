# Starts MongoDB (if needed), loads sample data the first time, starts the website and opens it.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$backend = Join-Path $root 'backend'

function Test-Port($p) {
    $c = New-Object System.Net.Sockets.TcpClient
    try { $c.ConnectAsync('127.0.0.1', $p).Wait(500) -and $c.Connected } catch { $false } finally { $c.Close() }
}

if (Test-Port 4000) { Write-Host "CineShelf is already running: http://localhost:4000"; Start-Process 'http://localhost:4000'; return }

& (Join-Path $PSScriptRoot 'start-mongo.ps1')

if (-not (Test-Path (Join-Path $backend 'node_modules'))) {
    Write-Host 'Installing dependencies (first time only)...'
    Push-Location $backend; npm install --no-audit --no-fund; Pop-Location
}

Push-Location $backend
node src/seed.js                       # does nothing if data already exists
$app = Start-Process node -ArgumentList 'src/server.js' -WorkingDirectory $backend -WindowStyle Minimized -PassThru
Pop-Location
Set-Content -Path (Join-Path $root 'data\app.pid') -Value $app.Id

foreach ($i in 1..20) { if (Test-Port 4000) { break }; Start-Sleep 1 }
if (-not (Test-Port 4000)) { throw "The website did not start. Run 'npm start' inside the backend folder to see the error." }
Write-Host 'CineShelf is running: http://localhost:4000'
Start-Process 'http://localhost:4000'
