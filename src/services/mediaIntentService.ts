import { invokeChatModel } from "../lib/llm/index.js";
import { MAX_SEASONS_PER_REQUEST, profileMap } from "../config/index.js";

export interface MediaIntent {
  title: string;
  mediaType: "movie" | "tv";
  seasons?: "all" | number[];
  profile: number;
}

const MAX_TITLE_LENGTH = 200;

/** The profile ids this app is configured to use for a media type. */
export function allowedProfiles(mediaType: "movie" | "tv"): { ids: number[]; fallback: number } {
  const map = profileMap[mediaType === "movie" ? "movies" : "tv"] ?? {};
  return { ids: Object.values(map), fallback: map.default ?? 0 };
}

/**
 * The LLM's output is derived from caller-controlled text, so it is treated as
 * untrusted input: everything that reaches Overseerr is checked here.
 *
 * - `profile` must be one of the ids in profileMap for the media type;
 *   anything else (or nothing) becomes that type's default.
 * - explicit season lists are reduced to distinct positive integers and capped
 *   at MAX_SEASONS_PER_REQUEST. `seasonsTruncated` reports when that dropped any.
 */
export function normalizeIntent(raw: MediaIntent): { intent: MediaIntent; seasonsTruncated: boolean } {
  if (typeof raw.title !== "string" || !raw.title.trim()) {
    throw new Error("Intent has no usable title");
  }
  if (raw.mediaType !== "movie" && raw.mediaType !== "tv") {
    throw new Error("Intent has an invalid mediaType");
  }

  const { ids, fallback } = allowedProfiles(raw.mediaType);
  const profile = typeof raw.profile === "number" && ids.includes(raw.profile) ? raw.profile : fallback;

  const intent: MediaIntent = {
    title: raw.title.trim().slice(0, MAX_TITLE_LENGTH),
    mediaType: raw.mediaType,
    profile,
  };

  let seasonsTruncated = false;
  if (raw.mediaType === "tv") {
    if (raw.seasons === "all") {
      intent.seasons = "all";
    } else if (Array.isArray(raw.seasons)) {
      const distinct = [...new Set(raw.seasons.filter((s) => Number.isInteger(s) && s > 0 && s <= 1000))].sort(
        (a, b) => a - b,
      );
      seasonsTruncated = distinct.length > MAX_SEASONS_PER_REQUEST;
      if (distinct.length > 0) intent.seasons = distinct.slice(0, MAX_SEASONS_PER_REQUEST);
    }
  }

  return { intent, seasonsTruncated };
}

export async function extractMediaIntent(prompt: string): Promise<{ intent: MediaIntent; seasonsTruncated: boolean }> {
  try {
    return normalizeIntent(await invokeChatModel(prompt));
  } catch (err: unknown) {
    console.error("❌ Error extracting media intent:", err instanceof Error ? err.message : String(err));
    throw new Error("Failed to extract media intent");
  }
}
