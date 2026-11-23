import { uploadMediaFile } from '@/app/cms/media/actions';
import { validateImageFile } from '@/lib/upload-limits';
import type { Media } from '@/lib/supabase/database.types';

export type UploadResult = { row: Media; error?: undefined } | { row?: undefined; error: string };

/**
 * Validate and upload one image to the media library (client-side helper).
 * Always resolves; failures come back as `{ error }`.
 */
export async function uploadImage(file: File): Promise<UploadResult> {
  const validationError = validateImageFile(file);
  if (validationError) return { error: validationError };

  try {
    const fd = new FormData();
    fd.set('file', file);
    const res = await uploadMediaFile(fd);
    if (res.row) return { row: res.row };
    return { error: res.error ?? 'Upload failed.' };
  } catch {
    return {
      error: 'Upload failed — network error or session expired. Refresh the page and try again.',
    };
  }
}
