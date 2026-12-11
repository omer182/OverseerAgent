import { Hono } from 'hono';
import { MAX_PROMPT_LENGTH, MAX_SEASONS_PER_REQUEST } from '../config/index.js';
import { logSafe } from '../lib/logSafe.js';
import { createPromptRateLimit, promptAuth, promptBodyLimit } from '../middleware/promptGuards.js';
import { extractMediaIntent } from '../services/mediaIntentService.js';
import { searchOverseerr, requestMedia, getTvSeasonState, planTvSeasons } from '../services/overseerrService.js';

const router = new Hono();

// Order matters: reject oversized bodies, then unauthenticated callers, and only
// then spend rate-limit budget — so junk without the token cannot lock the
// legitimate caller out.
router.post("/prompt", promptBodyLimit, promptAuth, createPromptRateLimit(), async (c) => {
  try {
    const body: unknown = await c.req.json().catch(() => null);
    const prompt = (body as { prompt?: unknown } | null)?.prompt;

    if (typeof prompt !== "string" || !prompt.trim()) {
      return c.json({ message: "Prompt is required" }, 400);
    }
    if (prompt.length > MAX_PROMPT_LENGTH) {
      return c.json({ message: `Prompt is too long (max ${MAX_PROMPT_LENGTH} characters)` }, 400);
    }

    console.log("📝 Received prompt:", logSafe(prompt, MAX_PROMPT_LENGTH));

    const extracted = await extractMediaIntent(prompt);
    const intent = extracted.intent;
    let seasonsTruncated = extracted.seasonsTruncated;
    console.log("🎯 Extracted:", logSafe(intent, 400));

    const searchResults = await searchOverseerr(intent.title);

    if (searchResults.length === 0) {
      return c.json({ message: "Media not found" }, 404);
    }

    const result = searchResults.find(r => (r.mediaType) === intent.mediaType);

    if (!result) return c.json({ message: "Sorry, I couldn't find that media." }, 404);

    if (intent.mediaType === "tv") {
      // A show is judged season by season, never by its overall status: after
      // a first (possibly capped) request Seerr marks the whole show as
      // pending/processing, and stopping there would make the remaining
      // seasons impossible to ask for.
      const plan = planTvSeasons(intent.seasons, await getTvSeasonState(result.id), MAX_SEASONS_PER_REQUEST);

      if (plan.kind === "unknown-seasons") {
        console.log("⚠️ Season list unavailable; refusing an uncapped 'all seasons' request");
        return c.json({ message: "I couldn't tell how many seasons this show has. Ask for specific seasons instead." }, 502);
      }
      if (plan.kind === "nothing-left") {
        console.log("✅ All requested seasons are already available/requested or processing");
        return c.json({ message: "All requested seasons are already available/requested or processing." }, 200);
      }

      intent.seasons = plan.seasons;
      seasonsTruncated = seasonsTruncated || plan.truncated;
    } else if (result.mediaInfo && result.mediaInfo.status) {
      const status = result.mediaInfo.status;
      // Movies keep the original gate: only status 1 (unknown) or 4 (partially
      // available) is requested; 2 pending, 3 processing and 5 available are
      // already taken care of.
      if (status !== 1 && status !== 4) {
        console.log("✅ Media already available/requested or processing");
        return c.json({ message: "This media is already processing, available, or has been requested." }, 200);
      }
    }

    await requestMedia(intent, result.id);
    console.log("📥 Media requested successfully");

    if (seasonsTruncated && Array.isArray(intent.seasons)) {
      return c.json({
        message: `Requested seasons ${intent.seasons.join(", ")} only: a single request is limited to ${MAX_SEASONS_PER_REQUEST} seasons. Ask again for the rest.`,
      }, 200);
    }

    return c.json({ message: "Media requested successfully." }, 200);
  } catch (err: unknown) {
    console.error("❌ Prompt Route Error:", err instanceof Error ? err.message : String(err));
    // Check if the error is from one of our services and rethrow if it's a specific message
    if (err instanceof Error) {
      if (err.message === "Failed to extract media intent" || 
          err.message === "Failed to search Overseerr" || 
          err.message === "Failed to request media") {
        return c.json({ message: err.message }, 500); 
      }
    }
    return c.json({ message: "Server failed to process prompt" }, 500);
  }
});

export default router; 