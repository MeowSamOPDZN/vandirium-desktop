# Vandirium Desktop

Vandirium, your personal AI assistant powered by MNAI 6, as a Windows desktop app.

This is the Electron wrapper for the Vandirium web app at
https://vandiriumappurlexe.vercel.app/. The app loads the live site, so it
stays current without rebuilding the installer. No auto-updater.

## Download

Get the installer from the
[releases](https://github.com/MeowSamOPDZN/vandirium-desktop/releases)
or from Google Drive:
https://drive.google.com/file/d/15oGmGayVMh0nSNA9tpD3LR8rjm2-XB4c/view?usp=drivesdk

The installer puts Vandirium in Program Files, adds Start Menu and desktop
shortcuts, and registers an uninstaller. Windows SmartScreen may warn on
first install because the installer is not yet code signed; click
"More info" then "Run anyway". Code signing via the SignPath Foundation
is in progress.

Free code signing provided by SignPath.io, certificate by SignPath Foundation.

Signing policy: only CI-built artifacts from tagged releases of this
public repo are submitted for signing; no locally-built binaries are
ever signed.

## Desktop Agent Bridge

Version 1.1.0 adds the Vandirium Desktop Agent Bridge. The web app can
control the browser, desktop screen and input, local apps and files, and
PowerShell, once the user grants task permission inside Vandirium.

`preload.js` exposes `window.vandiriumDesktop` with `getCapabilities`,
`executeAction`, `abort`, and `onStatus`. `main.js` validates the calling
origin on every `vandirium:*` IPC channel, only the hosted Vandirium app
or `http://localhost:3000` may call it. Password fields are never typed
into; the bridge pauses for the user instead.

Capabilities: `browser`, `desktop_vision`, `apps_files`, `shell`.

Browser automation uses Playwright with the user's installed Chrome or
Edge and a persistent profile, so logins stick around. Desktop input uses
nut-js with a PowerShell fallback. Shell commands run in PowerShell with
a 30 second timeout and can be aborted.

## Build it yourself

Requires Node.js 20+ and NSIS (makensis) on Windows.

```
npm install
npm run package
npm run installer
```

That produces `Vandirium-Setup-1.1.0.exe` in the repo root.

## License

MIT. See LICENSE.
