// Engine V2 — persona autoral persistente, separada da bíblia da obra.
//
// A persona guarda DECISÕES abstratas de voz, nunca parágrafos-modelo. Cada
// camada só altera o que declarar em `overrides`; a resolução é, portanto,
// previsível e auditável na ordem autor → pseudônimo → série → projeto → cena.

import { hashJsonCanonico } from "./hash.js";

export const SCHEMA_PERSONA = "persona-persistente/v1" as const;

export type EscopoPersona = "autor" | "pseudonimo" | "serie" | "projeto" | "cena";

export interface ParametrosPersona {
  distancia_narrativa: string;
  ritmo: string;
  sintaxe: string;
  dialogo: string;
  interioridade: string;
  explicitude: string;
  humor: string;
  lexico: string[];
  preferencias: string[];
  proibicoes: string[];
}

export interface ProvenienciaPersona {
  origem: "entrevista_autor" | "decisao_autor" | "importacao_confirmada";
  referencia: string;
  registrado_em: string;
}

export interface ValidadePersona {
  inicio: string;
  fim?: string | null;
}

export interface CamadaPersona {
  id: string;
  escopo: EscopoPersona;
  /** Identificador da entidade no escopo (autor id, série id etc.). */
  chave: string;
  /** Identificador do pai imediato; ausente apenas em `autor`. */
  pai?: string | null;
  versao: number;
  proveniencia: ProvenienciaPersona;
  validade: ValidadePersona;
  /** Único lugar onde uma camada pode mudar a persona herdada. */
  overrides: Partial<ParametrosPersona>;
  aprovacao?: AprovacaoPersona | null;
}

export interface AprovacaoPersona {
  schema: "persona-aprovada/v1";
  hash: string;
  aprovado_por: string;
  aprovado_em: string;
}

export interface ContextoPersona {
  autor: string;
  pseudonimo?: string;
  serie?: string;
  projeto?: string;
  cena?: string;
  em: string;
}

export interface PersonaResolvida extends ParametrosPersona {
  schema: typeof SCHEMA_PERSONA;
  camadas: { id: string; escopo: EscopoPersona; versao: number; hash: string }[];
}

const ORDEM: EscopoPersona[] = ["autor", "pseudonimo", "serie", "projeto", "cena"];
const CAMPOS: (keyof ParametrosPersona)[] = [
  "distancia_narrativa", "ritmo", "sintaxe", "dialogo", "interioridade",
  "explicitude", "humor", "lexico", "preferencias", "proibicoes",
];
const CAMPOS_LISTA = new Set<keyof ParametrosPersona>(["lexico", "preferencias", "proibicoes"]);

export function hashCamadaPersona(camada: Omit<CamadaPersona, "aprovacao"> | CamadaPersona): string {
  const { aprovacao: _ignorada, ...conteudo } = camada as CamadaPersona;
  return hashJsonCanonico(conteudo);
}

export function aprovarCamadaPersona(camada: CamadaPersona, por: string, em: string): CamadaPersona {
  if (!por.trim()) throw new Error("aprovação da persona exige autor identificado");
  return {
    ...camada,
    aprovacao: { schema: "persona-aprovada/v1", hash: hashCamadaPersona(camada), aprovado_por: por.trim(), aprovado_em: em },
  };
}

export function validarCamadaPersona(camada: CamadaPersona): string[] {
  const erros: string[] = [];
  if (!camada.id?.trim()) erros.push("id ausente");
  if (!ORDEM.includes(camada.escopo)) erros.push("escopo inválido");
  if (!camada.chave?.trim()) erros.push("chave ausente");
  if (camada.escopo === "autor" && camada.pai) erros.push("autor não pode ter pai");
  if (camada.escopo !== "autor" && !camada.pai?.trim()) erros.push(`${camada.escopo} exige pai explícito`);
  if (!Number.isInteger(camada.versao) || camada.versao < 1) erros.push("versão inválida");
  if (!camada.proveniencia?.referencia?.trim()) erros.push("referência de proveniência ausente");
  if (!Number.isFinite(Date.parse(camada.proveniencia?.registrado_em ?? ""))) erros.push("data de proveniência inválida");
  if (!Number.isFinite(Date.parse(camada.validade?.inicio ?? ""))) erros.push("início de validade inválido");
  if (camada.validade?.fim && !Number.isFinite(Date.parse(camada.validade.fim))) erros.push("fim de validade inválido");
  if (camada.validade?.fim && Date.parse(camada.validade.fim) < Date.parse(camada.validade.inicio)) erros.push("validade termina antes de começar");
  for (const [campo, valor] of Object.entries(camada.overrides ?? {})) {
    if (!CAMPOS.includes(campo as keyof ParametrosPersona)) erros.push(`override desconhecido: ${campo}`);
    else if (CAMPOS_LISTA.has(campo as keyof ParametrosPersona)) {
      if (!Array.isArray(valor) || valor.some((v) => typeof v !== "string" || !v.trim())) erros.push(`${campo} deve ser lista de textos não vazios`);
    } else if (typeof valor !== "string" || !valor.trim()) erros.push(`${campo} deve ser texto não vazio`);
  }
  if (!camada.aprovacao) erros.push("camada sem aprovação do autor");
  else if (camada.aprovacao.hash !== hashCamadaPersona(camada)) erros.push("camada alterada após aprovação");
  return erros;
}

