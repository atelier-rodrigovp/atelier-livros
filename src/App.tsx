import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useSession } from "@/hooks/useSession";
import AppLayout from "@/components/layout/AppLayout";
import { supabaseConfigured } from "@/lib/supabase";

const Login = lazy(() => import("@/pages/Login"));
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Configuracoes = lazy(() => import("@/pages/Configuracoes"));
const NovoProjeto = lazy(() => import("@/pages/NovoProjeto"));
const Projeto = lazy(() => import("@/pages/Projeto"));
const Leitor = lazy(() => import("@/pages/Leitor"));
const Catalogo = lazy(() => import("@/pages/Catalogo"));
const Autores = lazy(() => import("@/pages/Autores"));
const Autor = lazy(() => import("@/pages/Autor"));
const Vendas = lazy(() => import("@/pages/Vendas"));
const Observabilidade = lazy(() => import("@/pages/Observabilidade"));
const Laboratorio = lazy(() => import("@/pages/Laboratorio"));

function Carregando() {
  return (
    <main
      className="flex min-h-svh items-center justify-center"
      aria-busy="true"
      aria-live="polite"
    >
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      <span className="sr-only">Carregando página</span>
    </main>
  );
}

function ConfiguracaoAusente() {
  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-4">
      <section className="w-full max-w-lg rounded-xl border border-amber-500/40 bg-card p-6 shadow-sm">
        <AlertTriangle className="h-6 w-6 text-amber-700 dark:text-amber-400" />
        <h1 className="mt-4 text-2xl font-semibold">Configuração do painel ausente</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Defina <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> no ambiente
          do frontend e reinicie a aplicação. Nenhum projeto foi alterado.
        </p>
      </section>
    </main>
  );
}

export default function App() {
  const { session, carregando } = useSession();

  if (!supabaseConfigured) return <ConfiguracaoAusente />;
  if (carregando) return <Carregando />;

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Suspense fallback={<Carregando />}>
        {!session ? (
          <Routes>
            <Route path="*" element={<Login />} />
          </Routes>
        ) : (
          <Routes>
            <Route path="projeto/:id/ler" element={<Leitor />} />
            <Route element={<AppLayout />}>
              <Route index element={<Dashboard />} />
              <Route path="catalogo" element={<Catalogo />} />
              <Route path="autores" element={<Autores />} />
              <Route path="autores/:id" element={<Autor />} />
              <Route path="vendas" element={<Vendas />} />
              <Route path="observabilidade" element={<Observabilidade />} />
              <Route path="laboratorio" element={<Laboratorio />} />
              <Route path="configuracoes" element={<Configuracoes />} />
              <Route path="novo-projeto" element={<NovoProjeto />} />
              <Route path="projeto/:id" element={<Projeto />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        )}
      </Suspense>
    </BrowserRouter>
  );
}
