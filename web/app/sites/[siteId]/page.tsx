import { redirect } from 'next/navigation';
import { buildWorkspaceHref } from '@/lib/navigation';

export default async function Page({ params, searchParams }: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { siteId } = await params;
  const { tab } = await searchParams;
  redirect(buildWorkspaceHref(tab === 'setup' ? '/site-setup' : tab === 'detection' ? '/detection' : '/site-view', siteId));
}
