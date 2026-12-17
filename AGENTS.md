# Working on the webhook receiver

- Use Node.js 24 and `npm ci` at the repository root. Run `npm run check` and `npm run demo` to verify changes locally. No build or credentials are needed.
- Keep the demo in memory with synthetic events and a local SDK transport. Keep the integration suite separate. It contacts Flint and can send a test event. Preview endpoint changes with `npm run setup` before applying them.
- Keep signature checks on the original body and reject live events. Commit to the inbox before returning success. Deduplicate deliveries by event ID and side effects by the business record they affect.
- Add handlers in `src/events.ts`. Test duplicate deliveries, out-of-order events, and retry behavior. Never use live keys or commit .env files, event payloads from a service, SQLite files, or logs.
