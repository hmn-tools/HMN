import { isTier, stricter, type Tier } from "./types";

const TAG = /#([a-z0-9][a-z0-9/_-]*)/gi;
const TIER_TAGS = new Set(["public", "household", "personal", "private", "sealed"]);

export type InboxTag = string;

export type InboxSuggestion = {
  route: "task" | "person" | "reading" | "note" | "file" | "trip";
  label: string;
  entity_type?: string;
  entity_id?: string;
  /** ISO date for a trip event, when the capture names one. */
  due_at?: string;
};

export type AreaRef = { id: string; title: string; kind: string | null };
export type NamedRef = { id: string; title: string };

export function parseCapture(text: string, explicit?: string | null): { body: string; tags: string[]; tier: Tier } {
  const found: string[] = [];
  const body = text
    .replace(TAG, (_match, raw: string) => {
      found.push(raw.toLowerCase());
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  let tagged: Tier | null = null;
  if (found.includes("public")) tagged = "public";
  if (found.includes("household")) tagged = "household";
  if (found.includes("private")) tagged = "private";
  if (found.includes("sealed")) tagged = "sealed";
  const chosen = explicit && isTier(explicit) ? explicit : null;
  const tier = tagged && chosen ? stricter(chosen, tagged) : tagged ?? chosen ?? "personal";
  return {
    body,
    tags: [...new Set(found.filter((tag) => !TIER_TAGS.has(tag)))],
    tier,
  };
}

export function clampTier(tier: Tier, scope: string): Tier {
  if (scope === "agent" && tier === "public") return "personal";
  return tier;
}

export function suggestRoute(
  tags: string[],
  areas: AreaRef[],
  projects: NamedRef[],
  people: NamedRef[] = [],
  body = "",
  source = "",
): InboxSuggestion | null {
  const area = matchArea(tags, areas);
  const project = projects.find((item) => tags.includes(slug(item.title)));
  if (tags.includes("todo")) {
    return { route: "task", label: area ? `Task in ${area.title}` : project ? `Task in ${project.title}` : "Task", entity_type: area ? "area" : project ? "project" : undefined, entity_id: area?.id ?? project?.id };
  }
  if (tags.includes("person")) {
    const named = people.find((person) => body.toLowerCase().includes(person.title.toLowerCase()));
    if (named) return { route: "file", label: named.title, entity_type: "person", entity_id: named.id };
    return { route: "person", label: "Person" };
  }
  if (tags.includes("read")) return { route: "reading", label: "Reading" };
  // A booking mail, or an explicit #trip / #travel tag, becomes a Household trip for the fridge.
  if (tags.includes("trip") || tags.includes("travel") || isTravelCapture(body, source)) {
    const due = travelDueAt(body);
    return { route: "trip", label: due ? "Trip on the fridge" : "Trip", ...(due ? { due_at: due } : {}) };
  }
  if (area) return { route: "file", label: area.title, entity_type: "area", entity_id: area.id };
  if (project) return { route: "file", label: project.title, entity_type: "project", entity_id: project.id };
  return null;
}

/** True when the words look like a travel booking, not a casual mention of a trip. */
export function isTravelCapture(body: string, source = ""): boolean {
  const fromMail = source === "email" || source === "webhook";
  if (!fromMail && !/\b(confirmation|itinerary|boarding|reservation|e-?ticket)\b/i.test(body)) return false;
  return /\b(flight|boarding pass|check[- ]?in|itinerary|hotel|reservation|booking confirmation|e-?ticket|your trip to|confirmation (code|number)|pnr|depart(?:ure|s)?|arrive[sd]?)\b/i.test(
    body,
  );
}

/** A fridge-safe title: destination or kind, without a confirmation code. */
export function travelSafeTitle(body: string): string {
  const cleaned = body
    .replace(/\b(?:confirmation|booking|pnr|record locator)(?:\s*(?:code|number|no\.?|#))?\s*[:#]?\s*[A-Z0-9]{5,8}\b/gi, " ")
    .replace(/\b[A-Z0-9]{6}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const to = cleaned.match(/\b(?:to|for)\s+([A-Z][A-Za-z]*(?:\s+[A-Z][A-Za-z]*){0,2})/);
  if (to?.[1]) return `Trip to ${to[1]}`.slice(0, 80);
  const hotel = cleaned.match(/\b(?:hotel|stay at|staying at)\s+([^,.\n]{2,40})/i);
  if (hotel?.[1]) return `Stay at ${hotel[1].trim()}`.slice(0, 80);
  const flight = /\bflight\b/i.test(cleaned);
  if (flight) return "Flight";
  const line = cleaned.split("\n")[0]?.trim() || "Trip";
  return line.slice(0, 80);
}

/** The first clear date in a booking body, as YYYY-MM-DD, or null. */
export function travelDueAt(body: string): string | null {
  const iso = body.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const months: Record<string, string> = {
    jan: "01", january: "01", feb: "02", february: "02", mar: "03", march: "03",
    apr: "04", april: "04", may: "05", jun: "06", june: "06", jul: "07", july: "07",
    aug: "08", august: "08", sep: "09", sept: "09", september: "09",
    oct: "10", october: "10", nov: "11", november: "11", dec: "12", december: "12",
  };
  const named = body.match(/\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(20\d{2})\b/i);
  if (named) {
    const day = named[1]!.padStart(2, "0");
    const month = months[named[2]!.toLowerCase()];
    if (month) return `${named[3]}-${month}-${day}`;
  }
  const us = body.match(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:,)?\s+(20\d{2})\b/i);
  if (us) {
    const month = months[us[1]!.toLowerCase()];
    const day = us[2]!.padStart(2, "0");
    if (month) return `${us[3]}-${month}-${day}`;
  }
  return null;
}

function matchArea(tags: string[], areas: AreaRef[]): AreaRef | undefined {
  for (const tag of tags) {
    const name = tag.startsWith("area/") ? tag.slice("area/".length) : tag;
    const found = areas.find((area) => area.kind === name || slug(area.title) === name);
    if (found) return found;
  }
  return undefined;
}

export function mentionsTitle(body: string, title: string): boolean {
  if (title.trim().length < 3) return false;
  const escaped = title.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(body);
}

export function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function titleFromBody(body: string): string {
  const line = body.split("\n")[0]?.trim() || "Untitled";
  return line.slice(0, 120);
}
