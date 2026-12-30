import test from "node:test";
import assert from "node:assert/strict";
import { openStore, fleet } from "./store.mjs";
import { createApp } from "./app.mjs";
import { openLocal } from "../src/local.js";
import { bill, fareOf, hasLeft, momentOf, nights, presold, refundShare, seatsOf, timing } from "../shared/rules.js";

/** Both ways of keeping records: the server's database and the browser's storage. */
const box = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const KEPT = { server: (now) => openStore(":memory:", now), browser: (now) => ({ ...openLocal(fleet, box(), now), close() {} }) };
const each = (name, fn) => { for (const [k, open] of Object.entries(KEPT)) test(`${name} (${k})`, () => fn(open)); };

const [dusk, midnight] = fleet.coaches, route = fleet.routes[0];
const day = nights()[2];
const free = (c, d = day) => { const t = presold(c, route.id, d); return seatsOf(c).filter((s) => !t.has(s.id)).map((s) => s.id); };
const trip = { coach: dusk.id, route: route.id, date: day };
/** Who is travelling, for these seats. */
const who = (...seats) => ({ passengers: seats.map((seat) => ({ seat, name: "Asha", age: 31 })), contact: { phone: "98765 43210" } });

test("seat maps are complete, unique and repeatable", () => {
  for (const c of fleet.coaches) {
    const ids = seatsOf(c).map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual([...presold(c, route.id, day)], [...presold(c, route.id, day)]);
    assert.ok(free(c).length > 0, `${c.id} has free seats`);
  }
  assert.deepEqual(fleet.coaches.map((c) => seatsOf(c).length), [30, 45, 10]);
});

test("fares end in 9 and the bill adds up", () => {
  for (const c of fleet.coaches) for (const r of fleet.routes) for (const s of seatsOf(c)) assert.equal(fareOf(c, r, s) % 10, 9);
  const s = seatsOf(midnight).filter((x) => ["1A", "U1A"].includes(x.id));
  const b = bill(midnight, route, s, { insurance: true, cancellation: true, dinner: true });
  assert.equal(b.base, 1149 + 1499);
  assert.equal(b.total, b.base + 58 + 99 + 298 + Math.round(b.base * 0.05) + 49);
  assert.equal(bill(midnight, route, []).total, 0);
});

test("overnight timing rolls past midnight", () => {
  const t = timing(midnight, route);
  assert.equal(t.depart.time, "21:30");
  assert.equal(t.arrive.day, 1);
});

each("a held seat is closed to others and opens again when the hold runs out", (open) => {
  let now = Date.now();
  const s = open(() => now), [a, b] = free(dusk);
  s.hold(...Object.values(trip), "ana", [a, b]);
  assert.throws(() => s.hold(...Object.values(trip), "ben", [b]), (e) => e.status === 409 && e.extra.lost[0] === b);
  assert.ok(s.status(...Object.values(trip), "ben").held.includes(a));
  assert.ok(s.status(...Object.values(trip), "ana").mine.includes(a));
  now += 9 * 60_000;
  assert.deepEqual(s.hold(...Object.values(trip), "ben", [b]).mine, [b]);
  s.close();
});

