$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /reference:System.ServiceProcess.dll /out:Relay.exe Relay.cs
    if ($LASTEXITCODE -ne 0) { throw 'Relay build failed' }
} finally { Pop-Location }
