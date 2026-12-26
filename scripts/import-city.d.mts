/** Types of scripts/import-city.mjs, for the test that imports it. */
export function cityQuery(name: string): string;

/** The modules of the app the script works with, compiled or not. */
export type App = Record<string, unknown>;

export function buildCity<World>(app: App, data: unknown): Promise<World>;

export interface CityReport {
  /** Why the city cannot be used; null = it can. */
  refusal: string | null;
  problem: string | null;
  total: number;
  arrived: number;
  freed: number;
  mostDriving: number;
}
export function checkCity(app: App, world: unknown): CityReport;
