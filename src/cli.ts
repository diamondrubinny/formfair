#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { htmlValidator } from './adapters/html.js';
import { jsonSchemaValidator } from './adapters/json-schema.js';
import { moduleValidator } from './adapters/module.js';
import { regexValidator } from './adapters/regex.js';
import { casesForField } from './corpus.js';
import { formatJson } from './reporters/json.js';
import { formatPretty } from './reporters/pretty.js';
import { check } from './runner.js';
import { FIELDS, FormFairError, type Field, type Validator } from './types.js';

const EXIT_OK = 0;
const EXIT_REJECTIONS = 1;
const EXIT_USAGE = 2;

const HELP = `formfair — find out which real people your form validation rejects

Usage
  formfair check --field <field> <target> [options]
  formfair corpus --field <field> [--include-edge]

Fields
  ${FIELDS.join(', ')}

Target (exactly one)
  --regex <pattern>        Pattern: bare (^[a-z]+$) or literal (/^[a-z]+$/i)
  --module <file[#name]>   Local JS module exporting a function, a RegExp or a Zod-style schema.
                           The module is executed: only use code you trust.
  --html <file>            HTML file; emulates the browser's validation of one <input>
  --json-schema <file>     JSON Schema file; evaluates type, pattern, minLength, maxLength, enum, const

Target options
  --flags <flags>          Regex flags for a bare --regex pattern (e.g. u, i)
  --export <name>          Named export for --module (default: default, validate, schema)
  --input <name-or-id>     Which <input> to test for --html
  --pointer <json-pointer> Subschema for --json-schema (e.g. /properties/postalCode)

Options
  --regions <list>         Only cases typical for these ISO countries (e.g. IE,GB,IL)
  --include-edge           Also run inputs that are valid by standard but debatable in practice
  --format <format>        pretty (default) or json
  --fail-on <mode>         any (default): exit 1 if anything is rejected; none: always exit 0
  --timeout <ms>           Abort a runaway validator after this long (default 5000)
  -h, --help               Show this help
  -v, --version            Show the version

Exit codes
  0 nothing rejected · 1 valid values rejected · 2 usage or runtime error
`;

function version(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  return pkg.version;
}

function parseField(value: string | undefined): Field {
  if (value === undefined) throw new FormFairError('missing --field');
  if (!FIELDS.includes(value as Field)) {
    throw new FormFairError(`unknown field "${value}". Use one of: ${FIELDS.join(', ')}`);
  }
  return value as Field;
}

function parseRegions(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const regions = value.split(',').map((r) => r.trim().toUpperCase()).filter(Boolean);
  const bad = regions.find((r) => !/^[A-Z]{2}$/.test(r));
  if (bad) throw new FormFairError(`"${bad}" is not an ISO 3166-1 alpha-2 country code`);
  return regions;
}

function readText(path: string, what: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new FormFairError(`cannot read ${what} "${path}": ${(error as Error).message}`);
  }
}

interface TargetFlags {
  regex?: string | undefined;
  module?: string | undefined;
  html?: string | undefined;
  'json-schema'?: string | undefined;
  flags?: string | undefined;
  export?: string | undefined;
  input?: string | undefined;
  pointer?: string | undefined;
}

function buildValidator(values: TargetFlags, timeoutMs: number | undefined): Validator {
  const targets = (['regex', 'module', 'html', 'json-schema'] as const).filter((k) => values[k] !== undefined);
  if (targets.length === 0) throw new FormFairError('missing target: pass --regex, --module, --html or --json-schema');
  if (targets.length > 1) throw new FormFairError(`pass only one target, got: ${targets.map((t) => `--${t}`).join(', ')}`);
  const timeout = timeoutMs !== undefined ? { timeoutMs } : {};

  if (values.regex !== undefined) {
    return regexValidator(values.regex, { ...timeout, ...(values.flags !== undefined ? { flags: values.flags } : {}) });
  }
  if (values.module !== undefined) {
    return moduleValidator(values.module, {
      ...timeout,
      ...(values.export !== undefined ? { exportName: values.export } : {}),
    });
  }
  if (values.html !== undefined) {
    return htmlValidator(readText(values.html, 'HTML file'), {
      ...timeout,
      ...(values.input !== undefined ? { input: values.input } : {}),
    });
  }
  const path = values['json-schema'] as string;
  let schema: unknown;
  try {
    schema = JSON.parse(readText(path, 'JSON Schema file'));
  } catch (error) {
    if (error instanceof FormFairError) throw error;
    throw new FormFairError(`"${path}" is not valid JSON: ${(error as Error).message}`);
  }
  return jsonSchemaValidator(schema, {
    ...timeout,
    ...(values.pointer !== undefined ? { pointer: values.pointer } : {}),
  });
}

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      field: { type: 'string' },
      regex: { type: 'string' },
      module: { type: 'string' },
      html: { type: 'string' },
      'json-schema': { type: 'string' },
      flags: { type: 'string' },
      export: { type: 'string' },
      input: { type: 'string' },
      pointer: { type: 'string' },
      regions: { type: 'string' },
      'include-edge': { type: 'boolean', default: false },
      format: { type: 'string', default: 'pretty' },
      'fail-on': { type: 'string', default: 'any' },
      timeout: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  });

  if (values.version) {
    console.log(version());
    return EXIT_OK;
  }
  const command = positionals[0];
  if (values.help || command === undefined) {
    console.log(HELP);
    return command === undefined && !values.help ? EXIT_USAGE : EXIT_OK;
  }

  const field = parseField(values.field);
  const includeEdge = values['include-edge'] === true;

  if (command === 'corpus') {
    const cases = casesForField(field).filter((c) => includeEdge || c.confidence === 'common');
    for (const c of cases) {
      console.log(`${JSON.stringify(c.value)}\t${c.regions.join(',') || '*'}\t${c.confidence}\t${c.note}`);
    }
    return EXIT_OK;
  }

  if (command !== 'check') throw new FormFairError(`unknown command "${command}". Use "check" or "corpus"`);

  if (values.format !== 'pretty' && values.format !== 'json') {
    throw new FormFairError('--format must be "pretty" or "json"');
  }
  if (values['fail-on'] !== 'any' && values['fail-on'] !== 'none') {
    throw new FormFairError('--fail-on must be "any" or "none"');
  }
  let timeoutMs: number | undefined;
  if (values.timeout !== undefined) {
    timeoutMs = Number(values.timeout);
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) throw new FormFairError('--timeout must be a positive integer');
  }

  const regions = parseRegions(values.regions);
  const validator = buildValidator(values, timeoutMs);
  const report = await check(validator, { field, includeEdge, ...(regions ? { regions } : {}) });

  if (values.format === 'json') {
    console.log(formatJson(report));
  } else {
    const color = process.stdout.isTTY === true && process.env['NO_COLOR'] === undefined;
    console.log(formatPretty(report, { color }));
  }

  return report.rejected > 0 && values['fail-on'] === 'any' ? EXIT_REJECTIONS : EXIT_OK;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    // Known errors get a clean one-liner; anything else is a bug and keeps its stack.
    if (error instanceof FormFairError || (error instanceof Error && error.name === 'TypeError' && 'code' in error)) {
      console.error(`formfair: ${error.message}`);
    } else {
      console.error(error);
    }
    process.exitCode = EXIT_USAGE;
  },
);
