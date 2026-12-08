type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | null | undefined>;

/** Tiny hyperscript helper: `h('button', { class: 'btn', onclick: fn }, 'Text')`. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = String(v);
    else if (k === 'value' && 'value' in el) (el as HTMLInputElement).value = String(v);
    else if (k === 'checked' && 'checked' in el) (el as HTMLInputElement).checked = Boolean(v);
    else if (k === 'text') el.textContent = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, ...children);
  return el;
}

export function append(el: Element, ...children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'number' ? String(c) : c);
  }
}

export function clear(el: Element): void {
  el.replaceChildren();
}

const nf = new Map<number, Intl.NumberFormat>();
/** German number formatting with fixed fraction digits. */
export function fmt(v: number, digits = 0): string {
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '–';
  let f = nf.get(digits);
  if (!f) {
    f = new Intl.NumberFormat('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    nf.set(digits, f);
  }
  return f.format(v);
}

export function pct(v: number): string {
  return `${fmt(v * 100)} %`;
}

export function select<T extends string>(
  options: readonly { value: T; label: string }[],
  value: T,
  onChange: (v: T) => void,
  attrs: Attrs = {},
): HTMLSelectElement {
  const s = h('select', attrs, ...options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  s.value = value;
  s.addEventListener('change', () => onChange(s.value as T));
  return s;
}

export function field(label: string, control: HTMLElement): HTMLLabelElement {
  return h('label', { class: 'field' }, label, control);
}

export function checkbox(label: string, checked: boolean, onChange: (v: boolean) => void, attrs: Attrs = {}): HTMLLabelElement {
  const input = h('input', { type: 'checkbox', checked, ...attrs });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'check' }, input, label);
}

export function bar(kind: string, fraction: number, text: string): HTMLDivElement {
  const f = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  return h('div', { class: `bar ${kind}` }, h('i', { style: `width:${(f * 100).toFixed(1)}%` }), h('span', {}, text));
}

/** Message box that shows a status line and optional detail list. */
export class Message {
  readonly el = h('div', { class: 'msg', role: 'status', 'aria-live': 'polite' });

  show(kind: 'ok' | 'err' | 'info', text: string, details: string[] = []): void {
    this.el.className = `msg ${kind}`;
    this.el.replaceChildren(text);
    if (details.length) this.el.append(h('ul', {}, ...details.map((d) => h('li', {}, d))));
  }

  clear(): void {
    this.el.className = 'msg';
    this.el.replaceChildren();
  }
}

export interface Delta {
  text: string;
  good: boolean;
}

export function statsTable(rows: readonly (readonly [string, string, Delta?])[]): HTMLTableElement {
  return h(
    'table',
    { class: 'stats' },
    h('tbody', {}, ...rows.map(([k, v, delta]) => h('tr', {}, h('td', {}, k), h('td', { class: 'num' }, v, delta ? h('span', { class: delta.good ? 'delta-up' : 'delta-down' }, ` ${delta.text}`) : null)))),
  );
}
