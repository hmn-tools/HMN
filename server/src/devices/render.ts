import type { TodayScreen } from "../screens";
import { faces, MARK_40, drawText, drawMark, fillRect, strokeRoundRect, measure } from "./eink-type";
import { BWRY_INKS, encodeBmp1, encodePngGrey, encodePngIndexed, OG } from "./image";

/** Grey levels, or bwry for the four inks of a TRMNL BWRY (drawn here in black and white only). */
export type Depth = "1" | "4" | "16" | "bwry";
export type Panel = { width: number; height: number };

const BLACK = 0;
const WHITE = 1;
const MARGIN = 16;
const CARD_R = 16;

/** Kept for tests and pairing setup lines that still speak in rows. */
export function screenLines(screen: TodayScreen, limit = 22): string[] {
  const lines = [`HMN  ${screen.date_label}`, screen.greeting, screen.summary];
  for (const section of screen.sections) {
    lines.push(section.label.toUpperCase());
    for (const item of section.items.slice(0, 8)) {
      lines.push(item.title);
      if (item.subtitle) lines.push(item.subtitle);
    }
  }
  if (screen.closing) lines.push(screen.closing);
  lines.push(`> ${screen.label}  ${screen.updated_label}`);
  return lines.map((line) => cleanAscii(line, limit > 22 ? 120 : 78)).slice(0, limit);
}

export function renderScreen(screen: TodayScreen, format: "bmp" | "png", depth: Depth, panel: Panel = OG): Buffer {
  return renderGarden(screen, format, depth, panel);
}

export function renderLines(lines: string[], format: "bmp" | "png", depth: Depth, bar: string, panel: Panel = OG): Buffer {
  const { width, height } = panel;
  const canvas = new Uint8Array(width * height).fill(WHITE);
  drawMark(canvas, width, height, MARK_40, MARGIN, 16, BLACK);
  drawText(canvas, width, height, faces.sansSemibold24, "HMN", MARGIN + MARK_40.size + 12, 20, BLACK);
  const y = 68;
  strokeRoundRect(canvas, width, height, MARGIN, y, width - MARGIN * 2, height - y - MARGIN - 36, CARD_R, BLACK, 2);
  let cy = y + 18;
  for (const line of lines.slice(0, -1)) {
    if (cy > height - 60) break;
    drawText(canvas, width, height, faces.sansRegular16, line, MARGIN + 18, cy, BLACK, width - MARGIN * 2 - 36);
    cy += 22;
  }
  const foot = bar.replace(/^>\s*/, "");
  fillRect(canvas, width, height, MARGIN, height - 28, width - MARGIN * 2, 1, BLACK);
  drawText(canvas, width, height, faces.monoMedium14, foot.toUpperCase(), MARGIN, height - 22, BLACK, width - MARGIN * 2);
  return encodeCanvas(canvas, width, height, format, depth);
}

