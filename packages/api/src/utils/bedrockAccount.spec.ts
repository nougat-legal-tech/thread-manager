const ENV = { ...process.env };
const URI = '/v2/credentials/test';

async function allowed(roleArn?: string, env: Record<string, string> = {}, ok = true) {
  jest.resetModules();
  process.env = { ...env };
  const fetchMock = jest.fn().mockResolvedValue({ ok, json: async () => ({ RoleArn: roleArn }) });
  global.fetch = fetchMock as unknown as typeof fetch;
  const { isBedrockAllowedForAccount } = await import('./bedrockAccount');
  return {
    result: await isBedrockAllowedForAccount(),
    check: isBedrockAllowedForAccount,
    fetchMock,
  };
}

describe('isBedrockAllowedForAccount', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    process.env = { ...ENV };
    global.fetch = realFetch;
  });

  const ecs = { AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: URI };
  const oldRole = 'arn:aws:iam::730335261767:role/task';

  it('allows the old account and looks it up once', async () => {
    const { result, check, fetchMock } = await allowed(oldRole, ecs);
    expect(result).toBe(true);
    expect(await check()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`http://169.254.170.2${URI}`);
  });

  it.each(['596112339693', '621555632288', '111122223333'])('refuses account %s', async (id) => {
    expect((await allowed(`arn:aws:iam::${id}:role/task`, ecs)).result).toBe(false);
  });

  it('refuses an account it cannot verify, and asks again', async () => {
    const { result, check, fetchMock } = await allowed(undefined, ecs, false);
    expect(result).toBe(false);
    fetchMock.mockRejectedValueOnce(new Error('timeout'));
    expect(await check()).toBe(false);
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ RoleArn: oldRole }) });
    expect(await check()).toBe(true);
  });

  it('refuses hosts without an AWS task role', async () => {
    expect((await allowed(oldRole)).result).toBe(false);
    expect((await allowed(oldRole, { AWS_ACCOUNT_ID: '730335261767' })).result).toBe(false);
  });

  it('refuses static credentials and the off switch', async () => {
    expect((await allowed(oldRole, { ...ecs, BEDROCK_AWS_ACCESS_KEY_ID: 'x' })).result).toBe(false);
    expect((await allowed(oldRole, { ...ecs, BEDROCK_DISABLED: 'true' })).result).toBe(false);
  });
});
