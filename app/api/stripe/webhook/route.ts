import { isUniqueConstraintError } from "@/lib/booking-rules";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import Stripe from "stripe";

const BOOKING_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
]);

const getPaymentIntentId = (session: Stripe.Checkout.Session) =>
  typeof session.payment_intent === "string"
    ? session.payment_intent
    : (session.payment_intent?.id ?? null);

const refundUnavailableSlot = async (
  stripe: Stripe,
  paymentIntentId: string | null,
) => {
  if (!paymentIntentId) {
    return;
  }
  try {
    await stripe.refunds.create({
      payment_intent: paymentIntentId,
      reason: "duplicate",
    });
  } catch (error) {
    console.error("Erro ao reembolsar horário indisponível:", error);
  }
};

export const POST = async (request: Request) => {
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json(
      { error: "Stripe não configurado" },
      { status: 503 },
    );
  }
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Assinatura ausente" }, { status: 400 });
  }
  const text = await request.text();
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      text,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    return NextResponse.json({ error: "Assinatura inválida" }, { status: 400 });
  }
  if (!BOOKING_EVENTS.has(event.type)) {
    return NextResponse.json({ received: true });
  }
  const session = event.data.object as Stripe.Checkout.Session;
  if (session.payment_status !== "paid") {
    return NextResponse.json({ received: true });
  }
  const date = session.metadata?.date ? new Date(session.metadata.date) : null;
  const serviceId = session.metadata?.serviceId;
  const barbershopId = session.metadata?.barbershopId;
  const userId = session.metadata?.userId;
  if (
    !date ||
    Number.isNaN(date.getTime()) ||
    !serviceId ||
    !barbershopId ||
    !userId
  ) {
    return NextResponse.json({ error: "Dados incompletos" }, { status: 400 });
  }
  const paymentIntentId = getPaymentIntentId(session);
  try {
    await prisma.booking.create({
      data: {
        barbershopId,
        serviceId,
        date,
        userId,
        stripeChargeId: paymentIntentId,
        stripeCheckoutSessionId: session.id,
      },
    });
  } catch (error) {
    if (!isUniqueConstraintError(error)) {
      throw error;
    }
    const existingBooking = await prisma.booking.findUnique({
      where: { stripeCheckoutSessionId: session.id },
      select: { id: true },
    });
    if (!existingBooking) {
      await refundUnavailableSlot(stripe, paymentIntentId);
    }
  }
  revalidatePath("/bookings");
  return NextResponse.json({ received: true });
};
