import { publicMetadata } from '@/lib/share-metadata';
export const metadata = publicMetadata('/login');

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
