// Runs the production worker with local file-backed responses, without a server.
import { Worker } from 'node:worker_threads';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const python =
	process.env.PYTHON || (existsSync('../.venv/bin/python') ? '../.venv/bin/python' : 'python3');
const oracle = spawnSync(python, ['scripts/verify-data.py'], { encoding: 'utf8' });
assert.equal(oracle.status, 0, oracle.stderr);
const cases = JSON.parse(oracle.stdout);
const assets = 'build/_app/immutable/workers';
const path = readdirSync(assets).find((f) => f.endsWith('.js'));
assert.ok(path, 'Build the app before running worker checks');
const manifest = JSON.parse(readFileSync('static/data/manifest.json', 'utf8'));
const source = readFileSync(assets + '/' + path, 'utf8');
const shim = `
const {parentPort}=require('node:worker_threads');
const fs=require('node:fs');
globalThis.self=globalThis;
self.location={origin:'https://viz.test'};
self.postMessage=(data)=>parentPort.postMessage(data);
globalThis.fetch=async (url,opts={})=>{
 const path=decodeURIComponent(new URL(typeof url==='string'?url:url.url).pathname);
 const bytes=fs.readFileSync(${JSON.stringify(resolve('static'))}+path);
 const headers=new Headers(opts.headers);
 const range=headers.get('range');
 if(range){const [,a,b]=range.match(/bytes=(\\d+)-(\\d*)/);const lo=+a,hi=b?+b:bytes.length-1;
 return new Response(bytes.subarray(lo,hi+1),{status:206,headers:{'content-range':'bytes '+lo+'-'+hi+'/'+bytes.length,'content-length':String(hi-lo+1)}});}
 return new Response(bytes,{headers:{'content-length':String(bytes.length)}});
};
parentPort.on('message',data=>self.onmessage({data}));
`;
const worker = new Worker(shim + source, { eval: true });
function query(filters, id) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('Worker timed out')), 60000);
		const onError = (error) => {
			clearTimeout(timer);
			reject(error);
		};
		worker.once('error', onError);
		worker.once('message', (message) => {
			clearTimeout(timer);
			worker.off('error', onError);
			if (message.error) reject(new Error(message.error));
			else resolve(message.result);
		});
		worker.postMessage({ id, filters, manifest, base: '/' });
	});
}
try {
	let id = 0;
	for (const { filters, expected } of cases) {
		const actual = await query(filters, ++id);
		for (const key of ['count', 'stations', 'days', 'max'])
			assert.equal(actual[key], expected[key], key + JSON.stringify(filters));
		assert.ok(Math.abs(actual.mean - expected.mean) < 1e-7, 'Mean matches raw hourly source');
		assert.deepEqual(actual.bins, expected.bins);
		for (const location of actual.series)
			assert.equal(
				location.reportedDays,
				expected.reportedDays[location.key],
				'Distinct recorded days match raw source in daily and monthly queries'
			);
		assert.equal(actual.nationalTrend.length, Object.keys(expected.nationalTrend).length);
		for (const point of actual.nationalTrend) {
			const raw = expected.nationalTrend[point.key];
			assert.equal(point.count, raw.count);
			assert.ok(
				Math.abs(point.value - raw.value) < 1e-7,
				'National mean matches unfiltered raw source, even for maximum queries'
			);
		}

		if (expected.stateBins)
			for (const row of actual.byState) {
				assert.deepEqual(
					row.bins,
					expected.stateBins[row.key].bins,
					'State categories match hourly source'
				);
				assert.equal(
					row.bins.reduce((a, b) => a + b, 0),
					row.count
				);
				assert.equal(
					row.bins.slice(3).reduce((a, b) => a + b, 0),
					row.poor
				);
			}

		assert.equal(
			actual.byStation.reduce((a, r) => a + r.count, 0),
			actual.count
		);
		assert.equal(
			actual.trend.reduce((a, r) => a + r.count, 0),
			actual.count
		);
		assert.equal(
			actual.series.flatMap((s) => s.trend).reduce((a, r) => a + r.count, 0),
			actual.count
		);
		const cached = await query(filters, ++id);
		assert.deepEqual(cached, actual);
		console.log(
			'PASS raw source, production worker, trend, series, cache:',
			filters.metric,
			filters.start,
			filters.states.join(',')
		);
	}
	const empty = await query({ ...cases[0].filters, start: '2099-01-01', end: '2099-01-02' }, ++id);
	assert.equal(empty.count, 0);
	assert.equal(empty.byState.length, 0);
	console.log('PASS missing periods remain empty');
} finally {
	await worker.terminate();
}
