// Both JSON and SSE chat requests share one server budget. Allow transport cleanup
// before the browser aborts; speech and transcription keep their own deadlines.
export const NASIH_CHAT_DEADLINE_MS = 60_000;
export const NASIH_CHAT_CLIENT_TIMEOUT_MS = NASIH_CHAT_DEADLINE_MS + 5_000;
