"""Testes de ataque do Aparatus (rodam contra o app local).

Pré-requisitos: banco migrado e populado e `next build` feito.
O script sobe o app duas vezes (sem e com Stripe configurado), sempre com
TZ=UTC, igual ao servidor da Vercel. Cada teste imprime VULNERÁVEL,
BLOQUEADO ou N/A (quando a versão testada nem chega ao ponto do ataque).

Uso: python3 tests/ataques.py [pasta-do-app]
"""
import concurrent.futures
import datetime
import hashlib
import hmac
import http.cookiejar
import json
import os
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid

ROOT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get("APP_PORT", "3004"))
BASE = f"http://localhost:{PORT}"
DB = os.environ.get("PSQL_DB", "barber")
WEBHOOK_SECRET = "whsec_teste_local"
LOG = "/tmp/barber-ataques.log"
SP = datetime.timezone(datetime.timedelta(hours=-3))
RUN = uuid.uuid4().hex[:6]
resultados = []


def sql(query):
    return subprocess.run(
        ["psql", "-U", "postgres", "-h", "localhost", "-d", DB, "-tAc", query],
        capture_output=True, text=True, check=True,
    ).stdout.strip()


def action_ids():
    manifest = json.load(open(os.path.join(ROOT, ".next/server/server-reference-manifest.json")))
    return {info["exportedName"]: aid for aid, info in manifest["node"].items() if info.get("exportedName")}


ACTIONS = action_ids()


def sobe_app(com_stripe):
    env = dict(os.environ, TZ="UTC", PORT=str(PORT), OPENAI_API_KEY="sk-teste-local",
               DATABASE_URL=f"postgresql://postgres@localhost:5432/{DB}",
               BETTER_AUTH_SECRET="segredo-local-de-teste-com-mais-de-32-caracteres",
               BETTER_AUTH_URL=BASE, NEXT_PUBLIC_APP_URL=BASE)
    for chave in ("STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"):
        env.pop(chave, None)
    if com_stripe:
        env["STRIPE_SECRET_KEY"] = "sk_test_local"
        env["STRIPE_WEBHOOK_SECRET"] = WEBHOOK_SECRET
    proc = subprocess.Popen(["npx", "next", "start", "-p", str(PORT)], cwd=ROOT, env=env,
                            stdout=open(LOG, "a"), stderr=subprocess.STDOUT, start_new_session=True)
    for _ in range(60):
        try:
            urllib.request.urlopen(BASE + "/login", timeout=5)
            return proc
        except Exception:
            time.sleep(1)
    raise RuntimeError("app não subiu")


def derruba_app(proc):
    os.killpg(proc.pid, signal.SIGTERM)
    proc.wait(timeout=30)


class Usuario:
    def __init__(self, nome):
        self.email = f"{nome}_{RUN}@teste.local"
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        body = json.dumps({"email": self.email, "password": "Senha-forte-123", "name": nome}).encode()
        for _ in range(6):
            try:
                req = urllib.request.Request(BASE + "/api/auth/sign-up/email", data=body,
                                             headers={"Content-Type": "application/json", "Origin": BASE})
                self.opener.open(req, timeout=30)
                break
            except urllib.error.HTTPError as e:
                if e.code == 429:
                    time.sleep(11)
                    continue
                raise
        self.id = sql(f"select id from \"user\" where email='{self.email}'")

    def action(self, name, args):
        req = urllib.request.Request(BASE + "/", data=json.dumps(args).encode(), headers={
            "Next-Action": ACTIONS[name], "Content-Type": "text/plain;charset=UTF-8",
            "Accept": "text/x-component", "Origin": BASE})
        try:
            with self.opener.open(req, timeout=60) as r:
                return r.status, r.read().decode()
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode()

    def agenda(self, servico, quando):
        return self.action("createBooking", [{"serviceId": servico, "date": "$D" + iso(quando)}])

    def post(self, caminho, corpo, logado=True):
        opener = self.opener if logado else urllib.request.build_opener()
        req = urllib.request.Request(BASE + caminho, data=corpo, headers={
            "Content-Type": "application/json", "Origin": BASE})
        try:
            with opener.open(req, timeout=60) as r:
                r.read(200)
                return r.status
        except urllib.error.HTTPError as e:
            return e.code