function ativa(c: CamadaPersona, em: string): boolean {
  const instante = Date.parse(em);
  return Number.isFinite(instante) && instante >= Date.parse(c.validade.inicio) && (!c.validade.fim || instante <= Date.parse(c.validade.fim));
}

/** Seleciona uma única versão aprovada e vigente por nível da hierarquia. */
export function selecionarCamadasPersona(camadas: CamadaPersona[], contexto: ContextoPersona): CamadaPersona[] {
  const chaves: Partial<Record<EscopoPersona, string>> = {
    autor: contexto.autor, pseudonimo: contexto.pseudonimo, serie: contexto.serie,
    projeto: contexto.projeto, cena: contexto.cena,
  };
  const selecionadas: CamadaPersona[] = [];
  let pai: string | undefined;
  for (const escopo of ORDEM) {
    const chave = chaves[escopo];
    if (!chave) continue;
    const candidatas = camadas.filter((c) => c.escopo === escopo && c.chave === chave && ativa(c, contexto.em));
    const validas = candidatas.filter((c) => validarCamadaPersona(c).length === 0 && (escopo === "autor" || c.pai === pai));
    if (!validas.length) throw new Error(`persona sem camada aprovada e vigente para ${escopo}:${chave}`);
    validas.sort((a, b) => b.versao - a.versao || b.id.localeCompare(a.id));
    if (validas.length > 1 && validas[0].versao === validas[1].versao) throw new Error(`persona ambígua em ${escopo}:${chave}, versão ${validas[0].versao}`);
    selecionadas.push(validas[0]);
    pai = validas[0].id;
  }
  return selecionadas;
}

/** Resolve herança por substituição de campo; listas também substituem, não concatenam. */
export function resolverPersona(camadas: CamadaPersona[], contexto: ContextoPersona): PersonaResolvida {
  const selecionadas = selecionarCamadasPersona(camadas, contexto);
  const valores: Partial<ParametrosPersona> = {};
  for (const camada of selecionadas) Object.assign(valores, camada.overrides);
  const faltantes = CAMPOS.filter((campo) => valores[campo] === undefined);
  if (faltantes.length) throw new Error(`persona incompleta após herança: ${faltantes.join(", ")}`);
  return {
    schema: SCHEMA_PERSONA,
    ...(valores as ParametrosPersona),
    camadas: selecionadas.map((c) => ({ id: c.id, escopo: c.escopo, versao: c.versao, hash: hashCamadaPersona(c) })),
  };
}

/**
 * Registro de autocópia: somente fingerprints de texto já publicado, nunca o
 * texto em si. O chamador calcula fingerprints de n-gramas/parágrafos.
 */
export interface RegistroAutocopia {
  schema: "registro-autocopia/v1";
  fingerprints: { hash: string; projeto: string; publicado_em: string }[];
}

export function detectarAutocopia(candidatos: string[], registro: RegistroAutocopia): string[] {
  const publicados = new Set(registro.fingerprints.map((f) => f.hash));
  return [...new Set(candidatos.filter((hash) => publicados.has(hash)))];
}

/** Contrato deliberadamente estrutural: não oferece exemplos nem prosa pronta. */
export function instrucoesDaPersona(persona: PersonaResolvida): Record<keyof ParametrosPersona, string | string[]> {
  return {
    distancia_narrativa: persona.distancia_narrativa,
    ritmo: persona.ritmo,
    sintaxe: persona.sintaxe,
    dialogo: persona.dialogo,
    interioridade: persona.interioridade,
    explicitude: persona.explicitude,
    humor: persona.humor,
    lexico: [...persona.lexico],
    preferencias: [...persona.preferencias],
    proibicoes: [...persona.proibicoes],
  };
}
