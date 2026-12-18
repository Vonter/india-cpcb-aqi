/// <reference lib="webworker" />
import { parquetMetadataAsync, parquetReadObjects, type ParquetQueryFilter } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { measurementRanges, measurementRangeIndex } from './measurement-ranges';
import {
	cityKey,
	localTime,
	matchesTime,
	resolvedInterval,
	expectedHours,
	selectedLocationKeys,
	type Entry,
	type Filters,
	type Manifest,
	type QueryResult
} from './data';

type Tally = { sum: number; count: number; max: number; bins: number[]; stations: Set<string> };
const empty = (): Tally => ({
	sum: 0,
	count: 0,
	max: -Infinity,
	bins: [0, 0, 0, 0, 0, 0],
	stations: new Set()
});
const at = (map: Map<string, Tally>, key: string) => {
	let value = map.get(key);
	if (!value) map.set(key, (value = empty()));
	return value;
};
const tally = (
	t: Tally,
	sum: number,
	count: number,
	max: number,
	bins: number[],
	station: string
) => {
	t.sum += sum;
	t.count += count;
	t.max = Math.max(t.max, max);
	bins.forEach((n, i) => (t.bins[i] += n));
	t.stations.add(station);
};
let latest = 0;
let controller: AbortController | undefined;
const cache = new Map<string, QueryResult>();
// Cache compressed tiles, not millions of decoded JS objects. Whole monthly tiles are <= ~1.2 MB.
const tiles = new Map<string, ArrayBuffer>();
let cacheBytes = 0;
async function tile(url: string, signal: AbortSignal) {
	const cached = tiles.get(url);
	if (cached) {
		tiles.delete(url);
		tiles.set(url, cached);
		return cached;
	}
	const response = await fetch(url, { signal });
	if (!response.ok) throw new Error(`Data download failed (${response.status}). Reload to retry.`);
	const bytes = await response.arrayBuffer();
	if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
	tiles.set(url, bytes);
	cacheBytes += bytes.byteLength;
	while (cacheBytes > 32 * 1024 * 1024 && tiles.size > 1) {
		const key = tiles.keys().next().value!;
		cacheBytes -= tiles.get(key)!.byteLength;
		tiles.delete(key);
	}
	return bytes;
}
const csvCell = (value: string | number) =>
	'"' +
	String(typeof value === 'string' && /^[-=+@]/.test(value) ? "'" + value : value).replaceAll(
		'"',
		'""'
	) +
	'"';
