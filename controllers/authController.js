const crypto = require('crypto');
const User = require('../models/User');
const { sendTokenResponse } = require('../utils/tokenUtils');
// You'll need a mailer utility — adjust import to match your project
const sendEmail = require('../utils/sendEmail');

/**
 * POST /api/auth/register
 */
const register = async (req, res, next) => {
  try {
    const { name, email, password, role, flatNumber, phone } = req.body;
    if (role && role !== 'pending_user') {
      return res.status(403).json({
        success: false,
        message: 'Self-registration role is managed by admin approval',
      });
    }

    const userExists = await User.findOne({ email });
    if (userExists) {
      return res.status(400).json({ success: false, message: 'Email already registered' });
    }

    const user = await User.create({ name, email, password, role: 'pending_user', flatNumber, phone });
    res.status(201).json({
      success: true,
      message: 'Registration submitted. Await admin approval before login.',
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/login
 */
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Please provide email and password' });
    }

    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    if (!user.isActive) {
      return res.status(401).json({ success: false, message: 'Account is deactivated. Contact admin.' });
    }
    if (user.role === 'pending_user') {
      return res.status(403).json({
        success: false,
        message: 'Your account is pending approval by admin',
      });
    }

    user.lastSeen = Date.now();
    await user.save({ validateBeforeSave: false });

    sendTokenResponse(user, 200, res);
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/forgot/password
 * Generates a reset token and emails it to the user
 */
const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ success: false, message: 'No user found with that email' });
    }

    // Generate raw token and store its hash on the user
    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetPasswordToken = crypto.createHash('sha256').update(resetToken).digest('hex');
    user.resetPasswordExpire = Date.now() + 10 * 60 * 1000; // 10 minutes
    await user.save({ validateBeforeSave: false });

    // Send the raw token to the client (via email in production)
    const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${resetToken}`;
    try {
      await sendEmail({
        to: user.email,
        subject: 'Password Reset Request',
        text: `Reset your password here: ${resetUrl}`,
      });
      res.status(200).json({ success: true, message: 'Reset link sent to email' });
    } catch (emailError) {
      // Rollback token fields if email fails
      user.resetPasswordToken = undefined;
      user.resetPasswordExpire = undefined;
      await user.save({ validateBeforeSave: false });
      return res.status(500).json({ success: false, message: 'Email could not be sent' });
    }
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/user/verify
 * Verifies the reset token is valid before showing the reset form
 */
const userVerify = async (req, res, next) => {
  try {
    const { token } = req.body;

    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpire: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid or expired token' });
    }

    res.status(200).json({ success: true, message: 'Token is valid' });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/reset/password?token=<rawToken>
 * Resets the password using the token from query params
 */
const resetPassword = async (req, res, next) => {
  try {
    const { token } = req.query; // matches frontend: params: { token }
    const { password } = req.body;
    if (!token) {
      return res.status(400).json({ success: false, message: 'Reset token is required' });
    }

    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpire: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid or expired token' });
    }

    user.password = password;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    await user.save();

    sendTokenResponse(user, 200, res);
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/auth/me
 */
const getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    res.status(200).json({ success: true, user });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/user/profile  ← matches frontend updateUserProfile & getUserProfile
 * GET  /api/user/profile
 */
const getUserProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    res.status(200).json({ success: true, user });
  } catch (error) {
    next(error);
  }
};

const updateUserProfile = async (req, res, next) => {
  try {
    const { name, phone, flatNumber, designation, avatar } = req.body;
    const updateData = {};
    if (name) updateData.name = name;
    if (phone) updateData.phone = phone;
    if (flatNumber) updateData.flatNumber = flatNumber;
    if (designation !== undefined) updateData.designation = designation;
    if (avatar !== undefined) updateData.avatar = avatar;

    if (req.user.role === 'staff') {
      const finalPhone = updateData.phone ?? req.user.phone;
      const finalDesignation = updateData.designation ?? req.user.designation;
      const finalAvatar = updateData.avatar ?? req.user.avatar;
      if (!finalPhone || !finalDesignation || !finalAvatar) {
        return res.status(400).json({
          success: false,
          message: 'Staff profile requires phone, designation, and profile picture',
        });
      }
    }

    const user = await User.findByIdAndUpdate(req.user._id, updateData, {
      new: true,
      runValidators: true,
    });

    res.status(200).json({ success: true, user });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/user/change/password  ← matches frontend changePassword
 */
const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    const user = await User.findById(req.user._id).select('+password');
    const isMatch = await user.comparePassword(currentPassword);

    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect' });
    }

    user.password = newPassword;
    await user.save();

    res.status(200).json({ success: true, message: 'Password updated successfully' });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/user/change/password/by/admin/:id  ← matches frontend adminChangeUserPassword
 */
const adminChangeUserPassword = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body;

    const user = await User.findById(id).select('+password');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    user.password = newPassword;
    await user.save();

    res.status(200).json({ success: true, message: 'Password updated by admin successfully' });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  register,
  login,
  forgotPassword,
  userVerify,
  resetPassword,
  getMe,
  getUserProfile,
  updateUserProfile,
  changePassword,
  adminChangeUserPassword,
};