/** Public display in Garden: cards on a calm ground, sans for words, mono for labels. Public-tier only. */
function renderGarden(screen: TodayScreen, format: "bmp" | "png", depth: Depth, panel: Panel): Buffer {
  const { width, height } = panel;
  const canvas = new Uint8Array(width * height).fill(WHITE);
  const scale = height > 1000 ? 2 : 1;
  const margin = MARGIN * scale;
  const mark = MARK_40;
  drawMark(canvas, width, height, mark, margin, 14 * scale, BLACK);
  const titleFace = scale > 1 ? faces.sansSemibold32 : faces.sansSemibold24;
  const dateFace = faces.monoMedium18;
  drawText(canvas, width, height, titleFace, screen.greeting || "HMN", margin + mark.size + 12 * scale, 16 * scale, BLACK, width - margin * 2 - mark.size - 12 * scale - measure(dateFace, screen.date_label) - 16);
  const dateW = measure(dateFace, screen.date_label);
  drawText(canvas, width, height, dateFace, screen.date_label, width - margin - dateW, 18 * scale, BLACK);
  fillRect(canvas, width, height, margin, 52 * scale, width - margin * 2, 3 * scale, BLACK);
  let y = 64 * scale;
  const cardX = margin;
  const cardW = width - margin * 2;
  const pad = 16 * scale;
  const summaryH = 72 * scale;
  strokeRoundRect(canvas, width, height, cardX, y, cardW, summaryH, CARD_R, BLACK, 2);
  drawText(canvas, width, height, faces.sansMedium20, screen.summary, cardX + pad, y + 18 * scale, BLACK, cardW - pad * 2);
  if (screen.closing) {
    drawText(canvas, width, height, faces.sansRegular16, screen.closing, cardX + pad, y + 44 * scale, BLACK, cardW - pad * 2);
  }
  y += summaryH + 12 * scale;
  for (const section of screen.sections) {
    const rows = section.items.slice(0, 6);
    const rowH = 28 * scale;
    const headH = 28 * scale;
    const cardH = headH + rows.length * rowH + 16 * scale;
    if (y + cardH > height - 40 * scale) break;
    strokeRoundRect(canvas, width, height, cardX, y, cardW, cardH, CARD_R, BLACK, 2);
    drawText(canvas, width, height, faces.monoMedium14, section.label.toUpperCase(), cardX + pad, y + 10 * scale, BLACK, cardW - pad * 2);
    if (section.trailing) {
      const tw = measure(faces.monoMedium14, section.trailing);
      drawText(canvas, width, height, faces.monoMedium14, section.trailing, cardX + cardW - pad - tw, y + 10 * scale, BLACK);
    }
    let cy = y + headH;
    for (const item of rows) {
      if (item.glyph === "checkbox") {
        strokeRoundRect(canvas, width, height, cardX + pad, cy + 6 * scale, 12 * scale, 12 * scale, 6 * scale, BLACK, 2);
      } else {
        fillRect(canvas, width, height, cardX + pad, cy + 8 * scale, 8 * scale, 8 * scale, BLACK);
      }
      drawText(canvas, width, height, faces.sansMedium20, item.title, cardX + pad + 20 * scale, cy, BLACK, cardW - pad * 2 - 20 * scale);
      cy += rowH;
    }
    y += cardH + 10 * scale;
  }
  fillRect(canvas, width, height, margin, height - 28 * scale, width - margin * 2, 1, BLACK);
  const foot = `${screen.label.toUpperCase()}  ${screen.updated_label}`;
  drawText(canvas, width, height, faces.monoMedium14, foot, margin, height - 22 * scale, BLACK, width - margin * 2);
  return encodeCanvas(canvas, width, height, format, depth);
}

function encodeCanvas(canvas: Uint8Array, width: number, height: number, format: "bmp" | "png", depth: Depth): Buffer {
  if (depth === "bwry") {
    return encodePngIndexed(2, BWRY_INKS, (x, py) => (canvas[py * width + x] ?? WHITE) === WHITE ? 1 : 0, width, height);
  }
  if (format === "bmp") {
    return encodeBmp1((x, py) => (canvas[py * width + x] ?? WHITE) === WHITE);
  }
  if (depth === "16") {
    return encodePngGrey(4, (x, py) => ((canvas[py * width + x] ?? WHITE) === WHITE ? 15 : 0), width, height);
  }
  if (depth === "4") {
    return encodePngGrey(2, (x, py) => ((canvas[py * width + x] ?? WHITE) === WHITE ? 3 : 0), width, height);
  }
  return encodePngGrey(1, (x, py) => ((canvas[py * width + x] ?? WHITE) === WHITE ? 1 : 0), width, height);
}

function cleanAscii(value: string, max = 78): string {
  return [...value].map((ch) => (/[\x20-\x7e]/.test(ch) ? ch : ch === "·" || ch === "—" || ch === "–" ? "-" : " ")).join("").slice(0, max);
}

