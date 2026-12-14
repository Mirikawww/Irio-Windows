type ReplyMetrics = { text: string; outputTokens?: number; decodeMs?: number; elapsedMs?: number };

export function responseSpeed({ text, outputTokens, decodeMs, elapsedMs }: ReplyMetrics) {
  const hasUsage = outputTokens !== undefined && Number.isFinite(outputTokens) && outputTokens > 0;
  // A provider-independent fallback. Token boundaries vary by model and language.
  const characters = Array.from(text);
  const asciiCount = characters.filter((character) => character.codePointAt(0)! < 128).length;
  const tokens = hasUsage ? outputTokens : Math.ceil(asciiCount / 4 + (characters.length - asciiCount) / 1.5);
  const hasDecodeTime = decodeMs !== undefined && Number.isFinite(decodeMs) && decodeMs > 0;
  const milliseconds = hasDecodeTime ? decodeMs : elapsedMs;
  if (!tokens || milliseconds === undefined || !Number.isFinite(milliseconds) || milliseconds <= 0) return null;
  const count = hasDecodeTime && tokens > 1 ? tokens - 1 : tokens;
  return { value: (count * 1000 / milliseconds).toFixed(1), estimated: !hasUsage || !hasDecodeTime };
}
