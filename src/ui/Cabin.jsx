import { useEffect, useRef, useState } from "react";
import { billNow, coachNow, seatOf, SEATS, stateOf, useStore } from "../store.js";
import { fareOf, rupees } from "../../shared/rules.js";
import { book, expired, sit, stage, tapSeat, unpick } from "../flow.js";
import { cx, Dock, Presence, Roll, useLast } from "./bits.jsx";
import { Clock, Eye, Move, Right, X } from "./icons.jsx";
import { KIND, place, plural } from "./format.js";
import { SEAT } from "../engine/theme.js";

const SAY = { free: "available", booked: "taken", held: "being booked", mine: "your pick" };

/** The deck drawn from above, nose to the left, as real buttons. */
function DeckMap() {
  const s = useStore(), c = coachNow(s), dk = c.decks.find((d) => d.id === s.deck) ?? c.decks[0], { L, W } = c.dims;
  const size = dk.type === "recliner" ? { w: 0.72, h: 0.44 } : dk.type === "berth" ? { w: 1.72, h: 0.46 } : { w: 1.78, h: 0.80 };
  const grid = useRef(null);
  const seats = SEATS[c.id].filter((x) => x.deck === dk.id);
  // arrow keys move between seats on the map
  const move = (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const at = seats.find((x) => x.id === e.target.dataset.seat);
    if (!at) return;
    const rows = [...new Set(seats.map((x) => x.z))].sort((a, b) => a - b), z = rows[rows.indexOf(at.z) + d[1]];
    const to = seats.find((x) => x.row === at.row + d[0] && x.z === (d[1] ? z : at.z));
    if (to) grid.current.querySelector(`[data-seat="${to.id}"]`)?.focus();
  };
  const me = s.walkK * 0.66 + 0.19;
  return (
    <div className="deck" ref={grid} role="group" aria-label={`${dk.label}, seat map`} onKeyDown={move}>
      <span className="deck-nose" aria-hidden="true" /><span className="deck-wheel" aria-hidden="true" /><span className="deck-door" aria-hidden="true" />
      {s.view === "walk" && <span className="deck-me" style={{ transform: `translateX(${me * 100}cqw)` }} aria-hidden="true"></span>}
      {seats.map((x, k) => {
        const st = stateOf(s, x.id);
        return (
          <button key={x.id} type="button" data-seat={x.id} data-state={st} tabIndex={k === 0 ? 0 : -1} className={cx(s.sitting === x.id && "here", s.hover?.id === x.id && "hover")}
            style={{ left: `${((x.x + L / 2) / L) * 100}%`, top: `${((x.z + W / 2) / W) * 100}%`, width: `${(size.w / L) * 100}%`, height: `${(size.h / W) * 100}%` }}
            aria-label={`${x.id}, ${KIND[x.type].toLowerCase()}, ${place(x).toLowerCase()}, ${SAY[st]}`} aria-pressed={st === "mine"} onClick={() => tapSeat(x.id)} />
        );
      })}
    </div>
  );
}

function Hold() {
  const expires = useStore((s) => (s.picks.length ? s.seats?.expires : null));
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!expires) return; setNow(Date.now()); const t = setInterval(() => { setNow(Date.now()); if (Date.now() >= expires) { clearInterval(t); expired(); } }, 1000); return () => clearInterval(t); }, [expires]);
  if (!expires) return null;
  const left = Math.max(0, Math.round((expires - now) / 1000));
  return <span className={cx("holdtime num", left < 60 && "low")}><Clock size={14} />Held for {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>;
}
export { Hold };

