import { auth, isGoogleLoginEnabled } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Header from "../_components/header";
import Footer from "../_components/footer";
import { PageContainer } from "../_components/ui/page";
import LoginForm from "./_components/login-form";

const LoginPage = async () => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (session) {
    redirect("/");
  }

  return (
    <main className="flex min-h-screen flex-col">
      <Header />
      <div className="flex-1">
        <PageContainer>
          <LoginForm isGoogleLoginEnabled={isGoogleLoginEnabled} />
        </PageContainer>
      </div>
      <Footer />
    </main>
  );
};

export default LoginPage;
