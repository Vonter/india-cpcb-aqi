<script lang="ts">
	/* eslint-disable svelte/no-navigation-without-resolve -- The reference URL is an external CPCB document. */
	import './layout.css';
	import { guidelineSource } from '../lib/measurement-ranges';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<title>India CPCB AQI</title>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}

<footer>
	<p>Data and code on <a href="https://github.com/Vonter/india-cpcb-aqi">GitHub</a>.</p>
	<p class="footer-reference">
		National Air Quality Index from <a href={guidelineSource} target="_blank" rel="noreferrer">
			CPCB concentration reference ranges
		</a>.
	</p>
</footer>
