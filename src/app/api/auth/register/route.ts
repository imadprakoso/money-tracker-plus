import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ConfigurationError, isProduction, resolveDataProvider } from "@/lib/config";
import { getRepository } from "@/lib/data";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import { signSessionToken } from "@/lib/security";

const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  display_name: z.string().min(1).max(80).default("Owner"),
});

export async function POST(req: NextRequest) {
  const parsed = RegisterSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Isi email valid dan password minimal 8 karakter." },
      { status: 400 }
    );
  }

  let provider: "local" | "supabase";
  try {
    provider = resolveDataProvider();
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    throw err;
  }

  const { email, password, display_name } = parsed.data;

  if (provider === "supabase") {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { display_name } },
    });
    if (error || !data.user) {
      return NextResponse.json(
        { error: error?.message || "Registrasi gagal." },
        { status: 400 }
      );
    }
    if (data.session) {
      const repo = await getRepository();
      await repo.ensureDefaultUserData(data.user.id, email, display_name);
    }
    return NextResponse.json(
      {
        user: { id: data.user.id, email: data.user.email },
        needs_confirmation: !data.session,
        mode: "supabase",
      },
      { status: 201 }
    );
  }

  try {
    const repo = await getRepository();
    const user = await repo.registerUser?.(email, password, display_name);
    if (!user) {
      return NextResponse.json({ error: "Registrasi tidak didukung" }, { status: 400 });
    }
    const token = signSessionToken({ userId: user.id, email: user.email });
    const res = NextResponse.json({ user, mode: "local" }, { status: 201 });
    res.cookies.set(LOCAL_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: isProduction(),
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Registrasi gagal" },
      { status: 409 }
    );
  }
}
