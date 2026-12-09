"use client";

import { Download, LoaderCircle, Lock, Printer, RotateCcw } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { type CanvasFonts, createCanvas, get2d, loadCanvasFonts } from "@/lib/canvas";
import { applyFilter, getFilter } from "@/lib/strip/filters";
import { downloadCanvasPng, renderStrip, type StripDesign } from "@/lib/strip/renderStrip";
import { PrintedStrip, type PrintedStripHandle } from "./printed-strip";
import { StripControls } from "./strip-controls";

export const DEFAULT_STRIP_DESIGN: Omit<StripDesign, "dateLabel"> = {
  themeId: "cream",
  filterId: "film",
  stickerPackId: "hearts",
  caption: "different places, same moment",
  showDate: true,
};

interface StripStudioProps {
  shots: HTMLCanvasElement[];
  dateLabel: string;
  onRetake: () => void;
  /** Controlled design (shared rooms). Omit for local state. */
  design?: StripDesign;
  onDesignChange?: (patch: Partial<StripDesign>) => void;
  /** Replace the default local download (e.g. fetch the shared render). */
  onDownload?: (canvas: HTMLCanvasElement) => Promise<string | void>;
  /** Extra content under the actions (e.g. partner status). */
  footer?: ReactNode;
}

export function StripStudio({
  shots,
  dateLabel,
  onRetake,
  design: controlled,
  onDesignChange,
  onDownload,
  footer,
}: StripStudioProps) {
  const [localDesign, setLocalDesign] = useState<StripDesign>({ ...DEFAULT_STRIP_DESIGN, dateLabel });
  const design = controlled ?? localDesign;
  const [downloadNote, setDownloadNote] = useState<string | null>(null);
  const [fonts, setFonts] = useState<CanvasFonts | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const printerRef = useRef<PrintedStripHandle>(null);

  // Canvas text needs the web fonts fully loaded before drawing.
  useEffect(() => {
    let cancelled = false;
    void loadCanvasFonts().then((loaded) => {
      if (!cancelled) setFonts(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Filtering is the expensive step, so it's cached per filter choice.
  const filteredShots = useMemo(
    () => shots.map((shot, i) => applyFilter(shot, getFilter(design.filterId), i + 1)),
    [shots, design.filterId],
  );

  const filterPreviewUrl = useMemo(() => {
    const first = shots[0];
    if (!first) return null;
    const thumb = createCanvas(160, Math.round((160 * first.height) / first.width));
    get2d(thumb).drawImage(first, 0, 0, thumb.width, thumb.height);
    return thumb.toDataURL("image/jpeg", 0.8);
  }, [shots]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !fonts) return;
    renderStrip(canvas, filteredShots, design, fonts);
  }, [filteredShots, design, fonts]);

  const update = (patch: Partial<StripDesign>) =>
    onDesignChange ? onDesignChange(patch) : setLocalDesign((d) => ({ ...d, ...patch }));

  async function handleDownload() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setSaving(true);
    setSaveError(null);
    setDownloadNote(null);
    try {
      if (onDownload) {
        const note = await onDownload(canvas);
        if (note) setDownloadNote(note);
      } else {
        await downloadCanvasPng(canvas, `our-little-booth-${dateLabel.replaceAll(".", "-")}.png`);
      }
    } catch {
      setSaveError("We couldn't save your strip. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl items-start gap-10 px-4 pt-4 pb-16 sm:px-6 lg:grid-cols-[auto_1fr] lg:gap-16">
      <div className="flex justify-center lg:sticky lg:top-6">
        <PrintedStrip ref={printerRef} canvasRef={canvasRef} />
      </div>

      <section aria-labelledby="studio-heading" className="animate-rise [animation-delay:300ms]">
        <p className="font-hand text-2xl text-cherry">fresh from the booth</p>
        <h1 id="studio-heading" className="mt-1 font-display text-4xl tracking-tight sm:text-5xl">
          Make it <em className="text-cherry">yours</em>
        </h1>
        <p className="mt-3 max-w-lg text-sm leading-relaxed text-ink-soft">
          Choose a frame, a filter and a few stickers, then add a caption. Everything updates live.
        </p>

        <div className="mt-8 rounded-3xl bg-paper/70 p-5 shadow-soft ring-1 ring-ink/5 sm:p-7">
          <StripControls design={design} onChange={update} filterPreviewUrl={filterPreviewUrl} />
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button size="lg" onClick={handleDownload} disabled={saving || !fonts}>
            {saving ? (
              <LoaderCircle className="size-5 animate-spin" aria-hidden />
            ) : (
              <Download className="size-5" aria-hidden />
            )}
            Download PNG
          </Button>
          <Button variant="secondary" onClick={() => printerRef.current?.reprint()}>
            <Printer className="size-4" aria-hidden />
            Print again
          </Button>
          <Button variant="ghost" onClick={onRetake}>
            <RotateCcw className="size-4" aria-hidden />
            Retake photos
          </Button>
        </div>

        {downloadNote && <p className="mt-3 text-sm text-ink-soft">{downloadNote}</p>}
        {saveError && (
          <p className="mt-3 text-sm text-cherry-deep" role="alert">
            {saveError}
          </p>
        )}

        {footer}

        <p className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-ink-soft">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Your photos exist only in this tab. They&apos;re saved to your device only when you press Download, and
          they disappear when you leave or retake.
        </p>
      </section>
    </div>
  );
}
