import { useState } from "react";
import { AlertTriangle, Check, GitBranch, Loader2, X } from "lucide-react";
import type { ArtefatoLiterarioV2, FatoTemporalV2, InconsistenciaV2 } from "@/lib/engineV2";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type GrupoId = "persona" | "diferenciacao" | "operacoes" | "pairwise" | "factcheck" | "ritmo" | "cortes" | "outros";

const GRUPOS: { id: GrupoId; titulo: string; vazio: string }[] = [
  { id: "persona", titulo: "Persona narrativa", vazio: "Nenhuma versão de persona foi registrada." },
  { id: "diferenciacao", titulo: "Mapa de diferenciação", vazio: "Nenhum mapa de diferenciação foi registrado." },
  { id: "operacoes", titulo: "Operações cirúrgicas", vazio: "Nenhuma operação literária foi registrada." },
  { id: "pairwise", titulo: "Comparações pairwise", vazio: "Nenhuma comparação A/B foi registrada." },
  { id: "factcheck", titulo: "Fact-check externo", vazio: "Nenhuma verificação factual externa foi registrada." },
  { id: "ritmo", titulo: "Ritmo da prosa", vazio: "Nenhum diagnóstico de ritmo foi registrado." },
  { id: "cortes", titulo: "Candidatos a corte", vazio: "Nenhum candidato a corte foi registrado." },
];

function normalizar(valor: string): string {
  return valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_");
}

function grupoArtefatoLiterario(kind: string): GrupoId {
  const k = normalizar(kind);
  if (k.includes("persona")) return "persona";
  if (k.includes("diferenc") || k.includes("mapa")) return "diferenciacao";
  if (k.includes("pairwise") || k.includes("comparacao")) return "pairwise";
  if (k.includes("factcheck") || k.includes("fact_check") || k.includes("factual")) return "factcheck";
  if (k.includes("ritmo") || k.includes("cadencia")) return "ritmo";
  if (k.includes("corte") || k.includes("delecao")) return "cortes";
  if (k.includes("operacao") || k.includes("cirurg")) return "operacoes";
  return "outros";
}

const STATUS: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" | "success" | "warning" }> = {
  draft: { label: "rascunho", variant: "secondary" },
  pending_approval: { label: "aguarda aprovação", variant: "warning" },
  approved: { label: "aprovado pelo autor", variant: "success" },
  rejected: { label: "rejeitado", variant: "destructive" },
  superseded: { label: "substituído", variant: "outline" },
  opted_out: { label: "não adotado", variant: "outline" },
};

function textoValor(value: unknown): string {
  if (value == null) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try { return JSON.stringify(value); } catch { return "[conteúdo não serializável]"; }
}

