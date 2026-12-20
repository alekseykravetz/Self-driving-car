/**
 * One thing the component gallery can show.
 *
 * The gallery shows ONE exhibit at a time (several panels reuse the same
 * element ids, so two of them cannot share a page), which is also what lets a
 * browser test visit every exhibit on its own.
 */
export interface Exhibit {
  /** URL value: `gallery.html?show=<id>`. */
  readonly id: string;
  /** Heading the exhibit is filed under in the list. */
  readonly group: ExhibitGroup;
  readonly title: string;
  /** One or two sentences under the title. */
  readonly note: string;
  /** The custom-element tag this exhibit shows, when it shows one. */
  readonly tag?: string;
  /** `canvas`: the bright simulator backdrop the floating toolbars sit on. */
  readonly backdrop?: 'app' | 'canvas';
  /**
   * Put the exhibit into the (empty) stage. May return what to undo when the
   * exhibit is replaced, beyond removing its nodes from the stage.
   */
  mount(stage: HTMLElement): void | (() => void);
}

export const EXHIBIT_GROUPS = [
  'Foundations',
  'Atoms',
  'Molecules',
  'Organisms',
] as const;

export type ExhibitGroup = (typeof EXHIBIT_GROUPS)[number];

/** The exhibit a page URL asks for, or the first one. */
export function resolveExhibit(
  search: string,
  exhibits: readonly Exhibit[],
): Exhibit {
  const wanted = new URLSearchParams(search).get('show');
  return exhibits.find((e) => e.id === wanted) ?? exhibits[0];
}

/** Exhibits by group, in the order of {@link EXHIBIT_GROUPS}. */
export function groupExhibits(
  exhibits: readonly Exhibit[],
): { group: ExhibitGroup; exhibits: Exhibit[] }[] {
  return EXHIBIT_GROUPS.map((group) => ({
    group,
    exhibits: exhibits.filter((e) => e.group === group),
  })).filter((g) => g.exhibits.length > 0);
}
