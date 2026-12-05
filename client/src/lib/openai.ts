import { apiRequest } from "./queryClient";

export async function sendMessage(
  prompt: string,
  options: { look: "houdin" | "miracal"; showMode: boolean },
) {
  const res = await apiRequest("POST", "/api/chat", { prompt, ...options });
  return res.json();
}