each("booking, no double booking, cancelling frees the seat", (open) => {
  const s = open(), [a, b] = free(dusk);
  const bk = s.book("ana", { ...trip, seats: [a], board: 0, drop: 1, ...who(a), passengers: [{ seat: a, name: " Asha ", age: 31, gender: "Female" }], addons: { cancellation: true } });
  assert.match(bk.pnr, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal(bk.passengers[0].name, "Asha");
  assert.equal(bk.passengers[0].gender, "Female");
  assert.equal(bk.bill.total, bill(dusk, route, [{}], { cancellation: true }).total);
  assert.throws(() => s.book("ben", { ...trip, seats: [a, b], ...who(a, b) }), (e) => e.status === 409);
  assert.ok(!s.status(...Object.values(trip), "x").booked.includes(b), "a refused booking leaves nothing behind");
  assert.throws(() => s.cancel("ben", bk.pnr), (e) => e.status === 404);
  const c = s.cancel("ana", bk.pnr);
  assert.equal(c.status, "cancelled");
  assert.equal(c.refund, bk.bill.base + bk.bill.gst);
  assert.ok(!s.status(...Object.values(trip), "x").booked.includes(a));
  assert.ok(s.book("ben", { ...trip, seats: [a], ...who(a) }).pnr);
  s.close();
});

each("bad input is refused", (open) => {
  const s = open(), [a] = free(dusk);
  const bad = (o, code) => assert.throws(() => s.book("x", { ...trip, seats: [a], ...who(a), ...o }), (e) => e.code === code, code);
  bad({ seats: [] }, "no_seat"); bad({ seats: ["99Z"] }, "no_seat"); bad({ date: "2020-01-01" }, "bad_date");
  bad({ seats: free(dusk).slice(0, 7) }, "too_many"); bad({ contact: { phone: "12345" } }, "bad_phone");
  bad({ contact: { phone: "98765 43210", email: "nope" } }, "bad_email"); bad({ passengers: [{ seat: a, age: 400 }] }, "bad_age"); bad({ board: 9 }, "bad_stop");
  bad({ passengers: [{ seat: a, name: "  ", age: 31 }] }, "need_passenger"); bad({ passengers: [] }, "need_passenger"); bad({ contact: {} }, "need_phone");
  s.close();
});

each("a coach cannot be booked once boarding has closed", (open) => {
  const date = "2026-12-30", at = (h, m) => momentOf(date, h * 60 + m);
  assert.equal(new Date(at(18, 45)).toISOString(), "2026-12-30T13:15:00.000Z");
  assert.deepEqual([hasLeft(dusk, date, at(18, 34)), hasLeft(dusk, date, at(18, 35)), hasLeft(midnight, date, at(18, 35))], [false, true, false]);
  assert.equal(nights(at(0, 5))[0], date, "the first night follows India's date, not UTC's");
  let now = at(18, 30);
  const s = open(() => now), [a] = free(dusk, date), t = { ...trip, date, seats: [a], ...who(a) };
  assert.deepEqual(s.hold(dusk.id, route.id, date, "ana", [a]).mine, [a]);
  now = at(18, 40);
  assert.throws(() => s.book("ana", t), (e) => e.code === "left");
  s.close();
});

test("refund steps down as departure nears", () => {
  assert.deepEqual([refundShare(30), refundShare(10), refundShare(2), refundShare(10, true), refundShare(-1, true)], [0.85, 0.5, 0, 1, 0]);
});

test("the HTTP API: racing buyers, live feed, private bookings", async () => {
  const s = openStore(":memory:"), app = createApp(s);
  await new Promise((r) => app.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${app.address().port}`, [a] = free(midnight), t = { coach: midnight.id, route: route.id, date: day };
  const cookie = (n) => `nw_guest=00000000-0000-4000-8000-00000000000${n}`;
  const call = (m, p, n, b) => fetch(base + p, { method: m, headers: { cookie: cookie(n), ...(b && { "content-type": "application/json" }) }, body: b && JSON.stringify(b) });
  const live = await call("GET", `/api/live?coach=${t.coach}&route=${t.route}&date=${t.date}`, 9);
  const reader = live.body.getReader(), read = async () => JSON.parse(new TextDecoder().decode((await reader.read()).value).slice(6));
  assert.ok(!(await read()).booked.includes(a));
  const race = await Promise.all([1, 2, 3, 4, 5].map((n) => call("POST", "/api/bookings", n, { ...t, seats: [a], ...who(a) })));
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409, 409, 409, 409]);
  assert.ok((await read()).booked.includes(a), "the live feed reports the sale");
  const winner = race.findIndex((r) => r.status === 201) + 1, { pnr } = await race[winner - 1].json();
  assert.equal((await (await call("GET", "/api/bookings", winner)).json())[0].pnr, pnr);
  assert.equal((await (await call("GET", "/api/bookings", 9)).json()).length, 0);
  assert.equal((await call("POST", `/api/bookings/${pnr}/cancel`, 9)).status, 404);
  assert.equal((await fetch(base + "/api/bookings", { method: "POST", body: "x" })).status, 415);
  assert.equal((await call("GET", "/api/trips?route=nope&date=" + day, 1)).status, 404);
  await reader.cancel();
  app.closeAllConnections(); app.close(); s.close();
});
