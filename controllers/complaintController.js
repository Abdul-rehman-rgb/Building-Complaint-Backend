const Complaint = require('../models/Complaint');
const { cloudinary } = require('../config/cloudinary');
const User = require('../models/User');

const parsePositiveInt = (value, fallback, max = 100) => {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
};
const getBlockFromFlatNumber = (flatNumber = '') => {
  const match = String(flatNumber).trim().match(/^([A-Za-z]+)/);
  return match ? match[1].toUpperCase() : '';
};

/**
 * @api {post} /api/complaints Create a new complaint
 * @apiName CreateComplaint
 * @apiGroup Complaints
 * @apiHeader {String} Authorization Bearer <token>
 *
 * @apiBody {String} title Complaint title
 * @apiBody {String} description Complaint description
 * @apiBody {String} category plumbing|electrical|cleaning|security|elevator|parking|noise|other
 * @apiBody {String} [priority=medium] low|medium|high|urgent
 * @apiBody {File[]} [images] Up to 5 images
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Object} complaint Created complaint
 */
const createComplaint = async (req, res, next) => {
  try {
    const { title, description, category, priority } = req.body;

    const images = [];
    if (req.files && req.files.length > 0) {
      req.files.forEach((file) => {
        images.push({ url: file.path, publicId: file.filename });
      });
    }

    const complaint = await Complaint.create({
      title,
      description,
      category,
      priority,
      images,
      createdBy: req.user._id,
      flatNumber: req.user.flatNumber || '',
      block: getBlockFromFlatNumber(req.user.flatNumber),
      statusHistory: [{ status: 'open', changedBy: req.user._id, note: 'Complaint created' }],
    });

    await complaint.populate('createdBy', 'name email flatNumber');

    // Emit socket event
    if (req.io) {
      req.io.to('admins').emit('new_complaint', complaint);
      req.io.to('staffs').emit('new_complaint', complaint);
    }

    res.status(201).json({ success: true, complaint });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/complaints Get all complaints
 * @apiName GetComplaints
 * @apiGroup Complaints
 * @apiHeader {String} Authorization Bearer <token>
 *
 * @apiQuery {String} [status] Filter by status
 * @apiQuery {String} [category] Filter by category
 * @apiQuery {String} [priority] Filter by priority
 * @apiQuery {Number} [page=1] Page number
 * @apiQuery {Number} [limit=10] Items per page
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Object[]} complaints List of complaints
 * @apiSuccess {Object} pagination Pagination info
 */
const getComplaints = async (req, res, next) => {
  try {
    const { status, category, priority, flatNumber, block } = req.query;
    const page = parsePositiveInt(req.query.page, 1);
    const limit = parsePositiveInt(req.query.limit, 10);
    const query = {};

    // Role-based filtering
    if (req.user.role === 'resident') {
      query.createdBy = req.user._id;
    } else if (req.user.role === 'staff') {
      query.assignedTo = req.user._id;
    }
    // admin sees all

    if (status) query.status = status;
    if (category) query.category = category;
    if (priority) query.priority = priority;
    if (flatNumber) query.flatNumber = flatNumber;
    if (block) query.block = String(block).toUpperCase();

    const total = await Complaint.countDocuments(query);
    const complaints = await Complaint.find(query)
      .populate('createdBy', 'name email flatNumber')
      .populate('assignedTo', 'name email')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    res.status(200).json({
      success: true,
      count: complaints.length,
      pagination: { total, page: Number(page), pages: Math.ceil(total / limit) },
      complaints,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/complaints/:id Get single complaint
 * @apiName GetComplaint
 * @apiGroup Complaints
 * @apiHeader {String} Authorization Bearer <token>
 *
 * @apiParam {String} id Complaint ID
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Object} complaint Complaint object
 */
const getComplaint = async (req, res, next) => {
  try {
    const complaint = await Complaint.findById(req.params.id)
      .populate('createdBy', 'name email flatNumber phone')
      .populate('assignedTo', 'name email phone')
      .populate('statusHistory.changedBy', 'name role');

    if (!complaint) {
      return res.status(404).json({ success: false, message: 'Complaint not found' });
    }

    // Access control: resident can only see their own.
    if (req.user.role === 'resident' && complaint.createdBy._id.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }
    // Staff can only see complaints assigned to them.
    if (req.user.role === 'staff' && complaint.assignedTo?._id?.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    res.status(200).json({ success: true, complaint });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {put} /api/complaints/:id/status Update complaint status
 * @apiName UpdateComplaintStatus
 * @apiGroup Complaints
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission staff, admin
 *
 * @apiParam {String} id Complaint ID
 * @apiBody {String} status open|in_progress|resolved|closed|rejected
 * @apiBody {String} [note] Status change note
 */
const updateStatus = async (req, res, next) => {
  try {
    const { status, note } = req.body;
    const allowedStatuses = ['open', 'in_progress', 'resolved', 'closed', 'rejected'];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status value' });
    }

    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) {
      return res.status(404).json({ success: false, message: 'Complaint not found' });
    }

    // Staff can only update their assigned complaints
    if (req.user.role === 'staff' && complaint.assignedTo?.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    complaint.status = status;
    complaint.statusHistory.push({ status, changedBy: req.user._id, note: note || '' });

    if (status === 'resolved') complaint.resolvedAt = Date.now();

    await complaint.save();
    await complaint.populate('createdBy', 'name email');
    await complaint.populate('assignedTo', 'name email');

    // Notify resident via socket
    if (req.io) {
      req.io.to(`user_${complaint.createdBy._id}`).emit('complaint_status_updated', {
        complaintId: complaint._id,
        status,
        note,
      });
    }

    res.status(200).json({ success: true, complaint });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {put} /api/complaints/:id/assign Assign complaint to staff
 * @apiName AssignComplaint
 * @apiGroup Complaints
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiParam {String} id Complaint ID
 * @apiBody {String} staffId Staff user ID
 */
const assignComplaint = async (req, res, next) => {
  try {
    const { staffId } = req.body;
    const staff = await User.findById(staffId).select('_id role isActive');

    if (!staff || staff.role !== 'staff' || !staff.isActive) {
      return res.status(400).json({ success: false, message: 'Please assign to an active staff user' });
    }

    const complaint = await Complaint.findByIdAndUpdate(
      req.params.id,
      {
        assignedTo: staffId,
        status: 'in_progress',
        $push: {
          statusHistory: {
            status: 'in_progress',
            changedBy: req.user._id,
            note: `Assigned to staff`,
          },
        },
      },
      { new: true }
    )
      .populate('createdBy', 'name email flatNumber')
      .populate('assignedTo', 'name email');

    if (!complaint) {
      return res.status(404).json({ success: false, message: 'Complaint not found' });
    }

    // Notify staff
    if (req.io) {
      req.io.to(`user_${staffId}`).emit('complaint_assigned', complaint);
    }

    res.status(200).json({ success: true, complaint });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {delete} /api/complaints/:id Delete complaint
 * @apiName DeleteComplaint
 * @apiGroup Complaints
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin, resident (own)
 *
 * @apiParam {String} id Complaint ID
 */
const deleteComplaint = async (req, res, next) => {
  try {
    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) {
      return res.status(404).json({ success: false, message: 'Complaint not found' });
    }

    const isAdmin = req.user.role === 'admin';
    const isOwnerResident =
      req.user.role === 'resident' && complaint.createdBy.toString() === req.user._id.toString();

    if (!isAdmin && !isOwnerResident) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    // Delete images from cloudinary
    for (const img of complaint.images) {
      if (img.publicId) {
        await cloudinary.uploader.destroy(img.publicId);
      }
    }

    await complaint.deleteOne();

    res.status(200).json({ success: true, message: 'Complaint deleted successfully' });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/complaints/stats/overview Get complaint statistics
 * @apiName GetStats
 * @apiGroup Complaints
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 */
const getStats = async (req, res, next) => {
  try {
    const stats = await Complaint.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
        },
      },
    ]);

    const categoryStats = await Complaint.aggregate([
      { $group: { _id: '$category', count: { $sum: 1 } } },
    ]);
    const blockStats = await Complaint.aggregate([{ $group: { _id: '$block', count: { $sum: 1 } } }]);
    const feedbackStats = await Complaint.aggregate([
      { $match: { 'feedback.rating': { $ne: null } } },
      {
        $group: {
          _id: null,
          averageRating: { $avg: '$feedback.rating' },
          feedbackCount: { $sum: 1 },
        },
      },
    ]);

    const formattedStats = {};
    stats.forEach((s) => (formattedStats[s._id] = s.count));

    res.status(200).json({
      success: true,
      statusStats: formattedStats,
      categoryStats,
      blockStats,
      feedbackStats: feedbackStats[0] || { averageRating: 0, feedbackCount: 0 },
      total: await Complaint.countDocuments(),
    });
  } catch (error) {
    next(error);
  }
};

const submitFeedback = async (req, res, next) => {
  try {
    const { rating, comment } = req.body;
    const complaint = await Complaint.findById(req.params.id);
    if (!complaint) {
      return res.status(404).json({ success: false, message: 'Complaint not found' });
    }
    if (complaint.createdBy.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Only complaint owner can submit feedback' });
    }
    if (!['resolved', 'closed'].includes(complaint.status)) {
      return res.status(400).json({ success: false, message: 'Feedback allowed only on resolved/closed complaints' });
    }
    complaint.feedback = {
      rating,
      comment: comment || '',
      submittedAt: new Date(),
    };
    complaint.statusHistory.push({
      status: complaint.status,
      changedBy: req.user._id,
      note: `Feedback submitted: ${rating}/5`,
    });
    await complaint.save();
    res.status(200).json({ success: true, complaint });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createComplaint,
  getComplaints,
  getComplaint,
  updateStatus,
  assignComplaint,
  deleteComplaint,
  getStats,
  submitFeedback,
};
