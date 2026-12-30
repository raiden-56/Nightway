import { useEffect, useId, useRef, useState } from "react";
import { billNow, coachNow, picked, set, useStore } from "../store.js";
import { clock, FEES, minutes, refundShare, rupees, timing } from "../../shared/rules.js";
import { pay, toSeats, unpick } from "../flow.js";
import { cx, Presence, RoadLine, Roll } from "./bits.jsx";
import { Alert, Bank, Card, Check, Left, Lock, Phone, X } from "./icons.jsx";
import { Hold } from "./Cabin.jsx";
import { KIND, longDate, place, plural } from "./format.js";

const edit = (patch) => set((s) => ({ form: { ...s.form, ...patch }, payError: null }));
const digits = (v, n) => v.replace(/\D/g, "").slice(0, n);
const luhn = (n) => [...n].reverse().reduce((t, d, i) => { let v = +d; if (i % 2) { v *= 2; if (v > 9) v -= 9; } return t + v; }, 0) % 10 === 0;

const RULES = {
  name: (v) => v.trim().length > 1 || "Enter the full name",
  phone: (v) => !v ? "Enter a mobile number" : /^(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$/.test(v.trim()) || "Ten digits, starting with 6, 7, 8 or 9",
  email: (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) || "That address looks incomplete",
  age: (v) => !v ? "Enter age" : (+v >= 1 && +v <= 120) || "1 to 120",
  upi: (v) => !v ? "Enter a UPI ID" : /^[\w.-]{2,}@[a-z]{2,}$/i.test(v.trim()) || "UPI IDs look like name@bank",
  number: (v) => { const n = digits(v, 19); return !n ? "Enter the card number" : (n.length >= 13 && luhn(n)) || "Check the card number"; },
  expiry: (v) => { if (!v) return "Enter expiry"; const [m, y] = v.split("/").map(Number), now = new Date(); return (m >= 1 && m <= 12 && y >= 0 && v.length === 5 && new Date(2000 + y, m) > now) || "Check this date"; },
  cvv: (v) => !v ? "Enter CVV" : /^\d{3,4}$/.test(v) || "3 or 4 digits",
  bank: (v) => !!v || "Choose a bank",
};

function Field({ label, rule, value, onChange, className, ...rest }) {
  const id = useId(), [left, setLeft] = useState(false), tried = useStore((s) => s.tried);
  // an empty field is only wrong once someone has tried to pay
  const ok = rule ? rule(value) : true, bad = ok !== true && (tried > 0 || (left && !!value));
  return (
    <div className={cx("field", bad && "bad", className)}>
      <label htmlFor={id}>{label}</label>
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} onBlur={() => setLeft(true)} aria-invalid={bad || undefined} aria-describedby={bad ? id + "e" : undefined} {...rest} />
      {bad && <span className="field-error" id={id + "e"}>{ok}</span>}
    </div>
  );
}

function Stops({ title, n, stops, base, value, onChange }) {
  return (
    <fieldset className="block">
      <legend><i>{n}</i>{title}</legend>
      {stops.map(([name, off], k) => {
        const t = clock(base + off);
        return <label key={name} className="option"><input type="radio" name={title} checked={value === k} onChange={() => onChange(k)} /><span className="radio" /><span>{name}</span><span className="num soft">{t.time}{t.day > 0 && <sup>+{t.day}</sup>}</span></label>;
      })}
    </fieldset>
  );
}

const SAMPLE = [["Asha Nair", "34", "Female"], ["Rohan Kulkarni", "36", "Male"], ["Meera Nair", "61", "Female"], ["Dev Kulkarni", "8", "Male"], ["Tara Joshi", "29", "Female"], ["Imran Shaikh", "41", "Male"]];

