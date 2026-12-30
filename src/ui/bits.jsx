import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BedDouble, Bath, Blanket, DoorClosed, Droplets, Lamp, PlugZap, Rows2, Utensils, Wifi } from "./icons.jsx";
import qrcode from "qrcode-generator";
import { hash, rng } from "../../shared/rules.js";
import { WORD, WORD_WIDTH } from "./wordmark.js";
import { MOON } from "../mark.js";
import { stage } from "../flow.js";

/** The moon, crossed by a road. */
export function Mark({ size = 24, ...rest }) {
  return <svg viewBox="0 0 48 48" height={size} width={size} aria-hidden="true" {...rest}><path d={MOON.join("")} fill="var(--accent)" /></svg>;
}

export function Wordmark({ height = 20 }) {
  return (
    <svg viewBox={`0 0 ${WORD_WIDTH} 80`} height={height} overflow="visible" width={(WORD_WIDTH / 80) * height} aria-hidden="true">
      {WORD.map((d, i) => <path key={i} d={d} fill="currentColor" />)}
    </svg>
  );
}

/** Keeps a block on the page while it fades away. The child gets `on`, true once it should be showing. */
export function Presence({ show, ms = 420, children }) {
  const [mounted, setMounted] = useState(show), [on, setOn] = useState(false);
  useEffect(() => {
    if (show) {
      setMounted(true);
      let b;
      const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setOn(true)); });
      return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); };
    }
    setOn(false);
    const t = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(t);
  }, [show, ms]);
  return mounted ? children(on && show) : null;
}

/** The last value that was not empty, so a panel keeps its words while it leaves. */
export function useLast(v) {
  const r = useRef(v);
  if (v !== null && v !== undefined) r.current = v;
  return r.current;
}

const cx = (...a) => a.filter(Boolean).join(" ");
export { cx };

/** Digits that roll to their next value. */
export function Roll({ value, className }) {
  const text = String(value);
  return (
    <span className={cx("roll", className)}>
      <span className="sr">{text}</span>
      <span aria-hidden="true" className="roll-in">
        {[...text].map((ch, i) => {
          const key = text.length - i;   // count from the right, so units stay units
          return /\d/.test(ch)
            ? <span key={key} className="digit"><span style={{ transform: `translateY(${-ch * 10}%)`, transitionDelay: `${Math.min(i, 5) * 28}ms` }}>{"0123456789".split("").map((d) => <i key={d}>{d}</i>)}</span></span>
            : <span key={key + ch}>{ch}</span>;
        })}
      </span>
    </span>
  );
}

/** A panel at the foot of the screen. It tells the camera how much of the view is left. */
export function Dock({ on, className, children, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (!on) return;
    const measure = () => {
      const top = document.querySelector(".bar")?.getBoundingClientRect().bottom ?? 80;
      stage?.setInsets({ l: 0, r: 0, t: Math.round(top), b: Math.round(innerHeight - ref.current.offsetTop + (ref.current.querySelector(".legend")?.offsetHeight ?? -8) + 8) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(ref.current);
    addEventListener("resize", measure);
    return () => { ro.disconnect(); removeEventListener("resize", measure); };
  }, [on]);
  return <section ref={ref} className={cx("dock panel", className, on && "on")} {...rest}>{children}</section>;
}

export function Segmented({ label, value, options, onChange, disabled }) {
  const at = options.findIndex((o) => o.value === value);
  const ref = useRef(null), [pill, setPill] = useState(null);
  useLayoutEffect(() => {
    const el = ref.current?.children[at + 1];
    if (el) setPill({ x: el.offsetLeft, w: el.offsetWidth });
  }, [at, options.length]);
  // measured again when the font arrives or the control changes width
  useEffect(() => {
    const o = new ResizeObserver(() => { const el = ref.current?.querySelector("[aria-pressed=true]"); if (el) setPill({ x: el.offsetLeft, w: el.offsetWidth }); });
    for (const b of ref.current.querySelectorAll("button")) o.observe(b);
    return () => o.disconnect();
  }, []);
  return (
    <div className="seg" role="group" aria-label={label} ref={ref}>
      <span className="seg-pill" style={pill ? { transform: `translateX(${pill.x}px)`, width: pill.w } : { opacity: 0 }} />
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} disabled={disabled && o.value !== value} onClick={() => onChange(o.value)}>{o.dot && <span className="dot" style={{ background: o.dot }} />}{o.label}</button>
      ))}
    </div>
  );
}

const AMENITY = { "Wi-Fi": Wifi, Charging: PlugZap, Blanket, Water: Droplets, "Reading light": Lamp, "Leg rest": Rows2, Washroom: Bath, "Suite door": DoorClosed, "Flat bed": BedDouble, Dinner: Utensils };
export function Amenities({ list }) {
  return <ul className="amenities">{list.map((a) => { const I = AMENITY[a]; return <li key={a}><I />{a}</li>; })}</ul>;
}

/** Bars drawn from the reference, the same every time for the same ticket. */
export function Barcode({ text, height = 32 }) {
  const { bars, x } = useMemo(() => {
    const next = rng(hash(text)), bars = [];
    let x = 0;
    for (let i = 0; i < 46; i++) { const w = [1, 1, 2, 3][(next() * 4) | 0]; bars.push([x, w]); x += w + [1, 1, 2][(next() * 3) | 0]; }
    return { bars, x };
  }, [text]);
  return <svg className="barcode" viewBox={`0 0 ${x} 10`} preserveAspectRatio="none" height={height} aria-hidden="true" shapeRendering="crispEdges">{bars.map(([a, w]) => <rect key={a} x={a} width={w} height="10" fill="currentColor" />)}</svg>;
}

export function QR({ text }) {
  const { d, n } = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { d, n };
  }, [text]);
  return <svg className="qr" viewBox={`-2 -2 ${n + 4} ${n + 4}`} role="img" aria-label={`QR code: ${text}`} shapeRendering="crispEdges"><path d={d} fill="currentColor" /></svg>;
}

/** The route line: a road from one stop to the next, with the wheel on it. */
export function RoadLine({ label, note }) {
  return (
    <span className="roadline">
      <span className="roadline-label">{label}</span>
      <span className="roadline-line" />
      {note && <span className="roadline-label">{note}</span>}
    </span>
  );
}

export const useMedia = (q) => {
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => { const l = matchMedia(q), f = () => setM(l.matches); l.addEventListener("change", f); return () => l.removeEventListener("change", f); }, [q]);
  return m;
};
