import { JwtAuthGuard } from '../src/common/guards/auth.guard';

const config = { get: () => 'test-access-secret' } as any;
const context = {
  switchToHttp: () => ({
    getRequest: () => ({ headers: { authorization: 'Bearer test-token' } }),
  }),
} as any;

describe('JwtAuthGuard failure classification', () => {
  it('reports JWT verification failures as unauthorized before querying the user', async () => {
    const jwtError = Object.assign(new Error('invalid signature'), {
      name: 'JsonWebTokenError',
    });
    const jwt = { verifyAsync: jest.fn().mockRejectedValue(jwtError) };
    const db = { user: { findUnique: jest.fn() } };
    const guard = new JwtAuthGuard(jwt as any, config, undefined, undefined, db as any);

    await expect(guard.canActivate(context)).rejects.toThrow(
      'Token is invalid or expired',
    );
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });

  it('does not misreport Redis failures as invalid tokens', async () => {
    const redis = {
      isTokenBlacklisted: jest
        .fn()
        .mockRejectedValue(new Error('Redis unavailable')),
    };
    const jwt = { verifyAsync: jest.fn() };
    const guard = new JwtAuthGuard(jwt as any, config, redis as any);

    await expect(guard.canActivate(context)).rejects.toThrow('Redis unavailable');
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
  });
});
