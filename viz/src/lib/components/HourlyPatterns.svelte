<script lang="ts">
	import { band, dateOffset, decimal, displayPeriod, type Entry } from '../data';
	import { measurementColor, type MeasurementRange } from '../measurement-ranges';
	import { tooltip } from '../tooltip';
	import MetricLabel from './MetricLabel.svelte';
	let {
		calendar,
		start,
		end,
		metric,
		unit,
		ranges,
		onday
	}: {
		calendar: Entry[];
		start: string;
		end: string;
		metric: string;
		unit: string;
		ranges: MeasurementRange[];
		onday: (date: string) => void;
	} = $props();
	const dates = $derived.by(() => {
		const result: string[] = [];
		if ((Date.parse(end) - Date.parse(start)) / 86400000 < 31)
			for (let d = start; d <= end; d = dateOffset(d, 1)) result.push(d);
		return result;
	});
	const values = $derived(new Map(calendar.map((p) => [p.key.slice(0, 13), p])));
	const color = (value: number) =>
		metric === 'AQI' ? band(value).color : measurementColor(value, ranges);
	const detail = (p: Entry) => `${decimal(p.value)} ${unit}`;
</script>

{#if dates.length}
	<section class="hourly-patterns" use:tooltip>
		<div class="chart-heading">
			<h2><MetricLabel {metric} /> by date and hour</h2>
		</div>
		<div class="hour-calendar-scroll">
			<div class="hour-calendar" role="group" aria-label="Date by hour heatmap in IST">
				<span>Date</span>{#each Array.from({ length: 24 }, (_, h) => h) as hour (hour)}<span>
						{String(hour).padStart(2, '0')}
					</span>{/each}
				{#each dates as date (date)}
					<button class="row-link" onclick={() => onday(date)}>{date}</button>
					{#each Array.from({ length: 24 }, (_, h) => h) as hour (hour)}
						{@const p = values.get(date + 'T' + String(hour).padStart(2, '0'))}
						<button
							class="hour-cell"
							style:background={p ? color(p.value) : 'var(--soft-line)'}
							aria-label={p
								? `${displayPeriod(p.key)}: ${detail(p)}`
								: `${date} ${hour}:00 IST: No data`}
							data-tooltip={p
								? `${displayPeriod(p.key)}\n${detail(p)}`
								: `${date} ${hour}:00 IST\nNo data`}
							data-tooltip-aqi={metric === 'AQI' ? p?.value : undefined}
						></button>
					{/each}
				{/each}
			</div>
		</div>
	</section>
{/if}
