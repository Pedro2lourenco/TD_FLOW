import React, { useEffect, useState } from 'react';
import {
  X,
  AlertTriangle,
  CheckCircle2,
  FolderPlus,
  Info,
  User,
  Users,
} from 'lucide-react';
import { api, ApiError } from '../api';
import {
  Ambiente,
  AMBIENTE_LABELS,
  ArtiaCustomStatusDef,
  ArtiaFolderSummary,
  Atividade,
  EscopoAtividade,
  STATUS_LABELS,
  StatusAtividade,
  TIPO_LABELS,
  TipoAtividade,
  Usuario,
} from '../types';

interface AtividadeFormModalProps {
  atividade?: Atividade | null;
  usuarioAtual: Usuario;
  equipe: Usuario[];
  artiaReadOnly?: boolean;
  artiaCustomStatuses?: ArtiaCustomStatusDef[];
  glpiWebUrl?: string | null;
  onClose: () => void;
  onSaved: (
    atividade: Atividade,
    extras?: { artiaStatusAtualizado?: string | null; avisoArtia?: string | null }
  ) => void;
}

function extrairIdGlpiDeUrl(url: string | null | undefined): string {
  if (!url) return '';
  try {
    const parsed = new URL(url.trim());
    const id = parsed.searchParams.get('id');
    return id && /^\d{1,10}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

export const AtividadeFormModal: React.FC<AtividadeFormModalProps> = ({
  atividade,
  usuarioAtual,
  equipe,
  artiaReadOnly = true,
  artiaCustomStatuses = [],
  glpiWebUrl = null,
  onClose,
  onSaved,
}) => {
  const isEditing = Boolean(atividade);
  const isTechLead = usuarioAtual.perfil === 'TECH_LEAD';
  const membrosAlocaveis = equipe.filter((u) => u.perfil !== 'TV');

  const [escopo, setEscopo] = useState<EscopoAtividade>(
    atividade?.escopo ??
      ((atividade?.participantes?.length ?? 0) > 0 ||
      (isTechLead && atividade && atividade.responsavelId !== usuarioAtual.id)
        ? 'EQUIPE'
        : 'INDIVIDUAL')
  );
  const [tipo, setTipo] = useState<TipoAtividade>(
    atividade?.tipo ?? 'PROJETO'
  );
  const [titulo, setTitulo] = useState(atividade?.titulo ?? '');
  const [descricao, setDescricao] = useState(atividade?.descricao ?? '');
  const [status, setStatus] = useState<StatusAtividade>(
    atividade?.status ?? 'ANDAMENTO'
  );
  const [ambiente, setAmbiente] = useState<Ambiente>(
    atividade?.ambiente ?? 'VALIDACAO'
  );
  const [linkArtia, setLinkArtia] = useState(atividade?.linkArtia ?? '');
  const [linkGlpi, setLinkGlpi] = useState(atividade?.linkGlpi ?? '');
  const [glpiTicketId, setGlpiTicketId] = useState(() =>
    extrairIdGlpiDeUrl(atividade?.linkGlpi)
  );
  const [linkCommit, setLinkCommit] = useState(atividade?.linkCommit ?? '');
  const [syncArtiaAtualizado, setSyncArtiaAtualizado] = useState(
    atividade?.syncArtiaAtualizado ?? false
  );
  const [syncGlpiAtualizado, setSyncGlpiAtualizado] = useState(
    atividade?.syncGlpiAtualizado ?? false
  );
  const [responsavelId, setResponsavelId] = useState(
    atividade?.responsavelId ?? usuarioAtual.id
  );
  const [participantesIds, setParticipantesIds] = useState<string[]>(
    (atividade?.participantes ?? []).map((p) => p.usuarioId)
  );

  // Criação opcional direta no Artia (somente TECH_LEAD)
  const [criarNoArtia, setCriarNoArtia] = useState(false);
  const [artiaFolderId, setArtiaFolderId] = useState('');
  const [artiaCustomStatusId, setArtiaCustomStatusId] = useState('');
  const [pastasArtia, setPastasArtia] = useState<ArtiaFolderSummary[]>([]);
  const [loadingPastas, setLoadingPastas] = useState(false);

  const [saving, setSaving] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!isTechLead || !criarNoArtia || pastasArtia.length > 0) return;
    setLoadingPastas(true);
    api
      .listarPastasArtia()
      .then((res) => setPastasArtia(res.pastas))
      .catch(() => setPastasArtia([]))
      .finally(() => setLoadingPastas(false));
  }, [isTechLead, criarNoArtia, pastasArtia.length]);

  function toggleParticipante(id: string) {
    setParticipantesIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  const precisaAmbiente = tipo === 'PROJETO' || tipo === 'PAINEL';
  const precisaArtia =
    tipo === 'PROJETO' || tipo === 'PAINEL' || tipo === 'TRANSFORMACAO_DIGITAL';
  const precisaCommit = tipo === 'PROJETO';
  const precisaSyncDupla = tipo === 'PAINEL';

  const bloqueioCommitConcluido =
    tipo === 'PROJETO' && status === 'CONCLUIDO' && !linkCommit.trim();

  function validarHttps(url: string, nomeCampo: string): string | null {
    const trimmed = url.trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') {
        return `${nomeCampo} deve iniciar com https://`;
      }
      return null;
    } catch {
      return `${nomeCampo} deve ser uma URL válida iniciada por https://`;
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);

    if (bloqueioCommitConcluido) {
      setErro(
        'Não é permitido alterar o status de um Projeto para Concluído sem preencher o Link do Commit.'
      );
      return;
    }

    if (glpiTicketId.trim() && !/^\d{1,10}$/.test(glpiTicketId.trim())) {
      setErro('O ID do chamado GLPI deve conter apenas números (até 10 dígitos).');
      return;
    }

    const urlErrors = [
      precisaArtia && !criarNoArtia ? validarHttps(linkArtia, 'Link do Artia') : null,
      validarHttps(linkGlpi, 'Link do GLPI'),
      precisaCommit ? validarHttps(linkCommit, 'Link do Commit') : null,
    ].filter(Boolean);

    if (urlErrors.length > 0) {
      setErro(urlErrors[0] as string);
      return;
    }

    if (isTechLead && !isEditing && criarNoArtia && !artiaFolderId) {
      setErro('Selecione a pasta/projeto do Artia para criar a atividade lá.');
      return;
    }

    setSaving(true);
    try {
      const escopoFinal: EscopoAtividade = isTechLead ? escopo : 'INDIVIDUAL';
      const criandoNoArtiaAgora = isTechLead && !isEditing && criarNoArtia;
      const payload: Record<string, unknown> = {
        titulo: titulo.trim(),
        descricao: descricao.trim() || null,
        tipo,
        status,
        escopo: escopoFinal,
        ambiente: precisaAmbiente ? ambiente : null,
        linkArtia: precisaArtia && !criandoNoArtiaAgora ? linkArtia.trim() || null : null,
        linkGlpi: linkGlpi.trim() || null,
        glpiTicketId: glpiTicketId.trim() || null,
        linkCommit: precisaCommit ? linkCommit.trim() || null : null,
        syncArtiaAtualizado: precisaSyncDupla ? syncArtiaAtualizado : false,
        syncGlpiAtualizado: precisaSyncDupla ? syncGlpiAtualizado : false,
      };

      if (isTechLead) {
        payload.responsavelId =
          escopoFinal === 'EQUIPE' ? responsavelId : usuarioAtual.id;
        payload.participantesIds =
          escopoFinal === 'EQUIPE'
            ? participantesIds.filter((pid) => pid !== payload.responsavelId)
            : [];
      }

      if (criandoNoArtiaAgora) {
        payload.criarNoArtia = true;
        payload.artiaFolderId = Number(artiaFolderId);
      }

      if (isEditing && artiaCustomStatusId) {
        payload.artiaCustomStatusId = Number(artiaCustomStatusId);
      }

      if (isEditing) {
        const res = await api.atualizarAtividade(atividade!.id, payload);
        onSaved(res.atividade, {
          artiaStatusAtualizado: res.artiaStatusAtualizado,
          avisoArtia: res.avisoArtia,
        });
      } else {
        const res = await api.criarAtividade(payload);
        onSaved(res.atividade);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErro(err.message);
      } else {
        setErro('Erro ao salvar atividade.');
      }
    } finally {
      setSaving(false);
    }
  }

  const inputClass =
    'w-full px-3 py-2 rounded-lg border border-outline-variant/50 dark:border-[#2C4457] bg-surface-container-low dark:bg-[#1C2D3B] text-sm text-on-surface dark:text-[#F0F5F8] placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/30 dark:focus:ring-inverse-primary/30 focus:border-primary dark:focus:border-inverse-primary';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E1922]/65 backdrop-blur-xs p-4">
      <div className="bg-surface-container-lowest dark:bg-[#15232F] rounded-2xl shadow-2xl border border-outline-variant/40 dark:border-[#2C4457] w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-outline-variant/30 dark:border-[#2C4457]/60 bg-surface-container-low dark:bg-[#1C2D3B]">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {isEditing ? 'Editar Atividade' : 'Nova Atividade'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Os campos e regras de validação se adaptam automaticamente ao tipo selecionado.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {erro && (
            <div className="flex items-start gap-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/80 p-3 text-sm text-rose-700 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{erro}</span>
            </div>
          )}

          {/* Escopo: Individual vs Alocação de Equipe (Tech Lead) */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Modo de alocação *
            </label>
            {isTechLead ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setEscopo('INDIVIDUAL');
                    setResponsavelId(usuarioAtual.id);
                    setParticipantesIds([]);
                  }}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition cursor-pointer ${
                    escopo === 'INDIVIDUAL'
                      ? 'bg-primary/10 dark:bg-primary/25 border-primary dark:border-inverse-primary'
                      : 'bg-surface-container-low dark:bg-[#1C2D3B] border-outline-variant/40 dark:border-[#2C4457] hover:bg-surface-container dark:hover:bg-[#203342]'
                  }`}
                >
                  <User className="h-4 w-4 mt-0.5 text-primary dark:text-inverse-primary shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-on-surface dark:text-[#F0F5F8]">
                      Atividade Individual
                    </div>
                    <div className="text-[11px] text-outline">
                      Criada diretamente para você mesmo.
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setEscopo('EQUIPE')}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition cursor-pointer ${
                    escopo === 'EQUIPE'
                      ? 'bg-primary/10 dark:bg-primary/25 border-primary dark:border-inverse-primary'
                      : 'bg-surface-container-low dark:bg-[#1C2D3B] border-outline-variant/40 dark:border-[#2C4457] hover:bg-surface-container dark:hover:bg-[#203342]'
                  }`}
                >
                  <Users className="h-4 w-4 mt-0.5 text-primary dark:text-inverse-primary shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-on-surface dark:text-[#F0F5F8]">
                      Alocar para Equipe (Líder)
                    </div>
                    <div className="text-[11px] text-outline">
                      Defina responsável principal e participantes alocados.
                    </div>
                  </div>
                </button>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-container-low dark:bg-[#1C2D3B] border border-outline-variant/40 dark:border-[#2C4457] text-xs text-on-surface-variant dark:text-[#9AB3C4]">
                <User className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
                <span>
                  <strong>Individual</strong> — atribuída automaticamente a {usuarioAtual.nome}
                </span>
              </div>
            )}
          </div>

          {/* Tipo de atividade */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Tipo de Atividade *
              </label>
              <select
                value={tipo}
                onChange={(e) => setTipo(e.target.value as TipoAtividade)}
                className={inputClass}
              >
                {(Object.keys(TIPO_LABELS) as TipoAtividade[]).map((key) => (
                  <option key={key} value={key}>
                    {TIPO_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Status *
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as StatusAtividade)}
                className={inputClass}
              >
                {(Object.keys(STATUS_LABELS) as StatusAtividade[]).map((key) => (
                  <option key={key} value={key}>
                    {STATUS_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Banner contextual da regra do tipo selecionado */}
          <div className="rounded-xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200/70 dark:border-indigo-500/25 px-3.5 py-2.5 text-xs text-indigo-900 dark:text-indigo-200 flex items-start gap-2">
            <Info className="h-4 w-4 mt-0.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span>
              {tipo === 'PROJETO' &&
                'Projeto: exige Ambiente, Links Artia/GLPI e bloqueia conclusão sem Link do Commit.'}
              {tipo === 'PAINEL' &&
                'Painel: exige Ambiente e acompanha a atualização dupla nos canais Artia e GLPI.'}
              {tipo === 'TRANSFORMACAO_DIGITAL' &&
                'Transformação Digital: fluxo enxuto focado no acompanhamento pelos links do GLPI e Artia.'}
              {tipo === 'CONTATO_GLPI' &&
                'Contato / Demanda Simples: fluxo direto sem burocracia — exige apenas Título, Status e Link do GLPI.'}
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Título *
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={200}
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Descreva resumidamente a atividade"
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Descrição / Observações
            </label>
            <textarea
              rows={2}
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Detalhes adicionais (opcional)"
              className={inputClass}
            />
          </div>

          {/* Ambiente (PROJETO e PAINEL) + Responsável e Participantes Alocados (TECH_LEAD em EQUIPE) */}
          {(precisaAmbiente || (isTechLead && escopo === 'EQUIPE')) && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {precisaAmbiente && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Ambiente *
                    </label>
                    <select
                      value={ambiente}
                      onChange={(e) => setAmbiente(e.target.value as Ambiente)}
                      className={inputClass}
                    >
                      {(Object.keys(AMBIENTE_LABELS) as Ambiente[]).map((key) => (
                        <option key={key} value={key}>
                          {AMBIENTE_LABELS[key]}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {isTechLead && escopo === 'EQUIPE' && membrosAlocaveis.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Responsável principal *
                    </label>
                    <select
                      value={responsavelId}
                      onChange={(e) => {
                        const novoResp = e.target.value;
                        setResponsavelId(novoResp);
                        setParticipantesIds((prev) => prev.filter((pid) => pid !== novoResp));
                      }}
                      className={inputClass}
                    >
                      {membrosAlocaveis.map((membro) => (
                        <option key={membro.id} value={membro.id}>
                          {membro.nome} ({membro.perfil === 'TECH_LEAD' ? 'Tech Lead' : 'Colaborador'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {isTechLead && escopo === 'EQUIPE' && membrosAlocaveis.length > 1 && (
                <div className="rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/70 bg-surface-container-low/60 dark:bg-[#1E3040] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-on-surface dark:text-[#F0F5F8] inline-flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
                      Participantes alocados adicionais (opcional)
                    </span>
                    <span className="text-[11px] text-outline">
                      {participantesIds.length} selecionado(s)
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {membrosAlocaveis
                      .filter((m) => m.id !== responsavelId)
                      .map((m) => {
                        const selected = participantesIds.includes(m.id);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => toggleParticipante(m.id)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                              selected
                                ? 'bg-primary text-on-primary border-primary'
                                : 'bg-surface-container-lowest dark:bg-[#15232F] text-on-surface dark:text-[#F0F5F8] border-outline-variant/50 dark:border-[#2C4457] hover:bg-surface-container dark:hover:bg-[#203342]'
                            }`}
                          >
                            {selected ? '✓ ' : '+ '}
                            {m.nome}
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Links dinâmicos */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-[170px_1fr] gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  ID do Chamado GLPI
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  value={glpiTicketId}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                    setGlpiTicketId(digits);
                    const base = glpiWebUrl?.trim().replace(/\/+$/, '');
                    if (digits && base) {
                      setLinkGlpi(`${base}/front/ticket.form.php?id=${digits}`);
                    } else if (!digits && extrairIdGlpiDeUrl(linkGlpi)) {
                      setLinkGlpi('');
                    }
                  }}
                  placeholder="Ex.: 9156"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Link do GLPI (https://)
                </label>
                <input
                  type="url"
                  value={linkGlpi}
                  onChange={(e) => {
                    const val = e.target.value;
                    setLinkGlpi(val);
                    const extracted = extrairIdGlpiDeUrl(val);
                    if (extracted) {
                      setGlpiTicketId(extracted);
                    } else if (!val.trim()) {
                      setGlpiTicketId('');
                    }
                  }}
                  placeholder={
                    glpiWebUrl
                      ? `${glpiWebUrl}/front/ticket.form.php?id=...`
                      : 'https://glpi.empresa.com.br/front/ticket.form.php?id=...'
                  }
                  className={inputClass}
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-1.5">
              Informe apenas o ID do chamado para gerar o link do GLPI automaticamente, ou cole a URL completa.
            </p>

            {precisaArtia && (
              <div className="space-y-2">
                {isTechLead && !isEditing && (
                  <label className="flex items-center gap-2 text-xs font-medium text-on-surface dark:text-[#F0F5F8] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={criarNoArtia}
                      disabled={artiaReadOnly}
                      onChange={(e) => setCriarNoArtia(e.target.checked)}
                      className="h-4 w-4 rounded text-primary focus:ring-primary disabled:opacity-50"
                    />
                    <FolderPlus className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
                    <span>
                      Criar também no Artia (com responsável e alocados)
                      {artiaReadOnly && (
                        <span className="text-outline font-normal">
                          {' '}
                          — desabilitado em ARTIA_READ_ONLY=true
                        </span>
                      )}
                    </span>
                  </label>
                )}

                {isTechLead && !isEditing && criarNoArtia ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Pasta / Sprint no Artia *
                    </label>
                    <select
                      value={artiaFolderId}
                      onChange={(e) => setArtiaFolderId(e.target.value)}
                      className={inputClass}
                      disabled={loadingPastas}
                    >
                      <option value="">
                        {loadingPastas
                          ? 'Carregando pastas do Artia...'
                          : 'Selecione a pasta/projeto no Artia'}
                      </option>
                      {pastasArtia.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.path}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Link do Artia (https://)
                      </label>
                      <input
                        type="url"
                        value={linkArtia}
                        onChange={(e) => setLinkArtia(e.target.value)}
                        placeholder="https://app.artia.com/a/.../activities/..."
                        className={inputClass}
                      />
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        Ao alterar o status com Link do Artia preenchido, o backend reflete o status automaticamente no Artia (quando ARTIA_READ_ONLY=false).
                      </p>
                    </div>

                    {isEditing && linkArtia.trim() && artiaCustomStatuses.length > 0 && (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Status exato no Artia (opcional — ou mapeamento automático)
                        </label>
                        <select
                          value={artiaCustomStatusId}
                          disabled={artiaReadOnly}
                          onChange={(e) => setArtiaCustomStatusId(e.target.value)}
                          className={inputClass}
                        >
                          <option value="">Mapear automaticamente pelo status acima</option>
                          {artiaCustomStatuses.map((st) => (
                            <option key={st.id} value={String(st.id)}>
                              {st.statusName}
                              {st.closesActivity ? ' (encerra)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {precisaCommit && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Link do Commit (https://){' '}
                  {status === 'CONCLUIDO' ? (
                    <span className="text-rose-600 dark:text-rose-400 font-semibold">
                      * Obrigatório para Concluir
                    </span>
                  ) : (
                    <span className="text-slate-400 dark:text-slate-500 font-normal">
                      (pode vincular depois)
                    </span>
                  )}
                </label>
                <input
                  type="url"
                  value={linkCommit}
                  onChange={(e) => setLinkCommit(e.target.value)}
                  placeholder="https://github.com/org/repo/commit/..."
                  className={`w-full px-3 py-2 rounded-lg border text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                    bloqueioCommitConcluido
                      ? 'border-rose-400 dark:border-rose-500 bg-rose-50/40 dark:bg-rose-950/30 focus:ring-rose-500/30'
                      : 'border-slate-200 dark:border-slate-700 focus:ring-slate-900/10 dark:focus:ring-indigo-500/30'
                  }`}
                />
                {bloqueioCommitConcluido && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 mt-1 font-medium">
                    Preencha o Link do Commit para liberar o status Concluído.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Indicadores de Sincronização Dupla para PAINEL */}
          {precisaSyncDupla && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Sincronização Dupla do Painel
                </span>
                {syncArtiaAtualizado && syncGlpiAtualizado ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-500/15 px-2.5 py-0.5 rounded-full">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Ambos os canais atualizados
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-500/15 px-2.5 py-0.5 rounded-full">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Atualização dupla pendente
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncArtiaAtualizado}
                    onChange={(e) => setSyncArtiaAtualizado(e.target.checked)}
                    className="h-4 w-4 rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="text-xs text-slate-700 dark:text-slate-300">
                    Artia atualizado após última mudança
                  </span>
                </label>
                <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncGlpiAtualizado}
                    onChange={(e) => setSyncGlpiAtualizado(e.target.checked)}
                    className="h-4 w-4 rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="text-xs text-slate-700 dark:text-slate-300">
                    GLPI atualizado após última mudança
                  </span>
                </label>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || bloqueioCommitConcluido}
              className="px-5 py-2 rounded-lg bg-primary hover:bg-primary-container disabled:opacity-50 text-on-primary text-xs font-semibold transition shadow-sm cursor-pointer"
            >
              {saving
                ? 'Salvando...'
                : isEditing
                ? 'Salvar Alterações'
                : 'Criar Atividade'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
