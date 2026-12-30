import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionUserMock, hasFeatureEntitlementMock } = vi.hoisted(() => ({
  getSessionUserMock: vi.fn(),
  hasFeatureEntitlementMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getSessionUser: getSessionUserMock,
}));

vi.mock("@/lib/entitlements", () => ({
  FEATURE_AI_RECEIPT_SCAN: "ai_receipt_scan",
  hasFeatureEntitlement: hasFeatureEntitlementMock,
}));

import { GET as shareTargetGet, POST as shareTargetPost } from "@/app/share-target/route";

describe("Phase 5.5 — /share-target safe network fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects unauthenticated POST /share-target to login without reading body or caching", async () => {
    getSessionUserMock.mockResolvedValue(null);
    const req = new NextRequest("https://www.duitplus.my.id/share-target", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=abc" },
      body: "synthetic-body-never-read",
    });
    const formDataSpy = vi.spyOn(req, "formData");
    const arrayBufferSpy = vi.spyOn(req, "arrayBuffer");
    const textSpy = vi.spyOn(req, "text");

    const res = await shareTargetPost(req);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(
      "https://www.duitplus.my.id/login?next=%2Fquick-capture%3Ftype%3Dreceipt&share_error=login_required"
    );
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(formDataSpy).not.toHaveBeenCalled();
    expect(arrayBufferSpy).not.toHaveBeenCalled();
    expect(textSpy).not.toHaveBeenCalled();
    expect(hasFeatureEntitlementMock).not.toHaveBeenCalled();
  });

  it("redirects non-entitled authenticated POST /share-target to feature_locked without reading body", async () => {
    getSessionUserMock.mockResolvedValue({ id: "user-unentitled", email: "u@example.com" });
    hasFeatureEntitlementMock.mockResolvedValue(false);
    const req = new NextRequest("https://www.duitplus.my.id/share-target", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=abc" },
      body: "synthetic-body-never-read",
    });
    const formDataSpy = vi.spyOn(req, "formData");

    const res = await shareTargetPost(req);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(
      "https://www.duitplus.my.id/quick-capture?type=receipt&share_error=feature_locked"
    );
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(formDataSpy).not.toHaveBeenCalled();
  });

  it("redirects entitled authenticated POST /share-target to sw_update_required without parsing image", async () => {
    getSessionUserMock.mockResolvedValue({ id: "user-entitled", email: "e@example.com" });
    hasFeatureEntitlementMock.mockResolvedValue(true);
    const req = new NextRequest("https://www.duitplus.my.id/share-target", {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=abc" },
      body: "synthetic-body-never-read",
    });
    const arrayBufferSpy = vi.spyOn(req, "arrayBuffer");

    const res = await shareTargetPost(req);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(
      "https://www.duitplus.my.id/quick-capture?type=receipt&share_error=sw_update_required"
    );
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(arrayBufferSpy).not.toHaveBeenCalled();
  });

  it("handles GET /share-target safely for unauthenticated and authenticated callers", async () => {
    getSessionUserMock.mockResolvedValueOnce(null);
    const resUnauth = await shareTargetGet(
      new NextRequest("https://www.duitplus.my.id/share-target")
    );
    expect(resUnauth.status).toBe(303);
    expect(resUnauth.headers.get("location")).toBe(
      "https://www.duitplus.my.id/login?next=%2Fquick-capture%3Ftype%3Dreceipt"
    );

    getSessionUserMock.mockResolvedValueOnce({ id: "user-1", email: "u@example.com" });
    const resAuth = await shareTargetGet(
      new NextRequest("https://www.duitplus.my.id/share-target")
    );
    expect(resAuth.status).toBe(303);
    expect(resAuth.headers.get("location")).toBe(
      "https://www.duitplus.my.id/quick-capture?type=receipt"
    );
  });
});
