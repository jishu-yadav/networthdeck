import { destroySession } from "@/server/modules/auth/auth.service";
import { handleApiError, jsonOk } from "@/server/http";

export async function POST() {
  try {
    await destroySession();
    return jsonOk({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
