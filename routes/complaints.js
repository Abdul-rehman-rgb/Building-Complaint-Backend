const express = require('express');
const router = express.Router();
const {
  createComplaint,
  getComplaints,
  getComplaint,
  updateStatus,
  assignComplaint,
  deleteComplaint,
  getStats,
  submitFeedback,
} = require('../controllers/complaintController');
const { protect, authorize } = require('../middleware/auth');
const { upload } = require('../config/cloudinary');

router.get('/stats/overview', protect, authorize('admin'), getStats);

router
  .route('/')
  .get(protect, getComplaints)
  .post(protect, authorize('resident', 'admin'), upload.array('images', 5), createComplaint);

router
  .route('/:id')
  .get(protect, getComplaint)
  .delete(protect, deleteComplaint);

router.put('/:id/status', protect, authorize('staff', 'admin'), updateStatus);
router.put('/:id/assign', protect, authorize('admin'), assignComplaint);
router.put('/:id/feedback', protect, authorize('resident'), submitFeedback);

module.exports = router;
