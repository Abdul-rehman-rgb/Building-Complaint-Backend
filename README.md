# 🏢 Building Complaint Management - Backend API

A production-ready Node.js + Express backend for managing building complaints, residents, staff, and announcements.

---

## 🚀 Quick Start

### 1. Clone & Install
```bash
git clone <your-repo>
cd building-complaint-backend
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
# Edit .env with your actual keys (see below)
```

### 3. Run
```bash
npm run dev       # Development (with nodemon)
npm start         # Production
```

### 4. Generate API Docs
```bash
npm run docs      # Generates HTML docs in /docs folder
npm run docs:serve # Serve the docs locally
```

---

## 🔑 Environment Variables (.env)

| Variable | Description |
|----------|-------------|
| `PORT` | Server port (default: 5000) |
| `MONGO_URI` | MongoDB Atlas connection string |
| `JWT_SECRET` | Secret key for JWT (use a long random string) |
| `JWT_EXPIRE` | JWT expiry (e.g., `30d`) |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret |
| `CLIENT_URL` | Frontend URL for CORS |

---

## 📁 Project Structure

```
building-complaint-backend/
├── config/
│   ├── db.js               # MongoDB connection
│   └── cloudinary.js       # Cloudinary + multer setup
├── controllers/
│   ├── authController.js       # Register, login, profile
│   ├── complaintController.js  # CRUD + assign + status
│   ├── messageController.js    # Chat messages
│   ├── announcementController.js # Announcements
│   └── userController.js       # Admin user management
├── middleware/
│   ├── auth.js             # JWT protect + role authorize
│   └── errorHandler.js     # Global error handler
├── models/
│   ├── User.js
│   ├── Complaint.js
│   ├── Message.js
│   └── Announcement.js
├── routes/
│   ├── auth.js
│   ├── complaints.js
│   ├── messages.js
│   ├── announcements.js
│   └── users.js
├── socket/
│   └── socketHandler.js    # Socket.io real-time events
├── utils/
│   └── tokenUtils.js       # JWT helpers
├── server.js               # Main entry point
├── .env.example
└── package.json
```

---

## 📡 API Endpoints

### Auth
| Method | Route | Access | Description |
|--------|-------|--------|-------------|
| POST | `/api/auth/register` | Public | Register user |
| POST | `/api/auth/login` | Public | Login |
| GET | `/api/auth/me` | Protected | Get current user |
| PUT | `/api/auth/update-profile` | Protected | Update profile |
| PUT | `/api/auth/change-password` | Protected | Change password |

### Complaints
| Method | Route | Access | Description |
|--------|-------|--------|-------------|
| GET | `/api/complaints` | Protected | Get complaints (role-filtered) |
| POST | `/api/complaints` | Resident/Admin | Create complaint + images |
| GET | `/api/complaints/:id` | Protected | Get single complaint |
| DELETE | `/api/complaints/:id` | Owner/Admin | Delete complaint |
| PUT | `/api/complaints/:id/status` | Staff/Admin | Update status |
| PUT | `/api/complaints/:id/assign` | Admin | Assign to staff |
| GET | `/api/complaints/stats/overview` | Admin | Get statistics |

### Messages
| Method | Route | Access | Description |
|--------|-------|--------|-------------|
| POST | `/api/messages` | Protected | Send message |
| GET | `/api/messages/complaint/:id` | Protected | Get complaint chat |
| GET | `/api/messages/unread-count` | Protected | Get unread count |

### Announcements
| Method | Route | Access | Description |
|--------|-------|--------|-------------|
| GET | `/api/announcements` | Protected | Get all announcements |
| POST | `/api/announcements` | Admin | Create announcement |
| GET | `/api/announcements/:id` | Protected | Get single |
| PUT | `/api/announcements/:id` | Admin | Update |
| DELETE | `/api/announcements/:id` | Admin | Delete |

### Users (Admin Only)
| Method | Route | Access | Description |
|--------|-------|--------|-------------|
| GET | `/api/users` | Admin | Get all users |
| GET | `/api/users/:id` | Admin | Get user |
| PUT | `/api/users/:id` | Admin | Update user |
| DELETE | `/api/users/:id` | Admin | Delete user |
| GET | `/api/users/staff/list` | Admin | Get staff list |

---

## 🔌 Socket.io Events

### Client → Server
| Event | Payload | Description |
|-------|---------|-------------|
| `join_complaint` | `complaintId` | Join complaint chat room |
| `leave_complaint` | `complaintId` | Leave complaint chat room |
| `typing` | `{ complaintId }` | User is typing |
| `stop_typing` | `{ complaintId }` | User stopped typing |

### Server → Client
| Event | Payload | Description |
|-------|---------|-------------|
| `new_complaint` | complaint object | New complaint created (admins) |
| `new_message` | message object | New message in complaint room |
| `new_direct_message` | message object | Direct message received |
| `complaint_status_updated` | `{ complaintId, status, note }` | Status changed |
| `complaint_assigned` | complaint object | Complaint assigned to staff |
| `new_announcement` | announcement object | New announcement (all users) |
| `user_typing` | `{ userId, name }` | Typing indicator |
| `user_stop_typing` | `{ userId }` | Stop typing indicator |

### Socket Auth
```javascript
const socket = io('http://localhost:5000', {
  auth: { token: 'your_jwt_token' }
});
```

---

## 🧪 Health Check
```
GET /api/health
```

---

## 👤 User Roles

| Role | Permissions |
|------|------------|
| **resident** | Create complaints, view own complaints, chat on own complaints |
| **staff** | View assigned complaints, update status, chat |
| **admin** | Full access: manage users, assign staff, post announcements, view stats |
"# Building-Complaint-Backend" 
