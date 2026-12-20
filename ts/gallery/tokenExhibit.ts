import { html, type SafeHtml } from '../ui/atoms/html.js';
import type { Exhibit } from './exhibit.js';
import { addSample } from './sample.js';

/** One design token: a custom property declared on `:root`. */
export interface Token {
  name: string;
  value: string;
}

/**
 * Every custom property declared on `:root` by the page's stylesheets, in
 * declaration order — read from the CSS itself, so the list cannot drift
 * from `styles/tokens.css`.
 */
export function readTokens(sheets: Iterable<CSSStyleSheet>): Token[] {
  const tokens = new Map<string, string>();
  const visit = (sheet: CSSStyleSheet): void => {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      return; // a cross-origin sheet (the web font) cannot be read
    }
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      if (rule instanceof CSSImportRule) {
        if (rule.styleSheet) visit(rule.styleSheet);
      } else if (
        rule instanceof CSSStyleRule &&
        rule.selectorText === ':root'
      ) {
        for (let p = 0; p < rule.style.length; p++) {
          const name = rule.style.item(p);
          if (name.startsWith('--')) {
            tokens.set(name, rule.style.getPropertyValue(name).trim());
          }
        }
      }
    }
  };
  for (const sheet of sheets) visit(sheet);
  return [...tokens].map(([name, value]) => ({ name, value }));
}

/** Tokens whose name starts with one of `prefixes`. */
export function tokensWithPrefix(
  tokens: readonly Token[],
  ...prefixes: string[]
): Token[] {
  return tokens.filter((t) => prefixes.some((p) => t.name.startsWith(p)));
}

const label = (token: Token): SafeHtml => html`
  <span class="gallery-token-text">
    <code>${token.name}</code>
    <span class="gallery-token-value">${token.value}</span>
  </span>
`;

const section = (title: string, count: number): SafeHtml =>
  html`<h3 class="gallery-section-title">${title} · ${count}</h3>`;

/** A grid of tokens; `visual` is filled in afterwards from the token itself. */
function addTokenGrid(
  stage: HTMLElement,
  title: string,
  tokens: readonly Token[],
  visualClass: string,
  paint: (visual: HTMLElement, token: Token) => void,
): void {
  if (tokens.length === 0) return;
  const block = addSample(
    stage,
    html`
      ${section(title, tokens.length)}
      <div class="gallery-grid gallery-grid--wide">
        ${tokens.map(
          (token) => html`
            <div class="gallery-token" data-token="${token.name}">
              <span class="${visualClass}" data-visual></span>
              ${label(token)}
            </div>
          `,
        )}
      </div>
    `,
  );
  const visuals = block.querySelectorAll<HTMLElement>('[data-visual]');
  tokens.forEach((token, i) => paint(visuals[i], token));
}

export const TOKEN_EXHIBIT: Exhibit = {
  id: 'tokens',
  group: 'Foundations',
  title: 'Design tokens',
  note: 'Every custom property declared in styles/tokens.css, read from the stylesheet this page loaded. Components use these and never a raw colour, font size, spacing or radius.',
  mount(stage) {
    const tokens = readTokens(document.styleSheets);
    if (tokens.length === 0) {
      addSample(
        stage,
        html`<p class="gallery-hint">
          No design tokens were found: is the stylesheet loaded?
        </p>`,
      );
      return;
    }
    const use = (name: string): string => `var(${name})`;

    addTokenGrid(
      stage,
      'Colours',
      tokensWithPrefix(tokens, '--color-').filter(
        // A few "colour" tokens are whole shadows; they are shown below.
        (t) => !/\d+px/.test(t.value),
      ),
      'gallery-swatch',
      (visual, token) =>
        visual.style.setProperty('background', use(token.name)),
    );
    addTokenGrid(
      stage,
      'Type sizes',
      tokensWithPrefix(tokens, '--text-').filter(
        (t) => !t.value.includes('vmin'),
      ),
      'gallery-type-sample',
      (visual, token) => {
        visual.textContent = 'Ag';
        visual.style.setProperty('font-size', use(token.name));
      },
    );
    addTokenGrid(
      stage,
      'Font families and weights',
      tokensWithPrefix(tokens, '--font-', '--weight-'),
      'gallery-type-sample',
      (visual, token) => {
        visual.textContent = 'Ag';
        visual.style.setProperty(
          token.name.startsWith('--font-') ? 'font-family' : 'font-weight',
          use(token.name),
        );
      },
    );
    addTokenGrid(
      stage,
      'Spacing and sizes',
      tokensWithPrefix(tokens, '--space-', '--size-'),
      'gallery-bar',
      (visual, token) => visual.style.setProperty('width', use(token.name)),
    );
    addTokenGrid(
      stage,
      'Radii',
      tokensWithPrefix(tokens, '--radius-'),
      'gallery-swatch',
      (visual, token) =>
        visual.style.setProperty('border-radius', use(token.name)),
    );
    addTokenGrid(
      stage,
      'Shadows',
      tokensWithPrefix(tokens, '--shadow-'),
      'gallery-swatch',
      (visual, token) =>
        visual.style.setProperty('box-shadow', use(token.name)),
    );

    const shown = ['--color-', '--text-', '--font-', '--weight-', '--space-'];
    shown.push('--size-', '--radius-', '--shadow-');
    const rest = tokens.filter((t) => !shown.some((p) => t.name.startsWith(p)));
    if (rest.length > 0) {
      addSample(
        stage,
        html`
          ${section('Other', rest.length)}
          <div class="gallery-grid gallery-grid--wide">
            ${rest.map(
              (token) => html`<div class="gallery-token">${label(token)}</div>`,
            )}
          </div>
        `,
      );
    }
  },
};
