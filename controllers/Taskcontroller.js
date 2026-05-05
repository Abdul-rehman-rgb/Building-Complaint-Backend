module.exports = require('./Taskcontroller');
const Task = require('../models/Task');
const User = require('../models/User');

/**
 * @api {post} /api/tasks Create a new task
 * @apiName CreateTask
 * @apiGroup Tasks
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiBody {String} title Task title
 * @apiBody {String} description Task description
 * @apiBody {String} category plumbing|electrical|cleaning|security|elevator|parking|carpentry|painting|other
 * @apiBody {String} employeeType plumber|electrician|guard|supervisor|cleaner|carpenter|painter|other
 * @apiBody {String} assignedTo Employee user ID
 * @apiBody {String} dueDate Due date (ISO format)
 * @apiBody {String} [priority=medium] low|medium|high|urgent
 * @apiBody {String} [notes] Additional notes
 * @apiBody {String} [complaintId] Linked complaint ID
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Object} task Created task
 */
const createTask = async (req, res, next) => {
  try {
    const { title, description, category, employeeType, assignedTo, dueDate, priority, notes, complaintId } = req.body;

    // Validate employee exists
    const employee = await User.findById(assignedTo);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    if (employee.role !== 'staff') {
      return res.status(400).json({ success: false, message: 'Task can only be assigned to staff members' });
    }

    // Validate due date is in the futures
    if (new Date(dueDate) <= new Date()) {
      return res.status(400).json({ success: false, message: 'Due date must be in the future' });
    }

    const task = await Task.create({
      title,
      description,
      category,
      employeeType,
      assignedTo,
      assignedBy: req.user._id,
      dueDate,
      priority,
      notes,
      complaintId: complaintId || null,
      statusHistory: [{ status: 'pending', changedBy: req.user._id, note: 'Task created' }],
    });

    await task.populate('assignedTo', 'name email phone');
    await task.populate('assignedBy', 'name role');

    // Notify employee via socket
    if (req.io) {
      req.io.to(`user_${assignedTo}`).emit('new_task_assigned', task);
    }

    res.status(201).json({ success: true, task });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/tasks Get all tasks
 * @apiName GetTasks
 * @apiGroup Tasks
 * @apiHeader {String} Authorization Bearer <token>
 *
 * @apiQuery {String} [status] pending|in_progress|completed|overdue|cancelled
 * @apiQuery {String} [priority] low|medium|high|urgent
 * @apiQuery {String} [employeeType] plumber|electrician|guard|supervisor|cleaner|carpenter|painter|other
 * @apiQuery {String} [assignedTo] Filter by employee ID (admin only)
 * @apiQuery {Number} [page=1] Page number
 * @apiQuery {Number} [limit=10] Items per page
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Object[]} tasks List of tasks
 */
const getTasks = async (req, res, next) => {
  try {
    const { status, priority, employeeType, assignedTo, page = 1, limit = 10 } = req.query;
    const query = {};

    // Staff only sees their own tasks
    if (req.user.role === 'staff') {
      query.assignedTo = req.user._id;
    } else if (assignedTo) {
      query.assignedTo = assignedTo;
    }

    if (status) query.status = status;
    if (priority) query.priority = priority;
    if (employeeType) query.employeeType = employeeType;

    // Auto-mark overdue tasks before returning
    await Task.updateMany(
      {
        dueDate: { $lt: new Date() },
        status: { $in: ['pending', 'in_progress'] },
      },
      { status: 'overdue' }
    );

    const total = await Task.countDocuments(query);
    const tasks = await Task.find(query)
      .populate('assignedTo', 'name email phone')
      .populate('assignedBy', 'name role')
      .populate('complaintId', 'title status category')
      .sort({ dueDate: 1, priority: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    res.status(200).json({
      success: true,
      count: tasks.length,
      pagination: { total, page: Number(page), pages: Math.ceil(total / limit) },
      tasks,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/tasks/:id Get single task
 * @apiName GetTask
 * @apiGroup Tasks
 * @apiHeader {String} Authorization Bearer <token>
 *
 * @apiParam {String} id Task ID
 *
 * @apiSuccess {Boolean} success true
 * @apiSuccess {Object} task Task details
 */
const getTask = async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id)
      .populate('assignedTo', 'name email phone')
      .populate('assignedBy', 'name role')
      .populate('complaintId', 'title status category')
      .populate('statusHistory.changedBy', 'name role');

    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    // Staff can only see their own tasks
    if (req.user.role === 'staff' && task.assignedTo._id.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    res.status(200).json({ success: true, task });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {put} /api/tasks/:id Update task (Admin)
 * @apiName UpdateTask
 * @apiGroup Tasks
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiParam {String} id Task ID
 * @apiBody {String} [title] Task title
 * @apiBody {String} [description] Task description
 * @apiBody {String} [priority] low|medium|high|urgent
 * @apiBody {String} [dueDate] New due date
 * @apiBody {String} [assignedTo] Reassign to another employee
 * @apiBody {String} [notes] Notes
 * @apiBody {String} [status] Update status
 */
const updateTask = async (req, res, next) => {
  try {
    const { title, description, priority, dueDate, assignedTo, notes, status } = req.body;
    const updateData = {};

    if (title) updateData.title = title;
    if (description) updateData.description = description;
    if (priority) updateData.priority = priority;
    if (notes !== undefined) updateData.notes = notes;

    if (dueDate) {
      if (new Date(dueDate) <= new Date()) {
        return res.status(400).json({ success: false, message: 'Due date must be in the future' });
      }
      updateData.dueDate = dueDate;
    }

    if (assignedTo) {
      const employee = await User.findById(assignedTo);
      if (!employee || employee.role !== 'staff') {
        return res.status(400).json({ success: false, message: 'Invalid employee' });
      }
      updateData.assignedTo = assignedTo;
    }

    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    if (status && status !== task.status) {
      updateData.status = status;
      updateData.$push = {
        statusHistory: { status, changedBy: req.user._id, note: 'Updated by admin' },
      };
      if (status === 'completed') updateData.completedAt = new Date();
    }

    const updatedTask = await Task.findByIdAndUpdate(req.params.id, updateData, {
      new: true,
      runValidators: true,
    })
      .populate('assignedTo', 'name email phone')
      .populate('assignedBy', 'name role');

    // Notify employee of update
    if (req.io) {
      req.io.to(`user_${updatedTask.assignedTo._id}`).emit('task_updated', updatedTask);
    }

    res.status(200).json({ success: true, task: updatedTask });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {put} /api/tasks/:id/status Update task status (Employee)
 * @apiName UpdateTaskStatus
 * @apiGroup Tasks
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission staff
 *
 * @apiParam {String} id Task ID
 * @apiBody {String} status in_progress|completed
 * @apiBody {String} [completionNote] Note on completion
 */
const updateTaskStatus = async (req, res, next) => {
  try {
    const { status, completionNote } = req.body;

    // Staff can only mark in_progress or completed
    const allowedStatuses = req.user.role === 'admin'
      ? ['pending', 'in_progress', 'completed', 'cancelled']
      : ['in_progress', 'completed'];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: `You can only set status to: ${allowedStatuses.join(', ')}` });
    }

    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    // Staff can only update their own task
    if (req.user.role === 'staff' && task.assignedTo.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    task.status = status;
    task.statusHistory.push({ status, changedBy: req.user._id, note: completionNote || '' });

    if (status === 'completed') {
      task.completedAt = new Date();
      task.completionNote = completionNote || '';
    }

    await task.save();
    await task.populate('assignedTo', 'name email');
    await task.populate('assignedBy', 'name role');

    // Notify admin
    if (req.io) {
      req.io.to('admins').emit('task_status_updated', {
        taskId: task._id,
        title: task.title,
        status,
        updatedBy: req.user.name,
      });
    }

    res.status(200).json({ success: true, task });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {delete} /api/tasks/:id Delete task
 * @apiName DeleteTask
 * @apiGroup Tasks
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiParam {String} id Task ID
 */
const deleteTask = async (req, res, next) => {
  try {
    const task = await Task.findByIdAndDelete(req.params.id);
    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    // Notify employee
    if (req.io) {
      req.io.to(`user_${task.assignedTo}`).emit('task_deleted', { taskId: task._id, title: task.title });
    }

    res.status(200).json({ success: true, message: 'Task deleted successfully' });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/tasks/stats/overview Get task statistics
 * @apiName GetTaskStats
 * @apiGroup Tasks
 * @apiHeader {String} Authorization Bearer <token>
 * @apiPermission admin
 *
 * @apiSuccess {Object} statusStats Counts by status
 * @apiSuccess {Object[]} employeeStats Tasks per employee
 * @apiSuccess {Object[]} overdueList Overdue tasks list
 */
const getTaskStats = async (req, res, next) => {
  try {
    // Auto-mark overdue first
    await Task.updateMany(
      { dueDate: { $lt: new Date() }, status: { $in: ['pending', 'in_progress'] } },
      { status: 'overdue' }
    );

    const statusStats = await Task.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);

    const employeeStats = await Task.aggregate([
      { $group: { _id: '$assignedTo', total: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }, pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } }, overdue: { $sum: { $cond: [{ $eq: ['$status', 'overdue'] }, 1, 0] } } } },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'employee' } },
      { $unwind: '$employee' },
      { $project: { 'employee.name': 1, 'employee.email': 1, total: 1, completed: 1, pending: 1, overdue: 1 } },
    ]);

    const overdueList = await Task.find({ status: 'overdue' })
      .populate('assignedTo', 'name email phone')
      .sort({ dueDate: 1 })
      .limit(10);

    const formatted = {};
    statusStats.forEach((s) => (formatted[s._id] = s.count));

    res.status(200).json({
      success: true,
      statusStats: formatted,
      employeeStats,
      overdueList,
      total: await Task.countDocuments(),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @api {get} /api/tasks/my-tasks Get logged-in employee's tasks
 * @apiName GetMyTasks
 * @apiGroup Tasks
 * @apiHeader {String} Authorization Bearer <token>
 *
 * @apiQuery {String} [status] Filter by status
 *
 * @apiSuccess {Object[]} tasks Employee's task list
 */
const getMyTasks = async (req, res, next) => {
  try {
    const { status } = req.query;
    const query = { assignedTo: req.user._id };
    if (status) query.status = status;

    // Auto-mark overdue
    await Task.updateMany(
      { assignedTo: req.user._id, dueDate: { $lt: new Date() }, status: { $in: ['pending', 'in_progress'] } },
      { status: 'overdue' }
    );

    const tasks = await Task.find(query)
      .populate('assignedBy', 'name role')
      .populate('complaintId', 'title category')
      .sort({ dueDate: 1 });

    res.status(200).json({ success: true, count: tasks.length, tasks });
  } catch (error) {
    next(error);
  }
};

module.exports = { createTask, getTasks, getTask, updateTask, updateTaskStatus, deleteTask, getTaskStats, getMyTasks };