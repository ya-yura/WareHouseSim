import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";

const port = Number(process.env.PORT ?? 80);
const rootDir = path.resolve(process.cwd(), "dist");

const contentTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webmanifest", "application/manifest+json"],
  [".json", "application/json; charset=utf-8"],
  [".csv", "text/csv; charset=utf-8"],
  [".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]
]);

function safePathname(url) {
  const pathname = new URL(url, "http://localhost").pathname;
  const decoded = decodeURIComponent(pathname);
  return decoded === "/" ? "/index.html" : decoded;
}

async function readFileWithFallback(requestPath) {
  const normalized = path.normalize(requestPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(rootDir, normalized);

  try {
    const stats = await fs.stat(filePath);
    if (stats.isDirectory()) {
      return readFileWithFallback(path.join(normalized, "index.html"));
    }

    return {
      filePath,
      body: await fs.readFile(filePath)
    };
  } catch {
    const indexPath = path.join(rootDir, "index.html");
    return {
      filePath: indexPath,
      body: await fs.readFile(indexPath)
    };
  }
}

http
  .createServer(async (request, response) => {
    try {
      const requestPath = safePathname(request.url ?? "/");
      const { filePath, body } = await readFileWithFallback(requestPath);
      const contentType = contentTypes.get(path.extname(filePath)) ?? "application/octet-stream";
      response.writeHead(200, { "content-type": contentType });
      response.end(body);
    } catch (error) {
      response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      response.end(error instanceof Error ? error.message : "Internal Server Error");
    }
  })
  .listen(port, () => {
    console.log(`Static web server is listening on port ${port}`);
  });
