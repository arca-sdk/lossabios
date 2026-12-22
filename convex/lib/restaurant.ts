import { v, type Infer } from "convex/values";
import { weekdayOf, isPastSlot, type RestaurantClock } from "./reservationRules";
import type { BookingClosure } from "../../src/lib/booking-closures";

const shift = v.object({ start: v.string(), end: v.string() });
const day = v.object({ lunch: shift, dinner: shift });
export const profileValidator = v.object({
  slug: v.string(),
  name: v.string(),
  address: v.string(),
  whatsapp: v.string(),
  color: v.string(),
  logo: v.string(),
  description: v.string(),
  hours: v.array(day),
  published: v.boolean(),
  christmas: v.boolean(),
});
export type Profile = Infer<typeof profileValidator>;
export const days = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
export const shifts = ["lunch", "dinner"] as const;

export function newProfile(name: string): Profile {
  return {
    name,
    address: "",
    whatsapp: "",
    description: "",
    logo: "",
    color: "#315449",
    slug: name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, ""),
    published: false,
    christmas: false,
    hours: days.map(() => ({
      lunch: { start: "11:30", end: "15:00" },
      dinner: { start: "19:30", end: "23:00" },
    })),
  };
}

const time = /^([01]\d|2[0-3]):[0-5]\d$/;
function validLogo(raw: string) {
  if (raw.length > 500 || !/^https:\/\/[^\s/]+\/\S+$/i.test(raw)) return false;
  try {
    const url = new URL(raw);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

export function profileError(p: Profile) {
  if (p.slug.length > 60 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug))
    return "Usá letras minúsculas, números y guiones para el enlace.";
  if (
    !p.name.trim() ||
    p.name.length > 80 ||
    !p.address.trim() ||
    p.address.length > 200 ||
    p.description.length > 300
  )
    return "Revisá el nombre, la dirección y la descripción.";
  if (!/^[1-9]\d{7,14}$/.test(p.whatsapp))
    return "Ingresá el WhatsApp con código de país, solo números.";
  if (!/^#[0-9a-f]{6}$/i.test(p.color)) return "Elegí un color de marca.";
  if (p.logo && !validLogo(p.logo)) return "Usá un enlace HTTPS para el logo.";
  if (p.hours.length !== 7) return "Completá la semana.";
  let open = false;
  for (const [i, hours] of p.hours.entries()) {
    for (const key of shifts) {
      const { start, end } = hours[key];
      if (!start && !end) continue;
      if (
        !time.test(start) ||
        !time.test(end) ||
        start >= end ||
        (key === "lunch" ? end > "17:00" : start < "17:00")
      )
        return `Revisá el horario del ${days[i].toLowerCase()}. El almuerzo termina hasta las 17 y la cena empieza desde las 17.`;
      open = true;
    }
  }
  if (!open) return "Agregá al menos un horario de atención.";
}

/** Slots start every half hour from opening, strictly before closing. */
export function availableTimes(
  profile: Profile,
  date: string,
  clock: RestaurantClock,
  closure?: BookingClosure,
) {
  const weekday = weekdayOf(date);
  if (weekday === null) return [];
  const result: string[] = [];
  for (const key of shifts) {
    const { start, end } = profile.hours[weekday][key];
    if (!start || closure?.services.includes(key)) continue;
    const [h, m] = start.split(":").map(Number);
    for (let n = h * 60 + m; n < 1440; n += 30) {
      const slot =
        String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
      if (slot >= end) break;
      if (!isPastSlot(date, slot, clock)) result.push(slot);
    }
  }
  return result;
}
