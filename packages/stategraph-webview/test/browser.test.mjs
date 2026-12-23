// Loads the packaged state graph panel in a headless Chromium-based browser, as a VS Code webview would, with the
// real explorer output of the fixtures (see test/fixtures/README.md), and checks that F, A and E stay in step.
//
// Every scenario fails on an uncaught exception, a content security policy violation, a request to anything other
// than the local test server, or a failed request.
// Set ZENWAVE_SCREENSHOT_DIR to also save screenshots there.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { STATEGRAPH_WEBVIEW_PROTOCOL, STATEGRAPH_WEBVIEW_PROTOCOL_VERSION } from '../index.js';
import { buildIndex, choiceText, enabledSteps, findingsOf, groupByTuple, pathStates, resolveTrace, shortestPath, startStepOf, stateDetail, stepOrigin } from '../../stategraph-page/src/model.ts';
import { findBrowser, launchBrowser } from './support/browser.mjs';
import { startServer } from './support/server.mjs';

const packageDirectory = fileURLToPath(new URL('../', import.meta.url));
const webviewDirectory = path.join(packageDirectory, 'webview');
const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

const arcadia = { graph: fixture('arcadia.flowStateGraph'), exploration: fixture('arcadia.flowExploration'), view: fixture('arcadia.eventFlowView') };
const load = (name) => ({ graph: fixture(`${name}.flowStateGraph`), exploration: fixture(`${name}.flowExploration`), view: fixture(`${name}.eventFlowView`) });
const arcadiaNoop = load('arcadia-noop');
const smallJoins = load('small-joins');
const smallNoop = { graph: fixture('small-noop.flowStateGraph'), exploration: fixture('small-noop.flowExploration'), view: fixture('small-noop.eventFlowView') };

const executable = findBrowser();
const requireBrowser = Boolean(process.env.CI) || process.env.ZENWAVE_REQUIRE_BROWSER === 'true';
const skip = executable
  ? false
  : 'no Chromium-based browser found; set ZENWAVE_TEST_BROWSER to run the webview browser tests';
if (!executable && requireBrowser) {
  throw new Error('No Chromium-based browser found, and CI requires the webview browser tests. Set ZENWAVE_TEST_BROWSER.');
}

// A stand-in for the object VS Code injects into a webview.
const FAKE_VSCODE_API = `
  window.__vscodeMessages = [];
  window.acquireVsCodeApi = function () {
    return {
      postMessage: (message) => window.__vscodeMessages.push(message),
      getState: () => undefined,
      setState: () => undefined,
    };
  };
`;
const RECORD_VIOLATIONS = `
  window.__cspViolations = [];
  document.addEventListener('securitypolicyviolation', (event) => {
    window.__cspViolations.push(event.violatedDirective + ' ' + event.blockedURI);
  });
`;

const post = (message) => `window.postMessage(${JSON.stringify(message)}, '*')`;
const bundle = (data, select) => ({
  type: 'renderStateGraph',
  payload: { stateGraph: data.graph, exploration: data.exploration, flowGraph: data.view, diagramId: `file:///flows/${data.graph.flow}.zfl#${data.graph.start}`, ...(select ? { select } : {}) },
});
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ROOT = `document.querySelector('[data-testid=stategraph]')`;

