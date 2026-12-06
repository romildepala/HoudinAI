# Real iOS keyboard tests

XCUITest suite that taps the **real iOS software keyboard** in Mobile Safari
(iPhone simulator), so native autocorrect, auto-capitalise and predictive text
actually run against the composer and the trick masking.

## Run

```bash
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer   # if xcode-select points at CommandLineTools
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
xcrun simctl boot "iPhone 18 Pro"

# app (no database needed) + test proxy on :5098
npm run build
DATABASE_URL=postgres://none@127.0.0.1:1/none NODE_ENV=production PORT=5099 node dist/index.js &
node tests/ios/test-proxy.cjs /tmp/chat-prompts.jsonl &

cd tests/ios && xcodegen generate
xcodebuild test -project HoudinKeyboardTests.xcodeproj -scheme KeyboardUITests \
  -destination "platform=iOS Simulator,name=iPhone 18 Pro"
# optional video: xcrun simctl io booted recordVideo --codec h264 run.mp4
```

`test-proxy.cjs` logs every `/api/chat` prompt exactly as the server receives
it (so tests can check the secret arrived letter-perfect), answers valid
tricks with a fake "It's …" reply (no AI cost), keeps chats in memory, and has
`/__setup?look=houdin|miracal&show=0|1` to reset settings between tests.

## Tests

1. Plain question with typos is corrected and capitalised.
2. Full trick: secret hidden on screen and exact at the server; question autocorrected.
3. Same in Show mode, starting from an empty box.
4. Backspace into the secret and retype it.
5. Question after a secret (predictive-bar tap is attempted; not always available in the simulator).
6. Miracal look.
7. Capitals and numbers in the secret.
8. Send, then send again: box clears, second prompt exact.
