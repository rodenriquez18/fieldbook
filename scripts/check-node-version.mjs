// Regression guard for the Vercel build failure of Dec 10, 2026: Vercel picks the Node.js version
// from the package.json in the project's Root Directory (apps/web), not from the repository root.
// Without an engines field there it used its default (Node 26), and the root's strict engine check
// refused to install. This keeps .nvmrc, the root engines range and apps/web's engines on one major.
import { readFileSync } from 'node:fs';

const nvmrc = readFileSync('.nvmrc', 'utf8').trim();
const root = JSON.parse(readFileSync('package.json', 'utf8')).engines?.node ?? '';
const web = JSON.parse(readFileSync('apps/web/package.json', 'utf8')).engines?.node ?? '';

const problems = [];
if (web !== `${nvmrc}.x`)
  problems.push(
    `apps/web engines.node is ${JSON.stringify(web)}; expected "${nvmrc}.x" (.nvmrc is ${nvmrc})`,
  );
if (!new RegExp(`(^|\\s|>=)${nvmrc}\\.`).test(root))
  problems.push(`root engines.node ${JSON.stringify(root)} does not target Node ${nvmrc}`);
if (problems.length) {
  for (const p of problems) console.error(p);
  process.exit(1);
}
console.info(`Node ${nvmrc}: .nvmrc, root engines (${root}) and apps/web engines (${web}) agree`);
