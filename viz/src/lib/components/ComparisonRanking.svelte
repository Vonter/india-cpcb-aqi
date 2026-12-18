<script lang="ts">
	import { band, decimal, type Entry } from '../data';
	import { measurementColor, type MeasurementRange } from '../measurement-ranges';
	import { tooltip } from '../tooltip';
	let {
		rows,
		aqi,
		ranges,
		unit,
		onselect
	}: {
		rows: Entry[];
		aqi: boolean;
		ranges: MeasurementRange[];
		unit: string;
		onselect: (key: string) => void;
	} = $props();
	const ordered = $derived(
		rows.toSorted((a, b) => b.value - a.value || a.label.localeCompare(b.label))
	);
	const maximum = $derived(aqi ? 500 : (ranges.at(-1)?.upper ?? 1));
</script>

<div
	class="comparison-ranking"
	role="figure"
	aria-label="Location comparison on a shared {unit} scale"
	use:tooltip
>
	<div class="comparison-ranking-axis">
		<span>Location</span>
		<div><span>0</span><span>{maximum / 2}</span><span>{maximum} {unit}</span></div>
		<span></span>
	</div>
	<div class="comparison-ranking-scroll">
		{#each ordered as row (row.key)}
			<button
				class="comparison-ranking-row"
				onclick={() => onselect(row.key)}
				data-tooltip={`${row.label}\n${decimal(row.value)} ${unit}`}
				data-tooltip-aqi={aqi ? row.value : undefined}
				data-value={row.value}
			>
				<span class="comparison-ranking-name">{row.label}</span>
				<span class="comparison-ranking-track">
					<span
						style:width={`${(100 * row.value) / maximum}%`}
						style:background={aqi ? band(row.value).color : measurementColor(row.value, ranges)}
					></span>
				</span>
				<span
					class="numeric"
					style:color={aqi ? band(row.value).color : measurementColor(row.value, ranges)}
				>
					{decimal(row.value)}
				</span>
			</button>
		{:else}<p class="empty-section">No matching locations</p>{/each}
	</div>
</div>
