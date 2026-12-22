"use client";

import { Button } from "@/app/_components/ui/button";
import { Input } from "@/app/_components/ui/input";
import { authClient } from "@/lib/auth-client";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { toast } from "sonner";

interface LoginFormProps {
  isGoogleLoginEnabled: boolean;
}

type FormMode = "sign-in" | "sign-up";

const LoginForm = ({ isGoogleLoginEnabled }: LoginFormProps) => {
  const router = useRouter();
  const [mode, setMode] = useState<FormMode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const isSignUp = mode === "sign-up";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsLoading(true);
    const { error } = isSignUp
      ? await authClient.signUp.email({ name, email, password })
      : await authClient.signIn.email({ email, password });
    setIsLoading(false);
    if (error) {
      toast.error(
        isSignUp
          ? "Não foi possível criar a conta. Verifique os dados."
          : "E-mail ou senha incorretos.",
      );
      return;
    }
    toast.success(isSignUp ? "Conta criada!" : "Bem-vindo de volta!");
    router.push("/");
    router.refresh();
  };

  const handleGoogleLogin = async () => {
    await authClient.signIn.social({ provider: "google" });
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-foreground text-xl font-bold">
          {isSignUp ? "Criar conta" : "Entrar"}
        </h1>
        <p className="text-muted-foreground text-sm">
          {isSignUp
            ? "Cadastre-se para agendar seus horários."
            : "Acesse sua conta para ver e fazer agendamentos."}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        {isSignUp && (
          <Input
            placeholder="Seu nome"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={80}
            autoComplete="name"
          />
        )}
        <Input
          type="email"
          placeholder="E-mail"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
          autoComplete="email"
        />
        <Input
          type="password"
          placeholder="Senha (mínimo 8 caracteres)"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          minLength={8}
          autoComplete={isSignUp ? "new-password" : "current-password"}
        />
        <Button
          type="submit"
          className="w-full rounded-full"
          disabled={isLoading}
        >
          {isSignUp ? "Criar conta" : "Entrar"}
        </Button>
      </form>

      {isGoogleLoginEnabled && (
        <Button
          variant="outline"
          className="w-full rounded-full"
          onClick={handleGoogleLogin}
        >
          Entrar com Google
        </Button>
      )}

      <Button
        variant="ghost"
        className="w-full rounded-full"
        onClick={() => setMode(isSignUp ? "sign-in" : "sign-up")}
      >
        {isSignUp ? "Já tenho conta" : "Ainda não tenho conta"}
      </Button>
    </div>
  );
};

export default LoginForm;
