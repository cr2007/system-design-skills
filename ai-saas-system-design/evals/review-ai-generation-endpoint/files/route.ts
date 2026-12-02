// app/api/reports/generate/route.ts
import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { embed } from "@/lib/embeddings";
import { getSessionUser } from "@/lib/auth";

const anthropic = new Anthropic({ apiKey: process.env.NEXT_PUBLIC_ANTHROPIC_API_KEY });

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { workspaceId, topic, instructions } = await req.json();

  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace || workspace.credits < 1) {
    return NextResponse.json({ error: "no credits" }, { status: 402 });
  }

  const queryVector = await embed(topic);
  const chunks = await prisma.$queryRaw<{ content: string }[]>`
    SELECT content FROM chunks
    WHERE workspace_id = ${workspaceId}
    ORDER BY embedding <=> ${queryVector}::vector
    LIMIT 40`;

  const system = `You are a report writer for ${workspace.name}. ${instructions}
Return JSON: {"title": string, "sections": [{"heading": string, "body": string}]}`;
  const prompt = `Topic: ${topic}\n\nSources:\n${chunks.map((c) => c.content).join("\n---\n")}`;
  console.log("report prompt", { system, prompt });

  let text = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const msg = await anthropic.messages.create({
        model: "claude-opus-5-5",
        max_tokens: 64000,
        system,
        messages: [{ role: "user", content: prompt }],
      });
      text = msg.content[0].type === "text" ? msg.content[0].text : "";
      break;
    } catch (err) {
      console.error("attempt failed", err);
    }
  }

  const report = JSON.parse(text);
  const cost = Math.ceil(text.length / 4 / 1000);

  await prisma.report.create({
    data: { workspaceId, userId: user.id, title: report.title, sections: report.sections },
  });
  await prisma.workspace.update({
    where: { id: workspaceId },
    data: { credits: workspace.credits - cost },
  });

  return NextResponse.json(report);
}
