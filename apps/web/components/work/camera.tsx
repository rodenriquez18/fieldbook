'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { labelProblem, measurePhoto, photoProblems, type PhotoProblem } from '@fieldbook/domain';
import { Button } from '@/components/ui/button';
import { readLabel } from '@/lib/work/label-reader';
import { sha256, type OutboxPhoto } from '@/lib/work/outbox';

/**
 * In-app camera (spec: Evidence capture > Camera): back camera, live preview, capture at the best
 * resolution the device gives. The quality check runs live on the viewfinder (about twice a second:
 * light, focus and the sample's QR label) and again after capture, with a plain tip; a failing
 * photo can be kept only with a reason (flagged). If the camera is blocked, the phone's own camera opens
 * through a file picker, and that photo is flagged too (QA-023).
 */
/** The phone's position, or null if it is refused, unavailable or slow (never blocks the photo). */
function position(): Promise<NonNullable<OutboxPhoto['location']> | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          latitude: p.coords.latitude,
          longitude: p.coords.longitude,
          accuracy: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : null,
        }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}

export function Camera({
  onPhoto,
  protocol,
  withLocation = false,
  expectedLabel = null,
  labelRequired = false,
}: {
  onPhoto: (p: OutboxPhoto | null) => void;
  protocol: string;
  /** The program requires photo location and the company consented (spec: Evidence capture). */
  withLocation?: boolean;
  /** The sample this photo is of: its QR label is looked for in the frame. */
  expectedLabel?: string | null;
  /** The check-in requires the label in the photo (spec: Quality check, "Label visible"). */
  labelRequired?: boolean;
}) {
  const t = useTranslations('Work.camera');
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'off' | 'starting' | 'live' | 'blocked'>('off');
  const [photo, setPhoto] = useState<
    (OutboxPhoto & { url: string; problems: PhotoProblem[] }) | null
  >(null);
  const [reason, setReason] = useState('');
  const [session] = useState(() => crypto.randomUUID());
  // What the live check sees in the viewfinder right now.
  const [live, setLive] = useState<{ problems: PhotoProblem[]; label: string | null } | null>(null);

  const stream = useRef<MediaStream | null>(null);
  const stop = () => {
    stream.current?.getTracks().forEach((tr) => tr.stop());
    stream.current = null;
  };

  useEffect(() => {
    if (state !== 'starting') return;
    if (!navigator.mediaDevices) {
      setState('blocked');
      return;
    }
    stop();
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 4096 }, height: { ideal: 3072 } },
        audio: false,
      })
      .then((s) => {
        stream.current = s;
        const v = video.current;
        if (!v) return;
        // "Live" only once frames arrive, so a capture never reads an empty video.
        v.onplaying = () => setState('live');
        v.srcObject = s;
        void v.play();
      })
      .catch(() => setState('blocked'));
  }, [state]);

  // Release the camera when leaving the screen.
  useEffect(() => stop, []);

  // The live check: about twice a second while the viewfinder is open.
  useEffect(() => {
    if (state !== 'live' || photo) return;
    const tick = () => {
      const v = video.current;
      if (!v || v.videoWidth === 0) return;
      const c = document.createElement('canvas');
      const scale = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.max(1, Math.round(v.videoWidth * scale));
      c.height = Math.max(1, Math.round(v.videoHeight * scale));
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const q = measurePhoto(
        ctx.getImageData(0, 0, c.width, c.height).data,
        c.width,
        c.height,
        Math.max(v.videoWidth, v.videoHeight),
      );
      const label = expectedLabel !== null ? readLabel(c, c.width, c.height, 960) : null;
      const lp = expectedLabel !== null ? labelProblem(label, expectedLabel, labelRequired) : null;
      setLive({ problems: [...photoProblems(q), ...(lp ? [lp] : [])], label });
    };
    const timer = window.setInterval(tick, 600);
    return () => {
      window.clearInterval(timer);
      setLive(null);
    };
  }, [state, photo, expectedLabel, labelRequired]);

  /** The label read in a captured or picked photo, and whether it is a problem. */
  function checkLabel(source: CanvasImageSource, width: number, height: number) {
    if (expectedLabel === null) return { label: null, problem: null };
    const label = readLabel(source, width, height, 1600);
    return { label, problem: labelProblem(label, expectedLabel, labelRequired) };
  }

  async function analyse(source: CanvasImageSource, width: number, height: number) {
    const scale = Math.min(1, 512 / Math.max(width, height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(width * scale));
    c.height = Math.max(1, Math.round(height * scale));
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, c.width, c.height);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    return measurePhoto(data.data, c.width, c.height, Math.max(width, height));
  }

  async function keep(
    blob: Blob,
    mime: OutboxPhoto['mimeType'],
    method: OutboxPhoto['captureMethod'],
    width: number | null,
    height: number | null,
    quality: Record<string, number | string>,
    problems: PhotoProblem[],
  ) {
    const next = {
      requestId: crypto.randomUUID(),
      blob,
      mimeType: mime,
      sha256: await sha256(blob),
      width,
      height,
      captureMethod: method,
      quality,
      overrideReason: null,
      capturedAt: new Date().toISOString(),
      captureSessionId: session,
      device: navigator.userAgent.slice(0, 200),
      location: withLocation ? await position() : null,
      url: URL.createObjectURL(blob),
      problems,
    };
    setPhoto(next);
    setReason('');
    onPhoto(problems.length === 0 ? next : null);
  }

  async function capture() {
    const v = video.current;
    if (!v || v.videoWidth === 0) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')?.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92));
    if (!blob) return;
    stop();
    const q = await analyse(c, c.width, c.height);
    const l = checkLabel(c, c.width, c.height);
    const quality: Record<string, number | string> = {
      ...(q ?? {}),
      ...(l.label ? { label_code: l.label } : {}),
    };
    const problems = [...(q ? photoProblems(q) : []), ...(l.problem ? [l.problem] : [])];
    await keep(blob, 'image/jpeg', 'in_app', c.width, c.height, quality, problems);
  }

  async function picked(file: File) {
    const mime = (
      ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(file.type)
        ? file.type
        : 'image/jpeg'
    ) as OutboxPhoto['mimeType'];
    let quality: Record<string, number | string> = {};
    let problems: PhotoProblem[] = [];
    let w: number | null = null;
    let h: number | null = null;
    try {
      const bmp = await createImageBitmap(file);
      w = bmp.width;
      h = bmp.height;
      const q = await analyse(bmp, bmp.width, bmp.height);
      if (q) {
        quality = { ...q };
        problems = photoProblems(q);
      }
      const l = checkLabel(bmp, bmp.width, bmp.height);
      if (l.label) quality = { ...quality, label_code: l.label };
      if (l.problem) problems = [...problems, l.problem];
    } catch {
      // Formats the browser can't decode (e.g. HEIC) are measured by the worker instead.
    }
    await keep(file, mime, 'file_picker', w, h, quality, problems);
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="rounded-sm bg-surface-sunken px-3 py-2 text-dense text-ink-muted">{protocol}</p>
      {withLocation && <p className="text-dense text-ink-muted">{t('locationNotice')}</p>}
      {state === 'off' && !photo && (
        <>
          <p className="text-dense text-ink-muted">{t('explain')}</p>
          <Button type="button" variant="secondary" onClick={() => setState('starting')}>
            {t('open')}
          </Button>
        </>
      )}
      {(state === 'starting' || state === 'live') && !photo && (
        <>
          <div className="overflow-hidden rounded-md border border-rule bg-ink">
            <video
              ref={video}
              playsInline
              muted
              aria-label={t('viewfinder')}
              className="aspect-[4/3] w-full object-cover"
            />
          </div>
          <p
            role="status"
            aria-live="polite"
            data-testid="live-check"
            className={
              live && live.problems.length > 0
                ? 'text-dense text-warn'
                : live
                  ? 'text-dense text-ok'
                  : 'text-dense text-ink-muted'
            }
          >
            {!live
              ? t('live.checking')
              : live.problems.length > 0
                ? live.problems.map((p) => t(`problem.${p}`)).join(' ')
                : live.label
                  ? t('live.goodWithLabel', { label: live.label })
                  : t('live.good')}
          </p>
          <Button type="button" onClick={() => void capture()} disabled={state !== 'live'}>
            {t('take')}
          </Button>
        </>
      )}
      {(state === 'blocked' || state === 'off') && !photo && (
        <label className="flex flex-col gap-2 text-dense text-ink-muted">
          {state === 'blocked' ? t('blocked') : t('orPick')}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="min-h-12 text-body file:mr-3 file:min-h-12 file:rounded-sm file:border file:border-rule-strong file:bg-surface file:px-4 file:text-body"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void picked(f);
            }}
          />
        </label>
      )}
      {photo && (
        <div className="flex flex-col gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          <img
            src={photo.url}
            alt={t('preview')}
            className="max-h-80 w-full rounded-md border border-rule object-contain"
          />
          {photo.captureMethod === 'file_picker' && (
            <p className="text-dense text-warn">{t('pickedFlag')}</p>
          )}
          {photo.problems.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-md border border-warn bg-warn-tint p-3">
              <p className="text-dense text-warn">
                {photo.problems.map((p) => t(`problem.${p}`)).join(' ')}
              </p>
              <label className="flex flex-col gap-1 text-dense font-medium">
                {t('reason')}
                <textarea
                  className="min-h-20 rounded-sm border border-rule-strong bg-surface p-2 text-body"
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    onPhoto(
                      e.target.value.trim()
                        ? { ...photo, overrideReason: e.target.value.trim() }
                        : null,
                    );
                  }}
                />
              </label>
            </div>
          ) : (
            <p className="text-dense text-ok">{t('good')}</p>
          )}
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              URL.revokeObjectURL(photo.url);
              setPhoto(null);
              onPhoto(null);
              setState(state === 'blocked' ? 'blocked' : 'starting');
            }}
          >
            {t('retake')}
          </Button>
        </div>
      )}
    </div>
  );
}
