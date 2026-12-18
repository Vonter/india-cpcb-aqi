import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch({
	channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
	headless: true
});
const root = process.env.VIZ_URL || 'http://127.0.0.1:4173';
const page = await browser.newPage({
	viewport: { width: 1440, height: 1000 },
	timezoneId: 'America/New_York'
});
const failures = [];
page.on('pageerror', (e) => failures.push(e.message));
const ready = () => page.locator('main[data-query-state="ready"]').waitFor({ timeout: 60000 });
try {
	await page.goto(
		root + '/station?metric=AQI&state=Delhi&start=2026-11-01&end=2026-11-07&interval=hour'
	);
	await ready();
	assert.equal(await page.getByLabel('Time resolution').inputValue(), 'hour');
	assert.equal(
		await page.getByRole('group', { name: 'Date by hour heatmap in IST', exact: true }).count(),
		1
	);
	assert.equal(await page.locator('.hour-cell').count(), 168);
	assert.ok((await page.locator('circle[data-period*="T"]').count()) > 0);
	await page.screenshot({ path: '/tmp/aqi-hourly-desktop.png', fullPage: true });
	await page.getByLabel('From hour (IST)', { exact: true }).selectOption('22');
	await page.waitForURL((url) => url.searchParams.get('fromHour') === '22');
	await ready();
	await page.getByLabel('Until hour (IST)', { exact: true }).selectOption('6');
	await page.waitForURL((url) => url.searchParams.get('toHour') === '6');
	await page.waitForFunction(() => {
		const nodes = [...document.querySelectorAll('.timeline-panel circle[data-period]')];
		return (
			nodes.length > 0 &&
			nodes.every((n) => {
				const h = Number(n.getAttribute('data-period').slice(11, 13));
				return h >= 22 || h < 6;
			})
		);
	});
	await ready();
	assert.ok(new URL(page.url()).searchParams.get('fromHour') === '22');
	const times = await page
		.locator('.timeline-panel circle[data-period]')
		.evaluateAll((nodes) => nodes.map((n) => Number(n.getAttribute('data-period').slice(11, 13))));
	assert.ok(times.length > 0 && times.every((h) => h >= 22 || h < 6));
	await page.getByLabel('Time resolution').selectOption('day');
	await page.waitForURL((url) => url.searchParams.get('interval') === 'day');
	await ready();
	assert.ok(
		(await page.locator('.hour-cell').count()) > 0,
		'Time filters retain hourly patterns with daily charts'
	);
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Hourly CSV', exact: true }).click();
	assert.match((await download).suggestedFilename(), /hourly/);
	assert.equal(await page.getByRole('button', { name: 'Next period', exact: true }).count(), 0);
	await page.goto(
		root + '/station?metric=PM2.5&state=Delhi&start=2026-12-01&end=2026-12-03&interval=hour'
	);
	await ready();
	const keys = await page
		.locator('.timeline-panel circle[data-period]')
		.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-period')));
	assert.ok(
		keys.length > 0 && keys.every((k) => k.slice(14, 16) === '30'),
		'Source minutes survive browser timezone changes'
	);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.screenshot({ path: '/tmp/aqi-hourly-mobile.png', fullPage: true });
	assert.ok(
		await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
		'No page-wide overflow'
	);
	await page.goto(root + '/?interval=hour&start=2025-01-01&end=2025-12-31');
	await page.getByRole('alert').filter({ hasText: '31 days' }).waitFor({ timeout: 60000 });
	await page.getByLabel('Time resolution').selectOption('day');
	await ready();
	assert.equal(
		await page.locator('.hourly-patterns').count(),
		0,
		'Broad ordinary queries use daily tiles'
	);
	assert.deepEqual(failures, []);
	console.log(
		'PASS hourly controls, overnight filters, charts, CSV, history, source minutes, range guard, mobile overflow'
	);
} finally {
	await browser.close();
}
