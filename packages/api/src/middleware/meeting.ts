import jwt from 'jsonwebtoken';
import type { JwtPayload } from 'jsonwebtoken';

const MEETING_GRANT_ISSUER = 'vienna-meeting';
const MEETING_GRANT_AUDIENCE = 'vienna-chatbot';
const MEETING_GRANT_PURPOSE = 'meeting_turn';
const MEETING_GRANT_MAX_AGE_SECONDS = 5 * 60;

export const MEETING_GRANT_HEADER = 'x-vienna-meeting-retention';

/** The request surface needed to recognize a meeting call; Express `Request` satisfies it. */
export interface MeetingGrantRequest {
  get(name: string): string | undefined;
  user?: { id?: string | { toString(): string }; _id?: string | { toString(): string } };
}

const requestUserId = (request: MeetingGrantRequest): string =>
  String(request.user?.id ?? request.user?._id ?? '');

const isMeetingGrant = (claims: string | JwtPayload, userId: string): boolean => {
  if (typeof claims === 'string') {
    return false;
  }
  const issuedAt = Number(claims.iat);
  const expiresAt = Number(claims.exp);
  return (
    claims.purpose === MEETING_GRANT_PURPOSE &&
    claims.grantVersion === 1 &&
    Array.isArray(claims.capabilities) &&
    claims.capabilities.length === 1 &&
    claims.capabilities[0] === 'agent_turn' &&
    String(claims.sub ?? '') === userId &&
    Number.isInteger(issuedAt) &&
    Number.isInteger(expiresAt) &&
    expiresAt > issuedAt &&
    expiresAt - issuedAt <= MEETING_GRANT_MAX_AGE_SECONDS
  );
};

/**
 * True when the request carries a Vienna meeting grant that Django signed for the
 * authenticated user. Meeting turns come from Django's server, not a browser, so the
 * browser User-Agent check does not apply to them. This only recognizes the caller;
 * the route's own meeting middleware still enforces the grant's full binding.
 */
export function isSignedMeetingRequest(
  request: MeetingGrantRequest,
  secret: string | undefined,
): boolean {
  const grant = request.get(MEETING_GRANT_HEADER);
  const userId = requestUserId(request);
  if (!grant || !secret || !userId) {
    return false;
  }
  try {
    const claims = jwt.verify(grant, secret, {
      algorithms: ['HS256'],
      audience: MEETING_GRANT_AUDIENCE,
      issuer: MEETING_GRANT_ISSUER,
    });
    return isMeetingGrant(claims, userId);
  } catch {
    return false;
  }
}
