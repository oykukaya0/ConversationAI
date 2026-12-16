// Vercel adapter: run the same ASP.NET Core application as the Docker image.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
let pending;
async function start() {
  const folder = fs.mkdtempSync("/tmp/desk-");
  fs.cpSync(path.resolve("runtime"),folder,{recursive:true});
  fs.chmodSync(folder + "/Server", 0o755);
  const child = spawn(folder + "/Server", [], {
    cwd: folder,
    env: {
      HOME: folder,
      PATH: process.env.PATH,
      ASPNETCORE_URLS: "http://127.0.0.1:5178",
      DESK_DEMO: "1",
      DESK_KEY: fs.readFileSync("runtime/session.key", "utf8"),
      DESK_FILES: folder,
      DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: "1",
      DOTNET_EnableDiagnostics: "0",
      Logging__LogLevel__Default: "Warning",
    },
    stdio: ["ignore", "inherit", "inherit"],
  });
  child.once("error", () => {
    pending = null;
  });
  child.once("exit", () => {
    pending = null;
  });
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) break;
    try {
      if ((await fetch("http://127.0.0.1:5178/api/info")).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 70));
  }
  child.kill();
  throw Error("Startup failed");
}
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    const route = String(req.query.route || "");
    if (
      !/^(info|tickets(\/\d+)?|demo\/(Admin|Agent|Manager)|logout)$/.test(route)
    )
      return res.status(404).end();
    if (!["GET", "POST", "PATCH", "DELETE"].includes(req.method))
      return res.status(405).end();
    if (
      req.method !== "GET" &&
      (req.headers["x-desk"] !== "1" ||
        req.headers["sec-fetch-site"] === "cross-site")
    )
      return res.status(403).end();
    const body = ["POST", "PATCH"].includes(req.method)
      ? JSON.stringify(req.body || {})
      : undefined;
    if (body?.length > 2048) return res.status(413).end();
    await (pending ??= start());
    const url = new URL("http://127.0.0.1:5178/api/" + route);
    if (req.query.revision != null)
      url.searchParams.set("revision", String(req.query.revision));
    const reply = await fetch(url, {
      method: req.method,
      body,
      headers: {
        "Content-Type": "application/json",
        "X-Desk": "1",
        Cookie: req.headers.cookie || "",
      },
    });
    const cookies = reply.headers.getSetCookie();
    if (cookies.length) res.setHeader("Set-Cookie", cookies);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.status(reply.status).end(await reply.text());
  } catch (err) {
    pending = null;
    console.error(err.message);
    res.status(503).json({ error: "Backend unavailable" });
  }
};
