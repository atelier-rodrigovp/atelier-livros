import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BookText, CheckCircle2, Layers, MoreHorizontal, PenLine, Plus, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";
import { signedUrl, deleteProject } from "@/lib/storage";
import { useWorkerStatus } from "@/hooks/useWorkerStatus";
import type { Job, Project } from "@/lib/types";
import { projectStatusBadge } from "@/lib/status";
import { tabelaAusente } from "@/lib/engineV2";
import { resolveOperationalState, buildResolverInput, toneToVariant, escritaGovernaCartao, type OperationalState, type ChapterRow } from "@/lib/resolveOperationalState";
import { CoverArt } from "@/components/CoverArt";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type BadgeVariant = "default" | "secondary" | "destructive" | "outline" | "success" | "warning";
type Derivado = { label: string; variant: BadgeVariant; pulse: boolean };

function corDot(v: BadgeVariant) {
  return v === "success" ? "bg-emerald-500" : v === "warning" ? "bg-amber-500" : v === "default" ? "bg-primary" : "bg-muted-foreground/40";
}

function StatusBadge({ s }: { s: Derivado }) {
  return (
    <Badge variant={s.variant}>
      {s.pulse && <span className="mr-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {s.label}
    </Badge>
  );
}

function PortfolioStat({ label, valor, Icon }: { label: string; valor: number; Icon: typeof BookText }) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-5 py-4 first:pl-0 last:pr-0">
      <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-xl font-semibold tabular-nums leading-none">{valor}</p>
        <p className="mt-1 truncate text-xs text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { online } = useWorkerStatus(15_000);
  const [projects, setProjects] = useState<Project[]>([]);
  const [estados, setEstados] = useState<Record<string, OperationalState>>({});
  const [jobsFundacao, setJobsFundacao] = useState<Record<string, Job>>({});
  const [capas, setCapas] = useState<Record<string, string>>({});
  const [engineV2, setEngineV2] = useState<Record<string, { skill?: { id: string; versao: string }; divergencias: number }>>({});

  const carregar = useCallback(async () => {
    // Resolvedor único (S7): busca jobs de escrita + chapters (com hash/quality) +
    // pausa de produção; cada projeto vira UMA OperationalState — mesma fonte da
    // página de projeto e da observabilidade (paridade).
    const [{ data: projs }, { data: eds }, { data: chs }, { data: jobsOperacionais }, { data: arts }, { data: ctrl }, engRes] = await Promise.all([
      supabase.from("projects").select("*").order("created_at", { ascending: false }),
      supabase.from("editions").select("id,project_id,is_origem"),
      supabase.from("chapters").select("edition_id,numero,text_sha256,quality_status"),
      supabase.from("jobs").select("id,project_id,tipo,status,erro,progresso,created_at")
        .in("tipo", ["escrever_livro", "criar_fundacao", "refinar_fundacao"]),
      supabase.from("artifacts").select("edition_id,storage_path,url_publica").eq("tipo", "capa"),
      supabase.from("worker_control").select("enabled").maybeSingle(),
      supabase.from("engine_state").select("project_id,engine_version,doc"),
    ]);
    // Engine V2: antes da migração (supabase/engine_v2.sql) a tabela não existe — ignora em silêncio.
    const eng: Record<string, { skill?: { id: string; versao: string }; divergencias: number }> = {};
    if (!engRes.error) {
      for (const r of (engRes.data as { project_id: string; doc?: { skill?: { id: string; versao: string }; migracao?: { divergencias?: number } } }[]) ?? []) {
        eng[r.project_id] = { skill: r.doc?.skill, divergencias: r.doc?.migracao?.divergencias ?? 0 };
      }
    } else if (!tabelaAusente(engRes.error)) {
      console.warn("engine_state:", engRes.error.message);
    }
    setEngineV2(eng);
    const projList = (projs as Project[]) ?? [];
    setProjects(projList);
    // worker_control.enabled é a pausa GLOBAL (SG6: producao_desativada), não a
    // pausa por projeto (briefing.producao_pausada) — o resolvedor distingue.
    const producaoGlobalAtiva = (ctrl as { enabled?: boolean } | null)?.enabled !== false;

    const origemEd: Record<string, string> = {};
    const edToProj: Record<string, string> = {};
    for (const e of (eds as { id: string; project_id: string; is_origem: boolean }[]) ?? []) {
      edToProj[e.id] = e.project_id;
      if (e.is_origem) origemEd[e.project_id] = e.id;
    }
    // chapters da edição de origem, por projeto.
    const chsPorProj: Record<string, ChapterRow[]> = {};
    for (const c of (chs as (ChapterRow & { edition_id: string })[]) ?? []) {
      const pid = edToProj[c.edition_id];
      if (!pid || origemEd[pid] !== c.edition_id) continue;
      (chsPorProj[pid] ??= []).push({ numero: c.numero, text_sha256: c.text_sha256, quality_status: c.quality_status });
    }
    // Jobs que governam o estado operacional: fundação e escrita.
    const jobsPorProj: Record<string, Job[]> = {};
    for (const j of (jobsOperacionais as Job[]) ?? []) {
      if (j.project_id) (jobsPorProj[j.project_id] ??= []).push(j);
    }
    const fundacaoPorProj: Record<string, Job> = {};
    for (const j of (jobsOperacionais as Job[]) ?? []) {
      if (!j.project_id || (j.tipo !== "criar_fundacao" && j.tipo !== "refinar_fundacao")) continue;
      const atual = fundacaoPorProj[j.project_id];
      if (!atual || String(j.created_at) > String(atual.created_at)) fundacaoPorProj[j.project_id] = j;
    }
    setJobsFundacao(fundacaoPorProj);
    const est: Record<string, OperationalState> = {};
    for (const p of projList) {
      est[p.id] = resolveOperationalState(
        buildResolverInput({ jobs: jobsPorProj[p.id] ?? [], chapters: chsPorProj[p.id] ?? [], totalCapitulos: p.total_capitulos ?? 0, workerOnline: online, producaoPausada: (p.briefing as any)?.producao_pausada === true, producaoGlobalAtiva })
      );
    }
    setEstados(est);

    // Capa do projeto = capa da edição de origem.
    const origemSet = new Set(Object.values(origemEd));
    const capaEntries = await Promise.all(
      ((arts as { edition_id: string; storage_path: string; url_publica: string | null }[]) ?? [])
        .filter((a) => origemSet.has(a.edition_id))
        .map(async (a) => {
          const url = (await signedUrl("capas", a.storage_path, 3600)) ?? a.url_publica ?? null;
          return [edToProj[a.edition_id], url] as const;
        })
    );
    setCapas(Object.fromEntries(capaEntries.filter(([, u]) => u)) as Record<string, string>);
  }, [online]);

  useEffect(() => {
    carregar();
    const ch = supabase
      .channel("dashboard")
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs" }, () => carregar())
      .on("postgres_changes", { event: "*", schema: "public", table: "projects" }, () => carregar())
      .on("postgres_changes", { event: "*", schema: "public", table: "chapters" }, () => carregar())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [carregar]);

  // Status do cartão: a ESCRITA governa quando ativa/bloqueada (via resolvedor único);
  // senão, o ciclo de vida do projeto. Mesma OperationalState das outras telas.
  const statusDe = useCallback(
    (p: Project): Derivado => {
      const jf = jobsFundacao[p.id];
      const pg = (jf?.progresso ?? {}) as any;
      if (p.status === "rascunho" && jf) {
        if ((jf.status === "running" || jf.status === "queued") && (pg.fase === "RECONCILIACAO_FUNDACAO" || pg.reconciliacao_legada))
          return { label: "Reavaliando fundação existente", variant: "warning", pulse: jf.status === "running" };
        if (jf.status === "running" && pg.quality_status === "auto_correcao")
          return { label: "Corrigindo fundação", variant: "warning", pulse: true };
        if (jf.status === "running" || jf.status === "queued")
          return { label: "Gerando fundação", variant: "warning", pulse: jf.status === "running" };
        if (jf.status === "paused" && pg.quality_categoria === "circuit_breaker")
          return { label: "Fundação: diagnóstico disponível", variant: "destructive", pulse: false };
        if (jf.status === "paused")
          return { label: "Decisão autoral necessária", variant: "warning", pulse: false };
      }
      const st = estados[p.id];
      if (st && escritaGovernaCartao(st.situacao)) {
        return { label: st.badge, variant: toneToVariant(st.tone), pulse: st.situacao === "executando" };
      }
      return { ...projectStatusBadge(p.status), pulse: false };
    },
    [estados, jobsFundacao]
  );

  async function excluir(p: Project) {
    if (!confirm(`Excluir "${p.titulo}" e tudo dele? Não dá para desfazer.`)) return;
    try {
      await deleteProject(p.id);
      setProjects((cur) => cur.filter((x) => x.id !== p.id));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  type CardItem = { kind: "single"; project: Project } | { kind: "saga"; serie: string; volumes: Project[] };
  const { cards, kpis, subtitulo } = useMemo(() => {
    const out: CardItem[] = [];
    const idx: Record<string, number> = {};
    for (const p of projects) {
      if (p.serie) {
        if (idx[p.serie] === undefined) {
          idx[p.serie] = out.length;
          out.push({ kind: "saga", serie: p.serie, volumes: [p] });
        } else (out[idx[p.serie]] as { volumes: Project[] }).volumes.push(p);
      } else out.push({ kind: "single", project: p });
    }
    for (const c of out) if (c.kind === "saga") c.volumes.sort((a, b) => (a.volume ?? 0) - (b.volume ?? 0));

    const kpis = {
      total: projects.length,
      producao: projects.filter((p) => p.status === "escrevendo" || p.status === "revisao").length,
      prontos: projects.filter((p) => p.status === "pronto").length,
      publicados: projects.filter((p) => p.status === "publicado").length,
    };
    const nSeries = out.filter((c) => c.kind === "saga").length;
    const nVol = out.filter((c) => c.kind === "saga").reduce((a, c) => a + (c as { volumes: Project[] }).volumes.length, 0);
    const nAvulsos = out.filter((c) => c.kind === "single").length;
    const partes: string[] = [];
    if (nSeries) partes.push(`${nSeries} série${nSeries !== 1 ? "s" : ""} · ${nVol} volume${nVol !== 1 ? "s" : ""}`);
    partes.push(`${nAvulsos} ${nAvulsos === 1 ? "livro avulso" : "livros avulsos"}`);
    return { cards: out, kpis, subtitulo: partes.join(" · ") };
  }, [projects]);

  function MiniCapa({ p, size = "h-24 w-16" }: { p: Project; size?: string }) {
    return (
      <div className={`relative ${size} shrink-0 overflow-hidden rounded-md border`}>
        <CoverArt info={{ titulo: p.titulo, serie: p.serie, volume: p.volume, capa: capas[p.id] ?? null }} variant="mini" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-10" aria-labelledby="dashboard-title">
      <header className="flex items-end justify-between gap-8 border-b pb-6">
        <div className="max-w-2xl">
          <h1 id="dashboard-title" className="text-3xl font-semibold tracking-tight">Sua mesa editorial</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {projects.length ? `${subtitulo}. Abra uma obra para ver a próxima decisão.` : "Comece pela ideia; a entrevista organiza o briefing antes de qualquer fundação."}
          </p>
        </div>
        <Button asChild className="shrink-0">
          <Link to="/novo-projeto"><Plus className="h-4 w-4" /> Novo projeto</Link>
        </Button>
      </header>

      {projects.length === 0 ? (
        <section className="grid min-h-[22rem] place-items-center border-y bg-card/40 px-8 py-16 text-center" aria-labelledby="empty-title">
          <div className="max-w-md">
            <BookText className="mx-auto h-9 w-9 text-primary" aria-hidden="true" />
            <h2 id="empty-title" className="mt-5 text-xl font-semibold">A primeira obra começa pela decisão</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Registre a ideia e escolha a direção editorial. Você revisará o briefing antes de autorizar a fundação.
            </p>
            <Button asChild className="mt-6">
              <Link to="/novo-projeto"><Plus className="h-4 w-4" /> Criar primeiro projeto</Link>
            </Button>
          </div>
        </section>
      ) : (
        <div className="space-y-10">
          <section aria-labelledby="portfolio-title">
            <div className="mb-4 flex items-baseline justify-between gap-4">
              <h2 id="portfolio-title" className="text-xl font-semibold tracking-tight">Obras em carteira</h2>
              <p className="text-xs text-muted-foreground">{cards.length} {cards.length === 1 ? "núcleo editorial" : "núcleos editoriais"}</p>
            </div>
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {cards.map((c) =>
                c.kind === "single" ? (
                  <article key={c.project.id} className="relative rounded-xl border bg-card transition-colors hover:border-primary/40">
                    <Link to={`/projeto/${c.project.id}`} className="group flex min-h-40 gap-4 rounded-xl p-4 pr-12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <MiniCapa p={c.project} />
                      <div className="min-w-0 flex-1 space-y-2">
                        <h3 className="line-clamp-2 font-semibold leading-snug group-hover:text-primary">{c.project.titulo}</h3>
                        <p className="text-xs text-muted-foreground">{c.project.genero ?? "—"} · {c.project.idioma_origem}</p>
                        {(() => {
                          const ev2 = engineV2[c.project.id];
                          if (!ev2?.skill) return null;
                          return (
                            <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              Engine V2 · {ev2.skill.id}@{ev2.skill.versao}
                              {ev2.divergencias > 0 && <Badge variant="warning" className="px-1.5 text-xs">migração pendente</Badge>}
                            </p>
                          );
                        })()}
                        <div className="flex flex-wrap items-center gap-2"><StatusBadge s={statusDe(c.project)} /></div>
                        {(() => {
                          const st = estados[c.project.id];
                          const tt = c.project.total_capitulos;
                          if (!st || !tt || st.contadores.produzidos === 0) return null;
                          const { produzidos, aprovados, sincronizados, em_correcao } = st.contadores;
                          return (
                            <div className="pt-1">
                              <div className="mb-0.5 text-xs text-muted-foreground">
                                {produzidos} produzidos · {aprovados} aprovados · {sincronizados} sincronizados
                                {em_correcao ? (st.capitulo_bloqueado != null ? ` · cap ${st.capitulo_bloqueado} em correção` : " · 1 em correção") : ""}
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`${sincronizados} de ${tt} capítulos sincronizados`} aria-valuemin={0} aria-valuemax={tt} aria-valuenow={sincronizados}>
                                <div className="h-full bg-primary" style={{ width: `${Math.min(100, (sincronizados / tt) * 100)}%` }} />
                              </div>
                              {(st.blocker_humano || st.proxima_acao) && <p className="mt-1 line-clamp-2 text-xs leading-4 text-muted-foreground">{st.blocker_humano ?? st.proxima_acao}</p>}
                            </div>
                          );
                        })()}
                      </div>
                    </Link>
                    <div className="absolute right-2 top-2">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button type="button" aria-label={`Ações de ${c.project.titulo}`} className="rounded-md border bg-card p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => excluir(c.project)}>
                            <Trash2 className="h-4 w-4" /> Excluir projeto
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </article>
                ) : (() => {
                  const prontos = c.volumes.filter((v) => v.status === "pronto" || v.status === "publicado").length;
                  const pendente = c.volumes.find((v) => v.status !== "pronto" && v.status !== "publicado");
                  const agg = pendente ? statusDe(pendente) : null;
                  return (
                    <div key={c.serie} className="rounded-xl border bg-card p-4 sm:col-span-2 xl:col-span-1">
                      <Link to={`/projeto/${c.volumes[0].id}`} className="mb-3 flex items-center gap-2 hover:underline">
                        <Layers className="h-4 w-4 shrink-0 text-primary" />
                        <div className="min-w-0">
                          <h3 className="truncate font-semibold leading-snug">{c.serie}</h3>
                          <p className="text-xs text-muted-foreground">Saga · {c.volumes.length} volumes</p>
                        </div>
                      </Link>
                      <div className="flex gap-2.5">
                        {c.volumes.map((v) => (
                          <Link key={v.id} to={`/projeto/${v.id}`} className="group/v relative" title={`Vol. ${v.volume}: ${v.titulo}`}>
                            <MiniCapa p={v} size="h-[84px] w-14" />
                            <span className="absolute left-1 top-1 rounded bg-black/55 px-1 text-xs font-medium text-white">v{v.volume}</span>
                            <span className={`absolute bottom-1 right-1 h-2 w-2 rounded-full ring-1 ring-background ${corDot(statusDe(v).variant)}`} />
                          </Link>
                        ))}
                      </div>
                      <div className="mt-3">
                        <div className="mb-0.5 flex justify-between text-xs text-muted-foreground">
                          <span>{prontos}/{c.volumes.length} volumes prontos</span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                          <div className="h-full bg-primary" style={{ width: `${(prontos / c.volumes.length) * 100}%` }} />
                        </div>
                      </div>
                      {agg && pendente && (
                        <p className="mt-2 truncate text-xs text-muted-foreground">Vol. {pendente.volume}: {agg.label}</p>
                      )}
                    </div>
                  );
                })()
              )}
            </div>
          </section>

          <section className="border-y" aria-labelledby="portfolio-state-title">
            <div className="flex items-center justify-between gap-6 border-b py-3">
              <div>
                <h2 id="portfolio-state-title" className="text-base font-semibold">Estado do portfólio</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">Contexto operacional; a decisão de cada obra permanece no respectivo projeto.</p>
              </div>
              <span className="text-xs text-muted-foreground">Worker {online ? "disponível" : "indisponível"}</span>
            </div>
            <div className="grid grid-cols-4 divide-x">
              <PortfolioStat label="Livros" valor={kpis.total} Icon={BookText} />
              <PortfolioStat label="Em produção" valor={kpis.producao} Icon={PenLine} />
              <PortfolioStat label="Prontos" valor={kpis.prontos} Icon={CheckCircle2} />
              <PortfolioStat label="Publicados" valor={kpis.publicados} Icon={Send} />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
