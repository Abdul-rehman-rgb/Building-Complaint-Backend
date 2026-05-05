require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const connectDB = require('./config/db');
const errorHandler = require('./middleware/errorHandler');
const initSocket = require('./socket/socketHandler');

// Routes
const authRoutes = require('./routes/auth');
const complaintRoutes = require('./routes/complaints');
const messageRoutes = require('./routes/messages');
const announcementRoutes = require('./routes/announcements');
const userRoutes = require('./routes/users');
const taskRoutes = require('./routes/tasks');

// Connect DB
connectDB();

const app = express();
const server = http.createServer(app);

/* =========================
   ✅ CORS FIX (FINAL)
========================= */

// IMPORTANT: no trailing slash in env
const allowedOrigins = [
  process.env.CLIENT_URL || "https://building-complaint-frontend.vercel.app"
];

/* =========================
   ✅ SOCKET.IO
========================= */

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

initSocket(io);

// Attach io to requests
app.use((req, res, next) => {
  req.io = io;
  next();
});

/* =========================
   ✅ MIDDLEWARE
========================= */

app.use(helmet());

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));

// 🔥 CRITICAL: Preflight fix
app.options('*', cors({
  origin: allowedOrigins,
  credentials: true,
}));

app.set('trust proxy', 1);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

/* =========================
   ✅ RATE LIMITING
========================= */

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests. Please try again later.',
  },
});
app.use('/api/', limiter);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many login attempts. Please wait 15 minutes.',
  },
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

/* =========================
   ✅ ROUTES
========================= */

app.use('/api/auth', authRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/users', userRoutes);
app.use('/api/tasks', taskRoutes);

/* =========================
   ✅ HEALTH CHECK
========================= */

app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Building Complaint API is running',
    environment: process.env.NODE_ENV,
    timestamp: new Date().toISOString(),
  });
});

/* =========================
   ✅ 404 HANDLER
========================= */

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.originalUrl} not found`,
  });
});

/* =========================
   ✅ ERROR HANDLER
========================= */

app.use(errorHandler);

/* =========================
   ✅ SERVER START
========================= */

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode`);
  console.log(`Port: ${PORT}`);
});

module.exports = { app, server };