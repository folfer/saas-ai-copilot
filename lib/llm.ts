import { createAnthropic } from '@ai-sdk/anthropic';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel, LanguageModelUsage } from 'ai';

/** Picks the model from env: LLM_PROVIDER (deepseek | openai | anthropic | ollama) + LLM_MODEL. */
export function getModel(): LanguageModel {
  const provider = process.env.LLM_PROVIDER || 'deepseek';
  const model = process.env.LLM_MODEL;
  if (provider === 'deepseek') return createDeepSeek()(model || 'deepseek-flash');
  if (!model) throw new Error(`LLM_MODEL is required when LLM_PROVIDER=${provider}`);
  if (provider === 'openai') return createOpenAI()(model);
  if (provider === 'anthropic') return createAnthropic()(model);
  if (provider === 'ollama')
    return createOpenAICompatible({ name: 'ollama', baseURL: process.env.OLLAMA_BASE_URL || 'http://localhost:11434/v1' })(model);
  throw new Error(`Unknown LLM_PROVIDER: ${provider}`);
}

/** DeepSeek V4 thinks by default; off here unless LLM_THINKING=enabled. Other providers ignore this key. */
export const providerOptions = {
  deepseek: { thinking: { type: process.env.LLM_THINKING === 'enabled' ? 'enabled' : 'disabled' } },
} as const;

export type Prices = { input: number; cachedInput: number; output: number };

// Defaults: DeepSeek deepseek-flash peak-hour list price, USD per 1M tokens (checked 2026-12-17).
const env = (name: string, fallback: number) => Number(process.env[name] || fallback);
export const prices = (): Prices => ({
  input: env('PRICE_INPUT_PER_MTOK', 0.3),
  cachedInput: env('PRICE_CACHED_INPUT_PER_MTOK', 0.006),
  output: env('PRICE_OUTPUT_PER_MTOK', 1.2),
});

export function costUsd(usage: LanguageModelUsage, p: Prices = prices()): number {
  const cached = usage.inputTokenDetails?.cacheReadTokens ?? 0;
  const uncached = (usage.inputTokens ?? 0) - cached;
  return (uncached * p.input + cached * p.cachedInput + (usage.outputTokens ?? 0) * p.output) / 1e6;
}
