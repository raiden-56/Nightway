// HTTP layer: a small JSON API, a live seat feed (server-sent events) and the built site.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { createGzip } from "node:zlib";
import { Refused } from "./store.mjs";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png", ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".wasm": "application/wasm", ".ico": "image/x-icon" };

function guestOf(req, res) {
  const m = /(?:^|;\s*)nw_guest=([0-9a-f-]{36})/.exec(req.headers.cookie ?? "");
  if (m) return m[1];
  const id = randomUUID();
  res.setHeader("Set-Cookie", `nw_guest=${id}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`);
  return id;
}

async function body(req) {
  if (!/^application\/json/.test(req.headers["content-type"] ?? "")) throw new Refused(415, "bad_type", "Send JSON");
  let size = 0;
  const parts = [];
  for await (const c of req) {
    if ((size += c.length) > 32_768) throw new Refused(413, "too_big", "That request is too large");
    parts.push(c);
  }
  try { return JSON.parse(Buffer.concat(parts).toString("utf8") || "{}"); } catch { throw new Refused(400, "bad_json", "That request could not be read"); }
}

export function createApp(store, { dist } = {}) {
  const feeds = new Map(); // trip key -> Set of { res, guest, args }
  const push = (args) => {
    for (const f of feeds.get(store.tripKey(...args)) ?? []) f.res.write(`data: ${JSON.stringify(store.status(...f.args, f.guest))}\n\n`);
  };
  // holds run out quietly, so refresh every open seat map now and then
  const tick = setInterval(() => { for (const set of feeds.values()) for (const f of set) { push(f.args); break; } }, 15_000);
  tick.unref();

  const api = {
    "GET /api/trips": ({ q, guest }) => store.overview(q.get("route"), q.get("date"), guest),
    "GET /api/seats": ({ q, guest }) => store.status(q.get("coach"), q.get("route"), q.get("date"), guest),
    "PUT /api/holds": async ({ req, guest }) => {
      const b = await body(req);
      const r = store.hold(b.coach, b.route, b.date, guest, b.seats);
      push([b.coach, b.route, b.date]);
      return r;
    },
    "POST /api/bookings": async ({ req, guest, res }) => {
      const b = await body(req);
      const r = store.book(guest, b);
      res.statusCode = 201;
      push([b.coach, b.route, b.date]);
      return r;
    },
    "GET /api/bookings": ({ guest }) => store.mine(guest).map((b) => ({ ...b, cancel: store.quoteCancel(b.pnr) })),
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const send = (code, data) => {
      res.statusCode = code;
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify(data));
    };
    try {
      if (!url.pathname.startsWith("/api/")) return serve(req, res, url, dist);
      const guest = guestOf(req, res);
      if (req.method === "GET" && url.pathname === "/api/live") {
        const args = ["coach", "route", "date"].map((k) => url.searchParams.get(k));
        const first = store.status(...args, guest);
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
        res.write(`data: ${JSON.stringify(first)}\n\n`);
        const k = store.tripKey(...args), f = { res, guest, args };
        if (!feeds.has(k)) feeds.set(k, new Set());
        feeds.get(k).add(f);
        req.on("close", () => { feeds.get(k)?.delete(f); if (!feeds.get(k)?.size) feeds.delete(k); });
        return;
      }
      const cancel = /^\/api\/bookings\/([A-Za-z0-9]{8})\/cancel$/.exec(url.pathname);
      if (cancel && req.method === "POST") {
        const b = store.cancel(guest, cancel[1]);
        push([b.coach.id, b.route.id, b.date]);
        return send(200, b);
      }
      const route = api[`${req.method} ${url.pathname}`];
      if (!route) throw new Refused(404, "not_found", "Nothing here");
      const data = await route({ req, res, guest, q: url.searchParams });
      send(res.statusCode, data);
    } catch (e) {
      if (e instanceof Refused) return send(e.status, { error: e.code, message: e.message, ...e.extra });
      console.error(e);
      send(500, { error: "server", message: "Something went wrong on our side. Try again" });
    }
  });
  server.on("close", () => clearInterval(tick));
  return server;
}

function serve(req, res, url, dist) {
  if (!dist || !["GET", "HEAD"].includes(req.method)) { res.statusCode = 404; return res.end("Not found"); }
  let file = normalize(join(dist, decodeURIComponent(url.pathname)));
  if (file !== dist && !file.startsWith(dist + sep)) { res.statusCode = 403; return res.end(); }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    if (extname(url.pathname)) { res.statusCode = 404; return res.end("Not found"); }
    file = join(dist, "index.html");
  }
  const ext = extname(file);
  res.setHeader("Content-Type", TYPES[ext] ?? "application/octet-stream");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", url.pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : ext === ".html" ? "no-cache" : "public, max-age=3600");
  if (req.method === "HEAD") return res.end();
  const stream = createReadStream(file);
  if (/^\.(html|js|css|json|svg|glb)$/.test(ext) && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Vary", "Accept-Encoding");
    return stream.pipe(createGzip({ level: 6 })).pipe(res);
  }
  stream.pipe(res);
}
