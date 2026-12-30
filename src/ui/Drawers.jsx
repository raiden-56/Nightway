import { useEffect, useRef, useState } from "react";
import { set, toast, useStore } from "../store.js";
import { rupees } from "../../shared/rules.js";
import { api, LOCAL } from "../api.js";
import { loadTrips } from "../flow.js";
import { cx } from "./bits.jsx";
import { Left, Right, Ticket, X } from "./icons.jsx";
import { givenBack, longDate, moments, plural } from "./format.js";
import { TicketActions, TicketPaper } from "./Ticket.jsx";

/** A native dialog, so focus stays inside and Escape closes it, with a way out that is as smooth as the way in. */
function Drawer({ open, title, wide, children }) {
  const ref = useRef(null), [on, setOn] = useState(false);
  useEffect(() => {
    const d = ref.current;
    if (open) { if (!d.open) d.showModal(); const r = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(r); }
    setOn(false);
    const t = setTimeout(() => d.open && d.close(), 360);
    return () => clearTimeout(t);
  }, [open]);
  const close = () => set({ drawer: null });
  return (
    <dialog ref={ref} className={cx("drawer", on && open && "on", wide && "wide")} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === ref.current) close(); }}>
      <div className="drawer-in panel">
        <header className="sheet-head"><h1>{title}</h1><button type="button" className="chrome ctl square" aria-label="Close" onClick={close}><X /></button></header>
        <div className="drawer-body">{children}</div>
      </div>
    </dialog>
  );
}

function TripRow({ b, onShow, onChange }) {
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), gone = b.status === "cancelled", q = b.cancel;
  const cancel = async () => {
    setBusy(true);
    try { const r = await api.cancel(b.pnr); onChange(r); toast(`${b.pnr} cancelled, ${givenBack(r.refund)}`); loadTrips(); } catch (e) { toast(e.message, "bad"); }
    setBusy(false);
    setAsk(false);
  };
  return (
    <li className={cx("row", gone && "gone")}>
      <div className="row-top"><b className="codes">{b.route.fromCode}<Right size={14} />{b.route.toCode}</b><span className="soft">{longDate(b.date)}, {moments(b.departs, b.date)}</span></div>
      <div className="row-mid"><span><span className="dot" data-coach={b.coach.id} />{b.coach.name}, {b.passengers.map((p) => p.seat).join(", ")}</span><span className="num">{rupees(b.bill.total)}</span></div>
      <div className="row-end">
        <span className="soft num">PNR {b.pnr}</span>
        {gone ? <span className="soft">Cancelled, {givenBack(b.refund)}</span> : ask ? (
          <span className="ask"><span>{q.refund ? `${rupees(q.refund)} back` : "No refund now"}</span><button type="button" className="link" disabled={busy} onClick={() => setAsk(false)}>Keep it</button><button type="button" className="link bad" disabled={busy} onClick={cancel}>{busy ? "Cancelling" : "Cancel trip"}</button></span>
        ) : <span className="ask"><button type="button" className="link" onClick={() => setAsk(true)}>Cancel</button><button type="button" className="link" onClick={() => onShow(b)}>Show ticket</button></span>}
      </div>
    </li>
  );
}

function Trips({ open }) {
  const [list, setList] = useState(null), [error, setError] = useState(null), [shown, setShown] = useState(null);
  const load = () => { setError(null); api.bookings().then(setList, (e) => setError(e.message)); };
  useEffect(() => { if (open) { setShown(null); load(); } }, [open]);
  const real = shown && list?.find((b) => b.pnr === shown.pnr);
  return (
    <Drawer open={open} title={real ? `Ticket ${real.pnr}` : "My trips"} wide={!!real}>
      {real ? <div className="drawer-ticket"><TicketPaper b={real} flat /><div className="pass-actions"><button type="button" className="chrome ctl" onClick={() => setShown(null)}><Left />All trips</button><TicketActions b={real} /></div></div>
        : error ? <div className="empty"><p>{error}</p><button type="button" className="chrome ctl" onClick={load}>Try again</button></div>
        : !list ? <div className="empty soft">Loading your trips</div>
        : !list.length ? <div className="empty"><Ticket size={28} /><p>No trips yet</p><p className="soft">Tickets you book on this device appear here</p></div>
        : <><p className="soft drawer-note">{plural(list.length, "booking")} on this device</p><ul className="rows">{list.map((b) => <TripRow key={b.pnr} b={b} onShow={setShown} onChange={(n) => setList((l) => l.map((x) => (x.pnr === n.pnr ? { ...x, ...n } : x)))} />)}</ul></>}
    </Drawer>
  );
}

const FAQ = [
  ["How do I pick a seat?", "Step inside a coach and walk down the aisle by scrolling, with the arrow keys or with the slider. Tap any seat with a green light to sit in it and see your view. In Top view the roof lifts off, and each tap adds a seat."],
  ["How long is my seat held?", LOCAL ? "Eight minutes from your last pick. This copy of Nightway runs entirely in your browser, so your seats and tickets are kept on this device only." : "Eight minutes from your last pick. While you hold a seat, nobody else can book it, and their map shows it as being booked."],
  ["Can I cancel?", "Yes, under My trips. You get 85% back up to a day before departure and half up to six hours before. With Free cancellation it is the full amount up to six hours before."],
  ["When should I be at the stop?", "Fifteen minutes early. Boarding closes ten minutes before departure, and the coach number is on your ticket."],
  ["Is this a real bus company?", "No. Nightway, its coaches, fares, ratings and timings are made up to show what booking could feel like. The booking system behind it is real, but no payment is taken."],
];

export function Drawers() {
  const drawer = useStore((s) => s.drawer);
  return <>
    <Trips open={drawer === "trips"} />
    <Drawer open={drawer === "help"} title="Help">
      <div className="faq">{FAQ.map(([q, a], i) => <details key={q} name="faq" open={i === 0}><summary>{q}</summary><p>{a}</p></details>)}</div>
      <dl className="keys"><div><dt><kbd>←</kbd><kbd>→</kbd></dt><dd>Change coach, or walk the aisle</dd></div><div><dt><kbd>Esc</kbd></dt><dd>Go back one step</dd></div></dl>
    </Drawer>
  </>;
}
