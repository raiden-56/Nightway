// The booking rules, used by both the server and the page, so a price or a seat can never disagree.

export const FEES = { insurance: 29, cancellation: 99, dinner: 149, convenience: 49, gst: 0.05 };
export const MAX_SEATS = 6;
export const NIGHTS = 7;
export const HOLD_MINUTES = 8;

export const seatNo = (deck, row, col) => `${deck.prefix ?? ""}${row + 1}${deck.cols[col]}`;

/** Every place in a coach. x runs nose to tail and z runs driver's side to door side, in metres. */
export function seatsOf(coach) {
  const out = [];
  const x0 = -coach.dims.L / 2;
  for (const deck of coach.decks) {
    for (let r = 0; r < deck.rows; r++) {
      deck.z.forEach((z, c) => {
        const col = deck.cols[c];
        out.push({
          id: seatNo(deck, r, c), deck: deck.id, type: deck.type, row: r, col: c,
          x: x0 + deck.start + r * deck.pitch, z,
          window: deck.window.includes(col),
          side: z > 0 ? "door" : "driver",
          extra: deck.extra ?? 0,
        });
      });
    }
  }
  return out;
}

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seats sold before this app opened: the same trip always starts from the same map. */
export function presold(coach, routeId, date) {
  const next = rng(hash(`${coach.id}|${routeId}|${date}`));
  const busy = 0.16 + next() * 0.16;
  const taken = new Set();
  for (const s of seatsOf(coach)) if (next() < busy + (s.window ? 0.07 : 0)) taken.add(s.id);
  return taken;
}

export const fareOf = (coach, route, seat) => Math.round(((coach.base + (seat?.extra ?? 0)) * route.factor) / 10) * 10 - 1;

export function bill(coach, route, seats, addons = {}) {
  const base = seats.reduce((t, s) => t + fareOf(coach, route, s), 0);
  const n = seats.length;
  const insurance = addons.insurance ? FEES.insurance * n : 0;
  const cancellation = addons.cancellation && n ? FEES.cancellation : 0;
  const dinner = addons.dinner ? FEES.dinner * n : 0;
  const gst = Math.round(base * FEES.gst);
  const convenience = n ? FEES.convenience : 0;
  return { base, insurance, cancellation, dinner, gst, convenience, total: base + insurance + cancellation + dinner + gst + convenience };
}

export const minutes = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

export function clock(mins) {
  const d = Math.floor(mins / 1440), t = ((mins % 1440) + 1440) % 1440;
  return { time: `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`, day: d };
}

export function timing(coach, route) {
  const dep = minutes(coach.departs);
  const dur = Math.round((route.km / coach.speed) * 60 / 5) * 5;
  return { depart: clock(dep), arrive: clock(dep + dur), dep, arr: dep + dur, dur, durLabel: `${Math.floor(dur / 60)}h ${String(dur % 60).padStart(2, "0")}m` };
}

/** India is 5 h 30 min ahead of UTC all year, and every date and time on the timetable is India time. */
export const IST = 330 * 60_000;
const DAY = 86_400_000;

/** The nights on sale, as YYYY-MM-DD, starting with today in India. */
export function nights(now = Date.now()) {
  return Array.from({ length: NIGHTS }, (_, i) => new Date(now + IST + i * DAY).toISOString().slice(0, 10));
}

/** The moment that lies this many minutes into a travel date. */
export const momentOf = (date, mins) => Date.parse(`${date}T00:00:00Z`) + mins * 60_000 - IST;

/** Boarding closes ten minutes before a coach leaves, and so does booking. */
export const BOARDING_CLOSES = 10;
export const hasLeft = (coach, date, now = Date.now()) => momentOf(date, minutes(coach.departs) - BOARDING_CLOSES) <= now;

/** Share of the fare returned on cancelling, by hours left before departure. */
export function refundShare(hoursLeft, covered) {
  if (hoursLeft <= 0) return 0;
  if (covered && hoursLeft >= 6) return 1;
  if (hoursLeft >= 24) return 0.85;
  if (hoursLeft >= 6) return 0.5;
  return 0;
}

export const rupees = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
