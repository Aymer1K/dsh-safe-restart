# dsh-safe-restart

A Windows restart and plugin recovery bundle for DeepSeek Harness Desktop and local `dsh web`. Click **↻** to restart immediately. Right-click to enter Safe Mode, restore plugins or roll back profile changes.

[中文说明](README.md) · [MIT license](LICENSE)

## Install into a profile

Use Node.js 20 or later. Keep this checkout at a permanent location. Close the affected DSH instance and run either registration command from the repository root.

```powershell
node bin/cli.mjs install-profile --profile=desktop
node bin/cli.mjs install-profile --profile=web
```

Registration snapshots the profile, adds a local `file:` dependency and creates a package-directory junction in its `node_modules`. Moving the checkout breaks the junction. Registration reports a conflict if another copy occupies the package path. Launch DSH again to load the bundle. `DSH_HOME` selects the data root and defaults to `.dsh` in the user’s home directory. Profile commands default to `desktop`.

## Restart controls

The renderer defaults to Chinese. To use English, run `localStorage.setItem('dsh-safe-restart:lang', 'en')` in the DSH page’s developer console and reload. Remove that key and reload to return to Chinese. The tray entries added by the plugin always use Chinese.

Both the context menu and the tray ask for confirmation before entering Safe Mode, with Cancel selected by default. The amber **Safe Mode active** pill offers **Restore & restart**. Restarts from the caption button, its menu, or the pill open a centered card describing the operation. After two seconds it shows a handoff status, and the page reloads when the new instance is ready. If the restart request fails, the card closes, a toast shows the reason, and the console logs a warning prefixed with `[dsh-safe-restart]`.

The Desktop button tracks the area immediately left of the Windows caption controls. The web button sits at the top right. An ordinary click keeps the current isolation settings. The amber dot and tooltip identify Safe Mode or quarantined bundles. **Restore Normal Mode & Restart** clears both kinds of isolation.

Use the arrow keys to navigate the context menu and Escape to close it. **Plugin Safety & Crash Recovery** shows mode, boot health, tray patch connection and consecutive failures in status badges. The lists below show active and quarantined bundles, snapshots with their reasons and timestamps, and recent crash diagnoses. Disable, restore and rollback actions write the profile immediately. Restart to load the resulting plugin set.

### Install or revert the Desktop tray patch

The patch targets the verified Electron main-process anchors in DSH v44.11.5 with `@deepseek-ai/dsh-desktop` 0.2.3-alpha.2. Replace the example directory with the installation containing `resources\app.asar`.

```powershell
$installDir = 'C:\Apps\DeepSeek Harness'
node bin/cli.mjs patch status "--install=$installDir"
node bin/cli.mjs patch dry-run "--install=$installDir"
node bin/cli.mjs patch build "--install=$installDir"
```

`dry-run` validates the anchors and rebuilt archive in memory. `build` writes `app.asar.orig`, the candidate `app.asar.dsh-safe-restart`, a hash record and a content-addressed directory of boot modules. The patcher shifts offsets, rebuilds the file and block SHA256 hashes for `lib/main.js` and reads back every packed file. Unpacked files retain their original locations.

- **Manual swap.** Exit Desktop, run `node bin/cli.mjs patch swap "--install=$installDir"` and open the application.
- **Supervised swap.** Run `node bin/cli.mjs patch detach "--install=$installDir"`. Windows WMI creates an independent worker to close Desktop, swap the archive and launch it. If the executable opens no window within 30 seconds, the worker restores the original archive and relaunches. The returned PID identifies the submitted worker. Read `resources\app.asar.dsh-safe-restart.log` for its outcome.
- **Revert.** Exit Desktop, run `node bin/cli.mjs patch revert "--install=$installDir"` and open it again. Revert checks the original backup digest. All patch commands also accept `--asar=<full archive path>`.
- **Desktop updates.** Revert before updating, archive the old backup and record, then dry-run against the updated build. Unrecognized anchors, a backup from another build or a failed candidate integrity check stop the swap. Distributions that additionally enforce an executable-embedded ASAR hash may reject a modified archive. Use the revert procedure in that case.

**Upgrading the tray patch from v1 to v2.** For v1, `patch status` reports `patched: true` and `outdated: true`. With DSH Desktop fully closed and the original backup and hash record in place, run these commands in order. Reopen Desktop after the swap succeeds.

```powershell
node bin/cli.mjs patch revert "--install=$installDir"
node bin/cli.mjs patch build "--install=$installDir"
node bin/cli.mjs patch swap "--install=$installDir"
```

### Tray lifecycle

