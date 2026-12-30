import "./styles/app.css";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.jsx";
import { arrive, boot } from "./flow.js";
import * as flow from "./flow.js";
import * as intro from "./intro.js";
import { useStore } from "./store.js";

createRoot(document.getElementById("root")).render(<App />);

boot(document.getElementById("stage"), intro.progress).then(() => intro.lift(arrive), (e) => { console.error(e); intro.fail(e); });

// a handle for the test scripts, left out of the production build
if (import.meta.env.DEV) import("gsap").then(({ default: gsap }) => Object.assign(window, { gsap, flow, store: useStore, get stage() { return flow.stage; } }));
