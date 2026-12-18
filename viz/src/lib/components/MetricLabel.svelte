<script lang="ts">
	let { metric }: { metric: string } = $props();
	const subscript = $derived(/\d+(?:\.\d+)?$/.exec(metric)?.[0]);
</script>

{#if subscript}{metric.slice(0, -subscript.length)}<sub>{subscript}</sub>{:else}{metric}{/if}
