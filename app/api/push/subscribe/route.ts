import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

// この端末を通知の宛先として登録する（ブラウザの PushSubscription を保存）
export async function POST(request: Request) {
  // ログイン必須。ミドルウェアが検証済みユーザーを x-user-id ヘッダーで渡すので
  // それを信頼する（transcribe と同じ方式に統一）。
  const userId = headers().get("x-user-id");
  if (!userId) {
    return NextResponse.json(
      { error: "アプリの認証エラー：ログインし直してください" },
      { status: 401 },
    );
  }

  const body = await request.json().catch(() => null);
  const endpoint = body?.endpoint;
  const p256dh = body?.keys?.p256dh;
  const auth = body?.keys?.auth;
  if (
    typeof endpoint !== "string" ||
    typeof p256dh !== "string" ||
    typeof auth !== "string"
  ) {
    return NextResponse.json(
      { error: "購読情報の形式が正しくありません" },
      { status: 400 },
    );
  }

  const supabase = createClient();

  // 同じ端末で再登録された場合に行が増えないよう endpoint で upsert する。
  // ※ 同じ endpoint の行が「別のアカウント」のものとして残っている場合、
  //   その行は RLS で書き換えられず、upsert はエラー（42501）になる。
  //   以前のコメントは「宛先が新しい持ち主へ移る」としていたが、実際は移らない。
  //   その場合は 409 を返し、ブラウザ側で購読を作り直して別の宛先で登録させる
  //   （lib/push.ts の subscribePush）。
  const { error } = await supabase
    .from("push_subscriptions")
    .upsert(
      { user_id: userId, endpoint, p256dh, auth },
      { onConflict: "endpoint" },
    );

  if (error?.code === "42501") {
    return NextResponse.json(
      { error: "この端末の通知は別のアカウントで登録されています" },
      { status: 409 },
    );
  }
  if (error) {
    return NextResponse.json(
      { error: `通知の登録に失敗しました: ${error.message}` },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}
