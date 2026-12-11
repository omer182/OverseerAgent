import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { validateLLMConfig } from "./lib/llm/index.js";
import promptRoutes from './routes/promptRoutes.js';
import './config/index.js'; // This will load and validate environment variables

const app = new Hono();

// No CORS middleware on purpose: the only caller is a server-to-server style
// client (a Siri Shortcut), never a browser page on another origin.

if (!process.env.PROMPT_TOKEN) {
  console.warn(
    "⚠️  PROMPT_TOKEN is not set: POST /api/prompt accepts requests WITHOUT authentication. " +
    "Set PROMPT_TOKEN and send 'Authorization: Bearer <token>' from the caller."
  );
} else {
  console.log("🔒 PROMPT_TOKEN is set: POST /api/prompt requires a bearer token");
}

// Validate LLM configuration
try {
  validateLLMConfig();
} catch (err: unknown) {
  console.error("Error validating LLM config:", err instanceof Error ? err.message : String(err));
  process.exit(1);
}

// Register routes
app.route("/api", promptRoutes); // Prefix all prompt routes with /api

const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 4000;
console.log(`🚀 Overseer Agent server running at http://localhost:${port}`);

const server = serve({
  fetch: app.fetch,
  port: port,
});

// Handle graceful shutdown on SIGTERM and SIGINT
process.on('SIGTERM', () => {
  console.log('SIGTERM signal received: closing HTTP server');
  server.close(() => {
    console.log('HTTP server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT signal received: closing HTTP server');
  server.close(() => {
    console.log('HTTP server closed');
    process.exit(0);
  });
});