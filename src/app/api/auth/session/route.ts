import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  ConfigurationError,
  isDemoAuthEnabled,
  resolveAiProviderMode,
} from "@/lib/config";
import { getSessionUser, requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";

function safeAiStatus(): { ai_provider: string; ai_available: boolean } {
  try {
    const mode = resolveAiProviderMode();
    return { ai_provider: mode, ai_available: true };
  } catch {
    return { ai_provider: "disabled", ai_available: false };
  }
}

export async function GET() {
  try {
    const user = await getSessionUser();
    const repo = await getRepository();
    const ai = safeAiStatus();
    if (!user) {
      return NextResponse.json({
        authenticated: false,
        mode: repo.mode,
        allow_demo_login: isDemoAuthEnabled(),
        ...ai,
      });
    }
    const profile = await repo.getProfile(user.id);
    return NextResponse.json({
      authenticated: true,
      user,
      profile,
      mode: repo.mode,
      allow_demo_login: isDemoAuthEnabled(),
      ...ai,
    });
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return NextResponse.json(
        {
          authenticated: false,
          code: err.code,
          error: err.message,
          allow_demo_login: false,
        },
        { status: err.statusCode }
      );
    }
    throw err;
  }
}

const ProfilePatchSchema = z.object({
  display_name: z.string().min(1).max(80).optional(),
  default_currency: z.enum(["IDR", "USD", "SGD", "JPY"]).optional(),
  timezone: z.string().min(3).max(60).optional(),
  monthly_cycle_type: z.enum(["calendar", "payday"]).optional(),
  payday_day: z.number().int().min(1).max(31).optional(),
  monthly_savings_target_minor: z.number().int().nonnegative().optional(),
});

export async function PATCH(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const parsed = ProfilePatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  const repo = await getRepository();
  const profile = await repo.updateProfile(auth.user.id, parsed.data);
  return NextResponse.json({ profile });
}
