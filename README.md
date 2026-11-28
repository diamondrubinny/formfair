# FormFair

**Find out which real people your form validation rejects.**

Somewhere right now a person called O'Brien is being told their name is invalid, someone in Dublin is told `D02 AF30` is not a postal code, and someone in Denmark is told their phone number is too short. The developer never finds out: rejected users just leave.

FormFair runs *your* validator against a worldwide corpus of **valid** inputs and tells you who you turn away, why, and how to fix it.

```
$ npx formfair check --field full-name --regex '^[A-Z][a-z]+ [A-Z][a-z]+$'

FormFair · field: full-name · regex /^[A-Z][a-z]+ [A-Z][a-z]+$/

✗ FAIL  20 of 21 valid values rejected

Rejected by feature  (one value can have several features)
  non-Latin script     8/8 all   e.g. 王秀英, 佐藤 陽菜, 김민준
  diacritics           5/5 all   e.g. Jean-Luc Lefèvre, Seán Ó Briain, Åsa Åkesson
  hyphen               2/2 all   e.g. Mary O'Connor-Smith, Jean-Luc Lefèvre
  period               2/2 all   e.g. John Smith Jr., J. R. Smith
  apostrophe           1/1 all   e.g. Mary O'Connor-Smith
  ...

How to fix
  non-Latin script: Match letters with \p{L} and marks with \p{M} (u flag) instead of A-Z.
  apostrophe: Allow the apostrophe (').
  ...

Regions with rejected examples (19): CN EG ES FR GB GR ID IE IL IN JP KR MM MX RU SA SE US VN
```

Plenty of essays explain these mistakes and several datasets list tricky names. FormFair is the step in between: a tool you point at your own validation, locally or in CI.

## Status

