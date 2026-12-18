import { describe, expect, it } from 'vitest';
import { band } from './data';
import { splitAqiLine } from './trend-colors';
describe('AQI trend category colours', () => {
	it('splits an upward crossing at the exact boundary', () => {
		expect(splitAqiLine(40, 80)).toEqual([
			{ start: 0, end: 0.25, from: 40, to: 50, color: band(40).color },
			{ start: 0.25, end: 1, from: 50, to: 80, color: band(80).color }
		]);
	});
	it('handles falling values across every category', () => {
		const pieces = splitAqiLine(450, 25);
		expect(pieces.map((p) => p.color)).toEqual(
			[450, 350, 250, 150, 75, 25].map((n) => band(n).color)
		);
		expect(pieces[0].from).toBe(450);
		expect(pieces.at(-1)!.to).toBe(25);
		expect(pieces.reduce((sum, p) => sum + p.end - p.start, 0)).toBeCloseTo(1);
	});
	it('keeps an exact threshold in its inclusive category', () => {
		expect(splitAqiLine(50, 50)).toEqual([
			{ start: 0, end: 1, from: 50, to: 50, color: band(50).color }
		]);
		expect(splitAqiLine(100, 200).map((p) => p.color)).toEqual([band(150).color]);
	});
});
