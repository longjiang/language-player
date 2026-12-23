// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  savedWords: { es: [] as { id: string }[] },
  saveWord: vi.fn(),
  removeSavedWord: vi.fn(),
  removeCardFromStorage: vi.fn(),
}));

vi.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated', data: { user: { name: 'Test' } } }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/providers/saved-words-provider', () => ({ useSavedWordsContext: () => state }));
vi.mock('@/hooks/use-srs', () => ({ removeCardFromStorage: state.removeCardFromStorage }));
vi.mock('@/providers/language-provider', () => ({ useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'es' } }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'https://test.invalid' }));

import { SaveButton } from './save-button';

beforeEach(() => { state.savedWords.es = []; vi.clearAllMocks(); });
afterEach(cleanup);

const props = { wordId: 'pasar-test', head: 'pasar', context: { form: 'pasar', text: 'pasar', textTitle: '' }, forms: ['pasar'] };
const sizes = ['popup-icon', 'icon', 'xs', 'sm', 'default'] as const;

describe('saved vocabulary icon states on web', () => {
  it.each(sizes)('uses an outline to save and solid currentColor to remove in %s mode', size => {
    const view = render(<SaveButton {...props} size={size} />);
    const add = view.getByRole('button', { name: 'action.save_word' });
    const outline = add.querySelector('svg')!;
    expect(outline.getAttribute('fill')).toBe('none');
    expect(outline.getAttribute('stroke')).toBe('currentColor');
    expect(outline.classList.contains('lucide-bookmark')).toBe(true);
    const outlinePath = outline.querySelector('path')?.getAttribute('d');

    fireEvent.click(add);
    expect(state.saveWord).toHaveBeenCalledWith('es', expect.objectContaining({ id: props.wordId }));
    state.savedWords.es = [{ id: props.wordId }];
    view.rerender(<SaveButton {...props} size={size} />);
    const remove = view.getByRole('button', { name: 'action.remove_from_saved' });
    const solid = remove.querySelector('svg')!;
    expect(solid.getAttribute('fill')).toBe('currentColor');
    expect(solid.getAttribute('stroke')).toBe('currentColor');
    expect(solid.querySelector('path')?.getAttribute('d')).toBe(outlinePath);
    fireEvent.click(remove);
    expect(state.removeSavedWord).toHaveBeenCalledWith('es', props.wordId);
    expect(state.removeCardFromStorage).toHaveBeenCalledWith('es', props.wordId);
    state.savedWords.es = [];
    view.rerender(<SaveButton {...props} size={size} />);
    expect(view.getByRole('button', { name: 'action.save_word' }).querySelector('svg')?.getAttribute('fill')).toBe('none');
  });
});
