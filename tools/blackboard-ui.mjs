// Isolated browser smoke test. No real Gist or school requests are made.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1'));
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
    if (!file.startsWith(root + '/') && !file.startsWith(root + '\\')) throw new Error('path');
    const body = await readFile(file);
    res.setHeader('content-type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' })[extname(file)] || 'application/octet-stream');
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let result = { ok: false, reason: 'no-feed' };
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(base)) return route.continue();
      if (url.endsWith('/blackboard')) return route.fulfill({ json: result, headers: { 'access-control-allow-origin': '*' } });
      return route.abort();
    });
    await page.goto(base);
    await page.locator('#settingsBtn').click();
    await page.locator('#blackboardSyncBtn').click();
    await page.locator('#blackboardStatus').filter({ hasText: '尚未接入' }).waitFor();
    result = { ok: true, created: 1, updated: 0, skipped: 0, warnings: { invalid: 1, recurring: 0 } };
    await page.locator('#blackboardSyncBtn').click();
    await page.locator('#blackboardStatus').filter({ hasText: '新增 1 条' }).waitFor();
    assert.match(await page.locator('#blackboardStatus').innerText(), /1 条日期或字段无法识别/);
    assert.equal(await page.locator('#canvasSyncBtn').isEnabled(), true);
    assert.equal(await page.locator('#blackboardSyncBtn').isEnabled(), true);
    assert.deepEqual(errors, []);
    await mkdir(resolve(root, 'shots'), { recursive: true });
    await page.screenshot({ path: resolve(root, `shots/blackboard-${width}.png`) });
    console.log(`PASS Blackboard settings, no-feed, import and warning feedback at ${width}px`);
    await context.close();
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
