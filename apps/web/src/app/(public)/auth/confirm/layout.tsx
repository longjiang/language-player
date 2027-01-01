import { publicMetadata } from '@/lib/share-metadata';
export const metadata = publicMetadata('/auth/confirm');

export default function ConfirmEmailLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
