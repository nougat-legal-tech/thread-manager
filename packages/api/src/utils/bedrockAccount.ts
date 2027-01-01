/** Owner decision 2026-12-31: Bedrock may be used on the old AWS account only. */
export const BEDROCK_ALLOWED_ACCOUNT_ID = '730335261767';

const ECS_CREDENTIALS_HOST = 'http://169.254.170.2';
const ROLE_ACCOUNT = /^arn:aws[a-z-]*:(?:iam|sts)::(\d{12}):/;

/** Credentials that would be used ahead of the task role, whose account is not known. */
const STATIC_CREDENTIAL_VARS = [
  'AWS_ACCESS_KEY_ID',
  'AWS_PROFILE',
  'BEDROCK_AWS_ACCESS_KEY_ID',
  'BEDROCK_AWS_PROFILE',
  'BEDROCK_AWS_BEARER_TOKEN',
  'AWS_BEARER_TOKEN_BEDROCK',
] as const;

let taskRoleAccountId: string | undefined;

async function resolveTaskRoleAccountId(): Promise<string | undefined> {
  const relativeUri = process.env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI?.trim();
  if (!relativeUri) {
    return undefined;
  }
  if (!taskRoleAccountId) {
    const response = await fetch(`${ECS_CREDENTIALS_HOST}${relativeUri}`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      return undefined;
    }
    const body = (await response.json()) as { RoleArn?: string };
    taskRoleAccountId = ROLE_ACCOUNT.exec(body.RoleArn ?? '')?.[1];
  }
  return taskRoleAccountId;
}

/**
 * True only when the task role that signs (and pays for) Bedrock calls belongs to the
 * old AWS account. Any other account, any other host, and any account that cannot be
 * verified are refused. Only a verified account is cached, so a failed lookup is retried.
 */
export async function isBedrockAllowedForAccount(): Promise<boolean> {
  if (['1', 'true', 'yes'].includes((process.env.BEDROCK_DISABLED ?? '').trim().toLowerCase())) {
    return false;
  }
  if (STATIC_CREDENTIAL_VARS.some((name) => process.env[name]?.trim())) {
    return false;
  }
  try {
    return (await resolveTaskRoleAccountId()) === BEDROCK_ALLOWED_ACCOUNT_ID;
  } catch {
    return false;
  }
}