function People() {
  const s = useStore(), seats = picked(s);
  const put = (id, k, v) => edit({ people: { ...s.form.people, [id]: { ...s.form.people[id], [k]: v } } });
  const sample = () => edit({ people: Object.fromEntries(seats.map((x, i) => [x.id, { name: SAMPLE[i][0], age: SAMPLE[i][1], gender: SAMPLE[i][2] }])), phone: "98765 43210", email: "asha@example.com", upi: "asha@okbank", card: { number: "4111 1111 1111 1111", expiry: "12/30", cvv: "123", name: "Asha Nair" }, bank: "sbi" });
  return (
    <fieldset className="block">
      <legend><i>3</i>Passengers<button type="button" className="link" onClick={sample}>Fill in sample details</button></legend>
      {seats.map((x, i) => {
        const p = s.form.people[x.id] ?? {};
        return (
          <div className="person" key={x.id}>
            <div className="person-head"><b className="tag">{x.id}</b><span className="soft">{KIND[x.type]}, {place(x).toLowerCase()}</span>{seats.length > 1 && <button type="button" className="icon-btn" aria-label={`Remove ${x.id}`} onClick={() => unpick(x.id)}><X /></button>}</div>
            <div className="person-row">
              <Field label="Full name" rule={RULES.name} value={p.name ?? ""} placeholder={`Passenger ${i + 1}`} maxLength={60} autoComplete={i ? "off" : "name"} onChange={(v) => put(x.id, "name", v)} />
              <Field label="Age" className="short" rule={RULES.age} value={p.age ?? ""} inputMode="numeric" onChange={(v) => put(x.id, "age", digits(v, 3))} />
              <div className="field gender" role="group" aria-label={`Gender for ${x.id}`}><span className="field-label">Gender</span><div>{["Female", "Male", "Other"].map((g) => <button key={g} type="button" aria-pressed={p.gender === g} onClick={() => put(x.id, "gender", p.gender === g ? null : g)}>{g}</button>)}</div></div>
            </div>
          </div>
        );
      })}
      <div className="person-row two">
        <Field label="Mobile" rule={RULES.phone} value={s.form.phone} inputMode="tel" autoComplete="tel" placeholder="98765 43210" onChange={(phone) => edit({ phone })} />
        <Field label="Email, optional" rule={RULES.email} value={s.form.email} type="email" autoComplete="email" placeholder="you@example.com" onChange={(email) => edit({ email })} />
      </div>
    </fieldset>
  );
}

function Extras() {
  const s = useStore(), a = s.form.addons, c = coachNow(s), n = s.picks.length;
  const flip = (k) => edit({ addons: { ...a, [k]: !a[k] } });
  const rows = [
    ["cancellation", "Free cancellation", `Full refund up to 6 hours before. Without it, ${refundShare(30, false) * 100}% up to a day before`, rupees(FEES.cancellation)],
    ["insurance", "Travel insurance", "Cover for the journey and your bags", `${rupees(FEES.insurance)} each`],
    ...(c.amenities.includes("Dinner") ? [] : [["dinner", "Hot dinner", "Vegetarian thali, served at the first halt", `${rupees(FEES.dinner)} each`]]),
  ];
  return (
    <fieldset className="block">
      <legend><i>4</i>Extras{c.amenities.includes("Dinner") && <span className="soft legend-note">Dinner is included on {c.name}</span>}</legend>
      {rows.map(([k, t, d, p]) => <label key={k} className="option tall"><input type="checkbox" checked={!!a[k]} onChange={() => flip(k)} /><span className="tick"><Check size={14} /></span><span><b>{t}</b><small className="soft">{d}</small></span><span className="num soft">{p}</span></label>)}
      <span className="sr">{plural(n, "seat")}</span>
    </fieldset>
  );
}

function Pay() {
  const f = useStore((s) => s.form), tried = useStore((s) => s.tried), card = (p) => edit({ card: { ...f.card, ...p } });
  return (
    <fieldset className="block">
      <legend><i>5</i>Payment</legend>
      <div className="methods" role="radiogroup" aria-label="Payment method">
        {[["upi", "UPI", Phone], ["card", "Card", Card], ["netbanking", "Net banking", Bank]].map(([k, t, I]) => <button key={k} type="button" role="radio" aria-checked={f.method === k} onClick={() => edit({ method: k })}><I />{t}</button>)}
      </div>
      <div className="method" key={f.method}>
        {f.method === "upi" && <Field label="UPI ID" rule={RULES.upi} value={f.upi} placeholder="name@bank" autoComplete="off" autoCapitalize="none" onChange={(upi) => edit({ upi })} />}
        {f.method === "card" && <>
          <Field label="Card number" rule={RULES.number} value={f.card.number} inputMode="numeric" placeholder="4111 1111 1111 1111" autoComplete="off" onChange={(v) => card({ number: digits(v, 19).replace(/(.{4})(?=.)/g, "$1 ") })} />
          <div className="person-row three">
            <Field label="Name on card" value={f.card.name} autoComplete="off" onChange={(name) => card({ name })} />
            <Field label="Expiry" rule={RULES.expiry} value={f.card.expiry} inputMode="numeric" placeholder="MM/YY" autoComplete="off" onChange={(v) => { const d = digits(v, 4); card({ expiry: d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d }); }} />
            <Field label="CVV" rule={RULES.cvv} value={f.card.cvv} inputMode="numeric" type="password" autoComplete="off" onChange={(v) => card({ cvv: digits(v, 4) })} />
          </div>
        </>}
        {f.method === "netbanking" && <div className={cx("field", tried > 0 && !f.bank && "bad")}><label htmlFor="bank">Bank</label><select id="bank" aria-invalid={(tried > 0 && !f.bank) || undefined} value={f.bank} onChange={(e) => edit({ bank: e.target.value })}><option value="">Choose your bank</option><option value="sbi">State Bank of India</option><option value="hdfc">HDFC Bank</option><option value="icici">ICICI Bank</option><option value="axis">Axis Bank</option><option value="kotak">Kotak Mahindra Bank</option></select>{tried > 0 && !f.bank && <span className="field-error">Choose a bank</span>}</div>}
      </div>
      <p className="note"><Lock size={14} />This is a demo, so nothing is charged. Payment details stay in this page and are never sent. Please don't use a real card</p>
    </fieldset>
  );
}

