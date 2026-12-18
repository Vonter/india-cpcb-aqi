<script lang="ts">
	import { measurementRangeIndex, type MeasurementRange } from '../measurement-ranges';
	/* eslint-disable svelte/prefer-svelte-reactivity -- Maps are temporary accumulators rebuilt inside the derived computation. */
	import { bands, decimal, number, type Entry, type Station, type Filters, cityKey } from '../data';
	import { tooltip } from '../tooltip';
	let {
		ranges,
		locations,
		stations,
		metadata,
		by,
		unit,
		aqi,
		statistic,
		onselect
	}: {
		ranges: MeasurementRange[];
		locations: Entry[];
		stations: Entry[];
		metadata: Station[];
		by: Filters['compare'];
		unit: string;
		aqi: boolean;
		statistic: 'mean' | 'max';
		onselect: (key: string) => void;
	} = $props();
	const categories = $derived(
		aqi ? bands : ranges.map((b) => ({ label: b.category ?? b.label, color: b.color }))
	);
	const groups = $derived.by(() => {
		const index = new Map(metadata.map((s) => [s.id, s]));
		const members = new Map<string, Entry[]>();
		for (const entry of stations) {
			const station = index.get(entry.key);
			if (!station) continue;
			const key = by === 'state' ? station.state : by === 'city' ? cityKey(station) : station.id;
			const list = members.get(key) ?? [];
			list.push(entry);
			members.set(key, list);
		}
		return locations.map((location) => {
			const values = (members.get(location.key) ?? []).map((s) => s.value).sort((a, b) => a - b);
			const bins = categories.map(() => 0);
			for (const value of values) {
				const i = aqi
					? bands.findIndex((b) => value <= b.max)
					: measurementRangeIndex(value, ranges);
				bins[i < 0 ? 5 : i]++;
			}
			return { ...location, bins, n: values.length };
		});
	});
</script>

<div class="location-comparison" use:tooltip>
	<div
		class="comparison-scroll"
		role="table"
		aria-label="Station {unit} category shares by location using {statistic}"
	>
		<div class="comparison-axis comparison-grid" role="row">
			<div role="columnheader">Location</div>
			<div role="columnheader">Share of stations</div>
		</div>
		{#each groups as group (group.key)}
			<div class="comparison-grid location-profile" role="row" data-location={group.key}>
				<div role="cell">
					<button class="row-link" onclick={() => onselect(group.key)}>{group.label}</button>
				</div>
				<div role="cell" class="comparison-profile">
					<div class="station-share-bar" aria-label="{group.label}: station {unit} categories">
						{#each categories as category, i (category.label)}{#if group.bins[i] > 0}
								{@const share = (100 * group.bins[i]) / group.n}
								{@const percentage = `${decimal(share)}%`}
								{@const count = `${number(group.bins[i])} ${group.bins[i] === 1 ? 'station' : 'stations'}`}
								{@const description = `${group.label}\n${percentage} ${category.label}\n${count}`}
								<button
									class="station-share"
									style:width={share + '%'}
									style:background={category.color}
									data-tooltip={description}
									data-tooltip-value={percentage}
									data-tooltip-color={category.color}
									aria-label={description}
									data-count={group.bins[i]}
									data-category={i}
									onclick={(e) => e.currentTarget.focus()}
								></button>
							{/if}{/each}
					</div>
				</div>
			</div>
		{:else}<p class="empty-section">No matching locations</p>{/each}
	</div>
	<div class="comparison-legend">
		{#each categories as category (category.label)}<span>
				<i style:background={category.color}></i>{category.label}
			</span>{/each}
	</div>
</div>
