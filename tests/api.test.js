import test from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { createApp } from "../index.js";
import {
  buildStudioFilterQuery,
  validateBookingInput,
  validateReviewInput,
  validateStudioInput,
} from "../validation.js";

function matchesFilter(doc, filter) {
  for (const [key, condition] of Object.entries(filter)) {
    if (key === "$or") {
      const ok = condition.some((sub) => matchesFilter(doc, sub));
      if (!ok) return false;
      continue;
    }

    const value = doc[key];
    if (
      condition &&
      typeof condition === "object" &&
      !(condition instanceof RegExp) &&
      !(condition instanceof ObjectId) &&
      !(condition instanceof Date)
    ) {
      if ("$in" in condition) {
        if (!condition.$in.includes(value)) return false;
      }
      if ("$gte" in condition && !(value >= condition.$gte)) return false;
      if ("$lte" in condition && !(value <= condition.$lte)) return false;
      continue;
    }

    if (condition instanceof RegExp) {
      if (typeof value !== "string" || !condition.test(value)) return false;
      continue;
    }

    if (condition instanceof ObjectId) {
      if (!(value instanceof ObjectId) || !value.equals(condition)) {
        return false;
      }
      continue;
    }

    if (value !== condition) return false;
  }
  return true;
}

function createMemoryDb(seed = {}) {
  const store = {
    studios: [...(seed.studios || [])],
    bookings: [...(seed.bookings || [])],
    reviews: [...(seed.reviews || [])],
    user: [...(seed.user || [])],
    newsletter_subscribers: [...(seed.newsletter_subscribers || [])],
    contact_messages: [...(seed.contact_messages || [])],
  };

  return {
    store,
    collection(name) {
      if (!store[name]) store[name] = [];
      const rows = store[name];
      return {
        async createIndex() {
          return "mock_index";
        },
        find(filter = {}) {
          let result = rows.filter((doc) => matchesFilter(doc, filter));
          return {
            sort(spec = {}) {
              const entries = Object.entries(spec);
              result = [...result].sort((a, b) => {
                for (const [k, dir] of entries) {
                  const av = a[k] ?? 0;
                  const bv = b[k] ?? 0;
                  if (av < bv) return dir === 1 ? -1 : 1;
                  if (av > bv) return dir === 1 ? 1 : -1;
                }
                return 0;
              });
              return this;
            },
            async toArray() {
              return result.map((item) => ({ ...item }));
            },
          };
        },
        async findOne(filter = {}) {
          const match = rows.find((doc) => matchesFilter(doc, filter));
          return match ? { ...match } : null;
        },
        async insertOne(doc) {
          const _id = doc._id || new ObjectId();
          rows.push({ ...doc, _id });
          return { insertedId: _id };
        },
        async updateOne(filter, update) {
          const idx = rows.findIndex((doc) => matchesFilter(doc, filter));
          if (idx === -1) return { matchedCount: 0, modifiedCount: 0 };
          if (update.$set) {
            rows[idx] = { ...rows[idx], ...update.$set };
          }
          return { matchedCount: 1, modifiedCount: 1 };
        },
        async updateMany(filter, update) {
          let modified = 0;
          for (let i = 0; i < rows.length; i++) {
            if (matchesFilter(rows[i], filter)) {
              if (update.$set) rows[i] = { ...rows[i], ...update.$set };
              modified += 1;
            }
          }
          return { matchedCount: modified, modifiedCount: modified };
        },
        async deleteOne(filter) {
          const idx = rows.findIndex((doc) => matchesFilter(doc, filter));
          if (idx === -1) return { deletedCount: 0 };
          rows.splice(idx, 1);
          return { deletedCount: 1 };
        },
        async deleteMany(filter) {
          const before = rows.length;
          store[name] = rows.filter((doc) => !matchesFilter(doc, filter));
          return { deletedCount: before - store[name].length };
        },
        aggregate(pipeline) {
          return {
            async toArray() {
              const matchStage = pipeline.find((s) => s.$match);
              const filtered = matchStage
                ? rows.filter((doc) => matchesFilter(doc, matchStage.$match))
                : rows;
              if (filtered.length === 0) return [];
              const sum = filtered.reduce((acc, r) => acc + r.rating, 0);
              return [
                {
                  _id: matchStage?.$match?.studioId || "all",
                  averageRating: sum / filtered.length,
                  totalReviews: filtered.length,
                },
              ];
            },
          };
        },
      };
    },
  };
}