def iso(quando):
    return quando.astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def dia(dias, hora=0, minuto=0):
    base = datetime.datetime.now(SP).date() + datetime.timedelta(days=dias)
    return datetime.datetime(base.year, base.month, base.day, hora, minuto, tzinfo=SP)


def reservas(servico, quando):
    return int(sql(f"select count(*) from \"Booking\" where \"serviceId\"='{servico}' "
                   f"and date='{iso(quando)}' and cancelled is not true"))


def servico(n):
    return sql(f"select s.id from \"BarbershopService\" s join \"Barbershop\" b on b.id=s.\"barbershopId\" "
               f"order by b.name, s.name offset {n} limit 1")


def registra(nome, status, detalhe):
    resultados.append((nome, status))
    print(f"[{status}] {nome}: {detalhe}", flush=True)


def vuln(nome, vulneravel, detalhe):
    registra(nome, "VULNERÁVEL" if vulneravel else "BLOQUEADO", detalhe)


def webhook(evento):
    corpo = json.dumps(evento).encode()
    ts = str(int(time.time()))
    assinatura = hmac.new(WEBHOOK_SECRET.encode(), f"{ts}.".encode() + corpo, hashlib.sha256).hexdigest()
    req = urllib.request.Request(BASE + "/api/stripe/webhook", data=corpo, headers={
        "Content-Type": "application/json", "stripe-signature": f"t={ts},v1={assinatura}"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def evento_checkout(sessao, pagamento, usuario, servico_id, quando):
    barbearia = sql(f"select \"barbershopId\" from \"BarbershopService\" where id='{servico_id}'")
    return {
        "id": "evt_" + uuid.uuid4().hex, "object": "event", "type": "checkout.session.completed",
        "data": {"object": {
            "id": sessao, "object": "checkout.session", "payment_status": pagamento,
            "payment_intent": "pi_" + uuid.uuid4().hex[:16],
            "metadata": {"serviceId": servico_id, "barbershopId": barbearia,
                         "userId": usuario.id, "date": iso(quando)},
        }},
    }


def fase_sem_stripe():
    ana, beto, caio, duda = (Usuario(n) for n in ("ana", "beto", "caio", "duda"))

    s = servico(0)
    quando = dia(-1, 10)
    ana.agenda(s, quando)
    vuln("1. Agendar no passado", reservas(s, quando) > 0,
         f"reserva para ontem 10:00 gravada? {reservas(s, quando) > 0}")

    s = servico(6)
    quando = dia(4, 3, 17)
    ana.agenda(s, quando)
    vuln("2. Horário fora do expediente (03:17)", reservas(s, quando) > 0,
         f"reserva às 03:17 gravada? {reservas(s, quando) > 0}")

    s = servico(12)
    quando = dia(5, 11)
    pedidos = [beto, caio, duda, beto, caio, duda]
    with concurrent.futures.ThreadPoolExecutor(len(pedidos)) as pool:
        list(pool.map(lambda u: u.agenda(s, quando), pedidos))
    total = reservas(s, quando)
    vuln("3. Duas pessoas no mesmo horário (pedidos simultâneos)", total > 1,
         f"{len(pedidos)} pedidos ao mesmo tempo para 11:00 viraram {total} reserva(s)")

    s = servico(18)
    for hora in range(9, 18):
        caio.agenda(s, dia(6, hora))
    total = int(sql(f"select count(*) from \"Booking\" where \"userId\"='{caio.id}' and cancelled is not true "
                    f"and date > now()"))
    vuln("4. Uma conta reserva o dia inteiro da barbearia", total > 5,
         f"a mesma conta ficou com {total} horários futuros")

    s = servico(24)
    quando = dia(7, 9)
    duda.agenda(s, quando)
    barbearia = sql(f"select \"barbershopId\" from \"BarbershopService\" where id='{s}'")
    _, texto = duda.action("getDateAvailableTimeSlots",
                           [{"barbershopId": barbearia, "date": "$D" + iso(dia(7))}])
    ainda_livre = '"09:00"' in texto
    vuln("5. Horário ocupado continua aparecendo como livre (fuso horário)", ainda_livre,
         f"reservado 09:00 (Brasília); a lista ainda oferece 09:00? {ainda_livre}")

    s = servico(30)
    quando = dia(8, 14)
    ana.agenda(s, quando)
    reserva = sql(f"select id from \"Booking\" where \"userId\"='{ana.id}' and date='{iso(quando)}'")
    beto.action("cancelBooking", [{"bookingId": reserva}])
    cancelada_por_outro = sql(f"select cancelled from \"Booking\" where id='{reserva}'") == "t"
    vuln("6. Cancelar a reserva de outra pessoa", cancelada_por_outro,
         f"Beto cancelou a reserva da Ana? {cancelada_por_outro}")

    ana.action("cancelBooking", [{"bookingId": reserva}])
    beto.agenda(s, quando)
    preso = reservas(s, quando) == 0
    vuln("7. Horário cancelado nunca volta a ficar livre", preso,
         f"depois que a Ana cancelou, o Beto conseguiu reservar 14:00? {not preso}")

    corpo = json.dumps({"messages": [{"id": "1", "role": "user",
                                      "parts": [{"type": "text", "text": "oi"}]}]}).encode()
    status = ana.post("/api/chat", corpo, logado=False)
    vuln("8. Chat com IA aberto para quem não fez login", status == 200,
         f"POST /api/chat sem login respondeu {status} (custo de IA pago pelo dono)")

    enorme = json.dumps({"messages": [{"id": str(i), "role": "user", "parts": [
        {"type": "text", "text": "x" * 2000}]} for i in range(150)]}).encode()
    status = ana.post("/api/chat", enorme)
    vuln("9. Conversa gigante enviada ao chat (300 KB)", status == 200,
         f"POST /api/chat com 150 mensagens de 2.000 letras respondeu {status}")


def fase_com_stripe():
    eva = Usuario("eva")

    s = servico(36)
    quando = dia(9, 10)
    eva.agenda(s, quando)
    vuln("10. Agendar sem pagar com o pagamento ligado", reservas(s, quando) > 0,
         f"com Stripe ativo, chamar createBooking direto gravou a reserva? {reservas(s, quando) > 0}")

    s = servico(42)
    quando = dia(10, 10)
    sessao = "cs_test_" + uuid.uuid4().hex
    evento = evento_checkout(sessao, "paid", eva, s, quando)
    r1, r2 = webhook(evento), webhook(evento)
    total = reservas(s, quando)
    if total == 0:
        registra("11. Aviso de pagamento repetido pelo Stripe", "N/A",
                 f"respostas {r1}/{r2}; o código original busca o pagamento na API do Stripe "
                 "antes de gravar e não chega a criar a reserva aqui")
    else:
        vuln("11. Aviso de pagamento repetido pelo Stripe", total > 1,
             f"o mesmo aviso enviado 2x (respostas {r1}/{r2}) virou {total} reserva(s)")

    s = servico(48)
    quando = dia(11, 10)
    status = webhook(evento_checkout("cs_test_" + uuid.uuid4().hex, "unpaid", eva, s, quando))
    total = reservas(s, quando)
    if status >= 500 and total == 0:
        registra("12. Reserva confirmada com pagamento ainda pendente", "N/A",
                 f"resposta {status}; o código original nem chega a gravar aqui (depende da API do Stripe)")
    else:
        vuln("12. Reserva confirmada com pagamento ainda pendente", total > 0,
             f"aviso com payment_status=unpaid (resposta {status}) gravou reserva? {total > 0}")


def main():
    sql("delete from \"Booking\"")
    print(f"App testado: {ROOT}\n--- Fase 1: sem Stripe ---", flush=True)
    proc = sobe_app(com_stripe=False)
    try:
        fase_sem_stripe()
    finally:
        derruba_app(proc)
    print("--- Fase 2: com Stripe (chaves de teste) ---", flush=True)
    proc = sobe_app(com_stripe=True)
    try:
        fase_com_stripe()
    finally:
        derruba_app(proc)
    vulneraveis = sum(1 for _, s in resultados if s == "VULNERÁVEL")
    print(f"\nResumo: {vulneraveis} vulnerável(is), "
          f"{sum(1 for _, s in resultados if s == 'BLOQUEADO')} bloqueado(s), "
          f"{sum(1 for _, s in resultados if s == 'N/A')} não aplicável(is).")


if __name__ == "__main__":
    main()
