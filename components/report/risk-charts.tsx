import { humanize } from '@/lib/format';
import { threatModelSeverity } from '@/lib/severity';
import { IMPACT_RATINGS, LIKELIHOODS } from '@/lib/validation/custom-fields';
import type { Severity } from '@/db/schema/enums';

/**
 * Charts are inline SVG and CSS grid — no chart library and no canvas — so the printed
 * PDF is byte-deterministic and needs no JavaScript at render time (PDF export runs
 * with scripting disabled).
 */
const FILL: Record<Severity, string> = {
  CRITICAL: '#7f1d1d',
  HIGH: '#b91c1c',
  MEDIUM: '#c2410c',
  LOW: '#1d4ed8',
  INFORMATIONAL: '#4b5563',
};

export function SeverityBarChart({
  counts,
}: {
  counts: { severity: Severity; count: number }[];
}) {
  const max = Math.max(1, ...counts.map((row) => row.count));
  const barHeight = 22;
  const gap = 8;
  const labelWidth = 96;
  const chartWidth = 420;
  const height = counts.length * (barHeight + gap);

  return (
    <svg
      viewBox={`0 0 ${chartWidth} ${height}`}
      width="100%"
      style={{ maxWidth: 520 }}
      role="img"
      aria-label="Findings by severity"
    >
      {counts.map((row, index) => {
        const y = index * (barHeight + gap);
        const usable = chartWidth - labelWidth - 34;
        const width = row.count === 0 ? 0 : Math.max(2, (row.count / max) * usable);
        return (
          <g key={row.severity}>
            <text x={0} y={y + barHeight * 0.72} fontSize={11} fill="#374151">
              {row.severity}
            </text>
            <rect
              x={labelWidth}
              y={y}
              width={width}
              height={barHeight}
              fill={FILL[row.severity]}
              rx={2}
            />
            <text
              x={labelWidth + width + 6}
              y={y + barHeight * 0.72}
              fontSize={11}
              fill="#374151"
              fontWeight={600}
            >
              {row.count}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/**
 * Fills are dark enough for white text to clear WCAG AA (4.5:1). The earlier palette
 * combined mid-tone oranges/greys with 85%-opacity white, which failed on every cell —
 * a legibility problem on a printed client report, not just an audit checkbox.
 */
const CELL_FILL: Record<Severity, string> = {
  CRITICAL: '#7f1d1d',
  HIGH: '#b91c1c',
  MEDIUM: '#c2410c',
  LOW: '#1d4ed8',
  INFORMATIONAL: '#4b5563',
};

/**
 * The 5×5 likelihood × impact matrix that justifies threat-model severities, with the
 * cells the report's findings actually occupy marked.
 */
export function RiskMatrix({
  occupied = [],
}: {
  occupied?: { likelihood: string; impact: string; ref: string }[];
}) {
  const byCell = new Map<string, string[]>();
  for (const entry of occupied) {
    const key = `${entry.likelihood}|${entry.impact}`;
    byCell.set(key, [...(byCell.get(key) ?? []), entry.ref]);
  }

  return (
    <table style={{ tableLayout: 'fixed' }}>
      <thead>
        <tr>
          <th style={{ background: 'transparent', border: 'none' }}>
            <span className="sr-only">Likelihood by impact</span>
          </th>
          {IMPACT_RATINGS.map((impact) => (
            <th key={impact} style={{ fontSize: '8pt', textAlign: 'center' }}>
              {impact.toLowerCase()}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[...LIKELIHOODS].reverse().map((likelihood) => (
          <tr key={likelihood}>
            <th style={{ fontSize: '8pt', whiteSpace: 'nowrap' }}>
              {humanize(likelihood)}
            </th>
            {IMPACT_RATINGS.map((impact) => {
              const severity = threatModelSeverity(likelihood, impact);
              const refs = byCell.get(`${likelihood}|${impact}`) ?? [];
              return (
                <td
                  key={impact}
                  style={{
                    background: CELL_FILL[severity],
                    color: '#fff',
                    textAlign: 'center',
                    fontSize: '7.5pt',
                    padding: '6px 2px',
                  }}
                >
                  <div>{severity}</div>
                  {refs.length > 0 && (
                    <div style={{ fontWeight: 700, fontSize: '8pt' }}>{refs.join(', ')}</div>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
