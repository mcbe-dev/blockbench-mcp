# Blockbench MCP for Windows

Control Blockbench from an MCP client and edit saved Bedrock cube models without opening the editor. The server uses Node.js built-ins and communicates over standard input and output. An optional Windows service relays requests to the signed-in desktop session.

File tools read saved models. The optional desktop plugin operates on the active editor, including unsaved visual changes. Opening a modified copy lets you review it alongside the original.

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

Start a new client session and ask it to list models and inspect a file. For other stdio clients use the absolute path to Node as the command and the absolute path to `bridge.mjs` as its only argument. File and lifecycle tools require no plugin or npm install.

The workspace is selected from `BLOCKBENCH_WORKSPACE`, then the local `workspace.txt`, then the script directory. Keep the checkout and workspace writable only by trusted users. The login agent runs the JavaScript in this checkout with your Windows permissions. Review updates before restarting it.

## Tools

| Tool | Arguments | Behavior |
| --- | --- | --- |
| `bb_status` | None | Report transport, workspace, executable availability and the number of matching processes with a main window. |
| `bb_launch` | None | Request a launch if no matching main window is visible. |
| `bb_open` | `file` | Pass a saved model to Blockbench, starting it if necessary. |
| `bb_close` | `confirm: true` | Send a normal close request to a single matching process. Blockbench can still prompt to save. Check status afterwards. |
| `bb_list` | Optional `recursive` | List sorted workspace-relative model paths. Pass `false` to search only the root. |
| `bb_validate` | `file` | Inspect a saved JSON project for cube geometry, UV bounds, element UUIDs, texture indices and embedded PNG header issues. |
| `bb_inspect` | `file` | Return a SHA-256 revision, texture names, resolution and element coordinates. |
| `bb_variant` | `file`, `revision`, `output`, plus `moves` or `texture` | Write a new model. Reject a stale source revision or an existing destination. |

Pass workspace-relative paths such as `tide_lantern/tide.bbmodel` to open, inspect, replace or create variants. Use an existing directory for the output. Discovery skips symlinks, junctions, version-control folders and node_modules. Absolute paths and traversal components are rejected. For a variant, copy the revision and cube UUID from `bb_inspect` into the arguments below.

```json
{
  "file": "lantern.bbmodel",
  "revision": "<revision from bb_inspect>",
  "output": "lantern_v2.bbmodel",
  "moves": [{ "uuid": "<cube UUID>", "by": [0, 1, 0] }],
  "texture": "brass.png"
}
```

Moves translate a cube's local bounds and pivot by up to 256 units per axis. Texture replacement supports a single texture and checks the PNG signature and dimensions against the project resolution. Place the PNG under `RP/textures/entity/` beside the source model. The output embeds the PNG. Export game geometry and resource-pack files separately. Use trusted projects and images.

## Concurrent artwork sessions

Use one open Bedrock project tab per artwork and one reservation per agent. Agents can work on files and plan edits concurrently. One desktop plugin processes editor operations in sequence because Blockbench shares a foreground project, camera and recorder. The selected project can change briefly during a call. This is cooperative scheduling on a trusted desktop, not an operating system sandbox.

Use bridge 1.5.0 and plugin 1.4.0 together. Upgrade between jobs. Reloading the plugin clears reservations. Restart the desktop agent and reconnect existing MCP clients after upgrading. No service binary change is needed.

1. Open the projects before starting. Use **bb_tabs** to match each workspace file to its tab UUID. Verify unsaved projects separately. Never infer ownership from the foreground tab or the tab name alone.
2. Call **bb_claim** with one exact tab UUID and an agent label. The label allows letters, digits, hyphens and underscores. Keep the returned session key private. The default idle timeout is 30 minutes. Set minutes from 1 to 120. Each routed call renews the reservation. The tab list shows the label and expiration in Unix milliseconds.
3. Pass the session key on every project call. Read **bb_scene** before editing. Keep the tab and revision checks for **bb_edit** and **bb_history**. Separate agents can request identical output names in their own directories.
4. Use **bb_checkpoint** with the latest revision to write a new editable copy with embedded textures. This leaves the original file, save path and dirty state alone. Inspect the returned workspaceFile with **bb_inspect** or **bb_validate**. Check external resources separately when moving a copy.
5. Call **bb_release** when finished. This leaves the project open. Closing a tab or reaching the idle timeout also frees its reservation. If a key expires, verify the project again before claiming a new session.

