import { publicMetadata } from '@/lib/share-metadata';
export const metadata = publicMetadata('/forgot-password');

export default function ForgotPasswordLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
