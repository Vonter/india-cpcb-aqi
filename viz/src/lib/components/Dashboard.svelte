<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- URLs include the resolved application base. */
	import { onMount } from 'svelte';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Combobox from './Combobox.svelte';
	import Icon from './Icon.svelte';
	import Compare from './Compare.svelte';
	import CompareList from './CompareList.svelte';
	import ComparisonRanking from './ComparisonRanking.svelte';
	import Heatmap from './Heatmap.svelte';
	import HourlyPatterns from './HourlyPatterns.svelte';
	import Distribution from './Distribution.svelte';
	import LocationComparison from './LocationComparison.svelte';
	import MetricLabel from './MetricLabel.svelte';
	import { tooltip } from '../tooltip';
	import {
		measurementRanges,
		measurementColor,
		measurementRangeIndex
	} from '../measurement-ranges';
	import {
		band,
		resolvedInterval,
		defaultCompareCities,
		displayDate,
		bands,
		latestYear,
		cityKey,
		dateOffset,
		decimal,
		number,
		selectedLocationKeys,
		type Manifest,
		type Filters,
		type QueryResult,
		type Entry,
		type Option,
		type TrendSeries
	} from '../data';
	const base = resolve('/');
	const filterPanelId = $props.id();
	let filtersExpanded = $state(false);
	let manifest = $state.raw<Manifest>();
	let result = $state.raw<QueryResult>();
	let loading = $state(true),
		error = $state(''),
		copied = $state(false),
		shareFallback = $state('');
	let worker: Worker;
	let exportWorker: Worker | undefined;
	let exporting = $state(false);
	let exportError = $state('');
	let request = 0;
	const p = $derived(page.url.searchParams);
	const view = $derived(page.params.view || 'state');
	const metric = $derived(
		manifest?.metrics.find((m) => m.id === p.get('metric')) ?? manifest?.metrics[0]
	);
	const coverage = $derived(manifest?.coverage[metric?.id ?? 'AQI']);
	const filters = $derived.by<Filters>(() => ({
		metric: metric?.id ?? 'AQI',
		start:
			p.get('start') ??
			(coverage
				? p.get('interval') === 'hour'
					? dateOffset(coverage.end, -6) < coverage.start
						? coverage.start
						: dateOffset(coverage.end, -6)
					: latestYear(coverage)
				: ''),
		end: p.get('end') ?? coverage?.end ?? '',
		states: p.getAll('state'),
		cities: p.getAll('city'),
		stations: p.getAll('station'),
		statistic: p.get('stat') === 'max' ? 'max' : 'mean',
		interval: ['hour', 'day', 'month'].includes(p.get('interval') ?? '')
			? (p.get('interval') as Filters['interval'])
			: 'auto',
		hourStart: Math.max(0, Math.min(23, Number(p.get('fromHour')) || 0)),
		hourEnd: p.has('toHour') ? Math.max(0, Math.min(24, Number(p.get('toHour')) || 0)) : 24,
		weekdays:
			p.get('weekdays') === 'weekday'
				? 'weekday'
				: p.get('weekdays') === 'weekend'
					? 'weekend'
					: 'all',
		compare: ['state', 'city', 'station'].includes(p.get('by') ?? '')
			? (p.get('by') as Filters['compare'])
			: 'city'
	}));
	const activeInterval = $derived(result?.interval ?? resolvedInterval(filters));
	const periodDays = $derived((Date.parse(filters.end) - Date.parse(filters.start)) / 86400000 + 1);
	const validDate = (value: string) =>
		/^\d{4}-\d{2}-\d{2}$/.test(value) &&
		Number.isFinite(Date.parse(value)) &&
		new Date(value).toISOString().slice(0, 10) === value;
	const invalid = $derived(
		!!manifest &&
			(!validDate(filters.start) || !validDate(filters.end) || filters.start > filters.end)
	);

	const search = $derived(p.get('q') ?? '');
	const sort = $derived(p.get('sort') ?? 'value-desc');

	const title = $derived(
		(view === 'compare' ? filters.compare : view) === 'state'
			? 'States & union territories'
			: (view === 'compare' ? filters.compare : view) === 'city'
				? 'Cities'
				: 'Monitoring stations'
	);

	const regionRows = $derived(
		!result
			? []
			: view === 'state'
				? result.byState
				: view === 'city'
					? result.byCity
					: result.byStation
	);
	const rows = $derived(
		!result
			? []
			: view === 'compare'
				? filters.compare === 'state'
					? result.byState
					: filters.compare === 'city'
						? result.byCity
						: result.byStation
				: regionRows
	);
	const sorted = $derived.by(() => {
		const [col, dir] = sort.split('-');
		return rows
			.filter((r) => matches(r, heatmapKind, search))
			.toSorted((a, b) => {
				const v =
					col.startsWith('band') && /^band[0-5]$/.test(col)
						? a.bins[Number(col.slice(4))] / a.count - b.bins[Number(col.slice(4))] / b.count
						: col === 'name'
							? a.label.localeCompare(b.label)
							: col === 'count'
								? a.count - b.count
								: col === 'poor'
									? a.poor / a.count - b.poor / b.count
									: col === 'max'
										? a.max - b.max
										: a.value - b.value;
				return (dir === 'asc' ? v : -v) || a.label.localeCompare(b.label);
			});
	});
	const visible = $derived(sorted);
	const locationSearch = $derived(p.get('locations') ?? '');
	const dotSearch = $derived(p.get('points') ?? '');
	const pointSeries = $derived.by(() => {
		if (!result) return [];
		return rows
			.filter((row) => matches(row, filters.compare, dotSearch))
			.flatMap((row) => {
				const series = result?.series.find((s) => s.key === row.key);
				return series ? [{ ...series, score: row.value }] : [];
			});
	});

	const patternSearch = $derived(p.get('patterns') ?? '');
	const patternSort = $derived(
		p.get('patternsort') === 'asc' ? 'asc' : p.get('patternsort') === 'desc' ? 'desc' : 'default'
	);
	const locationIndex = $derived.by(() => {
		const index: Record<string, string> = {};
		for (const station of manifest?.stations ?? []) {
			const text = `${station.id} ${station.name} ${station.city} ${station.state}`.toLowerCase();
			index['station:' + station.id] = text;
			index['known-state:' + station.state.toLowerCase()] = station.state;
			index['station-state:' + station.id] = station.state;
			index['known-city:' + station.city.toLowerCase()] = station.city.toLowerCase();
			index['station-city:' + station.id] = station.city.toLowerCase();
			index['city:' + cityKey(station)] = (index['city:' + cityKey(station)] ?? '') + ' ' + text;
			index['state:' + station.state] = (index['state:' + station.state] ?? '') + ' ' + text;
		}
		return index;
	});
	const matches = (row: { key: string; label: string }, kind: string, query: string) => {
		const exact = query.trim().toLowerCase(),
			state = locationIndex['known-state:' + exact];
		if (state) {
			if (kind === 'station') return locationIndex['station-state:' + row.key] === state;
			if (kind === 'city') return row.key.split('|')[0] === state;
			if (kind === 'state') return row.key === state;
		}
		if (kind === 'station' && locationIndex['known-city:' + exact])
			return locationIndex['station-city:' + row.key] === exact;

		const text = (row.label + ' ' + (locationIndex[kind + ':' + row.key] ?? '')).toLowerCase();
		return query
			.toLowerCase()
			.trim()
			.split(/\s+/)
			.every((word) => text.includes(word));
	};
	const distributionEntity = $derived(
		view === 'state' ? 'State' : view === 'city' ? 'City' : 'Station'
	);
	const distributionRows = $derived(
		(view === 'state'
			? (result?.byState ?? [])
			: view === 'city'
				? (result?.byCity ?? [])
				: (result?.byStation ?? [])
		).filter((row) => matches(row, view, p.get('distribution') ?? ''))
	);
	const distributionBins = $derived.by(() => {
		const counts = bands.map(() => 0);
		for (const row of distributionRows) {
			const index =
				filters.metric === 'AQI'
					? bands.findIndex((b) => row.value <= b.max)
					: measurementRangeIndex(row.value, measurementBands);
			counts[index < 0 ? 5 : index]++;
		}
		return counts;
	});

	const stations = $derived(
		(manifest?.stations ?? []).filter(
			(s) =>
				(!filters.states.length || filters.states.includes(s.state)) &&
				(!filters.cities.length || filters.cities.includes(cityKey(s)))
		)
	);
	const stateOptions = $derived([
		{ value: '', label: 'All states' },
		...[...new Set(manifest?.stations.map((s) => s.state) ?? [])]
			.sort()
			.map((s) => ({ value: s, label: s, keywords: locationIndex['state:' + s] }))
	]);
	const cityOptions = $derived([
		{ value: '', label: 'All cities' },
		...[
			...new Map(
				(manifest?.stations ?? [])
					.filter((s) => !filters.states.length || filters.states.includes(s.state))
					.map((s) => [
						cityKey(s),
						{
							value: cityKey(s),
							label: s.city,
							detail: s.state,
							keywords: locationIndex['city:' + cityKey(s)]
						}
					])
			).values()
		].sort((a, b) => a.label.localeCompare(b.label))
	]);
	const stationOptions = $derived([
		{ value: '', label: 'All stations' },
		...stations.map((s) => ({
			value: s.id,
			label: s.name,
			detail: s.city,
			keywords: s.state + ' ' + s.city + ' ' + s.id
		}))
	]);
	const headline = $derived(
		result ? (filters.statistic === 'max' ? result.max : result.mean) : NaN
	);
	const isAQI = $derived(filters.metric === 'AQI');
	const ranked = $derived(
		(view === 'compare' ? rows : regionRows).filter((row) =>
			matches(row, heatmapKind, locationSearch)
		)
	);
	const peak = $derived(isAQI ? 500 : Math.max(1, ...ranked.map((r) => r.value)) * 1.05);
	const heatmapKind = $derived(
		view === 'compare'
			? filters.compare
			: view === 'state'
				? 'state'
				: view === 'city'
					? 'city'
					: 'station'
	);
	const heatmapSeries = $derived.by(() => {
		if (!result) return [];
		const ranking =
			heatmapKind === 'state'
				? result.byState
				: heatmapKind === 'city'
					? result.byCity
					: result.byStation;
		return ranking
			.filter((row) => matches(row, heatmapKind, patternSearch))
			.flatMap((row) => {
				const series = result?.series.find((s) => s.key === row.key);
				return series ? [series] : [];
			});
	});

	const timeline = $derived.by<TrendSeries[]>(() => {
		if (!result) return [];
		const national = { key: 'national', label: 'National mean', trend: result.nationalTrend };
		const { hourly, expectedHours, series } = result;
		const eligible = new Map(
			series
				.filter((location) => {
					const reported = hourly ? location.reportedHours : location.reportedDays;
					const expected = hourly ? expectedHours : periodDays;
					return location.trend.length > 0 && reported * 5 >= expected * 4;
				})
				.map((location) => [location.key, location.trend])
		);
		const highest = rows.find((row) => eligible.has(row.key));
		const lowest = rows.findLast((row) => eligible.has(row.key));
		const selected = new Set(view === 'compare' ? selectedLocationKeys(filters) : []);
		const remaining = series
			.filter(
				(location) =>
					selected.has(location.key) &&
					location.key !== highest?.key &&
					location.key !== lowest?.key &&
					location.trend.length > 0
			)
			.map((location) => ({
				key: `location:${location.key}`,
				label: location.label,
				trend: location.trend,
				muted: true
			}));
		if (!highest || !lowest) return [...remaining, national];

		const line = (row: Entry, key: string) => ({
			key,
			label: row.label,
			trend: eligible.get(row.key)!
		});
		return highest.key === lowest.key
			? [...remaining, line(highest, 'both'), national]
			: [...remaining, line(highest, 'worst'), line(lowest, 'best'), national];
	});

	const measurementBands = $derived.by(() => {
		let maximum = 0;
		for (const row of result?.byStation ?? []) maximum = Math.max(maximum, row.value);
		for (const point of result?.nationalTrend ?? []) maximum = Math.max(maximum, point.value);
		for (const location of result?.series ?? [])
			for (const point of location.trend) maximum = Math.max(maximum, point.value);
		return measurementRanges(maximum, filters.metric, metric?.unit ?? '');
	});

	const tableRanges = $derived(
		isAQI
			? bands.map((b) => ({ label: b.label, color: b.color }))
			: measurementBands.map((b) => ({ label: b.category ?? b.label, color: b.color }))
	);
	const categoryColumns = $derived(
		tableRanges.map((b, index) => ({ id: 'band' + index, label: b.label }))
	);
	function url(path: string, changes: Record<string, string | string[] | null> = {}) {
		const params = new SvelteURLSearchParams(page.url.searchParams.toString());
		for (const [key, value] of Object.entries(changes)) {
			params.delete(key);
			if (value !== null)
				for (const item of Array.isArray(value) ? value : [value]) params.append(key, item);
		}
		return base + (path === 'state' ? '' : path) + (params.size ? '?' + params.toString() : '');
	}
	function update(changes: Record<string, string | string[] | null>, path = view) {
		void goto(url(path, changes), { reset: false });
	}
	function pickState(values: string[]) {
		update({ state: values, city: null, station: null, q: null });
	}
	function pickCity(values: string[]) {
		update({ city: values, station: null, q: null });
	}
	function drill(row: Entry, kind = view) {
		if (kind === 'state')
			update(
				{
					state: [row.key],
					city: null,
					station: null,
					q: null,
					locations: null,
					points: null,
					patterns: null,
					distribution: null
				},
				'city'
			);
		else if (kind === 'city')
			update(
				{
					city: [row.key],
					station: null,
					q: null,
					locations: null,
					points: null,
					patterns: null,
					distribution: null
				},
				'station'
			);
		else if (kind === 'station')
			update({
				station: [row.key],
				q: null,
				locations: null,
				points: null,
				patterns: null,
				distribution: null
			});
	}
	function changeMetric(value: string[]) {
		const next = value[0] ?? 'AQI',
			range = manifest?.coverage[next];
		update({
			metric: next,
			start: range
				? filters.interval === 'hour'
					? dateOffset(range.end, -6) < range.start
						? range.start
						: dateOffset(range.end, -6)
					: latestYear(range)
				: null,
			end: range?.end ?? null,
			q: null
		});
	}
	function preset(days: number) {
		if (coverage)
			update({
				start:
					days === 365
						? latestYear(coverage)
						: days
							? dateOffset(coverage.end, -days + 1)
							: coverage.start,
				end: coverage.end,
				interval: 'auto'
			});
	}
	function resolution(interval: string) {
		update({
			interval,
			...(interval === 'hour' && periodDays > 31 ? { start: dateOffset(filters.end, -6) } : {})
		});
	}

	function inspectDay(date: string) {
		update({ start: date.slice(0, 10), end: date.slice(0, 10), interval: 'hour' });
	}
	function saveBlob(blob: Blob, filename: string) {
		const href = URL.createObjectURL(blob),
			a = document.createElement('a');
		a.href = href;
		a.download = filename;
		a.click();
		setTimeout(() => URL.revokeObjectURL(href), 1000);
	}
	function exportHourly() {
		if (!manifest || exporting) return;
		exportError = '';
		exporting = true;
		exportWorker = new Worker(new URL('../query.worker.ts', import.meta.url), { type: 'module' });
		exportWorker.onmessage = ({ data }: MessageEvent<{ csv?: Blob; error?: string }>) => {
			exporting = false;
			if (data.error) exportError = data.error;
			else if (data.csv)
				saveBlob(data.csv, `cpcb-${filters.metric}-hourly-${filters.start}-${filters.end}.csv`);
			exportWorker?.terminate();
			exportWorker = undefined;
		};
		exportWorker.onerror = () => {
			exporting = false;
			exportError = 'Hourly export failed. Retry the download.';
			exportWorker?.terminate();
			exportWorker = undefined;
		};
		exportWorker.postMessage({ id: 1, action: 'export', filters, manifest, base });
	}
	function sortBy(column: string) {
		update({ sort: sort === column + '-desc' ? column + '-asc' : column + '-desc' });
	}
	async function share() {
		try {
			await navigator.clipboard.writeText(location.href);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			shareFallback = location.href;
		}
	}
	function download() {
		const cell = (v: unknown) =>
			'"' +
			String(typeof v === 'string' && /^[-=+@]/.test(v) ? "'" + v : v).replaceAll('"', '""') +
			'"';
		const csv = [
			[
				'Location / period',
				`${filters.statistic} ${metric?.unit}`,
				`Maximum ${metric?.unit}`,
				'Valid hourly readings',
				...tableRanges.map((b) => b.label + ' (%)')
			],
			...sorted.map((r) => [
				r.label,
				r.value,
				r.max,
				r.count,
				...tableRanges.map((_, i) => (100 * r.bins[i]) / r.count)
			])
		]
			.map((row) => row.map(cell).join(','))
			.join('\r\n');
		const href = URL.createObjectURL(
			new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' })
		);
		const a = document.createElement('a');
		a.href = href;
		a.download = `cpcb-${filters.metric}-${view}-${filters.start}-${filters.end}.csv`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(href), 1000);
	}
	onMount(() => {
		worker = new Worker(new URL('../query.worker.ts', import.meta.url), { type: 'module' });
		worker.onmessage = ({
			data
		}: MessageEvent<{ id: number; error?: string; result?: QueryResult }>) => {
			if (data.id !== request) return;
			loading = false;
			if (data.error) {
				error = data.error;
				result = undefined;
			} else {
				result = data.result;
				error = '';
			}
		};
		worker.onerror = () => {
			error = 'The data worker could not start. Reload to try again.';
			loading = false;
		};
		const controller = new AbortController();
		fetch(base + 'data/manifest.json', { signal: controller.signal })
			.then((r) => {
				if (!r.ok) throw new Error('Data manifest unavailable. Run pnpm data:prepare.');
				return r.json() as Promise<Manifest>;
			})
			.then((m) => (manifest = m))
			.catch((e: unknown) => {
				if (!(e instanceof Error) || e.name !== 'AbortError') {
					error = e instanceof Error ? e.message : 'Could not load the data manifest.';
					loading = false;
				}
			});
		return () => {
			controller.abort();
			worker.terminate();
			exportWorker?.terminate();
		};
	});
	const queryFilters = $derived(
		JSON.stringify({
			...filters,
			compare: heatmapKind,
			interval: filters.interval
		})
	);
	$effect(() => {
		const serialized = queryFilters;
		if (!manifest || !worker) return;
		request++;
		exportWorker?.terminate();
		exportWorker = undefined;
		exporting = false;
		exportError = '';
		result = undefined;
		error = '';
		if (invalid) {
			loading = false;
			return;
		}
		loading = true;
		worker.postMessage({
			id: request,
			filters: JSON.parse(serialized) as Filters,
			manifest,
			base,
			includeAllSelectedSeries: view === 'compare'
		});
	});