self.onmessage = async (
	event: MessageEvent<{
		id: number;
		filters: Filters;
		manifest: Manifest;
		base: string;
		action?: 'export';
		includeAllSelectedSeries?: boolean;
	}>
) => {
	const { id, filters: f, manifest, base, action, includeAllSelectedSeries = false } = event.data;
	latest = id;
	controller?.abort();
	controller = new AbortController();
	const signal = controller.signal;
	try {
		const interval = resolvedInterval(f);
		const span = (Date.parse(f.end) - Date.parse(f.start)) / 86400000 + 1;
		if (!Number.isFinite(span) || span < 1 || span > 100000)
			throw new Error('Choose a valid date range.');
		if ((interval === 'hour' || action === 'export') && span > 31)
			throw new Error(
				'Choose up to 31 days for hourly detail or export, or use Auto, Day or Month.'
			);
		const hourly =
			action === 'export' ||
			interval === 'hour' ||
			(f.hourStart ?? 0) !== 0 ||
			(f.hourEnd ?? 24) !== 24 ||
			(f.weekdays ?? 'all') !== 'all';
		const cacheKey = JSON.stringify([
			manifest.sources ?? manifest.version,
			f,
			includeAllSelectedSeries
		]);
		if (!action && cache.has(cacheKey)) {
			self.postMessage({ id, result: cache.get(cacheKey) });
			return;
		}
		const stationMap = new Map(manifest.stations.map((s) => [s.id, s]));
		const selected = manifest.stations.filter(
			(s) =>
				(!f.states.length || f.states.includes(s.state)) &&
				(!f.cities.length || f.cities.includes(cityKey(s))) &&
				(!f.stations.length || f.stations.includes(s.id))
		);
		const ids = new Set(selected.map((s) => s.id));
		const kind = hourly ? 'hourly' : 'daily';
		const paths = manifest.tiles.filter(
			(t) =>
				t.kind === kind &&
				t.metric === f.metric &&
				(hourly
					? t.period >= f.start.slice(0, 7) && t.period <= f.end.slice(0, 7)
					: t.period >= f.start.slice(0, 4) && t.period <= f.end.slice(0, 4))
		);
		const startTime = Date.parse(f.start + 'T00:00:00+05:30') / 1000;
		const endTime = Date.parse(f.end + 'T00:00:00+05:30') / 1000 + 86400;
		const filter: ParquetQueryFilter = hourly
			? { Time: { $gte: BigInt(startTime), $lt: BigInt(endTime) }, Station: { $in: [...ids] } }
			: { Date: { $gte: f.start, $lte: f.end } };
		const total = empty(),
			bins = [0, 0, 0, 0, 0, 0],
			days = new Set<string>();
		const maps = {
			state: new Map<string, Tally>(),
			city: new Map<string, Tally>(),
			station: new Map<string, Tally>(),
			trend: new Map<string, Tally>()
		};
		const national = new Map<string, Tally>(),
			calendar = new Map<string, Tally>(),
			profile = new Map<string, Tally>();
		const series = new Map<string, Map<string, Tally>>(),
			locationDays = new Map<string, Set<string>>(),
			locationHours = new Map<string, Set<string>>();
		const csv: BlobPart[] = [
			'\ufeffStation ID,Station,State,City,Timestamp (IST),Timestamp (UTC),Measurement,Unit,Value\r\n'
		];
		const unit = manifest.metrics.find((m) => m.id === f.metric)?.unit ?? '';
		const categoryRanges = measurementRanges(0, f.metric, unit);
		const periodFor = (key: string) =>
			interval === 'month' ? key.slice(0, 7) : interval === 'day' ? key.slice(0, 10) : key;
		const visit = async (
			path: string,
			query: ParquetQueryFilter | undefined,
			consume: (row: Record<string, unknown>) => void
		) => {
			if (signal.aborted) return;
			const file = await tile(new URL(base + 'data/' + path, self.location.origin).href, signal);
			const metadata = await parquetMetadataAsync(file);
			let offset = 0;
			for (const group of metadata.row_groups) {
				if (signal.aborted) return;
				const end = offset + Number(group.num_rows);
				const rows = await parquetReadObjects({
					file,
					metadata,
					compressors,
					rowStart: offset,
					rowEnd: end,
					filter: query
				});
				offset = end;
				for (const row of rows) consume(row);
				// Yield even on cache hits so new filters can cancel CPU work.
				await new Promise((resolve) => setTimeout(resolve, 0));
			}
		};
		for (const { path } of paths) {
			const exportRows: string[] = [];
			await visit(path, filter, (row) => {
				const station = String(row.Station),
					s = stationMap.get(station);
				const key = hourly ? localTime(Number(row.Time)) : String(row.Date),
					date = key.slice(0, 10);
				if (
					!s ||
					date < f.start ||
					date > f.end ||
					(hourly && !matchesTime(date, +key.slice(11, 13), f))
				)
					return;
				const value = Number(row.Value),
					sum = hourly ? value : Number(row.Sum),
					count = hourly ? 1 : Number(row.Count),
					max = hourly ? value : Number(row.Max);
				const b = hourly
					? [0, 0, 0, 0, 0, 0]
					: Array.from({ length: 6 }, (_, i) => Number(row['B' + i] ?? 0));
				if (hourly) {
					const index =
						f.metric === 'AQI'
							? [50, 100, 200, 300, 400, 500].findIndex((v) => value <= v)
							: measurementRangeIndex(value, categoryRanges);
					if (index >= 0) b[index] = 1;
				}
				const period = periodFor(key);
				if (!hourly) tally(at(national, period), sum, count, max, b, station);
				if (!ids.has(station)) return;
				if (action === 'export') {
					exportRows.push(
						[
							station,
							s.name,
							s.state,
							s.city,
							key,
							new Date(Number(row.Time) * 1000).toISOString(),
							f.metric,
							unit,
							value
						]
							.map(csvCell)
							.join(',')
					);
					return;
				}
				b.forEach((v, i) => (bins[i] += v));
				days.add(date);
				tally(total, sum, count, max, b, station);
				for (const [map, key] of [
					[maps.state, s.state],
					[maps.city, cityKey(s)],
					[maps.station, station],
					[maps.trend, period]
				] as const)
					tally(at(map, key), sum, count, max, b, station);
				const location =
					f.compare === 'state' ? s.state : f.compare === 'city' ? cityKey(s) : station;
				if (!locationDays.has(location)) locationDays.set(location, new Set());
				locationDays.get(location)!.add(date);
				if (hourly) {
					if (!locationHours.has(location)) locationHours.set(location, new Set());
					locationHours.get(location)!.add(key);
					tally(at(profile, key.slice(11, 16)), sum, count, max, b, station);
					if (span <= 31) tally(at(calendar, key), sum, count, max, b, station);
				} else {
					if (!series.has(location)) series.set(location, new Map());
					tally(at(series.get(location)!, period), sum, count, max, b, station);
				}
			});
			if (exportRows.length) csv.push(exportRows.join('\r\n') + '\r\n');
			if (signal.aborted) return;
		}
		if (action === 'export') {
			self.postMessage({ id, csv: new Blob(csv, { type: 'text/csv;charset=utf-8;' }) });
			return;
		}
		const expected = hourly ? expectedHours(f) : 0;
		let seriesLimited = false;
		if (hourly) {
			const ranking = [...maps[f.compare]].sort(
				(a, b) =>
					(f.statistic === 'max'
						? b[1].max - a[1].max
						: b[1].sum / b[1].count - a[1].sum / a[1].count) || a[0].localeCompare(b[0])
			);
			const eligible = ranking.filter(
				([key]) => (locationHours.get(key)?.size ?? 0) * 5 >= expected * 4
			);
			const selectedKeys = selectedLocationKeys(f);
			const wanted = new Set(
				[
					...(includeAllSelectedSeries ? selectedKeys : selectedKeys.slice(0, 10)),
					eligible[0]?.[0],
					eligible.at(-1)?.[0],
					...ranking.slice(0, 10).map(([key]) => key)
				].filter((key): key is string => !!key && maps[f.compare].has(key))
			);
			seriesLimited = ranking.length > wanted.size;
			for (const key of wanted) series.set(key, new Map());
			for (const { path } of paths)
				await visit(path, filter, (row) => {
					const station = String(row.Station),
						s = stationMap.get(station);
					if (!s || !ids.has(station)) return;
					const key = localTime(Number(row.Time)),
						date = key.slice(0, 10);
					if (date < f.start || date > f.end || !matchesTime(date, +key.slice(11, 13), f)) return;
					const location =
						f.compare === 'state' ? s.state : f.compare === 'city' ? cityKey(s) : station;
					if (!wanted.has(location)) return;
					const value = Number(row.Value),
						b = [0, 0, 0, 0, 0, 0];
					const category =
						f.metric === 'AQI'
							? [50, 100, 200, 300, 400, 500].findIndex((v) => value <= v)
							: measurementRangeIndex(value, categoryRanges);
					if (category >= 0) b[category] = 1;
					tally(at(series.get(location)!, periodFor(key)), value, 1, value, b, station);
				});
			for (const t of manifest.tiles.filter(
				(t) =>
					t.kind === 'national' &&
					t.metric === f.metric &&
					t.period >= f.start.slice(0, 4) &&
					t.period <= f.end.slice(0, 4)
			)) {
				await visit(t.path, { Time: { $gte: BigInt(startTime), $lt: BigInt(endTime) } }, (row) => {
					const key = localTime(Number(row.Time));
					if (!matchesTime(key.slice(0, 10), +key.slice(11, 13), f)) return;
					tally(
						at(national, periodFor(key)),
						Number(row.Sum),
						Number(row.Count),
						Number(row.Max),
						[],
						'national'
					);
				});
			}
		}
		if (signal.aborted || id !== latest) return;
		const label = (key: string, kind: string) =>
			kind === 'station'
				? (stationMap.get(key)?.name ?? key)
				: kind === 'city'
					? key.split('|')[1]
					: key;
		const entries = (map: Map<string, Tally>, kind: string, stat = f.statistic): Entry[] =>
			[...map].map(([key, t]) => ({
				key,
				label: label(key, kind),
				value: stat === 'max' ? t.max : t.sum / t.count,
				sum: t.sum,
				count: t.count,
				max: t.max,
				poor: t.bins.slice(3).reduce((a, b) => a + b, 0),
				bins: t.bins,
				stations: t.stations.size
			}));
		const sorted = (map: Map<string, Tally>, kind: string) =>
			entries(map, kind).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
		const timeEntries = (map: Map<string, Tally>, stat = f.statistic) =>
			entries(map, 'time', stat).sort((a, b) => a.key.localeCompare(b.key));
		const result: QueryResult = {
			mean: total.count ? total.sum / total.count : NaN,
			max: total.count ? total.max : NaN,
			count: total.count,
			stations: total.stations.size,
			days: days.size,
			bins,
			byState: sorted(maps.state, 'state'),
			byCity: sorted(maps.city, 'city'),
			byStation: sorted(maps.station, 'station'),
			trend: timeEntries(maps.trend),
			nationalTrend: timeEntries(national, 'mean').map((p) =>
				hourly ? { ...p, stations: interval === 'hour' ? p.count : 0 } : p
			),
			hourly,
			interval,
			expectedHours: expected,
			calendar: timeEntries(calendar),
			profile: timeEntries(profile),
			seriesLimited,
			series: [...series]
				.map(([key, map]) => ({
					key,
					label: label(key, f.compare),
					reportedDays: locationDays.get(key)?.size ?? 0,
					reportedHours: locationHours.get(key)?.size ?? 0,
					trend: timeEntries(map)
				}))
				.sort((a, b) => a.label.localeCompare(b.label))
		};
		if (result.series.reduce((n, s) => n + s.trend.length, 0) < 100000) cache.set(cacheKey, result);
		if (cache.size > 3) cache.delete(cache.keys().next().value!);
		self.postMessage({ id, result });
	} catch (e) {
		if (id === latest && !signal.aborted)
			self.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
	}
};
