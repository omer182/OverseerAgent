import dotenv from "dotenv";

dotenv.config();

export const OVERSEERR_URL = process.env.OVERSEERR_URL;
export const OVERSEERR_API_KEY = process.env.OVERSEERR_API_KEY;

if (!OVERSEERR_URL || !OVERSEERR_API_KEY) {
  console.error("❌ Missing required environment variables: OVERSEERR_URL, OVERSEERR_API_KEY");
  process.exit(1);
}

/** Longest prompt accepted by POST /api/prompt. A spoken request is one sentence. */
export const MAX_PROMPT_LENGTH = 300;

/**
 * Most seasons a single prompt may request. "All seasons" of a show with more
 * than this is cut down to the first N, and the response says so — one request
 * must not be able to queue an entire decades-long series.
 */
export const MAX_SEASONS_PER_REQUEST = ((): number => {
  const n = Number(process.env.MAX_SEASONS_PER_REQUEST);
  return Number.isInteger(n) && n > 0 ? n : 10;
})();

export interface ProfileMap {
  [mediaType: string]: {
    [profileName: string]: number;
  };
}

export const profileMap: ProfileMap = {
  movies: {
    heb: 7,
    '4k': 8,
    default: 6,
  },
  tv: {
    '4k': 4,
    default: 6,
  }
};
