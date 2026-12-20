# pact · Watch a forecast change by one cent

[**Watch the demo · 2 minutes 25 seconds**](https://github.com/Rrollan/pact-buildz-2026/releases/download/v1.0.0/Pact-BuildZ.mp4) · English narration · [English captions](Pact-BuildZ.en.srt) · [Русские субтитры](Pact-BuildZ.ru.srt)

One continuous screen recording of this implementation using an isolated local journal. The browser runs with a real clock. The public lookup contacts the network during the take. No wallet, personal data, new payments or private key exports are shown.

| Time | On screen | What to check |
| --- | --- | --- |
| 00:00 | The fictional Beacon post | The amount and deadline come from the example disclosure. |
| 00:06 | Check example | The prepared copy omits the second of two signed records. |
| 00:14 | Add one cent | The final digit changes and the content comparison fails. |
| 00:22 | Undo and restore | The second number is visible. Its price stays hidden. |
| 00:29 | Create an ETH forecast | Local practice, $3,200.25 and a short deadline. |
| 00:37 | Author and Reader | The deadline remains visible to the reader. |
| 00:43 | Download and reopen | The recovery file is checked locally. Its contents stay off screen. |
| 00:51 | Save forecast | The journal starts counting down. No funds move. |
| 00:57 | Return to the Beacon example | Read the two entries from the saved testnet receipt. |
| 01:07 | Check both blocks | Request the two public transactions through the local Rust reader. |
| 01:15 | Network response | Both locations match. The provider reports tip 4766695. This is a point-in-time observation. |
| 01:22 | Inspect verification details | The signature and opening match. Decrypting the shielded outputs and checking the entire series require an incoming file. |
| 01:42 | Save Zingo request | Optional signed handoff only. The patched wallet is a separate application. |
| 01:52 | Open the journal | The deadline has passed. Load the file for a private preview. |
| 02:01 | Reveal and download | The author creates a separate public copy. |
| 02:07 | Verify this record | The disclosed content matches the local record. The app has no market oracle. |
| 02:14 | Return home | Save, reveal, check. |

## Reproduce

Use the [connected walkthrough](LIVE.md#check-the-public-transactions-without-a-key). All practice state stays on the local machine. The live lookup checks Beacon's existing testnet transactions separately. The [complete script](Pact-BuildZ.en.srt) is timed to the recorded actions.

Chromium captured the app at 1920 × 1080 with a visible pointer. Playwright drove the interactions. The English voice was synthesized locally with [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) and the stock af_heart voice via kokoro-js. FFmpeg normalized timestamps and narration, encoded H.264 and AAC, and muxed two selectable text tracks. The MP4 is delivered separately from the source repository.

**Pact-BuildZ.mp4** · SHA-256 `794841d59d9cca4573b284edeeaabb16b01adb91399bcb511b00796531899cf0`
