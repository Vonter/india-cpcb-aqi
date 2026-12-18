import { bands } from './data';

export type MeasurementRange = {
	lower: number;
	/** Finite chart extent; the final health category remains open ended. */
	upper: number;
	color: string;
	label: string;
	category?: string;
	upperInclusive?: boolean;
	openEnded?: boolean;
};

export const guidelineSource = 'https://airquality.cpcb.gov.in/ccr_docs/About_AQI.pdf';
export const ozoneGuidelineSource =
	'https://www.airquality.cpcb.gov.in/ccr_docs/FINAL-REPORT_AQI_.pdf#page=35';

/** CPCB National AQI concentration breakpoints, not WHO guideline limits.
 * Source: About National Air Quality Index, concentration table; Final Report table 3.8.
 * Decimal values use continuous, upper-inclusive cutoffs (no gaps or rounding).
 */
const guidelines: Record<string, { unit: string; hours: number; limits: number[] }> = {
	'PM2.5': { unit: 'µg/m³', hours: 24, limits: [30, 60, 90, 120, 250] },
	PM10: { unit: 'µg/m³', hours: 24, limits: [50, 100, 250, 350, 430] },
	NO2: { unit: 'µg/m³', hours: 24, limits: [40, 80, 180, 280, 400] },
	SO2: { unit: 'µg/m³', hours: 24, limits: [40, 80, 380, 800, 1600] },
	CO: { unit: 'mg/m³', hours: 8, limits: [1, 2, 10, 17, 34] },
	Ozone: { unit: 'µg/m³', hours: 8, limits: [50, 100, 168, 208, 748] },
	NH3: { unit: 'µg/m³', hours: 24, limits: [200, 400, 800, 1200, 1800] }
};

/** Require an exact source unit match; unknown measurements keep numeric data ranges. */
export function measurementGuideline(metric: string, unit: string) {
	const guideline = guidelines[metric];
	return guideline?.unit === unit ? guideline : undefined;
}

const colors = ['#4f8c80', '#71aa91', '#98c4a0', '#c0d7aa', '#e3e7b4'];
const clean = (value: number) => Number(value.toPrecision(12));
export const formatMeasurement = (value: number) =>
	new Intl.NumberFormat('en-IN', { maximumSignificantDigits: 12 }).format(value);

/** Fixed CPCB reference categories when supported; otherwise up to five rounded data intervals. */
export function measurementRanges(maximum: number, metric = '', unit = ''): MeasurementRange[] {
	const guideline = measurementGuideline(metric, unit);
	if (guideline) {
		const limits = guideline.limits;
		const last = limits.at(-1)!;
		// A finite plotting cap does not impose an upper health limit on Severe.
		const cap = measurementRanges(Math.max(last * 1.2, Number.isFinite(maximum) ? maximum : 0)).at(
			-1
		)!.upper;
		return bands.map((category, i) => {
			const lower = i ? limits[i - 1] : 0;
			const openEnded = i === bands.length - 1;
			const upper = openEnded ? cap : limits[i];
			const interval = openEnded
				? `>${formatMeasurement(lower)}`
				: `${i ? '>' : ''}${formatMeasurement(lower)}–${formatMeasurement(upper)}`;
			return {
				lower,
				upper,
				color: category.color,
				label: `${category.label} (${interval})`,
				category: category.label,
				upperInclusive: true,
				openEnded
			};
		});
	}
	const validMax = Number.isFinite(maximum) && maximum > 0 ? maximum : 0;
	const rough = validMax > 0 ? validMax / 5 : 1;
	const magnitude = 10 ** Math.floor(Math.log10(rough));
	const step = clean(([1, 2, 5, 10].find((n) => n * magnitude >= rough) ?? 10) * magnitude);
	const length = Math.max(1, Math.min(5, Math.ceil(validMax / step)));
	return Array.from({ length }, (_, i) => {
		const lower = clean(i * step),
			upper = clean((i + 1) * step);
		return {
			lower,
			upper,
			color: colors[length === 1 ? 0 : Math.round((i * 4) / (length - 1))],
			label: `${formatMeasurement(lower)}–${i === length - 1 ? '' : '<'}${formatMeasurement(upper)}`
		};
	});
}

/** Applies the same category boundaries to chart colors and distribution counts. */
export function measurementRangeIndex(value: number, ranges: MeasurementRange[]) {
	if (!Number.isFinite(value) || value < 0 || !ranges.length) return -1;
	const index = ranges.findIndex(
		(range) =>
			range.openEnded || (range.upperInclusive ? value <= range.upper : value < range.upper)
	);
	return index < 0 ? ranges.length - 1 : index;
}

export function measurementColor(value: number, ranges: MeasurementRange[]) {
	return ranges[measurementRangeIndex(value, ranges)]?.color ?? 'var(--muted)';
}

/** Evenly spaced axis ticks keep unequal health breakpoints from overlapping. */
export function measurementTicks(ranges: MeasurementRange[]) {
	const ceiling = ranges.at(-1)?.upper ?? 1;
	return Array.from({ length: 5 }, (_, i) => clean((ceiling * i) / 4));
}
