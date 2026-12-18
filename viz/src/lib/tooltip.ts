import { band, decimal } from './data';

let nextId = 0;
let dismissActive: (() => void) | undefined;

/** One delegated tooltip per chart. Supports mouse, keyboard focus and touch. */
export function tooltip(
	node: HTMLElement,
	options: {
		nearest?: string;
		radius?: number;
		nearestWithin?: (source: Element) => Element | null;
		onTargetChange?: (target: Element | null) => void;
	} = {}
) {
	const tip = document.createElement('div');
	tip.className = 'chart-tooltip';
	tip.role = 'tooltip';
	tip.setAttribute('aria-hidden', 'true');
	tip.id = 'chart-tip-' + ++nextId;
	document.body.append(tip);
	let target: Element | null = null;
	function setTarget(element: Element | null) {
		if (target === element) return;
		target?.removeAttribute('aria-describedby');
		target?.classList.remove('chart-hover');
		target = element;
		target?.setAttribute('aria-describedby', tip.id);
		target?.classList.add('chart-hover');
		options.onTargetChange?.(target);
	}
	function hide() {
		if (dismissActive === hide) dismissActive = undefined;
		setTarget(null);
		tip.classList.remove('visible');
		tip.setAttribute('aria-hidden', 'true');
	}
	function show(element: Element, x: number, y: number) {
		const text = element.getAttribute('data-tooltip');
		if (!text) return hide();
		if (target !== element) {
			setTarget(element);
			const raw = element.getAttribute('data-tooltip-aqi');
			const aqi = raw === null ? NaN : Number(raw);
			const hasAqi = Number.isFinite(aqi);
			const value = hasAqi ? decimal(aqi) : element.getAttribute('data-tooltip-value');
			const index = value ? text.lastIndexOf(value) : -1;
			if (value && index >= 0) {
				const number = document.createElement('strong');
				number.className = hasAqi ? 'tooltip-aqi' : 'tooltip-value';
				number.style.color = hasAqi
					? band(aqi).color
					: (element.getAttribute('data-tooltip-color') ?? '');
				number.textContent = value;
				tip.replaceChildren(
					document.createTextNode(text.slice(0, index)),
					number,
					document.createTextNode(text.slice(index + value.length))
				);
			} else tip.textContent = text;
		}
		if (dismissActive && dismissActive !== hide) dismissActive();
		dismissActive = hide;
		tip.classList.add('visible');
		tip.removeAttribute('aria-hidden');
		const box = tip.getBoundingClientRect();
		tip.style.left = Math.max(8, Math.min(x + 12, innerWidth - box.width - 8)) + 'px';
		tip.style.top =
			Math.max(8, y + 16 + box.height > innerHeight ? y - box.height - 12 : y + 16) + 'px';
	}
	function pointer(e: PointerEvent) {
		const source = e.target instanceof Element ? e.target : null;
		let element = source?.closest('[data-tooltip]') ?? null;
		if (!element && options.nearest) {
			const scope = source && options.nearestWithin?.(source);
			let distance = scope ? Infinity : (options.radius ?? 36) ** 2;
			for (const point of (scope ?? node).querySelectorAll(options.nearest)) {
				const box = point.getBoundingClientRect();
				const d =
					(box.left + box.width / 2 - e.clientX) ** 2 + (box.top + box.height / 2 - e.clientY) ** 2;
				if (d <= distance) {
					distance = d;
					element = point;
				}
			}
		}
		if (element && node.contains(element)) show(element, e.clientX, e.clientY);
		else hide();
	}
	function focus(e: FocusEvent) {
		const element = e.target instanceof Element ? e.target.closest('[data-tooltip]') : null;
		if (element) {
			const box = element.getBoundingClientRect();
			show(element, box.left + box.width / 2, box.top + box.height / 2);
		}
	}

	function scroll() {
		const element = target;
		if (element && element === document.activeElement) {
			const box = element.getBoundingClientRect();
			if (box.bottom >= 0 && box.top <= innerHeight && box.right >= 0 && box.left <= innerWidth) {
				show(element, box.left + box.width / 2, box.top + box.height / 2);
				return;
			}
		}
		hide();
	}
	function key(e: KeyboardEvent) {
		if (e.key === 'Escape') hide();
	}
	node.addEventListener('pointermove', pointer);
	node.addEventListener('pointerdown', pointer);
	node.addEventListener('pointerleave', hide);
	node.addEventListener('focusin', focus);
	node.addEventListener('focusout', hide);
	window.addEventListener('keydown', key);
	window.addEventListener('scroll', scroll, true);
	window.addEventListener('resize', hide);
	return {
		destroy() {
			hide();
			tip.remove();
			node.removeEventListener('pointermove', pointer);
			node.removeEventListener('pointerdown', pointer);
			node.removeEventListener('pointerleave', hide);
			node.removeEventListener('focusin', focus);
			node.removeEventListener('focusout', hide);
			window.removeEventListener('keydown', key);
			window.removeEventListener('scroll', scroll, true);
			window.removeEventListener('resize', hide);
		}
	};
}
