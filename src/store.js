import { create } from "zustand";
import fleet from "../shared/fleet.json";
import { hasLeft, bill, nights, seatsOf } from "../shared/rules.js";

export { fleet };
export const COACHES = fleet.coaches;
export const ROUTES = fleet.routes;
export const SEATS = Object.fromEntries(COACHES.map((c) => [c.id, seatsOf(c)]));
const BY_ID = Object.fromEntries(COACHES.map((c) => [c.id, new Map(SEATS[c.id].map((s) => [s.id, s]))]));
export const seatOf = (coachId, id) => BY_ID[coachId].get(id);

const remembered = (() => { try { return JSON.parse(localStorage.getItem("nightway.search")) ?? {}; } catch { return {}; } })();
const days = nights();
const running = (d) => COACHES.some((c) => !hasLeft(c, d));

export const emptyForm = (route) => ({ board: 0, drop: Math.max(0, route.drop.findIndex((d) => d[1] === 0)), people: {}, phone: "", email: "", addons: {}, method: "upi", upi: "", card: { number: "", expiry: "", cvv: "", name: "" }, bank: "" });

const first = ROUTES.find((r) => r.id === remembered.route) ?? ROUTES[0];

/**
 * scene is where the camera is, or is heading. hud is the interface now on screen, which lags
 * behind the camera a little so that one hands over to the other.
 */
export const useStore = create(() => ({
  scene: "intro", hud: null, moving: true, touched: false,
  i: 0, route: first, date: days.includes(remembered.date) && running(remembered.date) ? remembered.date : days.find(running), days,
  trips: null,
  seats: null, live: false, picks: [], view: "walk", deck: COACHES[0].decks[0].id, sitting: null, hover: null, walkK: 0,
  form: emptyForm(first), tried: 0, paying: null, payError: null,
  ticket: null,
  picker: false, drawer: null,
  toasts: [],
  logo: false,
}));

export const get = useStore.getState;
export const set = useStore.setState;

export const coachNow = (s = get()) => COACHES[s.i];
export const tripNow = (s = get()) => ({ coach: coachNow(s).id, route: s.route.id, date: s.date });
export const picked = (s) => s.picks.map((id) => seatOf(coachNow(s).id, id));
export const billNow = (s) => bill(coachNow(s), s.route, picked(s), s.form.addons);

export function stateOf(s, id) {
  if (s.picks.includes(id)) return "mine";
  if (s.seats?.booked.includes(id)) return "booked";
  if (s.seats?.held.includes(id)) return "held";
  return "free";
}

export function remember() {
  const { route, date } = get();
  try { localStorage.setItem("nightway.search", JSON.stringify({ route: route.id, date })); } catch { /* private mode */ }
}

let n = 0;
export function toast(text, tone = "info") {
  const id = ++n;
  set((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text).slice(-2), { id, text, tone }] }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 4600);
}
