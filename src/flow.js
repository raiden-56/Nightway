// Every step a passenger can take. Each one moves the camera, the interface and the booking together.
import { Stage } from "./engine/index.js";
import { hasLeft, MAX_SEATS } from "../shared/rules.js";
import { api } from "./api.js";
import { COACHES, coachNow, emptyForm, get, remember, seatOf, SEATS, set, stateOf, toast, tripNow } from "./store.js";

export let stage;
const wait = (s) => new Promise((r) => setTimeout(r, stage?.reduced ? 20 : s * 1000));
/** The camera's own promise, or a little earlier, so that the interface arrives as the move settles. */
const nearly = (move, s) => Promise.race([move, wait(s)]);

const list = (ids) => (ids.length < 2 ? ids.join("") : `${ids.slice(0, -1).join(", ")} and ${ids.at(-1)}`);

// ---- start

export async function boot(canvas, onProgress) {
  stage = new Stage(canvas, {
    swipe: (d) => { if (!get().picker) turn(d); },
    seat: (s) => tapSeat(s.id),
    hover: (hover) => set({ hover }),
    walk: (walkK) => set({ walkK }),
  });
  await Promise.all([stage.load(onProgress), loadTrips()]);
  stage.setRoute(get().route);
}

export async function arrive() {
  set({ scene: "showroom" });
  const move = stage.arrive();
  await nearly(move, 0.7);
  set({ hud: "showroom" });
  await move;
  set({ moving: false });
}

// ---- showroom

let asked = 0;
export async function loadTrips() {
  const me = ++asked, { route, date } = get();
  try {
    const rows = await api.trips(route.id, date);
    if (me === asked) set({ trips: Object.fromEntries(rows.map((r) => [r.coach, r])) });
  } catch (e) { if (me === asked) { set({ trips: null }); toast(e.message, "bad"); } }
}

let queued = null;
export async function go(to, dir) {
  const { i, hud } = get();
  if (hud !== "showroom") return;
  if (stage.rolling || stage.mode !== "showroom") { queued = to === i ? null : { to, dir }; return; }
  if (to === i) return;
  const way = dir ?? (to > i ? 1 : -1);
  const move = stage.swipe(to, way);
  set({ i: to, touched: true, deck: COACHES[to].decks[0].id });
  await move;
  if (queued && get().hud === "showroom") { const q = queued; queued = null; go(q.to, q.dir); }
}
export const turn = (dir) => go((get().i + dir + COACHES.length) % COACHES.length, dir);

export function setRoute(route) {
  if (route.id === get().route.id) return;
  set({ route, form: emptyForm(route) });
  stage.setRoute(route);
  remember();
  loadTrips();
}

export function setDate(date) {
  if (date === get().date) return;
  set({ date });
  remember();
  loadTrips();
}

// ---- seats

let closeFeed = null;
function openFeed() {
  closeFeed?.();
  const trip = tripNow();
  let first = true;
  closeFeed = api.live(trip, (seats) => {
    const s = get();
    if (first) { first = false; set({ seats, picks: s.picks.length ? s.picks : seats.mine }); paint(); return; }
    if (s.paying !== null) return set({ seats });   // our own booking coming back to us
    const lost = s.picks.filter((id) => seats.booked.includes(id) || seats.held.includes(id));
    set({ seats, picks: lost.length ? s.picks.filter((id) => !lost.includes(id)) : s.picks });
    if (lost.length) toast(`${list(lost)} was just taken`, "bad");
    paint();
  }, (live) => { if (get().live !== live) set({ live }); });
}

export function paint() {
  const s = get();
  stage.setSeats(SEATS[coachNow(s).id].map((x) => stateOf(s, x.id)));
}

let saving = Promise.resolve();
/** Holds exactly the picked seats on the server. Requests run one at a time, so the last choice always wins. */
function hold() {
  const trip = tripNow();
  return (saving = saving.then(async () => {
    try {
      const seats = await api.hold(trip, get().picks);
      if (tripNow().coach === trip.coach && get().seats) set({ seats });
      return true;
    } catch (e) {
      const lost = e.lost ?? [];
      if (lost.length) {
        set((s) => ({ picks: s.picks.filter((id) => !lost.includes(id)) }));
        toast(`${list(lost)} was just taken`, "bad");
      } else toast(e.message, "bad");
      paint();
      return false;
    }
  }));
}

export async function pick(id) {
  const { picks } = get();
  if (picks.includes(id)) return true;
  if (picks.length >= MAX_SEATS) { toast(`Up to ${MAX_SEATS} seats in one booking`); return false; }
  set({ picks: [...picks, id] });
  paint();
  return hold();
}

export function unpick(id) {
  set((s) => ({ picks: s.picks.filter((x) => x !== id) }));
  paint();
  return hold();
}

export function clearPicks() {
  if (!get().picks.length) return;
  set({ picks: [] });
  paint();
  hold();
}

export function expired() {
  if (!get().picks.length || get().paying !== null) return;
  toast("Your hold ran out, so the seats are free again");
  const back = get().scene === "checkout";
  clearPicks();
  if (back) toSeats();
}

/** A tap on a seat, in the coach or on the map: sit in it, or tick it off when looking from above. */
let early = null;   // a seat tapped while the camera was still on its way
const arrived = () => { set({ moving: false }); const id = early; early = null; if (id) tapSeat(id); };

export function tapSeat(id) {
  const s = get();
  if (s.hud !== "cabin") return;
  if (s.moving) { early = id; return; }
  const at = stateOf(s, id);
  if (at === "booked") return toast(`${id} is taken`);
  if (at === "held") return toast(`Someone is booking ${id} right now`);
  if (s.view === "top") return at === "mine" ? unpick(id) : pick(id);
  sit(id);
}

