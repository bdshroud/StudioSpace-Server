export const CANONICAL_CATEGORIES = [
  "Photography Studio",
  "Podcast Room",
  "Music Studio",
  "Video Production",
  "Creative Space",
  "Painting Studio",
];

export const LEGACY_AND_ALLOWED_CATEGORIES = [
  ...CANONICAL_CATEGORIES,
  "Photo Studio",
  "Podcast Studio",
  "Video Production Studio",
  "Sound Stage",
  "Art Workshop",
  "Meeting Room",
  "Creative Workspace",
];

const CATEGORY_GROUPS = {
  "photography studio": ["Photography Studio", "Photo Studio"],
  "photo studio": ["Photography Studio", "Photo Studio"],
  "podcast room": ["Podcast Room", "Podcast Studio"],
  "podcast studio": ["Podcast Room", "Podcast Studio"],
  "music studio": ["Music Studio"],
  "video production": [
    "Video Production",
    "Video Production Studio",
    "Sound Stage",
  ],
  "video production studio": [
    "Video Production",
    "Video Production Studio",
    "Sound Stage",
  ],
  "sound stage": ["Video Production", "Video Production Studio", "Sound Stage"],
  "creative space": [
    "Creative Space",
    "Creative Workspace",
    "Meeting Room",
  ],
  "creative workspace": [
    "Creative Space",
    "Creative Workspace",
    "Meeting Room",
  ],
  "meeting room": ["Creative Space", "Creative Workspace", "Meeting Room"],
  "painting studio": ["Painting Studio", "Art Workshop"],
  "art workshop": ["Painting Studio", "Art Workshop"],
};

export function getMatchingCategoryNames(category) {
  if (typeof category !== "string") return [];
  const trimmed = category.trim();
  if (!trimmed) return [];
  const mapped = CATEGORY_GROUPS[trimmed.toLowerCase()];
  return mapped ? Array.from(new Set([trimmed, ...mapped])) : [trimmed];
}

export function isValidImageUrl(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isValidEmail(email) {
  if (typeof email !== "string") return false;
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) && trimmed.length <= 254;
}

export function normalizeRole(role) {
  if (typeof role !== "string") return "user";
  const lower = role.trim().toLowerCase();
  if (lower === "admin") return "admin";
  if (lower === "host" || lower === "recruiter") return "host";
  if (lower === "user" || lower === "seeker") return "user";
  return "user";
}

export function validateStudioInput(body, { partial = false } = {}) {
  if (!body || typeof body !== "object") {
    return { error: "Invalid studio payload" };
  }

  const data = {};

  if (!partial || body.name !== undefined) {
    if (typeof body.name !== "string" || body.name.trim().length < 2) {
      return { error: "Studio name must be at least 2 characters" };
    }
    data.name = body.name.trim();
  }

  if (!partial || body.category !== undefined) {
    if (typeof body.category !== "string" || !body.category.trim()) {
      return { error: "Studio category is required" };
    }
    data.category = body.category.trim();
  }

  if (!partial || body.location !== undefined) {
    if (typeof body.location !== "string" || body.location.trim().length < 2) {
      return { error: "Studio location is required" };
    }
    data.location = body.location.trim();
  }

  if (!partial || body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isFinite(price) || price <= 0) {
      return { error: "Hourly price must be greater than 0" };
    }
    data.price = Number(price.toFixed(2));
  }

  if (!partial || body.securityDeposit !== undefined) {
    const securityDeposit = Number(body.securityDeposit ?? 0);
    if (!Number.isFinite(securityDeposit) || securityDeposit < 0) {
      return { error: "Security deposit cannot be negative" };
    }
    data.securityDeposit = Number(securityDeposit.toFixed(2));
  }

  if (!partial || body.maxCapacity !== undefined) {
    const maxCapacity = Number(body.maxCapacity);
    if (!Number.isInteger(maxCapacity) || maxCapacity < 1) {
      return { error: "Maximum capacity must be at least 1" };
    }
    data.maxCapacity = maxCapacity;
  }

  if (!partial || body.image !== undefined) {
    if (!isValidImageUrl(body.image)) {
      return { error: "A valid studio image URL is required" };
    }
    data.image = body.image.trim();
  }

  if (body.gallery !== undefined) {
    if (!Array.isArray(body.gallery)) {
      return { error: "Gallery must be an array of image URLs" };
    }
    const cleanGallery = body.gallery
      .filter((item) => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean);
    for (const url of cleanGallery) {
      if (!isValidImageUrl(url)) {
        return { error: "All gallery URLs must be valid http(s) URLs" };
      }
    }
    data.gallery = Array.from(new Set(cleanGallery));
  }

  if (!partial || body.amenities !== undefined) {
    if (!Array.isArray(body.amenities)) {
      return { error: "Amenities must be a list" };
    }
    const cleanAmenities = Array.from(
      new Set(
        body.amenities
          .filter((item) => typeof item === "string")
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );
    if (cleanAmenities.length === 0) {
      return { error: "Please select at least one amenity" };
    }
    data.amenities = cleanAmenities;
  }

  if (!partial || body.overview !== undefined) {
    if (typeof body.overview !== "string" || body.overview.trim().length < 10) {
      return { error: "Detailed overview must be at least 10 characters" };
    }
    data.overview = body.overview.trim();
  }

  if (partial && Object.keys(data).length === 0) {
    return { error: "No valid studio fields provided to update" };
  }

  return { data };
}

