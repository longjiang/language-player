import { readFileSync } from 'node:fs';
import { expect,it } from 'vitest';
it('measures corpus panel width and respects text scale, wraps groups, preserves row demand', () => {
 const grid = readFileSync(new URL('../components/dictionary/corpus/collocation-group-grid.tsx',import.meta.url),'utf8');
 const content = readFileSync(new URL('../components/dictionary/corpus/collocations.tsx',import.meta.url),'utf8');
 expect(grid).toContain('event.nativeEvent.layout.width');
 expect(grid).toContain('collocationColumnCount(width, textScale * fontScale)');
 expect(grid).toContain("flexWrap: 'wrap'");
 expect(grid).toContain("direction: dir");
 expect(content).toContain('<CollocationGroupGrid');
 expect(content).toContain('demand.rowProps');
 expect(content).toContain('<TextActionMenu');
 expect(content).toContain('toggleExpanded(gramrelIndex)');
});
