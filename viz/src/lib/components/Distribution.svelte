<script lang="ts">
	import { bands, decimal, number } from '../data';
	import { tooltip } from '../tooltip';
	let {
		bins,
		count,
		statistic,
		entity = 'Station',
		metric = 'AQI',
		categories = bands
	}: {
		bins: number[];
		count: number;
		statistic: 'mean' | 'max';
		entity?: 'State' | 'City' | 'Station';
		metric?: string;
		categories?: { label: string; color: string; range: string }[];
	} = $props();
	const singular = $derived(entity.toLowerCase());
	const plural = $derived(entity === 'City' ? 'cities' : singular + 's');

	let width = $state(660);
	const step = $derived((width - 24) / categories.length);
	const maximum = $derived(Math.max(1, ...bins));
	const center = (i: number) => 12 + step * (i + 0.5);
</script>

<div class="distribution-shell" bind:clientWidth={width} use:tooltip>
	<svg
		class="distribution-plot"
		viewBox="0 0 {width} 205"
		role="group"
		aria-label="{metric} distribution by {entity.toLowerCase()}, using period {statistic}"
	>
		{#each [0, 1, 2] as i (i)}<line
				x1="18"
				x2={width - 10}
				y1={140 - i * 55}
				y2={140 - i * 55}
				stroke="var(--line)"
				stroke-dasharray="2 4"
			/>{/each}
		{#each categories as b, i (b.label)}
			{@const height = (bins[i] / maximum) * 115}
			{@const text = `${b.label}\n${number(bins[i])} ${bins[i] === 1 ? singular : plural} (${decimal(count ? (100 * bins[i]) / count : 0)}% of ${plural})`}
			<rect
				x={12 + step * i + step * 0.12}
				y={140 - height}
				width={step * 0.76}
				height={Math.max(height, 2)}
				fill={b.color}
				opacity="0.85"
				role="button"
				tabindex="0"
				aria-label={text}
				data-tooltip={text}
				data-count={bins[i]}
				onclick={(e) => e.currentTarget.focus()}
				onkeydown={(e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						e.currentTarget.focus();
					}
				}}
			/>
			<text x={center(i)} y={Math.max(17, 132 - height)} text-anchor="middle" fill={b.color}>
				{number(bins[i])}
			</text>
			<text x={center(i)} y="166" text-anchor="middle" fill="var(--text)">
				{width < 480 ? ['Good', 'Satisf.', 'Moderate', 'Poor', 'V. poor', 'Severe'][i] : b.label}
			</text>
			<text x={center(i)} y="188" text-anchor="middle" fill="var(--muted)">{b.range}</text>
		{/each}
	</svg>
</div>
