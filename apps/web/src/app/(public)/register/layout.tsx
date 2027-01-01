import { publicMetadata } from '@/lib/share-metadata';
export const metadata = publicMetadata('/register');

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