The shell patch extends the existing `DesktopTray` menu. Its restart actions share the native `app.relaunch()` and `quitWithoutConfirmation()` sequence. DSH’s `finishQuit()` disposes the tray, destroys the old icon and closes the backend. This lets Explorer remove the old icon on each graceful restart.

The host requests the same operation over Desktop’s existing Node IPC channel. On an unpatched shell, a detached helper asks the identified parent window to close. After a timeout it checks the executable, PID and creation time again before terminating that process. It waits for the old host to exit, clears `ELECTRON_RUN_AS_NODE` and refreshes classic notification-area and overflow toolbars with `WM_MOUSEMOVE`. This fallback refresh is best-effort on Explorer versions with different notification-area controls.

## Safe boot and offline rescue

```powershell
node bin/cli.mjs status --profile=desktop
node bin/cli.mjs safe-mode on --profile=desktop
node bin/cli.mjs safe-mode off --profile=desktop
node bin/cli.mjs quarantine list --profile=desktop
node bin/cli.mjs quarantine disable example-plugin --profile=desktop
node bin/cli.mjs quarantine restore example-plugin --profile=desktop
node bin/cli.mjs quarantine restore-all --profile=desktop
node bin/cli.mjs rescue --profile=desktop
```

Safe Mode retains `@deepseek-ai/*` and `dsh-safe-restart`. These names are protected from quarantine. `safe-mode off` preserves individual quarantines. `quarantine restore-all` clears the quarantine list. Each snapshot records the original bytes of `profiles/<profile>/package.json` and `cordis.patch.yml` together with the preceding isolation state. Removing the final isolation restores comments, line endings, BOMs and absent files exactly. External edits during isolation trigger a conflict. The recovery panel can roll back a snapshot and saves a new snapshot before applying it.

Cordis filtering supports block-sequence `id`, `name` and `insert` entries and keeps configuration bodies opaque. Selective quarantine reports an error for unsupported YAML syntax. Safe Mode can temporarily clear such a patch and recover the original from its snapshot. Profile writes use interprocess locking, atomic file replacement and a replayable transaction journal. Credentials, sessions and models stay outside these operations.

`$DSH_HOME/dsh-safe-restart/` contains `boot-state.json`, `snapshots/`, `crash-history.json` and the helper’s `relaunch.log`. The patched shell checks the previous boot before starting the host. After two consecutive attempts fail to reach readiness, the third starts with plugins isolated. The host reuses the shell’s boot ID. A client mount heartbeat or 15 seconds of host stabilization marks the boot healthy. Fatal diagnostics recognize missing packages, duplicate locale namespaces and slot collisions.

If the UI cannot open, close DSH and run `rescue`. Its report covers the profile and available diagnostic logs. It repairs broken or duplicate bundle entries and enables Safe Mode when needed. An unreadable manifest can be recovered from a usable snapshot. Offline rescue also works when startup fails before the plugin can load on an unpatched installation.

## Web relaunch and API

Standalone `dsh web` captures the running Node executable, arguments, working directory and environment. A detached helper waits for the old PID and listening port to be released before relaunching. The browser polls for a new boot ID and reloads when it appears.

Routes under `/dsh-safe-restart` check the loopback connection and DSH’s connection rejection service. Every mutation requires `x-dsh-safe-restart: 1` and `Content-Type: application/json`. A supplied `Origin` must match the host URL. The Desktop proxy validates the renderer’s `dsh-app://app` origin and strips that header before forwarding the request. The host accepts the resulting originless local request with the custom header.

| Method | Suffix | Operation |
| --- | --- | --- |
| GET | `/state` | Read profile, boot ID, health and recovery records |
| POST | `/health` | Mark the current boot healthy |
| POST | `/restart` | Send `{}`, `{"safeMode":true}` or `{"restoreNormal":true}` |
| POST | `/quarantine` | Set `bundle` and `action` to `disable` or `restore` |
| POST | `/snapshot/restore` | Restore `snapshotId` or the latest snapshot if omitted |

## Development

```powershell
npm test
node bin/cli.mjs --help
```

The runtime uses Node built-ins and Windows PowerShell. Tests create temporary profiles and ASARs, execute the patched tray and IPC handlers against an Electron fixture, exercise real loopback HTTP requests and launch a detached web fixture process. Actual window creation, Explorer cleanup and WMI job-object escape require a target-machine integration check.

## Acknowledgements

Thanks to [dsh-plugin-restart](https://github.com/IHS470/dsh-plugin-restart) for the titlebar restart approach and [dsh-tray-restart](https://github.com/hxh230802/dsh-tray-restart) for the system tray restart approach.
