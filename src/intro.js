import { set } from "./store.js";

// The opening: the logo over a thin line that fills as the coaches load. It is plain HTML, so it shows before any
// script has loaded. When everything is in, the logo travels to its place in the top bar.
const $ = (s) => document.querySelector(s);
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const began = performance.now();
let top = 0;

export function progress(p) {
  top = Math.max(top, p);
  const n = Math.round(top * 100);
  $("#intro .line i").style.transform = `scaleX(${n / 100})`;
  $("#intro .pct").textContent = `${n}%`;
  $("#intro").setAttribute("aria-valuenow", n);
}

export async function lift(arrive) {
  progress(1);
  // let the line close, even when everything was already in the cache
  await new Promise((r) => setTimeout(r, still ? 200 : Math.max(620, 1500 - (performance.now() - began))));
  const intro = $("#intro"), mark = $("#intro .mark"), to = $("#logo");
  document.body.classList.add("open");
  if (still) {
    intro.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, fill: "forwards" }).finished.then(() => intro.remove());
    set({ logo: true });
    return arrive();
  }
  const run = (el, frames, o) => el.animate(frames, { fill: "forwards", easing: "cubic-bezier(.6,0,.15,1)", ...o }).finished;
  const from = $("#intro .r").getBoundingClientRect(), goal = to.querySelector("svg").getBoundingClientRect(), box = mark.getBoundingClientRect();
  mark.style.transformOrigin = `${from.left - box.left}px ${from.top - box.top}px`;
  run($("#intro .load"), [{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: "ease" });
  run($("#intro .curtain"), [{ opacity: 1 }, { opacity: 0 }], { duration: 900, delay: 160, easing: "cubic-bezier(.4,0,.3,1)" });
  const flight = run(mark, [{ transform: "none" }, { transform: `translate(${goal.left - from.left}px, ${goal.top - from.top}px) scale(${goal.height / from.height})` }], { duration: 1100 });
  setTimeout(arrive, 200);
  await flight;
  set({ logo: true });
  requestAnimationFrame(() => requestAnimationFrame(() => intro.remove()));
}

export function fail(e) {
  $("#intro").classList.add("failed");
  $("#intro .say").textContent = /webgl|context/i.test(e.message) ? "This browser can't draw 3D. Turn on graphics acceleration, or try another browser" : "The coaches could not be loaded. Check your connection and reload the page";
}
