$ErrorActionPreference='Stop'
$exe=Join-Path $env:ProgramFiles 'ModellingBlockbench\Relay.exe'
$svc=Get-CimInstance Win32_Service -Filter "Name='ModellingBlockbench'"
if (!$svc -or !$svc.PathName.StartsWith('"'+$exe+'" ') -or $svc.StartName -ne 'NT AUTHORITY\LocalService') {throw 'Unexpected service configuration'}
Stop-Service ModellingBlockbench
try {
    Copy-Item -LiteralPath "$PSScriptRoot\Relay.exe" -Destination $exe -Force
} finally {
    Start-Service ModellingBlockbench
}