async function startTestServer(db, usersByToken) {
  const app = createApp({
    getDb: async () => db,
    ensureBookingIndex: async () => {},
    authenticateRequest: (req, res, next) => {
      const authHeader = req.headers.authorization || "";
      const token = authHeader.replace(/^Bearer\s+/i, "").trim();
      const user = usersByToken[token];
      if (!user) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      req.user = user;
      return next();
    },
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { server, baseUrl };
}

test("validation helpers enforce studio, booking, review, and filter rules", () => {
  const studioErr = validateStudioInput({ name: "A" });
  assert.ok(studioErr.error);

  const studioOk = validateStudioInput({
    name: "Skyline Studio",
    category: "Photography Studio",
    location: "NYC",
    price: 90,
    securityDeposit: 100,
    maxCapacity: 8,
    image: "https://example.com/studio.jpg",
    amenities: ["Wi-Fi", "Lighting Equipment"],
    overview: "Bright photography loft with cyclorama wall.",
  });
  assert.equal(studioOk.error, undefined);
  assert.equal(studioOk.data.price, 90);

  const pastBooking = validateBookingInput(
    { studioId: "s1", date: "2020-01-01", time: "10:00" },
    new Date("2026-06-01T10:00:00Z")
  );
  assert.match(pastBooking.error, /past/i);

  const validReview = validateReviewInput({ rating: 5, comment: "Great!" });
  assert.equal(validReview.data.rating, 5);

  const filter = buildStudioFilterQuery({
    category: "Photography Studio",
    maxPrice: "120",
  });
  assert.ok(filter.category.$in.includes("Photo Studio"));
  assert.equal(filter.price.$lte, 120);
});

test("StudioSpace-Server end-to-end API flow", async (t) => {
  const hostUser = {
    id: "host-1",
    name: "Host Maya",
    email: "maya@example.com",
    role: "host",
  };
  const renterUser = {
    id: "renter-1",
    name: "Creator Sam",
    email: "sam@example.com",
    role: "user",
  };
  const adminUser = {
    id: "admin-1",
    name: "Admin Alex",
    email: "alex@example.com",
    role: "admin",
  };

  const db = createMemoryDb({
    user: [hostUser, renterUser, adminUser],
  });

  const { server, baseUrl } = await startTestServer(db, {
    "host-token": hostUser,
    "renter-token": renterUser,
    "admin-token": adminUser,
  });

  t.after(() => server.close());

  // 1. Health check
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthData = await healthRes.json();
  assert.equal(healthData.status, "ok");

  // 2. Host creates a studio
  const createRes = await fetch(`${baseUrl}/api/studios`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer host-token",
    },
    body: JSON.stringify({
      name: "Aurora Photo Loft",
      category: "Photography Studio",
      location: "SoHo, NY",
      price: 80,
      securityDeposit: 120,
      maxCapacity: 10,
      image: "https://example.com/a.jpg",
      gallery: ["https://example.com/b.jpg"],
      amenities: ["Wi-Fi", "Lighting Equipment"],
      overview: "Sunlit photography loft with studio lighting and backdrops.",
    }),
  });
  assert.equal(createRes.status, 201);
  const createdBody = await createRes.json();
  const studioId = createdBody.studio.id;
  assert.equal(createdBody.studio.gallery.length, 2);

  // 3. Search & category alias filter
  const searchRes = await fetch(
    `${baseUrl}/api/studios?category=${encodeURIComponent("Photo Studio")}&q=Aurora`
  );
  assert.equal(searchRes.status, 200);
  const listed = await searchRes.json();
  assert.equal(listed.length, 1);

  // 4. Prevent host from booking own studio
  const selfBookRes = await fetch(`${baseUrl}/api/bookings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer host-token",
    },
    body: JSON.stringify({
      studioId,
      date: "2027-05-10",
      time: "14:00",
      durationHours: 2,
    }),
  });
  assert.equal(selfBookRes.status, 400);

  // 5. Renter creates a booking
  const bookRes = await fetch(`${baseUrl}/api/bookings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer renter-token",
    },
    body: JSON.stringify({
      studioId,
      date: "2027-05-10",
      time: "14:00",
      durationHours: 3,
      notes: "Editorial shoot",
    }),
  });
  assert.equal(bookRes.status, 201);
  const bookData = await bookRes.json();
  assert.equal(bookData.totalPrice, 240);

  // 6. Availability endpoint lists booked slot
  const availRes = await fetch(
    `${baseUrl}/api/studios/${studioId}/availability?date=2027-05-10`
  );
  const availData = await availRes.json();
  assert.equal(availData.bookedSlots.length, 1);
  assert.equal(availData.bookedSlots[0].time, "14:00");

  // 7. Duplicate slot returns 409
  const dupRes = await fetch(`${baseUrl}/api/bookings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer renter-token",
    },
    body: JSON.stringify({
      studioId,
      date: "2027-05-10",
      time: "14:00",
    }),
  });
  assert.equal(dupRes.status, 409);

  // 8. Host sees incoming request and confirms it
  const hostReqRes = await fetch(`${baseUrl}/api/host-bookings`, {
    headers: { Authorization: "Bearer host-token" },
  });
  assert.equal(hostReqRes.status, 200);
  const hostBookings = await hostReqRes.json();
  assert.equal(hostBookings.length, 1);
  assert.equal(hostBookings[0].guest.email, "sam@example.com");

  const confirmRes = await fetch(
    `${baseUrl}/api/bookings/${bookData.bookingId}/status`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer host-token",
      },
      body: JSON.stringify({ status: "Confirmed" }),
    }
  );
  assert.equal(confirmRes.status, 200);

  // 9. Dashboard stats reflect confirmed booking & earnings
  const statsRes = await fetch(`${baseUrl}/api/dashboard/stats`, {
    headers: { Authorization: "Bearer host-token" },
  });
  const stats = await statsRes.json();
  assert.equal(stats.myStudiosCount, 1);
  assert.equal(stats.hostConfirmedCount, 1);
  assert.equal(stats.estimatedEarnings, 240);

  // 10. Renter posts a review and rating updates
  const reviewRes = await fetch(`${baseUrl}/api/studios/${studioId}/reviews`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer renter-token",
    },
    body: JSON.stringify({ rating: 5, comment: "Amazing lighting and host!" }),
  });
  assert.equal(reviewRes.status, 201);
  const reviewData = await reviewRes.json();
  assert.equal(reviewData.rating, 5);
  assert.equal(reviewData.reviews, 1);

  // 11. Admin endpoint blocks non-admin and works for admin
  const nonAdminRes = await fetch(`${baseUrl}/api/admin/users`, {
    headers: { Authorization: "Bearer renter-token" },
  });
  assert.equal(nonAdminRes.status, 403);

  const adminUsersRes = await fetch(`${baseUrl}/api/admin/users`, {
    headers: { Authorization: "Bearer admin-token" },
  });
  assert.equal(adminUsersRes.status, 200);
  const adminUsersBody = await adminUsersRes.json();
  assert.equal(adminUsersBody.users.length, 3);

  const roleRes = await fetch(
    `${baseUrl}/api/admin/users/${renterUser.id}/role`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer admin-token",
      },
      body: JSON.stringify({ role: "host" }),
    }
  );
  assert.equal(roleRes.status, 200);

  // 12. Newsletter & Contact endpoints
  const newsRes = await fetch(`${baseUrl}/api/newsletter`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "creator@example.com" }),
  });
  assert.equal(newsRes.status, 201);

  const contactRes = await fetch(`${baseUrl}/api/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Sam",
      email: "sam@example.com",
      subject: "Studio listing question",
      message: "Can I add custom studio equipment policies?",
    }),
  });
  assert.equal(contactRes.status, 201);
});
