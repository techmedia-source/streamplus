import { createContext, useContext, useEffect } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

export interface DetailPanelSlot {
  /** The right-hand panel of the app frame, once mounted. */
  container: HTMLElement | null;
  /** Marks the panel as in use; returns the function that releases it. */
  retain: () => () => void;
}

export const DetailPanelContext = createContext<DetailPanelSlot | null>(null);

/**
 * Renders its children in the right-hand panel of the app frame (400 px, from 1024 px). The
 * panel exists only while a section puts something in it.
 */
export function DetailPanel({ children }: { children: ReactNode }) {
  const slot = useContext(DetailPanelContext);
  const retain = slot?.retain;
  useEffect(() => retain?.(), [retain]);
  return slot?.container ? createPortal(children, slot.container) : null;
}
