import { BookOpen, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ProntidaoNaTela } from "@/lib/prontidaoPublicada";
import type { IdAcao, OperationalState } from "@/lib/resolveOperationalState";

type BadgeVariant = "default" | "secondary" | "destructive" | "outline" | "success" | "warning";

export type ProjetoOverviewActions = Partial<Record<IdAcao, () => void>>;

interface ProjetoOverviewProps {
  estado: OperationalState;
  status: { label: string; variant: BadgeVariant; pulse: boolean };
  prontidao: ProntidaoNaTela | null;
  producao: string;
  autorizacao: string;
  releaseCertificado: boolean;
  podeLer: boolean;
  acoes: ProjetoOverviewActions;
  onLer: () => void;
  onEditar: () => void;
  onExcluir: () => void;
}

const ACOES_PARA_ESCRITA = new Set<IdAcao>([
  "iniciar_escrita",
  "tentar_agora",
  "corrigir",
  "continuar",
]);

export function ProjetoOverview({
  estado,
  status,
  prontidao,
  producao,
  autorizacao,
  releaseCertificado,
  podeLer,
  acoes,
  onLer,
  onEditar,
  onExcluir,
}: ProjetoOverviewProps) {
  const acao = estado.proxima_acao
    ? estado.botoes.find((botao) => botao.habilitado && acoes[botao.id])
    : undefined;
  const executarAcao = acao ? acoes[acao.id] : undefined;
  const rotuloAcao = acao && ACOES_PARA_ESCRITA.has(acao.id) ? "Ir para Escrita" : acao?.label;
  const temEvidenciaTecnica = Boolean(
    prontidao?.indisponivel || prontidao?.bloqueios.length || estado.diagnostico_tecnico
  );

  return (
    <section className="border-y" aria-labelledby="estado-projeto-title">
      <div className="grid gap-6 py-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <div>
            <h2 id="estado-projeto-title" className="text-xs font-medium text-muted-foreground">Estado atual</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge variant={status.variant}>
                {status.pulse && <span className="mr-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
                {status.label}
              </Badge>
              <span className="text-sm text-muted-foreground">{estado.mensagem_humana}</span>
            </div>
          </div>
          <div className="border-t pt-4">
            <p className="text-xs font-medium text-muted-foreground">Próxima ação</p>
            <p className="mt-1 text-base font-medium">{estado.blocker_humano ?? estado.proxima_acao ?? "Nenhuma ação necessária agora"}</p>
            {acao && executarAcao && rotuloAcao && (
              <Button size="sm" className="mt-3" onClick={executarAcao}>{rotuloAcao}</Button>
            )}
          </div>
        </div>

        <div>
          <p className="text-xs font-medium text-muted-foreground">Evidências de operação</p>
          <dl className="mt-2 grid grid-cols-2 border text-sm">
            <div className="border-b border-r p-3">
              <dt className="text-xs text-muted-foreground">Prontidão local</dt>
              <dd className="mt-1 break-words font-medium">{prontidao?.local ?? "DESCONHECIDO"}</dd>
            </div>
            <div className="border-b p-3">
              <dt className="text-xs text-muted-foreground">Produção</dt>
              <dd className="mt-1 font-medium">{producao}</dd>
            </div>
            <div className="border-r p-3">
              <dt className="text-xs text-muted-foreground">Autorização</dt>
              <dd className="mt-1 font-medium">{autorizacao}</dd>
            </div>
            <div className="p-3">
              <dt className="text-xs text-muted-foreground">Release</dt>
              <dd className="mt-1 font-medium">{releaseCertificado ? "Certificado" : "Não certificado"}</dd>
            </div>
          </dl>
          {temEvidenciaTecnica && (
            <details className="mt-3 text-xs text-muted-foreground">
              <summary className="cursor-pointer font-medium text-foreground">Ver evidências técnicas</summary>
              <div className="mt-2 space-y-2 border-t pt-2">
                {prontidao?.indisponivel && <p>{prontidao.indisponivel}</p>}
                {!!prontidao?.bloqueios.length && (
                  <ul className="list-disc space-y-1 pl-5">
                    {prontidao.bloqueios.map((bloqueio) => <li key={bloqueio}>{bloqueio}</li>)}
                  </ul>
                )}
                {estado.diagnostico_tecnico && <p className="whitespace-pre-wrap break-words font-mono text-xs">{estado.diagnostico_tecnico}</p>}
              </div>
            </details>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 border-t py-3">
        <p className="text-xs text-muted-foreground">Controles da obra</p>
        <div className="flex items-center gap-2">
          {podeLer && <Button variant="outline" size="sm" onClick={onLer}><BookOpen className="h-4 w-4" /> Ler</Button>}
          <Button variant="outline" size="sm" onClick={onEditar}><Pencil className="h-4 w-4" /> Editar</Button>
          <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" aria-label="Excluir projeto" onClick={onExcluir}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </section>
  );
}
