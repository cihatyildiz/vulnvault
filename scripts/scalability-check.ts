/**
 * Scalability probe. Loads a large synthetic archive into the *test* database and reads
 * the plan for each hot query, so index coverage is verified rather than assumed.
 *
 * Run with:  npx tsx --env-file-if-exists=.env.local scripts/scalability-check.ts
 *
 * Rows are inserted with a single generate_series INSERT rather than through the service
 * layer — this measures query behaviour at volume, not write-path correctness (the
 * integration suite covers that).
 */
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

const FINDINGS_PER_PROJECT = 2_000;
const PROJECTS = 10;

const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) throw new Error('DATABASE_URL is not set');
const url = new URL(baseUrl);
url.pathname = '/vulnvault_test';

const pool = new Pool({ connectionString: url.toString(), max: 2, statement_timeout: 120_000 });
const db = drizzle(pool);

interface PlanSummary {
  label: string;
  ms: number;
  rows: number;
  nodes: string[];
  seqScanOnFindings: boolean;
}

async function explain(label: string, query: string): Promise<PlanSummary> {
  const result = await db.execute(
    sql.raw(`explain (analyze, buffers, format json) ${query}`),
  );
  const row = (result.rows[0] as Record<string, unknown>)['QUERY PLAN'];
  const plan = (Array.isArray(row) ? row[0] : row) as {
    Plan: Record<string, unknown>;
    'Execution Time': number;
  };

  const nodes: string[] = [];
  let seqScanOnFindings = false;

  const walk = (node: Record<string, unknown>) => {
    const type = String(node['Node Type']);
    const relation = node['Relation Name'] ? String(node['Relation Name']) : '';
    const index = node['Index Name'] ? String(node['Index Name']) : '';
    nodes.push([type, relation, index].filter(Boolean).join(' · '));
    if (type === 'Seq Scan' && relation === 'findings') seqScanOnFindings = true;
    for (const child of (node['Plans'] as Record<string, unknown>[] | undefined) ?? []) {
      walk(child);
    }
  };
  walk(plan.Plan);

  return {
    label,
    ms: plan['Execution Time'],
    rows: Number(plan.Plan['Actual Rows'] ?? 0),
    nodes,
    seqScanOnFindings,
  };
}

async function seedVolume(): Promise<{ assessmentId: string; reportId: string }> {
  console.log(`Loading ${PROJECTS} projects × ${FINDINGS_PER_PROJECT} findings…`);

  await db.execute(sql`
    truncate table audit_log, report_findings, reports, report_templates,
      evidence_attachments, finding_assets, findings, assessment_variables,
      assessment_activities, assessment_scope_items, assessments,
      vulnerability_templates restart identity cascade
  `);

  await db.execute(sql`
    insert into assessments (title, client_or_project_name, type, status, lead_assessor, finding_ref_prefix, finding_ref_counter)
    select 'Load project ' || g, 'Client ' || g, 'PENTEST', 'IN_PROGRESS', 'Bench', 'PT', ${FINDINGS_PER_PROJECT}
      from generate_series(1, ${PROJECTS}) g
  `);

  await db.execute(sql`
    insert into assessment_activities (assessment_id, type, sort_order)
    select id, 'PENTEST', 0 from assessments
  `);

  // Bodies are deliberately long and varied so the tsvector index has real work to do.
  await db.execute(sql`
    insert into findings (
      assessment_id, ref, type, title, severity, severity_rank, status,
      description, impact, remediation, cwe_id, custom_fields, sort_order
    )
    select
      a.id,
      'PT-' || lpad(g::text, 5, '0'),
      'PENTEST',
      (array['SQL injection in search','Reflected XSS in profile','IDOR on orders',
             'Weak TLS configuration','Verbose error disclosure','SSRF in webhook',
             'Broken access control on admin','Hardcoded credential in config'])[1 + (g % 8)]
        || ' #' || g,
      (array['CRITICAL','HIGH','MEDIUM','LOW','INFORMATIONAL'])[1 + (g % 5)]::severity,
      (array[5,4,3,2,1])[1 + (g % 5)],
      (array['DRAFT','CONFIRMED','REMEDIATED','ACCEPTED_RISK','FALSE_POSITIVE'])[1 + (g % 5)]::finding_status,
      repeat('The parameter is concatenated into a statement without parameterisation. ', 12)
        || ' unique-token-' || g,
      repeat('An attacker can read arbitrary rows from the customer database. ', 8),
      repeat('Replace concatenation with a parameterised query and reduce privileges. ', 8),
      'CWE-' || (79 + (g % 40)),
      '{"kind":"PENTEST","targets":["https://shop.example/a"],"exploitability":"PROVEN"}'::jsonb,
      g
      from assessments a
      cross join generate_series(1, ${FINDINGS_PER_PROJECT}) g
  `);

  await db.execute(sql`analyze findings`);
  await db.execute(sql`analyze assessments`);

  const assessmentRows = (
    await db.execute(sql`select id from assessments order by title limit 1`)
  ).rows as { id: string }[];
  const assessmentId = assessmentRows[0]?.id;
  if (!assessmentId) throw new Error('no assessment inserted');

  await db.execute(sql`
    insert into report_templates (name, sections_config, header_footer_config)
    values ('Bench', '[{"kind":"COVER","title":"x"}]'::jsonb, '{"showPageNumbers":true,"confidentialityLabel":"C"}'::jsonb)
  `);
  await db.execute(sql`
    insert into reports (assessment_id, title, version, sections_config, header_footer_config)
    values (${assessmentId}::uuid, 'Bench report', '1.0',
            '[{"kind":"COVER","title":"x"}]'::jsonb,
            '{"showPageNumbers":true,"confidentialityLabel":"C"}'::jsonb)
  `);
  const reportRows = (await db.execute(sql`select id from reports limit 1`)).rows as {
    id: string;
  }[];
  const reportId = reportRows[0]?.id;
  if (!reportId) throw new Error('no report inserted');

  await db.execute(sql`
    insert into report_findings (report_id, finding_id, included, sort_order)
    select ${reportId}::uuid, f.id, true,
           (row_number() over (order by f.severity_rank desc, f.ref asc) - 1)
      from findings f
     where f.assessment_id = ${assessmentId}::uuid
  `);

  const countRows = (await db.execute(sql`select count(*)::int as count from findings`))
    .rows as { count: number }[];
  console.log(`Loaded ${(countRows[0]?.count ?? 0).toLocaleString()} findings.\n`);

  return { assessmentId, reportId };
}

