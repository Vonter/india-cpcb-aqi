<script lang="ts">
	import {
		measurementColor,
		measurementTicks,
		formatMeasurement,
		type MeasurementRange
	} from '../measurement-ranges';
	import { tooltip } from '../tooltip';
	import { splitAqiLine, splitMeasurementLine } from '../trend-colors';
	import {
		displayMonth,
		displayPeriod,
		periodStamp,
		band,
		bands,
		decimal,
		type Entry,
		type TrendSeries
	} from '../data';
	let {
		ranges,
		series,
		unit,
		interval = 'day',
		aqi = false,
		onzoom,
		height = 280
	}: {
		ranges: MeasurementRange[];
		series: TrendSeries[];
		unit: string;
		interval?: string;
		aqi?: boolean;
		height?: number;
		onzoom?: (date: string) => void;
	} = $props();
	let width = $state(660);
	let highlighted = $state<string>();
	const plotHeight = $derived(width < 480 ? Math.min(height, height > 300 ? 320 : 240) : height);
	const colorRanges = $derived(
		aqi
			? bands.map((range, i) => ({
					lower: i ? bands[i - 1].max : 0,
					upper: range.max,
					color: range.color
				}))
			: ranges
	);
	const pieces = (from: number, to: number) =>
		aqi ? splitAqiLine(from, to) : splitMeasurementLine(from, to, ranges);
	const points = $derived(series.flatMap((s) => s.trend));
	const dates = $derived([...new Set(points.map((p) => p.key))].sort());
	const stamp = periodStamp;
	const min = $derived(stamp(dates[0] ?? '2000-01-01'));
	const max = $derived(stamp(dates.at(-1) ?? '2000-01-01'));
	const ceiling = $derived(aqi ? 500 : (ranges.at(-1)?.upper ?? 1));
	const ticks = $derived(aqi ? [0, 100, 200, 300, 400, 500] : measurementTicks(ranges));
	const labelWidth = $derived(Math.min(240, Math.max(128, width * 0.3)));
	const plotRight = $derived(width - labelWidth);
	const axisDates = $derived(
		[
			...new Set(
				plotRight - 48 < 360
					? [dates[0], dates.at(-1)]
					: [dates[0], dates[Math.floor((dates.length - 1) / 2)], dates.at(-1)]
			)
		].filter((date): date is string => !!date)
	);
	function dateLabel(date: string) {
		if (date.length > 10) return date.slice(5, 10) + ' ' + date.slice(11, 16);
		if (date.length === 10 && plotRight - 48 < 250) {
			const month = displayMonth(date.slice(0, 7));
			return dates[0]?.slice(0, 7) === dates.at(-1)?.slice(0, 7)
				? `${Number(date.slice(8))} ${month.slice(5)}`
				: month;
		}
		return displayMonth(date);
	}
	const x = (key: string) => 48 + ((stamp(key) - min) / (max - min || 1)) * (plotRight - 48);
	const bottom = $derived(plotHeight - 38);
	const y = (v: number) => bottom - (v / ceiling) * (plotHeight - 64);
	const labelHeight = $derived(series.some((s) => s.muted && s.key === highlighted) ? 40 : 48);
	const inlineLabels = $derived.by(() => {
		const labels = series
			.filter((s) => !s.muted || s.key === highlighted)
			.flatMap((s) => {
				const last = s.trend.at(-1);
				return last ? [{ series: s, point: last, center: y(last.value) }] : [];
			})
			.sort((a, b) => a.center - b.center);
		const labelGap = labelHeight === 40 ? 44 : 54;
		const firstCenter = 26 + labelHeight / 2;
		const lastCenter = bottom - labelHeight / 2;
		for (let i = 0; i < labels.length; i++)
			labels[i].center = Math.max(
				firstCenter,
				labels[i].center,
				i ? labels[i - 1].center + labelGap : firstCenter
			);
		for (let i = labels.length - 1; i >= 0; i--)
			labels[i].center = Math.min(
				lastCenter,
				labels[i].center,
				i < labels.length - 1 ? labels[i + 1].center - labelGap : lastCenter
			);
		return labels;
	});
	const tick = (value: number) => (aqi ? String(Math.round(value)) : formatMeasurement(value));
	function segments(trend: Entry[]) {
		const result: Entry[][] = [];
		for (const point of trend) {
			const prev = result.at(-1)?.at(-1);
			const gap =
				prev &&
				(interval === 'month'
					? +point.key.slice(0, 4) * 12 +
							+point.key.slice(5, 7) -
							(+prev.key.slice(0, 4) * 12 + +prev.key.slice(5, 7)) >
						1
					: stamp(point.key) - stamp(prev.key) > (interval === 'hour' ? 3600000 : 86400000));
			if (!prev || gap) result.push([]);
			result.at(-1)!.push(point);
		}
		return result;
	}
	const plotSeries = $derived(series.map((s) => ({ ...s, segments: segments(s.trend) })));
	function nearestWithin(source: Element) {
		const group = source.closest('.trend-series');
		if (group) return group;
		const hit = source.closest<SVGPathElement>('.trend-hit-line');
		return (
			hit
				?.closest('svg')
				?.querySelector(`.trend-series[data-series="${CSS.escape(hit.dataset.series ?? '')}"]`) ??
			null
		);
	}
</script>

<div
	class="trend-shell"
	bind:clientWidth={width}
	use:tooltip={{
		nearest: 'circle[data-tooltip]',
		radius: 36,
		nearestWithin,
		onTargetChange: (target) =>
			(highlighted = target?.closest<SVGElement>('[data-series]')?.dataset.series)
	}}
