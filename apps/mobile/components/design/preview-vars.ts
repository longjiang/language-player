import { vars } from 'nativewind';
import { darkSemantic, lightSemantic } from '@langplayer/shared';

// Scope the existing app tokens to just one specimen, without changing
// the device scheme or dispatching a settings update.
function scopedVars(tokens: typeof lightSemantic) {
  return vars(Object.fromEntries(Object.entries(tokens).map(([key, value]) => [
    '--' + key.replace(/[A-Z]/g, c => '-' + c.toLowerCase()), value,
  ])));
}

export const previewVars = { light: scopedVars(lightSemantic), dark: scopedVars(darkSemantic) };
