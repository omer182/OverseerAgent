/**
 * Caller-controlled text must not be written to the log verbatim: a newline in
 * it would forge log lines. JSON-encode (escapes control characters) and cap
 * the length.
 */
export function logSafe(value: unknown, maxLength = 200): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
  const clipped = text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
  return JSON.stringify(clipped);
}
