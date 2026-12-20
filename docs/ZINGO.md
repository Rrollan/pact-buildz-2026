# Recipient review in Zingo PC

**Scope.** A reader can check the recipient of optional support for a disclosed forecast. The review runs in the Zingo PC Electron client and ends before payment. It cannot change the PV1 verification result. The [challenge](https://buildz.cash/challenge/zingo) contribution lives in this private repository. We have neither published an upstream fork nor requested an upstream merge.

![Zingo PC comparing the author statement with the testnet directory](screens/r4/zingo.png)

The actual testnet registration **zingoknowsnames.zcash** is a public example. Its owner is unknown to us. The demo author signed the observed mapping with the same Ed25519 identity as the two forecast headers. That signature establishes a statement by the profile. **Ownership of the name is unproved. Do not pay this address.** The issuance time is the author's clock for this later statement. Only the separately scanned forecast blocks speak to forecast time.

## Reproduce in an isolated checkout

The base is [zingolabs/zingo-pc 3.1.1, build 210](https://github.com/zingolabs/zingo-pc/tree/c784cc43b8802e73ebe2c9649fcc1a2a379fc0f6), [MIT](../zingo/LICENSE.upstream). We first built that unmodified revision, then applied and built the extension in a second clean checkout. The current renderer was rebuilt with the same native module from that pin. [Build and test evidence](QA.md#zingo-pc-and-optional-integration) records the module digest. Tested on macOS arm64 with developer tools, Node 22.22.2, Yarn Classic 1.22.22, stable Rust 1.100.1, CMake 3.31.6 and Electron 45.6.1. Have multiple GiB free for dependencies and a native release build. See [upstream prerequisites](https://github.com/zingolabs/zingo-pc/blob/c784cc43b8802e73ebe2c9649fcc1a2a379fc0f6/README.md#compiling-from-source). No installer, signing certificate, real wallet, account creation or mainnet is needed.

Start in PredictionVault. Use a fresh directory outside either repository and leave the pinned base detached. No API key or wallet data belongs in the build directory.

```sh
umask 077
npm ci
PV="$(pwd -P)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/pv-zingo.XXXXXXXX")"
ZINGO="$WORK/zingo-pc"
BASE=c784cc43b8802e73ebe2c9649fcc1a2a379fc0f6
git init -q "$ZINGO"
git -C "$ZINGO" fetch --depth=1 https://github.com/zingolabs/zingo-pc.git "$BASE"
git -C "$ZINGO" checkout --detach FETCH_HEAD
node zingo/apply.mjs "$ZINGO"
```

The [installer](../zingo/apply.mjs) checks the commit, repository root, clean state, applicable diff and new file destinations. It refuses reapplication. Keep the same terminal variables for the following blocks. With the toolchains above on PATH, run

```sh
(
  set -e
  cd "$ZINGO"
  export CARGO_NET_GIT_FETCH_WITH_CLI=true CARGO_BUILD_JOBS=4
  export CARGO_PROFILE_RELEASE_DEBUG=0 CARGO_INCREMENTAL=0 GENERATE_SOURCEMAP=false
  yarn setup
  yarn build
  CI=true node scripts/test.js --watchAll=false --runInBand
  node_modules/.bin/tsc --noEmit
  node_modules/.bin/eslint src/components/send/components/ProfileReview*.tsx \
    src/utils/zns.ts src/components/loadingScreen/StartupView.tsx \
    src/components/send/components/ToAddrBox.tsx src/root/Root.tsx
)
PV_ZINGO_COPY="$ZINGO" npm run test:zingo
```

Upstream `yarn setup` uses the frozen lockfile, runs its allowlisted scripts and can normalize the final newline in its own `package.json`. Keep those build effects in the disposable checkout. The supplied change introduces no new wallet dependencies. An upstream build can emit peer dependency and React test warnings. The [QA report](QA.md) separates them from failures.

## Try the two requests

1. Run `npm start` in PredictionVault. On **Example**, expand **Review recipient in Zingo**. Save the regular request and the test copy with a modified address. Alternatively use the checked-in [public statement](../examples/support.json). There is no private opening in either request.
2. From the same terminal that built Zingo, run the following command. Only this unpackaged review launch was tested end to end. It uses the production renderer in a fresh Electron profile. Leave installed consumer wallets closed.

```sh
(
  cd "$ZINGO" && ./node_modules/.bin/electron . --pv-testnet-review \
    --use-mock-keychain --disable-background-networking --no-first-run
)
```

3. Choose **Review PredictionVault recipient**. Compare the entire trusted fingerprint with one obtained independently. The prefilled value is for the fixture author only. The [manifest published before the transfers](https://github.com/Rrollan/prediction-vault/blob/6edd7480a822955b3fa3ade375205964f6d1e3c4/examples/manifest.json) documents the example. A download that supplies its own pin cannot establish trust.
4. Choose **Open signed request**. Pasting the local `pv-zns:1:` data link and choosing **Check signature** is equivalent. No URL handler is installed. Signature, profile and recipient format checks are local.
5. Read the metadata disclosure. Opt in to **Look up now**. Compare the two full Unified Addresses, registration block, source tip and reported confirmations. Approve a second lookup with **Recheck & review** within 60 seconds. Expect **Review complete · no transaction** only after two fresh, consistent responses. If the directory changes or becomes unavailable, stop and start over.
6. Choose **Another request** and open the tampered copy. An invalid signature blocks the lookup. There is no Send button in this flow.

![Zingo PC stops a modified recipient before lookup](screens/r4/zingo-blocked.png)

For the reproducible check below, `inspect` is offline. Both `--lookup` commands explicitly request real testnet network access. `smoke.mjs` launches the built Electron app, exercises both consents, checks both addresses, tests the bad request and prints a temporary screenshot directory. Run on a graphical desktop. Its temporary profile and captures can be removed after inspection.

```sh
cd "$PV"
PIN=177555209048140fca40c6e835b9d839a2ca767ff4b1db1b68df7623e6c98edc
node zingo/support.mjs inspect --pin "$PIN" --file examples/support.json
node zingo/support.mjs review --pin "$PIN" --file examples/support.json --lookup --zingo "$ZINGO"
node zingo/smoke.mjs --simulate "$ZINGO"
node zingo/smoke.mjs --lookup "$ZINGO" --expiry
```

The `--simulate` run uses the built wallet with [controlled main-process directory replies](../zingo/directory-smoke.mjs). Before consent the request counter must stay at zero. Cancel at the prompt, cancel an in-flight request, try an unavailable service, compare a mismatched recipient and change a previously matching address on the second pass. These are local simulations. The [consent prompt](screens/r4/zingo-consent.png) describes the host, status calls, directory pages and network metadata. Cancelling an in-flight lookup aborts the fetch and discards late replies. The service can already have received an earlier request.

The optional `--expiry` flag also switches to Russian, waits for the actual 60-second review timeout, tries a wrong fingerprint and pastes a valid data link. Expect the completed result to disappear at expiry, the incorrect pin to block review and the pasted request to require fresh consent. This adds no network lookup.

## Changes inside the client

| Component | Responsibility |
| --- | --- |
| [Upstream diff](../zingo/zingo-pc.patch) | Extends `src/utils/zns.ts`, preload and types with a bounded IPC operation. Adds a testnet entry in `ToAddrBox.tsx` and a launch path through `Root.tsx` and `StartupView.tsx`. The isolated launch avoids normal boot, wallet IPC handlers and the mainnet registry prefetch. |
| [ProfileReview](../zingo/overlay/src/components/send/components/ProfileReview.tsx) and [style](../zingo/overlay/src/components/send/components/ProfileReview.module.css) | EN/RU file or paste review, trusted pin, error reasons, consent twice, side-by-side addresses and expiry. Runs in Zingo's renderer with its Button and localization infrastructure. |
| [Main-process service](../zingo/overlay/public/pvReview.cjs) | Strict request decoding, recomputed PV1 profile, domain-specific signature verification, Zingo native `parse_address` and fresh lookup. Results are scoped to the requesting window. A new review consumes the previous result. |
| [Client tests](../zingo/overlay/src/components/send/components/ProfileReview.test.tsx) and [service tests](../zingo/review.test.mjs) | Mocked outcomes for drift, timeouts, stale answers, wrong registry/network, absent or forged binding, confusables, edits and overlapping requests. The [live smoke](../zingo/smoke.mjs) exercises a real directory match and the altered file. |
| [Reader export](../src/ui/Zingo.tsx) and [author utility](../zingo/support.mjs) | Transfer a signed public statement independently of the forecast, with no payment URI, private recovery file, incoming key or series. No signing endpoint is exposed by the server. |

## Binding and resolver

The new domain is `PredictionVault/author-recipient`. The signed bytes are the UTF-8 encoding of compact JSON in this order.

```text
[domain, 1, "testnet", profile, authorKey, canonicalName, address, issuedAt, purpose]
```

`issuedAt` is integral Unix time in seconds. Purpose is `demo` or `support`. The outer object has exactly `manifest`, `binding` and the 64-byte Ed25519 signature encoded in lowercase hex. The file accepts compact JSON or two-space formatting. The optional data link is base64url of the compact object, without padding, query or fragment. The submitted name must already have canonical lowercase `.zcash` spelling. Input normalization deliberately permits only 1–62 ASCII letters or digits plus an optional recognized suffix. Other aliases are outside this prototype. Existing [PV1 bytes](FORMAT.md) are unchanged.

For a **different, dedicated testnet author** with an independently known recipient, set `PV_HOME` to the private project directory created in [LIVE.md](LIVE.md), provide that author's pin, name and expected testnet UA, and use a new output path outside Git. This is optional and never required for the sample. It reads the existing author key locally and refuses a mismatched current address.

```sh
node zingo/support.mjs issue --lookup --zingo "$ZINGO" --pin "$AUTHOR_PIN" \
  --name "$TESTNET_NAME" --address "$EXPECTED_TESTNET_UA" --output "$WORK/statement.json"
```

Zingo's pinned [alias helper](https://github.com/zingolabs/zingo-pc/blob/c784cc43b8802e73ebe2c9649fcc1a2a379fc0f6/src/utils/zns.ts) uses SDK 0.12.0. Its verification expected a different status field in our live check. We compared the [resolver source and current private lookup](https://github.com/zcashme/zns-resolver/tree/b5a1ccb78eafe4c3b360f98611906d128496bc08) and tested the registry fingerprint against `zcashname-sdk` 0.19.0. The extension uses an independent bounded directory read for this action. The normal wallet resolver and caches retain their original behavior. [Zcash.me](https://zcash.me/) and [testnet names](https://testnet.zcashnames.com/) provide context for public names.

The only lookup target is `https://light.zcash.me/zns-testnet`. Each pass brackets paginated `list_names` with two `status` calls. The service checks the registry viewing-key fingerprint, reported synchronization, a stable height, directory length, unique names, supported action, expiry and native receiver parsing. It requests at most 2,000 names, 250 per page, 768 KiB per response and 15 seconds per pass. It rejects positive HTTP Age, redirects, tip regression and a different recipient, registration transaction or height. No cached fallback. The domain sees IP address, timing and directory pagination. The name is matched locally.

The source is trusted for the mapping and confirmations. This does not independently validate registry transactions, prove ownership, guarantee the next block or sign a transfer. A stale or inconsistent testnet resolver blocks support review. Forecast verification remains usable. No production packaging, installed wallet, mainnet or external upstream acceptance is claimed.
