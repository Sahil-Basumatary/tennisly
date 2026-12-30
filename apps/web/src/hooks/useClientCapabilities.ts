"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { courtModelsAvailable } from "@/lib/model-assets";
import { isWebGLAvailable, prefersReducedMotion } from "@/lib/webgl";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const WIDE_SCREEN_QUERY = "(min-width: 1024px)";

let webglSupport: boolean | null = null;

function subscribeNever(): () => void {
  return () => {};
}

function getWebGLSnapshot(): boolean {
  // Probed once per session — creating throwaway contexts is not free and the
  // answer cannot change without a reload.
  if (webglSupport === null) webglSupport = isWebGLAvailable();
  return webglSupport;
}

/**
 * `null` until hydration completes, so callers can render a neutral placeholder
 * instead of flashing the 2D fallback on the server-rendered pass.
 */
export function useWebGLSupport(): boolean | null {
  return useSyncExternalStore(subscribeNever, getWebGLSnapshot, () => null);
}

function subscribeReducedMotion(onChange: () => void): () => void {
  const media = window.matchMedia(REDUCED_MOTION_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** Tracks the OS motion preference live — users toggle it mid-session. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
}

function subscribeWideScreen(onChange: () => void): () => void {
  const media = window.matchMedia(WIDE_SCREEN_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** Phones start on the light 2D court: the 3D stadium is a heavy download on mobile data. */
export function useWideScreen(): boolean {
  return useSyncExternalStore(
    subscribeWideScreen,
    () => window.matchMedia(WIDE_SCREEN_QUERY).matches,
    () => false,
  );
}

/** False until the licensed models are confirmed, so no one lands on an empty 3D court. */
export function useCourtModels(enabled: boolean): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void courtModelsAvailable().then((found) => {
      if (current) setAvailable(found);
    });
    return () => {
      current = false;
    };
  }, [enabled]);
  return available;
}
