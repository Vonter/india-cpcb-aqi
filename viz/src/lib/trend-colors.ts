import { band, bands } from './data';
import { measurementColor, type MeasurementRange } from './measurement-ranges';

/** Split the interpolated line exactly where its AQI crosses a category boundary. */
export function splitAqiLine(from: number, to: number) {
	return splitLine(
		from,
		to,
		bands.slice(0, -1).map((b) => b.max),
		(value) => band(value).color
	);
}

export function splitMeasurementLine(from: number, to: number, ranges: MeasurementRange[]) {
	return splitLine(
		from,
		to,
		ranges.slice(0, -1).map((range) => range.upper),
		(value) => measurementColor(value, ranges)
	);
}

function splitLine(
	from: number,
	to: number,
	thresholds: number[],
	color: (value: number) => string
) {
	const change = to - from;
	const cuts = [
		0,
		...(change
			? thresholds.map((threshold) => (threshold - from) / change).filter((t) => t > 0 && t < 1)
			: []),
		1
	].sort((a, b) => a - b);
	return cuts.slice(1).map((end, i) => {
		const start = cuts[i],
			low = from + change * start,
			high = from + change * end;
		return { start, end, from: low, to: high, color: color((low + high) / 2) };
	});
}
