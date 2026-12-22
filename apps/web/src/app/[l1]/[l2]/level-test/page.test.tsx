import { describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('404'); } }));
vi.mock('@/components/level-test/level-test-view', () => ({ LevelTestView: () => null }));
vi.mock('@/components/word-list/word-list-browser', () => ({ WordListBrowser: () => null }));
import LevelTestPage from './page';
import WordListPage from '../word-list/page';

describe('Literary Chinese route gates', () => {
  const params = (l2: string) => ({ params: Promise.resolve({ l1: 'en', l2 }) });
  it('rejects direct Literary Chinese Level Test while retaining its Word List', async () => {
    await expect(LevelTestPage(params('lzh'))).rejects.toThrow('404');
    await expect(WordListPage(params('lzh'))).resolves.toBeTruthy();
  });
  it('keeps modern Chinese assessment enabled', async () => {
    await expect(LevelTestPage(params('zh'))).resolves.toBeTruthy();
  });
});
