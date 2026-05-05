const User = require('../models/User');

/**
 * @api {get} /api/users Get all users
 * @apiName GetUsers
 * @apiGroup Users
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiQuery {String} [role] Filter by role
 * @apiQuery {Number} [page=1] Page number
 * @apiQuery {Number} [limit=20] Items per page
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Object[]} users List of users
 */
const getUsers = async (req, res, next) => {
  try {
    const { role, page = 1, limit = 20 } = req.query;
    const query = {};
    if (role) query.role = role;

    const total = await User.countDocuments(query);
    const users = await User.find(query)
      .select('-password')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    res.status(200).json({
      success: true,
      count: users.length,
      pagination: { total, page: Number(page), pages: Math.ceil(total / limit) },
      users,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/users/:id Get single user
 * @apiName GetUser
 * @apiGroup Users
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiParam {String} id User ID
 */
const getUser = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id).select('-password');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    res.status(200).json({ success: true, user });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {put} /api/users/:id Update user (admin)
 * @apiName UpdateUser
 * @apiGroup Users
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiParam {String} id User ID
 * @apiBody {String} [role] admin|staff|resident
 * @apiBody {Boolean} [isActive] Activate/deactivate user
 */
const updateUser = async (req, res, next) => {
  try {
    const { role, isActive, name, flatNumber, phone, designation, avatar } = req.body;
    const updateData = {};

    if (role) updateData.role = role;
    if (isActive !== undefined) updateData.isActive = isActive;
    if (name) updateData.name = name;
    if (flatNumber) updateData.flatNumber = flatNumber;
    if (phone) updateData.phone = phone;
    if (designation !== undefined) updateData.designation = designation;
    if (avatar !== undefined) updateData.avatar = avatar;

    const user = await User.findByIdAndUpdate(req.params.id, updateData, {
      new: true,
      runValidators: true,
    }).select('-password');

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.status(200).json({ success: true, user });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {delete} /api/users/:id Delete user
 * @apiName DeleteUser
 * @apiGroup Users
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiParam {String} id User ID
 */
const deleteUser = async (req, res, next) => {
  try {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    res.status(200).json({ success: true, message: 'User deleted successfully' });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/users/staff/list Get all staff members
 * @apiName GetStaffList
 * @apiGroup Users
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 */
const getStaffList = async (req, res, next) => {
  try {
    const staff = await User.find({ role: 'staff', isActive: true }).select('name email phone');
    res.status(200).json({ success: true, staff });
  } catch (error) {
    next(error);
  }
};

module.exports = { getUsers, getUser, updateUser, deleteUser, getStaffList };
