'use client';

import jsQR from 'jsqr';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { scanSample } from '@/lib/work/actions';

/**
 * Camera scanning with jsQR, and a typed fallback that is flagged for review (spec: Fallbacks).
 * A short explanation comes before the browser's permission prompt.
 */
export function Scanner({
  expected,
  onScan,
  text,
}: {
  expected?: { id: string; code: string } | null;
  /**
   * What to do with a code instead of opening a sample (e.g. putting a machine on a run): returns an
   * error message, or null when done.
   */
  onScan?: (code: string, method: 'camera' | 'typed') => Promise<string | null>;
  /** Wording for scanning something other than a sample. */
  text?: { explain: string; typeId: string; typeHelp: string; submit: string; placeholder: string };
}) {
  const t = useTranslations('Work.scan');
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<'off' | 'starting' | 'on' | 'denied'>('off');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const busy = useRef(false);
  // Each press of "Start camera" starts one camera session. The session must not depend on the
  // camera state: turning "on" would otherwise end the session and stop the camera it just opened.
  const [session, setSession] = useState(0);

  function open(code: string, method: 'camera' | 'typed') {
    if (busy.current) return;
    busy.current = true;
    start(async () => {
      if (onScan) {
        const problem = await onScan(code, method);
        setError(problem);
        if (!problem) setTyped('');
        // A short pause so one QR code in view isn't read again and again (typed codes need none).
        window.setTimeout(() => (busy.current = false), problem || method === 'typed' ? 0 : 2000);
        return;
      }
      const r = await scanSample(code, method, expected?.id ?? null);
      if (r.ok) {
        router.push(`/samples/${r.data.sampleId}?scan=${method}`);
      } else {
        setError(r.message);
        busy.current = false;
      }
    });
  }

  // The latest open(), so a scan uses the current props without restarting the camera.
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (session === 0) return;
    let stream: MediaStream | null = null;
    let frame = 0;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tick = () => {
      if (stopped) return;
      const v = video.current;
      if (v && ctx && v.readyState >= 2 && v.videoWidth > 0) {
        const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
        canvas.width = Math.round(v.videoWidth * scale);
        canvas.height = Math.round(v.videoHeight * scale);
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const found = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
        if (found?.data) openRef.current(found.data, 'camera');
      }
      frame = window.setTimeout(tick, 250);
    };
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((s) => {
        stream = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play();
        }
        if (stopped) {
          s.getTracks().forEach((tr) => tr.stop());
          return;
        }
        setCamera('on');
        tick();
      })
      .catch(() => {
        if (!stopped) setCamera('denied');
      });
    if (!navigator.mediaDevices) setCamera('denied');
    return () => {
      stopped = true;
      window.clearTimeout(frame);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [session]);

  return (
    <div className="flex flex-col gap-6">
      {expected && (
        <p className="rounded-md border border-rule bg-surface p-3 text-body">
          {t('expecting')} <span className="font-mono font-medium">{expected.code}</span>
        </p>
      )}
      <section className="flex flex-col gap-3">
        {camera === 'off' && (
          <>
            <p className="text-body text-ink-muted">{text?.explain ?? t('explain')}</p>
            <Button
              type="button"
              onClick={() => {
                setCamera('starting');
                setSession((n) => n + 1);
              }}
            >
              {t('startCamera')}
            </Button>
          </>
        )}
        {(camera === 'starting' || camera === 'on') && (
          <div className="overflow-hidden rounded-md border border-rule bg-ink">
            <video
              ref={video}
              playsInline
              muted
              aria-label={t('viewfinder')}
              className="aspect-[4/3] w-full object-cover"
            />
          </div>
        )}
        {camera === 'on' && <p className="text-dense text-ink-muted">{t('pointAtLabel')}</p>}
        {camera === 'denied' && (
          <p role="status" className="text-body text-warn">
            {t('cameraBlocked')}
          </p>
        )}
      </section>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim()) open(typed.trim(), 'typed');
        }}
      >
        <Field
          label={text?.typeId ?? t('typeId')}
          help={text?.typeHelp ?? t('typeHelp')}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value.toUpperCase());
            setError(null);
          }}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder={text?.placeholder ?? 'FB-000-R001-S01'}
        />
        <Button type="submit" variant="secondary" disabled={pending || !typed.trim()}>
          {pending ? t('opening') : (text?.submit ?? t('openSample'))}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-body text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
