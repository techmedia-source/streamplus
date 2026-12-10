import { cn } from "@/lib/utils";

/** Timecode and clock values, always in JetBrains Mono with tabular figures. */
export function Timecode({ value, className }: { value: string; className?: string | undefined }) {
  return <span className={cn("font-mono tabular-nums", className)}>{value}</span>;
}
