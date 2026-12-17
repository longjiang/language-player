'use client';

import { AlignLeft, File, ImageIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useT } from '@/hooks/use-t';
import { ZoomableImage } from './zoomable-image';

export function ViewSwitch({ original, pdf, toggle }: {
  original: boolean; pdf?: boolean; toggle: () => void;
}) {
  const t = useT();
  const label = t(original ? 'action.show_text' : pdf ? 'action.show_page' : 'action.show_image');
  const Icon = original ? AlignLeft : pdf ? File : ImageIcon;
  return (
    <Button variant="outline" size="sm" onClick={toggle} aria-label={label}
      className="absolute left-4 top-[10.5px] z-40">
      <Icon className="h-3.5 w-3.5" />
      <span className="hidden md:inline">{label}</span>
    </Button>
  );
}

export function OriginalView({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="min-h-0 flex-1 py-14">
      <ZoomableImage key={src} src={src} alt={alt} />
    </div>
  );
}
