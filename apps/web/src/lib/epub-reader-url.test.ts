import { expect, it } from 'vitest';
import { consumeEpubShelfIntent } from './epub-reader-url';
it('consumes the shelf intent on book open, keeping all other query parameters', () => {
  const opened = consumeEpubShelfIntent('http://192.168.1.70:3000/en/es/epub?view=shelf&other=1#anchor');
  expect(opened?.href).toBe('http://192.168.1.70:3000/en/es/epub?other=1#anchor');
  expect(consumeEpubShelfIntent(opened!.href)).toBeNull();
});