export function Tray() {
  const s = useStore(), c = coachNow(s), b = billNow(s), n = s.picks.length, dk = c.decks.find((d) => d.id === s.deck) ?? c.decks[0];
  const range = useRef(null);
  return (
    <>
      <div className="tray-map">
        <div className="tray-head"><span className="label">{dk.label}</span><span className="soft">{s.view === "top" ? "Tap a seat to add it" : "Tap a seat to sit in it"}</span></div>
        <DeckMap />
        <input ref={range} className="walk" type="range" min="0" max="1000" value={Math.round(s.walkK * 1000)} disabled={s.view !== "walk" || s.moving} aria-label="Walk along the aisle"
          style={{ "--k": s.walkK }} onChange={(e) => stage.walkTo(e.target.value / 1000)} />
      </div>
      <div className="tray-picks" aria-live="polite">
        {n === 0 ? (
          <><span className="label">No seats picked yet</span><p className="soft">{s.view === "top" ? "Pick up to six. They are held for you for eight minutes" : "Walk up to any seat with a green light and tap it"}</p></>
        ) : (
          <>
            <span className="label">{plural(n, "seat")} picked <Hold /></span>
            <ul className="picks">
              {s.picks.map((id) => (
                <li key={id}>
                  <button type="button" className="pick-see" onClick={() => sit(id)} disabled={s.moving} aria-label={`See the view from ${id}`}><b>{id}</b><Eye size={14} /></button>
                  <button type="button" className="pick-x" onClick={() => unpick(id)} aria-label={`Remove ${id}`}><X size={14} /></button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="tray-total">
        <div><span className="label">Fare</span><Roll className="big" value={rupees(b.base)} /></div>
        <button type="button" className="cta" disabled={!n || s.moving} onClick={() => book()}>Continue<Right size={18} /></button>
      </div>
    </>
  );
}

function Legend({ on }) {
  const s = useStore(), left = s.seats ? s.seats.left : null, held = !!s.seats?.held.length;
  return (
    <div className={cx("legend chrome slot", on && "on")}>
      {[["free", "Available"], ["booked", "Taken"], ...(held ? [["held", "Being booked"]] : []), ["mine", "Your pick"]].map(([k, t]) => <span key={k}><i style={{ background: SEAT[k] }} />{t}</span>)}
      <span className="legend-left num"><b>{left ?? "–"}</b> <span className="of">of {s.seats?.total ?? "–"} </span>left</span>
      {!s.live && s.seats && <span className="soft">Reconnecting</span>}
    </div>
  );
}

/** Follows the pointer, and only ever moves by transform. */
function Hover() {
  const { hover, moving, sitting } = useStore(), s = useStore(), ref = useRef(null), last = useLast(hover);
  useEffect(() => {
    const f = (e) => { if (ref.current) ref.current.style.transform = `translate(${Math.min(e.clientX + 18, innerWidth - 220)}px, ${Math.max(e.clientY - 66, 8)}px)`; };
    addEventListener("pointermove", f, { passive: true });
    return () => removeEventListener("pointermove", f);
  }, []);
  const on = hover && !moving && !sitting;
  return (
    <div className="hover" ref={ref} aria-hidden="true"><div className={cx("panel", on && "on")}>
      {last && seatOf(coachNow(s).id, last.id) && <><b>{last.id}</b><span>{KIND[last.type]}, {place(last).toLowerCase()}<br />{stateOf(s, last.id) === "free" ? rupees(fareOf(coachNow(s), s.route, last)) : SAY[stateOf(s, last.id)]}</span></>}
    </div></div>
  );
}

let hinted = false;
function LookHint({ on }) {
  const [show, setShow] = useState(!hinted), touch = useRef(matchMedia("(pointer: coarse)").matches);
  useEffect(() => {
    if (!on || !show) return;
    hinted = true;
    const off = () => setShow(false), t = setTimeout(off, 7000), cv = document.getElementById("stage");
    cv.addEventListener("pointerdown", off, { once: true });
    return () => { off(); clearTimeout(t); cv.removeEventListener("pointerdown", off); };
  }, [on, show]);
  return <p className={cx("hint look-hint chrome", on && show && "on")}><Move />{touch.current ? "Drag to look around, use the slider to walk" : "Drag to look around, scroll to walk"}</p>;
}

export function Cabin() {
  const { hud, sitting, moving, view, toasts } = useStore();
  const show = hud === "cabin" && !sitting;
  return (
    <>
      <Presence show={show} ms={420}>{(on) => (
        <>
          <Dock on={on} className="tray" aria-label="Seats"><Legend on={on} /><Tray /></Dock>
          <LookHint on={on && !moving && view === "walk" && !toasts.length} />
        </>
      )}</Presence>
      {hud === "cabin" && <Hover />}
    </>
  );
}
