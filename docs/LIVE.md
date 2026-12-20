# Run the Zcash testnet demo

There are two independent jobs. **A reader needs no wallet.** Complete the first section to audit the two existing transactions. Only create a new payer if you want to author a separate series.

Use a trusted computer and a current UTC clock. Run commands in the repository root. The tested environment is listed in [QA](QA.md).

## Check the public transactions without a key

With Node 22.23.2 and Rust 1.97 or newer, run `npm ci` followed by `npm run connected`. Open **Check example → Open evidence → Check on Zcash testnet → Check both blocks**. The network check starts only after the last click. If you started with `npm start`, run `npm run scanner` in a second terminal and retry. The public reader also runs independently of the site.

```sh
scanner/target/release/pv-scan example
scanner/target/release/pv-scan example-alt
```

The two commands ask testnet.zec.rocks and testnet.fastz.cash respectively about the public coordinates compiled from [the saved example](../examples/receipt.json). Each checks the network and fresh tip, both block hashes and times, transaction membership, full transaction IDs and referenced Ironwood action commitments against the compact data. The providers supply the chain data. They see the requested coordinates and the caller's IP. This lookup does not decrypt the memos, independently prove the contents of an encrypted output or scan the rest of the series. Those are separate checks below.

## Start with public files

A judge can reproduce the sample without contacting the author. From a checkout of the submitted SHA, with Node 22.22.2, run the following two commands separately. A successful offline check deliberately exits **2**. No wallet, browser, package install, Rust binary or network is required for this step.

```sh
node cli/preflight.ts
node cli/verify.ts --network testnet --manifest examples/manifest.json \
  --reveal examples/reveal.json --offline examples/receipt.json --ledger examples/series.json
```

Expect **REPLAY ONLY** and **LIMITED**. The preflight also exercises the edited disclosure and truncated list. The archive can be internally consistent even if a more recent record has been omitted. To see the rejection directly replace `reveal.json` with `changed.json`, or `series.json` with `truncated.json`, one at a time. Each exits **1**. Run `echo $?` immediately after a command to inspect its exit code.

## Read an existing profile, with the author site stopped

