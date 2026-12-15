import { Platform, Text, type TextProps } from 'react-native';
import { splitFootnoteText } from '@langplayer/utils';

// iOS can pick different fallback fonts for the two Unicode superscript
// blocks in one marker (for example U+00B2 "²" and U+2077 "⁷") when the
// marker sits inside CJK text. Naming the system face explicitly on the
// marker run keeps every digit in the same font so they look uniform.
const FOOTNOTE_FONT_FAMILY = Platform.OS === 'ios' ? 'System' : 'sans-serif';

export function FootnoteRuns({ text }: { text: string }) {
  return (
    <>
      {splitFootnoteText(text).map((run, index) =>
        run.footnote ? (
          <Text key={index} style={{ fontFamily: FOOTNOTE_FONT_FAMILY }}>
            {run.text}
          </Text>
        ) : (
          run.text
        ),
      )}
    </>
  );
}

export function FootnoteText({
  children,
  ...props
}: Omit<TextProps, 'children'> & { children: string }) {
  return (
    <Text {...props}>
      <FootnoteRuns text={children} />
    </Text>
  );
}