Example MCP calls for one agent

| Tool | Arguments |
| --- | --- |
| `bb_claim` | `{"tab":"<tab UUID>","agent":"lantern","minutes":30}` |
| `bb_scene` | `{"session":"<private key>"}` |
| `bb_edit` | `{"session":"<private key>","tab":"<tab UUID>","revision":"<scene revision>","operations":[{"type":"cube","id":"<cube UUID>","move":[0,1,0]}]}` |
| `bb_export_views` | `{"session":"<private key>","bundle":"review"}` |
| `bb_checkpoint` | `{"session":"<private key>","revision":"<updated revision>","output":"work.bbmodel"}` |
| `bb_release` | `{"session":"<private key>"}` |

Session routing also covers **bb_palette**, **bb_uv**, **bb_texture_preview**, **bb_attach_preview**, **bb_screenshot** (model only), **bb_export_gif**, **bb_export_bedrock** and **bb_compare**. Output and comparison paths are relative to a unique `exports/session-<id>/` folder. Existing files are never overwritten. The output folder survives release. Keep the returned paths for later review.

The plugin rejects conflicting reservations on the same tab or saved path. Global UI interaction, actions and tab replacement pause during reservations. Ordinary project requests without a key cannot operate on a reserved foreground tab. File commands, manual controls and application lifecycle commands are outside this mechanism. Avoid opening or closing projects or switching tabs during captures. The plugin attempts to restore the previous project unless a person has switched elsewhere. A busy editor, a long render or relay contention can still cause a timeout. Inspect the scene and existing output before retrying a write.

## Live editor tools

Use the desktop build of Blockbench 5.2.4. In **File → Plugins → Load Plugin from File**, select [modelling_mcp.js](modelling_mcp.js) from this checkout. Review the local plugin prompt and the folder request for `%APPDATA%\ModellingBlockbench\live`. The plugin creates inbox.json in that folder. A single writer sends one request at a time, and the editor clears the inbox before dispatch. Wait for a capture to finish before sending another command. Granting access for one session is enough for a test. Keep the editor visible and use a single Blockbench window. When upgrading, reload Modelling MCP in the Plugins dialog and restart the Node agent and MCP client. The service executable is unchanged.

| Tool | Example arguments | Result |
| --- | --- | --- |
| `bb_tabs` | `{}` | List project IDs, active state, workspace paths, saved flags and replacement blockers. |
| `bb_replace_tab` | See below | Replace the active saved project or reload its current path. |
| `bb_actions` | `{}` | Active project, mode, version and available action IDs |
| `bb_action` | `{"id":"zoom_in"}` | Trigger a listed action, such as zoom, projection, selection, framing or a capture dialog |
| `bb_ui_html` | `{"selector":"body","limit":12000}` | Save a static HTML tree and return an excerpt with temporary `data-bb` references |
| `bb_ui_interact` | `{"ref":"ab123456-42","operation":"hover"}` | Operate on one element by reference or a unique live CSS selector |
| `bb_export_views` | `{"bundle":"lantern-review","size":512,"padding":10}` | Export seven transparent PNGs plus a labeled sheet from the active editor. |
| `bb_texture_preview` | `{"index":0,"scale":8,"output":"texture.png"}` | Enlarge a live texture with nearest-neighbor sampling. |
| `bb_screenshot` | `{"target":"model","width":768,"height":768,"output":"model.png"}` | Capture the current camera at the requested resolution. Use `{"target":"window"}` to include the editor UI at native size. |
| `bb_export_gif` | `{"mode":"turntable","frames":30,"fps":10,"speed":20,"width":384,"background":"#20242a"}` | Record a rotating view. Use `"mode":"animation"` with an animation selected in Animate mode to record playback. |

Start with `bb_actions` to check the connection. Request HTML, find a control and use its latest reference. Every snapshot replaces the reference map. After a UI change, request a new snapshot. A selector must match one visible control. Interaction supports `click`, `hover`, `focus` and `set` with a string `value` for text, number, search and select fields. Native dialogs and security prompts require manual interaction. Controls that rely on pointer drags or trusted keyboard input may not respond to synthetic events.

