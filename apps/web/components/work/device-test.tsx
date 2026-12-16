'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { measurePhoto, photoProblems, type PhotoProblem } from '@fieldbook/domain';
import { Button } from '@/components/ui/button';
import { recordDeviceTest } from '@/lib/manufacturers/actions';

/**
 * The device and connectivity test (spec: Manufacturer qualification, "test capture and upload from
 * the actual work areas"). Run on the phone where the work happens: it opens the back camera and
 * checks a picture's quality, measures the round trip to Tenkara, times a 1 MB upload, and records
 * the result for the company. A test passes at 1 Mbit/s or more: a typical 3 MB photo then sends in
 * under 30 seconds.
 */
export const MIN_KBPS = 1000;
const TEST_BYTES = 1024 * 1024;

type Result = {
  cameraOk: boolean;
  problems: PhotoProblem[];
  photoQuality: Record<string, number>;
  latencyMs: number | null;
  uploadKbps: number | null;
  uploadOk: boolean;
};

async function cameraCheck(): Promise<Pick<Result, 'cameraOk' | 'problems' | 'photoQuality'>> {
  if (!navigator.mediaDevices?.getUserMedia)
    return { cameraOk: false, problems: [], photoQuality: {} };
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 4096 }, height: { ideal: 3072 } },
      audio: false,
    });
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.srcObject = stream;
    await Promise.race([
      new Promise<void>((resolve) => {
        v.onplaying = () => resolve();
        void v.play();
      }),
      new Promise<void>((_, reject) =>
        setTimeout(() => reject(new Error('camera timeout')), 10_000),
      ),
    ]);
    // Let exposure settle for a moment, as a person would before taking the photo.
    await new Promise((r) => setTimeout(r, 800));
    const scale = Math.min(1, 512 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(v.videoWidth * scale));
    c.height = Math.max(1, Math.round(v.videoHeight * scale));
    const ctx = c.getContext('2d');
    if (!ctx || v.videoWidth === 0) return { cameraOk: false, problems: [], photoQuality: {} };
    ctx.drawImage(v, 0, 0, c.width, c.height);
    const q = measurePhoto(
      ctx.getImageData(0, 0, c.width, c.height).data,
      c.width,
      c.height,
      Math.max(v.videoWidth, v.videoHeight),
    );
    return { cameraOk: true, problems: photoProblems(q), photoQuality: { ...q } };
  } catch {
    return { cameraOk: false, problems: [], photoQuality: {} };
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
  }
}

async function connectionCheck(): Promise<Pick<Result, 'latencyMs' | 'uploadKbps' | 'uploadOk'>> {
  try {
    const pings: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const r = await fetch('/company/device-test', { cache: 'no-store' });
      if (!r.ok) throw new Error('ping failed');
      pings.push(performance.now() - t0);
    }
    const latencyMs = Math.round([...pings].sort((a, b) => a - b)[1] ?? 0);
    const data = new Uint8Array(TEST_BYTES);
    for (let o = 0; o < data.length; o += 65_536)
      crypto.getRandomValues(data.subarray(o, Math.min(data.length, o + 65_536)));
    const t0 = performance.now();
    const r = await fetch('/company/device-test', {
      method: 'POST',
      body: data,
      headers: { 'content-type': 'application/octet-stream' },
    });
    const ms = Math.max(1, performance.now() - t0);
    const got = r.ok ? ((await r.json()) as { bytes: number }).bytes : 0;
    if (got !== TEST_BYTES) return { latencyMs, uploadKbps: null, uploadOk: false };
    const uploadKbps = Math.round((TEST_BYTES * 8) / ms);
    return { latencyMs, uploadKbps, uploadOk: uploadKbps >= MIN_KBPS };
  } catch {
    return { latencyMs: null, uploadKbps: null, uploadOk: false };
  }
}

export function DeviceTest({ organizationId }: { organizationId: string }) {
  const t = useTranslations('Company.deviceTest');
  const tp = useTranslations('Work.camera.problem');
  const router = useRouter();
  const [area, setArea] = useState<'production' | 'storage' | 'other'>('production');
  const [areaLabel, setAreaLabel] = useState('');
  const [step, setStep] = useState<'idle' | 'camera' | 'upload' | 'saving' | 'done'>('idle');
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (area === 'other' && !areaLabel.trim()) {
      setError(t('nameArea'));
      return;
    }
    setError(null);
    setResult(null);
    setStep('camera');
    const camera = await cameraCheck();
    setStep('upload');
    const connection = await connectionCheck();
    const r = { ...camera, ...connection };
    setResult(r);
    setStep('saving');
    const saved = await recordDeviceTest({
      organizationId,
      area,
      areaLabel,
      device: navigator.userAgent.slice(0, 200),
      cameraOk: r.cameraOk,
      photoQuality: r.photoQuality,
      uploadOk: r.uploadOk,
      uploadKbps: r.uploadKbps,
      latencyMs: r.latencyMs,
    });
    if (!saved.ok) setError(saved.message);
    setStep('done');
    router.refresh();
  }

  const busy = step === 'camera' || step === 'upload' || step === 'saving';
  return (
    <div className="flex flex-col gap-3 rounded-md border border-rule bg-surface p-4">
      <h3 className="text-body font-semibold">{t('title')}</h3>
      <p className="text-dense text-ink-muted">{t('help')}</p>
      <fieldset className="flex flex-col gap-2" disabled={busy}>
        <legend className="text-dense font-medium text-ink">{t('where')}</legend>
        {(['production', 'storage', 'other'] as const).map((a) => (
          <label key={a} className="flex min-h-11 items-center gap-2 text-body">
            <input
              type="radio"
              name="device-test-area"
              value={a}
              checked={area === a}
              onChange={() => setArea(a)}
              className="size-5 accent-accent"
            />
            {t(`area.${a}`)}
          </label>
        ))}
        {area === 'other' && (
          <label className="flex flex-col gap-1 text-dense font-medium text-ink">
            {t('areaLabel')}
            <input
              value={areaLabel}
              onChange={(e) => setAreaLabel(e.target.value)}
              maxLength={120}
              className="h-12 rounded-sm border border-rule-strong bg-surface px-3 text-body lg:h-11"
            />
          </label>
        )}
      </fieldset>
      <Button type="button" onClick={() => void run()} disabled={busy}>
        {busy ? t(`step.${step}`) : t('run')}
      </Button>
      <div role="status" aria-live="polite" className="flex flex-col gap-1 text-dense">
        {result && (
          <>
            <p className={result.cameraOk ? 'text-ok' : 'text-warn'}>
              {result.cameraOk ? t('cameraOk') : t('cameraNo')}
              {result.cameraOk && result.problems.length > 0
                ? ` ${result.problems.map((p) => tp(p)).join(' ')}`
                : ''}
            </p>
            <p className={result.uploadOk ? 'text-ok' : 'text-warn'}>
              {result.uploadKbps === null
                ? t('uploadFailed')
                : t(result.uploadOk ? 'uploadOk' : 'uploadSlow', {
                    mbps: (result.uploadKbps / 1000).toFixed(1),
                    min: (MIN_KBPS / 1000).toFixed(0),
                  })}
            </p>
            {result.latencyMs !== null && (
              <p className="text-ink-muted">{t('latency', { ms: result.latencyMs })}</p>
            )}
            {step === 'done' && !error && <p className="text-ink-muted">{t('saved')}</p>}
          </>
        )}
        {error && <p className="text-bad">{error}</p>}
      </div>
    </div>
  );
}
