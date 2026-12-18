import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const manifest = JSON.parse(readFileSync('static/data/manifest.json', 'utf8'));
const root = process.env.VIZ_URL ?? 'http://localhost:5173';
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome' });
const errors = [];
const query = '?start=2026-11-01&end=2026-11-30';
try {
	const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
	page.on('pageerror', (e) => errors.push(e.message));
	const ready = () =>
		page.waitForFunction(() => document.querySelector('main')?.dataset.queryState === 'ready');
	async function fill(name, param, value) {
		await page.getByRole('textbox', { name, exact: true }).fill(value);
		await page.waitForURL((url) => url.searchParams.get(param) === (value || null));
	}
	await page.goto(root + '/');
	await ready();
	assert.equal(await page.getByRole('textbox', { name: 'From date' }).inputValue(), '2025-12-01');
	assert.equal(await page.getByRole('textbox', { name: 'To date' }).inputValue(), '2026-11-30');
	assert.equal(await page.locator('details.data-table').count(), 0);
	assert.equal(await page.getByText('Data table', { exact: true }).count(), 0);
	assert.ok((await page.locator('.ranking li').count()) > 10);
	assert.equal(await page.locator('.ranking li').count(), await page.locator('tbody tr').count());
	assert.equal(await page.locator('.heatmap a').count(), await page.locator('.ranking li').count());
	assert.equal(
		await page.getByRole('button', { name: 'day', exact: true }).getAttribute('aria-pressed'),
		'true'
	);
	console.log('PASS one-year defaults and complete state lists');
	const filterToggle = page.getByRole('button', { name: 'Filters', exact: true });
	const cityFilter = page.getByRole('combobox', { name: 'City', exact: true });
	for (const width of [1440, 390]) {
		await page.setViewportSize({ width, height: 1000 });
		if (width === 390) {
			assert.equal(await filterToggle.getAttribute('aria-expanded'), 'false');
			assert.equal(await cityFilter.isVisible(), false);
			await page.evaluate(() => window.scrollTo(0, 400));
			assert.equal((await filterToggle.boundingBox()).y, 0, 'Filters stick while scrolling');
			await filterToggle.click();
			assert.equal(await filterToggle.getAttribute('aria-expanded'), 'true');
		} else {
			assert.equal(await filterToggle.isVisible(), false);
		}
		await cityFilter.fill('Shimla');
		const detail = page
			.getByRole('listbox', { name: 'City', exact: true })
			.locator('small')
			.filter({ hasText: 'Himachal Pradesh' })
			.first();
		await detail.waitFor();
		const metrics = await detail.evaluate((el) => {
			const style = getComputedStyle(el),
				box = el.getBoundingClientRect(),
				option = el.closest('li').getBoundingClientRect();
			const ranges = [];
			const text = el.firstChild;
			for (let i = 0; i < text.textContent.length; i++) {
				if (text.textContent[i] === ' ') continue;
				const r = document.createRange();
				r.setStart(text, i);
				r.setEnd(text, i + 1);
				ranges.push(r.getBoundingClientRect());
			}
			const lines = new Map();
			for (const r of ranges) lines.set(r.top, Math.max(lines.get(r.top) ?? 0, r.right));
			return {
				align: style.textAlign,
				right: box.right,
				optionRight: option.right,
				padding: parseFloat(getComputedStyle(el.closest('li')).paddingRight),
				lines: [...lines.values()]
			};
		});
		assert.equal(metrics.align, 'right');
		assert.ok(Math.abs(metrics.right - (metrics.optionRight - metrics.padding)) < 2);
		assert.ok(
			metrics.lines.every((right) => Math.abs(right - metrics.right) < 2),
			'Wrapped state-name lines share the same right edge'
		);
		await cityFilter.press('Escape');
		if (width === 390) {
			await filterToggle.click();
			assert.equal(await cityFilter.isVisible(), false);
			await page.evaluate(() => window.scrollTo(0, 0));
		}
	}
	await page.setViewportSize({ width: 1440, height: 1000 });
	console.log('PASS sticky mobile filters and right-aligned place names in dropdowns');

	const defaultCities = [
		'Maharashtra|Mumbai',
		'Delhi|Delhi',
		'West Bengal|Kolkata',
		'Tamil Nadu|Chennai',
		'Karnataka|Bengaluru',
		'Telangana|Hyderabad',
		'Gujarat|Ahmedabad',
		'Maharashtra|Pune',
		'Gujarat|Surat',
		'Rajasthan|Jaipur'
	];
	await page.goto(root + '/compare');
	await ready();
	assert.equal(new URL(page.url()).searchParams.get('by'), 'city');
	assert.deepEqual(new URL(page.url()).searchParams.getAll('city'), defaultCities);
	assert.equal(await page.locator('.location-profile').count(), 10);
	assert.equal(
		await page.getByRole('button', { name: 'day', exact: true }).getAttribute('aria-pressed'),
		'true'
	);
	assert.deepEqual(await page.locator('.charts>section h2').allInnerTexts(), [
		'Mean AQI by city',
		'Station AQI distribution by city',
		'AQI over time',
		'AQI trends by city'
	]);
	assert.equal(await page.locator('.comparison-row').count(), 10);
	const scores = await page
		.locator('.comparison-row')
		.evaluateAll((nodes) => nodes.map((node) => Number(node.dataset.score)));
	assert.deepEqual(
		scores,
		[...scores].sort((a, b) => b - a)
	);
	assert.equal(await page.locator('.compare-points polyline,.compare-points path').count(), 0);
	const point = page.locator('.comparison-row').first().locator('circle').first();
	await point.waitFor();
	assert.match(await point.getAttribute('data-period'), /^\d{4}-\d{2}-\d{2}$/);
	await point.focus();
	await page.locator('.chart-tooltip.visible').waitFor();
	assert.equal(await page.locator('.chart-tooltip.visible strong').count(), 1);
	assert.doesNotMatch(
		await page.locator('.chart-tooltip.visible').innerText(),
		/\b(?:readings|stations)\b/i
	);
	await fill('Search time-series locations', 'points', 'Mumbai');
	assert.equal(await page.locator('.comparison-row').count(), 1);
	assert.equal(await page.locator('.location-profile').count(), 10);
	await fill('Search time-series locations', 'points', '');
	await page.getByRole('button', { name: 'month', exact: true }).click();
	await page.waitForURL((url) => url.searchParams.get('interval') === 'month');
	await ready();
	await page.waitForFunction(
		() =>
			document.querySelector('.comparison-row circle')?.getAttribute('data-period')?.length === 7
	);
	await page.reload();
	await ready();
	assert.equal(
		await page.getByRole('button', { name: 'month', exact: true }).getAttribute('aria-pressed'),
		'true'
	);
	console.log(
		'PASS restored daily point comparison, descending AQI order, tooltips, independent search and monthly links'
	);

	assert.equal(await page.locator('.charts>section').count(), 4);
	assert.equal(
		await page
			.locator('.overview-panel,.timeline-panel,.distribution-panel,.heatmap-panel')
			.count(),
		0
	);
	assert.equal(await page.locator('.data-table').count(), 1);
	const chartStations = await page
		.locator('.station-share')
		.evaluateAll((nodes) =>
			nodes.reduce((sum, node) => sum + Number(node.getAttribute('data-count')), 0)
		);
	assert.equal(
		chartStations,
		Number((await page.locator('.summary-count strong').innerText()).replaceAll(',', ''))
	);
	assert.equal(await page.locator('.comparison-value,.dot-score').count(), 0);

	assert.equal(await page.locator('.selected-options').count(), 0);
	assert.equal(
		await page.getByRole('combobox', { name: 'City', exact: true }).inputValue(),
		'10 selected'
	);
	assert.ok(
		(
			await page.getByRole('combobox', { name: 'City', exact: true }).getAttribute('title')
		).includes('Mumbai')
	);
	await page.reload();
	await ready();
	assert.deepEqual(new URL(page.url()).searchParams.getAll('city'), defaultCities);
	await page.goto(root + '/station' + query + '&state=Delhi&metric=PM2.5&station=site_105');
	await ready();
	await page.getByRole('link', { name: 'Compare', exact: true }).click();
	await page.waitForURL((url) => url.pathname === '/compare');
	await ready();
	const selection = new URL(page.url()).searchParams;
	assert.deepEqual(selection.getAll('city'), defaultCities);
	assert.equal(selection.get('by'), 'city');
	assert.equal(selection.get('interval'), 'day');
	assert.equal(selection.get('metric'), 'PM2.5');
	assert.equal(selection.get('start'), '2026-11-01');
	assert.equal(selection.get('end'), '2026-11-30');
	assert.equal(selection.has('state'), false);
	assert.equal(selection.has('station'), false);
	await page.goto(root + '/compare' + query + '&by=city&city=Delhi%7CDelhi');
	await ready();
	assert.deepEqual(new URL(page.url()).searchParams.getAll('city'), ['Delhi|Delhi']);
	assert.equal(await page.locator('.location-profile').count(), 1);
	await page.getByRole('combobox', { name: 'City', exact: true }).click();
	await page.getByRole('option', { name: 'All cities', exact: true }).click();
	await page.waitForURL((url) => !url.searchParams.has('city'));
	await ready();
	assert.ok(
		(await page.locator('.location-profile').count()) > 10,
		'Clearing cities is not automatically reseeded'
	);
	await page.goto(root + '/');
	await ready();
	console.log(
		'PASS top-ten city Compare defaults, navigation, reload, custom links and clearing selection'
	);

	const heatmapNames = () =>
		page
			.locator('.heatmap a')
			.evaluateAll((nodes) =>
				nodes.map((node) => node.getAttribute('aria-label').replace(/^Explore /, ''))
			);
	const defaultOrder = await heatmapNames();
	await page.getByRole('button', { name: 'State: sort alphabetically', exact: true }).click();
	await page.waitForURL((url) => url.searchParams.get('patternsort') === 'asc');
	assert.deepEqual(
		await heatmapNames(),
		[...defaultOrder].sort((a, b) => a.localeCompare(b, 'en-IN', { sensitivity: 'base' }))
	);
	assert.equal(await page.locator('.heatmap-column-header').getAttribute('aria-sort'), 'ascending');
	await page
		.getByRole('button', { name: 'State: sort in reverse alphabetical order', exact: true })
		.press('Enter');
	await page.waitForURL((url) => url.searchParams.get('patternsort') === 'desc');
	assert.deepEqual(
		await heatmapNames(),
		[...defaultOrder].sort((a, b) => b.localeCompare(a, 'en-IN', { sensitivity: 'base' }))
	);
	await page.reload();
	await ready();
	assert.equal(
		await page.locator('.heatmap-column-header').getAttribute('aria-sort'),
		'descending'
	);
	await page.getByRole('button', { name: 'State: restore default order', exact: true }).click();
	await page.waitForURL((url) => !url.searchParams.has('patternsort'));
	assert.deepEqual(await heatmapNames(), defaultOrder);
	assert.equal(await page.locator('.heatmap-column-header').getAttribute('aria-sort'), 'none');
	console.log(
		'PASS heatmap column heading cycles alphabetical, reverse and default, with keyboard and URL restoration'
	);

	await page.goto(root + '/city' + query);
	await ready();
	assert.equal(
		await page.getByRole('button', { name: 'day', exact: true }).getAttribute('aria-pressed'),
		'true'
	);
	await page.goto(root + '/station' + query);
	await ready();
	assert.equal(
		await page.getByRole('button', { name: 'day', exact: true }).getAttribute('aria-pressed'),
		'true'
	);
	await ready();
	assert.ok((await page.locator('.ranking li').count()) > 150);
	assert.equal(await page.locator('tbody tr').count(), await page.locator('.ranking li').count());
	const totalStations = await page.locator('tbody tr').count();
	const stationBins = await page
		.locator('.distribution-plot rect')
		.evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-tooltip')));
	assert.equal(
		stationBins.reduce(
			(sum, text) => sum + Number(text.match(/\n([\d,]+) stations?/)[1].replaceAll(',', '')),
			0
		),
		totalStations
	);
	console.log('PASS full station list and one count per reporting station');
	await fill('Search locations', 'locations', 'Delhi');
	const names = await page.locator('.ranking .rank-label').allInnerTexts();
	const delhiIds = manifest.stations.filter((s) => s.state === 'Delhi');
	assert.ok(names.length > 10);
	assert.ok(
		names.every((name) =>
			delhiIds.some((s) => s.name.replace(/\s+/g, ' ').trim() === name.replace(/\s+/g, ' ').trim())
		),
		JSON.stringify(names.filter((name) => !delhiIds.some((s) => s.name === name)))
	);
	await fill('Search temporal locations', 'patterns', 'Delhi');
	assert.equal(await page.locator('.heatmap a').count(), names.length);
	await fill('Filter table', 'q', 'Delhi');
	assert.equal(await page.locator('tbody .row-link').count(), names.length);
	const exact = names[0];
	await fill('Search locations', 'locations', exact);
	assert.equal(await page.locator('.ranking li').count(), 1);
	await page.locator('.ranking button').first().hover();
	await page.locator('.chart-tooltip.visible').waitFor();
	assert.ok((await page.locator('.chart-tooltip.visible').innerText()).includes(exact));
	await page.keyboard.press('Escape');
	assert.equal(await page.locator('.chart-tooltip.visible').count(), 0);
	const dropdown = page.getByRole('combobox', { name: 'Station', exact: true });
	await dropdown.fill('Delhi');
	const options = await page.getByRole('option').allInnerTexts();
	assert.ok(options.length >= delhiIds.length, 'Station picker finds every Delhi station');
	await dropdown.press('Escape');
	console.log(
		'PASS station/state/city metadata search in every location section and tooltip dismissal'
	);

	await page.goto(root + '/station' + query + '&locations=Bengaluru');
	await ready();
	const cityNames = await page.locator('.ranking .rank-label').allInnerTexts();
	assert.ok(cityNames.length > 5);
	assert.ok(
		cityNames.every((name) =>
			manifest.stations.some(
				(s) =>
					s.city === 'Bengaluru' &&
					s.name.replace(/\s+/g, ' ').trim() === name.replace(/\s+/g, ' ').trim()
			)
		)
	);
	console.log('PASS exact city search returns its reporting stations');
	await page.goto(root + '/compare' + query + '&by=state');
	await ready();
	assert.ok((await page.locator('.location-profile').count()) > 8);
	await fill('Search locations', 'locations', 'Maharashtra');
	assert.equal(await page.locator('.location-profile').count(), 1);
	await page.locator('.station-share').first().focus();
	await page.locator('.chart-tooltip.visible').waitFor();
	assert.match(await page.locator('.chart-tooltip.visible').innerText(), /Maharashtra/);
	await page.goto(
		root + '/compare' + query + '&by=station&state=Delhi&state=Maharashtra&state=Karnataka'
	);
	await ready();
	assert.ok((await page.locator('.location-profile').count()) > 8);
	assert.equal(await page.locator('.selected-options').count(), 0);
	assert.equal(
		await page.getByRole('combobox', { name: 'State', exact: true }).inputValue(),
		'3 selected'
	);
	console.log(
		'PASS full comparison list, per-location charts and compact multi-selection summaries'
	);

	await page.goto(root + '/compare' + query + '&by=city&metric=PM2.5&state=Maharashtra');
	await ready();
	assert.equal(await page.locator('.charts>section').count(), 4);
	assert.equal(await page.locator('.station-boxplot').count(), 0);
	assert.ok((await page.locator('.station-share').count()) > 1);
	const boxStations = await page
		.locator('.station-share')
		.evaluateAll((nodes) =>
			nodes.reduce((sum, node) => sum + Number(node.getAttribute('data-count')), 0)
		);
	assert.equal(
		boxStations,
		Number((await page.locator('.summary-count strong').innerText()).replaceAll(',', ''))
	);
	await page.locator('.station-share').first().focus();
	await page.locator('.chart-tooltip.visible').waitFor();
	assert.match(await page.locator('.chart-tooltip.visible').innerText(), /stations/);
	for (const width of [390, 768]) {
		await page.setViewportSize({ width, height: 1000 });
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
	}
	await page.setViewportSize({ width: 1440, height: 1000 });
	console.log(
		'PASS Compare charts and table, normalized location profiles, concentration spread and mobile layout'
	);
	await page.goto(root + '/station?metric=CO');
	await ready();
	const end = manifest.coverage.CO.end;
	assert.equal(await page.getByRole('textbox', { name: 'To date' }).inputValue(), end);
	assert.equal(
		await page.getByRole('heading', { name: 'Reported hours by station', exact: true }).count(),
		0
	);
	const counts = () =>
		page
			.locator('.distribution-plot rect')
			.evaluateAll((nodes) =>
				nodes.reduce((sum, node) => sum + Number(node.getAttribute('data-count')), 0)
			);
	assert.equal(
		await counts(),
		await page.locator('tbody tr').count(),
		'All reporting stations counted once'
	);
	const expectedDelhi = await page
		.locator('tbody .row-link')
		.evaluateAll(
			(nodes, stations) =>
				nodes.filter((node) =>
					stations.some(
						(s) =>
							s.state === 'Delhi' &&
							s.name.replace(/\s+/g, ' ').trim() === node.textContent.replace(/\s+/g, ' ').trim()
					)
				).length,
			manifest.stations
		);
	await fill('Search distribution locations', 'distribution', 'Delhi');
	assert.ok(expectedDelhi > 10);
	assert.equal(await counts(), expectedDelhi);
	const bar = page.locator('.distribution-plot rect').first();
	await bar.focus();
	await page.locator('.chart-tooltip.visible').waitFor();
	assert.match(await page.locator('.chart-tooltip.visible').innerText(), /[\d,]+ stations/);
	assert.ok((await page.locator('.distribution-plot').getAttribute('aria-label')).includes('mean'));
	await page.goto(root + '/station?metric=CO&stat=max&distribution=Delhi');
	await ready();
	assert.equal(await counts(), expectedDelhi);
	assert.ok((await page.locator('.distribution-plot').getAttribute('aria-label')).includes('max'));
	await fill('Search distribution locations', 'distribution', 'no such station xyz');
	assert.equal(await counts(), 0);
	await fill('Search distribution locations', 'distribution', '');
	assert.ok((await counts()) > 0);
	console.log(
		'PASS concentration histogram totals, metadata search, maxima, empty selections and tooltips'
	);

	for (const width of [390, 768]) {
		await page.setViewportSize({ width, height: 1000 });
		assert.ok(
			await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
			'No horizontal page overflow'
		);
	}
	assert.deepEqual(errors, []);
	console.log('PASS mobile layout and no JavaScript errors');
} finally {
	await browser.close();
}
