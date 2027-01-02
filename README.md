# Dianoia

[한국어](README.ko.md)

**A desktop app that gives an AI agent a computer and a browser of its own, lets you watch it work, and lets you take over at any moment.**
You choose the model. Everything also works with a local model on your own PC.

[![The agent looks up two mountains in its own browser while its screen is shown live on the right](docs/dianoia/images/en/demo.webp)](https://github.com/tak2-08/dianoia-app/blob/main/docs/dianoia/videos/dianoia-demo-en.mp4)

**Watch it**: [the whole tour (about 3 and a half minutes)](https://github.com/tak2-08/dianoia-app/blob/main/docs/dianoia/videos/dianoia-demo-en.mp4) · [a short vertical film (about 70 seconds)](https://github.com/tak2-08/dianoia-app/blob/main/docs/dianoia/videos/dianoia-short-en.mp4)

**Install** (Windows 11): [download the zip](https://github.com/tak2-08/dianoia-app/releases/latest), unzip, double-click `Install Dianoia.cmd`, press Install. [Details](#getting-started)

This is an independent, unofficial project: a modified version of
[Hermes Agent](https://github.com/NousResearch/hermes-agent) (MIT) by Nous Research. It is not made, supported or endorsed
by Nous Research. English is built in; a few of the pictures below show the Korean interface.

- [What it does](#what-it-does)
- [Jobs we actually gave it](#jobs-we-actually-gave-it)
- [Compared with similar services](#compared-with-similar-services)
- [Safeguards and limits](#safeguards-and-limits)
- [What PC it needs](#what-pc-it-needs)
- [Getting started](#getting-started)

## What it does

### 1. A computer for the agent

The agent works in a small virtual machine (Debian Linux) inside your PC. It runs commands, installs programs, opens programs
with windows and uses them with a virtual mouse and keyboard. That machine cannot reach your files or home network; files
cross only through a fixed door.

| Screen | Terminal |
|---|---|
| ![A picture the agent made, open on the agent computer's screen](docs/dianoia/images/agent-computer.png) | ![The terminal shows the commands the agent ran](docs/dianoia/images/agent-terminal.png) |

- See its terminal, files and screen in the app, and type commands there yourself.
- No administrator rights, WSL or Docker. It runs on portable QEMU and takes about 2 GB of disk at first.
- 1 GB of memory by default. It switches itself off after 10 minutes without use.
- Choose where it is stored, move it later, or reset it to a clean system.

### 2. A browser for the agent

It looks, clicks and types like a person: searches, forms, menus, popups, downloads.

- The agent's browser is separate from yours. Cookies and sign-ins do not cross over by themselves.
- Every chat has its own tab, so several jobs do not get mixed up.
- When a quick search is not enough, it opens the real browser and reads the result pages.
- See which sites it is signed in to and sign it out of any of them.

### 3. Watch, step in, take over

![The agent asks for help at a sign-in page](docs/dianoia/images/handoff.png)

- **Take over**: the agent waits while you are in control. When you hand back, it looks at the screen again and goes on.
- **Asks for help**: at steps only a person should do (sign-in, one-time codes, CAPTCHAs, payment) it hands you the screen.
  It is told to pass CAPTCHAs to you, not to get around them.
- **Comments**: leave a remark while it works and it gets it right away.
- **Small window**: put the app away and the work screen follows in a small window.
- **Work record**: pages, commands and screens of each answer are kept, so you can go through them step by step. Password and
  card fields are painted over before a picture is saved.

### 4. Your own Windows apps

![The agent presses the buttons of the Windows calculator](docs/dianoia/images/desktop.png)

On request it also uses your Windows apps. It reads an app's buttons and fields instead of looking at screenshots, so steps
are quick and a model that cannot see images can do it. For screens that are only pictures, it uses the screen control that
comes with Hermes.

### 5. Your browser, with AI

The app also has a browser for you, apart from the agent's.

![Asking about the page you are reading, beside it](docs/dianoia/images/my-browser.png)

- Summarise, translate or ask about the page you are on. No tools run while you do.
- Decide what the agent gets when you hand it a page: only the address, also this site's sign-in, or an invitation into your
  tab for this one job.

### 6. Show it once

- Record what you do in your browser, or give it a video, and it writes the steps down as a skill. Passwords and card numbers
  are not read.
- After a longer job it notes which steps were needed and which were wasted, and uses that next time. You can read and delete
  these notes.

### 7. Longer jobs

- **Task board**: what waits for you, what is running and what is done, across all chats.
- **Steps**: skip or reword a step while the agent works.
- **Undo**: put back every file an answer changed, and forward again.
- **Plan first**: let it write a plan and build only after you approve.
- **Research**: it searches, cross-checks and writes a report with sources.

### 8. Finds it on the web, and shows where

A search that does not need the agent's browser stays quiet. Instead of a search screen you see "Searching the web…" and the
sites it found as small pills.

![Icons and titles of the sites found, as pills, while the agent searches](docs/dianoia/images/web-search.png)

Sentences in the answer end with their source. Point at it or press it, and a card opens with the page's picture, title, date and
summary.

![A card with a page's picture and summary, opened from a source mark](docs/dianoia/images/source-card.png)

| All sources at a glance | "Show me pictures" |
|---|---|
| ![The sources of an answer laid out with their pictures](docs/dianoia/images/sources.png) | ![Pictures of the pages found, under the answer](docs/dianoia/images/photos.png) |

- **Sources**: the button under an answer lays out the pages it used and the others that were found.
- **Asking what something looks like** shows the main pictures of the pages found under the answer.
- **Small models too**: when a model cites nothing at all, the app compares the figures and words of each sentence with the pages
  and adds the marks itself. The card says so. It is word matching, so it can be wrong; with too little to go on, no mark is added.
- **Reading pages**: without a reading service set up, your PC reads web pages and PDFs itself, so no company in between learns
  which pages you read. Addresses on your home network are refused.

Pictures and summaries come straight from each site. Pages used in an answer are read ahead so that their cards open quickly.

### 9. Answers that draw

Charts, maths, figures, comparisons and experiments appear right in the answer. There are two ways, both on by default.

| | Drawn by the app | Written by the model |
|---|---|---|
| What the model does | names a kind and gives the values | writes HTML and script |
| Which model | small ones too | one that codes well |
| Time | seconds | up to minutes |
| What for | the kinds below | anything there is no kind for |

![Gears, a cylinder, projectile motion, a surface, a triangle, a normal curve, a radar, sorting, a tangent, a flow chart, a Venn diagram and a comparison](docs/dianoia/images/drawings.png)

| Field | Kinds |
|---|---|
| Maths | functions, equations of circles and lines, inequalities, polar and parametric curves, tangents and derivatives, integrals, unit circle, number line, fractions, vectors, matrix transforms |
| Figures | triangles, polygons, circles and sectors, solids such as cylinders, cones and prisms, surfaces you can turn |
| Data | bar, line, area, pie, scatter, histogram, box plot, radar, heat map, funnel, waterfall, gauge, normal and binomial distributions |
| Overviews | tables, comparisons, pros and cons, quadrants, Venn diagrams, steps, timelines, flow charts, trees, cycles, schedules |
| Experiments | projectile, pendulum, spring, waves, refraction, lenses, orbits, gears, dice, coins, sorting and searching step by step |
| Try it | calculators with sliders, quizzes, flash cards |

![A quadratic with sliders for its coefficients; roots and vertex follow](docs/dianoia/images/formula.png)

- **Worked out by the app**: roots, extremes, crossings, areas and volumes are computed, and follow the sliders.
- **Saving**: as a picture with its title and results (PNG) or a table (CSV); every drawing can be enlarged.
- **Forgiving**: missing brackets and other field names are read. Where the meaning is unclear you get the reason, not a wrong drawing.
- **Pages written by the model** run in a frame with no network and no access to the app. Ways out to other addresses are closed too;
  one gap is known: deliberately hostile code could still send a signal through WebRTC. If a page fails, "Ask for a fix" sends the
  error back to the model.
- **Switches**: Settings > Chat turns each way off on its own.

![The two switches in the settings](docs/dianoia/images/drawing-settings.png)

We checked this with small models: Qwen3 4B and 1.7B, without a graphics card, each got 24 questions that call for a picture. All
came out as drawings, in 2 to 20 seconds per answer. That means a drawing appeared, not that its content was right: the 1.7B model
often got the facts of a timeline or a table of planets wrong.

| | |
|---|---|
| ![Binary search, one step at a time](docs/dianoia/images/visual.png) | ![Files of an answer and the Markdown viewer](docs/dianoia/images/files.png) |

Download the files an answer made one by one or all together; PDF and Markdown open beside the chat.

### 10. PRO mode

Speed and the state of your PC, beside the chat. Search the settings for `PRO` to turn it on. It is off at first.

| Beside the chat | Under the work screen |
|---|---|
| ![Speed, graphics card, CPU, memory, cache, tokens and active time beside the chat](docs/dianoia/images/en/pro.png) | ![The same figures moved under the panel on the right](docs/dianoia/images/en/pro-below.png) |

- **Speed**: tokens a second right now, the average of this chat, and how long the first token took. Tokens spent on thinking and
  on tool calls count too. The average carries on after a restart.
- **This PC**: graphics card load and memory, CPU, memory. The graphics card figures need an NVIDIA card.
- **The chat**: context used, share read from cache, tokens, and how long the agent has worked.
- **Place**: drag it beside the chat or under the work screen, resize it, fold it.

Where a server does not report its speed, it is estimated from the letters. Where a model hides its thinking, only the tokens that
arrived are timed.

### 11. Chat, work or code

A switch at the top left picks how the next chat works. Alt+1, 2 and 3 do the same.

| Chat | Code |
|---|---|
| ![The start page of chat mode](docs/dianoia/images/mode-chat.png) | ![Code mode with a live preview beside the chat](docs/dianoia/images/mode-code.png) |

- **Chat**: questions and writing. It loads 4 tools instead of 19, so the first request is 12,235 characters instead of 48,186 and a
  local model starts answering sooner. (Measured with our test setup; yours depends on the tools you turn on.)
- **Work**: the full agent with its computer, browser and apps.
- **Code**: a folder, changed files, a terminal and a live preview. **Plan first** makes it write a plan and change nothing until you
  approve it.
- Started in the wrong one? **Continue as** moves the chat to another mode without losing what was said.
- **This chat**, the panel on the right, gathers the steps, files and sources of the chat in one place.

### 12. Projects

![A project with its instructions, files and notes](docs/dianoia/images/project.png)

Keep the chats about one thing together, with instructions, files and notes that every chat in the project starts with. A project is an
ordinary folder on your PC, and the three modes share it.

### Inherited from Hermes Agent

Subagents, scheduled jobs, skills, memory, MCP and app connections, voice, web access, and messengers such as Telegram, Discord
and Slack are features of Hermes Agent. See the [original README](README.hermes.md) and its
[documentation](https://hermes-agent.nousresearch.com/docs/).

## Jobs we actually gave it

### The jobs in the film (Claude Sonnet 5.6)

Timed on 30 December 2026 while filming. We filmed several takes and kept good ones, so this says nothing about how often it succeeds.
Times are from the Korean takes.

| Job | What it did | Time |
|---|---|---|
| Look up Hallasan and Seoraksan on Wikipedia and compare their heights | Typed two searches, read the articles, made a table | 36 s |
| Draw a fractal tree on your own Linux computer and bring it over | Wrote and ran Python, showed the picture on its screen, copied the file | 23 s |
| Work out 128 × 46 with the calculator on my PC | Opened the app, pressed the buttons, read 5,888 | 30 s |
| Tell me which book to return first at the demo library | Handed the sign-in page to a person, took it back, read the loans | 37 s, including the person's sign-in |

There were failures too: asked for a rose curve, it drew one with four petals and said it had eight. Check the results yourself.

### With a local model (Dianoia 1.1)

Run on 29 December 2026 on a Windows 11 PC with an 8 GB GPU and a local model (Dianoia 1.1, a 35B mixture-of-experts model).
This is a demonstration of what such jobs look like, not a benchmark.

| Job | What it did | Time |
|---|---|---|
| Draw rose curves on your computer and bring the file to my folder | Installed two programs in Linux, wrote and ran Python, copied the picture to the PC | 3 min 43 s |
| Find the James Webb Space Telescope on Wikipedia and make a table | Typed in the search box, read the article, gave launch date, mirror size and position correctly | 58 s and 1 min 55 s (two runs) |
| Tell me which book to return first at the demo library | Handed the sign-in page to a person, took it back, read the loans | 1 min 24 s, including the person's sign-in |
| Work out 128 × 46 with my calculator | Opened the calculator, pressed the buttons, read 5,888 off the screen | 1 min 28 s and 1 min 53 s (two runs) |

In the library demo, a vaguer request ("hand me the screen") once made the model only talk about signing in instead of using the
hand-over. Results and speed depend heavily on the model you connect.

![Work record: going through the screens the agent used, step by step](docs/dianoia/images/trail.png)

## Compared with similar services

Put together on 29 December 2026 from each service's official documentation. These are not scores from hands-on tests, and
things may have changed since.

### Services that give an agent a computer

| | Dianoia | [Manus](https://manus.im/docs/features/desktop) | [Claude](https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork) | [ChatGPT](https://help.openai.com/en/articles/20001280-using-cloud-browser-in-chatgpt) | [OpenClaw](https://docs.openclaw.ai/) |
|---|---|---|---|---|---|
| Model that decides | Your choice, including a local model on your PC | Manus cloud. Planning stays in the cloud even when Studio works on your PC | Claude on Anthropic's servers | GPT on OpenAI's servers | Your choice, including local models |
| The agent's computer | A Linux virtual machine inside your PC | A cloud sandbox by default; a subscribed cloud computer or your own PC as options | An isolated cloud environment; an isolated virtual machine when code runs on your PC | Web and mobile tasks run in the cloud | Your machine directly. Sandboxing is off by default; Docker and others can be turned on |
| The agent's browser | Its own, on your PC | Cloud browser, or your Chrome or Edge through an extension | Built into the app, or your Chrome | Cloud browser | Its own profile, or your Chrome |
| A person can step in | Browser, virtual machine and PC apps | [Take Over](https://manus.im/docs/features/cloud-browser) for sign-ins, CAPTCHAs and similar | [Pauses and asks you](https://code.claude.com/docs/en/chrome) at sign-ins and CAPTCHAs | Asks you to take over when stuck | [Take control](https://docs.openclaw.ai/tools/browser/profiles) |
| Uses apps on your PC | Windows | macOS, Windows | [macOS, Windows](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork) | In the [desktop app](https://help.openai.com/en/articles/11752874-chatgpt-agent), depending on plan and settings | [macOS; experimental on Windows and Linux](https://docs.openclaw.ai/nodes/computer-use) |
| Goes on with your PC off | No | Cloud tasks do | Cloud tasks do | Cloud tasks do | The machine it runs on must be on |
| Cost | Free, open source; bring your own model | Credits | Paid plans | Paid plans | Free, open source; bring your own model |

**The main difference from Manus is where the work happens.** Manus works on a cloud computer by default, so it goes on while your
PC is off and needs little setup. Dianoia puts a similar arrangement (agent computer, browser, live screen, take over) inside
your PC. With a local model, your chats and files do not go to a model company and there is no usage fee. In return your PC has
to stay on, and speed and quality depend on your PC and model. Opening a web page still contacts that site, of course.

### Your browsing and the agent's browsing

In most AI browsers the agent acts **inside the browser you use**. Dianoia **keeps your browser and the agent's apart** and passes
over only what is needed.

![Choosing what the agent gets when you hand it the page you are on](docs/dianoia/images/hand-over-page.png)

| | Dianoia | [Perplexity Comet](https://www.perplexity.ai/comet) | [Gemini in Chrome](https://support.google.com/chrome/answer/16821166?hl=en) (auto browse) | [Claude in Chrome](https://support.claude.com/en/articles/12012173-get-started-with-claude-in-chrome) | [Manus Browser Operator](https://manus.im/docs/features/browser-operator) |
|---|---|---|---|---|---|
| Form | Two browsers in one app, yours and the agent's | A browser of its own | Built into Chrome | Chrome extension | Chrome and Edge extension |
| Where the agent works | Its own browser; your tab for one job if you invite it | Inside Comet | A tab of your Chrome | Your Chrome (side panel and new tabs) | A dedicated tab of your browser |
| Your sign-ins | Kept apart; handed over one site at a time | Not stated in the pages we read | Signs in through Google Password Manager if you allow it | Shares your Chrome's sign-ins | Uses your browser's existing sign-ins |
| Ask about a page | Summary, translation, side chat | Summary, translation, questions | Questions about the page | Questions and tasks in a side panel | Mainly for handing over tasks |
| Model | Your choice, can be local | Provided by Perplexity | Gemini | Claude | Manus |
| Terms | Free, open source | Core features free | US and India, paid Google AI plan, 18 or over | Paid plans | Credits |

Acting in your own browser is convenient for sites you are already signed in to. Keeping them apart takes one more step, but an
agent misled by a page does not have all of your sign-ins within reach. OpenAI's AI browser, ChatGPT Atlas, has been
[retired](https://help.openai.com/en/articles/20001371) and is left out.

### When something else suits you better

- The work must go on while your PC is off, or you want to use only a phone
- You do not want to set up a model and a server
- You need the strongest commercial models or a company's support
- You use macOS or Linux: the agent computer and app control have only been checked on Windows

The original [Hermes Agent](https://hermes-agent.nousresearch.com/docs/) is a fine choice too, with its own browser tools, screen
control and several places to run commands. Dianoia adds the Agent Center, the Linux virtual machine, the two separate
browsers, hand-over, the work record and a Korean interface.

## Safeguards and limits

![Permissions: how much it may do alone and which sites it may use](docs/dianoia/images/permissions.png)

- Three levels of how much it may do on its own. Even the freest one blocks very dangerous commands.
- Limit it to a list of websites or switch the internet off, separately for the browser and the agent computer.
- It asks before writing outside its work folder, and you can name folders it must never touch.
- Give one chat stricter settings, or files that delete themselves.

What this does not stop:

- The website limits do not cover commands in this PC's ordinary terminal. Turn the terminal tool off and use the agent computer
  if that matters.
- Off-limits folders are a fence for an agent that follows its instructions, not a wall against a program built to get around it.
- Web pages can hide instructions meant to mislead an agent. Check payments, contracts and important accounts yourself.

## What PC it needs

It depends on where the model runs. **Measured** figures come from our own PC; the rest are estimates based on them.

### With an API (the model runs elsewhere)

| | Minimum | Recommended |
|---|---|---|
| System | Windows 11, 64-bit | Windows 11, 64-bit |
| CPU | 4 cores | 6 cores or more |
| Memory | 8 GB | 16 GB |
| Graphics card | not needed | not needed |
| Disk space | 7 GB | 15 GB on an SSD |
| Also | internet, and an API key or subscription from the model's company | the same |

- Measured: the window and the server take about 1.4 GB of memory. The app takes 4.5 GB of disk, the agent computer about 2 GB at first.
- The agent computer takes 1 GB of memory more while it is on. With 8 GB, switch it on only when you need it.
- Chats and file contents go to the model's company, and use may cost money.

### With the model on your own PC

| | Minimum (small models, around 4B) | Recommended (a 35B mixture-of-experts model) |
|---|---|---|
| CPU | 6 cores | 6 cores or more (measured: Ryzen 5 5600X) |
| Memory | 16 GB | 32 GB |
| Graphics card | can do without | NVIDIA with 8 GB of its own memory or more (measured: RTX 3070) |
| Disk space | 12 GB | 30 GB or more on an SSD |
| Good for | short chats, pictures in answers | agent jobs with the browser and the computer |

- Measured on the recommended PC: a 35B mixture-of-experts model (a 13.7 GB file, about 16 GB with the files for vision and speed-up)
  wrote 33 to 37 tokens a second. The first question took 25 to 40 seconds to start because the instructions are read first; the next
  ones started after about 4 seconds. It was slower while the screen was being filmed.
- Measured: without a graphics card, a 4B model took 2 to 20 seconds for a short answer with a picture. We did not try long agent jobs
  with small models.
- The agent's instructions and tool descriptions alone are over 10,000 tokens. Give the model a context of 64k or more.
- Web search and the browsers need the internet here too. AMD and Intel graphics cards were not tried.

These changes were not tried on macOS or Linux.

## Getting started

**The quick way (Windows 11)**

1. Download `Dianoia-for-Hermes-Agent-….zip` from [Releases](https://github.com/tak2-08/dianoia-app/releases/latest) and unzip it.
2. Double-click `Install Dianoia.cmd`. If Windows stops it, choose "More info > Run anyway": the files are not signed.
3. Press **Install**. Dianoia then appears on the desktop.

- If Hermes Agent 1.0.7 is on the PC, it is copied. Otherwise the official package is downloaded from Nous Research (1.7 GB) and its
  signature is checked.
- Your Hermes Agent is not changed. Dianoia has its own program folder, chats and settings, and can bring your present ones along.
- To update, install the newer zip the same way. To remove it: Windows Settings > Apps.
- Needs 5 GB of free space, 7 GB when downloading.
- What we tried: installing from a copy of Hermes Agent, starting, updating and removing, on one PC. The download was not tried from
  start to finish.

**From source**: follow [CONTRIBUTING.md](CONTRIBUTING.md) for the toolchain, then from the repository root:

```
pnpm install --frozen-lockfile
cd apps/desktop
pnpm run dev      # development
pnpm run pack     # unpacked app
```

The installer's source is in `packaging/dianoia`. macOS and Linux have not been tested with these changes.

**After that**

1. **Model**: enter the address of an OpenAI-compatible server (for example `llama-server`) in Settings. The Dianoia language model
   and its knowledge base are not in this repository.
2. **Agent computer**: Agent > Computer > Install downloads QEMU and Debian from their official addresses, checks them and sets
   the machine up.
3. **Windows apps**: needs [agent-desktop](https://github.com/vercel-labs/agent-desktop) (Apache-2.0): `npm install -g agent-desktop`
4. **Korean interface**: included in the quick way; choose Korean in Settings. From source, copy `extras/ko/ko.desktop.yaml` to the
   `locales` folder of your Hermes home first.
5. **Knowledge map** (optional): with a separate Dianoia installation, set `DIANOIA_HOME` or write its folder into
   `dianoia-home.txt` in your Hermes home. Without one, the menu entry stays hidden.

## What is in this repository

The first commit is Hermes Agent at `364f6582` without its `.github` folder; the commits after it are the changes. Internal names
(`hermes` commands, `~/.hermes`) are unchanged so existing data keeps working.

The pictures and films come from a clean demo profile. The answers in the films are by Claude Sonnet 5.6; in the
PRO scene it is Dianoia 1.4 running on our own PC. Waiting was cut, and sped-up parts show by how much. The vertical film, and a few scenes of the tour (the replay and the wall of drawings), are redrawn after the real app. The sales figures, travel plan and demo library are made up. The space
pictures are NASA's. Text on the Wikipedia
screens is available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); its authors are listed in each
article's history.

## License

MIT, see [LICENSE](LICENSE). Third-party parts keep their own licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
Distributions must not use Nous Research's Google sign-in client; register your own ([NOTICE](NOTICE)). Product names and
trademarks mentioned here belong to their owners.
