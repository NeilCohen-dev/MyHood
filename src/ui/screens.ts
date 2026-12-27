type Child = HTMLElement | null;

function element(tag: string, className: string, text = ''): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text; // textContent, never innerHTML: names and errors stay plain text
  return node;
}

export interface ScreenOptions {
  title: string;
  lines?: string[];
  /** Small print in the corner: whose work the game uses. */
  credits?: string;
  error?: string | null;
  /** `run` may return a new label for its button. */
  actions?: { label: string; quiet?: boolean; run: () => string | void }[];
}

/** Shows a full-screen panel; the returned function removes it with its listeners. */
export function showScreen(root: HTMLElement, options: ScreenOptions): () => void {
  const screen = element('section', 'screen');
  const buttons = (options.actions ?? []).map(({ label, quiet, run }) => {
    const button = element('button', quiet ? 'quiet' : '', label) as HTMLButtonElement;
    button.type = 'button';
    button.addEventListener('click', () => {
      const label = run();
      if (label) button.textContent = label;
    });
    return button;
  });
  const children: Child[] = [
    element('h1', '', options.title),
    ...(options.lines ?? []).map((line) => element('p', '', line)),
    options.error ? element('p', 'error', options.error) : null,
    ...buttons,
    options.credits ? element('small', 'credit', options.credits) : null,
  ];
  screen.append(...children.filter((c) => c !== null));
  root.append(screen);
  buttons[0]?.focus();
  return () => screen.remove();
}
