$ErrorActionPreference='Stop'
$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if (!(Get-Service ModellingBlockbench -ErrorAction SilentlyContinue)) {
    & "$PSScriptRoot\build.ps1"
    $result=Start-Process -FilePath powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList ('-NoProfile -ExecutionPolicy RemoteSigned -File "'+$PSScriptRoot+'\service.ps1" -OwnerSid '+$owner) -Wait -PassThru
    if ($result.ExitCode -ne 0) {throw "Service registration failed $($result.ExitCode)"}
}
if ((Get-Service ModellingBlockbench).Status -ne 'Running') {throw 'Service not running'}
$agent=Join-Path $env:ProgramFiles 'ModellingBlockbench\Relay.exe'
$link=Join-Path ([Environment]::GetFolderPath('Startup')) 'ModellingBlockbench.lnk'
$shortcut=(New-Object -ComObject WScript.Shell).CreateShortcut($link)
$shortcut.TargetPath=$agent
$shortcut.Arguments='--desktop "'+$PSScriptRoot+'"'
$shortcut.Save()
if (!(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.EndsWith('"' + $PSScriptRoot + '\bridge.mjs" --agent',[StringComparison]::OrdinalIgnoreCase) })) {
    Start-Process -FilePath $agent -ArgumentList $shortcut.Arguments -WindowStyle Hidden
}
Start-Sleep -Seconds 2
node "$PSScriptRoot\bridge.mjs" bb_status
if ($LASTEXITCODE -ne 0) { throw 'Relay status check failed' }
