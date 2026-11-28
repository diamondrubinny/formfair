# Contributing

The corpus is the heart of FormFair, and its accuracy decides whether anyone can trust a report. Corrections from people who actually live with a naming convention, postal system or numbering plan are the most valuable contribution.

## Add or fix a corpus case

Edit one file in `corpus/` and add one object:

```json
{ "value": "D02 AF30", "regions": ["IE"], "note": "Irish Eircode: letters and digits in both halves.", "source": "wikipedia-list" }
```

| Key | Rule |
|---|---|
| `value` | The input exactly as a person would type it. No surrounding whitespace. |
| `part` | Names only: `given`, `family`, `full` or `mononym`. |
| `regions` | ISO 3166-1 alpha-2 codes where the form is typical. `[]` means everywhere. |
| `note` | One sentence: what makes this input interesting and why it is valid. |
| `source` | A key from the file's `sources` map. Add a new `https` source if needed. |
| `confidence` | Omit for inputs any general-purpose form should accept. Use `"edge"` for inputs that are valid by standard but that a form may defensibly reject. |

Ground rules:

1. **Only valid inputs.** FormFair reports false rejections; a wrong case creates a false alarm.
2. **No real private individuals.** Use common or generic names. For phone numbers, prefer ranges reserved for fiction; otherwise use documentation-style digits. For emails, use reserved example domains unless a real TLD is the point of the case.
3. **Prefer one case per distinct shape** over many near-duplicates.
4. Do not add feature tags. Features are derived from the value in `src/features.ts`.

Then run:

```bash
npm install
npm test
```

The test suite validates the corpus structure and a set of sanity rules.

## Code

- TypeScript, strict mode, no runtime dependencies.
- Add a test for every behaviour change.
- `npm run typecheck && npm test` must pass.

## Reporting a wrong case

Open an issue with the value, why it is wrong, and a reference if you have one.
