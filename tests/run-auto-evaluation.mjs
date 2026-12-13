import { evaluateAll, totals } from './auto-evaluation.mjs';
const rows=evaluateAll();
console.table(rows.map(r=>({case:r.name,seed:r.seed,expected:r.expected,...Object.fromEntries(Object.entries(r.metrics).map(([k,v])=>[k,`${v.threshold}: ${v.tp}/${v.fp}/${v.fn}`]))})));
console.table(totals(rows));
