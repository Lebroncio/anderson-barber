"use server";
import { actionClient } from "@/lib/action-client";
import { auth } from "@/lib/auth";
import { returnValidationErrors } from "next-safe-action";
import { headers } from "next/headers";
import { z } from "zod";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import {
  getBookingDay,
  getBookingError,
  getBookingTime,
} from "@/lib/booking-rules";

const inputSchema = z.object({
  serviceId: z.uuid(),
  date: z.date(),
});

export const createBookingCheckoutSession = actionClient
  .inputSchema(inputSchema)
  .action(async ({ parsedInput: { serviceId, date } }) => {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error("STRIPE_SECRET_KEY is not set");
    }
    const session = await auth.api.getSession({
      headers: await headers(),
    });
    if (!session?.user) {
      returnValidationErrors(inputSchema, {
        _errors: ["Unauthorized"],
      });
    }
    const service = await prisma.barbershopService.findUnique({
      where: {
        id: serviceId,
      },
      include: {
        barbershop: true,
      },
    });
    if (!service) {
      returnValidationErrors(inputSchema, {
        _errors: ["Service not found"],
      });
    }
    const bookingError = await getBookingError({
      barbershopId: service.barbershopId,
      userId: session.user.id,
      date,
    });
    if (bookingError) {
      returnValidationErrors(inputSchema, {
        _errors: [bookingError],
      });
    }
    const [year, month, day] = getBookingDay(date).split("-");
    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL ??
      `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: "2025-07-30.basil",
    });
    const checkoutSession = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",
      success_url: `${appUrl}/bookings`,
      cancel_url: `${appUrl}`,
      client_reference_id: session.user.id,
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      metadata: {
        serviceId: service.id,
        barbershopId: service.barbershopId,
        userId: session.user.id,
        date: date.toISOString(),
      },
      line_items: [
        {
          price_data: {
            currency: "brl",
            unit_amount: service.priceInCents,
            product_data: {
              name: `${service.barbershop.name} - ${service.name} em ${day}/${month}/${year} ${getBookingTime(date)}`,
              description: service.description,
              images: [service.imageUrl],
            },
          },
          quantity: 1,
        },
      ],
    });
    return checkoutSession;
  });
