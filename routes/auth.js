const express = require('express');
const router = express.Router();
const {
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
} = require('../controllers/authController');
const { protect, authorize } = require('../middleware/auth');

// auth routes
router.post('/register', register);
router.post('/login', login);
router.post('/forgot/password', forgotPassword);
router.post('/user/verify', userVerify);
router.post('/reset/password', resetPassword);   // ?token= via query
router.get('/me', protect, getMe);

// user routes (all protected)
router.get('/user/profile', protect, getUserProfile);
router.patch('/user/profile', protect, updateUserProfile);
router.patch('/user/change/password', protect, changePassword);
router.patch('/user/change/password/by/admin/:id', protect, authorize('admin'), adminChangeUserPassword);

module.exports = router;
