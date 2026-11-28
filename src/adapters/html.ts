import { domainToASCII } from 'node:url';
import { FormFairError, type Validator } from '../types.js';
import { DEFAULT_TIMEOUT_MS, testInWorker } from './regex.js';

export interface HtmlOptions {
  /** `name` or `id` of the input to test. Optional when the document has exactly one input. */
  input?: string;
  /** Abort a runaway `pattern` after this many milliseconds. Default 5000. */
  timeoutMs?: number;
}

export interface InputElement {
  attributes: Record<string, string>;
}

const INPUT_TAG = /<input\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const ATTRIBUTE = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Types whose value the user never types, so text constraints do not apply. */
const NON_TEXT_TYPES = new Set([
  'hidden', 'submit', 'button', 'reset', 'image', 'checkbox', 'radio', 'file', 'range', 'color',
  'date', 'datetime-local', 'month', 'week', 'time',
]);

/** The email pattern from the WHATWG HTML Standard ("valid email address"). */
const HTML_EMAIL =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

/** "Valid floating-point number" from the WHATWG HTML Standard. */
const HTML_NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?$/;

function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (match, dec, hex, named) => {
    if (dec !== undefined) return String.fromCodePoint(Number(dec));
    if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex as string, 16));
    return NAMED_ENTITIES[(named as string).toLowerCase()] ?? match;
  });
}

/** Extracts every `<input>` with its attributes. Static parsing only: scripts are never executed. */
export function parseInputs(html: string): InputElement[] {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, '');
  const inputs: InputElement[] = [];
  for (const tag of withoutComments.matchAll(INPUT_TAG)) {
    const attributes: Record<string, string> = {};
    for (const attr of (tag[1] ?? '').matchAll(ATTRIBUTE)) {
      const name = (attr[1] ?? '').toLowerCase();
      // The first occurrence wins, as in the HTML parser.
      if (name && !(name in attributes)) attributes[name] = decodeEntities(attr[2] ?? attr[3] ?? attr[4] ?? '');
    }
    inputs.push({ attributes });
  }
  return inputs;
}

function selectInput(inputs: InputElement[], wanted: string | undefined): InputElement {
  const textual = inputs.filter((i) => !NON_TEXT_TYPES.has((i.attributes['type'] ?? 'text').toLowerCase()));
  const describe = (i: InputElement) => i.attributes['name'] ?? i.attributes['id'] ?? '(unnamed)';

  if (wanted !== undefined) {
    const matches = textual.filter((i) => i.attributes['name'] === wanted || i.attributes['id'] === wanted);
    const first = matches[0];
    if (!first) {
      const available = textual.map(describe).join(', ') || 'none';
      throw new FormFairError(`no text input with name or id "${wanted}". Available: ${available}`);
    }
    return first;
  }
  const only = textual[0];
  if (!only) throw new FormFairError('the HTML contains no text input');
  if (textual.length > 1) {
    throw new FormFairError(`the HTML has ${textual.length} text inputs; choose one with --input. Available: ${textual.map(describe).join(', ')}`);
  }
  return only;
}

function parseLength(value: string | undefined): number | undefined {
  if (value === undefined || !/^\d+$/.test(value.trim())) return undefined;
  return Number(value.trim());
}

/** Compiles a `pattern` attribute the way browsers do: anchored, `v` flag; an invalid pattern is ignored. */
function compilePattern(pattern: string): { source: string; flags: string } | undefined {
  const source = `^(?:${pattern})$`;
  for (const flags of ['v', 'u']) {
    try {
      new RegExp(source, flags);
      return { source, flags };
    } catch {
      // try the next flag set
    }
  }
  return undefined;
}

/**
 * Emulates the browser's built-in constraint validation for one `<input>`:
 * `type` (email, number), `pattern`, `minlength`, `maxlength` and `required`.
 * JavaScript validation attached to the form is not evaluated.
 */
export function htmlValidator(html: string, options: HtmlOptions = {}): Validator {
  const input = selectInput(parseInputs(html), options.input);
  const a = input.attributes;
  const type = (a['type'] ?? 'text').toLowerCase();
  const minLength = parseLength(a['minlength']);
  const maxLength = parseLength(a['maxlength']);
  const required = 'required' in a;
  const notes: string[] = [];

  // `pattern` applies to text-like types only; the spec ignores it elsewhere.
  const patternApplies = ['text', 'search', 'url', 'tel', 'email', 'password'].includes(type);
  let pattern: { source: string; flags: string } | undefined;
  if (a['pattern'] !== undefined && a['pattern'] !== '' && patternApplies) {
    pattern = compilePattern(a['pattern']);
    if (!pattern) notes.push('the pattern attribute is not a valid regular expression; browsers ignore it');
  }
  if (type === 'number') {
    notes.push('type="number" also drops leading zeros and rejects spaces, letters and hyphens');
  }

  const parts = [`type=${type}`];
  if (a['pattern'] !== undefined) parts.push(`pattern=${JSON.stringify(a['pattern'])}`);
  if (minLength !== undefined) parts.push(`minlength=${minLength}`);
  if (maxLength !== undefined) parts.push(`maxlength=${maxLength}`);
  if (required) parts.push('required');
  const label = a['name'] ?? a['id'] ?? 'input';

  const passesStatic = (value: string): boolean => {
    if (value === '') return !required; // other constraints do not apply to an empty value
    // The DOM measures length in UTF-16 code units.
    if (minLength !== undefined && value.length < minLength) return false;
    if (maxLength !== undefined && value.length > maxLength) return false;
    if (type === 'email') {
      // Browsers convert an internationalized domain to punycode before validating.
      const at = value.lastIndexOf('@');
      const domain = at >= 0 ? domainToASCII(value.slice(at + 1)) : '';
      const candidate = at >= 0 && domain !== '' ? `${value.slice(0, at)}@${domain}` : value;
      if (!HTML_EMAIL.test(candidate)) return false;
    }
    if (type === 'number' && !HTML_NUMBER.test(value)) return false;
    return true;
  };

  return {
    description: `html <input ${label}> ${parts.join(' ')}`,
    notes,
    async validateAll(values) {
      const staticOk = values.map(passesStatic);
      if (!pattern) return staticOk;
      const matches = await testInWorker(pattern.source, pattern.flags, values, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      // An empty value never suffers from a pattern mismatch.
      return values.map((value, i) => staticOk[i] === true && (value === '' || matches[i] === true));
    },
  };
}
