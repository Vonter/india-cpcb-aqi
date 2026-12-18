export type Option = { value: string; label: string; detail?: string; keywords?: string };
export type Station = { id: string; state: string; city: string; name: string };
export type Metric = { id: string; label: string; unit: string };
export type Manifest = {
	version: number;
	sources?: Record<string, unknown>;
	tiles: { path: string; kind: 'daily' | 'hourly' | 'national'; metric: string; period: string }[];
	files: Record<string, number>;
	years: number[];
	metrics: Metric[];
	stations: Station[];
	coverage: Record<string, { start: string; end: string }>;
};
export type Filters = {
	metric: string;
	start: string;
	end: string;
	states: string[];
	cities: string[];
	stations: string[];
	statistic: 'mean' | 'max';
	interval: 'auto' | 'hour' | 'day' | 'month';
	hourStart?: number;
	hourEnd?: number;
	weekdays?: 'all' | 'weekday' | 'weekend';
	compare: 'state' | 'city' | 'station';
};
export type Entry = {
	key: string;
	label: string;
	value: number;
	count: number;
	max: number;
	sum?: number;
	poor: number;
	bins: number[];
	stations: number;
};
export type TrendSeries = {
	key: string;
	label: string;
	trend: Entry[];
	muted?: boolean;
};
export type QueryResult = {
	mean: number;
	max: number;
	count: number;
	stations: number;
	days: number;
	byState: Entry[];
	byCity: Entry[];
	byStation: Entry[];
	trend: Entry[];
	nationalTrend: Entry[];
	hourly: boolean;
	interval: 'hour' | 'day' | 'month';
	expectedHours: number;
	calendar: Entry[];
	profile: Entry[];
	seriesLimited: boolean;
	bins: number[];
	series: {
		key: string;
		label: string;
		reportedDays: number;
		reportedHours: number;
		trend: Entry[];
	}[];
};
export const bands = [
	{ label: 'Good', max: 50, color: '#63c68b', range: '0–50' },
	{ label: 'Satisfactory', max: 100, color: '#b1cf68', range: '51–100' },
	{ label: 'Moderate', max: 200, color: '#e5c75b', range: '101–200' },
	{ label: 'Poor', max: 300, color: '#ed9b52', range: '201–300' },
	{ label: 'Very Poor', max: 400, color: '#e66c67', range: '301–400' },
	{ label: 'Severe', max: 500, color: '#bb739e', range: '401–500' }
];
export const band = (n: number) => bands.find((b) => n <= b.max) ?? bands[5];
export const number = (n: number) =>
	new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(n);
export const decimal = (n: number) =>
	Number.isFinite(n)
		? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(
				n
			)
		: '—';
export const cityKey = (s: Station) => `${s.state}|${s.city}`;
export function selectedLocationKeys(filters: Filters) {
	return filters.compare === 'state'
		? filters.states
		: filters.compare === 'city'
			? filters.cities
			: filters.stations;
}
export const palette = [
	'#70c9b1',
	'#e5c75b',
	'#ed9b52',
	'#a899e6',
	'#79b6e8',
	'#e789a4',
	'#b1cf68',
	'#bb739e'
];
export function dateOffset(date: string, days: number) {
	const d = new Date(date + 'T00:00:00Z');
	d.setUTCDate(d.getUTCDate() + days);
	return d.toISOString().slice(0, 10);
}

/** A complete calendar year ending on the latest source day, clamped to coverage. */
export function latestYear(coverage: { start: string; end: string }) {
	const end = new Date(coverage.end + 'T00:00:00Z');
	const year = end.getUTCFullYear() - 1,
		month = end.getUTCMonth();
	const day = Math.min(end.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
	const previous = new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
	const start = dateOffset(previous, 1);
	return start < coverage.start ? coverage.start : start;
}

/** Human-readable monthly periods; full dates and internal keys remain unchanged. */
export function displayMonth(value: string) {
	const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
	if (!match) return value;
	const names = [
		'Jan',
		'Feb',
		'Mar',
		'Apr',
		'May',
		'Jun',
		'Jul',
		'Aug',
		'Sep',
		'Oct',
		'Nov',
		'Dec'
	];
	return `${match[1]} ${names[Number(match[2]) - 1]}`;
}

/** Largest urban agglomerations/cities in Census 2011, mapped to CPCB city names. */
export const defaultCompareCities = [
	'Maharashtra|Mumbai',
	'Delhi|Delhi',
	'West Bengal|Kolkata',
	'Tamil Nadu|Chennai',
	'Karnataka|Bengaluru',
	'Telangana|Hyderabad',
	'Gujarat|Ahmedabad',
	'Maharashtra|Pune',
	'Gujarat|Surat',
	'Rajasthan|Jaipur'
];

/** Ordinal calendar date without timezone-dependent day shifts. */
export function displayDate(value: string) {
	const date = new Date(value + 'T00:00:00Z');
	if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return value;
	const day = date.getUTCDate();
	const suffix =
		day % 100 >= 11 && day % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][day % 10] ?? 'th');
	const month = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(date);
	return `${day}${suffix} ${month} ${date.getUTCFullYear()}`;
}

/** Timestamp keys retain the original reading minute and never use the browser timezone. */
export function localTime(seconds: number) {
	return new Date((seconds + 19800) * 1000).toISOString().slice(0, 16) + '+05:30';
}
export function periodStamp(key: string) {
	return Date.parse(
		key.length === 7
			? key + '-01T00:00:00+05:30'
			: key.length === 10
				? key + 'T00:00:00+05:30'
				: key
	);
}
export function displayPeriod(key: string) {
	return key.length > 10
		? `${key.slice(0, 10)} ${key.slice(11, 16)} IST`
		: key.length === 7
			? displayMonth(key)
			: displayDate(key);
}
export function resolvedInterval(f: Filters): 'hour' | 'day' | 'month' {
	if (f.interval !== 'auto') return f.interval;
	const days = (Date.parse(f.end) - Date.parse(f.start)) / 86400000 + 1;
	return days <= 7 ? 'hour' : days <= 730 ? 'day' : 'month';
}
export function matchesTime(date: string, hour: number, f: Filters) {
	const from = f.hourStart ?? 0,
		to = f.hourEnd ?? 24;
	const hours = from === to || (from < to ? hour >= from && hour < to : hour >= from || hour < to);
	const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
	return (
		hours &&
		(!f.weekdays ||
			f.weekdays === 'all' ||
			(f.weekdays === 'weekend' ? weekday === 0 || weekday === 6 : weekday > 0 && weekday < 6))
	);
}
export function expectedHours(f: Filters) {
	let n = 0;
	for (let d = f.start; d <= f.end; d = dateOffset(d, 1))
		for (let h = 0; h < 24; h++) if (matchesTime(d, h, f)) n++;
	return n;
}
