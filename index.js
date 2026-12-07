import express from "express";
import cors from "cors";
import { pathToFileURL } from "node:url";
import "dotenv/config";
import jwt from "jsonwebtoken";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import { MongoClient, ObjectId } from "mongodb";
import { getAuth, getAuthConfig } from "./auth.js";
import {
  buildStudioFilterQuery,
  buildStudioSort,
  isValidEmail,
  normalizeRole,
  validateBookingInput,
  validateContactInput,
  validateReviewInput,
  validateStudioInput,
} from "./validation.js";

const PORT = Number(process.env.PORT) || 5000;

let client = null;
let clientPromise = null;
let bookingIndexPromise = null;

export async function connectToMongoDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI environment variable is required");
  }

  try {
    if (!client) {
      client = new MongoClient(uri);
    }

    if (!clientPromise) {
      clientPromise = client.connect().catch((err) => {
        clientPromise = null;
        throw err;
      });
    }

    await clientPromise;
    return client;
  } catch (err) {
    console.error("MongoDB connection error:", err);
    throw err;
  }
}

async function defaultGetDb() {
  const mongoClient = await connectToMongoDB();
  return mongoClient.db("studio-space");
}

async function ensureBookingIndex(database) {
  if (!bookingIndexPromise) {
    bookingIndexPromise = database
      .collection("bookings")
      .createIndex(
        { studioId: 1, date: 1, time: 1 },
        {
          unique: true,
          partialFilterExpression: {
            status: { $in: ["Pending", "Confirmed"] },
          },
          name: "unique_active_studio_booking",
        }
      )
      .catch((error) => {
        bookingIndexPromise = null;
        throw error;
      });
  }

  return bookingIndexPromise;
}

