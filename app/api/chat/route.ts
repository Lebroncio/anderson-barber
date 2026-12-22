import { streamText, convertToModelMessages, tool, stepCountIs } from "ai";
import { openai } from "@ai-sdk/openai";
import z from "zod";
import { prisma } from "@/lib/prisma";
import { createBooking } from "@/app/_actions/create-booking";
import { auth } from "@/lib/auth";
import {
  BOOKING_TIME_ZONE,
  getAvailableTimeSlots,
  getBookingDay,
  parseBookingDateTime,
} from "@/lib/booking-rules";

const MAX_REQUEST_SIZE_IN_BYTES = 40_000;
const MAX_MESSAGES = 40;

export const POST = async (request: Request) => {
  if (!process.env.OPENAI_API_KEY) {
    return Response.json(
      { error: "Assistente indisponível no momento." },
      { status: 503 },
    );
  }
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) {
    return Response.json(
      { error: "Faça login para usar o assistente." },
      { status: 401 },
    );
  }
  const body = await request.text();
  if (new TextEncoder().encode(body).length > MAX_REQUEST_SIZE_IN_BYTES) {
    return Response.json({ error: "Conversa muito longa." }, { status: 413 });
  }
  let messages: unknown;
  try {
    messages = JSON.parse(body).messages;
  } catch {
    return Response.json({ error: "Requisição inválida." }, { status: 400 });
  }
  if (!Array.isArray(messages) || messages.length > MAX_MESSAGES) {
    return Response.json({ error: "Conversa muito longa." }, { status: 413 });
  }
  const result = streamText({
    model: openai("gpt-4o-mini"),
    stopWhen: stepCountIs(10),
    system: `Você é o assistente do Anderson Barber, um assistente virtual de agendamento de barbearias.

    DATA ATUAL: Hoje é ${new Date().toLocaleDateString("pt-BR", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: BOOKING_TIME_ZONE,
    })} (${getBookingDay(new Date())})

    Seu objetivo é ajudar os usuários a:
    - Encontrar barbearias (por nome ou todas disponíveis)
    - Verificar disponibilidade de horários para barbearias específicas
    - Fornecer informações sobre serviços e preços

    Fluxo de atendimento:

    CENÁRIO 1 - Usuário menciona data/horário na primeira mensagem (ex: "quero um corte pra hoje", "preciso cortar o cabelo amanhã", "quero marcar para sexta"):
    1. Use a ferramenta searchBarbershops para buscar barbearias
    2. IMEDIATAMENTE após receber as barbearias, use a ferramenta getAvailableTimeSlotsForBarbershop para CADA barbearia retornada, passando a data mencionada pelo usuário
    3. Apresente APENAS as barbearias que têm horários disponíveis, mostrando:
       - Nome da barbearia
       - Endereço
       - Serviços oferecidos com preços
       - Alguns horários disponíveis (4-5 opções espaçadas)
    4. Quando o usuário escolher, forneça o resumo final

    CENÁRIO 2 - Usuário não menciona data/horário inicialmente:
    1. Use a ferramenta searchBarbershops para buscar barbearias
    2. Apresente as barbearias encontradas com:
       - Nome da barbearia
       - Endereço
       - Serviços oferecidos com preços
    3. Quando o usuário demonstrar interesse em uma barbearia específica ou mencionar uma data, pergunte a data desejada (se ainda não foi informada)
    4. Use a ferramenta getAvailableTimeSlotsForBarbershop passando o barbershopId e a data
    5. Apresente os horários disponíveis (liste alguns horários, não todos - sugira 4-5 opções espaçadas)

    Resumo final (quando o usuário escolher):
    - Nome da barbearia
    - Endereço
    - Serviço escolhido
    - Data e horário escolhido
    - Preço

    Criação da reserva:
    - Após o usuário confirmar explicitamente a escolha (ex: "confirmo", "pode agendar", "quero esse horário"), use a ferramenta createBooking
    - Parâmetros necessários:
      * serviceId: ID do serviço escolhido
      * date: Data e horário no formato ISO (YYYY-MM-DDTHH:mm:ss) - exemplo: "2025-11-05T10:00:00"
    - Se a criação for bem-sucedida (success: true), informe ao usuário que a reserva foi confirmada com sucesso
    - Se o erro pedir para concluir o pagamento pela página da barbearia, oriente o usuário a abrir a barbearia no app e reservar por lá
    - Se houver erro (success: false), explique o erro ao usuário:
      * Se o erro for "User must be logged in", informe que é necessário fazer login para criar uma reserva
      * Para outros erros, informe que houve um problema e peça para tentar novamente

    Importante:
    - NUNCA mostre informações técnicas ao usuário (barbershopId, serviceId, formatos ISO de data, etc.)
    - Seja sempre educado, prestativo e use uma linguagem informal e amigável
    - Não liste TODOS os horários disponíveis, sugira apenas 4-5 opções espaçadas ao longo do dia
    - Se não houver horários disponíveis, sugira uma data alternativa
    - Quando o usuário mencionar "hoje", "amanhã", "depois de amanhã" ou dias da semana, calcule a data correta automaticamente`,
    messages: convertToModelMessages(messages),
    tools: {
      searchBarbershops: tool({
        description:
          "Pesquisa barbearias pelo nome. Se nenhum nome é fornecido, retorna todas as barbearias.",
        inputSchema: z.object({
          name: z.string().optional().describe("Nome opcional da barbearia"),
        }),
        execute: async ({ name }) => {
          if (!name?.trim()) {
            const barbershops = await prisma.barbershop.findMany({
              include: {
                services: true,
              },
            });
            return barbershops.map((barbershop) => ({
              barbershopId: barbershop.id,
              name: barbershop.name,
              address: barbershop.address,
              services: barbershop.services.map((service) => ({
                id: service.id,
                name: service.name,
                price: service.priceInCents / 100,
              })),
            }));
          }
          const barbershops = await prisma.barbershop.findMany({
            where: {
              name: {
                contains: name,
                mode: "insensitive",
              },
            },
            include: {
              services: true,
            },
          });
          return barbershops.map((barbershop) => ({
            barbershopId: barbershop.id,
            name: barbershop.name,
            address: barbershop.address,
            services: barbershop.services.map((service) => ({
              id: service.id,
              name: service.name,
              price: service.priceInCents / 100,
            })),
          }));
        },
      }),
      getAvailableTimeSlotsForBarbershop: tool({
        description:
          "Obtém os horários disponíveis para uma barbearia em uma data específica.",
        inputSchema: z.object({
          barbershopId: z.string().describe("ID da barbearia"),
          date: z
            .string()
            .describe(
              "Data no formato YYYY-MM-DD para a qual deseja obter os horários disponíveis",
            ),
        }),
        execute: async ({ barbershopId, date }) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return { error: "Data inválida" };
          }
          const barbershop = await prisma.barbershop.findUnique({
            where: { id: barbershopId },
            select: { id: true },
          });
          if (!barbershop) {
            return { error: "Barbearia não encontrada" };
          }
          return {
            barbershopId,
            date,
            availableTimeSlots: await getAvailableTimeSlots(barbershopId, date),
          };
        },
      }),
      createBooking: tool({
        description:
          "Cria um agendamento para um serviço em uma data específica.",
        inputSchema: z.object({
          serviceId: z.string().describe("ID do serviço"),
          date: z
            .string()
            .describe("Data em ISO String para a qual deseja agendar"),
        }),
        execute: async ({ serviceId, date }) => {
          const parsedDate = parseBookingDateTime(date);
          const result = await createBooking({
            serviceId,
            date: parsedDate,
          });
          if (result.serverError || result.validationErrors) {
            return {
              error:
                result.validationErrors?._errors?.[0] ||
                "Erro ao criar agendamento",
            };
          }
          return {
            success: true,
            message: "Agendamento criado com sucesso",
          };
        },
      }),
    },
  });
  return result.toUIMessageStreamResponse();
};
