// Loads the packaged dossier page in a headless Chromium-based browser, as a VS Code webview would, with real output of the
// server (see test/fixtures/README.md). The test is the host.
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
const arcadia = fixture('arcadia');
const long = fixture('arcadia-design');
const project = fixture('project');
const iteration = fixture('iteration');
const iterationDesign = fixture('iteration-design');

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
const entry = (title) => `[...document.querySelectorAll('.dossier-entry')].find((one) => one.textContent === ${JSON.stringify(title)})`;
const FOCUS = `(document.activeElement === document.body ? 'BODY' : document.activeElement.textContent)`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const FRAME = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))';

/** The document without the section of a heading of the fourth level. */
const without = (content, heading) => content.replace(new RegExp(`#### \`${heading}\`\\n[\\s\\S]*?(?=\\n#{2,4} )`), '');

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
      await page.waitFor(`document.querySelector('.dossier-document h1')`);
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
  /** As HTML, with the boxes as they are. */
  const exportAsWithDesign = (page) => exportAs(page, 'html');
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
    await early.addInitScript(`${FAKE_VSCODE_API} window.addEventListener('DOMContentLoaded', () => window.postMessage(${JSON.stringify({ type: 'state', payload: { revision: 1, ...project } })}, '*'));`);
    await early.goto(`${server.origin}/webview/index.html`);
    await early.waitFor(`document.querySelector('.dossier-document h1')`);
    await assertClean(early);
  });

  test('works in a frame, and with a nonce and assets of another origin', async () => {
    const parent = await browser.newPage();
    await parent.goto(`${server.origin}/host/parent.html`);
    await parent.waitFor(`window.__received.some((message) => message.type === 'ready')`);
    const page = await openPage(arcadia, { url: '/nonce/index.html' });
    await click(page, entry('Flows'));
    await page.waitFor(`document.querySelectorAll('.dossier-diagram[data-state=drawn]').length > 0`);
    await assertClean(page);
  });

  // ---- the index

  const currentEntry = (page) => page.evaluate(`document.querySelector('.dossier-entry[aria-current]')?.textContent`);

  test('the index has the parts of the document, goes to them and says where the reader is (dos-r38)', async () => {
    const page = await openPage(arcadia);
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.dossier-index > ul > li')].map((one) => [...one.querySelectorAll('.dossier-entry')].map((entry) => entry.textContent))`), [
      ['Use cases', 'Place an order', 'Put a product on sale'], ['Flows', 'Place order flow'], ['Lifecycles', 'Order', 'StockReservation', 'Payment', 'Fulfillment', 'Notification', 'Product'], ['Glossary'], ['Architecture decisions'],
    ].filter(([name]) => arcadia.document.content.includes(`\n## ${name}\n`)));
    assert.equal(await currentEntry(page), undefined, 'the title and the contents are of none');
    await click(page, entry('Payment'));
    await settled(page);
    await assertReading(page, { heading: 'Payment', offset: 12 }, 'it goes there');
    assert.deepEqual([await currentEntry(page), await page.evaluate(FOCUS)], ['Payment', 'Payment'], 'the keyboard stays in the index');
    await shot(page, 'index');
    await page.evaluate(`${entry('Use cases')}.focus()`);
    await press(page, 'Enter');
    assert.equal(await currentEntry(page), 'Use cases');
    await page.evaluate(`(() => { const root = ${PREVIEW}; root.scrollTop += [...root.querySelectorAll('h4')][0].getBoundingClientRect().top - root.getBoundingClientRect().top; })()`);
    await page.evaluate(FRAME);
    assert.equal(await currentEntry(page), 'Place order flow', 'a deeper heading is in the one above');
    await page.evaluate(`${PREVIEW}.scrollTop = 0`);
    await page.evaluate(FRAME);
    assert.equal(await currentEntry(page), undefined);
    await assertClean(page);
  });

  const withProblems = (state, problems) => ({ ...state, document: { ...state.document, problems } });
  const PROBLEMS = [
    { severity: 'ERROR', kind: 'MODEL', message: 'no viable alternative', source: '../../models/bookings.zdl' },
    { severity: 'WARNING', kind: 'UNREACHED', message: 'no use case reaches BookingService.moveBooking' },
    { severity: 'WARNING', kind: 'SOURCE', message: 'there is no such file', source: 'gone.md' },
  ];

  test('the problems are under the index and not in the document, and each one opens its file (dos-r38)', async () => {
    const page = await openPage(iteration);
    assert.equal(await page.evaluate(`document.querySelector('.dossier-panel')`), null);
    await send(page, { revision: 2, ...withProblems(iteration, PROBLEMS) });
    assert.match(await page.evaluate(`document.querySelector('.dossier-panel summary').textContent`), /^3 problems, 1 error$/);
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.dossier-problems li')].map((one) => [one.textContent, one.querySelector('button') !== null])`), [
      ['Errorbookings.zdl: no viable alternative', true], ['Warningno use case reaches BookingService.moveBooking', false], ['Warninggone.md: there is no such file', false],
    ]);
    assert.doesNotMatch(await page.evaluate(`${PREVIEW}.textContent`), /no viable/);
    await click(page, `document.querySelector('.dossier-problems button')`);
    assert.deepEqual((await last(page, 'openSource')).payload, { path: '../../models/bookings.zdl' });
    await shot(page, 'problems');
    await assertClean(page);
  });

  test('it is compared with a version, and stopped, when the host can (dos-r14, dos-r40)', async () => {
    const page = await openPage(iteration);
    const buttons = () => page.evaluate(`[...document.querySelectorAll('.dossier-compare button')].map((one) => one.textContent)`);
    assert.deepEqual(await buttons(), [], 'the host does not say that it can');
    await send(page, { revision: 2, canCompare: true });
    assert.deepEqual(await buttons(), ['Compare with…']);
    await click(page, `document.querySelector('.dossier-compare button')`);
    assert.deepEqual(await last(page, 'compare'), { type: 'compare' });

    await send(page, { revision: 3, ...fixture('iteration-since'), since: { label: 'baseline/01-1' } });
    assert.deepEqual(await buttons(), ['Changes since baseline/01-1', 'Stop comparing']);
    assert.equal(await page.evaluate(`document.querySelector('.dossier-entry').textContent`), 'Changes since baseline/01-1', 'the first part');
    await shot(page, 'since');

    await page.evaluate(`document.querySelectorAll('.dossier-compare button')[1].focus()`);
    await press(page, 'Enter');
    assert.deepEqual(await last(page, 'stopComparing'), { type: 'stopComparing' });
    await send(page, { revision: 4, ...iteration, since: null });
    assert.deepEqual(await buttons(), ['Compare with…']);
    assert.equal(await page.evaluate(FOCUS), 'Compare with…');
    await assertClean(page);
  });

  test('the focus of the keyboard is never lost, nor taken', async () => {
    const page = await openPage(long);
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

    const folded = (size) => ({ ...iteration, document: { content: `${iteration.document.content}\n<details>\n<summary>Fields of Order (${size})</summary>\n\ntext\n\n</details>\n`, problems: [] } });
    await send(page, { ...folded(3), revision: 3 });
    await page.evaluate(`document.querySelector('.dossier-preview summary').focus()`);
    await send(page, { ...folded(4), revision: 4 });
    assert.equal(await page.evaluate(FOCUS), 'Fields of Order (4)');

    // The entry goes away.
    await page.evaluate(`${entry('Architecture decisions')}.focus()`);
    await send(page, { revision: 5, ...arcadia });
    assert.equal(await page.evaluate(FOCUS), 'Use cases');

    await click(page, `document.querySelector('.dossier-header h1')`);
    assert.equal(await page.evaluate(FOCUS), 'BODY');
    await send(page, { revision: 6, ...iteration });
    assert.equal(await page.evaluate(FOCUS), 'BODY', 'the user left the index');
    await assertClean(page);
  });

  test('nothing is exported while the host works on a newer document, and an error stays to be read', async () => {
    const page = await openPage();
    await send(page, { revision: 0, busy: true });
    assert.match(await page.evaluate('document.body.textContent'), /Reading the dossier/);
    await send(page, { revision: 1, ...project });
    await send(page, { revision: 1, busy: true });
    assert.match(await page.evaluate(`document.querySelector('.dossier-working').textContent`), /Updating/);
    assert.equal(await page.evaluate(`${EXPORT}.getAttribute('aria-disabled')`), 'true');
    await click(page, EXPORT);
    assert.equal(await page.evaluate(`document.querySelector('.dossier-export-menu')`), null);
    await send(page, { message: 'The models cannot be read' }, 'error');
    await send(page, { revision: 1, ...project });
    assert.match(await page.evaluate(`document.querySelector('[role=alert]').textContent`), /cannot be read/);
    await send(page, { revision: 2, ...project });
    assert.equal(await page.evaluate(`document.querySelector('[role=alert]')`), null);
    await exportAs(page, 'markdown');
    assert.equal((await sent(page, 'export')).length, 1);
    await assertClean(page);
  });

  test('a narrow page shows the document or the index, with everything in reach', async () => {
    for (const [width, height] of [[320, 640], [480, 480]]) {
      const page = await openPage(withProblems(iteration, PROBLEMS), { width, height });
      const visible = (selector) => page.evaluate(`document.querySelector('${selector}').checkVisibility({ visibilityProperty: true })`);
      assert.deepEqual([await visible('.dossier-index'), await visible('.dossier-preview')], [false, true]);
      await click(page, `document.querySelector('.dossier-views button')`);
      assert.deepEqual([await visible('.dossier-index'), await visible('.dossier-preview')], [true, false]);
      await click(page, `document.querySelector('.dossier-problems button')`);
      assert.equal((await sent(page, 'openSource')).length, 1);
      await shot(page, `narrow-index-${width}`);
      await page.evaluate(`${entry('Cancel a booking')}.focus()`);
      await press(page, 'Enter');
      assert.deepEqual([await visible('.dossier-index'), await visible('.dossier-preview')], [false, true]);
      assert.equal(await page.evaluate(`document.activeElement === document.querySelector('.dossier-preview')`), true, 'the keyboard goes where the user looks');
      await settled(page);
      assert.equal((await reading(page)).heading, 'Cancel a booking');
      assert.equal(await page.evaluate(`document.documentElement.scrollWidth <= innerWidth && document.querySelector('.dossier-page').scrollWidth <= innerWidth`), true);
      await shot(page, `narrow-document-${width}`);
      await assertClean(page);
      await browser.closePage(page);
    }
  });

  // ---- the preview

  test('only the diagrams around are drawn, and what is drawn above does not move the reader', async () => {
    const page = await openPage(long);
    assert.equal(page.requests.filter((url) => url.includes('mermaid')).length <= 1, true);
    await click(page, entry('Events'));
    await assertReading(page, { heading: 'Events', offset: 12 }, 'it goes there');
    assert.equal(await page.evaluate(`document.querySelector('.dossier-arrived').textContent`), 'Events');
    await settled(page);
    await assertReading(page, { heading: 'Events', offset: 12 }, 'what is drawn above');
    const total = await page.evaluate(`document.querySelectorAll('.dossier-diagram').length`);
    assert.equal(total, long.document.content.split('```mermaid').length - 1);
    assert.ok(await drawn(page) < total / 2, `${await drawn(page)} of ${total}`);
    await shot(page, 'preview');
    await assertClean(page);
  });

  test('the source of a diagram is copied as it is, without its fence', async () => {
    const page = await openPage(iteration);
    await page.waitFor(`document.querySelector('.dossier-diagram[data-state=drawn]')`);
    await page.evaluate(`Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.__copied = text; } }, configurable: true })`);
    const button = `document.querySelector('.dossier-figure:has(> .dossier-diagram[data-state=drawn]) > .dossier-copy')`;
    assert.equal(await page.evaluate(`${button}.textContent`), 'Copy Mermaid');
    await page.evaluate(`${button}.click()`);
    await page.waitFor(`${button}.textContent === 'Copied'`);
    const copied = await page.evaluate('window.__copied');
    assert.ok(iteration.document.content.includes(copied) && !copied.includes('`'.repeat(3)) && /^\S/.test(copied) && copied.includes('\n'), copied);
    await page.waitFor(`${button}.textContent === 'Copy Mermaid'`);
    await assertClean(page);
  });

  test('a new state keeps the line and the open blocks', async () => {
    const before4 = long.document.content.replace('#### `StockUnavailable`\n', '#### `StockUnavailable`\n\n<details>\n<summary>Notes (4)</summary>\n\nnotes\n\n</details>\n');
    const page = await openPage({ ...long, document: { content: before4, problems: [] } });
    await page.evaluate(`(() => { const root = ${PREVIEW}; root.scrollTop += [...root.querySelectorAll('h4')].find((one) => one.textContent === 'StockUnavailable').getBoundingClientRect().top - root.getBoundingClientRect().top - 12; })()`);
    await settled(page);
    const block = `document.querySelector('.dossier-preview details')`;
    await click(page, `${block}.querySelector('summary')`);
    await page.evaluate(`${PREVIEW}.scrollTop += 30`);
    const before = await reading(page);
    assert.equal(before.heading, 'StockUnavailable');
    await page.waitFor(`window.__svg = [...document.querySelectorAll('.dossier-preview section')].find((one) => one.querySelector('h4')?.textContent === 'StockUnavailable').querySelector('svg')`);

    await send(page, { ...long, revision: 2, document: { problems: [], content: without(before4, 'OrderCreated') } });
    await settled(page);
    assert.equal(await page.evaluate(`[...document.querySelectorAll('.dossier-preview h4')].some((one) => one.textContent === 'OrderCreated')`), false);
    await assertReading(page, before, 'a section above is gone');
    assert.equal(await page.evaluate(`${block}.open`), true);
    assert.equal(await page.evaluate('window.__svg.isConnected'), true, 'the diagram is not drawn again');

    // One more: the section is another one, and the reader does not notice.
    await send(page, { ...long, revision: 3, document: { problems: [], content: before4.replace('Notes (4)', 'Notes (5)') } });
    await settled(page);
    await assertReading(page, before, 'a section above is another one');
    assert.equal(await page.evaluate(`${block}.open`), true, 'the same block, though it says another number');

    // What was being read goes away: the next thing takes its place.
    await send(page, { ...long, revision: 4, document: { problems: [], content: without(before4, 'StockUnavailable') } });
    assert.equal((await reading(page)).heading, 'PaymentAuthorized');
    await assertClean(page);
  });

  test('every internal link of the document arrives, and one that leaves it goes to the host', async () => {
    const content = `${long.document.content}\n## Dirección de envío\n\n### Dirección de envío\n\n[again](#direccin-de-envo-1) [web](https://example.org/a?b=c) [mail](mailto:a@example.org) [file](../x.md) [upper](#NOWHERE)\n`;
    const page = await openPage({ ...iteration, document: { content, problems: [] } });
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

  test('an event model is drawn under its use case, and the names of the design ask for their diagram (dos-r26, dos-r36)', async () => {
    const page = await openPage(iteration);
    await page.waitFor(`document.querySelectorAll('.dossier-diagram[data-state=drawn]').length >= 2`);
    assert.equal(await page.evaluate(`document.querySelectorAll('.dossier-diagram[data-state=failed]').length`), 0);
    const boxes = await page.evaluate(`[...document.querySelectorAll('.dossier-diagram .em-box')].map((box) => [...box.querySelectorAll('text')].map((one) => one.textContent.replaceAll('\\u00a0', ' ').trim()))`);
    assert.deepEqual(boxes.slice(0, 3), [['NewBooking'], ['bookSlot', 'unitId: String'], ['BookingConfirmed']]);
    const link = (text) => `[...document.querySelectorAll('.dossier-preview a')].find((one) => one.textContent === ${JSON.stringify(text)})`;
    const opened = async (text) => { await click(page, link(text)); return (await last(page, 'openSource')).payload; };
    const path = '../../models/bookings.zdl';
    assert.deepEqual(await opened('bookSlot'), { path, fragment: 'L12', element: { kind: 'Command', name: 'BookingService.bookSlot' } });
    assert.deepEqual(await opened('Booking'), { path, fragment: 'L4', element: { kind: 'Aggregate', name: 'Booking' } });
    assert.deepEqual(await opened('BookingConfirmed'), { path, fragment: 'L20', element: { kind: 'Event', name: 'BookingConfirmed' } });
    assert.deepEqual(await opened('docs/models/bookings.zdl:4'), { path, fragment: 'L4' });
    assert.deepEqual(await opened('docs/use-cases/book-a-court.md'), { path: '../../use-cases/book-a-court.md' });
    await shot(page, 'event-model');

    // A model that is read from an address is a file too, and a title that is not of an element changes nothing.
    await send(page, { ...iteration, revision: 2, document: { problems: [], content: '# A\n\n[far](https://example.org/b/a%20b.zdl#L3 "Flow BuyFlow") [other](https://example.org/b "See this") [odd](x.zdl "Command a b")\n' } });
    assert.deepEqual(await opened('far'), { path: 'https://example.org/b/a%20b.zdl', fragment: 'L3', element: { kind: 'Flow', name: 'BuyFlow' } });
    await click(page, link('other'));
    assert.deepEqual((await last(page, 'openLink')).payload, { href: 'https://example.org/b' });
    assert.deepEqual(await opened('odd'), { path: 'x.zdl' });
    await assertClean(page);
  });

  test('a hostile document runs nothing and asks for nothing', async () => {
    const attack = 'window.__pwned = true';
    const content = ['# Hostile', '', `<script>${attack}</script>`, '', `<img src="http://evil.test/a.png" onerror="${attack}">`, '', `<details ontoggle="${attack}" open>`, '', '<details>', '<summary>Safe</summary>', '',
      `text <svg onload="${attack}">`, '', '</details>', '', `[a](javascript:${attack}) [b](command:workbench.action.quit) [c](file:///c:/x) ![i](http://evil.test/b.png) <http://evil.test/auto>`, '',
      '```mermaid', `%%{init: {"securityLevel": "loose", "htmlLabels": true, "themeCSS": "@import url(http://evil.test/c.css); * { background: url(http://evil.test/d.png) }"}}%%`, 'flowchart TD', `  a["<img src=http://evil.test/e.png onerror='${attack}'>"] --> b`, `  click a "javascript:${attack}"`, '  click b "http://evil.test/f"', '```', '',
      '```mermaid', 'not a diagram <b>at all</b>', '```', '', '## constructor', '', '## __proto__', '', '## forms', '', '[p](#proto) [f](#forms)', ''].join('\n');
    const page = await openPage({ ...iteration, title: '<img src=x onerror=1>', document: { content, problems: [{ severity: 'WARNING', kind: 'MODEL', message: '<b>bold</b>' }] } });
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
    const page = await openPage({ ...iteration, document: { content, problems: [] } });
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
    const page = await openPage({ ...iteration, document: { content: `# T\n\n\`\`\`mermaid\n${long}\n\`\`\`\n\n\`\`\`mermaid\n${chain(450, 90)}\n\`\`\`\n\n\`\`\`mermaid\n${fan}\n\`\`\`\n`, problems: [] } });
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
    const page = await openPage({ ...project, document: { content, problems: [] } });
    await exportAs(page, 'markdown');
    assert.deepEqual((await last(page, 'export')).payload, { format: 'markdown', content, links: { kind: 'relative' } });
    await assertClean(page);
  });

  test('Export is one menu of the page, with where the links go (dos-r33)', async () => {
    const page = await openPage(project);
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
    const block = '\n<details>\n<summary>Notes</summary>\n\n| a |\n| --- |\n| b |\n\n</details>\n';
    const page = await openPage({ ...long, document: { content: long.document.content + block, problems: [] } }, { theme: 'vscode-dark' });
    const started = Date.now();
    await exportAs(page, 'html');
    await page.waitFor(`document.querySelector('.dossier-exports progress')?.value > 2`);
    assert.match(await page.evaluate(`document.querySelector('.dossier-exports').textContent`), /Drawing diagrams, \d+ of 69/);
    await page.waitFor(`window.__sent.some((message) => message.type === 'export')`, { timeout: 60000 });
    const { format, content } = (await last(page, 'export')).payload;
    t.diagnostic(`HTML export of the dossier with its whole annex: ${Date.now() - started} ms, ${Math.round(content.length / 1024)} KB`);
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
    assert.deepEqual(facts, { svgs: 69, repeated: [], lost: [], dangling: [], folded: true, title: 'Arcadia Editions', background: 'rgb(255, 255, 255)', wide: false });
    assert.deepEqual(file.requests, [`${server.origin}/exported.html`]);
    assert.deepEqual(file.logEntries.map((entry) => entry.text), []);
    await shot(file, 'exported');

    const folded = `document.querySelector('details table')`;
    assert.ok(await file.evaluate(`${folded}.getBoundingClientRect().height === 0 || !${folded}.checkVisibility({ contentVisibilityAuto: true })`), 'folded on the screen');
    await file.send('Emulation.setEmulatedMedia', { media: 'print' });
    assert.ok(await file.evaluate(`${folded}.checkVisibility() && ${folded}.getBoundingClientRect().height > 0`), 'open on paper');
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
    const page = await openPage(long);
    await exportAs(page, 'html');
    await page.waitFor(`document.querySelector('.dossier-exports progress')?.value > 0`);
    await click(page, EXPORT);
    await page.waitFor(`document.querySelector('.dossier-said').textContent === 'Export cancelled.'`);
    await pause(300);
    assert.deepEqual(await sent(page, 'export'), []);

    await send(page, { ...iteration, revision: 2, document: { content: '# A\n\n```mermaid\nnot <a> diagram\n```\n\n```mermaid\nsequenceDiagram\n  A->>B: hi\n```\n', problems: [] } });
    await exportAs(page, 'html');
    await page.waitFor(`window.__sent.some((message) => message.type === 'export')`);
    const { content } = (await last(page, 'export')).payload;
    assert.match(content, /1 of 2 diagrams could not be drawn/);
    assert.match(content, /This diagram could not be drawn[\s\S]*not &lt;a&gt; diagram/);
    assert.match(await page.evaluate(`document.querySelector('.dossier-said').textContent`), /1 diagram could not be drawn/);
    await assertClean(page, { warnings: [/is exported as text/] });
  });

  test('Export design asks the host for the document with what was chosen (dos-r37)', async () => {
    const page = await openPage(iteration);
    const box = (name) => `document.querySelector('.dossier-export-menu [type=checkbox][name=${name}]')`;
    const SUBMIT = `document.querySelector('.dossier-export-menu [type=submit]')`;
    await click(page, EXPORT);
    assert.deepEqual(await page.evaluate(`[${box('design')}.checked, ${box('aggregates')}]`), [false, null]);
    await click(page, box('design'));
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.dossier-export-design input')].map((one) => [one.name, one.checked])`), [['aggregates', true], ['commands', false], ['events', false], ['apis', false]]);
    await shot(page, 'export-design');
    await click(page, box('aggregates'));
    assert.equal(await page.evaluate(`${SUBMIT}.getAttribute('aria-disabled')`), 'true', 'an annex with nothing');
    await click(page, box('aggregates'));
    await click(page, box('apis'));
    await click(page, `document.querySelector('.dossier-export-menu [name=format][value=markdown]')`);
    await click(page, SUBMIT);
    const design = { aggregates: true, commands: false, events: false, apis: true };
    assert.deepEqual((await last(page, 'designDocument')).payload, { request: 1, design });
    assert.equal(await page.evaluate(`${EXPORT}.textContent`), 'Cancel');
    assert.deepEqual(await sent(page, 'export'), []);

    // Cancelled: the answer that comes later is not wanted.
    await click(page, EXPORT);
    assert.equal(await page.evaluate(`document.querySelector('.dossier-said').textContent`), 'Export cancelled.');
    await send(page, { request: 1, content: 'late' }, 'designDocument');
    await click(page, EXPORT);
    await click(page, SUBMIT);
    assert.equal((await last(page, 'designDocument')).payload.request, 2);
    await send(page, { request: 1, content: 'late' }, 'designDocument');
    assert.deepEqual(await sent(page, 'export'), []);
    await send(page, { request: 2, content: iterationDesign.document.content }, 'designDocument');
    assert.deepEqual((await sent(page, 'export')).map((message) => message.payload), [{ format: 'markdown', content: iterationDesign.document.content, links: { kind: 'relative' } }]);
    assert.doesNotMatch(await page.evaluate(`${PREVIEW}.textContent`), /Design\s*Aggregates/, 'the document on the screen is the same');

    // The host cannot.
    await click(page, EXPORT);
    await click(page, SUBMIT);
    await send(page, { message: 'No server' }, 'error');
    assert.match(await page.evaluate(`document.querySelector('[role=alert]').textContent`), /No server/);
    assert.deepEqual([await page.evaluate(`${EXPORT}.textContent`), await page.evaluate(`document.querySelector('.dossier-said').textContent`)], ['Export', 'Nothing was exported.']);

    // As HTML, with its diagrams drawn.
    await exportAsWithDesign(page);
    await send(page, { request: 4, content: iterationDesign.document.content }, 'designDocument');
    await page.waitFor(`window.__sent.filter((message) => message.type === 'export').length === 2`);
    const { content } = (await last(page, 'export')).payload;
    assert.equal(content.match(/<figure/g).length, 4);
    assert.match(content, /<a [^>]*title="Command BookingService\.bookSlot"/, 'the title of a link stays');
    await assertClean(page);
  });

  // ---- themes and time

  test('the diagrams follow the theme', async () => {
    const page = await openPage(arcadia);
    await click(page, entry('Order'));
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
    const page = await openPage(long);
    await click(page, entry('Events'));
    await settled(page);
    const time = (action) => page.evaluate(`(async () => { const start = performance.now(); ${action}; await new Promise((done) => setTimeout(done)); await ${FRAME}; return Math.round(performance.now() - start); })()`);
    const go = await time(`${entry('Commands')}.click()`);
    const small = await time(`window.postMessage(${JSON.stringify({ type: 'state', payload: { ...long, revision: 2, document: { content: without(long.document.content, 'OrderCreated'), problems: [] } } })}, '*')`);
    const whole = await time(`window.postMessage(${JSON.stringify({ type: 'state', payload: { ...project, revision: 3 } })}, '*')`);
    const again = await time(`window.postMessage(${JSON.stringify({ type: 'state', payload: { ...long, revision: 4 } })}, '*')`);
    t.diagnostic(`${long.document.content.split('\n').length} lines: index to paint ${go} ms, one section less ${small} ms, a short document ${whole} ms, the long one again ${again} ms`);
    assert.ok(go < 400, `${go} ms`);
    assert.ok(small < 1000, `${small} ms`);
    await assertClean(page);
  });
});
