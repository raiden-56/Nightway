import { useEffect, useRef } from "react";
import { coachNow, ROUTES, set, useStore } from "../store.js";
import { home, setDate, setRoute, setView } from "../flow.js";
import { cx, Mark, Presence, Segmented, Wordmark } from "./bits.jsx";
import { Down, Help, Left, Right, Ticket } from "./icons.jsx";
import { dayNum, longDate, month, weekday } from "./format.js";

function RoutePill() {
  const { route, date, picker, days } = useStore();
  const ref = useRef(null);
  useEffect(() => {
    if (!picker) return;
    const away = (e) => { if (!ref.current?.contains(e.target)) set({ picker: false }); };
    addEventListener("pointerdown", away);
    return () => removeEventListener("pointerdown", away);
  }, [picker]);
  return (
    <div className="route" ref={ref}>
      <button type="button" className="chrome route-pill" aria-expanded={picker} aria-controls="picker" onClick={() => set({ picker: !picker })}>
        <span className="route-names">{route.from}<Right size={14} />{route.to}</span>
        <span className="route-date">{date === days[0] ? "Tonight, " : ""}{longDate(date)}<Down size={14} className="route-caret" /></span>
      </button>
      <Presence show={picker} ms={240}>{(on) => (
        <div id="picker" className={cx("picker panel", on && "on")}>
          <h2 className="label">Where to</h2>
          <div className="picker-routes" role="radiogroup" aria-label="Route">
            {ROUTES.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={r.id === route.id} onClick={() => setRoute(r)}>
                <span className="codes">{r.fromCode}<Right size={14} />{r.toCode}</span>
                <span>{r.from} to {r.to}</span>
                <span className="soft num">{r.km} km</span>
              </button>
            ))}
          </div>
          <h2 className="label">When</h2>
          <div className="picker-days" role="radiogroup" aria-label="Travel date">
            {days.map((d) => (
              <button key={d} type="button" role="radio" aria-checked={d === date} aria-label={longDate(d)} onClick={() => { setDate(d); set({ picker: false }); }}>
                <span>{weekday(d)}</span><b>{dayNum(d)}</b><span>{month(d)}</span>
              </button>
            ))}
          </div>
        </div>
      )}</Presence>
    </div>
  );
}

function CabinTools({ on }) {
  const s = useStore(), c = coachNow(s);
  return (
    <div className={cx("tools slot", on && "on")}>
      <Segmented label="View" value={s.view} disabled={s.moving} onChange={(v) => setView(v)} options={[{ value: "walk", label: "Walk inside" }, { value: "top", label: "Top view" }]} />
      {c.decks.length > 1 && <Segmented label="Deck" value={s.deck} disabled={s.moving} onChange={(d) => setView(s.view, d)} options={c.decks.map((d) => ({ value: d.id, label: d.label }))} />}
    </div>
  );
}

export function TopBar() {
  const { hud, logo, moving, scene } = useStore(), c = useStore((s) => coachNow(s));
  const inShow = hud === "showroom", inCabin = hud === "cabin";
  return (
    <header className={cx("bar", scene !== "intro" && "on")}>
      <div className="bar-left">
        <button type="button" id="logo" className={cx("logo chrome", logo && "landed")} aria-label="Nightway, back to the first screen" onClick={() => home()}><Mark size={22} /><Wordmark height={15.5} /></button>
        <Presence show={inCabin}>{(on) => <button type="button" className={cx("chrome ctl slot", on && "on")} disabled={moving} aria-label="All coaches" onClick={() => home()}><Left /><span>All coaches</span></button>}</Presence>
      </div>
      <div className="bar-mid">
        <Presence show={inShow}>{(on) => <div className={cx("slot", on && "on")}><RoutePill /></div>}</Presence>
        <Presence show={inCabin}>{(on) => <div className={cx("slot chrome coach-chip", on && "on")}><b>{c.name}</b><span>{c.kind}</span></div>}</Presence>
      </div>
      <div className="bar-right">
        <Presence show={inShow || hud === "ticket"}>{(on) => (
          <div className={cx("slot bar-links", on && "on")}>
            <button type="button" className="chrome ctl" onClick={() => set({ drawer: "trips" })}><Ticket /><span>My trips</span></button>
            <button type="button" className="chrome ctl square" aria-label="Help" onClick={() => set({ drawer: "help" })}><Help /></button>
          </div>
        )}</Presence>
        <Presence show={inCabin}>{(on) => <CabinTools on={on} />}</Presence>
      </div>
    </header>
  );
}
