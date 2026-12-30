# Nightway

Book a seat on a night coach by walking through it. Three coaches modelled in Blender, one continuous camera, and a
working booking system behind it.

**[Open Nightway](https://raiden-56.github.io/Nightway/)**

[![Midnight, the double-deck coach](docs/midnight.jpg)](https://raiden-56.github.io/Nightway/)

| Walk the aisle | Sit in your seat | Get the ticket |
| --- | --- | --- |
| ![Inside Midnight](docs/inside.jpg) | ![Seat 3B](docs/seat.jpg) | ![The ticket](docs/ticket.jpg) |

| Coach | Layout | Sky |
| --- | --- | --- |
| Dusk | 30 recliners, 2+1 | Sunset |
| Midnight | 30 recliners below, 15 berths above | Night |
| Dawn | 10 private suites | Sunrise |

## Run it

Needs Node 22.13 or later.

```
npm install
npm run dev      # http://localhost:5173, reloads as you edit
```

The built version:

```
npm run build
npm start        # http://localhost:4180
npm test         # booking rules, holds, refunds
```

## Two ways to run

| | With the server | On GitHub Pages |
| --- | --- | --- |
| Where bookings live | SQLite, shared by everyone | The visitor's own browser |
| Seats held by others | Update live in every open window | Each visitor has their own seats |
| Started by | `npm run dev` or `npm start` | `npm run deploy` |

Both use the same booking rules, in `shared/desk.js`, and pass the same tests. GitHub Pages can only serve files, so
that copy keeps its records in local storage. `npm run deploy` builds it and pushes it to the `gh-pages` branch.

## What works

- Swipe between coaches; route, date, live seats left and fares
- Step inside, walk the aisle, look around, sit in any free seat, or lift the roof off and pick from above
- Seats are held for eight minutes; with the server they update live in every open window, and two people cannot get the same seat
- Boarding and dropping points, passengers, extras, UPI, card or net banking, GST and fees
- Ticket with a QR code, print to PDF, calendar file, My trips, cancel with a refund worked out from the time left
- Keyboard, phone, short windows and reduced motion

## What is sample data

Coaches, routes, fares, ratings and review counts are made up, and some seats start out taken. **Payment is a demo.**
Nothing is charged, and card details never leave the page. Bookings are stored in `data/nightway.db`; stop the server
and delete the `data` folder to start again.

## Where things are

| Path | What it holds |
| --- | --- |
| `shared/fleet.json` | Names, routes, fares, timetable |
| `shared/rules.js` | Fares, tax, refunds and times, used by both sides |
| `shared/desk.js` | Holding, booking and cancelling seats, used by both copies |
| `src/engine/theme.js` | Colours and light for each coach |
| `src/engine/` | The 3D scene, camera and materials |
| `src/ui/`, `src/styles/app.css` | The interface |
| `src/mark.js` | The logo |
| `server/` | API and storage, no packages needed |
| `blender/` | Scripts that build the coaches; the `.blend` files are in `blender/files/` |

## Rebuild the models

With Python and Blender's `bpy` 5.0.1 installed:

```
python blender/coaches.py all out --blend blender/files
python blender/kit.py out --blend blender/files
node scripts/pack-models.mjs out
```

The typeface is Figtree, under the SIL Open Font License.
