import { Constants } from 'librechat-data-provider';
import type { Agent, AgentModelParameters } from 'librechat-data-provider';
import type { LoadAgentDeps, LoadAgentParams } from '../load';
import { resolveResponseAppInstructionsForRequest } from '../appPrompt';
import * as GeneratedPrompts from '../generatedResponsePrompts';
import { loadAgent } from '../load';

const APP_PROMPT = 'Prompt content returned by S3.';

beforeEach(() => {
  jest
    .spyOn(GeneratedPrompts, 'resolveResponseAppInstructions')
    .mockImplementation(async (appId) => (appId === undefined ? '' : APP_PROMPT));
});

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('~/app/config', () => ({
  getCustomEndpointConfig: jest.fn(),
}));

const mockIsBedrockAllowed = jest.fn();
jest.mock('~/utils/bedrockAccount', () => ({
  isBedrockAllowedForAccount: () => mockIsBedrockAllowed(),
}));

const makeAgent = (overrides: Partial<Agent> = {}): Agent =>
  ({
    id: 'agent_case_context',
    provider: 'openai',
    model: 'gpt-4o',
    instructions: 'Stored author instructions.',
    ...overrides,
  }) as Agent;

const makeParams = (instructions?: string): LoadAgentParams => ({
  req: {
    user: { id: 'user-1' },
    body: instructions === undefined ? {} : { instructions },
  },
  agent_id: 'agent_case_context',
  endpoint: 'openai',
  model_parameters: { model: 'gpt-4o' } as AgentModelParameters,
});