function getAdminEmails() {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

function getAllowedOrigins() {
  const { trustedOrigins } = getAuthConfig();
  return trustedOrigins;
}

function buildUserLookupQuery(userId) {
  const queries = [{ id: userId }];
  if (ObjectId.isValid(userId)) {
    queries.push({ _id: new ObjectId(userId) });
  }
  return { $or: queries };
}

function buildStudioLookupQuery(id) {
  const queries = [{ id }];
  if (ObjectId.isValid(id)) {
    queries.push({ _id: new ObjectId(id) });
  }
  return { $or: queries };
}

function serializeUser(userDoc) {
  const adminEmails = getAdminEmails();
  const email = typeof userDoc.email === "string" ? userDoc.email : "";
  const isEnvAdmin = email && adminEmails.includes(email.toLowerCase());

  return {
    id: userDoc.id || String(userDoc._id),
    name: userDoc.name || "User",
    email,
    image: userDoc.image || null,
    role: isEnvAdmin ? "admin" : normalizeRole(userDoc.role),
    createdAt: userDoc.createdAt || null,
  };
}

export function createApp(deps = {}) {
  const getDb = deps.getDb || defaultGetDb;
  const ensureIndex = deps.ensureBookingIndex || ensureBookingIndex;
  const authProvider = deps.getAuth || getAuth;
  const allowedOrigins = getAllowedOrigins();

  const app = express();

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (
          allowedOrigins.includes(origin) ||
          (process.env.NODE_ENV !== "production" &&
            /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
        ) {
          return callback(null, true);
        }
        return callback(new Error("Not allowed by CORS"));
      },
      credentials: true,
    })
  );

  if (deps.authHandler) {
    app.all("/api/auth/*splat", deps.authHandler);
  } else {
    app.all("/api/auth/*splat", async (req, res, next) => {
      try {
        const auth = await authProvider();
        return toNodeHandler(auth)(req, res, next);
      } catch (error) {
        console.error("Auth initialization error:", error);
        return res.status(500).json({
          message:
            error instanceof Error
              ? error.message
              : "Authentication is not configured",
        });
      }
    });
  }

  app.use(express.json());

  async function enrichAuthenticatedUser(baseUser) {
    const database = await getDb();
    const dbUser = await database
      .collection("user")
      .findOne(buildUserLookupQuery(baseUser.id));
    const adminEmails = getAdminEmails();
    const email = (dbUser?.email || baseUser.email || "").toLowerCase();
    const role = adminEmails.includes(email)
      ? "admin"
      : normalizeRole(dbUser?.role || baseUser.role);

    return {
      ...baseUser,
      id: dbUser?.id || (dbUser?._id ? String(dbUser._id) : baseUser.id),
      name: dbUser?.name || baseUser.name || "",
      email: dbUser?.email || baseUser.email || "",
      image: dbUser?.image || baseUser.image || null,
      role,
    };
  }

  async function requireAuth(req, res, next) {
    if (deps.authenticateRequest) {
      return deps.authenticateRequest(req, res, next);
    }

    const authorization = req.headers.authorization;
    let hasInvalidToken = false;

    if (authorization && authorization.startsWith("Bearer ")) {
      const token = authorization.slice(7).trim();

      try {
        const auth = await authProvider();
        const { payload } = await auth.api.verifyJWT({
          body: { token },
        });

        if (payload?.sub) {
          req.user = await enrichAuthenticatedUser({
            ...payload,
            id: payload.sub,
          });
          return next();
        }
      } catch (error) {
        console.error("Better Auth token verification error:", error);
      }

      if (process.env.JWT_SECRET) {
        try {
          const decoded = jwt.verify(token, process.env.JWT_SECRET);
          if (decoded && typeof decoded === "object" && decoded.id) {
            req.user = await enrichAuthenticatedUser(decoded);
            return next();
          }
          hasInvalidToken = true;
        } catch {
          hasInvalidToken = true;
        }
      } else {
        hasInvalidToken = true;
      }
    }

    try {
      const auth = await authProvider();
      const session = await auth.api.getSession({
        headers: fromNodeHeaders(req.headers),
      });

      if (!session) {
        return res.status(401).json({
          message: hasInvalidToken ? "Invalid or expired token" : "Unauthorized",
        });
      }

      req.user = await enrichAuthenticatedUser(session.user);
      return next();
    } catch (error) {
      console.error("Authentication error:", error);
      return res.status(401).json({ message: "Authentication failed" });
    }
  }

  function requireAdmin(req, res, next) {
    if (normalizeRole(req.user?.role) !== "admin") {
      return res.status(403).json({ message: "Admin access required" });
    }
    return next();
  }

  const verifyJWT = requireAuth;

  app.get("/", (req, res) => {
    res.status(200).json({
      name: "StudioSpace API",
      status: "ok",
      version: "1.0.0",
    });
  });

  app.get("/api/health", (req, res) => {
    res.status(200).json({
      status: "ok",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/token", requireAuth, (req, res) => {
    try {
      if (!process.env.JWT_SECRET) {
        return res.status(500).json({ message: "JWT_SECRET is missing" });
      }

      const token = jwt.sign(
        {
          id: req.user.id,
          email: req.user.email,
          name: req.user.name,
          role: normalizeRole(req.user.role),
        },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      );

      return res.status(200).json({ token });
    } catch (error) {
      console.error("Token generation error:", error);
      return res.status(500).json({ message: "Token generation failed" });
    }
  });

  app.get("/api/me", requireAuth, (req, res) => {
    return res.status(200).json({ user: req.user });
  });

  // Public studio catalog with optional filtering/search/sorting
  app.get("/api/studios", async (req, res) => {
    try {
      const database = await getDb();
      const studios = database.collection("studios");
      const filter = buildStudioFilterQuery(req.query);
      const sort = buildStudioSort(req.query.sort);
      const result = await studios.find(filter).sort(sort).toArray();

      return res.status(200).json(result);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Failed to fetch studios" });
    }
  });

  app.get("/api/studios/:id", async (req, res) => {
    try {
      const database = await getDb();
      const studios = database.collection("studios");
      const result = await studios.findOne(buildStudioLookupQuery(req.params.id));

      if (!result) {
        return res.status(404).json({ message: "Studio not found" });
      }

      return res.status(200).json(result);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Failed to fetch studio" });
    }
  });

  app.get("/api/studios/:id/availability", async (req, res) => {
    try {
      const { date } = req.query;
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res
          .status(400)
          .json({ message: "Valid date query parameter (YYYY-MM-DD) is required" });
      }

      const database = await getDb();
      const bookings = await database
        .collection("bookings")
        .find({
          studioId: req.params.id,
          date,
          status: { $in: ["Pending", "Confirmed"] },
        })
        .toArray();

      const bookedSlots = bookings.map((b) => ({
        time: b.time,
        durationHours: b.durationHours || 1,
        status: b.status,
      }));

      return res.status(200).json({ date, bookedSlots });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Failed to check availability" });
    }
  });

  app.post("/api/studios", verifyJWT, async (req, res) => {
    try {
      const { error, data } = validateStudioInput(req.body, { partial: false });
      if (error) {
        return res.status(400).json({ message: error });
      }

      const db = await getDb();
      const gallery =
        data.gallery && data.gallery.length > 0
          ? Array.from(new Set([data.image, ...data.gallery]))
          : [data.image];

      const studio = {
        ...data,
        gallery,
        id: String(Date.now()),
        userName: req.user.name || req.body.userName || "Studio Host",
        userEmail: req.user.email || req.body.userEmail || "",
        rating: 0,
        reviews: 0,
        ownerId: req.user.id,
        createdAt: new Date(),
      };

      await db.collection("studios").insertOne(studio);

      return res.status(201).json({
        message: "Studio added successfully",
        studio,
      });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Failed to add studio" });
    }
  });

  app.get("/api/my-studios", verifyJWT, async (req, res) => {
    try {
      const db = await getDb();
      const studios = await db
        .collection("studios")
        .find({ ownerId: req.user.id })
        .sort({ createdAt: -1 })
        .toArray();

      return res.status(200).json(studios);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Failed to fetch studios" });
    }
  });

  app.patch("/api/studios/:id", verifyJWT, async (req, res) => {
    try {
      const { error, data } = validateStudioInput(req.body, { partial: true });
      if (error) {
        return res.status(400).json({ message: error });
      }

      const db = await getDb();
      const existing = await db
        .collection("studios")
        .findOne(buildStudioLookupQuery(req.params.id));

      if (!existing) {
        return res.status(404).json({ message: "Studio not found" });
      }

      const isAdmin = normalizeRole(req.user.role) === "admin";
      if (existing.ownerId !== req.user.id && !isAdmin) {
        return res
          .status(403)
          .json({ message: "You do not have permission to edit this studio" });
      }

      const updateData = { ...data, updatedAt: new Date() };
      if (data.image && data.gallery === undefined && Array.isArray(existing.gallery)) {
        const rest = existing.gallery.filter((url) => url !== existing.image);
        updateData.gallery = Array.from(new Set([data.image, ...rest]));
      }

      await db
        .collection("studios")
        .updateOne({ _id: existing._id }, { $set: updateData });

      return res.status(200).json({ message: "Studio updated successfully" });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Failed to update studio" });
    }
  });

  app.delete("/api/studios/:id", verifyJWT, async (req, res) => {
    try {
      const db = await getDb();
      const existing = await db
        .collection("studios")
        .findOne(buildStudioLookupQuery(req.params.id));

      if (!existing) {
        return res.status(404).json({ message: "Studio not found" });
      }

      const isAdmin = normalizeRole(req.user.role) === "admin";
      if (existing.ownerId !== req.user.id && !isAdmin) {
        return res
          .status(403)
          .json({ message: "You do not have permission to delete this studio" });
      }

      await db.collection("studios").deleteOne({ _id: existing._id });
      await db.collection("reviews").deleteMany({ studioId: existing.id });
      await db.collection("bookings").updateMany(
        { studioId: existing.id, status: { $in: ["Pending", "Confirmed"] } },
        { $set: { status: "Cancelled", updatedAt: new Date() } }
      );

      return res.status(200).json({ message: "Studio deleted successfully" });
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Failed to delete studio" });
    }
  });

  // Bookings
  app.get("/api/my-bookings", verifyJWT, async (req, res) => {
    try {
      const database = await getDb();
      const bookings = database.collection("bookings");
      const studios = database.collection("studios");

      const result = await bookings
        .find({ userId: req.user.id })
        .sort({ createdAt: -1 })
        .toArray();

      const bookingsWithStudio = await Promise.all(
        result.map(async (booking) => {
          const studio = await studios.findOne({ id: booking.studioId });
          return {
            ...booking,
            studio,
          };
        })
      );

      return res.status(200).json(bookingsWithStudio);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Failed to fetch bookings" });
    }
  });

  app.get("/api/host-bookings", verifyJWT, async (req, res) => {
    try {
      const database = await getDb();
      const myStudios = await database
        .collection("studios")
        .find({ ownerId: req.user.id })
        .toArray();

      if (myStudios.length === 0) {
        return res.status(200).json([]);
      }

      const studioMap = new Map(myStudios.map((s) => [s.id, s]));
      const studioIds = myStudios.map((s) => s.id);

      const hostBookings = await database
        .collection("bookings")
        .find({ studioId: { $in: studioIds } })
        .sort({ createdAt: -1 })
        .toArray();

      const enriched = await Promise.all(
        hostBookings.map(async (booking) => {
          const guestDoc = await database
            .collection("user")
            .findOne(buildUserLookupQuery(booking.userId));
          return {
            ...booking,
            studio: studioMap.get(booking.studioId) || null,
            guest: guestDoc
              ? {
                  id: guestDoc.id || String(guestDoc._id),
                  name: guestDoc.name || "Guest",
                  email: guestDoc.email || "",
                  image: guestDoc.image || null,
                }
              : null,
          };
        })
      );

      return res.status(200).json(enriched);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ message: "Failed to fetch host bookings" });
    }
  });

  app.post("/api/bookings", requireAuth, async (req, res) => {
    try {
      const { error, data } = validateBookingInput(req.body);
      if (error) {
        return res.status(400).json({ message: error });
      }

      const database = await getDb();
      const studio = await database
        .collection("studios")
        .findOne(buildStudioLookupQuery(data.studioId));

      if (!studio) {
        return res.status(404).json({ message: "Studio not found" });
      }

      if (studio.ownerId && studio.ownerId === req.user.id) {
        return res
          .status(400)
          .json({ message: "You cannot book your own studio" });
      }

      const bookings = database.collection("bookings");
      await ensureIndex(database);

      const existingBooking = await bookings.findOne({
        studioId: studio.id,
        date: data.date,
        time: data.time,
        status: { $in: ["Pending", "Confirmed"] },
      });

      if (existingBooking) {
        return res.status(409).json({
          message: "This studio is already booked for this date and time",
        });
      }

      const hourlyPrice = Number(studio.price) || 0;
      const totalPrice = Number((hourlyPrice * data.durationHours).toFixed(2));

      const bookingData = {
        studioId: studio.id,
        date: data.date,
        time: data.time,
        durationHours: data.durationHours,
        notes: data.notes,
        totalPrice,
        userId: req.user.id,
        ownerId: studio.ownerId || null,
        status: "Pending",
        createdAt: new Date(),
      };

      const result = await bookings.insertOne(bookingData);

      return res.status(201).json({
        message: "Booking created successfully",
        bookingId: result.insertedId,
        totalPrice,
      });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({
          message: "This studio is already booked for this date and time",
        });
      }

      console.error(err);
      return res.status(500).json({ message: "Failed to create booking" });
    }
  });

  app.patch("/api/bookings/:id/cancel", verifyJWT, async (req, res) => {
    try {
      const database = await getDb();
      const bookings = database.collection("bookings");

      if (!ObjectId.isValid(req.params.id)) {
        return res.status(400).json({ message: "Invalid booking ID" });
      }

      const booking = await bookings.findOne({
        _id: new ObjectId(req.params.id),
      });

      if (!booking) {
        return res.status(404).json({ message: "Booking not found" });
      }

      const studio = await database
        .collection("studios")
        .findOne({ id: booking.studioId });

      const isRenter = booking.userId === req.user.id;
      const isHost = studio?.ownerId === req.user.id;
      const isAdmin = normalizeRole(req.user.role) === "admin";

      if (!isRenter && !isHost && !isAdmin) {
        return res
          .status(403)
          .json({ message: "You do not have permission to cancel this booking" });
      }

      if (!["Pending", "Confirmed"].includes(booking.status)) {
        return res
          .status(400)
          .json({ message: "Booking is already cancelled" });
      }

      await bookings.updateOne(
        { _id: booking._id },
        { $set: { status: "Cancelled", updatedAt: new Date() } }
      );

      return res.status(200).json({ message: "Booking cancelled successfully" });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ message: "Failed to cancel booking" });
    }
  });

  app.patch("/api/bookings/:id/status", verifyJWT, async (req, res) => {
    try {
      const { status } = req.body ?? {};
      if (!["Confirmed", "Cancelled"].includes(status)) {
        return res.status(400).json({
          message: "Status must be either 'Confirmed' or 'Cancelled'",
        });
      }

      if (!ObjectId.isValid(req.params.id)) {
        return res.status(400).json({ message: "Invalid booking ID" });
      }

      const database = await getDb();
      const bookings = database.collection("bookings");
      const booking = await bookings.findOne({
        _id: new ObjectId(req.params.id),
      });

      if (!booking) {
        return res.status(404).json({ message: "Booking not found" });
      }

      const studio = await database
        .collection("studios")
        .findOne({ id: booking.studioId });

      const isHost = studio?.ownerId === req.user.id;
      const isAdmin = normalizeRole(req.user.role) === "admin";

      if (!isHost && !isAdmin) {
        return res.status(403).json({
          message: "Only the studio host or an admin can update booking status",
        });
      }

      if (booking.status === "Cancelled" && status === "Confirmed") {
        return res.status(400).json({
          message: "Cannot confirm a cancelled booking",
        });
      }

      await bookings.updateOne(
        { _id: booking._id },
        { $set: { status, updatedAt: new Date() } }
      );

      return res.status(200).json({
        message: `Booking ${status.toLowerCase()} successfully`,
        status,
      });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ message: "Failed to update booking status" });
    }
  });

  // Reviews
  async function recalculateStudioRating(db, studioId) {
    const agg = await db
      .collection("reviews")
      .aggregate([
        { $match: { studioId } },
        {
          $group: {
            _id: "$studioId",
            averageRating: { $avg: "$rating" },
            totalReviews: { $sum: 1 },
          },
        },
      ])
      .toArray();

    const rating = agg[0] ? Number(agg[0].averageRating.toFixed(1)) : 0;
    const reviews = agg[0] ? agg[0].totalReviews : 0;

    await db.collection("studios").updateOne(
      { id: studioId },
      { $set: { rating, reviews } }
    );

    return { rating, reviews };
  }

  app.post("/api/studios/:id/reviews", requireAuth, async (req, res) => {
    try {
      const { error, data } = validateReviewInput(req.body);
      if (error) {
        return res.status(400).json({ message: error });
      }

      const db = await getDb();
      const studio = await db
        .collection("studios")
        .findOne({ id: req.params.id });

      if (!studio) {
        return res.status(404).json({ message: "Studio not found" });
      }

      if (studio.ownerId && studio.ownerId === req.user.id) {
        return res
          .status(400)
          .json({ message: "You cannot review your own studio" });
      }

      const review = {
        studioId: req.params.id,
        userId: req.user.id,
        userName: req.user.name || "StudioSpace User",
        rating: data.rating,
        comment: data.comment,
        createdAt: new Date(),
      };

      const insertResult = await db.collection("reviews").insertOne(review);
      const summary = await recalculateStudioRating(db, req.params.id);

      return res.status(201).json({
        message: "Review submitted successfully",
        review: { ...review, _id: insertResult.insertedId },
        ...summary,
      });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ message: "Failed to submit review" });
    }
  });

  app.get("/api/studios/:id/reviews", async (req, res) => {
    try {
      const db = await getDb();
      const reviews = await db
        .collection("reviews")
        .find({ studioId: req.params.id })
        .sort({ createdAt: -1 })
        .toArray();

      return res.status(200).json(reviews);
    } catch (error) {
      console.error(error);
      return res.status(500).json({ message: "Failed to fetch reviews" });
    }
  });

  app.delete(
    "/api/studios/:id/reviews/:reviewId",
    requireAuth,
    async (req, res) => {
      try {
        if (!ObjectId.isValid(req.params.reviewId)) {
          return res.status(400).json({ message: "Invalid review ID" });
        }

        const db = await getDb();
        const review = await db.collection("reviews").findOne({
          _id: new ObjectId(req.params.reviewId),
          studioId: req.params.id,
        });

        if (!review) {
          return res.status(404).json({ message: "Review not found" });
        }

        const isAdmin = normalizeRole(req.user.role) === "admin";
        if (review.userId !== req.user.id && !isAdmin) {
          return res
            .status(403)
            .json({ message: "You cannot delete another user's review" });
        }

        await db.collection("reviews").deleteOne({ _id: review._id });
        const summary = await recalculateStudioRating(db, req.params.id);

        return res.status(200).json({
          message: "Review deleted successfully",
          ...summary,
        });
      } catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Failed to delete review" });
      }
    }
  );

  // Dashboard summary
  app.get("/api/dashboard/stats", requireAuth, async (req, res) => {
    try {
      const db = await getDb();
      const [myBookings, myStudios] = await Promise.all([
        db
          .collection("bookings")
          .find({ userId: req.user.id })
          .sort({ createdAt: -1 })
          .toArray(),
        db
          .collection("studios")
          .find({ ownerId: req.user.id })
          .sort({ createdAt: -1 })
          .toArray(),
      ]);

      const studioIds = myStudios.map((s) => s.id);
      const hostBookings =
        studioIds.length > 0
          ? await db
              .collection("bookings")
              .find({ studioId: { $in: studioIds } })
              .sort({ createdAt: -1 })
              .toArray()
          : [];

      const studioPriceMap = new Map(
        myStudios.map((s) => [s.id, Number(s.price) || 0])
      );

      const estimatedEarnings = hostBookings
        .filter((b) => b.status === "Confirmed")
        .reduce((sum, b) => {
          const total =
            typeof b.totalPrice === "number"
              ? b.totalPrice
              : (studioPriceMap.get(b.studioId) || 0) * (b.durationHours || 1);
          return sum + total;
        }, 0);

      const totalReviewsCount = myStudios.reduce(
        (sum, s) => sum + (Number(s.reviews) || 0),
        0
      );

      return res.status(200).json({
        role: normalizeRole(req.user.role),
        myBookingsCount: myBookings.length,
        pendingBookingsCount: myBookings.filter((b) => b.status === "Pending")
          .length,
        confirmedBookingsCount: myBookings.filter(
          (b) => b.status === "Confirmed"
        ).length,
        myStudiosCount: myStudios.length,
        hostRequestsCount: hostBookings.length,
        hostPendingRequestsCount: hostBookings.filter(
          (b) => b.status === "Pending"
        ).length,
        hostConfirmedCount: hostBookings.filter(
          (b) => b.status === "Confirmed"
        ).length,
        totalReviewsCount,
        estimatedEarnings: Number(estimatedEarnings.toFixed(2)),
      });
    } catch (error) {
      console.error(error);
      return res
        .status(500)
        .json({ message: "Failed to load dashboard statistics" });
    }
  });

  // Admin endpoints
  app.get("/api/admin/users", requireAuth, requireAdmin, async (req, res) => {
    try {
      const db = await getDb();
      const [users, studios, bookings] = await Promise.all([
        db.collection("user").find({}).sort({ createdAt: -1 }).toArray(),
        db.collection("studios").find({}).toArray(),
        db.collection("bookings").find({}).toArray(),
      ]);

      const studioCounts = new Map();
      for (const s of studios) {
        if (s.ownerId) {
          studioCounts.set(s.ownerId, (studioCounts.get(s.ownerId) || 0) + 1);
        }
      }

      const bookingCounts = new Map();
      for (const b of bookings) {
        if (b.userId) {
          bookingCounts.set(b.userId, (bookingCounts.get(b.userId) || 0) + 1);
        }
      }

      const formatted = users.map((u) => {
        const serialized = serializeUser(u);
        return {
          ...serialized,
          studiosCount: studioCounts.get(serialized.id) || 0,
          bookingsCount: bookingCounts.get(serialized.id) || 0,
        };
      });

      return res.status(200).json({
        users: formatted,
        summary: {
          totalUsers: formatted.length,
          totalStudios: studios.length,
          totalBookings: bookings.length,
        },
      });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ message: "Failed to fetch users" });
    }
  });

  app.patch(
    "/api/admin/users/:id/role",
    requireAuth,
    requireAdmin,
    async (req, res) => {
      try {
        const { role } = req.body ?? {};
        if (!["user", "host", "admin"].includes(role)) {
          return res
            .status(400)
            .json({ message: "Role must be 'user', 'host', or 'admin'" });
        }

        if (req.params.id === req.user.id && role !== "admin") {
          return res
            .status(400)
            .json({ message: "You cannot demote your own admin role" });
        }

        const db = await getDb();
        const target = await db
          .collection("user")
          .findOne(buildUserLookupQuery(req.params.id));

        if (!target) {
          return res.status(404).json({ message: "User not found" });
        }

        await db
          .collection("user")
          .updateOne({ _id: target._id }, { $set: { role } });

        return res.status(200).json({
          message: "User role updated",
          role,
        });
      } catch (error) {
        console.error(error);
        return res.status(500).json({ message: "Failed to update user role" });
      }
    }
  );

  // Newsletter & Contact
  app.post("/api/newsletter", async (req, res) => {
    try {
      const email = req.body?.email;
      if (!isValidEmail(email)) {
        return res
          .status(400)
          .json({ message: "Please provide a valid email address" });
      }

      const normalizedEmail = email.trim().toLowerCase();
      const db = await getDb();
      const existing = await db
        .collection("newsletter_subscribers")
        .findOne({ email: normalizedEmail });

      if (existing) {
        return res
          .status(200)
          .json({ message: "You are already subscribed to updates!" });
      }

      await db.collection("newsletter_subscribers").insertOne({
        email: normalizedEmail,
        subscribedAt: new Date(),
      });

      return res
        .status(201)
        .json({ message: "Thanks for subscribing to StudioSpace!" });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ message: "Subscription failed" });
    }
  });

  app.post("/api/contact", async (req, res) => {
    try {
      const { error, data } = validateContactInput(req.body);
      if (error) {
        return res.status(400).json({ message: error });
      }

      const db = await getDb();
      await db.collection("contact_messages").insertOne({
        ...data,
        createdAt: new Date(),
      });

      return res.status(201).json({
        message: "Thank you! Your message has been sent to our team.",
      });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ message: "Failed to send message" });
    }
  });

  return app;
}

const app = createApp();

const isMainModule =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (process.env.NODE_ENV !== "production" && isMainModule) {
  app.listen(PORT, () => {
    console.log(`StudioSpace server is running on port ${PORT}`);
  });
}

export default app;
