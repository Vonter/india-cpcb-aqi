<script lang="ts">
	import { measurementColor, type MeasurementRange } from '../measurement-ranges';
	import { onDestroy } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { tooltip } from '../tooltip';
	import {
		displayMonth,
		displayPeriod,
		periodStamp,
		band,
		bands,
		decimal,
		type Entry
	} from '../data';
	let {
		ranges,
		series,
		unit,
		aqi,
		statistic,
		onselect
	}: {
		ranges: MeasurementRange[];
		series: { key: string; label: string; trend: Entry[]; score: number }[];
		unit: string;
		aqi: boolean;
		statistic: 'mean' | 'max';
		onselect: (key: string) => void;
	} = $props();
	let plotWidth = $state(700);
	const ordered = $derived(
		series.toSorted((a, b) => b.score - a.score || a.label.localeCompare(b.label))
	);
	const maximum = $derived(aqi ? 500 : (ranges.at(-1)?.upper ?? 1));
	const colorRanges = $derived(
		aqi
			? bands.map((range, i) => ({
					lower: i ? bands[i - 1].max : 0,
					upper: range.max,
					color: range.color
				}))
			: ranges
	);
	const dates = $derived([...new Set(series.flatMap((s) => s.trend.map((p) => p.key)))].sort());
	const stamp = periodStamp;
	const min = $derived(stamp(dates[0] ?? '2000-01-01'));
	const max = $derived(stamp(dates.at(-1) ?? '2000-01-01'));
	const x = (key: string) => 8 + ((stamp(key) - min) / (max - min || 1)) * (plotWidth - 16);
	const y = (value: number) => 72 - (value / maximum) * 60;
	const dateLabel = (key: string) =>
		key.length > 10
			? key.slice(5, 10) + ' ' + key.slice(11, 16)
			: key.length === 7
				? displayMonth(key)
				: `${displayMonth(key.slice(0, 7))} ${Number(key.slice(8))}`;
	const visible = new SvelteSet<string>();
	const keys = new WeakMap<Element, string>();
	let observer: IntersectionObserver | undefined;
	function observeRow(node: HTMLElement, key: string) {
		observer ??= new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					const key = keys.get(entry.target);
					if (key) {
						if (entry.isIntersecting) visible.add(key);
						else visible.delete(key);
					}
				}
			},
			{ root: node.closest('.dot-scroll'), rootMargin: '160px' }
		);
		keys.set(node, key);
		observer.observe(node);
		return {
			destroy() {
				observer?.unobserve(node);
				visible.delete(key);
			}
		};
	}
	onDestroy(() => observer?.disconnect());
</script>

<div
	class="compare-points"
	use:tooltip={{ nearest: '.comparison-row circle[data-tooltip]', radius: 20 }}
>
	<div class="dot-scroll">
		<div class="dot-axis comparison-point-grid">
			<span>Location</span>
			<div bind:clientWidth={plotWidth}>
				<svg viewBox="0 0 {plotWidth} 30" aria-label="Time axis">
					{#each [...new Set( [dates[0], dates[Math.floor((dates.length - 1) / 2)], dates.at(-1)] )].filter(Boolean) as date (date)}<text
							x={x(date!)}
							y="20"
							text-anchor={date === dates[0] ? 'start' : date === dates.at(-1) ? 'end' : 'middle'}
							fill="var(--muted)"
						>
							{dateLabel(date!)}
						</text>{/each}
				</svg>
			</div>
		</div>
		{#each ordered as s (s.key)}
			<div
				class="comparison-row comparison-point-grid"
				data-location={s.key}
				data-score={s.score}
				use:observeRow={s.key}
			>
				<button class="row-link" onclick={() => onselect(s.key)} data-tooltip={s.label}>
					{s.label}
				</button>
				<svg
					viewBox="0 0 {plotWidth} 84"
					role="group"
					aria-label="{s.label} {statistic} over time in {unit}"
				>
					{#each colorRanges as range (range.lower)}
						<rect
							x="8"
							width={plotWidth - 16}
							y={y(range.upper)}
							height={y(range.lower) - y(range.upper)}
							fill={range.color}
							opacity="0.05"
						/>
					{/each}
					<line x1="8" x2={plotWidth - 8} y1="72" y2="72" stroke="var(--line)" />
					{#if visible.has(s.key)}{#each s.trend as p (p.key)}
							<circle
								cx={x(p.key)}
								cy={y(p.value)}
								r={s.trend.length > 100 ? 2 : 3}
								fill={aqi ? band(p.value).color : measurementColor(p.value, ranges)}
								role="button"
								tabindex="0"
								aria-label="{s.label} · {displayMonth(p.key)}: {decimal(p.value)} {unit}"
								data-tooltip={`${s.label} ${p.key.length === 7 ? 'in ' + displayMonth(p.key) : 'on ' + displayPeriod(p.key)}\n${decimal(p.value)} ${unit}`}
								data-tooltip-aqi={aqi ? p.value : undefined}
								data-period={p.key}
								data-value={p.value}
								onclick={(e) => e.currentTarget.focus()}
								onkeydown={(e) => {
									if (e.key === 'Enter' || e.key === ' ') {
										e.preventDefault();
										e.currentTarget.focus();
									}
								}}
							/>
						{/each}{/if}
				</svg>
			</div>
		{:else}<p class="empty-section">No matching locations</p>{/each}
	</div>
</div>
