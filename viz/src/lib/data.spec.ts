import { describe, expect, it } from 'vitest';
import { latestYear, displayDate } from './data';
describe('latest available year', () => {
	it('ends at the latest reported date', () => {
		expect(latestYear({ start: '2017-01-01', end: '2026-11-30' })).toBe('2025-12-01');
	});
	it('includes leap day when ending on February 29', () => {
		expect(latestYear({ start: '2017-01-01', end: '2024-02-29' })).toBe('2023-03-01');
	});
	it('clamps to shorter coverage', () => {
		expect(latestYear({ start: '2026-09-01', end: '2026-11-30' })).toBe('2026-09-01');
	});
});

describe('summary dates', () => {
	it.each([
		[1, '1st'],
		[2, '2nd'],
		[3, '3rd'],
		[11, '11th'],
		[12, '12th'],
		[13, '13th'],
		[21, '21st'],
		[22, '22nd'],
		[23, '23rd'],
		[31, '31st']
	])('formats day %s with an ordinal', (day, expected) => {
		expect(displayDate(`2026-07-${String(day).padStart(2, '0')}`)).toBe(`${expected} July 2026`);
	});
	it('uses the full month name', () => {
		expect(displayDate('2026-06-01')).toBe('1st June 2026');
	});
});

describe('hourly time semantics', () => {
	it('preserves the source minute in IST across a date boundary', async () => {
		const { localTime, periodStamp } = await import('./data');
		const seconds = Date.parse('2025-12-31T19:00:00Z') / 1000;
		expect(localTime(seconds)).toBe('2026-01-01T00:30+05:30');
		expect(periodStamp(localTime(seconds))).toBe(seconds * 1000);
	});
	it('filters overnight windows and weekdays without using the browser timezone', async () => {
		const { matchesTime, expectedHours, resolvedInterval } = await import('./data');
		const f = {
			metric: 'AQI',
			start: '2026-11-06',
			end: '2026-11-08',
			states: [],
			cities: [],
			stations: [],
			statistic: 'mean' as const,
			interval: 'auto' as const,
			compare: 'city' as const,
			hourStart: 22,
			hourEnd: 6,
			weekdays: 'weekend' as const
		};
		expect(matchesTime('2026-11-06', 23, f)).toBe(false);
		expect(matchesTime('2026-11-07', 23, f)).toBe(true);
		expect(matchesTime('2026-11-08', 5, f)).toBe(true);
		expect(matchesTime('2026-11-08', 6, f)).toBe(false);
		expect(expectedHours(f)).toBe(16);
		expect(resolvedInterval(f)).toBe('hour');
		expect(resolvedInterval({ ...f, end: '2026-12-01' })).toBe('day');
		expect(resolvedInterval({ ...f, end: '2030-12-01' })).toBe('month');
	});
});