describe('loadAgent request instructions', () => {
  test('uses top-level request instructions for ephemeral agents', async () => {
    const deps: LoadAgentDeps = {
      getAgent: jest.fn(),
      getMCPServerTools: jest.fn(),
    };

    const result = await loadAgent(
      {
        req: {
          user: { id: 'user-1' },
          body: { instructions: 'Repository app prompt.' },
        },
        agent_id: Constants.EPHEMERAL_AGENT_ID as string,
        endpoint: 'openai',
        model_parameters: { model: 'gpt-4o' } as AgentModelParameters,
      },
      deps,
    );

    expect(result?.instructions).toBe('Repository app prompt.');
    expect(deps.getAgent).not.toHaveBeenCalled();
  });

  test('appends trusted per-run case context without mutating stored instructions', async () => {
    const getAgent = jest.fn(async () =>
      makeAgent({ additional_instructions: 'Existing dynamic context.' }),
    );
    const deps: LoadAgentDeps = {
      getAgent,
      getMCPServerTools: jest.fn(),
    };

    const result = await loadAgent(makeParams('Case context: active caseId is 73181283.'), deps);

    expect(result?.instructions).toBe('Stored author instructions.');
    expect(result?.additional_instructions).toBe(
      'Existing dynamic context.\n\nCase context: active caseId is 73181283.',
    );
    expect(getAgent).toHaveBeenCalledWith({ id: 'agent_case_context' });
  });

  test('uses the repository app prompt as primary instructions for persistent agents', async () => {
    const prompt = APP_PROMPT;
    const getAgent = jest.fn(async () => makeAgent());
    const deps: LoadAgentDeps = {
      getAgent,
      getMCPServerTools: jest.fn(),
    };

    const result = await loadAgent(
      {
        req: {
          user: { id: 'user-1' },
          body: { appId: 1, instructions: `${prompt}\n\nCase context: active caseId is 73181283.` },
        },
        agent_id: 'agent_case_context',
        endpoint: 'openai',
        model_parameters: { model: 'gpt-4o' } as AgentModelParameters,
      },
      deps,
    );

    expect(result?.instructions).toBe(prompt);
    expect(result?.additional_instructions).toBe(
      `Stored author instructions.\n\nCase context: active caseId is 73181283.`,
    );
  });

  test('loads the app prompt from the appId forwarded by Django for persistent agents', async () => {
    const getAgent = jest.fn(async () => makeAgent());
    const deps: LoadAgentDeps = {
      getAgent,
      getMCPServerTools: jest.fn(),
    };
    const req = {
      user: { id: 'user-1' },
      body: {
        additionalModelRequestFields: { appId: 5 },
        instructions: 'Case context: matter-5.',
      },
    };

    const result = await loadAgent(
      {
        req,
        agent_id: 'agent_case_context',
        endpoint: 'openai',
        model_parameters: { model: 'gpt-4o' } as AgentModelParameters,
      },
      deps,
    );

    expect(GeneratedPrompts.resolveResponseAppInstructions).toHaveBeenCalledWith(5);
    await expect(resolveResponseAppInstructionsForRequest(req, 5)).resolves.toBe(APP_PROMPT);
    expect(GeneratedPrompts.resolveResponseAppInstructions).toHaveBeenCalledTimes(1);
    expect(result?.instructions).toBe(APP_PROMPT);
    expect(result?.additional_instructions).toBe(
      'Stored author instructions.\n\nCase context: matter-5.',
    );
  });

  test('loads the app prompt from forwarded appId for ephemeral agents', async () => {
    const deps: LoadAgentDeps = {
      getAgent: jest.fn(),
      getMCPServerTools: jest.fn(),
    };

    const result = await loadAgent(
      {
        req: {
          user: { id: 'user-1' },
          body: {
            additionalModelRequestFields: { appId: 4 },
            instructions: 'Task context: matter-4.',
          },
        },
        agent_id: Constants.EPHEMERAL_AGENT_ID as string,
        endpoint: 'openai',
        model_parameters: { model: 'gpt-4o' } as AgentModelParameters,
      },
      deps,
    );

    expect(GeneratedPrompts.resolveResponseAppInstructions).toHaveBeenCalledWith(4);
    expect(result?.instructions).toBe(APP_PROMPT);
    expect(result?.additional_instructions).toBe('Task context: matter-4.');
  });

  test('keeps the repository app prompt when callers supply alternate instructions', async () => {
    const prompt = APP_PROMPT;
    const deps: LoadAgentDeps = {
      getAgent: jest.fn(async () => makeAgent()),
      getMCPServerTools: jest.fn(),
    };

    const result = await loadAgent(
      {
        req: {
          user: { id: 'user-1' },
          body: { appId: 2, instructions: 'Caller replacement instructions.' },
        },
        agent_id: 'agent_case_context',
        endpoint: 'openai',
        model_parameters: { model: 'gpt-4o' } as AgentModelParameters,
      },
      deps,
    );

    expect(result?.instructions).toBe(prompt);
    expect(result?.additional_instructions).toBe(
      'Stored author instructions.\n\nCaller replacement instructions.',
    );
  });

  test('ignores blank request instructions and leaves dynamic context unchanged', async () => {
    const agent = makeAgent({ additional_instructions: 'Existing dynamic context.' });
    const deps: LoadAgentDeps = {
      getAgent: jest.fn(async () => agent),
      getMCPServerTools: jest.fn(),
    };

    const result = await loadAgent(makeParams('   '), deps);

    expect(result?.additional_instructions).toBe('Existing dynamic context.');
    expect(result?.instructions).toBe('Stored author instructions.');
  });
});

describe('loadAgent Bedrock routing', () => {
  const load = () => {
    const params = makeParams();
    const config = { endpoints: { agents: { bedrockModel: 'us.openai.gpt-5.6-luna' } } };
    return loadAgent({ ...params, req: { ...params.req, config } } as unknown as LoadAgentParams, {
      getAgent: jest.fn(async () => makeAgent({ provider: 'openAI' })),
      getMCPServerTools: jest.fn(),
    });
  };

  test('runs the agent on Bedrock in the old AWS account', async () => {
    mockIsBedrockAllowed.mockResolvedValueOnce(true);
    expect(await load()).toMatchObject({ provider: 'bedrock', model: 'us.openai.gpt-5.6-luna' });
  });

  test('keeps the agent on its own provider in any other account', async () => {
    mockIsBedrockAllowed.mockResolvedValueOnce(false);
    expect(await load()).toMatchObject({ provider: 'openAI', model: 'gpt-4o' });
  });
});
