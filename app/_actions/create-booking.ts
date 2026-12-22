"use server";
import { actionClient } from "@/lib/action-client";
import { auth } from "@/lib/auth";
import {
  getBookingError,
  isPaymentRequired,
  isUniqueConstraintError,
} from "@/lib/booking-rules";
import { prisma } from "@/lib/prisma";
import { returnValidationErrors } from "next-safe-action";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

const inputSchema = z.object({
  serviceId: z.uuid(),
  date: z.date(),
});

export const createBooking = actionClient
  .inputSchema(inputSchema)
  .action(async ({ parsedInput: { serviceId, date } }) => {
    const session = await auth.api.getSession({
      headers: await headers(),
    });
    if (!session?.user) {
      returnValidationErrors(inputSchema, {
        _errors: ["Unauthorized"],
      });
    }
    if (isPaymentRequired()) {
      returnValidationErrors(inputSchema, {
        _errors: [
          "Para confirmar, conclua o pagamento pela página da barbearia.",
        ],
      });
    }
    const service = await prisma.barbershopService.findUnique({
      where: {
        id: serviceId,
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
    try {
      const booking = await prisma.booking.create({
        data: {
          serviceId,
          date,
          userId: session.user.id,
          barbershopId: service.barbershopId,
        },
      });
      revalidatePath("/bookings");
      return booking;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        returnValidationErrors(inputSchema, {
          _errors: ["Este horário acabou de ser reservado por outra pessoa."],
        });
      }
      throw error;
    }
  });
