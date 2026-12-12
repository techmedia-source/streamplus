import { act, fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BroadcastVideo } from "@/components/account/broadcast-video";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function motion(reduced: boolean) {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: reduced, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("pause"));
  });
}

describe("sign-in broadcast motion", () => {
  it("does not download or start video with reduced motion until explicitly played", async () => {
    motion(true);
    render(<BroadcastVideo src="/clip.mp4" poster="/poster.webp" />);
    const video = screen.getByTestId("broadcast-video");
    expect(video.getAttribute("src")).toBeNull();
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "auth.video.play" })));
    expect(video.getAttribute("src")).toBe("/clip.mp4");
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  it("allows autoplay to be paused and resumed using the visible control", async () => {
    motion(false);
    await act(async () => { render(<BroadcastVideo src="/clip.mp4" poster="/poster.webp" />); });
    fireEvent.click(screen.getByRole("button", { name: "auth.video.pause" }));
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "auth.video.play" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "auth.video.play" }));
    expect(screen.getByRole("button", { name: "auth.video.pause" })).toBeDefined();
  });
});