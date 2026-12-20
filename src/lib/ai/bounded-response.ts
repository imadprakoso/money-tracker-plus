/**
 * Reads a fetch Response body incrementally as UTF-8 while strictly enforcing `maxBytes`.
 * Never buffers via `text()`, `json()`, `arrayBuffer()`, or `blob()`.
 * Never includes body contents in thrown errors.
 */
export async function readBoundedResponseText(
  res: Response,
  maxBytes: number,
  createOverflowError: () => Error
): Promise<string> {
  const rawLength = res.headers.get("content-length");
  if (rawLength !== null && rawLength.trim() !== "") {
    const parsedLength = Number(rawLength);
    if (Number.isFinite(parsedLength) && parsedLength >= 0 && parsedLength > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw createOverflowError();
    }
  }

  if (!res.body) {
    return "";
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let totalBytes = 0;
  let result = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw createOverflowError();
      }
      result += decoder.decode(value, { stream: true });
    }
    result += decoder.decode();
    return result;
  } finally {
    reader.releaseLock();
  }
}
