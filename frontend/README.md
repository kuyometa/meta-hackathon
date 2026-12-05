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

Needs full Xcode, CocoaPods (`brew install cocoapods`) and an iPhone with **Developer Mode**
on (Settings → Privacy & Security). The JS bundle is embedded, so the app runs with no Mac,
no Metro and no network (demo fixtures and meshes are bundled).

1. `npx expo prebuild --platform ios` (`ios/` is generated and never committed), then
   `cd ios && pod install`. The first run downloads React Native's prebuilt core (~100 MB).
2. Once per Mac: add your Apple ID in Xcode → Settings → Accounts, then open
   `ios/SafeTwin.xcworkspace` and pick your **Personal Team** under the SafeTwin target →
   Signing & Capabilities (bundle id `ai.safetwin.app`; change it if Xcode says it is taken).
3. Build and install from the command line (iPhone plugged in and unlocked):

   ```sh
   cd ios
   xcodebuild -workspace SafeTwin.xcworkspace -scheme SafeTwin -configuration Release \
     -destination 'id=<iPhone UDID>' -allowProvisioningUpdates -derivedDataPath build build
   xcrun devicectl device install app --device <iPhone UDID> \
     build/Build/Products/Release-iphoneos/SafeTwin.app
   ```

   `xcrun devicectl list devices` shows the UDID. The first signing asks for keychain
   access to the "Apple Development" key: allow it with the Mac password (Always Allow).
4. First launch: Settings → General → VPN & Device Management → trust the developer.
5. **Free signing expires after 7 days**: rebuild the day before the demo. Expo Go stays
   the backup.
