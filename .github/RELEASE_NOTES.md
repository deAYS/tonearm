First release of Tonearm: a now-playing widget for Windows with five skins, three plugins, and English and Turkish.

## Install

- **Installer:** download and run `Tonearm_0.1.0_x64-setup.exe`. It is not code-signed yet, so Windows SmartScreen warns. Click **More info**, then **Run anyway**. If WebView2 is missing (rare on Windows 10, never on Windows 11), the installer downloads it from Microsoft.
- **Zip:** `Tonearm_0.1.0_x64_portable.zip` holds `tonearm.exe` and the license files, no installer. Settings still go to `%APPDATA%\Tonearm`, it needs WebView2, and Windows notifications (the Track toast plugin) only work with the installer.

Needs Windows 10 version 1809 or newer.

## Verify your download

Compare the hash with the matching line in `SHA256SUMS.txt`:

```powershell
Get-FileHash .\Tonearm_0.1.0_x64-setup.exe -Algorithm SHA256
```

## Where things are

Settings, skins and plugins live in `%APPDATA%\Tonearm`. Uninstalling keeps that folder unless you tick **Delete the application data**.
