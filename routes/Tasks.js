const express = require('express');
const router = express.Router();
const {
  createTask,
  getTasks,
  getTask,
  updateTask,
  updateTaskStatus,
  deleteTask,
  getTaskStats,
  getMyTasks,
} = require('../controllers/taskController');
const { protect, authorize } = require('../middleware/auth');

// Static routes first
router.get('/stats/overview', protect, authorize('admin'), getTaskStats);
router.get('/my-tasks', protect, getMyTasks);

router.get('/', protect, getTasks);
router.post('/', protect, authorize('admin'), createTask);

router.get('/:id', protect, getTask);
router.put('/:id', protect, authorize('admin'), updateTask);
router.delete('/:id', protect, authorize('admin'), deleteTask);

router.put('/:id/status', protect, authorize('admin', 'staff'), updateTaskStatus);

module.exports = router;