// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  SafeHtml,
  escapeHtml,
  html,
  setHtml,
  trustedHtml,
} from '../../../ts/ui/atoms/html.js';

const ATTACK = '<img src=x onerror="window.pwned = 1">';

describe('escapeHtml', () => {
  it('escapes every character that can open markup or close an attribute', () => {
    expect(escapeHtml(`<a href="x" title='y'>&\``)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&#96;',
    );
  });

  it('stringifies non-strings', () => {
    expect(escapeHtml(3.5)).toBe('3.5');
    expect(escapeHtml(true)).toBe('true');
  });
});

describe('html tag', () => {
  it('escapes interpolated values and keeps the static markup', () => {
    expect(html`<td>${ATTACK}</td>`.toString()).toBe(
      '<td>&lt;img src=x onerror=&quot;window.pwned = 1&quot;&gt;</td>',
    );
  });

  it('does not double-escape nested templates', () => {
    const cell = html`<b>${'a & b'}</b>`;
    expect(html`<td>${cell}</td>`.toString()).toBe('<td><b>a &amp; b</b></td>');
  });

  it('joins arrays, escaping plain items and keeping SafeHtml items', () => {
    const rows = ['<x>', html`<i>ok</i>`];
    expect(html`<p>${rows}</p>`.toString()).toBe('<p>&lt;x&gt;<i>ok</i></p>');
  });

  it('renders null, undefined and false as nothing, but keeps 0', () => {
    expect(html`[${null}${undefined}${false}${0}]`.toString()).toBe('[0]');
  });

  it('returns SafeHtml, and trustedHtml passes markup through unchanged', () => {
    expect(html`x`).toBeInstanceOf(SafeHtml);
    expect(html`${trustedHtml('<svg></svg>')}`.toString()).toBe('<svg></svg>');
  });
});

describe('setHtml', () => {
  it('a hostile value becomes text, never an element', () => {
    const cell = document.createElement('div');
    setHtml(cell, html`<span title="${ATTACK}">${ATTACK}</span>`);

    expect(cell.querySelector('img')).toBeNull();
    const span = cell.querySelector('span')!;
    expect(span.textContent).toBe(ATTACK);
    expect(span.getAttribute('title')).toBe(ATTACK);
    expect(span.attributes).toHaveLength(1);
  });
});