`0.1.0` — early. Four kinds of target work end to end: a regular expression, a function or schema exported from a module, an HTML `<input>`, and a JSON Schema. See the [Roadmap](#roadmap) for what is next.

## Install

Requires Node.js 20 or newer. No runtime dependencies.

```bash
npx formfair --help          # run without installing
npm install --save-dev formfair
```

## Usage

```bash
formfair check --field <field> <target> [options]
formfair corpus --field <field> [--include-edge]
```

### Targets

Pass exactly one.

| Target | What is tested |
|---|---|
| `--regex <pattern>` | A pattern, bare (`^[a-z]+$`) or literal (`/^[a-z]+$/i`). Add `--flags u` for a bare pattern. |
| `--module <file[#export]>` | A local JavaScript module. The export may be a function (sync or async), a `RegExp`, or an object with `safeParse()` such as a Zod schema. |
| `--html <file>` | One `<input>` in an HTML file, validated the way a browser would. Choose it with `--input <name-or-id>`. |
| `--json-schema <file>` | A string subschema in a JSON Schema file. Choose it with `--pointer /properties/postalCode`. |

```bash
formfair check --field family-name --module ./src/validators.js#familyName
formfair check --field email       --html ./signup.html --input email
formfair check --field postal-code --json-schema ./address.schema.json --pointer /properties/postalCode
```

**`--module`** executes the file, so only point it at code you trust; URLs are refused. Your function must return a boolean, or an object with a boolean `success` or `valid`. A thrown error counts as a rejection and is mentioned in the report. Any other return value stops the run with an error, because guessing whether `undefined` means "fine" or "failed" would make the report worthless. To test TypeScript, compile first or run FormFair under a loader (`node --import tsx node_modules/.bin/formfair ...`).

**`--html`** emulates built-in constraint validation: `type="email"`, `type="number"`, `pattern` (anchored, as browsers do), `minlength`, `maxlength` and `required`. Parsing is static; scripts are never run, so JavaScript validation attached to the form is not covered.

**`--json-schema`** evaluates `type`, `pattern`, `minLength`, `maxLength`, `enum` and `const`. `format` and composition keywords (`allOf`, `anyOf`, `$ref`, ...) are listed in the report as *not evaluated*, so you know when the real schema may be stricter.

| Field | What is tested |
|---|---|
| `given-name` | given names and single-name people |
| `family-name` | family names |
| `full-name` | whole names in one box, and single-name people |
| `email` | email addresses |
| `phone` | phone numbers as people type them |
| `postal-code` | postal codes from 70+ countries |

| Option | Meaning |
|---|---|
| `--regions IE,GB,IL` | only cases typical for these countries (universal cases always run) |
| `--include-edge` | also run inputs that are valid by standard but debatable in practice |
| `--format pretty\|json` | output format |
| `--fail-on any\|none` | `any` (default) exits 1 when something is rejected |
| `--timeout <ms>` | stop a runaway validator (default 5000) |

Exit codes: `0` nothing rejected, `1` valid values rejected, `2` usage or runtime error.

### Only ship to a few countries?

A shop that delivers only to Ireland may reject Japanese postal codes. Narrow the run:

```bash
formfair check --field postal-code --regex '^[A-Z]\d{2} ?[A-Z0-9]{4}$' --regions IE
```

### In CI

```yaml
- run: npx formfair check --field email --regex "$EMAIL_PATTERN"
```

### As a library

```ts
import { check, regexValidator, htmlValidator, jsonSchemaValidator, moduleValidator, type Validator } from 'formfair';

const report = await check(regexValidator('^[A-Za-z]+$'), { field: 'family-name' });
console.log(report.rejected, report.features, report.notes);

// Any validator works: implement validateAll.
const mine: Validator = {
  description: 'my signup rule',
  validateAll: async (values) => values.map((v) => v.length >= 2),
};
```

## How to read a report

- **note:** lines describe the target itself, for example an unanchored pattern or schema keywords that were not evaluated. Read them first.
- **all / some** — `all` means every corpus value with that feature was rejected. Those are the strongest leads and the only ones that get a fix hint.
- Features overlap. A phone number can be rejected for its spaces *and* its length; FormFair reports both and cannot always tell which one your validator objected to. Treat hints as leads, then re-run.
- **A pass is not a certificate.** The corpus is a sample of valid inputs, not a census of humanity.

## The corpus

Plain JSON in [`corpus/`](corpus), released under CC0 so any language or tool can reuse it.

```json
{
  "value": "O'Brien",
  "part": "family",
  "regions": ["IE", "GB", "US", "AU"],
  "note": "Apostrophe (U+0027) in an Irish family name.",
  "source": "w3c-names"
}
```

- Every case has a reason and a source.
- `confidence: "edge"` marks inputs that are valid by standard but that a form may defensibly reject (quoted email local parts, a postcode typed without its space). They run only with `--include-edge`.
- Features (`apostrophe`, `leading-zero`, …) are **derived from the value in code**, never hand-tagged.
- **No real private individuals.** Names are common or generic, phone numbers come from ranges reserved for fiction or use documentation-style digits, and email addresses use reserved example domains unless a real TLD is the point of the case.

The corpus is young and has not yet been reviewed by native speakers of every language it covers. Found a mistake, or is your country missing? See [CONTRIBUTING.md](CONTRIBUTING.md).

## Limits

- `--html` and `--json-schema` cover the keywords listed above, not every feature of browsers or of the JSON Schema specification.
- Regular expressions are evaluated by JavaScript (V8). PCRE, Python or Java patterns may behave differently.
- `--regex` uses `RegExp.prototype.test`, exactly as application code does. An unanchored pattern accepts any text containing a match; FormFair warns about it.
- Validity depends on context. Use `--regions` to match the audience you actually serve.
- FormFair is a testing aid. It gives no legal opinion about accessibility or anti-discrimination law.

## Roadmap

- [x] Corpus v1: names, emails, phone numbers, postal codes
- [x] Regex adapter with ReDoS timeout, diagnosis, fix hints
- [x] Pretty and JSON reports, CI exit codes
- [x] Adapters: exported function or schema (`--module`), HTML input (`--html`), JSON Schema
- [ ] Sharper diagnosis: isolate the offending character or length
- [ ] Markdown and SARIF reports
- [ ] GitHub Action
- [ ] Street addresses, more countries, more scripts

## Releasing

Maintainers: bump `version` in `package.json`, push, then publish a GitHub Release tagged `v<version>`. The `Publish to npm` workflow checks that the tag matches, runs the type check and tests, and publishes with npm provenance using the `NPM_TOKEN` repository secret.

## Privacy and security

FormFair runs entirely on your machine. It makes no network requests and collects no telemetry. See [SECURITY.md](SECURITY.md).

## License

Code: [MIT](LICENSE) © Diamond Rubinny. Corpus (`corpus/`): [CC0 1.0](corpus/LICENSE).

Commercial licensing or support: d@rubinny.net
