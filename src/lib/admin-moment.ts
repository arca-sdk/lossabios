/** The restaurant's clock, whatever the device's time zone is. */
export const RESTAURANT_TIME_ZONE = "America/Argentina/Buenos_Aires";

const momentDay = new Intl.DateTimeFormat("es-AR", {
  timeZone: RESTAURANT_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
});

const momentTime = new Intl.DateTimeFormat("es-AR", {
  timeZone: RESTAURANT_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "el 24/10 a las 18:32", in the restaurant's time: when /admin says something happened. */
export function formatMoment(ms: number): string {
  return `el ${momentDay.format(ms)} a las ${momentTime.format(ms)}`;
}