function Fare() {
  const s = useStore(), b = billNow(s), n = s.picks.length;
  const rows = [[plural(n, "seat"), b.base], ["GST, 5%", b.gst], ["Booking fee", b.convenience], ["Free cancellation", b.cancellation], ["Insurance", b.insurance], ["Dinner", b.dinner]].filter((r) => r[1]);
  return <dl className="fare">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{rupees(v)}</dd></div>)}</dl>;
}

const STEPS = ["Holding seats", "Checking payment", "Writing ticket"];

function valid(s) {
  const f = s.form, bad = [];
  for (const id of s.picks) {
    if (RULES.name(f.people[id]?.name ?? "") !== true) bad.push(`the name for ${id}`);
    if (RULES.age(f.people[id]?.age) !== true) bad.push(`the age for ${id}`);
  }
  if (RULES.phone(f.phone) !== true) bad.push("the mobile number");
  if (RULES.email(f.email) !== true) bad.push("the email");
  if (f.method === "upi" && RULES.upi(f.upi) !== true) bad.push("the UPI ID");
  if (f.method === "card") for (const [k, t] of [["number", "the card number"], ["expiry", "the expiry date"], ["cvv", "the CVV"]]) if (RULES[k](f.card[k]) !== true) bad.push(t);
  if (f.method === "netbanking" && !f.bank) bad.push("your bank");
  return bad;
}

export function Sheet({ on }) {
  const s = useStore(), c = coachNow(s), t = timing(c, s.route), b = billNow(s), head = useRef(null), body = useRef(null), dep = minutes(c.departs);
  useEffect(() => { if (on) head.current?.focus({ preventScroll: true }); }, [on]);
  // take people to the first thing that needs fixing
  useEffect(() => {
    const el = s.tried && body.current.querySelector("[aria-invalid]");
    if (!el) return;
    el.focus({ preventScroll: true });
    el.closest(".field").scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [s.tried]);
  const submit = (e) => {
    e.preventDefault();
    const bad = valid(s);
    if (bad.length) { set((x) => ({ tried: x.tried + 1, payError: bad.length > 1 ? `${bad.length} details need a look` : `Check ${bad[0]}` })); return; }
    pay();
  };
  const busy = s.paying !== null;
  return (
    <form className={cx("sheet panel", on && "on")} onSubmit={submit} noValidate aria-label="Review and pay">
      <header className="sheet-head">
        <h1 tabIndex={-1} ref={head}>Review and pay</h1>
        <button type="button" className="chrome ctl" disabled={busy || s.moving} onClick={toSeats}><Left />Seats</button>
      </header>
      <div className="sheet-body" ref={body} inert={busy}>
        <div className="trip">
          <div className="trip-top"><span>{c.name}, {c.kind}</span><span>{longDate(s.date)}</span></div>
          <div className="trip-line"><div><b className="num">{t.depart.time}</b><span>{s.route.from}</span></div><RoadLine label={t.durLabel} /><div className="end"><b className="num">{t.arrive.time}{t.arrive.day > 0 && <sup>+{t.arrive.day}</sup>}</b><span>{s.route.to}</span></div></div>
          <div className="trip-seats">{s.picks.map((id) => <b key={id} className="tag">{id}</b>)}<Hold /></div>
        </div>
        <Stops n="1" title="Boarding point" stops={s.route.board} base={dep} value={s.form.board} onChange={(board) => edit({ board })} />
        <Stops n="2" title="Dropping point" stops={s.route.drop} base={t.arr} value={s.form.drop} onChange={(drop) => edit({ drop })} />
        <People />
        <Extras />
        <Pay />
        <Fare />
      </div>
      <footer className="sheet-foot">
        {s.payError && <p className="error" role="alert"><Alert />{s.payError}</p>}
        <div className={cx("foot-row", busy && "busy")}>
          <div className="foot-pay" inert={busy}><div><span className="label">To pay</span><Roll className="big" value={rupees(b.total)} /></div><button type="submit" className="cta" disabled={s.moving || !s.picks.length}>Pay {rupees(b.total)}</button></div>
          <ol className="steps" aria-live="polite" aria-hidden={!busy}>{STEPS.map((x, k) => <li key={x} className={cx(busy && k < s.paying && "done", k === s.paying && "now")}><span className="step-dot"><Check size={12} /></span>{x}</li>)}</ol>
        </div>
      </footer>
    </form>
  );
}

export const Checkout = () => { const hud = useStore((s) => s.hud); return <Presence show={hud === "checkout"} ms={620}>{(on) => <Sheet on={on} />}</Presence>; };
