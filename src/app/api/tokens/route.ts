import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { generatePersonalToken } from "@/lib/security";
import { applyNoStoreHeaders, noStoreJson, verifySameOrigin } from "@/lib/http";

const CreateTokenSchema = z.object({
  label: z.string().trim().min(1).max(60).default("iPhone Shortcut"),
  rotate_token_id: z.string().uuid().optional(),
});

export async function GET() {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  const repo = await getRepository();
  const tokens = await repo.listPersonalTokens(auth.user.id);
  // Never return token_hash in API response
  return noStoreJson({
    tokens: tokens.map((t) => ({
      id: t.id,
      label: t.label,
      token_prefix: t.token_prefix,
      last_used_at: t.last_used_at,
      revoked_at: t.revoked_at,
      created_at: t.created_at,
    })),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const parsed = CreateTokenSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return noStoreJson({ error: parsed.error.flatten() }, { status: 400 });
  }

  const repo = await getRepository();
  if (parsed.data.rotate_token_id) {
    await repo.revokePersonalToken(auth.user.id, parsed.data.rotate_token_id);
  }

  const { rawToken, tokenHash, tokenPrefix } = generatePersonalToken();
  const created = await repo.createPersonalToken(auth.user.id, {
    label: parsed.data.label,
    token_hash: tokenHash,
    token_prefix: tokenPrefix,
  });

  // Raw token is shown ONCE upon creation/rotation
  return noStoreJson(
    {
      token: {
        id: created.id,
        label: created.label,
        token_prefix: created.token_prefix,
        created_at: created.created_at,
      },
      raw_token: rawToken,
    },
    { status: 201 }
  );
}
