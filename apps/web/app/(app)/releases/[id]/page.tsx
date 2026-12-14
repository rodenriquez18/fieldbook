import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { SyntheticMarker } from '@/components/ui/synthetic-marker';
import { PublishRelease } from './publish';
import { ReleaseGovernance } from './governance';
import { requireActiveUser } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { canDesign, datafieldRoles } from '@/lib/work/staff';

interface ManifestFile {
  path: string;
  bytes: number;
  sha256: string;
}

/** A dataset release: what's in it and why, its manifest and checksums (spec: Dataset Studio). */
export default async function ReleasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser();
  const t = await getTranslations('Work.release');
  const s = await getTranslations('Status');
  const format = await getFormatter();
  const supabase = await createClient();
  const { data: release } = await supabase
    .from('dataset_releases')
    .select(
      'id, version, status, release_kind, generator_version, manifest, manifest_sha256, built_at, released_at, programs ( code, name ), release_items ( included, reason, outcome, quality_status, runs ( code ) )',
    )
    .eq('id', id)
    .maybeSingle();
  if (!release) notFound();
  const files = ((release.manifest as { files?: ManifestFile[] } | null)?.files ??
    []) as ManifestFile[];
  const synthetic = release.release_kind === 'synthetic_demo';
  const items = [...release.release_items].sort((a, b) =>
    (a.runs?.code ?? '').localeCompare(b.runs?.code ?? ''),
  );
  return (
    <>
      <PageHeader
        title={t('title', { program: release.programs?.code ?? '', version: release.version })}
        actions={synthetic ? <SyntheticMarker label={s('synthetic')} /> : undefined}
      />
      <div className="flex max-w-[1200px] flex-col gap-8 px-4 py-6 md:px-8">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div>
            <dt className="text-dense text-ink-muted">{t('status')}</dt>
            <dd>
              <Badge
                tone={release.status === 'built' || release.status === 'released' ? 'ok' : 'info'}
              >
                {t(`statuses.${release.status}`)}
              </Badge>
            </dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('kind')}</dt>
            <dd className="text-body">{t(`kinds.${release.release_kind}`)}</dd>
          </div>
          <div>
            <dt className="text-dense text-ink-muted">{t('generator')}</dt>
            <dd className="font-mono text-dense">{release.generator_version}</dd>
          </div>
          {release.built_at && (
            <div>
              <dt className="text-dense text-ink-muted">{t('builtAt')}</dt>
              <dd className="text-body">
                {format.dateTime(new Date(release.built_at), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </dd>
            </div>
          )}
        </dl>
        {release.status === 'building' && (
          <p role="status" className="text-body text-ink-muted">
            {t('building')}
          </p>
        )}

        <section className="flex flex-col gap-3">
          <h2 className="text-title font-semibold">{t('runs')}</h2>
          <ul className="divide-y divide-rule rounded-md border border-rule bg-surface">
            {items.map((i) => (
              <li
                key={i.runs?.code}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-body"
              >
                <span>
                  {i.runs?.code} · {i.reason}
                </span>
                <span className="flex gap-1">
                  {i.outcome && <Badge tone="info">{s(`outcome.${i.outcome}`)}</Badge>}
                  <Badge tone={i.included ? 'ok' : 'neutral'}>
                    {i.included ? t('included') : t('excluded')}
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        </section>

        {files.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-title font-semibold">{t('files')}</h2>
            <p className="text-dense text-ink-muted">
              {t('manifestSha')}{' '}
              <span className="font-mono break-all">{release.manifest_sha256}</span>
            </p>
            <div className="overflow-x-auto rounded-md border border-rule bg-surface">
              <table className="w-full text-left text-dense">
                <thead className="border-b border-rule text-ink-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t('file')}</th>
                    <th className="px-3 py-2 font-medium">{t('size')}</th>
                    <th className="px-3 py-2 font-medium">SHA-256</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {[
                    ...files,
                    { path: 'manifest.json', bytes: 0, sha256: release.manifest_sha256 ?? '' },
                  ].map((f) => (
                    <tr key={f.path}>
                      <td className="px-3 py-2">
                        <a
                          className="text-accent underline"
                          href={`/releases/${release.id}/files/${f.path}`}
                        >
                          {f.path}
                        </a>
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums">
                        {f.bytes ? format.number(f.bytes) : ''}
                      </td>
                      <td className="px-3 py-2 font-mono break-all">{f.sha256.slice(0, 16)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <ReleaseGovernance
          releaseId={release.id}
          canDesign={canDesign(datafieldRoles(user))}
          isExpert={user.memberships.some((m) => m.roles.includes('expert_reviewer'))}
          isAdmin={datafieldRoles(user).includes('admin')}
        />
        {release.status === 'built' && canDesign(datafieldRoles(user)) && (
          <PublishRelease releaseId={release.id} />
        )}
      </div>
    </>
  );
}
