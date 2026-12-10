import { useEffect, useState } from "react";

/** Whether a CSS media query matches. Browser-only: use it in screens rendered after sign-in. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** From 1024 px the app shows sidebar, multiviewer and detail panel. */
export const DESKTOP_QUERY = "(min-width: 1024px)";
