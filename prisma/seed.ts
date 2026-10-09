import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const stages = [
    { id: "new", name: "New", color: "#6366f1", position: 0 },
    { id: "contacted", name: "Contacted", color: "#f59e0b", position: 1 },
    { id: "qualified", name: "Qualified", color: "#3b82f6", position: 2 },
    { id: "proposal", name: "Proposal", color: "#8b5cf6", position: 3 },
    { id: "won", name: "Won", color: "#10b981", position: 4 },
    { id: "lost", name: "Lost", color: "#ef4444", position: 5 },
  ];

  for (const stage of stages) {
    await prisma.stage.upsert({
      where: { id: stage.id },
      update: {},
      create: stage,
    });
  }

  const leads = [
    { name: "Ravi Sharma", company: "Sharma Traders", value: 45000, phone: "+919876543210", email: "ravi@sharmatraders.com", source: "meta", stageId: "new" },
    { name: "Priya Mehta", company: "Mehta Jewels", value: 120000, phone: "+919812345678", email: "priya@mehtajewels.com", source: "google", stageId: "new" },
    { name: "Arjun Patel", company: "Patel Auto Parts", value: 85000, phone: "+919823456789", email: "arjun@patelauto.com", source: "whatsapp", stageId: "contacted" },
    { name: "Sunita Reddy", company: "Reddy Pharma", value: 250000, phone: "+919834567890", email: "sunita@reddypharma.com", source: "form", stageId: "qualified" },
    { name: "Kiran Kumar", company: "Kumar Textiles", value: 175000, phone: "+919845678901", email: "kiran@kumartextiles.com", source: "meta", stageId: "won" },
  ];

  for (const lead of leads) {
    await prisma.lead.create({ data: lead });
  }

  console.log("✅ Database seeded successfully");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
