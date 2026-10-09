import { NextResponse } from "next/server";
import db from "@/lib/db";

export async function GET() {
  const conversations = db.conversation.findMany();
  return NextResponse.json(conversations);
}
