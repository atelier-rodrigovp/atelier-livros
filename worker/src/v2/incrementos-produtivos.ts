/** Caller unico dos incrementos: o roteador produtivo injeta apenas os comandos habilitados. */
import type { GrafoTemporal } from "./grafo-temporal.js";
import type { OcorrenciaInconsistencia } from "./inconsistencias.js";
import type { EntradaOperacaoCirurgica } from "./operacoes-cirurgicas.js";
import type { EntradaPairwise } from "./pairwise.js";
import type { OpcoesFactCheckExterno } from "./factcheck-externo.js";
import type { PersistenciaV2 } from "./persistencia.js";
import {
  executarFactCheckExternoOptIn,
  executarOperacaoPersistivel,
  executarPairwisePersistivel,
  persistirGrafoTemporal,
  persistirInconsistencias,
} from "./incrementos-integracao.js";

export interface LoteIncrementosProdutivos {
  grafo?: GrafoTemporal;
  inconsistencias?: OcorrenciaInconsistencia[];
  operacao?: { scopeId: string; version: number; entrada: EntradaOperacaoCirurgica };
  pairwise?: { scopeId: string; version: number; entrada: EntradaPairwise };
  factcheck?: { habilitado: boolean; scopeId: string; version: number; texto: string; opcoes?: OpcoesFactCheckExterno };
}

/**
 * Nenhum recurso roda por simples presenca no codigo. Cada chave do lote e um
 * opt-in explicito do job; ausente significa nenhum efeito externo/persistente.
 */
export async function executarIncrementosProdutivos(opts: {
  persistencia: PersistenciaV2;
  projectId: string;
  lote: LoteIncrementosProdutivos;
}): Promise<Record<string, unknown>> {
  const saida: Record<string, unknown> = {};
  if (opts.lote.grafo) saida.fatos = await persistirGrafoTemporal(opts.persistencia, opts.projectId, opts.lote.grafo);
  if (opts.lote.inconsistencias) saida.inconsistencias = await persistirInconsistencias(opts.persistencia, opts.projectId, opts.lote.inconsistencias);
  if (opts.lote.operacao) saida.operacao = await executarOperacaoPersistivel({ persistencia: opts.persistencia, projectId: opts.projectId, ...opts.lote.operacao });
  if (opts.lote.pairwise) saida.pairwise = await executarPairwisePersistivel({ persistencia: opts.persistencia, projectId: opts.projectId, ...opts.lote.pairwise });
  if (opts.lote.factcheck) saida.factcheck = await executarFactCheckExternoOptIn({ persistencia: opts.persistencia, projectId: opts.projectId, ...opts.lote.factcheck });
  return saida;
}
