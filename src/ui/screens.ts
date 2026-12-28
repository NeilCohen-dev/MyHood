type Child = HTMLElement | null;

export function element(tag: string, className: string, text = ''): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text; // textContent, never innerHTML: names and errors stay plain text
  return node;
}

export interface ScreenOptions {
  title: string;
  lines?: string[];
  /** A line worth celebrating. */
  record?: string;
  /** Numbers in a row, such as the score. */
  stats?: readonly (readonly [name: string, value: string])[];
  /** Changes the look, such as `dead`. */
  tone?: string;
  /** `run` may return a new label for its button. */
  actions?: { label: string; quiet?: boolean; run: () => string | void }[];
}

/** Shows a full-screen panel; the returned function removes it with its listeners. */
export function showScreen(root: HTMLElement, options: ScreenOptions): () => void {
  const screen = element('section', `screen ${options.tone ?? ''}`);
  const buttons = (options.actions ?? []).map(({ label, quiet, run }) => {
    const button = element('button', quiet ? 'quiet' : '', label) as HTMLButtonElement;
    button.type = 'button';
    button.addEventListener('click', () => {
      const label = run();
      if (label) button.textContent = label;
    });
    return button;
  });
  const stats = element('dl', 'stats');
  for (const [name, value] of options.stats ?? []) {
    const pair = element('div', '');
    pair.append(element('dt', '', name), element('dd', '', value));
    stats.append(pair);
  }
  const children: Child[] = [
    element('h1', '', options.title),
    ...(options.lines ?? []).map((line) => element('p', '', line)),
    options.record ? element('p', 'record', options.record) : null,
    options.stats ? stats : null,
    ...buttons,
  ];
  screen.append(...children.filter((c) => c !== null));
  root.append(screen);
  buttons[0]?.focus();
  return () => screen.remove();
}
