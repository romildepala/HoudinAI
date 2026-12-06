# Remote answer tests

Local only. Nothing here talks to the real database or OpenRouter.

1. Start the fake AI: `node tests/remote/fake-ai.cjs` (port 5097).
2. Build and start the server in memory mode:
   `npm run build && HOUDINAI_MEMORY_STORAGE=1 OPENROUTER_API_KEY=x OPENROUTER_BASE_URL=http://127.0.0.1:5097 DATABASE_URL=postgres://none@127.0.0.1:1/none NODE_ENV=production PORT=5096 node dist/index.js`
3. Unit tests: `HOUDINAI_MEMORY_STORAGE=1 DATABASE_URL=postgres://none@127.0.0.1:1/none npx tsx tests/remote/unit.ts`
4. Browser tests (needs `playwright-core` and Chrome): `node tests/remote/e2e.cjs http://localhost:5096/ <screenshot folder>`

The iOS simulator test is `tests/ios/KeyboardUITests/RemoteAnswerUITests.swift`.
