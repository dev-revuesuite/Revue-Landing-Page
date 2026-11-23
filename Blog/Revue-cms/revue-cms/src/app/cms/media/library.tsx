"use client";

import { useState, useTransition, useRef, useMemo } from "react";
import { Upload, X, Trash2, Copy, Check, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Panel } from "@/components/cms/page";
import { updateMediaAlt, deleteMedia } from "./actions";
import { uploadImage } from "@/lib/upload-image";
import { MAX_UPLOAD_LABEL } from "@/lib/upload-limits";
import type { Media } from "@/lib/supabase/database.types";

export function MediaLibrary({ initialMedia }: { initialMedia: Media[] }) {
  const [media, setMedia] = useState<Media[]>(initialMedia);
  const [selected, setSelected] = useState<Media | null>(null);
  const [search, setSearch] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [altSaved, setAltSaved] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [isPending, startTransition] = useTransition();

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return media;
    return media.filter(
      (m) => m.filename.toLowerCase().includes(term) || (m.alt_text ?? "").toLowerCase().includes(term),
    );
  }, [media, search]);

  async function handleUpload(files: FileList | File[] | null) {
    const list = files ? Array.from(files) : [];
    if (list.length === 0) return;
    setUploading(true);
    setError(null);
    const added: Media[] = [];
    const errors: string[] = [];

    for (const file of list) {
      const res = await uploadImage(file);
      if (res.error !== undefined) errors.push(`${file.name}: ${res.error}`);
      else added.push(res.row);
    }

    if (errors.length) setError(errors.join(" · "));
    if (added.length) setMedia((prev) => [...added, ...prev]);
    setUploading(false);
    if (fileInput.current) fileInput.current.value = "";
  }

  function handleAltSave(id: string, alt: string) {
    const current = media.find((m) => m.id === id);
    if (!current || (current.alt_text ?? "") === alt) return;
    setAltSaved(false);
    startTransition(async () => {
      const res = await updateMediaAlt(id, alt);
      if (res.error) {
        setError(`Alt text was not saved: ${res.error}`);
        return;
      }
      setMedia((prev) => prev.map((m) => (m.id === id ? { ...m, alt_text: alt } : m)));
      setSelected((prev) => (prev?.id === id ? { ...prev, alt_text: alt } : prev));
      setAltSaved(true);
    });
  }

  function handleDelete() {
    if (!selected) return;
    const id = selected.id;
    startTransition(async () => {
      const res = await deleteMedia(id);
      setConfirmDelete(false);
      if (res.error) {
        setError(res.error);
        return;
      }
      setMedia((prev) => prev.filter((m) => m.id !== id));
      setSelected(null);
    });
  }

  function copyUrl(url: string) {
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleUpload(e.dataTransfer.files);
        }}
        className={cn("rounded-[10px]", dragging && "outline-dashed outline-2 outline-offset-4 outline-brand")}
      >
        {error && (
          <Alert className="mb-4" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        )}

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone" aria-hidden />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${media.length} images…`}
              aria-label="Search images"
              className="h-9 bg-paper pl-9"
            />
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => handleUpload(e.target.files)}
          />
          <Button size="sm" onClick={() => fileInput.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {uploading ? "Uploading…" : "Upload images"}
          </Button>
        </div>

        {media.length === 0 ? (
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            className="w-full rounded-lg border border-dashed border-mist bg-paper py-20 text-center transition-colors hover:border-brand/40 hover:bg-brand/5"
          >
            <Upload className="mx-auto mb-2 h-8 w-8 text-stone" aria-hidden />
            <p className="text-sm font-medium text-ink">Drop images here or click to upload</p>
            <p className="mt-1 text-xs text-stone">PNG, JPG, WebP or GIF, up to {MAX_UPLOAD_LABEL} each</p>
          </button>
        ) : visible.length === 0 ? (
          <p className="rounded-lg border border-mist bg-paper py-16 text-center text-sm text-stone">
            No images match “{search}”.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {visible.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => { setSelected(m); setAltSaved(false); }}
                aria-label={`Select ${m.alt_text || m.filename}`}
                aria-pressed={selected?.id === m.id}
                className={cn(
                  "relative aspect-square overflow-hidden rounded-md border bg-paper",
                  selected?.id === m.id ? "border-brand ring-2 ring-brand/20" : "border-mist hover:border-brand/40",
                )}
              >
                {m.mime_type?.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={m.url}
                    alt={m.alt_text ?? ""}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-xs text-stone">
                    {m.mime_type ?? "file"}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
        {media.length > 0 && (
          <p className="mt-3 text-xs text-stone">
            Tip: drag images onto this area to upload. Up to {MAX_UPLOAD_LABEL} each.
          </p>
        )}
      </div>

      <aside className="lg:sticky lg:top-6 lg:self-start">
        {selected ? (
          <Panel className="overflow-hidden">
            <div className="relative aspect-video bg-journal">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={selected.url}
                alt={selected.alt_text ?? ""}
                className="h-full w-full object-contain"
              />
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close details"
                className="absolute right-2 top-2 rounded-full bg-ink/80 p-1 text-white hover:bg-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-3 p-4">
              <p className="truncate text-xs font-medium text-ink" title={selected.filename}>
                {selected.filename}
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="alt-text" className="text-xs">Alt text</Label>
                <Input
                  key={selected.id}
                  id="alt-text"
                  defaultValue={selected.alt_text ?? ""}
                  placeholder="Describe this image for screen readers"
                  onBlur={(e) => handleAltSave(selected.id, e.target.value)}
                />
                <p className="text-xs text-stone">
                  {isPending ? "Saving…" : altSaved ? "Saved." : "Saves when you click away."}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="media-url" className="text-xs">URL</Label>
                <div className="flex gap-1.5">
                  <Input id="media-url" value={selected.url} readOnly className="font-mono text-xs" />
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Copy URL"
                    onClick={() => copyUrl(selected.url)}
                  >
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
              {selected.size_bytes ? (
                <p className="text-xs text-stone">
                  {(selected.size_bytes / 1024).toFixed(1)} KB · {selected.mime_type}
                </p>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                className="w-full text-destructive hover:bg-destructive/10"
                onClick={() => setConfirmDelete(true)}
                disabled={isPending}
              >
                <Trash2 className="h-4 w-4" />
                Delete image
              </Button>
            </div>
          </Panel>
        ) : (
          <div className="rounded-[10px] border border-dashed border-mist p-6 text-center text-sm text-stone">
            Select an image to see its details and edit the alt text.
          </div>
        )}
      </aside>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={(open) => { if (!open && !isPending) setConfirmDelete(false); }}
        title="Delete this image?"
        description="It is removed permanently. Posts that use it will show a broken image."
        confirmLabel="Delete"
        destructive
        pending={isPending}
        onConfirm={handleDelete}
      />
    </div>
  );
}
