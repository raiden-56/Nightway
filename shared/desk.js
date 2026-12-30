// The booking desk: every rule about holding, booking and cancelling a seat. It keeps its records through a small
// `db` object, so the same rules run on the server (SQLite) and in the browser (local storage).
import { HOLD_MINUTES, MAX_SEATS, bill, fareOf, hasLeft, momentOf, nights, presold, refundShare, seatsOf, timing } from "./rules.js";

export class Refused extends Error {
  constructor(status, code, message, extra) { super(message); Object.assign(this, { status, code, extra }); }
}

const PNR = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 signs, and nothing that can be misread: no O 0 I 1
const newPnr = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => PNR[n & 31]).join("");

/**
 * db: tx(fn)                          run fn so that all of its writes happen, or none
 *     sold(trip)                      seat ids sold on a trip
 *     holds(trip, now)                [{ seat, guest, expires }] still running
 *     sweep(now)                      forget holds that ran out
 *     setHolds(trip, guest, seats, until)   replace everything this guest holds, on any trip
 *     add(booking, seats)             save a booking and its seats, and let go of the holds behind it
 *     get(pnr), people(pnr), mine(guest)
 *     cancel(pnr, refund)             mark it cancelled and free the seats
 */
export function createDesk(fleet, db, now = () => Date.now()) {
  const coachById = new Map(fleet.coaches.map((c) => [c.id, c]));
  const routeById = new Map(fleet.routes.map((r) => [r.id, r]));
  const seatMaps = new Map(fleet.coaches.map((c) => [c.id, new Map(seatsOf(c).map((s) => [s.id, s]))]));
  const key = (coach, route, date) => `${coach}|${route}|${date}`;

  function trip(coachId, routeId, date) {
    const coach = coachById.get(coachId), route = routeById.get(routeId);
    if (!coach || !route) throw new Refused(404, "no_trip", "That coach or route does not run");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) throw new Refused(400, "bad_date", "Pick a travel date");
    return { coach, route, date, key: key(coachId, routeId, date) };
  }
  function bookable(t) {
    if (!nights(now()).includes(t.date)) throw new Refused(400, "bad_date", "Seats are on sale for the next seven nights only");
    if (hasLeft(t.coach, t.date, now())) throw new Refused(409, "left", `${t.coach.name} has closed for this night. Pick another date`);
  }

  function status(t, guest) {
    const taken = presold(t.coach, t.route.id, t.date);
    for (const seat of db.sold(t.key)) taken.add(seat);
    const mine = [], held = [];
    let expires = null;
    for (const r of db.holds(t.key, now())) {
      if (r.guest === guest) { mine.push(r.seat); expires = r.expires; } else held.push(r.seat);
    }
    const total = seatMaps.get(t.coach.id).size;
    return { booked: [...taken], held, mine, expires, total, left: total - taken.size - held.filter((s) => !taken.has(s)).length };
  }

  function pick(t, ids) {
    const map = seatMaps.get(t.coach.id);
    const list = [...new Set(Array.isArray(ids) ? ids : [])].map((id) => map.get(id));
    if (list.some((s) => !s)) throw new Refused(400, "no_seat", "That seat is not on this coach");
    if (list.length > MAX_SEATS) throw new Refused(400, "too_many", `Up to ${MAX_SEATS} seats in one booking`);
    return list;
  }

  /** Stops the sale if anyone else has one of these seats. */
  function claim(t, guest, seats) {
    db.sweep(now());
    const s = status(t, guest), gone = new Set([...s.booked, ...s.held]);
    const lost = seats.filter((x) => gone.has(x.id)).map((x) => x.id);
    if (lost.length) throw new Refused(409, "taken", `${lost.join(", ")} was just taken`, { lost });
  }

  function view(pnr) {
    const b = db.get(pnr);
    if (!b) throw new Refused(404, "no_booking", "No booking has that PNR");
    const coach = coachById.get(b.coach), route = routeById.get(b.route), t = timing(coach, route);
    const at = (mins) => momentOf(b.date, mins);
    const [bn, bo] = route.board[b.board], [dn, dof] = route.drop[b.drop];
    return {
      pnr: b.pnr, status: b.status, refund: b.refund, created: b.created, date: b.date,
      coach: { id: coach.id, name: coach.name, kind: coach.kind, plate: coach.plate },
      route: { id: route.id, from: route.from, to: route.to, fromCode: route.fromCode, toCode: route.toCode, km: route.km },
      boarding: { name: bn, at: at(t.dep + bo) }, dropping: { name: dn, at: at(t.arr + dof) },
      departs: at(t.dep), arrives: at(t.arr), duration: t.durLabel,
      passengers: db.people(pnr).map((r) => ({ ...r, type: seatMaps.get(coach.id).get(r.seat)?.type, window: seatMaps.get(coach.id).get(r.seat)?.window })),
      contact: { phone: b.phone, email: b.email }, addons: b.addons, method: b.method, bill: b.bill,
    };
  }

  function quoteCancel(pnr) {
    const b = view(pnr);
    const share = b.status === "cancelled" ? 0 : refundShare((b.departs - now()) / 3_600_000, b.addons.cancellation);
    return { share, refund: Math.round((b.bill.base + b.bill.gst) * share) };
  }

  return {
    status: (c, r, d, guest) => status(trip(c, r, d), guest),
    overview(routeId, date, guest) {
      return fleet.coaches.map((c) => { const t = trip(c.id, routeId, date), s = status(t, guest); return { coach: c.id, left: s.left, total: s.total, from: fareOf(c, t.route) }; });
    },
    /** Replace this guest's held seats on a trip. All of them are held, or none are. */
    hold(coachId, routeId, date, guest, ids) {
      const t = trip(coachId, routeId, date);
      bookable(t);
      const seats = pick(t, ids);
      return db.tx(() => {
        claim(t, guest, seats);
        db.setHolds(t.key, guest, seats.map((s) => s.id), now() + HOLD_MINUTES * 60_000);
        return status(t, guest);
      });
    },
    book(guest, o) {
      const t = trip(o.coach, o.route, o.date);
      bookable(t);
      const seats = pick(t, o.seats);
      if (!seats.length) throw new Refused(400, "no_seat", "Pick at least one seat");
      const board = Number(o.board ?? 0), drop = Number(o.drop ?? 1);
      if (!t.route.board[board] || !t.route.drop[drop]) throw new Refused(400, "bad_stop", "Pick a boarding and a dropping point");
      const people = Array.isArray(o.passengers) ? o.passengers : [];
      const clean = (v, n) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
      const rows = seats.map((s) => {
        const p = people.find((x) => x?.seat === s.id) ?? {};
        const age = p.age === "" || p.age == null ? null : Number(p.age);
        if (age !== null && !(Number.isInteger(age) && age >= 1 && age <= 120)) throw new Refused(400, "bad_age", `Check the age for seat ${s.id}`);
        const name = clean(p.name, 60);
        if (!name || age === null) throw new Refused(400, "need_passenger", `Add a name and age for seat ${s.id}`);
        return { seat: s.id, name, age, gender: ["Female", "Male", "Other"].includes(p.gender) ? p.gender : null, fare: fareOf(t.coach, t.route, s) };
      });
      const phone = clean(o.contact?.phone, 20), email = clean(o.contact?.email, 120);
      if (!phone) throw new Refused(400, "need_phone", "Add a mobile number");
      if (!/^(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$/.test(phone)) throw new Refused(400, "bad_phone", "Check the mobile number");
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Refused(400, "bad_email", "Check the email address");
      const addons = { insurance: !!o.addons?.insurance, cancellation: !!o.addons?.cancellation, dinner: !!o.addons?.dinner };
      const method = ["upi", "card", "netbanking"].includes(o.method) ? o.method : "upi";
      return view(db.tx(() => {
        claim(t, guest, seats);
        let pnr;
        do pnr = newPnr(); while (db.get(pnr));
        db.add({ pnr, guest, trip: t.key, coach: t.coach.id, route: t.route.id, date: t.date, board, drop, phone, email, addons, method, bill: bill(t.coach, t.route, seats, addons), status: "confirmed", refund: null, created: now() }, rows);
        return pnr;
      }));
    },
    booking: (pnr) => view(String(pnr).toUpperCase()),
    mine: (guest) => db.mine(guest).map(view),
    quoteCancel,
    cancel(guest, pnr) {
      const raw = db.get(String(pnr).toUpperCase());
      if (!raw || raw.guest !== guest) throw new Refused(404, "no_booking", "That booking is not on this device");
      if (raw.status === "cancelled") throw new Refused(409, "already", "This booking is already cancelled");
      const { refund } = quoteCancel(raw.pnr);
      db.tx(() => db.cancel(raw.pnr, refund));
      return view(raw.pnr);
    },
    tripKey: key,
  };
}
