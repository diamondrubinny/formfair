import type { Report } from '../types.js';

/** Machine-readable report. Only rejected cases are listed in full; accepted ones are counted. */
export function formatJson(report: Report): string {
  return JSON.stringify(
    {
      field: report.field,
      target: report.target,
      notes: report.notes,
      total: report.total,
      accepted: report.accepted,
      rejected: report.rejected,
      regionsAffected: report.regionsAffected,
      features: report.features,
      rejectedCases: report.results
        .filter((r) => !r.accepted)
        .map((r) => ({
          id: r.case.id,
          value: r.case.value,
          regions: r.case.regions,
          confidence: r.case.confidence,
          features: r.features,
          note: r.case.note,
          source: r.case.source,
        })),
    },
    null,
    2,
  );
}
