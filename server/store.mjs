// The booking desk's records in SQLite. Every write that touches a seat runs in one transaction,
// and a unique index on (trip, seat) makes a double booking impossible even if two requests race.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { createDesk } from "../shared/desk.js";

export { Refused } from "../shared/desk.js";
export const fleet = JSON.parse(readFileSync(new URL("../shared/fleet.json", import.meta.url), "utf8"));

export function openStore(file, now) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS bookings (
      pnr TEXT PRIMARY KEY, guest TEXT NOT NULL, coach TEXT NOT NULL, route TEXT NOT NULL, date TEXT NOT NULL,
      board INTEGER NOT NULL, dropp INTEGER NOT NULL, phone TEXT, email TEXT, addons TEXT NOT NULL, method TEXT NOT NULL,
      bill TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed', refund INTEGER, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS seats (
      trip TEXT NOT NULL, seat TEXT NOT NULL, pnr TEXT NOT NULL REFERENCES bookings(pnr), name TEXT, age INTEGER, gender TEXT,
      fare INTEGER NOT NULL, live INTEGER NOT NULL DEFAULT 1);
    CREATE UNIQUE INDEX IF NOT EXISTS one_live_seat ON seats(trip, seat) WHERE live = 1;
    CREATE INDEX IF NOT EXISTS by_pnr ON seats(pnr);
    CREATE INDEX IF NOT EXISTS by_guest ON bookings(guest, created);
    CREATE TABLE IF NOT EXISTS holds (
      trip TEXT NOT NULL, seat TEXT NOT NULL, guest TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY (trip, seat));
  `);
  const q = Object.fromEntries(Object.entries({
    sold: "SELECT seat FROM seats WHERE trip = ? AND live = 1",
    held: "SELECT seat, guest, expires FROM holds WHERE trip = ? AND expires > ?",
    sweep: "DELETE FROM holds WHERE expires <= ?",
    hold: "INSERT INTO holds (trip, seat, guest, expires) VALUES (?, ?, ?, ?)",
    drop: "DELETE FROM holds WHERE trip = ? AND guest = ?",
    dropAll: "DELETE FROM holds WHERE guest = ?",
    book: "INSERT INTO bookings (pnr, guest, coach, route, date, board, dropp, phone, email, addons, method, bill, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    seat: "INSERT INTO seats (trip, seat, pnr, name, age, gender, fare) VALUES (?,?,?,?,?,?,?)",
    get: "SELECT * FROM bookings WHERE pnr = ?",
    people: "SELECT seat, name, age, gender, fare FROM seats WHERE pnr = ? ORDER BY rowid",
    mine: "SELECT pnr FROM bookings WHERE guest = ? ORDER BY created DESC LIMIT 50",
    cancel: "UPDATE bookings SET status = 'cancelled', refund = ? WHERE pnr = ?",
    free: "UPDATE seats SET live = 0 WHERE pnr = ?",
  }).map(([k, s]) => [k, db.prepare(s)]));

  const desk = createDesk(fleet, {
    tx(fn) {
      db.exec("BEGIN IMMEDIATE");
      try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
    sold: (trip) => q.sold.all(trip).map((r) => r.seat),
    holds: (trip, at) => q.held.all(trip, at),
    sweep: (at) => q.sweep.run(at),
    setHolds(trip, guest, seats, until) { q.dropAll.run(guest); for (const s of seats) q.hold.run(trip, s, guest, until); },
    add(b, rows) {
      q.book.run(b.pnr, b.guest, b.coach, b.route, b.date, b.board, b.drop, b.phone, b.email, JSON.stringify(b.addons), b.method, JSON.stringify(b.bill), b.created);
      for (const r of rows) q.seat.run(b.trip, r.seat, b.pnr, r.name, r.age, r.gender, r.fare);
      q.drop.run(b.trip, b.guest);
    },
    get(pnr) { const b = q.get.get(pnr); return b && { ...b, drop: b.dropp, addons: JSON.parse(b.addons), bill: JSON.parse(b.bill) }; },
    people: (pnr) => q.people.all(pnr),
    mine: (guest) => q.mine.all(guest).map((r) => r.pnr),
    cancel(pnr, refund) { q.cancel.run(refund, pnr); q.free.run(pnr); },
  }, now);
  return { ...desk, close: () => db.close() };
}
