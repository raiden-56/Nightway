// One icon family, one size and one stroke.
import * as L from "lucide-react";

const icon = (I) => function Icon({ size = 16, ...p }) { return <I size={size} strokeWidth={1.5} aria-hidden="true" {...p} />; };
export const Wifi = icon(L.Wifi), PlugZap = icon(L.PlugZap), Droplets = icon(L.Droplets), Lamp = icon(L.Lamp), BedDouble = icon(L.BedDouble), Bath = icon(L.Bath), Utensils = icon(L.Utensils),
  DoorClosed = icon(L.DoorClosed), Rows2 = icon(L.Armchair), Blanket = icon(L.Layers), Right = icon(L.ArrowRight), Left = icon(L.ArrowLeft), Down = icon(L.ChevronDown), Prev = icon(L.ChevronLeft), Next = icon(L.ChevronRight),
  X = icon(L.X), Plus = icon(L.Plus), Minus = icon(L.Minus), Check = icon(L.Check), Ticket = icon(L.Ticket), Help = icon(L.CircleQuestionMark), Printer = icon(L.Printer), Calendar = icon(L.CalendarPlus), Move = icon(L.Move), Eye = icon(L.Eye),
  Phone = icon(L.Smartphone), Card = icon(L.CreditCard), Bank = icon(L.Landmark), Lock = icon(L.LockKeyhole), Clock = icon(L.Clock), Alert = icon(L.CircleAlert);
export const Star = (p) => <L.Star size={14} strokeWidth={0} fill="currentColor" aria-hidden="true" {...p} />;
