import axios from 'axios';
import { OVERSEERR_URL, OVERSEERR_API_KEY, profileMap } from '../config/index.js';
import { logSafe } from '../lib/logSafe.js';
import { MediaIntent } from './mediaIntentService.js'; // Assuming MediaIntent will be used here

export interface OverseerrSearchResult {
  id: number;
  mediaType?: string;
  mediaInfo?: {
    status?: number;
    seasons?: { seasonNumber: number; status?: number }[];
  };
}

const overseerrHeaders = {
  "X-Api-Key": OVERSEERR_API_KEY!,
  "Content-Type": "application/json",
};

export async function searchOverseerr(title: string): Promise<OverseerrSearchResult[]> {
  try {
    console.log("🔍 Searching Overseerr for:", logSafe(title));
    const res = await axios.get(`${OVERSEERR_URL}/api/v1/search`, {
      params: { query: encodeURIComponent(title) },
      headers: overseerrHeaders,
    });
    return res.data.results as OverseerrSearchResult[];
  } catch (err: unknown) {
    console.error("❌ Error searching Overseerr:", err instanceof Error ? err.message : String(err));
    throw new Error("Failed to search Overseerr");
  }
}

/**
 * Overseerr/Seerr MediaStatus, used for a title and for each of its seasons:
 * 1 unknown, 2 pending, 3 processing, 4 partially available, 5 available
 * (newer Seerr adds 6+ for blocklisted/deleted). Anything from 2 to 5 means
 * the season is already requested, downloading or on disk.
 */
const isCoveredStatus = (status: unknown) => typeof status === 'number' && status >= 2 && status <= 5;

/** MediaRequestStatus: 1 pending approval, 2 approved, 3 declined (4 failed, 5 completed in newer Seerr). */
const REQUEST_DECLINED = 3;

const isSeasonNumber = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;

export interface TvSeasonState {
  /** Regular (non-special) season numbers of the show, ascending. */
  all: number[];
  /** Seasons that are already requested, processing or available. */
  covered: number[];
}

/**
 * Reads a show's seasons and which of them are already taken care of, from
 * GET /api/v1/tv/{id}: `seasons` lists what exists, `mediaInfo.seasons` holds
 * per-season availability, and `mediaInfo.requests[].seasons` holds seasons in
 * requests that have not been declined (this is what catches requests still
 * waiting for approval, which have no media season row yet).
 */
export async function getTvSeasonState(tvId: number): Promise<TvSeasonState> {
  try {
    const res = await axios.get(`${OVERSEERR_URL}/api/v1/tv/${encodeURIComponent(String(tvId))}`, {
      headers: overseerrHeaders,
    });
    const data = (res.data ?? {}) as {
      seasons?: { seasonNumber?: number }[];
      mediaInfo?: {
        seasons?: { seasonNumber?: number; status?: number }[];
        requests?: { status?: number; seasons?: { seasonNumber?: number }[] }[];
      };
    };

    const all = (data.seasons ?? []).map(s => s.seasonNumber).filter(isSeasonNumber).sort((a, b) => a - b);

    const covered = new Set<number>();
    for (const s of data.mediaInfo?.seasons ?? []) {
      if (isSeasonNumber(s.seasonNumber) && isCoveredStatus(s.status)) covered.add(s.seasonNumber);
    }
    for (const r of data.mediaInfo?.requests ?? []) {
      if (r.status === REQUEST_DECLINED) continue;
      for (const s of r.seasons ?? []) {
        if (isSeasonNumber(s.seasonNumber)) covered.add(s.seasonNumber);
      }
    }

    return { all: [...new Set(all)], covered: [...covered].sort((a, b) => a - b) };
  } catch (err: unknown) {
    console.error("❌ Error fetching TV details:", err instanceof Error ? err.message : String(err));
    throw new Error("Failed to search Overseerr");
  }
}

export type TvSeasonPlan =
  | { kind: 'unknown-seasons' }
  | { kind: 'nothing-left' }
  | { kind: 'request'; seasons: number[]; truncated: boolean };

/**
 * Decides which seasons one prompt may request.
 *
 * Only seasons that are not already covered are requested, so asking again
 * after a capped request continues where the last one stopped. The result is
 * always an explicit list of at most `cap` seasons — "all" is never forwarded
 * to Overseerr, and if the show's season list is unknown "all" is refused
 * rather than sent uncapped.
 */
export function planTvSeasons(
  wanted: "all" | number[] | undefined,
  state: TvSeasonState,
  cap: number,
): TvSeasonPlan {
  let desired: number[];
  if (wanted === 'all') {
    if (state.all.length === 0) return { kind: 'unknown-seasons' };
    desired = state.all;
  } else if (Array.isArray(wanted) && wanted.length > 0) {
    desired = wanted;
  } else {
    desired = [1]; // Default to season 1 if not specified
  }

  const missing = desired.filter(n => !state.covered.includes(n));
  if (missing.length === 0) return { kind: 'nothing-left' };

  return { kind: 'request', seasons: missing.slice(0, cap), truncated: missing.length > cap };
}

export async function requestMedia(intent: MediaIntent, mediaId: number): Promise<unknown> {
  const { mediaType, profile } = intent;

  interface RequestPayload {
    mediaType: string;
    mediaId: number;
    profileId: number;
    tvdbId?: number;
    seasons?: "all" | number[];
  }

  const payload: RequestPayload = {
    mediaType,
    mediaId,
    // If the intent specifies a numeric profile use it, otherwise fall back to the
    // configured default profile for the media type (movies vs tv) from profileMap.
    profileId: profile ?? ((): number => {
      const mapKey = mediaType === 'movie' ? 'movies' : 'tv';
      const defaultProfile = profileMap[mapKey]?.default ?? profileMap['movies']?.default ?? 0;
      return defaultProfile;
    })()
  };

  if (mediaType === 'tv') {
    payload.tvdbId = mediaId;
    if (intent.seasons === 'all') {
      payload.seasons = 'all';
    } else if (Array.isArray(intent.seasons)) {
      payload.seasons = intent.seasons;
    } else {
      payload.seasons = [1]; // Default to season 1 if not specified
    }
  }
  console.log("📦 Requesting media with payload:", payload);
  try {
    const res = await axios.post(
      `${OVERSEERR_URL}/api/v1/request`,
      payload,
      { headers: overseerrHeaders }
    );
    if (!res.data) {
      throw new Error("Invalid response from Overseerr API");
    }
    return res.data;
  } catch (err: unknown) {
    console.error("❌ Error requesting media:", err instanceof Error ? err.message : String(err));
    throw new Error("Failed to request media");
  }
} 