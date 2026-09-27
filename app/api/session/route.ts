import { getChatGPTUser } from "@/app/chatgpt-auth";

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: "Oturum gerekli." }, { status: 401 });
  return Response.json({
    userId: user.userId,
    displayName: user.displayName,
    email: user.email,
  });
}
