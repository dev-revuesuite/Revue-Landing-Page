'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Search, Upload } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { listMedia } from '@/app/cms/media/actions';
import { uploadImage } from '@/lib/upload-image';
import type { Media } from '@/lib/supabase/database.types';

/** Modal for choosing an image already in the media library, or uploading a new one. */
export function MediaPicker({
  open,
  onOpenChange,
  onSelect,
  title = 'Choose an image',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (url: string) => void;
  title?: string;
}) {
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Media[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      const res = await listMedia(search);
      if (cancelled) return;
      setRows(res.rows);
      setError(res.error ?? null);
      setLoading(false);
    }, search ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, search]);

  const choose = (url: string) => {
    onSelect(url);
    onOpenChange(false);
  };

  const onUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    const res = await uploadImage(file);
    setUploading(false);
    if (fileRef.current) fileRef.current.value = '';
    if (res.error !== undefined) {
      setError(res.error);
      return;
    }
    choose(res.row.url);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description="Pick from the media library or upload a new image."
      size="lg"
    >
      <div className="mb-3 flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone" aria-hidden />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by filename or alt text…"
            aria-label="Search media"
            className="h-9 pl-9"
          />
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => onUpload(e.target.files?.[0])}
        />
        <Button size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {uploading ? 'Uploading…' : 'Upload'}
        </Button>
      </div>

      {error && (
        <Alert className="mb-3" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}

      {loading ? (
        <p className="flex items-center justify-center gap-2 py-16 text-sm text-stone">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading images…
        </p>
      ) : rows.length === 0 ? (
        <p className="py-16 text-center text-sm text-stone">
          {search ? 'No images match that search.' : 'The media library is empty. Upload an image to start.'}
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
          {rows.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => choose(m.url)}
              title={m.alt_text || m.filename}
              className="aspect-square overflow-hidden rounded-md border border-mist bg-journal hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={m.url}
                alt={m.alt_text || m.filename}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
