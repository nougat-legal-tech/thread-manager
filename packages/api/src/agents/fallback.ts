/** US cross-region Bedrock inference profiles that serve OpenAI models (on-demand IDs are refused). */
export const BEDROCK_OPENAI_PROFILES: ReadonlySet<string> = new Set([
  'us.openai.gpt-5.4',
  'us.openai.gpt-5.5',
  'us.openai.gpt-5.6-luna',
  'us.openai.gpt-5.6-sol',
  'us.openai.gpt-5.6-terra',
  'us.openai.gpt-6-astra',
  'us.openai.gpt-6-luna',
  'us.openai.gpt-6-sol',
  'us.openai.gpt-6.1-sol',
  'us.openai.gpt-6.1-terra',
  'us.openai.gpt-6.2-astra',
  'us.openai.gpt-6.2-sol',
]);

/**
 * Bedrock inference profile serving the same OpenAI model, so an OpenAI outage
 * (quota, credit, rate limit) keeps the agent on its own model before any other
 * family. A size variant Bedrock does not host (e.g. `gpt-5.4-mini`) maps to its
 * base model. Returns `undefined` when Bedrock has no matching model.
 */
export function bedrockOpenAIProfile(model: unknown): string | undefined {
  if (typeof model !== 'string') {
    return undefined;
  }
  const normalized = model
    .trim()
    .toLowerCase()
    .replace(/^(us\.|global\.)?openai\./, '');
  const exact = `us.openai.${normalized}`;
  if (BEDROCK_OPENAI_PROFILES.has(exact)) {
    return exact;
  }
  const base = normalized.match(/^gpt-\d+(?:\.\d+)?/)?.[0];
  const baseProfile = base ? `us.openai.${base}` : undefined;
  return baseProfile && BEDROCK_OPENAI_PROFILES.has(baseProfile) ? baseProfile : undefined;
}

export interface ServedByFallback {
  agentProvider: string;
  servedProvider: string;
  servedModel?: string;
}

/**
 * Identifies a model call a fallback provider served instead of the agent's own,
 * so the outage is visible in logs. The SDK reports neither the primary error
 * nor the switch, and a fallback runs without the agent's system prompt.
 */
export function servedByFallback(
  agentProvider: unknown,
  invokedProvider: unknown,
  invokedModel?: unknown,
): ServedByFallback | undefined {
  if (typeof agentProvider !== 'string' || typeof invokedProvider !== 'string') {
    return undefined;
  }
  if (!agentProvider || !invokedProvider || agentProvider === invokedProvider) {
    return undefined;
  }
  return {
    agentProvider,
    servedProvider: invokedProvider,
    ...(typeof invokedModel === 'string' && invokedModel ? { servedModel: invokedModel } : {}),
  };
}

const BEDROCK_ROUTED_PROVIDERS: ReadonlySet<string> = new Set([
  'openAI',
  'azureOpenAI',
  'anthropic',
]);

export interface BedrockRoute {
  provider: 'bedrock';
  model: string;
}

/**
 * Resolves the Bedrock model that replaces a direct-provider agent's own when
 * the deployment sets `endpoints.agents.bedrockModel`. The agent then runs on
 * Bedrock as its primary, so it keeps its system prompt during a direct-provider
 * outage instead of dropping to a prompt-less fallback.
 */
export function bedrockRoute(provider: unknown, bedrockModel: unknown): BedrockRoute | undefined {
  if (typeof provider !== 'string' || !BEDROCK_ROUTED_PROVIDERS.has(provider)) {
    return undefined;
  }
  const model = typeof bedrockModel === 'string' ? bedrockModel.trim() : '';
  return model ? { provider: 'bedrock', model } : undefined;
}
