// Logic checks with a minimal DOM stub; this is not a browser layout test.
// Usage: node tests/test_environment_frontend.cjs /tmp/environment-response.json
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const payload = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const elements = new Map();
const element = selector => {
  if (!elements.has(selector)) elements.set(selector, {
    innerHTML: '', textContent: '', addEventListener() {}, close() {}, showModal() {}
  });
  return elements.get(selector);
};
const calls = [];
const context = vm.createContext({
  structuredClone, console, URLSearchParams,
  document: {querySelector: element, addEventListener() {}},
  localStorage: {getItem: () => null}, location: {hostname: 'test'},
  window: {addEventListener() {}},
  fetch: async url => {calls.push(url); return {ok: true, json: async () => structuredClone(payload)};}
});
vm.runInContext(fs.readFileSync('frontend/js/dashboard.js', 'utf8'), context);
const run = code => vm.runInContext(code, context);
(async () => {
  await run("current = 'environment'; loadEnvironment()");
  const html = element('#content').innerHTML;
  assert.equal(calls[0], '/api/environment?pot_id=1');
  assert.equal((html.match(/class="card"/g) || []).length, 4);
  for (const metric of payload.metrics) assert.ok(html.includes(String(Number(metric.current_value.toFixed(2)))));
  assert.ok(html.includes('22:30'));
  assert.ok(!html.includes('가상 데이터'));
  assert.ok(!html.includes('NaN'));
  const line = run('chart(1, "일", false, environmentMetrics[1].series)');
  assert.equal((line.match(/L/g) || []).length > 135, true);
  // A null measurement must create a new segment, rather than drawing through zero.
  run('environmentMetrics[1].series[1].value = null');
  const gap = run('chart(1, "일", false, environmentMetrics[1].series)');
  assert.match(gap, /M0\.0,[\d.]+\s+M/);
  assert.equal(run('displayEnvironmentValue(null)'), '—');
  // Every missing observation: empty line, finite coordinates, no false zero value.
  run('environmentMetrics[1].series.forEach(p => p.value = null)');
  const empty = run('chart(1, "일", false, environmentMetrics[1].series)');
  assert.ok(!empty.includes('NaN'));
  assert.match(empty, /d="\s*"/);
  context.fetch = async () => {throw new Error('offline');};
  await run('loadEnvironment()');
  assert.ok(element('#content').innerHTML.includes('role="alert"'));
  assert.ok(!element('#content').innerHTML.includes('class="card"'));
  // Existing detail data and other page renderers remain available.
  run("selected=0; period='일'; renderDetail()");
  assert.ok(element('#expanded-chart').innerHTML.includes('가상 데이터'));
  for (const page of ['home', 'farm', 'savings', 'placement']) {
    run(`current = '${page}'; render()`);
    assert.ok(element('#content').innerHTML.length > 100);
  }
  // Late API responses must not overwrite a page navigated to while loading.
  let resolve;
  context.fetch = () => new Promise(r => {resolve = r;});
  const pending = run("current='environment'; loadEnvironment()");
  run("current='home'; render()");
  const home = element('#content').innerHTML;
  resolve({ok:true,json:async () => payload});
  await pending;
  assert.equal(element('#content').innerHTML, home);
  console.log('PASS: API cards, chart gaps/ranges, nulls, failures, stale response, detail and other page renderers (DOM stub).');
})().catch(error => {console.error(error); process.exitCode=1;});
