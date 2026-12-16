import type { OutboxItem, OutboxPhoto, OutboxVideo } from './outbox';

/**
 * Photos and videos are stored as raw bytes, not as a Blob/File: WebKit (Safari on iPhone, in
 * Private Browsing and some other cases) refuses Blobs in IndexedDB ("Error preparing Blob/File
 * data to be stored in object store"), which would lose the media before it is saved. Bytes work
 * everywhere; the Blob is rebuilt when read.
 */
export type StoredPhoto = Omit<OutboxPhoto, 'blob'> & { bytes: ArrayBuffer; type: string };
export type StoredVideo = Omit<OutboxVideo, 'blob'> & { bytes: ArrayBuffer; type: string };
export type StoredItem = Omit<OutboxItem, 'photo' | 'video'> & {
  photo: StoredPhoto | null;
  video?: StoredVideo | null;
};

async function pack<T extends { blob: Blob }>(
  media: T,
): Promise<Omit<T, 'blob'> & { bytes: ArrayBuffer; type: string }> {
  const { blob, ...rest } = media;
  return { ...rest, bytes: await blob.arrayBuffer(), type: blob.type };
}

function unpack<T extends { bytes: ArrayBuffer; type: string }>(
  media: T,
): Omit<T, 'bytes' | 'type'> & { blob: Blob } {
  const { bytes, type, ...rest } = media;
  return { ...rest, blob: new Blob([bytes], { type }) };
}

export async function toStored(item: OutboxItem): Promise<StoredItem> {
  const { video, ...rest } = item;
  const stored: StoredItem = { ...rest, photo: item.photo ? await pack(item.photo) : null };
  if (video !== undefined) stored.video = video ? await pack(video) : null;
  return stored;
}

export function fromStored(stored: StoredItem): OutboxItem {
  const { video, ...rest } = stored;
  const item: OutboxItem = {
    ...rest,
    photo: stored.photo ? (unpack(stored.photo) as OutboxPhoto) : null,
  };
  if (video === undefined) return item;
  // Items saved before videos were stored as bytes still hold a Blob: keep it as it is.
  const v = video as StoredVideo | OutboxVideo | null;
  return {
    ...item,
    video: v === null ? null : 'bytes' in v ? (unpack(v) as OutboxVideo) : v,
  };
}
