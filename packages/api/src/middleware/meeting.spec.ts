import jwt from 'jsonwebtoken';
import type { MeetingGrantRequest } from './meeting';
import { MEETING_GRANT_HEADER, isSignedMeetingRequest } from './meeting';

const SECRET = 'test-chat-secret';
const USER_ID = 'user-1';

const grant = (claims: Record<string, unknown> = {}, secret = SECRET, expiresIn = 300): string =>
  jwt.sign(
    {
      purpose: 'meeting_turn',
      grantVersion: 1,
      capabilities: ['agent_turn'],
      sub: USER_ID,
      ...claims,
    },
    secret,
    { algorithm: 'HS256', issuer: 'vienna-meeting', audience: 'vienna-chatbot', expiresIn },
  );

const request = (token?: string, userId: string | null = USER_ID): MeetingGrantRequest => ({
  get: (name: string) => (name.toLowerCase() === MEETING_GRANT_HEADER ? token : undefined),
  user: userId ? { id: userId } : undefined,
});

describe('isSignedMeetingRequest', () => {
  it('recognizes a grant Django signed for the authenticated user', () => {
    expect(isSignedMeetingRequest(request(grant()), SECRET)).toBe(true);
  });

  it('accepts the user id from _id', () => {
    const req: MeetingGrantRequest = { get: () => grant(), user: { _id: USER_ID } };
    expect(isSignedMeetingRequest(req, SECRET)).toBe(true);
  });

  it.each([
    ['no grant header', request(undefined)],
    ['no authenticated user', request(grant(), null)],
    ['a grant for another user', request(grant({ sub: 'user-2' }))],
    ['a grant signed with another secret', request(grant({}, 'other-secret'))],
    ['a grant for another purpose', request(grant({ purpose: 'approval' }))],
    ['a grant with extra capabilities', request(grant({ capabilities: ['agent_turn', 'admin'] }))],
    ['a grant of another version', request(grant({ grantVersion: 2 }))],
    ['a grant valid for longer than five minutes', request(grant({}, SECRET, 3600))],
    ['an expired grant', request(grant({}, SECRET, -10))],
    ['a malformed grant', request('not-a-jwt')],
  ])('rejects %s', (_label, req) => {
    expect(isSignedMeetingRequest(req, SECRET)).toBe(false);
  });

  it('rejects every grant when the secret is not configured', () => {
    expect(isSignedMeetingRequest(request(grant()), undefined)).toBe(false);
  });

  it('rejects a grant with the wrong issuer', () => {
    const token = jwt.sign(
      { purpose: 'meeting_turn', grantVersion: 1, capabilities: ['agent_turn'], sub: USER_ID },
      SECRET,
      { algorithm: 'HS256', issuer: 'someone-else', audience: 'vienna-chatbot', expiresIn: 300 },
    );
    expect(isSignedMeetingRequest(request(token), SECRET)).toBe(false);
  });
});
