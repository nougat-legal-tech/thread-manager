import { bedrockOpenAIProfile, servedByFallback, bedrockRoute } from '../fallback';

describe('bedrockOpenAIProfile', () => {
  it.each([
    ['gpt-5.4', 'us.openai.gpt-5.4'],
    ['GPT-6-Sol', 'us.openai.gpt-6-sol'],
    ['gpt-6.2-astra', 'us.openai.gpt-6.2-astra'],
    ['gpt-5.4-mini', 'us.openai.gpt-5.4'],
    ['gpt-5.5-nano', 'us.openai.gpt-5.5'],
    ['openai.gpt-5.5', 'us.openai.gpt-5.5'],
    ['global.openai.gpt-6-sol', 'us.openai.gpt-6-sol'],
  ])('maps %s to %s', (model, profile) => {
    expect(bedrockOpenAIProfile(model)).toBe(profile);
  });

  it.each(['gpt-4o', 'o3-mini', 'test-model', '', undefined, 42])(
    'returns undefined when Bedrock hosts no matching model (%p)',
    (model) => {
      expect(bedrockOpenAIProfile(model)).toBeUndefined();
    },
  );
});

describe('servedByFallback', () => {
  it('reports a call another provider served', () => {
    expect(servedByFallback('openAI', 'bedrock', 'amazon.nova-pro-v1:0')).toEqual({
      agentProvider: 'openAI',
      servedProvider: 'bedrock',
      servedModel: 'amazon.nova-pro-v1:0',
    });
  });

  it('reports nothing when the agent provider served or the SDK gave no provider', () => {
    expect(servedByFallback('openAI', 'openAI', 'gpt-4.1')).toBeUndefined();
    expect(servedByFallback('openAI', undefined)).toBeUndefined();
    expect(servedByFallback(undefined, 'bedrock')).toBeUndefined();
  });
});

describe('bedrockRoute', () => {
  it.each(['openAI', 'azureOpenAI', 'anthropic'])('routes a %s agent to Bedrock', (provider) => {
    expect(bedrockRoute(provider, ' us.openai.gpt-5.6-luna ')).toEqual({
      provider: 'bedrock',
      model: 'us.openai.gpt-5.6-luna',
    });
  });

  it('leaves the agent alone when no Bedrock model is configured', () => {
    expect(bedrockRoute('openAI', undefined)).toBeUndefined();
    expect(bedrockRoute('openAI', '  ')).toBeUndefined();
  });

  it('leaves other providers alone', () => {
    expect(bedrockRoute('bedrock', 'us.openai.gpt-5.6-luna')).toBeUndefined();
    expect(bedrockRoute('google', 'us.openai.gpt-5.6-luna')).toBeUndefined();
    expect(bedrockRoute(undefined, 'us.openai.gpt-5.6-luna')).toBeUndefined();
  });
});
