// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  optionalElement,
  requireById,
  requireElement,
} from '../../../ts/ui/atoms/dom.js';
import { bootPage } from '../../../ts/ui/atoms/bootPage.js';
import { errorMessage, showPageError } from '../../../ts/ui/atoms/pageError.js';

class ContractElement extends HTMLElement {
  greet(): string {
    return 'hello';
  }
}
customElements.define('contract-element', ContractElement);

describe('page contract helpers', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    document.body.replaceChildren();
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  describe('requireElement', () => {
    it('returns the registered element, typed as its class', () => {
      document.body.innerHTML = '<contract-element></contract-element>';

      const el = requireElement('contract-element', ContractElement);

      expect(el).toBeInstanceOf(ContractElement);
      expect(el.greet()).toBe('hello');
    });

    it('throws naming the tag when the page has no such element', () => {
      expect(() => requireElement('contract-element', ContractElement)).toThrow(
        'Page is missing <contract-element>',
      );
    });

    it('throws when the tag exists but was never registered', () => {
      // What a deleted registration import looks like: the tag is in the HTML
      // but stays a plain, un-upgraded HTMLElement.
      document.body.innerHTML = '<never-registered></never-registered>';

      expect(() => requireElement('never-registered', ContractElement)).toThrow(
        '<never-registered> is not a ContractElement: is it registered?',
      );
    });

    it('looks under the given root only', () => {
      document.body.innerHTML =
        '<section id="a"></section><contract-element></contract-element>';
      const section = document.getElementById('a')!;

      expect(() =>
        requireElement('contract-element', ContractElement, section),
      ).toThrow('Page is missing <contract-element>');
    });
  });

  describe('optionalElement', () => {
    it('is null when the page does not declare the element', () => {
      expect(optionalElement('contract-element', ContractElement)).toBeNull();
    });

    it('returns the element when it is declared and registered', () => {
      document.body.innerHTML = '<contract-element></contract-element>';

      expect(
        optionalElement('contract-element', ContractElement),
      ).toBeInstanceOf(ContractElement);
    });

    it('still throws when the element is declared but not registered', () => {
      document.body.innerHTML = '<never-registered></never-registered>';

      expect(() =>
        optionalElement('never-registered', ContractElement),
      ).toThrow('is it registered?');
    });
  });

  describe('requireById', () => {
    it('returns the element when it has the expected class', () => {
      document.body.innerHTML = '<canvas id="gameCanvas"></canvas>';

      expect(requireById('gameCanvas', HTMLCanvasElement).localName).toBe(
        'canvas',
      );
    });

    it('throws naming the id when it is missing', () => {
      expect(() => requireById('gameCanvas', HTMLCanvasElement)).toThrow(
        'Page is missing #gameCanvas',
      );
    });

    it('throws when the id belongs to another kind of element', () => {
      document.body.innerHTML = '<div id="gameCanvas"></div>';

      expect(() => requireById('gameCanvas', HTMLCanvasElement)).toThrow(
        '#gameCanvas is a <div>, not a HTMLCanvasElement',
      );
    });
  });

  describe('showPageError', () => {
    it('shows the title and the error message in an alert banner', () => {
      showPageError('This page could not start', new Error('boom'));

      const banner = document.querySelector('.page-error')!;
      expect(banner.getAttribute('role')).toBe('alert');
      expect(banner.querySelector('.page-error-title')!.textContent).toBe(
        'This page could not start',
      );
      expect(banner.querySelector('.page-error-detail')!.textContent).toBe(
        'boom',
      );
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it('keeps one banner: a second error replaces the first', () => {
      showPageError('first', new Error('one'));
      showPageError('second', new Error('two'));

      expect(document.querySelectorAll('.page-error')).toHaveLength(1);
      expect(document.querySelector('.page-error-title')!.textContent).toBe(
        'second',
      );
      expect(document.querySelector('.page-error-detail')!.textContent).toBe(
        'two',
      );
    });

    it('writes the message as text, never as markup', () => {
      showPageError('title', new Error('<img src=x onerror=alert(1)>'));

      expect(document.querySelector('.page-error img')).toBeNull();
      expect(document.querySelector('.page-error-detail')!.textContent).toBe(
        '<img src=x onerror=alert(1)>',
      );
    });

    it('shows only the title when no error is given', () => {
      showPageError('Stopped');

      expect(document.querySelector('.page-error-detail')).toBeNull();
    });
  });

  describe('errorMessage', () => {
    it('reads Error messages and stringifies anything else', () => {
      expect(errorMessage(new Error('bad'))).toBe('bad');
      expect(errorMessage('plain')).toBe('plain');
      expect(errorMessage(42)).toBe('42');
      expect(errorMessage('')).toBe('Unknown error');
    });
  });

  describe('bootPage', () => {
    it('runs the start-up and shows nothing when it succeeds', async () => {
      const start = vi.fn(async () => {});

      await bootPage(start);

      expect(start).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.page-error')).toBeNull();
    });

    it('shows a visible error when a required element is missing', async () => {
      await bootPage(() => {
        requireById('gameCanvas', HTMLCanvasElement);
      });

      expect(document.querySelector('.page-error-title')!.textContent).toBe(
        'This page could not start',
      );
      expect(document.querySelector('.page-error-detail')!.textContent).toBe(
        'Page is missing #gameCanvas',
      );
    });

    it('never rejects, also for an async failure', async () => {
      await expect(
        bootPage(async () => {
          await Promise.resolve();
          throw new Error('late');
        }),
      ).resolves.toBeUndefined();
      expect(document.querySelector('.page-error-detail')!.textContent).toBe(
        'late',
      );
    });
  });
});
