// Trace highlight (FX-R13): the host sends node and edge ids, the page emphasises them and dims the rest.
import assert from 'node:assert/strict';
import path from 'node:path';
import process from 'node:process';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { EVENTFLOW_WEBVIEW_INBOUND_MESSAGES } from '../index.js';
import { findBrowser, launchBrowser } from './support/browser.mjs';
import { startServer } from './support/server.mjs';

const packageDirectory = fileURLToPath(new URL('../', import.meta.url));
const diagramId = 'file:///flows/checkout.zfl#Checkout';

const executable = findBrowser();
const requireBrowser = Boolean(process.env.CI) || process.env.ZENWAVE_REQUIRE_BROWSER === 'true';
const skip = executable
  ? false
  : 'no Chromium-based browser found; set ZENWAVE_TEST_BROWSER to run the webview browser tests';
if (!executable && requireBrowser) {
  throw new Error('No Chromium-based browser found, and CI requires the webview browser tests. Set ZENWAVE_TEST_BROWSER.');
}

const FAKE_VSCODE_API = `
  window.__vscodeMessages = [];
  window.acquireVsCodeApi = function () {
    return { postMessage: (message) => window.__vscodeMessages.push(message), getState: () => undefined, setState: () => undefined };
  };
`;

function flowNode(id, type, x, extra = {}) {
  return {
    id,
    type,
    label: id,
    system: null,
    service: null,
    sourceRef: { file: '<zfl>', line: 1, column: 1 },
    position: { x, y: 80 },
    dimensions: { width: 180, height: 112 },
    ...extra,
  };
}
const edge = (id, source, target) => ({ id, source, target, type: 'CAUSATION', label: null, outcome: null, sourceRef: null });
const graph = (nodes, edges, lanes = null) => ({ schema: 'zfl.eventflow.view@1', nodes, edges, layout: null, bounds: null, systemGroups: null, lanes });
const post = (message) => `window.postMessage(${JSON.stringify(message)}, '*')`;
const bundle = (flowGraph, extra = {}) => post({ type: 'renderBundle', payload: { flowGraph, serviceGraph: null, viewMode: 'flow', diagramId, lanesSupported: true, ...extra } });
const setHighlight = (highlight) => post({ type: 'setHighlight', payload: { highlight } });

const traceState = (el, kind) => (el.className.baseVal ?? el.className).split(' ').includes(`eventflow-trace-${kind}highlighted`)
  ? `eventflow-trace-${kind}highlighted`
  : document.querySelector('.eventflow-trace-active') && getComputedStyle(el).opacity === '0.2' ? `eventflow-trace-${kind}dimmed` : '';
const nodeClasses = `(() => { const state = ${traceState}; return Object.fromEntries(Array.from(document.querySelectorAll('.react-flow__node')).map((el) => [el.dataset.id, state(el, '')])); })()`;
const edgeClasses = `(() => { const state = ${traceState}; return Object.fromEntries(Array.from(document.querySelectorAll('.react-flow__edge')).map((el) => [el.dataset.testid.replace('rf__edge-', ''), state(el, 'edge-')])); })()`;
const dimmed = (id) => `getComputedStyle(document.querySelector('.react-flow__node[data-id="${id}"]')).opacity === '0.2'`;
const cleared = `document.querySelector('.eventflow-trace-active') === null && document.querySelector('[class*="eventflow-trace-highlighted"]') === null`;
// The viewport has not moved for several polls.
const viewportSettled = `(() => { const t = document.querySelector('.react-flow__viewport').style.transform; const w = window.__settle; window.__settle = { t, n: w && w.t === t ? w.n + 1 : 0 }; return window.__settle.n >= 5; })()`;
const layout = `(() => ({
  viewport: document.querySelector('.react-flow__viewport').style.transform,
  nodes: Array.from(document.querySelectorAll('.react-flow__node')).map((el) => el.style.transform),
}))()`;
const opacity = (selector) => `getComputedStyle(document.querySelector(${JSON.stringify(selector)})).opacity`;
const statusText = `document.querySelector('.eventflow-page__status')?.textContent`;

const plain = () => graph(
  [flowNode('a', 'COMMAND', 40), flowNode('b', 'EVENT', 320), flowNode('c', 'COMMAND', 600)],
  [edge('a-b', 'a', 'b'), edge('b-c', 'b', 'c')],
);
const laned = () => graph(
  [flowNode('a', 'COMMAND', 220, { lane: 'one' }), flowNode('b', 'EVENT', 520, { lane: 'one' })],
  [edge('a-b', 'a', 'b')],
  [{ id: 'one', kind: 'service', label: 'Store API', system: 'Store', x: 0, y: 0, width: 900, height: 220, order: 0 }],
);

