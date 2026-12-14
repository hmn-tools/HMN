import { isTier, tierRank, type Tier } from "../types";

/**
 * Which WhatsApp chats HMN may read, and at which tier. Nothing is chosen by default, so the feature is off
 * until the owner names chats. A chosen chat is never below Personal: WhatsApp content stays off Public,
 * Household, the Lock Screen, StandBy, widgets, and the fridge.
 */

export type WhatsAppChoice = { id: string; tier: Tier };

/** The tiers a chosen chat may have. */
export const WHATSAPP_TIERS: readonly Tier[] = ["personal", "private", "sealed"];
export const WHATSAPP_DEFAULT_TIER: Tier = "private";

export function isWhatsAppTier(value: unknown): value is Tier {
  return isTier(value) && WHATSAPP_TIERS.includes(value);
}

/** Read the stored choices. Anything malformed is dropped, and a tier below Personal becomes Private. */
export function parseChoices(value: unknown): WhatsAppChoice[] {
  if (!Array.isArray(value)) return [];
  const out = new Map<string, Tier>();
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const id = (item as { id?: unknown }).id;
    if (typeof id !== "string" || !/^\d+$/.test(id)) continue;
    const tier = (item as { tier?: unknown }).tier;
    out.set(id, isWhatsAppTier(tier) ? tier : WHATSAPP_DEFAULT_TIER);
  }
  return [...out].map(([id, tier]) => ({ id, tier }));
}

/** The tier of something found in a chat: the chat's tier, or stricter if the finding asks for it. */
export function findingTier(chatTier: Tier, asked: unknown): Tier {
  const base = isWhatsAppTier(chatTier) ? chatTier : WHATSAPP_DEFAULT_TIER;
  if (!isTier(asked)) return base;
  return tierRank(asked) > tierRank(base) ? asked : base;
}

export type WhatsAppFinding = {
  chat_id: string;
  type: "task" | "event" | "note";
  title: string;
  body?: string | null;
  due_at?: string | null;
  tier?: string | null;
  /** Ids of the messages the finding came from, for the external id. */
  message_ids?: string[];
};

export type WhatsAppDraft = {
  op: "create";
  reason: string;
  external_id: string;
  entity: Record<string, unknown>;
};

/**
 * Turn findings from chosen chats into create proposals. A finding from a chat that is not chosen is dropped.
 * The caller files each draft as a proposal that waits for the owner.
 */
export function whatsAppDrafts(findings: WhatsAppFinding[], choices: WhatsAppChoice[], sourceId: string | null): WhatsAppDraft[] {
  const tiers = new Map(choices.map((choice) => [choice.id, choice.tier]));
  const drafts: WhatsAppDraft[] = [];
  const seen = new Set<string>();
  for (const finding of findings) {
    const chatTier = tiers.get(finding.chat_id);
    if (!chatTier) continue;
    const title = typeof finding.title === "string" ? finding.title.trim().slice(0, 200) : "";
    if (!title) continue;
    if (!["task", "event", "note"].includes(finding.type)) continue;
    const key = (finding.message_ids ?? []).filter((id) => /^\d+$/.test(id)).sort().join("-");
    const external_id = "whatsapp:" + finding.chat_id + ":" + (key || title.toLowerCase());
    if (seen.has(external_id)) continue;
    seen.add(external_id);
    drafts.push({
      op: "create",
      reason: "Found in a WhatsApp chat you chose.",
      external_id,
      entity: {
        type: finding.type,
        title,
        body: typeof finding.body === "string" && finding.body.trim() ? finding.body.trim() : null,
        ...(finding.type === "task" ? { status: "open" } : {}),
        ...(finding.type === "event" || finding.type === "task" ? { due_at: finding.due_at ?? null } : {}),
        tier: findingTier(chatTier, finding.tier),
        source_id: sourceId,
        external_id,
        properties: { plugin: "whatsapp", chat: finding.chat_id },
      },
    });
  }
  return drafts;
}
