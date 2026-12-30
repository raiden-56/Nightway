import { useEffect, useRef } from "react";
import { coachNow, useStore } from "../store.js";
import { THEMES } from "../engine/theme.js";
import { onKey } from "../flow.js";
import { TopBar } from "./TopBar.jsx";
import { Showroom } from "./Showroom.jsx";
import { Cabin } from "./Cabin.jsx";
import { SeatPass } from "./Pass.jsx";
import { Checkout } from "./Checkout.jsx";
import { Ticket } from "./Ticket.jsx";
import { Drawers } from "./Drawers.jsx";
import { Warm } from "./Warm.jsx";
import { cx } from "./bits.jsx";

function Toasts() {
  const toasts = useStore((s) => s.toasts), drawer = useStore((s) => s.drawer), ref = useRef(null);
  const any = toasts.length > 0;
  // as a popover it can sit above an open drawer, which is in the browser's top layer
  useEffect(() => { const el = ref.current; if (el.matches(":popover-open")) el.hidePopover(); if (any) el.showPopover(); }, [any, drawer]);
  return <div ref={ref} popover="manual" className="toasts" role="status" aria-live="polite">{toasts.map((t) => <p key={t.id} className={cx("toast panel", t.tone)}>{t.text}</p>)}</div>;
}

export function App() {
  const c = useStore(coachNow), hud = useStore((s) => s.hud), scene = useStore((s) => s.scene);
  useEffect(() => {
    const t = THEMES[c.id].ui, el = document.documentElement;
    for (const k of ["a", "b"]) el.style.setProperty(`--${k}`, t[k]);
    document.querySelector("meta[name=theme-color]").content = t.a;
  }, [c]);
  useEffect(() => { document.title = { cabin: `Inside ${c.name}`, checkout: "Review and pay", ticket: "Your ticket" }[scene] ? `${{ cabin: `Inside ${c.name}`, checkout: "Review and pay", ticket: "Your ticket" }[scene]} | Nightway` : "Nightway night coaches"; }, [c, scene]);
  useEffect(() => { addEventListener("keydown", onKey); return () => removeEventListener("keydown", onKey); }, []);
  return (
    <div className="ui" data-hud={hud ?? "none"}>
      <TopBar />
      <Showroom />
      <Cabin />
      <SeatPass />
      <Checkout />
      <Ticket />
      <Drawers />
      <Toasts />
      <Warm />
    </div>
  );
}
