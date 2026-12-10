// Regenerates the QA rows of docs/test-matrix.md from the frozen spec, keeping each row's
// Test file and Status. Run: node scripts/generate-test-matrix.mjs [--check]
import { readFileSync, writeFileSync } from 'node:fs';

const SPEC = 'docs/spec/spec-v3.2.md';
const OUT = 'docs/test-matrix.md';
const spec = readFileSync(SPEC, 'utf8');

// QA rows: | QA-001 | Scenario | Expected |
const rows = [...spec.matchAll(/^\| (QA-\d{3}) \| (.+?) \| (.+?) \|$/gm)].map((m) => ({
  id: m[1],
  scenario: m[2].trim(),
  expected: m[3].trim(),
}));

// Milestone exits from the Build plan: "**M10: ...** ... *Exit: QA-005, QA-015 to QA-017 ...*"
const exits = new Map();
const plan = spec.slice(spec.indexOf('## Build plan'), spec.indexOf('## Feasibility'));
for (const m of plan.matchAll(/\*\*(M\d+(?:-[AB])?):[^*]*\*\*[^\n]*?\*Exit: ([^*]+)\*/g)) {
  const milestone = m[1];
  for (const part of m[2].split(/,| and /)) {
    const range = part.match(/QA-(\d{3})(?: to QA-(\d{3}))?/);
    if (!range) continue;
    const from = Number(range[1]);
    const to = Number(range[2] ?? range[1]);
    for (let n = from; n <= to; n++) {
      const id = `QA-${String(n).padStart(3, '0')}`;
      exits.set(id, [...(exits.get(id) ?? []), milestone]);
    }
  }
}

// Keep existing Test file / Status values.
const previous = new Map();
try {
  for (const m of readFileSync(OUT, 'utf8').matchAll(
    /^\| (QA-\d{3}) \|.*\| (.*?) \| (.*?) \|$/gm,
  )) {
    previous.set(m[1], { file: m[2], status: m[3] });
  }
} catch {
  /* first run */
}

const esc = (s) => s.replace(/\|/g, '\\|');
const table = [
  '| QA id | Scenario | Expected | Exit milestone | Test file | Status |',
  '| --- | --- | --- | --- | --- | --- |',
  ...rows.map((r) => {
    const prev = previous.get(r.id) ?? { file: '—', status: 'not yet' };
    const ms = (exits.get(r.id) ?? ['—']).join(', ');
    return `| ${r.id} | ${esc(r.scenario)} | ${esc(r.expected)} | ${ms} | ${prev.file} | ${prev.status} |`;
  }),
].join('\n');

const header = `# Test matrix

Every acceptance test in the spec (QA-001..QA-069), the milestone whose exit it gates, the test
file that implements it, and its **last actual result**. A test that isn't written is "not yet",
never "passing" (engineering.md section 4). Rows are generated from \`${SPEC}\` by
\`node scripts/generate-test-matrix.mjs\`; only the Test file and Status columns are edited by hand.

Status values: \`not yet\` · \`failing\` · \`passing (<date>, <CI run or command>)\`.

Gates: **Gate 1** needs QA-001..QA-005 passing on all four devices plus a real phone; **Gate 2**
needs every row passing.

## Summary

- Defined: ${rows.length}
- Passing: ${[...previous.values()].filter((p) => p.status.startsWith('passing')).length}
- Not yet: ${rows.length - [...previous.values()].filter((p) => p.status !== 'not yet').length}

## Acceptance tests

`;

const content = header + table + '\n';
if (process.argv.includes('--check')) {
  if (readFileSync(OUT, 'utf8') !== content) {
    console.error(`${OUT} is out of date. Run: node scripts/generate-test-matrix.mjs`);
    process.exit(1);
  }
  console.info(`${OUT} is up to date (${rows.length} QA ids)`);
} else {
  writeFileSync(OUT, content);
  console.info(`wrote ${OUT} (${rows.length} QA ids)`);
}
