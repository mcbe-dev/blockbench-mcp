param([Parameter(Mandatory)][string]$OwnerSid)
$ErrorActionPreference='Stop'
$sid=[Security.Principal.SecurityIdentifier]::new($OwnerSid)
$target=Join-Path $env:ProgramFiles 'ModellingBlockbench'
if (Get-Service ModellingBlockbench -ErrorAction SilentlyContinue) {throw 'Service already exists'}
if (Test-Path $target) {throw 'Destination exists'}
New-Item -ItemType Directory -Path $target | Out-Null
$exe=Join-Path $target 'Relay.exe'
Copy-Item -LiteralPath "$PSScriptRoot\Relay.exe" -Destination $exe
$cred=New-Object System.Management.Automation.PSCredential('NT AUTHORITY\LocalService',(New-Object Security.SecureString))
New-Service -Name ModellingBlockbench -DisplayName 'Blockbench Modelling Relay' -BinaryPathName ('"'+$exe+'" '+$sid.Value) -StartupType Automatic -Credential $cred
Start-Service ModellingBlockbench
