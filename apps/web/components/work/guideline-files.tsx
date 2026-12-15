import { getTranslations } from 'next-intl/server';

export type GuidelineFile = {
  id: string;
  kind: 'attachment' | 'good_example' | 'bad_example';
  caption: string;
  file_name: string;
  received_at: string | null;
};

/**
 * A protocol version's guideline files (spec: Guidelines): PDF attachments as links, and the
 * photography protocol's good and bad example photos side by side. Only received files show.
 */
export async function GuidelineFiles({ files }: { files: readonly GuidelineFile[] }) {
  const t = await getTranslations('Design.guidelineFiles');
  const shown = files.filter((f) => f.received_at);
  if (shown.length === 0) return null;
  const attachments = shown.filter((f) => f.kind === 'attachment');
  const examples = (['good_example', 'bad_example'] as const)
    .map((kind) => ({ kind, files: shown.filter((f) => f.kind === kind) }))
    .filter((g) => g.files.length > 0);
  return (
    <div className="flex flex-col gap-3">
      {attachments.length > 0 && (
        <ul className="flex flex-col gap-1">
          {attachments.map((f) => (
            <li key={f.id}>
              <a href={`/guideline-files/${f.id}`} className="text-body text-accent underline">
                {f.caption || f.file_name}
              </a>{' '}
              <span className="text-dense text-ink-muted">({t('pdf')})</span>
            </li>
          ))}
        </ul>
      )}
      {examples.map((g) => (
        <div key={g.kind} className="flex flex-col gap-2">
          <h4 className="text-body font-semibold">{t(`kinds.${g.kind}`)}</h4>
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {g.files.map((f) => (
              <li key={f.id}>
                <figure className="flex flex-col gap-1">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                  <img
                    src={`/guideline-files/${f.id}`}
                    alt={f.caption || f.file_name}
                    className={`aspect-[4/3] w-full rounded-sm border-2 object-cover ${g.kind === 'good_example' ? 'border-ok' : 'border-bad'}`}
                  />
                  <figcaption className="text-dense">
                    <span className={g.kind === 'good_example' ? 'text-ok' : 'text-bad'}>
                      {t(`marks.${g.kind}`)}
                    </span>{' '}
                    {f.caption}
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
