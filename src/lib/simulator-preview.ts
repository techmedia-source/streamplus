/** Size of the fake preview image, 16:9. */
const WIDTH = 320;
const HEIGHT = 180;

// A fake video frame is picture content, not interface: its colours are the classic test bars.
const BARS = ["#c0c0c0", "#c0c000", "#00c0c0", "#00c000", "#c000c0", "#c00000", "#0000c0"];

/**
 * Draws a fake video frame in the browser (test bars, name, clock, a moving marker) and returns
 * it as base64 JPEG. Used only by the simulator page.
 */
export function renderFakePreview(name: string, slot: string, live: boolean, at: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const barWidth = WIDTH / BARS.length;
  BARS.forEach((color, index) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.floor(index * barWidth), 0, Math.ceil(barWidth), HEIGHT);
  });

  // Moving marker, so two frames in a row are visibly different.
  const seconds = Math.floor(at / 1000);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(((seconds * 13) % (WIDTH - 24)) + 4, HEIGHT - 70, 16, 16);

  ctx.fillStyle = "#101010";
  ctx.fillRect(0, HEIGHT - 48, WIDTH, 48);
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.font = "600 15px sans-serif";
  ctx.fillText(name.slice(0, 30), 10, HEIGHT - 32, WIDTH - 20);
  ctx.font = "13px monospace";
  const clock = new Date(at).toTimeString().slice(0, 8);
  ctx.fillText(`${slot} · ${live ? "LIVE" : "IDLE"} · ${clock} · SIM`, 10, HEIGHT - 13, WIDTH - 20);

  return canvas.toDataURL("image/jpeg", 0.6).split(",")[1] ?? "";
}

/** Fake stereo levels that move with time: dB between 0 and -50, as StreamHub reports them. */
export function fakeAudioLevels(at: number): { peak: number; decay: number }[] {
  return [0, 1.7].map((phase) => {
    const peak = Math.round(-14 + Math.sin(at / 700 + phase) * 9 + Math.sin(at / 230 + phase) * 3);
    return { peak: Math.min(0, Math.max(-50, peak)), decay: Math.max(-50, peak - 8) };
  });
}
