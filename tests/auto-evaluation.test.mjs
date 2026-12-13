import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAll, totals } from './auto-evaluation.mjs';
test('42 reproducible synthetic frames compare Auto and experimental thresholds through the real WASM processor', () => {
  const rows=evaluateAll();
  assert.equal(rows.length,42);
  assert.equal(rows.reduce((n,r)=>n+r.expected,0),144);
  for(const r of rows.filter(r=>['dark-high','bright-high','dense-high','blank-flat'].includes(r.name))){
    assert.equal(r.metrics.otsu.tp,r.expected);
    assert.equal(r.metrics.otsu.fp,0);
    assert.equal(r.metrics.otsu.fn,0);
  }
  // Document the known failure rather than silently treating a bad result as a correct count.
  assert.ok(rows.filter(r=>r.name==='dark-texture').some(r=>r.metrics.otsu.fp>0));
  console.log('Synthetic Auto evaluation (TP/FP/FN):',JSON.stringify(totals(rows)));
});
