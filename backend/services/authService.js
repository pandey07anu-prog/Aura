const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const User = require('../models/User');
const emailService = require('./emailService');
const notificationService = require('./notificationService');
const { BadRequestError, ConflictError, NotFoundError } = require('../middleware/errorHandler');

const baseUrl = process.env.APP_BASE_URL || 'http://localhost:5173';
const LOGIN_OTP_EXPIRY_MINUTES = 10;
const MAX_LOGIN_OTP_ATTEMPTS = 5;

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is required');
  }
  return secret;
}

function generateSixDigitOtp() {
  return crypto.randomInt(100000, 1000000).toString();
}

function hashOtp(otp) {
  return crypto.createHash('sha256').update(String(otp)).digest('hex');
}

function buildUserSummary(user) {
  return {
    id: user._id.toString(),
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt ? user.createdAt.toISOString() : null,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null
  };
}

function generateToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      role: user.role
    },
    getJwtSecret(),
    { expiresIn: '24h' }
  );
}

// Yahan MongoDB se user ki unique ID lekar string mein convert karte hain aur
//  token mein store karte hain.

// sub ka matlab Subject hai, jo batata hai ki token kis user ka hai.

// User ki email token mein store karte hain.

// role token mein store karte hain.

// role → User ka role store karta hai.

// “Sir, JWT Secret ek secret key hai, jo token ko secure banati hai. Agar koi token mein changes karta hai
// , toh verification fail ho jaati hai.”

// Token ki validity 24 hours set kar rahe hain. 24 hours ke baad token expire ho jayega.

async function register(request) {
  if (request.password !== request.confirmPassword) {
    throw new BadRequestError('Passwords do not match');
  }

  const email = (request.email || '').trim().toLowerCase();
  const fullName = (request.fullName || '').trim();

  if (!fullName || fullName.length < 2 || fullName.length > 100) {
    throw new BadRequestError('Full name must be between 2 and 100 characters');
  }

  if (!request.password || request.password.length < 6) {
    throw new BadRequestError('Password must be at least 6 characters');
  }

  const existingUser = await User.findOne({ email });
  let user;

  if (existingUser) {
    if (existingUser.emailVerified) {
      throw new ConflictError('An account with this email address already exists');
    }
    existingUser.fullName = fullName;
    existingUser.password = await bcrypt.hash(request.password, 10);
    existingUser.emailVerified = true;
    existingUser.verificationOtp = null;
    existingUser.verificationOtpExpiresAt = null;
    existingUser.lastLoginAt = new Date();
    existingUser.updatedAt = new Date();
    user = await existingUser.save();
  } else {
    const hashedPassword = await bcrypt.hash(request.password, 10);
    user = await User.create({
      fullName,
      email,
      password: hashedPassword,
      role: 'ROLE_USER',
      status: 'ACTIVE',
      emailVerified: true,
      verificationOtp: null,
      verificationOtpExpiresAt: null,
      lastLoginAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date()
    });
  }

  await notificationService.createNotification(
    user._id.toString(),
    'Welcome to AURA Finance',
    'Your account has been established and your private financial ledger is active.',
    'SYSTEM'
  );

  const token = generateToken(user);
  return {
    token,
    type: 'Bearer',
    user: buildUserSummary(user),
    requiresVerification: false
  };
}

async function verifyOtp(request) {
  const email = (request.email || '').trim().toLowerCase();
  const user = await User.findOne({ email });
  if (!user) {
    throw new BadRequestError('No registration found for this email address');
  }

  if (user.emailVerified) {
    const token = generateToken(user);
    return {
      token,
      type: 'Bearer',
      user: buildUserSummary(user),
      requiresVerification: false
    };
  }

  const otp = (request.otp || '').trim();
  if (!user.verificationOtp || user.verificationOtp !== otp) {
    throw new BadRequestError('Invalid 6-digit verification code');
  }

  if (!user.verificationOtpExpiresAt || user.verificationOtpExpiresAt < new Date()) {
    throw new BadRequestError('Verification code has expired. Please request a new code.');
  }

  user.emailVerified = true;
  user.verificationOtp = null;
  user.verificationOtpExpiresAt = null;
  user.lastLoginAt = new Date();
  user.updatedAt = new Date();
  await user.save();

  await notificationService.createNotification(
    user._id.toString(),
    'Welcome to AURA Finance',
    'Your email has been verified and your private financial ledger is active.',
    'SYSTEM'
  );

  const token = generateToken(user);
  return {
    token,
    type: 'Bearer',
    user: buildUserSummary(user),
    requiresVerification: false
  };
}

