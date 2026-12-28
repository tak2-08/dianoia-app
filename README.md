# Dianoia

[한국어](README.ko.md)

A calmer desktop app for a local AI agent. Dianoia is a modified version of
[Hermes Agent](https://github.com/NousResearch/hermes-agent) by Nous Research (MIT), rebuilt around one column, one
accent colour and the things an agent user reaches for every day.

This is an independent, unofficial project. It is not made, supported or endorsed by Nous Research.

![A formula with sliders drawn inside the answer](docs/dianoia/images/formula.png)

## What is different

**Answers that draw**
- `chart` blocks: line, area, bar, pie and scatter charts drawn by the app, with a value readout, a table view, and PNG
  or CSV download. Formulas become a graph with sliders you can drag and zoom.
- `visual` blocks: small interactive pages (simulations, step-by-step explanations) running inside the message. They run
  in a sandboxed frame with no network and no access to the app. If one fails, the chat says so and offers to ask for a fix.

**Files**
- Every answer lists the files it changed. Open, download one or all of them, or undo and redo the whole change.
  Files changed by terminal commands are not covered by undo.
- PDF viewer with page thumbnails, zoom, search and selectable text.
- Markdown viewer with a table of contents.

**Agent work**
- Task board: what waits for you, what is running, what is done, across all chats.
- Step list for long tasks. Skip or edit a step while the agent works.
- A sandbox for commands, its own browser space, and approval rules. The sandbox is a small virtual machine and is Windows only.

**Look and start-up**
- One sidebar instead of two, details moved into Settings, light and dark, Korean and English.
- On our test PC the local server was ready in 8.4 s instead of 16.0 s and used about 540 MB instead of 900 MB. Those are
  a few runs on one Windows 11 machine, not a benchmark.

| | |
|---|---|
| ![Chart in an answer](docs/dianoia/images/chart.png) | ![Interactive explanation](docs/dianoia/images/visual.png) |
| ![PDF viewer](docs/dianoia/images/pdf.png) | ![Files of an answer and the Markdown viewer](docs/dianoia/images/files.png) |
| ![Start screen](docs/dianoia/images/home.png) | |

The numbers and documents in the pictures are made-up examples.

## What is in this repository

The first commit is Hermes Agent at `364f6582`, without its `.github` folder. The second commit holds the changes, so
comparing the two shows exactly what is ours. Internal names (`hermes` commands, `~/.hermes`,
package names) are unchanged so existing data keeps working. The original README is
[README.hermes.md](README.hermes.md).

The Dianoia language model and its knowledge base are **not** included. The app talks to any OpenAI-compatible server,
for example `llama-server`; set its address in Settings.

## Build

Follow [CONTRIBUTING.md](CONTRIBUTING.md) for the toolchain, then from the repository root:

```
pnpm install --frozen-lockfile
cd apps/desktop
pnpm run dev      # development
pnpm run pack     # unpacked app
```

We build and use it on Windows 11 by placing the built files over an installed Hermes Agent desktop app. The full
installer build and macOS and Linux have not been tested with these changes. There is no ready-made download.

Optional:
- Korean interface: copy `extras/ko/ko.desktop.yaml` to the `locales` folder of your Hermes home and choose Korean.
- If you have a local Dianoia installation with a knowledge map, set `DIANOIA_HOME` or write its folder into
  `dianoia-home.txt` in your Hermes home. Without one, the menu entry stays hidden.

## Google sign-in

Forks must not use Nous Research's Google Cloud OAuth client. If you distribute a build, register your own; see
[LICENSE](LICENSE).

## License

MIT, see [LICENSE](LICENSE). Third-party parts keep their own licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
Hermes Agent and Nous Research names and artwork belong to their owners.
