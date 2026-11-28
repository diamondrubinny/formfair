# FormFair — plan

Author: Diamond Rubinny · started 2026-11-28

## Problem

Signup, checkout and shipping forms reject real people: an apostrophe in a surname, a one-letter name, a person with no family name, an Irish or British postcode, an eight-digit phone number, an email with `+` or a new TLD. Developers never see it; the rejected user leaves.

## Gap

| Layer | Exists? | Examples |
|---|---|---|
| Essays ("falsehoods programmers believe") | yes | awesome-falsehood |
| Name datasets and fixtures | yes | i18n testing data, CSV packs |
| Per-domain validation libraries | yes | libphonenumber, libaddressinput |
| A tool that runs *your* validator against a worldwide corpus and reports who is excluded | not found | no relevant result on GitHub or npm at the time of writing |

"Not found" is not "does not exist": the search covered GitHub, npm and the web on 2026-11-28.

## Product

Open-source CLI and TypeScript library. Give it a validator; it runs a corpus of valid inputs, reports false rejections grouped by feature and region, and suggests fixes. Exit code for CI.

## Architecture

```
CLI ──► Runner ──► Adapter (regex | module | html | json-schema)
           │           validateAll(values) -> boolean[]
           ▼
        Corpus ──► Results ──► feature stats + hints ──► Reporter (pretty | json | md | sarif)
```

No server, no database, no accounts, no telemetry. Zero runtime dependencies. Node 20+.

## Phases

| # | Phase | Status |
|---|---|---|
| 1 | Project skeleton, corpus schema validation, CI | done |
| 2 | Corpus v1: names, emails, phones, postal codes | done |
| 3 | Runner, regex adapter (worker + timeout), diagnosis, pretty/JSON reports, CLI | done |
| 4 | Adapters: `--module`, `--html`, `--json-schema` | next |
| 5 | Sharper diagnosis (isolate the offending character or length) | planned |
| 6 | Markdown and SARIF reports | planned |
| 7 | GitHub Action, npm release with provenance | planned |
| 8 | Run against widely copied patterns and publish findings | planned |

Later: `--url` adapter for live endpoints (localhost by default, rate limited, explicit opt-in for remote hosts), street addresses, browser extension, playground site.

## Threat model

| Threat | Control |
|---|---|
| ReDoS from the tested pattern | worker thread with timeout |
| `--module` executes arbitrary code | only a file the user names explicitly; documented; never loaded from the network |
| Malicious HTML input | static parsing only, scripts never executed |
| `--url` used to flood third-party sites | not in the MVP; see constraints above |
| Corpus poisoning through pull requests | schema validation, mandatory source, review |
| Supply chain | zero runtime dependencies, lockfile, `npm audit` in CI |

## Privacy

The tool collects and sends nothing. The corpus contains no real private individuals: common or generic names, phone numbers from fiction-reserved ranges or documentation-style digits, reserved example domains.

## Risks

- **Corpus accuracy** is the main risk: a wrong case is a false alarm. Every case carries a source; debatable inputs are marked `edge` and off by default; native-speaker review is invited.
- **Validity is contextual.** `--regions` narrows the run to the audience actually served.
- **Regex flavours.** JavaScript only for now.
- Not legal advice on accessibility or anti-discrimination law.

## Licensing

Code MIT, corpus CC0.
