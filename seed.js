import "dotenv/config";
import { connectToMongoDB } from "./index.js";

const sampleStudios = [
  {
    id: "studio-aurora-photo",
    name: "Aurora Daylight Photo Loft",
    category: "Photography Studio",
    location: "SoHo, New York",
    price: 85,
    securityDeposit: 150,
    maxCapacity: 12,
    rating: 4.9,
    reviews: 2,
    image:
      "https://images.unsplash.com/photo-1598899134739-24c46f58b8c0?auto=format&fit=crop&w=1200&q=80",
    gallery: [
      "https://images.unsplash.com/photo-1598899134739-24c46f58b8c0?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1524758631624-e2822e304c36?auto=format&fit=crop&w=1200&q=80",
    ],
    amenities: [
      "Wi-Fi",
      "Air Conditioning",
      "Lighting Equipment",
      "Camera Equipment",
      "Furniture",
      "Restroom",
    ],
    overview:
      "Floor-to-ceiling south-facing windows flood this 1,800 sq ft cyclorama loft with natural daylight. Equipped with Profoto strobes, C-stands, backdrops, and a private hair and makeup dressing area.",
    userName: "Maya Lin",
    userEmail: "maya@studiospace.example",
    ownerId: "seed-host-1",
    createdAt: new Date("2026-11-01T10:00:00Z"),
  },
  {
    id: "studio-echo-podcast",
    name: "EchoWave Podcast Suite",
    category: "Podcast Room",
    location: "Austin, Texas",
    price: 55,
    securityDeposit: 75,
    maxCapacity: 6,
    rating: 4.8,
    reviews: 1,
    image:
      "https://images.unsplash.com/photo-1590602847861-f357a9332bbc?auto=format&fit=crop&w=1200&q=80",
    gallery: [
      "https://images.unsplash.com/photo-1590602847861-f357a9332bbc?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1478737270239-2f02b77fc618?auto=format&fit=crop&w=1200&q=80",
    ],
    amenities: [
      "Wi-Fi",
      "Air Conditioning",
      "Soundproofing",
      "Lighting Equipment",
      "Restroom",
    ],
    overview:
      "Turnkey four-person audio and 4K video podcast room featuring Shure SM7B microphones, RODECaster Pro II, acoustic wall treatment, and customizable RGB ambient lighting.",
    userName: "Jordan Vance",
    userEmail: "jordan@studiospace.example",
    ownerId: "seed-host-2",
    createdAt: new Date("2026-11-05T10:00:00Z"),
  },
  {
    id: "studio-analog-music",
    name: "Velvet Analog Recording Room",
    category: "Music Studio",
    location: "Silver Lake, Los Angeles",
    price: 110,
    securityDeposit: 200,
    maxCapacity: 8,
    rating: 5.0,
    reviews: 1,
    image:
      "https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?auto=format&fit=crop&w=1200&q=80",
    gallery: [
      "https://images.unsplash.com/photo-1598488035139-bdbb2231ce04?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=1200&q=80",
    ],
    amenities: [
      "Wi-Fi",
      "Air Conditioning",
      "Parking",
      "Soundproofing",
      "Restroom",
    ],
    overview:
      "Acoustically engineered tracking room and vocal booth with Neve preamps, vintage Fender amps, upright piano, and isolated monitoring control room.",
    userName: "Devon Brooks",
    userEmail: "devon@studiospace.example",
    ownerId: "seed-host-3",
    createdAt: new Date("2026-11-10T10:00:00Z"),
  },
  {
    id: "studio-frame-video",
    name: "FrameHouse Sound Stage",
    category: "Video Production",
    location: "Brooklyn, New York",
    price: 145,
    securityDeposit: 300,
    maxCapacity: 20,
    rating: 4.7,
    reviews: 1,
    image:
      "https://images.unsplash.com/photo-1574717024653-61fd2cf4d44d?auto=format&fit=crop&w=1200&q=80",
    gallery: [
      "https://images.unsplash.com/photo-1574717024653-61fd2cf4d44d?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1485846234645-a62644f84728?auto=format&fit=crop&w=1200&q=80",
    ],
    amenities: [
      "Wi-Fi",
      "Air Conditioning",
      "Parking",
      "Lighting Equipment",
      "Soundproofing",
      "Camera Equipment",
      "Restroom",
    ],
    overview:
      "Pre-lit green screen and black-box production stage with motorized lighting grid, freight elevator access, client lounge, and quiet HVAC for dialogue recording.",
    userName: "Elena Morales",
    userEmail: "elena@studiospace.example",
    ownerId: "seed-host-4",
    createdAt: new Date("2026-11-14T10:00:00Z"),
  },
  {
    id: "studio-atelier-creative",
    name: "Moss & Timber Creative Hub",
    category: "Creative Space",
    location: "Portland, Oregon",
    price: 65,
    securityDeposit: 100,
    maxCapacity: 16,
    rating: 4.8,
    reviews: 1,
    image:
      "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1200&q=80",
    gallery: [
      "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1497366811353-6870744d04b2?auto=format&fit=crop&w=1200&q=80",
    ],
    amenities: ["Wi-Fi", "Air Conditioning", "Parking", "Furniture", "Restroom"],
    overview:
      "Modular creative workspace built for design sprints, brand shoots, workshops, and content creator pop-ups with movable oak tables and 4K display walls.",
    userName: "Noah Takahashi",
    userEmail: "noah@studiospace.example",
    ownerId: "seed-host-5",
    createdAt: new Date("2026-11-18T10:00:00Z"),
  },
  {
    id: "studio-canvas-painting",
    name: "Canvas & Clay Art Workshop",
    category: "Painting Studio",
    location: "Chicago, Illinois",
    price: 50,
    securityDeposit: 80,
    maxCapacity: 14,
    rating: 4.9,
    reviews: 1,
    image:
      "https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=1200&q=80",
    gallery: [
      "https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=1200&q=80",
      "https://images.unsplash.com/photo-1460661419201-fd4cecdf8a8b?auto=format&fit=crop&w=1200&q=80",
    ],
    amenities: ["Wi-Fi", "Lighting Equipment", "Furniture", "Restroom"],
    overview:
      "North-lit fine art atelier complete with wooden easels, deep utility sinks, drying racks, and spacious worktables ideal for painting sessions or small classes.",
    userName: "Clara Sterling",
    userEmail: "clara@studiospace.example",
    ownerId: "seed-host-6",
    createdAt: new Date("2026-11-22T10:00:00Z"),
  },
];

async function seed() {
  const mongoClient = await connectToMongoDB();
  try {
    const db = mongoClient.db("studio-space");
    const studiosCol = db.collection("studios");

    let inserted = 0;
    for (const studio of sampleStudios) {
      const result = await studiosCol.updateOne(
        { id: studio.id },
        { $setOnInsert: studio },
        { upsert: true }
      );
      if (result.upsertedCount > 0) inserted += 1;
    }

    console.log(
      `Seed complete: ${inserted} new studio(s) inserted (${sampleStudios.length} total seed records checked).`
    );
  } finally {
    await mongoClient.close();
  }
}

seed().catch((error) => {
  console.error("Failed to seed database:", error);
  process.exit(1);
});
