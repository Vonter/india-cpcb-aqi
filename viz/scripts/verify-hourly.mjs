import { Worker } from 'node:worker_threads';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const python =
	process.env.PYTHON || (existsSync('../.venv/bin/python') ? '../.venv/bin/python' : 'python3');
const oracle = spawnSync(python, ['scripts/verify-hourly.py'], { encoding: 'utf8' });
assert.equal(oracle.status, 0, oracle.stderr);
const cases = JSON.parse(oracle.stdout);
const assets = 'build/_app/immutable/workers';
const source = readFileSync(
	assets + '/' + readdirSync(assets).find((p) => p.endsWith('.js')),
	'utf8'
);
const manifest = JSON.parse(readFileSync('static/data/manifest.json', 'utf8'));
const shim = `
const {parentPort}=require('node:worker_threads');
const fs=require('node:fs');
globalThis.self=globalThis;self.location={origin:'https://viz.test'};
let downloads=0;
self.postMessage=data=>parentPort.postMessage({...data,downloads});
globalThis.fetch=async (url,options={})=>{if(options.signal?.aborted)throw new DOMException('Aborted','AbortError');downloads++;const bytes=fs.readFileSync(${JSON.stringify(resolve('static'))}+decodeURIComponent(new URL(url).pathname));return new Response(bytes);};
parentPort.on('message',data=>self.onmessage({data}));
`;
const worker = new Worker(shim + source, { eval: true });
let id = 0;
function send(filters, action) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('Worker timeout')), 60000);
		const listener = (m) => {
			clearTimeout(timer);
			worker.off('error', error);
			resolve(m);
		};
		const error = (e) => {
			clearTimeout(timer);
			worker.off('message', listener);
			reject(e);
		};
		worker.once('message', listener);
		worker.once('error', error);
		worker.postMessage({ id: ++id, filters, manifest, base: '/', action });
	});
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
try {
	for (const { filters, expected } of cases) {
		const message = await send(filters);
		assert.ok(!message.error, message.error);
		const r = message.result;
		assert.equal(r.count, expected.count);
		if (expected.mean === null) assert.ok(Number.isNaN(r.mean));
		else close(r.mean, expected.mean);
		if (expected.max === null) assert.ok(Number.isNaN(r.max));
		else assert.equal(r.max, expected.max);
		assert.deepEqual(r.bins, expected.bins);
		assert.equal(r.days, expected.days);
		for (const [actual, expectedMap] of [
			[r.trend, expected.trend],
			[r.nationalTrend, expected.nationalTrend]
		]) {
			assert.equal(actual.length, Object.keys(expectedMap).length);
			for (const p of actual) {
				assert.ok(expectedMap[p.key], p.key);
				assert.equal(p.count, expectedMap[p.key].count);
				close(p.value, expectedMap[p.key].value);
			}
		}
		if (filters.interval === 'hour')
			assert.deepEqual(
				[...new Set(r.trend.map((p) => Number(p.key.slice(14, 16))))].sort(),
				expected.minutes
			);
		assert.equal(
			r.profile.reduce((sum, p) => sum + p.count, 0),
			r.count
		);
		assert.equal(
			r.calendar.reduce((sum, p) => sum + p.count, 0),
			r.count
		);
		for (const series of r.series)
			for (const point of series.trend)
				assert.equal(
					point.bins.reduce((a, b) => a + b, 0),
					point.count,
					'Series categories conserve hourly readings'
				);
		const cached = await send(filters);
		assert.deepEqual(cached.result, r);
		assert.equal(cached.downloads, message.downloads);
		const exported = await send(filters, 'export');
		assert.ok(!exported.error, exported.error);
		const csv = await exported.csv.text();
		assert.equal(csv.trim().split('\r\n').length - 1, expected.count);
		assert.ok(csv.includes('Timestamp (UTC)'));
		console.log(
			'PASS raw hourly source, filtered aggregates, national baseline, minutes, profiles, cache, CSV:',
			filters.metric,
			filters.start
		);
	}
	const invalid = await send({ ...cases[0].filters, start: '2025-01-01', end: '2025-12-31' });
	assert.match(invalid.error, /31 days/);
	const empty = await send({ ...cases[0].filters, stations: ['unknown'] });
	assert.equal(empty.result.count, 0);
	const base = cases[0].filters;
	worker.postMessage({
		id: ++id,
		filters: { ...base, interval: 'day', start: '2017-01-01', end: '2026-11-30', hourStart: 8 },
		manifest,
		base: '/'
	});
	const last = await send({ ...base, stations: ['unknown'] });
	assert.equal(last.id, id);
	assert.equal(last.result.count, 0);
	console.log('PASS range guard, missing data and obsolete query cancellation');
} finally {
	await worker.terminate();
}
