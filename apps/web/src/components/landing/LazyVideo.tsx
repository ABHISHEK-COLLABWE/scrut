"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A video that costs nothing until it is about to be seen.
 *
 * The landing's second clip sits two screens below the fold, but `preload="auto"`
 * plus `autoPlay` made every visitor download the whole 22-second file before
 * they had read the headline. IntersectionObserver only inserts the source
 * once the monitor is within 300px of the viewport. Until then the element has
 * neither a source nor a poster, so the below-fold clip costs zero requests.
 */
export default function LazyVideo({
  src,
  type,
  poster,
  ariaLabel,
  className,
  ariaHidden = false,
  rootMargin = "300px 0px",
}: {
  src: string;
  type: string;
  poster: string;
  ariaLabel?: string;
  className?: string;
  ariaHidden?: boolean;
  rootMargin?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin }
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [rootMargin]);

  useEffect(() => {
    if (!visible) return;
    const video = videoRef.current;
    if (!video) return;
    video.load();
    // Muted autoplay is allowed; a rejected play() just leaves the poster up.
    void video.play().catch(() => undefined);
  }, [visible]);

  return (
    <video
      ref={videoRef}
      className={className}
      muted
      loop
      playsInline
      preload="none"
      poster={visible ? poster : undefined}
      aria-label={ariaHidden ? undefined : ariaLabel}
      aria-hidden={ariaHidden || undefined}
      tabIndex={-1}
    >
      {visible && <source src={src} type={type} />}
    </video>
  );
}
