import {
  AGENT_TRIGGER_SCOPE,
  generateAgentTriggerToken,
  generateRagScopedToken,
  generateShortLivedToken,
  isAgentTriggerRequest,
} from './jwt';

function request(token: string, marker = true) {
  return {
    headers: {
      ...(marker && { 'x-lc-agent-trigger': '1' }),
      authorization: `Bearer ${token}`,
    },
  };
}

describe('agent trigger identity', () => {
  const original = process.env.JWT_SECRET;

  beforeAll(() => {
    process.env.JWT_SECRET = 'test-secret';
  });

  afterAll(() => {
    if (original == null) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = original;
    }
  });

  it('recognizes only a signed trigger scope with its transport marker', () => {
    const trigger = generateAgentTriggerToken('user-1');
    const ordinary = generateShortLivedToken('user-1');

    expect(isAgentTriggerRequest(request(trigger))).toBe(true);
    expect(isAgentTriggerRequest(request(trigger, false))).toBe(false);
    expect(isAgentTriggerRequest(request(ordinary))).toBe(false);
    expect(isAgentTriggerRequest(request('invalid'))).toBe(false);
  });

  it('uses the dedicated trigger scope without changing ordinary tokens', () => {
    const trigger = generateAgentTriggerToken('user-1');
    const payload = JSON.parse(Buffer.from(trigger.split('.')[1], 'base64url').toString()) as {
      id: string;
      scope: string;
    };

    expect(payload).toMatchObject({ id: 'user-1', scope: AGENT_TRIGGER_SCOPE });
    expect(generateShortLivedToken('user-1')).not.toBe(trigger);
  });

  it('binds a short-lived RAG token to one authorized entity', () => {
    const token = generateRagScopedToken('user-1', 'agent-1');
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as {
      id: string;
      rag_scope: string;
      rag_entity_id: string;
    };

    expect(payload).toMatchObject({
      id: 'user-1',
      rag_scope: 'entity',
      rag_entity_id: 'agent-1',
    });
  });
});
