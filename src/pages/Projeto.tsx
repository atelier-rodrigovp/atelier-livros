import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowUp, BookOpen, Check, ClipboardCheck, Copy, Download, FileText, Gauge, Image, Languages, Loader2, Maximize2, Pencil, PenLine, Play, Sparkles, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { supabase, enqueueJob } from "@/lib/supabase";
import { abrirUrlAssinada, signedUrl, downloadText, deleteProject } from "@/lib/storage";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronDown } from "lucide-react";
import { IDIOMAS, type Job, type Project } from "@/lib/types";
import { displayProjectStatus, jobStatusBadgeEx } from "@/lib/status";
import { resolveOperationalState, buildResolverInput, toneToVariant, escritaGovernaCartao, motivoEscritaIndisponivel, ROTULO_CLASSE_BLOQUEIO, type OperationalState } from "@/lib/resolveOperationalState";
import { useWorkerStatus } from "@/hooks/useWorkerStatus";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EstadoOperacional } from "@/components/EstadoOperacional";
import { interpretarAutorizacao, rotularAutorizacao, type AutorizacaoV2Row, type RotuloAutorizacao } from "@/lib/autorizacaoV2";
import { lerProntidaoPublicada, type ProntidaoNaTela } from "@/lib/prontidaoPublicada";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ReviewReport } from "@/components/ReviewReport";
import { EngineV2Panel } from "@/components/EngineV2Panel";
import { chaveStorageDocumento, documentosParaExibir } from "@/lib/documentosFundacao";
import { aprovarBriefingWeb, aprovacaoAindaCorresponde } from "@/lib/briefingAprovacao";
import { useSession } from "@/hooks/useSession";
import {
  avaliarPrecondicoesEscrita,
  avaliarPrecondicoesFundacao,
  proximaAcaoAntesDaEscrita,
} from "@/lib/precondicoesFundacaoV2";
import { ProjetoOverview, type ProjetoOverviewActions } from "@/components/projeto/ProjetoOverview";

interface Edition { id: string; idioma: string; status: string; is_origem: boolean; nota_review: number | null; }
interface Artifact { id: string; edition_id: string | null; tipo: string; storage_path: string; url_publica: string | null; created_at?: string; meta?: any; }
interface Pkg { id: string; edition_id: string; sinopse: string | null; descricao_html: string | null; keywords: string[] | null; categorias: string[] | null; subtitulo: string | null; preco_sugerido: number | null; }

function jobMaisRecente(jobs: Job[], tipo: string, editionId?: string) {
  return jobs.find((j) => j.tipo === tipo && (!editionId || j.edition_id === editionId));
}

function JobStatus({ job, producaoPausada }: { job?: Job; producaoPausada?: boolean }) {
  if (!job) return null;
  const b = jobStatusBadgeEx(job, { producaoPausada });
  const p = job.progresso || {};
  return (
    <span className="flex items-center gap-2 text-xs text-muted-foreground">
      <Badge variant={b.variant}>{b.label}</Badge>
      {p.fase ? <span>{String(p.fase)}</span> : null}
      {p.etapa ? <span>· {String(p.etapa)}</span> : null}
      {p.cap_atual != null && p.total != null ? <span>· cap {String(p.cap_atual)}/{String(p.total)}</span> : null}
      {p.nota != null ? <span>· {job.tipo === "escrever_livro" ? "auto" : "nota"} {String(p.nota)}</span> : null}
      {job.erro ? <span className="text-destructive">· {job.erro.slice(0, 80)}</span> : null}
    </span>
  );
}

