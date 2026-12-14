import type { OutboxItem, OutboxPhoto } from './outbox';

/**
 * Photos are stored as raw bytes, not as a Blob/File: WebKit (Safari on iPhone, in Private Browsing
 * and some other cases) refuses Blobs in IndexedDB ("Error preparing Blob/File data to be stored
 * in object store"), which would lose the photo before it is saved. Bytes work everywhere; the Blob
 * is rebuilt when read.
 */
export type StoredPhoto = Omit<OutboxPhoto, 'blob'> & { bytes: ArrayBuffer; type: string };
export type StoredItem = Omit<OutboxItem, 'photo'> & { photo: StoredPhoto | null };

export async function toStored(item: OutboxItem): Promise<StoredItem> {
  if (!item.photo) return { ...item, photo: null };
  const { blob, ...rest } = item.photo;
  return { ...item, photo: { ...rest, bytes: await blob.arrayBuffer(), type: blob.type } };
}

export function fromStored(stored: StoredItem): OutboxItem {
  if (!stored.photo) return { ...stored, photo: null };
  const { bytes, type, ...rest } = stored.photo;
  return { ...stored, photo: { ...rest, blob: new Blob([bytes], { type }) } };
}
