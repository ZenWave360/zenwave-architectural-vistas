// Loads the packaged navigation map in a headless Chromium-based browser, as a VS Code webview would (see test/fixtures/README.md). The test
// is the host.
//
// Every scenario fails on an uncaught exception, a content security policy violation or a request out of the local test server. The policy
// allows no inline style. Set ZENWAVE_SCREENSHOT_DIR to also save screenshots there.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// The browser and the server of the tests are the ones of the dossier page.
import { findBrowser, launchBrowser } from '../../dossier-webview/test/support/browser.mjs';
import { startServer } from '../../dossier-webview/test/support/server.mjs';
import { NAVIGATION_WEBVIEW_PROTOCOL, NAVIGATION_WEBVIEW_PROTOCOL_VERSION } from '../index.js';

const packageDirectory = fileURLToPath(new URL('../', import.meta.url));
const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const shop = fixture('shop');
const arcadia = fixture('arcadia');
const clinic = fixture('clinic');

const CART = 'Buyer.Cart';
const ORDERS = 'Buyer.MyOrders';
const PLACE = 'Buyer.Cart/Orders.OrderService.placeOrder';
const CANCEL = 'Buyer.MyOrders/Orders.OrderService.cancelOrder';
const ORDER = 'Buyer.#Orders.OrderService.getOrder';
const NOTE = 'Clerk.Desk/addNote';

const executable = findBrowser();
const requireBrowser = Boolean(process.env.CI) || process.env.ZENWAVE_REQUIRE_BROWSER === 'true';
const skip = executable ? false : 'no Chromium-based browser found; set ZENWAVE_TEST_BROWSER to run the webview browser tests';
if (!executable && requireBrowser) throw new Error('No Chromium-based browser found, and CI requires the webview browser tests. Set ZENWAVE_TEST_BROWSER.');

const FAKE_VSCODE_API = `
  window.__sent = [];
  window.__cspViolations = [];
  document.addEventListener('securitypolicyviolation', (event) => window.__cspViolations.push(event.violatedDirective + ' ' + event.blockedURI));
  if (window.top === window) window.acquireVsCodeApi = () => ({ postMessage: (message) => window.__sent.push(message) });
`;
const FRAME = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))';
const card = (id) => `document.querySelector('.nm-card[data-id="${id}"]')`;
const from = (id, origin, within = '.nm-bar') => `${card(id)}.querySelector('${within} .nm-source[data-origin=${origin}]')`;
const button = (id, text) => `[...${card(id)}.querySelectorAll('button')].find((one) => one.textContent.includes(${JSON.stringify(text)}))`;
const tool = (text) => `[...document.querySelectorAll('.nm-header button')].find((one) => one.textContent.startsWith(${JSON.stringify(text)}))`;

const replaced = (graph, id, change) => ({ ...graph, screens: graph.screens.map((one) => (one.id === id ? change(one) : one)), actions: graph.actions.map((one) => (one.id === id ? change(one) : one)) });
const without = (graph, ...ids) => ({ ...graph, screens: graph.screens.filter(({ id }) => !ids.includes(id)), actions: graph.actions.filter(({ id }) => !ids.includes(id)) });

/** The same map many times over, for three actors. */
function copiesOf(graph, count) {
  const own = (copy) => (key, value) => {
    if (typeof value === 'string' && ['id', 'screen', 'from', 'to'].includes(key)) return `${copy}:${value}`;
    if (key === 'actor') return `Actor${copy % 3}`;
    return key === 'actions' && Array.isArray(value) && typeof value[0] === 'string' ? value.map((one) => `${copy}:${one}`) : value;
  };
  const copies = Array.from({ length: count }, (_, copy) => JSON.parse(JSON.stringify(graph), own(copy)));
  return { ...graph, ...Object.fromEntries(['screens', 'actions', 'edges'].map((key) => [key, copies.flatMap((one) => one[key])])) };
}

