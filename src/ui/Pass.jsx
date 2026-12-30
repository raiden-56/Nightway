import { useEffect, useRef } from "react";
import { COACHES, coachNow, seatOf, useStore } from "../store.js";
import { fareOf, rupees, timing } from "../../shared/rules.js";
import { addAndStand, book, home, stand, unpick } from "../flow.js";
import { Barcode, cx, Mark, Presence, RoadLine, useLast } from "./bits.jsx";
import { Left, Plus, Right, X } from "./icons.jsx";
import { KIND, longDate, place } from "./format.js";

/** Tips a card toward the pointer, by a few degrees at most. */
export function useTilt() {
  const ref = useRef(null);
  useEffect(() => {
    if (!matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) return;
    let x = 0, y = 0, tx = 0, ty = 0, raf = 0;
    const step = () => {
      x += (tx - x) * 0.1;
      y += (ty - y) * 0.1;
      if (ref.current) ref.current.style.transform = `rotateX(${(-y * 3.2).toFixed(3)}deg) rotateY(${(x * 4.6).toFixed(3)}deg)`;
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.002 ? requestAnimationFrame(step) : 0;
    };
    const f = (e) => { tx = (e.clientX / innerWidth) * 2 - 1; ty = (e.clientY / innerHeight) * 2 - 1; if (!raf) raf = requestAnimationFrame(step); };
    addEventListener("pointermove", f, { passive: true });
    return () => { removeEventListener("pointermove", f); cancelAnimationFrame(raf); };
  }, []);
  return ref;
}

export function Pass({ id, on }) {
  const s = useStore(), c = coachNow(s), seat = seatOf(c.id, id), t = timing(c, s.route), tilt = useTilt(), first = useRef(null);
  const mine = s.picks.includes(id), others = s.picks.filter((x) => x !== id).length, next = (s.i + 1) % COACHES.length;
  useEffect(() => { if (on) first.current?.focus({ preventScroll: true }); }, [on]);
  if (!seat) return null;
  return (
    <section className={cx("pass-wrap", on && "on")} aria-label={`Seat ${id}`}>
      <div className="tilt"><div ref={tilt} className="paper pass">
        <div className="pass-main">
          <div className="pass-band"><span className="pass-brand"><Mark size={14} />{c.name}</span><span>{KIND[seat.type]}, {place(seat).toLowerCase()}</span></div>
          <div className="pass-route">
            <div><b className="code">{s.route.fromCode}</b><span>{s.route.from} <span className="at">{t.depart.time}</span></span></div>
            <RoadLine label={t.durLabel} />
            <div className="end"><b className="code">{s.route.toCode}</b><span>{s.route.to} <span className="at">{t.arrive.time}{t.arrive.day > 0 && ` +${t.arrive.day}`}</span></span></div>
          </div>
          <dl className="pass-facts">
            <div><dt>Date</dt><dd>{longDate(s.date)}</dd></div>
            <div><dt>Boarding</dt><dd>{s.route.board[s.form.board][0]}</dd></div>
            <div><dt>Fare</dt><dd>{rupees(fareOf(c, s.route, seat))}</dd></div>
          </dl>
        </div>
        <div className="pass-stub">
          <div className="pass-band"><span>{seat.type === "suite" ? "Suite" : seat.type === "berth" ? "Berth" : "Seat"}</span></div>
          <b className="seatno">{id}</b>
          <Barcode text={`${c.id}${id}${s.date}`} height={28} />
        </div>
      </div></div>
      <div className="pass-actions">
        <button ref={first} type="button" className="cta" disabled={s.moving} onClick={() => book(id)}>Book {id}{others > 0 ? ` and ${others} more` : ""}<Right size={18} /></button>
        {mine
          ? <button type="button" className="chrome ctl" onClick={() => unpick(id)}><X />Remove {id}</button>
          : <button type="button" className="chrome ctl" disabled={s.moving} onClick={() => addAndStand(id)}><Plus />Add and pick more</button>}
      </div>
      <div className="pass-actions quiet">
        <button type="button" className="chrome ctl" disabled={s.moving} onClick={stand}><Left />Back to the aisle</button>
        <button type="button" className="chrome ctl" disabled={s.moving} onClick={() => home(next)}>See {COACHES[next].name}<Right /></button>
      </div>
    </section>
  );
}

export function SeatPass() {
  const { hud, sitting } = useStore(), last = useLast(sitting);
  return <Presence show={hud === "cabin" && !!sitting} ms={420}>{(on) => last && <Pass id={last} on={on} />}</Presence>;
}
