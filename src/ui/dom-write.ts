/**
 * Writes that skip themselves when nothing changed. The HUD updates every frame, and setting
 * text, a style or `hidden` to the value it already has still makes the browser recheck
 * styles; comparing first is far cheaper than that.
 */
export function setText(target: { textContent: string | null }, value: string): void {
  if (target.textContent !== value) target.textContent = value;
}

/**
 * What each style was last set to here. Reading a style back isn't a fair test: the browser
 * normalises it (a long percentage comes back rounded), so it would never match.
 */
const written = new WeakMap<object, Map<string, string>>();

export function setStyle<K extends string>(style: Record<K, string>, key: K, value: string): void {
  let last = written.get(style);
  if (!last) {
    last = new Map();
    written.set(style, last);
  }
  if (last.get(key) === value) return;
  last.set(key, value);
  style[key] = value;
}

export function setHidden(target: { hidden: boolean }, hidden: boolean): void {
  if (target.hidden !== hidden) target.hidden = hidden;
}
