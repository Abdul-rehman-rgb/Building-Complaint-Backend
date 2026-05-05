const Announcement = require('../models/Announcement');

/**
 * @api {post} /api/announcements Create announcement
 * @apiName CreateAnnouncement
 * @apiGroup Announcements
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiBody {String} title Announcement title
 * @apiBody {String} description Announcement description
 * @apiBody {String} [type=general] general|water|electricity|maintenance|billing|event|emergency
 * @apiBody {String} [priority=normal] normal|important|urgent
 * @apiBody {Date} [expiresAt] Expiry date
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Object} announcement Created announcement
 */
const createAnnouncement = async (req, res, next) => {
  try {
    const { title, description, type, priority, expiresAt, publishAt } = req.body;

    const announcement = await Announcement.create({
      title,
      description,
      type,
      priority,
      publishAt: publishAt || new Date(),
      expiresAt: expiresAt || null,
      createdBy: req.user._id,
    });

    await announcement.populate('createdBy', 'name role');

    // Broadcast to all connected users
    if (req.io) {
      req.io.emit('new_announcement', announcement);
    }

    res.status(201).json({ success: true, announcement });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/announcements Get all announcements
 * @apiName GetAnnouncements
 * @apiGroup Announcements
 * @apiHeader {String} Authorization Bearer <token>
 *
 * @apiQuery {String} [type] Filter by type
 * @apiQuery {Number} [page=1] Page number
 * @apiQuery {Number} [limit=10] Items per page
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Object[]} announcements List of announcements
 */
const getAnnouncements = async (req, res, next) => {
  try {
    const { type, page = 1, limit = 10 } = req.query;
    const query = { isActive: true };

    if (type) query.type = type;

    // Only show non-expired
    query.$or = [{ expiresAt: null }, { expiresAt: { $gte: new Date() } }];
    query.publishAt = { $lte: new Date() };

    const total = await Announcement.countDocuments(query);
    const announcements = await Announcement.find(query)
      .populate('createdBy', 'name role')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    res.status(200).json({
      success: true,
      count: announcements.length,
      pagination: { total, page: Number(page), pages: Math.ceil(total / limit) },
      announcements,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/announcements/:id Get single announcement
 * @apiName GetAnnouncement
 * @apiGroup Announcements
 * @apiHeader {String} Authorization Bearer <token>
 *
 * @apiParam {String} id Announcement ID
 */
const getAnnouncement = async (req, res, next) => {
  try {
    const announcement = await Announcement.findById(req.params.id).populate('createdBy', 'name role');
    if (!announcement) {
      return res.status(404).json({ success: false, message: 'Announcement not found' });
    }
    res.status(200).json({ success: true, announcement });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {put} /api/announcements/:id Update announcement
 * @apiName UpdateAnnouncement
 * @apiGroup Announcements
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiParam {String} id Announcement ID
 */
const updateAnnouncement = async (req, res, next) => {
  try {
    const announcement = await Announcement.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    }).populate('createdBy', 'name role');

    if (!announcement) {
      return res.status(404).json({ success: false, message: 'Announcement not found' });
    }

    res.status(200).json({ success: true, announcement });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {delete} /api/announcements/:id Delete announcement
 * @apiName DeleteAnnouncement
 * @apiGroup Announcements
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiParam {String} id Announcement ID
 */
const deleteAnnouncement = async (req, res, next) => {
  try {
    const announcement = await Announcement.findByIdAndDelete(req.params.id);
    if (!announcement) {
      return res.status(404).json({ success: false, message: 'Announcement not found' });
    }
    res.status(200).json({ success: true, message: 'Announcement deleted' });
  } catch (error) {
    next(error);
  }
};

module.exports = { createAnnouncement, getAnnouncements, getAnnouncement, updateAnnouncement, deleteAnnouncement };
