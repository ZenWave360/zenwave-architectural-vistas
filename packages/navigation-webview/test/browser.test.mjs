// Loads the packaged navigation map in a headless Chromium-based browser, as a VS Code webview would (see test/fixtures/README.md). The test
// is the host.
//
// Every scenario fails on an uncaught exception, a content security policy violation or a request out of the local test server. The policy
// allows no inline style, but for the diagrams. Set ZENWAVE_SCREENSHOT_DIR to also save screenshots there.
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
const lanes = fixture('lanes');
const club = fixture('club');
const failure = fixture('failure');
const library = fixture('library');
const libraryWithoutZdl = fixture('library-em');

const CART = 'Buyer.Cart';
const ORDERS = 'Buyer.MyOrders';
const PLACE = 'Buyer.Cart/Orders.OrderService.placeOrder';
const CANCEL = 'Buyer.MyOrders/Orders.OrderService.cancelOrder';
const ORDER = 'Buyer.#Orders.OrderService.getOrder';
const NOTE = 'Clerk.Desk/addNote';
const DAY = 'Staff.LoansOfTheDay';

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
/** What is in the overlay: the wireframe of one card. */
const SHEET = `document.querySelector('.nm-overlay .nm-sheet')`;
const from = (origin, within = '.nm-bar') => `${SHEET}.querySelector('${within} .nm-source[data-origin=${origin}]')`;
const button = (text) => `[...${SHEET}.querySelectorAll('.nm-body button')].find((one) => one.textContent.includes(${JSON.stringify(text)}))`;
const onCard = (id, text) => `[...${card(id)}.querySelectorAll('button')].find((one) => one.textContent.includes(${JSON.stringify(text)}))`;
/** A way on without a command, by where it goes. */
const link = (text) => `[...${SHEET}.querySelectorAll('.nm-on button')].find((one) => one.textContent === ${JSON.stringify(`→ ${text}`)})`;
const BACK = `document.querySelector('.nm-walk .nm-tool')`;
const CLOSE = `document.querySelector('.nm-close')`;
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
  /** With the policy that a host has to give: Mermaid measures text with styles of its own. */
  let drawing;
  let browser;

  before(async () => {
    server = await startServer(path.join(packageDirectory, 'webview'), { allowsInlineStyles: false });
    drawing = await startServer(path.join(packageDirectory, 'webview'));
    browser = await launchBrowser(executable);
  });

  after(async () => {
    await browser?.close();
    await server?.close();
    await drawing?.close();
  });

  async function openPage(graph, { theme = 'vscode-light', width = 1400, height = 900, url = '/webview/index.html', calm = true, font, open, host = server, ...state } = {}) {
    const page = await browser.newPage();
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    // Without the flights of the camera there is nothing to wait for. Said both ways: the machine has its own setting.
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: calm ? 'reduce' : 'no-preference' }] });
    await page.addInitScript(FAKE_VSCODE_API);
    await page.goto(host.origin + url);
    await page.waitFor(`window.__sent.length > 0`);
    await page.evaluate(`document.body.className = '${theme}'`);
    if (font) await page.evaluate(`document.documentElement.style.setProperty('--vscode-font-family', ${JSON.stringify(font)})`);
    if (graph) {
      await send(page, { revision: 1, title: 'Shop', graph, ...state });
      await page.waitFor(`document.querySelectorAll('.nm-band').length > 0`);
      if (open) await openCard(page, open);
    }
    return page;
  }

  const send = (page, payload, type = 'state') => page.evaluate(`(async () => { window.postMessage(${JSON.stringify({ type, payload })}, '*'); await new Promise((done) => setTimeout(done)); await ${FRAME}; })()`);
  const sent = (page, type) => page.evaluate(`window.__sent.filter((message) => message.type === ${JSON.stringify(type)})`);
  /** As a click does, wherever the card is. */
  const openCard = (page, id) => page.evaluate(`(async () => { ${card(id)}.click(); await ${FRAME}; })()`);
  /** The card in the overlay, if it is open. */
  const opened = (page) => page.evaluate(`document.querySelector('.nm-overlay[open] .nm-sheet')?.dataset.id`);
  const marked = (page) => page.evaluate(`document.querySelector('.nm-card[data-current]')?.dataset.id`);
  const crumbs = (page) => page.evaluate(`[...document.querySelectorAll('.nm-crumbs button')].map((one) => one.textContent)`);
  const focused = (page) => page.evaluate(`document.activeElement?.dataset?.id ?? document.activeElement?.textContent`);
  const box = (page, expression) => page.evaluate(`(() => { const { left, top, width, height, right, bottom } = (${expression}).getBoundingClientRect(); return { left, top, width, height, right, bottom }; })()`);
  const zoom = (page) => page.evaluate(`new DOMMatrix(getComputedStyle(document.querySelector('.nm-world')).transform).a`);
  const camera = (page) => page.evaluate(`document.querySelector('.nm-world').style.transform`);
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
    for (const url of page.requests) assert.ok([server, drawing].flatMap((one) => one.localOrigins).some((origin) => url.startsWith(origin)) || /^(?:data|about):/.test(url), `request to ${url}`);
  }

  async function shot(page, name) {
    if (!process.env.ZENWAVE_SCREENSHOT_DIR) return;
    const result = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(process.env.ZENWAVE_SCREENSHOT_DIR, `${name}.png`), Buffer.from(result.data, 'base64'));
  }

  /** The cards that are one over another. */
  const overlaps = (page) => page.evaluate(`(() => {
    const all = [...document.querySelectorAll('.nm-card, .nm-piece')].map((one) => [one.dataset.id, one.getBoundingClientRect()]);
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

  // ---- the tour

  test('the narration of a Spec Tour is heard or read, as the user chooses', async () => {
    const PAGE = `document.querySelector('.nm-tour')`;
    const on = (text) => `[...${PAGE}.querySelectorAll('button')].find((one) => one.textContent === ${JSON.stringify(text)})`;
    const pressed = (page, text) => page.evaluate(`${on(text)}.getAttribute('aria-pressed')`);
    const title = (page) => page.evaluate(`${PAGE}.querySelector('h2').textContent`);
    const note = (page) => page.evaluate(`${PAGE}.querySelector('.nm-note')?.textContent ?? ''`);
    const slide = (more) => ({ title: 'S', view: 'map', open: false, diagram: false, text: 'Seen.', note: '', signals: [], sources: [], doubts: [], ...more });
    const tour = {
      useCase: 'a.md', title: 'Buy', useCaseText: '', language: 'en', problems: [], files: [], doubts: [{ title: 'Who pays', kind: 'unsaid', text: 'Nobody says it.', sources: [] }],
      stories: [{ mode: 'architect', title: 'Buy', isOutdated: false, slides: [slide({ title: 'The idea', note: 'One. Two. Three.' }), slide({ title: 'The cart', at: CART, note: 'Here.', doubts: [0] }), slide({ title: 'The order', at: `command:Orders.OrderService.placeOrder`, note: 'There.' }), slide({ title: '', view: 'doubts', doubts: [0] })] }],
    };
    // A voice that ends when the test says so: a headless browser has none.
    const withVoices = async (page) => page.evaluate(`{
      const voice = (name, localService = true) => ({ name, voiceURI: name, lang: 'en-US', localService });
      window.__said = [];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: Object.assign(new EventTarget(), {
        getVoices: () => [voice('Cloud', false), voice('Ann'), voice('Bob')], cancel() { window.__now = undefined; },
        speak(speech) { window.__now = speech; window.__said.push([speech.text, speech.voice.name, speech.rate].join(' ')); },
      }) });
      undefined;
    }`);
    const said = (page) => page.evaluate(`window.__said.splice(0)`);
    const ends = async (page) => { await page.evaluate(`window.__now.onend()`); await page.evaluate(FRAME); };
    const choose = async (page, at, value) => { await page.evaluate(`{ const one = ${PAGE}.querySelectorAll('.nm-voice select')[${at}]; one.value = ${JSON.stringify(value)}; one.dispatchEvent(new Event('change', { bubbles: true })); }`); await page.evaluate(FRAME); };

    const page = await openPage(lanes);
    await withVoices(page);
    await send(page, { revision: 1, tour });
    assert.deepEqual([await title(page), await pressed(page, 'Continue'), await pressed(page, 'Voice'), await said(page)], ['The idea', 'true', 'false', []], 'silent and paused');
    assert.deepEqual([await pressed(page, 'Read'), await note(page)], ['true', 'NarrationOne. Two. Three.'], 'without a voice it is read');
    const stops = await page.evaluate(`[...document.querySelectorAll('.nm-stop')].map((one) => one.textContent + ' ' + one.getAttribute('aria-label') + ' ' + Math.round(one.getBoundingClientRect().height))`);
    assert.deepEqual(stops.map((one) => one.replace(/ \d+$/, '')), ['2 Slide 2', '3 Slide 3'], 'the stops of the tour on the whole map');
    assert.ok(stops.every((one) => Number(/\d+$/.exec(one)[0]) >= 14), `they can be read: ${stops.join()}`);
    await shot(page, 'tour-opening');

    await click(page, on('Voice'));
    assert.deepEqual([await said(page), await pressed(page, 'Pause'), await note(page)], [['One. Ann 1'], 'false', ''], 'from its first word, and only heard');
    await ends(page);
    await choose(page, 0, '1.4');
    await choose(page, 1, 'Bob');
    assert.deepEqual(await said(page), ['Two. Ann 1', 'Two. Ann 1.4', 'Two. Bob 1.4'], 'from the sentence that was being read, and no voice of a server');
    assert.deepEqual((await sent(page, 'tourSettings')).map(({ payload }) => payload), [{ rate: 1.4 }, { rate: 1.4, voices: { en: 'Bob' } }]);
    await shot(page, 'tour-voice');
    await click(page, on('Read'));
    assert.deepEqual([await said(page), await note(page)], [[], 'NarrationOne. Two. Three.'], 'to unfold it stops nothing');
    await ends(page);
    await ends(page);
    await page.waitFor(`window.__said.length > 1`);
    assert.deepEqual([await said(page), await title(page), await note(page), await page.evaluate(`document.querySelectorAll('.nm-stop').length`)], [['Three. Bob 1.4', 'Here. Bob 1.4'], 'The cart', 'NarrationHere.', 0]);
    await ends(page);
    await page.waitFor(`window.__said.length > 0`);
    assert.deepEqual([await said(page), await title(page)], [['A doubt here: Who pays Bob 1.4'], 'The cart'], 'only its title');
    await click(page, on('Pause'));
    await click(page, on('Continue'));
    assert.deepEqual(await said(page), ['Here. Bob 1.4'], 'from the beginning');
    await press(page, 'ArrowRight');
    await press(page, 'ArrowRight');
    await ends(page);
    assert.deepEqual(await said(page), ['There. Bob 1.4', 'The story ends here. Bob 1.4', 'One doubt is left to decide. Bob 1.4']);
    await assertClean(page);

    // What was chosen comes back with the next page. One without voices for the language is read.
    const next = await openPage(lanes, { tour: { ...tour, language: 'eo' }, tourSettings: { rate: 1.4, isRead: false } });
    assert.deepEqual([await pressed(next, 'Read'), await note(next)], ['false', '']);
    await click(next, on('Voice'));
    await next.waitFor(`${PAGE}.textContent.includes('There is no local voice for this language')`, 10000);
    assert.equal(await pressed(next, 'Voice'), 'false');
    await assertClean(next);
  });

  test('a Spec Tour takes the map to its cards, waits for who explores, and says where it is', async () => {
    const PAGE = `document.querySelector('.nm-tour')`;
    const on = (text) => `[...document.querySelectorAll('.nm-tour button, .nm-stage button')].find((one) => one.textContent === ${JSON.stringify(text)})`;
    const title = (page) => page.evaluate(`${PAGE}?.querySelector('h2').textContent`);
    const slide = (more) => ({ title: 'S', view: 'map', open: false, diagram: false, text: 'Some **text**.', note: '', signals: [], sources: [], doubts: [], ...more });
    const cited = { path: 'models/orders.zdl', from: 4, to: 5 };
    const tour = {
      useCase: 'docs/use-cases/01.md', title: 'Buy', useCaseText: '---\nid: 1\n---\n# Buy\n\n1. Choose\n2. Pay', language: 'en', problems: [], files: [{ path: 'models/orders.zdl', uri: 'file:///orders.zdl' }],
      doubts: [{ title: 'Who pays?', kind: 'unsaid', text: 'Nobody says it.', looked: 'the brief', foundBy: 'a model', sources: [cited] }],
      stories: [
        { mode: 'stakeholder', title: 'Buy, for all', isOutdated: true, slides: [
          slide({ title: 'All' }), slide({ title: 'The cart', at: CART, doubts: [0], note: 'Look here.' }), slide({ title: 'The form', at: PLACE, open: true, sources: [cited] }),
          slide({ title: 'The rule', view: 'source', sources: [{ ...cited, firstLine: 3, lines: ['a', 'b', '', 'd'] }] }), slide({ title: 'The case', view: 'use-case', highlight: { path: 'docs/use-cases/01.md', from: 7, to: 7, lines: [] } }), slide({ title: '', view: 'doubts', doubts: [0] }),
        ] },
        { mode: 'architect', title: 'Buy, inside', isOutdated: false, slides: [slide({ title: 'The command' })] },
      ],
    };
    const page = await openPage(shop, { tour });
    assert.equal(await title(page), 'All');
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-panel, .nm-toggle').length`), 0, 'in the place of the details');
    assert.match(await page.evaluate(`${PAGE}.textContent`), /1 of 6.*changed since/);
    await press(page, 'ArrowRight');
    assert.deepEqual([await title(page), await marked(page), await opened(page)], ['The cart', CART, undefined]);
    assert.ok(await zoom(page) >= 0.54, 'at a size that is read');
    assert.match(await page.evaluate(`${PAGE}.textContent`), /Look here.*Doubt: not said.*Who pays/);
    await shot(page, 'tour-map');
    await click(page, on('Next'));
    assert.deepEqual([await title(page), await opened(page), await page.evaluate(`${PAGE}.contains(document.activeElement)`)], ['The form', PLACE, true]);
    const [over, panel] = [await box(page, `document.querySelector('.nm-overlay')`), await box(page, PAGE)];
    assert.ok(over.right <= panel.left + 1, 'the form is beside the tour');
    await shot(page, 'tour-form');
    await click(page, on('orders.zdl:4-5'));
    assert.deepEqual((await sent(page, 'openSource')).at(-1).payload, { file: 'file:///orders.zdl', line: 4, column: 1 });
    assert.equal(await page.evaluate(`${on('Continue')}.getAttribute('aria-pressed')`), 'true');
    await press(page, 'ArrowRight');
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.nm-excerpt [data-marked]')].map((one) => one.textContent)`), ['4b', '5 ']);
    assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('.nm-view-port')).visibility`), 'hidden');
    await click(page, on('Next'));
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.nm-use-case > *')].map((one) => one.textContent + (one.dataset.marked ? '!' : ''))`), ['Buy', '1. Choose', '2. Pay!']);
    await click(page, on('Next'));
    assert.equal(await title(page), 'What is left to decide');
    await shot(page, 'tour-doubts');
    await click(page, on('Go to slide 2'));
    assert.deepEqual([await title(page), await marked(page)], ['The cart', CART]);

    // Who touches the map explores, and Continue comes back.
    await openCard(page, ORDERS);
    assert.deepEqual([await opened(page), await title(page), await page.evaluate(`Boolean(${on('Continue')})`)], [ORDERS, 'The cart', true]);
    await click(page, on('Continue'));
    assert.deepEqual([await opened(page), await marked(page)], [undefined, CART]);
    await send(page, { revision: 2, graph: shop, tour: { ...tour, title: 'Again' } });
    assert.equal(await title(page), 'The cart', 'written again, it stays there');
    assert.deepEqual((await sent(page, 'tourSlide')).at(-1).payload, { useCase: tour.useCase, mode: 'stakeholder', slide: 2, title: 'The cart', at: CART });
    await click(page, on('Architect'));
    assert.equal(await title(page), 'The command');
    await click(page, `${PAGE}.querySelector('.nm-close')`);
    assert.deepEqual([await page.evaluate(`document.querySelectorAll('.nm-tour').length`), (await sent(page, 'tourSlide')).at(-1).payload], [0, null]);
    await send(page, { revision: 3, graph: shop });
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-tour').length`), 0, 'closed by the user, it stays closed');
    await assertClean(page);

    const small = await openPage(shop, { tour, width: 600, height: 800 });
    const [map, below] = [await box(small, `document.querySelector('.nm-area')`), await box(small, PAGE)];
    assert.ok(below.top >= map.bottom - 1 && map.height > 150, 'the panel is below the map');
    await shot(small, 'tour-narrow');
    await assertClean(small);
  });

  // ---- the map

  test('all the screens are there at once, in the band of their actor, and none over another', async () => {
    for (const graph of [shop, arcadia, clinic]) {
      const page = await openPage(graph);
      assert.equal(await page.evaluate(`document.querySelectorAll('.nm-card').length`), graph.screens.length + graph.actions.length + graph.unused.length);
      assert.deepEqual(await overlaps(page), []);
      const sizes = await page.evaluate(`[...document.querySelectorAll('.nm-card')].map((one) => [one.offsetWidth, one.offsetHeight].join(' '))`);
      assert.deepEqual([...new Set(sizes)], ['360 392'], 'all of one size, the one of the layout');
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

  test('a card has its title, the drawing and the word of its archetype, and where it leads', async () => {
    const page = await openPage(shop);
    const cards = await page.evaluate(`Object.fromEntries([...document.querySelectorAll('.nm-card')].map((one) => [one.dataset.id, [one.dataset.archetype, one.querySelector('svg').dataset.archetype, one.querySelector('.nm-word').textContent, [...one.querySelectorAll('button')].map((each) => each.textContent + ' | ' + each.title)]]))`);
    assert.deepEqual(cards[CART], ['detail', 'detail', 'Detail', ['Place order | Place order']]);
    assert.deepEqual(cards[ORDERS], ['list', 'list', 'List', ['→Thanks | Go on → Thanks', '→Order | getOrder → Order', 'Cancel order | Cancel order']]);
    assert.deepEqual(cards[PLACE], ['form', 'form', 'Form', ['✓My orders | Order placed → My orders', '✕Cart | Out of stock → Cart']]);
    assert.deepEqual(cards[CANCEL], ['confirmation', 'confirmation', 'Confirmation', []]);
    assert.deepEqual(cards[ORDER], ['detail', 'detail', 'Detailonly in the ZDL', []]);
    assert.deepEqual([cards[NOTE][2], cards['Buyer.Thanks'][2], cards['Orders.StockService'][2], cards['Clerk.?Orders.OrderService.listOrders'][2]], ['Not known', 'Not known', 'Service', 'Listwithout a name']);
    // No wireframe and no field on the map. The drawing is the same for all of a kind.
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-world :is(.nm-view, .nm-field, .nm-source, table, dl)').length`), 0);
    const drawing = (id) => page.evaluate(`${card(id)}.querySelector('svg').innerHTML`);
    assert.equal(await drawing(CART), await drawing(ORDER));
    assert.notEqual(await drawing(CART), await drawing(ORDERS));
    await assertClean(page);

    const several = await openPage(clinic);
    assert.equal(await several.evaluate(`${card('Owner.Agenda')}.querySelector('.nm-word').textContent`), 'Several views');
  });

  test('the buttons that do not fit are one that says how many, and opens the card', async () => {
    const screens = Array.from({ length: 6 }, (_, index) => ({ ...shop.screens[4], id: `Buyer.S${index}`, actor: 'Buyer', actorTitle: 'Buyer', actions: [], title: `Screen ${index}` }));
    const page = await openPage({ ...shop, screens: [...shop.screens, ...screens], edges: [...shop.edges, ...screens.map(({ id }) => ({ from: CART, to: id, kind: 'next', names: [] }))] }, { width: 1800, height: 1300 });
    assert.deepEqual(await page.evaluate(`[...${card(CART)}.querySelectorAll('button')].map((one) => one.textContent)`), ['→Screen 0', '→Screen 1', '→Screen 2', '+4 more']);
    await page.evaluate(`${onCard(CART, '+4 more')}.click()`);
    assert.equal(await opened(page), CART);
    assert.equal(await page.evaluate(`${SHEET}.querySelectorAll('.nm-on button, .nm-command > button').length`), 7);
    await assertClean(page);
  });

  test('a click opens a card over the map, its buttons walk there, and the map does not move', async () => {
    const page = await openPage(shop);
    const place = await camera(page);
    await click(page, card(CART));
    assert.deepEqual([await opened(page), await crumbs(page)], [CART, ['Cart']]);
    await click(page, button('Place order'));
    assert.deepEqual([await opened(page), await crumbs(page)], [PLACE, ['Cart', 'Place order']]);
    await shot(page, 'shop-form');

    // One that leads nowhere is disabled and says so, and one that stays says it too.
    assert.deepEqual(await page.evaluate(`(() => { const one = ${button('ShopClosed')}; return [one.getAttribute('aria-disabled'), one.querySelector('small').textContent]; })()`), ['true', 'to redirect:/closed, on no screen']);
    await click(page, button('ShopClosed'));
    await click(page, button('CardRefused'));
    assert.equal(await opened(page), PLACE);
    assert.match(await page.evaluate(`document.querySelector('.nm-overlay .nm-said').textContent`), /CardRefused: the person stays/);

    await click(page, button('OrderPlaced'));
    assert.deepEqual([await opened(page), await crumbs(page)], [ORDERS, ['Cart', 'Place order', 'My orders']]);
    await click(page, link('Order'));
    assert.equal(await opened(page), ORDER);
    await click(page, BACK);
    await click(page, link('Thanks'));
    assert.equal(await opened(page), 'Buyer.Thanks');
    await click(page, BACK);
    await click(page, button('Cancel order'));
    assert.equal(await page.evaluate(`${button('OrderCancelled')}.querySelector('small').textContent`), 'leads to no screen');
    assert.deepEqual(await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-submit button')].map((one) => one.textContent)`), ['Cancel order', 'Cancel'], 'cancel is beside the command, and the results are below');
    await click(page, `[...${SHEET}.querySelectorAll('.nm-submit button')].at(-1)`);
    assert.deepEqual([await opened(page), await crumbs(page)], [ORDERS, ['Cart', 'Place order', 'My orders']], 'cancel goes back');
    await click(page, `document.querySelector('.nm-crumbs button')`);
    assert.deepEqual([await opened(page), await crumbs(page)], [CART, ['Cart']]);
    await click(page, BACK);
    assert.deepEqual([await opened(page), await marked(page), await focused(page)], [undefined, CART, CART], 'Back on the first one closes it');

    // Another walk, from a button of a card this time.
    await openCard(page, ORDERS);
    assert.deepEqual(await crumbs(page), ['My orders']);
    await click(page, CLOSE);
    assert.equal(await camera(page), place);
    await page.evaluate(`${onCard(CART, 'Place order')}.click()`);
    assert.deepEqual([await opened(page), await crumbs(page), await camera(page)], [PLACE, ['Place order'], place]);
    await click(page, CLOSE);
    await click(page, tool('See all'));
    assert.deepEqual([await opened(page), await marked(page)], [undefined, undefined]);
    await assertClean(page);
  });

  test('the overlay closes with its X, Escape and a click outside, and not with a drag that starts or ends inside', async () => {
    const page = await openPage(shop, { height: 900 });
    const outside = { x: 30, y: 450 };
    const drag = async (one, two) => { await mouse(page, 'mousePressed', one); await mouse(page, 'mouseMoved', two); await mouse(page, 'mouseReleased', two); await page.evaluate(FRAME); };
    for (const close of [() => click(page, CLOSE), () => press(page, 'Escape'), () => drag(outside, outside)]) {
      await openCard(page, PLACE);
      assert.equal(await opened(page), PLACE);
      await close();
      assert.deepEqual([await opened(page), await marked(page), await focused(page)], [undefined, PLACE, PLACE]);
    }
    await openCard(page, PLACE);
    const { left, top } = await box(page, `document.querySelector('.nm-over')`);
    const inside = { x: Math.round(left) + 60, y: Math.round(top) + 150 };
    await drag(inside, outside);
    assert.equal(await opened(page), PLACE);
    await drag(outside, inside);
    assert.equal(await opened(page), PLACE);
    await drag(inside, inside);
    assert.equal(await opened(page), PLACE);
    await assertClean(page);
  });

  test('on closing, the map moves only when the last card is out of sight, and never its zoom', async () => {
    const page = await openPage(shop);
    await page.evaluate(`for (let step = 0; step < 3; step += 1) document.querySelector('.nm-zoom button:last-child').click()`);
    const isSeen = async (id) => { const [one, view] = [await box(page, card(id)), await box(page, `document.querySelector('.nm-view-port')`)]; return one.left >= view.left && one.top >= view.top && one.top < view.bottom - 40 && one.left < view.right - 40; };
    const [k, place] = [await zoom(page), await camera(page)];
    assert.equal(await isSeen(CART), false);
    const seen = await page.evaluate(`(() => { const view = document.querySelector('.nm-view-port').getBoundingClientRect(); return [...document.querySelectorAll('.nm-card')].find((one) => { const box = one.getBoundingClientRect(); return box.left > view.left && box.right < view.right && box.top > view.top && box.bottom < view.bottom; })?.dataset.id; })()`);
    assert.ok(seen, 'one that is seen whole');
    await openCard(page, seen);
    await press(page, 'Escape');
    assert.deepEqual([await marked(page), await camera(page)], [seen, place]);
    await openCard(page, CART);
    assert.equal(await camera(page), place, 'not while it is open');
    await press(page, 'Escape');
    assert.deepEqual([await marked(page), await isSeen(CART), await zoom(page)], [CART, true, k]);
    await assertClean(page);
  });

  test('the overlay is a modal dialog: the focus goes in, stays in, and the map is out of reach', async () => {
    const page = await openPage(shop);
    await page.evaluate(`${card(CART)}.focus()`);
    await press(page, 'Enter');
    assert.deepEqual(await page.evaluate(`(() => { const one = document.querySelector('dialog'); return [one.matches(':modal'), one.getAttribute('aria-modal'), document.getElementById(one.getAttribute('aria-labelledby')).textContent, document.activeElement.textContent]; })()`), [true, 'true', 'Cart', 'Cart']);
    const stops = [];
    for (let tabs = 0; tabs < 14; tabs += 1) { await press(page, 'Tab'); stops.push(await page.evaluate(`document.activeElement.closest('dialog') ? (document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent) : 'out'`)); }
    assert.ok(!stops.includes('out'), stops.join(' | '));
    assert.equal(stops[0], 'Open the event model of Cart, buy.md:5');
    assert.ok(stops.includes('Close') && stops.includes('Back') && stops.some((one) => one.startsWith('Place order')), stops.join(' | '));
    await page.evaluate(`${BACK}.focus()`);
    await press(page, 'Tab', { shift: true });
    assert.match(await focused(page), /ShopClosed/, 'round and round');
    // What is behind does not take the focus nor the mouse.
    await page.evaluate(`${card(ORDERS)}.focus()`);
    assert.match(await focused(page), /ShopClosed/);
    const place = await camera(page);
    await mouse(page, 'mouseWheel', { x: 100, y: 300 }, { deltaX: 0, deltaY: -300 });
    await page.evaluate(FRAME);
    assert.equal(await camera(page), place);
    // An error of the host is said where the person is.
    await send(page, { message: 'The server stopped' }, 'error');
    assert.match(await page.evaluate(`document.querySelector('dialog [role=alert]').textContent`), /The server stopped/);
    await press(page, 'Escape');
    assert.equal(await page.evaluate(`document.querySelectorAll('[role=alert]').length`), 1);
    await assertClean(page);
  });

  test('a long wireframe scrolls inside the overlay, and the next one starts at its top', async () => {
    const [field] = shop.actions.find((one) => one.id === PLACE).input;
    const long = replaced(shop, PLACE, (one) => ({ ...one, input: Array.from({ length: 40 }, (_, index) => ({ ...field, name: `f${index}`, title: `Field ${index}`, origin: 'typed' })) }));
    const page = await openPage(long, { width: 400, height: 600, open: PLACE });
    const { top, bottom, left, right } = await box(page, `document.querySelector('.nm-over')`);
    assert.ok(top >= 0 && bottom <= 600 && left >= 0 && right <= 400 && right - left > 350, `${top} ${bottom} ${left} ${right}`);
    const scroll = `document.querySelector('.nm-scroll')`;
    assert.ok(await page.evaluate(`${scroll}.scrollHeight > ${scroll}.clientHeight`));
    await click(page, button('OutOfStock'));
    assert.deepEqual([await opened(page), await page.evaluate(`${scroll}.scrollTop`)], [CART, 0]);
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
    assert.deepEqual([Math.round(end.left - start.left), Math.round(end.top - start.top), await opened(page), await marked(page)], [150, 60, undefined, undefined]);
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
    await page.evaluate(`document.querySelector('.nm-zoom button:last-child').focus()`);
    for (let steps = 0; steps < 8; steps += 1) await press(page, 'ArrowRight', { shift: true });
    const view = await box(page, `document.querySelector('.nm-view-port')`);
    const isIn = (one) => one.top >= view.top && one.left >= view.left && one.right <= view.right && one.top < view.bottom - 40;
    assert.equal(isIn(await box(page, card(PLACE))), false);
    await page.evaluate(`document.querySelector('.nm-toggle').focus()`);
    await press(page, 'Tab');
    assert.equal(await focused(page), PLACE);
    assert.equal(isIn(await box(page, card(PLACE))), true);
    await assertClean(page);
  });

  test('the titles are large, break at their words, and are cut after their last line', async () => {
    const long = 'Activate the slot template of a facility for the next season and tell all the people who have booked it about what changes';
    const graph = replaced(replaced(replaced({ ...shop, unused: [{ ...shop.unused[0], service: 'MunicipalityCatalogService' }] }, CART, (one) => ({ ...one, title: 'Booking notifications' })), ORDERS, (one) => ({ ...one, title: 'Kommunikationsübersicht' })), PLACE, (one) => ({ ...one, title: long }));
    // The font of Linux is wider than the one of Windows; Verdana has its widths.
    for (const [width, height, font] of [[1400, 900], [400, 700], [1000, 420], [1400, 900, `Verdana, 'DejaVu Sans', sans-serif`]]) {
      const page = await openPage(graph, { width, height, font });
      const [k, titles] = [await zoom(page), await page.evaluate(`[...document.querySelectorAll('.nm-card h3')].map((one) => { const { fontSize, lineHeight } = getComputedStyle(one); return { text: one.textContent, title: one.title, label: one.parentElement.getAttribute('aria-label'), size: parseFloat(fontSize), lines: (one.clientHeight - 4) / parseFloat(lineHeight), cut: one.scrollHeight > one.clientHeight + 2 }; })`)];
      assert.ok(titles[0].size * k > 9, `${titles[0].size * k} px with the whole map in view`);
      assert.deepEqual(titles.filter((one) => one.cut).map((one) => one.text), [long]);
      assert.ok(titles.every((one) => one.title === one.text && one.label.endsWith(`: ${one.text}`) && Math.abs(one.lines - Math.round(one.lines)) < 0.05), 'whole for a screen reader and in the tooltip, and no half line');
      // The lines a word is on: a word is what is between spaces and capitals.
      const broken = await page.evaluate(`[...document.querySelectorAll('.nm-card h3')].flatMap((title) => {
        const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT); const all = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) for (const { 0: word, index } of node.data.matchAll(/\\S+/g)) {
          const range = document.createRange(); range.setStart(node, index); range.setEnd(node, index + word.length);
          if (new Set([...range.getClientRects()].map((one) => Math.round(one.top))).size > 1) all.push(word);
        }
        return all;
      })`);
      assert.deepEqual(broken, ['Kommunikationsübersicht'], 'only one that is longer than a card');
      await shot(page, `names-${width}`);
      await assertClean(page);
    }
  });

  test('what is on a card stays inside it, near and from afar', async () => {
    for (const [width, height] of [[1400, 900], [400, 700]]) for (const graph of [shop, clinic, arcadia]) {
      const page = await openPage(graph, { width, height });
      for (const step of [0, 6]) {
        await page.evaluate(`for (let step = 0; step < ${step}; step += 1) document.querySelector('.nm-zoom button:last-child').click()`);
        const out = await page.evaluate(`[...document.querySelectorAll('.nm-card')].filter((one) => one.scrollHeight > one.clientHeight || one.scrollWidth > one.clientWidth).map((one) => one.dataset.id)`);
        assert.deepEqual(out, [], `${width} ${step}`);
      }
      await assertClean(page);
      await browser.closePage(page);
    }
  });

  test('from afar there are no buttons to press by mistake: a click opens the card', async () => {
    const page = await openPage(shop, { width: 900, height: 420 });
    assert.ok(await zoom(page) < 0.4);
    assert.equal(await page.evaluate(`[...document.querySelectorAll('.nm-card button')].filter((one) => one.checkVisibility()).length`), 0);
    const { left, width, bottom } = await box(page, card(CART));
    const at = { x: left + width / 4, y: bottom - 6 };
    await mouse(page, 'mousePressed', at);
    await mouse(page, 'mouseReleased', at);
    await page.evaluate(FRAME);
    assert.equal(await opened(page), CART);
    await press(page, 'Escape');
    await page.evaluate(`for (let step = 0; step < 5; step += 1) document.querySelector('.nm-zoom button:last-child').click()`);
    assert.equal(await page.evaluate(`${onCard(CART, 'Place order')}.checkVisibility()`), true);
    await assertClean(page);
  });

  test('everything works with the keyboard, and the focus is seen and never lost', async () => {
    const page = await openPage(shop);
    await press(page, '+');
    await page.evaluate(`for (let step = 0; step < 2; step += 1) document.querySelector('.nm-zoom button:last-child').click()`);
    // One card in the order of the tab key, with its buttons.
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.nm-world [tabindex="0"]')].map((one) => one.dataset.id ?? one.textContent)`), [CART, 'Place order']);
    await page.evaluate(`document.querySelector('.nm-toggle').focus()`);
    await press(page, 'Tab');
    assert.equal(await focused(page), CART);
    assert.notEqual(await page.evaluate(`getComputedStyle(document.activeElement).outlineStyle`), 'none');
    await press(page, 'ArrowRight');
    assert.equal(await focused(page), PLACE);
    await press(page, 'ArrowRight');
    assert.equal(await focused(page), ORDERS);
    assert.deepEqual([await opened(page), await marked(page)], [undefined, undefined], 'the arrows only look');
    await press(page, 'Home');
    await press(page, 'Tab');
    assert.equal(await focused(page), 'Place order');
    assert.notEqual(await page.evaluate(`getComputedStyle(document.activeElement).outlineStyle`), 'none');
    await press(page, 'Enter');
    assert.deepEqual([await opened(page), await crumbs(page)], [PLACE, ['Place order']]);
    await press(page, 'Backspace');
    assert.deepEqual([await opened(page), await marked(page), await focused(page)], [undefined, PLACE, PLACE]);
    await press(page, 'Home');
    await press(page, 'Enter');
    assert.deepEqual([await opened(page), await focused(page)], [CART, 'Cart']);
    // The buttons to its sources: two of the screen, and two of its view.
    for (const origin of ['model', 'zdl', 'model', 'zdl']) {
      await press(page, 'Tab');
      assert.equal(await page.evaluate('document.activeElement.dataset.origin'), origin);
    }
    await press(page, 'Tab');
    assert.match(await focused(page), /Place order/);
    await press(page, 'Enter');
    assert.deepEqual([await opened(page), await focused(page)], [PLACE, 'Place order']);
    for (let tabs = 0; tabs < 3; tabs += 1) await press(page, 'Tab');
    await press(page, ' ');
    assert.deepEqual([await opened(page), await focused(page)], [ORDERS, 'My orders']);
    await press(page, 'Backspace');
    assert.equal(await opened(page), PLACE);
    await press(page, 'Escape');
    assert.deepEqual([await opened(page), await focused(page)], [undefined, PLACE]);
    const k = await zoom(page);
    await press(page, '+');
    assert.ok(await zoom(page) > k);
    const { left } = await box(page, card(PLACE));
    await press(page, 'ArrowRight', { shift: true });
    assert.equal(Math.round((await box(page, card(PLACE))).left - left), -120);
    // A card that the arrows go to is brought to the window.
    for (const key of ['End', 'Home', 'ArrowDown']) {
      await press(page, key);
      const [one, view] = [await box(page, 'document.activeElement'), await box(page, `document.querySelector('.nm-view-port')`)];
      assert.ok(one.top < view.bottom && one.bottom > view.top && one.left < view.right && one.right > view.left, key);
    }
    await press(page, 'Escape');
    assert.equal(await marked(page), undefined, 'see all');
    // The card with the focus vanishes.
    await page.evaluate(`${card(NOTE)}.focus()`);
    await send(page, { revision: 2, graph: without(shop, NOTE) });
    assert.notEqual(await page.evaluate('document.activeElement.tagName'), 'BODY');
    await assertClean(page);
  });

  test('the arrows of errors are drawn on request, and always for the card that is marked', async () => {
    const page = await openPage(shop);
    const usual = ['action', 'action', 'action', 'next', 'open', 'success', 'success'];
    assert.deepEqual(await arrows(page), usual);
    await click(page, `document.querySelector('.nm-check input')`);
    assert.deepEqual(await arrows(page), [...usual, 'failure'].sort());
    await click(page, `document.querySelector('.nm-check input')`);
    await click(page, card(PLACE));
    await press(page, 'Escape');
    assert.deepEqual(await arrows(page), [...usual, 'failure'].sort());
    await click(page, card('Clerk.Desk'));
    await press(page, 'Escape');
    assert.deepEqual(await arrows(page), usual);
    await click(page, tool('See all'));
    // Told apart without their colour: by the dashes, or by the tip.
    const looks = await page.evaluate(`Object.fromEntries([...document.querySelectorAll('.nm-legend svg')].map((one) => [one.dataset.kind, one.querySelector('path').getAttribute('stroke-dasharray') ?? 'solid']))`);
    assert.equal(new Set(['success', 'failure', 'open', 'next'].map((kind) => looks[kind])).size, 4, JSON.stringify(looks));
    await assertClean(page);
  });

  test('a wireframe says what is there: its columns, where each datum comes from, and what is not known', async () => {
    const page = await openPage(shop, { open: PLACE });
    const text = async (id) => { await press(page, 'Escape'); await openCard(page, id); return page.evaluate(`${SHEET}.textContent`); };
    const boxes = await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-field')].map((one) => [one.dataset.origin, one.querySelector('.nm-label').textContent, one.querySelector('.nm-box').textContent])`);
    assert.deepEqual(boxes, [
      ['shown', 'Cart id', '✓ from what was shown before'],
      ['typed', 'Card', 'text'],
      ['missing', 'Terms version', '! no screen shows it'],
      ['typed', 'Gift optional', 'yes or no'],
      ['typed', 'Delivery', 'one of HOME, SHOP'],
    ]);
    await text(ORDERS);
    assert.deepEqual(await page.evaluate(`[...${SHEET}.querySelectorAll('th')].map((one) => one.textContent)`), ['Status', 'Total', 'Placed on', 'Note']);
    assert.match(await text(NOTE), /in no ZDL/);
    assert.match(await text('Buyer.Thanks'), /No view goes to this screen/);
    assert.match(await text(CANCEL), /^Confirmation.*Only when it is OPEN or PAID/);
    assert.match(await text(ORDER), /^Detail · only in the ZDL/);
    assert.match(await text('Clerk.?Orders.OrderService.listOrders'), /^List · without a name/);
    assert.match(await text('Orders.StockService'), /^Service.*Shows Stock.*Does Count stock/);
    await assertClean(page);
  });

  // ---- the panel

  test('a finding marks its card, and its source is another button', async () => {
    const page = await openPage(shop);
    const panel = `document.querySelector('.nm-panel')`;
    assert.deepEqual(await page.evaluate(`[...${panel}.querySelectorAll('.nm-findings')].map((one) => [one.dataset.severity, one.querySelector('h3').textContent, one.querySelectorAll('li').length])`), [['error', 'Not read 1', 1], ['warning', 'Warnings 2', 2], ['info', 'Information 2', 2]]);
    assert.match(await page.evaluate(`${panel}.textContent`), /Sketches take no part: idea\.md/);
    const source = (text) => `[...${panel}.querySelectorAll('.nm-place')].find((one) => one.textContent === '${text}')`;
    await click(page, source('broken.md:1'));
    await click(page, source('buy.md:44'));
    assert.deepEqual((await sent(page, 'openSource')).map((message) => message.payload), [{ file: 'models/broken.md', line: 1, column: 1 }, { file: 'models/buy.md', line: 44, column: 5 }]);
    assert.equal(await marked(page), undefined);
    const finding = (text) => `[...${panel}.querySelectorAll('button.nm-finding')].find((one) => one.textContent.includes('${text}'))`;
    await click(page, finding('countStock'));
    assert.deepEqual([await marked(page), await opened(page)], ['Orders.StockService', undefined]);
    await click(page, tool('See all'));
    await click(page, finding('placeOrder'));
    assert.deepEqual([await marked(page), await focused(page)], [PLACE, PLACE]);
    // The panel is of the card that is marked.
    assert.match(await page.evaluate(`${panel}.textContent`), /Form on Cart, Buyer.*Asks the bank first.*Comes from.*Leads to.*My orders after: Order placed.*Cart after the error: Out of stock.*Orders\.OrderService\.placeOrder/);
    await click(page, source('orders.zdl:40'));
    assert.deepEqual((await sent(page, 'openSource')).at(-1).payload, { file: 'models/orders.zdl', line: 40, column: 5 });
    await assertClean(page);
  });

  test('the wireframe says where it comes from: the event model and the ZDL', async () => {
    const page = await openPage(shop, { open: CART });
    const buttons = () => page.evaluate(`[...${SHEET}.querySelectorAll('.nm-source')].map((one) => [one.title, one.getAttribute('aria-label'), one.querySelectorAll('svg').length])`);
    assert.deepEqual(await buttons(), [
      ['Event model: buy.md:5', 'Open the event model of Cart, buy.md:5', 1],
      ['ZDL: orders.zdl:50', 'Open the ZDL of Cart, orders.zdl:50', 1],
      ['Event model: buy.md:7', 'Open the event model of Cart, buy.md:7', 1],
      ['ZDL: orders.zdl:50', 'Open the ZDL of Cart, orders.zdl:50', 1],
    ]);
    const lines = async () => (await sent(page, 'openSource')).map(({ payload }) => `${payload.file}:${payload.line}:${payload.column}`);
    await click(page, from('model', '.nm-view'));
    await click(page, from('zdl', '.nm-view'));
    assert.deepEqual((await lines()).map((one) => one.split(':').slice(0, 2).join(':')), ['models/buy.md:7', 'models/orders.zdl:50']);
    await click(page, button('Place order'));
    await click(page, from('model'));
    await click(page, from('zdl'));
    assert.deepEqual([(await lines()).slice(2), await opened(page)], [['models/buy.md:9:5', 'models/orders.zdl:40:5'], PLACE]);
    // No place, no button.
    await send(page, { revision: 2, focus: NOTE, graph: replaced(shop, NOTE, (one) => ({ ...one, sources: [], zdl: null })) });
    assert.deepEqual([await opened(page), await buttons()], [NOTE, []]);
    await send(page, { revision: 3, focus: ORDER });
    assert.deepEqual((await buttons()).map(([title]) => title), ['ZDL: orders.zdl:50', 'Event model: buy.md:7', 'ZDL: orders.zdl:50']);
    await assertClean(page);
  });

  test('several places are a menu, with the mouse and with the keyboard', async () => {
    const page = await openPage(clinic, { open: 'Owner.Agenda' });
    const trigger = from('model');
    const items = () => page.evaluate(`[...document.querySelectorAll('[role=menu] [role=menuitem]')].map((one) => one.textContent)`);
    const lines = async () => (await sent(page, 'openSource')).map(({ payload }) => payload.line);
    assert.deepEqual(await page.evaluate(`[${trigger}.getAttribute('aria-haspopup'), ${trigger}.getAttribute('aria-expanded'), ${trigger}.title]`), ['menu', 'false', 'Event model: visit.em.yaml:4, visit.em.yaml:31, visit.em.yaml:52']);
    await click(page, trigger);
    assert.deepEqual([await items(), await lines()], [['visit.em.yaml:4', 'visit.em.yaml:31', 'visit.em.yaml:52'], []]);
    await shot(page, 'menu');
    await click(page, `document.querySelectorAll('[role=menuitem]')[1]`);
    assert.deepEqual([await items(), await lines()], [[], [31]]);
    await click(page, trigger);
    await click(page, trigger);
    assert.deepEqual(await items(), [], 'its button closes it');
    await click(page, trigger);
    await click(page, `${SHEET}.querySelector('h2')`);
    assert.deepEqual([await items(), await opened(page)], [[], 'Owner.Agenda'], 'a click outside closes it');
    await click(page, trigger);
    await mouse(page, 'mousePressed', { x: 20, y: 450 });
    await mouse(page, 'mouseReleased', { x: 20, y: 450 });
    await page.evaluate(FRAME);
    assert.deepEqual([await items(), await opened(page)], [[], 'Owner.Agenda'], 'and only it');

    await page.evaluate(`${SHEET}.querySelector('h2').focus()`);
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
    assert.deepEqual([await items(), await onTrigger(), await opened(page)], [[], true, 'Owner.Agenda'], 'Escape closes only the menu');
    await press(page, 'Enter');
    await press(page, 'End');
    await press(page, 'Enter');
    assert.deepEqual([await lines(), await items(), await onTrigger()], [[31, 52], [], true]);
    // The card goes away with its menu open.
    await press(page, 'Enter');
    await send(page, { revision: 2, focus: 'Owner.Visit' });
    assert.deepEqual([await items(), await opened(page), await focused(page)], [[], 'Owner.Visit', 'Visit']);
    // The same place twice is one.
    await send(page, { revision: 3, focus: 'Owner.Agenda/bookVisit' });
    assert.equal(await page.evaluate(`${from('model')}.title`), 'Event model: visit.em.yaml:12, visit.em.yaml:40');
    await assertClean(page);
  });

  test('without ZDLs a wireframe has the data that the event model writes, and its lists are tables', async () => {
    const page = await openPage(clinic, { open: 'Owner.Agenda' });
    const views = await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-view')].map((view) => ({
      data: [...view.querySelectorAll('dl > div')].map((one) => one.textContent),
      tables: [...view.querySelectorAll('.nm-table')].map((one) => [one.querySelector('h4').textContent, ...[...one.querySelectorAll('th')].map((th) => th.textContent), one.querySelector('.nm-more')?.textContent]),
      says: [...view.querySelectorAll('.nm-empty, .nm-said-by')].map((one) => one.textContent),
    }))`);
    assert.deepEqual(views, [
      { data: ['Total', 'HolidaysLocalDate[]'], tables: [['Visits', 'Starts at', 'Status', 'Pet name', 'Vet name', 'and 1 more']], says: ['data as the event model writes them'] },
      { data: [], tables: [], says: ['Its data are not written.'] },
    ]);
    await shot(page, 'clinic-screen');
    await click(page, link('Visit'));
    assert.equal(await opened(page), 'Owner.Visit');
    await send(page, { revision: 2, focus: 'Owner.Agenda/bookVisit' });
    assert.deepEqual(await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-field')].map((one) => [one.querySelector('.nm-label').textContent, one.querySelector('.nm-box')?.textContent, [...one.querySelectorAll('th')].map((th) => th.textContent)])`), [
      ['Starts at', '✓ from what was shown before', []], ['Reason', 'text', []], ['Pets', null, ['Name', 'Age']], ['Photos optional', 'a list', []],
    ]);
    assert.match(await page.evaluate(`${SHEET}.textContent`), /as the event model writes them/);
    await shot(page, 'clinic-form');
    await send(page, { revision: 3, focus: 'Owner.Visit/cancelVisit' });
    assert.match(await page.evaluate(`${SHEET}.textContent`), /Its data are not written/);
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
    assert.equal(await marked(page), undefined);
    await shot(page, 'fix');
    await assertClean(page);
  });

  // ---- a new state

  test('a new state keeps the overlay, the place and the zoom, also when the marked card is in another place', async () => {
    const page = await openPage(shop);
    await click(page, card(CART));
    await click(page, button('Place order'));
    await click(page, button('OrderPlaced'));
    // Another screen before it, and a form that is not there any more.
    const more = { ...without(shop, PLACE) };
    more.screens = [{ ...shop.screens[4], id: 'Buyer.Welcome', actor: 'Buyer', actorTitle: 'Buyer', actions: [] }, ...more.screens];
    await send(page, { revision: 2, graph: more });
    assert.deepEqual([await opened(page), await crumbs(page)], [ORDERS, ['Cart', 'My orders']]);
    await press(page, 'Escape');
    await mouse(page, 'mouseWheel', { x: 500, y: 400 }, { deltaX: 0, deltaY: -200 });
    await page.evaluate(FRAME);
    const [k, before, place] = [await zoom(page), await box(page, card(ORDERS)), await page.evaluate(`${card(ORDERS)}.style.cssText`)];
    await send(page, { revision: 3, graph: { ...more, screens: more.screens.slice(1) } });
    assert.notEqual(await page.evaluate(`${card(ORDERS)}.style.cssText`), place);
    const now = await box(page, card(ORDERS));
    assert.deepEqual([await marked(page), await zoom(page), Math.round(now.left), Math.round(now.top)], [ORDERS, k, Math.round(before.left), Math.round(before.top)], 'where the user was looking');

    // The card in the overlay vanished: the one before it, and with none left it closes.
    await send(page, { revision: 4, graph: shop });
    await openCard(page, CART);
    await click(page, button('Place order'));
    await send(page, { revision: 5, graph: without(shop, PLACE) });
    assert.deepEqual([await opened(page), await crumbs(page), await focused(page)], [CART, ['Cart'], 'Cart']);
    await send(page, { revision: 2, graph: arcadia });
    assert.equal(await opened(page), CART, 'an older state');
    await send(page, { revision: 6, graph: without(shop, CART, PLACE) });
    assert.deepEqual([await opened(page), await marked(page)], [undefined, undefined]);
    assert.notEqual(await page.evaluate('document.activeElement.tagName'), 'BODY');
    await send(page, { revision: 7, graph: { screens: [] } });
    assert.match(await page.evaluate(`document.querySelector('.nm-columns').textContent`), /There is no screen/);
    await send(page, { revision: 8, graph: shop });
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-card').length`), 10);
    await assertClean(page);
  });

  test('focus marks its card and brings it into sight, the first time and when it changes, and does not take the keyboard', async () => {
    const page = await openPage(shop, { focus: ORDERS });
    assert.deepEqual([await marked(page), await opened(page)], [ORDERS, undefined]);
    assert.equal(await page.evaluate('document.activeElement.tagName'), 'BODY');
    await click(page, tool('See all'));
    await send(page, { revision: 2, graph: shop, focus: ORDERS });
    assert.equal(await marked(page), undefined);
    const whole = await camera(page);
    await send(page, { revision: 3, graph: shop, focus: PLACE });
    assert.deepEqual([await marked(page), await camera(page)], [PLACE, whole], 'in sight: nothing moves');
    await page.evaluate(`for (let step = 0; step < 5; step += 1) document.querySelector('.nm-zoom button:last-child').click()`);
    const k = await zoom(page);
    await send(page, { revision: 4, focus: 'Orders.StockService' });
    const [one, view] = [await box(page, card('Orders.StockService')), await box(page, `document.querySelector('.nm-view-port')`)];
    assert.ok(one.top >= view.top && one.left >= view.left && one.top < view.bottom - 40, JSON.stringify(one));
    assert.equal(await zoom(page), k);
    // With the overlay open it is shown there.
    await openCard(page, CART);
    await send(page, { revision: 5, focus: ORDER });
    assert.deepEqual([await opened(page), await crumbs(page)], [ORDER, ['Cart', 'Order']]);
    await assertClean(page);
  });

  test('a focus of the host never takes the keyboard, also after a walk', async () => {
    const page = await openPage(shop);
    await page.evaluate(`${card(CART)}.focus()`);
    await press(page, 'Enter');
    await press(page, 'Backspace');
    await page.evaluate(`document.querySelector('.nm-check input').focus()`);
    await send(page, { revision: 2, focus: ORDERS });
    assert.deepEqual([await marked(page), await page.evaluate('document.activeElement.type')], [ORDERS, 'checkbox']);
    await assertClean(page);
  });

  test('a command says the aggregate that its name does not, and a result whether its screen shows the answer or loads its data', async () => {
    const page = await openPage(replaced(shop, PLACE, (one) => ({
      ...one, aggregate: 'Order', states: ['OPEN', 'PAID'],
      results: [['response', 'Order'], ['redirect', 'my orders'], [null, 'Order placed']].map(([arrival, title]) => ({ kind: 'view', name: title, title, to: ORDERS, staysOnForm: false, arrival })),
    })));
    const screen = shop.actions.find((one) => one.id === PLACE).screen;
    await openCard(page, screen);
    assert.deepEqual(await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-group > h3, .nm-command > small')].map((one) => one.textContent)`), ['When the Order is OPEN or PAID']);
    await click(page, button('Place order'));
    assert.match(await page.evaluate(`${SHEET}.querySelector('.nm-note').textContent`), / · Order$/);
    const results = await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-results button')].slice(0, 3).map((one) => [one.dataset.kind, one.querySelector('.nm-mark').textContent, one.querySelector('small').textContent.replace(/^→ [^,]*/, ''), one.title.split(':')[0]])`);
    assert.deepEqual(results, [['success', '✓', ', shows the answer', 'The command returns what the screen shows'], ['success', '✓', ', loads its data', 'A redirect'], ['success', '✓', '', 'Order placed']]);
    await assertClean(page);
  });

  test('values that are names of an object are not known values, and a map that cannot be drawn does not end the page', async () => {
    const odd = replaced(shop, CART, (one) => ({ ...one, origin: '__proto__' }));
    const page = await openPage(replaced(replaced(odd, ORDERS, (one) => ({ ...one, origin: 'constructor' })), PLACE, (one) => ({ ...one, results: one.results.map((result, index) => (index === 0 ? { ...result, kind: 'timeout' } : result)) })), { focus: ORDERS });
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-card').length`), 10);
    assert.deepEqual(await page.evaluate(`[${card(CART)}, ${card(ORDERS)}].map((one) => one.getAttribute('aria-label'))`), ['Detail: Cart', 'List: My orders']);
    assert.match(await page.evaluate(`document.querySelector('.nm-panel').textContent`), /^My ordersScreen, Buyer(?!function)/);
    // A result of a kind that is not known is not a success.
    await openCard(page, PLACE);
    const [first, second] = await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-results button')].slice(0, 2).map((one) => [one.dataset.kind, one.querySelector('.nm-mark')?.textContent])`);
    assert.deepEqual([first, second], [['other', null], ['failure', '✕']]);
    await assertClean(page);

    await page.evaluate(`window.__flatMap = Array.prototype.flatMap; Array.prototype.flatMap = () => { throw new Error('broken') }`);
    await send(page, { revision: 2, graph: { ...shop } });
    await page.evaluate(`Array.prototype.flatMap = window.__flatMap`);
    assert.match(await page.evaluate(`document.querySelector('[role=alert]').textContent`), /could not be drawn.*broken/);
    await send(page, { revision: 3, graph: { ...shop } });
    assert.deepEqual([await page.evaluate(`document.querySelectorAll('.nm-card').length`), await opened(page), await page.evaluate(`document.querySelectorAll('[role=alert]').length`)], [10, PLACE, 0]);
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
    await shot(page, 'hostile-map');
    await openCard(page, PLACE);
    assert.match(await page.evaluate(`${card(PLACE)}.querySelector('h3').textContent`), /^<img src=x/);
    assert.deepEqual(await overlaps(page), []);
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.nm-card, .nm-panel, .nm-over, .nm-scroll')].filter((one) => one.scrollWidth > one.clientWidth + 1).map((one) => one.dataset.id ?? one.className)`), []);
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
      const { left, right } = await box(page, `document.querySelector('.nm-over')`);
      assert.ok(left >= 0 && right <= width && right - left >= width - 20, `${left} ${right}`);
      await press(page, 'Escape');
      await click(page, tool('Details'));
      assert.equal(await isOpen(), true);
      await press(page, 'Escape');
      assert.deepEqual([await isOpen(), await focused(page)], [false, 'Details5']);
      await click(page, tool('Details'));
      await click(page, `document.querySelector('.nm-panel [data-severity=warning] button')`);
      assert.deepEqual([await isOpen(), await marked(page), await focused(page)], [false, PLACE, PLACE]);
      assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
      await shot(page, `narrow-${width}`);
      await assertClean(page);
      await browser.closePage(page);
    }
  });

  test('the texts can be read in light, dark and high contrast', async () => {
    const hc = { '--vscode-editor-background': '#000000', '--vscode-foreground': '#ffffff', '--vscode-descriptionForeground': '#ffffff', '--vscode-sideBar-background': '#000000', '--vscode-editorWidget-background': '#0c141f', '--vscode-contrastBorder': '#6fc3df', '--vscode-focusBorder': '#f38518', '--vscode-button-secondaryBackground': '#000000', '--vscode-button-secondaryForeground': '#ffffff', '--vscode-textLink-foreground': '#21a6ff' };
    for (const [theme, colours] of [['vscode-light', {}], ['vscode-dark', {}], ['vscode-high-contrast', hc]]) {
      const page = await openPage(shop, { theme });
      await page.evaluate(`Object.entries(${JSON.stringify(colours)}).forEach(([name, value]) => document.documentElement.style.setProperty(name, value))`);
      await page.evaluate(FRAME);
      const poor = () => page.evaluate(`(() => {
        const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        const layers = (one) => (one ? [...(one.matches('.nm-over') ? [] : layers(one.parentElement)), getComputedStyle(one).backgroundColor] : []);
        const paint = (colours) => { canvas.clearRect(0, 0, 1, 1); for (const colour of colours) { canvas.fillStyle = colour; canvas.fillRect(0, 0, 1, 1); } return [...canvas.getImageData(0, 0, 1, 1).data]; };
        const light = (rgb) => { const [r, g, b] = rgb.map((one) => one / 255).map((one) => (one <= .03928 ? one / 12.92 : ((one + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
        return [...document.querySelectorAll('.nm-page *')].filter((one) => one.checkVisibility() && !one.closest('[aria-disabled]') && [...one.childNodes].some((child) => child.nodeType === 3 && child.data.trim())).flatMap((one) => {
          const back = layers(one);
          const [a, b] = [light(paint(back).slice(0, 3)), light(paint([...back, getComputedStyle(one).color]).slice(0, 3))].sort((x, y) => y - x);
          const ratio = (a + .05) / (b + .05);
          return ratio < 4.5 ? [one.className + ' ' + one.textContent.slice(0, 30) + ' ' + ratio.toFixed(2)] : [];
        });
      })()`);
      assert.deepEqual(await poor(), [], theme);
      await openCard(page, PLACE);
      assert.deepEqual(await poor(), [], `${theme}, the overlay`);
      await press(page, 'Escape');
      await openCard(page, CART);
      assert.deepEqual(await poor(), [], `${theme}, a screen`);
      await shot(page, `theme-${theme}`);
      await assertClean(page);
    }
  });

  test('the map flies to a card, unless the user asked for less motion or it has too many', async () => {
    const world = `document.querySelector('.nm-world')`;
    const flies = (page, action) => page.evaluate(`(async () => { ${action}; await ${FRAME}; return ${world}.classList.contains('nm-flight') && getComputedStyle(${world}).transitionDuration === '0.45s'; })()`);
    const zoomIn = `document.querySelector('.nm-zoom button:last-child').click()`;
    const page = await openPage(shop, { calm: false });
    assert.equal(await flies(page, zoomIn), true);
    // The wheel takes it from where it is.
    await mouse(page, 'mouseWheel', { x: 400, y: 400 }, { deltaX: 0, deltaY: -100 });
    await page.waitFor(`!document.querySelector('.nm-flight')`);
    assert.equal(await flies(page, `[...document.querySelectorAll('.nm-header button')][0].click()`), true);
    await assertClean(page);
    assert.equal(await flies(await openPage(shop), zoomIn), false);
    assert.equal(await flies(await openPage(copiesOf(shop, 14), { calm: false }), zoomIn), false);
  });

  // ---- what is behind the screens

  const O = 'Orders.OrderService';
  const piece = (id) => `document.querySelector('.nm-piece[data-id^="${id}@"]')`;
  const actor = (name) => `[...document.querySelectorAll('.nm-actor')].find((one) => one.querySelector('span').textContent === ${JSON.stringify(name)})`;
  const drill = (title) => `document.querySelector('.nm-drill[aria-label$=${JSON.stringify(title)}]')`;
  const pieces = (page) => page.evaluate(`[...document.querySelectorAll('.nm-piece')].map((one) => one.dataset.id)`);
  const EVERY = `[...document.querySelectorAll('.nm-check')].find((one) => one.textContent.includes('Commands')).querySelector('input')`;
    const sheetTitle = (page) => page.evaluate(`document.querySelector('.nm-overlay[open] .nm-sheet h2')?.textContent`);

  test('the event of a command that did not end well is told apart, and its result is an error', async () => {
    const page = await openPage(failure);
    const looks = (name) => page.evaluate(`(() => { const one = ${piece(`event:OrdersCheckout.${name}`)}; return [one.dataset.failure ?? '', one.querySelector('b').textContent, one.getAttribute('aria-label'), getComputedStyle(one).backgroundColor]; })()`);
    const [ends, fails] = [await looks('OrderCreated'), await looks('StockUnavailable')];
    assert.deepEqual([ends.slice(0, 3), fails.slice(0, 3)], [['', 'Event', 'Event: OrderCreated'], ['true', 'Event · failure', 'Event failure: StockUnavailable']]);
    assert.notEqual(ends[3], fails[3]);
    await shot(page, 'failure');
    await click(page, card('Customer.Checkout/OrdersCheckout.OrdersCheckoutService.startOrderCheckout'));
    await page.waitFor(`document.querySelector('.nm-overlay[open]') !== null`);
    assert.equal(await page.evaluate(`${button('StockUnavailable')}.dataset.kind`), 'failure');
    await shot(page, 'failure-form');
    await assertClean(page);
  });

  test('what is behind the screens is there at first, and a lane closes and opens its own', async () => {
    const page = await openPage(lanes);
    assert.equal(await page.evaluate(`${EVERY}.checked`), true);
    assert.ok((await pieces(page)).some((id) => id.endsWith('@loose')), 'open to begin with');
    await shot(page, 'lanes-first');
    await page.evaluate(`${EVERY}.click()`);
    assert.deepEqual(await pieces(page), []);
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-drill').length`), 3, 'none for what no journey uses');
    const before = await arrows(page);
    await click(page, drill('Buyer'));
    assert.equal(await page.evaluate(`${drill('Buyer')}.getAttribute('aria-expanded')`), 'true');
    const open = await pieces(page);
    assert.ok(open.length >= 9 && open.every((id) => !id.includes('@Clerk') && !id.endsWith('@loose')), open.join());
    const view = await box(page, `document.querySelector('.nm-view-port')`);
    const title = await box(page, drill('Buyer'));
    assert.ok(title.top >= view.top && title.left >= view.left && title.right <= view.right, 'the camera goes to the lane');
    assert.ok(await zoom(page) >= 0.4, 'at a size that is read');
    // Both ways to a read model: from the command, and from the event.
    const now = await arrows(page);
    assert.deepEqual(['shows', 'updates'].map((kind) => now.filter((one) => one === kind).length), [1, 2]);
    assert.ok(now.includes('down') && !before.includes('down'));
    assert.equal(now.filter((one) => one === 'success').length, before.filter((one) => one === 'success').length - 1, 'a result is not drawn twice');
    assert.deepEqual(await overlaps(page), []);
    await shot(page, 'lanes-buyer');
    await click(page, drill('Buyer'));
    assert.deepEqual([await pieces(page), await arrows(page)], [[], before]);
    await page.evaluate(`${EVERY}.click()`);
    assert.ok((await pieces(page)).some((id) => id.endsWith('@loose')));
    assert.equal(await page.evaluate(`[...document.querySelectorAll('.nm-drill')].every((one) => one.getAttribute('aria-expanded') === 'true')`), true);
    await shot(page, 'lanes-all');
    await page.evaluate(`${EVERY}.click()`);
    assert.deepEqual(await pieces(page), []);
    await assertClean(page);
  });

  test('a map from a server that says nothing of commands and events has no lane to open', async () => {
    const page = await openPage(shop);
    assert.deepEqual(await page.evaluate(`[document.querySelectorAll('.nm-drill').length, document.querySelectorAll('.nm-check').length]`), [0, 1]);
    await assertClean(page);
  });

  const ways = `[...${SHEET}.querySelectorAll('.nm-onwards')].map((one) => [one.querySelector('h3').textContent, ...[...one.querySelectorAll('button')].map((each) => each.textContent)])`;
  const DIAGRAM = '.nm-source[data-origin=diagram]';

  test('a command, a read model and an event have their fields, where they come from and where they lead, and no diagram', async () => {
    const page = await openPage(lanes, { canOpenDiagrams: true });
    await page.evaluate(`${piece(`command:${O}.placeOrder`)}.click()`);
    assert.equal(await sheetTitle(page), 'placeOrder');
    assert.deepEqual(await page.evaluate(ways), [['Asked for in', 'Place order, on Cart'], ['Publishes', 'OrderPlaced'], ['Then shows', 'listOrders']]);
    await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-onwards button')].find((one) => one.textContent === 'OrderPlaced').click()`);
    assert.deepEqual([await sheetTitle(page), await crumbs(page)], ['OrderPlaced', ['placeOrder', 'OrderPlaced']]);
    assert.deepEqual(await page.evaluate(ways), [['Published by', 'placeOrder'], ['Sets off', 'reserveStock'], ['Flows that start with it', 'PlaceOrderFlow'], ['Flows that wait for it', 'ShipFlowdoes ship'], ['Flows with a timer from it', 'ShipFlowdoes giveUp'], ['Listeners', 'MailService.sendReceiptMail']]);
    await shot(page, 'lanes-event');
    await page.evaluate(`${SHEET}.querySelector('[data-reaction=start] button').click()`);
    assert.deepEqual((await sent(page, 'openSource')).at(-1).payload, { file: 'flows/place-order.zfl', line: 4, column: 3 });
    await click(page, from('zdl'));
    assert.equal((await sent(page, 'openSource')).at(-1).payload.file, 'models/orders.zdl');
    await click(page, from('diagram'));
    assert.deepEqual((await sent(page, 'openDiagram')).at(-1).payload, { file: 'models/orders.zdl', kind: 'Event', name: 'OrderPlaced' });
    await page.evaluate(`${CLOSE}.click()`);
    assert.equal(await page.evaluate(`document.querySelector('.nm-piece[data-current]')?.dataset.id`), `event:Orders.OrderPlaced@${PLACE}`, 'the map marks where one was');
    await page.evaluate(`${piece(`view:${O}.listOrders`)}.click()`);
    assert.deepEqual((await page.evaluate(ways)).map(([title]) => title), ['Seen on', 'Comes from the command', 'Updated by the event']);
    assert.equal(await page.evaluate(`document.querySelectorAll('.nm-diagram').length`), 0);
    await shot(page, 'lanes-view');
    await assertClean(page);
  });

  test('a diagram is asked of the host, from a screen, a form and a note, and only when it can open them', async () => {
    const page = await openPage(library, { canOpenDiagrams: true, focus: DAY, open: DAY });
    const asked = async () => (await sent(page, 'openDiagram')).at(-1)?.payload;
    const zdl = 'file:///library/docs/models/library.zdl';
    for (const within of ['.nm-bar', '.nm-view']) {
      await click(page, from('diagram', within));
      assert.deepEqual(await asked(), { file: zdl, kind: 'Command', name: 'LoanService.listDayLoans' }, within);
    }
    assert.deepEqual([await opened(page), await crumbs(page)], [DAY, ['Loans of the day']], 'the page stays as it was');
    await click(page, button('Loan.markLoanLost'));
    await click(page, from('diagram'));
    assert.deepEqual(await asked(), { file: zdl, kind: 'Command', name: 'LoanService.markLoanLost' });
    await press(page, 'Escape');

    // On the map it is there when the pointer or the focus is on its note.
    // Opening a lane takes the camera to it, near enough to press its icons.
    for (let twice = 0; twice < 2; twice++) await click(page, drill('Staff'));
    const note = piece('command:Loans.LoanService.returnLoan');
    const opacity = () => page.evaluate(`getComputedStyle(${note}.querySelector('${DIAGRAM}')).opacity`);
    assert.equal(await opacity(), '0');
    const { left, top } = await box(page, note);
    await mouse(page, 'mouseMoved', { x: left + 20, y: top + 10 }, { button: 'none', buttons: 0 });
    await page.evaluate(FRAME);
    assert.equal(await opacity(), '1');
    await shot(page, 'note');
    await click(page, `${note}.querySelector('${DIAGRAM}')`);
    assert.deepEqual([await asked(), await opened(page)], [{ file: zdl, kind: 'Command', name: 'LoanService.returnLoan' }, undefined]);
    await mouse(page, 'mouseMoved', { x: 5, y: 300 }, { button: 'none', buttons: 0 });
    await page.evaluate(`${note}.focus()`);
    assert.equal(await opacity(), '1');
    await press(page, 'Tab');
    await press(page, 'Enter');
    assert.equal((await sent(page, 'openDiagram')).length, 5);
    const all = await page.evaluate(`[...document.querySelectorAll('.nm-piece')].filter((one) => !one.querySelector('${DIAGRAM}')).map((one) => one.dataset.id)`);
    assert.deepEqual(all, [], 'all of the ZDL have one');
    // What is in no ZDL has none, and a host that cannot neither.
    await click(page, actor('Reader'));
    assert.equal(await page.evaluate(`${piece('command:Suggestions.suggestBook')}.querySelector('${DIAGRAM}')`), null);
    await assertClean(page);
    for (const more of [{}, { canOpenDiagrams: false }]) {
      const other = await openPage(library, { ...more, focus: DAY, open: DAY });
      assert.equal(await other.evaluate(`document.querySelectorAll('${DIAGRAM}').length`), 0);
      await other.evaluate(`${CLOSE}.click()`);
      assert.equal(await other.evaluate(`document.querySelectorAll('${DIAGRAM}').length`), 0);
      await assertClean(other);
    }
  });

  test('a Spec Tour still draws its diagrams in the page', async () => {
    for (const theme of ['vscode-light', 'vscode-dark']) {
      const slide = (at, title) => ({ title, at, view: 'map', open: false, diagram: true, text: 'T', note: '', signals: [], sources: [], doubts: [] });
      const tour = { useCase: 'a.md', title: 'Buy', useCaseText: '', language: 'en', problems: [], files: [], doubts: [], stories: [{ mode: 'architect', title: 'Buy', isOutdated: false, slides: [slide(PLACE, 'The form'), slide('event:Orders.OrderPlaced', 'The event'), slide(`view:${O}.listOrders`, 'The view')] }] };
      const page = await openPage(lanes, { theme, host: drawing, tour });
      for (const name of ['command', 'event', 'view']) {
        await page.waitFor(`document.querySelector('.nm-stage .nm-diagram[data-drawn] svg')`);
        assert.match(await page.evaluate(`document.querySelector('.nm-stage svg').textContent`), /Order/);
        await shot(page, `tour-${theme}-${name}`);
        await press(page, 'ArrowRight');
      }
      await assertClean(page);
    }
  });

  test('without a ZDL there are the fields of the event model, and no diagram', async () => {
    const page = await openPage(lanes);
    await page.evaluate(`${piece('event:Payments.PaymentRefunded')}.click()`);
    assert.equal(await page.evaluate(`${SHEET}.querySelector('.nm-diagram')`), null);
    assert.deepEqual(await page.evaluate(`[...${SHEET}.querySelectorAll('dt')].map((one) => one.textContent)`), ['orderId', 'lines']);
    assert.equal(await page.evaluate(`${from('zdl')}`), null);
    await assertClean(page);
  });

  test('the keyboard goes down from a card to what is behind it, and opens it', async () => {
    const page = await openPage(lanes);
    await page.evaluate(`document.querySelector('.nm-toggle').focus()`);
    await press(page, 'Tab');
    assert.equal(await page.evaluate(`document.activeElement.dataset.band`), 'actor:Buyer');
    for (const isOpen of ['false', 'true']) {
      await press(page, 'Enter');
      assert.deepEqual(await page.evaluate(`[document.activeElement.dataset.band, document.activeElement.getAttribute('aria-expanded')]`), ['actor:Buyer', isOpen], 'the focus stays');
    }
    await page.evaluate(`${card(PLACE)}.focus()`);
    await press(page, 'ArrowDown');
    assert.equal(await focused(page), `command:${O}.placeOrder@${PLACE}`);
    await press(page, 'ArrowDown');
    assert.equal(await focused(page), `event:Orders.OrderPlaced@${PLACE}`);
    await press(page, 'Enter');
    assert.equal(await sheetTitle(page), 'OrderPlaced');
    await press(page, 'Escape');
    assert.equal(await focused(page), `event:Orders.OrderPlaced@${PLACE}`);
    // It closes with the focus on something behind it.
    await page.evaluate(`${drill('Buyer')}.click()`);
    assert.notEqual(await page.evaluate('document.activeElement.tagName'), 'BODY');
    await assertClean(page);
  });

  const pressed = (page) => page.evaluate(`[...document.querySelectorAll('.nm-actor[aria-pressed=true] span')].map((one) => one.textContent)`);
  const titles = (page) => page.evaluate(`[...document.querySelectorAll('.nm-sequence')].map((one) => one.textContent)`);

  test('the row above shows one actor or all of them', async () => {
    const page = await openPage(club);
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.nm-actor')].map((one) => one.textContent)`), ['All4', 'Member3', 'Staff1']);
    assert.deepEqual(await pressed(page), ['Member'], 'the first is open at the start');
    assert.deepEqual(await titles(page), ['Find a free slot', 'Book a slot', 'Cancel a booking']);
    await shot(page, 'actors');
    await click(page, actor('All'));
    assert.deepEqual(await pressed(page), ['All']);
    assert.equal((await titles(page)).length, 4);
    assert.deepEqual(await overlaps(page), []);
    await shot(page, 'actors-both');
    for (let twice = 0; twice < 2; twice++) {
      await click(page, actor('Staff'));
      assert.deepEqual([await pressed(page), await titles(page)], [['Staff'], ['Close a court']]);
    }
    await click(page, actor('Member'));
    assert.equal((await titles(page)).length, 3, 'and they come back');
    // The editor asks for a card of another actor.
    await send(page, { revision: 2, title: 'Club', graph: club, focus: 'Staff.AllCourts' });
    assert.deepEqual([await pressed(page), await marked(page)], [['Staff'], 'Staff.AllCourts']);
    await assertClean(page);
  });

  test('a form has its command as it is written, Cancel beside it and what it returns below', async () => {
    const page = await openPage(club, { open: 'Member.FreeSlots/Bookings.BookingService.bookSlot' });
    assert.equal(await sheetTitle(page), 'Booking.bookSlot');
    assert.deepEqual(await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-submit button')].map((one) => one.textContent)`), ['Booking.bookSlot', 'Cancel']);
    assert.ok((await box(page, `${SHEET}.querySelector('.nm-results')`)).top >= (await box(page, `${SHEET}.querySelector('.nm-submit')`)).bottom);
    await shot(page, 'form');
    await click(page, `${SHEET}.querySelector('.nm-submit button')`);
    assert.equal(await opened(page), 'Member.MyBookings', 'with one success, the command goes on');
    await assertClean(page);
  });

  const lines = (page, selector) => page.evaluate(`[...${SHEET}.querySelectorAll('${selector}')].map((one) => one.textContent)`);

  test('a screen that only asks for something to go on has a link to where it goes, and below it the query', async () => {
    const page = await openPage(club, { open: 'Member.Courts' });
    assert.deepEqual(await lines(page, '.nm-on li > *'), ['→ Free slots', 'Booking.listFreeSlots, with courtId, day']);
    assert.equal(await page.evaluate(`${SHEET}.querySelectorAll('.nm-does').length`), 0, 'and no command');
    await shot(page, 'two-screens');
    await click(page, link('Free slots'));
    assert.equal(await opened(page), 'Member.FreeSlots');
    await assertClean(page);
  });

  // ---- what a screen says of its commands: a library, from its event models and its ZDL

  test('a screen has its commands by state with all that they return, without scroll in a window 860 px high', async () => {
    for (const theme of ['vscode-light', 'vscode-dark']) {
      const page = await openPage(library, { theme, height: 860, focus: DAY, open: DAY, canOpenDiagrams: true });
      assert.deepEqual(await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-group')].map((one) => [one.querySelector('h3').textContent, ...[...one.querySelectorAll('.nm-command')].map((each) => [...each.children].slice(0, 2).map((text) => text.textContent).join(' '))])`), [
        ['When the Loan is ACTIVE', 'Loan.renewLoanFor in Renew for someone', 'Loan.returnLoan in Return a book'], ['When the Loan is OVERDUE', 'Loan.markLoanLost in Mark a book as lost'],
      ]);
      assert.deepEqual(await lines(page, '.nm-result'), [
        '✓LoanRenewed → Loans of the day', '✕RenewalRejected', '✕BookReserved', '✕StaffNotAllowed', '✓LoanReturned → Loans of the day', '✕ReturnRejected', '✕StaffNotAllowed', '✓LoanLost → Loans of the day', '✕LossRejected', '✕StaffNotAllowed',
      ]);
      const tops = await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-result')].map((one) => Math.round(one.getBoundingClientRect().top))`);
      assert.equal(new Set(tops).size, 10, 'one on each line');
      const scroll = `document.querySelector('.nm-scroll')`;
      assert.deepEqual(await page.evaluate(`[${scroll}.scrollHeight <= ${scroll}.clientHeight, document.querySelector('.nm-over').offsetWidth]`), [true, 720]);
      assert.deepEqual(await lines(page, '.nm-notice'), []);
      await shot(page, `library-${theme}`);
      await assertClean(page);
    }
    const page = await openPage(library, { open: 'Reader.Books' });
    await send(page, { revision: 2, focus: 'Reader.MyLoans' });
    assert.deepEqual(await lines(page, '.nm-group > h3'), ['When the Loan is ACTIVE', 'When the Loan is REQUESTED or ACTIVE'], 'with several states, a group of its own');
    await assertClean(page);
  });

  test('a result pressed on a screen leaves the form in what was walked, and one that stays opens it', async () => {
    const page = await openPage(library, { open: 'Reader.MyLoans' });
    await click(page, button('LoanRenewed'));
    assert.deepEqual([await opened(page), await crumbs(page)], ['Reader.MyLoans', ['My loans', 'Loan.renewLoan', 'My loans']]);
    await click(page, BACK);
    assert.deepEqual([await sheetTitle(page), await crumbs(page)], ['Loan.renewLoan', ['My loans', 'Loan.renewLoan']]);
    assert.match(await page.evaluate(`${SHEET}.textContent`), /Only when the Loan is ACTIVE/);
    await click(page, BACK);
    await click(page, button('RenewalRejected'));
    assert.deepEqual([await sheetTitle(page), await page.evaluate(`document.querySelector('.nm-said').textContent`)], ['Loan.renewLoan', 'RenewalRejected: the person stays on this form.']);
    assert.match(await page.evaluate(`${button('RenewalRejected')}.textContent`), /stays on this form/);
    await shot(page, 'library-form');
    await assertClean(page);
  });

  test('a failure with a screen of its own says which, and a command in no ZDL is named, with marks that say nothing', async () => {
    const page = await openPage(library, { open: 'Reader.Books', canOpenDiagrams: true });
    assert.deepEqual(await lines(page, '.nm-result'), ['✓BookBorrowed → My loans', '✕BookUnavailable → Waiting list', '•BookSuggested → Books']);
    assert.deepEqual(await lines(page, '.nm-notice'), ['Suggestions.suggestBook is in no ZDL: its errors and states are not known.']);
    assert.deepEqual(await lines(page, '.nm-on li > *'), ['→ Opening hours', 'Branch.getOpeningHours, with branchId, day · in See the opening hours']);
    await shot(page, 'library-books');
    await click(page, button('BookUnavailable'));
    assert.deepEqual(await crumbs(page), ['Books', 'Loan.borrowBook', 'Waiting list']);
    await click(page, BACK);
    assert.deepEqual(await lines(page, '.nm-notice'), [], 'not in the form of one that is in a ZDL');
    await click(page, BACK);
    await click(page, button('Suggestions.suggestBook'));
    assert.deepEqual([await lines(page, '.nm-notice'), await page.evaluate(`${from('diagram')}`)], [['Suggestions.suggestBook is in no ZDL: its errors and states are not known.'], null]);
    await press(page, 'Escape');
    assert.equal(await page.evaluate(`${card('Reader.Books/Suggestions.suggestBook')}.querySelector('.nm-mark').textContent`), '•', 'on the map too');
    await assertClean(page);
  });

  test('without a ZDL there is one notice on each screen, and no states, marks of success nor diagrams', async () => {
    const page = await openPage(libraryWithoutZdl, { canOpenDiagrams: true });
    const notice = ['Without a ZDL, errors and states are not known.'];
    for (const { id, title } of libraryWithoutZdl.screens) {
      await click(page, actor(id.split('.')[0]));
      await openCard(page, id);
      const hasCommands = libraryWithoutZdl.actions.some((one) => one.screen === id);
      assert.deepEqual(await lines(page, '.nm-notice'), hasCommands ? notice : [], title);
      assert.ok((await page.evaluate(`[...${SHEET}.querySelectorAll('.nm-mark')].map((one) => one.textContent)`)).every((mark) => mark === '•'));
      assert.equal(await page.evaluate(`${SHEET}.querySelectorAll('.nm-group > h3, ${DIAGRAM}').length`), 0);
      if (id === DAY) await shot(page, 'library-em');
      await press(page, 'Escape');
    }
    await click(page, actor('All'));
    assert.deepEqual(await page.evaluate(`[...new Set([...document.querySelectorAll('.nm-card .nm-mark')].map((one) => one.textContent))].sort()`), ['•', '→']);
    await shot(page, 'library-em-map');
    await openCard(page, 'Reader.MyLoans/Loan.renewLoan');
    assert.deepEqual(await lines(page, '.nm-notice'), notice, 'and in the form');
    await assertClean(page);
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
    assert.equal(await opened(page), `12:${PLACE}`);
    const close = await time(`${CLOSE}.click()`);
    assert.ok(close < 800, `${close}`);
    await shot(page, 'many');
    assert.ok(go < 800 && answer < 1500, `${go} ${answer}`);
    await assertClean(page);
  });
});
