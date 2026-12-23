// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { ResizableCard } from '../../../ts/ui/molecules/resizableCard.js';

/** A card whose screen size is its inline size, cut to `room` (the CSS part). */
function setup(room = { width: 1000, height: 1000 }) {
  const host = document.createElement('div');
  const handle = document.createElement('span');
  const button = document.createElement('button');
  host.getBoundingClientRect = () =>
    new DOMRect(
      0,
      0,
      Math.min(parseFloat(host.style.width), room.width),
      Math.min(parseFloat(host.style.height), room.height),
    );
  handle.setPointerCapture = vi.fn();
  const card = new ResizableCard(host, handle, button, {
    start: { width: 300, height: 236 },
    large: { width: 420, height: 420 },
    min: { width: 230, height: 130 },
    max: { width: 560, height: 560 },
  });
  const pointer = (type: string, x: number, y: number, button = 0): void => {
    handle.dispatchEvent(
      new MouseEvent(type, { clientX: x, clientY: y, button }),
    );
  };
  const drag = (x: number, y: number): void => {
    pointer('pointerdown', 0, 0);
    pointer('pointermove', x, y);
    pointer('pointerup', x, y);
  };
  const size = (): string[] => [host.style.width, host.style.height];
  return { card, handle, button, pointer, drag, size };
}

describe('ResizableCard', () => {
  it('sizes the host only while it is open, and keeps the size', () => {
    const { card, drag, size } = setup();
    expect(size()).toEqual(['', '']);
    card.setOpen(true);
    expect(size()).toEqual(['300px', '236px']);
    drag(-50, 40);
    expect(size()).toEqual(['350px', '276px']);
    card.setOpen(false);
    expect(size()).toEqual(['', '']);
    card.setOpen(true);
    expect(size()).toEqual(['350px', '276px']);
  });

  it('stays within its limits', () => {
    const { card, drag, size } = setup();
    card.setOpen(true);
    drag(-5000, 5000);
    expect(size()).toEqual(['560px', '560px']);
    drag(5000, -5000);
    expect(size()).toEqual(['230px', '130px']);
  });

  it('drags from the size on the screen when the room is smaller', () => {
    const { card, button, drag, size } = setup({ width: 350, height: 300 });
    card.setOpen(true);
    button.click();
    expect(size()).toEqual(['420px', '420px']);
    drag(10, -10);
    expect(size()).toEqual(['340px', '290px']);
  });

  it('follows the pointer only between press and release', () => {
    const { card, handle, pointer, size } = setup();
    card.setOpen(true);
    pointer('pointermove', -50, 50);
    pointer('pointerdown', 0, 0, 2);
    pointer('pointermove', -50, 50);
    expect(size()).toEqual(['300px', '236px']);
    pointer('pointerdown', 0, 0);
    expect(handle.setPointerCapture).toHaveBeenCalledTimes(1);
    pointer('pointercancel', 0, 0);
    pointer('pointermove', -50, 50);
    expect(size()).toEqual(['300px', '236px']);
  });

  it('has a button for the large size and back', () => {
    const { card, button, drag, size } = setup();
    card.setOpen(true);
    expect(button.textContent).toBe('Larger');
    button.click();
    expect(size()).toEqual(['420px', '420px']);
    expect(button.textContent).toBe('Smaller');
    button.click();
    expect(size()).toEqual(['300px', '236px']);
    drag(-20, 0);
    expect(button.textContent).toBe('Smaller');
  });
});
