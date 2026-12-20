import { setHtml, type SafeHtml } from '../ui/atoms/html.js';

/** Append a block of static markup to the stage and return it. */
export function addSample(
  stage: HTMLElement,
  content: SafeHtml,
  className = '',
): HTMLDivElement {
  const block = document.createElement('div');
  if (className) block.className = className;
  setHtml(block, content);
  stage.append(block);
  return block;
}
