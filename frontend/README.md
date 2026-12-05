# SafeTwin AI — mobile app (`frontend/`)

Expo + React Native + TypeScript. Owner: frontend-worker (ADR-0001).

```sh
npm install
npx expo start        # scan the QR code with Expo Go
npm run typecheck && npm run lint && npm test
```

## API mode

All backend access goes through `src/api` (`SafeTwinApi`, team guide §6):

| `EXPO_PUBLIC_API_MODE` | Client | Data |
|---|---|---|
| unset / `mock` (default) | `MockSafeTwinApi` | bundled contract fixtures, fully offline |
| `http` | `HttpSafeTwinApi` | the backend at `EXPO_PUBLIC_API_BASE_URL` (origin, e.g. `http://192.168.1.20:8000`) |

`http` without a base URL falls back to the mock. Both clients return the same contract
shapes, and every result keeps its `source` label for the badges.

## Demo fixtures

`assets/demo/` holds **copies** of `contracts/fixtures/*.json` and
`contracts/scene/fixtures/*.json`, so the app works with no network. `contracts/` is the
source of truth. Never edit the copies.

- After a contract change: `npm run sync:fixtures` (copies, and deletes copies whose
  contract fixture was removed), then commit `assets/demo/`.
- `npm run check:fixtures` exits 1 if a copy is stale. The test
  `src/api/__tests__/fixturesInSync.test.ts` fails too.
- A new fixture also needs an import in `src/api/fixtures.ts` (and a pair in that test).

## Standalone iPhone app (#120)

Needs full Xcode (App Store), CocoaPods and an iPhone with **Developer Mode** on (Settings → Privacy & Security).

1. `npx expo prebuild --platform ios` (`ios/` is generated and never committed), then `cd ios && pod install`.
2. Simulator check: `npx expo run:ios --configuration Release` (the JS bundle is embedded, so no Metro is needed).
3. Device: open `ios/SafeTwin.xcworkspace`, add your Apple ID in Xcode → Settings → Accounts, and select the **personal team** under Signing & Capabilities (bundle id `ai.safetwin.app`; change it if Xcode says it is taken).
4. Choose the **Release** scheme configuration (Product → Scheme → Edit Scheme → Run), connect the iPhone by USB and press Run.
5. First launch: Settings → General → VPN & Device Management → trust the developer profile.
6. **Free signing expires after 7 days**: rebuild the day before the demo. Expo Go stays the backup.
