/**
 * What a car reads to know how it is being driven.
 *
 * `Car` depends on this interface only, so it never imports the DOM-bound
 * sources (keyboard, phone tilt, webcam markers): a page that wants one builds
 * it and assigns it to `car.controls`.
 */
export interface ControlSource {
  forward: boolean;
  reverse: boolean;
  left: boolean;
  right: boolean;

  /**
   * Analog steering, in radians of tilt (positive turns the car clockwise),
   * or `null` when this source steers with `left` / `right`.
   */
  analogSteering(): number | null;
}
