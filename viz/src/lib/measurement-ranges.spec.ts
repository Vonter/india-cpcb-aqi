import { describe, expect, it } from 'vitest';
import { measurementRanges, measurementColor, measurementRangeIndex } from './measurement-ranges';
import { splitMeasurementLine } from './trend-colors';

describe('discrete concentration ranges', () => {
	it('covers large and fractional measurements with at most five rounded intervals', () => {
		for (const maximum of [0, 0.008, 0.8, 8, 35, 347, 1750, 1e6]) {
			const ranges = measurementRanges(maximum);
			expect(ranges.length).toBeGreaterThanOrEqual(1);
			expect(ranges.length).toBeLessThanOrEqual(5);
			expect(ranges[0].lower).toBe(0);
			expect(ranges.at(-1)!.upper).toBeGreaterThanOrEqual(maximum);
			const step = ranges[0].upper;
			const normalized = Number((step / 10 ** Math.floor(Math.log10(step))).toPrecision(5));
			expect([1, 2, 5]).toContain(normalized);
		}
		expect(measurementRanges(347).map((r) => r.upper)).toEqual([100, 200, 300, 400]);
	});
	it('assigns exact decimal edges to one interval and includes the final edge', () => {
		const ranges = measurementRanges(0.8);
		expect(ranges.map((r) => r.upper)).toEqual([0.2, 0.4, 0.6, 0.8]);
		expect(measurementColor(0.2, ranges)).toBe(ranges[1].color);
		expect(measurementColor(0.199, ranges)).toBe(ranges[0].color);
		expect(measurementColor(0.8, ranges)).toBe(ranges[3].color);
		expect(measurementRanges(NaN)).toEqual(measurementRanges(0));
	});
	it('changes line color precisely at crossed thresholds in either direction', () => {
		const ranges = measurementRanges(50);
		const up = splitMeasurementLine(5, 45, ranges);
		expect(up.map((p) => p.color)).toEqual(ranges.map((r) => r.color));
		expect(up.map((p) => p.to)).toEqual([10, 20, 30, 40, 45]);
		expect(splitMeasurementLine(45, 5, ranges).map((p) => p.color)).toEqual(
			ranges.map((r) => r.color).reverse()
		);
		expect(splitMeasurementLine(20, 20, ranges)[0].color).toBe(measurementColor(20, ranges));
	});
});

describe('CPCB health reference ranges', () => {
	const cases: [string, string, number[]][] = [
		['PM2.5', 'µg/m³', [30, 60, 90, 120, 250]],
		['PM10', 'µg/m³', [50, 100, 250, 350, 430]],
		['NO2', 'µg/m³', [40, 80, 180, 280, 400]],
		['SO2', 'µg/m³', [40, 80, 380, 800, 1600]],
		['CO', 'mg/m³', [1, 2, 10, 17, 34]],
		['Ozone', 'µg/m³', [50, 100, 168, 208, 748]],
		['NH3', 'µg/m³', [200, 400, 800, 1200, 1800]]
	];
	it.each(cases)(
		'uses documented %s cutoffs, including exact and fractional edges',
		(metric, unit, limits) => {
			const ranges = measurementRanges(0, metric, unit);
			expect(ranges.slice(0, -1).map((r) => r.upper)).toEqual(limits);
			for (const [i, limit] of limits.entries()) {
				expect(measurementColor(limit, ranges)).toBe(ranges[i].color);
				expect(measurementColor(limit + 0.001, ranges)).toBe(ranges[i + 1].color);
			}
			expect(measurementColor(1e9, ranges)).toBe(ranges[5].color);
			expect(measurementColor(-1, ranges)).toBe('var(--muted)');
			expect(measurementColor(NaN, ranges)).toBe('var(--muted)');
		}
	);
	it('keeps health thresholds stable across selections and covers outliers without capping Severe', () => {
		const low = measurementRanges(1, 'CO', 'mg/m³');
		const high = measurementRanges(1000, 'CO', 'mg/m³');
		expect(low.map((r) => r.label)).toEqual(high.map((r) => r.label));
		expect(high.at(-1)!.upper).toBeGreaterThanOrEqual(1000);
		expect(low.at(-1)!.label).toBe('Severe (>34)');
		expect(measurementRanges(50, 'unknown', 'µg/m³')).toEqual(measurementRanges(50));
		expect(measurementRanges(50, 'CO', 'µg/m³')).toEqual(measurementRanges(50));
	});
	it('assigns boundary readings and colors to the same categories', () => {
		const ranges = measurementRanges(100, 'CO', 'mg/m³');
		const values = [0, 1, 1.01, 2, 2.01, 10, 10.01, 17, 17.01, 34, 34.01, 100];
		expect(values.map((value) => measurementRangeIndex(value, ranges))).toEqual([
			0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5
		]);
		const pieces = splitMeasurementLine(0, 40, ranges);
		expect(pieces.map((p) => p.to)).toEqual([1, 2, 10, 17, 34, 40]);
		expect(pieces.map((p) => p.color)).toEqual(ranges.map((r) => r.color));
		expect(splitMeasurementLine(40, 0, ranges).map((p) => p.color)).toEqual(
			ranges.map((r) => r.color).reverse()
		);
	});
});