export function validateBookingInput(body, now = new Date()) {
  const { studioId, date, time, durationHours = 1, notes = "" } = body ?? {};

  if (typeof studioId !== "string" || !studioId.trim()) {
    return { error: "A valid studioId, date and time are required" };
  }

  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { error: "A valid booking date (YYYY-MM-DD) is required" };
  }

  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return { error: "A valid booking time (HH:MM) is required" };
  }

  const [year, month, day] = date.split("-").map(Number);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  if (
    parsedDate.getUTCFullYear() !== year ||
    parsedDate.getUTCMonth() + 1 !== month ||
    parsedDate.getUTCDate() !== day
  ) {
    return { error: "Invalid calendar date" };
  }

  const todayYear = now.getFullYear();
  const todayMonth = String(now.getMonth() + 1).padStart(2, "0");
  const todayDay = String(now.getDate()).padStart(2, "0");
  const todayStr = `${todayYear}-${todayMonth}-${todayDay}`;
  if (date < todayStr) {
    return { error: "Booking date cannot be in the past" };
  }

  const parsedDuration = Number(durationHours);
  if (!Number.isInteger(parsedDuration) || parsedDuration < 1 || parsedDuration > 12) {
    return { error: "Duration must be between 1 and 12 hours" };
  }

  if (notes !== undefined && typeof notes !== "string") {
    return { error: "Booking notes must be text" };
  }

  const cleanNotes = typeof notes === "string" ? notes.trim().slice(0, 500) : "";

  return {
    data: {
      studioId: studioId.trim(),
      date,
      time,
      durationHours: parsedDuration,
      notes: cleanNotes,
    },
  };
}

export function validateReviewInput(body) {
  const { rating, comment } = body ?? {};

  if (
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5 ||
    typeof comment !== "string" ||
    !comment.trim()
  ) {
    return { error: "Valid rating (1-5) and comment are required" };
  }

  return {
    data: {
      rating,
      comment: comment.trim().slice(0, 1000),
    },
  };
}

export function validateContactInput(body) {
  const { name, email, subject, message } = body ?? {};
  if (typeof name !== "string" || name.trim().length < 2) {
    return { error: "Please enter your name" };
  }
  if (!isValidEmail(email)) {
    return { error: "Please enter a valid email address" };
  }
  if (typeof subject !== "string" || subject.trim().length < 3) {
    return { error: "Please enter a subject" };
  }
  if (typeof message !== "string" || message.trim().length < 10) {
    return { error: "Message must be at least 10 characters" };
  }
  return {
    data: {
      name: name.trim().slice(0, 120),
      email: email.trim().toLowerCase(),
      subject: subject.trim().slice(0, 160),
      message: message.trim().slice(0, 2000),
    },
  };
}

export function buildStudioFilterQuery(query = {}) {
  const filter = {};
  const { q, category, minPrice, maxPrice, minCapacity } = query;

  if (typeof category === "string" && category.trim() && category.trim().toLowerCase() !== "all") {
    const names = getMatchingCategoryNames(category);
    filter.category = { $in: names };
  }

  if (typeof q === "string" && q.trim()) {
    const escaped = q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");
    filter.$or = [
      { name: regex },
      { location: regex },
      { category: regex },
      { overview: regex },
    ];
  }

  const priceCond = {};
  if (minPrice !== undefined && minPrice !== "") {
    const minP = Number(minPrice);
    if (Number.isFinite(minP) && minP >= 0) priceCond.$gte = minP;
  }
  if (maxPrice !== undefined && maxPrice !== "") {
    const maxP = Number(maxPrice);
    if (Number.isFinite(maxP) && maxP >= 0) priceCond.$lte = maxP;
  }
  if (Object.keys(priceCond).length > 0) {
    filter.price = priceCond;
  }

  if (minCapacity !== undefined && minCapacity !== "") {
    const cap = Number(minCapacity);
    if (Number.isFinite(cap) && cap > 0) {
      filter.maxCapacity = { $gte: cap };
    }
  }

  return filter;
}

export function buildStudioSort(sort) {
  switch (sort) {
    case "price_asc":
      return { price: 1, createdAt: -1 };
    case "price_desc":
      return { price: -1, createdAt: -1 };
    case "rating_desc":
      return { rating: -1, reviews: -1 };
    case "newest":
    default:
      return { createdAt: -1 };
  }
}
