/**
 * Checked page lookups.
 *
 * A page's HTML is a contract the TypeScript cannot see: an id or a custom
 * element tag that is renamed still type-checks, and an unchecked
 * `querySelector(...) as X` then fails far from the cause ("x is not a
 * function"). These helpers fail at the lookup, naming what is missing.
 *
 * `requireElement` takes the element CLASS, not just its type. The class is a
 * value import, which `tsc` cannot elide, so the module that registers the
 * custom element is loaded because it is used — no hand-kept list of
 * side-effect imports in the page entry.
 */

type ElementClass<T extends Element> = abstract new (...args: never[]) => T;

/**
 * The first `<tag>` under `root`, which must be an instance of `ctor`.
 * Throws when it is missing, or present but not upgraded (its module was not
 * loaded, or it is registered under another tag).
 */
export function requireElement<T extends Element>(
  tag: string,
  ctor: ElementClass<T>,
  root: ParentNode = document,
): T {
  const el = root.querySelector(tag);
  if (!el) throw new Error(`Page is missing <${tag}>`);
  if (!(el instanceof ctor)) {
    throw new Error(`<${tag}> is not a ${ctor.name}: is it registered?`);
  }
  return el;
}

/** Like {@link requireElement}, but `null` when the page has no `<tag>`. */
export function optionalElement<T extends Element>(
  tag: string,
  ctor: ElementClass<T>,
  root: ParentNode = document,
): T | null {
  return root.querySelector(tag) ? requireElement(tag, ctor, root) : null;
}

/** The element with `id`, which must be an instance of `ctor`. */
export function requireById<T extends Element>(
  id: string,
  ctor: ElementClass<T>,
): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Page is missing #${id}`);
  if (!(el instanceof ctor)) {
    throw new Error(`#${id} is a <${el.localName}>, not a ${ctor.name}`);
  }
  return el;
}