async function resendOtp(request) {
  const email = (request.email || '').trim().toLowerCase();
  const user = await User.findOne({ email });
  if (!user) {
    throw new BadRequestError('No account found with this email address');
  }

  if (user.emailVerified) {
    throw new BadRequestError('Your email address is already verified. Please sign in.');
  }

  const otp = String(Math.floor(100000 + Math.random() * 900000));
  user.verificationOtp = otp;
  const expiresAt = new Date();
  expiresAt.setMinutes(expiresAt.getMinutes() + 10);
  user.verificationOtpExpiresAt = expiresAt;
  user.updatedAt = new Date();
  await user.save();

  console.log(`>>> RESENT 6-DIGIT OTP FOR ${user.email}: ${otp} <<<`);
  emailService.sendRegistrationOtpEmail(user.email, user.fullName, otp);
}

async function login(request) {
  const email = (request.email || '').trim().toLowerCase();
  const user = await User.findOne({ email });
  if (!user) {
    throw new BadRequestError('Invalid email or password');
  }

  const match = await bcrypt.compare(request.password || '', user.password);
  if (!match) {
    throw new BadRequestError('Invalid email or password');
  }

  if (user.status === 'SUSPENDED') {
    throw new BadRequestError('Your account is currently suspended. Please contact administrator support.');
  }

  if (user.emailVerified === false) {
    throw new BadRequestError('Please verify your email address using your registration OTP before signing in.');
  }

  const otp = generateSixDigitOtp();
  user.loginOtp = hashOtp(otp);
  user.loginOtpExpiresAt = new Date(Date.now() + LOGIN_OTP_EXPIRY_MINUTES * 60 * 1000);
  user.loginOtpAttempts = 0;
  user.updatedAt = new Date();
  await user.save();

  if (process.env.MAIL_ENABLED !== 'true' && !process.env.BREVO_API_KEY && !process.env.RESEND_API_KEY) {
    console.log(`>>> LOGIN 6-DIGIT OTP FOR ${user.email}: ${otp} <<<`);
  }
  await emailService.sendLoginOtpEmail(user.email, user.fullName, otp, { throwOnError: true });

  return {
    requiresOtp: true,
    email: user.email,
    expiresInMinutes: LOGIN_OTP_EXPIRY_MINUTES
  };
}

async function verifyLoginOtp(request) {
  const email = (request.email || '').trim().toLowerCase();
  const otp = (request.otp || '').trim();

  if (!email || !/^\d{6}$/.test(otp)) {
    throw new BadRequestError('Please enter a valid 6-digit login OTP');
  }

  const user = await User.findOne({ email });
  if (!user) {
    throw new BadRequestError('Invalid or expired login OTP');
  }

  if (user.status === 'SUSPENDED') {
    throw new BadRequestError('Your account is currently suspended. Please contact administrator support.');
  }

  if (user.emailVerified === false) {
    throw new BadRequestError('Please verify your email address using your registration OTP before signing in.');
  }

  if (!user.loginOtp || !user.loginOtpExpiresAt) {
    throw new BadRequestError('No active login OTP found. Please sign in again.');
  }

  if ((user.loginOtpAttempts || 0) >= MAX_LOGIN_OTP_ATTEMPTS) {
    user.loginOtp = null;
    user.loginOtpExpiresAt = null;
    user.loginOtpAttempts = 0;
    user.updatedAt = new Date();
    await user.save();
    throw new BadRequestError('Too many invalid OTP attempts. Please sign in again.');
  }

  if (user.loginOtpExpiresAt < new Date()) {
    throw new BadRequestError('Login OTP has expired. Please request a new code.');
  }

  if (hashOtp(otp) !== user.loginOtp) {
    user.loginOtpAttempts = (user.loginOtpAttempts || 0) + 1;
    user.updatedAt = new Date();
    await user.save();
    throw new BadRequestError('Invalid 6-digit login OTP');
  }

  user.loginOtp = null;
  user.loginOtpExpiresAt = null;
  user.loginOtpAttempts = 0;
  user.lastLoginAt = new Date();
  user.updatedAt = new Date();
  await user.save();

  const token = generateToken(user);
  return {
    token,
    type: 'Bearer',
    user: buildUserSummary(user),
    requiresOtp: false
  };
}

