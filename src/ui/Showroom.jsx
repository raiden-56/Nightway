import { COACHES, coachNow, useStore } from "../store.js";
import { hasLeft, rupees, timing } from "../../shared/rules.js";
import { enter, go, setDate, turn } from "../flow.js";
import { Amenities, cx, Dock, Presence, Roll, Segmented } from "./bits.jsx";
import { Next, Prev, Right, Star } from "./icons.jsx";
import { longDate } from "./format.js";
import { THEMES } from "../engine/theme.js";

export function Showroom() {
  const { hud, i, touched } = useStore();
  const show = hud === "showroom";
  return (
    <Presence show={show} ms={460}>{(on) => (
      <>
        <button type="button" className={cx("chrome arrow prev", on && "on")} aria-label="Previous coach" onClick={() => turn(-1)}><Prev size={20} /></button>
        <button type="button" className={cx("chrome arrow next", on && "on")} aria-label="Next coach" onClick={() => turn(1)}><Next size={20} /></button>
        <Dock on={on} className="card" aria-label={`${COACHES[i].name}, coach ${i + 1} of ${COACHES.length}`}><Card /></Dock>
        <p className={cx("hint swipe-hint", on && !touched && "on")}>Drag to bring in the next coach</p>
      </>
    )}</Presence>
  );
}

function Card() {
  const s = useStore(), c = coachNow(s), t = timing(c, s.route), gone = hasLeft(c, s.date), live = gone ? null : s.trips?.[c.id];
  const next = s.days[s.days.indexOf(s.date) + 1];
  const share = live ? live.left / live.total : 0;
  return (
    <>
      <div className="card-top">
        <div className="card-words">
          <div className="card-meta">
            <span className="num"><b>{String(s.i + 1).padStart(2, "0")}</b> / {String(COACHES.length).padStart(2, "0")}</span>
            <span className="ticks" aria-hidden="true">{COACHES.map((x, k) => <i key={x.id} className={cx(k === s.i && "now")} />)}</span>
            <span className="rating"><Star />{c.rating}<span className="soft">{c.reviews.toLocaleString("en-IN")} reviews</span></span>
          </div>
          <div className="swap" key={c.id}>
            <h1>{c.tagline[0]} <span>{c.tagline[1]}</span></h1>
            <p className="blurb">{c.blurb}</p>
            <Amenities list={c.amenities} />
          </div>
        </div>
        <Segmented label="Coach" value={c.id} onChange={(id) => go(COACHES.findIndex((x) => x.id === id))} options={COACHES.map((x) => ({ value: x.id, label: x.name, dot: THEMES[x.id].dot }))} />
        {gone
          ? <button type="button" className="cta" onClick={() => setDate(next)}>See {longDate(next)}<Right size={18} /></button>
          : <button type="button" className="cta" onClick={enter}>Step inside {c.name}<Right size={18} /></button>}
      </div>
      <dl className="figures">
        <div className="wide"><dt>Coach</dt><dd>{c.kind}</dd><dd className="soft">{c.dims.L} m, {c.dims.axles.length} axles</dd></div>
        <div className="wide"><dt>Layout</dt><dd>{c.layoutLabel}</dd><dd className="soft">{c.layoutNote}</dd></div>
        <div className="times"><dt>Departs, arrives</dt><dd><Roll value={t.depart.time} /><Right size={14} /><Roll value={t.arrive.time} />{t.arrive.day > 0 && <sup>+{t.arrive.day}</sup>}</dd><dd className="soft">{s.route.fromCode} to {s.route.toCode}</dd></div>
        <div><dt>Duration</dt><dd><Roll value={t.durLabel} /></dd><dd className="soft"><Roll value={s.route.km} /> km</dd></div>
        <div><dt>{c.id === "dawn" ? "Suites left" : "Seats left"}</dt><dd className="big">{live ? <Roll value={live.left} /> : "–"}</dd><dd className="soft meter"><span className="track" hidden={gone}><i style={{ transform: `scaleX(${share})` }} /></span>{gone ? "Left for tonight" : `of ${live?.total ?? "–"}`}</dd></div>
        <div><dt>Fare from</dt><dd className="big">{live ? <Roll value={rupees(live.from)} /> : "–"}</dd><dd className="soft">plus tax</dd></div>
      </dl>
    </>
  );
}
