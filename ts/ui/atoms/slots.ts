/**
 * Children from the page HTML, placed inside an element's own markup.
 *
 * An element that renders with `innerHTML` would delete the children the page
 * gave it. It takes them out first, renders, and puts each one into the slot
 * it names:
 *
 *     const children = takeChildren(this);
 *     this.innerHTML = TEMPLATE; // has <div data-slot-name="layers"></div>
 *     fillSlots(this, children); // <x-y data-slot="layers"> goes in there
 *
 * (Not shadow DOM: the page styles and looks up everything in one document.)
 */

/** Remove the element children of `host` and return them, in page order. */
export function takeChildren(host: Element): Element[] {
  const children = [...host.children];
  host.replaceChildren();
  return children;
}

/**
 * Append each child to the element of `host` whose `data-slot-name` equals
 * the child's `data-slot`. A child that names no slot, or one `host` does not
 * have, is a mistake in the page: it throws instead of disappearing.
 */
export function fillSlots(host: Element, children: readonly Element[]): void {
  const slots = new Map(
    [...host.querySelectorAll<HTMLElement>('[data-slot-name]')].map((slot) => [
      slot.dataset.slotName,
      slot,
    ]),
  );
  for (const child of children) {
    const name = child.getAttribute('data-slot');
    const slot = slots.get(name ?? undefined);
    if (!slot) {
      throw new Error(
        `<${child.localName} data-slot="${name ?? ''}">: ` +
          `<${host.localName}> has no such slot (it has: ${[...slots.keys()].join(', ')}).`,
      );
    }
    slot.append(child);
  }
}
