// Serves test-fixtures/now-playing on http://127.0.0.1:4310 so browsers report its covers to Windows.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../test-fixtures/now-playing/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".png": "image/png" };
const PORT = Number(process.env.PORT || 4310);

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^[\\/]+/, "");
  const file = join(ROOT, path || "index.html");
  if (!file.startsWith(ROOT)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(PORT, "127.0.0.1", () => console.log(`http://127.0.0.1:${PORT}/?autoplay`));
