# Anderson Barber: agendamento em barbearias

**Ver no ar:** https://anderson-barber-one.vercel.app (abre no celular e pode ser instalado como app)

App de agendamento para barbearias, feito para o celular. O cliente encontra a barbearia, escolhe o serviço, o dia e o horário livre, e acompanha tudo em "Agendamentos", com opção de cancelar. Também tem um assistente com IA que agenda por conversa e modo escuro.

Construí o projeto na **Full Stack Weekend** do Full Stack Club (projeto "Aparatus") e depois revisei o código com foco em segurança e regras de negócio. Encontrei **8 problemas** no código do curso, corrigi todos e escrevi um teste de ataque para cada um, que prova o antes e o depois.

## Funcionalidades

- Lista de barbearias (recomendadas e populares), busca por nome ou serviço e atalhos (Cabelo, Barba, Sobrancelha…)
- Página da barbearia com serviços, preços e telefones
- Reserva com calendário e horários livres (das 9h às 18h, de 30 em 30 minutos, no horário de Brasília)
- Pagamento online pelo Stripe com reembolso automático no cancelamento (quando o Stripe está configurado). Sem Stripe, a reserva é confirmada na hora e o pagamento é feito na barbearia
- "Agendamentos": confirmados e finalizados, com cancelamento
- Assistente com IA (OpenAI) que busca barbearias, mostra horários e agenda por conversa
- Login por e-mail e senha (e Google, se configurado), modo claro/escuro e instalação como app no celular

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Prisma 7 + PostgreSQL · Better Auth · next-safe-action · Stripe · Vercel AI SDK · Tailwind CSS 4 · shadcn/ui

## Auditoria de segurança

| # | Problema no código do curso | Correção |
|---|---|---|
| 1 | Dava para agendar no passado chamando a ação direto | O servidor só aceita horários futuros |
| 2 | Dava para agendar em qualquer horário (ex.: 03:17), fora da grade da barbearia | O servidor só aceita os horários da grade (9h–18h, de 30 em 30 min) |
| 3 | Uma única conta podia reservar o dia inteiro da barbearia | Limite de 3 agendamentos futuros por conta |
| 4 | No servidor da Vercel (fuso UTC), um horário já reservado continuava aparecendo como livre | Todas as contas de data e hora usam o fuso de Brasília |
| 5 | Horário cancelado nunca voltava a ficar livre | Reservas canceladas não ocupam mais o horário |
| 6 | O chat com IA respondia para qualquer pessoa, mesmo sem login (o custo da IA fica com o dono) | O chat exige login |
| 7 | O chat aceitava conversas de qualquer tamanho | Limite de tamanho e de quantidade de mensagens |
| 8 | Com o pagamento ligado, dava para reservar sem pagar chamando a ação de reserva direto | Com o Stripe ativo, a reserva só nasce do pagamento confirmado |

Correções extras, revisadas e testadas:

- **Duas pessoas no mesmo horário:** além da checagem no código, o banco tem um índice que impede duas reservas ativas no mesmo horário da mesma barbearia, mesmo com pedidos simultâneos.
- **Webhook do Stripe:**
  - o mesmo aviso de pagamento repetido não duplica a reserva;
  - pagamento pendente não confirma reserva;
  - assinatura inválida responde 400;
  - se o horário foi ocupado enquanto o cliente pagava, o valor é reembolsado.
- **Checkout:** o servidor valida o horário antes de abrir a página de pagamento, e a sessão expira em 30 minutos.

### Testes

- `tests/ataques.py`: 12 ataques contra o app rodando localmente com fuso UTC, igual à Vercel. O script sobe o app duas vezes, sem e com Stripe.
  - `tests/resultado-antes.txt`: código do curso, com **8 vulneráveis**.
  - `tests/resultado-depois.txt`: código corrigido, com **0 vulneráveis** e 12 bloqueados.
- `tests/e2e_agendamento.py`: teste de interface (Playwright, tela de celular). Cria a conta, reserva, confere em "Agendamentos" e cancela.

## Como rodar

```bash
pnpm install
cp .env.example .env              # ajuste DATABASE_URL
pnpm db:migrate && pnpm db:seed   # cria as tabelas e 10 barbearias de exemplo
pnpm dev
```

Variáveis opcionais:

- **Stripe** (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`): sem elas, o app funciona com pagamento na barbearia.
- **OpenAI** (`OPENAI_API_KEY`): sem ela, o chat avisa que o assistente está indisponível.
- **Google** (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`): sem elas, só aparece o login por e-mail e senha.

Na Vercel, o script `vercel-build` aplica as migrations, popula o banco (só na primeira vez) e gera o build.

> O índice de "um horário por vez" é parcial (só vale para reservas não canceladas) e está na migration `20261222130000_booking_protections`. O Prisma não consegue descrever esse tipo de índice no `schema.prisma`, então ele fica só na migration.

## Créditos

Projeto base: [Full Stack Club](https://github.com/fullstackclubeducacao/fullstackweekend-aparatus) (Full Stack Weekend). Adaptações, auditoria de segurança, testes e identidade "Anderson Barber" por Anderson Nunes Fernandes.
