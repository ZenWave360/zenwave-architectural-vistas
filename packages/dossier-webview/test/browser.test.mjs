// Loads the packaged dossier page in a headless Chromium-based browser, as a VS Code webview would, with the real output of dsl-docs
// for Arcadia (see test/fixtures/README.md). The test is the host.
//
// Every scenario fails on an uncaught exception, a content security policy violation or a request out of the local test server.
// Set ZENWAVE_SCREENSHOT_DIR to also save screenshots there.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DOSSIER_WEBVIEW_PROTOCOL, DOSSIER_WEBVIEW_PROTOCOL_VERSION } from '../index.js';
import { findBrowser, launchBrowser } from './support/browser.mjs';
import { startServer } from './support/server.mjs';

const packageDirectory = fileURLToPath(new URL('../', import.meta.url));
const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const architects = fixture('arcadia-architects');
const stakeholders = fixture('arcadia-stakeholders');
const changed = fixture('arcadia-changed');
const shop = fixture('shop');
const bookings = fixture('bookings');

const ORDERS = 'arcadia-editions-modulith-api/orders-checkout-domain-model.zdl';
const PLACE_ORDER = 'arcadia-editions-architecture/use-cases/place-an-order.md';
const CREATED = `${ORDERS}#events.OrderCreated`;
const UNAVAILABLE = `${ORDERS}#events.StockUnavailable`;

const executable = findBrowser();
const requireBrowser = Boolean(process.env.CI) || process.env.ZENWAVE_REQUIRE_BROWSER === 'true';
const skip = executable ? false : 'no Chromium-based browser found; set ZENWAVE_TEST_BROWSER to run the webview browser tests';
if (!executable && requireBrowser) throw new Error('No Chromium-based browser found, and CI requires the webview browser tests. Set ZENWAVE_TEST_BROWSER.');

// A stand-in for the object VS Code injects into a webview.
const FAKE_VSCODE_API = `
  window.__sent = [];
  window.__cspViolations = [];
  document.addEventListener('securitypolicyviolation', (event) => window.__cspViolations.push(event.violatedDirective + ' ' + event.blockedURI));
  if (window.top === window) window.acquireVsCodeApi = () => ({ postMessage: (message) => window.__sent.push(message), getState: () => undefined, setState: () => undefined });
`;
const PREVIEW = `document.querySelector('.dossier-preview')`;
const row = (id) => `document.querySelector('[role=treeitem][data-id="${id}"]')`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const FRAME = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))';

/** The state with some elements checked or not, wherever they are. */
function withChecks(state, checks) {
  const change = (node) => ({ ...node, ...(node.id in checks ? { checked: checks[node.id] } : {}), ...(node.children ? { children: node.children.map(change) } : {}) });
  return { ...state, outline: { ...state.outline, parts: state.outline.parts.map(change) } };
}

/** The document without the section of a heading of the fifth level. */
const without = (content, heading) => content.replace(new RegExp(`##### \`${heading}\`\\n[\\s\\S]*?(?=\\n#{2,5} )`), '');

