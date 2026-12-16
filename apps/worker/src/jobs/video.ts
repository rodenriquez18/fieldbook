import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import type { Derivative } from './evidence.js';

/**
 * Video derivatives (spec: Evidence capture; Storage and retention), made with ffmpeg:
 * - scrubbed: the video stream only, re-packed without copying it again (no quality loss), with every
 *   metadata tag, chapter, subtitle and audio track removed; this is the copy datasets ship;
 * - frame_1..3: stills at 1/6, 1/2 and 5/6 of the clip, at most 2,000 px, for Claude's check and
 *   reviewers. The original is never modified.
 * FFMPEG_PATH and FFPROBE_PATH override the binaries (the worker image installs them with apt).
 */

const run = promisify(execFile);
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

export const VIDEO_CONTAINERS: Record<string, { ext: string; mime: string; args: string[] }> = {
  'video/webm': { ext: 'webm', mime: 'video/webm', args: ['-f', 'webm'] },
  'video/mp4': { ext: 'mp4', mime: 'video/mp4', args: ['-f', 'mp4', '-movflags', '+faststart'] },
  'video/quicktime': {
    ext: 'mp4',
    mime: 'video/mp4',
    args: ['-f', 'mp4', '-movflags', '+faststart'],
  },
};

export interface VideoInfo {
  readonly duration_s: number;
  readonly width: number;
  readonly height: number;
  readonly codec: string;
}

export interface VideoFile {
  readonly derivative: Derivative;
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

function binaries(env: NodeJS.ProcessEnv) {
  return { ffmpeg: env.FFMPEG_PATH || 'ffmpeg', ffprobe: env.FFPROBE_PATH || 'ffprobe' };
}

/** Duration, size and codec of the first video stream. */
export async function probeVideo(path: string, env: NodeJS.ProcessEnv = process.env) {
  const { stdout } = await run(binaries(env).ffprobe, [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height,codec_name:format=duration',
    '-of',
    'json',
    path,
  ]);
  const j = JSON.parse(stdout) as {
    streams?: { width?: number; height?: number; codec_name?: string }[];
    format?: { duration?: string };
  };
  const s = j.streams?.[0];
  if (!s) throw new Error('no video stream in the file');
  return {
    duration_s: Math.round(Number(j.format?.duration ?? 0) * 100) / 100,
    width: s.width ?? 0,
    height: s.height ?? 0,
    codec: s.codec_name ?? '',
  } satisfies VideoInfo;
}

/** Every tag ffprobe can see, for tests and checks: container, stream and chapter metadata. */
export async function videoTags(path: string, env: NodeJS.ProcessEnv = process.env) {
  const { stdout } = await run(binaries(env).ffprobe, [
    '-v',
    'error',
    '-show_entries',
    'format_tags:stream_tags:stream=codec_type',
    '-show_chapters',
    '-of',
    'json',
    path,
  ]);
  return JSON.parse(stdout) as {
    format?: { tags?: Record<string, string> };
    streams?: { codec_type?: string; tags?: Record<string, string> }[];
    chapters?: unknown[];
  };
}

export async function processVideo(
  evidenceId: string,
  original: Uint8Array,
  mimeType: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ quality: VideoInfo; files: VideoFile[] }> {
  const container = VIDEO_CONTAINERS[mimeType.split(';')[0]?.trim() ?? ''];
  if (!container) throw new Error(`unsupported video type ${mimeType}`);
  const { ffmpeg } = binaries(env);
  const dir = await mkdtemp(join(tmpdir(), 'fieldbook-video-'));
  try {
    const input = join(dir, 'original');
    const scrubbedPath = join(dir, `scrubbed.${container.ext}`);
    await writeFile(input, original);
    await run(ffmpeg, [
      '-v',
      'error',
      '-y',
      '-i',
      input,
      '-map',
      '0:v:0',
      '-map_metadata',
      '-1',
      '-map_metadata:s:v',
      '-1',
      '-map_chapters',
      '-1',
      '-c',
      'copy',
      '-fflags',
      '+bitexact',
      '-flags:v',
      '+bitexact',
      ...container.args,
      scrubbedPath,
    ]);
    const quality = await probeVideo(scrubbedPath, env);
    const scrubbed = new Uint8Array(await readFile(scrubbedPath));
    const files: VideoFile[] = [
      {
        contentType: container.mime,
        bytes: scrubbed,
        derivative: {
          kind: 'scrubbed',
          storage_path: `${evidenceId}/scrubbed.${container.ext}`,
          width: quality.width,
          height: quality.height,
          byte_size: scrubbed.byteLength,
          sha256: sha256(scrubbed),
        },
      },
    ];
    const at = [1 / 6, 1 / 2, 5 / 6].map((f) => Math.max(0, quality.duration_s * f));
    for (const [i, seconds] of at.entries()) {
      const png = join(dir, `frame_${i + 1}.png`);
      await run(ffmpeg, [
        '-v',
        'error',
        '-y',
        '-ss',
        seconds.toFixed(3),
        '-i',
        scrubbedPath,
        '-frames:v',
        '1',
        png,
      ]);
      const out = await sharp(await readFile(png))
        .resize(2000, 2000, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 88 })
        .toBuffer({ resolveWithObject: true });
      const bytes = new Uint8Array(out.data);
      const kind = `frame_${i + 1}` as Derivative['kind'];
      files.push({
        contentType: 'image/jpeg',
        bytes,
        derivative: {
          kind,
          storage_path: `${evidenceId}/${kind}.jpg`,
          width: out.info.width,
          height: out.info.height,
          byte_size: bytes.byteLength,
          sha256: sha256(bytes),
        },
      });
    }
    return { quality, files };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
