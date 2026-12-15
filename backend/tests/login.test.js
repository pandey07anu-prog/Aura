const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const JWT_SECRET =
  process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
process.env.JWT_SECRET = JWT_SECRET;

const User = require('../models/User');
const emailService = require('../services/emailService');
const authService = require('../services/authService');
const { authenticateToken } = require('../middleware/auth');

function hashOtp(otp) {
  return crypto.createHash('sha256').update(String(otp)).digest('hex');
}

describe('Login Feature Unit Tests', () => {
  let origFindOne;
  let origFindById;
  let origSendLoginOtpEmail;
  let mockUser;
  let sentOtps;

  beforeEach(async () => {
    origFindOne = User.findOne;
    origFindById = User.findById;
    origSendLoginOtpEmail = emailService.sendLoginOtpEmail;

    const passwordHash = await bcrypt.hash('Password@123', 10);
    mockUser = {
      _id: { toString: () => '65f1a2b3c4d5e6f7a8b9c0d1' },
      fullName: 'Laviza Munjal',
      email: 'laviza@aurafinance.com',
      password: passwordHash,
      role: 'ROLE_USER',
      status: 'ACTIVE',
      emailVerified: true,
      loginOtp: null,
      loginOtpExpiresAt: null,
      loginOtpAttempts: 0,
      lastLoginAt: null,
      createdAt: new Date('2026-10-01T00:00:00.000Z'),
      updatedAt: new Date('2026-10-01T00:00:00.000Z'),
      saveCount: 0,
      async save() {
        this.saveCount += 1;
        return this;
      }
    };

    sentOtps = [];

    User.findOne = async ({ email }) => {
      if (email === mockUser.email) {
        return mockUser;
      }
      return null;
    };

    User.findById = async (id) => {
      if (id === mockUser._id.toString()) {
        return mockUser;
      }
      return null;
    };

    emailService.sendLoginOtpEmail = async (to, fullName, otp) => {
      sentOtps.push({ to, fullName, otp });
      return { delivered: true, mode: 'mock' };
    };
  });

  afterEach(() => {
    User.findOne = origFindOne;
    User.findById = origFindById;
    emailService.sendLoginOtpEmail = origSendLoginOtpEmail;
  });

  it('1. Rejects unknown email, wrong bcrypt password, suspended, and unverified accounts', async () => {
    await assert.rejects(
      () => authService.login({ email: 'unknown@aurafinance.com', password: 'Password@123' }),
      { statusCode: 400, message: 'Invalid email or password' }
    );

    await assert.rejects(
      () => authService.login({ email: 'laviza@aurafinance.com', password: 'WrongPassword!' }),
      { statusCode: 400, message: 'Invalid email or password' }
    );

    mockUser.status = 'SUSPENDED';
    await assert.rejects(
      () => authService.login({ email: 'laviza@aurafinance.com', password: 'Password@123' }),
      { statusCode: 400, message: 'Your account is currently suspended. Please contact administrator support.' }
    );

    mockUser.status = 'ACTIVE';
    mockUser.emailVerified = false;
    await assert.rejects(
      () => authService.login({ email: 'laviza@aurafinance.com', password: 'Password@123' }),
      { statusCode: 400, message: 'Please verify your email address using your registration OTP before signing in.' }
    );

    assert.equal(sentOtps.length, 0);
  });

  it('2. Verifies bcrypt password, generates hashed 6-digit login OTP, and dispatches email', async () => {
    const result = await authService.login({
      email: '  LAVIZA@AuraFinance.com  ',
      password: 'Password@123'
    });

    assert.equal(result.requiresOtp, true);
    assert.equal(result.email, 'laviza@aurafinance.com');
    assert.equal(result.expiresInMinutes, 10);
    assert.equal(sentOtps.length, 1);
    assert.match(sentOtps[0].otp, /^\d{6}$/);
    assert.equal(mockUser.loginOtp, hashOtp(sentOtps[0].otp));
    assert.notEqual(mockUser.loginOtp, sentOtps[0].otp);
    assert.equal(mockUser.loginOtpAttempts, 0);
    assert.ok(mockUser.loginOtpExpiresAt instanceof Date);
    assert.ok(mockUser.loginOtpExpiresAt.getTime() > Date.now());
    assert.equal(mockUser.saveCount, 1);
  });

  it('3. Rejects malformed, wrong, expired, and brute-forced login OTPs', async () => {
    await authService.login({ email: 'laviza@aurafinance.com', password: 'Password@123' });

    await assert.rejects(
      () => authService.verifyLoginOtp({ email: 'laviza@aurafinance.com', otp: '12ab' }),
      { statusCode: 400, message: 'Please enter a valid 6-digit login OTP' }
    );

    const wrongOtp = sentOtps[0].otp === '000000' ? '111111' : '000000';
    await assert.rejects(
      () => authService.verifyLoginOtp({ email: 'laviza@aurafinance.com', otp: wrongOtp }),
      { statusCode: 400, message: 'Invalid 6-digit login OTP' }
    );
    assert.equal(mockUser.loginOtpAttempts, 1);

    mockUser.loginOtpExpiresAt = new Date(Date.now() - 1000);
    await assert.rejects(
      () => authService.verifyLoginOtp({ email: 'laviza@aurafinance.com', otp: sentOtps[0].otp }),
      { statusCode: 400, message: 'Login OTP has expired. Please request a new code.' }
    );

    mockUser.loginOtpExpiresAt = new Date(Date.now() + 60000);
    mockUser.loginOtpAttempts = 5;
    await assert.rejects(
      () => authService.verifyLoginOtp({ email: 'laviza@aurafinance.com', otp: sentOtps[0].otp }),
      { statusCode: 400, message: 'Too many invalid OTP attempts. Please sign in again.' }
    );
    assert.equal(mockUser.loginOtp, null);
    assert.equal(mockUser.loginOtpExpiresAt, null);
    assert.equal(mockUser.loginOtpAttempts, 0);
  });

  it('4. Resends a fresh 6-digit login OTP and resets attempt counter', async () => {
    await assert.rejects(
      () => authService.resendLoginOtp({ email: 'laviza@aurafinance.com' }),
      { statusCode: 400, message: 'Please sign in with your email and password first.' }
    );

    await authService.login({ email: 'laviza@aurafinance.com', password: 'Password@123' });
    mockUser.loginOtpAttempts = 3;

    await authService.resendLoginOtp({ email: 'laviza@aurafinance.com' });

    assert.equal(sentOtps.length, 2);
    assert.match(sentOtps[1].otp, /^\d{6}$/);
    assert.equal(mockUser.loginOtp, hashOtp(sentOtps[1].otp));
    assert.equal(mockUser.loginOtpAttempts, 0);
    assert.ok(mockUser.loginOtpExpiresAt.getTime() > Date.now());
  });

  it('5. Verifies valid login OTP, issues signed JWT token, and authenticates middleware', async () => {
    await authService.login({ email: 'laviza@aurafinance.com', password: 'Password@123' });
    const otp = sentOtps[0].otp;

    const authResponse = await authService.verifyLoginOtp({
      email: 'laviza@aurafinance.com',
      otp
    });

    assert.equal(authResponse.requiresOtp, false);
    assert.equal(authResponse.type, 'Bearer');
    assert.ok(authResponse.token);
    assert.equal(authResponse.user.id, mockUser._id.toString());
    assert.equal(authResponse.user.email, 'laviza@aurafinance.com');
    assert.equal(authResponse.user.role, 'ROLE_USER');
    assert.equal(mockUser.loginOtp, null);
    assert.equal(mockUser.loginOtpExpiresAt, null);
    assert.equal(mockUser.loginOtpAttempts, 0);
    assert.ok(mockUser.lastLoginAt instanceof Date);

    const decoded = jwt.verify(authResponse.token, JWT_SECRET);
    assert.equal(decoded.sub, mockUser._id.toString());
    assert.equal(decoded.email, 'laviza@aurafinance.com');
    assert.equal(decoded.role, 'ROLE_USER');

    let nextCalled = false;
    const req = { headers: { authorization: `Bearer ${authResponse.token}` } };
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      }
    };

    await authenticateToken(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.equal(req.user.email, 'laviza@aurafinance.com');
  });
});
