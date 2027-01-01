import { publicMetadata } from '@/lib/share-metadata';
export const metadata = publicMetadata('/password-reset');

export default function PasswordResetLayout({ children }: { children: React.ReactNode }) {
  return children;
}
