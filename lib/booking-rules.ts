import { prisma } from "./prisma";

export const BOOKING_TIME_ZONE = "America/Sao_Paulo";
const BOOKING_TIME_ZONE_OFFSET = "-03:00";
export const MAX_ACTIVE_BOOKINGS_PER_USER = 3;

export const TIME_SLOTS = [
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "12:00",
  "12:30",
  "13:00",
  "13:30",
  "14:00",
  "14:30",
  "15:00",
  "15:30",
  "16:00",
  "16:30",
  "17:00",
  "17:30",
  "18:00",
];

const timeFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: BOOKING_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BOOKING_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const activeBookingFilter = {
  OR: [{ cancelled: false }, { cancelled: null }],
};

export const getBookingTime = (date: Date) => timeFormatter.format(date);

export const getBookingDay = (date: Date) => dayFormatter.format(date);

export const getBookingDayRange = (day: string) => ({
  start: new Date(`${day}T00:00:00.000${BOOKING_TIME_ZONE_OFFSET}`),
  end: new Date(`${day}T23:59:59.999${BOOKING_TIME_ZONE_OFFSET}`),
});

export const parseBookingDateTime = (value: string) => {
  const hasTimeZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(value);
  return new Date(hasTimeZone ? value : `${value}${BOOKING_TIME_ZONE_OFFSET}`);
};

export const isBookingSlot = (date: Date) =>
  !Number.isNaN(date.getTime()) &&
  date.getUTCSeconds() === 0 &&
  date.getUTCMilliseconds() === 0 &&
  TIME_SLOTS.includes(getBookingTime(date));

export const isPaymentRequired = () => Boolean(process.env.STRIPE_SECRET_KEY);

export const isUniqueConstraintError = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: string }).code === "P2002";

export const getAvailableTimeSlots = async (
  barbershopId: string,
  day: string,
) => {
  const { start, end } = getBookingDayRange(day);
  const bookings = await prisma.booking.findMany({
    where: {
      barbershopId,
      date: { gte: start, lte: end },
      ...activeBookingFilter,
    },
    select: { date: true },
  });
  const occupiedSlots = new Set(
    bookings.map((booking) => getBookingTime(booking.date)),
  );
  const now = new Date();
  return TIME_SLOTS.filter((slot) => {
    const slotDate = new Date(`${day}T${slot}:00${BOOKING_TIME_ZONE_OFFSET}`);
    return slotDate > now && !occupiedSlots.has(slot);
  });
};

interface BookingRequest {
  barbershopId: string;
  userId: string;
  date: Date;
}

export const getBookingError = async ({
  barbershopId,
  userId,
  date,
}: BookingRequest) => {
  if (!isBookingSlot(date)) {
    return "Escolha um dos horários disponíveis da barbearia.";
  }
  if (date <= new Date()) {
    return "Não é possível agendar um horário que já passou.";
  }
  const occupiedBooking = await prisma.booking.findFirst({
    where: { barbershopId, date, ...activeBookingFilter },
    select: { id: true },
  });
  if (occupiedBooking) {
    return "Este horário já está reservado.";
  }
  const activeBookings = await prisma.booking.count({
    where: { userId, date: { gt: new Date() }, ...activeBookingFilter },
  });
  if (activeBookings >= MAX_ACTIVE_BOOKINGS_PER_USER) {
    return `Você já tem ${MAX_ACTIVE_BOOKINGS_PER_USER} agendamentos futuros. Cancele um para marcar outro.`;
  }
  return null;
};
