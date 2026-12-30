import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { openStore } from "./store.mjs";
import { createApp } from "./app.mjs";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const port = Number(process.env.PORT ?? 4180);
const dist = at("../dist");
if (!existsSync(dist) && !process.env.API_ONLY) console.log("No build found. Run `npm run build` first, or use `npm run dev`.");
createApp(openStore(process.env.DB ?? at("../data/nightway.db")), { dist }).listen(port, "127.0.0.1", () => console.log(`Nightway is running on http://localhost:${port}`));
