import type { Report } from '../types.js';

export interface PrettyOptions {
  color?: boolean;
  /** Extra lines printed under the summary, after the report's own notes. */
  notes?: readonly string[];
}

const LABELS: Record<string, string> = {
  'non-latin-script': 'non-Latin script',
  'tld-longer-than-4': 'TLD longer than 4',
  'tld-longer-than-6': 'TLD longer than 6',
};

function label(feature: string): string {
  return LABELS[feature] ?? feature.replace(/-/g, ' ');
}

/** Human-readable report. Meaning never depends on color alone: every status has a symbol and a word. */
export function formatPretty(report: Report, options: PrettyOptions = {}): string {
  const paint = (code: number, text: string): string =>
    options.color ? `\u001b[${code}m${text}\u001b[0m` : text;
  const bold = (t: string) => paint(1, t);
  const red = (t: string) => paint(31, t);
  const green = (t: string) => paint(32, t);
  const dim = (t: string) => paint(2, t);

  const lines: string[] = [];
  lines.push(`${bold('FormFair')} ${dim('·')} field: ${report.field} ${dim('·')} ${report.target}`);
  lines.push('');

  if (report.rejected === 0) {
    lines.push(green(`✓ PASS  all ${report.total} valid values accepted`));
  } else {
    lines.push(red(`✗ FAIL  ${report.rejected} of ${report.total} valid values rejected`));
  }
  for (const note of [...report.notes, ...(options.notes ?? [])]) lines.push(dim(`  note: ${note}`));

  if (report.rejected > 0) {
    lines.push('');
    lines.push(bold('Rejected by feature') + dim('  (one value can have several features)'));
    const width = Math.max(...report.features.map((f) => label(f.feature).length));
    for (const f of report.features) {
      const share = `${f.rejected}/${f.total}`.padStart(7);
      const marker = f.always ? 'all ' : 'some';
      lines.push(`  ${label(f.feature).padEnd(width)} ${share} ${marker}  ${dim('e.g.')} ${f.examples.join(', ')}`);
    }

    const hinted = report.features.filter((f) => f.always && f.hint);
    if (hinted.length > 0) {
      lines.push('');
      lines.push(bold('How to fix'));
      for (const f of hinted) lines.push(`  ${label(f.feature)}: ${f.hint}`);
    }

    if (report.regionsAffected.length > 0) {
      lines.push('');
      lines.push(
        `${bold('Regions with rejected examples')} (${report.regionsAffected.length}): ${report.regionsAffected.join(' ')}`,
      );
    }
  }

  lines.push('');
  lines.push(dim('The corpus is a sample of valid inputs, not a census. A pass is not proof of inclusiveness.'));
  return lines.join('\n');
}
