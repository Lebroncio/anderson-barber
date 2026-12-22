"""Teste de interface do Aparatus (Playwright, tela de celular).

Cria uma conta pela tela de login, abre uma barbearia, reserva um serviço
para daqui a alguns dias (sem Stripe configurado: pagamento na barbearia), confere em
"Agendamentos" e cancela a reserva.
"""
import os
import uuid

from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("APP_URL", "http://localhost:3004")
EMAIL = f"cliente_{uuid.uuid4().hex[:6]}@teste.local"

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True,
                              locale="pt-BR", timezone_id="America/Sao_Paulo")
    page = ctx.new_page()

    page.goto(BASE + "/login")
    page.get_by_role("button", name="Ainda não tenho conta").click()
    page.get_by_placeholder("Seu nome").fill("Cliente Teste")
    page.get_by_placeholder("E-mail").fill(EMAIL)
    page.get_by_placeholder("Senha (mínimo 8 caracteres)").fill("Senha-forte-123")
    page.get_by_role("button", name="Criar conta").click()
    page.wait_for_url(BASE + "/", timeout=20000)
    page.screenshot(path="/tmp/barber-01-inicio.png")

    page.locator('a[href^="/barbershops/"]').first.click()
    page.wait_for_url("**/barbershops/**")
    page.get_by_role("button", name="Reservar").first.click()
    dias = page.locator("button[data-day]:not([disabled])")
    dias.nth(3).click()
    page.get_by_role("button", name="10:00").click()
    page.screenshot(path="/tmp/barber-02-reserva.png")
    page.get_by_role("button", name="Confirmar").click()
    expect(page.get_by_text("Agendamento criado!")).to_be_visible(timeout=15000)

    page.goto(BASE + "/bookings")
    expect(page.get_by_text("Confirmados")).to_be_visible()
    page.screenshot(path="/tmp/barber-03-agendamentos.png")

    page.get_by_text("Corte de Cabelo").first.click()
    page.get_by_role("button", name="Cancelar Reserva").click()
    page.get_by_role("alertdialog").get_by_role("button").last.click()
    page.wait_for_timeout(3000)
    page.goto(BASE + "/bookings")
    expect(page.get_by_text("Finalizados")).to_be_visible(timeout=15000)
    expect(page.get_by_text("Cancelado").first).to_be_visible()
    page.screenshot(path="/tmp/barber-04-cancelado.png")
    print("OK: conta criada, reserva feita às 10:00, listada e cancelada.")
    browser.close()