describe('EventFlow trace highlight', { skip }, () => {
  let server;
  let minimalServer;
  let browser;

  before(async () => {
    server = await startServer(path.join(packageDirectory, 'webview-toolbar'));
    minimalServer = await startServer(path.join(packageDirectory, 'webview'));
    browser = await launchBrowser(executable);
  });

  after(async () => {
    await browser?.close();
    await server?.close();
    await minimalServer?.close();
  });

  async function openPage(host = server) {
    const page = await browser.newPage();
    await page.addInitScript(FAKE_VSCODE_API);
    await page.goto(`${host.origin}/webview/index.html`);
    await page.waitFor(`typeof window.renderBundle === 'function' && typeof window.setHighlight === 'function'`);
    return page;
  }

  async function settled(page) {
    await page.waitFor(`document.querySelector('.react-flow__node')?.style.visibility === 'visible'`);
    await page.waitFor(viewportSettled);
  }

  test('the message is part of the inbound protocol', () => {
    assert.ok(EVENTFLOW_WEBVIEW_INBOUND_MESSAGES.includes('setHighlight'));
  });

  for (const [name, host] of [['toolbar page', () => server], ['minimal page', () => minimalServer]]) {
    test(`${name}: emphasises the ids, dims the rest, keeps layout and clears`, async () => {
      const page = await openPage(host());
      try {
        await page.evaluate(bundle(plain()));
        await settled(page);
        const before = await page.evaluate(layout);
        assert.deepEqual(await page.evaluate(nodeClasses), { a: '', b: '', c: '' }, 'nothing is dimmed without a highlight');

        await page.evaluate(setHighlight({ nodeIds: ['a', 'b', 'ghost'], edgeIds: ['a-b', 'ghost-edge'], label: 'Step 1' }));
        await page.waitFor(dimmed('c'));
        assert.deepEqual(await page.evaluate(nodeClasses), { a: 'eventflow-trace-highlighted', b: 'eventflow-trace-highlighted', c: 'eventflow-trace-dimmed' });
        assert.deepEqual(await page.evaluate(edgeClasses), { 'a-b': 'eventflow-trace-edge-highlighted', 'b-c': 'eventflow-trace-edge-dimmed' });
        assert.equal(await page.evaluate(opacity('.react-flow__node[data-id="c"]')), '0.2');
        assert.equal(await page.evaluate(opacity('.react-flow__node[data-id="a"]')), '1');
        assert.deepEqual(await page.evaluate(layout), before, 'layout, pan and zoom are kept');

        // A second step replaces the first.
        await page.evaluate(setHighlight({ nodeIds: ['c'], edgeIds: ['b-c'] }));
        await page.waitFor(dimmed('a'));
        assert.deepEqual(await page.evaluate(edgeClasses), { 'a-b': 'eventflow-trace-edge-dimmed', 'b-c': 'eventflow-trace-edge-highlighted' });

        await page.evaluate(setHighlight(null));
        await page.waitFor(cleared);
        assert.deepEqual(await page.evaluate(nodeClasses), { a: '', b: '', c: '' });
        assert.deepEqual(await page.evaluate(edgeClasses), { 'a-b': '', 'b-c': '' });
        assert.deepEqual(await page.evaluate(layout), before);
        assert.deepEqual(page.exceptions, []);
      } finally { await browser.closePage(page); }
    });
  }

  test('ids that are not in the diagram dim nothing, and a malformed highlight clears', async () => {
    const page = await openPage();
    try {
      await page.evaluate(bundle(plain()));
      await settled(page);
      await page.evaluate(setHighlight({ nodeIds: ['ghost'], edgeIds: ['ghost-edge'] }));
      await page.evaluate(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
      assert.deepEqual(await page.evaluate(nodeClasses), { a: '', b: '', c: '' });
      await page.evaluate(setHighlight({ nodeIds: ['a'], edgeIds: [] }));
      await page.waitFor(dimmed('c'));
      await page.evaluate(post({ type: 'setHighlight', payload: { highlight: 'nonsense' } }));
      await page.waitFor(cleared);
      assert.deepEqual(page.exceptions, []);
    } finally { await browser.closePage(page); }
  });

  test('the label shows in the toolbar status bar', async () => {
    const page = await openPage();
    try {
      await page.evaluate(bundle(plain()));
      await settled(page);
      await page.evaluate(setHighlight({ nodeIds: ['a'], edgeIds: [], label: 'Step 2: authorizePayment' }));
      await page.waitFor(`${statusText} === 'Step 2: authorizePayment'`);
      await page.evaluate(setHighlight(null));
      await page.waitFor(`${statusText} === undefined`);
      assert.deepEqual(page.exceptions, []);
    } finally { await browser.closePage(page); }
  });

  test('a new bundle of the same diagram keeps the highlight, another diagram clears it', async () => {
    const page = await openPage();
    try {
      await page.evaluate(bundle(plain()));
      await settled(page);
      await page.evaluate(setHighlight({ nodeIds: ['a'], edgeIds: [], label: 'Step 1' }));
      await page.waitFor(dimmed('c'));
      // The same flow, edited: the highlight stays.
      await page.evaluate(bundle(plain(), { displaySettings: { humanizeLabels: false } }));
      await page.waitFor(`document.querySelector('.react-flow__node[data-id="a"]').innerText === 'a'`);
      await page.waitFor(dimmed('c'));
      assert.equal(await page.evaluate(statusText), 'Step 1');
      // Another flow: the highlight is gone.
      await page.evaluate(bundle(plain(), { diagramId: 'file:///flows/other.zfl#Other' }));
      await page.waitFor(cleared);
      await page.waitFor(`${statusText} === undefined`);
      // A graph with no diagramId is a different identity too.
      await page.evaluate(setHighlight({ nodeIds: ['a'], edgeIds: [] }));
      await page.waitFor(dimmed('c'));
      await page.evaluate(post({ type: 'renderBundle', payload: { flowGraph: plain(), serviceGraph: null, viewMode: 'flow' } }));
      await page.waitFor(cleared);
      assert.deepEqual(page.exceptions, []);
    } finally { await browser.closePage(page); }
  });

  test('works with lanes', async () => {
    const page = await openPage();
    try {
      await page.evaluate(bundle(laned(), { displaySettings: { lanes: 'services' } }));
      await page.waitFor(`document.querySelectorAll('.eventflow-lane').length === 1`);
      await settled(page);
      await page.evaluate(setHighlight({ nodeIds: ['b'], edgeIds: [] }));
      await page.waitFor(dimmed('a'));
      assert.deepEqual(await page.evaluate(nodeClasses), { a: 'eventflow-trace-dimmed', b: 'eventflow-trace-highlighted' });
      assert.equal(await page.evaluate(`document.querySelectorAll('.eventflow-lane').length`), 1, 'the band is still drawn');
      assert.deepEqual(page.exceptions, []);
    } finally { await browser.closePage(page); }
  });

  test('moves the view to highlighted nodes that are off screen, and keeps the zoom', async () => {
    const page = await openPage();
    try {
      const far = graph(
        [flowNode('a', 'COMMAND', 40), flowNode('b', 'EVENT', 320), flowNode('far', 'COMMAND', 9000)],
        [edge('a-b', 'a', 'b')],
      );
      await page.evaluate(bundle(far));
      await settled(page);
      const zoom = `Number(/scale\\(([\\d.]+)\\)/.exec(document.querySelector('.react-flow__viewport').style.transform)[1])`;
      const inView = (id) => `(() => {
        const node = document.querySelector('.react-flow__node[data-id="${id}"]').getBoundingClientRect();
        const pane = document.querySelector('.react-flow').getBoundingClientRect();
        return node.left >= pane.left && node.right <= pane.right && node.top >= pane.top && node.bottom <= pane.bottom;
      })()`;
      // Zoom in at the left edge, so the far node is off screen.
      await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 60, y: 200, deltaX: 0, deltaY: -600 });
      await page.waitFor(`${zoom} > 1`);
      await page.waitFor(viewportSettled);
      assert.equal(await page.evaluate(inView('far')), false, 'the far node is off screen');
      const zoomed = await page.evaluate(zoom);
      const transform = `document.querySelector('.react-flow__viewport').style.transform`;

      // On screen already: the view stays.
      await page.evaluate(setHighlight({ nodeIds: ['a'], edgeIds: [] }));
      await page.waitFor(dimmed('b'));
      const before = await page.evaluate(transform);

      await page.evaluate(setHighlight({ nodeIds: ['far'], edgeIds: [] }));
      await page.waitFor(inView('far'));
      await page.waitFor(viewportSettled);
      assert.equal(await page.evaluate(zoom), zoomed, 'the zoom is kept when the nodes fit');
      assert.notEqual(await page.evaluate(transform), before);
    } finally { await browser.closePage(page); }
  });
});
