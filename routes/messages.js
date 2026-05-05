const express = require('express');
const router = express.Router();
const multer = require('multer');
const {
  sendMessage,
  getComplaintMessages,
  getUnreadCount,
  getContacts,
  getDirectMessages,
} = require('../controllers/messageController');
const { protect } = require('../middleware/auth');

const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const isImage = file.mimetype.startsWith('image/');
    const isVideo = file.mimetype.startsWith('video/');
    if (isImage || isVideo) return cb(null, true);
    return cb(new Error('Only image or video files are allowed'));
  },
});

router.post('/', protect, chatUpload.single('attachment'), sendMessage);
router.get('/unread-count', protect, getUnreadCount);
router.get('/contacts', protect, getContacts);
router.get('/direct/:userId', protect, getDirectMessages);
router.get('/complaint/:complaintId', protect, getComplaintMessages);

module.exports = router;
