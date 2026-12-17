/**
 * Gad Shingiro Portfolio - safe, idempotent database seed.
 * Creates (or updates) the single owner account, the default theme,
 * and the portfolio section scaffold. It never drops or truncates data.
 *
 * Run: npm run db:seed
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import fs from "node:fs";
import path from "node:path";

// tsx is started with --env-file=.env, but load it defensively when absent.
function loadEnvFile(file: string) {
  const full = path.join(process.cwd(), file);
  if (!fs.existsSync(full)) return;
  for (const raw of fs.readFileSync(full, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}
loadEnvFile(".env");
loadEnvFile(".env.local");

const prisma = new PrismaClient();

const DEFAULT_THEME = {
  mode: "auto",
  bg: "#090A0F",
  sidebarBg: "#0E1017",
  cardBg: "#12141B",
  inputBg: "#0B0D12",
  border: "#1F232C",
  text: "#E7ECEF",
  muted: "#8A94A6",
  heading: "#FFFFFF",
  link: "#D7DEE6",
  accent: "#1FDCC4",
  buttonBg: "#151922",
  buttonText: "#FFFFFF",
  glowColor: "#1FDCC4",
  glowIntensity: 0.55,
  radius: 14,
  fontHeading: "'Helvetica Neue', Arial, sans-serif",
  fontBody: "'Inter', 'Segoe UI', Arial, sans-serif",
  trailEnabled: true,
  trailColor: "#1FDCC4",
  trailLength: 18,
  trailSpeed: 0.18,
  trailOpacity: 0.55,
  marqueeEnabled: false,
  marqueeText: "",
  marqueeImage: "",
  marqueeFont: "",
  marqueeDirection: "left",
  marqueeSpeed: 28,
  marqueeBg: "#050505",
  marqueeTextColor: "#d4d4d8",
};

const PORTFOLIO_SCAFFOLD: Array<{ kind: string; title: string; content: unknown }> = [
  {
    kind: "hero",
    title: "Introduction",
    content: {
      name: "Gad Shingiro",
      title: "Filmmaker · Photographer · Creative Technologist",
      intro: "Welcome to my professional portfolio. I create documentaries, films, photography and sound that tell honest stories.",
      photo: "",
      background: "",
      email: "",
      instagram: "",
      facebook: "",
      website: "",
      photoShape: "circle",
      photoZoom: 1,
      photoX: 50,
      photoY: 50,
    },
  },
  { kind: "about", title: "About Me", content: { heading: "About Me", paragraphs: [], image: "", imageShape: "rounded" } },
  { kind: "skills", title: "Skills & Expertise", content: { heading: "Skills & Expertise", groups: [] } },
  { kind: "education", title: "Education", content: { heading: "Education", entries: [] } },
  { kind: "experience", title: "Work Experience", content: { heading: "Work Experience", entries: [] } },
  { kind: "achievements", title: "Achievements & Awards", content: { heading: "Achievements & Awards", entries: [] } },
  { kind: "certificates", title: "Certificates", content: { heading: "Certificates", entries: [] } },
  { kind: "projects", title: "Projects & Productions", content: { heading: "Projects & Productions", productionIds: [] } },
  { kind: "gallery", title: "Photography", content: { heading: "Photography", images: [] } },
  { kind: "services", title: "Services", content: { heading: "Services", items: [] } },
  { kind: "audio", title: "Audio Showcase", content: { heading: "Audio Showcase", productionIds: [] } },
  {
    kind: "contact",
    title: "Contact",
    content: { heading: "Contact", email: "", phone: "", instagram: "", facebook: "", website: "", showForm: true },
  },
];

async function main() {
  const email = (process.env.OWNER_EMAIL || "").trim().toLowerCase();
  const password = process.env.OWNER_PASSWORD || "";
  const name = process.env.OWNER_NAME || "Gad Shingiro";

  if (!email || !password) {
    console.warn(
      "[seed] OWNER_EMAIL / OWNER_PASSWORD are not set. Owner account was not created. " +
        "Add them to .env and run `npm run db:seed` again."
    );
  } else {
    const passwordHash = await bcrypt.hash(password, 12);
    const owner = await prisma.user.upsert({
      where: { email },
      update: { name, passwordHash, role: "OWNER", emailVerified: true },
      create: { email, name, passwordHash, role: "OWNER", emailVerified: true },
    });
    // The owner is the sole primary administrator.
    await prisma.user.updateMany({
      where: { role: "OWNER", NOT: { id: owner.id } },
      data: { role: "VISITOR" },
    });
    console.log(`[seed] Owner ready: ${owner.email}`);
  }

  const theme = await prisma.theme.findUnique({ where: { id: "default" } });
  if (!theme) {
    await prisma.theme.create({ data: { id: "default", config: DEFAULT_THEME } });
    console.log("[seed] Default theme created.");
  }

  const sectionCount = await prisma.portfolioSection.count();
  if (sectionCount === 0) {
    await prisma.portfolioSection.createMany({
      data: PORTFOLIO_SCAFFOLD.map((section, index) => ({
        kind: section.kind,
        title: section.title,
        content: section.content as object,
        draftContent: section.content as object,
        published: false,
        visible: true,
        order: index,
      })),
    });
    console.log("[seed] Portfolio scaffold created (empty state).");
  }

  const portfolioSetting = await prisma.siteSetting.findUnique({ where: { key: "portfolio" } });
  if (!portfolioSetting) {
    await prisma.siteSetting.create({ data: { key: "portfolio", value: { published: false } } });
  }
  const siteSetting = await prisma.siteSetting.findUnique({ where: { key: "site" } });
  if (!siteSetting) {
    await prisma.siteSetting.create({
      data: {
        key: "site",
        value: { name: "Gad Shingiro Portfolio", ownerName: "Gad Shingiro", tagline: "Stories worth keeping." },
      },
    });
  } else {
    const current = siteSetting.value as Record<string, unknown>;
    await prisma.siteSetting.update({
      where: { key: "site" },
      data: {
        value: {
          ...current,
          name: "Gad Shingiro Portfolio",
          ownerName: "Gad Shingiro",
        },
      },
    });
  }

  if (process.argv.includes("--demo")) {
    const existing = await prisma.production.count();
    if (existing === 0) {
      const demo = [
        {
          slug: "welcome-to-gad-shingiro-portfolio",
          type: "VIDEO" as const,
          title: "Welcome to Gad Shingiro Portfolio",
          description: "A short introduction to the platform and the work published here.",
          category: "Introduction",
          featured: true,
        },
        {
          slug: "behind-the-lens",
          type: "DOCUMENTARY" as const,
          title: "Behind the Lens",
          description: "A documentary about the craft and the people behind the camera.",
          category: "Documentary",
          docLength: "SHORT",
        },
        {
          slug: "city-lights",
          type: "IMAGE" as const,
          title: "City Lights",
          description: "A photography study of light after dark.",
          category: "Photography",
        },
        {
          slug: "night-drive",
          type: "AUDIO" as const,
          title: "Night Drive",
          description: "An original instrumental piece.",
          category: "Music",
          inMusicLibrary: true,
          isDefaultTrack: true,
        },
      ];
      for (const item of demo) {
        await prisma.production.create({
          data: {
            ...item,
            status: "PUBLISHED",
            processing: item.type === "IMAGE" || item.type === "AUDIO" ? "READY" : "PENDING",
            publishedAt: new Date(),
          },
        });
      }
      console.log("[seed] Demo productions created (--demo).");
    }
  }

  console.log("[seed] Done. No existing data was deleted.");
}

main()
  .catch((error) => {
    console.error("[seed] Failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
