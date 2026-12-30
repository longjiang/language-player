import type { ReactNode } from 'react';

interface SectionHeaderProps {
  title: string;
  children: ReactNode;
}

export function SectionHeader({ title, children }: SectionHeaderProps) {
  return (
    <div className="space-y-4">
      <h3 className="border-b border-border pb-2 text-base font-semibold text-foreground">
        {title}
      </h3>
      {children}
    </div>
  );
}
