# LG webOS Developer Mode auto-renewal script (Windows PowerShell)
# Reads session token from %USERPROFILE%\.config\webos-devmode\token
# Schedule via Windows Task Scheduler to run every 24 hours.

$ErrorActionPreference = "Stop"

$ConfigDir = Join-Path $env:USERPROFILE ".config\webos-devmode"
$TokenFile = Join-Path $ConfigDir "token"
$LogFile   = Join-Path $ConfigDir "renew.log"

if (!(Test-Path $ConfigDir)) {
    New-Item -ItemType Directory -Path $ConfigDir | Out-Null
}

function Write-Log($Message) {
    $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $line = "[$ts] $Message"
    Write-Output $line
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

if (!(Test-Path $TokenFile)) {
    Write-Log "ERROR: Token file not found at $TokenFile"
    exit 1
}

$Token = (Get-Content -Path $TokenFile -Raw).Trim()
if ([string]::IsNullOrWhiteSpace($Token)) {
    Write-Log "ERROR: Token file is empty"
    exit 1
}

$Url = "https://developer.lge.com/secure/ResetDevModeSession.dev?sessionToken=$Token"
try {
    $Resp = Invoke-RestMethod -Uri $Url -Method Get -TimeoutSec 15
    $Json = $Resp | ConvertTo-Json -Compress
    if ($Json -match '"result":"ok"') {
        Write-Log "OK: DevMode session renewed successfully ($Json)"
    } else {
        Write-Log "WARN: Unexpected response from LG server ($Json)"
    }
} catch {
    Write-Log "ERROR: Renewal request failed: $($_.Exception.Message)"
    exit 1
}
