# Submission checks · 20 December 2026

Tested on macOS arm64 using Node 22.23.2, npm 10.9.8, Rust 1.96 for the scanner and Rust 1.97 for the ZIP 321 parser. The [README](../README.md#6-testing) lists the commands.

## Network evidence

The browser can independently request two public transactions through the Rust reader. The network provider supplies chain data. This is a check of the **locations and shielded actions** recorded in the demo. It does not prove what an encrypted memo says.

![Live lookup of Beacon's two transfers](screens/connected.webp)

| Provider | Command after building | Observed tip | Result |
| --- | --- | --- | --- |
| [testnet.zec.rocks](evidence/public-rocks.json) | `scanner/target/release/pv-scan example` | 4766682 | Both blocks and full transactions matched |
| [testnet.fastz.cash](evidence/public-fastz.json) | `scanner/target/release/pv-scan example-alt` | 4766683 | Both blocks and full transactions matched |

A fresh query will normally show a later tip. Each endpoint returned Ironwood action 1 in block 4762768 and action 0 in block 4762832. The two transfers were made earlier during the project. The [pending observations](evidence/pending.json) and [receipt](../examples/receipt.json) contain the same signed headers. Historical [incoming scan](evidence/r4/original.json) and [second provider](evidence/r4/cross-check.json) results predate this export. The incoming-only file is deliberately absent. No repeat payment was made. The current public lookup leaves the separate encrypted-message and completeness checks pending.

## Reader and author

| Check | Result |
| --- | --- |
| Build, lint and static types | Passed |
| Node suite | 73 passed including 32 Zingo checks |
| Chromium, Firefox and WebKit | 324 passed across the three engines |
| Rust scanner | 2 tests passed, formatting and Clippy passed |
| Native ZIP 321 parser | Both examples round-trip. The modified amount and missing memo are rejected. Rust 1.96 was insufficient for the wallet parser. With 1.97 the rendered QR test passed. |
| Local practice | ETH at $3,200.25, real countdown, recovery, publication and local verification in the [recording](DEMO.md) |
| Offline public example | Original returns LIMITED (2). A one-cent edit and a missing final number each return REJECTED (1). |
| Network errors | No success on stale or inconsistent data. Retry clears a previous success. Only an explicit user action starts the lookup. |

**Reproduction scope.** Browser tests use isolated local databases and deterministic transport doubles. The two provider lookups above were made separately over the network. Screen sizes are emulated. No physical phone tests or human usability study are claimed.

## Zingo PC and optional integration

The [Zingo extension](ZINGO.md) exports a signed recipient request with a separate purpose. Its unit suite exercises consent, directory changes and rejection. The client screenshots show an earlier test of the supplied patch. The submitted recording shows the file export only. No payment, production wallet integration, upstream acceptance or challenge award is claimed. Overpay is a separate manual check. The default flow never contacts that service.
