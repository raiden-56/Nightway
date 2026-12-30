import { momentOf, rupees } from "../../shared/rules.js";
const at = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
const f = (o) => { const x = new Intl.DateTimeFormat("en-IN", o); return (iso) => x.format(at(iso)); };
export const weekday = f({ weekday: "short" });
export const dayNum = f({ day: "numeric" });
export const month = f({ month: "short" });
export const longDate = (iso) => `${weekday(iso)} ${dayNum(iso)} ${month(iso)}`;
export const KIND = { recliner: "Recliner", berth: "Upper berth", suite: "Private suite" };
export const place = (s) => (s.window ? "Window" : "Aisle");
export const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

const ist = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
/** A moment as India clock time, and how many days after the travel date it falls. */
export function moment(ms, date) {
  return { time: ist.format(ms), day: Math.floor((ms - momentOf(date, 0)) / 86400000) };
}
/** What a cancelled trip gave back. */
export const givenBack = (refund) => (refund ? `${rupees(refund)} refunded` : "no refund");

export const moments = (ms, date) => { const t = moment(ms, date); return t.time + (t.day > 0 ? ` +${t.day}` : ""); };
