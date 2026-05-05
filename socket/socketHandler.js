const jwt = require('jsonwebtoken');
const User = require('../models/User');

const initSocket = (io) => {
  // Auth middleware for socket
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token;
      if (!token) return next(new Error('Authentication required'));

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select('-password');

      if (!user || !user.isActive) return next(new Error('User not found or inactive'));

      socket.user = user;
      next();
    } catch (err) {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    console.log(`🔌 Socket connected: ${user.name} (${user.role}) - ${socket.id}`);

    // Join personal room
    socket.join(`user_${user._id}`);

    // Admin join admin room
    if (user.role === 'admin') {
      socket.join('admins');
    }
    if (user.role === 'staff') {
      socket.join('staffs');
    }

    // Join complaint room
    socket.on('join_complaint', (complaintId) => {
      socket.join(`complaint_${complaintId}`);
      console.log(`${user.name} joined complaint room: ${complaintId}`);
    });

    // Leave complaint room
    socket.on('leave_complaint', (complaintId) => {
      socket.leave(`complaint_${complaintId}`);
    });

    // Typing indicator
    socket.on('typing', ({ complaintId }) => {
      socket.to(`complaint_${complaintId}`).emit('user_typing', {
        userId: user._id,
        name: user.name,
      });
    });

    socket.on('stop_typing', ({ complaintId }) => {
      socket.to(`complaint_${complaintId}`).emit('user_stop_typing', { userId: user._id });
    });

    // Update last seen on disconnect
    socket.on('disconnect', async () => {
      console.log(`🔌 Socket disconnected: ${user.name}`);
      await User.findByIdAndUpdate(user._id, { lastSeen: Date.now() });
    });
  });
};

module.exports = initSocket;
