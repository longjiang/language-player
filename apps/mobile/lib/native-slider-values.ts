/** iOS applies a slider's value before its range when the view mounts. Its
 * native slider can clamp a negative initial value to zero, and the JS
 * wrapper omits an initial value of exactly zero. Keep signed sliders
 * strictly positive at that boundary; save and display the original values.
 */
export function nativeSliderShift(min: number, isIOS: boolean): number {
  return isIOS && min < 0 ? 1 - min : 0;
}
