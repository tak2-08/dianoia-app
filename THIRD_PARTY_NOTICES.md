# Third-party notices

This project is a modified version of Hermes Agent. Parts added to it from elsewhere:

| Part | Where | Licence |
|---|---|---|
| Hermes Agent, Copyright (c) 2025 Nous Research | everything not listed in the second commit | MIT, [LICENSE](LICENSE) |
| PDF.js 6.5.438, Mozilla and contributors | `apps/desktop/public/pdfjs` | Apache-2.0, `apps/desktop/public/pdfjs/LICENSE` |
| PDF.js character maps, fonts and WebAssembly decoders | `cmaps`, `standard_fonts`, `wasm` in that folder | the licence files beside them |
| PDF.js text layer rules | `apps/desktop/src/app/chat/right-rail/pdf-viewer.css` (adapted) | Apache-2.0 |
| hermes-lang-ko, Copyright (c) 2026 Dante Labs | `extras/ko/ko.desktop.yaml` (modified: new strings added, product name changed) | MIT, `extras/ko/LICENSE` and `extras/ko/NOTICE` |

Packages installed by `pnpm` and `uv` keep the licences they ship with. Files that came with Hermes Agent keep the
notices they already carry.