</script>

<svelte:head>
	<meta
		name="description"
		content="Explore India's station-level AQI and pollutant measurements, trends and location comparisons."
	/>
</svelte:head>
<main data-query-state={loading ? 'loading' : error || invalid ? 'error' : 'ready'}>
	<div class="view-tools">
		<nav aria-label="Data views">
			{#each [{ id: 'state', label: 'State' }, { id: 'city', label: 'City' }, { id: 'station', label: 'Station' }, { id: 'compare', label: 'Compare' }] as tab (tab.id)}<a
					href={url(tab.id, {
						q: null,
						sort: null,
						locations: null,
						points: null,
						patterns: null,
						distribution: null,
						...(view === 'compare' && tab.id !== 'compare'
							? { state: null, city: null, station: null }
							: {}),
						...(tab.id === 'compare' && view !== 'compare'
							? {
									by: 'city',
									state: null,
									station: null,
									city: defaultCompareCities,
									interval: 'day'
								}
							: {})
					})}
					class:active={view === tab.id}
					aria-current={view === tab.id ? 'page' : undefined}
				>
					{tab.label}
				</a>{/each}
		</nav>
		<div class="actions">
			<button
				onclick={() => void goto(base)}
				title="Reset all filters"
				aria-label="Reset all filters"
			>
				<Icon name="filter-x" />
			</button><button
				onclick={share}
				title="Copy link to this view"
				aria-label="Copy link to this view"
				class:copied
			>
				<Icon name={copied ? 'check' : 'share'} />
			</button>
		</div>
	</div>
	<div class="filter-controls">
		<button
			class="filter-toggle"
			type="button"
			aria-expanded={filtersExpanded}
			aria-controls={filterPanelId}
			onclick={() => (filtersExpanded = !filtersExpanded)}
		>
			Filters <Icon name="chevron-down" size={16} />
		</button>
		<div class="filter-panel" id={filterPanelId}>
			<div class="filters">
				<fieldset>
					<legend>Location</legend>
					<div class="filter-pair">
						<Combobox
							label="State"
							options={stateOptions}
							value={filters.states}
							onselect={pickState}
							multiple
						/><Combobox
							label="City"
							options={cityOptions}
							value={filters.cities}
							onselect={pickCity}
							multiple
						/>
					</div>
					<div class="station-filter">
						<Combobox
							label="Station"
							options={stationOptions}
							value={filters.stations}
							onselect={(v: string[]) => update({ station: v, q: null })}
							multiple
						/>
					</div>
				</fieldset>
				<fieldset>
					<legend>Period</legend>
					<div class="filter-pair dates">
						<input
							aria-label="From date"
							type="date"
							value={filters.start}
							onchange={(e) => update({ start: e.currentTarget.value })}
						/><span class="date-separator">to</span><input
							aria-label="To date"
							type="date"
							value={filters.end}
							onchange={(e) => update({ end: e.currentTarget.value })}
						/>
					</div>
					<div class="presets">
						{#each [[1, '1 day'], [7, '1 week'], [30, '1 month'], [365, '1 year']] as [days, label] (days)}<button
								onclick={() => {
									if (+days <= 7 && +days > 0) {
										if (coverage)
											update({
												start:
													dateOffset(coverage.end, -Number(days) + 1) < coverage.start
														? coverage.start
														: dateOffset(coverage.end, -Number(days) + 1),
												end: coverage.end,
												interval: 'auto'
											});
									} else preset(+days);
								}}
							>
								{label}
							</button>{/each}
					</div>
				</fieldset>
				<fieldset>
					<legend>Measurement</legend>
					<div class="filter-pair">
						<Combobox
							label="Pollutant or AQI"
							options={(manifest?.metrics ?? []).map((m) => ({
								value: m.id,
								label: m.id,
								keywords: m.id.replace(/\d/g, (digit) => '₀₁₂₃₄₅₆₇₈₉'[Number(digit)]),
								detail: m.unit
							}))}
							value={[filters.metric]}
							onselect={changeMetric}
						>
							{#snippet optionLabel(option: Option)}<MetricLabel metric={option.value} />{/snippet}
						</Combobox><Combobox
							label="Statistic"
							options={[
								{ value: 'mean', label: 'Mean' },
								{ value: 'max', label: 'Maximum' }
							]}
							value={[filters.statistic]}
							onselect={(v: string[]) => update({ stat: v[0] })}
						/>
					</div>
					{#if view === 'compare'}
						<div class="compare-toolbar" role="group" aria-label="Compare by">
							<span>Compare by</span>
							<div class="segmented small">
								{#each ['state', 'city', 'station'] as by (by)}<button
										aria-pressed={filters.compare === by}
										onclick={() => update({ by })}
									>
										{by}
									</button>{/each}
							</div>
						</div>
					{/if}
				</fieldset>
			</div>
		</div>
	</div>
	{#if shareFallback}<p class="notice">
			<label>Copy this link<input readonly value={shareFallback} /></label><button
				onclick={() => (shareFallback = '')}
			>
				Close
			</button>
		</p>{/if}
	{#if invalid}<p class="notice error" role="alert">
			Choose valid dates with the start on or before the end.
		</p>{/if}
	{#if error}<p class="notice error" role="alert">
			{error} <button onclick={() => location.reload()}>Retry</button>
		</p>{/if}
	<div class="selection-status" aria-live="polite" aria-busy={loading}>
		{#if loading}<span class="loader"></span><span>Loading observations…</span>
		{:else if result?.count}<p class="selection-sentence">
				{filters.statistic === 'mean' ? 'Mean' : 'Maximum'}
				<MetricLabel metric={filters.metric} /> of
				<span
					class="selection-value"
					data-testid="total"
					title={String(headline)}
					style:color={isAQI ? band(headline).color : measurementColor(headline, measurementBands)}
				>
					{decimal(headline)}
				</span>{isAQI ? '' : ' ' + metric?.unit} across
				<span class="summary-count">
					<strong>{number(result.stations)}</strong>
					{result.stations === 1 ? 'station' : 'stations'}
				</span>
				from <time class="summary-date" datetime={filters.start}>{displayDate(filters.start)}</time>
				to <time class="summary-date" datetime={filters.end}>{displayDate(filters.end)}</time>
			</p>
		{:else if !error && !invalid}<span>
				No observations for this selection. Try another period or clear the location filters.
			</span>{/if}
	</div>
	{#if result?.count}
		{#snippet overTime(prefix: string)}
			<div class="chart-heading">
				<h2>{prefix}<MetricLabel metric={filters.metric} /> over time</h2>
				<div class="segmented small">
					{#each ['hour', 'day', 'month'] as interval (interval)}<button
							aria-pressed={activeInterval === interval}
							onclick={() => resolution(interval)}
						>
							{interval}
						</button>{/each}
				</div>
			</div>
			<Compare
				series={timeline}
				unit={metric?.unit ?? ''}
				interval={activeInterval}
				ranges={measurementBands}
				aqi={isAQI}
				onzoom={activeInterval === 'day' ? inspectDay : undefined}
			/>
			{#if timeline.every((line) => line.muted || line.key === 'national')}
				<p class="chart-note">
					Best and worst locations need readings in at least 80% of {result?.hourly
						? 'matching hours'
						: 'days'}.
				</p>
			{/if}
		{/snippet}
		<div class="content">
			<div
				class="charts"
				style:--comparison-rows={rows.length}
				class:compare-charts={view === 'compare'}
			>
				{#if view === 'compare'}
					<section class="comparison-ranking-panel">
						<div class="chart-heading">
							<h2>
								{filters.statistic === 'mean' ? 'Mean' : 'Maximum'}
								<MetricLabel metric={filters.metric} /> by {filters.compare}
							</h2>
						</div>
						<label class="section-search search-field">
							<Icon name="search" size={16} /><input
								aria-label="Search comparison locations"
								placeholder="Find a location…"
								value={p.get('comparison') ?? ''}
								oninput={(e) => update({ comparison: e.currentTarget.value || null })}
							/>
						</label>
						<ComparisonRanking
							rows={rows.filter((row) => matches(row, filters.compare, p.get('comparison') ?? ''))}
							aqi={isAQI}
							ranges={measurementBands}
							unit={metric?.unit ?? ''}
							onselect={(key: string) =>
								drill(
									{ key, label: '', value: 0, count: 0, max: 0, poor: 0, bins: [], stations: 0 },
									filters.compare
								)}
						/>
					</section>
					<section class="comparison-panel">
						<div class="chart-heading">
							<h2>
								Station <MetricLabel metric={filters.metric} /> distribution by {filters.compare}
							</h2>
						</div>
						<label class="section-search search-field">
							<Icon name="search" size={16} /><input
								aria-label="Search locations"
								placeholder="Find a location…"
								value={locationSearch}
								oninput={(e) => update({ locations: e.currentTarget.value || null })}
							/>
						</label>
						<LocationComparison
							locations={rows.filter((row) => matches(row, filters.compare, locationSearch))}
							stations={result.byStation}
							metadata={manifest?.stations ?? []}
							by={filters.compare}
							unit={metric?.unit ?? ''}
							ranges={measurementBands}
							aqi={isAQI}
							statistic={filters.statistic}
							onselect={(key: string) =>
								drill(
									{ key, label: '', value: 0, count: 0, max: 0, poor: 0, bins: [], stations: 0 },
									filters.compare
								)}
						/>
					</section>
					<section class="compare-national-panel">
						{@render overTime('')}
					</section>
					<section class="compare-points-panel">
						<div class="chart-heading">
							<h2><MetricLabel metric={filters.metric} /> trends by {filters.compare}</h2>
						</div>
						<label class="section-search search-field">
							<Icon name="search" size={16} /><input
								aria-label="Search time-series locations"
								placeholder="Find a location…"
								value={dotSearch}
								oninput={(e) => update({ points: e.currentTarget.value || null })}
							/>
						</label>
						<CompareList
							series={pointSeries}
							unit={metric?.unit ?? ''}
							ranges={measurementBands}
							aqi={isAQI}
							statistic={filters.statistic}
							onselect={(key: string) =>
								drill(
									{ key, label: '', value: 0, count: 0, max: 0, poor: 0, bins: [], stations: 0 },
									filters.compare
								)}
						/>
					</section>
				{:else}
					<section class="overview-panel">
						<div class="chart-heading">
							<h2>
								<MetricLabel metric={filters.metric} /> by {view === 'state'
									? 'state'
									: view === 'city'
										? 'city'
										: 'station'}
							</h2>
						</div>
						<label class="section-search search-field">
							<Icon name="search" size={16} /><input
								aria-label="Search locations"
								placeholder="Find a location…"
								value={locationSearch}
								oninput={(e) => update({ locations: e.currentTarget.value || null })}
							/>
						</label>
						<ol class="ranking section-scroll" use:tooltip>
							{#each ranked as row (row.key)}<li>
									<button
										onclick={() => drill(row, view)}
										data-tooltip={`${row.label}\n${decimal(row.value)} ${metric?.unit}`}
										data-tooltip-aqi={isAQI ? row.value : undefined}
									>
										<span class="rank-content">
											<span class="rank-label">{row.label}</span><span class="rank-track">
												<span
													style:width={(100 * row.value) / peak + '%'}
													style:background={isAQI
														? band(row.value).color
														: measurementColor(row.value, measurementBands)}
												></span>
											</span>
										</span><span
											class="rank-value"
											style:color={isAQI
												? band(row.value).color
												: measurementColor(row.value, measurementBands)}
										>
											{decimal(row.value)}
										</span>
									</button>
								</li>{:else}<li class="empty-section">No matches</li>{/each}
						</ol>
					</section>
					<section class="timeline-panel">
						{@render overTime(filters.statistic === 'max' ? 'Maximum ' : '')}
					</section>
					<section class="distribution-panel">
						<div class="chart-heading">
							<h2>
								<MetricLabel metric={filters.metric} /> distribution by {distributionEntity.toLowerCase()}
							</h2>
						</div>
						<label class="section-search search-field">
							<Icon name="search" size={16} /><input
								aria-label="Search distribution locations"
								placeholder="Find a location…"
								value={p.get('distribution') ?? ''}
								oninput={(e) => update({ distribution: e.currentTarget.value || null })}
							/>
						</label>

						<Distribution
							bins={distributionBins}
							count={distributionRows.length}
							entity={distributionEntity}
							statistic={filters.statistic}
							metric={filters.metric}
							categories={isAQI
								? undefined
								: measurementBands.map((b) => ({
										label: b.category ?? b.label,
										color: b.color,
										range: b.label.replace(/^.*\(/, '').replace(/\)$/, '')
									}))}
						/>
					</section>
					<section
						class="heatmap-panel"
						class:has-hourly-chart={result.hourly && periodDays <= 31}
						id="location-patterns"
					>
						<div class="chart-heading">
							<h2><MetricLabel metric={filters.metric} /> by {heatmapKind} over time</h2>
						</div>
						<label class="section-search search-field">
							<Icon name="search" size={16} /><input
								aria-label="Search temporal locations"
								placeholder="Find a location…"
								value={patternSearch}
								oninput={(e) => update({ patterns: e.currentTarget.value || null })}
							/>
						</label>
						<Heatmap
							ranges={measurementBands}
							columnLabel={heatmapKind === 'state'
								? 'State'
								: heatmapKind === 'city'
									? 'City'
									: 'Station'}
							sort={patternSort}
							onsort={(next: 'asc' | 'desc' | 'default') =>
								update({ patternsort: next === 'default' ? null : next })}
							series={heatmapSeries}
							start={filters.start}
							end={filters.end}
							metric={filters.metric}
							unit={metric?.unit ?? ''}
							statistic={filters.statistic}
							monthly={activeInterval === 'month'}
							onselect={(key: string) =>
								drill(
									{ key, label: '', value: 0, count: 0, max: 0, poor: 0, bins: [], stations: 0 },
									heatmapKind
								)}
						/>
					</section>
				{/if}
			</div>
			{#if result.hourly}
				<HourlyPatterns
					calendar={result.calendar}
					start={filters.start}
					end={filters.end}
					metric={filters.metric}
					unit={metric?.unit ?? ''}
					ranges={measurementBands}
					onday={inspectDay}
				/>
				{#if result.seriesLimited}<p class="chart-note">
						Time-series panels show the ten highest locations, {view === 'compare'
							? 'all explicitly selected locations'
							: 'up to ten explicitly selected locations'} and eligible best/worst locations. Filter locations
						to explore others; rankings and summaries include every matching location.
					</p>{/if}
			{/if}
			<section class="data-table">
				<div class="table-body">
					<div class="chart-heading table-title">
						<h2>{title}</h2>
					</div>
					<div class="table-tools">
						<label class="search-field">
							<Icon name="search" size={14} /><input
								aria-label="Filter table"
								placeholder="Filter rows…"
								value={search}
								oninput={(e) => update({ q: e.currentTarget.value || null })}
							/>
						</label>
					</div>
					<div class="table-scroll">
						<table class="category-table">
							<thead>
								<tr>
									{#each [{ id: 'name', label: 'Location' }, { id: 'value', label: filters.statistic === 'mean' ? 'Mean' : 'Max' }, ...categoryColumns] as col (col.id)}<th
											class:numeric={col.id !== 'name'}
											aria-sort={sort.startsWith(col.id + '-')
												? sort.endsWith('asc')
													? 'ascending'
													: 'descending'
												: undefined}
										>
											<button class="sort-button" onclick={() => sortBy(col.id)}>
												{col.label}<span class="sort-mark">
													{sort.startsWith(col.id + '-') ? (sort.endsWith('asc') ? '↑' : '↓') : ''}
												</span>
											</button>
										</th>{/each}
								</tr>
							</thead><tbody>
								{#each visible as row (row.key)}<tr data-key={row.key}>
										<td>
											<button
												class="row-link"
												onclick={() => drill(row, view === 'compare' ? filters.compare : view)}
											>
												{row.label}
											</button>
										</td><td
											class="numeric"
											title={String(row.value)}
											style:color={isAQI
												? band(row.value).color
												: measurementColor(row.value, measurementBands)}
										>
											{decimal(row.value)}
										</td>{#each tableRanges as category, i (category.label)}<td
												class="numeric aqi-share"
												style:color={category.color}
												title={`${category.label}: ${decimal((100 * row.bins[i]) / row.count)}% of valid ${filters.metric} readings`}
											>
												{decimal((100 * row.bins[i]) / row.count)}%
											</td>{/each}
									</tr>{:else}<tr>
										<td colspan={2 + tableRanges.length} class="table-message">
											No rows match “{search}”.
										</td>
									</tr>{/each}
							</tbody>
						</table>
					</div>
					<div class="table-bottom">
						<button
							class="export-button"
							onclick={activeInterval === 'hour' ? exportHourly : download}
							disabled={exporting}
							aria-label={activeInterval === 'hour' ? 'Hourly CSV' : 'Summary CSV'}
							title={activeInterval === 'hour'
								? 'Export station observations with IST and UTC timestamps'
								: 'Export table summary'}
						>
							<Icon name="download" size={15} />{exporting
								? 'Preparing…'
								: activeInterval === 'hour'
									? 'Hourly CSV'
									: 'Summary CSV'}
						</button>
						{#if exporting}<button
								onclick={() => {
									exportWorker?.terminate();
									exportWorker = undefined;
									exporting = false;
								}}
							>
								Cancel export
							</button>{/if}
						{#if exportError}<p role="alert">{exportError}</p>{/if}
					</div>
				</div>
			</section>
		</div>
	{/if}
</main>
