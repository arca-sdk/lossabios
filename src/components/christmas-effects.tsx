import type { CSSProperties } from "react";

/**
 * The Christmas decoration of the public pages (/menu, and the pages built
 * on `BookingPageShell`: /reserva, /navidad and the ones under them): gold
 * sparkles behind the page, the flyer's string of lights across its top, and
 * snow falling in front. It goes between a page's backdrop and its content.
 *
 * It is decoration only: hidden from screen readers, out of reach of the
 * pointer, and still (or gone, for the snow) when the visitor asked their
 * device for less motion. The motion itself is CSS (`styles.css`), moving
 * only `transform` and `opacity`, so it costs a phone little.
 */
export function ChristmasEffect() {
  return (
    <>
      <Sparkles />
      <StringLights />
      <Snow />
    </>
  );
}

/* --------------------------------------------------------------------------
 * Randomness that comes out the same on the server and in the browser, so
 * the prerendered page and the live one agree on where everything is.
 * ------------------------------------------------------------------------ */

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (value: number) => Math.round(value * 10) / 10;

/* --------------------------------------------------------------------------
 * String lights
 *
 * The flyer's string of lights, drawn again: a dark wire that wanders and
 * curls, with warm teardrop bulbs on it at uneven distances, each pointing
 * its own way. One stretch of it is drawn and repeated from the centre out;
 * it ends at the height and slope it starts with, so the joins don't show.
 * ------------------------------------------------------------------------ */

type Point = [x: number, y: number];

const STRING_WIDTH = 560;
const STRING_HEIGHT = 112;
/** Enough stretches for a very wide screen; the rest is clipped. Odd, so one is centred. */
const STRETCHES = [0, 1, 2, 3, 4, 5, 6];

const WIRE_START: Point = [0, 44];
/** The wire, as cubic curves: two control points and where each one ends. */
const WIRE: Array<[Point, Point, Point]> = [
  [[40, 44], [70, 66], [110, 60]],
  // A curl: up, back over itself and on.
  [[140, 56], [150, 34], [132, 30]],
  [[116, 27], [112, 48], [134, 54]],
  [[170, 64], [210, 36], [250, 40]],
  [[300, 45], [320, 72], [370, 66]],
  // Another one.
  [[400, 62], [404, 40], [388, 38]],
  [[374, 36], [372, 56], [392, 60]],
  [[440, 70], [500, 44], [560, 44]],
];
const WIRE_PATH =
  `M${WIRE_START.join(" ")}` +
  WIRE.map((curve) => `C${curve.map((point) => point.join(" ")).join(" ")}`).join("");

/** Where on the wire each bulb sits, and which way it points (0 is down). */
const BULB_SPOTS = [
  { curve: 0, t: 0.5, angle: 10 },
  { curve: 3, t: 0.3, angle: -18 },
  { curve: 3, t: 0.9, angle: 158 },
  { curve: 4, t: 0.6, angle: 14 },
  { curve: 7, t: 0.28, angle: -10 },
  { curve: 7, t: 0.78, angle: 22 },
];

function onWire(curve: number, t: number): Point {
  const from = curve === 0 ? WIRE_START : WIRE[curve - 1][2];
  const [c1, c2, to] = WIRE[curve];
  const u = 1 - t;
  const at = (axis: 0 | 1) =>
    u ** 3 * from[axis] +
    3 * u ** 2 * t * c1[axis] +
    3 * u * t ** 2 * c2[axis] +
    t ** 3 * to[axis];
  return [round(at(0)), round(at(1))];
}

const BULBS = (() => {
  const random = seeded(7);
  return BULB_SPOTS.map((spot) => {
    const [x, y] = onWire(spot.curve, spot.t);
    return {
      x,
      y,
      angle: spot.angle,
      // The glow's slow breath, each bulb at its own pace.
      time: round(2.4 + random() * 2.6),
      delay: round(random() * 5),
    };
  });
})();

