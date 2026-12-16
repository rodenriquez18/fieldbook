import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { processVideo, videoTags } from './video.js';

const run = promisify(execFile);

/**
 * Video derivatives with the real ffmpeg: a synthetic 3 s clip carrying a title, a made-up location
 * tag, a chapter and a sound track goes in; the scrubbed copy keeps only the video stream with no
 * tags, and three distinct frames come out. SYNTHETIC test data only.
 */
describe('processVideo', () => {
  let dir: string;
  const clips: Record<string, Uint8Array> = {};

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'video-test-'));
    const chapters = join(dir, 'chapters.txt');
    await writeFile(
      chapters,
      ';FFMETADATA1\ntitle=Synthetic clip\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1500\ntitle=Part one\n',
    );
    const sources = [
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=25:duration=3',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=3',
      '-i',
      chapters,
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-map_metadata',
      '2',
      '-map_chapters',
      '2',
      '-metadata',
      'location=+00.0000+000.0000/',
      '-metadata:s:v',
      'handler_name=Synthetic camera',
    ];
    const webm = join(dir, 'in.webm');
    await run('ffmpeg', [
      '-v',
      'error',
      '-y',
      ...sources,
      '-c:v',
      'libvpx',
      '-b:v',
      '500k',
      '-c:a',
      'libopus',
      webm,
    ]);
    clips['video/webm'] = new Uint8Array(await readFile(webm));
    const mp4 = join(dir, 'in.mp4');
    await run('ffmpeg', [
      '-v',
      'error',
      '-y',
      ...sources,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-c:a',
      'aac',
      mp4,
    ]);
    clips['video/mp4'] = new Uint8Array(await readFile(mp4));
  }, 60_000);

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  for (const mime of ['video/webm', 'video/mp4']) {
    it(`scrubs ${mime} and pulls three frames`, async () => {
      const original = clips[mime] as Uint8Array;
      const tagsIn = await (async () => {
        const p = join(dir, `check-in.${mime.split('/')[1]}`);
        await writeFile(p, original);
        return videoTags(p);
      })();
      // The test clip really carries what must be removed.
      expect(JSON.stringify(tagsIn)).toContain('Synthetic clip');
      expect(tagsIn.streams?.some((s) => s.codec_type === 'audio')).toBe(true);

      const { quality, files } = await processVideo('ev-1', original, `${mime};codecs=x`);
      expect(quality.width).toBe(640);
      expect(quality.height).toBe(360);
      expect(quality.duration_s).toBeGreaterThan(2.5);
      expect(quality.duration_s).toBeLessThan(3.5);
      expect(files.map((f) => f.derivative.kind)).toEqual([
        'scrubbed',
        'frame_1',
        'frame_2',
        'frame_3',
      ]);

      const scrubbed = files[0];
      if (!scrubbed) throw new Error('no scrubbed copy');
      expect(scrubbed.derivative.storage_path).toBe(`ev-1/scrubbed.${mime.split('/')[1]}`);
      expect(scrubbed.derivative.byte_size).toBe(scrubbed.bytes.byteLength);
      const p = join(dir, `check-out.${mime.split('/')[1]}`);
      await writeFile(p, scrubbed.bytes);
      const tags = await videoTags(p);
      expect(tags.streams?.map((s) => s.codec_type)).toEqual(['video']);
      expect(tags.chapters ?? []).toEqual([]);
      const text = JSON.stringify(tags);
      expect(text).not.toContain('Synthetic clip');
      expect(text).not.toContain('Synthetic camera');
      expect(text).not.toContain('location');
      // Only what the container format itself writes may remain: the muxer's bare name (no
      // version, thanks to bitexact), MP4's file-type brands and the stream duration (WebM). No device, place or time.
      // MP4 always writes these per-stream fields; ffmpeg fills them with neutral defaults.
      const genericStreamTags: Record<string, string> = {
        language: 'und',
        handler_name: 'VideoHandler',
        vendor_id: '[0][0][0][0]',
      };
      const structural = ['encoder', 'major_brand', 'minor_version', 'compatible_brands'];
      const formatTags = tags.format?.tags ?? {};
      expect(Object.keys(formatTags).filter((k) => !structural.includes(k))).toEqual([]);
      expect(formatTags.encoder ?? 'Lavf').toBe('Lavf');
      for (const st of tags.streams ?? [])
        for (const [k, v] of Object.entries(st.tags ?? {}))
          if (k !== 'DURATION') expect([k, v]).toEqual([k, genericStreamTags[k]]);
      expect(text).not.toMatch(/creation_time|Lavf\d|Lavc/);

      // Three different stills (the test pattern moves over time).
      const frames = files.slice(1);
      expect(new Set(frames.map((f) => f.derivative.sha256)).size).toBe(3);
      for (const f of frames) {
        const meta = await sharp(f.bytes).metadata();
        expect(meta.format).toBe('jpeg');
        expect(meta.width).toBe(640);
        expect(f.derivative.storage_path).toBe(`ev-1/${f.derivative.kind}.jpg`);
      }
    }, 60_000);
  }

  it('refuses a type it does not know', async () => {
    await expect(processVideo('ev-2', new Uint8Array([1]), 'video/x-msvideo')).rejects.toThrow(
      /unsupported video type/,
    );
  });
});
