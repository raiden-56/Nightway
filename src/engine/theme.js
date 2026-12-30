// One company, one palette: graphite, white and a single signal orange. Each coach adds its own body colour and a faint
// tint of it in the panels. The page, the paint, the cloth and the light all read from here.
const ORANGE = "#ff6b2c";
const ui = (a, b) => ({ a, b, ink: "#f5f6f7", soft: "#a4acb6", accent: ORANGE, on: "#190a02", line: "rgba(255,255,255,.12)" });

export const THEMES = {
  // graphite metallic
  dusk: {
    dot: "#8b95a1", ui: ui("#15171a", "#262a30"),
    paint: ["#363c44", "#1c2025", ORANGE, "#1c2025"], line: ORANGE, name: "#f4f6f8", trim: "#c4c9cf", metal: 0.62, rough: 0.30,
    fabric: "#343a42", accent: "#d3d7db", leather: "#1c1f23", linen: "#eef0f1", liner: "#d6d6d4", floor: "#c6c9cc", letter: "#ff6b2c", curtain: "#343a42", wood: "#d2d4d6",
  },
  // midnight blue metallic
  midnight: {
    dot: "#4a6fb5", ui: ui("#10151f", "#1f2a3d"),
    paint: ["#12244a", "#0b1730", "#d9dfe6", "#0b1730"], line: ORANGE, name: "#f4f6f8", trim: "#c4c9cf", metal: 0.55, rough: 0.28,
    fabric: "#2b3a55", accent: "#cfd6df", leather: "#1a1e26", linen: "#eef0f2", liner: "#d2d3d4", floor: "#b9bfc8", letter: "#46659c", curtain: "#2b3a55", wood: "#c3c8d0",
  },
  // pearl white
  dawn: {
    dot: "#f2f4f6", ui: ui("#17181a", "#2c2e32"),
    paint: ["#eceef0", "#c3c9d0", ORANGE, "#2a2e34"], line: "#ffffff", name: "#1b1e22", trim: "#c4c9cf", metal: 0.25, rough: 0.30,
    fabric: "#68707a", accent: "#e4e6e8", leather: "#22252a", linen: "#f2f3f3", liner: "#dcdcda", floor: "#d5d5d4", letter: "#343a42", curtain: "#4b525b", wood: "#f4f1ec",
  },
};

/** Green is free, orange is yours, and grey is someone else's: solid once sold, lighter while they decide. */
export const SEAT = { free: "#45c08e", booked: "#59616b", mine: ORANGE, held: "#98a1ab", hover: "#eafff6" };

/** Light for each sky. Angles in degrees; azimuth 0 is straight behind the coach, + is right. */
export const LIGHT = {
  sunset: { sun: [1.0, 0.72, 0.46], power: 5.0, az: 15, el: 10, fill: [0.93, 0.94, 1.0], fillPower: 1.6, gain: 1.0, env: 1.2, amb: [0.55, 0.54, 0.57], pool: [0.9, 0.62, 0.34], spill: 0.8, lamps: 1.2, moon: 0, exposure: 1.0, cabin: 0.62 },
  night: { sun: [0.62, 0.74, 1.0], power: 1.6, az: 45, el: 24, fill: [1.0, 0.86, 0.70], fillPower: 1.1, gain: 1.55, env: 2.9, amb: [0.16, 0.20, 0.30], pool: [3.2, 2.3, 1.3], spill: 3.4, lamps: 5.5, moon: 1, exposure: 1.12, cabin: 0.85 },
  dawn: { sun: [1.0, 0.86, 0.72], power: 4.4, az: 43, el: 11, turn: 67, fill: [0.92, 0.95, 1.0], fillPower: 1.3, gain: 0.95, env: 1.05, amb: [0.56, 0.58, 0.63], pool: [0.6, 0.5, 0.36], spill: 0.6, lamps: 1.0, moon: 0, exposure: 1.06, cabin: 0.62 },
};