1. Get the manifest, the disclosure and an **incoming-only file** from the publisher. Obtain the expected 64-character profile fingerprint through a trusted, separate channel before following a series. The [demo manifest](../examples/manifest.json) was committed [before either transaction](https://github.com/Rrollan/prediction-vault/commit/6edd7480a822955b3fa3ade375205964f6d1e3c4). A fingerprint copied solely from an untrusted download cannot establish who sent it.
2. To audit exactly these two blocks, arrange private, authenticated access to the project's **disposable demo inbox** with its owner. If access is unavailable, [make your own new test series](#author-a-different-test-series) to exercise the same full path independently. Store it outside the checkout, restrict it to your user account, and set `INCOMING` below to its **path**. Never paste a key into a command, the app, chat, a public post or Git. The file permits reading **all** incoming amounts and memos for this disposable account, past and future. It cannot spend. A recovery file, wallet seed, signing key or full viewing key is neither requested nor accepted by the scanner.
3. Use an isolated checkout with Node 22.22.2, npm 10.9.7, native build tools and a current Rust toolchain. Run `npm run scanner` to build the locked binary. The CLI has no dependency on `node_modules`, the web server or the author's database. The demo uses the NU8 testnet branch `42e13092`. Unknown networks and upgrades fail closed.

4. Verify the publisher through a channel you already trust, for example a previously authenticated signing identity. Have them confirm the *full* public fingerprint and the first height (4762739 for this demo). Compare all 64 hex characters with the manifest's `profile` before use. The value shown below is the public test vector. Substitute the one you have authenticated. If it differs, stop. Keep the incoming export in a private directory with file mode 0600 on Unix. Close the author and reader sites. A connection refusal from `curl -fsS http://127.0.0.1:4312/api/state -o /dev/null` is expected.

```sh
npm run scanner
PIN=177555209048140fca40c6e835b9d839a2ca767ff4b1db1b68df7623e6c98edc
INCOMING="$HOME/private-demo/demo.uivk"
node cli/preflight.ts --live --pin "$PIN" --view-key-file "$INCOMING"
```

**READY**, exit 0, means the sample files, profile pin, local receiver identity and a current testnet.zec.rocks tip passed. This step does not scan the series or print the key. When using your own series, add `--manifest "$YOUR_MANIFEST"` to preflight, then replace the demo paths, pin and input files throughout. A failed prerequisite exits 1. The complete scan is a separate command.

```sh
node cli/verify.ts --network testnet --manifest examples/manifest.json \
  --pin "$PIN" --view-key-file "$INCOMING" --reveal examples/reveal.json \
  --ledger examples/series.json
```

Expect **VERIFIED**, exit 0. Check the five separate lines and record numbers. Nº 0001 was included at height **4762768**, Ironwood output 1. Nº 0002 is present without a supplied disclosure. This says nothing about copies of the second file held by someone else. The tip and confirmation count grow over time.

**A one-cent change** should leave the Ed25519 author check intact. The signed and recomputed digests differ. Expect **REJECTED**, exit 1. This also exercises a second network provider.

```sh
node cli/verify.ts --network testnet --manifest examples/manifest.json \
  --pin "$PIN" --view-key-file "$INCOMING" --reveal examples/changed.json \
  --source fastz --ledger examples/series.json
```

**Hide the final entry** while leaving the original disclosure intact. Expect exit 1 with number 2 in `comparison.missing`. Repeat with `examples/series.json` for exit 0. The optional `--ledger` argument names an ordered JSON array of signed memo strings.

```sh
node cli/verify.ts --network testnet --manifest examples/manifest.json \
  --pin "$PIN" --view-key-file "$INCOMING" --reveal examples/reveal.json \
  --ledger examples/truncated.json --json
```

If the key remains unavailable, keep the result [limited to replay](#start-with-public-files). The CLI never treats an archive as a live scan.

## Read-only browser

After installing the web dependencies with `npm ci`, use the same external incoming file and the built scanner.

```sh
PV_MODE=watch PV_MANIFEST="$PWD/examples/manifest.json" \
  PV_VIEW_KEY_FILE="$INCOMING" PV_SOURCE=fastz npm start
```

Open the printed loopback URL. Open **Profile and network** and compare the full fingerprint with your trusted copy. Go to **Verify**. The configured manifest is already selected. Import `examples/reveal.json` with **Import disclosure** and select **Run independent scan**. Under **Find a record or open a list**, choose **Open a signed list** with `examples/truncated.json`. Expect a missing № 0002 while the original content check remains valid. **Save public receipt** exports the evidence for replay. Only matched disclosures are remembered in the tab. **Clear checked files** or reload to forget them. This mode has no signing, publishing, payment or practice endpoints. The local scanner still needs network access.

## Author a different test series

These steps use **only disposable Zcash testnet accounts**. Never use a personal wallet, real funds or a shared machine. Incoming test coins at the commitment address are deliberately unspendable. A person with access to the isolated payer's files may be able to send its test coins.

### 1. Make a new receiver and pin the series

Use a fresh, private directory. Keep the same `PV_HOME` for every author command and subsequent restart. Save the generated path in a private note. Do not run this initialization again to resume a series.

```sh
umask 077
PV_HOME="$(mktemp -d "$HOME/pv-testnet.XXXXXXXX")"
export PV_HOME
npm ci
npm run scanner
scanner/target/release/pv-scan tip
npm run profile -- init
```

Check that the network is `testnet` and the tip looks current. Initialization creates a random external Orchard-only incoming key and a separate Ed25519 author pair. The receiver's spending key is never written. The profile fingerprint, start height and public manifest path are printed. Give readers **only** the public `$PV_HOME/testnet/manifest.json` and pin its fingerprint before the first commitment.

If you intend to grant incoming access, deliberately export a new file outside the checkout. That grant cannot be revoked. Share only with intended readers through a separate secure channel.

```sh
mkdir -m 700 "$PV_HOME/reader-copy"
npm run profile -- export-view "$PV_HOME/reader-copy/inbox.uivk" --share-all-incoming
```

### 2. Create a separate test payer

The weekend tests used [zecd](https://zecd.org/quickstart.html) **0.11.0-rc1**, cookie authentication, a single default wallet, the `zecrocks` backend and the supplied [restricted RPC configuration](zecd.testnet.toml). Use a clean shell without inherited wallet configuration. If port 19312 is occupied, stop setup and use a separate isolated environment. Never attach the app to the existing service.

```sh
cargo install --locked --version 0.11.0-rc1 --root "$PV_HOME/zec-tools" zecd
export PATH="$PV_HOME/zec-tools/bin:$PATH"
zecd --version
unset ZECD_MNEMONIC ZECD_RPC_PASSWORD ZECD_AGE_IDENTITY ZECD_KEYS_FILE ZECD_WALLET_PASSPHRASE
mkdir -m 700 "$PV_HOME/payer"
cp -n docs/zecd.testnet.toml "$PV_HOME/payer/zecd.toml"
zecd --testnet --datadir "$PV_HOME/payer" --server zecrocks config check
zecd --testnet --datadir "$PV_HOME/payer" --server zecrocks chain-info
```

Confirm testnet and compare the height against `pv-scan tip`. Run the next initialization once in the new empty payer. Its output includes confidential recovery material. Keep the redirected file private and outside Git. Do not open it during a recording.

```sh
( set -C
  umask 077
  zecd --testnet --datadir "$PV_HOME/payer" --server zecrocks init --wallet default \
    >"$PV_HOME/payer/initialization.private" 2>&1
)
```

After a successful initialization, get a **public deposit address for the payer**, then start the wallet. Leave it running. This command derives one Orchard address offline for a new account. The recorded run obtained its payer address through the equivalent `getnewaddress` RPC.

```sh
zecd --testnet --datadir "$PV_HOME/payer" --server zecrocks \
  derive-address --wallet default --address-type orchard --index 0
zecd --testnet --datadir "$PV_HOME/payer" --server zecrocks \
  --rpcbind 127.0.0.1 --rpcport 19312
```

Request test TAZ for that `utest1…` **payer** address through a [testnet faucet](https://jacknrose.co.uk/faucet-taz). Never fund the manifest address directly. Faucet availability and confirmation delays vary. Allow for payment fees and wait for spendable confirmations. The app checks the network, current and next branch, sync status, headers, balance and wallet before sending. It rejects a payer more than three blocks from the independent scan.

### 3. Seal, wait, reveal

In a second terminal, set `PV_HOME` to the **same** directory created above. A wallet is only needed to send. Keep the local site and wallet bound to loopback.

```sh
export PV_HOME="$HOME/pv-testnet.REPLACE_WITH_YOUR_SUFFIX"
PV_MODE=live PV_PAYMENT=zecd PV_SOURCE=rocks npm start
```

1. Inspect the profile and testnet badge. Open **Create**. Choose a time at least 15 minutes ahead, with more room if blocks are slow. Check UTC and local time.
2. Prepare the commitment. Save the private file away from synced folders, then reopen it to verify the backup. Check the recipient and amount. A single explicit send instructs the local payer to send 10,000 zatoshi plus its own fee. A returned txid or a mempool record is **pending**.
3. Use **Refresh** or **Check now** to rescan. The receiver checks the mined note. The record must be mined more than 90 seconds before its deadline to establish timing here. A second number becomes available once the first is confirmed.
4. After the observation time, open the record in **Ledger**, import the private recovery file and inspect the preview. **Reveal prediction** copies the opening to the local ledger. **Save disclosure** creates the file to give readers. You control distribution. The original is private until that choice.
5. Stop the author site. Run the reader commands with your own pinned fingerprint, manifest, external incoming export and disclosure. Use **Export signed list** for the optional list comparison.

**Manual wallet alternative.** `PV_MODE=live PV_PAYMENT=zip321 npm start` creates a [ZIP 321](https://zips.z.cash/zip-0321) request instead of using wallet RPC. Confirm the one shielded receiver, exact amount, testnet network and memo support in a compatible wallet. A missing or changed memo cannot confirm a record. The QR round trip was checked against the same ZIP 321 parser used by the test payer. Import through an external wallet app remains untested.

## Troubleshooting

- A failed send or lost acknowledgement can still have reached the wallet. **Do not pay again.** Check the dedicated payer and refresh. A reserved number stays blocked if no matching payment is ever mined. This version has no automatic replacement or retry.
- Unknown branch, stale tip, a changed tip block or an incomplete scan are failures. Try the other built-in source or wait and scan again. Never edit the manifest start height. Restart with the same directory to resume an existing series.
- For a lost local database, preserve the manifest, author key, incoming file and private recovery files. A rescan can repopulate mined signed headers. It cannot reconstruct unreleased contents, prior release choices or an unknown unmined payment. Resolve pending payments before doing anything else.
- Stop the site and the test payer with Ctrl+C after use. See [data retention](PRIVACY.md) before removing any files.
