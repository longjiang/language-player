import { publicMetadata } from '@/lib/share-metadata';
export const metadata = publicMetadata('/auth/verified');

export default function VerifiedLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
