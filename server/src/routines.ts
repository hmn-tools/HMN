/**
 * Routines: a habit for a person, mostly a child. "Feed the cat", "Pack the school bag". A routine has days of the
 * week, or a day of the month, and a check-in for today. There is no streak and no score. docs/ONTOLOGY.md, section 2.5.
 */
import { ApiError } from "./types";

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

/** A monthly habit uses a day every month has, so it does not skip February or a short month. */
export const MONTH_DAY_MIN = 1;
export const MONTH_DAY_MAX = 28;

/** The days of a routine, in week order. None means every day. A bad value from a client is refused. */
export function routineDays(value: unknown, strict = false): string[] {
  if (!Array.isArray(value)) {
    if (strict) throw new ApiError(422, "days", "Days are a list such as [\"mon\", \"wed\"].");
    return [];
  }
  const picked = new Set<string>();
  for (const item of value) {
    const day = typeof item === "string" ? item.toLowerCase().slice(0, 3) : "";
    if ((WEEK as readonly string[]).includes(day)) picked.add(day);
    else if (strict) throw new ApiError(422, "days", "Days are mon, tue, wed, thu, fri, sat, sun.");
  }
  const days = WEEK.filter((day) => picked.has(day));
  return days.length === 7 ? [] : days;
}

/** The day of the month for a monthly habit, or null when this habit is daily or weekly. */
export function monthDay(value: unknown, strict = false): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isInteger(n) || n < MONTH_DAY_MIN || n > MONTH_DAY_MAX) {
    if (strict) throw new ApiError(422, "day_of_month", "A monthly habit uses a day from 1 to 28.");
    return null;
  }
  return n;
}

/** "Monthly on the 1st". */
export function monthlyLabel(day: number): string {
  const mod100 = day % 100;
  const mod10 = day % 10;
  const suffix = mod100 !== 11 && mod10 === 1 ? "st" : mod100 !== 12 && mod10 === 2 ? "nd" : mod100 !== 13 && mod10 === 3 ? "rd" : "th";
  return `Monthly on the ${day}${suffix}`;
}

/** Is a routine with these days due on this weekday ("Mon", as the zoned clock gives it)? */
export function dueOn(days: string[], weekday: string): boolean {
  return days.length === 0 || days.includes(weekday.toLowerCase().slice(0, 3));
}

/**
 * Is this habit due on this zoned day? A monthly habit (`day_of_month`, 1 to 28) is due only on that day. A weekly
 * habit uses `days` (none means every day). Monthly wins when both are set.
 */
export function habitDue(properties: Record<string, unknown>, zone: { weekday: string; day: string }): boolean {
  const day = monthDay(properties.day_of_month);
  if (day !== null) return Number(zone.day) === day;
  return dueOn(routineDays(properties.days), zone.weekday);
}

/**
 * When a write names `day_of_month`, keep a clean monthly habit: a whole day from 1 to 28, no weekday list, and the
 * cadence in words. A blank value removes the monthly day. Other habits keep the cadence the writer set.
 */
export function applyHabitCadence(properties: Record<string, unknown>): void {
  if (!("day_of_month" in properties)) return;
  const day = monthDay(properties.day_of_month, true);
  if (day === null) {
    delete properties.day_of_month;
    return;
  }
  properties.day_of_month = day;
  properties.days = [];
  properties.cadence = monthlyLabel(day);
}

/** "Every day", "Weekdays", "Weekends", or "Mon, Wed". */
export function cadenceLabel(days: string[]): string {
  if (days.length === 0) return "Every day";
  if (days.join() === "mon,tue,wed,thu,fri") return "Weekdays";
  if (days.join() === "sat,sun") return "Weekends";
  return days.map((day) => day[0]!.toUpperCase() + day.slice(1)).join(", ");
}

/** A link list in the shape the screens read. */
type ForLink = { source_id: string; direction: string; rel: string; peer: { id: string; type: string; title: string } };

/** The people a habit is for. A habit with none is the owner's own habit, not a routine. */
export function routinePeople(habitId: string, links: ForLink[]): Array<{ id: string; title: string }> {
  return links.filter((link) => link.source_id === habitId && link.direction === "out" && link.rel === "for" && link.peer.type === "person").map((link) => ({ id: link.peer.id, title: link.peer.title }));
}
