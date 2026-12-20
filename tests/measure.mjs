// Local QA only. Every run gets a new fixture database and fresh browser contexts.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit } from '@playwright/test';
import { application } from '../src/server/http.ts';
import { openService } from '../src/server/service.ts';

const output = mkdtempSync(join(tmpdir(), 'pv-measure-'));
const dir = join(output, 'fixture');
mkdirSync(dir, { mode: 0o700 });
const service = await openService({ mode: 'fixture', payment: 'fixture', dir });
const server = application(service, 'fixture');
const results = [];
console.log('Screens and measurements in', output);
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    const dest = join(output, engine.name());
    mkdirSync(dest);
    try {
      for (const [width, height] of [
        [320, 700],
        [360, 800],
        [390, 844],
        [705, 738],
        [768, 1024],
        [1280, 720],
        [1440, 900],
      ]) {
        for (const lang of ['en', 'ru']) {
          const hasTouch = width <= 768;
          const page = await browser.newPage({
            viewport: { width, height },
            hasTouch,
            locale: lang === 'ru' ? 'ru-RU' : 'en-GB',
            timezoneId: 'Asia/Almaty',
          });
          page.setDefaultTimeout(8000);
          let problems = 0;
          let shot = false;
          let screenshotCsp = 0;
          let bytes = 0;
          const initial = [];
          page.on('pageerror', () => problems++);
          page.on('console', (msg) => {
            if (msg.type() !== 'error') return;
            // WebKit's Playwright driver toggles an inline stylesheet while
            // taking a screenshot. Count that blocked insertion separately.
            if (
              shot &&
              engine === webkit &&
              msg.text() ===
                "Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive of the Content Security Policy."
            )
              screenshotCsp++;
            else problems++;
          });
          page.on('request', (req) => {
            if (!req.url().startsWith(url) || req.method() !== 'GET') problems++;
          });
          const receive = (res) =>
            initial.push(
              res.body().then((body) => {
                bytes += body.length;
              }),
            );
          page.on('response', receive);
          await page.addInitScript(() => {
            // First animation frame with a usable primary action, relative to navigation.
            const ready = () => {
              const cta = document.querySelector('button.compare-action:enabled');
              if (cta && cta.offsetHeight > 0) performance.mark('pv-usable');
              else requestAnimationFrame(ready);
            };
            requestAnimationFrame(ready);
          });
          // Standalone evidence reader, also opened from the publication’s origin.
          await page.goto(`${url}/#receipt`);
          await page.waitForFunction(() => performance.getEntriesByName('pv-usable').length === 1);
          await page.evaluate(() => document.fonts.ready);
          await page.waitForLoadState('networkidle');
          page.off('response', receive);
          await Promise.all(initial);
          const stats = await page.evaluate(() => {
            const box = (selector) => document.querySelector(selector).getBoundingClientRect();
            const button = box('button.compare-action');
            return {
              usableMs: Math.round(performance.getEntriesByName('pv-usable')[0].startTime),
              buttonHeight: button.height,
              y: button.y,
              rowBottom: box('.sequence li:last-child').bottom,
              upperLeft: box('.author').top,
              sourceTop: box('.edition').top,
              rows: document.querySelectorAll('.sequence li').length,
              firstViewEmpty:
                !document.querySelector('.series-result').textContent.trim() &&
                !document.querySelector('.gap,.decision'),
              bodySize: parseFloat(getComputedStyle(document.querySelector('.scope-line p')).fontSize),
              header: document.querySelector('.topbar').offsetHeight,
              headingFont: getComputedStyle(document.querySelector('h1')).fontFamily.split(',')[0],
              fonts: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
            };
          });
          assert.ok(stats.buttonHeight >= 44 && stats.y + stats.buttonHeight <= height);
          assert.ok(stats.rowBottom <= height && stats.upperLeft >= 0 && stats.sourceTop >= 0);
          assert.ok(stats.firstViewEmpty && stats.rows === 2);
          if (width === 390) assert.ok(stats.header <= 64 && stats.bodySize >= 15);
          const act = async (selector) => {
            const element = page.locator(selector);
            if (hasTouch) await element.tap();
            else await element.click();
          };
          const capture = async (name, fullPage = false) => {
            assert.equal(
              await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
              false,
            );
            if (process.argv.includes('--no-screens')) return;
            shot = true;
            const count = screenshotCsp;
            await page.screenshot({
              path: join(dest, `${width}-${lang}-${name}.png`),
              caret: 'initial',
              fullPage,
            });
            shot = false;
            assert.ok(screenshotCsp - count <= 1);
          };
          // First requestAnimationFrame observing the new result after a trusted
          // click. No timers in production and no screenshots while sampling.
          async function timeAction(selector, indication) {
            await page.evaluate(
              ({ selector, indication }) => {
                window.pvLatency = null;
                document.querySelector(selector).addEventListener(
                  'click',
                  () => {
                    const activated = performance.now();
                    function ready() {
                      if (document.querySelector(indication))
                        window.pvLatency = performance.now() - activated;
                      else requestAnimationFrame(ready);
                    }
                    requestAnimationFrame(ready);
                  },
                  { once: true, capture: true },
                );
              },
              { selector, indication },
            );
            await act(selector);
            await page.waitForFunction(() => window.pvLatency !== null);
            return page.evaluate(() => window.pvLatency);
          }
          await capture('start');
          const listMs = await timeAction('.compare-action', '.gap .copy-slot');
          await page.locator('.price-toggle').waitFor();
          await capture('gap');
          const toggleMs = await timeAction('.price-toggle', '.price-toggle[aria-expanded="true"]');
          await page.locator('.local-value').waitFor();
          await page.evaluate(() =>
            Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))),
          );
          const y2 = (await page.locator('.compare-action').boundingBox()).y;
          const centBox = await page.locator('.experiment').boundingBox();
          const afterRow = await page.locator('.sequence li:last-child').boundingBox();
          const scrollAfterList = await page.evaluate(() => scrollY);
          await capture('open');
          await page.locator('.experiment').scrollIntoViewIfNeeded();
          // Measure the edit only. No screenshots or video during frame sampling.
          await page.evaluate(() => {
            const stamps = [];
            window.pvFrames = stamps;
            document.querySelector('.experiment').addEventListener(
              'click',
              () => {
                window.pvClick = performance.now();
              },
              { once: true, capture: true },
            );
            const frame = (t) => {
              stamps.push(t);
              if (t - stamps[0] < 1800) requestAnimationFrame(frame);
            };
            requestAnimationFrame(frame);
          });
          await page.waitForFunction(() => window.pvFrames.length >= 10);
          const priceMs = await timeAction('.experiment', '.local-value .digit.changed');
          const frame = await page.evaluate(async () => {
            const start = window.pvClick;
            await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)));
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            const values = window.pvFrames;
            const spans = values.slice(1).map((t, i) => t - values[i]);
            const normal = spans.slice(0, 9).sort((a, b) => a - b)[4];
            const observed = spans.filter((_, i) => values[i + 1] >= start);
            return {
              baselineMs: +normal.toFixed(2),
              samples: observed.length,
              gaps: observed.filter((x) => x > normal * 1.5).length,
              maxMs: +Math.max(...observed).toFixed(2),
            };
          });
          assert.ok(frame.samples > 0 && frame.baselineMs > 0);
          await capture('cent');
          await capture('comparison', true);
          await act('.compare-action');
          await page.locator('.sequence .gap').waitFor({ state: 'detached' });
          await act('.experiment');
          await page.locator('.digit.changed').waitFor({ state: 'detached' });
          if (await page.locator('.icon.menu').isVisible()) await act('.icon.menu');
          await act(
            lang === 'ru'
              ? 'nav:visible button:text-is("Создать")'
              : 'nav:visible button:text-is("Create")',
          );
          await page.locator('.compose .paper').waitFor();
          await page.evaluate(() => document.fonts.ready);
          await capture('draft', true);
          await act('.compose .main-cta');
          await page.locator('.review .paper').waitFor();
          await page.evaluate(() =>
            Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))),
          );
          await capture('prepared', true);
          const result = {
            engine: engine.name(),
            version: browser.version(),
            width,
            height,
            lang,
            bytes,
            requests: initial.length,
            problems,
            screenshotCsp,
            ...stats,
            y2,
            listMs,
            toggleMs,
            priceMs,
            centBottom: centBox.y + centBox.height,
            rowShift: Math.abs(afterRow.y + afterRow.height - stats.rowBottom),
            scrollAfterList,
            frame,
          };
          assert.equal(result.height, height);
          assert.ok(
            y2 >= 0 && y2 + result.buttonHeight <= height && result.rowShift < 1 && !scrollAfterList,
            JSON.stringify(result),
          );
          if (width >= 390) assert.ok(result.centBottom <= height, JSON.stringify(result));
          results.push(result);
          console.log(engine.name(), width, lang, stats.usableMs, bytes, frame.gaps, problems);
          await page.close();
        }
      }
    } finally {
      await browser.close();
    }
  }
  writeFileSync(join(output, 'results.json'), JSON.stringify(results, null, 2));
  const slow = results.filter((r) => r.listMs > 80 || r.toggleMs > 80 || r.priceMs > 80);
  console.log(
    'Over 80 ms',
    slow.map(({ engine, width, lang, listMs, toggleMs, priceMs }) => ({
      engine,
      width,
      lang,
      listMs,
      toggleMs,
      priceMs,
    })),
  );
  assert.equal(slow.length, 0);
  assert.equal(
    results.reduce((n, r) => n + r.problems, 0),
    0,
  );
} finally {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  service.close();
  rmSync(dir, { recursive: true, force: true });
}
