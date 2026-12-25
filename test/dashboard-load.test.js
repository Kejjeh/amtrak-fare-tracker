/*
 * What the page shows after a fare log fails to load on top of a good one.
 *
 * js/dashboard.js runs here unmodified against a minimal stand-in for the DOM
 * and Chart.js, driven through the handlers a reader uses: the file picker,
 * the fare-basis buttons and the theme button. No dependencies.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const FD = require('../js/fare-data.js');

const GOOD = [FD.HEADER.join(','),
  '2026-09-09,2026-09-19,Sat,NHV-BOS,10,30,3,50,120,86,2:22p,30,86,2:22p',
  '2026-09-09,2026-09-20,Sun,BOS-NHV,11,30,3,50,120,67,6:45p,30,67,6:45p',
  '2026-09-10,2026-09-19,Sat,NHV-BOS,9,30,3,50,120,86,2:22p,30,86,2:22p',
  '2026-09-10,2026-09-20,Sun,BOS-NHV,10,30,3,50,120,67,6:45p,30,67,6:45p'].join('\n') + '\n';
const WRONG_HEADER = 'nope,nope\n1,2\n';
const ALL_REJECTED = FD.HEADER.join(',') + '\n2026-09-10,2026-09-19,Fri,NHV-BOS,9,30,,,,,,,,\n';

async function openPage(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-10T14:00:00Z') });
  const els = new Map(), charts = new Set();
  const element = (id) => {
    let content = '';
    return {
      id, style: {}, dataset: {}, className: '', value: '',
      // One store behind both, as in a browser.
      get innerHTML() { return content; }, set innerHTML(v) { content = String(v); },
      get textContent() { return content; }, set textContent(v) { content = String(v); },
      classList: { toggle() {} }, setAttribute() {}, getAttribute: () => null,
      appendChild() {}, click() {}, querySelectorAll: () => []
    };
  };
  const byId = (id) => { if (!els.has(id)) els.set(id, element(id)); return els.get(id); };
  const buttons = ['sensible', 'absolute'].map((mode) => Object.assign(element(), { dataset: { mode } }));
  byId('modeToggle').querySelectorAll = () => buttons;

  const globals = {
    document: { getElementById: byId, createElement: () => element(), documentElement: element() },
    Chart: class {
      constructor(canvas, config) { this.canvas = canvas; this.data = config.data; this.options = config.options; charts.add(this); }
      update() {}
      destroy() { charts.delete(this); }
    },
    FileReader: class { readAsText(file) { this.result = file.text; this.onload(); } },
    fetch: async () => ({ ok: true, text: async () => GOOD })
  };
  const before = {};
  for (const k of Object.keys(globals)) { before[k] = Object.getOwnPropertyDescriptor(globalThis, k); globalThis[k] = globals[k]; }
  t.after(() => {
    for (const k of Object.keys(globals)) {
      if (before[k]) Object.defineProperty(globalThis, k, before[k]); else delete globalThis[k];
    }
  });
  delete require.cache[require.resolve('../js/dashboard.js')];
  require('../js/dashboard.js');
  await new Promise((r) => setImmediate(r));
  return {
    text: (id) => byId(id).textContent,
    everything: () => [...els].map(([id, e]) => id + ': ' + e.textContent).join('\n'),
    charts: () => [...charts].map((c) => c.canvas.id).sort(),
    pick: (text) => byId('csvInput').onchange({ target: { files: [{ text }], value: '' } }),
    anyTrain: () => buttons[1].onclick(),
    toggleTheme: () => byId('themeToggle').onclick()
  };
}

test('the good log really does produce a recommendation to begin with', async (t) => {
  const page = await openPage(t);
  assert.match(page.text('recHead'), /Best bookable round trip: Sat out .* about \$60/);
  assert.equal(page.text('kpiCheapRT'), '$60');
});

// Was: the card was blanked, but the previous rows were kept. Changing the
// fare basis or the theme re-rendered them, so "Best bookable round trip" came
// back underneath "Could not load the fare log".
for (const [name, bad] of [['an unreadable file', WRONG_HEADER], ['a file whose rows are all rejected', ALL_REJECTED]]) {
  test(name + ' leaves nothing from the previous log on the page', async (t) => {
    const page = await openPage(t);
    page.pick(bad);
    assert.match(page.text('recHead'), /^No recommendation/);
    assert.doesNotMatch(page.everything(), /\$60/);
    assert.deepEqual(page.charts(), ['c1', 'c3'], 'only the two seed charts remain');
  });

  test('after ' + name + ' no control brings the old recommendation back', async (t) => {
    const page = await openPage(t);
    page.pick(bad);
    page.anyTrain();
    assert.match(page.text('recHead'), /^No recommendation/, 'after changing the fare basis');
    page.toggleTheme();
    assert.match(page.text('recHead'), /^No recommendation/, 'after changing the theme');
    assert.doesNotMatch(page.everything(), /\$60/);
  });
}

test('a good log still loads after a failed one', async (t) => {
  const page = await openPage(t);
  page.pick(WRONG_HEADER);
  page.pick(GOOD);
  assert.match(page.text('recHead'), /Best bookable round trip: Sat out .* about \$60/);
  assert.equal(page.text('kpiCheapRT'), '$60');
});