export default function Projeto() {
  const { id } = useParams<{ id: string }>();
  const nav = useNavigate();
  const { session } = useSession();
  const { online: workerOnline, producaoAtiva } = useWorkerStatus();
  const [proj, setProj] = useState<Project | null>(null);
  const [editions, setEditions] = useState<Edition[]>([]);
  const [chapters, setChapters] = useState<Record<string, number>>({});
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [pkgs, setPkgs] = useState<Pkg[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  // Autorizacao e prontidao publicada: sem elas a tela nao distingue "nao posso"
  // de "esta quebrado", nem saude local de producao certificada.
  const [autorizacao, setAutorizacao] = useState<RotuloAutorizacao | null>(null);
  const [autorizacaoLinhas, setAutorizacaoLinhas] = useState<AutorizacaoV2Row[]>([]);
  const [prontidao, setProntidao] = useState<ProntidaoNaTela | null>(null);
  const [aprovacaoCorresponde, setAprovacaoCorresponde] = useState(false);
  const [aprovandoBriefing, setAprovandoBriefing] = useState(false);
  const [motivoAutorizacao, setMotivoAutorizacao] = useState("");
  const [alterandoAutorizacao, setAlterandoAutorizacao] = useState(false);
  const [idiomasSel, setIdiomasSel] = useState<string[]>([]);
  const [capaUrls, setCapaUrls] = useState<Record<string, string | null>>({});
  const [capaBrief, setCapaBrief] = useState("");
  const [capaSub, setCapaSub] = useState("");
  const [capaIdiomas, setCapaIdiomas] = useState<string[]>([]);
  const [opcaoUrls, setOpcaoUrls] = useState<Record<string, string>>({});
  const [opcaoSel, setOpcaoSel] = useState<string>("");
  const [selEpub, setSelEpub] = useState<Record<string, string>>({});
  const [confirmDel, setConfirmDel] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [refino, setRefino] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [salvandoEdit, setSalvandoEdit] = useState(false);
  const [ed, setEd] = useState<Record<string, string>>({});
  const [tab, setTab] = useState("escrita");
  const [relOpen, setRelOpen] = useState(false);
  const [relTitulo, setRelTitulo] = useState("");
  const [relTxt, setRelTxt] = useState("");
  const [relCarregando, setRelCarregando] = useState(false);
  const [relRaw, setRelRaw] = useState(false);
  // Time por capítulo (escritor→revisor→editor) é o PADRÃO; toggle para desligar.
  const [semRevisao, setSemRevisao] = useState(() => localStorage.getItem(`semrev-${id}`) === "1");
  function alternarRevisaoCap(off: boolean) {
    // Redução de qualidade exige confirmação explícita e fica registrada com
    // timestamp — nunca é o caminho padrão nem um clique acidental.
    if (off) {
      const ok = window.confirm(
        "Desligar o time por capítulo REDUZ a qualidade: os capítulos não passam por " +
          "revisor/editor antes de aceitos (só pela purga book-wide antes do EPUB). " +
          "Confirmar a redução de qualidade para este livro?"
      );
      if (!ok) return;
      localStorage.setItem(`semrev-conf-${id}`, new Date().toISOString());
    }
    setSemRevisao(off);
    localStorage.setItem(`semrev-${id}`, off ? "1" : "0");
  }
  const [melhOpen, setMelhOpen] = useState(false);
  const [melhEd, setMelhEd] = useState<Edition | null>(null);
  const [melhTxt, setMelhTxt] = useState("");
  const [enviandoMelh, setEnviandoMelh] = useState(false);
  const [escritaPausada, setEscritaPausada] = useState(false);
  const [volDialogOpen, setVolDialogOpen] = useState(false);
  const [irmaos, setIrmaos] = useState<{ id: string; titulo: string; volume: number; status: string }[]>([]);
  const [autores, setAutores] = useState<{ id: string; nome: string }[]>([]);

  const carregar = useCallback(async () => {
    if (!id) return;
    const [{ data: p }, { data: eds }, { data: arts }, { data: pk }, { data: js }, { data: chs }] =
      await Promise.all([
        supabase.from("projects").select("*").eq("id", id).single(),
        supabase.from("editions").select("*").eq("project_id", id).order("is_origem", { ascending: false }),
        supabase.from("artifacts").select("*").in("edition_id", (await supabase.from("editions").select("id").eq("project_id", id)).data?.map((e) => e.id) ?? ["00000000-0000-0000-0000-000000000000"]),
        supabase.from("publishing_packages").select("*"),
        supabase.from("jobs").select("*").eq("project_id", id).order("created_at", { ascending: false }),
        supabase.from("chapters").select("edition_id"),
      ]);
    setProj((p as Project) ?? null);
    setEditions((eds as Edition[]) ?? []);
    setArtifacts((arts as Artifact[]) ?? []);
    setPkgs((pk as Pkg[]) ?? []);
    setJobs((js as Job[]) ?? []);

    // Fail-closed: erro ou tabela ausente vira estado "indisponivel" explicito,
    // nunca ausencia de aviso. `interpretarAutorizacao` decide; a tela so mostra.
    const rAut = await supabase
      .from("engine_autorizacoes_v2")
      .select("project_id,modo,autorizado_por,motivo,ativo,revoked_at,created_at")
      .eq("project_id", id);
    const linhasAut = (rAut.data as AutorizacaoV2Row[] | null) ?? [];
    setAutorizacaoLinhas(linhasAut);
    setAutorizacao(
      rotularAutorizacao(interpretarAutorizacao(linhasAut, rAut.error))
    );

    // Mesma convencao da telemetria: linha em `jobs` com tipo dedicado.
    const rPront = await supabase.from("jobs").select("payload").eq("tipo", "prontidao_v2").limit(1).maybeSingle();
    setProntidao(lerProntidaoPublicada(
      (rPront.data as { payload?: unknown } | null)?.payload ?? null,
      { shaEsperado: __COMMIT_SHA__ || undefined, buildSujo: __BUILD_DIRTY__ }
    ));
    const counts: Record<string, number> = {};
    for (const c of (chs as { edition_id: string }[]) ?? []) counts[c.edition_id] = (counts[c.edition_id] ?? 0) + 1;
    setChapters(counts);
  }, [id]);

  useEffect(() => {
    let ativo = true;
    if (!proj) {
      setAprovacaoCorresponde(false);
      return;
    }
    aprovacaoAindaCorresponde(proj.briefing_aprovado, proj.briefing).then((corresponde) => {
      if (ativo) setAprovacaoCorresponde(corresponde);
    });
    return () => {
      ativo = false;
    };
  }, [proj]);

  useEffect(() => {
    carregar();
    const ch = supabase
      .channel(`proj-${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs", filter: `project_id=eq.${id}` }, () => carregar())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id, carregar]);

  // Pausa global da escrita (linha de controle em `jobs`, sem schema novo).
  const carregarPausa = useCallback(async () => {
    const { data } = await supabase
      .from("jobs")
      .select("id")
      .eq("tipo", "controle_escrita")
      .eq("status", "paused")
      .limit(1);
    setEscritaPausada((data?.length ?? 0) > 0);
  }, []);

  useEffect(() => {
    carregarPausa();
    const ch = supabase
      .channel("ctrl-escrita")
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs", filter: "tipo=eq.controle_escrita" }, () => carregarPausa())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [carregarPausa]);

  async function alternarPausaEscrita(novo: boolean) {
    setEscritaPausada(novo); // otimista
    if (novo) {
      await supabase.from("jobs").delete().eq("tipo", "controle_escrita"); // evita duplicatas
      const { error } = await supabase.from("jobs").insert({ tipo: "controle_escrita", status: "paused" });
      if (error) { setEscritaPausada(false); toast.error(error.message); return; }
      toast.success("Escrita pausada — para após o capítulo atual. Entrevistas/capas/traduções seguem.");
    } else {
      const { error } = await supabase.from("jobs").delete().eq("tipo", "controle_escrita");
      if (error) { setEscritaPausada(true); toast.error(error.message); return; }
      toast.success("Escrita retomada.");
    }
  }

  // Volumes irmãos da mesma série (para mostrar links e o que já foi criado).
  useEffect(() => {
    if (!proj?.serie || !proj?.id) { setIrmaos([]); return; }
    let vivo = true;
    supabase
      .from("projects")
      .select("id,titulo,volume,status")
      .eq("serie", proj.serie)
      .neq("id", proj.id)
      .order("volume", { ascending: true })
      .then(({ data }) => { if (vivo) setIrmaos((data as { id: string; titulo: string; volume: number; status: string }[]) ?? []); });
    return () => { vivo = false; };
  }, [proj?.serie, proj?.id, jobs]);

  useEffect(() => {
    supabase.from("authors").select("id,nome").order("nome").then(({ data }) => setAutores((data as { id: string; nome: string }[]) ?? []));
  }, []);

  async function definirAutor(author_id: string) {
    if (!id) return;
    const { error } = await supabase.from("projects").update({ author_id: author_id || null }).eq("id", id);
    if (error) { toast.error(error.message); return; }
    setProj((p) => (p ? { ...p, author_id: author_id || null } : p));
  }

  // Controles de produção (schema-free: vivem em projects.briefing).
  async function atualizarBriefing(patch: Record<string, unknown>) {
    if (!id || !proj) return;
    const novo = { ...((proj.briefing as any) ?? {}), ...patch };
    const { error } = await supabase.from("projects").update({ briefing: novo }).eq("id", id);
    if (error) { toast.error(error.message); return; }
    setProj((p) => (p ? { ...p, briefing: novo } : p));
  }

  async function aprovarBriefingAtual() {
    if (!id || !proj || !session?.user) return;
    const entrevistaCompleta = (proj.briefing as { _interview?: { completo?: boolean } })._interview?.completo === true;
    if (!entrevistaCompleta) {
      toast.error("Conclua a entrevista antes de aprovar o briefing.");
      return;
    }
    setAprovandoBriefing(true);
    try {
      const por = session.user.email ?? session.user.id;
      const aprovacao = await aprovarBriefingWeb(proj.briefing, por);
      const { error } = await supabase.from("projects").update({ briefing_aprovado: aprovacao }).eq("id", id);
      if (error) throw error;
      setProj((atual) => (atual ? { ...atual, briefing_aprovado: aprovacao } : atual));
      setAprovacaoCorresponde(true);
      toast.success("Briefing aprovado. Alterações posteriores exigirão nova aprovação.");
    } catch (erro) {
      toast.error(`Não foi possível aprovar o briefing: ${(erro as Error).message}`);
    } finally {
      setAprovandoBriefing(false);
    }
  }

  async function autorizarProjetoV2() {
    if (!id || !session?.user || !motivoAutorizacao.trim()) {
      toast.error("Explique por que este projeto está sendo autorizado.");
      return;
    }
    setAlterandoAutorizacao(true);
    try {
      const { error } = await supabase.from("engine_autorizacoes_v2").insert({
        owner: session.user.id,
        project_id: id,
        modo: "producao",
        autorizado_por: session.user.email ?? session.user.id,
        motivo: motivoAutorizacao.trim(),
        ativo: true,
      });
      if (error) throw error;
      setMotivoAutorizacao("");
      await carregar();
      toast.success("Projeto autorizado para produção. O certificado de release continua sendo exigido.");
    } catch (erro) {
      toast.error(`Não foi possível autorizar: ${(erro as Error).message}`);
    } finally {
      setAlterandoAutorizacao(false);
    }
  }

  async function revogarAutorizacaoV2() {
    if (!id) return;
    setAlterandoAutorizacao(true);
    try {
      const ativa = autorizacaoLinhas.find((linha) => linha.ativo && !linha.revoked_at);
      if (!ativa) throw new Error("não existe autorização ativa");
      const { error } = await supabase
        .from("engine_autorizacoes_v2")
        .update({ ativo: false, revoked_at: new Date().toISOString() })
        .eq("project_id", id)
        .eq("ativo", true);
      if (error) throw error;
      await carregar();
      toast.success("Autorização revogada. O histórico foi preservado.");
    } catch (erro) {
      toast.error(`Não foi possível revogar: ${(erro as Error).message}`);
    } finally {
      setAlterandoAutorizacao(false);
    }
  }
  // Uma so porta para "escrever": os quatro ids do resolvedor que significam
  // "toque a escrita" apontam para ca, em vez de repetir a chamada em cada um.
  function escreverAgora() {
    if (!podeEscreverV2) {
      toast.error(`Escrita bloqueada: ${pendenciasEscritaV2.join("; ")}.`);
      return;
    }
    void enfileira("escrever_livro", semRevisao ? { sem_revisao_por_capitulo: true } : {});
  }

  async function produzirAgora() {
    const { data } = await supabase.from("projects").select("briefing").eq("owner", proj?.owner ?? "").neq("id", id ?? "");
    const maxOutros = Math.max(0, ...((data ?? []).map((p: any) => Number(p.briefing?.prioridade ?? 0) || 0)));
    await atualizarBriefing({ prioridade: maxOutros + 1 });
    toast.success(`"${proj?.titulo}" vai furar a fila (prioridade ${maxOutros + 1}).`);
  }

  const origem = useMemo(() => editions.find((e) => e.is_origem), [editions]);

  // Assina URLs frescas das capas (robusto: não depende da url_publica de 7 dias).
  useEffect(() => {
    const capas = artifacts.filter((a) => a.tipo === "capa" && a.edition_id);
    if (!capas.length) return;
    let ativo = true;
    (async () => {
      const entries = await Promise.all(
        capas.map(async (a) => [a.edition_id!, await signedUrl("capas", a.storage_path, 3600)] as const)
      );
      if (ativo) setCapaUrls(Object.fromEntries(entries));
    })();
    return () => { ativo = false; };
  }, [artifacts]);

  // Assina as URLs das 5 opções de arte (capa_opcao).
  useEffect(() => {
    const ops = artifacts.filter((a) => a.tipo === "capa_opcao");
    if (!ops.length) { setOpcaoUrls({}); return; }
    let ativo = true;
    (async () => {
      const ent = await Promise.all(ops.map(async (a) => [a.storage_path, await signedUrl("capas", a.storage_path, 3600)] as const));
      if (ativo) setOpcaoUrls(Object.fromEntries(ent.filter(([, u]) => u)) as Record<string, string>);
    })();
    return () => { ativo = false; };
  }, [artifacts]);

  // Opções de arte ordenadas (galeria de escolha).
  const opcoes = useMemo(
    () => artifacts
      .filter((a) => a.tipo === "capa_opcao")
      .sort((a, b) => ((a.meta?.idx ?? 0) as number) - ((b.meta?.idx ?? 0) as number))
      .map((a) => ({ id: a.id, path: a.storage_path, url: opcaoUrls[a.storage_path] ?? null, provider: (a.meta?.provider as string) ?? "" })),
    [artifacts, opcaoUrls]
  );

  // Por padrão, todas as edições selecionadas para gerar capa.
  useEffect(() => {
    if (editions.length && capaIdiomas.length === 0) {
      setCapaIdiomas(editions.map((e) => e.idioma));
    }
  }, [editions, capaIdiomas.length]);

  function abrirEdicao() {
    if (!proj) return;
    setEd({
      titulo: proj.titulo ?? "",
      autor: (proj.briefing as any)?.autor ?? "",
      genero: proj.genero ?? "",
      serie: proj.serie ?? "",
      volume: String(proj.volume ?? 1),
      idioma_origem: proj.idioma_origem ?? "pt-BR",
      total_capitulos: proj.total_capitulos != null ? String(proj.total_capitulos) : "",
      paginas_alvo: proj.paginas_alvo != null ? String(proj.paginas_alvo) : "",
      piso_palavras: String(proj.piso_palavras ?? 1400),
      meta_nota: String(proj.meta_nota ?? 9),
      skill_escrita: proj.skill_escrita ?? "",
    });
    setEditOpen(true);
  }
  async function salvarEdicao() {
    if (!id || !proj) return;
    if (!ed.titulo?.trim()) { toast.error("Título não pode ficar vazio."); return; }
    setSalvandoEdit(true);
    const num = (v: string) => (v === "" || v == null ? null : Number(v));
    const { error } = await supabase
      .from("projects")
      .update({
        titulo: ed.titulo.trim(),
        genero: ed.genero || null,
        serie: ed.serie || null,
        volume: num(ed.volume) ?? 1,
        idioma_origem: ed.idioma_origem,
        total_capitulos: num(ed.total_capitulos),
        paginas_alvo: num(ed.paginas_alvo),
        piso_palavras: num(ed.piso_palavras) ?? 1400,
        meta_nota: num(ed.meta_nota) ?? 9,
        skill_escrita: ed.skill_escrita || null,
        briefing: { ...((proj.briefing as any) || {}), autor: ed.autor || null },
      })
      .eq("id", id);
    setSalvandoEdit(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Projeto atualizado.");
    setEditOpen(false);
    carregar();
  }

  async function excluir() {
    if (!id) return;
    setExcluindo(true);
    try {
      await deleteProject(id);
      toast.success("Projeto excluído.");
      nav("/");
    } catch (e) {
      toast.error((e as Error).message);
      setExcluindo(false);
    }
  }

  async function gerar5Opcoes() {
    await enfileira("gerar_capas_opcoes", { briefing: capaBrief.trim(), n: 5 });
    setOpcaoSel("");
  }

  async function aprovarArte() {
    if (!opcaoSel) { toast.error("Escolha uma das artes primeiro."); return; }
    const idiomas = capaIdiomas.length ? capaIdiomas : origem ? [origem.idioma] : [];
    await enfileira("compor_capas", { opcao: opcaoSel, idiomas, briefing: capaBrief.trim(), subtitulo: capaSub.trim() });
  }

  async function enfileira(tipo: any, payload: Record<string, unknown>, edition_id?: string) {
    try {
      await enqueueJob(tipo, payload, { project_id: id, edition_id });
      toast.success("Job enfileirado.");
      carregar();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function baixar(a: Artifact, bucket: string) {
    const resultado = await abrirUrlAssinada(async () => a.url_publica || signedUrl(bucket, a.storage_path));
    if (resultado === "ausente") toast.error("Não consegui gerar o link.");
    if (resultado === "bloqueado") toast.error("O navegador bloqueou a nova aba. Libere popups e tente novamente.");
    if (resultado === "aberto" || resultado === "mesma_aba") toast.success("Download iniciado.");
  }

  if (!proj) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const entrevistaCompleta =
    (proj.briefing as { _interview?: { completo?: boolean } } | null)?._interview?.completo === true;
  const autorizacaoAtiva = autorizacao?.autorizado === true;
  const releaseCertificado =
    prontidao?.indisponivel === null &&
    prontidao.producao.startsWith("RELEASE_PRODUCAO_CERTIFICADO");
  const precondicoesFundacaoV2 = avaliarPrecondicoesFundacao({
    engineMode: proj.engine_mode,
    entrevistaCompleta,
    briefingAprovadoAtual: aprovacaoCorresponde,
    projetoAutorizado: autorizacaoAtiva,
    releaseCertificado,
  });
  const podeGerarFundacaoV2 = precondicoesFundacaoV2.podeGerar;
  const pendenciasFundacaoV2 = precondicoesFundacaoV2.pendencias;
  const fundacaoConcluidaV2 = jobMaisRecente(jobs, "criar_fundacao")?.status === "done";
  const precondicoesEscritaV2 = avaliarPrecondicoesEscrita({
    engineMode: proj.engine_mode,
    fundacaoConcluida: fundacaoConcluidaV2,
    projetoAutorizado: autorizacaoAtiva,
    releaseCertificado,
  });
  const podeEscreverV2 = precondicoesEscritaV2.podeEscrever;
  const pendenciasEscritaV2 = precondicoesEscritaV2.pendencias;
  const motivoBloqueioEscritaV2 = podeEscreverV2
    ? null
    : `Antes de escrever: ${pendenciasEscritaV2.join("; ")}.`;
  const activeJob = jobs
    .filter((j) => j.status === "queued" || j.status === "running")
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] ?? null;
  const hasActiveJob = activeJob !== null;
  // Header pelo MESMO resolvedor único (S7): a escrita governa quando ativa/bloqueada;
  // senão, o ciclo de vida do projeto. Mesma OperationalState do dashboard e da aba.
  const sincronizadosProj = origem ? chapters[origem.id] ?? 0 : 0;
  const chapterRowsProj = Array.from({ length: sincronizadosProj }, (_, i) => ({ numero: i + 1, text_sha256: "synced", quality_status: "approved" }));
  const stProjeto = resolveOperationalState(buildResolverInput({ jobs, chapters: chapterRowsProj, totalCapitulos: Number(proj.total_capitulos ?? 0), workerOnline, producaoPausada: (proj.briefing as any)?.producao_pausada === true, producaoGlobalAtiva: producaoAtiva }));
  const gatearEstadoEscrita = (estado: OperationalState): OperationalState => {
    if (!motivoBloqueioEscritaV2) return estado;
    const idsEscrita = new Set(["iniciar_escrita", "tentar_agora", "corrigir", "continuar"]);
    return {
      ...estado,
      proxima_acao: proximaAcaoAntesDaEscrita(pendenciasEscritaV2),
      botoes: estado.botoes.map((botao) =>
        idsEscrita.has(botao.id)
          ? { ...botao, habilitado: false, motivo_indisponivel: motivoBloqueioEscritaV2 }
          : botao
      ),
    };
  };
  const estadoOverview = gatearEstadoEscrita(stProjeto);
  const sb = escritaGovernaCartao(stProjeto.situacao)
    ? { label: stProjeto.badge, variant: toneToVariant(stProjeto.tone), pulse: stProjeto.situacao === "executando" }
    : displayProjectStatus({
        projectStatus: proj.status,
        hasActiveJob,
        workerOnline,
        activeJobType: activeJob?.tipo ?? null,
      });
  // Dados da saga: estado da SÉRIE inteira (idêntico em qualquer volume aberto).
  // Conta volumes distintos já criados (este + irmãos), não o nº do volume atual.
  const serieTotal = Number((proj.briefing as any)?.serie_total ?? 0);
  const volumesExistentes = new Set<number>([Number(proj.volume ?? 1), ...irmaos.map((v) => Number(v.volume))]).size;
  const faltamVolumes = Math.max(0, serieTotal - volumesExistentes);
  const sagaCompleta = serieTotal > 0 && faltamVolumes === 0;
  const fundacaoPronta = proj.status !== "rascunho" && !!origem;
  const capaDe = (ed: string) => artifacts.find((a) => a.edition_id === ed && a.tipo === "capa");
  // EPUBs de uma edição, ordenados por criação, com nº de versão (v1, v2, ...).
  const epubVersoes = (ed: string) =>
    artifacts
      .filter((a) => a.edition_id === ed && a.tipo === "epub")
      .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""))
      .map((a, i) => ({ art: a, versao: (a.meta?.versao as number) ?? i + 1 }));
  const pkgDe = (ed: string) => pkgs.find((p) => p.edition_id === ed);
  const reviewDe = (edId: string) => artifacts.find((a) => a.edition_id === edId && a.tipo === "review");

  // nota_review = avaliação independente (jobs avaliar/revisar). Fica DESATUALIZADA
  // se uma escrita (continuar/refinar) concluiu DEPOIS da última avaliação/refino.
  function avaliacaoStale(edId: string): boolean {
    const ref = jobs.find((j) => j.status === "done" && (j.tipo === "avaliar" || j.tipo === "revisar") && j.edition_id === edId);
    const escrita = jobs.find((j) => j.status === "done" && j.tipo === "escrever_livro");
    if (!ref || !escrita) return false;
    const t = (j: Job) => j.updated_at ?? j.created_at ?? "";
    return t(escrita) > t(ref);
  }

  async function abrirRelatorio(e: Edition) {
    const rev = reviewDe(e.id);
    if (!rev) return;
    setRelTitulo(`Avaliação best-seller · ${e.idioma}`);
    setRelTxt("");
    setRelRaw(false);
    setRelCarregando(true);
    setRelOpen(true);
    const r = await downloadText("manuscritos", rev.storage_path);
    setRelTxt(r.erro ? `Não consegui carregar o relatório: ${r.erro}` : r.texto || "(relatório vazio)");
    setRelCarregando(false);
  }
  async function enviarMelhorias() {
    if (!melhEd) return;
    setEnviandoMelh(true);
    await enfileira("revisar", { instrucoes: melhTxt.trim() }, melhEd.id);
    setEnviandoMelh(false);
    setMelhOpen(false);
  }

  // Painel reutilizável: nota best-seller + avaliar/relatório/pedir melhorias de UMA edição.
  function painelAvaliacao(e: Edition) {
    const rev = reviewDe(e.id);
    const jAval = jobMaisRecente(jobs, "avaliar", e.id);
    const jRev = jobMaisRecente(jobs, "revisar", e.id);
    const ocupado = [jAval, jRev].some((j) => j?.status === "queued" || j?.status === "running");
    // Avaliação só faz sentido em livro COMPLETO (não em manuscrito parcial).
    const totalCaps = proj?.total_capitulos ?? 0;
    const completo = totalCaps > 0 ? (chapters[e.id] ?? 0) >= totalCaps : (chapters[e.id] ?? 0) > 0;
    return (
      <div className="space-y-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Gauge className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">Avaliação best-seller</span>
          {e.nota_review != null ? (
            <Badge variant="secondary">nota {e.nota_review}/10</Badge>
          ) : (
            <span className="text-xs text-muted-foreground">ainda não avaliado</span>
          )}
          {e.nota_review != null && avaliacaoStale(e.id) && (
            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
              desatualizada — reavalie
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={e.nota_review != null && avaliacaoStale(e.id) ? "default" : "outline"}
            disabled={ocupado || !completo}
            title={completo ? "" : `Avaliação só roda com o livro completo${totalCaps ? ` (${chapters[e.id] ?? 0}/${totalCaps})` : ""}`}
            onClick={() => enfileira("avaliar", {}, e.id)}
          >
            {jAval?.status === "running" || jAval?.status === "queued" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardCheck className="h-4 w-4" />}
            {e.nota_review != null ? "Reavaliar" : "Avaliar"}
          </Button>
          <Button size="sm" variant="ghost" disabled={!rev} onClick={() => abrirRelatorio(e)}>
            <FileText className="h-4 w-4" /> Ler relatório
          </Button>
          <Button
            size="sm"
            disabled={ocupado || !rev}
            title={rev ? "" : "Avalie a edição antes de pedir melhorias"}
            onClick={() => { setMelhEd(e); setMelhTxt(""); setMelhOpen(true); }}
          >
            <Wand2 className="h-4 w-4" /> Pedir melhorias
          </Button>
        </div>
        {(jRev || jAval) && <JobStatus job={jRev ?? jAval} />}
      </div>
    );
  }

  const acoesOverview: ProjetoOverviewActions = {
    ver_diagnostico: () => setTab("engine"),
    ver_edicao: () => setTab("edicoes"),
    abrir_configuracoes: () => nav("/configuracoes"),
    iniciar_escrita: () => setTab("escrita"),
    tentar_agora: () => setTab("escrita"),
    corrigir: () => setTab("escrita"),
    continuar: () => setTab("escrita"),
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link to="/" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Dashboard
      </Link>
      <div>
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{proj.titulo}</h1>
          <p className="mt-1 text-muted-foreground">
            {proj.genero ?? "—"} · {proj.idioma_origem}
            {proj.serie ? ` · ${proj.serie}${proj.volume ? ` (vol. ${proj.volume})` : ""}` : ""}
            {" · "}
            <span title={proj.engine_mode === "v2"
              ? "Engine V2: papéis fixos, fichas de cena, gates e estado canônico auditável."
              : "Engine V1: livro_runner.py orquestra escritor/revisor/editor."}>
              {proj.engine_mode === "v2" ? "Engine V2" : "Engine V1"}
            </span>
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Autor:</span>
            <select
              className="h-7 rounded-md border border-input bg-background px-2 text-xs"
              value={proj.author_id ?? ""}
              onChange={(e) => definirAutor(e.target.value)}
            >
              <option value="">— sem autor —</option>
              {autores.map((au) => <option key={au.id} value={au.id}>{au.nome}</option>)}
            </select>
            {proj.author_id && (
              <Link to={`/autores/${proj.author_id}`} className="text-primary hover:underline">ver autor</Link>
            )}
          </div>
        </div>
      </div>

      <ProjetoOverview
        estado={estadoOverview}
        status={sb}
        prontidao={prontidao}
        producao={(proj.briefing as any)?.producao_pausada === true
          ? "Pausada neste projeto"
          : !producaoAtiva
            ? "Pausada globalmente"
            : workerOnline ? "Disponível" : "Worker indisponível"}
        autorizacao={proj.engine_mode === "v2" ? autorizacao?.titulo ?? "Desconhecida" : "Não exigida na V1"}
        releaseCertificado={releaseCertificado}
        podeLer={editions.some((e) => (chapters[e.id] ?? 0) > 0)}
        acoes={acoesOverview}
        onLer={() => nav(`/projeto/${id}/ler`)}
        onEditar={abrirEdicao}
        onExcluir={() => setConfirmDel(true)}
      />

      {proj.serie && serieTotal > 0 && (() => {
        const jv = jobMaisRecente(jobs, "criar_volumes");
        const criando = jv?.status === "queued" || jv?.status === "running";
        const erroAmigavel = (() => {
          const e = jv?.status === "error" && jv?.erro ? jv.erro : "";
          if (!e) return null;
          if (/credit balance|saldo|insufficient|too low/i.test(e))
            return "Sua conta de IA está sem créditos/limite no momento. Recarregue ou aguarde o reset e tente de novo.";
          if (/funda|foundation|estrutura/i.test(e))
            return "A fundação deste volume precisa estar pronta antes de criar os próximos. Gere a fundação e tente de novo.";
          return e.slice(0, 200);
        })();
        return (
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="space-y-3 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  {sagaCompleta ? (
                    <>
                      <p className="text-sm font-medium">Saga “{proj.serie}” completa — {serieTotal}/{serieTotal} volumes</p>
                      <p className="text-xs text-muted-foreground">Todos os volumes da série já foram criados.</p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-medium">Saga “{proj.serie}” — {serieTotal} volumes</p>
                      <p className="text-xs text-muted-foreground">
                        Faltam {faltamVolumes} volume(s). Cada um vira um projeto próprio, herdando a fundação
                        deste volume (mundo, elenco, voz) e com estrutura nova que avança os arcos.
                      </p>
                    </>
                  )}
                </div>
                {!sagaCompleta && (
                  <div className="flex items-center gap-3">
                    <Button size="sm" disabled={criando} onClick={() => setVolDialogOpen(true)}>
                      {criando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                      {criando ? "Criando volumes…" : `Criar volumes da saga (${faltamVolumes})`}
                    </Button>
                    {criando && <JobStatus job={jv} />}
                  </div>
                )}
              </div>
              {!sagaCompleta && erroAmigavel && (
                <p className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">{erroAmigavel}</p>
              )}
              {irmaos.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <span className="self-center text-xs text-muted-foreground">Volumes criados:</span>
                  {irmaos.map((v) => (
                    <Button key={v.id} variant="outline" size="sm" onClick={() => nav(`/projeto/${v.id}`)}>
                      <BookOpen className="h-3.5 w-3.5" /> Vol. {v.volume}: {v.titulo}
                    </Button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        );
      })()}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="h-auto w-full justify-start gap-0 rounded-none border-b bg-transparent p-0">
          <TabsTrigger className="rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none" value="fundacao">Fundação</TabsTrigger>
          <TabsTrigger className="rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none" value="escrita">Escrita</TabsTrigger>
          <TabsTrigger className="rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none" value="edicoes">Edições</TabsTrigger>
          <TabsTrigger className="rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none" value="capas">Capas</TabsTrigger>
          <TabsTrigger className="rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none" value="epubs">EPUBs</TabsTrigger>
          <TabsTrigger className="rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none" value="publicacao">Publicação</TabsTrigger>
          <TabsTrigger className="rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none" value="editorial">Editorial</TabsTrigger>
          <TabsTrigger className="rounded-none border-b-2 border-transparent px-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none" value="engine">Engine</TabsTrigger>
        </TabsList>

        {/* FUNDAÇÃO */}
        <TabsContent value="fundacao">
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Fundação</CardTitle>
              <CardDescription>Documentos gerados pela skill arquiteto-de-enredo.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {proj.engine_mode === "v2" && (
                <div className="space-y-4 rounded-lg border p-4">
                  <div>
                    <p className="font-medium">Portões antes da fundação</p>
                    <p className="text-xs text-muted-foreground">
                      A Engine V2 só aceita a fundação quando entrevista, aprovação autoral,
                      autorização do projeto e código pré-canário limpo correspondem ao estado atual.
                      O certificado final continua obrigatório antes de escrever prosa.
                    </p>
                  </div>
                  <div className="grid gap-2 text-xs sm:grid-cols-2">
                    <p><Badge variant={entrevistaCompleta ? "default" : "destructive"}>
                      {entrevistaCompleta ? "Entrevista concluída" : "Entrevista incompleta"}
                    </Badge></p>
                    <p><Badge variant={aprovacaoCorresponde ? "default" : "destructive"}>
                      {aprovacaoCorresponde ? "Briefing atual aprovado" : "Briefing sem aprovação válida"}
                    </Badge></p>
                    <p><Badge variant={autorizacaoAtiva ? "default" : "destructive"}>
                      {autorizacao?.titulo ?? "Autorização desconhecida"}
                    </Badge></p>
                    <p><Badge variant={releaseCertificado ? "default" : "outline"}>
                      {releaseCertificado ? "Release certificado" : "Pré-canário: somente fundação"}
                    </Badge></p>
                  </div>
                  <details className="text-xs">
                    <summary className="cursor-pointer font-medium">Revisar briefing que será aprovado</summary>
                    <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded bg-muted p-3">
                      {JSON.stringify(proj.briefing ?? {}, null, 2)}
                    </pre>
                  </details>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant={aprovacaoCorresponde ? "outline" : "default"}
                      disabled={!entrevistaCompleta || aprovandoBriefing}
                      onClick={aprovarBriefingAtual}
                    >
                      {aprovandoBriefing && <Loader2 className="h-4 w-4 animate-spin" />}
                      {aprovacaoCorresponde ? "Reaprovar briefing atual" : "Aprovar briefing atual"}
                    </Button>
                    {!entrevistaCompleta && (
                      <Button size="sm" variant="outline" onClick={() => nav(`/novo-projeto?projeto=${proj.id}`)}>
                        Retomar entrevista
                      </Button>
                    )}
                  </div>
                  <div className="space-y-2 rounded border p-3">
                    <p className="font-medium">{autorizacao?.titulo ?? "Autorização indisponível"}</p>
                    <p className="text-xs text-muted-foreground">
                      {autorizacao?.detalhe ?? "A consulta de autorização ainda não retornou."}
                    </p>
                    {autorizacaoAtiva ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={alterandoAutorizacao}
                        onClick={revogarAutorizacaoV2}
                      >
                        Revogar autorização
                      </Button>
                    ) : (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          value={motivoAutorizacao}
                          onChange={(evento) => setMotivoAutorizacao(evento.target.value)}
                          placeholder="Motivo auditável da autorização"
                        />
                        <Button
                          size="sm"
                          disabled={alterandoAutorizacao || !motivoAutorizacao.trim()}
                          onClick={autorizarProjetoV2}
                        >
                          Autorizar projeto
                        </Button>
                      </div>
                    )}
                  </div>
                  {!podeGerarFundacaoV2 && (
                    <p className="rounded bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                      Fundação bloqueada: {pendenciasFundacaoV2.join("; ")}.
                    </p>
                  )}
                </div>
              )}
              {(() => {
                const jf = jobMaisRecente(jobs, "criar_fundacao");
                const pg = (jf?.progresso ?? {}) as any;
                const gerando = jf?.status === "queued" || jf?.status === "running";
                const reconciliando = pg.fase === "RECONCILIACAO_FUNDACAO" || !!pg.reconciliacao_legada;
                const emCorrecao = pg.quality_status === "auto_correcao" || pg.fase === "CORRECAO_FUNDACAO" || reconciliando;
                const temArtefatos = jf?.status === "paused" && pg.quality_stage === "GATE_FUNDACAO";
                const pronto = jf?.status === "done" || proj.status !== "rascunho" || temArtefatos;
                if (gerando) {
                  return (
                    <div className="flex flex-col items-center gap-3 py-10 text-center text-muted-foreground">
                      <Loader2 className="h-6 w-6 animate-spin text-primary" />
                      <p>{reconciliando
                        ? "Reavaliando fundação existente com os detectores atuais…"
                        : emCorrecao
                          ? "Corrigindo a fundação automaticamente e reavaliando os mesmos gates…"
                        : "Gerando a fundação (Bíblia, Estrutura, Mapa de Personagens, agentes)…"}<br />
                        {emCorrecao ? "Os documentos existentes são preservados; o sistema interrompe o ciclo se não houver progresso seguro." : "Os arquivos ficam disponíveis para download ao concluir."}
                      </p>
                      <JobStatus job={jf} />
                    </div>
                  );
                }
                if (jf?.status === "error") {
                  return (
                    <div className="space-y-3">
                      <p className="text-destructive">Falha ao gerar a fundação: {jf.erro?.slice(0, 200)}</p>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!podeGerarFundacaoV2}
                        title={pendenciasFundacaoV2.join("; ")}
                        onClick={() => enfileira("criar_fundacao", {})}
                      >
                        Tentar de novo
                      </Button>
                    </div>
                  );
                }
                if (!pronto) {
                  // Entrevista incompleta ⇒ retomar a entrevista (gerar fundação a
                  // partir de briefing parcial produz fundação genérica).
                  const itv = (proj.briefing as any)?._interview;
                  if (itv && !itv.completo) {
                    return (
                      <div className="space-y-3">
                        <p className="text-muted-foreground">
                          A entrevista de fundação está incompleta — retome-a para o
                          arquiteto validar o briefing antes de gerar a fundação.
                        </p>
                        <Button size="sm" onClick={() => nav(`/novo-projeto?projeto=${proj.id}`)}>
                          Retomar entrevista
                        </Button>
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-3">
                      <p className="text-muted-foreground">A fundação ainda não foi gerada.</p>
                      <Button
                        size="sm"
                        disabled={!podeGerarFundacaoV2}
                        title={pendenciasFundacaoV2.join("; ")}
                        onClick={() => enfileira("criar_fundacao", {})}
                      >
                        Gerar fundação
                      </Button>
                    </div>
                  );
                }
                const jr = jobMaisRecente(jobs, "refinar_fundacao");
                const refinando = jr?.status === "queued" || jr?.status === "running";
                return (
                  <div className="space-y-5">
                    {jf?.status === "paused" && (
                      <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
                        <p className="font-medium">
                          {pg.quality_categoria === "circuit_breaker"
                            ? "A correção automática não convergiu"
                            : "Uma decisão autoral é necessária"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {pg.quality_motivo || jf.erro || "O gate preservou os documentos e interrompeu o fluxo sem aprovar por exceção."}
                        </p>
                        {!!pg.quality_blockers?.length && (
                          <details className="text-xs">
                            <summary className="cursor-pointer font-medium">Ver diagnóstico técnico</summary>
                            <ul className="mt-2 list-disc space-y-1 pl-5">
                              {pg.quality_blockers.map((b: string) => <li key={b}>{b}</li>)}
                            </ul>
                          </details>
                        )}
                      </div>
                    )}
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Documentos</p>
                      <div className="flex flex-wrap gap-2">
                        {documentosParaExibir(pg).map((d) => (
                          <Button key={d.caminho} variant="outline" size="sm" onClick={async () => {
                            const resultado = await abrirUrlAssinada(() =>
                              signedUrl("manuscritos", chaveStorageDocumento(proj.owner, proj.id, d.caminho))
                            );
                            if (resultado === "ausente") toast.error(`Documento não encontrado no Storage: ${d.caminho}`);
                            if (resultado === "bloqueado") toast.error("O navegador bloqueou a nova aba. Libere popups e tente novamente.");
                            if (resultado === "aberto" || resultado === "mesma_aba") toast.success("Download iniciado.");
                          }}>
                            <FileText className="h-4 w-4" /> {d.titulo}
                            {d.origem === "contrato" && (
                              <span className="ml-1 rounded bg-muted px-1 text-[10px] text-muted-foreground">contrato</span>
                            )}
                          </Button>
                        ))}
                      </div>
                      {Array.isArray(pg?.storage_falhas) && pg.storage_falhas.length > 0 && (
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                          {pg.storage_falhas.length} documento(s) não subiram para o Storage e não abrem aqui — o worker registrou o motivo.
                        </p>
                      )}
                    </div>

                    <div className="space-y-2 rounded-lg border p-4">
                      <p className="text-sm font-medium">Melhorar a fundação</p>
                      <p className="text-xs text-muted-foreground">
                        Se quiser orientar uma mudança autoral, diga o que aprofundar — mais personagens (com função e fio próprios),
                        subtramas, arcos de série/trilogia. A IA reescreve Bíblia/Mapa/Estrutura
                        coerentemente, sem recomeçar do zero.
                      </p>
                      <Textarea
                        rows={3}
                        value={refino}
                        onChange={(e) => setRefino(e.target.value)}
                        placeholder="Ex.: É o vol. 1 de uma trilogia — quero 12–15 personagens nomeados, cada um com função distinta e uma subtrama própria; crie arcos que atravessam os 3 livros e deixe ganchos; expanda as subtramas para sustentar a densidade."
                      />
                      <div className="flex items-center gap-3">
                        <Button
                          size="sm"
                          disabled={refinando || !refino.trim()}
                          onClick={async () => { await enfileira("refinar_fundacao", { instrucoes: refino.trim() }); }}
                        >
                          {refinando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                          Refinar fundação
                        </Button>
                        <JobStatus job={jr} />
                      </div>
                    </div>
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ESCRITA */}
        <TabsContent value="escrita">
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Escrita do livro</CardTitle>
              <CardDescription>
                {proj.titulo} · idioma {proj.idioma_origem}
                {proj.serie ? ` · ${proj.serie} (vol. ${proj.volume})` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {(() => {
                const j = jobMaisRecente(jobs, "escrever_livro");
                const escrevendo = j?.status === "queued" || j?.status === "running";
                const p: any = j?.progresso || {};
                const total = Number(p.total ?? proj.total_capitulos ?? 0);
                // Verdade do disco: nunca sub-reportar abaixo do que já está
                // sincronizado em `chapters`. Run curto que pausa antes do poller
                // deixava cap_atual=0 → mostrava "0/N" com capítulos no disco.
                const sincronizados = origem ? chapters[origem.id] ?? 0 : 0;
                const feitos = escrevendo ? Math.max(Number(p.cap_atual ?? 0), sincronizados) : sincronizados;
                const pct = total > 0 ? Math.min(100, Math.round((feitos / total) * 100)) : 0;
                // Resolvedor único (S7): a MESMA OperationalState do dashboard/observabilidade.
                // chapters sincronizados são aprovados+hash (o worker só sincroniza aprovados).
                const chapterRows = Array.from({ length: sincronizados }, (_, i) => ({ numero: i + 1, text_sha256: "synced", quality_status: "approved" }));
                const st = resolveOperationalState(buildResolverInput({ jobs, chapters: chapterRows, totalCapitulos: Number(proj.total_capitulos ?? total), workerOnline, producaoPausada: (proj.briefing as any)?.producao_pausada === true, producaoGlobalAtiva: producaoAtiva }));
                const stInterface = gatearEstadoEscrita(st);
                // Nota oficial = avaliação independente (nota_review). Auto-nota da
                // escrita fica separada e rotulada como provisória.
                const notaOficial = origem?.nota_review != null ? Number(origem.nota_review) : null;
                const autoNota = p.nota != null ? Number(p.nota) : null;
                const stale = origem ? avaliacaoStale(origem.id) : false;
                const meta = Number(proj.meta_nota ?? 9);
                const faltam = notaOficial != null ? Math.round((meta - notaOficial) * 10) / 10 : null;
                const palavras = Number(p.palavras ?? 0);
                const completo = total > 0 && feitos >= total;
                const bloqueioSpec = p.quality_stage === "SPEC_CAPITULO";
                // Rótulo sempre não-destrutivo (continua/refina, nunca "refaz tudo").
                const rotulo = escrevendo
                  ? "Escrevendo…"
                  : feitos === 0
                    ? "Iniciar escrita"
                    : !completo
                      ? `Continuar escrita (cap. ${feitos}${total ? `/${total}` : ""})`
                      : "Refinar até a meta";
                const dicaRefino = completo
                  ? "Melhora os capítulos rumo à meta de nota — não recomeça nem descarta o que já existe."
                  : undefined;
                return (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
                      <span><span className="text-muted-foreground">Capítulos:</span> <strong>{st.contadores.produzidos} produzidos · {st.contadores.aprovados} aprovados · {st.contadores.sincronizados} sincronizados</strong>{total ? <span className="text-muted-foreground"> · meta {total}</span> : null}</span>
                      {palavras > 0 && <span><span className="text-muted-foreground">Palavras:</span> <strong>{palavras.toLocaleString("pt-BR")}</strong></span>}
                      {notaOficial != null ? (
                        <span className="flex items-center gap-1.5">
                          <span className="text-muted-foreground">Avaliação:</span> <strong>{notaOficial}/10</strong>
                          {stale && <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">desatualizada — reavalie</span>}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">sem avaliação independente</span>
                      )}
                      {escrevendo && autoNota != null && (
                        <span className="text-xs text-muted-foreground">auto-avaliação {autoNota} (provisória)</span>
                      )}
                      <span className="flex items-center gap-2">
                        <Badge variant={toneToVariant(st.tone)}>{st.badge}</Badge>
                        {st.mensagem_humana ? <span className="text-muted-foreground">{st.mensagem_humana}</span> : null}
                      </span>
                    </div>
                    {total > 0 && (
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                    {st.blocker_humano ? (
                      <p className="text-xs text-amber-700 dark:text-amber-400">{st.blocker_humano}</p>
                    ) : null}
                    {/* De que NATUREZA é o impedimento. Sem isto, "aguardando cota"
                        e "capítulo reprovado" chegam ao autor com a mesma cara, e
                        as reações certas são opostas: uma é esperar, outra é ler. */}
                    {st.classe_bloqueio ? (
                      <p className="text-xs text-muted-foreground">{ROTULO_CLASSE_BLOQUEIO[st.classe_bloqueio]}</p>
                    ) : null}
                    {/* SG7: pendência de FUNDAÇÃO em banner próprio — não se mistura ao capítulo. */}
                    {st.aviso_fundacao ? (
                      <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-400">{st.aviso_fundacao}</p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-3">
                      {/* SG6: em correção automática o clique NÃO é necessário — o botão vira
                          ação excepcional ("Tentar agora" antecipa a janela do retry). */}
                      <Button
                        title={
                          motivoBloqueioEscritaV2 ??
                          motivoEscritaIndisponivel(escrevendo, escritaPausada, st.situacao) ??
                          (st.situacao === "aguardando_correcao"
                            ? "Opcional: antecipa a tentativa automática (o fluxo segue sozinho sem clique)."
                            : dicaRefino)
                        }
                        disabled={!podeEscreverV2 || escrevendo || escritaPausada || st.situacao === "correcao_automatica"}
                        onClick={escreverAgora}
                      >
                        {escrevendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />}
                        {st.situacao === "aguardando_correcao"
                          ? "Tentar agora"
                          : st.situacao === "correcao_automatica"
                            ? "Corrigindo…"
                            : st.situacao === "bloqueado_qualidade" || st.situacao === "circuit_breaker"
                              ? bloqueioSpec
                                ? `Revalidar spec do capítulo ${st.capitulo_bloqueado ?? ""}`.trim()
                                : `Corrigir capítulo ${st.capitulo_bloqueado ?? ""}`.trim()
                              : rotulo}
                      </Button>
                      {st.engine_info?.modelo ? (
                        <span className="text-xs text-muted-foreground">motor: {st.engine_info.engine} · {st.engine_info.modelo}</span>
                      ) : null}
                      {st.correcao_info?.tentativa ? (
                        <span className="text-xs text-muted-foreground">
                          correção automática: tentativa {st.correcao_info.tentativa}
                          {st.correcao_info.max_tentativas ? `/${st.correcao_info.max_tentativas}` : ""} · degrau {st.correcao_info.degrau ?? "?"}
                        </span>
                      ) : null}
                    </div>
                    {/* O contrato do resolvedor, renderizado: próxima ação e
                        botões deixam de ser campos que só o teste lia. Só entram
                        as ações com handler NESTA tela — controle sem handler
                        seria botão que o autor clica e nada acontece. */}
                    <EstadoOperacional
                      estado={stInterface}
                      autorizacao={autorizacao ?? undefined}
                      prontidao={prontidao ?? undefined}
                      acoes={{
                        ver_diagnostico: () => setTab("engine"),
                        ver_edicao: () => setTab("edicoes"),
                        abrir_configuracoes: () => nav("/configuracoes"),
                        // Quatro rótulos, uma ação: enfileirar a escrita. O que
                        // muda entre eles é o momento, não o efeito.
                        iniciar_escrita: escreverAgora,
                        tentar_agora: escreverAgora,
                        corrigir: escreverAgora,
                        continuar: escreverAgora,
                      }}
                    />
                    {st.situacao === "circuit_breaker" && (
                      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                        <p className="font-medium">
                          {bloqueioSpec
                            ? `O capítulo ${st.capitulo_bloqueado ?? "seguinte"} ainda não foi escrito: o bloqueio está no planejamento.`
                            : `O capítulo ${st.capitulo_bloqueado ?? "bloqueado"} precisa de decisão editorial assistida.`}
                        </p>
                        <p className="mt-1 text-muted-foreground">
                          {bloqueioSpec
                            ? `${sincronizados} capítulos aprovados e sincronizados permanecem intactos. Revalidar executa novamente o detector atual sobre a spec e só então retoma a escrita.`
                            : "A retomada preserva os capítulos aprovados e trabalha apenas no alvo indicado pelo diagnóstico."}
                        </p>
                        {!!p.correcao?.historico?.length && (
                          <details className="mt-2">
                            <summary className="cursor-pointer font-medium">Tentativas já realizadas</summary>
                            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
                              {p.correcao.historico.map((h: any) => (
                                <li key={`${h.tentativa}-${h.degrau}`}>Tentativa {h.tentativa}: {String(h.estrategia).replace(/_/g, " ")} — {h.resultado}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </div>
                    )}
                    {/* Erro cru do runner NUNCA é mensagem principal (S8): vai para diagnóstico. */}
                    {st.diagnostico_tecnico ? (
                      <details className="text-xs text-muted-foreground">
                        <summary className="cursor-pointer select-none">Ver diagnóstico técnico</summary>
                        <p className="mt-1 whitespace-pre-wrap break-words font-mono text-[11px]">{st.diagnostico_tecnico}</p>
                      </details>
                    ) : null}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-2.5">
                      <div className="space-y-0.5 pr-3">
                        <p className="flex items-center gap-2 text-xs font-medium">
                          Produção deste projeto
                          {(proj.briefing as any)?.producao_pausada === true ? (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">pausada</span>
                          ) : Number((proj.briefing as any)?.prioridade ?? 0) > 0 ? (
                            <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[11px] font-medium text-primary">prioridade {Number((proj.briefing as any)?.prioridade)}</span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-muted-foreground">Pause este livro sem parar os outros, ou mande furar a fila.</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" className="h-7 text-xs" disabled={(proj.briefing as any)?.producao_pausada === true} onClick={produzirAgora}>
                          <ArrowUp className="h-3.5 w-3.5" /> Produzir agora
                        </Button>
                        <Switch checked={(proj.briefing as any)?.producao_pausada !== true} onCheckedChange={(on) => atualizarBriefing({ producao_pausada: !on })} aria-label="Produção deste projeto" />
                      </div>
                    </div>
                    {proj.engine_mode !== "v2" && (
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed p-2.5">
                        <div className="space-y-0.5 pr-3">
                          <p className="text-xs font-medium">
                            Time por capítulo {semRevisao ? "(desligado)" : "— escritor → revisor → editor"}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {semRevisao
                              ? "Mais barato (só escritor). O revisor/editor por capítulo está desligado para este livro."
                              : "Padrão: cada capítulo é revisado e editado antes de ser aceito (corta muleta/maneirismo, checa continuidade e voz). Mais caro no Max — desligue para baratear."}
                          </p>
                        </div>
                        <Switch checked={!semRevisao} onCheckedChange={(on) => alternarRevisaoCap(!on)} aria-label="Time por capítulo" />
                      </div>
                    )}
                    {completo && (
                      <p className="text-xs">
                        <span className="text-muted-foreground">Meta {meta}</span>
                        {stale
                          ? <span className="text-amber-700 dark:text-amber-400"> · reavalie para comparar com a meta (avaliação desatualizada após mudanças).</span>
                          : notaOficial != null
                            ? <span className="text-muted-foreground"> · avaliação atual {notaOficial}{faltam != null && faltam > 0 ? ` · faltam ${faltam}` : " · meta atingida"}</span>
                            : <span className="text-muted-foreground"> · avalie o livro para medir a distância até a meta.</span>}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {proj.engine_mode === "v2"
                        ? "Roda a Engine V2: ficha de cena → escritor → revisor → auditor por capítulo, com gates, estado canônico auditável e retomada — capítulo aprovado nunca é reescrito sem decisão sua."
                        : feitos > 0
                          ? "Continua de onde parou: lê os capítulos já escritos no disco e segue do próximo — não descarta nem reescreve o que já existe. Roda o Opus capítulo a capítulo até a meta de nota."
                          : "Roda o livro_runner.py (Opus) capítulo a capítulo até a meta de nota, com verdade do disco."}
                    </p>
                  </div>
                );
              })()}

              <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <div className="space-y-0.5 pr-4">
                  <p className="text-sm font-medium">Pausar a escrita</p>
                  <p className="text-xs text-muted-foreground">
                    Para a geração de capítulos (Opus) e economiza tokens. O capítulo em
                    andamento termina antes de parar; entrevistas, capas e traduções
                    continuam normalmente. Vale para todos os livros.
                  </p>
                </div>
                <Switch
                  checked={escritaPausada}
                  onCheckedChange={alternarPausaEscrita}
                  aria-label="Pausar a escrita dos livros"
                />
              </div>

              {origem && (chapters[origem.id] ?? 0) > 0 && (
                <>
                  {painelAvaliacao(origem)}
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed p-3">
                    <div>
                      <p className="text-sm font-medium">Versões em outros idiomas</p>
                      <p className="text-xs text-muted-foreground">
                        Traduza o livro pronto para en-US, en-GB, es-ES e outros (skill traducao-editorial).
                      </p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => setTab("edicoes")}>
                      <Languages className="h-4 w-4" /> Traduzir
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* EDIÇÕES / TRADUÇÃO */}
        <TabsContent value="edicoes">
          <Card>
            <CardHeader><CardTitle className="text-xl">Edições por idioma</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <p className="text-sm font-medium">Traduzir para:</p>
                <div className="flex flex-wrap gap-2">
                  {IDIOMAS.filter((i) => i !== proj.idioma_origem).map((i) => {
                    const on = idiomasSel.includes(i);
                    return (
                      <button key={i} type="button"
                        onClick={() => setIdiomasSel((s) => on ? s.filter((x) => x !== i) : [...s, i])}
                        className={`rounded-full border px-3 py-1 text-xs ${on ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"}`}>
                        {i}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-3 pt-1">
                  <Button size="sm" disabled={!idiomasSel.length} onClick={() => enfileira("traduzir", { idiomas: idiomasSel })}>
                    <Languages className="h-4 w-4" /> Traduzir ({idiomasSel.length})
                  </Button>
                  <JobStatus job={jobMaisRecente(jobs, "traduzir")} />
                </div>
              </div>
              <ul className="divide-y">
                {editions.map((e) => (
                  <li key={e.id} className="space-y-3 py-3">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-medium">{e.idioma} {e.is_origem && <span className="text-muted-foreground">(origem)</span>}</span>
                      <span className="text-muted-foreground">{chapters[e.id] ?? 0} caps{e.nota_review != null ? ` · nota ${e.nota_review}` : ""}</span>
                      <Badge variant="outline">{e.status}</Badge>
                    </div>
                    {painelAvaliacao(e)}
                  </li>
                ))}
                {!editions.length && <li className="py-4 text-center text-muted-foreground">Nenhuma edição ainda.</li>}
              </ul>
            </CardContent>
          </Card>
        </TabsContent>

        {/* CAPAS */}
        <TabsContent value="capas">
          {!editions.length ? (
            <p className="text-muted-foreground">Crie a edição primeiro (escreva o livro).</p>
          ) : (
            <div className="space-y-6">
              {/* 1) Briefing -> 5 opções de arte (sem texto) */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-xl">Direção de arte</CardTitle>
                  <CardDescription>
                    A IA gera <strong>5 opções</strong> de arte (sem texto). Você escolhe 1, e o sistema
                    compõe a capa final de cada idioma com a <strong>mesma arte</strong>, layout padronizado e a
                    <strong> logo Maremonti</strong> — só o texto traduz.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                    <div className="space-y-2">
                      <Label htmlFor="brief">Briefing visual</Label>
                      <Textarea id="brief" rows={4} value={capaBrief} onChange={(ev) => setCapaBrief(ev.target.value)}
                        placeholder="Atmosfera, imagem central, paleta, referências, o que evitar. Ex.: farol solitário ao entardecer, azul-petróleo e âmbar, mistério; sem pessoas." />
                    </div>
                    <div className="space-y-2 sm:w-56">
                      <Label htmlFor="sub">Subtítulo (origem)</Label>
                      <Input id="sub" value={capaSub} onChange={(ev) => setCapaSub(ev.target.value)} placeholder="Opcional" />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button onClick={gerar5Opcoes}>
                      <Sparkles className="h-4 w-4" />
                      {opcoes.length ? "Regerar 5 opções" : "Gerar 5 opções"}
                    </Button>
                    <JobStatus job={jobMaisRecente(jobs, "gerar_capas_opcoes")} />
                  </div>
                  {(() => {
                    const prov = (jobMaisRecente(jobs, "gerar_capas_opcoes")?.progresso as any)?.provedor;
                    return (
                      <p className="text-xs text-muted-foreground">
                        {prov ? `Provedor de imagem: ${prov}. ` : ""}
                        FLUX é grátis com um token (Hugging Face / Cloudflare / Together) no worker/.env; sem token, usa o
                        fallback Pollinations (qualidade menor). {!workerOnline && "Worker offline: o job aguarda na fila até ligar a produção."}
                      </p>
                    );
                  })()}
                </CardContent>
              </Card>

              {/* 2) Galeria das 5 opções -> escolher -> aprovar (compõe multilíngue) */}
              {opcoes.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-xl">Escolha a arte ({opcoes.length})</CardTitle>
                    <CardDescription>Clique numa arte para selecionar; depois aprove para compor as capas finais (com logo).</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                      {opcoes.map((o) => (
                        <button key={o.id} type="button" onClick={() => setOpcaoSel(o.path)}
                          className={cn("group relative overflow-hidden rounded-lg border-2 bg-muted transition", opcaoSel === o.path ? "border-primary ring-2 ring-primary/30" : "border-transparent hover:border-foreground/20")}
                          title="Selecionar esta arte">
                          {o.url ? (
                            <img src={o.url} alt="Opção de arte" loading="lazy" className="aspect-[2/3] w-full object-cover" />
                          ) : (
                            <div className="flex aspect-[2/3] w-full items-center justify-center text-muted-foreground"><Image className="h-6 w-6" /></div>
                          )}
                          {opcaoSel === o.path && (
                            <span className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-primary text-primary-foreground"><Check className="h-4 w-4" /></span>
                          )}
                        </button>
                      ))}
                    </div>
                    <div className="space-y-2">
                      <Label>Idiomas a compor</Label>
                      <div className="flex flex-wrap gap-2">
                        {editions.map((e) => {
                          const on = capaIdiomas.includes(e.idioma);
                          return (
                            <button key={e.id} type="button"
                              onClick={() => setCapaIdiomas((s) => (on ? s.filter((x) => x !== e.idioma) : [...s, e.idioma]))}
                              className={cn("rounded-full border px-3 py-1 text-xs transition-colors", on ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent")}>
                              {e.idioma}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <Button onClick={aprovarArte} disabled={!opcaoSel}>
                        <Check className="h-4 w-4" /> Aprovar arte e compor capas
                      </Button>
                      <JobStatus job={jobMaisRecente(jobs, "compor_capas")} />
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Galeria padronizada */}
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
                {editions.map((e) => {
                  const url = capaUrls[e.id] ?? capaDe(e.id)?.url_publica ?? null;
                  return (
                    <div key={e.id} className="space-y-2">
                      {url ? (
                        <button
                          type="button"
                          onClick={() => window.open(url, "_blank")}
                          className="group relative block w-full overflow-hidden rounded-md border bg-muted shadow-sm"
                          title="Abrir em tamanho real"
                        >
                          <img src={url} alt={`Capa ${e.idioma}`} className="aspect-[5/8] w-full object-contain" />
                          <span className="absolute right-2 top-2 rounded bg-background/80 p-1 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
                            <Maximize2 className="h-4 w-4" />
                          </span>
                        </button>
                      ) : (
                        <div className="flex aspect-[5/8] w-full items-center justify-center rounded-md border border-dashed text-muted-foreground">
                          <Image className="h-6 w-6" />
                        </div>
                      )}
                      <p className="text-center text-xs font-medium text-muted-foreground">{e.idioma}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </TabsContent>

        {/* EPUBS */}
        <TabsContent value="epubs">
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">EPUBs por idioma</CardTitle>
              <CardDescription>
                Cada EPUB sai com a <strong>capa aprovada</strong> do idioma. Versões ficam
                guardadas — escolha no menu e baixe.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!editions.length ? (
                <p className="py-4 text-center text-muted-foreground">Nenhuma edição.</p>
              ) : (
                <ul className="divide-y">
                  {editions.map((e) => {
                    const versoes = epubVersoes(e.id);
                    const ultima = versoes[versoes.length - 1];
                    const selId = selEpub[e.id] ?? ultima?.art.id;
                    const sel = versoes.find((v) => v.art.id === selId) ?? ultima;
                    const job = jobMaisRecente(jobs, "gerar_epub", e.id);
                    const gerando = job?.status === "queued" || job?.status === "running";
                    const temCapa = !!capaDe(e.id);
                    return (
                      <li key={e.id} className="flex flex-wrap items-center gap-3 py-3">
                        <span className="w-16 font-medium">{e.idioma}</span>

                        {versoes.length > 0 ? (
                          <>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="sm" className="min-w-[150px] justify-between">
                                  EPUB v{sel?.versao} · {e.idioma}
                                  <ChevronDown className="h-4 w-4 opacity-60" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="start">
                                {[...versoes].reverse().map((v) => (
                                  <DropdownMenuItem
                                    key={v.art.id}
                                    onClick={() => setSelEpub((s) => ({ ...s, [e.id]: v.art.id }))}
                                  >
                                    <span className="flex-1">EPUB v{v.versao} · {e.idioma}</span>
                                    {v.art.meta?.validado === false && (
                                      <span className="text-[10px] text-amber-600">sem validar</span>
                                    )}
                                    {v.art.created_at && (
                                      <span className="ml-2 text-[10px] text-muted-foreground">
                                        {new Date(v.art.created_at).toLocaleDateString()}
                                      </span>
                                    )}
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>
                            <Button size="sm" disabled={!sel} onClick={() => sel && baixar(sel.art, "epubs")}>
                              <Download className="h-4 w-4" /> Baixar
                            </Button>
                            <span className="text-xs text-muted-foreground">
                              {versoes.length} {versoes.length === 1 ? "versão" : "versões"}
                            </span>
                          </>
                        ) : (
                          <span className="text-sm text-muted-foreground">Nenhum EPUB ainda.</span>
                        )}

                        <div className="ml-auto flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={gerando || !temCapa}
                            title={temCapa ? "Gerar nova versão (com a capa aprovada)" : "Gere a capa deste idioma primeiro"}
                            onClick={() => enfileira("gerar_epub", {}, e.id)}
                          >
                            {gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                            Gerar nova versão
                          </Button>
                        </div>
                        {!temCapa && (
                          <p className="w-full text-xs text-amber-600">
                            ⚠ Gere a capa de {e.idioma} na aba Capas — o EPUB exige a capa aprovada.
                          </p>
                        )}
                        <div className="w-full"><JobStatus job={job} /></div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* PUBLICAÇÃO */}
        <TabsContent value="publicacao">
          <div className="space-y-4">
            {editions.map((e) => {
              const pk = pkgDe(e.id);
              return (
                <Card key={e.id}>
                  <CardHeader className="flex flex-row items-center justify-between">
                    <CardTitle className="text-base">{e.idioma}</CardTitle>
                    <Button size="sm" variant="outline" onClick={() => enfileira("gerar_pacote", {}, e.id)}>Gerar pacote</Button>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <JobStatus job={jobMaisRecente(jobs, "gerar_pacote", e.id)} />
                    {pk ? (
                      <div className="space-y-2">
                        <CopyRow label="Sinopse" value={pk.sinopse ?? ""} />
                        <CopyRow label="Subtítulo" value={pk.subtitulo ?? ""} />
                        <CopyRow label="Keywords (7)" value={(pk.keywords ?? []).join(", ")} />
                        <CopyRow label="Categorias (3)" value={(pk.categorias ?? []).join(" | ")} />
                        {pk.preco_sugerido != null && <p className="text-muted-foreground">Preço sugerido: {pk.preco_sugerido}</p>}
                      </div>
                    ) : (
                      <p className="text-muted-foreground">Pacote ainda não gerado.</p>
                    )}
                  </CardContent>
                </Card>
              );
            })}
            {!editions.length && <p className="text-muted-foreground">Crie a edição primeiro.</p>}
          </div>
        </TabsContent>

        <TabsContent value="editorial">
          <Card>
            <CardHeader>
              <CardTitle>Observações editoriais</CardTitle>
              <CardDescription>
                Avisos por capítulo da camada editorial (POV, cadência, cross-capítulo, continuidade).
                Rode <code>worker/scripts/relatorio-editorial.ts</code> para atualizar.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {(() => {
                const je = jobs.find((j) => (j.tipo as string) === "qualidade_editorial");
                const blockers: any[] = ((je?.payload as any)?.commercial_blockers ?? []).filter((b: any) => b?.issues?.length);
                if (!blockers.length)
                  return <p className="text-sm text-muted-foreground">Sem observações editoriais ainda — rode o relatório para popular.</p>;
                return (
                  <div className="space-y-3">
                    {blockers.slice().sort((a, b) => a.chapter - b.chapter).map((b) => (
                      <div key={b.chapter} className="rounded-md border p-3">
                        <div className="flex items-center gap-2">
                          <Badge variant="destructive">cap {b.chapter}</Badge>
                          <span className="text-sm font-medium">{b.issues.length} observação(ões)</span>
                        </div>
                        <ul className="mt-2 list-disc pl-5 text-sm text-muted-foreground">
                          {b.issues.map((i: string, k: number) => <li key={k}>{i}</li>)}
                        </ul>
                        {b.rewrite_instructions?.length ? (
                          <p className="mt-2 text-xs"><span className="font-medium">Correção sugerida: </span>{b.rewrite_instructions.join(" · ")}</p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ENGINE V2 */}
        <TabsContent value="engine">
          <EngineV2Panel projectId={proj.id} />
        </TabsContent>
      </Tabs>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar projeto</DialogTitle>
            <DialogDescription>Corrija título, autor, série e parâmetros. Salvar não regera a fundação.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label>Título</Label>
              <Input value={ed.titulo ?? ""} onChange={(e) => setEd((s) => ({ ...s, titulo: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>Autor</Label>
              <Input value={ed.autor ?? ""} onChange={(e) => setEd((s) => ({ ...s, autor: e.target.value }))} />
            </div>
            {/* Campos sem leitor na V2 ficam fora da tela em projetos V2 (família/faixa vêm do contrato da skill). */}
            {proj.engine_mode !== "v2" && (
              <div className="space-y-2">
                <Label>Gênero</Label>
                <Input value={ed.genero ?? ""} onChange={(e) => setEd((s) => ({ ...s, genero: e.target.value }))} />
              </div>
            )}
            <div className="space-y-2">
              <Label>Série (vazio = livro único)</Label>
              <Input value={ed.serie ?? ""} onChange={(e) => setEd((s) => ({ ...s, serie: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>Volume</Label>
              <Input type="number" value={ed.volume ?? ""} onChange={(e) => setEd((s) => ({ ...s, volume: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>Idioma de origem</Label>
              <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={ed.idioma_origem ?? "pt-BR"} onChange={(e) => setEd((s) => ({ ...s, idioma_origem: e.target.value }))}>
                {IDIOMAS.map((i) => <option key={i} value={i}>{i}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Skill de escrita</Label>
              <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={ed.skill_escrita ?? ""} onChange={(e) => setEd((s) => ({ ...s, skill_escrita: e.target.value }))}>
                {["", "skill-dan-brown", "hoover-mcfadden", "skill-jk-rowling", "vesper-escritor-de-capitulos", "skill-romantasy"].map((v) => (
                  <option key={v} value={v}>{v || "Nenhuma"}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label>Capítulos</Label>
              <Input type="number" value={ed.total_capitulos ?? ""} onChange={(e) => setEd((s) => ({ ...s, total_capitulos: e.target.value }))} />
            </div>
            {proj.engine_mode !== "v2" && (
              <div className="space-y-2">
                <Label>Páginas-alvo</Label>
                <Input type="number" value={ed.paginas_alvo ?? ""} onChange={(e) => setEd((s) => ({ ...s, paginas_alvo: e.target.value }))} />
              </div>
            )}
            {proj.engine_mode !== "v2" && (
              <div className="space-y-2">
                <Label>Piso de palavras/cap.</Label>
                <Input type="number" value={ed.piso_palavras ?? ""} onChange={(e) => setEd((s) => ({ ...s, piso_palavras: e.target.value }))} />
              </div>
            )}
            <div className="space-y-2">
              <Label>Meta de nota</Label>
              <Input type="number" step="0.1" value={ed.meta_nota ?? ""} onChange={(e) => setEd((s) => ({ ...s, meta_nota: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditOpen(false)}>Cancelar</Button>
            <Button onClick={salvarEdicao} disabled={salvandoEdit}>
              {salvandoEdit ? <Loader2 className="h-4 w-4 animate-spin" /> : <Pencil className="h-4 w-4" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDel} onOpenChange={(o) => !o && setConfirmDel(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir “{proj.titulo}”?</DialogTitle>
            <DialogDescription>
              Isto apaga em definitivo o projeto, todas as edições/idiomas, capítulos,
              capas, EPUBs, pacotes e arquivos no Storage. Não dá para desfazer.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDel(false)}>Cancelar</Button>
            <Button variant="destructive" disabled={excluindo} onClick={excluir}>
              {excluindo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Excluir definitivamente
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={volDialogOpen} onOpenChange={setVolDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Criar volumes da saga “{proj.serie}”</DialogTitle>
            <DialogDescription>
              Vamos criar {faltamVolumes} novo(s) projeto(s) — os volumes que faltam da série (de {serieTotal}) — sem alterar este volume {proj.volume}. Volumes já existentes são pulados.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div>
              <p className="font-medium">O que é herdado deste volume</p>
              <p className="text-muted-foreground">Mundo, elenco e voz (Bíblia, Mapa de Personagens, perfil de voz).</p>
            </div>
            <div>
              <p className="font-medium">O que é gerado novo</p>
              <p className="text-muted-foreground">A estrutura própria de cada volume, avançando os arcos da história.</p>
            </div>
            <div>
              <p className="font-medium">O que NÃO acontece</p>
              <p className="text-muted-foreground">
                Os capítulos dos novos volumes não são escritos automaticamente — cada volume é escrito depois, individualmente.
              </p>
            </div>
            {!fundacaoPronta && (
              <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                Atenção: a fundação deste volume precisa estar pronta. Se ainda não estiver, gere a fundação
                antes — o worker valida isso e pode falhar.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setVolDialogOpen(false)}>Cancelar</Button>
            <Button onClick={() => { enfileira("criar_volumes", {}); setVolDialogOpen(false); }}>
              <Sparkles className="h-4 w-4" /> Criar volumes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={relOpen} onOpenChange={setRelOpen}>
        <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center justify-between gap-3 pr-6">
              <DialogTitle>{relTitulo}</DialogTitle>
              {!relCarregando && relTxt && (
                <Button variant="ghost" size="sm" className="h-7 shrink-0 text-xs" onClick={() => setRelRaw((v) => !v)}>
                  {relRaw ? "Ver leitura" : "Ver original (.md)"}
                </Button>
              )}
            </div>
            <DialogDescription>Avaliação editorial independente (book-bestseller-review).</DialogDescription>
          </DialogHeader>
          {relCarregando ? (
            <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : relRaw ? (
            <pre className="whitespace-pre-wrap break-words rounded border bg-muted/30 p-3 text-xs leading-relaxed">{relTxt}</pre>
          ) : (
            <ReviewReport md={relTxt} />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={melhOpen} onOpenChange={setMelhOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pedir melhorias {melhEd ? `· ${melhEd.idioma}` : ""}</DialogTitle>
            <DialogDescription>
              A IA reescreve <strong>só os pontos fracos</strong> apontados no último relatório de avaliação,
              preservando o resto. Use o campo abaixo para priorizar focos específicos (opcional).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="melh">Instruções de foco (opcional)</Label>
            <Textarea
              id="melh"
              rows={4}
              value={melhTxt}
              onChange={(e) => setMelhTxt(e.target.value)}
              placeholder="Ex.: deixe o clímax do capítulo 18 mais tenso; aprofunde a motivação do antagonista; corte exposição no início."
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setMelhOpen(false)}>Cancelar</Button>
            <Button onClick={enviarMelhorias} disabled={enviandoMelh}>
              {enviandoMelh ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              Pedir melhorias
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded border bg-muted/30 p-2">
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="truncate">{value || "—"}</p>
      </div>
      <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" disabled={!value}
        onClick={() => { navigator.clipboard.writeText(value); toast.success("Copiado."); }}>
        <Copy className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