describe('the dossier page in a browser', { skip }, () => {
  let server;
  let browser;

  before(async () => {
    server = await startServer(path.join(packageDirectory, 'webview'));
    browser = await launchBrowser(executable);
  });

  after(async () => {
    await browser?.close();
    await server?.close();
  });

  async function openPage(state, { theme = 'vscode-light', width = 1400, height = 900, url = '/webview/index.html' } = {}) {
    const page = await browser.newPage();
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await page.addInitScript(FAKE_VSCODE_API);
    await page.goto(server.origin + url);
    await page.waitFor(`window.__sent.length > 0`);
    await page.evaluate(`document.body.className = '${theme}'`);
    if (state) {
      await send(page, { revision: 1, ...state });
      await page.waitFor(`document.querySelectorAll('[role=treeitem]').length > 0`);
    }
    return page;
  }

  const send = async (page, payload, type = 'state') => {
    await page.evaluate(`(async () => { window.postMessage(${JSON.stringify({ type, payload })}, '*'); await new Promise((done) => setTimeout(done)); await ${FRAME}; })()`);
  };
  const sent = (page, type) => page.evaluate(`window.__sent.filter((message) => message.type === ${JSON.stringify(type)})`);
  const last = async (page, type) => (await sent(page, type)).at(-1);

  const KEYS = { ' ': ['Space', 32], Enter: ['Enter', 13], Escape: ['Escape', 27], Home: ['Home', 36], End: ['End', 35], ArrowLeft: ['ArrowLeft', 37], ArrowUp: ['ArrowUp', 38], ArrowRight: ['ArrowRight', 39], ArrowDown: ['ArrowDown', 40], Tab: ['Tab', 9] };
  async function press(page, key, { alt = false } = {}) {
    const [code, windowsVirtualKeyCode] = KEYS[key] ?? [`Key${key.toUpperCase()}`, key.toUpperCase().charCodeAt(0)];
    const event = { key, code, windowsVirtualKeyCode, modifiers: alt ? 1 : 0 };
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event, ...(key.length === 1 && !alt ? { text: key } : key === 'Enter' ? { text: '\r' } : {}) });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    await page.evaluate(FRAME);
  }

  const center = (page, expression) => page.evaluate(`(() => { const { left, top, width, height } = (${expression}).getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2, top, bottom: top + height }; })()`);
  const mouse = (page, type, { x, y }) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  async function click(page, expression) {
    await page.evaluate(`(${expression}).scrollIntoView({ block: 'nearest' })`);
    const at = await center(page, expression);
    await mouse(page, 'mousePressed', at);
    await mouse(page, 'mouseReleased', at);
    await page.evaluate(FRAME);
  }

  const open = async (page, ...ids) => { for (const id of ids) await click(page, `${row(id)}.querySelector('.dossier-twist')`); };
  const focusedId = (page) => page.evaluate('document.activeElement?.dataset?.id');
  const check = (page, id) => page.evaluate(`${row(id)}?.getAttribute('aria-checked')`);
  const order = (page, parent) => page.evaluate(`[...document.querySelectorAll('[role=treeitem][data-parent="${parent}"]')].map((row) => row.dataset.id)`);
  /** The heading at the top of the preview, and how far. */
  const reading = (page) => page.evaluate(`(() => { const root = ${PREVIEW}; const top = root.getBoundingClientRect().top; const heading = [...root.querySelectorAll('h1,h2,h3,h4,h5')].filter((one) => one.getBoundingClientRect().top <= top + 40).at(-1); return { heading: heading?.textContent, offset: Math.round(heading?.getBoundingClientRect().top - top) }; })()`);
  /** A scroll goes to whole pixels, so what is read may be one away. */
  const assertReading = async (page, { heading, offset }, message) => { const now = await reading(page); assert.ok(now.heading === heading && Math.abs(now.offset - offset) <= 1, `${message}: ${JSON.stringify(now)}, not ${heading} at ${offset}`); };
  const drawn = (page) => page.evaluate(`document.querySelectorAll('.dossier-diagram[data-state=drawn]').length`);
  const settled = async (page) => { await page.waitFor(`document.querySelectorAll('.dossier-diagram[data-state=drawing]').length === 0`); await page.evaluate(FRAME); };

  async function assertClean(page, { warnings = [] } = {}) {
    assert.deepEqual(page.exceptions.map((e) => e.exception?.description ?? e.text), [], 'uncaught exceptions');
    assert.deepEqual(page.cspViolations(), [], 'CSP violations in the log');
    assert.deepEqual(await page.evaluate('window.__cspViolations ?? []'), [], 'CSP violations seen by the page');
    assert.deepEqual(page.failedRequests, [], 'failed requests');
    assert.deepEqual(page.logEntries.map((entry) => entry.text).filter((text) => !warnings.some((known) => known.test(text))), [], 'the console');
    for (const url of page.requests) assert.ok(server.localOrigins.some((origin) => url.startsWith(origin)) || /^(?:data|about):/.test(url), `request to ${url}`);
  }

  const EXPORT = `document.querySelector('.dossier-export-button')`;
  /** The button, the format and the button of the menu. */
  async function exportAs(page, format) {
    await click(page, EXPORT);
    await click(page, `document.querySelector('.dossier-export-menu [name=format][value=${format}]')`);
    await click(page, `document.querySelector('.dossier-export-menu [type=submit]')`);
  }
  async function shot(page, name) {
    if (!process.env.ZENWAVE_SCREENSHOT_DIR) return;
    const result = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(process.env.ZENWAVE_SCREENSHOT_DIR, `${name}.png`), Buffer.from(result.data, 'base64'));
  }

  // ---- the protocol

  test('says ready once with its protocol, and takes what comes before the page is there', async () => {
    const page = await openPage();
    assert.deepEqual(await sent(page, 'ready'), [{ type: 'ready', payload: { protocol: DOSSIER_WEBVIEW_PROTOCOL, protocolVersion: DOSSIER_WEBVIEW_PROTOCOL_VERSION } }]);
    assert.match(await page.evaluate('document.body.textContent'), /Reading the dossier/);
    await send(page, { message: 'No server' }, 'error');
    assert.match(await page.evaluate(`document.querySelector('[role=alert]').textContent`), /No server/);
    await send(page, 'nonsense', 'whatever');
    await assertClean(page);

    const early = await browser.newPage();
    await early.addInitScript(`${FAKE_VSCODE_API} window.addEventListener('DOMContentLoaded', () => window.postMessage(${JSON.stringify({ type: 'state', payload: { revision: 1, ...stakeholders } })}, '*'));`);
    await early.goto(`${server.origin}/webview/index.html`);
    await early.waitFor(`document.querySelectorAll('[role=treeitem]').length > 0`);
    await assertClean(early);
  });

  test('works in a frame, and with a nonce and assets of another origin', async () => {
    const parent = await browser.newPage();
    await parent.goto(`${server.origin}/host/parent.html`);
    await parent.waitFor(`window.__received.some((message) => message.type === 'ready')`);
    const page = await openPage(architects, { url: '/nonce/index.html' });
    await click(page, `${row('flows')}.querySelector('.dossier-title')`);
    await page.waitFor(`document.querySelectorAll('.dossier-diagram[data-state=drawn]').length > 0`);
    await assertClean(page);
  });

  // ---- the outline

  test('the outline is an accessible tree, and a check is sent and shown at once', async () => {
    const page = await openPage(architects);
    await open(page, 'blueprints', 'blueprints', ORDERS, `${ORDERS}#events`);
    const attributes = await page.evaluate(`(() => { const row = ${row(CREATED)}; return ['aria-level', 'aria-posinset', 'aria-setsize', 'aria-checked', 'aria-selected', 'aria-label', 'aria-expanded'].map((name) => row.getAttribute(name)); })()`);
    assert.deepEqual(attributes, ['4', '1', '5', 'true', 'false', 'OrderCreated, Event', null]);
    assert.equal(await check(page, ORDERS), 'mixed', 'getOrder is not in it');
    assert.equal(await page.evaluate(`document.querySelectorAll('[role=treeitem][tabindex="0"]').length`), 1, 'one stop of the tab key');

    await click(page, `${row(CREATED)}.querySelector('.dossier-check')`);
    assert.deepEqual(await sent(page, 'check'), [{ type: 'check', payload: { id: CREATED, checked: false } }]);
    assert.equal(await check(page, CREATED), 'false');
    assert.equal(await check(page, `${ORDERS}#events`), 'mixed');
    assert.match(await page.evaluate(`document.querySelector('.dossier-working').textContent`), /Updating/);
    await send(page, { revision: 1, busy: true });
    assert.equal(await check(page, CREATED), 'false', 'the host works on it');
    await send(page, { revision: 2, ...architects });
    assert.equal(await check(page, CREATED), 'true', 'the answer wins');
    assert.equal(await page.evaluate(`document.querySelector('.dossier-working').textContent`), '');

    await click(page, `${row(CREATED)}.querySelector('.dossier-check')`);
    await send(page, { message: 'The models cannot be read' }, 'error');
    assert.equal(await check(page, CREATED), 'true', 'an error undoes it');
    await send(page, { revision: 1, ...withChecks(architects, { [CREATED]: false }) });
    assert.equal(await check(page, CREATED), 'true', 'a stale state is dropped');
    await assertClean(page);
  });

  test('an unchecked parent dims what is inside, which keeps its check', async () => {
    const page = await openPage(withChecks(architects, { [ORDERS]: false }));
    await open(page, ORDERS, `${ORDERS}#events`);
    assert.equal(await check(page, ORDERS), 'false');
    assert.deepEqual(await page.evaluate(`[${row(CREATED)}.dataset.hidden, ${row(CREATED)}.getAttribute('aria-checked')]`), ['true', 'true']);
    assert.match(await page.evaluate(`${row(CREATED)}.getAttribute('aria-label')`), /not shown, because something above it is not checked/);
    await assertClean(page);
  });

  test('the whole outline works with the keyboard', async () => {
    const page = await openPage(architects);
    await page.evaluate(`${row('useCases')}.focus()`);
    await press(page, 'ArrowDown');
    assert.equal(await focusedId(page), PLACE_ORDER);
    await press(page, 'ArrowLeft');
    assert.equal(await focusedId(page), 'useCases');
    await press(page, 'ArrowLeft');
    assert.equal(await page.evaluate(`${row('useCases')}.getAttribute('aria-expanded')`), 'false');
    await press(page, 'ArrowRight');
    await press(page, 'ArrowRight');
    assert.equal(await focusedId(page), PLACE_ORDER);
    await press(page, ' ');
    assert.deepEqual((await last(page, 'check')).payload, { id: PLACE_ORDER, checked: false });
    await send(page, { revision: 2, ...withChecks(architects, { [PLACE_ORDER]: false }) });
    await press(page, 'Enter');
    assert.equal(await page.evaluate(`${row(PLACE_ORDER)}.getAttribute('aria-selected')`), 'true');
    await press(page, 'ArrowDown', { alt: true });
    const { items } = (await last(page, 'order')).payload;
    assert.equal(items.find((item) => item.id === 'useCases').items[1].id, PLACE_ORDER);
    assert.equal(items.length, 6, 'the whole tree');
    assert.equal(await focusedId(page), PLACE_ORDER, 'the focus goes with it');
    assert.match(await page.evaluate(`document.querySelector('.dossier-said').textContent`), /Place an order: 2 of 2/);
    const orders = (await sent(page, 'order')).length;
    await press(page, 'ArrowDown', { alt: true });
    assert.equal((await sent(page, 'order')).length, orders, 'the last one goes no further');
    await press(page, 'End');
    assert.equal((await focusedId(page)).split('.').at(-1), 'Product');
    await press(page, 'Home');
    await press(page, 'b');
    assert.equal(await focusedId(page), 'flows', 'the letters of a title go to it: Business flows');
    await assertClean(page);
  });

  test('dragging reorders among siblings only, and Escape leaves it as it was', async () => {
    const page = await openPage(architects);
    const before = await order(page, 'blueprints');
    const grip = `${row(before[0])}.querySelector('.dossier-grip')`;
    await page.evaluate(`${row(before[0])}.scrollIntoView({ block: 'center' })`);
    const from = await center(page, grip);
    const third = await center(page, row(before[2]));
    await mouse(page, 'mousePressed', from);
    await mouse(page, 'mouseMoved', { x: from.x, y: third.bottom - 2 });
    await page.evaluate(FRAME);
    assert.equal(await page.evaluate(`${row(before[2])}.dataset.drop`), 'after');
    await press(page, 'Escape');
    await mouse(page, 'mouseReleased', { x: from.x, y: third.bottom - 2 });
    assert.equal((await sent(page, 'order')).length, 0);
    assert.deepEqual(await order(page, 'blueprints'), before);

    await mouse(page, 'mousePressed', from);
    await mouse(page, 'mouseMoved', { x: from.x, y: third.bottom - 2 });
    await mouse(page, 'mouseReleased', { x: from.x, y: third.bottom - 2 });
    await page.evaluate(FRAME);
    const moved = [before[1], before[2], before[0], ...before.slice(3)];
    assert.deepEqual(await order(page, 'blueprints'), moved);
    assert.deepEqual((await last(page, 'order')).payload.items.find((item) => item.id === 'blueprints').items.map((item) => item.id), moved);

    // Far above its siblings: the first of them, not another part.
    const again = await center(page, `${row(before[4])}.querySelector('.dossier-grip')`);
    await mouse(page, 'mousePressed', again);
    await mouse(page, 'mouseMoved', { x: again.x, y: (await center(page, row('useCases'))).y });
    await mouse(page, 'mouseReleased', { x: again.x, y: (await center(page, row('useCases'))).y });
    await page.evaluate(FRAME);
    assert.equal((await order(page, 'blueprints'))[0], before[4]);
    assert.deepEqual(await order(page, ''), ['useCases', 'flows', 'blueprints', 'adrs', 'glossary', 'lifecycles']);
    await assertClean(page);
  });

  test('a use case marks what it uses in the other parts, until it is cleared', async () => {
    const page = await openPage(architects);
    await open(page, ORDERS, `${ORDERS}#commands`);
    await click(page, `${row(PLACE_ORDER)}.querySelector('.dossier-title')`);
    const used = (id) => page.evaluate(`${row(id)}.dataset.used`);
    assert.equal(await used(`${ORDERS}#commands.OrdersCheckoutService.startOrderCheckout`), 'here');
    assert.equal(await used(`${ORDERS}#commands.OrdersCheckoutService.getOrder`), undefined);
    assert.equal(await used(`${ORDERS}#events`), 'inside');
    await click(page, `${row(`${ORDERS}#commands.OrdersCheckoutService.confirmOrder`)}.querySelector('.dossier-title')`);
    assert.equal(await used(ORDERS), 'here', 'it stays while one looks around');
    await click(page, `document.querySelector('.dossier-used-note button')`);
    assert.equal(await used(ORDERS), undefined);
    await assertClean(page);
  });

  test('the filter finds an element that is closed, and the preset, the files and Full blueprint ask the host', async () => {
    const page = await openPage({ ...changed, selection: { ...changed.selection, files: ['../added.zdl', 'arcadia-editions-architecture/business-flows/place-order-flow.zfl'] } });
    await click(page, `document.querySelector('.dossier-filter input')`);
    await page.send('Input.insertText', { text: 'orderconf' });
    await page.evaluate(FRAME);
    const titles = await page.evaluate(`[...document.querySelectorAll('.dossier-title mark')].map((mark) => mark.closest('.dossier-title').textContent)`);
    assert.ok(titles.includes('OrderConfirmed'), String(titles));
    assert.ok((await page.evaluate(`document.querySelector('.dossier-filter [role=status]').textContent`)).includes(`${titles.length} matches`));
    await press(page, 'Escape');
    await click(page, `document.querySelector('.dossier-filter button')`);
    assert.ok(await page.evaluate(`[...document.querySelectorAll('.dossier-tag--new')].length >= 3`));
    await click(page, `document.querySelector('.dossier-filter button')`);

    await click(page, `${row(ORDERS)}.querySelector('.dossier-full')`);
    assert.deepEqual((await last(page, 'full')).payload, { id: ORDERS, full: true });
    assert.equal(await page.evaluate(`${row(ORDERS)}.querySelector('.dossier-full').dataset.on`), 'true');
    await click(page, `${row(ORDERS)}.querySelector('.dossier-title')`);
    await click(page, `document.querySelector('.dossier-selected input[type=checkbox]')`);
    assert.deepEqual((await last(page, 'full')).payload, { id: ORDERS, full: false });

    await page.evaluate(`(() => { const select = document.querySelector('.dossier-header select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, 'stakeholders'); select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.deepEqual((await last(page, 'preset')).payload, { preset: 'stakeholders' });

    await page.evaluate(`[...document.querySelectorAll('.dossier-panel')].at(-1).open = true`);
    const button = (text) => `[...document.querySelectorAll('button')].find((one) => one.textContent === ${JSON.stringify(text)} || one.getAttribute('aria-label') === ${JSON.stringify(text)})`;
    await click(page, button('Remove added.zdl'));
    assert.deepEqual((await last(page, 'removeFile')).payload, { path: '../added.zdl' });
    assert.equal(await page.evaluate(`document.querySelectorAll('.dossier-remove').length`), 2, 'the ones found by convention cannot be removed');
    await click(page, button('Add files…'));
    assert.deepEqual(await last(page, 'addFiles'), { type: 'addFiles' });
    await click(page, button('place-order-flow.zfl'));
    assert.deepEqual((await last(page, 'openSource')).payload, { path: 'arcadia-editions-architecture/business-flows/place-order-flow.zfl' });
    await assertClean(page);
  });

  test('what is missing and the problems are shown, and each problem goes to its element or its file (dos-r18)', async () => {
    const page = await openPage(changed);
    const gone = changed.outline.parts.flatMap((part) => part.children ?? []).find((node) => node.kind === 'MISSING');
    assert.match(await page.evaluate(`${row(gone.id)}.getAttribute('aria-label')`), /Missing element, not found in the models/);
    const problems = `[...document.querySelectorAll('.dossier-problems li')]`;
    assert.equal(await page.evaluate(`${problems}.length`), changed.document.problems.length);
    await click(page, `${problems}.find((one) => one.textContent.includes('no longer exists')).querySelector('button')`);
    await pause(100);
    assert.equal(await page.evaluate(`document.querySelector('[role=treeitem][aria-selected=true]').dataset.kind`), 'MISSING');
    await click(page, `${problems}.find((one) => one.textContent.includes('place-order-flow.zfl')).querySelector('button')`);
    assert.match((await last(page, 'openSource')).payload.path, /place-order-flow\.zfl$/);
    await assertClean(page);
  });

  const FOCUS = `(document.activeElement === document.body ? 'BODY' : document.activeElement.dataset.id ?? document.activeElement.textContent)`;
  const bySelected = (text) => `[...document.querySelectorAll('.dossier-selected button')].find((one) => one.textContent === ${JSON.stringify(text)})`;
  const choosePreset = (page, value) => page.evaluate(`(() => { const select = document.querySelector('.dossier-header select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, '${value}'); select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const checksOf = (items, found = {}) => { for (const item of items) { found[item.id] = item.checked; checksOf(item.items ?? [], found); } return found; };

  test('an order waits for the answer to what was done before, and says the checks of that answer (dos-r25)', async () => {
    const page = await openPage(architects);
    await choosePreset(page, 'stakeholders');
    await page.evaluate(`${row('useCases')}.focus()`);
    await press(page, 'ArrowDown', { alt: true });
    assert.equal((await order(page, ''))[1], 'useCases', 'shown at once');
    await send(page, { revision: 1, busy: true });
    assert.deepEqual(await sent(page, 'order'), []);
    await send(page, { revision: 2, ...stakeholders });
    const [message, ...more] = await sent(page, 'order');
    assert.deepEqual(more, []);
    assert.equal(message.payload.ordered, true);
    assert.deepEqual(message.payload.items.slice(0, 3).map((item) => item.id), ['glossary', 'flows', 'useCases'], 'after the flows, where it was put, in the order of the other preset');
    assert.deepEqual(checksOf(message.payload.items), checksOf(stakeholders.selection.items));

    await send(page, { revision: 3, ...architects });
    await page.evaluate(`${row(PLACE_ORDER)}.focus()`);
    await press(page, ' ');
    await press(page, 'ArrowDown', { alt: true });
    assert.equal((await sent(page, 'order')).length, 1);
    const without = withChecks(architects, { [PLACE_ORDER]: false, [ORDERS]: false });
    await send(page, { revision: 4, ...without });
    const { items, ordered } = (await last(page, 'order')).payload;
    assert.equal(ordered, undefined);
    assert.deepEqual([checksOf(items)[PLACE_ORDER], checksOf(items)[ORDERS]], [false, false]);
    assert.equal(items.find((item) => item.id === 'useCases').items[1].id, PLACE_ORDER);
    await assertClean(page);
  });

  const withBlueprints = (change) => ({ ...architects, outline: { ...architects.outline, parts: architects.outline.parts.map((part) => (part.id === 'blueprints' ? { ...part, children: change(part.children) } : part)) } });

  test('a state that comes while a row is dragged changes where it is, not what is dropped', async () => {
    const page = await openPage(architects);
    const before = await order(page, 'blueprints');
    const from = await center(page, `${row(before[1])}.querySelector('.dossier-grip')`);
    await mouse(page, 'mousePressed', from);
    await mouse(page, 'mouseMoved', { x: from.x, y: from.y + 3 });
    const fresh = [1, 2].map((number) => ({ id: `new${number}.zdl`, kind: 'BLUEPRINT', title: `New ${number}`, checked: false, new: true }));
    await send(page, { revision: 2, ...withBlueprints((children) => [...fresh, ...children]) });
    const target = await center(page, row(before[3]));
    await mouse(page, 'mouseMoved', { x: from.x, y: target.bottom - 3 });
    await page.evaluate(FRAME);
    assert.equal(await page.evaluate(`document.querySelector('[data-drop]').dataset.id`), before[3]);
    await mouse(page, 'mouseReleased', { x: from.x, y: target.bottom - 3 });
    await page.evaluate(FRAME);
    assert.deepEqual(await order(page, 'blueprints'), ['new1.zdl', 'new2.zdl', before[0], before[2], before[3], before[1], before[4], before[5]]);
    await send(page, { revision: 3, ...architects });

    // The one that is dragged goes away.
    const again = await center(page, `${row(before[1])}.querySelector('.dossier-grip')`);
    const orders = (await sent(page, 'order')).length;
    await mouse(page, 'mousePressed', again);
    await mouse(page, 'mouseMoved', { x: again.x, y: again.y + 30 });
    await send(page, { revision: 4, ...withBlueprints((children) => children.filter((one) => one.id !== before[1])) });
    assert.equal(await page.evaluate(`document.querySelector('[data-drop], [data-dragged]')`), null);
    await mouse(page, 'mouseMoved', { x: again.x, y: again.y + 80 });
    await mouse(page, 'mouseReleased', { x: again.x, y: again.y + 80 });
    assert.equal((await sent(page, 'order')).length, orders);
    await assertClean(page);
  });

  test('an entity is an element, and one of a newer version says nothing false', async () => {
    const later = { id: 'shop.zdl#queries', kind: 'GROUP', title: 'Queries', checked: true, children: [{ id: 'shop.zdl#queries.S.byName', kind: 'QUERY', title: 'S.byName', checked: true }] };
    const parts = shop.outline.parts.map((part) => (part.id === 'blueprints' ? { ...part, children: part.children.map((one) => ({ ...one, children: [...one.children, later] })) } : part));
    const page = await openPage({ ...shop, outline: { ...shop.outline, parts } });
    await open(page, 'shop.zdl', 'shop.zdl#entities', 'shop.zdl#queries');
    const badge = (id) => page.evaluate(`${row(id)}.querySelector('.dossier-badge')?.textContent`);
    assert.equal(await badge('shop.zdl#entities.Address'), 'EN');
    assert.equal(await page.evaluate(`${row('shop.zdl#entities.Address')}.getAttribute('aria-label')`), 'Address, Entity');
    await click(page, `${row('shop.zdl#entities.Note')}.querySelector('.dossier-title')`);
    assert.equal((await reading(page)).heading, 'Entity Note');
    assert.match(await page.evaluate(`document.querySelector('.dossier-selected').textContent`), /Note Entity.*In the document\./);
    assert.equal(await badge('shop.zdl#queries.S.byName'), '•');
    assert.equal(await page.evaluate(`${row('shop.zdl#queries.S.byName')}.getAttribute('aria-label')`), 'S.byName, Element');
    await click(page, `${row('shop.zdl#queries.S.byName')}.querySelector('.dossier-title')`);
    assert.match(await page.evaluate(`document.querySelector('.dossier-selected').textContent`), /Checked, without a place of its own in the document\./);
    await assertClean(page);
  });

  test('what changed since a version is marked, filtered and stopped, when the host can compare (dos-r14)', async () => {
    const page = await openPage(shop);
    const buttons = () => page.evaluate(`[...document.querySelectorAll('.dossier-compare button')].map((one) => one.textContent)`);
    assert.deepEqual(await buttons(), [], 'the host does not say that it can');
    await send(page, { revision: 2, canCompare: true });
    assert.deepEqual(await buttons(), ['Compare with…']);
    await click(page, `document.querySelector('.dossier-compare button')`);
    assert.deepEqual(await last(page, 'compare'), { type: 'compare' });

    await send(page, { revision: 3, ...fixture('shop-since'), since: { label: 'v1.0' } });
    assert.deepEqual(await buttons(), ['Changes since v1.0', 'Stop comparing']);
    await open(page, 'shop.zdl', 'shop.zdl#entities', 'shop.zdl#aggregates');
    const label = (id) => page.evaluate(`${row(id)}.getAttribute('aria-label')`);
    assert.equal(await label('shop.zdl#entities.Note'), 'Note, Entity, new since the version it is compared with');
    assert.equal(await label('shop.zdl#aggregates.Order'), 'Order, Aggregate, changed since the version it is compared with');
    assert.equal(await page.evaluate(`${row('shop.zdl#entities.Note')}.querySelector('.dossier-tag').textContent`), 'added');
    await click(page, `${row('shop.zdl#entities.Note')}.querySelector('.dossier-title')`);
    assert.equal((await reading(page)).heading, 'Entity Note');
    await shot(page, 'since');

    await click(page, `[...document.querySelectorAll('.dossier-filter button')].find((one) => /changes$/.test(one.textContent))`);
    const left = await page.evaluate(`[...document.querySelectorAll('[role=treeitem]')].map((one) => one.dataset.id)`);
    assert.ok(left.includes('shop.zdl#entities.Note') && !left.includes('shop.zdl#entities.Address'), String(left));

    await page.evaluate(`document.querySelectorAll('.dossier-compare button')[1].focus()`);
    await press(page, 'Enter');
    assert.deepEqual(await last(page, 'stopComparing'), { type: 'stopComparing' });
    await send(page, { revision: 4, ...shop, since: null });
    assert.deepEqual(await buttons(), ['Compare with…']);
    assert.equal(await page.evaluate(FOCUS), 'Compare with…');
    assert.equal(await page.evaluate(`document.querySelectorAll('.dossier-tag').length`), 0);
    assert.ok(await page.evaluate(`!!${row('shop.zdl#entities.Address')}`), 'nothing is filtered any more');
    await assertClean(page);
  });

  test('the focus of the keyboard is never lost, nor taken', async () => {
    const page = await openPage(architects);
    await click(page, `${row(PLACE_ORDER)}.querySelector('.dossier-title')`);
    await page.evaluate(`${bySelected('Move down')}.focus()`);
    await press(page, 'Enter');
    assert.equal(await page.evaluate(FOCUS), 'Move down', 'at the end');
    assert.equal(await page.evaluate(`${bySelected('Move down')}.getAttribute('aria-disabled')`), 'true');
    await send(page, { revision: 2, ...architects });

    await page.evaluate(`${EXPORT}.focus()`);
    await press(page, 'Enter');
    await page.waitFor(`document.activeElement.value === 'html'`);
    await press(page, 'Escape');
    assert.equal(await page.evaluate(FOCUS), 'Export');
    assert.equal(await page.evaluate(`document.querySelector('.dossier-export-menu')`), null);
    await press(page, 'Enter');
    await page.evaluate(`document.querySelector('.dossier-export-menu [type=submit]').focus()`);
    await press(page, 'Enter');
    await page.waitFor(`${EXPORT}.textContent === 'Cancel'`);
    assert.equal(await page.evaluate(FOCUS), 'Cancel');
    await press(page, 'Enter');
    await page.waitFor(`document.querySelector('.dossier-said').textContent === 'Export cancelled.'`);
    assert.equal(await page.evaluate(FOCUS), 'Export');

    const summary = `[...document.querySelectorAll('.dossier-preview summary')][2]`;
    await page.evaluate(`${summary}.focus()`);
    const name = await page.evaluate(`${summary}.textContent`);
    await send(page, { ...architects, revision: 3, document: { ...architects.document, content: architects.document.content.replace(`<summary>${name}</summary>`, `<summary>${name.replace(/\d+/, '99')}</summary>`) } });
    assert.equal(await page.evaluate(FOCUS), name.replace(/\d+/, '99'));

    // The row, or the element of the buttons, goes away.
    await page.evaluate(`${row(ORDERS)}.focus()`);
    await send(page, { revision: 4, ...withBlueprints((children) => children.filter((one) => one.id !== ORDERS)) });
    assert.match(await page.evaluate(FOCUS), /catalog-inventory/);
    await send(page, { revision: 5, ...architects });
    await click(page, `${row(ORDERS)}.querySelector('.dossier-title')`);
    await page.evaluate(`${bySelected('Leave out')}.focus()`);
    await send(page, { revision: 6, ...withBlueprints((children) => children.filter((one) => one.id !== ORDERS)) });
    assert.notEqual(await page.evaluate(FOCUS), 'BODY');

    await click(page, `document.querySelector('.dossier-header h1')`);
    assert.equal(await page.evaluate(FOCUS), 'BODY');
    await send(page, { revision: 7, ...architects });
    assert.equal(await page.evaluate(FOCUS), 'BODY', 'the user left the outline');
    await assertClean(page);
  });

  test('nothing is exported while the document is not the one of the checks, and an error stays to be read', async () => {
    const page = await openPage();
    await send(page, { revision: 0, busy: true });
    assert.match(await page.evaluate('document.body.textContent'), /Reading the dossier/);
    await send(page, { revision: 1, ...stakeholders });
    await page.waitFor(`document.querySelectorAll('[role=treeitem]').length > 0`);
    await click(page, `${row('glossary')}.querySelector('.dossier-check')`);
    assert.equal(await page.evaluate(`${EXPORT}.getAttribute('aria-disabled')`), 'true');
    await click(page, EXPORT);
    assert.equal(await page.evaluate(`document.querySelector('.dossier-export-menu')`), null);
    await pause(100);
    assert.deepEqual(await sent(page, 'export'), []);
    await send(page, { message: 'The models cannot be read' }, 'error');
    await send(page, { revision: 1, ...stakeholders });
    assert.match(await page.evaluate(`document.querySelector('[role=alert]').textContent`), /cannot be read/);
    await send(page, { revision: 2, ...stakeholders });
    assert.equal(await page.evaluate(`document.querySelector('[role=alert]')`), null);
    await exportAs(page, 'markdown');
    assert.equal((await sent(page, 'export')).length, 1);
    await assertClean(page);
  });

  test('a narrow page shows the outline or the document, with everything in reach', async () => {
    for (const [width, height] of [[320, 640], [480, 480]]) {
      const page = await openPage(changed, { width, height });
      const visible = (selector) => page.evaluate(`document.querySelector('${selector}').checkVisibility({ visibilityProperty: true })`);
      assert.deepEqual([await visible('.dossier-tree'), await visible('.dossier-preview')], [true, false]);
      assert.ok(await page.evaluate(`document.querySelector('.dossier-tree').clientHeight`) >= 6 * 24, 'some rows');
      await click(page, `[...document.querySelectorAll('.dossier-panel summary')].at(-1)`);
      await click(page, `[...document.querySelectorAll('button')].find((one) => one.textContent === 'Add files…')`);
      assert.equal((await sent(page, 'addFiles')).length, 1);
      await click(page, `${row(PLACE_ORDER)}.querySelector('.dossier-title')`);
      await page.evaluate(`${bySelected('Show in the document')}.focus()`);
      await press(page, 'Enter');
      assert.deepEqual([await visible('.dossier-tree'), await visible('.dossier-preview')], [false, true]);
      assert.equal(await page.evaluate(`document.activeElement === document.querySelector('.dossier-preview')`), true, 'the keyboard goes where the user looks');
      assert.equal((await reading(page)).heading, 'Place an order');
      assert.equal(await page.evaluate(`document.documentElement.scrollWidth <= innerWidth && document.querySelector('.dossier-page').scrollWidth <= innerWidth`), true);
      await shot(page, `narrow-document-${width}`);
      await click(page, `document.querySelector('.dossier-views button')`);
      assert.equal(await visible('.dossier-tree'), true);
      await shot(page, `narrow-outline-${width}`);
      await assertClean(page);
      await browser.closePage(page);
    }
  });

  // ---- the preview

  test('choosing an element goes to it, and only the diagrams around are drawn', async () => {
    const page = await openPage(architects);
    assert.equal(page.requests.filter((url) => url.includes('mermaid')).length <= 1, true);
    await open(page, ORDERS, `${ORDERS}#events`, `${ORDERS}#rules`);
    await click(page, `${row(UNAVAILABLE)}.querySelector('.dossier-title')`);
    assert.deepEqual(await reading(page), { heading: 'StockUnavailable', offset: 12 });
    await settled(page);
    assert.deepEqual(await reading(page), { heading: 'StockUnavailable', offset: 12 }, 'what is drawn above does not move it');
    const total = await page.evaluate(`document.querySelectorAll('.dossier-diagram').length`);
    assert.equal(total, architects.document.content.split('```mermaid').length - 1);
    assert.ok(await drawn(page) < total / 2, `${await drawn(page)} of ${total}`);
    await click(page, `${row(`${ORDERS}#rules.Order.cancelledIsFinal`)}.querySelector('.dossier-title')`);
    assert.match(await page.evaluate(`document.querySelector('.dossier-arrived').textContent`), /^cancelledIsFinal/);
    await shot(page, 'preview');
    await assertClean(page);
  });

  test('the source of a diagram is copied as it is, without its fence', async () => {
    const page = await openPage(architects);
    await page.waitFor(`document.querySelector('.dossier-diagram[data-state=drawn]')`);
    await page.evaluate(`Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.__copied = text; } }, configurable: true })`);
    const button = `document.querySelector('.dossier-figure:has(> .dossier-diagram[data-state=drawn]) > .dossier-copy')`;
    assert.equal(await page.evaluate(`${button}.textContent`), 'Copy Mermaid');
    await page.evaluate(`${button}.click()`);
    await page.waitFor(`${button}.textContent === 'Copied'`);
    const copied = await page.evaluate('window.__copied');
    assert.ok(architects.document.content.includes(copied) && !copied.includes('`'.repeat(3)) && /^\S/.test(copied) && copied.includes('\n'), copied);
    await page.waitFor(`${button}.textContent === 'Copy Mermaid'`);
    await assertClean(page);
  });

  test('a new state keeps the line, the selection, the open rows and the open blocks', async () => {
    const page = await openPage(architects);
    await open(page, ORDERS, `${ORDERS}#events`);
    await click(page, `${row(UNAVAILABLE)}.querySelector('.dossier-title')`);
    await settled(page);
    const block = `[...document.querySelectorAll('.dossier-preview details')].find((one) => one.textContent.includes('Fields of StockUnavailable'))`;
    await click(page, `${block}.querySelector('summary')`);
    await page.evaluate(`${PREVIEW}.scrollTop += 30`);
    const before = await reading(page);
    await page.evaluate(`window.__svg = [...document.querySelectorAll('.dossier-preview section')].find((one) => one.querySelector('h5')?.textContent === 'StockUnavailable').querySelector('svg')`);

    const next = withChecks(architects, { [CREATED]: false });
    await send(page, { ...next, revision: 2, document: { ...next.document, content: without(architects.document.content, 'OrderCreated') } });
    await settled(page);
    assert.equal(await page.evaluate(`[...document.querySelectorAll('.dossier-preview h5')].some((one) => one.textContent === 'OrderCreated')`), false);
    await assertReading(page, before, 'a section above is gone');
    assert.equal(await page.evaluate(`${block}.open`), true);
    assert.equal(await page.evaluate('window.__svg.isConnected'), true, 'the diagram is not drawn again');
    assert.equal(await page.evaluate(`${row(UNAVAILABLE)}.getAttribute('aria-selected')`), 'true');
    assert.equal(await check(page, CREATED), 'false');

    // One field more: the section is another one, and the reader does not notice.
    const content = architects.document.content.replace('Fields of StockUnavailable (4)', 'Fields of StockUnavailable (5)');
    await send(page, { ...architects, revision: 3, document: { ...architects.document, content } });
    await settled(page);
    await assertReading(page, before, 'a section above is another one');
    assert.equal(await page.evaluate(`${block}.open`), true, 'the same block, though it says another number');

    // What was being read goes away: the next thing takes its place.
    await send(page, { ...architects, revision: 4, document: { ...architects.document, content: without(architects.document.content, 'StockUnavailable') } });
    assert.equal((await reading(page)).heading, 'OrderConfirmed');
    await assertClean(page);
  });

  test('every internal link of the document arrives, and one that leaves it goes to the host', async () => {
    const content = `${architects.document.content}\n## Dirección de envío\n\n### Dirección de envío\n\n[again](#direccin-de-envo-1) [web](https://example.org/a?b=c) [mail](mailto:a@example.org) [file](../x.md) [upper](#NOWHERE)\n`;
    const page = await openPage({ ...architects, document: { content, problems: [] } });
    const lost = await page.evaluate(`(() => { const anchors = new Set([...document.querySelectorAll('[data-anchor]')].map((one) => one.dataset.anchor)); return [...document.querySelectorAll('.dossier-preview a[href^="#"]')].map((one) => one.getAttribute('href').slice(1)).filter((anchor) => !anchors.has(anchor)); })()`);
    assert.deepEqual(lost, ['NOWHERE']);
    const link = (text) => `[...document.querySelectorAll('.dossier-preview a')].find((one) => one.textContent === ${JSON.stringify(text)})`;
    await click(page, link('again'));
    assert.equal(await page.evaluate('document.activeElement.tagName + document.activeElement.textContent'), 'H3Dirección de envío');
    await click(page, link('web'));
    await click(page, link('mail'));
    assert.deepEqual((await sent(page, 'openLink')).map((message) => message.payload.href), ['https://example.org/a?b=c', 'mailto:a@example.org']);
    await click(page, link('file'));
    assert.deepEqual((await last(page, 'openSource')).payload, { path: '../x.md' });
    assert.equal(await page.evaluate('location.pathname'), '/webview/index.html');
    await assertClean(page);
  });

  test('an event model is drawn under its use case, and everything opens its source (dos-r26, dos-r28)', async () => {
    const page = await openPage(bookings);
    const diagram = (useCase, heading) => `use-cases/${useCase}.md#eventModel:em/citizen.md#${heading}`;
    await open(page, 'use-cases/Book.md', 'use-cases/Look.md');
    assert.equal(await page.evaluate(`${row(diagram('Book', 'book-a-slot'))}.getAttribute('aria-label')`), 'Book a slot, Event model');
    await page.waitFor(`document.querySelectorAll('.dossier-diagram[data-state=drawn]').length >= 2`);
    assert.equal(await page.evaluate(`document.querySelectorAll('.dossier-diagram[data-state=failed]').length`), 0);
    const boxes = await page.evaluate(`[...document.querySelectorAll('.dossier-diagram .em-box')].map((box) => [...box.querySelectorAll('text')].map((one) => one.textContent.replaceAll('\\u00a0', ' ').trim()))`);
    assert.deepEqual(boxes.slice(0, 3), [['NewBooking'], ['bookSlot', 'unitId: String'], ['BookingConfirmed']]);
    await click(page, `${row(diagram('Look', 'book-a-slot'))}.querySelector('.dossier-title')`);
    assert.equal((await reading(page)).heading, 'citizen: Book a slot', 'one that another use case has is there');
    await click(page, `[...document.querySelectorAll('.dossier-selected button')].find((one) => one.textContent === 'Open file')`);
    assert.deepEqual((await last(page, 'openSource')).payload, { path: 'em/citizen.md', fragment: 'book-a-slot' });
    const source = (href) => `document.querySelector('.dossier-preview a[href="${href}"]')`;
    await click(page, source('models/bookings.zdl#L2'));
    assert.deepEqual((await last(page, 'openSource')).payload, { path: 'models/bookings.zdl', fragment: 'L2' });
    await click(page, source('use-cases/Book.md'));
    assert.deepEqual((await last(page, 'openSource')).payload, { path: 'use-cases/Book.md' });
    await shot(page, 'event-model');
    await exportAs(page, 'html');
    await page.waitFor(`window.__sent.some((message) => message.type === 'export')`);
    assert.match((await last(page, 'export')).payload.content, />bookSlot<\/text>/);
    await assertClean(page);
  });

  test('the diagrams are in the tree under their element, and lead to it (dos-r29)', async () => {
    const page = await openPage(architects);
    const inside = (nodes, id) => nodes.find((one) => one.id === id).children;
    const groups = inside(inside(architects.outline.parts, 'blueprints'), ORDERS);
    const [[order], [start]] = ['aggregates', 'commands'].map((group) => inside(groups, `${ORDERS}#${group}`));
    assert.deepEqual([order.kind, order.children.map((one) => one.title)], ['AGGREGATE', ['Class diagram', 'Lifecycle diagram']]);
    assert.deepEqual([start.kind, start.children.map((one) => one.title)], ['COMMAND', ['Class diagram']]);
    await open(page, ORDERS, `${ORDERS}#aggregates`, order.id, `${ORDERS}#commands`, start.id);
    await click(page, `${row(start.children[0].id)}.querySelector('.dossier-title')`);
    await settled(page);
    const folded = `[...document.querySelectorAll('.dossier-preview details')].find((one) => one.querySelector('summary').textContent.startsWith('Diagram of'))`;
    await click(page, `${folded}.querySelector('summary')`);
    await page.waitFor(`${folded}.querySelector('.dossier-diagram[data-state=drawn] svg')`);
    await shot(page, 'command-diagram');
    await send(page, { ...stakeholders, revision: 2 });
    await click(page, `${row('lifecycles')}.querySelector('.dossier-title')`);
    await settled(page);
    assert.equal((await reading(page)).heading, 'Lifecycles');
    await shot(page, 'lifecycles');
    await assertClean(page);
  });

  test('a hostile document runs nothing and asks for nothing', async () => {
    const attack = 'window.__pwned = true';
    const content = ['# Hostile', '', `<script>${attack}</script>`, '', `<img src="http://evil.test/a.png" onerror="${attack}">`, '', `<details ontoggle="${attack}" open>`, '', '<details>', '<summary>Safe</summary>', '',
      `text <svg onload="${attack}">`, '', '</details>', '', `[a](javascript:${attack}) [b](command:workbench.action.quit) [c](file:///c:/x) ![i](http://evil.test/b.png) <http://evil.test/auto>`, '',
      '```mermaid', `%%{init: {"securityLevel": "loose", "htmlLabels": true, "themeCSS": "@import url(http://evil.test/c.css); * { background: url(http://evil.test/d.png) }"}}%%`, 'flowchart TD', `  a["<img src=http://evil.test/e.png onerror='${attack}'>"] --> b`, `  click a "javascript:${attack}"`, '  click b "http://evil.test/f"', '```', '',
      '```mermaid', 'not a diagram <b>at all</b>', '```', '', '## constructor', '', '## __proto__', '', '## forms', '', '[p](#proto) [f](#forms)', ''].join('\n');
    const page = await openPage({ ...architects, title: '<img src=x onerror=1>', document: { content, problems: [{ severity: 'WARNING', kind: 'MODEL', message: '<b>bold</b>' }] } });
    await settled(page);
    await pause(200);
    assert.equal(await page.evaluate('window.__pwned'), undefined);
    const found = await page.evaluate(`(() => { const all = [...${PREVIEW}.querySelectorAll('*')]; return {
      tags: [...new Set(all.map((one) => one.localName))].filter((name) => ['script', 'img', 'image', 'iframe', 'foreignobject', 'use', 'object', 'link'].includes(name.toLowerCase())),
      handlers: all.flatMap((one) => one.getAttributeNames()).filter((name) => name.startsWith('on')),
      links: [...${PREVIEW}.querySelectorAll('a')].map((one) => one.getAttribute('href')),
      css: [...${PREVIEW}.querySelectorAll('style')].map((one) => one.textContent).join('').includes('evil.test'),
      inside: all.some((one) => one.getAttributeNames().some((name) => one.getAttribute(name).includes('url(http'))),
    }; })()`);
    assert.deepEqual(found, { tags: [], handlers: [], links: ['http://evil.test/auto', '#proto', '#forms'], css: false, inside: false });
    const failed = await page.evaluate(`[...document.querySelectorAll('.dossier-diagram[data-state=failed]')].at(-1).textContent`);
    assert.match(failed, /could not be drawn[\s\S]*not a diagram <b>at all<\/b>/);
    assert.equal(await page.evaluate(`document.querySelectorAll('.dossier-preview details').length`), 1);
    await assertClean(page);
  });

  test('a diagram that would ask for a picture is not drawn, neither here nor in the export', async () => {
    const sources = [
      'flowchart TD\n  a@{ img: "http://evil.test/shape.png", label: "x", pos: "t", h: 60, constraint: "on" }\n  a --> b',
      'flowchart TD\n  a --> b\n  style a fill:url("http://evil.test/q\'x.png")',
      'flowchart TD\n  a --> b\n  style a mask-image:url(http://evil.test/mask.png)\n  classDef k cursor:url(http://evil.test/c.png)\n  class b k',
      'sequenceDiagram\n  participant A\n  properties A: {"class":"x","icon":"http://evil.test/ic.png"}\n  A->>A: hi',
      'sequenceDiagram\n  rect url(http://evil.test/rect.png)\n  A->>A: hi\n  end',
      'classDiagram\n  class A\n  style A fill:url(http://evil.test/cs.png)',
      'sequenceDiagram\n  accTitle: {"properties":{"icon":"http://evil.test/title.png"}}\n  participant A\n  details A: chart-title-dossier-diagram-7\n  A->>A: hi',
      'flowchart TD\n  a["see http://example.org/x"] --> b["url(orderId)"]',
      'sequenceDiagram\n  A->>B: Upload image: https://evil.test/x.png\n  B->>A: src(x), url(orderId)',
    ];
    const content = `# T\n\n${sources.map((source, index) => `## ${index}\n\n\`\`\`mermaid\n${source}\n\`\`\`\n`).join('\n')}`;
    const page = await openPage({ ...architects, document: { content, problems: [] } });
    await page.waitFor(`document.querySelectorAll('.dossier-diagram:is([data-state=drawn], [data-state=failed])').length === ${sources.length}`);
    assert.deepEqual([await drawn(page), await page.evaluate(`document.querySelectorAll('.dossier-diagram[data-state=failed]').length`)], [2, 7]);
    await exportAs(page, 'html');
    await page.waitFor(`window.__sent.some((message) => message.type === 'export')`);
    assert.match((await last(page, 'export')).payload.content, /7 of 9 diagrams could not be drawn/);
    await assertClean(page, { warnings: [/is exported as text/] });
  });

  test('a long diagram is drawn, and one that is too long says so and is counted', async () => {
    const chain = (length, words) => `flowchart TD\n${Array.from({ length }, (_, index) => `  n${index}["${'command name '.repeat(words)}"] --> n${index + 1}`).join('\n')}`;
    const fan = `flowchart TD\n${Array.from({ length: 2500 }, (_, index) => `  n${index % 50} --> m${index % 40}`).join('\n')}`;
    const long = chain(450, 9);
    assert.ok(long.length > 50_000);
    const page = await openPage({ ...architects, document: { content: `# T\n\n\`\`\`mermaid\n${long}\n\`\`\`\n\n\`\`\`mermaid\n${chain(450, 90)}\n\`\`\`\n\n\`\`\`mermaid\n${fan}\n\`\`\`\n`, problems: [] } });
    await exportAs(page, 'html');
    await page.waitFor(`window.__sent.some((message) => message.type === 'export')`, { timeout: 60000 });
    const { content } = (await last(page, 'export')).payload;
    assert.match(content, /2 of 3 diagrams could not be drawn/);
    assert.equal(content.match(/<svg/g).length, 1);
    assert.doesNotMatch(content, /Maximum text size/);
    await assertClean(page, { warnings: [/is exported as text/] });
  });

  test('the sanitiser alone, without the Markdown before it, lets nothing through', async () => {
    const pageSource = path.resolve(packageDirectory, '../dossier-page');
    const { build } = await import(pathToFileURL(createRequire(path.join(pageSource, 'package.json')).resolve('vite')).href).then((module) => module.default?.build ? module.default : module);
    const [{ output }] = [await build({ configFile: false, logLevel: 'silent', root: pageSource, build: { write: false, minify: false, lib: { entry: 'src/sanitize.ts', formats: ['iife'], name: 'Sanitize' } } })].flat();
    const page = await openPage();
    await page.evaluate(`${output[0].code}; window.Sanitize = Sanitize; 0`);
    const clean = (html) => page.evaluate(`(() => { const box = document.createElement('div'); box.append(Sanitize.sanitizeDocument(${JSON.stringify(html)})); return box.innerHTML; })()`);
    assert.equal(await clean('<h2 data-anchor="a-b" onclick="x()" id="x" style="color:red">T</h2><script>x()</script><p><a href="javascript:x()">j</a> <a href="#a">i</a> <a href="//evil.test">s</a> <a href="/etc/x">r</a> <a href="command:x">c</a> <a href="c:/x">d</a> <a href="java&#10;script:x()">n</a> <a href="../a%20b.zdl#L4">f</a></p><form><input></form><iframe></iframe><ol start="3"><li>x</li></ol><details open><summary>S</summary></details>'),
      '<h2 data-anchor="a-b">T</h2><p>j <a href="#a">i</a> s r c d n <a href="../a%20b.zdl#L4">f</a></p><ol start="3"><li>x</li></ol><details open=""><summary>S</summary></details>');
    const svg = await page.evaluate(`(() => { const svg = Sanitize.sanitizeSvg(${JSON.stringify(`<svg id="m" onload="x()" aria-labelledby="t u"><title id="t">T</title><style>@import url("http://evil.test/a.css"); #m .a { fill: url(#g) }</style><style>#m .b { fill: url( "http://evil.test/b" ); stroke: #abcdef } .q { fill: url("http://evil.test/q'x).png"); mask: url('//evil.test/"') } .c { marker: url("#g") }</style><defs><linearGradient id="g"></linearGradient></defs><script>x()</script><a href="http://evil.test"><text style="fill:url(//evil.test/c)">in</text></a><image href="http://evil.test/d.png"></image><foreignObject><img src="x"></foreignObject><use href="http://evil.test/e#x"></use><path fill="url(#g)" marker-end="url(#g)" d="M0 0"></path></svg>`)}); Sanitize.uniqueIds(svg, 'D1-'); return svg.outerHTML; })()`);
    assert.doesNotMatch(svg, /evil|script|onload|foreign|<use|<a|import/i);
    assert.match(svg, /^<svg id="D1-m" aria-labelledby="D1-t u">/);
    assert.match(svg, /#D1-m \.b \{ fill: none; stroke: #abcdef \} \.q \{ fill: none; mask: none \} \.c \{ marker: url\(#D1-g\) \}/);
    assert.match(svg, /<path fill="url\(#D1-g\)" marker-end="url\(#D1-g\)" d="M0 0">/);
    await page.closed;
  });

  // ---- the exports

  test('Markdown is exported as it was received', async () => {
    const content = '# A\r\n\r\n<weird> [x](javascript:1)  \r\n';
    const page = await openPage({ ...stakeholders, document: { content, problems: [] } });
    await exportAs(page, 'markdown');
    assert.deepEqual((await last(page, 'export')).payload, { format: 'markdown', content, links: { kind: 'relative' } });
    await assertClean(page);
  });

  test('Export is one menu of the page, with where the links go (dos-r33)', async () => {
    const page = await openPage(stakeholders);
    const choice = (name, value) => `document.querySelector('.dossier-export-menu [name=${name}][value=${value}]')`;
    await click(page, EXPORT);
    assert.deepEqual(await last(page, 'exportMenu'), { type: 'exportMenu' });
    assert.equal(await page.evaluate(choice('links', 'github')), null, 'nothing says that there is a repository');
    await send(page, { github: true, refs: [{ name: 'develop', kind: 'branch' }, { name: 'v1.0', kind: 'tag' }, { kind: 'tag' }] }, 'exportOptions');
    await click(page, choice('links', 'github'));
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.dossier-export-ref option')].map((one) => one.textContent)`), ['develop (branch)', 'v1.0 (tag)', 'Another…']);
    await shot(page, 'export-menu');
    await click(page, choice('format', 'markdown'));
    await click(page, `document.querySelector('.dossier-export-menu [type=submit]')`);
    assert.deepEqual((await last(page, 'export')).payload.links, { kind: 'github', ref: 'develop' });
    assert.equal(await page.evaluate(`document.querySelector('.dossier-export-menu')`), null);

    // It stays as it was chosen, and a name can be typed.
    await click(page, EXPORT);
    await page.evaluate(`(() => { const select = document.querySelector('.dossier-export-ref select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, select.options[2].value); select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.equal(await page.evaluate(`document.querySelector('.dossier-export-menu [type=submit]').getAttribute('aria-disabled')`), 'true');
    await page.evaluate(`document.querySelector('.dossier-export-ref input').focus()`);
    await page.send('Input.insertText', { text: ' feature/a ' });
    await press(page, 'Enter');
    assert.deepEqual((await last(page, 'export')).payload.links, { kind: 'github', ref: 'feature/a' });

    // A click outside leaves it.
    const before = (await sent(page, 'export')).length;
    await click(page, EXPORT);
    await click(page, `document.querySelector('.dossier-header h1')`);
    assert.equal(await page.evaluate(`document.querySelector('.dossier-export-menu')`), null);
    assert.equal((await sent(page, 'export')).length, before);
    await assertClean(page);
  });

  test('HTML is one file with everything drawn, that runs nothing, asks for nothing and prints every block (dos-r19, dos-r20)', async (t) => {
    const page = await openPage(architects, { theme: 'vscode-dark' });
    const started = Date.now();
    await exportAs(page, 'html');
    await page.waitFor(`document.querySelector('.dossier-exports progress')?.value > 2`);
    assert.match(await page.evaluate(`document.querySelector('.dossier-exports').textContent`), /Drawing diagrams, \d+ of 57/);
    await page.waitFor(`window.__sent.some((message) => message.type === 'export')`, { timeout: 60000 });
    const { format, content } = (await last(page, 'export')).payload;
    t.diagnostic(`HTML export of the architects' dossier: ${Date.now() - started} ms, ${Math.round(content.length / 1024)} KB`);
    assert.equal(format, 'html');
    await assertClean(page);
    assert.doesNotMatch(content, /<script|<img|<iframe|\son[a-z]+=|@import|url\((?!#)|\ssrc=/i);

    server.serveExported(content);
    const file = await browser.newPage();
    await file.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });
    await file.send('Emulation.setScriptExecutionDisabled', { value: true });
    await file.goto(`${server.origin}/exported.html`);
    const facts = await file.evaluate(`(() => {
      const ids = [...document.querySelectorAll('[id]')].map((one) => one.id);
      const known = new Set(ids);
      const pointed = [...document.querySelectorAll('svg, svg *')].flatMap((one) => one.getAttributeNames().flatMap((name) => [...one.getAttribute(name).matchAll(/url\\(#([^)]+)\\)/g)].map((match) => match[1])));
      return {
        svgs: document.querySelectorAll('figure svg').length,
        repeated: ids.filter((id, index) => ids.indexOf(id) !== index),
        lost: [...document.querySelectorAll('a[href^="#"]')].map((one) => one.getAttribute('href').slice(1)).filter((id) => !known.has(id)),
        dangling: pointed.filter((id) => !known.has(id)),
        pointed: pointed.length,
        folded: [...document.querySelectorAll('details')].every((one) => !one.open),
        title: document.title,
        background: getComputedStyle(document.body).backgroundColor,
        wide: document.documentElement.scrollWidth > innerWidth,
      };
    })()`);
    assert.ok(facts.pointed > 0);
    delete facts.pointed;
    assert.deepEqual(facts, { svgs: 57, repeated: [], lost: [], dangling: [], folded: true, title: 'Arcadia Editions', background: 'rgb(255, 255, 255)', wide: false });
    assert.deepEqual(file.requests, [`${server.origin}/exported.html`]);
    assert.deepEqual(file.logEntries.map((entry) => entry.text), []);
    await shot(file, 'exported');

    const height = `[...document.querySelectorAll('details')].map((one) => one.querySelector('table, figure').getBoundingClientRect().height)`;
    assert.ok((await file.evaluate(height)).every((value) => value === 0) || await file.evaluate(`!document.querySelector('details table').checkVisibility({ contentVisibilityAuto: true })`), 'folded on the screen');
    await file.send('Emulation.setEmulatedMedia', { media: 'print' });
    assert.ok(await file.evaluate(`[...document.querySelectorAll('details table, details figure')].every((one) => one.checkVisibility() && one.getBoundingClientRect().height > 0)`), 'open on paper');
    // As wide as the paper: the names break at their words, and nothing is cut.
    await file.send('Emulation.setDeviceMetricsOverride', { width: 688, height: 1000, deviceScaleFactor: 1, mobile: false });
    const print = await file.evaluate(`(() => {
      const range = document.createRange();
      const cut = [];
      for (const code of document.querySelectorAll('td code')) for (const text of code.childNodes) {
        if (text.nodeType !== 3 || text.data.length < 2) continue;
        range.selectNodeContents(text);
        if (/^[\\p{L}\\d]+$/u.test(text.data) && new Set([...range.getClientRects()].map((one) => Math.round(one.top))).size > 1) cut.push(text.data);
      }
      return { cut, over: [...document.querySelectorAll('table')].filter((one) => one.getBoundingClientRect().right > innerWidth + 1).length };
    })()`);
    assert.deepEqual(print, { cut: [], over: 0 });
    const { data } = await file.send('Page.printToPDF', { printBackground: true });
    if (process.env.ZENWAVE_SCREENSHOT_DIR) {
      writeFileSync(path.join(process.env.ZENWAVE_SCREENSHOT_DIR, 'exported.html'), content);
      writeFileSync(path.join(process.env.ZENWAVE_SCREENSHOT_DIR, 'exported.pdf'), Buffer.from(data, 'base64'));
    }
  });

  test('an export can be cancelled, and a diagram that cannot be drawn is there as text', async () => {
    const page = await openPage(architects);
    await exportAs(page, 'html');
    await page.waitFor(`document.querySelector('.dossier-exports progress')?.value > 0`);
    await click(page, EXPORT);
    await page.waitFor(`document.querySelector('.dossier-said').textContent === 'Export cancelled.'`);
    await pause(300);
    assert.deepEqual(await sent(page, 'export'), []);

    await send(page, { ...architects, revision: 2, document: { content: '# A\n\n```mermaid\nnot <a> diagram\n```\n\n```mermaid\nsequenceDiagram\n  A->>B: hi\n```\n', problems: [] } });
    await exportAs(page, 'html');
    await page.waitFor(`window.__sent.some((message) => message.type === 'export')`);
    const { content } = (await last(page, 'export')).payload;
    assert.match(content, /1 of 2 diagrams could not be drawn/);
    assert.match(content, /This diagram could not be drawn[\s\S]*not &lt;a&gt; diagram/);
    assert.match(await page.evaluate(`document.querySelector('.dossier-said').textContent`), /1 diagram could not be drawn/);
    await assertClean(page, { warnings: [/is exported as text/] });
  });

  // ---- themes and time

  test('the diagrams follow the theme', async () => {
    const page = await openPage(architects);
    await click(page, `${row('flows')}.querySelector('.dossier-title')`);
    const sequence = `document.querySelector('.dossier-diagram[data-state=drawn] svg')?.querySelector('style')?.textContent`;
    await page.waitFor(sequence);
    await settled(page);
    const light = await page.evaluate(sequence);
    await page.evaluate(`document.body.className = 'vscode-dark'`);
    await page.waitFor(`${sequence} && ${sequence}.replace(/Page\\d+-/g, '') !== ${JSON.stringify(light.replace(/Page\d+-/g, ''))}`);
    assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('.dossier-page')).colorScheme`), 'dark');
    await page.evaluate(`document.body.className = 'vscode-high-contrast vscode-high-contrast-light'`);
    await page.evaluate(FRAME);
    assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('.dossier-page')).colorScheme`), 'light');
    await assertClean(page);
  });

  test('a long document stays fluid', async (t) => {
    const page = await openPage(architects);
    await open(page, ORDERS, `${ORDERS}#events`);
    await settled(page);
    const time = (action) => page.evaluate(`(async () => { const start = performance.now(); ${action}; await new Promise((done) => setTimeout(done)); await ${FRAME}; return Math.round(performance.now() - start); })()`);
    const toggle = await time(`${row(CREATED)}.querySelector('.dossier-check').click()`);
    const next = withChecks(architects, { [CREATED]: false });
    const small = await time(`window.postMessage(${JSON.stringify({ type: 'state', payload: { ...next, revision: 2, document: { content: without(architects.document.content, 'OrderCreated'), problems: [] } } })}, '*')`);
    const whole = await time(`window.postMessage(${JSON.stringify({ type: 'state', payload: { ...stakeholders, revision: 3 } })}, '*')`);
    const everything = await time(`window.postMessage(${JSON.stringify({ type: 'state', payload: { ...fixture('arcadia-everything'), revision: 4 } })}, '*')`);
    t.diagnostic(`check to paint ${toggle} ms; answer to paint ${small} ms (one section of 2454 lines changed), ${whole} ms (another document of 123 lines), ${everything} ms (${fixture('arcadia-everything').document.content.split('\n').length} new lines)`);
    assert.ok(toggle < 400, `${toggle} ms`);
    assert.ok(small < 1000, `${small} ms`);
    await assertClean(page);
  });

  test('an outline of 2,000 open rows answers', async (t) => {
    const group = (at, name, kind) => ({ id: `m${at}.zdl#${name}`, kind: 'GROUP', title: name, checked: true, children: Array.from({ length: 50 }, (_, index) => ({ id: `m${at}.zdl#${name}.S.${name}${index}`, kind, title: `S${at}.${name}${index}`, checked: true, usedBy: [PLACE_ORDER] })) });
    const many = withBlueprints(() => Array.from({ length: 20 }, (_, at) => ({ id: `m${at}.zdl`, kind: 'BLUEPRINT', title: `Context ${at}`, checked: true, children: [group(at, 'commands', 'COMMAND'), group(at, 'events', 'EVENT')] })));
    // Its document is as long: a check in the outline does not lay it out again.
    many.document = { problems: [], content: `# T\n\n## Blueprints\n\n${Array.from({ length: 20 }, (_, at) => `### Context ${at}\n\n${['commands', 'events'].map((name) => `#### ${name}\n\n${Array.from({ length: 50 }, (_, index) => `##### \`${name}${index}\`\n\n- Emits: x\n\n<details>\n<summary>Fields</summary>\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n</details>\n\n`).join('')}`).join('')}`).join('')}` };
    const page = await openPage(many);
    await pause(200);
    await settled(page);
    await page.evaluate(`${row('m0.zdl')}.focus()`);
    await press(page, '*');
    await page.evaluate(`document.querySelectorAll('[data-parent^="m"][data-kind=GROUP] .dossier-twist').forEach((one) => one.click())`);
    await page.evaluate(FRAME);
    const rows = await page.evaluate(`document.querySelectorAll('[role=treeitem]').length`);
    assert.ok(rows > 2000, String(rows));
    const time = (action) => page.evaluate(`(async () => { const start = performance.now(); ${action}; await new Promise((done) => setTimeout(done)); await ${FRAME}; return Math.round(performance.now() - start); })()`);
    const typed = (text) => time(`const input = document.querySelector('.dossier-filter input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '${text}'); input.dispatchEvent(new Event('input', { bubbles: true }))`);
    const toggle = await time(`${row('m3.zdl#events.S.events5')}.querySelector('.dossier-check').click()`);
    const answer = await time(`window.postMessage(${JSON.stringify({ type: 'state', payload: { revision: 2, ...many } })}, '*')`);
    const move = await time(`${row('m3.zdl#events.S.events5')}.click()`);
    const filter = await typed('s');
    await page.waitFor(`document.querySelectorAll('[role=treeitem]').length > 2000`);
    // The keyboard does not wait for the rows that are still to be drawn.
    const goes = async (key, to) => {
      await typed('');
      await page.waitFor(`document.querySelectorAll('[role=treeitem]').length === ${rows}`);
      const arrived = await page.evaluate(`(async () => {
        const input = document.querySelector('.dossier-filter input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'S');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await Promise.resolve();
        document.querySelector('[role=treeitem]').focus();
        const drawn = document.querySelectorAll('[role=treeitem]').length;
        for (const key of ${JSON.stringify(key)}) document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        return drawn;
      })()`);
      assert.ok(arrived < 200, `${arrived} rows when the key is pressed`);
      await page.waitFor(`document.querySelectorAll('[role=treeitem]').length > 2000`);
      await page.evaluate(FRAME);
      assert.equal(await page.evaluate('document.activeElement.dataset.id'), to, key.join());
      assert.equal(await page.evaluate(`(() => { const [row, tree] = [document.activeElement, document.querySelector('.dossier-tree')].map((one) => one.getBoundingClientRect()); return row.top >= tree.top - 1 && row.bottom <= tree.bottom + 1; })()`), true);
    };
    const [first, end] = await page.evaluate(`[...document.querySelectorAll('[role=treeitem]')].map((one) => one.dataset.id).filter((_, index, all) => index === 0 || index === all.length - 1)`);
    await goes(['End'], end);
    await goes(['End', 'Home'], first);
    const cleared = await typed('');
    await page.waitFor(`document.querySelectorAll('[role=treeitem]').length === ${rows}`);
    t.diagnostic(`${rows} rows: check ${toggle} ms, answer ${answer} ms, choose ${move} ms, a letter in the filter ${filter} ms, none ${cleared} ms`);
    assert.ok(toggle < 400, `${toggle} ms`);
    assert.ok(filter < 500, `${filter} ms`);
    await assertClean(page);
  });
});
