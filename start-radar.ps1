$ErrorActionPreference = "SilentlyContinue"
$projectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$url = "http://localhost:3000"

function Test-RadarPort {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect("127.0.0.1", 3000, $null, $null)
        $ok = $iar.AsyncWaitHandle.WaitOne(300, $false)
        if ($ok -and $client.Connected) {
            $client.EndConnect($iar)
            return $true
        }
        return $false
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

# If already running, just open the browser immediately
if (Test-RadarPort) {
    Start-Process $url
    exit 0
}

Set-Location $projectDir

# Start Next.js production server silently in background
$startCmd = if (Test-Path (Join-Path $projectDir ".next\BUILD_ID")) {
    "/c npm run start"
} else {
    "/c npm run dev"
}

Start-Process -FilePath "cmd.exe" -ArgumentList $startCmd -WorkingDirectory $projectDir -WindowStyle Hidden

# Wait up to 20 seconds for localhost:3000 to become ready
for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-RadarPort) {
        break
    }
}

Start-Process $url
