import { publicMetadata } from '@/lib/share-metadata';
export const metadata = publicMetadata('/language-select');

export default function LanguageSelectLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
