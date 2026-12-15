# Stops only the processes this project started (by the process ids it saved).
$root = Split-Path $PSScriptRoot -Parent
foreach ($name in 'app', 'mongod') {
    $file = Join-Path $root "data\$name.pid"
    if (Test-Path $file) {
        $id = [int](Get-Content $file)
        $proc = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ($proc -and ($proc.ProcessName -in 'node', 'mongod')) { Stop-Process -Id $id -Force; Write-Host "Stopped $name (pid $id)." }
        Remove-Item $file -Force
    }
}
