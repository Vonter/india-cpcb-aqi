import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
const phase = process.argv[2] ?? 'before';
if (!['before', 'after'].includes(phase)) throw new Error('Use before or after');
const root = process.env.VIZ_URL ?? 'http://localhost:5173';
const run = process.env.SCREENSHOT_RUN ?? '2026-12-12';
if (!/^[a-zA-Z0-9_-]+$/.test(run)) throw new Error('Use a simple folder name for SCREENSHOT_RUN');
const directory = resolve('screenshots', run, phase);
if (phase === 'before' && existsSync(directory + '/index.json'))
	throw new Error('Before captures already exist; choose a new SCREENSHOT_RUN to preserve them.');
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome' });
const captures = [
	['state-desktop', '/', 1440, 1000],
	['city-desktop', '/city?state=Delhi', 1440, 1000],
	['station-desktop', '/station?state=Delhi', 1440, 1000],
	['monthly-desktop', '/?state=Delhi&interval=month&start=2026-01-01&end=2026-11-30', 1440, 1000],
	[
		'compare-desktop',
		'/compare?by=state&state=Delhi&state=Maharashtra&state=Karnataka',
		1440,
		1000
	],
	['pollutant-desktop', '/station?state=Delhi&metric=PM2.5', 1440, 1000],
	['state-mobile', '/', 390, 844],
	['compare-mobile', '/compare?by=state&state=Delhi&state=Maharashtra&state=Karnataka', 390, 844]
];
const errors = [];
const index = [];
try {
	for (const [name, path, width, height] of captures) {
		const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
		page.on('pageerror', (e) => errors.push({ page: name, error: e.message }));
		await page.goto(root + path);
		await page.waitForFunction(
			() => document.querySelector('main')?.getAttribute('data-query-state') === 'ready',
			{},
			{ timeout: 60000 }
		);
		await page.locator('.charts').waitFor();
		await page.evaluate(() => document.fonts.ready);
		await page.screenshot({
			path: directory + '/' + name + '.png',
			fullPage: true,
			animations: 'disabled'
		});
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth > innerWidth + 1
		);
		index.push({ file: name + '.png', url: page.url(), viewport: { width, height }, overflow });
		console.log('Saved', phase, name, overflow ? 'OVERFLOW' : '');
		await page.close();
	}
	await writeFile(
		directory + '/index.json',
		JSON.stringify(
			{
				captured: new Date().toISOString(),
				commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
				phase,
				captures: index,
				errors
			},
			null,
			'\t'
		) + '\n'
	);
	if (errors.length) throw new Error(JSON.stringify(errors));
} finally {
	await browser.close();
}