function ResumoObjeto({ valor }: { valor: unknown }) {
  if (!valor || typeof valor !== "object") return <p className="break-words text-sm">{textoValor(valor)}</p>;
  const itens = Object.entries(valor as Record<string, unknown>).slice(0, 12);
  if (!itens.length) return <p className="text-sm text-muted-foreground">Conteúdo vazio.</p>;
  return (
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[minmax(8rem,0.35fr)_minmax(0,1fr)]">
      {itens.map(([chave, value]) => (
        <div key={chave} className="contents">
          <dt className="font-medium text-muted-foreground">{chave.replace(/_/g, " ")}</dt>
          <dd className="min-w-0 whitespace-pre-wrap break-words">{textoValor(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Proveniencia({ valor }: { valor: unknown }) {
  return (
    <details className="mt-3 rounded-md bg-muted/30 px-3 py-2 text-xs">
      <summary className="cursor-pointer font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        Proveniência registrada
      </summary>
      <p className="mt-2 whitespace-pre-wrap break-words text-muted-foreground">{textoValor(valor)}</p>
    </details>
  );
}

function ArtefatoItem({
  artefato,
  onAprovar,
  onDecidir,
}: {
  artefato: ArtefatoLiterarioV2;
  onAprovar?: (artefato: ArtefatoLiterarioV2) => Promise<void>;
  onDecidir?: (artefato: ArtefatoLiterarioV2, decisao: "rejeitar" | "opt_out", justificativa: string) => Promise<void>;
}) {
  const [salvando, setSalvando] = useState(false);
  const [justificativa, setJustificativa] = useState("");
  const decisivel = ["draft", "pending_approval"].includes(artefato.status);
  const aprovavel = /persona|diferenc|operacao|cirurg/i.test(normalizar(artefato.artifact_kind))
    && ["draft", "pending_approval"].includes(artefato.status)
    && !!onAprovar;
  const status = STATUS[artefato.status] ?? { label: artefato.status, variant: "outline" as const };

  async function aprovar() {
    if (!onAprovar) return;
    if (!window.confirm(`Aprovar exatamente o hash ${artefato.content_hash.slice(0, 12)} da versao ${artefato.version}?`)) return;
    setSalvando(true);
    try { await onAprovar(artefato); } finally { setSalvando(false); }
  }

  async function decidir(decisao: "rejeitar" | "opt_out") {
    if (!onDecidir || justificativa.trim().length < 20) return;
    if (!window.confirm(`${decisao === "opt_out" ? "Registrar opt-out" : "Rejeitar"} esta versao?`)) return;
    setSalvando(true);
    try { await onDecidir(artefato, decisao, justificativa); } finally { setSalvando(false); }
  }

  return (
    <article className="min-w-0 border-t py-4 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={status.variant}>{status.label}</Badge>
            <span className="text-xs text-muted-foreground">versão {artefato.version} · {artefato.scope_type}</span>
          </div>
          <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground" title={artefato.content_hash}>
            conteúdo {artefato.content_hash.slice(0, 12)}…
          </p>
        </div>
        {aprovavel && (
          <Button size="sm" onClick={aprovar} disabled={salvando} aria-label={`Aprovar versão ${artefato.version} vinculada ao hash atual`}>
            {salvando ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            Aprovar esta versão
          </Button>
        )}
      </div>
      {decisivel && onDecidir && (
        <div className="mt-3 space-y-2 rounded-md border p-3">
          <label className="block text-xs font-medium" htmlFor={`justificativa-${artefato.id}`}>Justificativa para rejeicao ou opt-out</label>
          <textarea id={`justificativa-${artefato.id}`} className="min-h-16 w-full rounded-md border bg-background p-2 text-sm"
            value={justificativa} onChange={(e) => setJustificativa(e.target.value)} minLength={20} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="destructive" disabled={salvando || justificativa.trim().length < 20} onClick={() => decidir("rejeitar")}><X className="h-3.5 w-3.5" /> Rejeitar</Button>
            {/persona|diferenc/i.test(normalizar(artefato.artifact_kind)) && <Button size="sm" variant="outline" disabled={salvando || justificativa.trim().length < 20} onClick={() => decidir("opt_out")}>Registrar opt-out</Button>}
          </div>
        </div>
      )}
      <div className="mt-3"><ResumoObjeto valor={artefato.content} /></div>
      <Proveniencia valor={artefato.provenance} />
    </article>
  );
}

export interface IncrementosLiterariosProps {
  artefatos: ArtefatoLiterarioV2[];
  fatos: FatoTemporalV2[];
  inconsistencias: InconsistenciaV2[];
  carregando?: boolean;
  migracaoPendente?: boolean;
  erro?: string | null;
  onTentarNovamente?: () => void;
  onAprovar?: (artefato: ArtefatoLiterarioV2) => Promise<void>;
  onDecidir?: (artefato: ArtefatoLiterarioV2, decisao: "rejeitar" | "opt_out", justificativa: string) => Promise<void>;
  onCriar?: (tipo: "mapa-diferenciacao" | "persona-resolvida", conteudo: Record<string, unknown>) => Promise<void>;
}

export function IncrementosLiterarios({
  artefatos,
  fatos,
  inconsistencias,
  carregando,
  migracaoPendente,
  erro,
  onTentarNovamente,
  onAprovar,
  onDecidir,
  onCriar,
}: IncrementosLiterariosProps) {
  const outros = artefatos.filter((a) => grupoArtefatoLiterario(a.artifact_kind) === "outros");
  const [tipoNovo, setTipoNovo] = useState<"mapa-diferenciacao" | "persona-resolvida">("mapa-diferenciacao");
  const [jsonNovo, setJsonNovo] = useState("{}");
  const [criando, setCriando] = useState(false);
  const [erroNovo, setErroNovo] = useState<string | null>(null);

  async function criarProposta() {
    if (!onCriar) return;
    setCriando(true);
    setErroNovo(null);
    try {
      const conteudo = JSON.parse(jsonNovo) as unknown;
      if (!conteudo || typeof conteudo !== "object" || Array.isArray(conteudo)) throw new Error("Conteudo precisa ser um objeto JSON.");
      await onCriar(tipoNovo, conteudo as Record<string, unknown>);
      setJsonNovo("{}");
    } catch (erro) { setErroNovo((erro as Error).message); } finally { setCriando(false); }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Incrementos literários</CardTitle>
        <CardDescription>
          Evidências produzidas pela engine. Diagnósticos e candidatos são consultivos; esta tela não os transforma em veredito.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {onCriar && (
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">Criar proposta de mapa ou persona</summary>
            <div className="mt-3 space-y-2">
              <select className="rounded-md border bg-background p-2 text-sm" value={tipoNovo} onChange={(e) => setTipoNovo(e.target.value as typeof tipoNovo)}>
                <option value="mapa-diferenciacao">Mapa de diferenciacao</option>
                <option value="persona-resolvida">Persona resolvida</option>
              </select>
              <textarea aria-label="Conteudo JSON da nova proposta" className="min-h-32 w-full rounded-md border bg-background p-2 font-mono text-xs" value={jsonNovo} onChange={(e) => setJsonNovo(e.target.value)} />
              {erroNovo && <p className="text-xs text-destructive" role="alert">{erroNovo}</p>}
              <Button size="sm" disabled={criando} onClick={() => void criarProposta()}>{criando && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Criar proposta</Button>
            </div>
          </details>
        )}
        {carregando && (
          <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground" role="status" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Carregando evidências literárias…
          </div>
        )}
        {migracaoPendente && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm" role="status">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
            <p>As tabelas de incrementos literários ainda não estão disponíveis. O restante da Engine V2 continua visível.</p>
          </div>
        )}
        {erro && (
          <div className="rounded-lg border border-destructive/40 p-3" role="alert">
            <p className="text-sm text-destructive">Não foi possível carregar os incrementos: {erro}</p>
            {onTentarNovamente && <Button className="mt-3" size="sm" variant="outline" onClick={onTentarNovamente}>Tentar novamente</Button>}
          </div>
        )}

        {!carregando && !migracaoPendente && !erro && (
          <>
            <div className="grid gap-6 lg:grid-cols-2">
              {GRUPOS.map((grupo) => {
                const itens = artefatos.filter((a) => grupoArtefatoLiterario(a.artifact_kind) === grupo.id);
                return (
                  <section key={grupo.id} aria-labelledby={`incremento-${grupo.id}`} className="min-w-0">
                    <h3 id={`incremento-${grupo.id}`} className="mb-3 text-base font-semibold">{grupo.titulo}</h3>
                    {itens.length ? (
                      <div>{itens.map((a) => <ArtefatoItem key={a.id} artefato={a} onAprovar={onAprovar} onDecidir={onDecidir} />)}</div>
                    ) : <p className="text-sm text-muted-foreground">{grupo.vazio}</p>}
                  </section>
                );
              })}
            </div>

            <section aria-labelledby="grafo-temporal" className="border-t pt-5">
              <div className="mb-3 flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <h3 id="grafo-temporal" className="text-base font-semibold">Grafo temporal</h3>
              </div>
              {!fatos.length ? <p className="text-sm text-muted-foreground">Nenhum fato temporal foi registrado.</p> : (
                <ul className="space-y-2">
                  {fatos.map((f) => (
                    <li key={f.id} className="rounded-md border p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="min-w-0 break-words font-medium">{f.entity_key} · {f.attribute}</p>
                        <Badge variant={f.invalidated_at ? "outline" : "secondary"}>{f.invalidated_at ? "invalidado" : "vigente"}</Badge>
                      </div>
                      <p className="mt-1 break-words">{textoValor(f.value)}</p>
                      <p className="mt-2 text-xs text-muted-foreground">cap. {f.valid_from_chapter}–{f.valid_until_chapter ?? "atual"} · confiança {(f.confidence * 100).toFixed(0)}%</p>
                      <Proveniencia valor={{ evidence: f.evidence, origin: f.origin, source_hash: f.source_hash }} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="inconsistencias-literarias" className="border-t pt-5">
              <h3 id="inconsistencias-literarias" className="mb-3 text-base font-semibold">Inconsistências</h3>
              {!inconsistencias.length ? <p className="text-sm text-muted-foreground">Nenhuma inconsistência foi registrada.</p> : (
                <ul className="space-y-2">
                  {inconsistencias.map((i) => (
                    <li key={i.id} className="rounded-md border p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={i.severity === "blocker" || i.severity === "maior" ? "destructive" : i.severity === "menor" ? "warning" : "outline"}>{i.severity}</Badge>
                        <span className="font-medium">{i.family} · {i.subtype}</span>
                        <span className="text-xs text-muted-foreground">cap. {i.chapters.join(", ") || "—"}</span>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap break-words">{i.explanation}</p>
                      <p className="mt-2 text-xs text-muted-foreground">Disposição: {i.disposition} · confiança {(i.confidence * 100).toFixed(0)}% · detector {i.detector}@{i.detector_version}</p>
                      <Proveniencia valor={{ prior: i.prior_evidence, posterior: i.later_evidence, source_hashes: i.source_hashes }} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {!!outros.length && (
              <details className="border-t pt-5">
                <summary className="cursor-pointer text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Outros artefatos ({outros.length})</summary>
                <div className="mt-3">{outros.map((a) => <ArtefatoItem key={a.id} artefato={a} />)}</div>
              </details>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
