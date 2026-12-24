/** Provider-reported vocal energy, not loudness, quality or connectivity. */
export function readerVoiceEnergyLevel(value: unknown): 0 | 1 | 2 | 3 {
  return value === 'low' ? 1 : value === 'medium' ? 2 : value === 'high' ? 3 : 0;
}
export function readerVoiceEnergyLabel(value: unknown): string {
  return ['', 'Low energy', 'Medium energy', 'High energy'][readerVoiceEnergyLevel(value)]!;
}
/** Shared Lucide-style radiating arcs; each level adds one wave. */
export const READER_VOICE_ENERGY_ARCS = ['M5 9 Q9 12 5 15', 'M10 6 Q17 12 10 18', 'M15 3 Q25 12 15 21'];
