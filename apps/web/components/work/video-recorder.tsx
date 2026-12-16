'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { sha256, type OutboxVideo } from '@/lib/work/outbox';

/** Spec: the in-app camera records video capped at 60 seconds and 720p, about 20 MB per clip. */
export const MAX_SECONDS = 60;
const BITS_PER_SECOND = 2_500_000;

/** The recorder's container, without codecs ("video/webm;codecs=vp8" → "video/webm"). */
export function containerOf(mime: string): OutboxVideo['mimeType'] | null {
  const base = mime.split(';')[0]?.trim().toLowerCase();
  return base === 'video/mp4' || base === 'video/webm' || base === 'video/quicktime' ? base : null;
}

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  return (
    ['video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) =>
      MediaRecorder.isTypeSupported(m),
    ) ?? ''
  );
}

/**
 * Record one short clip with the back camera (no sound): start, stop (or it stops itself at 60 s),
 * watch it back, keep or record again. The clip goes to the device's outbox with the observation.
 */
export function VideoRecorder({ onVideo }: { onVideo: (v: OutboxVideo | null) => void }) {
  const t = useTranslations('Work.video');
  const live = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<
    'off' | 'starting' | 'ready' | 'recording' | 'done' | 'blocked'
  >('off');
  const [seconds, setSeconds] = useState(0);
  const [clip, setClip] = useState<{ url: string; video: OutboxVideo } | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const [session] = useState(() => crypto.randomUUID());

  const stopStream = () => {
    stream.current?.getTracks().forEach((tr) => tr.stop());
    stream.current = null;
  };
  useEffect(() => stopStream, []);
  useEffect(
    () => () => {
      if (clip) URL.revokeObjectURL(clip.url);
    },
    [clip],
  );

  async function start() {
    setState('starting');
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      stream.current = s;
      const v = live.current;
      if (v) {
        v.srcObject = s;
        await v.play().catch(() => undefined);
      }
      setState('ready');
    } catch {
      setState('blocked');
    }
  }

  function record() {
    const s = stream.current;
    const mime = pickMime();
    if (!s || !mime) return setState('blocked');
    const chunks: Blob[] = [];
    const r = new MediaRecorder(s, { mimeType: mime, videoBitsPerSecond: BITS_PER_SECOND });
    const startedAt = performance.now();
    const capturedAt = new Date().toISOString();
    const settings = s.getVideoTracks()[0]?.getSettings();
    r.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    r.onstop = async () => {
      const type = containerOf(r.mimeType || mime) ?? 'video/webm';
      const blob = new Blob(chunks, { type });
      const video: OutboxVideo = {
        requestId: crypto.randomUUID(),
        blob,
        mimeType: type,
        sha256: await sha256(blob),
        width: settings?.width ?? null,
        height: settings?.height ?? null,
        durationS: Math.round(((performance.now() - startedAt) / 1000) * 10) / 10,
        capturedAt,
        captureSessionId: session,
        device: navigator.userAgent.slice(0, 200),
      };
      stopStream();
      setClip({ url: URL.createObjectURL(blob), video });
      setState('done');
      onVideo(video);
    };
    recorder.current = r;
    r.start(1000);
    setSeconds(0);
    setState('recording');
  }

  useEffect(() => {
    if (state !== 'recording') return;
    const timer = window.setInterval(() => {
      setSeconds((n) => {
        if (n + 1 >= MAX_SECONDS) recorder.current?.stop();
        return n + 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [state]);

  function again() {
    setClip(null);
    onVideo(null);
    void start();
  }

  return (
    <div className="flex flex-col gap-3">
      {(state === 'starting' || state === 'ready' || state === 'recording') && (
        <div className="overflow-hidden rounded-md border border-rule bg-ink">
          <video
            ref={live}
            playsInline
            muted
            aria-label={t('viewfinder')}
            className="aspect-video w-full object-cover"
          />
        </div>
      )}
      {state === 'off' && (
        <Button type="button" variant="secondary" onClick={() => void start()}>
          {t('start')}
        </Button>
      )}
      {state === 'ready' && (
        <Button type="button" onClick={record}>
          {t('record')}
        </Button>
      )}
      {state === 'recording' && (
        <div className="flex flex-wrap items-center gap-3">
          <span role="status" className="text-body font-medium tabular-nums text-bad">
            {t('recording', { seconds, max: MAX_SECONDS })}
          </span>
          <Button type="button" onClick={() => recorder.current?.stop()}>
            {t('stop')}
          </Button>
        </div>
      )}
      {state === 'done' && clip && (
        <div className="flex flex-col gap-2">
          <video
            src={clip.url}
            controls
            playsInline
            aria-label={t('playback')}
            className="aspect-video w-full rounded-md border border-rule bg-ink"
          />
          <p className="text-dense text-ink-muted tabular-nums">
            {t('kept', {
              seconds: clip.video.durationS,
              size: (clip.video.blob.size / 1_000_000).toFixed(1),
            })}
          </p>
          <Button type="button" variant="tertiary" onClick={again}>
            {t('again')}
          </Button>
        </div>
      )}
      {state === 'blocked' && (
        <p role="status" className="text-body text-warn">
          {t('blocked')}
        </p>
      )}
    </div>
  );
}
