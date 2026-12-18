import type { AiLevel } from "../net/types";

/** The level picker's choices, in order (M4). */
export const AI_LEVELS: { value: AiLevel; label: string }[] = [
  { value: "beginner", label: "初級" },
  { value: "intermediate", label: "中級" },
  { value: "advanced", label: "高級" },
];

const STORAGE_KEY = "engChatRoom.aiLevel";

/** Narrow anything (a stored string, a select's value) to a level; unknown
 * means intermediate, matching the server's default. */
export function toAiLevel(v: unknown): AiLevel {
  return v === "beginner" || v === "advanced" ? v : "intermediate";
}

/** The level picked last time, so the next AI partner starts there. */
export function loadAiLevel(): AiLevel {
  try {
    return toAiLevel(localStorage.getItem(STORAGE_KEY));
  } catch {
    return "intermediate"; // storage blocked (private mode etc.)
  }
}

export function saveAiLevel(level: AiLevel): void {
  try {
    localStorage.setItem(STORAGE_KEY, level);
  } catch {
    // not remembered — fine
  }
}
