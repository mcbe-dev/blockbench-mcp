# Blockbench MCP for Windows

Control Blockbench from an MCP client and edit saved Bedrock cube models without opening the editor. The server uses Node.js built-ins and communicates over standard input and output. An optional Windows service relays requests to the signed-in desktop session.

The bridge reads saved files. Unsaved tabs, live selections and the editor undo stack are outside its scope. Opening a modified copy lets you review it alongside the original.

## Quick start

Use Windows 10 or 11, Windows PowerShell 5.1 and Node.js 22.16 or newer. The desktop tools expect Blockbench at `%LOCALAPPDATA%\Programs\Blockbench\Blockbench.exe`. File tools also work with the editor closed.

Run these commands in PowerShell, replacing the example workspace with an existing folder containing your models.

```powershell
git clone https://github.com/mcbe-dev/blockbench-mcp.git
Set-Location blockbench-mcp
$workspace = (Resolve-Path 'D:\Models').Path
Set-Content -LiteralPath .\workspace.txt -Value $workspace -Encoding UTF8
node .\bridge.mjs bb_status
node .\bridge.mjs bb_list
codex mcp add modelling-blockbench -- (Get-Command node.exe).Source "$PWD\bridge.mjs"
```

Start a new client session and ask it to list models and inspect a file. For other stdio clients use the absolute path to Node as the command and the absolute path to `bridge.mjs` as its only argument. No npm install or Blockbench plugin is required.

The workspace is selected from `BLOCKBENCH_WORKSPACE`, then the local `workspace.txt`, then the script directory. Keep the checkout and workspace writable only by trusted users. The login agent runs the JavaScript in this checkout with your Windows permissions. Review updates before restarting it.

## Tools

| Tool | Arguments | Behavior |
| --- | --- | --- |
| `bb_status` | None | Report transport, workspace, executable availability and the number of matching processes with a main window. |
| `bb_launch` | None | Request a launch if no matching main window is visible. |
| `bb_open` | `file` | Pass a saved model to Blockbench, starting it if necessary. |
| `bb_close` | `confirm: true` | Send a normal close request to a single matching process. Blockbench can still prompt to save. Check status afterwards. |
| `bb_list` | None | List matching names at the workspace root. |
| `bb_inspect` | `file` | Return a SHA-256 revision, texture names, resolution and element coordinates. |
| `bb_variant` | `file`, `revision`, `output`, plus `moves` or `texture` | Write a new model. Reject a stale source revision or an existing destination. |

Use simple filenames such as `lantern.bbmodel` with ASCII letters, numbers, underscores and hyphens. Paths and subfolders are rejected. For a variant, copy the revision and cube UUID from `bb_inspect` into the arguments below.

```json
{
  "file": "lantern.bbmodel",
  "revision": "<revision from bb_inspect>",
  "output": "lantern_v2.bbmodel",
  "moves": [{ "uuid": "<cube UUID>", "by": [0, 1, 0] }],
  "texture": "brass.png"
}
```

Moves translate a cube's local bounds and pivot by up to 256 units per axis. Texture replacement supports a single texture and checks the PNG signature and dimensions against the project resolution. Place the PNG under `RP/textures/entity/` in the workspace. The output embeds the PNG. Export game geometry and resource-pack files separately. Use trusted projects and images.

## Optional boot service

In a normal PowerShell session, run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\install.ps1`. Approve the Windows elevation request for service registration. This uses the .NET Framework 4.x compiler and expects Node at `%ProgramFiles%\nodejs\node.exe`. Keep the checkout at its installed path.

1. Windows starts the **ModellingBlockbench** service as LocalService at boot. The service relays one request at a time over two local named pipes. It opens no TCP listener.
2. A per-user Startup shortcut starts a hidden Node agent at sign-in. The agent handles file and window operations in that user's session. Blockbench itself opens only on request. See [Microsoft's interactive service guidance](https://learn.microsoft.com/en-us/windows/win32/services/interactive-services).
3. The stdio client connects to the relay. Pipe permissions include the installing user and service identity, and deny network access. The client and agent share a local key under `%LOCALAPPDATA%\ModellingBlockbench`. Other processes running as that user are inside the trust boundary.

Check the service and the end-to-end connection independently.

```powershell
Get-CimInstance Win32_Service -Filter "Name='ModellingBlockbench'" |
    Select-Object State, StartMode, StartName
node .\bridge.mjs bb_status
```

Expect `Running`, `Auto`, `LocalService` and `transport: service`. The service requires a signed-in agent to process requests. If its pipe is absent, the stdio process can run directly. Set `BLOCKBENCH_DIRECT=1` to explicitly use direct mode for another workspace. If the agent is offline, run the installer again from the original checkout after sign-in. Restart the agent after changing its workspace or code. A launch or close response acknowledges the request only. Wait for startup to finish or handle any save prompt before checking again.

## Tests

```powershell
node .\test.mjs
node .\desktop.test.mjs
.\build.ps1
```

The first test exercises MCP over stdio with a temporary workspace in direct mode. The second simulates application launch, open and close without closing a real editor. The build compiles the service executable locally. Run `node .\service.test.mjs` on an installed system to check successive service connections. This test rejects direct-mode fallback.

## Updating

After reviewing source changes, run `.\build.ps1` in a regular PowerShell window. To replace the installed service executable, run `.\update-service.ps1` from this checkout in an elevated PowerShell window. The script checks the service path and account, stops the service, copies the executable, and restarts the service. Sign out and back in to pick up changes to the desktop agent. Repeat the service test after reconnecting.

## Removal

Run `codex mcp remove modelling-blockbench`. If you installed the service, remove `ModellingBlockbench.lnk` from your Startup folder and sign out to end the agent. In an elevated PowerShell window run `Stop-Service ModellingBlockbench` and `sc.exe delete ModellingBlockbench`. After service removal, the dedicated `%ProgramFiles%\ModellingBlockbench\Relay.exe` and `%LOCALAPPDATA%\ModellingBlockbench\key` can be removed. Keep your model workspace.