// ---- inside the coach

export async function enter() {
  const s = get();
  if (s.moving || s.hud !== "showroom" || stage.rolling || stage.mode !== "showroom") return;
  if (hasLeft(coachNow(), s.date)) return toast(`${coachNow().name} has left for tonight`);
  queued = null;
  set({ scene: "cabin", hud: null, moving: true, picker: false, view: "walk", deck: coachNow().decks[0].id, sitting: null, seats: null, picks: [], walkK: 0, touched: true });
  openFeed();
  const move = stage.enter();
  await nearly(move, 4.6);
  early = null;
  set({ hud: "cabin" });
  await move;
  arrived();
}

export async function setView(view, deck = get().deck) {
  const s = get();
  if (s.moving || (view === s.view && deck === s.deck)) return;
  const only = view === "walk" && s.view === "walk";
  set({ view, deck, sitting: null });
  if (only) return;
  set({ moving: true });
  early = null;
  await stage.setView(view, deck);
  arrived();
}

export async function sit(id) {
  if (get().moving) return;
  set({ moving: true, sitting: null, hover: null });
  const seat = seatOf(coachNow().id, id), move = stage.sit(id);
  await nearly(move, 60);
  set({ sitting: id, view: "walk", deck: seat.deck, moving: false });
}

export async function stand() {
  if (get().moving || !get().sitting) return;
  set({ moving: true, sitting: null });
  early = null;
  await stage.stand();
  arrived();
}

export async function addAndStand(id) {
  const ok = await pick(id);
  if (ok) await stand();
}

export async function home(after) {
  if (get().moving) return;
  const from = get().scene;
  if (from === "showroom") return;
  const kept = get().picks;
  set({ scene: "showroom", hud: null, moving: true, sitting: null, hover: null, drawer: null });
  closeFeed?.();
  closeFeed = null;
  if (kept.length && from !== "ticket") { set({ picks: [] }); hold().then(loadTrips); toast(`${list(kept)} released`); } else loadTrips();
  const move = from === "ticket" ? stage.again() : stage.home();
  await nearly(move, from === "ticket" ? 1.3 : 2.4);
  set({ hud: "showroom", seats: null, ticket: null });
  await move;
  set({ moving: false });
  if (after !== undefined) go(after, 1);
}

// ---- checkout

export async function book(id) {
  if (get().moving) return;
  if (id && !(await pick(id))) return;
  if (!get().picks.length || get().moving) return;
  set({ scene: "checkout", hud: null, moving: true, sitting: null, hover: null, payError: null, tried: 0 });
  const move = stage.out("checkout");
  await nearly(move, 2.2);
  set({ hud: "checkout" });
  await move;
  set({ moving: false });
}

export async function toSeats() {
  if (get().moving || get().paying !== null) return;
  set({ scene: "cabin", hud: null, moving: true, view: "walk", payError: null });
  const move = stage.backInside();
  await nearly(move, 2.6);
  set({ hud: "cabin" });
  await move;
  set({ moving: false });
}

export async function pay() {
  const s = get();
  if (s.paying !== null || s.moving) return;
  set({ paying: 0, payError: null });
  const f = s.form;
  try {
    await wait(0.8);
    set({ paying: 1 });
    // card, UPI and bank details stay on this page: the server only learns which way was chosen
    const [ticket] = await Promise.all([
      api.book({
        ...tripNow(s), seats: s.picks, board: f.board, drop: f.drop, addons: f.addons, method: f.method,
        contact: { phone: f.phone.trim(), email: f.email.trim() },
        passengers: s.picks.map((seat) => { const p = f.people[seat] ?? {}; return { seat, name: (p.name ?? "").trim(), age: p.age ? Number(p.age) : null, gender: p.gender ?? null }; }),
      }),
      wait(1.0),
    ]);
    set({ paying: 2 });
    await wait(0.8);
    closeFeed?.();
    closeFeed = null;
    set({ scene: "ticket", hud: null, moving: true, ticket });
    const move = stage.depart();
    await nearly(move, 2.5);
    set({ hud: "ticket", paying: null, picks: [], form: emptyForm(s.route) });
    await move;
    set({ moving: false });
  } catch (e) {
    const lost = e.lost ?? [];
    set((x) => ({ paying: null, payError: e.message, picks: x.picks.filter((id) => !lost.includes(id)) }));
    if (lost.length) { paint(); if (!get().picks.length) { toast(e.message, "bad"); toSeats(); } }
  }
}

// ---- keys

export function onKey(e) {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  const s = get(), typing = e.target.closest?.("input, select, textarea, [role=radiogroup], dialog");
  if (s.drawer) return;
  if (e.key === "Escape") {
    if (s.picker) return set({ picker: false });
    if (typing || s.moving) return;
    if (s.sitting) return stand();
    if (s.hud === "cabin" && s.view === "top") return setView("walk");
    if (s.hud === "cabin") return home();
    if (s.hud === "checkout") return toSeats();
    return;
  }
  if (typing || s.picker) return;
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: 1, ArrowDown: -1 }[e.key];
  if (!step) return;
  if (s.hud === "showroom" && e.key.length > 7) { e.preventDefault(); if (["ArrowRight", "ArrowLeft"].includes(e.key)) turn(step); }
  else if (s.hud === "cabin" && s.view === "walk" && !s.sitting) { e.preventDefault(); stage.step(step); }
}
