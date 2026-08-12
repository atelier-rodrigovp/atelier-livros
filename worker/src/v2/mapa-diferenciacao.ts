// Engine V2 — diferenciação editorial anterior ao outline.
// Artefato factual e aprovado: concorrentes são contexto comparável, nunca
// fonte de texto para copiar. A fundação recebe somente decisões estruturadas.

import { hashJsonCanonico } from "./hash.js";

export const SCHEMA_MAPA_DIFERENCIACAO = "mapa-diferenciacao/v1" as const;

export interface FonteDiferenciacao {
  id: string;
  titulo: string;
  url?: string;
  consultada_em: string;
  proveniencia: string;
}

export interface Comparavel {
  id: string;
  titulo: string;
  autoria: string;
  fonte_ids: string[];
  /** Descrição analítica curta, nunca excerto da obra. */
  posicionamento: string;
}

export interface DiferencaVerificavel {
  afirmacao: string;
  fonte_ids: string[];
  criterio_verificacao: string;
}

export interface AprovacaoDiferenciacao {
  schema: "mapa-diferenciacao-aprovado/v1";
  hash: string;
  aprovado_por: string;
  aprovado_em: string;
}

export interface MapaDiferenciacao {
  schema: typeof SCHEMA_MAPA_DIFERENCIACAO;
  data: string;
  publico: string;
  promessa: string;
  comparaveis: Comparavel[];
  fontes: FonteDiferenciacao[];
  semelhancas: string[];
  diferencas_verificaveis: DiferencaVerificavel[];
  territorio_saturado: string[];
  elementos_proibidos: string[];
  promessa_autoral: string;
  opt_out?: { ativo: true; justificativa: string } | null;
  aprovacao?: AprovacaoDiferenciacao | null;
}

export function hashMapaDiferenciacao(mapa: MapaDiferenciacao): string {
  const { aprovacao: _ignorada, ...conteudo } = mapa;
  return hashJsonCanonico(conteudo);
}

export function aprovarMapaDiferenciacao(mapa: MapaDiferenciacao, por: string, em: string): MapaDiferenciacao {
  if (!por.trim()) throw new Error("aprovação do mapa exige autor identificado");
  return { ...mapa, aprovacao: { schema: "mapa-diferenciacao-aprovado/v1", hash: hashMapaDiferenciacao(mapa), aprovado_por: por.trim(), aprovado_em: em } };
}

export function validarMapaDiferenciacao(mapa: MapaDiferenciacao): string[] {
  const erros: string[] = [];
  if (mapa.schema !== SCHEMA_MAPA_DIFERENCIACAO) erros.push("schema inválido");
  if (!Number.isFinite(Date.parse(mapa.data))) erros.push("data inválida");
  if (!mapa.publico?.trim()) erros.push("público ausente");
  if (!mapa.promessa?.trim()) erros.push("promessa ausente");
  if (!mapa.promessa_autoral?.trim()) erros.push("promessa autoral ausente");
  if (!Array.isArray(mapa.territorio_saturado) || !mapa.territorio_saturado.length) erros.push("território saturado ausente");
  if (!Array.isArray(mapa.elementos_proibidos)) erros.push("elementos proibidos inválidos");

  if (mapa.opt_out?.ativo) {
    if (mapa.opt_out.justificativa.trim().length < 20) erros.push("opt-out exige justificativa substantiva");
  } else {
    if (!mapa.comparaveis?.length) erros.push("comparáveis ausentes");
    if (!mapa.fontes?.length) erros.push("fontes ausentes");
    if (!mapa.semelhancas?.length) erros.push("semelhanças ausentes");
    if (!mapa.diferencas_verificaveis?.length) erros.push("diferenças verificáveis ausentes");
  }

  const fontes = new Set<string>();
  for (const f of mapa.fontes ?? []) {
    if (!f.id?.trim() || fontes.has(f.id)) erros.push(`fonte inválida ou duplicada: ${f.id || "(vazia)"}`);
    fontes.add(f.id);
    if (!f.titulo?.trim() || !f.proveniencia?.trim()) erros.push(`fonte ${f.id || "(vazia)"} sem título/proveniência`);
    if (!Number.isFinite(Date.parse(f.consultada_em))) erros.push(`fonte ${f.id || "(vazia)"} sem data válida`);
  }
  for (const c of mapa.comparaveis ?? []) {
    if (!c.id?.trim() || !c.titulo?.trim() || !c.autoria?.trim() || !c.posicionamento?.trim()) erros.push("comparável incompleto");
    if (!c.fonte_ids?.length || c.fonte_ids.some((id) => !fontes.has(id))) erros.push(`comparável ${c.id || "(vazio)"} sem fonte válida`);
  }
  for (const d of mapa.diferencas_verificaveis ?? []) {
    if (!d.afirmacao?.trim() || !d.criterio_verificacao?.trim()) erros.push("diferença não verificável");
    if (!d.fonte_ids?.length || d.fonte_ids.some((id) => !fontes.has(id))) erros.push(`diferença sem fonte válida: ${d.afirmacao || "(vazia)"}`);
  }
  if (!mapa.aprovacao) erros.push("mapa sem aprovação do autor");
  else if (mapa.aprovacao.hash !== hashMapaDiferenciacao(mapa)) erros.push("mapa alterado após aprovação");
  return erros;
}

