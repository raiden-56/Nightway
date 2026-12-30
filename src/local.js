// The booking desk without a server: the same rules, with the records kept in this browser. Used by the copy on
// GitHub Pages, where every visitor has their own seats and tickets.
import { createDesk } from "../shared/desk.js";

const KEY = "nightway.desk", ME = "me";

/** Keeps the desk's records in `box`, which only needs getItem and setItem. */
export function openLocal(fleet, box, now = () => Date.now()) {
  const read = () => { try { return JSON.parse(box.getItem(KEY)) ?? { bookings: [], seats: [], holds: [] }; } catch { return { bookings: [], seats: [], holds: [] }; } };
  let open = null;   // the records being changed, while a transaction runs
  const all = () => open ?? read();
  return createDesk(fleet, {
    tx(fn) {
      open = read();
      try { const r = fn(); box.setItem(KEY, JSON.stringify(open)); return r; } finally { open = null; }
    },
    sold: (trip) => all().seats.filter((s) => s.trip === trip && s.live).map((s) => s.seat),
    holds: (trip, at) => all().holds.filter((h) => h.trip === trip && h.expires > at),
    sweep(at) { open.holds = open.holds.filter((h) => h.expires > at); },
    setHolds(trip, guest, seats, until) { open.holds = [...open.holds.filter((h) => h.guest !== guest), ...seats.map((seat) => ({ trip, seat, guest, expires: until }))]; },
    add({ trip, ...b }, rows) {
      open.bookings.push(b);
      open.seats.push(...rows.map((r) => ({ ...r, trip, pnr: b.pnr, live: true })));
      open.holds = open.holds.filter((h) => h.trip !== trip || h.guest !== b.guest);
    },
    get: (pnr) => all().bookings.find((b) => b.pnr === pnr),
    people: (pnr) => all().seats.filter((s) => s.pnr === pnr).map(({ seat, name, age, gender, fare }) => ({ seat, name, age, gender, fare })),
    mine: (guest) => all().bookings.filter((b) => b.guest === guest).reverse().slice(0, 50).map((b) => b.pnr),
    cancel(pnr, refund) {
      Object.assign(open.bookings.find((b) => b.pnr === pnr), { status: "cancelled", refund });
      for (const s of open.seats) if (s.pnr === pnr) s.live = false;
    },
  }, now);
}

/** Storage can be switched off or full. The app still works then, until the page is closed. */
function storage() {
  try { localStorage.setItem(`${KEY}.try`, "1"); localStorage.removeItem(`${KEY}.try`); return localStorage; } catch {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  }
}

/** The same calls as the server's API. */
export function localApi(fleet) {
  const desk = openLocal(fleet, storage()), feeds = new Set(), tell = () => feeds.forEach((f) => f());
  // one tab at a time, so two tabs cannot take the same seat
  const alone = (fn) => (navigator.locks ? navigator.locks.request(KEY, fn) : Promise.resolve().then(fn));
  const call = async (fn, write) => {
    try { const r = await (write ? alone(fn) : fn()); if (write) tell(); return r; } catch (e) { throw Object.assign(e, e.extra); }
  };
  addEventListener("storage", (e) => { if (e.key === KEY || e.key === null) tell(); });
  setInterval(tell, 15_000);   // holds run out quietly
  return {
    trips: (route, date) => call(() => desk.overview(route, date, ME)),
    seats: (t) => call(() => desk.status(t.coach, t.route, t.date, ME)),
    hold: (t, seats) => call(() => desk.hold(t.coach, t.route, t.date, ME, seats), true),
    book: (order) => call(() => desk.book(ME, order), true),
    bookings: () => call(() => desk.mine(ME).map((b) => ({ ...b, cancel: desk.quoteCancel(b.pnr) }))),
    cancel: (pnr) => call(() => desk.cancel(ME, pnr), true),
    live(t, onSeats, onState) {
      const f = () => { onState(true); onSeats(desk.status(t.coach, t.route, t.date, ME)); };
      const first = setTimeout(f);
      feeds.add(f);
      return () => { clearTimeout(first); feeds.delete(f); };
    },
  };
}
