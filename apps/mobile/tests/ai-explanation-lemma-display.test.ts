import { readFileSync } from 'node:fs';
import { expect,it } from 'vitest';
it('uses presentation-only lemma stripping for all assistant render and copy paths, preserving parser and transcript',()=>{
 const source=readFileSync(new URL('../components/dictionary/AiExplanation.tsx',import.meta.url),'utf8');
 expect(source).toContain('const displayText = contextualLemmaDisplayText(message.text, streaming)');
 expect(source).toContain('streaming && !displayText.trim()');
 expect(source).toContain('renderInlineQuotes(displayText)');
 expect(source).toContain('renderTimestampedText(displayText)');
 expect(source).toContain('text={displayText}');
 expect(source).toContain('await Clipboard.setStringAsync(displayText)');
 expect(source).toContain("parseContextLemma(first?.text ?? '')");
 expect(source).toContain('updateMessage(streamingId, { text: explanation })');
 expect(source).toContain('text: m.text, label: m.label');
});