>
	{#if points.length}
		<svg
			class="trend-plot"
			viewBox="0 0 {width} {plotHeight}"
			role="img"
			aria-label="{unit} over time. Values are available on each point."
		>
			{#each colorRanges as range (range.lower)}
				<rect
					x="48"
					width={plotRight - 48}
					y={y(range.upper)}
					height={y(range.lower) - y(range.upper)}
					fill={range.color}
					opacity="0.055"
				/>
			{/each}
			{#each ticks as v (v)}
				<line
					x1="48"
					x2={plotRight}
					y1={y(v)}
					y2={y(v)}
					stroke="var(--line)"
					stroke-dasharray="2 4"
				/>
				<text x="40" y={y(v) + 4} text-anchor="end" fill="var(--muted)">{tick(v)}</text>
			{/each}
			<!-- Wider hit strokes sit below all visible marks so direct hits take priority. -->
			{#each plotSeries as s (s.key)}
				<path
					class="trend-hit-line"
					data-series={s.key}
					d={s.segments
						.map((segment) =>
							segment
								.map((point, i) => `${i ? 'L' : 'M'} ${x(point.key)} ${y(point.value)}`)
								.join(' ')
						)
						.join(' ')}
					fill="none"
					stroke="transparent"
					stroke-width="12"
					pointer-events="stroke"
					aria-hidden="true"
				/>
			{/each}
			{#each plotSeries as s (s.key)}
				{@const active = s.key === highlighted}
				{@const opacity = s.muted ? 0.16 : s.key === 'national' ? 1 : 0.38}
				<g
					class="trend-series"
					class:highlighted={active}
					data-series={s.key}
					data-label={s.label}
					opacity={active ? 1 : highlighted ? opacity * 0.45 : opacity}
				>
					{#each s.segments as segment (segment[0].key)}
						{#each segment.slice(1) as next, j (next.key)}
							{@const previous = segment[j]}
							{#each pieces(previous.value, next.value) as piece, k (k)}
								{@const left = x(previous.key) + (x(next.key) - x(previous.key)) * piece.start}
								{@const right = x(previous.key) + (x(next.key) - x(previous.key)) * piece.end}
								{#if series.length === 1}<polygon
										class={aqi ? 'aqi-trend-area' : 'concentration-trend-area'}
										points={`${left},${bottom} ${left},${y(piece.from)} ${right},${y(piece.to)} ${right},${bottom}`}
										fill={piece.color}
										opacity="0.1"
										pointer-events="none"
									/>{/if}
								<line
									class={aqi ? 'aqi-trend-line' : 'concentration-trend-line'}
									data-aqi-from={aqi ? piece.from : undefined}
									data-aqi-to={aqi ? piece.to : undefined}
									data-value-from={piece.from}
									data-value-to={piece.to}
									x1={left}
									x2={right}
									y1={y(piece.from)}
									y2={y(piece.to)}
									stroke={piece.color}
									stroke-width={active ? 3.5 : s.muted ? 1.5 : 2.5}
									stroke-linecap="round"
								/>
							{/each}
						{/each}
					{/each}
					{#each s.trend as p (p.key)}
						{@const period =
							p.key.length === 7 ? 'in ' + displayMonth(p.key) : 'on ' + displayPeriod(p.key)}
						{@const label = `${s.label} ${period}`}
						{@const value = `${decimal(p.value)} ${unit}`}
						<circle
							cx={x(p.key)}
							cy={y(p.value)}
							r={points.length > 100 ? 1.5 : 2.5}
							fill={aqi ? band(p.value).color : measurementColor(p.value, ranges)}
							role="button"
							aria-label={`${label}: ${value}`}
							tabindex="0"
							data-tooltip={`${label}\n${value}`}
							data-tooltip-aqi={aqi ? p.value : undefined}
							data-period={p.key}
							data-value={p.value}
							onclick={(e) => {
								e.currentTarget.focus();
								onzoom?.(p.key);
							}}
							onkeydown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									e.currentTarget.focus();
									onzoom?.(p.key);
								}
							}}
						>
						</circle>
					{/each}
				</g>
			{/each}
			{#each inlineLabels as { series: s, point, center } (s.key)}
				<path
					d={`M ${x(point.key)} ${y(point.value)} L ${plotRight + 6} ${center} H ${plotRight + 12}`}
					fill="none"
					stroke={s.key === highlighted ? 'var(--accent)' : 'var(--muted)'}
					opacity={s.key === highlighted ? 1 : s.key === 'national' ? 0.8 : 0.35}
					pointer-events="none"
					aria-hidden="true"
				/>
				<foreignObject
					class="trend-inline-label"
					class:primary={s.key === 'national'}
					class:highlighted={s.key === highlighted}
					data-series={s.key}
					x={plotRight + 16}
					y={center - labelHeight / 2}
					width={labelWidth - 18}
					height={labelHeight}
				>
					<div class="trend-label-content" data-tooltip={s.label}>
						{#if s.key === 'national'}<strong>{s.label}</strong>
						{:else}<span class="trend-label-name">{s.label}</span>{/if}
					</div>
				</foreignObject>
			{/each}
			{#each axisDates as date (date)}
				<text
					x={x(date)}
					y={plotHeight - 10}
					text-anchor={date === dates[0] ? 'start' : date === dates.at(-1) ? 'end' : 'middle'}
					fill="var(--muted)"
				>
					{dateLabel(date)}
				</text>
			{/each}
		</svg>
	{:else}<div class="chart-empty">No reported measurements in this range</div>{/if}
</div>
