import { notFound } from 'next/navigation';
import { SettingsRoute } from '@/components/settings/settings-route';

export default function AgentSettingsRoute() {
  if (process.env.NEXT_PUBLIC_MCP_STUDY !== '1') notFound();
  return <SettingsRoute category="agents" />;
}
