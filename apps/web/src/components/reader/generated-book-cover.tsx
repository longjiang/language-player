import { generatedBookCover } from '@langplayer/shared';

/** No cover image exists. Render a title design, not a downloading/error icon. */
export function GeneratedBookCover({ name }: { name: string }) {
  const { title, background, foreground, accent } = generatedBookCover(name);
  return (
    <div data-testid="generated-book-cover" aria-hidden="true"
      className="absolute inset-0 overflow-hidden" style={{ background, color: foreground, containerType: 'inline-size' }}>
      <div className="absolute inset-y-0 start-0 w-[5%] opacity-30" style={{ background: accent }} />
      <div className="absolute inset-[9%] flex flex-col items-center justify-center gap-3 border px-[8%] text-center"
        style={{ borderColor: accent }}>
        <span className="w-1/3 border-t-2 opacity-80" style={{ borderColor: accent }} />
        <span className="line-clamp-7 w-full break-words font-serif font-medium leading-tight [overflow-wrap:anywhere]"
          style={{ fontSize: 'clamp(10px, 10cqw, 32px)' }}>{title}</span>
        <span className="w-1/3 border-t opacity-70" style={{ borderColor: accent }} />
      </div>
    </div>
  );
}
