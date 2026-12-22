// noop exits (FX-R18): the page draws a NOOP node dashed with its label as written, the edge into it dashed,
// and a call edge labelled with the member it returns.
// Set ZENWAVE_SCREENSHOT_DIR to also save a screenshot of the diagram there.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findBrowser, launchBrowser } from './support/browser.mjs';
import { startServer } from './support/server.mjs';

const packageDirectory = fileURLToPath(new URL('../', import.meta.url));
const flow = JSON.parse(readFileSync(new URL('../../eventflow/test/fixtures/noop-flow.json', import.meta.url), 'utf8'));

const executable = findBrowser();
const requireBrowser = Boolean(process.env.CI) || process.env.ZENWAVE_REQUIRE_BROWSER === 'true';
const skip = executable
  ? false
  : 'no Chromium-based browser found; set ZENWAVE_TEST_BROWSER to run the webview browser tests';
if (!executable && requireBrowser) {
  throw new Error('No Chromium-based browser found, and CI requires the webview browser tests. Set ZENWAVE_TEST_BROWSER.');
}

const FAKE_VSCODE_API = `
  window.acquireVsCodeApi = function () {
    return { postMessage: () => undefined, getState: () => undefined, setState: () => undefined };
  };
`;
const post = (message) => `window.postMessage(${JSON.stringify(message)}, '*')`;

describe('EventFlow noop exits', { skip }, () => {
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

  test('a noop is a dashed node with its label as written, and a call shows what it returns', async () => {
    const page = await browser.newPage();
    try {
      await page.addInitScript(FAKE_VSCODE_API);
      await page.goto(`${server.origin}/webview/index.html`);
      await page.waitFor(`typeof window.renderBundle === 'function'`);
      await page.evaluate(post({
        type: 'renderBundle',
        payload: { flowGraph: flow, serviceGraph: null, viewMode: 'flow', diagramId: 'file:///flows/order.zfl#Order' },
      }));
      await page.waitFor(`document.querySelectorAll('.eventflow-noop-node').length === 2`);
      assert.deepEqual(
        await page.evaluate(`Array.from(document.querySelectorAll('.eventflow-noop-node')).map((el) => el.textContent).sort()`),
        ['noop', 'noop: already expired'],
      );
      assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('.eventflow-noop-node')).borderTopStyle`), 'dashed');
      assert.equal(await page.evaluate(`document.querySelectorAll('.eventflow-command-node').length`), 2);
      assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('.eventflow-command-node')).borderTopStyle`), 'solid');
      const labels = await page.evaluate(`Array.from(document.querySelectorAll('.eventflow-edge-label')).map((el) => el.textContent)`);
      assert.ok(labels.includes('returns StockReleased'), labels.join('|'));
      assert.ok(labels.includes('Order: not CREATED'), labels.join('|'));
      const dashes = await page.evaluate(`Object.fromEntries(Array.from(document.querySelectorAll('.react-flow__edge')).map((el) => [el.dataset.testid, getComputedStyle(el.querySelector('path')).strokeDasharray]))`);
      assert.notEqual(dashes['rf__edge-e3'], 'none', 'the causation edge into a noop is dashed');
      assert.equal(dashes['rf__edge-e4'], 'none', 'the call edge stays solid');

      if (process.env.ZENWAVE_SCREENSHOT_DIR) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        const shot = await page.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(path.join(process.env.ZENWAVE_SCREENSHOT_DIR, 'noop-flow.png'), Buffer.from(shot.data, 'base64'));
      }
    } finally {
      await browser.closePage(page);
    }
  });
});
