Tonearm is a Windows desktop app built with Tauri, SolidJS and TypeScript.

## Install

- Installer: download and run the Setup exe. The installer is not code-signed yet, so Windows SmartScreen will warn. Click "More info", then "Run anyway".
- Portable: download the portable zip and unzip it, then run tonearm.exe. It needs the WebView2 runtime, which ships with Windows 11.

## Verify your download

Compare the hash of the file with the matching line in SHA256SUMS.txt:

```powershell
Get-FileHash .\file -Algorithm SHA256
```

## Settings

Settings are stored in %APPDATA%\Tonearm.
