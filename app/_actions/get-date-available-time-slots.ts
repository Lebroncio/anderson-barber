"use server";

import { actionClient } from "@/lib/action-client";
import { auth } from "@/lib/auth";
import { getAvailableTimeSlots, getBookingDay } from "@/lib/booking-rules";
import { returnValidationErrors } from "next-safe-action";
import { headers } from "next/headers";
import z from "zod";

const inputSchema = z.object({
  barbershopId: z.uuid(),
  date: z.date(),
});

export const getDateAvailableTimeSlots = actionClient
  .inputSchema(inputSchema)
  .action(async ({ parsedInput: { barbershopId, date } }) => {
    const session = await auth.api.getSession({
      headers: await headers(),
    });
    if (!session?.user) {
      returnValidationErrors(inputSchema, {
        _errors: ["Unauthorized"],
      });
    }
    return getAvailableTimeSlots(barbershopId, getBookingDay(date));
  });
