# Security

Please report security problems privately through GitHub: **Security → Report a vulnerability**
on this repository. Do not open a public issue for them.

Most useful are ways for a plugin or skin to get out of its sandbox: reaching the network, files,
Tauri commands, other plugins or the Settings window. The sandbox is described in
[docs/plugins.md](docs/plugins.md) and [docs/skins.md](docs/skins.md).

Tonearm has no telemetry and no update check. It talks to nothing on the network.