/** The string of lights across the top of the page. */
function StringLights() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative z-10 -mb-16 flex justify-center overflow-hidden"
      style={{ height: STRING_HEIGHT }}
    >
      {/* The glass and its glow, defined once for every stretch. */}
      <svg width="0" height="0" className="absolute">
        <defs>
          {/* Light at the bulb's heart, warm yellow at its edge. */}
          <radialGradient
            id="navidad-glass"
            gradientUnits="userSpaceOnUse"
            cx="-1"
            cy="18"
            r="15"
          >
            <stop offset="0" stopColor="#fffbe3" />
            <stop offset="0.5" stopColor="#ffe270" />
            <stop offset="1" stopColor="#f0b62c" />
          </radialGradient>
          <radialGradient id="navidad-halo">
            <stop offset="0" stopColor="#ffe270" stopOpacity="0.85" />
            <stop offset="0.45" stopColor="#ffe270" stopOpacity="0.35" />
            <stop offset="1" stopColor="#ffe270" stopOpacity="0" />
          </radialGradient>
        </defs>
      </svg>
      {STRETCHES.map((stretch) => (
        <svg
          key={stretch}
          width={STRING_WIDTH}
          height={STRING_HEIGHT}
          viewBox={`0 0 ${STRING_WIDTH} ${STRING_HEIGHT}`}
          className="shrink-0 overflow-visible"
        >
          <path
            d={WIRE_PATH}
            fill="none"
            stroke="#3f2f24"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          {BULBS.map((bulb) => (
            <g
              key={bulb.x}
              transform={`translate(${bulb.x} ${bulb.y}) rotate(${bulb.angle})`}
            >
              <circle
                cy="20"
                r="26"
                fill="url(#navidad-halo)"
                className="navidad-halo"
                style={{
                  animationDuration: `${bulb.time}s`,
                  animationDelay: `-${bulb.delay}s`,
                }}
              />
              {/* The glass, then the socket that holds it on the wire. */}
              <path
                d="M-4.2 8C-8.6 12-9 20-5.5 26c1.9 3.4 4.3 5.9 5.5 8 1.2-2.1 3.6-4.6 5.5-8C9 20 8.6 12 4.2 8z"
                fill="url(#navidad-glass)"
              />
              <ellipse
                cx="-2.4"
                cy="18"
                rx="1.7"
                ry="5.5"
                fill="#fff"
                opacity="0.55"
                transform="rotate(8 -2.4 18)"
              />
              <rect x="-4.6" y="-2" width="9.2" height="11" rx="1.6" fill="#3f2f24" />
              <path d="M-4.6 1.8h9.2M-4.6 5h9.2" stroke="#6f5646" strokeWidth="1" />
            </g>
          ))}
        </svg>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Snow
 * ------------------------------------------------------------------------ */

const FLAKES = (() => {
  const random = seeded(24);
  return Array.from({ length: 44 }, () => {
    const depth = random(); // 0 far away, 1 close
    return {
      left: round(random() * 100),
      size: round(4 + depth * 6),
      opacity: round(0.65 + depth * 0.35),
      fall: round(20 - depth * 9 + random() * 4),
      delay: round(random() * 20),
      sway: round(8 + random() * 22),
      swayTime: round(3 + random() * 4),
    };
  });
})();

/** Snow falling over the whole screen, in front of the page. */
function Snow() {
  return (
    <div
      aria-hidden="true"
      className="navidad-snow pointer-events-none fixed inset-x-0 top-0 z-20 h-lvh overflow-hidden"
    >
      {FLAKES.map((flake, index) => (
        <span
          key={index}
          className="navidad-flake"
          style={{
            left: `${flake.left}%`,
            animationDuration: `${flake.fall}s`,
            // Negative: the snow is already falling when the page opens.
            animationDelay: `-${flake.delay}s`,
          }}
        >
          <span
            style={
              {
                width: flake.size,
                height: flake.size,
                opacity: flake.opacity,
                animationDuration: `${flake.swayTime}s`,
                "--navidad-sway": `${flake.sway}px`,
              } as CSSProperties
            }
          />
        </span>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Golden sparkles
 * ------------------------------------------------------------------------ */

const SPARKLES = (() => {
  const random = seeded(31);
  return Array.from({ length: 40 }, () => ({
    left: round(random() * 100),
    // More of them towards the top, where the page has no cards over them.
    top: round(random() ** 1.6 * 100),
    size: Math.round(9 + random() ** 2 * 19),
    time: round(2.4 + random() * 3.2),
    delay: round(random() * 6),
  }));
})();

const GLOWS = [
  { left: "-6%", top: "4%", size: "38vmin", time: 17 },
  { left: "78%", top: "22%", size: "30vmin", time: 23 },
  { left: "8%", top: "68%", size: "34vmin", time: 20 },
];

/**
 * Gold glints that come and go behind the page, over a few slow warm glows:
 * the flyer's gold dust. They fill the screen and stay as the page scrolls.
 */
function Sparkles() {
  return (
    <div
      aria-hidden="true"
      // A gold deep enough to show on the cream paper.
      className="pointer-events-none fixed inset-x-0 top-0 z-0 h-lvh overflow-hidden text-[#b3852a]"
    >
      {GLOWS.map((glow) => (
        <span
          key={glow.left}
          className="navidad-glow"
          style={{
            left: glow.left,
            top: glow.top,
            width: glow.size,
            height: glow.size,
            animationDuration: `${glow.time}s`,
          }}
        />
      ))}
      {SPARKLES.map((sparkle, index) => (
        <svg
          key={index}
          viewBox="0 0 24 24"
          className="navidad-sparkle"
          style={{
            left: `${sparkle.left}%`,
            top: `${sparkle.top}%`,
            width: sparkle.size,
            height: sparkle.size,
            animationDuration: `${sparkle.time}s`,
            animationDelay: `-${sparkle.delay}s`,
          }}
        >
          {/* A four-pointed star. */}
          <path
            fill="currentColor"
            d="M12 0c.9 7.2 4.8 11.1 12 12-7.2.9-11.1 4.8-12 12-.9-7.2-4.8-11.1-12-12 7.2-.9 11.1-4.8 12-12z"
          />
        </svg>
      ))}
    </div>
  );
}
