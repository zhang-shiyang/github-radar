$conns = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
if ($conns) {
    $pids = $conns | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($procId in $pids) {
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    }
    Write-Host "GitHub Radar 后台服务已停止。" -ForegroundColor Green
} else {
    Write-Host "GitHub Radar 当前未在运行。" -ForegroundColor Yellow
}
