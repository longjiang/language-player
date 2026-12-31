// The translation service protects brace placeholders. Never publish a
// translated article if the service changed, dropped or invented an icon.
export function verifyDocIcons(source, translation) {
  const ids = text => (text.match(/\{@[a-z0-9-]+\}/g) ?? []).sort().join();
  if (ids(source) !== ids(translation)) throw new Error('Help icon references changed in translation');
}
