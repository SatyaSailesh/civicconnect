if (process.env.CIVICCONNECT_ISOLATED_DEMO !== "1") require("dotenv").config();
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const connectDB = require("./config/db");
const { startEscalationJob } = require("./jobs/EscalationJob");

const app = express();
const production = process.env.NODE_ENV === "production";
const frontendURL = process.env.FRONTEND_URL?.trim();
const frontendOrigin = URL.canParse(frontendURL) ? new URL(frontendURL) : null;

if (process.env.TRUST_PROXY !== undefined) {
  const proxySetting = process.env.TRUST_PROXY.trim().toLowerCase();
  const trustProxy = proxySetting === "true" ? true : proxySetting === "false" ? false
    : Number.isFinite(Number(proxySetting)) ? Number(proxySetting) : proxySetting;
  app.set("trust proxy", trustProxy);
} else if (production) {
  // Render terminates TLS and forwards the original client IP through one proxy.
  app.set("trust proxy", 1);
}

app.use(cors({
  origin: [
    ...(!production ? ['http://localhost:5173', 'http://localhost:3000'] : []),
    ['http:', 'https:'].includes(frontendOrigin?.protocol) ? frontendOrigin.origin : undefined,
  ].filter(Boolean),
  credentials: true,
}));
app.use(express.json());
app.get("/api/capabilities", (req, res) => res.json({
  uploads: ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"].every(key => Boolean(process.env[key]?.trim())),
  email: Boolean(process.env.EMAIL_USER?.trim() && process.env.EMAIL_PASS?.trim()),
  verification: "synthetic-demo-only",
}));

app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/department-work", require("./routes/departmentWorkRoutes"));
app.use("/api/complaints", require("./routes/complaintRoutes"));
app.use("/api/dashboard", require("./routes/dashboardRoutes"));
app.use("/api/testimonials", require("./routes/testimonialRoutes"));
app.get("/", (req, res) => res.send("CivicConnect API is live! ⚡"));
app.get("/health", (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ status: ready ? "ok" : "unavailable" });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.code === "LIMIT_FILE_SIZE")
    return res.status(400).json({ message: "Each image must be 5 MB or smaller." });
  if (error.name === "MulterError")
    return res.status(400).json({ message: "Upload at most two images using the images field." });
  if (error.name === "CastError" || error.name === "ValidationError" || error.status === 400)
    return res.status(400).json({ message: "Invalid request data." });
  if (error.status === 503)
    return res.status(503).json({ message: "Image uploads are unavailable. Submit without an image or try again later." });
  console.error(error.message);
  res.status(500).json({ message: "Server error" });
});

async function start() {
  for (const name of ["MONGO_URI", "JWT_SECRET"]) {
    if (!process.env[name]?.trim()) throw new Error(`Missing required environment variable: ${name}`);
  }
  if (production && (!frontendOrigin || !/^https:\/\//i.test(frontendURL) || frontendOrigin.pathname !== "/" ||
      frontendOrigin.username || frontendOrigin.password || frontendOrigin.search || frontendOrigin.hash)) {
    throw new Error("Set FRONTEND_URL to the frontend HTTPS origin before starting CivicConnect in production.");
  }

  await connectDB();
  await Promise.all([
    require("./models/User").init(),
    require("./models/Complaint").init(),
  ]);
  const port = Number(process.env.PORT ?? 5000);
  const host = process.env.CIVICCONNECT_ISOLATED_DEMO === "1" ? "127.0.0.1" : undefined;
  const server = app.listen({ port, host }, () => {
    console.log(`🚀 Server on port ${server.address().port}`);
    startEscalationJob();
  });
}

start().catch(error => {
  console.error(error.message);
  process.exit(1);
});
