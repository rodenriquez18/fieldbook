// Fails if docs/spec/spec-v3.2.md drifts from the skill's copy.
// The skill copy is the one Claude Code reads; docs/spec is the read-only reference.
import { readFileSync } from 'node:fs';

const skill = '.claude/skills/fieldbook/references/spec-v3.2.md';
const docs = 'docs/spec/spec-v3.2.md';
if (readFileSync(skill, 'utf8') !== readFileSync(docs, 'utf8')) {
  console.error(`${docs} differs from ${skill}. Copy the skill file over it.`);
  process.exit(1);
}
console.info('spec copy matches');
