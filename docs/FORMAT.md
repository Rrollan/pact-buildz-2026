# PredictionVault 1

PV1 commits to an exact statement and a position in one author's log. A subscriber first obtains the author's **profile fingerprint** over a trusted channel. An internally consistent manifest supplied by a stranger does not authenticate the author.

## Byte rules

Each preimage is a JSON array of strings, with ECMAScript JSON.stringify escaping, no optional whitespace or trailing newline, encoded in UTF-8. NFC is required. Reject unpaired surrogates, control and bidirectional override characters in comments. All numbers inside preimages are unsigned base-10 ASCII strings without leading zeroes. All binary values are lowercase hex. Timestamps are Gregorian UTC with whole seconds, 2000–2099, exactly `YYYY-MM-DDTHH:mm:ssZ`. Reject offsets, leap seconds, date rollover and fractional seconds. Exchange files are JSON objects with exactly the documented keys. Their property order and formatting do not matter.

## Profile

The manifest is fixed before the first entry. Hash this array with SHA-256 to get its `profile` field.

```text
["PredictionVault/profile",format,network,purpose,pool,address,authorKey,viewKeyFingerprint,String(startHeight)]
```

- `format` is PV1. Live network is testnet. Pool is ironwood. The purpose string is `PredictionVault public commitments only`.
- `address` is a ZIP 316 revision 0 Unified Address with just the Orchard receiver at external diversifier index zero. This is the Ironwood delivery path on NU8. There is no transparent fallback. The generator retains only the external incoming viewing key. Funds received at this disposable test inbox cannot be recovered using the generated files.
- `authorKey` is the raw 32-byte Ed25519 public key, separate from Zcash. `viewKeyFingerprint` is SHA-256 of the canonical lowercase, ASCII, revision 0 testnet UIVK string, excluding the file newline. Only a dedicated Orchard component is accepted. Loading the key must also reproduce the receiver address.
- `startHeight` is an integer in the manifest. The first compact block scanned is this height, inclusive. The previous block is fetched to check the first link and tree size. The [demo manifest](../examples/manifest.json) was pinned separately in commit `6edd7480a822955b3fa3ade375205964f6d1e3c4`.
- Practice uses a separate fixture network, key, database, directory and synthetic receiver. It cannot satisfy a live check.

## Private recovery and public disclosure

The recovery file becomes the disclosure on deliberate publication. Its complete payload, in hash order, is represented by the following array. The domain is a constant and is not an object key.

```text
["PredictionVault/commit",format,network,profile,number,previous,deadline,asset,comparison,currency,cents,comment,salt]
```

Number starts at "1". Previous is 64 ASCII zeroes at genesis, otherwise the prior record's digest. Asset is BTC, ZEC, ETH or SOL. Comparison is gte (≥) or lt (<). Currency is USD. Cents is a positive integer string up to 14 digits. The UI parses decimal input without floating point. Comment is always present, empty or up to 120 Unicode code points. Salt is 32 bytes of fresh system randomness, hex encoded. The digest is SHA-256 of this byte sequence. Do not reuse a salt. The salt protects even a predictable price from enumeration before disclosure.

[The synthetic vector](../examples/vector.json) gives the complete canonical string, reproducible input and expected digest. Its sequential salt is for tests alone. [Web Crypto](../src/core/format.ts) and [Node crypto](../cli/digest.ts) independently assemble and hash those bytes.

## Signed memo

Sign this preimage using Ed25519, with no prehash outside the signature algorithm.

```text
["PredictionVault/memo",format,network,profile,number,previous,deadline,digest]
```

Transmit just the following array, including the 64-byte signature encoded as 128 hex characters.

```text
[format,network,profile,number,previous,deadline,digest,signature]
```

The text must round-trip byte-for-byte. Reject more than 512 bytes and noncanonical encodings. ZIP 302 zero padding after the final bracket is removed on read. PV1 requires one matching external Ironwood output for exactly 10,000 zatoshi (0.00010000 TAZ). The sender's own change does not pay this receiver. A third party can copy a signed memo and pay the same receiver. This confers no new authorship.

## Verification semantics

1. Require a fresh TLS lightwalletd testnet response on the [NU8 branch](https://zips.z.cash/zip-0280). Snapshot the best height and hash. Reject a tip over 900 seconds from the local clock. Check contiguous height, predecessor hashes, block time and Ironwood tree growth through the pinned tip. The scanner trial-decrypts compact actions and fetches matching full transactions. Check the returned height, parsed transaction ID, branch, action commitment, recipient, amount and decrypted memo. Re-read the tip block at the end. A reorg or truncated stream fails this run. Repeat from the manifest start on the next run.
2. Verify the profile and Ed25519 signature **before** admitting a memo. Ignore unrelated transfers. Collapse identical headers by earliest mined height. Keep different signed headers for one number as a conflict. Reject gaps, broken links, reversed block order and unconfirmed records for a complete series. Compare the full signed memo list, including its tail, when a site export is provided. Report a late or uncertain entry even when checking a different number. Disclosures are off-chain, so a missing disclosure means only that the verifier has not been given one.
3. One mined block suffices for this prototype. If block time is equal to or later than the deadline, timing fails. An earlier time within 90 seconds is marked uncertain. Only a lead **greater than 90 seconds** passes. This margin is a conservative application choice, not a consensus bound. Block timestamps are approximate and miners can influence them. A sufficiently large reorganization changes the result. The app uses local UTC to gate publication, marks a record Due for 15 minutes and then Overdue. A holder can release the file elsewhere earlier.
4. Recompute the target digest and compare every header field. Successful live verification requires a matching signature, content, timing, full scan and continuous series. A signed snapshot alone can demonstrate content matching, never independent inclusion. Fixture receipts and recorded replays are separately labelled.

The RPC service is trusted for canonical chain selection, completeness and block metadata. The reader does not validate proof of work or reconstruct the full chain. Another testnet provider can be selected to compare results. This establishes a record relative to one known profile. It cannot establish an author's identity, exclusive use of one profile, unpublished intentions, market outcomes or prediction accuracy.

## References

[ZIP 302 memos](https://zips.z.cash/zip-0302) · [ZIP 316 unified encodings](https://zips.z.cash/zip-0316) · [ZIP 321 payment requests](https://zips.z.cash/zip-0321) · [Zcash protocol](https://zips.z.cash/protocol/protocol.pdf) · [zecd wallet](https://zecd.org/quickstart.html)
