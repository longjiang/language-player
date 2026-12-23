'use client';

import { SearchField } from '@/components/ui/search-field';
import { useT } from '@/hooks/use-t';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}

export function SearchBar({ value, onChange, placeholder }: SearchBarProps) {
  const t = useT();
  return (
    <SearchField
      type="search"
      value={value}
      onChange={e => onChange(e.target.value)}
      onClear={() => onChange('')}
      clearLabel={t('action.clear')}
      placeholder={placeholder}
      className="h-10 rounded-lg border-border focus:ring-2 focus:ring-primary/20"
    />
  );
}
