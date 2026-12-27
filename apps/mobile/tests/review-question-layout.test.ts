import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import Papa from 'papaparse';

const source = readFileSync(new URL('../app/(tabs)/(vocab)/review.tsx', import.meta.url), 'utf8');

describe('mobile Review question layout', () => {
  it('renders the prompt full-width with relaxed spacing and its regeneration control on a separate right-aligned row', () => {
    const start = source.indexOf("{/* Explicit per-test regeneration:");
    const container = source.lastIndexOf('<View', start);
    const end = source.indexOf('{slot.question.choices.map', start);
    expect(container).toBeGreaterThan(-1);
    expect(start).toBeGreaterThan(container);
    expect(end).toBeGreaterThan(start);
    const questionHeader = source.slice(container, end);

    expect(questionHeader).toContain('<View className="gap-1">');
    expect(questionHeader).toContain('text-base leading-relaxed font-medium text-foreground');
    expect(questionHeader).not.toContain('flex-1');
    expect(questionHeader).toContain("{displaySrsQuestionPrompt(slot.question, displayInstance?.context.text, surfaceFormOf(savedWord, wordForm), t('review.test_definition_prompt'))}");
    expect(questionHeader).not.toContain('{slot.question.prompt}');
    expect(questionHeader).toContain('self-end max-w-full');
    expect(questionHeader).toContain('onPress={() => handleRegenerateTest(slot.kind)}');
    expect(questionHeader).toContain('disabled={rated || regeneratingKind !== null}');
    expect(questionHeader).toContain('regeneratingKind === slot.kind');
    expect(questionHeader).toContain("accessibilityLabel={t('review.regenerate_question')}");
    expect(questionHeader).toContain("{t('review.regenerate_question')}</Text>");
  });

  it('uses a specific question-regenerate label in every supported locale from the CSV source', () => {
    const csv = readFileSync(new URL('../../../translations.csv', import.meta.url), 'utf8');
    const { data } = Papa.parse<string[]>(csv, { skipEmptyLines: true });
    const locales = data[0].slice(1);
    const row = data.find(([key]) => key === 'review.regenerate_question');

    expect(locales).toHaveLength(18);
    expect(row).toHaveLength(locales.length + 1);
    expect(row?.[1]).toBe('Regenerate question');

    locales.forEach((locale, index) => {
      const label = row?.[index + 1];
      expect(label?.trim()).toBeTruthy();
      const json = readFileSync(new URL(`../../../packages/shared/locales/${locale}.json`, import.meta.url), 'utf8');
      expect(JSON.parse(json).review.regenerate_question).toBe(label);
    });
  });
});
