import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
const python =
	process.env.PYTHON || (existsSync('../.venv/bin/python') ? '../.venv/bin/python' : 'python3');
const oracle = spawnSync(python, ['scripts/verify-data.py'], { encoding: 'utf8' });
assert.equal(oracle.status, 0, oracle.stderr);
const cases = JSON.parse(oracle.stdout);
const browser = await chromium.launch(
	process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}
);
const root = process.env.VIZ_URL || 'http://127.0.0.1:5173';
const errors = [];
try {
	const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
	page.on('pageerror', (e) => errors.push(e.message));
	const ready = () =>
		page.waitForFunction(
			() => document.querySelector('main')?.getAttribute('data-query-state') === 'ready'
		);
	async function checkMeasurementColors() {
		const checked = await page.evaluate(() => {
			const metric = new URL(location.href).searchParams.get('metric');
			const limits = {
				'PM2.5': [30, 60, 90, 120, 250],
				PM10: [50, 100, 250, 350, 430],
				NO2: [40, 80, 180, 280, 400],
				SO2: [40, 80, 380, 800, 1600],
				CO: [1, 2, 10, 17, 34],
				Ozone: [50, 100, 168, 208, 748],
				NH3: [200, 400, 800, 1200, 1800]
			}[metric];
			const colors = ['#63c68b', '#b1cf68', '#e5c75b', '#ed9b52', '#e66c67', '#bb739e'];
			const ranges = [...limits, Infinity].map((upper, i) => {
				const el = document.createElement('i');
				el.style.color = colors[i];
				return { upper, inclusive: true, color: el.style.color };
			});
			const expectedColor = (value) =>
				(
					ranges.find((range) => (range.inclusive ? value <= range.upper : value < range.upper)) ??
					ranges.at(-1)
				).color;
			const mismatches = [];
			for (const node of document.querySelectorAll(
				'.trend-plot circle[data-value],.comparison-row circle[data-value],.heatmap rect[data-value]'
			)) {
				const value = Number(node.dataset.value);
				if (getComputedStyle(node).fill !== expectedColor(value)) mismatches.push(value);
			}
			for (const node of document.querySelectorAll('.concentration-trend-line')) {
				const value = (Number(node.dataset.valueFrom) + Number(node.dataset.valueTo)) / 2;
				if (getComputedStyle(node).stroke !== expectedColor(value)) mismatches.push(value);
			}
			for (const node of document.querySelectorAll('tbody td.numeric[title]:not(.aqi-share)')) {
				const value = Number(node.title);
				if (getComputedStyle(node).color !== expectedColor(value)) mismatches.push(value);
			}
			const histogram = [...document.querySelectorAll('.concentration-plot rect')].map(
				(node, i) => getComputedStyle(node).fill === ranges[i].color
			);
			return { ranges, mismatches, histogram };
		});
		assert.ok(checked.ranges.length >= 1 && checked.ranges.length <= 6);
		assert.deepEqual(
			checked.mismatches,
			[],
			'Tables, heatmap, points and line segments use the same discrete color boundaries'
		);
		assert.ok(checked.histogram.every(Boolean), 'Histogram colors match the shared ranges');
	}
	for (const { filters: f, expected } of cases) {
		const p = new URLSearchParams({
			metric: f.metric,
			start: f.start,
			end: f.end,
			stat: f.statistic,
			interval: f.interval
		});
		f.states.forEach((s) => p.append('state', s));
		f.cities.forEach((s) => p.append('city', s));
		f.stations.forEach((s) => p.append('station', s));
		await page.goto(root + '/?' + p);
		await ready();
		const actual = Number(await page.getByTestId('total').getAttribute('title'));
		assert.ok(Math.abs(actual - (f.statistic === 'max' ? expected.max : expected.mean)) < 1e-7);
		assert.equal(await page.getByRole('alert').count(), 0);

		if (expected.stateDistributionBins) {
			const bins = await page
				.locator('.distribution-plot rect')
				.evaluateAll((nodes) => nodes.map((n) => Number(n.getAttribute('data-count'))));
			assert.deepEqual(
				bins,
				expected.stateDistributionBins,
				'State distribution counts regional AQI, not station AQI'
			);
			assert.equal(
				await page.getByRole('heading', { name: 'AQI distribution by state', exact: true }).count(),
				1
			);
		}

		if (expected.stateBins) {
			assert.equal(
				await page.getByRole('button', { name: 'Poor or worse', exact: true }).count(),
				0
			);
			assert.equal(await page.locator('thead th').count(), 8);
			const actual = await page.locator('tbody tr').evaluateAll((rows) =>
				rows.map((row) => ({
					label: row.querySelector('.row-link').textContent.trim(),
					values: [...row.querySelectorAll('.aqi-share')].map((cell) => ({
						text: cell.textContent.trim(),
						color: cell.style.color
					}))
				}))
			);
			for (const row of actual) {
				const e = expected.stateBins[row.label];
				assert.ok(e);
				assert.deepEqual(
					row.values.map((v) => v.text),
					e.bins.map(
						(count) =>
							new Intl.NumberFormat('en-IN', {
								minimumFractionDigits: 1,
								maximumFractionDigits: 1
							}).format((100 * count) / e.count) + '%'
					)
				);
			}
			const colors = await page.evaluate(() =>
				['#63c68b', '#b1cf68', '#e5c75b', '#ed9b52', '#e66c67', '#bb739e'].map((color) => {
					const el = document.createElement('span');
					el.style.color = color;
					return el.style.color;
				})
			);
			assert.deepEqual(
				actual[0].values.map((v) => v.color),
				colors
			);
		}
		if (f.metric !== 'AQI') {
			await checkMeasurementColors();
			assert.equal(await page.locator('thead th').count(), 8);
			const rows = await page.locator('tbody tr').evaluateAll((nodes) =>
				nodes.map((row) => ({
					name: row.querySelector('.row-link').textContent.trim(),
					shares: [...row.querySelectorAll('.aqi-share')].map((n) => n.textContent.trim())
				}))
			);
			for (const row of rows) {
				const raw = expected.measurementStateBins[row.name];
				assert.deepEqual(
					row.shares,
					raw.bins.map(
						(count) =>
							new Intl.NumberFormat('en-IN', {
								minimumFractionDigits: 1,
								maximumFractionDigits: 1
							}).format((100 * count) / raw.count) + '%'
					)
				);
			}
		}
		console.log('PASS browser source result', f.metric, f.start);
	}

	const reference = cases.find((c) => c.filters.metric === 'AQI' && !c.filters.states.length);
	const categoryColors = await page.evaluate(() =>
		['#63c68b', '#b1cf68', '#e5c75b', '#ed9b52', '#e66c67', '#bb739e'].map((color) => {
			const el = document.createElement('span');
			el.style.color = color;
			return el.style.color;
		})
	);
	for (const [path, mode, expected] of [
		['/city', 'city', reference.expected.cityBins],
		['/station', 'station', reference.expected.stationHourlyBins],
		['/compare?by=state', 'compare', reference.expected.stateBins],
		[
			'/compare?by=city&city=Delhi%7CDelhi&city=Maharashtra%7CMumbai',
			'compare',
			reference.expected.cityBins
		],
		['/compare?by=station&state=Delhi', 'compare', reference.expected.stationHourlyBins]
	]) {
		const url = new URL(root + path);
		url.searchParams.set('start', reference.filters.start);
		url.searchParams.set('end', reference.filters.end);
		await page.goto(url.href);
		await ready();
		assert.equal(await page.locator('.charts>section').count(), mode === 'compare' ? 4 : 4);
		if (mode !== 'compare') {
			const expectedBins =
				mode === 'city' ? reference.expected.cityDistributionBins : reference.expected.stationBins;
			const bins = await page
				.locator('.distribution-plot rect')
				.evaluateAll((nodes) => nodes.map((n) => Number(n.getAttribute('data-count'))));
			assert.deepEqual(bins, expectedBins, 'Distribution matches page geography');
			assert.equal(
				await page
					.getByRole('heading', {
						name: 'AQI distribution by ' + (mode === 'city' ? 'city' : 'station'),
						exact: true
					})
					.count(),
				1
			);
		}

		assert.equal(await page.locator('.data-table .category-table').count(), 1);
		const headers = (await page.locator('thead th').allInnerTexts()).map((text) =>
			text.replace(/[↑↓↕]/g, '').trim()
		);
		assert.deepEqual(headers, [
			'Location',
			'Mean',
			'Good',
			'Satisfactory',
			'Moderate',
			'Poor',
			'Very Poor',
			'Severe'
		]);
		const actual = await page.locator('tbody tr').evaluateAll((rows) =>
			rows.map((row) => ({
				key: row.getAttribute('data-key'),
				cells: [...row.querySelectorAll('.aqi-share')].map((cell) => ({
					value: cell.textContent.trim(),
					color: cell.style.color
				}))
			}))
		);
		for (const row of actual) {
			const source = expected[row.key];
			assert.ok(source);
			assert.deepEqual(
				row.cells.map((c) => c.value),
				source.bins.map(
					(count) =>
						new Intl.NumberFormat('en-IN', {
							minimumFractionDigits: 1,
							maximumFractionDigits: 1
						}).format((100 * count) / source.count) + '%'
				)
			);
			assert.deepEqual(
				row.cells.map((c) => c.color),
				categoryColors
			);
		}
		await page.getByRole('button', { name: 'Severe', exact: true }).click();
		await page.waitForURL((url) => url.searchParams.get('sort') === 'band5-desc');
		const shares = (await page.locator('tbody .aqi-share:last-child').allInnerTexts()).map((text) =>
			Number(text.replace('%', ''))
		);
		assert.deepEqual(
			shares,
			[...shares].sort((a, b) => b - a)
		);
	}
	console.log(
		'PASS State-style charts and tables on City/Station, and matching tables for all Compare modes; percentages match raw source'
	);

	const categoryColor = (value) =>
		['#63c68b', '#b1cf68', '#e5c75b', '#ed9b52', '#e66c67', '#bb739e'][
			[50, 100, 200, 300, 400, 500].findIndex((limit) => value <= limit)
		];
	for (const path of ['/', '/city?state=Delhi', '/station?state=Delhi']) {
		await page.goto(root + path);
		await ready();
		const markers = await page.locator('.trend-plot circle').evaluateAll((nodes) =>
			nodes.map((n) => ({
				value: Number(n.getAttribute('data-tooltip-aqi')),
				fill: n.getAttribute('fill')
			}))
		);
		assert.ok(markers.length > 1);
		for (const marker of markers) assert.equal(marker.fill, categoryColor(marker.value));
		const lines = await page.locator('.aqi-trend-line').evaluateAll((nodes) =>
			nodes.map((n) => ({
				from: Number(n.getAttribute('data-aqi-from')),
				to: Number(n.getAttribute('data-aqi-to')),
				stroke: n.getAttribute('stroke')
			}))
		);
		assert.ok(lines.length > 0);
		for (const line of lines) assert.equal(line.stroke, categoryColor((line.from + line.to) / 2));
		assert.equal(
			await page.locator('.aqi-trend-area').count(),
			0,
			'Multiple lines remain unfilled for clarity'
		);
		const seriesCount = await page.locator('.trend-series').count();
		const labels = await page
			.locator('.trend-series')
			.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-label')));
		assert.ok(seriesCount >= 1 && seriesCount <= 3);
		assert.equal(labels.at(-1), 'National mean');
		assert.equal(await page.locator('.trend-inline-label').count(), seriesCount);
		assert.equal(await page.locator('.timeline-panel .legend').count(), 0);
		const styles = await page.locator('.trend-series').evaluateAll((nodes) =>
			nodes.map((node) => ({
				key: node.dataset.series,
				opacity: Number(node.getAttribute('opacity')),
				dashed: node.querySelectorAll('[stroke-dasharray]').length
			}))
		);
		for (const style of styles) {
			assert.equal(style.dashed, 0, 'All series use solid lines');
			assert.equal(style.opacity, style.key === 'national' ? 1 : 0.38);
		}
		assert.equal(
			await page.locator('.trend-inline-label.primary .trend-label-content').innerText(),
			'National mean'
		);
	}
	await page.goto(root + '/station?metric=PM2.5&state=Delhi');
	await ready();
	assert.equal(await page.locator('.aqi-trend-line,.aqi-trend-area').count(), 0);
	assert.ok((await page.locator('.concentration-trend-line').count()) > 0);
	assert.equal(await page.locator('.trend-plot circle[data-tooltip-aqi]').count(), 0);
	console.log(
		'PASS AQI category colours, inline best/worst labels and emphasized national mean across State/City/Station; pollutant units keep their own styling'
	);

	const nationalCase = cases.find(
		(c) => c.filters.metric === 'AQI' && c.filters.statistic === 'max'
	);
	const nationalQuery = new URLSearchParams({
		metric: 'AQI',
		stat: 'max',
		start: nationalCase.filters.start,
		end: nationalCase.filters.end,
		interval: nationalCase.filters.interval
	});
	nationalQuery.append('state', 'Delhi');
	await page.goto(root + '/?' + nationalQuery);
	await ready();
	const baseline = await page
		.locator('.trend-series[data-series="national"] circle')
		.evaluateAll((nodes) =>
			nodes.map((node) => ({
				key: node.getAttribute('data-period'),
				value: Number(node.getAttribute('data-tooltip-aqi'))
			}))
		);
	assert.equal(baseline.length, Object.keys(nationalCase.expected.nationalTrend).length);
	for (const point of baseline)
		assert.ok(Math.abs(point.value - nationalCase.expected.nationalTrend[point.key].value) < 1e-7);
	assert.equal(
		await page.locator('.trend-series').count(),
		2,
		'A single selected location is not duplicated'
	);
	console.log('PASS national mean ignores geography and stays a mean in Maximum mode');
	for (const [path, kind] of [
		['/', 'state'],
		['/city', 'city'],
		['/station', 'station']
	]) {
		for (const interval of ['day', 'month']) {
			const query = new URLSearchParams({
				start: reference.filters.start,
				end: reference.filters.end,
				interval
			});
			await page.goto(root + path + '?' + query);
			await ready();
			const eligible = reference.expected.timeline[kind];
			const labels = await page
				.locator('.trend-series')
				.evaluateAll((nodes) => nodes.map((n) => n.dataset.label));
			const expected = !eligible.length
				? ['National mean']
				: eligible.length === 1
					? [eligible[0].label, 'National mean']
					: [eligible[0].label, eligible.at(-1).label, 'National mean'];
			assert.deepEqual(
				labels,
				expected,
				'Best/worst use raw-source locations with at least 80% recorded days'
			);
			const inlineLabels = await page.locator('.trend-label-content').allTextContents();
			assert.deepEqual(inlineLabels.toSorted(), expected.toSorted());
		}
	}
	await page.goto(root + '/?start=2026-11-01&end=2027-11-30&interval=month');
	await ready();
	assert.equal(await page.locator('.trend-series').count(), 1);
	assert.equal(await page.locator('.trend-series').getAttribute('data-series'), 'national');
	assert.match(await page.locator('.timeline-panel .chart-note').innerText(), /80%/);
	console.log(
		'PASS best/worst coverage from raw hourly source in daily and monthly modes; no eligible locations keeps national mean'
	);

	const spreadCase = cases.find((c) => c.filters.metric === 'PM2.5');
	const spreadQuery = new URLSearchParams({
		by: 'state',
		metric: 'PM2.5',
		state: 'Delhi',
		start: spreadCase.filters.start,
		end: spreadCase.filters.end
	});
	await page.goto(root + '/compare?' + spreadQuery);
	await ready();
	await page.locator('.comparison-row circle').first().waitFor();
	await checkMeasurementColors();
	assert.equal(await page.locator('.station-boxplot').count(), 0);
	const stationShares = await page
		.locator('.station-share')
		.evaluateAll((ns) => ns.reduce((n, e) => n + Number(e.dataset.count), 0));
	assert.equal(stationShares, spreadCase.expected.stationSpread.count);
	console.log('PASS pollutant station mix counts match raw-source station totals');
	await page.goto(root + '/');
	await ready();
	assert.equal(await page.getByRole('combobox', { name: 'Pollutant or AQI' }).inputValue(), 'AQI');
	assert.match(
		(await page.locator('.selection-sentence').innerText()).replace(/\s+/g, ' ').trim(),
		/^Mean AQI of [\d,.]+ across [\d,]+ stations from \d{1,2}(?:st|nd|rd|th) [A-Z][a-z]+ \d{4} to \d{1,2}(?:st|nd|rd|th) [A-Z][a-z]+ \d{4}$/
	);
	assert.equal((await page.locator('.dates').innerText()).trim(), 'to');
	const stateBox = await page.getByRole('combobox', { name: 'State', exact: true }).boundingBox();
	const dateBox = await page.getByRole('textbox', { name: 'From date' }).boundingBox();
	assert.ok(Math.abs(stateBox.y - dateBox.y) < 2, 'Date inputs align with location inputs');
	assert.equal(await page.locator('.chart-heading .chart-unit').count(), 0);
	assert.ok((await page.locator('h2').allInnerTexts()).every((title) => !title.includes('·')));
	assert.ok(!(await page.locator('.timeline-panel h2').innerText()).includes('Mean'));
	await page.locator('.timeline-panel').scrollIntoViewIfNeeded();
	const point = await page.locator('.trend-plot circle').first().boundingBox();
	await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2 + 24);
	await page.locator('.chart-tooltip.visible .tooltip-aqi').waitFor();
	const tooltipText = await page.locator('.chart-tooltip.visible').innerText();
	assert.doesNotMatch(tooltipText, /\b(?:mean|worst|best|readings|stations)\b/i);
	const color = await page.locator('.chart-tooltip.visible .tooltip-aqi').evaluate((el) => ({
		color: el.style.color,
		size: parseFloat(getComputedStyle(el).fontSize),
		value: Number(el.textContent.replaceAll(',', ''))
	}));
	const expectedColor = await page.evaluate((value) => {
		const colors = ['#63c68b', '#b1cf68', '#e5c75b', '#ed9b52', '#e66c67', '#bb739e'];
		const limits = [50, 100, 200, 300, 400, 500];
		const el = document.createElement('span');
		el.style.color = colors[limits.findIndex((limit) => value <= limit)];
		return el.style.color;
	}, color.value);
	assert.equal(color.color, expectedColor);
	assert.ok(color.size > 13);
	await page.locator('.distribution-plot rect').first().focus();
	await page.waitForFunction(() =>
		document.querySelector('.chart-tooltip.visible')?.textContent?.startsWith('Good')
	);
	assert.match(
		await page.locator('.chart-tooltip.visible').innerText(),
		/^Good\n[\d,]+ states? \([\d.]+% of states\)$/
	);
	console.log(
		'PASS summary wording, date alignment, quiet titles, near-point hover and styled AQI tooltips'
	);

	for (const [index, label] of [
		'Good',
		'Satisfactory',
		'Moderate',
		'Poor',
		'Very Poor',
		'Severe'
	].entries()) {
		await page.getByRole('button', { name: label, exact: true }).click();
		await page.waitForURL((url) => url.searchParams.get('sort') === `band${index}-desc`);
		const values = await page.locator(`tbody .aqi-share:nth-of-type(${index + 3})`).allInnerTexts();
		const numbers = values.map((text) => Number(text.replace('%', '')));
		assert.deepEqual(
			numbers,
			[...numbers].sort((a, b) => b - a)
		);
	}
	await page.getByRole('button', { name: 'Mean', exact: true }).click();
	await page.waitForURL((url) => url.searchParams.get('sort') === 'value-desc');
	console.log('PASS all six state AQI percentages, colours and column sorting');
	const state = await page.locator('tbody .row-link').first().innerText();
	await page.locator('tbody .row-link').first().click();
	await page.waitForURL(/\/city\?/);
	await ready();
	assert.match(page.url(), /\/city\?/);
	assert.equal(
		await page.getByRole('combobox', { name: 'State', exact: true }).inputValue(),
		state
	);
	await page.locator('tbody .row-link').first().click();
	await page.waitForURL(/\/station\?/);
	await ready();
	assert.match(page.url(), /\/station\?/);
	const station = await page.locator('tbody .row-link').first().innerText();
	const search = page.getByRole('textbox', { name: 'Filter table' });
	await search.fill(station.slice(0, 8));
	await page.waitForURL((url) => url.searchParams.get('q') === station.slice(0, 8));
	await search.press('End');
	await search.press('x');
	assert.ok((await search.inputValue()).endsWith('x'), 'Search retains focus while URL updates');
	await search.fill('');
	await page.getByRole('button', { name: 'Poor', exact: true }).click();
	await page.waitForURL((url) => url.searchParams.get('sort') === 'band3-desc');
	assert.equal(await page.locator('th[aria-sort="descending"]').count(), 1);
	const downloadEvent = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Summary CSV', exact: true }).click();
	const download = await downloadEvent;
	assert.match(download.suggestedFilename(), /cpcb-AQI-station/);
	await page.getByRole('link', { name: 'Compare', exact: true }).click();
	await ready();
	await page.getByRole('button', { name: 'state', exact: true }).click();
	await page.waitForURL((url) => url.searchParams.get('by') === 'state');
	await ready();
	assert.equal(await page.locator('.charts>section').count(), 4);
	await page.locator('.station-share').first().focus();
	await page.locator('.chart-tooltip.visible').waitFor();
	assert.match(await page.locator('.chart-tooltip.visible').innerText(), /stations/);
	assert.equal(await page.getByRole('link', { name: 'Month', exact: true }).count(), 0);

	await page.getByRole('button', { name: 'Reset all filters', exact: true }).click();
	await page.waitForURL(root + '/');
	await ready();
	assert.equal(
		await page.locator('.charts>section').count(),
		4,
		'Other pages retain all four charts'
	);
	await page.getByRole('button', { name: 'month', exact: true }).click();
	await page.waitForURL((url) => url.searchParams.get('interval') === 'month');
	await ready();

	await page.getByRole('combobox', { name: 'State', exact: true }).fill('delh');
	await page.getByRole('option', { name: 'Delhi', exact: true }).click();
	await page.getByRole('combobox', { name: 'State', exact: true }).press('Escape');
	await page.waitForURL((url) => url.searchParams.getAll('state').includes('Delhi'));
	await ready();
	assert.ok(new URL(page.url()).searchParams.getAll('state').includes('Delhi'));
	await page.goBack();
	await ready();
	await page.goto(root + '/?start=2099-01-01&end=2099-01-02');
	await ready();
	assert.match(await page.locator('.selection-status').innerText(), /No observations/);
	await page.goto(root + '/?start=2026-12-10&end=2026-01-01');
	await page.getByRole('alert').waitFor();
	await page.goto(root + '/');
	await ready();
	assert.equal(await page.locator('.masthead, .methodology').count(), 0);
	const footer = page.locator('footer');
	assert.deepEqual(await footer.locator('p').allInnerTexts(), [
		'Data and code on GitHub.',
		'National Air Quality Index from CPCB concentration reference ranges.'
	]);
	assert.ok((await page.locator('.heatmap rect').count()) > 0);
	assert.ok((await page.locator('.distribution-plot rect').count()) === 6);
	await page.locator('.heatmap rect').first().focus();
	await page.locator('.chart-tooltip.visible').waitFor();
	assert.ok((await page.locator('.chart-tooltip.visible').innerText()).includes('AQI'));
	for (const width of [390, 768]) {
		await page.setViewportSize({ width, height: 1000 });
		assert.ok(
			await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
			'No horizontal page overflow at ' + width
		);
		if (width === 390) {
			const [first, second] = await Promise.all(
				(await footer.locator('p').all()).map((paragraph) => paragraph.boundingBox())
			);
			assert.equal(first.x, second.x, 'Footer links share a left edge on mobile');
			assert.ok(second.y >= first.y + first.height, 'Footer attribution stacks on mobile');
		}
	}
	await page.goto(root + '/?interval=month&start=2026-11-01&end=2026-11-30');
	await ready();
	const cell = await page.locator('.heatmap rect').first().getAttribute('aria-label');
	const tableMean = Number(await page.locator('tbody td.numeric').first().getAttribute('title'));
	assert.ok(
		cell.includes(
			new Intl.NumberFormat('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
				tableMean
			)
		),
		'Monthly heatmap agrees with reading-weighted table mean'
	);
	await page.locator('.heatmap a').first().click();
	await page.waitForURL(/\/city\?/);
	await ready();
	console.log('PASS monthly heatmap values and row-label drill-down');
	assert.deepEqual(errors, []);
	console.log(
		'PASS drill-down, search, sorting, CSV, comparison, monthly aggregation, filters, history, empty dates and mobile'
	);
} finally {
	await browser.close();
}