export type FasePreOutline = "briefing" | "diferenciacao" | "fundacao" | "outline";

/** O outline só pode começar depois que o mapa (ou opt-out justificado) foi aprovado. */
export function autorizarFaseComDiferenciacao(fase: FasePreOutline, mapa: MapaDiferenciacao | null | undefined): { permitido: boolean; motivos: string[] } {
  if (fase === "briefing" || fase === "diferenciacao") return { permitido: true, motivos: [] };
  if (!mapa) return { permitido: false, motivos: ["mapa de diferenciação ausente antes da fundação/outline"] };
  const motivos = validarMapaDiferenciacao(mapa);
  return { permitido: motivos.length === 0, motivos };
}

export interface InsumoDiferenciacaoFundacao {
  schema: "insumo-diferenciacao-fundacao/v1";
  publico: string;
  promessa: string;
  promessa_autoral: string;
  semelhancas_de_posicionamento: string[];
  diferencas_a_preservar: string[];
  territorio_a_evitar: string[];
  elementos_proibidos: string[];
  politica: "comparaveis_nao_sao_fonte_de_conteudo";
  opt_out_justificado?: string;
  mapa_hash: string;
}

/**
 * Adaptador puro para a fundação. Não inclui títulos, autores, posicionamentos
 * nem excertos de comparáveis, evitando que concorrente vire conteúdo copiado.
 * Também não inventa polêmica: só preserva a promessa que o autor aprovou.
 */
export function insumoDiferenciacaoParaFundacao(mapa: MapaDiferenciacao): InsumoDiferenciacaoFundacao {
  const erros = validarMapaDiferenciacao(mapa);
  if (erros.length) throw new Error(`mapa de diferenciação inválido: ${erros.join("; ")}`);
  return {
    schema: "insumo-diferenciacao-fundacao/v1",
    publico: mapa.publico,
    promessa: mapa.promessa,
    promessa_autoral: mapa.promessa_autoral,
    semelhancas_de_posicionamento: mapa.opt_out?.ativo ? [] : [...mapa.semelhancas],
    diferencas_a_preservar: mapa.opt_out?.ativo ? [] : mapa.diferencas_verificaveis.map((d) => d.afirmacao),
    territorio_a_evitar: [...mapa.territorio_saturado],
    elementos_proibidos: [...mapa.elementos_proibidos],
    politica: "comparaveis_nao_sao_fonte_de_conteudo",
    ...(mapa.opt_out?.ativo ? { opt_out_justificado: mapa.opt_out.justificativa } : {}),
    mapa_hash: hashMapaDiferenciacao(mapa),
  };
}
