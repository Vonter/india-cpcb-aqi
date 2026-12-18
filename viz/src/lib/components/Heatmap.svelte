<script lang="ts">
	import { measurementColor, type MeasurementRange } from '../measurement-ranges';
	/* eslint-disable svelte/prefer-svelte-reactivity -- Maps are local accumulators rebuilt in the derived computation. */
	import { tooltip } from '../tooltip';
	import { displayMonth, displayDate, band, bands, dateOffset, decimal, type Entry } from '../data';
	let {
		ranges,
		series,
		start,
		end,
		metric,
		unit,
		statistic,
		monthly = false,
		columnLabel = 'Location',
		sort = 'default',
		onsort,
		onselect
	}: {
		ranges: MeasurementRange[];
		series: { key: string; label: string; trend: Entry[] }[];
		start: string;
		end: string;
		metric: string;
		unit: string;
		statistic: 'mean' | 'max';
		monthly?: boolean;
		columnLabel?: string;
		sort?: 'default' | 'asc' | 'desc';
		onsort: (next: 'default' | 'asc' | 'desc') => void;
		onselect: (key: string) => void;
	} = $props();
	let available = $state(1200);
	const labelWidth = $derived(available < 600 ? 200 : 300);
	const useMonths = $derived(monthly || (Date.parse(end) - Date.parse(start)) / 86400000 > 62);
	const periods = $derived.by(() => {
		const dates: string[] = [];
		if (useMonths) {
			let d = start.slice(0, 7);
			while (d <= end.slice(0, 7)) {
				dates.push(d);
				const [y, m] = d.split('-').map(Number);
				d = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
			}
		} else {
			let d = start;
			while (d <= end) {
				dates.push(d);
				d = dateOffset(d, 1);
			}
		}
		return dates;
	});
	const nextSort = $derived(sort === 'default' ? 'asc' : sort === 'asc' ? 'desc' : 'default');
	const sortAction = $derived(
		nextSort === 'asc'
			? 'sort alphabetically'
			: nextSort === 'desc'
				? 'sort in reverse alphabetical order'
				: 'restore default order'
	);
	const orderedSeries = $derived(
		sort === 'default'
			? series
			: series.toSorted(
					(a, b) =>
						(sort === 'asc' ? 1 : -1) *
						a.label.localeCompare(b.label, 'en-IN', { sensitivity: 'base' })
				)
	);
	const rows = $derived(
		orderedSeries.map((s) => {
			const groups = new Map<string, { sum: number; count: number; max: number }>();
			for (const p of s.trend) {
				const key = useMonths ? p.key.slice(0, 7) : p.key.slice(0, 10);
				const g = groups.get(key) ?? { sum: 0, count: 0, max: 0 };
				g.sum += p.sum ?? p.value * p.count;
				g.count += p.count;
				g.max = Math.max(g.max, p.max);
				groups.set(key, g);
			}
			return {
				...s,
				values: new Map(
					[...groups].map(([key, g]) => [key, statistic === 'max' ? g.max : g.sum / g.count])
				)
			};
		})
	);

	const cellWidth = $derived(
		Math.max(24, (Math.max(available, 760) - labelWidth - 8) / Math.max(1, periods.length))
	);
	const chartWidth = $derived(Math.max(available, labelWidth + 8 + periods.length * cellWidth));

	const fill = (value: number | undefined) =>
		value === undefined
			? 'var(--soft-line)'
			: metric === 'AQI'
				? band(value).color
				: measurementColor(value, ranges);
</script>

{#if !rows.length}<p class="empty-section">No matches</p>{/if}
<div class="heatmap-scroll" bind:clientWidth={available} use:tooltip>
	<svg
		class="heatmap"
		viewBox="0 0 {chartWidth} {rows.length * 38 + 58}"
		style:width={chartWidth + 'px'}
		style:min-width={chartWidth + 'px'}
		role="group"
		aria-label="{useMonths ? 'Monthly' : 'Daily'} {metric} by location"
	>
		<foreignObject x="0" y="0" width={labelWidth - 12} height="28">
			<div
				class="heatmap-column-header"
				role="columnheader"
				aria-sort={sort === 'asc' ? 'ascending' : sort === 'desc' ? 'descending' : 'none'}
			>
				<button
					type="button"
					onclick={() => onsort(nextSort)}
					aria-label={`${columnLabel}: ${sortAction}`}
					title={sortAction}
				>
					{columnLabel}<span class="sort-mark" aria-hidden="true">
						{sort === 'asc' ? '↑' : sort === 'desc' ? '↓' : '↕'}
					</span>
				</button>
			</div>
		</foreignObject>

		{#each rows as row, i (row.key)}
			<a
				href="#location-patterns"
				onclick={(e) => {
					e.preventDefault();
					onselect(row.key);
				}}
				aria-label="Explore {row.label}"
				data-tooltip={row.label}
			>
				<text x="0" y={i * 38 + 53} fill="var(--text)">
					{row.label.length > (available < 600 ? 18 : 25)
						? row.label.slice(0, available < 600 ? 17 : 24) + '…'
						: row.label}<title>
						{row.label}
					</title>
				</text>
			</a>
			{#each periods as date, j (date)}
				{@const value = row.values.get(date)}
				<rect
					x={labelWidth + j * cellWidth}
					y={i * 38 + 32}
					width={cellWidth - 3}
					height="30"
					rx="1"
					fill={fill(value)}
					role="button"
					tabindex="0"
					aria-label="{row.label} {useMonths
						? 'in ' + displayMonth(date)
						: 'on ' + displayDate(date)}: {value === undefined
						? 'No data'
						: decimal(value) + ' ' + unit}"
					data-tooltip={`${row.label} ${useMonths ? 'in ' + displayMonth(date) : 'on ' + displayDate(date)}\n${value === undefined ? 'No data' : decimal(value) + ' ' + unit}`}
					data-value={value}
					data-tooltip-aqi={metric === 'AQI' ? value : undefined}
					onclick={(e) => e.currentTarget.focus()}
					onkeydown={(e) => {
						if (e.key === 'Enter' || e.key === ' ') {
							e.preventDefault();
							e.currentTarget.focus();
						}
					}}
				>
				</rect>
			{/each}
		{/each}
		{#each periods as date, j (date)}
			{#if j === 0 || j === periods.length - 1 || (j % Math.max(1, Math.ceil(periods.length / 8)) === 0 && j < periods.length - Math.ceil(periods.length / 8))}
				<text
					x={labelWidth + j * cellWidth}
					y={20}
					fill="var(--muted)"
					text-anchor={j === periods.length - 1 ? 'end' : 'start'}
				>
					{useMonths ? displayMonth(date) : date.slice(5)}
				</text>
			{/if}
		{/each}
	</svg>
</div>
<div class="heatmap-bottom">
	<div class="color-key">
		{#if metric === 'AQI'}{#each bands as b (b.label)}<span>
					<i style:background={b.color}></i>{b.label}
				</span>{/each}{:else}{#each ranges as range (range.lower)}<span>
					<i style:background={range.color}></i>{range.label}
				</span>{/each}<span>{unit}</span>{/if}<span>
			<i style:background="var(--soft-line)"></i>No data
		</span>
	</div>
</div>