describe('the state graph panel in a browser', { skip }, () => {
  let server;
  let browser;

  before(async () => {
    server = await startServer(webviewDirectory);
    browser = await launchBrowser(executable);
  });

  after(async () => {
    await browser?.close();
    await server?.close();
  });

  async function openPanel(data, select, { beforeLoad } = {}) {
    const page = await browser.newPage();
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await page.addInitScript(RECORD_VIOLATIONS);
    await page.addInitScript(FAKE_VSCODE_API);
    if (beforeLoad) await beforeLoad(page);
    await page.goto(`${server.origin}/webview/index.html`);
    await page.waitFor(`typeof window.renderStateGraph === 'function'`);
    if (data) {
      await page.evaluate(post(bundle(data, select)));
      await page.waitFor(`!!${ROOT}`);
      await page.waitFor(`document.querySelectorAll('.react-flow__node').length > 0`);
    }
    return page;
  }

  async function assertClean(page) {
    assert.deepEqual(page.exceptions.map((e) => e.exception?.description ?? e.text), [], 'uncaught exceptions');
    assert.deepEqual(page.cspViolations(), [], 'CSP violations in the log');
    assert.deepEqual(await page.evaluate('window.__cspViolations'), [], 'CSP violations seen by the page');
    assert.deepEqual(page.failedRequests, [], 'failed requests');
    for (const url of page.requests) {
      assert.ok(url.startsWith(server.origin) || url.startsWith('data:') || url === 'about:blank', `request to ${url}`);
    }
  }

  async function shot(page, name) {
    if (!process.env.ZENWAVE_SCREENSHOT_DIR) return;
    await pause(700);
    const result = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    writeFileSync(path.join(process.env.ZENWAVE_SCREENSHOT_DIR, `${name}.png`), Buffer.from(result.data, 'base64'));
  }

  /** What F, A and E show right now. */
  const snapshot = (page) => page.evaluate(`(() => {
    const root = ${ROOT};
    const row = document.querySelector('.sg-row[aria-current=step]');
    const chip = document.querySelector('.sg-chip[data-current=true]');
    return {
      cursor: Number(root.dataset.cursor),
      pathLength: Number(root.dataset.pathLength),
      state: root.dataset.state,
      rows: document.querySelectorAll('.sg-row').length,
      rowStep: row ? Number(row.dataset.step) : null,
      rowState: row ? row.dataset.state : null,
      chipStates: chip ? chip.dataset.states : null,
      traceChips: document.querySelectorAll('.sg-chip[data-in-trace=true]').length,
      litNodes: [...document.querySelectorAll('.react-flow__node.eventflow-trace-highlighted')].map((el) => el.dataset.id),
      litEdges: [...document.querySelectorAll('.react-flow__edge.eventflow-trace-edge-highlighted')].map((el) => el.dataset.testid.replace(/^rf__edge-/, '')),
      caption: document.querySelector('[data-testid=e-caption]').textContent,
      title: document.querySelector('[data-testid=trace-title]').textContent,
      detailState: document.querySelector('[data-testid=detail-state]').textContent,
      simState: document.querySelector('[data-testid=sim-state]').textContent,
    };
  })()`);

  const click = (page, selector) => page.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const sent = (page, type) => page.evaluate(`window.__vscodeMessages.filter((message) => message.type === ${JSON.stringify(type)})`);

  /** Waits for the panel to settle at a step, then checks that F, A and E all agree on it. */
  async function assertInStep(page, index, path, expectedStep, startStep) {
    const states = pathStates(index, path);
    const node = index.nodeById.get(states[expectedStep]);
    await page.waitFor(`${ROOT}.dataset.cursor === '${expectedStep}'`);
    const edge = expectedStep > 0 ? index.graph.edges[path[expectedStep - 1]] : undefined;
    const step = edge ?? startStep;
    // E lights the step's nodes: wait for the diagram to follow the cursor
    await page.waitFor(`(() => {
      const lit = [...document.querySelectorAll('.react-flow__node.eventflow-trace-highlighted')].map((el) => el.dataset.id);
      return ${JSON.stringify(Boolean(step))} ? lit.length > 0 && lit.every((id) => id.startsWith('synthetic:') || ${JSON.stringify(step?.flowNodes ?? [])}.includes(id)) : true;
    })()`);
    const seen = await snapshot(page);
    // A
    assert.equal(seen.rowStep, expectedStep);
    assert.equal(seen.rowState, states[expectedStep]);
    // F: the chip of the current step is the tuple of this state
    assert.equal(seen.chipStates, index.memberNames.map((name) => node.members[name]).join('|'));
    // the detail and the simulation are those of the same state
    assert.equal(seen.detailState, states[expectedStep]);
    assert.equal(seen.simState, states[expectedStep]);
    // E: what is lit is what the step crosses, and the caption names the step
    if (step) {
      assert.ok(seen.litNodes.length > 0, `step ${expectedStep} lights no node`);
      for (const id of seen.litNodes) assert.ok(id.startsWith('synthetic:') || step.flowNodes.includes(id), `${id} is not crossed by step ${expectedStep}`);
      for (const id of seen.litEdges) assert.ok(id.startsWith('synthetic:') || step.flowEdges.includes(id), `${id} is not crossed by step ${expectedStep}`);
      if (edge) assert.ok(seen.litEdges.length > 0, `step ${expectedStep} lights no edge`);
    }
    assert.match(seen.caption, new RegExp(`^step ${expectedStep}:`));
    return seen;
  }

  test('loads under a strict CSP, tells the host it is ready, and waits for data', async () => {
    const page = await openPanel(null);
    try {
      assert.equal(await page.evaluate(`document.querySelector('[data-testid=waiting]').textContent`), 'Waiting for state graph data from host...');
      assert.deepEqual(await sent(page, 'webviewReady'), [
        { type: 'webviewReady', payload: { protocol: STATEGRAPH_WEBVIEW_PROTOCOL, protocolVersion: STATEGRAPH_WEBVIEW_PROTOCOL_VERSION } },
      ]);
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('a message that arrives while the page starts is applied once it is ready', async () => {
    const page = await openPanel(null, undefined, {
      beforeLoad: (p) => p.addInitScript(`window.addEventListener('DOMContentLoaded', () => window.postMessage(${JSON.stringify(bundle(smallNoop))}, '*'))`),
    });
    try {
      await page.waitFor(`!!${ROOT}`);
      assert.match(await page.evaluate(`document.querySelector('[data-testid=stats]').textContent`), /^6 states · 5 steps/);
    } finally {
      await browser.closePage(page);
    }
  });

  test('renders the Arcadia graph: tuples, member columns, findings and the EventFlow diagram', async () => {
    const page = await openPanel(arcadia);
    try {
      const index = buildIndex(arcadia.graph);
      const grouped = groupByTuple(index);
      assert.equal(await page.evaluate(`document.querySelector('[data-testid=stats]').textContent`), '1234 states · 2459 steps · 59 tuples · 134 at rest · 48 bad');
      assert.equal(await page.evaluate(`document.querySelectorAll('.sg-chip').length`), grouped.tuples.length);
      assert.equal(await page.evaluate(`document.querySelectorAll('.sg-chip--bad').length`), grouped.tuples.filter((tuple) => tuple.bad > 0).length);
      assert.equal(await page.evaluate(`document.querySelectorAll('.sg-chip--good').length`), grouped.tuples.filter((tuple) => tuple.bad === 0 && tuple.rest > 0).length);
      assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.sg-timeline th.sg-col-member')].map((th) => th.textContent)`), ['Order', 'StockReservation', 'Payment', 'Fulfillment']);
      // before any selection: the start state, its enabled steps, no trace
      const seen = await snapshot(page);
      assert.deepEqual([seen.cursor, seen.pathLength, seen.state, seen.rows], [0, 0, 's0', 1]);
      assert.equal(seen.detailState, 's0');
      assert.equal(await page.evaluate(`document.querySelectorAll('.sg-sim-step').length`), enabledSteps(index, 's0').length);
      assert.equal(await page.evaluate(`document.querySelectorAll('.sg-finding').length`), findingsOf(arcadia.exploration, 'StartOrderCheckout').length);
      // every finding can be read, those of the flow as a whole too
      assert.equal(await page.evaluate(`document.querySelectorAll('.sg-finding-main:disabled').length`), 0);
      assert.equal(await page.evaluate(`document.querySelectorAll('.react-flow__node').length > 20`), true);
      // the story of a finding: what it says
      assert.equal(await page.evaluate(`document.querySelector('.sg-finding-what').textContent`), arcadia.exploration.starts[0].findings[0].story.what);
      await assertClean(page);
      await shot(page, 'arcadia-start');
    } finally {
      await browser.closePage(page);
    }
  });

  /** Arcadia with three more members, each following one of its own, so the tuples stay the same: seven long lines a chip. */
  const LONG_STATES = { none: 'none', CONFIRMED: 'WAITING_FOR_CARRIER_CONFIRMATION', CANCELLED: 'REJECTED_BY_THE_CUSTOMER_NOTIFICATION_GATEWAY' };
  const sevenMembers = (() => {
    const more = { CustomerNotificationPreference: 'Order', WarehouseReplenishmentRequest: 'StockReservation', InternationalCustomsDeclaration: 'Payment' };
    const members = [...arcadiaNoop.graph.members, ...Object.keys(more).map((name) => ({ ...arcadiaNoop.graph.members[0], name }))];
    const nodes = arcadiaNoop.graph.nodes.map((node) => ({
      ...node,
      members: { ...node.members, ...Object.fromEntries(Object.entries(more).map(([name, of]) => [name, LONG_STATES[node.members[of]] ?? node.members[of]])) },
    }));
    return { ...arcadiaNoop, graph: { ...arcadiaNoop.graph, members, nodes } };
  })();

  for (const [name, data, screenshot] of [['Arcadia', arcadia], ['Arcadia with noop', arcadiaNoop, 'graph-labels'], ['seven members with long names', sevenMembers, 'graph-labels-seven']]) {
    test(`every state of a tuple can be read in its chip: ${name}`, async () => {
      const page = await openPanel(data);
      try {
        const chips = () => page.evaluate(`[...document.querySelectorAll('.sg-chip')].map((chip) => {
          const box = chip.getBoundingClientRect();
          return {
            states: chip.dataset.states.split('|'),
            title: chip.title,
            label: chip.getAttribute('aria-label'),
            box: [chip.offsetLeft, chip.offsetTop, chip.offsetWidth, chip.offsetHeight],
            lines: [...chip.querySelectorAll('.sg-chip-line')].map((line) => {
              const at = line.getBoundingClientRect();
              return { text: line.textContent, cut: line.scrollWidth > line.clientWidth, inside: at.top >= box.top && at.bottom <= box.bottom && at.right <= box.right };
            }),
          };
        })`);
        const currentInView = () => page.evaluate(`(() => {
          const view = document.querySelector('.sg-graph-scroll').getBoundingClientRect();
          const chip = document.querySelector('.sg-chip[data-current=true]').getBoundingClientRect();
          return chip.top >= view.top && chip.bottom <= view.bottom && chip.left >= view.left && chip.right <= view.right;
        })()`);
        assert.ok(await currentInView(), 'the start is in view');
        const members = data.graph.members.map((member) => member.name);
        const seen = await chips();
        let shortened = 0;
        for (const { states, title, label, lines } of seen) {
          assert.equal(lines.length, members.length, 'one member a line');
          assert.equal(label, title);
          states.forEach((state, at) => {
            const { text, cut, inside } = lines[at];
            assert.ok(!cut && inside, `${text} is cut off`);
            assert.ok(title.includes(`${members[at]} ${state === 'none' ? '—' : state}`), `${title} does not name ${state}`);
            const whole = state === 'none' ? '—' : state.replace(/^\[|\]$/g, '').split(', ').join('+');
            if (whole.length <= 32) assert.equal(text, whole);
            else {
              shortened++;
              const [head, tail] = text.split('…');
              assert.ok(text.length <= 32 && tail && whole.startsWith(head) && whole.endsWith(tail), `${text} for ${whole}`);
            }
          });
        }
        assert.equal(shortened > 0, data === sevenMembers, 'only a state over the maximum is shortened');
        for (const [i, { box: [x, y, w, h] }] of seen.entries()) {
          assert.ok(w <= 220, `a chip of ${w}px`);
          for (const { box: [x2, y2, w2, h2] } of seen.slice(i + 1)) assert.ok(x + w <= x2 || x2 + w2 <= x || y + h <= y2 || y2 + h2 <= y, 'two chips overlap');
        }
        // moving through the graph moves no chip
        await click(page, '.sg-chip[data-tuple="9"]');
        await page.waitFor(`Number(${ROOT}.dataset.pathLength) > 0`);
        assert.deepEqual((await chips()).map((chip) => chip.box), seen.map((chip) => chip.box));
        assert.ok(await currentInView(), 'the current tuple is in view');
        if (screenshot) await shot(page, screenshot);
        await assertClean(page);
      } finally {
        await browser.closePage(page);
      }
    });
  }

  test('a finding loads its trace, and stepping through it keeps F, A and E in step', async () => {
    const page = await openPanel(arcadia);
    try {
      const index = buildIndex(arcadia.graph);
      const findings = findingsOf(arcadia.exploration, 'StartOrderCheckout');
      const at = findings.findIndex((finding) => finding.check === 'E3');
      const finding = findings[at];
      const path = resolveTrace(index, finding.trace);
      const startStep = startStepOf(arcadia.exploration, 'StartOrderCheckout');

      await click(page, `.sg-finding[data-finding="${at}"] .sg-finding-main`);
      // loaded at its last state
      let seen = await assertInStep(page, index, path, path.length, startStep);
      assert.equal(seen.pathLength, finding.trace.length - 1);
      assert.equal(seen.rows, path.length + 1);
      assert.match(seen.title, new RegExp(`^trace of E3 at line ${finding.range.line} · step ${path.length} of ${path.length}`));
      assert.equal(seen.state, finding.trace.at(-1).state);
      // the whole trace is filled in F: one chip per distinct tuple of its states
      const grouped = groupByTuple(index);
      assert.equal(seen.traceChips, new Set(pathStates(index, path).map((id) => grouped.tupleOf.get(id))).size);
      // the story: how it gets there and what was expected
      assert.equal(await page.evaluate(`document.querySelector('.sg-finding--selected .sg-story').textContent.includes(${JSON.stringify(finding.story.expected)})`), true);
      await shot(page, 'arcadia-finding-e3-last-step');

      // back to the start with Previous, checking every step
      for (let step = path.length - 1; step >= 0; step--) {
        await click(page, 'button[aria-label="Previous step"]');
        await assertInStep(page, index, path, step, startStep);
      }
      assert.equal(await page.evaluate(`document.querySelector('button[aria-label="Previous step"]').disabled`), true);
      await shot(page, 'arcadia-finding-e3-first-step');

      // forward with Next, then First and Last
      for (let step = 1; step <= path.length; step++) {
        await click(page, 'button[aria-label="Next step"]');
        seen = await assertInStep(page, index, path, step, startStep);
        if (step === 5) await shot(page, 'arcadia-finding-e3-step-5');
      }
      assert.equal(await page.evaluate(`document.querySelector('button[aria-label="Next step"]').disabled`), true);
      await click(page, 'button[aria-label="First step"]');
      await assertInStep(page, index, path, 0, startStep);
      await click(page, 'button[aria-label="Last step"]');
      await assertInStep(page, index, path, path.length, startStep);

      // a click on a row moves there
      await click(page, '.sg-row[data-step="3"]');
      await assertInStep(page, index, path, 3, startStep);
      await click(page, '.sg-row[data-step="7"] .sg-pick--k');
      await assertInStep(page, index, path, 7, startStep);
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('the timeline marks a changed member with its previous state, and gives each step its trigger, line, emits, noop and assumptions', async () => {
    // a state of today's Arcadia whose shortest trace fires a timer, takes a noop and an assumed branch
    const { graph } = arcadiaNoop;
    const index = buildIndex(graph);
    const target = graph.nodes.find((node) => {
      const edges = shortestPath(index, node.id).map((at) => graph.edges[at]);
      return edges.some((edge) => edge.noop) && edges.some((edge) => edge.assumed?.length) && edges.some((edge) => edge.kind === 'timer') && edges.some((edge) => edge.outcomes?.length);
    });
    const page = await openPanel(arcadiaNoop, { stateId: target.id });
    try {
      const path = shortestPath(index, target.id);
      const rows = await page.evaluate(`[...document.querySelectorAll('.sg-row')].map((row) => ({
        step: row.querySelector('.sg-step-label').textContent,
        sub: row.querySelector('.sg-step-sub').textContent,
        noop: row.querySelector('.sg-step-noop')?.textContent ?? null,
        chosen: row.querySelector('.sg-step-chosen')?.textContent ?? null,
        outcomes: row.querySelector('.sg-step-outcome')?.textContent ?? null,
        assumed: row.querySelector('.sg-step-assumed')?.textContent ?? null,
        emits: row.querySelector('.sg-col-emits').textContent,
        cells: [...row.querySelectorAll('.sg-cell')].map((cell) => ({ text: cell.textContent, changed: cell.dataset.changed === 'true', from: cell.querySelector('.sg-cell-from')?.textContent ?? null })),
      }))`);
      assert.equal(rows.length, path.length + 1);
      assert.equal(rows[0].step, 'StartOrderCheckout');
      assert.match(rows[0].sub, new RegExp(`line ${startStepOf(arcadiaNoop.exploration, 'StartOrderCheckout').line}`));
      path.forEach((edgeIndex, k) => {
        const edge = graph.edges[edgeIndex];
        const row = rows[k + 1];
        assert.ok(row.step.includes(edge.timer ?? edge.command));
        assert.ok(row.sub.includes(`line ${edge.line}`), row.sub);
        assert.ok(row.sub.startsWith(`${stepOrigin(edge)} · ${edge.to}`), row.sub);
        if (edge.kind === 'timer') assert.ok(row.sub.startsWith(`timer after ${edge.trigger}`), row.sub);
        assert.equal(row.chosen, edge.chosen ? choiceText(edge.chosen) : null);
        assert.equal(row.outcomes, edge.outcomes?.length ? edge.outcomes.join('; ') : null);
        assert.equal(row.emits, edge.emits.join(', ') || '—');
        assert.equal(row.noop, edge.noop ? `noop${edge.noop.reason ? `: ${edge.noop.reason}` : ''}` : null);
        assert.equal(row.assumed, edge.assumed?.length ? edge.assumed.join('; ') : null);
        graph.members.forEach((member, m) => {
          const cell = row.cells[m];
          const [before, after] = edge.diff[member.name]?.split('→') ?? [];
          assert.equal(cell.changed, after !== undefined, `${member.name} at step ${k + 1}`);
          if (after !== undefined) assert.equal(cell.from, `${before === 'none' ? '—' : before} →`);
        });
      });
      assert.ok(rows.some((row) => row.chosen), 'this trace chooses an outcome');
      assert.ok(rows.some((row) => row.assumed), 'this trace takes assumed branches');
      assert.ok(rows.some((row) => row.noop), 'this trace takes a noop');
      assert.ok(rows.some((row) => row.cells.some((cell) => cell.changed)));
    } finally {
      await browser.closePage(page);
    }
  });

  test('Play steps through the trace by itself and Pause stops it', async () => {
    const page = await openPanel(arcadia, { finding: { check: 'E7', line: 180 }, step: 0 });
    try {
      assert.equal((await snapshot(page)).cursor, 0);
      await click(page, 'button[aria-label="Play"]');
      assert.equal(await page.evaluate(`${ROOT}.dataset.playing`), 'true');
      await page.waitFor(`Number(${ROOT}.dataset.cursor) >= 2`, { timeout: 10000 });
      await click(page, 'button[aria-label="Pause"]');
      const stopped = (await snapshot(page)).cursor;
      await pause(1300);
      assert.equal((await snapshot(page)).cursor, stopped, 'a paused replay stays put');
      assert.equal(await page.evaluate(`${ROOT}.dataset.playing ?? null`), null);
      // from the last step Play starts again from the first
      await click(page, 'button[aria-label="Last step"]');
      await click(page, 'button[aria-label="Play"]');
      await page.waitFor(`${ROOT}.dataset.cursor === '0' || ${ROOT}.dataset.cursor === '1'`, { timeout: 10000 });
      await click(page, 'button[aria-label="Pause"]');
    } finally {
      await browser.closePage(page);
    }
  });

  test('a click on a tuple of F loads the shortest trace to its first state; the panel lists the concrete states and a click on one loads its trace', async () => {
    const page = await openPanel(arcadia);
    try {
      const index = buildIndex(arcadia.graph);
      const grouped = groupByTuple(index);
      const many = grouped.tuples.findIndex((tuple) => tuple.nodeIds.length > 5);
      await click(page, `.sg-chip[data-tuple="${many}"]`);
      const first = grouped.tuples[many].nodeIds[0];
      const path = shortestPath(index, first);
      let seen = await snapshot(page);
      assert.equal(seen.state, first);
      assert.equal(seen.pathLength, path.length);
      assert.equal(seen.cursor, path.length);
      assert.equal(seen.chipStates, grouped.tuples[many].states.join('|'));
      assert.match(seen.title, new RegExp(`^shortest trace to ${first} `));
      // the panel lists the concrete states of the tuple
      assert.deepEqual(
        await page.evaluate(`[...document.querySelectorAll('.sg-state-btn')].map((button) => button.dataset.stateId)`),
        grouped.tuples[many].nodeIds.slice(0, 80),
      );
      assert.equal(await page.evaluate(`Number(document.querySelector('[data-testid=tuple-count]').textContent)`), grouped.tuples[many].nodeIds.length);
      await shot(page, 'arcadia-tuple-picked');
      // a click on another concrete state of the tuple loads its own shortest trace
      const other = grouped.tuples[many].nodeIds[3];
      await click(page, `.sg-state-btn[data-state-id="${other}"]`);
      seen = await snapshot(page);
      assert.equal(seen.state, other);
      assert.equal(seen.pathLength, shortestPath(index, other).length);
      assert.equal(seen.chipStates, grouped.tuples[many].states.join('|'));
      assert.equal(seen.rows, seen.pathLength + 1);
      assert.equal(await page.evaluate(`document.querySelector('.sg-state-btn[aria-pressed=true]').dataset.stateId`), other);

      // a bad tuple: its first state, and its verdict in the detail
      const bad = grouped.tuples.findIndex((tuple) => tuple.bad > 0);
      await click(page, `.sg-chip[data-tuple="${bad}"]`);
      assert.equal((await snapshot(page)).state, grouped.tuples[bad].nodeIds[0]);
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('manual simulation: the enabled steps of the current state, and choosing one cuts the trace there and follows it', async () => {
    const page = await openPanel(arcadia, { finding: { check: 'E3', line: 336 } });
    try {
      const index = buildIndex(arcadia.graph);
      const findings = findingsOf(arcadia.exploration, 'StartOrderCheckout');
      const finding = findings.find((candidate) => candidate.check === 'E3' && candidate.range.line === 336);
      const path = resolveTrace(index, finding.trace);
      const states = pathStates(index, path);

      // stand at step 4 and list what is enabled there: the outgoing edges of that state, with their changes
      await click(page, '.sg-row[data-step="4"]');
      await page.waitFor(`document.querySelector('[data-testid=sim-state]').textContent === ${JSON.stringify(states[4])}`);
      const enabled = enabledSteps(index, states[4]);
      assert.ok(enabled.length >= 2, 'the trace leaves other choices open at step 4');
      const shown = await page.evaluate(`[...document.querySelectorAll('.sg-sim-step')].map((button) => ({ edge: Number(button.dataset.edge), text: button.textContent }))`);
      assert.deepEqual(shown.map((step) => step.edge), enabled.map((step) => step.edgeIndex));
      for (const [at, step] of enabled.entries()) {
        for (const change of step.changes) assert.ok(shown[at].text.includes(`${change.member}: ${change.before === 'none' ? '—' : change.before}→${change.after}`), shown[at].text);
        if (step.changes.length === 0) assert.ok(shown[at].text.includes('no member changes'));
        for (const event of step.edge.emits) assert.ok(shown[at].text.includes(event));
        for (const outcome of step.edge.outcomes ?? []) assert.ok(shown[at].text.includes(outcome));
      }
      await shot(page, 'arcadia-simulation');

      // choose a step the trace did not take
      const other = enabled.find((step) => step.edgeIndex !== path[4]);
      await click(page, `.sg-sim-step[data-edge="${other.edgeIndex}"]`);
      const seen = await snapshot(page);
      assert.equal(seen.pathLength, 5, 'the trace is cut at step 4 and gains the chosen step');
      assert.equal(seen.cursor, 5);
      assert.equal(seen.state, other.edge.to);
      assert.equal(seen.rows, 6);
      assert.match(seen.title, /^your own steps/);
      assert.equal(await page.evaluate(`document.querySelector('.sg-finding--selected')`), null, 'it is no longer the finding\'s trace');
      // the other panels follow the new trace
      await assertInStep(page, index, [...path.slice(0, 4), other.edgeIndex], 5, startStepOf(arcadia.exploration, 'StartOrderCheckout'));
      // and it can be followed on: what is enabled is now that state's
      assert.deepEqual(
        await page.evaluate(`[...document.querySelectorAll('.sg-sim-step')].map((button) => Number(button.dataset.edge))`),
        enabledSteps(index, other.edge.to).map((step) => step.edgeIndex),
      );
    } finally {
      await browser.closePage(page);
    }
  });

  test('the simulation tells the steps of a command by the outcome each chooses, and no two cards of a state read the same', async () => {
    const page = await openPanel(arcadia);
    try {
      for (const [name, data] of Object.entries({ arcadia, arcadiaNoop })) {
        if (data !== arcadia) await page.evaluate(post(bundle(data)));
        const index = buildIndex(data.graph);
        // the first state of each kind of choice: the outcomes its steps choose
        const byChoices = new Map();
        for (const node of data.graph.nodes) {
          const choices = enabledSteps(index, node.id).flatMap(({ edge }) => (edge.chosen ? [edge.chosen.outcome] : [])).sort().join('|');
          if (choices && !byChoices.has(choices)) byChoices.set(choices, node.id);
        }
        assert.ok(byChoices.size > 5, `${name} has ${byChoices.size} kinds of choice`);
        for (const stateId of byChoices.values()) {
          await page.evaluate(post({ type: 'selectTrace', payload: { stateId } }));
          await page.waitFor(`document.querySelector('[data-testid=sim-state]').textContent === '${stateId}'`);
          const cards = await page.evaluate(`[...document.querySelectorAll('.sg-sim-step')].map((card) => ({ chosen: card.querySelector('.sg-step-chosen')?.textContent ?? null, text: card.textContent.replace(/→ s\\d+/, '') }))`);
          assert.deepEqual(cards.map((card) => card.chosen), enabledSteps(index, stateId).map(({ edge }) => (edge.chosen ? choiceText(edge.chosen) : null)));
          assert.equal(new Set(cards.map((card) => card.text)).size, cards.length, `${name} ${stateId}: ${JSON.stringify(cards)}`);
        }
      }
      // the three outcomes of authorizePayment, which the same event takes to three states
      await page.evaluate(post({ type: 'selectTrace', payload: { stateId: 's1' } }));
      await page.waitFor(`document.querySelector('[data-testid=sim-state]').textContent === 's1'`);
      assert.deepEqual(
        await page.evaluate(`[...document.querySelectorAll('.sg-sim-step')].filter((card) => card.textContent.startsWith('authorizePayment')).map((card) => card.querySelector('.sg-step-chosen').textContent)`),
        ['outcome 1: authorized (PaymentAuthorized)', 'outcome 2: declined (PaymentDeclined)', 'outcome 3: failed (PaymentFailed)'],
      );
      await page.evaluate(`document.querySelector('.sg-simulation').scrollIntoView({ block: 'center' })`);
      await assertClean(page);
      await shot(page, 'simulation-outcomes');
    } finally {
      await browser.closePage(page);
    }
  });

  test('the state detail shows what the state holds: pending, armed, spent and cancelled timers, continuations, ends and the verdict', async () => {
    const page = await openPanel(arcadia);
    try {
      const probes = [
        arcadia.graph.nodes.find((node) => node.spentTimers?.length && node.pending.length),
        arcadia.graph.nodes.find((node) => node.timers.length),
        arcadia.graph.nodes.find((node) => node.continuations?.length),
        arcadia.graph.nodes.find((node) => node.atRest && node.verdict === 'bad' && node.ends.length),
        arcadia.graph.nodes.find((node) => node.atRest && node.verdict === 'good'),
      ];
      assert.ok(probes.every(Boolean), 'the fixture has a state for each field');
      for (const node of probes) {
        await page.evaluate(post({ type: 'selectTrace', payload: { stateId: node.id } }));
        await page.waitFor(`document.querySelector('[data-testid=detail-state]').textContent === ${JSON.stringify(node.id)}`);
        const field = (name) => page.evaluate(`document.querySelector('[data-field=${name}]').textContent`);
        const text = (values) => (values?.length ? values.join('') : '—');
        assert.equal(await field('members'), Object.entries(node.members).map(([name, state]) => `${name} ${state === 'none' ? '—' : state}`).join(''));
        assert.equal(await field('pending'), text(node.pending.map((d) => `${d.event} → ${d.command} (line ${d.line})`)));
        assert.equal(await field('timers'), text(node.timers));
        assert.equal(await field('spentTimers'), text(node.spentTimers));
        assert.equal(await field('cancelledTimers'), text(node.cancelledTimers));
        assert.equal(await field('continuations'), text(node.continuations));
        assert.equal(await field('ends'), text(node.ends));
        assert.equal(await page.evaluate(`document.querySelector('[data-testid=detail-verdict]').textContent`), node.atRest ? `at rest · ${node.verdict}` : 'not at rest');
        assert.equal((await snapshot(page)).state, node.id);
      }
      // Arcadia's graph has no cancelled timer and no async call in flight: the same real graph with both added to one state
      const target = arcadia.graph.nodes.find((node) => node.timers.length);
      const patched = { ...arcadia.graph, nodes: arcadia.graph.nodes.map((node) => (node === target
        ? { ...node, cancelledTimers: ['expireReservation after OrderCreated'], pendingAsyncCalls: [{ command: 'scheduleFulfillment', caller: 'confirmOrder', line: 97 }] }
        : node)) };
      await page.evaluate(post({ type: 'renderStateGraph', payload: { stateGraph: patched, select: { stateId: target.id } } }));
      await page.waitFor(`document.querySelector('[data-field=cancelledTimers]').textContent !== '—'`);
      assert.equal(await page.evaluate(`document.querySelector('[data-field=cancelledTimers]').textContent`), 'expireReservation after OrderCreated');
      assert.equal(await page.evaluate(`document.querySelector('[data-field=pendingAsyncCalls]').textContent`), 'scheduleFulfillment (from confirmOrder, line 97)');
      await shot(page, 'arcadia-state-detail');
    } finally {
      await browser.closePage(page);
    }
  });

  test('a line number asks the host to open the source; moving between steps does not', async () => {
    const page = await openPanel(arcadia, { finding: { check: 'E3', line: 336 } });
    try {
      const index = buildIndex(arcadia.graph);
      const finding = findingsOf(arcadia.exploration, 'StartOrderCheckout').find((candidate) => candidate.check === 'E3' && candidate.range.line === 336);
      const path = resolveTrace(index, finding.trace);
      assert.deepEqual(await sent(page, 'openSourceLine'), []);
      await click(page, 'button[aria-label="Previous step"]');
      await click(page, '.sg-row[data-step="2"]');
      assert.deepEqual(await sent(page, 'openSourceLine'), [], 'selecting is not asking to open');

      await click(page, '.sg-row[data-step="3"] .sg-line');
      const edge = arcadia.graph.edges[path[2]];
      assert.deepEqual(await sent(page, 'openSourceLine'), [
        { type: 'openSourceLine', payload: { line: edge.line, ...(edge.command ? { command: edge.command } : {}), ...(edge.timer ? { timer: edge.timer } : {}), stateId: edge.to } },
      ]);
      // the start row opens the start's line
      await click(page, '.sg-row[data-step="0"] .sg-line');
      const [, start] = await sent(page, 'openSourceLine');
      assert.equal(start.payload.line, 86);
      // a finding opens its line
      await click(page, '.sg-finding--selected .sg-line');
      const messages = await sent(page, 'openSourceLine');
      assert.deepEqual(messages.at(-1), { type: 'openSourceLine', payload: { line: 336, check: 'E3' } });
      assert.equal(messages.length, 3);
    } finally {
      await browser.closePage(page);
    }
  });

  test('the host can select a trace, and a new graph clears it', async () => {
    const page = await openPanel(arcadia);
    try {
      const index = buildIndex(arcadia.graph);
      const findings = findingsOf(arcadia.exploration, 'StartOrderCheckout');
      // by finding, standing on a step
      await page.evaluate(post({ type: 'selectTrace', payload: { finding: { check: 'E7', line: 314 }, step: 2 } }));
      await page.waitFor(`${ROOT}.dataset.cursor === '2'`);
      const e7 = findings.find((finding) => finding.check === 'E7' && finding.range.line === 314);
      assert.equal((await snapshot(page)).pathLength, e7.trace.length - 1);
      assert.equal(await page.evaluate(`document.querySelector('.sg-finding--selected').dataset.check`), 'E7');
      // by state
      await page.evaluate(post({ type: 'selectTrace', payload: { stateId: 's100' } }));
      await page.waitFor(`${ROOT}.dataset.state === 's100'`);
      assert.equal((await snapshot(page)).pathLength, shortestPath(index, 's100').length);
      // a selection the graph does not have changes nothing
      await page.evaluate(post({ type: 'selectTrace', payload: { stateId: 'nope' } }));
      await page.evaluate(post({ type: 'selectTrace', payload: { finding: { check: 'E9' } } }));
      await pause(200);
      assert.equal((await snapshot(page)).state, 's100');
      // a bundle with no graph leaves the graph and the trace
      await page.evaluate(post({ type: 'renderStateGraph', payload: { diagramId: 'same' } }));
      await pause(200);
      assert.equal((await snapshot(page)).state, 's100');
      // a new graph clears the trace; the host can say what to load with it
      await page.evaluate(post(bundle(smallNoop, { stateId: 's3' })));
      await page.waitFor(`document.querySelector('[data-testid=stats]').textContent.startsWith('6 states')`);
      assert.equal((await snapshot(page)).state, 's3');
      await page.evaluate(post({ type: 'renderStateGraph', payload: { stateGraph: smallNoop.graph } }));
      await page.waitFor(`${ROOT}.dataset.cursor === '0' && ${ROOT}.dataset.state === 's0'`);
      // null clears the graph and the page waits again
      await page.evaluate(post({ type: 'renderStateGraph', payload: { stateGraph: null } }));
      await page.waitFor(`!!document.querySelector('[data-testid=waiting]')`);
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('a noop step lights its dashed exit on the EventFlow, and the timeline gives its reason', async () => {
    const index = buildIndex(smallNoop.graph);
    const noop = smallNoop.graph.edges.find((edge) => edge.noop);
    const path = shortestPath(index, noop.to);
    const page = await openPanel(smallNoop, { stateId: noop.to });
    try {
      assert.equal(path.at(-1), smallNoop.graph.edges.indexOf(noop));
      assert.equal((await snapshot(page)).cursor, path.length);
      await page.waitFor(`document.querySelectorAll('.react-flow__node.eventflow-trace-highlighted').length > 0`);
      const lit = (await snapshot(page)).litNodes;
      assert.ok(lit.some((id) => id.startsWith('noop:')), lit.join(','));
      assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('.react-flow__node.eventflow-trace-highlighted .eventflow-noop-node')).borderTopStyle`), 'dashed');
      assert.equal(await page.evaluate(`document.querySelector('.sg-row--current .sg-step-noop').textContent`), `noop: ${noop.noop.reason}`);
      assert.equal(await page.evaluate(`document.querySelector('[data-testid=detail-verdict]').textContent`), `at rest · ${index.nodeById.get(noop.to).verdict}`);
      await shot(page, 'small-noop-step');
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('a cut graph says so, and a state that was not expanded is not said to rest', async () => {
    // the last state the explorer found, with no steps, as a state cap leaves it
    const cutAt = smallNoop.graph.edges[1].to;
    const graph = {
      ...smallNoop.graph,
      cut: true,
      complete: false,
      nodes: smallNoop.graph.nodes.map((node) => (node.id === cutAt ? { ...node, expanded: false, atRest: false, verdict: undefined } : node)),
      edges: smallNoop.graph.edges.filter((edge) => edge.from !== cutAt),
    };
    const page = await openPanel({ ...smallNoop, graph }, { stateId: cutAt });
    try {
      assert.equal(await page.evaluate(`document.querySelector('[data-testid=detail-verdict]').textContent`), 'not at rest · not expanded');
      const note = await page.evaluate(`document.querySelector('.sg-sim-end').textContent`);
      assert.match(note, /cut here/);
      assert.doesNotMatch(note, /rests/);
      assert.match(await page.evaluate(`document.querySelector('[data-testid=notice]').textContent`), /cut at the state cap/);
    } finally {
      await browser.closePage(page);
    }
  });

  test('states that differ only in their retries or their chosen outcome look different', async () => {
    const index = buildIndex(arcadiaNoop.graph);
    const without = ({ id, retries, chosen, ...rest }) => JSON.stringify(rest);
    const seen = new Map();
    let pair;
    for (const node of index.graph.nodes) {
      const twin = seen.get(without(node));
      if (twin && node.chosen) { pair = [twin, node]; break; }
      seen.set(without(node), node);
    }
    assert.ok(pair, 'the fixture has two such states');
    const page = await openPanel(arcadiaNoop, { stateId: pair[0].id });
    try {
      const detail = () => page.evaluate(`document.querySelector('.sg-dl').innerText`);
      const first = await detail();
      await page.evaluate(post({ type: 'selectTrace', payload: { stateId: pair[1].id } }));
      await page.waitFor(`document.querySelector('[data-testid=detail-state]').textContent === ${JSON.stringify(pair[1].id)}`);
      const second = await detail();
      assert.notEqual(first, second);
      const chosen = stateDetail(pair[1]).find((field) => field.field === 'chosen').values;
      assert.equal(await page.evaluate(`document.querySelector('[data-field=chosen]').textContent`), chosen.join(''));
      await shot(page, 'arcadia-chosen-outcome');
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('the detail of a flow with a join, a rule, an async call and a cycle; a graph with no members renders', async () => {
    const { nodes } = smallJoins.graph;
    const page = await openPanel(smallJoins);
    try {
      for (const field of ['halfJoins', 'joinCounts', 'rules', 'retries', 'pendingAsyncCalls']) {
        const node = nodes.find((candidate) => candidate[field] !== undefined);
        await page.evaluate(post({ type: 'selectTrace', payload: { stateId: node.id } }));
        await page.waitFor(`document.querySelector('[data-testid=detail-state]').textContent === ${JSON.stringify(node.id)}`);
        assert.equal(await page.evaluate(`document.querySelector('[data-field=${field}]').textContent`), stateDetail(node).find((candidate) => candidate.field === field).values.join(''));
      }
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('a tuple of many states says how many it groups, not how many are shown', async () => {
    const grouped = groupByTuple(buildIndex(arcadia.graph));
    const at = grouped.tuples.findIndex((tuple) => tuple.nodeIds.length > 80);
    const total = grouped.tuples[at].nodeIds.length;
    const page = await openPanel(arcadia, { stateId: grouped.tuples[at].nodeIds[0] });
    try {
      const count = () => page.evaluate(`Number(document.querySelector('[data-testid=tuple-count]').textContent)`);
      const buttons = () => page.evaluate(`document.querySelectorAll('.sg-state-btn').length`);
      assert.deepEqual([await count(), await buttons()], [total, 80]);
      await page.evaluate(`[...document.querySelectorAll('.sg-btn')].find((button) => button.textContent === 'Show all ${total}').click()`);
      assert.deepEqual([await count(), await buttons()], [total, total]);
    } finally {
      await browser.closePage(page);
    }
  });

  test('a flow with no findings has its start step: line, event and the lit diagram', async () => {
    const exploration = { ...smallNoop.exploration, starts: smallNoop.exploration.starts.map((start) => ({ ...start, findings: [] })), findings: [] };
    const page = await openPanel({ ...smallNoop, exploration });
    try {
      assert.match(await page.evaluate(`document.querySelector('.sg-row[data-step="0"]').textContent`), new RegExp(`line ${smallNoop.exploration.starts[0].line}.*Go$`));
      await page.waitFor(`document.querySelectorAll('.react-flow__node.eventflow-trace-highlighted').length > 0`);
      assert.ok((await snapshot(page)).litNodes.includes('event:Go'));
      assert.equal(await page.evaluate(`document.querySelector('[data-testid=no-findings]').textContent`), 'The explorer found nothing for this start.');
    } finally {
      await browser.closePage(page);
    }
  });

  test('without checks nothing is said to be good or free of findings', async () => {
    const graph = { ...smallNoop.graph, checks: 'not run', nodes: smallNoop.graph.nodes.map((node) => (node.atRest ? { ...node, verdict: null } : node)) };
    const exploration = { ...smallNoop.exploration, starts: smallNoop.exploration.starts.map((start) => ({ ...start, checks: 'not run', findings: [] })), findings: [] };
    const page = await openPanel({ ...smallNoop, graph, exploration });
    try {
      assert.equal(await page.evaluate(`document.querySelectorAll('.sg-chip--good, .sg-chip--bad').length`), 0);
      assert.ok(await page.evaluate(`document.querySelectorAll('.sg-chip[data-verdict=rest]').length`) > 0);
      assert.match(await page.evaluate(`document.querySelector('[data-testid=stats]').textContent`), /at rest · not checked$/);
      assert.match(await page.evaluate(`document.querySelector('.sg-findings').textContent`), /checks were not run/);
    } finally {
      await browser.closePage(page);
    }
  });

  test('a finding of the flow as a whole can be opened: its story, the start state, and a line of the ZDL of its system', async () => {
    const e6 = arcadia.exploration.findings.find((finding) => finding.check === 'E6');
    const page = await openPanel(arcadia, { finding: { check: 'E6', line: e6.range.line } });
    try {
      const selected = () => page.evaluate(`document.querySelector('.sg-finding--selected')?.textContent ?? null`);
      assert.ok((await selected())?.includes(e6.story.expected), 'the host opens the panel on it');
      assert.deepEqual([(await snapshot(page)).state, (await snapshot(page)).pathLength], ['s0', 0]);
      assert.match((await snapshot(page)).title, /^E6 at line 58 has no trace/);
      // by a click too, after another
      await click(page, '.sg-finding[data-finding="0"] .sg-finding-main');
      await click(page, '.sg-finding[data-check=E6] .sg-finding-main');
      assert.ok((await selected())?.includes(e6.story.expected));

      await click(page, '.sg-finding[data-check=E6] .sg-line');
      assert.deepEqual(await sent(page, 'openSourceLine'), [{ type: 'openSourceLine', payload: { line: 58, check: 'E6', system: 'FulfillmentShipping' } }]);
      assert.equal(await page.evaluate(`document.querySelector('.sg-finding[data-check=E6] .sg-line').textContent`), 'line 58 of FulfillmentShipping');
    } finally {
      await browser.closePage(page);
    }
  });

  test('a finding links to its replay and its sequence only when the host opens them', async () => {
    const page = await openPanel(arcadia, { finding: { check: 'E3', line: 336 } });
    try {
      const links = () => page.evaluate(`document.querySelectorAll('[data-link]').length`);
      assert.equal(await links(), 0, 'the host named none');
      await page.evaluate(post({ type: 'renderStateGraph', payload: { links: ['replay', 'sequence'] } }));
      const findings = findingsOf(arcadia.exploration, 'StartOrderCheckout');
      await page.waitFor(`document.querySelectorAll('[data-link]').length > 0`);
      assert.equal(await links(), 2 * findings.filter((finding) => finding.trace).length);
      assert.equal(await page.evaluate(`document.querySelectorAll('.sg-finding[data-check=E6] [data-link]').length`), 0, 'no trace, no link');
      assert.equal(await page.evaluate(`document.querySelectorAll('.sg-finding--selected').length`), 1, 'the loaded trace stays');
      await shot(page, 'arcadia-finding-links');

      const e3 = findings.findIndex((finding) => finding.check === 'E3');
      const e2 = findings.findIndex((finding) => finding.check === 'E2');
      await click(page, `.sg-finding[data-finding="${e3}"] [data-link=replay]`);
      await click(page, `.sg-finding[data-finding="${e2}"] [data-link=sequence]`);
      assert.deepEqual(await sent(page, 'openReplay'), [{ type: 'openReplay', payload: { finding: { check: 'E3', line: 336, subject: 'Order' } } }]);
      assert.deepEqual(await sent(page, 'openSequence'), [{ type: 'openSequence', payload: { finding: { check: 'E2', line: 338 } } }]);

      // a host that opens one of them, then none
      await page.evaluate(post({ type: 'renderStateGraph', payload: { links: ['sequence'] } }));
      await page.waitFor(`!document.querySelector('[data-link=replay]') && !!document.querySelector('[data-link=sequence]')`);
      await page.evaluate(post({ type: 'renderStateGraph', payload: { links: [] } }));
      await page.waitFor(`!document.querySelector('[data-link]')`);
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('every message carries the renderId of the graph the user acted on, and none when the host gave none', async () => {
    const page = await openPanel();
    try {
      const render = (renderId) => {
        const message = bundle(smallNoop);
        return post({ ...message, payload: { ...message.payload, links: ['replay', 'sequence'], ...(renderId === undefined ? {} : { renderId }) } });
      };
      const act = async () => {
        await page.evaluate('window.__vscodeMessages.length = 0');
        await click(page, '.sg-finding:has([data-link]) .sg-finding-main');
        await click(page, '.sg-finding--selected .sg-line');
        await click(page, '[data-link="replay"]');
        await click(page, '[data-link="sequence"]');
        await click(page, '.sg-row[data-step="0"] .sg-line');
        await page.waitFor(`window.__vscodeMessages.some((message) => message.type === 'selectionChanged')`);
        const messages = await page.evaluate('window.__vscodeMessages');
        assert.deepEqual([...new Set(messages.map((message) => message.type))].sort(), ['openReplay', 'openSequence', 'openSourceLine', 'selectionChanged']);
        return new Set(messages.map((message) => ('renderId' in message.payload ? message.payload.renderId : 'none')));
      };
      await page.evaluate(render('7'));
      await page.waitFor(`document.querySelectorAll('.react-flow__node').length > 0`);
      assert.deepEqual(await act(), new Set(['7']));
      await page.evaluate(render('8'));
      await page.waitFor(`!document.querySelector('.sg-finding--selected')`);
      assert.deepEqual(await act(), new Set(['8']));
      await page.evaluate(render());
      await page.waitFor(`!document.querySelector('.sg-finding--selected')`);
      assert.deepEqual(await act(), new Set(['none']), 'an older host gets the messages as before');
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('the page reports what the user looks at, never what the host asked for', async () => {
    const page = await openPanel(arcadia, { finding: { check: 'E3', line: 336 } });
    try {
      const index = buildIndex(arcadia.graph);
      const finding = findingsOf(arcadia.exploration, 'StartOrderCheckout').find((candidate) => candidate.check === 'E3' && candidate.range.line === 336);
      const path = resolveTrace(index, finding.trace);
      const key = { check: 'E3', line: 336, ...(finding.subject === undefined ? {} : { subject: finding.subject }) };
      const last = async (count) => {
        await page.waitFor(`window.__vscodeMessages.filter((message) => message.type === 'selectionChanged').length >= ${count}`);
        const messages = await sent(page, 'selectionChanged');
        assert.equal(messages.length, count);
        return messages.at(-1).payload;
      };
      await page.evaluate(post({ type: 'selectTrace', payload: { finding: { check: 'E7', line: 314 }, step: 2 } }));
      await page.waitFor(`${ROOT}.dataset.cursor === '2'`);
      await page.evaluate(post({ type: 'selectTrace', payload: { finding: { check: 'E3', line: 336 } } }));
      await page.waitFor(`${ROOT}.dataset.cursor === '${path.length}'`);
      await pause(200);
      assert.deepEqual(await sent(page, 'selectionChanged'), []);

      await click(page, '.sg-row[data-step="4"]');
      const stepOf = (edgeIndex) => {
        const { to, command, timer } = index.graph.edges[edgeIndex];
        return { stateId: to, ...(command === undefined ? {} : { command }), ...(timer === undefined ? {} : { timer }) };
      };
      assert.deepEqual(await last(1), { finding: key, step: 4, steps: path.length, at: stepOf(path[3]) });
      // the same row again is no change
      await click(page, '.sg-row[data-step="4"]');
      const states = pathStates(index, path);
      await page.waitFor(`document.querySelector('[data-testid=sim-state]').textContent === ${JSON.stringify(states[4])}`);
      const other = enabledSteps(index, states[4]).find((step) => step.edgeIndex !== path[4]);
      await click(page, `.sg-sim-step[data-edge="${other.edgeIndex}"]`);
      assert.deepEqual(await last(2), { stateId: other.edge.to, step: 5, steps: 5, manual: true });
      await click(page, 'button[aria-label="Previous step"]');
      assert.deepEqual(await last(3), { stateId: states[4], step: 4, steps: 5, manual: true });
      const { tuples } = groupByTuple(index);
      const tuple = tuples.findIndex((candidate) => candidate.layer === 2);
      const toTuple = shortestPath(index, tuples[tuple].nodeIds[0]);
      const steps = toTuple.length;
      await click(page, `.sg-chip[data-tuple="${tuple}"]`);
      assert.deepEqual(await last(4), { stateId: tuples[tuple].nodeIds[0], step: steps, steps, at: stepOf(toTuple.at(-1)) });
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('a new graph says when the steps of the user or their trace are gone, until they choose something', async () => {
    const page = await openPanel(smallNoop);
    try {
      const loss = () => page.evaluate(`document.querySelector('[data-testid=loss]')?.textContent ?? null`);
      const redraw = async (select) => {
        await page.evaluate(post(bundle(smallNoop, select)));
        await pause(200);
      };
      const step = async () => {
        await click(page, '.sg-sim-step');
        await page.waitFor(`document.querySelector('[data-testid=trace-title]').textContent.startsWith('your own steps')`);
      };
      await redraw();
      assert.equal(await loss(), null, 'nothing was loaded, so nothing is lost');
      await step();
      const { state } = await snapshot(page);
      await redraw({ stateId: state, manual: true });
      assert.equal((await snapshot(page)).state, state);
      assert.match(await loss(), /your own steps are gone.*shortest trace to the state you were at/);
      await step();
      assert.equal(await loss(), null, 'the user went on');
      await redraw();
      assert.match(await loss(), /your own steps are gone.*start state/);
      await redraw();
      assert.match(await loss(), /your own steps are gone/, 'still said after one more edit');

      await click(page, '.sg-finding-main');
      await page.waitFor(`!document.querySelector('[data-testid=loss]')`);
      await redraw({ finding: { check: 'E9', line: 1 } });
      assert.match(await loss(), /without the trace you were looking at/);
      // a page loaded again never saw the steps: the host says it
      const fresh = await openPanel(smallNoop, { stateId: 's3', manual: true });
      try {
        assert.match(await fresh.evaluate(`document.querySelector('[data-testid=loss]').textContent`), /your own steps are gone/);
      } finally {
        await browser.closePage(fresh);
      }
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('the host names the step to stand on by its state and command, and what a new graph does not have is said', async () => {
    const index = buildIndex(smallNoop.graph);
    const finding = findingsOf(smallNoop.exploration, smallNoop.graph.start)[0];
    const key = { check: finding.check, line: finding.range.line };
    const path = resolveTrace(index, finding.trace);
    const { to, command, timer } = index.graph.edges[path[1]];
    const at = { stateId: to, command, timer };
    const page = await openPanel(smallNoop, { finding: key, at });
    try {
      const loss = () => page.evaluate(`document.querySelector('[data-testid=loss]')?.textContent ?? null`);
      const send = async (message) => {
        await page.evaluate(post(message));
        await pause(200);
        return { ...(await snapshot(page)), loss: await loss() };
      };
      const first = await snapshot(page);
      assert.deepEqual([first.cursor, first.state, await loss()], [2, to, null]);

      for (const select of [{ finding: key, lost: 'step' }, { finding: key, at: { stateId: to, command: 'another' } }]) {
        const shown = await send(bundle(smallNoop, select));
        assert.equal(shown.cursor, path.length);
        assert.match(shown.loss, /the step you were at is not in this trace.*its last step/);
      }
      const back = await send(bundle(smallNoop, { finding: key, at }));
      assert.deepEqual([back.cursor, back.loss], [2, null]);

      const none = await send(bundle(smallNoop, { lost: 'trace' }));
      assert.equal(none.cursor, 0);
      assert.match(none.loss, /without the trace you were looking at.*start state/);
      // a choice made on the graph before this one: the host finds it, or says it is lost, though this graph showed no trace
      const chosen = await send({ type: 'selectTrace', payload: { finding: key, at } });
      assert.deepEqual([chosen.cursor, chosen.loss], [2, null]);
      await send(bundle(smallNoop));
      const lost = await send({ type: 'selectTrace', payload: { lost: 'trace' } });
      assert.deepEqual([lost.cursor, lost.pathLength], [0, 0]);
      assert.match(lost.loss, /without the trace you were looking at/);
      assert.match((await send({ type: 'selectTrace', payload: { lost: 'trace', manual: true } })).loss, /your own steps are gone.*start state/);
      assert.deepEqual(await sent(page, 'selectionChanged'), []);
      // two selections of the host, the second while the first is being drawn: none is taken for the user's
      const unsaid = await page.evaluate(`(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        let unsaid = 0;
        for (let round = 0; round < 40; round++) {
          window.postMessage({ type: 'selectTrace', payload: ${JSON.stringify({ finding: key, at })} }, '*');
          const until = performance.now() + (round % 8);
          await new Promise((resolve) => { const channel = new MessageChannel(); channel.port1.onmessage = () => (performance.now() >= until ? resolve() : channel.port2.postMessage(0)); channel.port2.postMessage(0); });
          window.postMessage({ type: 'selectTrace', payload: { lost: 'trace' } }, '*');
          await wait(40);
          if (!document.querySelector('[data-testid=loss]')) unsaid++;
        }
        return unsaid;
      })()`);
      assert.equal(unsaid, 0, 'the page did not say that the trace is lost');
      assert.deepEqual(await sent(page, 'selectionChanged'), []);
      await assertClean(page);
    } finally {
      await browser.closePage(page);
    }
  });

  test('taking a simulation step keeps the keyboard in the simulation', async () => {
    const page = await openPanel(smallNoop);
    try {
      const focused = () => page.evaluate(`(() => {
        const active = document.activeElement;
        return { step: active.classList.contains('sg-sim-step') ? active === document.querySelector('.sg-sim-step') : false, heading: active.matches('.sg-simulation .sg-h3') };
      })()`);
      let steps = 0;
      while (await page.evaluate(`document.querySelectorAll('.sg-sim-step').length`)) {
        await page.evaluate(`(() => { const step = document.querySelector('.sg-sim-step'); step.focus(); step.click(); })()`);
        steps++;
        await page.waitFor(`${ROOT}.dataset.cursor === '${steps}'`);
        const more = await page.evaluate(`document.querySelectorAll('.sg-sim-step').length > 0`);
        assert.deepEqual(await focused(), { step: more, heading: !more }, `after step ${steps}`);
      }
      assert.ok(steps >= 3);
      assert.match(await page.evaluate(`document.querySelector('.sg-sim-end').textContent`), /rests in this state/);
    } finally {
      await browser.closePage(page);
    }
  });
});
