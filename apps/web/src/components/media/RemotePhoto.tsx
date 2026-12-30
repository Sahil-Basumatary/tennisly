"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type RemotePhotoProps = {
  src: string | null | undefined;
  alt: string;
  className?: string;
  style?: CSSProperties;
  fallback: ReactNode;
};

export function RemotePhoto({ src, alt, className, style, fallback }: RemotePhotoProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) return fallback;
  return (
    <img
      src={src}
      alt={alt}
      className={cn("absolute inset-0 h-full w-full", className)}
      style={style}
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
    />
  );
}