async function resendLoginOtp(request) {
  const email = (request.email || '').trim().toLowerCase();
  if (!email) {
    throw new BadRequestError('Email address is required');
  }

  const user = await User.findOne({ email });
  if (!user) {
    throw new BadRequestError('No account found with this email address');
  }

  if (user.status === 'SUSPENDED') {
    throw new BadRequestError('Your account is currently suspended. Please contact administrator support.');
  }

  if (user.emailVerified === false) {
    throw new BadRequestError('Please verify your email address using your registration OTP before signing in.');
  }

  if (!user.loginOtp) {
    throw new BadRequestError('Please sign in with your email and password first.');
  }

  const otp = generateSixDigitOtp();
  user.loginOtp = hashOtp(otp);
  user.loginOtpExpiresAt = new Date(Date.now() + LOGIN_OTP_EXPIRY_MINUTES * 60 * 1000);
  user.loginOtpAttempts = 0;
  user.updatedAt = new Date();
  await user.save();

  if (process.env.MAIL_ENABLED !== 'true' && !process.env.BREVO_API_KEY && !process.env.RESEND_API_KEY) {
    console.log(`>>> RESENT LOGIN 6-DIGIT OTP FOR ${user.email}: ${otp} <<<`);
  }
  await emailService.sendLoginOtpEmail(user.email, user.fullName, otp, { throwOnError: true });
}

async function forgotPassword(request) {
  const email = (request.email || '').trim().toLowerCase();
  const user = await User.findOne({ email });
  if (user) {
    const token = uuidv4();
    user.resetPasswordToken = token;
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 1);
    user.resetPasswordExpiresAt = expiresAt;
    await user.save();

    const resetLink = `${baseUrl}/reset-password?token=${token}`;
    emailService.sendPasswordResetEmail(user.email, user.fullName, resetLink);

    await notificationService.createNotification(
      user._id.toString(),
      'Password Reset Requested',
      'A password reset request was initiated for your account. If this was not you, please secure your account.',
      'SYSTEM'
    );
  }
}

async function resetPassword(request) {
  if (request.newPassword !== request.confirmPassword) {
    throw new BadRequestError('Passwords do not match');
  }

  if (!request.newPassword || request.newPassword.length < 6) {
    throw new BadRequestError('Password must be at least 6 characters');
  }

  const user = await User.findOne({ resetPasswordToken: request.token });
  if (!user) {
    throw new BadRequestError('Invalid or expired password reset token');
  }

  if (!user.resetPasswordExpiresAt || user.resetPasswordExpiresAt < new Date()) {
    throw new BadRequestError('Password reset token has expired. Please request a new one.');
  }

  user.password = await bcrypt.hash(request.newPassword, 10);
  user.resetPasswordToken = null;
  user.resetPasswordExpiresAt = null;
  user.updatedAt = new Date();
  await user.save();

  await notificationService.createNotification(
    user._id.toString(),
    'Password Successfully Updated',
    'Your account password was updated successfully. You can now use your new password to sign in.',
    'SYSTEM'
  );
}

async function changePassword(userId, request) {
  if (request.newPassword !== request.confirmPassword) {
    throw new BadRequestError('New passwords do not match');
  }

  if (!request.newPassword || request.newPassword.length < 6) {
    throw new BadRequestError('Password must be at least 6 characters');
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new NotFoundError(`User not found with id: ${userId}`);
  }

  const match = await bcrypt.compare(request.currentPassword || '', user.password);
  if (!match) {
    throw new BadRequestError('Current password does not match');
  }

  user.password = await bcrypt.hash(request.newPassword, 10);
  user.updatedAt = new Date();
  await user.save();

  await notificationService.createNotification(
    user._id.toString(),
    'Password Changed',
    'Your account password was updated successfully via Account Settings.',
    'SYSTEM'
  );
}

async function getCurrentUser(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new NotFoundError(`User not found with id: ${userId}`);
  }
  return buildUserSummary(user);
}

module.exports = {
  register,
  verifyOtp,
  resendOtp,
  login,
  verifyLoginOtp,
  resendLoginOtp,
  forgotPassword,
  resetPassword,
  changePassword,
  getCurrentUser,
  buildUserSummary
};
