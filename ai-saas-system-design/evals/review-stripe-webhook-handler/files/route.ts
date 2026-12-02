// app/api/webhooks/stripe/route.ts
import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { sendEmail } from "@/lib/email";
import { generateInvoicePdf } from "@/lib/pdf";

export async function POST(req: Request) {
  const prisma = new PrismaClient();
  const event = await req.json();

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const user = await prisma.user.findUnique({
        where: { email: session.customer_details.email },
      });

      await prisma.purchase.create({
        data: {
          userId: user!.id,
          productId: session.metadata.productId,
          amount: session.amount_total,
        },
      });

      const pdf = await generateInvoicePdf(user!, session);
      await sendEmail(user!.email, "Thanks for your purchase!", pdf);
    }

    if (event.type === "customer.subscription.created") {
      const sub = event.data.object;
      await prisma.subscription.create({
        data: { stripeId: sub.id, customerId: sub.customer, status: sub.status },
      });
    }

    if (event.type === "customer.subscription.updated") {
      const sub = event.data.object;
      const existing = await prisma.subscription.findUnique({
        where: { stripeId: sub.id },
      });
      if (!existing) {
        throw new Error("Subscription not found");
      }
      await prisma.subscription.update({
        where: { stripeId: sub.id },
        data: { status: sub.status },
      });
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
