import { coachNow, SEATS, useStore } from "../store.js";
import { Tray } from "./Cabin.jsx";
import { Pass } from "./Pass.jsx";
import { Sheet } from "./Checkout.jsx";

/** The big panels, drawn once at an opacity nobody can see while the coaches load. A browser prepares each style of
    drawing the first time it appears, and that pause belongs behind the loader rather than in the middle of a move. */
export function Warm() {
  const landed = useStore((s) => s.logo), id = SEATS[useStore(coachNow).id][0].id;
  if (landed) return null;
  return <div className="warm" inert aria-hidden="true"><section className="dock panel tray"><Tray /></section><Pass id={id} /><Sheet /></div>;
}