async function main() {
  const { assessmentId, reportId } = await seedVolume();

  const probes: [string, string][] = [
    [
      'workspace list (worst severity first, 100 rows)',
      `select * from findings
        where assessment_id = '${assessmentId}' and deleted_at is null
        order by severity_rank desc, ref asc limit 100`,
    ],
    [
      'workspace count (unpaginated total)',
      `select count(*) from findings
        where assessment_id = '${assessmentId}' and deleted_at is null`,
    ],
    [
      'status filter',
      `select * from findings
        where assessment_id = '${assessmentId}' and deleted_at is null and status = 'CONFIRMED'
        order by severity_rank desc limit 100`,
    ],
    [
      'full-text search across bodies',
      `select id, ref, title from findings
        where assessment_id = '${assessmentId}' and deleted_at is null
          and search_vector @@ websearch_to_tsquery('english', 'parameterisation')
        limit 50`,
    ],
    [
      'full-text search, rare term',
      `select id from findings
        where search_vector @@ websearch_to_tsquery('english', 'unique-token-1234') limit 10`,
    ],
    [
      'dashboard severity rollup (all projects)',
      `select severity, count(*)::int from findings where deleted_at is null group by severity`,
    ],
    [
      'dashboard open/resolved split',
      `select count(*) filter (where status in ('DRAFT','CONFIRMED'))::int,
              count(*) filter (where status in ('REMEDIATED','ACCEPTED_RISK','FALSE_POSITIVE'))::int
         from findings where deleted_at is null`,
    ],
    [
      'report bundle join (2000 findings)',
      `select f.*, rf.included, rf.sort_order
         from report_findings rf
         join findings f on rf.finding_id = f.id
        where rf.report_id = '${reportId}' and f.deleted_at is null
        order by rf.sort_order asc`,
    ],
    [
      'evidence batch fetch by finding ids',
      `select * from evidence_attachments
        where finding_id = any (
          select id from findings where assessment_id = '${assessmentId}' limit 500
        )`,
    ],
    [
      'cwe lookup across the archive',
      `select count(*) from findings where cwe_id = 'CWE-89' and deleted_at is null`,
    ],
  ];

  const results: PlanSummary[] = [];
  for (const [label, query] of probes) {
    // Run twice; report the second so the cache state is representative of steady use.
    await explain(label, query);
    results.push(await explain(label, query));
  }

  const pad = Math.max(...results.map((r) => r.label.length));
  console.log('Query'.padEnd(pad), '  ms      rows   index / access path');
  console.log('-'.repeat(pad + 60));
  for (const result of results) {
    const access =
      result.nodes.find((node) => node.includes('Index') || node.includes('Bitmap')) ??
      result.nodes[result.nodes.length - 1] ??
      '?';
    console.log(
      result.label.padEnd(pad),
      String(result.ms.toFixed(1)).padStart(6),
      String(result.rows).padStart(8),
      '  ' + access + (result.seqScanOnFindings ? '   ⚠ SEQ SCAN on findings' : ''),
    );
  }

  const seqScans = results.filter((r) => r.seqScanOnFindings);
  const slow = results.filter((r) => r.ms > 100);

  console.log('\nSummary');
  console.log(`  probes                    : ${results.length}`);
  console.log(`  slowest                   : ${Math.max(...results.map((r) => r.ms)).toFixed(1)} ms`);
  console.log(
    `  sequential scans on findings: ${seqScans.length}${
      seqScans.length ? ' → ' + seqScans.map((r) => r.label).join('; ') : ''
    }`,
  );
  console.log(
    `  over 100 ms               : ${slow.length}${
      slow.length ? ' → ' + slow.map((r) => `${r.label} (${r.ms.toFixed(0)}ms)`).join('; ') : ''
    }`,
  );

  const sizeRows = (
    await db.execute(sql`select pg_size_pretty(pg_total_relation_size('findings')) as size`)
  ).rows as { size: string }[];
  console.log(`  findings table + indexes  : ${sizeRows[0]?.size ?? 'unknown'}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