describe('the navigation map in a browser', { skip }, () => {
  let server;
  let browser;

  before(async () => {
    server = await startServer(path.join(packageDirectory, 'webview'), { allowsInlineStyles: false });
    browser = await launchBrowser(executable);
  });

  after(async () => {
    await browser?.close();
    await server?.close();
  });

  async function openPage(graph, { theme = 'vscode-light', width = 1400, height = 900, url = '/webview/index.html', calm = true, ...state } = {}) {
    const page = await browser.newPage();
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    // Without the flights of the camera there is nothing to wait for.
    if (calm) await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await page.addInitScript(FAKE_VSCODE_API);
    await page.goto(server.origin + url);
    await page.waitFor(`window.__sent.length > 0`);
    await page.evaluate(`document.body.className = '${theme}'`);
    if (graph) {
      await send(page, { revision: 1, title: 'Shop', graph, ...state });
      await page.waitFor(`document.querySelectorAll('.nm-band').length > 0`);
    }
    return page;
  }

  const send = (page, payload, type = 'state') => page.evaluate(`(async () => { window.postMessage(${JSON.stringify({ type, payload })}, '*'); await new Promise((done) => setTimeout(done)); await ${FRAME}; })()`);
  const sent = (page, type) => page.evaluate(`window.__sent.filter((message) => message.type === ${JSON.stringify(type)})`);
  const inView = (page) => page.evaluate(`document.querySelector('.nm-card[data-current]')?.dataset.id`);
  const crumbs = (page) => page.evaluate(`[...document.querySelectorAll('.nm-crumbs button')].map((one) => one.textContent)`);
  const focused = (page) => page.evaluate(`document.activeElement?.dataset?.id ?? document.activeElement?.textContent`);
  const box = (page, expression) => page.evaluate(`(() => { const { left, top, width, height, right, bottom } = (${expression}).getBoundingClientRect(); return { left, top, width, height, right, bottom }; })()`);
  const zoom = (page) => page.evaluate(`document.querySelector('.nm-world').getBoundingClientRect && new DOMMatrix(getComputedStyle(document.querySelector('.nm-world')).transform).a`);
  const arrows = (page) => page.evaluate(`[...document.querySelectorAll('.nm-arrows path')].map((one) => one.dataset.kind).sort()`);

  const mouse = (page, type, { x, y }, more = {}) => page.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseWheel' ? 'none' : 'left', buttons: type === 'mouseReleased' || type === 'mouseWheel' ? 0 : 1, clickCount: 1, ...more });
  async function click(page, expression) {
    await page.evaluate(`(${expression}).scrollIntoView({ block: 'nearest' })`);
    const { left, top, width, height } = await box(page, expression);
    const at = { x: left + width / 2, y: top + Math.min(height / 2, 30) };
    await mouse(page, 'mousePressed', at);
    await mouse(page, 'mouseReleased', at);
    await page.evaluate(FRAME);
  }

  const KEYS = { ' ': ['Space', 32], Enter: ['Enter', 13], Escape: ['Escape', 27], Home: ['Home', 36], End: ['End', 35], Backspace: ['Backspace', 8], ArrowLeft: ['ArrowLeft', 37], ArrowUp: ['ArrowUp', 38], ArrowRight: ['ArrowRight', 39], ArrowDown: ['ArrowDown', 40], Tab: ['Tab', 9], '+': ['NumpadAdd', 107], 0: ['Digit0', 48] };
  async function press(page, key, { shift = false } = {}) {
    const [code, windowsVirtualKeyCode] = KEYS[key];
    const event = { key, code, windowsVirtualKeyCode, modifiers: shift ? 8 : 0 };
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event, ...(key.length === 1 ? { text: key } : key === 'Enter' ? { text: '\r' } : {}) });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    await page.evaluate(FRAME);
  }

  async function assertClean(page) {
    assert.deepEqual(page.exceptions.map((e) => e.exception?.description ?? e.text), [], 'uncaught exceptions');
    assert.deepEqual(page.cspViolations(), [], 'CSP violations in the log');
    assert.deepEqual(await page.evaluate('window.__cspViolations ?? []'), [], 'CSP violations seen by the page');
    assert.deepEqual(page.failedRequests, [], 'failed requests');
    assert.deepEqual(page.logEntries.map((entry) => entry.text), [], 'the console');
    for (const url of page.requests) assert.ok(server.localOrigins.some((origin) => url.startsWith(origin)) || /^(?:data|about):/.test(url), `request to ${url}`);
  }

  async function shot(page, name) {
    if (!process.env.ZENWAVE_SCREENSHOT_DIR) return;
    const result = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(process.env.ZENWAVE_SCREENSHOT_DIR, `${name}.png`), Buffer.from(result.data, 'base64'));
  }

  /** The cards that are one over another. */
  const overlaps = (page) => page.evaluate(`(() => {
    const all = [...document.querySelectorAll('.nm-card')].map((one) => [one.dataset.id, one.getBoundingClientRect()]);
    return all.flatMap(([a, one], index) => all.slice(index + 1).filter(([, two]) => one.left < two.right && two.left < one.right && one.top < two.bottom && two.top < one.bottom).map(([b]) => a + ' ' + b));
  })()`);

  // ---- the protocol

  test('says ready once with its protocol, takes what comes before the page is there, and ignores what it does not know', async () => {
    const page = await openPage();
    assert.deepEqual(await sent(page, 'ready'), [{ type: 'ready', payload: { protocol: NAVIGATION_WEBVIEW_PROTOCOL, protocolVersion: NAVIGATION_WEBVIEW_PROTOCOL_VERSION } }]);
    assert.match(await page.evaluate('document.body.textContent'), /Reading the event models/);
    await send(page, { message: 'No server' }, 'error');
    assert.match(await page.evaluate(`document.querySelector('[role=alert]').textContent`), /No server/);
    await send(page, 'nonsense', 'whatever');
    await send(page, { graph: shop });
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-card').length`), 0, 'a state without a revision');
    await send(page, { revision: 1, graph: { ...shop, future: { a: 1 }, edges: [...shop.edges, { from: CART, to: ORDERS, kind: 'teleport', names: [] }] }, more: 1 });
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-card').length`), 10);
    assert.equal(await page.evaluate(`document.querySelectorAll('[role=alert]').length`), 0);
    await assertClean(page);

    const early = await browser.newPage();
    await early.addInitScript(`${FAKE_VSCODE_API} window.addEventListener('DOMContentLoaded', () => window.postMessage(${JSON.stringify({ type: 'state', payload: { revision: 1, graph: shop } })}, '*'));`);
    await early.goto(`${server.origin}/webview/index.html`);
    await early.waitFor(`document.querySelectorAll('.nm-card').length > 0`);
    await assertClean(early);
  });

  test('works in a frame, and with a nonce and assets of another origin', async () => {
    const parent = await browser.newPage();
    await parent.goto(`${server.origin}/host/parent.html`);
    await parent.waitFor(`window.__received.some((message) => message.type === 'ready')`);
    await assertClean(await openPage(shop, { url: '/nonce/index.html' }));
  });

  // ---- the map

  test('all the screens are there at once, in the band of their actor, and none over another', async () => {
    for (const graph of [shop, arcadia, clinic]) {
      const page = await openPage(graph);
      assert.equal(await page.evaluate(`document.querySelectorAll('.nm-card').length`), graph.screens.length + graph.actions.length + graph.unused.length);
      assert.deepEqual(await overlaps(page), []);
      const view = await box(page, `document.querySelector('.nm-view-port')`);
      for (const { id } of [...graph.screens, ...graph.actions, ...graph.unused].filter((one) => one.id)) {
        const place = await box(page, card(id));
        assert.ok(place.left >= view.left && place.right <= view.right && place.top >= view.top && place.bottom <= view.bottom, `${id} in the window`);
      }
      await assertClean(page);
    }
    const page = await openPage(shop);
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.nm-band h2')].map((one) => one.textContent)`), ['Buyer', 'Clerk', 'In no journey']);
    await shot(page, 'shop-all');
    // The same map again is in the same place.
    const places = `JSON.stringify([...document.querySelectorAll('.nm-card')].map((one) => [one.style.left, one.style.top]))`;
    assert.equal(await (await openPage(shop)).evaluate(places), await page.evaluate(places));
  });

  test('the buttons of a card walk through, and Back and the breadcrumbs go over it', async () => {
    const page = await openPage(shop);
    await click(page, card(CART));
    assert.equal(await inView(page), CART);
    assert.ok(await zoom(page) > 0.8, 'close enough to read');
    await click(page, button(CART, 'Place order'));
    assert.deepEqual([await inView(page), await crumbs(page)], [PLACE, ['Cart', 'Place order']]);
    await shot(page, 'shop-form');

    // One that leads nowhere is disabled and says so, and one that stays says it too.
    assert.deepEqual(await page.evaluate(`(() => { const one = ${button(PLACE, 'Shop closed')}; return [one.getAttribute('aria-disabled'), one.querySelector('small').textContent]; })()`), ['true', 'to redirect:/closed, on no screen']);
    await click(page, button(PLACE, 'Shop closed'));
    await click(page, button(PLACE, 'Card refused'));
    assert.equal(await inView(page), PLACE);
    assert.match(await page.evaluate(`document.querySelector('.nm-said').textContent`), /Card refused: the person stays/);

    await click(page, button(PLACE, 'Order placed'));
    assert.deepEqual([await inView(page), await crumbs(page)], [ORDERS, ['Cart', 'Place order', 'My orders']]);
    await click(page, button(ORDERS, 'Open one'));
    assert.equal(await inView(page), ORDER);
    await click(page, tool('Back'));
    await click(page, button(ORDERS, 'Go on'));
    assert.equal(await inView(page), 'Buyer.Thanks');
    await click(page, tool('Back'));
    await click(page, button(ORDERS, 'Cancel order'));
    assert.equal(await page.evaluate(`${button(CANCEL, 'Order cancelled')}.querySelector('small').textContent`), 'leads to no screen');
    await click(page, `[...${card(CANCEL)}.querySelectorAll('button')].at(-1)`);
    assert.deepEqual([await inView(page), await crumbs(page)], [ORDERS, ['Cart', 'Place order', 'My orders']], 'cancel goes back');
    await click(page, `document.querySelector('.nm-crumbs button')`);
    assert.deepEqual([await inView(page), await crumbs(page)], [CART, ['Cart']]);
    await click(page, tool('Back'));
    assert.deepEqual([await inView(page), await crumbs(page), await page.evaluate(`${tool('Back')}.getAttribute('aria-disabled')`)], [undefined, [], 'true']);
    await click(page, card(CART));
    await click(page, tool('See all'));
    assert.deepEqual([await inView(page), await crumbs(page)], [undefined, []]);
    await assertClean(page);
  });

  test('the wheel zooms at the pointer, and dragging moves and presses nothing', async () => {
    const page = await openPage(shop);
    const before = await box(page, card(ORDERS));
    const at = { x: Math.round(before.left + 10), y: Math.round(before.top + 10) };
    const share = async () => { const now = await box(page, card(ORDERS)); return [(at.x - now.left) / now.width, (at.y - now.top) / now.height].map((one) => Math.round(one * 100)); };
    const [k, point] = [await zoom(page), await share()];
    await mouse(page, 'mouseWheel', at, { deltaX: 0, deltaY: -600 });
    await page.waitFor(`new DOMMatrix(getComputedStyle(document.querySelector('.nm-world')).transform).a > ${k}`);
    assert.deepEqual(await share(), point, 'the same point under the pointer');

    const start = await box(page, card(ORDERS));
    const [from, to] = [{ x: start.left + 40, y: start.top + 40 }, { x: start.left + 190, y: start.top + 100 }];
    await mouse(page, 'mousePressed', from);
    await mouse(page, 'mouseMoved', { x: from.x + 60, y: from.y + 20 });
    await mouse(page, 'mouseMoved', to);
    await mouse(page, 'mouseReleased', to);
    await page.evaluate(FRAME);
    const end = await box(page, card(ORDERS));
    assert.deepEqual([Math.round(end.left - start.left), Math.round(end.top - start.top), await inView(page)], [150, 60, undefined]);
    await click(page, `document.querySelector('.nm-zoom button:last-child')`);
    assert.ok((await box(page, card(ORDERS))).width > end.width);
    await assertClean(page);
  });

  test('a drag ends where the button is released, also out of the map', async () => {
    const page = await openPage(shop);
    const [view, before] = [await box(page, `document.querySelector('.nm-view-port')`), await box(page, card(CART))];
    const edge = { x: Math.round(view.right) - 2, y: 200 };
    const back = { x: edge.x - 200, y: 300 };
    for (const releases of [true, false]) {
      await mouse(page, 'mousePressed', edge);
      await mouse(page, 'mouseMoved', { x: edge.x + 60, y: 200 });
      // The second time out of the window: nobody says that it was released.
      if (releases) await mouse(page, 'mouseReleased', { x: edge.x + 60, y: 200 });
      await mouse(page, 'mouseMoved', back, { button: 'none', buttons: 0 });
      await mouse(page, 'mouseMoved', { x: back.x - 50, y: 340 }, { button: 'none', buttons: 0 });
      await page.evaluate(FRAME);
      assert.deepEqual(await box(page, card(CART)), before, `released in the page: ${releases}`);
      assert.equal(await page.evaluate(`document.querySelectorAll('[data-drag]').length`), 0);
    }
    await assertClean(page);
  });

  test('a card that gets the focus with the tab key comes into the window', async () => {
    const page = await openPage(shop, { focus: PLACE });
    await mouse(page, 'mousePressed', { x: 20, y: 700 });
    for (const x of [400, 800]) await mouse(page, 'mouseMoved', { x, y: 100 });
    await mouse(page, 'mouseReleased', { x: 800, y: 100 });
    await mouse(page, 'mousePressed', { x: 20, y: 700 });
    await mouse(page, 'mouseMoved', { x: 800, y: 100 });
    await mouse(page, 'mouseReleased', { x: 800, y: 100 });
    const view = await box(page, `document.querySelector('.nm-view-port')`);
    const isIn = (one) => one.top >= view.top && one.left >= view.left && one.right <= view.right && one.top < view.bottom - 40;
    assert.equal(isIn(await box(page, card(PLACE))), false);
    await page.evaluate(`document.querySelector('.nm-toggle').focus()`);
    await press(page, 'Tab');
    assert.equal(await focused(page), PLACE);
    assert.equal(isIn(await box(page, card(PLACE))), true);
    // The one that the camera goes to is left where the camera puts it.
    await press(page, 'Enter');
    const aimed = await box(page, card(PLACE));
    await press(page, 'Tab');
    await press(page, 'Tab', { shift: true });
    assert.deepEqual([await focused(page), await box(page, card(PLACE))], [PLACE, aimed]);
    await assertClean(page);
  });

  test('from afar the names break at their words', async () => {
    const page = await openPage(replaced(replaced({ ...shop, unused: [{ ...shop.unused[0], service: 'MunicipalityCatalogService' }] }, CART, (one) => ({ ...one, title: 'Booking notifications' })), ORDERS, (one) => ({ ...one, title: 'Kommunikationsübersicht' })), { width: 700, height: 420 });
    assert.ok(await zoom(page) < 0.4);
    // The lines a word is on: a word is what is between spaces and capitals.
    const broken = await page.evaluate(`[...document.querySelectorAll('.nm-far')].flatMap((far) => {
      const walker = document.createTreeWalker(far, NodeFilter.SHOW_TEXT); const all = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) for (const { 0: word, index } of node.data.matchAll(/\\S+/g)) {
        const range = document.createRange(); range.setStart(node, index); range.setEnd(node, index + word.length);
        if (new Set([...range.getClientRects()].map((one) => Math.round(one.top))).size > 1) all.push(word);
      }
      return all;
    })`);
    assert.deepEqual(broken, []);
    await assertClean(page);
  });

  test('from afar the names are whole, also in a card with nothing else', async () => {
    const titles = ['Slot template', 'Mark booking no show', 'Activate the slot template of a facility for the next season', 'Note', 'WWW MMM WWW MMM WWW'];
    const named = (all, offset) => all.map((one, index) => ({ ...one, title: titles[(index + offset) % titles.length], views: Array.isArray(one.views) ? [] : one.views, input: [], results: [] }));
    const many = copiesOf(clinic, 5);
    const graph = { ...many, screens: named(many.screens, 0).map((one) => ({ ...one, views: [], isEntry: false })), actions: named(many.actions, 2), edges: [], unused: [{ ...shop.unused[0], service: 'FacilityCatalogMaintenanceService', operations: [] }] };
    for (const [width, height] of [[850, 700], [1600, 950], [480, 800]]) {
      const page = await openPage(graph, { width, height });
      assert.ok(await zoom(page) < 0.5);
      const names = await page.evaluate(`[...document.querySelectorAll('.nm-far')].map((far) => ({ name: far.textContent, size: parseFloat(getComputedStyle(far).fontSize), cut: far.scrollHeight > far.clientHeight || far.scrollWidth > far.clientWidth || far.firstChild.getBoundingClientRect().bottom > far.getBoundingClientRect().bottom }))`);
      assert.deepEqual(names.filter((one) => one.cut), [], `${width}`);
      // One size for the ones that are not too long for it.
      assert.equal(new Set(names.filter(({ name }) => ['Slot template', 'Mark booking no show', 'Note'].includes(name)).map(({ size }) => size)).size, 1);
      assert.deepEqual(await overlaps(page), []);
      await shot(page, `names-${width}`);
      await assertClean(page);
    }
  });

  test('from afar a click on a button goes to its card, and the names can be read', async () => {
    const page = await openPage(shop, { width: 900, height: 420 });
    assert.ok(await zoom(page) < 0.5);
    const name = await page.evaluate(`(() => { const one = ${card(PLACE)}.querySelector('.nm-far'); return [getComputedStyle(one).display, parseFloat(getComputedStyle(one).fontSize)]; })()`);
    assert.ok(name[0] === 'grid' && name[1] * await zoom(page) > 9, `${name}`);
    await click(page, button(CART, 'Place order'));
    assert.equal(await inView(page), CART);
    assert.equal(await page.evaluate(`getComputedStyle(${card(PLACE)}.querySelector('.nm-far')).display`), 'none');
    await assertClean(page);
  });

  test('everything works with the keyboard, and the focus is seen and never lost', async () => {
    const page = await openPage(shop);
    // One card in the order of the tab key.
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-world [tabindex="0"]').length`), 1);
    await page.evaluate(`document.querySelector('.nm-toggle').focus()`);
    await press(page, 'Tab');
    assert.equal(await focused(page), CART);
    assert.notEqual(await page.evaluate(`getComputedStyle(document.activeElement).outlineStyle`), 'none');
    await press(page, 'ArrowRight');
    assert.equal(await focused(page), PLACE);
    await press(page, 'ArrowRight');
    assert.equal(await focused(page), ORDERS);
    assert.equal(await inView(page), undefined, 'the arrows only look');
    await press(page, 'Home');
    await press(page, 'Enter');
    assert.deepEqual([await inView(page), await focused(page)], [CART, CART]);
    // The buttons to its sources: two of the screen, and two of its view.
    for (const origin of ['model', 'zdl', 'model', 'zdl']) {
      await press(page, 'Tab');
      assert.equal(await page.evaluate('document.activeElement.dataset.origin'), origin);
    }
    await press(page, 'Tab');
    assert.match(await focused(page), /Place order/);
    assert.notEqual(await page.evaluate(`getComputedStyle(document.activeElement).outlineStyle`), 'none');
    await press(page, 'Enter');
    assert.deepEqual([await inView(page), await focused(page)], [PLACE, PLACE]);
    for (let tabs = 0; tabs < 3; tabs += 1) await press(page, 'Tab');
    await press(page, ' ');
    assert.deepEqual([await inView(page), await focused(page)], [ORDERS, ORDERS]);
    await press(page, 'Backspace');
    assert.deepEqual([await inView(page), await focused(page)], [PLACE, PLACE]);
    const k = await zoom(page);
    await press(page, '+');
    assert.ok(await zoom(page) > k);
    const { left } = await box(page, card(PLACE));
    await press(page, 'ArrowRight', { shift: true });
    assert.equal(Math.round((await box(page, card(PLACE))).left - left), -120);
    await press(page, 'Escape');
    assert.deepEqual([await inView(page), await focused(page)], [undefined, PLACE]);
    // A card that the arrows go to is brought to the window.
    await press(page, 'Enter');
    for (const key of ['End', 'Home', 'ArrowDown']) {
      await press(page, key);
      const [one, view] = [await box(page, 'document.activeElement'), await box(page, `document.querySelector('.nm-view-port')`)];
      assert.ok(one.top < view.bottom && one.bottom > view.top && one.left < view.right && one.right > view.left, key);
    }
    // The card with the focus vanishes.
    await page.evaluate(`${card(NOTE)}.focus()`);
    await send(page, { revision: 2, graph: without(shop, NOTE) });
    assert.notEqual(await page.evaluate('document.activeElement.tagName'), 'BODY');
    await assertClean(page);
  });

  test('the arrows of errors are drawn on request, and always for the card in view', async () => {
    const page = await openPage(shop);
    const usual = ['action', 'action', 'action', 'next', 'open', 'success', 'success'];
    assert.deepEqual(await arrows(page), usual);
    await click(page, `document.querySelector('.nm-check input')`);
    assert.deepEqual(await arrows(page), [...usual, 'failure'].sort());
    await click(page, `document.querySelector('.nm-check input')`);
    await click(page, card(PLACE));
    assert.deepEqual(await arrows(page), [...usual, 'failure'].sort());
    await click(page, tool('See all'));
    await click(page, card('Clerk.Desk'));
    assert.deepEqual(await arrows(page), usual);
    await click(page, tool('See all'));
    // Told apart without their colour: by the dashes, or by the tip.
    const looks = await page.evaluate(`Object.fromEntries([...document.querySelectorAll('.nm-legend svg')].map((one) => [one.dataset.kind, one.querySelector('path').getAttribute('stroke-dasharray') ?? 'solid']))`);
    assert.equal(new Set(['success', 'failure', 'open', 'next'].map((kind) => looks[kind])).size, 4, JSON.stringify(looks));
    await assertClean(page);
  });

  test('a wireframe says what is there: its columns, where each datum comes from, and what is not known', async () => {
    const page = await openPage(shop, { focus: PLACE });
    assert.equal(await inView(page), PLACE);
    const boxes = await page.evaluate(`[...${card(PLACE)}.querySelectorAll('.nm-field')].map((one) => [one.dataset.origin, one.querySelector('.nm-label').textContent, one.querySelector('.nm-box').textContent])`);
    assert.deepEqual(boxes, [
      ['shown', 'Cart id', '✓ from what was shown before'],
      ['typed', 'Card', 'text'],
      ['missing', 'Terms version', '! no screen shows it'],
      ['typed', 'Gift optional', 'yes or no'],
      ['typed', 'Delivery', 'one of HOME, SHOP'],
    ]);
    assert.deepEqual(await page.evaluate(`[...${card(ORDERS)}.querySelectorAll('th')].map((one) => one.textContent)`), ['Status', 'Total', 'Placed on', 'Note']);
    assert.match(await page.evaluate(`${card(NOTE)}.textContent`), /in no ZDL/);
    assert.match(await page.evaluate(`${card('Buyer.Thanks')}.textContent`), /No view goes to this screen/);
    assert.match(await page.evaluate(`${card(CANCEL)}.textContent`), /Only if OPEN or PAID/);
    assert.deepEqual(await page.evaluate(`[${card(ORDER)}, ${card('Clerk.?Orders.OrderService.listOrders')}].map((one) => one.querySelector('.nm-note').textContent)`), [' · only in the ZDL', ' · without a name']);
    assert.match(await page.evaluate(`${card('Orders.StockService')}.textContent`), /Shows Stock.*Does Count stock/);
    await assertClean(page);
  });

  // ---- the panel

  test('a finding goes to its card, and its source is another button', async () => {
    const page = await openPage(shop);
    const panel = `document.querySelector('.nm-panel')`;
    assert.deepEqual(await page.evaluate(`[...${panel}.querySelectorAll('.nm-findings')].map((one) => [one.dataset.severity, one.querySelector('h3').textContent, one.querySelectorAll('li').length])`), [['error', 'Not read 1', 1], ['warning', 'Warnings 2', 2], ['info', 'Information 2', 2]]);
    assert.match(await page.evaluate(`${panel}.textContent`), /Sketches take no part: idea\.md/);
    const source = (text) => `[...${panel}.querySelectorAll('.nm-place')].find((one) => one.textContent === '${text}')`;
    await click(page, source('broken.md:1'));
    await click(page, source('buy.md:44'));
    assert.deepEqual((await sent(page, 'openSource')).map((message) => message.payload), [{ file: 'models/broken.md', line: 1, column: 1 }, { file: 'models/buy.md', line: 44, column: 5 }]);
    assert.equal(await inView(page), undefined);
    const finding = (text) => `[...${panel}.querySelectorAll('button.nm-finding')].find((one) => one.textContent.includes('${text}'))`;
    await click(page, finding('countStock'));
    assert.equal(await inView(page), 'Orders.StockService');
    await click(page, tool('See all'));
    await click(page, finding('placeOrder'));
    assert.deepEqual([await inView(page), await focused(page)], [PLACE, PLACE]);
    // The panel is of the card in view.
    assert.match(await page.evaluate(`${panel}.textContent`), /Form on Cart, Buyer.*Asks the bank first.*Comes from.*Leads to.*My orders after: Order placed.*Cart after the error: Out of stock.*Orders\.OrderService\.placeOrder/);
    await click(page, `${from(PLACE, 'model')}`);
    assert.deepEqual((await sent(page, 'openSource')).at(-1).payload, { file: 'models/buy.md', line: 9, column: 5 });
    await click(page, source('orders.zdl:40'));
    assert.deepEqual((await sent(page, 'openSource')).at(-1).payload, { file: 'models/orders.zdl', line: 40, column: 5 });
    // The detail of a list has no place in an event model: that of its view.
    await click(page, tool('See all'));
    await click(page, card(ORDER));
    await click(page, `${from(ORDER, 'zdl')}`);
    assert.deepEqual((await sent(page, 'openSource')).at(-1).payload, { file: 'models/orders.zdl', line: 50, column: 5 });
    await assertClean(page);
  });

  test('the card in view says where it comes from: the event model and the ZDL', async () => {
    const page = await openPage(shop);
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-source').length`), 0, 'only the one in view');
    const height = `${card(CART)}.offsetHeight`;
    const before = await page.evaluate(height);
    await click(page, card(CART));
    assert.equal(await page.evaluate(height), before);
    const buttons = (id) => page.evaluate(`[...${card(id)}.querySelectorAll('.nm-source')].map((one) => [one.title, one.getAttribute('aria-label'), one.querySelectorAll('svg').length])`);
    assert.deepEqual(await buttons(CART), [
      ['Event model: buy.md:5', 'Open the event model of Cart, buy.md:5', 1],
      ['ZDL: orders.zdl:50', 'Open the ZDL of Cart, orders.zdl:50', 1],
      ['Event model: buy.md:7', 'Open the event model of Cart, buy.md:7', 1],
      ['ZDL: orders.zdl:50', 'Open the ZDL of Cart, orders.zdl:50', 1],
    ]);
    const opened = async () => (await sent(page, 'openSource')).map(({ payload }) => `${payload.file}:${payload.line}`);
    const place = await box(page, card(CART));
    await click(page, from(CART, 'model', '.nm-view'));
    await click(page, from(CART, 'zdl', '.nm-view'));
    assert.deepEqual(await opened(), ['models/buy.md:7', 'models/orders.zdl:50']);
    // It is no handle of the map either.
    const { left, top } = await box(page, from(CART, 'zdl'));
    await mouse(page, 'mousePressed', { x: Math.round(left) + 8, y: Math.round(top) + 8 });
    await mouse(page, 'mouseMoved', { x: Math.round(left) + 90, y: Math.round(top) + 90 });
    await mouse(page, 'mouseReleased', { x: Math.round(left) + 90, y: Math.round(top) + 90 });
    await page.evaluate(FRAME);
    assert.deepEqual([await box(page, card(CART)), await inView(page), await crumbs(page)], [place, CART, ['Cart']]);
    // No place, no button.
    await send(page, { revision: 2, focus: NOTE, graph: replaced(shop, NOTE, (one) => ({ ...one, sources: [], zdl: null })) });
    assert.deepEqual([await inView(page), await buttons(NOTE)], [NOTE, []]);
    await send(page, { revision: 3, focus: ORDER });
    assert.deepEqual((await buttons(ORDER)).map(([title]) => title), ['ZDL: orders.zdl:50', 'Event model: buy.md:7', 'ZDL: orders.zdl:50']);
    await assertClean(page);
  });

  test('several places are a menu, with the mouse and with the keyboard', async () => {
    const page = await openPage(clinic, { focus: 'Owner.Agenda' });
    const trigger = from('Owner.Agenda', 'model');
    const items = () => page.evaluate(`[...document.querySelectorAll('[role=menu] [role=menuitem]')].map((one) => one.textContent)`);
    const opened = async () => (await sent(page, 'openSource')).map(({ payload }) => payload.line);
    assert.deepEqual(await page.evaluate(`[${trigger}.getAttribute('aria-haspopup'), ${trigger}.getAttribute('aria-expanded'), ${trigger}.title]`), ['menu', 'false', 'Event model: visit.em.yaml:4, visit.em.yaml:31, visit.em.yaml:52']);
    const place = await box(page, card('Owner.Agenda'));
    await click(page, trigger);
    assert.deepEqual([await items(), await opened()], [['visit.em.yaml:4', 'visit.em.yaml:31', 'visit.em.yaml:52'], []]);
    await shot(page, 'menu');
    await click(page, `document.querySelectorAll('[role=menuitem]')[1]`);
    assert.deepEqual([await items(), await opened(), await box(page, card('Owner.Agenda'))], [[], [31], place]);
    await click(page, trigger);
    await click(page, trigger);
    assert.deepEqual(await items(), [], 'its button closes it');
    await click(page, trigger);
    await click(page, `document.querySelector('.nm-panel h2')`);
    assert.deepEqual([await items(), await inView(page)], [[], 'Owner.Agenda'], 'a click outside closes it');

    await page.evaluate(`${card('Owner.Agenda')}.focus()`);
    await press(page, 'Tab');
    await press(page, 'Enter');
    assert.equal(await focused(page), 'visit.em.yaml:4');
    for (const [key, line] of [['ArrowDown', 31], ['End', 52], ['ArrowDown', 4], ['ArrowUp', 52], ['Home', 4]]) {
      await press(page, key);
      assert.equal(await focused(page), `visit.em.yaml:${line}`, key);
    }
    assert.notEqual(await page.evaluate(`getComputedStyle(document.activeElement).outlineStyle`), 'none');
    await press(page, 'Escape');
    const onTrigger = () => page.evaluate(`document.activeElement === ${trigger}`);
    assert.deepEqual([await items(), await onTrigger(), await inView(page)], [[], true, 'Owner.Agenda'], 'Escape closes only the menu');
    await press(page, 'Enter');
    await press(page, 'End');
    await press(page, 'Enter');
    assert.deepEqual([await opened(), await items(), await onTrigger()], [[31, 52], [], true]);
    // The card goes away with its menu open.
    await press(page, 'Enter');
    await send(page, { revision: 2, focus: 'Owner.Visit' });
    assert.deepEqual([await items(), await inView(page), await focused(page)], [[], 'Owner.Visit', 'Owner.Visit']);
    // The same place twice is one.
    await send(page, { revision: 3, focus: 'Owner.Agenda/bookVisit' });
    assert.equal(await page.evaluate(`${from('Owner.Agenda/bookVisit', 'model')}.title`), 'Event model: visit.em.yaml:12, visit.em.yaml:40');
    await assertClean(page);
  });

  test('without ZDLs a card has the data that the event model writes, and its lists are tables', async () => {
    const page = await openPage(clinic, { focus: 'Owner.Agenda' });
    const views = await page.evaluate(`[...${card('Owner.Agenda')}.querySelectorAll('.nm-view')].map((view) => ({
      data: [...view.querySelectorAll('dl > div')].map((one) => one.textContent),
      tables: [...view.querySelectorAll('.nm-table')].map((one) => [one.querySelector('h5').textContent, ...[...one.querySelectorAll('th')].map((th) => th.textContent), one.querySelector('.nm-more')?.textContent]),
      says: [...view.querySelectorAll('.nm-empty, .nm-said-by')].map((one) => one.textContent),
    }))`);
    assert.deepEqual(views, [
      { data: ['Total', 'HolidaysLocalDate[]'], tables: [['Visits', 'Starts at', 'Status', 'Pet name', 'Vet name', 'and 1 more']], says: ['data as the event model writes them'] },
      { data: [], tables: [], says: ['Its data are not written.'] },
    ]);
    await shot(page, 'clinic-screen');
    await click(page, button('Owner.Agenda', 'Open one'));
    assert.equal(await inView(page), 'Owner.Visit');
    await send(page, { revision: 2, focus: 'Owner.Agenda/bookVisit' });
    const form = card('Owner.Agenda/bookVisit');
    assert.deepEqual(await page.evaluate(`[...${form}.querySelectorAll('.nm-field')].map((one) => [one.querySelector('.nm-label').textContent, one.querySelector('.nm-box')?.textContent, [...one.querySelectorAll('th')].map((th) => th.textContent)])`), [
      ['Starts at', '✓ from what was shown before', []], ['Reason', 'text', []], ['Pets', null, ['Name', 'Age']], ['Photos optional', 'a list', []],
    ]);
    assert.match(await page.evaluate(`${form}.textContent`), /as the event model writes them/);
    await shot(page, 'clinic-form');
    assert.match(await page.evaluate(`${card('Owner.Visit/cancelVisit')}.textContent`), /Its data are not written/);
    await assertClean(page);
  });

  test('a finding between the event model and the ZDL has both places, and the text that corrects it', async () => {
    const [finding] = shop.findings;
    const zdl = { file: 'models/orders.zdl', line: 40, column: 3 };
    const fix = { title: 'Write the destination in the ZDL', file: zdl.file, edits: [{ line: 40, column: 1, endLine: 40, endColumn: 1, newText: '    @ui(onSuccess: <b>OrderList</b>)\n' }] };
    const page = await openPage({ ...shop, findings: [{ ...finding, zdl, fix }, { ...finding, message: 'same', zdl: { file: finding.file, line: finding.line, column: 1 } }] });
    const rows = await page.evaluate(`[...document.querySelectorAll('.nm-findings[data-severity=warning] li')].map((one) => [[...one.querySelectorAll('.nm-place')].map((place) => [place.textContent, place.getAttribute('aria-label')]), one.querySelector('.nm-fix p')?.textContent, one.querySelector('.nm-fix pre')?.textContent, one.querySelectorAll('.nm-fix :is(button, input, b)').length])`);
    assert.deepEqual(rows, [
      [[['buy.md:9', 'Open the source, Event model, buy.md:9'], ['orders.zdl:40', 'Open the source, ZDL, orders.zdl:40']], fix.title, '    @ui(onSuccess: <b>OrderList</b>)', 0],
      [[['buy.md:9', 'Open the source, buy.md:9']], null, null, 0],
    ]);
    await click(page, `document.querySelectorAll('.nm-both .nm-place')[1]`);
    assert.deepEqual((await sent(page, 'openSource')).map(({ payload }) => payload), [zdl]);
    assert.equal(await inView(page), undefined);
    await shot(page, 'fix');
    await assertClean(page);
  });

  // ---- a new state

  test('a new state keeps the zoom, the card and the trail, also when the card is in another place', async () => {
    const page = await openPage(shop);
    await click(page, card(CART));
    await click(page, button(CART, 'Place order'));
    await click(page, button(PLACE, 'Order placed'));
    await mouse(page, 'mouseWheel', { x: 500, y: 400 }, { deltaX: 0, deltaY: 200 });
    await page.evaluate(FRAME);
    const [k, before] = [await zoom(page), await box(page, card(ORDERS))];
    // Another screen before it, and a form that is not there any more.
    const more = { ...without(shop, PLACE) };
    more.screens = [{ ...shop.screens[4], id: 'Buyer.Welcome', actor: 'Buyer', actorTitle: 'Buyer', actions: [] }, ...more.screens];
    const place = await page.evaluate(`${card(ORDERS)}.style.left`);
    await send(page, { revision: 2, graph: more });
    const now = await box(page, card(ORDERS));
    assert.deepEqual([await inView(page), await crumbs(page), await zoom(page)], [ORDERS, ['Cart', 'My orders'], k]);
    assert.deepEqual([Math.round(now.left), Math.round(now.top)], [Math.round(before.left), Math.round(before.top)], 'where the user was looking');
    assert.equal(await page.evaluate(`${card(ORDERS)}.style.left`), place, 'one card less and one more');
    await send(page, { revision: 3, graph: { ...more, screens: more.screens.slice(1) } });
    assert.notEqual(await page.evaluate(`${card(ORDERS)}.style.left`), place);
    assert.equal(Math.round((await box(page, card(ORDERS))).left), Math.round(before.left));

    await send(page, { revision: 4, graph: without(shop, ORDERS) });
    assert.deepEqual([await inView(page), await crumbs(page)], [CART, ['Cart']], 'the card in view vanished');
    await send(page, { revision: 2, graph: arcadia });
    assert.equal(await inView(page), CART, 'an older state');
    await send(page, { message: 'The server stopped' }, 'error');
    assert.match(await page.evaluate(`document.querySelector('[role=alert]').textContent`), /The server stopped/);
    assert.equal(await inView(page), CART);
    await send(page, { revision: 5, graph: { screens: [] } });
    assert.match(await page.evaluate(`document.querySelector('.nm-columns').textContent`), /There is no screen/);
    await send(page, { revision: 6, graph: shop });
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-card').length`), 10);
    await assertClean(page);
  });

  test('focus goes to its card the first time and when it changes, and does not take the keyboard', async () => {
    const page = await openPage(shop, { focus: ORDERS });
    assert.equal(await inView(page), ORDERS);
    assert.equal(await page.evaluate('document.activeElement.tagName'), 'BODY');
    await click(page, tool('See all'));
    await send(page, { revision: 2, graph: shop, focus: ORDERS });
    assert.equal(await inView(page), undefined);
    await send(page, { revision: 3, graph: shop, focus: PLACE });
    assert.equal(await inView(page), PLACE);
    await assertClean(page);
  });

  test('a focus of the host never takes the keyboard, also after a Back with nothing to go back to', async () => {
    const page = await openPage(shop);
    await page.evaluate(`${card(CART)}.focus()`);
    await press(page, 'Enter');
    await press(page, 'Backspace');
    await press(page, 'Backspace');
    await page.evaluate(`document.querySelector('.nm-check input').focus()`);
    await send(page, { revision: 2, focus: ORDERS });
    assert.deepEqual([await inView(page), await page.evaluate('document.activeElement.type')], [ORDERS, 'checkbox']);
    await assertClean(page);
  });

  test('a button says the aggregate, and a result whether its screen shows the answer or loads its data', async () => {
    const page = await openPage(replaced(shop, PLACE, (one) => ({
      ...one, aggregate: 'Order', states: ['OPEN', 'PAID'],
      results: [['response', 'Order'], ['redirect', 'my orders'], [null, 'Order placed']].map(([arrival, title]) => ({ kind: 'view', name: title, title, to: ORDERS, staysOnForm: false, arrival })),
    })));
    const from = shop.actions.find((one) => one.id === PLACE).screen;
    const small = await page.evaluate(`[...${card(from)}.querySelectorAll('.nm-buttons small')].map((one) => one.textContent)`);
    assert.ok(small.includes('Order, if OPEN or PAID'), small.join(' | '));
    assert.match(await page.evaluate(`${card(PLACE)}.querySelector('.nm-note').textContent`), / · Order$/);
    const results = await page.evaluate(`[...${card(PLACE)}.querySelectorAll('.nm-buttons button')].slice(0, 3).map((one) => [one.dataset.kind, one.querySelector('.nm-mark').textContent, one.querySelector('small').textContent.replace(/^→ [^,]*/, ''), one.title.split(':')[0]])`);
    assert.deepEqual(results, [['success', '✓', ', shows the answer', 'The command returns what the screen shows'], ['success', '✓', ', loads its data', 'A redirect'], ['success', '✓', '', '']]);
    await assertClean(page);
  });

  test('values that are names of an object are not known values, and a map that cannot be drawn does not end the page', async () => {
    const odd = replaced(shop, CART, (one) => ({ ...one, origin: '__proto__' }));
    const page = await openPage(replaced(replaced(odd, ORDERS, (one) => ({ ...one, origin: 'constructor' })), PLACE, (one) => ({ ...one, results: one.results.map((result, index) => (index === 0 ? { ...result, kind: 'timeout' } : result)) })), { focus: ORDERS });
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-card').length`), 10);
    assert.deepEqual(await page.evaluate(`[${card(CART)}, ${card(ORDERS)}].map((one) => one.getAttribute('aria-label'))`), ['Screen: Cart', 'Screen: My orders']);
    assert.match(await page.evaluate(`document.querySelector('.nm-panel').textContent`), /^My ordersScreen, Buyer(?!function)/);
    // A result of a kind that is not known is not a success.
    const [first, second] = await page.evaluate(`[...${card(PLACE)}.querySelectorAll('.nm-buttons button')].slice(0, 2).map((one) => [one.dataset.kind, one.querySelector('.nm-mark')?.textContent])`);
    assert.deepEqual([first, second], [['other', null], ['failure', '✕']]);
    await assertClean(page);

    await page.evaluate(`window.__flatMap = Array.prototype.flatMap; Array.prototype.flatMap = () => { throw new Error('broken') }`);
    await send(page, { revision: 2, graph: { ...shop } });
    await page.evaluate(`Array.prototype.flatMap = window.__flatMap`);
    assert.match(await page.evaluate(`document.querySelector('[role=alert]').textContent`), /could not be drawn.*broken/);
    await send(page, { revision: 3, graph: { ...shop } });
    assert.deepEqual([await page.evaluate(`document.querySelectorAll('.nm-card').length`), await inView(page), await page.evaluate(`document.querySelectorAll('[role=alert]').length`)], [10, ORDERS, 0]);
    assert.deepEqual(page.exceptions, []);
  });

  // ---- text, size, themes

  test('hostile and long texts are texts, inside their card', async () => {
    const evil = '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script>';
    const long = 'ReallyLongNameOfSomethingThatNobodyWouldWriteButAGenerator'.repeat(3);
    const change = (value, key) => (Array.isArray(value) ? value.map((one) => change(one, key)) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([name, one]) => [name, change(one, name)])) : typeof value === 'string' && ['title', 'description', 'actorTitle', 'message', 'type', 'service', 'page'].includes(key) ? `${evil} ${long}` : value);
    const page = await openPage({ ...change(shop), actions: change(shop.actions).map((one) => ({ ...one, states: [evil, long] })) }, { title: evil + long, focus: PLACE });
    assert.equal(await page.evaluate(`document.querySelectorAll('img, #root script').length`), 0);
    assert.equal(await page.evaluate('window.pwned'), undefined);
    assert.match(await page.evaluate(`${card(PLACE)}.querySelector('h3').textContent`), /^<img src=x/);
    assert.deepEqual(await overlaps(page), []);
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.nm-card, .nm-panel')].filter((one) => one.scrollWidth > one.clientWidth + 1).map((one) => one.dataset.id ?? one.className)`), []);
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    await shot(page, 'hostile');
    await assertClean(page);
  });

  test('a narrow page is the map, with the details over it when they are asked for', async () => {
    for (const width of [300, 480]) {
      const page = await openPage(shop, { width, height: 640 });
      const isOpen = () => page.evaluate(`document.querySelector('.nm-panel').checkVisibility()`);
      assert.equal(await isOpen(), false);
      assert.equal((await box(page, `document.querySelector('.nm-view-port')`)).width, width);
      await click(page, card(CART));
      assert.equal((await box(page, card(CART))).width <= width, true);
      await click(page, tool('See all'));
      await click(page, tool('Details'));
      assert.equal(await isOpen(), true);
      await press(page, 'Escape');
      assert.deepEqual([await isOpen(), await focused(page)], [false, 'Details5']);
      await click(page, tool('Details'));
      await click(page, `document.querySelector('.nm-panel [data-severity=warning] button')`);
      assert.deepEqual([await isOpen(), await inView(page), await focused(page)], [false, PLACE, PLACE]);
      assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
      await shot(page, `narrow-${width}`);
      await assertClean(page);
      await browser.closePage(page);
    }
  });

  test('the texts can be read in light, dark and high contrast', async () => {
    const hc = { '--vscode-editor-background': '#000000', '--vscode-foreground': '#ffffff', '--vscode-descriptionForeground': '#ffffff', '--vscode-sideBar-background': '#000000', '--vscode-editorWidget-background': '#0c141f', '--vscode-contrastBorder': '#6fc3df', '--vscode-focusBorder': '#f38518', '--vscode-button-secondaryBackground': '#000000', '--vscode-button-secondaryForeground': '#ffffff', '--vscode-textLink-foreground': '#21a6ff' };
    for (const [theme, colours] of [['vscode-light', {}], ['vscode-dark', {}], ['vscode-high-contrast', hc]]) {
      const page = await openPage(shop, { theme, focus: PLACE });
      await page.evaluate(`Object.entries(${JSON.stringify(colours)}).forEach(([name, value]) => document.documentElement.style.setProperty(name, value))`);
      await page.evaluate(FRAME);
      const poor = await page.evaluate(`(() => {
        const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const layers = (one) => (one ? [...layers(one.parentElement), getComputedStyle(one).backgroundColor] : []);
        const paint = (colours) => { canvas.clearRect(0, 0, 1, 1); for (const colour of colours) { canvas.fillStyle = colour; canvas.fillRect(0, 0, 1, 1); } return [...canvas.getImageData(0, 0, 1, 1).data]; };
        const light = (rgb) => { const [r, g, b] = rgb.map((one) => one / 255).map((one) => (one <= .03928 ? one / 12.92 : ((one + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
        return [...document.querySelectorAll('.nm-page *')].filter((one) => one.checkVisibility() && !one.closest('.nm-far, [aria-disabled]') && [...one.childNodes].some((child) => child.nodeType === 3 && child.data.trim())).flatMap((one) => {
          const back = layers(one);
          const [a, b] = [light(paint(back).slice(0, 3)), light(paint([...back, getComputedStyle(one).color]).slice(0, 3))].sort((x, y) => y - x);
          const ratio = (a + .05) / (b + .05);
          return ratio < 4.5 ? [one.className + ' ' + one.textContent.slice(0, 30) + ' ' + ratio.toFixed(2)] : [];
        });
      })()`);
      assert.deepEqual(poor, [], theme);
      await shot(page, `theme-${theme}`);
      await assertClean(page);
    }
  });

  test('the camera flies, unless the user asked for less motion', async () => {
    const page = await openPage(shop, { calm: false });
    await page.evaluate(`${card(CART)}.click()`);
    assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('.nm-world')).transitionDuration`), '0.45s');
    // The wheel takes it from where it is.
    await mouse(page, 'mouseWheel', { x: 400, y: 400 }, { deltaX: 0, deltaY: -100 });
    await page.waitFor(`!document.querySelector('.nm-flight')`);
    assert.equal(await page.evaluate(`getComputedStyle(${card(PLACE)}.querySelector('.nm-body')).visibility`), 'visible');
    const calm = await openPage(shop);
    await click(calm, card(CART));
    assert.equal(await calm.evaluate(`document.querySelectorAll('.nm-flight').length`), 0);
    await assertClean(page);
  });

  test('a flight over many cards shows their names, and over too many there is none', async () => {
    const world = `document.querySelector('.nm-world')`;
    const flight = (page, action) => page.evaluate(`(async () => { ${action}; await ${FRAME}; return [${world}.classList.contains('nm-flight'), getComputedStyle(document.querySelector('.nm-body')).visibility, ${world}.dataset.far !== undefined]; })()`);
    const landed = (page) => page.waitFor(`!document.querySelector('.nm-flight, .nm-light')`);
    const some = await openPage(copiesOf(shop, 5), { calm: false });
    assert.deepEqual(await flight(some, `${card(`2:${CART}`)}.click()`), [true, 'hidden', true]);
    await landed(some);
    assert.deepEqual(await flight(some, ''), [false, 'visible', false]);
    assert.deepEqual(await flight(some, `${button(`2:${CART}`, 'Place order')}.click()`), [true, 'visible', false], 'from near to near');
    const many = await openPage(copiesOf(shop, 14), { calm: false });
    assert.deepEqual(await flight(many, `${card(`2:${CART}`)}.click()`), [false, 'visible', false]);
    await assertClean(many);
  });

  test('a map of more than a hundred screens answers', async (t) => {
    const many = copiesOf(shop, 24);
    const start = Date.now();
    const page = await openPage(many);
    const load = Date.now() - start;
    assert.ok(many.screens.length > 100);
    const time = (action) => page.evaluate(`(async () => { const start = performance.now(); ${action}; await new Promise((done) => setTimeout(done)); await ${FRAME}; return Math.round(performance.now() - start); })()`);
    const go = await time(`${card(`12:${PLACE}`)}.click()`);
    const errors = await time(`document.querySelector('.nm-check input').click()`);
    const answer = await time(`window.postMessage(${JSON.stringify({ type: 'state', payload: { revision: 2, graph: many } })}, '*')`);
    const drag = await time(`document.querySelector('.nm-view-port').dispatchEvent(new WheelEvent('wheel', { deltaY: 50, clientX: 300, clientY: 300, cancelable: true }))`);
    t.diagnostic(`${many.screens.length} screens, ${many.actions.length} forms: open ${load} ms, go ${go} ms, errors ${errors} ms, answer ${answer} ms, zoom ${drag} ms`);
    assert.deepEqual(await overlaps(page), []);
    assert.equal(await inView(page), `12:${PLACE}`);
    await click(page, tool('See all'));
    await shot(page, 'many');
    assert.ok(go < 800 && answer < 1500, `${go} ${answer}`);
    await assertClean(page);
  });
});
