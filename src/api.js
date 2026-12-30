// Talks to the booking server. Every refusal arrives as an Error with a plain message to show.
import { localApi } from "./local.js";
import fleet from "../shared/fleet.json";

/** True in the copy built for a plain file host such as GitHub Pages, where bookings stay in the visitor's browser. */
export const LOCAL = import.meta.env.MODE === "pages";

async function call(method, path, body) {
  let r;
  try {
    r = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body && JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error("Can't reach the booking server. Check your connection"), { code: "offline" });
  }
  const data = await r.json().catch(() => null);
  if (!r.ok || data === null) throw Object.assign(new Error(data?.message ?? "The booking server did not answer. Try again"), { code: data?.error ?? "server", ...data });
  return data;
}

const q = (o) => new URLSearchParams(o).toString();

export const api = LOCAL ? localApi(fleet) : {
  trips: (route, date) => call("GET", `/api/trips?${q({ route, date })}`),
  seats: (trip) => call("GET", `/api/seats?${q(trip)}`),
  hold: (trip, seats) => call("PUT", "/api/holds", { ...trip, seats }),
  book: (order) => call("POST", "/api/bookings", order),
  bookings: () => call("GET", "/api/bookings"),
  cancel: (pnr) => call("POST", `/api/bookings/${pnr}/cancel`),
  /** Live seat map. Returns a function that closes the feed. */
  live(trip, onSeats, onState) {
    const s = new EventSource(`/api/live?${q(trip)}`);
    s.onmessage = (e) => { onState(true); onSeats(JSON.parse(e.data)); };
    s.onerror = () => onState(false);   // the browser reconnects by itself
    return () => s.close();
  },
};
