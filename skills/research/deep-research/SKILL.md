---
name: deep-research
description: "Plan, search, cross-check and write a sourced research report on a question."
version: 1.0.0
author: local
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [Research, Report, Web, Sources]
    category: research
    related_skills: [grounded-citations, arxiv]
---

# Deep Research

Use when the user asks for a thorough answer that needs several sources, not a quick lookup.
Work in small steps and keep notes in a file so a long run survives context limits.

## Steps

1. **Scope** - restate the question in one line. List 3-6 sub-questions. If the goal is unclear, ask once, briefly.
2. **Plan file** - create `.hermes/research/<slug>/plan.md` with the sub-questions and a status per line.
3. **Search** - for each sub-question run 1-3 web searches. Open the 2-4 most relevant pages. Prefer primary
   sources (official docs, papers, filings) over summaries and blogs. Skip pages you cannot read.
4. **Notes** - append to `.hermes/research/<slug>/notes.md`: `[n] <url> - <what it says, with a short quote>`.
   Record the date and who published it. Write only what the page says.
5. **Cross-check** - for each key claim find a second independent source. Mark each claim
   `confirmed` (2+ sources), `single-source`, or `conflicting` (say how they differ).
6. **Report** - write `.hermes/research/<slug>/report.md`: a short answer first, then findings per sub-question
   with inline `[n]` citations, then a `Sources` list, then `Open questions` (what you could not confirm).
   Use the `grounded-citations` skill if it is available.
7. **Reply** - give the user the short answer, the 3-5 most important findings, and the report path.

## Rules

- Never cite a page you did not open. Never invent a quote, number or URL.
- Say plainly when evidence is thin, old, or from a vendor describing its own product.
- Keep going until each sub-question has an answer or a stated reason it has none; do not stop after one search.
- Stay within the user's scope; do not take actions on accounts or send anything.
