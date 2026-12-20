# pact

[See the current screens](daylight/README.md). The [orange face](../public/mark.svg) pairs with [custom lowercase lettering](../public/art/pact.svg). Both use local SVG paths. The full PredictionVault name remains in the page title and the accessible home button label.

[Headspace](https://www.headspace.com/) informed the use of broad fields of colour, rounded typography and expressive characters. The letters and characters here were drawn for this project. Dates, prices, deadlines and verdicts are live text. The illustrations contain no user records.

| Current artwork | Use |
| --- | --- |
| [Opening scene](../public/art/look.svg) and [Beacon](../public/art/beacon.svg) | The demo post overlays a drawing. The text comes from the example. |
| [Missing entry](../public/art/missing.svg), [cent](../public/art/cent.svg) and [file check](../public/art/check-post.svg) | The reader can distinguish a missing entry from a changed amount. |
| [Library](../public/art/library.webp) | The orange character puts a page into a mint folder beside a flower. Used for saving and the empty ledger. |
| [Midnight](../public/art/midnight.webp) | The character sleeps on a blue cloud holding a sealed envelope during the wait. |
| [Open letter](../public/art/openletter.webp) | The character emerges from a teal envelope when the record is disclosed. |

The last three scenes were generated separately with ImageGen on transparent backgrounds and encoded locally with `cwebp -resize 720 0 -q 89`. The hand-drawn [alarm clock](../public/art/rise.svg) replaces the sleeping character when a confirmed forecast is ready to open. The SVG drawings and the [illustrated sequence](../src/ui/Story.tsx) use project-local assets. The author/reader selector includes the [SL UI source notice](../src/ui/preview/LICENSE).

[Local fonts](../src/ui/styles/base.css) include [Nunito](licenses/nunito.txt), [Golos Text](licenses/golos-text.txt) and [IBM Plex Mono](licenses/ibm-plex-mono.txt). [Lucide](licenses/lucide.txt) provides the UI icons. [React](licenses/react.txt), [React DOM](licenses/react-dom.txt), [Scheduler](licenses/scheduler.txt), [qrcode](licenses/qrcode.txt) and [dijkstrajs](licenses/dijkstrajs.txt) retain their notices. Zingo has its own [MIT license](../zingo/LICENSE.upstream).
