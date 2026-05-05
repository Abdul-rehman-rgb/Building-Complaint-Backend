const Message = require('../models/Message');
const Complaint = require('../models/Complaint');
const User = require('../models/User');
const { cloudinary } = require('../config/cloudinary');

const parsePositiveInt = (value, fallback, max = 100) => {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
};

const canDirectChat = (senderRole, receiverRole) => {
  if (senderRole === 'admin') return receiverRole === 'staff' || receiverRole === 'resident';
  if (senderRole === 'staff') return receiverRole === 'admin' || receiverRole === 'resident';
  if (senderRole === 'resident') return receiverRole === 'staff';
  return false;
};

const uploadAttachmentToCloudinary = (file) =>
  new Promise((resolve, reject) => {
    const fileType = file.mimetype.startsWith('video/') ? 'video' : 'image';
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: 'building_chat',
        resource_type: 'auto',
      },
      (error, result) => {
        if (error) return reject(error);
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          mimeType: file.mimetype,
          fileType,
          originalName: file.originalname,
        });
      }
    );
    uploadStream.end(file.buffer);
  });

/**
 * @api {post} /api/messages Send a message
 * @apiName SendMessage
 * @apiGroup Messages
 * @apiHeader {String} Authorization Bearer <token>
 *
 * @apiBody {String} text Message text
 * @apiBody {String} [complaintId] Associated complaint ID
 * @apiBody {String} [receiverId] Receiver user ID (for direct messages)
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Object} message Created message
 */
const sendMessage = async (req, res, next) => {
  try {
    const { text, complaintId, receiverId } = req.body;
    const trimmedText = text?.trim();
    const hasAttachment = Boolean(req.file);

    if (!trimmedText && !hasAttachment) {
      return res.status(400).json({ success: false, message: 'Message text or attachment is required' });
    }
    if (!complaintId && !receiverId) {
      return res.status(400).json({ success: false, message: 'Either complaintId or receiverId is required' });
    }

    // Validate complaint access if linked
    if (complaintId) {
      const complaint = await Complaint.findById(complaintId);
      if (!complaint) {
        return res.status(404).json({ success: false, message: 'Complaint not found' });
      }

      const isOwner = complaint.createdBy.toString() === req.user._id.toString();
      const isAssigned = complaint.assignedTo?.toString() === req.user._id.toString();
      const isAdmin = req.user.role === 'admin';

      if (!isOwner && !isAssigned && !isAdmin) {
        return res.status(403).json({ success: false, message: 'Not authorized for this complaint chat' });
      }
    }

    let attachment = null;
    if (hasAttachment) {
      attachment = await uploadAttachmentToCloudinary(req.file);
    }

    if (receiverId) {
      const receiver = await User.findById(receiverId).select('_id role isActive');
      if (!receiver || !receiver.isActive) {
        return res.status(404).json({ success: false, message: 'Receiver not found or inactive' });
      }
      if (!canDirectChat(req.user.role, receiver.role)) {
        return res.status(403).json({
          success: false,
          message: `Direct chat not allowed between ${req.user.role} and ${receiver.role}`,
        });
      }
    }

    const message = await Message.create({
      senderId: req.user._id,
      receiverId: receiverId || null,
      complaintId: complaintId || null,
      text: trimmedText || '',
      attachment,
    });

    await message.populate('senderId', 'name role avatar');

    // Emit to socket room
    if (req.io && complaintId) {
      req.io.to(`complaint_${complaintId}`).emit('new_message', message);
    }

    if (req.io && receiverId) {
      req.io.to(`user_${receiverId}`).emit('new_direct_message', message);
    }

    res.status(201).json({ success: true, message });
  } catch (error) {
    next(error);
  }
};

const getContacts = async (req, res, next) => {
  try {
    let allowedRoles = [];
    if (req.user.role === 'admin') allowedRoles = ['staff', 'resident'];
    else if (req.user.role === 'staff') allowedRoles = ['admin', 'resident'];
    else if (req.user.role === 'resident') allowedRoles = ['staff'];

    const contacts = await User.find({
      _id: { $ne: req.user._id },
      role: { $in: allowedRoles },
      isActive: true,
    }).select('name email role avatar flatNumber lastSeen');

    res.status(200).json({ success: true, contacts });
  } catch (error) {
    next(error);
  }
};

const getDirectMessages = async (req, res, next) => {
  try {
    const { userId } = req.params;
    const page = parsePositiveInt(req.query.page, 1);
    const limit = parsePositiveInt(req.query.limit, 50);

    const targetUser = await User.findById(userId).select('_id role isActive');
    if (!targetUser || !targetUser.isActive) {
      return res.status(404).json({ success: false, message: 'User not found or inactive' });
    }
    if (!canDirectChat(req.user.role, targetUser.role)) {
      return res.status(403).json({
        success: false,
        message: `Direct chat not allowed between ${req.user.role} and ${targetUser.role}`,
      });
    }

    const query = {
      complaintId: null,
      $or: [
        { senderId: req.user._id, receiverId: userId },
        { senderId: userId, receiverId: req.user._id },
      ],
    };

    const total = await Message.countDocuments(query);
    const messages = await Message.find(query)
      .populate('senderId', 'name role avatar')
      .sort({ createdAt: 1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    await Message.updateMany(
      { senderId: userId, receiverId: req.user._id, isRead: false },
      { isRead: true }
    );

    res.status(200).json({
      success: true,
      count: messages.length,
      pagination: { total, page: Number(page), pages: Math.ceil(total / limit) },
      total,
      page: Number(page),
      messages,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/messages/complaint/:complaintId Get messages for a complaint
 * @apiName GetComplaintMessages
 * @apiGroup Messages
 * @apiHeader {String} Authorization Bearer <token>
 *
 * @apiParam {String} complaintId Complaint ID
 * @apiQuery {Number} [page=1] Page number
 * @apiQuery {Number} [limit=50] Items per page
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Object[]} messages List of messages
 */
const getComplaintMessages = async (req, res, next) => {
  try {
    const { complaintId } = req.params;
    const page = parsePositiveInt(req.query.page, 1);
    const limit = parsePositiveInt(req.query.limit, 50);

    const complaint = await Complaint.findById(complaintId);
    if (!complaint) {
      return res.status(404).json({ success: false, message: 'Complaint not found' });
    }

    const isOwner = complaint.createdBy.toString() === req.user._id.toString();
    const isAssigned = complaint.assignedTo?.toString() === req.user._id.toString();
    if (!isOwner && !isAssigned && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    const total = await Message.countDocuments({ complaintId });
    const messages = await Message.find({ complaintId })
      .populate('senderId', 'name role avatar')
      .sort({ createdAt: 1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    // Mark messages as read
    await Message.updateMany(
      { complaintId, senderId: { $ne: req.user._id }, isRead: false },
      { isRead: true }
    );

    res.status(200).json({
      success: true,
      count: messages.length,
      pagination: { total, page: Number(page), pages: Math.ceil(total / limit) },
      total,
      page: Number(page),
      messages,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/messages/unread-count Get unread message count
 * @apiName GetUnreadCount
 * @apiGroup Messages
 * @apiHeader {String} Authorization Bearer <token>
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Number} unreadCount Total unread messages
 */
const getUnreadCount = async (req, res, next) => {
  try {
    const count = await Message.countDocuments({
      receiverId: req.user._id,
      isRead: false,
    });

    res.status(200).json({ success: true, unreadCount: count });
  } catch (error) {
    next(error);
  }
};

module.exports = { sendMessage, getComplaintMessages, getUnreadCount, getContacts, getDirectMessages };
