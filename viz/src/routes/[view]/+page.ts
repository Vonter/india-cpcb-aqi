import { error, redirect } from '@sveltejs/kit';
import { defaultCompareCities } from '../../lib/data';
import type { PageLoad } from './$types';

export const load: PageLoad = (event) => {
	const { params } = event;
	if (!['city', 'station', 'compare'].includes(params.view)) error(404, 'View not found');
	if (params.view !== 'compare') return;
	const { url } = event;
	if (
		!url.searchParams.has('by') &&
		!['state', 'city', 'station'].some((key) => url.searchParams.has(key))
	) {
		const query = new URLSearchParams(url.searchParams.toString());
		query.set('by', 'city');
		if (!query.has('interval')) query.set('interval', 'day');
		for (const city of defaultCompareCities) query.append('city', city);
		redirect(307, url.pathname + '?' + query.toString());
	}
};
