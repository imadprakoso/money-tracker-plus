import { afterEach, describe, expect, it, vi } from "vitest";
import { readBoundedResponseText } from "@/lib/ai/bounded-response";
import { DeepSeekAiProvider } from "@/lib/ai/deepseek-provider";
import { GeminiAiProvider } from "@/lib/ai/gemini-provider";
import { readBoundedResponseText as readEvalBoundedResponseText } from "../../eval/receipt-eval";

function createTrackedChunkedStream(
  chunkSize: number,
  totalChunks: number,
  fillByte = 0x78
) {
  let pulled = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulled >= totalChunks) {
        controller.close();
        return;
      }
      pulled += 1;
      controller.enqueue(new Uint8Array(chunkSize).fill(fillByte));
    },
    cancel() {
      cancelled = true;
    },
  });
  return {
    stream,
    getPulled: () => pulled,
    wasCancelled: () => cancelled,
  };
}

describe("Bounded streaming response reads", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("cancels oversized chunked stream without Content-Length in DeepSeekAiProvider without buffering all chunks", async () => {
    const tracker = createTrackedChunkedStream(64 * 1024, 20); // 1.28 MiB total, limit 256 KiB
    const secret = "sk-deepseek-stream-secret-5555";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(tracker.stream, { status: 200 })
    );

    const provider = new DeepSeekAiProvider(secret, "deepseek-flash");
    let thrown: Error | null = null;
    try {
      await provider.extractReceipt({
        bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        mimeType: "image/png",
        filename: "big.png",
        categories: [],
      });
    } catch (err) {
      thrown = err instanceof Error ? err : new Error(String(err));
    }

    expect(thrown).not.toBeNull();
    expect(thrown!.message).not.toContain(secret);
    expect(thrown!.message).not.toContain("xxxx");
    expect(tracker.wasCancelled()).toBe(true);
    expect(tracker.getPulled()).toBeLessThan(10);
  });

  it("cancels oversized chunked stream without Content-Length in GeminiAiProvider without buffering all chunks", async () => {
    const tracker = createTrackedChunkedStream(64 * 1024, 20);
    const secret = "AIzaGeminiStreamSecret5555";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(tracker.stream, { status: 200 })
    );

    const provider = new GeminiAiProvider(secret, "gemini-2.5-flash");
    let thrown: Error | null = null;
    try {
      await provider.extractReceipt({
        bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        mimeType: "image/png",
        filename: "big.png",
        categories: [],
      });
    } catch (err) {
      thrown = err instanceof Error ? err : new Error(String(err));
    }

    expect(thrown).not.toBeNull();
    expect(thrown!.message).not.toContain(secret);
    expect(tracker.wasCancelled()).toBe(true);
    expect(tracker.getPulled()).toBeLessThan(10);
  });

  it("cancels body immediately on declared oversized Content-Length", async () => {
    const tracker = createTrackedChunkedStream(64 * 1024, 10);
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(tracker.stream, {
        status: 200,
        headers: { "content-length": String(500 * 1024) },
      })
    );

    const provider = new DeepSeekAiProvider("sk-deepseek-cl-secret-6666", "deepseek-flash");
    await expect(
      provider.extractReceipt({
        bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        mimeType: "image/png",
        filename: "cl.png",
        categories: [],
      })
    ).rejects.toThrow();

    expect(tracker.wasCancelled()).toBe(true);
  });

  it("rejects dishonest small Content-Length when streamed bytes exceed limit", async () => {
    const tracker = createTrackedChunkedStream(64 * 1024, 10);
    const res = new Response(tracker.stream, {
      status: 200,
      headers: { "content-length": "128" },
    });

    await expect(
      readBoundedResponseText(res, 256 * 1024, () => new Error("OVERFLOW"))
    ).rejects.toThrow("OVERFLOW");
    expect(tracker.wasCancelled()).toBe(true);
    expect(tracker.getPulled()).toBeLessThan(10);
  });

  it("decodes multibyte UTF-8 split across chunks, handles empty body, and matches eval reader", async () => {
    const fullBytes = Buffer.from('{"label":"Kopi •••• Rp45.000 🚀"}', "utf8");
    const splitAt = fullBytes.indexOf(0xe2) + 1; // split inside 3-byte bullet '•'
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(fullBytes.subarray(0, splitAt));
        controller.enqueue(fullBytes.subarray(splitAt, splitAt + 5));
        controller.enqueue(fullBytes.subarray(splitAt + 5));
        controller.close();
      },
    });
    const decoded = await readBoundedResponseText(
      new Response(stream, { status: 200 }),
      1024,
      () => new Error("OVERFLOW")
    );
    expect(decoded).toBe('{"label":"Kopi •••• Rp45.000 🚀"}');

    expect(
      await readBoundedResponseText(new Response(null, { status: 200 }), 1024, () => new Error("OVERFLOW"))
    ).toBe("");

    const evalTracker = createTrackedChunkedStream(64 * 1024, 12);
    await expect(
      readEvalBoundedResponseText(new Response(evalTracker.stream, { status: 200 }), 128 * 1024)
    ).rejects.toThrow(/maximum allowed size/i);
    expect(evalTracker.wasCancelled()).toBe(true);
    expect(evalTracker.getPulled()).toBeLessThan(6);
  });
});
