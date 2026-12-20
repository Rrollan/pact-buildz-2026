<p align="center"><img src="docs/daylight/brand.png" width="166" alt="pact"></p>

<h1 align="center">Can you tell if a forecast changed?</h1>

<p align="center">Zcash Build Weekend Kazakhstan 2026 · Category III · Records &amp; Verification</p>
<p align="center"><a href="https://github.com/Rrollan/pact-buildz-2026/releases/download/v1.0.0/Pact-BuildZ.mp4"><b>Watch the 2:25 demo</b></a> · <a href="docs/DEMO.md">Chapters &amp; captions</a> · <a href="docs/QA.md">Test results</a> · <a href="docs/ZINGO.md">Zingo extension</a> · <a href="docs/PRIVACY.md">Privacy</a></p>

[![Beacon’s forecast and the three steps of a forecast](docs/daylight/home_en.webp)](https://github.com/Rrollan/pact-buildz-2026/releases/tag/v1.0.0)

**Find the missing post. Change one cent. Check both transactions.** Pact compares a published forecast with a signed commitment recorded in a shielded Zcash transaction. The author decides when to disclose the price.

### Try it in a minute

Run these commands from a fresh [checkout](#4-installation) with Node 22.23.2. No funds, credentials or wallet required.

```sh
npm ci
npm start
```

1. Open the printed local URL and choose **Check example**. Beacon’s second signed record is missing from our sample post.
2. Choose **Add 1 cent to the copy**. Inspect the changed digit, then restore the original.
3. For a live lookup, run `npm run scanner` once with Rust 1.97+ in another terminal. Choose **Open evidence → Check on Zcash testnet → Check both blocks**. [See the expected result](docs/screens/connected.webp).

To include the network reader from the start, use `npm run connected` in place of `npm start`. The practice journal runs locally. A complete inbox scan has [additional requirements](docs/LIVE.md).

## 1. Team

**Ruslan · Full-stack developer and sole team member.** Ruslan defined the problem, product flows and acceptance criteria, supplied the creative direction and directed development. Beacon is a fictional publication.

**AI use and prior work.** This submission packages PredictionVault developed for the weekend in a separate working repository. It includes the original testnet records, a redesigned interface and a public block lookup for judges. The new repository starts with an export of that work. OpenAI Codex contributed application code, tests, the wallet patch, documentation and screen recording. [Artwork and notices](docs/ART.md) cover generated scenes and original SVGs. The demo uses an offline synthetic voice. Zingo PC is an existing [MIT-licensed client](zingo/LICENSE.upstream).

## 2. Project Description

A subscriber sees a newsletter’s best calls. A screenshot can omit a losing call or show a new price. PredictionVault lets readers compare the published list and disclosed text against a signed sequence for a known profile.

| What the reader tries | What the evidence shows |
| --- | --- |
| [Check the demo copy](docs/daylight/gap.webp) | We removed № 0002. The snapshot still contains its signed header. Restoring the number reveals no price. The author could have disclosed it elsewhere. |
| [Change one cent](docs/daylight/cent.webp) | Beacon’s signed condition is BTC/USD ≥ $100,000.00 on 19 Dec 2026 at 15:18 UTC. The original header signature remains valid. The digest for $100,000.01 differs. |
| [Open evidence](docs/daylight/evidence.webp) | Inspect both block heights, compare exact memo bytes and see the limits of the source. Neither test says which price Bitcoin actually reached. |

## 3. Zcash Integration

A website operator can change a report or take the site down. A reader with an authenticated profile, dedicated incoming viewing key and compatible provider can still recover the sequence from shielded Zcash transactions. The author’s site and payer can both be offline.

- **Historical testnet evidence.** A separate `zecd 0.11.0-rc1` payer sent **0.00010000 TAZ** per commitment. [Two Ironwood outputs](docs/QA.md#network-evidence) were mined in blocks **4,762,768** and **4,762,832**, 854 and 892 seconds before their respective deadlines. Only № 0001 has a supplied disclosure. The browser can also check these two transaction locations against a fresh network response. Decrypting the incoming memos requires the dedicated read-only file.
- **[PV1 header](docs/FORMAT.md).** Each 376-byte memo carries the profile, number, deadline, linked digests and Ed25519 signature. The asset, comparison, price, comment and random 32-byte salt stay out of the memo. The plaintext recovery file holds the opening. A disclosure contains the same sensitive fields.
- **[Rust reader](scanner/src).** The scanner uses `zcash_client_backend`, `zcash_primitives`, `orchard`, `zcash_note_encryption` and tonic. It decrypts locally and checks full transactions, receiver, amount, memo, block links and tip. It trusts the selected lightwalletd for chain data. An incoming key exposes **all incoming amounts and memos** of that account, without spending authority. Use a dedicated testnet account.
- **[Zingo PC patch](zingo/zingo-pc.patch).** A separate signed support request lets the patched wallet check a proposed recipient against the testnet name directory with consent and repeat the check. A changed address blocks review. A match does not prove ownership. Review ends before payment and cannot affect the forecast verdict. [Build and scope](docs/ZINGO.md) · [Partner challenge](https://buildz.cash/challenge/zingo)

## 4. Installation

Tested on macOS arm64 with Node 22.23.2, npm 10.9.8 and current Chromium, Firefox and WebKit. Use a browser supporting Web Crypto and Ed25519.

```sh
git clone https://github.com/Rrollan/pact-buildz-2026.git
cd pact-buildz-2026
git rev-parse HEAD
npm ci
```

Compare the printed commit with the full SHA from the submission. If needed, run `git switch --detach <submitted-SHA>` before installation. Node runs TypeScript and SQLite directly. React, Vite and the bundled fonts use the [npm lockfile](package-lock.json). Install a Rust toolchain with Cargo and native build tools for [network checks](docs/LIVE.md) and the [ZIP 321 tests](tests/wallet/). The [Zingo client](docs/ZINGO.md) needs its pinned upstream, Yarn Classic and CMake.

## 5. Running the Project

```sh
npm start
```

This builds and serves the app on loopback. To keep a practice ledger separate from previous work, use `PV_MODE=fixture PV_HOME="$(mktemp -d)" npm start`. Reuse the same directory to retain your practice history. Stop with Ctrl+C. Use `npm run serve` for an existing build.

| Mode | Entry point | Scope |
| --- | --- | --- |
| Recorded testnet example | Home → Check example → Open evidence | Saved signed records and a reversible edit in this tab |
| Local practice | Create a forecast → Ledger (My forecasts on Home) | Local signatures and simulated blocks in a separate database |
| Someone else’s public files | Check a file → Open author profile | Ask the author for the manifest, disclosure and saved scan. Verify the fingerprint separately. A post URL alone cannot be checked. |
| Read-only watch | [Watch mode](docs/LIVE.md#read-only-browser) | A fresh scan of the configured inbox without author actions |
| Testnet author | [A dedicated series](docs/LIVE.md#author-a-different-test-series) | A separate, explicitly authorized test transfer via `zecd` or ZIP 321 |

[Configuration](.env.example) uses shell variables. `PV_PORT` defaults to 4312 and `PV_HOME` to `~/.prediction-vault` outside Git. The live sources are `rocks` and `fastz`. Overpay is a separate [manual Actions account check](.github/workflows/overpay.yml), off by default. There are no orders or browser credentials.

## 6. Testing

**Live public check.** With the scanner built, open [the evidence](http://127.0.0.1:4312/#receipt/gap), choose **Check on Zcash testnet → Check both blocks** and expect heights 4762768 and 4762832. The check uses public data only. It leaves the private memo and complete-series verdicts unchanged.

**Reader walkthrough.** Choose **Check example → Restore in copy**. Only the number returns. **Add 1 cent to the copy → Open evidence** shows the original signature and price mismatch. Restore the amount or return to the example. For a manual comparison, return to Home and choose **View source → Compare the records myself → Compare list**.

Under **Find a record or open a list**, use **Open a signed list** to try `examples/truncated.json`, then a wrong-shaped JSON file such as `{"list":[]}`. The previous omission stays visible under its own label. Retry with `examples/series.json`. Use **Clear comparison** to return to the picker. Under **Review recipient in Zingo**, follow the [client instructions](docs/ZINGO.md#try-the-two-requests) for the original and tampered requests.

**Author walkthrough.** In a fresh practice ledger choose **Create a forecast → Set a short deadline → Continue**. Save the recovery file privately. Reopen the same file and choose **Save forecast**. After the countdown, open the record in **Ledger**, import the recovery file and choose **Reveal prediction**. Keep the recovery file private. Share the disclosure only if you intend to publish the opening. **Verify this record** reports a local match.

**Independent offline check.** Stop the web service. Use a second checkout with Node alone. Confirm the profile fingerprint through a trusted channel first. The [example manifest](examples/manifest.json) contains the test profile used below. A value from the same bundle cannot independently establish identity.

```sh
PIN=177555209048140fca40c6e835b9d839a2ca767ff4b1db1b68df7623e6c98edc
node cli/preflight.ts
node cli/verify.ts --network testnet --manifest examples/manifest.json \
  --pin "$PIN" --reveal examples/reveal.json --offline examples/receipt.json \
  --ledger examples/series.json
```

Run the commands individually to observe their exits. The preflight and replay each return **2**. The matching original is **LIMITED** because no current chain data was read. Substitute `examples/changed.json` for the disclosure or `examples/truncated.json` for the list, one at a time. Each returns **1**. Only a fresh, complete matching [live check](docs/LIVE.md#read-an-existing-profile-with-the-author-site-stopped) can return **0**.

**Reproducible tests.** The browser suite uses disposable fixture servers. The 32 Zingo checks also run within `npm test`. They exercise the review logic with controlled directory responses. No payment is made.

```sh
npm run lint
npm run typecheck
npm run build
npm test
npx playwright install --only-shell chromium
npx playwright install firefox webkit
PV_ALL_BROWSERS=1 npm run test:browser
npm run test:zingo
npm run measure
```

Additional native checks use the ZIP 321 parser and scanner without a wallet or network scan.

```sh
PV_ALL_BROWSERS=1 npm run test:wallet
cargo fmt --manifest-path scanner/Cargo.toml --check
cargo test --locked --manifest-path scanner/Cargo.toml
cargo clippy --locked --manifest-path scanner/Cargo.toml --all-targets -- -D warnings
npm run scanner
```

## 7. Project Limitations

- A check covers one pinned profile through one scan tip. Other profiles, unpublished ideas, undistributed openings and early off-site sharing remain invisible. No price oracle, accuracy score or trading is involved.
- The demo uses one confirmation. A reorganization can change the result. Block time is approximate. A lead of 1–90 seconds is uncertain. Inclusion at or after the deadline fails. The app uses local time to gate disclosure.
- This is a local single-user prototype. Files are unencrypted. Losing the recovery file prevents disclosure. The demo receiver discards spending authority. Review [retention and removal](docs/PRIVACY.md#retention-and-removal).
- Live checks need a compatible NU8 provider and a current clock. A full inbox scan also requires a dedicated incoming file. No key is distributed. The ZIP 321 parser and QR round trip were tested. External wallet app import remains unverified.
- The Zingo extension runs in an unpackaged client. Mainnet, sending, installer distribution and upstream acceptance are outside this entry. [Verification notes](docs/QA.md) · [Demo guide](docs/DEMO.md)
