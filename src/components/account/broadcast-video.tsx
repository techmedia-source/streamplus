import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/i18n";

/** Illustration, not a live preview. No media request before motion preference is known. */
export function BroadcastVideo({ src, poster }: { src: string; poster: string }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const [enabled, setEnabled] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      if (preference.matches) {
        video.current?.pause();
        setPlaying(false);
        setEnabled(false);
      } else {
        setEnabled(true);
      }
    };
    sync();
    preference.addEventListener("change", sync);
    return () => preference.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (enabled && !failed) {
      void video.current?.play().catch(() => setPlaying(false));
    }
  }, [enabled, failed]);

  const toggle = () => {
    if (playing) video.current?.pause();
    else if (!enabled) setEnabled(true);
    else void video.current?.play().catch(() => setPlaying(false));
  };

  return (
    <figure className="overflow-hidden rounded-card border border-line bg-surface">
      <div className="relative aspect-video">
        <img src={poster} alt="" width={960} height={540} fetchPriority="high" className="absolute inset-0 size-full object-cover" />
        {!failed ? (
          <video
            ref={video}
            data-testid="broadcast-video"
            src={enabled ? src : undefined}
            poster={poster}
            preload={enabled ? "auto" : "none"}
            autoPlay={enabled}
            muted
            loop
            playsInline
            aria-label={t("auth.video.label")}
            className="absolute inset-0 size-full object-cover"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onError={() => { setFailed(true); setPlaying(false); }}
          />
        ) : null}
      </div>
      <figcaption className="flex min-h-12 items-center justify-between gap-3 px-4 text-xs text-text-muted">
        <span>{t("auth.video.caption")}</span>
        {!failed ? (
          <button type="button" onClick={toggle} className="focus-ring inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-button px-2 font-semibold text-text">
            {playing ? <Pause aria-hidden="true" className="size-4" /> : <Play aria-hidden="true" className="size-4" />}
            {t(playing ? "auth.video.pause" : "auth.video.play")}
          </button>
        ) : null}
      </figcaption>
    </figure>
  );
}