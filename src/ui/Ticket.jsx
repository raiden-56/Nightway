import { useEffect, useRef } from "react";
import { fleet, useStore } from "../store.js";
import { rupees } from "../../shared/rules.js";
import { home } from "../flow.js";
import { Barcode, cx, Mark, Presence, QR, RoadLine, useLast, Wordmark } from "./bits.jsx";
import { Calendar, Check, Printer, Right } from "./icons.jsx";
import { givenBack, KIND, longDate, moments } from "./format.js";
import { useTilt } from "./Pass.jsx";

const METHOD = { upi: "UPI", card: "card", netbanking: "net banking" };

/** The real e-ticket. The same paper is used on screen, in My trips and on the printer. */
export function TicketPaper({ b, flat }) {
  const tilt = useTilt(), c = fleet.coaches.find((x) => x.id === b.coach.id), gone = b.status === "cancelled";
  return (
    <div className="tilt"><article ref={flat ? undefined : tilt} className={cx("paper ticket", gone && "void")} data-coach={b.coach.id} aria-label={`Ticket ${b.pnr}`}>
      <div className="ticket-main">
        <header className="ticket-band">
          <span className="ticket-brand"><Mark size={24} /><Wordmark height={17} /></span>
          <span className="ticket-state">{gone ? `Cancelled, ${givenBack(b.refund)}` : <><Check size={14} />Booking confirmed</>}</span>
        </header>
        <div className="pass-route">
          <div><b className="code">{b.route.fromCode}</b><span>{b.route.from} {moments(b.departs, b.date)}</span></div>
          <RoadLine label={b.duration} note={`${b.route.km} km`} />
          <div className="end"><b className="code">{b.route.toCode}</b><span>{b.route.to} {moments(b.arrives, b.date)}</span></div>
        </div>
        <dl className="ticket-facts">
          <div><dt>Date</dt><dd>{longDate(b.date)}</dd></div>
          <div><dt>Boarding</dt><dd>{b.boarding.name}, <span className="at">{moments(b.boarding.at, b.date)}</span></dd></div>
          <div><dt>Dropping</dt><dd>{b.dropping.name}, <span className="at">{moments(b.dropping.at, b.date)}</span></dd></div>
          <div><dt>Coach</dt><dd>{c.name}, <span className="at">{b.coach.plate}</span></dd></div>
          <div><dt>Paid by {METHOD[b.method]}</dt><dd>{rupees(b.bill.total)}</dd></div>
          <div><dt>Contact</dt><dd>{b.contact.phone || b.contact.email || "Not given"}</dd></div>
        </dl>
        <ul className="ticket-people">{b.passengers.map((p) => <li key={p.seat}><b className="seatno">{p.seat}</b><span>{p.name}</span><span className="faint">{[KIND[p.type], p.window ? "window" : "aisle", p.gender, p.age && `${p.age} years`].filter(Boolean).join(", ")}</span></li>)}</ul>
      </div>
      <div className="ticket-stub">
        <div className="ticket-band"><span className="stub-label">PNR</span><b className="pnr">{b.pnr}</b></div>
        <QR text={`NIGHTWAY ${b.pnr} ${b.coach.name.toUpperCase()} ${b.date} ${b.passengers.map((p) => p.seat).join(",")}`} />
        <p>{gone ? "This ticket is no longer valid" : "Show this at the door. Boarding closes 10 minutes before departure"}</p>
        <Barcode text={b.pnr} height={36} />
      </div>
    </article></div>
  );
}

const stamp = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
/** A calendar file for the journey. */
export function saveCalendar(b) {
  const start = new Date(b.departs), end = new Date(b.arrives);
  const esc = (t) => t.replace(/[\\,;]/g, "\\$&").replace(/\n/g, "\\n");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Nightway//Tickets//EN", "BEGIN:VEVENT", `UID:${b.pnr}@nightway.example`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(`${b.route.from} to ${b.route.to} on ${b.coach.name}`)}`, `LOCATION:${esc(`${b.boarding.name}, ${b.route.from}`)}`, `DESCRIPTION:${esc(`PNR ${b.pnr}\nSeats ${b.passengers.map((p) => p.seat).join(", ")}\nCoach ${b.coach.plate}`)}`,
    "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:Your coach leaves in two hours", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })), download: `nightway-${b.pnr}.ics` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function TicketActions({ b }) {
  return <>
    <button type="button" className="chrome ctl" onClick={() => print()}><Printer />Print</button>
    <button type="button" className="chrome ctl" onClick={() => saveCalendar(b)}><Calendar />Add to calendar</button>
  </>;
}

function Shown({ b, on }) {
  const head = useRef(null);
  useEffect(() => { if (on) head.current?.focus({ preventScroll: true }); }, [on]);
  return (
    <section className={cx("ticket-wrap", on && "on")} aria-label="Your ticket">
      <h1 className="sr" tabIndex={-1} ref={head}>Booking confirmed. Your PNR is {b.pnr}</h1>
      <TicketPaper b={b} />
      <div className="pass-actions center"><button type="button" className="cta" onClick={() => home()}>Book another trip<Right size={18} /></button><TicketActions b={b} /></div>
    </section>
  );
}

export function Ticket() {
  const { hud, ticket } = useStore(), last = useLast(ticket);
  return <Presence show={hud === "ticket"} ms={520}>{(on) => last && <Shown b={last} on={on} />}</Presence>;
}