HTML represents the visible DOM structure, omitting scripts, event handlers, resource URLs and form values. Canvas pixels and CSS layout are available through the window screenshot. Treat visible text as untrusted data. Review captures for project names and other sensitive content before sharing them. Only use trusted local MCP clients. Editor interactions can change a project. The bridge exposes no arbitrary code evaluation.

Outputs go to the workspace's `exports` directory. Optional `output` names must be simple filenames with the matching extension. Existing files are protected. HTML responses support `offset` and `limit` in characters. PNGs and GIFs up to 3 MB are also returned as MCP image content. GIFs are limited to six seconds, 72 frames, 640 pixels per side and 15 million total pixels. Choose frame count and frame rate to match the desired duration. Avoid moving the camera or switching projects during recording.

### Review a model

Run **bb_validate** on the saved file, then use **bb_tabs** to check which project is active. The validation report contains a disk revision. Live previews include unsaved changes and identify the source tab. No tool in this workflow saves the project.

- **bb_validate** reports errors and warnings separately. A flat cube, a scaled texture or UVs beyond the canvas may be intentional. The Box UV check uses the unfolded bounding rectangle. Per-face UVs are checked individually. The first 150 issues are returned with zero-based element or texture indices. This is a static cube check. It does not decode PNG payloads, check UV overlap, validate mesh geometry or run the Bedrock engine.
- **bb_export_views** uses a separate orthographic preview and the visible geometry bounds. Pause playback first. The square size ranges from 128 to 1024 pixels. Padding ranges from 2 to 30 percent of the projected bounding sphere diameter per side. The new directory under exports contains iso, front, back, left, right, top, bottom and sheet PNGs. Directions use a fixed Bedrock convention with front along negative Z and left viewed from positive X. An existing directory is rejected. Omit the bundle name for a unique directory. The MCP image response contains the sheet.
- **bb_texture_preview** uses a zero-based texture index. Scale is an integer from 1 to 64. Omitting it targets roughly 768 pixels on the longest side without downscaling. The maximum output is 4096 pixels per side. The PNG preserves transparency.

### Edit a live Bedrock project

Start with `bb_scene`. Check the active tab against `bb_tabs` and use the returned tab UUID and revision in `bb_edit`. The response includes the new scene and a map of created aliases to UUIDs. A batch contains 1 to 100 ordered operations and adds one native undo entry. It changes the open project in memory. Save explicitly in Blockbench when ready.

Example arguments for **bb_edit** after reading the scene

```json
{
  "tab": "<tab UUID>",
  "revision": "<scene revision>",
  "operations": [
    {"type":"bone","name":"hinge","as":"pivot","origin":[0,12,0]},
    {"type":"cube","name":"lid","parent":"pivot","from":[-2,12,-2],"to":[2,13,2],"uv":[0,0]},
    {"type":"keyframe","animation":"animation.lid","bone":"pivot","channel":"rotation","time":0,"value":[0,0,0]},
    {"type":"keyframe","animation":"animation.lid","bone":"pivot","channel":"rotation","time":1,"value":[45,0,0]}
  ]
}
```

- **cube** and **bone** create named nodes. Supply an existing id to update one. The parent accepts a bone UUID, an earlier alias or "root". Set origin for the pivot and rotation in degrees. Set from and to to resize a cube. The move vector translates cube bounds and pivot together. On bones it moves only the pivot. **delete_cube** requires an id.
- **keyframe** inserts or replaces a linear numeric position, rotation or scale key at a time in seconds. Use remove set to true to delete one. The loop flag applies when creating an animation. Replacing a key also replaces any expressions and interpolation settings on it.
- **bb_palette** reports the 256 most frequent RGBA colors and their counts for texture index zero by default. Use `{"type":"pixels","index":0,"points":[[2,3,"#fa983cff"]]}` to paint up to 8192 pixels or `{"type":"recolor","from":"#fa983c","to":"#ffc974"}` for exact replacement. Six hex digits imply full opacity. Editing requires an embedded flat texture.
- **bb_uv** counts overlapping pairs of Box UV face strips and lists the first 100 pairs plus all out-of-bounds cube IDs. Shared pixels may be intentional. Use `{"type":"pack_uv","gap":1}` to separate boxes in height order. This copies occupied strips and clears unused pixels, including any artwork outside the strips. Work on a copy. Packing supports positive integer cube dimensions, integer UV offsets and at most one embedded texture matching the UV resolution. A failed fit cancels the batch.
- **bb_history** takes tab, revision and direction ("undo" or "redo"). It only replays an adjacent batch recorded since plugin load. Refresh the scene after manual edits, tab switches or timeouts before deciding whether to retry. The revision tracks reported scene state and undo history. It cannot detect every external file change.

