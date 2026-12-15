import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { resolveDownload } from '@/lib/releases/download';

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** A buyer's download page (spec: Delivery): no sign-in, time-limited, every download logged. */
export default async function DownloadPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTranslations('Download');
  const format = await getFormatter();
  const d = await resolveDownload(token);
  if (!d)
    return (
      <main className="mx-auto flex min-h-dvh max-w-[640px] flex-col justify-center gap-3 px-4 py-10">
        <p className="text-dense font-medium text-ink-muted">Fieldbook · Datafield</p>
        <h1 className="text-page font-semibold">{t('goneTitle')}</h1>
        <p className="text-body">{t('gone')}</p>
      </main>
    );
  const files = [...(d.manifest?.files ?? []), { path: 'manifest.json', bytes: 0, sha256: '' }];
  return (
    <main className="mx-auto flex min-h-dvh max-w-[960px] flex-col gap-6 px-4 py-10 md:px-8">
      <div className="flex flex-col gap-1">
        <p className="text-dense font-medium text-ink-muted">Fieldbook · Datafield</p>
        <h1 className="text-page font-semibold">
          {t('title', { program: d.program_code, version: d.version })}
        </h1>
        <p className="text-body text-ink-muted">
          {t('intro', {
            recipient: d.recipient,
            date: format.dateTime(new Date(d.expires_at), {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          })}
        </p>
      </div>
      <section aria-labelledby="files" className="flex flex-col gap-3">
        <h2 id="files" className="text-title font-semibold">
          {t('files')}
        </h2>
        <p className="text-dense text-ink-muted">{t('checksums')}</p>
        <div className="overflow-x-auto rounded-md border border-rule bg-surface">
          <table className="w-full text-left text-dense">
            <thead className="border-b border-rule text-ink-muted">
              <tr>
                <th className="px-3 py-2 font-medium">{t('file')}</th>
                <th className="px-3 py-2 font-medium">{t('size')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {files.map((f) => (
                <tr key={f.path}>
                  <td className="px-3 py-2">
                    <a className="text-accent underline" href={`/d/${token}/files/${f.path}`}>
                      {f.path}
                    </a>
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums">
                    {f.bytes ? format.number(f.bytes) : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
