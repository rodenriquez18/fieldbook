import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { ActionForm } from '@/components/design/action-form';
import { Hidden } from '@/components/design/inputs';
import { acknowledgeGuidelines } from '@/lib/design/actions';
import { createClient } from '@/lib/supabase/server';
import { GuidelineFiles } from './guideline-files';

/**
 * Guidelines first (spec: Guidelines): before their first task on a protocol version an operator
 * reads its guidelines and acknowledges them; a new version asks again. The database refuses work
 * without the acknowledgement; this shows the guidelines and the button instead of the form.
 */
export async function GuidelinesGate({
  versionId,
  userId,
  children,
}: {
  versionId: string;
  userId: string;
  children: ReactNode;
}) {
  const supabase = await createClient();
  const [{ data: guides }, { data: ack }, { data: files }] = await Promise.all([
    supabase
      .from('guidelines')
      .select('id, kind, body')
      .eq('protocol_version_id', versionId)
      .order('kind')
      .order('sort_order'),
    supabase
      .from('guideline_acks')
      .select('acknowledged_at')
      .eq('protocol_version_id', versionId)
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('guideline_files')
      .select('id, kind, caption, file_name, received_at')
      .eq('protocol_version_id', versionId)
      .order('kind')
      .order('sort_order'),
  ]);
  if (((guides ?? []).length === 0 && (files ?? []).length === 0) || ack) return <>{children}</>;
  const t = await getTranslations('Work.guidelines');
  const d = await getTranslations('Design');
  return (
    <section
      aria-labelledby="guidelines"
      className="flex max-w-[720px] flex-col gap-3 rounded-md border border-info bg-info-tint p-4"
    >
      <h3 id="guidelines" className="text-title font-semibold">
        {t('title')}
      </h3>
      <p className="text-body">{t('intro')}</p>
      <ul className="flex flex-col gap-3">
        {(guides ?? []).map((g) => (
          <li key={g.id} className="text-body">
            <strong>{d(`guidelineKinds.${g.kind}`)}</strong>
            <p className="whitespace-pre-line">{g.body}</p>
          </li>
        ))}
      </ul>
      <GuidelineFiles files={files ?? []} />
      <ActionForm
        action={acknowledgeGuidelines}
        submitLabel={t('acknowledge')}
        variant="primary"
        size="operator"
      >
        <Hidden values={{ versionId }} />
      </ActionForm>
    </section>
  );
}