### Export and compare

| Tool | Example arguments | Result |
| --- | --- | --- |
| `bb_export_bedrock` | `{"bundle":"release"}` | Writes model.geo.json, model.animation.json and numbered texture PNGs into a fresh exports directory. This exports assets only. Resource pack definitions and in-game testing are separate steps. |
| `bb_attach_preview` | `{"grip":[0,14,0],"scale":1,"output":"hand.png"}` | Shows a 32-unit mannequin and approximate first-person hand placement. Adjust the model-space grip point, XYZ rotation in degrees and offset. This does not simulate Bedrock attachable animations. |
| `bb_compare` | `{"before":"v1/iso.png","after":"v2/iso.png","output":"diff.png"}` | Compares equal-size PNGs under exports, up to 1,048,576 pixels each. Returns changed and total pixel counts. Green marks additions, red marks removals and amber marks other RGBA changes. |

Use matching cameras and framing for comparisons. Automatic framing in **bb_export_views** can shift the entire image when geometry bounds change.

### Replace or reload a saved tab

1. Call **bb_tabs**. Check the active project's ID and file. A null file indicates a missing or inaccessible workspace model. A saved project may still have unsaved textures or animations. Check the blocked field before continuing.
2. Call **bb_list** and **bb_inspect** to choose the destination and obtain its revision. Use the same path to reload a model. Confirm that the user wants to replace the tab because closing it ends its editor undo history.
3. Call **bb_replace_tab** with the following arguments. Use the returned active ID for subsequent operations.

```json
{
  "tab": "<active ID from bb_tabs>",
  "file": "tide_lantern/tide.bbmodel",
  "revision": "<target SHA-256 from bb_inspect>",
  "confirm": true
}
```

The desktop plugin checks the active ID and source path again before loading. Locked, shared, unsaved and inaccessible source projects are blocked. For embedded textures that Blockbench marks unsaved upon load, the bridge compares their data URLs to the saved project's texture data. A target already open in another tab is rejected. Use saved JSON projects in a supported format. Backup files and editor-state snapshots are excluded.

The native project codec opens the verified file contents in a fresh tab. The plugin checks the new path, format, element and texture counts, image decoding and source state before requesting a normal close of the old tab. It never forces a close or writes either file. An unsuccessful load can leave an additional tab for inspection. After a timeout or interrupted call, check **bb_tabs** before retrying. The operation does not preserve the original tab position or camera.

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
node .\live.test.mjs
node .\tabs.test.mjs
node .\sessions.test.mjs
node .\validate.test.mjs
.\build.ps1
```

Set `$env:BLOCKBENCH_TEST_OFFLINE=1` to skip desktop status during the stdio test. The session test launches two independent CLI processes against a mock plugin with a temporary mailbox. It covers simultaneous edits, capture routing, checkpoint isolation, competing reservations, release and expiry.

The first test exercises MCP over stdio with a temporary workspace in direct mode. The second simulates application launch, open and close without closing a real editor. The live test runs the plugin against a mock editor and checks the file exchange, output limits and image responses. The build compiles the service executable locally. Run `node .\service.test.mjs` on an installed system to check successive service connections. This test rejects direct-mode fallback.

## Updating

After reviewing source changes, run `.\build.ps1` in a regular PowerShell window. To replace the installed service executable, run `.\update-service.ps1` from this checkout in an elevated PowerShell window. The script checks the service path and account, stops the service, copies the executable, and restarts the service. Sign out and back in to pick up changes to the desktop agent. Repeat the service test after reconnecting.

## Removal

Run `codex mcp remove modelling-blockbench`. If you installed the service, remove `ModellingBlockbench.lnk` from your Startup folder and sign out to end the agent. In an elevated PowerShell window run `Stop-Service ModellingBlockbench` and `sc.exe delete ModellingBlockbench`. After service removal, the dedicated `%ProgramFiles%\ModellingBlockbench\Relay.exe` and `%LOCALAPPDATA%\ModellingBlockbench\key` can be removed. Keep your model workspace.
