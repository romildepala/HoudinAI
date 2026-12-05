import type OpenAI from "openai";

export const ORACLE_MODEL = "deepseek/deepseek-v4.1-flash-1017";

/** Said when the AI fails twice. Never a raw error or a cut-off answer. */
export const STALL_REPLIES = {
  houdin: "The image is faint tonight. Hold the thought a little longer and ask me again.",
  miracal: "Sorry, something went wrong on my side. Could you send that again?",
} as const;

type ChatClient = Pick<OpenAI, "chat">;
type Message = { role: "system" | "user"; content: string };

/** A usable answer: finished (not cut off by the token limit) and not empty. */
function usable(choice: { finish_reason?: string | null; message?: { content?: string | null } } | undefined) {
  const text = choice?.message?.content?.trim() || "";
  if (!text || choice?.finish_reason === "length") return null;
  return text;
}

/**
 * Ask the model for the oracle's reply.
 *
 * Reasoning is switched off for this call (OpenRouter `reasoning` param), so
 * the whole token budget goes to the visible answer. If the answer comes
 * back empty or truncated, try once more; if that fails too, return a stall
 * line in the look's voice.
 */
export async function generateOracleReply(
  client: ChatClient,
  messages: Message[],
  look: keyof typeof STALL_REPLIES,
): Promise<{ text: string; ok: boolean; attempts: number }> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const params = {
        model: ORACLE_MODEL,
        messages,
        temperature: 0.7,
        max_tokens: 600,
        // OpenRouter extension: no hidden reasoning tokens eating the budget.
        reasoning: { enabled: false },
      } as unknown as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming;
      const completion = await client.chat.completions.create(params);
      const text = usable(completion.choices[0]);
      if (text) return { text, ok: true, attempts: attempt };
      console.warn(`Oracle reply unusable (attempt ${attempt}): finish_reason=${completion.choices[0]?.finish_reason}`);
    } catch (error) {
      console.error(`Oracle call failed (attempt ${attempt}):`, error);
    }
  }
  return { text: STALL_REPLIES[look], ok: false, attempts: 2 };
}
