// Severities, shared by every command that reports findings (`lint` and `align`) and by SARIF.

export const SEVERITIES = ['error', 'warning', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** What the config can set a rule or a check to. */
export type SeveritySetting = Severity | 'off';

export function countBySeverity(
  findings: readonly { severity: Severity }[],
): Record<Severity, number> {
  const count = (severity: Severity) => findings.filter((f) => f.severity === severity).length;
  return { error: count('error'), warning: count('warning'), info: count('info') };
}
